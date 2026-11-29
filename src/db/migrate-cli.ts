import { loadConfig } from '../config.ts';
import { migrate } from './migrate.ts';
import { createPgDb } from './pg.ts';

const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil. backend/.env dosyasını .env.example üzerinden oluşturun.');
  process.exit(1);
}

const db = createPgDb(config.DATABASE_URL, 1);
try {
  const applied = await migrate(db);
  console.log(applied.length ? `Uygulanan migration'lar: ${applied.join(', ')}` : 'Veritabanı güncel; bekleyen migration yok.');
} catch (err) {
  console.error('Migration başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
