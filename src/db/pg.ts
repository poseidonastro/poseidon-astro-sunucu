import pg from 'pg';

import type { Db, QueryResult } from './types.ts';

type Queryable = Pick<pg.PoolClient, 'query'>;

function wrap(client: Queryable, inTransaction: boolean, pool: pg.Pool | null): Db {
  const db: Db = {
    async query<Row>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<Row>> {
      const res = await client.query(sql, params as unknown[]);
      return { rows: res.rows as Row[] };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (inTransaction) return fn(db);
      if (!pool) throw new Error('İşlem için bağlantı havuzu gerekli.');
      const conn = await pool.connect();
      try {
        await conn.query('begin');
        const result = await fn(wrap(conn, true, null));
        await conn.query('commit');
        return result;
      } catch (err) {
        await conn.query('rollback');
        throw err;
      } finally {
        conn.release();
      }
    },
    async close(): Promise<void> {
      if (pool) await pool.end();
    },
  };
  return db;
}

/** Üretim / yerel Docker veritabanı bağlantısı. */
export function createPgDb(connectionString: string, max = 10): Db {
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 30_000 });
  return wrap(pool, false, pool);
}
