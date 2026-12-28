import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { loadMigrations, migrate } from './migrate.ts';
import { createTestDb } from './testing.ts';
import type { Db } from './types.ts';

/** Bir sorgunun PostgreSQL hatasıyla reddedildiğini ve hata mesajında beklenen kısıtın geçtiğini doğrular. */
async function rejects(db: Db, sql: string, params: unknown[], constraint: RegExp): Promise<void> {
  await assert.rejects(db.query(sql, params), (err: Error) => {
    assert.match(String((err as { constraint?: string }).constraint ?? err.message), constraint);
    return true;
  });
}

describe('veritabanı şeması (PostgreSQL 18 · PGlite)', () => {
  let db: Db;

  before(async () => {
    db = await createTestDb();
  });
  after(async () => {
    await db.close();
  });
  beforeEach(async () => {
    await db.exec('delete from users');
  });

  async function newUser(email = 'deneme@example.com'): Promise<{ id: string; public_id: string }> {
    const { rows } = await db.query<{ id: string; public_id: string }>(
      'insert into users (email) values ($1) returning id, public_id',
      [email],
    );
    return rows[0]!;
  }

  async function newProfile(userId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `insert into birth_profiles (user_id, subject, label, birth_date, birth_time, birth_time_accuracy, latitude, longitude, time_zone)
       values ($1, 'self', 'Ben', '1990-05-17', '14:35', 'approximate', 41.008238, 28.978359, 'Europe/Istanbul') returning id`,
      [userId],
    );
    return rows[0]!.id;
  }

  it('migration tekrar çalıştırılınca hiçbir şey yapmaz (idempotent)', async () => {
    assert.deepEqual(await migrate(db), []);
    const { rows } = await db.query<{ version: string }>('select version from schema_migrations order by version');
    const expected = (await loadMigrations()).map((m) => m.version);
    assert.ok(expected.length >= 2);
    assert.deepEqual(rows.map((r) => r.version), expected);
  });

  it('uygulanmış bir migration değiştirilirse durur', async () => {
    const [m] = await loadMigrations();
    await assert.rejects(migrate(db, [{ ...m!, checksum: 'degisti' }]), /değiştirilmiş/);
  });

  it('public_id UUIDv7 üretir ve iç kimlikten ayrıdır', async () => {
    const u = await newUser();
    assert.match(u.public_id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('e-posta büyük/küçük harf farkı gözetmeden tekildir; silinmiş hesap yeniden kullanımı engellemez', async () => {
    await newUser('Ali@Example.com');
    await rejects(db, "insert into users (email) values ('ali@example.com')", [], /users_email_active_key/);
    await db.query("update users set deleted_at = now() where lower(email) = 'ali@example.com'");
    await newUser('ali@example.com');
  });

  it('geçersiz e-postayı reddeder', async () => {
    await rejects(db, "insert into users (email) values ('gecersiz')", [], /users_email_format/);
  });

  it('updated_at güncellemede yenilenir', async () => {
    const u = await newUser();
    const before = await db.query<{ updated_at: Date }>('select updated_at from users where id = $1', [u.id]);
    await new Promise((r) => setTimeout(r, 5));
    await db.query("update users set display_name = 'Mert' where id = $1", [u.id]);
    const after = await db.query<{ updated_at: Date }>('select updated_at from users where id = $1', [u.id]);
    assert.ok(after.rows[0]!.updated_at > before.rows[0]!.updated_at);
  });

  describe('doğum profilleri', () => {
    it('saat bilinmiyorsa saat alanı boş olmalı; biliniyorsa dolu', async () => {
      const u = await newUser();
      await rejects(
        db,
        "insert into birth_profiles (user_id, subject, label, birth_date, birth_time_accuracy) values ($1, 'self', 'X', '1990-01-01', 'exact')",
        [u.id],
        /birth_profiles_time_consistency/,
      );
      await rejects(
        db,
        "insert into birth_profiles (user_id, subject, label, birth_date, birth_time) values ($1, 'self', 'X', '1990-01-01', '10:00')",
        [u.id],
        /birth_profiles_time_consistency/,
      );
      await db.query("insert into birth_profiles (user_id, subject, label, birth_date) values ($1, 'self', 'Saati bilinmiyor', '1990-01-01')", [u.id]);
    });

    it('kendi profili tektir; yakın profilinde beyan isteğe bağlı (0055), sürüm ve zaman birlikte; kendimde beyan olamaz', async () => {
      const u = await newUser();
      await newProfile(u.id);
      await rejects(db, "insert into birth_profiles (user_id, subject, label, birth_date) values ($1, 'self', 'İkinci ben', '1990-01-01')", [u.id], /birth_profiles_one_self_per_user/);
      await db.query("insert into birth_profiles (user_id, subject, label, birth_date) values ($1, 'other', 'Annem', '1965-01-01')", [u.id]);
      await rejects(db, "insert into birth_profiles (user_id, subject, declaration_version, label, birth_date) values ($1, 'other', 'v1', 'Annem', '1965-01-01')", [u.id], /birth_profiles_declaration/);
      await rejects(db, "insert into birth_profiles (user_id, subject, declaration_version, declared_at, label, birth_date) values ($1, 'self', 'v1', now(), 'Ben', '1990-01-01')", [u.id], /birth_profiles_declaration|birth_profiles_one_self_per_user/);
      await rejects(db, "insert into birth_profiles (user_id, label, birth_date) values ($1, 'Kim?', '1965-01-01')", [u.id], /subject/);
      await db.query("insert into birth_profiles (user_id, subject, declaration_version, declared_at, label, birth_date) values ($1, 'other', 'v1', now(), 'Annem', '1965-01-01')", [u.id]);
    });

    it('koordinatlar birlikte ve geçerli aralıkta olmalı', async () => {
      const u = await newUser();
      await rejects(
        db,
        "insert into birth_profiles (user_id, subject, label, birth_date, latitude) values ($1, 'self', 'X', '1990-01-01', 41)",
        [u.id],
        /birth_profiles_coordinates_pair/,
      );
      await assert.rejects(
        db.query(
          "insert into birth_profiles (user_id, subject, label, birth_date, latitude, longitude) values ($1, 'self', 'X', '1990-01-01', 91, 10)",
          [u.id],
        ),
      );
    });
  });

  describe('hesap silme · dış anahtarlar', () => {
    it('users tablosuna bağlı her dış anahtar silmede ya satırı siler ya da bağı boşaltır (KVKK silme engellenmez)', async () => {
      const { rows } = await db.query<{ tablo: string; kural: string }>(
        `select tc.table_name as tablo, rc.delete_rule as kural
           from information_schema.referential_constraints rc
           join information_schema.table_constraints tc on tc.constraint_name = rc.constraint_name and tc.constraint_schema = rc.constraint_schema
           join information_schema.constraint_column_usage cu on cu.constraint_name = rc.unique_constraint_name and cu.constraint_schema = rc.unique_constraint_schema
          where cu.table_name = 'users' and tc.constraint_schema = 'public'`,
      );
      assert.ok(rows.length > 5, 'users tablosuna bağlı dış anahtarlar bulunmalı');
      for (const r of rows) assert.ok(['CASCADE', 'SET NULL'].includes(r.kural), `${r.tablo}: ${r.kural}`);
    });
  });

  describe('onay kayıtları', () => {
    it('yalnızca ekleme kabul eder; güncelleme reddedilir', async () => {
      const u = await newUser();
      await db.query(
        "insert into consents (user_id, kind, document_version, granted) values ($1, 'ai_data_transfer', '2026-11', true)",
        [u.id],
      );
      await assert.rejects(db.query('update consents set granted = false where user_id = $1', [u.id]), /yalnızca ekleme/);
    });

    it('bilinmeyen onay türünü reddeder', async () => {
      const u = await newUser();
      await rejects(
        db,
        "insert into consents (user_id, kind, document_version, granted) values ($1, 'diger', 'v1', true)",
        [u.id],
        /consents_kind/,
      );
    });
  });

  it('her dış anahtar sütununun bir indeksi vardır', async () => {
    const { rows } = await db.query<{ table_name: string; fk_column: string }>(`
      select c.conrelid::regclass::text as table_name, a.attname as fk_column
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f'
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid and a.attnum = i.indkey[0]
        )
    `);
    assert.deepEqual(rows, []);
  });
});
