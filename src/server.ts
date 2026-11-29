import type { FastifyInstance } from 'fastify';

import { buildApp } from './app.ts';
import { EMAIL_CODE_TTL_MS } from './auth/email-codes.ts';
import { createDevEmailSender, createResendEmailSender } from './auth/email-sender.ts';
import { createAppleSiwa } from './auth/apple-siwa.ts';
import { createAppleVerifier, createGoogleVerifier } from './auth/oidc.ts';
import type { AuthDeps } from './auth/routes.ts';
import { reviewLoginFromEnv } from './auth/review-login.ts';
import type { StoreClients } from './billing/store-types.ts';
import { createStoresFromConfig } from './billing/stores-config.ts';
import { loadConfig, splitList } from './config.ts';
import { createPgDb } from './db/pg.ts';
import { ephemerisVersion, initEphemeris } from './ephemeris/swiss.ts';
import { RectQueue } from './rectification/calc.ts';
import { threadCompute } from './rectification/calc-thread.ts';
import { generateTechnicalDocuments } from './rectification/documents.ts';
import { createRectStorage } from './rectification/storage.ts';
import { deliverPending, deliverPush, queueAdminNotice } from './rectification/notifier.ts';
import { createExpoPushSender } from './push/expo.ts';

const config = loadConfig();
const db = config.DATABASE_URL ? createPgDb(config.DATABASE_URL) : null;

let app: FastifyInstance;

// Giriş uç noktaları yalnızca veritabanı ve AUTH_SECRET varsa etkinleşir.
// E-posta: RESEND_API_KEY varsa Resend ile gönderilir. Yoksa geliştirmede kod loga yazılır, üretimde başlatma hatası verir.
const auth: AuthDeps | undefined =
  db && config.AUTH_SECRET
    ? {
        db,
        secret: config.AUTH_SECRET,
        sessionTtlDays: config.SESSION_TTL_DAYS,
        profileLimits: { free: config.PROFILE_LIMIT_FREE, premium: Math.max(config.PROFILE_LIMIT_PREMIUM, config.PROFILE_LIMIT_FREE) },
        emailSender: config.RESEND_API_KEY
          ? createResendEmailSender({
              apiKey: config.RESEND_API_KEY,
              from: config.EMAIL_FROM,
              ...(config.EMAIL_REPLY_TO ? { replyTo: config.EMAIL_REPLY_TO } : {}),
              codeTtlMinutes: Math.round(EMAIL_CODE_TTL_MS / 60_000),
            })
          : createDevEmailSender(() => app.log, config.NODE_ENV, config.DEV_EMAIL_OUTBOX),
        google: createGoogleVerifier({ audiences: splitList(config.GOOGLE_CLIENT_IDS) }),
        apple: createAppleVerifier({ audiences: splitList(config.APPLE_CLIENT_IDS) }),
        now: () => new Date(),
        review: reviewLoginFromEnv(config.REVIEW_LOGIN_EMAIL, config.REVIEW_LOGIN_CODE),
        appleSiwa:
          config.APPLE_TEAM_ID && config.APPLE_SIWA_KEY_ID && config.APPLE_SIWA_PRIVATE_KEY_FILE
            ? createAppleSiwa({
                teamId: config.APPLE_TEAM_ID,
                keyId: config.APPLE_SIWA_KEY_ID,
                privateKeyPath: config.APPLE_SIWA_PRIVATE_KEY_FILE,
                clientId: config.APPLE_BUNDLE_ID,
              })
            : null,
      }
    : undefined;

// Mağaza doğrulaması (K26-A): yalnızca gerekli ayarların hepsi varsa etkinleşir (stores-config.ts).
const stores: StoreClients = createStoresFromConfig(config);

