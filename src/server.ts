import { usageRecorder } from './usage/usage.ts';
import type { FastifyInstance } from 'fastify';

import { buildApp } from './app.ts';
import { EMAIL_CODE_TTL_MS } from './auth/email-codes.ts';
import { emailSenderFromConfig } from './auth/email-config.ts';
import { createAppleSiwa } from './auth/apple-siwa.ts';
import { createAppleVerifier, createGoogleVerifier } from './auth/oidc.ts';
import type { AuthDeps } from './auth/routes.ts';
import { reviewLoginFromEnv } from './auth/review-login.ts';
import type { StoreClients } from './billing/store-types.ts';
import { createStoresFromConfig } from './billing/stores-config.ts';
import { setPremiumPromo } from './billing/entitlements.ts';
import { loadConfig, splitList } from './config.ts';
import { createPgDb } from './db/pg.ts';
import { legalContactFromConfig } from './privacy/legal-contact.ts';
import { ephemerisVersion, initEphemeris } from './ephemeris/swiss.ts';

const config = loadConfig();
setPremiumPromo(config.PREMIUM_PROMO_UNTIL ?? null);
// Yasal metinlerdeki adres/telefon (üretimde zorunlu; eksikse loadConfig zaten durdurur).
const legalContact = legalContactFromConfig(config);
const db = config.DATABASE_URL ? createPgDb(config.DATABASE_URL) : null;

let app: FastifyInstance;

// Giriş uç noktaları yalnızca veritabanı ve AUTH_SECRET varsa etkinleşir.
// E-posta (K120): SMTP_HOST varsa SMTP (Türkiye), yoksa RESEND_API_KEY varsa Resend. Hiçbiri yoksa geliştirmede kod loga yazılır, üretimde başlatma hatası verir.
const auth: AuthDeps | undefined =
  db && config.AUTH_SECRET
    ? {
        db,
        secret: config.AUTH_SECRET,
        sessionTtlDays: config.SESSION_TTL_DAYS,
        rememberTtlDays: config.SESSION_REMEMBER_DAYS,
        sessionMaxDays: config.SESSION_MAX_DAYS,
        profileLimits: { free: config.PROFILE_LIMIT_FREE, premium: Math.max(config.PROFILE_LIMIT_PREMIUM, config.PROFILE_LIMIT_FREE) },
        emailSender: emailSenderFromConfig(config, () => app.log, Math.round(EMAIL_CODE_TTL_MS / 60_000)).sender,
        google: createGoogleVerifier({ audiences: splitList(config.GOOGLE_CLIENT_IDS) }),
        apple: createAppleVerifier({ audiences: splitList(config.APPLE_CLIENT_IDS) }),
        now: () => new Date(),
        usage: usageRecorder(config.USAGE_TRACKING, () => new Date()),
        webOrigins: splitList(config.WEB_APP_ORIGINS),
        adminEmails: splitList(config.ADMIN_EMAILS).map((e) => e.toLowerCase()),
        adminIps: splitList(config.ADMIN_ALLOWED_IPS),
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
  legalContact,
  legalEnPublished: config.LEGAL_EN_PUBLISHED,
};
app = buildApp(auth ? { config, auth, stores, ...hardening, appUpdate: { minAndroid: config.MIN_APP_BUILD_ANDROID, minIos: config.MIN_APP_BUILD_IOS, iosStoreUrl: config.IOS_APP_STORE_URL,
  latestAndroid: { build: config.LATEST_APP_BUILD_ANDROID, note: config.LATEST_APP_NOTE_ANDROID },
  latestIos: { build: config.LATEST_APP_BUILD_IOS, note: config.LATEST_APP_NOTE_IOS } } } : { config, ...hardening });
app.log.info({ swissEphemeris: ephemerisVersion() }, 'efemeris hazır');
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
} catch (err) {
  app.log.error({ err }, 'sunucu başlatılamadı');
  process.exit(1);
}
