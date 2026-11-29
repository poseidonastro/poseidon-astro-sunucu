import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Db } from './types.ts';

export const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/;

export type Migration = { readonly version: string; readonly name: string; readonly sql: string; readonly checksum: string };

export async function loadMigrations(dir: URL = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => FILE_PATTERN.test(f)).sort();
  const seen = new Set<string>();
  const migrations: Migration[] = [];
  for (const name of files) {
    const version = name.slice(0, 4);
    if (seen.has(version)) throw new Error(`Aynı sürüm numarasıyla iki migration var: ${version}`);
    seen.add(version);
    const sql = await readFile(join(fileURLToPath(dir), name), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    migrations.push({ version, name, sql, checksum });
  }
  return migrations;
}

/**
 * Bekleyen migration'ları sırayla, her biri ayrı bir işlem içinde uygular.
 * Uygulanmış bir dosya sonradan değiştirildiyse (checksum farkı) durur: geçmiş migration'lar düzenlenmez,
 * değişiklik için yeni bir dosya eklenir.
 */
export async function migrate(db: Db, migrations?: Migration[]): Promise<string[]> {
  const list = migrations ?? (await loadMigrations());
  await db.exec(`
    create table if not exists schema_migrations (
      version    text primary key,
      name       text not null,
      checksum   text not null,
      applied_at timestamptz not null default now()
    )
  `);

  const { rows } = await db.query<{ version: string; checksum: string }>(
    'select version, checksum from schema_migrations order by version',
  );
  const applied = new Map(rows.map((r) => [r.version, r.checksum]));

  for (const m of list) {
    const checksum = applied.get(m.version);
    if (checksum !== undefined && checksum !== m.checksum) {
      throw new Error(`Uygulanmış migration değiştirilmiş: ${m.name}. Yeni bir migration dosyası ekleyin.`);
    }
  }

  const done: string[] = [];
  for (const m of list) {
    if (applied.has(m.version)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query('insert into schema_migrations (version, name, checksum) values ($1, $2, $3)', [
        m.version,
        m.name,
        m.checksum,
      ]);
    });
    done.push(m.name);
  }
  return done;
}
