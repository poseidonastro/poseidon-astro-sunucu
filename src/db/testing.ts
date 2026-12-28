import { PGlite, type Transaction } from '@electric-sql/pglite';

import { migrate } from './migrate.ts';
import type { Db, QueryResult } from './types.ts';

type PgliteLike = Pick<PGlite, 'query' | 'exec'> | Transaction;

function wrap(conn: PgliteLike, root: PGlite | null): Db {
  const db: Db = {
    async query<Row>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<Row>> {
      const res = await conn.query<Row>(sql, params as unknown[]);
      return { rows: res.rows };
    },
    async exec(sql: string): Promise<void> {
      await conn.exec(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (!root) return fn(db); // zaten bir işlemin içindeyiz
      return root.transaction((tx) => fn(wrap(tx, null)));
    },
    async close(): Promise<void> {
      if (root) await root.close();
    },
  };
  return db;
}

/** Testler için bellekte, migration'ları uygulanmış, gerçek bir PostgreSQL 18 (PGlite). Docker gerektirmez. */
export async function createTestDb(): Promise<Db> {
  const pglite = new PGlite();
  const db = wrap(pglite, pglite);
  await migrate(db);
  return db;
}

/** K121 testleri dışında: onay bekleyen yakın profillerini, profil sahibi onay sayfasında onay vermiş gibi işaretler. */
export async function approveRelatedProfiles(db: Db): Promise<void> {
  await db.query(`update birth_profiles set consent_status = 'onaylandi', consent_version = 'test', consent_at = now(), consent_pending_since = null
                   where consent_status = 'bekliyor'`);
}

/**
 * 28.12.2026'dan önceki onay akışını (eski kayıtlar) sınamak için: yakın profilini doğrudan veritabanında "onay bekliyor"a çeker.
 * Yeni yakın profilleri artık onay beklemez (migration 0054); /onay sayfası yalnız bu eski durumdaki kayıtlar için çalışır.
 */
export async function markRelatedPending(db: Db, publicId: string, since: Date): Promise<void> {
  await db.query(`update birth_profiles set consent_status = 'bekliyor', consent_pending_since = $2, consent_at = null
                   where public_id = $1 and subject = 'other'`, [publicId, since]);
}
