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
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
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
  /** Yalnızca geliştirme: giriş kodlarının ayrıca yazılacağı dosya (uçtan uca test). Üretimde dev gönderici zaten çalışmaz. */
  DEV_EMAIL_OUTBOX: z.string().min(1).optional(),
  /** Resend API anahtarı (yalnızca gönderme yetkili). Verilirse giriş kodları Resend ile gönderilir; üretimde zorunlu. */
  RESEND_API_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().startsWith('re_', 'RESEND_API_KEY "re_" ile başlamalı').optional(),
  ),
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
   * Rektifikasyon modülü özellik bayrağı (rectification_enabled; ödeme ve hukuki uyumluluk revizyonu §5, 29.11.2026).
   * Varsayılan KAPALI: ilk genel yayında yeni başvuru, satın alma, olay/gönderim uçları 403; hesap kuyruğu ve rektifikasyon
   * bildirimleri çalışmaz. Mevcut kayıtlar silinmez; okuma, dışa aktarma ve silme sürer. Yalnız "true" ya da "1" açar.
   */
  RECTIFICATION_ENABLED: z.preprocess((v) => v === 'true' || v === '1', z.boolean()).default(false),
  /**
   * Zorunlu güncelleme (29.11.2026 kullanıcı kararı): desteklenen en düşük mağaza yapı numarası (Android versionCode,
   * iOS buildNumber). Uygulamanın yapı numarası bundan küçükse açılışta yalnız "Güncelle" ekranı gösterilir. 0 = kapalı.
   */
  MIN_APP_BUILD_ANDROID: z.coerce.number().int().min(0).default(0),
  MIN_APP_BUILD_IOS: z.coerce.number().int().min(0).default(0),
  /** App Store sayfası (uygulama yayımlanınca, ör. https://apps.apple.com/app/id123). Yoksa iOS güncelleme ekranında bağlantı olmaz. */
  IOS_APP_STORE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** Rektifikasyon belgelerinin özel klasörü (teknik dosyalar, sonuç PDF'leri; herkese açık değil, yedeğe dahil; K63). */
  RECT_STORAGE_DIR: z.string().min(1).default('data/rektifikasyon'),
  /** Rektifikasyon sonuç PDF'i en büyük boyutu (MB, §38). */
  RECT_MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(25),
  /** Yeni rektifikasyon başvurusu bildiriminin gideceği yönetici adresi (§33). Yoksa bildirim bekler, gönderilmez. */
  RECT_ADMIN_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.email().optional()),
  /** Yönetici paneli adresi (e-postadaki bağlantı), ör. https://api.poseidonastro.com/yonetim */
  ADMIN_PANEL_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** K70: mobil anlık bildirim (Expo Push) gönderimi. Kapalıyken bildirimler yalnız uygulama içi ve e-posta; push satırları bekler. */
  PUSH_ENABLED: z.preprocess((v) => v === 'true' || v === '1', z.boolean()).default(false),
  /** Expo erişim anahtarı (gizli; yalnız sunucuda). PUSH_ENABLED=true iken zorunlu; Expo'da "Enhanced push security" açılır (B2). */
  EXPO_ACCESS_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(20).optional()),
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
  // K70/B2: push açıkken Expo erişim anahtarı zorunlu (Expo'da "Enhanced push security" açık olmalı; jeton tek başına gönderime yetmez)
  if (parsed.data.PUSH_ENABLED && !parsed.data.EXPO_ACCESS_TOKEN) {
    throw new Error('Geçersiz ortam yapılandırması: PUSH_ENABLED=true iken EXPO_ACCESS_TOKEN gerekli (Expo hesabında Enhanced push security açılmalı).');
  }
  return parsed.data;
}
