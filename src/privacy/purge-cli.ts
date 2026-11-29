import { processAppleRevocations } from '../auth/apple-account.ts';
import { createAppleSiwa } from '../auth/apple-siwa.ts';
import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { purgeExpired } from './maintenance.ts';
import { processFileDeletions } from '../rectification/documents.ts';
import { createRectStorage } from '../rectification/storage.ts';

// Veri minimizasyonu temizliği. Günde bir kez zamanlanmış görevle çalıştırılması önerilir.
const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil.');
  process.exit(1);
}
const db = createPgDb(config.DATABASE_URL, 1);
try {
  const r = await purgeExpired(db, new Date());
  console.log(`Temizlik tamam: ${r.emailCodes} e-posta kodu, ${r.sessions} oturum, ${r.deletionRecords} süresi dolmuş silme kaydı, ${r.nonces} tek kullanımlık değer, ${r.pushTokens} eski bildirim jetonu silindi.`);
  // H-14: ertelenmiş Apple yetki iptalleri
  if (config.APPLE_TEAM_ID && config.APPLE_SIWA_KEY_ID && config.APPLE_SIWA_PRIVATE_KEY_FILE && config.AUTH_SECRET) {
    const siwa = createAppleSiwa({ teamId: config.APPLE_TEAM_ID, keyId: config.APPLE_SIWA_KEY_ID, privateKeyPath: config.APPLE_SIWA_PRIVATE_KEY_FILE, clientId: config.APPLE_BUNDLE_ID });
    const a = await processAppleRevocations(db, siwa, config.AUTH_SECRET, new Date());
    console.log(`Apple iptalleri: ${a.revoked} iptal edildi, ${a.retrying} yeniden denenecek, ${a.dropped} düşürüldü.`);
    if (a.dropped) process.exitCode = 2;
  }
  // Rektifikasyon: silinen hesapların özel depodaki dosyaları (denetçi R2)
  const f = await processFileDeletions(db, createRectStorage(config.RECT_STORAGE_DIR));
  console.log(`Rektifikasyon dosyaları: ${f.removed} başvuru klasörü silindi, ${f.failed} başarısız.`);
  if (f.failed) process.exitCode = 2;
} catch (err) {
  console.error('Temizlik başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
