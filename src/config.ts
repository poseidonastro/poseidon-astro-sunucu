import { z } from 'zod';

/**
 * Ortam değişkenleri tek yerde, tipli olarak okunur. Eksik veya hatalı
 * değerde uygulama açıklayıcı bir hatayla başlamaz.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Kullanıcıya gösterilen "bugün" hesabı için saat dilimi (gelecek tarih kontrolü). */
  APP_TIME_ZONE: z.string().default('Europe/Istanbul'),
  /** Verilmezse API veritabanısız modda çalışır (giriş uç noktaları kapalı). */
  DATABASE_URL: z.string().url().optional(),
  /** E-posta kodlarının HMAC anahtarı. En az 32 karakter, rastgele. Giriş için zorunlu. */
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET en az 32 karakter olmalı').optional(),
  /** 28.12.2026 kullanıcı kararı: oturum süresiz (çıkış yapılana kadar açık). 36500 gün = pratikte süre yok. */
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(36500).default(36500),
  /** "Beni hatırla" seçili oturumun kayan süresi (gün; son kullanımdan itibaren). Gizlilik politikası §7'deki süreyle aynı olmalı. */
  SESSION_REMEMBER_DAYS: z.coerce.number().int().min(1).max(36500).default(36500),
  /** Oturumun açılıştan itibaren mutlak üst ömrü (gün); kayan uzatma aşamaz (kullanıcı kararı 06.12.2026: 3 ayda bir yeniden kod). */
  SESSION_MAX_DAYS: z.coerce.number().int().min(1).max(36500).default(36500),
  /** K104: toplam doğum profili sınırları (1 kişisel + ek profiller). Kodda sabit değil; sunucu yapılandırmasıyla değişir. */
  PROFILE_LIMIT_FREE: z.coerce.number().int().min(1).max(100).default(5),
  PROFILE_LIMIT_PREMIUM: z.coerce.number().int().min(1).max(500).default(20),
  /** Google OAuth istemci kimlikleri (iOS, Android, web), virgülle ayrılmış. */
  GOOGLE_CLIENT_IDS: z.string().default(''),
  /** Apple "Services ID" / uygulama paket kimlikleri, virgülle ayrılmış. */
  APPLE_CLIENT_IDS: z.string().default(''),
  /**
   * Mağaza satın alma doğrulaması (K26-A). Anahtar dosyaları depoya girmez; sunucuda gizli dosya olarak durur.
   * Apple için KEY_ID + ISSUER_ID + PRIVATE_KEY_FILE birlikte verilince, Google için SERVICE_ACCOUNT_FILE + RTDN ayarları
   * birlikte verilince ilgili mağaza etkinleşir; eksikse uç noktalar 503 döner.
   */
  APPLE_BUNDLE_ID: z.string().default('com.poseidonastro.app'),
  /** Canlı sunucuda açıkça verilmelidir (Production); Production, App Review için Sandbox'ı da dener. */
  APPLE_IAP_ENVIRONMENT: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['Sandbox', 'Production']).optional()),
  APPLE_IAP_KEY_ID: z.string().optional(),
  APPLE_IAP_ISSUER_ID: z.string().optional(),
  APPLE_IAP_PRIVATE_KEY_FILE: z.string().optional(),
  /** App Store Connect'teki sayısal uygulama kimliği; Production ortamında zorunlu. */
  APPLE_APP_APPLE_ID: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().positive().optional()),
  GOOGLE_PLAY_PACKAGE: z.string().default('com.poseidonastro.app'),
  GOOGLE_PLAY_SERVICE_ACCOUNT_FILE: z.string().optional(),
  /** Pub/Sub push aboneliğinin kitlesi (audience) ve push isteğini imzalayan hizmet hesabı. */
  GOOGLE_RTDN_AUDIENCE: z.string().optional(),
  GOOGLE_RTDN_SERVICE_ACCOUNT: z.string().optional(),
  /** Apple ile giriş sunucu anahtarı (H-14: hesap silinince Apple yetkisinin iptali). Üçü birlikte verilince etkinleşir. */
  APPLE_TEAM_ID: z.string().optional(),
  APPLE_SIWA_KEY_ID: z.string().optional(),
  APPLE_SIWA_PRIVATE_KEY_FILE: z.string().optional(),
  /** IP başına dakikada genel istek sınırı ve giriş (/v1/auth/*) istekleri için ayrı sınır. */
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(120),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).max(1_000).default(10),
  /** Ters vekil (load balancer) sayısı. Doğrudan internete açık sunucuda 0 kalmalı; yanlış değer IP sahteciliğine açar. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  /** Tarayıcıdan erişime izin verilen kaynaklar (virgülle). Boş: CORS kapalı. Joker kabul edilmez. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .refine((v) => !v.split(',').some((o) => o.trim() === '*'), 'CORS_ORIGINS içinde * kullanılamaz'),
  /** Web sitesi kökenleri (virgülle, ör. https://www.poseidonastro.com). Bu kökenlerden yeni hesap açılmaz (04.12.2026). */
  WEB_APP_ORIGINS: z.string().default(''),
  /** Yönetim paneline girebilecek hesapların e-posta adresleri (virgülle). Kişisel veri: yalnız sunucu ortamında. Boşsa panel kapalı. */
  ADMIN_EMAILS: z.string().default(''),
  /** Üye e-posta listesine erişebilecek IP'ler / aralıklar (virgülle, ör. 203.0.113.5/32). Kişisel veri: yalnız sunucu ortamında. Boşsa liste kapalı. */
  ADMIN_ALLOWED_IPS: z.string().default(''),
  /** Yalnızca geliştirme: giriş kodlarının ayrıca yazılacağı dosya (uçtan uca test). Üretimde dev gönderici zaten çalışmaz. */
  DEV_EMAIL_OUTBOX: z.string().min(1).optional(),
  /** Resend API anahtarı (yalnızca gönderme yetkili). Verilirse giriş kodları Resend ile gönderilir; üretimde zorunlu. */
  RESEND_API_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().startsWith('re_', 'RESEND_API_KEY "re_" ile başlamalı').optional(),
  ),
  /**
   * SMTP (K120, 30.11.2026: Türkiye'deki SMTP hizmeti). SMTP_HOST verilirse e-postalar SMTP ile gönderilir ve Resend kullanılmaz.
   * 587: STARTTLS zorunlu (SMTP_SECURE=false); 465: doğrudan TLS (SMTP_SECURE=true). Parola yalnız sunucu ortamında.
   */
  SMTP_HOST: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(3).optional()),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.preprocess((v) => (v === undefined || v === '' ? false : v === 'true' || v === true), z.boolean()),
  SMTP_USER: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  SMTP_PASS: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  /** K123: true ise SMTP_HOST aynı sunucudaki yerel aktarıcıdır (Postfix); kullanıcı/parola ve STARTTLS gerekmez. */
  SMTP_LOCAL_RELAY: z.preprocess((v) => (v === undefined || v === '' ? false : v === 'true' || v === true), z.boolean()),
  /** Profil kullanım takibi (talimat 02.12.2026). Varsayılan kapalı; açılınca usage_events'e olay yazılır (yalnız sayım, kişisel içerik yok). */
  /** Herkese Premium tanıtım döneminin bitişi (ISO tarih-saat). Boşsa kapalı. */
  PREMIUM_PROMO_UNTIL: z.preprocess((v) => (v === undefined || v === '' ? undefined : v), z.coerce.date().optional()),
  USAGE_TRACKING: z.preprocess((v) => (v === undefined || v === '' ? false : v === 'true' || v === true), z.boolean()),
  /** Gönderen adresi. Alan adı Resend'de doğrulanana kadar yalnızca onboarding@resend.dev çalışır. */
  EMAIL_FROM: z.string().min(3).default('Poseidon Astro <onboarding@resend.dev>'),
  /** Mağaza inceleme hesabı (K82-A): tek adres ve sabit 6 haneli kod. İkisi birlikte verilir; yalnız sunucu ortamında. */
  REVIEW_LOGIN_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.email().optional()),
  REVIEW_LOGIN_CODE: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{6}$/, 'REVIEW_LOGIN_CODE 6 haneli rakam olmalı').optional()),
  /** Yanıt adresi (destek). Yalnızca bu adresin gelen kutusu/yönlendirmesi kurulduysa verilir; boşsa "yanıt verilmez" yazılır. */
  EMAIL_REPLY_TO: z.preprocess((v) => (v === '' ? undefined : v), z.email().optional()),
  /** Swiss Ephemeris veri dosyaları klasörü. Verilmezse backend/ephe. */
  EPHE_PATH: z.string().min(1).optional(),
  /**
   * Zorunlu güncelleme (29.11.2026 kullanıcı kararı): desteklenen en düşük mağaza yapı numarası (Android versionCode,
   * iOS buildNumber). Uygulamanın yapı numarası bundan küçükse açılışta yalnız "Güncelle" ekranı gösterilir. 0 = kapalı.
   */
  MIN_APP_BUILD_ANDROID: z.coerce.number().int().min(0).default(0),
  MIN_APP_BUILD_IOS: z.coerce.number().int().min(0).default(0),
  /**
   * Kapatılabilen "Yeni sürüm hazır" uyarısı (16.12.2026): mağazada YAYINDA olan son yapı numarası ve kısa yenilik metni.
   * 0 = kapalı. Platformlar ayrı açılır; sürüm o mağazada gerçekten yayına girmeden yazılmaz.
   */
  LATEST_APP_BUILD_ANDROID: z.coerce.number().int().min(0).default(0),
  LATEST_APP_BUILD_IOS: z.coerce.number().int().min(0).default(0),
  LATEST_APP_NOTE_ANDROID: z.string().trim().max(200).optional().transform((v) => v || undefined),
  LATEST_APP_NOTE_IOS: z.string().trim().max(200).optional().transform((v) => v || undefined),
  /** App Store sayfası (uygulama yayımlanınca, ör. https://apps.apple.com/app/id123). Yoksa iOS güncelleme ekranında bağlantı olmaz. */
  IOS_APP_STORE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /**
   * Veri sorumlusu / satıcının posta adresi ve telefonu (onaylı gizlilik politikası ve ön bilgilendirme formu §1; 01.12.2026).
   * Kişisel veri: depoya yazılmaz, yalnız sunucu .env.production'da. Üretimde zorunlu (aşağıdaki kontrol); geliştirmede
   * verilmezse sahte yer tutucu gösterilir (privacy/legal-contact.ts).
   */
  LEGAL_CONTACT_ADDRESS: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().max(300).optional()),
  LEGAL_CONTACT_PHONE: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().max(40).optional()),
  /**
   * Hukuki inceleme H20 (22.12.2026): İngilizce Kullanım Koşulları ve Gizlilik Politikası yayımlandı mı. true ise
   * GET /kosullar?lang=en ve GET /gizlilik?lang=en İngilizce metni döner (web/legal-en-pages.ts). Varsayılan false: avukat
   * onayından önce açılmaz; mobil uygulamadaki karşılığı mobile/src/legal/links.ts LEGAL_EN_PUBLISHED.
   */
  LEGAL_EN_PUBLISHED: z.preprocess((v) => (v === undefined || v === '' ? false : v === 'true' || v === true), z.boolean()),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  for (const key of ['LEGAL_CONTACT_ADDRESS', 'LEGAL_CONTACT_PHONE'] as const) {
    if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} üretimde zorunludur (yasal metinlerde satıcı / veri sorumlusu bilgisi)` });
  }
});

export function splitList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Geçersiz ortam yapılandırması: ${details}`);
  }
  return parsed.data;
}
