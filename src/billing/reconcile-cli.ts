import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { reconcileStoreSubscriptions } from './reconcile.ts';
import { createStoresFromConfig } from './stores-config.ts';
import { retryGoogleConsumes } from '../rectification/purchases.ts';
import { deliverPending, deliverPush } from '../rectification/notifier.ts';
import { createExpoPushSender } from '../push/expo.ts';
import { createResendEmailSender } from '../auth/email-sender.ts';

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
  // Rektifikasyon: Google tüketimi yarıda kalmış satın almalar (tüketilmezse 3 günde iade edilir; denetçi Ö5)
  if (stores.google) {
    const g = stores.google;
    const c = await retryGoogleConsumes(db, (pid, tok) => g.consume(pid, tok), new Date());
    console.log(`Rektifikasyon tüketimi: tamamlanan ${c.consumed}, başarısız ${c.failed}`);
    if (c.failed) process.exitCode = 2;
  }
  // Rektifikasyon e-posta bildirimleri (§33, §42): bekleyen ve yeniden denenecek olanlar
  // Revizyon §5: RECTIFICATION_ENABLED kapalıyken rektifikasyon e-posta/push bildirimleri gönderilmez (satırlar bekler).
  if (config.RECTIFICATION_ENABLED && config.RESEND_API_KEY) {
    const sender = createResendEmailSender({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM, codeTtlMinutes: 10, ...(config.EMAIL_REPLY_TO ? { replyTo: config.EMAIL_REPLY_TO } : {}) });
    const n = await deliverPending(db, sender, { adminEmail: config.RECT_ADMIN_EMAIL, panelUrl: config.ADMIN_PANEL_URL }, new Date(), 100);
    console.log(`Rektifikasyon bildirimleri: gönderilen ${n.sent}, başarısız ${n.failed}`);
  }
  // K70: bekleyen push bildirimleri
  if (config.RECTIFICATION_ENABLED && config.PUSH_ENABLED) {
    const n = await deliverPush(db, createExpoPushSender(config.EXPO_ACCESS_TOKEN), new Date(), 100);
    console.log(`Rektifikasyon push bildirimleri: gönderilen ${n.sent}, başarısız ${n.failed}`);
  }
} catch (err) {
  console.error('Uzlaştırma başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
