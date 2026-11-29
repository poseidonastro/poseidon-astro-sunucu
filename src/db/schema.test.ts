import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { createDraft } from '../rectification/applications.ts';
import { getSettings, grantFromPurchase } from '../rectification/purchases.ts';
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

    it('kendi profili tektir; yakın profili beyan sürümü ve zamanı olmadan kaydedilemez', async () => {
      const u = await newUser();
      await newProfile(u.id);
      await rejects(db, "insert into birth_profiles (user_id, subject, label, birth_date) values ($1, 'self', 'İkinci ben', '1990-01-01')", [u.id], /birth_profiles_one_self_per_user/);
      await rejects(db, "insert into birth_profiles (user_id, subject, label, birth_date) values ($1, 'other', 'Annem', '1965-01-01')", [u.id], /birth_profiles_declaration/);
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

  // D1 (24.11.2026): eski profil olay tablosu kaldırıldı; tam tarih kuralının veritabanı koruması başvuru olaylarında sınanır.
  describe('rektifikasyon olayları · tam tarih kuralı', () => {
    let n = 0;
    async function newApplication(): Promise<{ appId: string; userId: string }> {
      const NOW = new Date('2026-11-24T10:00:00Z');
      const u = await findOrCreateUser(db, { provider: 'email', subject: `olay${++n}@example.com`, email: `olay${n}@example.com`, emailVerified: true });
      const g = await grantFromPurchase(db, u, { source: 'google_play', transactionId: `olay-tok-${n}`, productId: 'rectification_standard', accountRef: u.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
      const d = await createDraft(db, u.userId, (g as { rightId: string }).rightId, NOW);
      const { rows } = await db.query<{ id: string }>('select id::text from rectification_applications where public_id = $1', [d.id]);
      return { appId: rows[0]!.id, userId: u.userId };
    }
    const INS = `insert into rectification_application_events (application_id, category, event_type, event_date, date_reliability, importance)
                 values ($1, 'iliski', 'evlilik', $2, 'kesin', 8) returning event_date::text`;

    it('tam tarihi kabul eder', async () => {
      const { appId } = await newApplication();
      const { rows } = await db.query<{ event_date: string }>(INS, [appId, '2015-03-14']);
      assert.equal(rows[0]!.event_date, '2015-03-14');
    });

    it('yalnızca ay/yıl veya yalnızca yıl veritabanına da yazılamaz', async () => {
      const { appId } = await newApplication();
      for (const partial of ['2015-03', '2015', '2015-02-30']) await assert.rejects(db.query(INS, [appId, partial]), partial);
    });

    it('1900 öncesini ve bilinmeyen kategoriyi reddeder', async () => {
      const { appId } = await newApplication();
      await rejects(db, INS, [appId, '1899-12-31'], /rae_date_range/);
      await rejects(db, "insert into rectification_application_events (application_id, category, event_type, event_date, date_reliability, importance) values ($1, 'diger', 'evlilik', '2015-03-14', 'kesin', 8)", [appId], /rae_category/);
    });

    it('eski profil olay tablosu yok; kullanıcı silinince başvuru olayları da silinir (KVKK silme)', async () => {
      assert.equal((await db.query("select to_regclass('public.rectification_events') as t")).rows[0]!.t, null);
      const { appId, userId } = await newApplication();
      await db.query(INS, [appId, '2010-09-01']);
      await db.query('delete from users where id = $1', [userId]);
      const { rows } = await db.query<{ n: number }>('select count(*)::int as n from rectification_application_events where application_id = $1', [appId]);
      assert.equal(rows[0]!.n, 0);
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
