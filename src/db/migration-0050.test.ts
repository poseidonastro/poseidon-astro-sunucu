import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

import { loadMigrations, migrate } from './migrate.ts';
import type { Db } from './types.ts';

// Avukat cevabı (22.12.2026), kullanıcı kararı 1 ve A6: var olan kullanıcılara Poseidon Astro kullanıcı kodu, var olan
// profillere başvuru referans kodu migration 0050'de verilir. Kodlar rastgele, benzersiz ve kişisel veri içermez.
const USER_CODE = /^PA-[2-9A-HJKMNP-TV-Z]{8}$/;
const REF_CODE = /^YR-[2-9A-HJKMNP-TV-Z]{8}$/;

describe('migration 0050: kullanıcı kodu ve referans kodu', () => {
  it('var olan kayıtlar doldurulur; yeni kayıtlar varsayılanla alır; benzersizlik ve biçim kısıtı', async () => {
    const all = await loadMigrations();
    const idx = all.findIndex((m) => m.version === '0050');
    assert.ok(idx > 0);
    const pg = new PGlite();
    const db: Db = {
      query: async (sql, params = []) => ({ rows: (await pg.query(sql, params as unknown[])).rows as never[] }),
      exec: async (sql) => { await pg.exec(sql); },
      transaction: async (fn) => fn(db),
      close: async () => { await pg.close(); },
    };
    try {
      await migrate(db, all.slice(0, idx));
      for (const e of ['a@x.co', 'b@x.co', 'c@x.co']) {
        const u = (await db.query<{ id: string }>('insert into users (email) values ($1) returning id::text as id', [e])).rows[0]!.id;
        await db.query(
          `insert into birth_profiles (user_id, subject, label, birth_date, birth_time_accuracy) values ($1, 'self', 'Deneme', '1985-04-01', 'unknown')`, [u]);
      }
      await migrate(db, all);
      const users = (await db.query<{ c: string }>('select poseidon_id as c from users')).rows.map((r) => r.c);
      const refs = (await db.query<{ c: string }>('select reference_code as c from birth_profiles')).rows.map((r) => r.c);
      assert.equal(users.length, 3);
      for (const c of users) assert.match(c, USER_CODE);
      for (const c of refs) assert.match(c, REF_CODE);
      assert.equal(new Set(users).size, 3);
      assert.equal(new Set(refs).size, 3);
      const fresh = (await db.query<{ c: string }>("insert into users (email) values ('d@x.co') returning poseidon_id as c")).rows[0]!.c;
      assert.match(fresh, USER_CODE);
      await assert.rejects(db.query('update users set poseidon_id = $1 where poseidon_id <> $1', [users[0]]), /unique|duplicate/i);
      await assert.rejects(db.query("update users set poseidon_id = 'PA-aaaaaaaa' where email = 'd@x.co'"), /check|users_poseidon_id/i);
      const kinds = (await db.query<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'consents_kind'")).rows[0]?.def ?? '';
      assert.match(kinds, /early_performance/);
    } finally {
      await db.close();
    }
  });
});
