import { processAppleRevocations } from '../auth/apple-account.ts';
import { createAppleSiwa } from '../auth/apple-siwa.ts';
import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import type { FastifyBaseLogger } from 'fastify';

import { EMAIL_CODE_TTL_MS } from '../auth/email-codes.ts';
import { emailSenderFromConfig } from '../auth/email-config.ts';
import { processInactiveAccounts } from './inactive-accounts.ts';
import { purgeExpired } from './maintenance.ts';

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
  // Gizlilik politikası §7: 2 yıl hareketsiz hesaplara bildirim, bildirimden 30 gün sonra silme (inactive-accounts.ts).
  // Apple iptalleri aşağıdaki adımda işlenir (silinen hesapların iptalleri de kuyrukta).
  if (config.AUTH_SECRET) {
    const cliLog = { warn: (_o: unknown, m?: string) => console.warn(m ?? ''), info: () => undefined } as unknown as FastifyBaseLogger;
    const { sender } = emailSenderFromConfig(config, () => cliLog, Math.round(EMAIL_CODE_TTL_MS / 60_000));
    const h = await processInactiveAccounts(db, sender, config.AUTH_SECRET, new Date());
    console.log(`Hareketsiz hesaplar: ${h.notified} bildirim gönderildi, ${h.notifyFailed} gönderilemedi (yarın yeniden), ${h.noEmail} e-postasız hesap (silinmedi), ${h.deleted} hesap silindi.${h.senderMissing ? ' E-posta göndericisi yok: bildirim adımı atlandı.' : ''}`);
    if (h.notifyFailed) process.exitCode = 2;
  } else {
    console.warn('AUTH_SECRET yok: hareketsiz hesap adımı atlandı (silme ispat kaydı için gerekli).');
  }
  // H-14: ertelenmiş Apple yetki iptalleri
  if (config.APPLE_TEAM_ID && config.APPLE_SIWA_KEY_ID && config.APPLE_SIWA_PRIVATE_KEY_FILE && config.AUTH_SECRET) {
    const siwa = createAppleSiwa({ teamId: config.APPLE_TEAM_ID, keyId: config.APPLE_SIWA_KEY_ID, privateKeyPath: config.APPLE_SIWA_PRIVATE_KEY_FILE, clientId: config.APPLE_BUNDLE_ID });
    const a = await processAppleRevocations(db, siwa, config.AUTH_SECRET, new Date());
    console.log(`Apple iptalleri: ${a.revoked} iptal edildi, ${a.retrying} yeniden denenecek, ${a.dropped} düşürüldü.`);
    if (a.dropped) process.exitCode = 2;
  }
} catch (err) {
  console.error('Temizlik başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