// Efemeris veri dosyaları yoksa sunucu hiç açılmaz (yanlış/düşük doğruluklu hesap yapmaktansa).
initEphemeris(config.EPHE_PATH);
const hardening = {
  rateLimit: { max: config.RATE_LIMIT_MAX, authMax: config.RATE_LIMIT_AUTH_MAX },
  trustProxyHops: config.TRUST_PROXY_HOPS,
  corsOrigins: splitList(config.CORS_ORIGINS),
};
// Rektifikasyon hesap kuyruğu: motor ayrı iş parçacığında; açılışta yarıda kalan hesaplar toplanır (§51, §55.5).
const rectStorage = createRectStorage(config.RECT_STORAGE_DIR);
// Revizyon §5: RECTIFICATION_ENABLED kapalıyken kuyruk hiç kurulmaz (yeni iş almaz, açılışta toparlama yapılmaz); bekleyen kayıtlar silinmez.
const rectQueue = db && config.RECTIFICATION_ENABLED ? new RectQueue(db, threadCompute(config.EPHE_PATH), () => new Date(), (id, r) => app.log.info({ rectApplication: id, result: r }, 'rektifikasyon hesabı'),
  async (appId, runId) => {
    if (!(await generateTechnicalDocuments(db, rectStorage, appId, runId, new Date()))) return;
    // §33: teknik dosyalar oluşunca yöneticiye bildirim (eksiz); gönderim hatası başvuruyu etkilemez, uzlaştırma görevinde yeniden denenir
    await queueAdminNotice(db, appId);
    if (auth) void deliverRect();
  }) : null;
// K70: push yalnız PUSH_ENABLED ile (geliştirme ve testte kapalı)
const pushSender = config.PUSH_ENABLED ? createExpoPushSender(config.EXPO_ACCESS_TOKEN) : null;
const rectNotifier = { adminEmail: config.RECT_ADMIN_EMAIL, panelUrl: config.ADMIN_PANEL_URL };
async function deliverRect(): Promise<void> {
  // Revizyon §5: bayrak kapalıyken rektifikasyon e-posta ve push bildirimleri gönderilmez (satırlar bekler, silinmez).
  if (!db || !auth || !config.RECTIFICATION_ENABLED) return;
  const r = await deliverPending(db, auth.emailSender, rectNotifier, new Date()).catch((err: unknown) => { app.log.error({ err }, 'rektifikasyon bildirimi gönderilemedi'); return null; });
  if (r && (r.sent || r.failed)) app.log.info(r, 'rektifikasyon e-posta bildirimleri');
  const p = await deliverPush(db, pushSender, new Date()).catch((err: unknown) => { app.log.error({ err }, 'rektifikasyon push bildirimi gönderilemedi'); return null; });
  if (p && (p.sent || p.failed)) app.log.info(p, 'rektifikasyon push bildirimleri');
}
app = buildApp(auth ? { config, auth, stores, ...hardening, rectificationEnabled: config.RECTIFICATION_ENABLED, appUpdate: { minAndroid: config.MIN_APP_BUILD_ANDROID, minIos: config.MIN_APP_BUILD_IOS, iosStoreUrl: config.IOS_APP_STORE_URL }, ...(rectQueue ? { rectQueue } : {}), rectAdmin: { storage: rectStorage, maxUploadBytes: config.RECT_MAX_UPLOAD_MB * 1048576, queue: rectQueue ?? undefined, deliver: deliverRect } } : { config, ...hardening });
app.log.info({ swissEphemeris: ephemerisVersion() }, 'efemeris hazır');
if (!config.RECTIFICATION_ENABLED) app.log.info('Rektifikasyon modülü kapalı (RECTIFICATION_ENABLED=false): yeni başvuru, hesap kuyruğu ve bildirimler devre dışı.');
if (!auth) app.log.warn('Veritabanı veya AUTH_SECRET yok: giriş uç noktaları kapalı.');
if (!stores.apple || !stores.google) app.log.warn({ apple: !!stores.apple, google: !!stores.google }, 'Mağaza doğrulaması eksik yapılandırıldı: ilgili satın alma uç noktaları 503 döner.');

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'kapatılıyor');
  try {
    await app.close();
    if (db) await db.close();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'kapatma sırasında hata');
    process.exit(1);
  }
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: config.HOST, port: config.PORT });
  if (rectQueue) void rectQueue.recover().catch((err: unknown) => app.log.error({ err }, 'rektifikasyon kuyruğu toparlanamadı'));
} catch (err) {
  app.log.error({ err }, 'sunucu başlatılamadı');
  process.exit(1);
}
