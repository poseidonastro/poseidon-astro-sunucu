import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { reconcileStoreSubscriptions } from './reconcile.ts';
import { createStoresFromConfig } from './stores-config.ts';

// Mağaza ile günlük uzlaştırma (H-15). Sunucuda günde bir zamanlanmış görev olarak çalışır (F4-01):
//   npm run uzlastir
// Çıkış kodu: mağazaya ulaşılamayan ya da bulunamayan kayıt varsa 2 (izleme uyarısı için), aksi hâlde 0.
const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil.');
  process.exit(1);
}
const db = createPgDb(config.DATABASE_URL, 2);
try {
  const stores = createStoresFromConfig(config);
  if (!stores.apple && !stores.google) console.warn('Hiçbir mağaza yapılandırılmamış; yalnızca sayım yapılır.');
  const s = await reconcileStoreSubscriptions(db, stores, new Date());
  console.log(
    `Uzlaştırma: denetlenen ${s.checked}, değişen ${s.changed}, onaylanan ${s.acknowledged}, ` +
      `ulaşılamayan ${s.unavailable}, bulunamayan ${s.failed}, yapılandırılmamış mağaza ${s.skipped}`,
  );
  if (s.unavailable || s.failed) process.exitCode = 2;
} catch (err) {
  console.error('Uzlaştırma başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
