import { LOCALE_HEADER, parseLocale, registerLocale } from './i18n/locale.ts';
import { registerFunnelRoutes } from './usage/funnel.ts';
import { registerUsageHook } from './usage/usage.ts';
import Fastify, { type FastifyInstance } from 'fastify';

import { logSerializers } from './log-serializers.ts';
import { registerAstrologyRoutes } from './astrology/routes.ts';
import { registerMemberRoutes } from './admin/members.ts';
import { registerAdminRoutes } from './admin/routes.ts';
import { registerAuthRoutes, type AuthDeps } from './auth/routes.ts';
import { registerBillingRoutes } from './billing/routes.ts';
import type { StoreClients } from './billing/store-types.ts';
import type { AppConfig } from './config.ts';
import type { LegalContact } from './privacy/legal-contact.ts';
import { registerInterpretationRoutes } from './interpretation/routes.ts';
import { registerNumerologyRoutes } from './numerology/routes.ts';
import { registerPlaceRoutes } from './places/routes.ts';
import { registerPrivacyRoutes } from './privacy/routes.ts';
import { registerProfileRoutes } from './profiles/routes.ts';
import { registerFriendRoutes } from './friends/routes.ts';
import { registerAccountDeletionPage } from './web/account-deletion-page.ts';
import { registerPrivacyPolicyPage } from './web/privacy-policy-page.ts';
import { registerTermsPage } from './web/terms-page.ts';
import { registerPreContractPage } from './web/pre-contract-page.ts';
import { registerSourceCodePage } from './web/source-code-page.ts';
import { registerSupportRoutes } from './support/routes.ts';
import { registerSupportPage } from './web/support-page.ts';
import { registerConsentPage } from './profiles/consent.ts';
import { DEFAULT_RATE_LIMIT, RATE_LIMITED_MESSAGE, RATE_LIMITED_MESSAGE_EN, registerSecurity, type RateLimitOptions } from './security.ts';

/** Genel hata yanıtlarının dili: hız sınırı ve 404 dil kancasından önce çalışabildiği için doğrudan başlıktan okunur. */
const enIstek = (request: { headers: Record<string, unknown> }): boolean => parseLocale(request.headers[LOCALE_HEADER]) === 'en';

export const SERVICE_NAME = 'poseidon-astro-api';
export const API_VERSION = '0.1.0';

type AppLatest = { readonly build: number; readonly note?: string | undefined };

export type BuildAppOptions = {
  readonly config: Pick<AppConfig, 'LOG_LEVEL' | 'APP_TIME_ZONE'>;
  /** Verilirse giriş ve oturum uç noktaları etkinleşir (veritabanı gerekir). */
  readonly auth?: AuthDeps;
  /** Mağaza doğrulama istemcileri (K26-A). Verilmezse satın alma uç noktaları 503 döner. */
  readonly stores?: StoreClients;
  /** Zorunlu güncelleme: desteklenen en düşük yapı numaraları (0 = kapalı) ve iOS mağaza bağlantısı. Verilmezse kapalı. */
  readonly appUpdate?: { readonly minAndroid: number; readonly minIos: number; readonly iosStoreUrl?: string | undefined;
    /** Kapatılabilen uyarı: mağazada yayında olan son yapı (0 = kapalı) ve yenilik metni. */
    readonly latestAndroid?: AppLatest; readonly latestIos?: AppLatest };
  /** IP başına istek sınırı. Varsayılan açık; false yalnızca testlerde kullanılır. */
  readonly rateLimit?: RateLimitOptions | false;
  /** Ters vekil (load balancer) arkasında gerçek istemci IP'si için güvenilen vekil sayısı. 0 = doğrudan bağlantı. */
  readonly trustProxyHops?: number;
  /** CORS izinli kaynaklar; boşsa CORS kapalı. */
  readonly corsOrigins?: readonly string[];
  /**
   * Yasal metinlerdeki satıcı / veri sorumlusu adresi ve telefonu (LEGAL_CONTACT_*; server.ts legalContactFromConfig ile verir,
   * üretimde eksikse sunucu başlamaz). Verilmezse geliştirme yer tutucusu (testler).
   */
  readonly legalContact?: LegalContact;
  /**
   * H20: İngilizce Kullanım Koşulları ve Gizlilik Politikası (GET /kosullar?lang=en, /gizlilik?lang=en) yayımlandı mı
   * (LEGAL_EN_PUBLISHED). Verilmezse false: iki rota yalnız Türkçe sayfayı döner.
   */
  readonly legalEnPublished?: boolean;
};

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { config } = options;

  const app = Fastify({
    // Günlükte sorgu dizgisi yazılmaz (log-serializers.ts).
    logger: config.LOG_LEVEL === 'silent' ? false : { level: config.LOG_LEVEL, serializers: logSerializers },
    bodyLimit: 64 * 1024,
    // Yalnızca en yakın N vekile güvenilir; X-Forwarded-For sahteciliğiyle sınır aşılamasın.
    trustProxy: (_address: string, hop: number) => hop < (options.trustProxyHops ?? 0),
  });

  // Tüm beklenmeyen hatalar tek biçimde ve Türkçe döner; ayrıntı yalnızca loga yazılır.
  app.setErrorHandler((error: unknown, request, reply) => {
    const code =
      typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
    const status = code >= 400 && code < 600 ? code : 500;
    if (status === 429) {
      const retry = typeof error === 'object' && error !== null && 'retryAfterSeconds' in error ? error.retryAfterSeconds : undefined;
      return reply.status(429).send({ error: 'RATE_LIMITED', message: enIstek(request) ? RATE_LIMITED_MESSAGE_EN : RATE_LIMITED_MESSAGE, retryAfterSeconds: retry });
    }
    if (status >= 500) request.log.error({ err: error }, 'beklenmeyen hata');
    return reply.status(status).send({
      error: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
      message: enIstek(request)
        ? (status >= 500 ? 'An unexpected error occurred.' : 'The request could not be processed.')
        : (status >= 500 ? 'Beklenmeyen bir hata oluştu.' : 'İstek işlenemedi.'),
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({ error: 'NOT_FOUND', message: enIstek(request) ? 'Not found.' : 'Kaynak bulunamadı.' }),
  );

  // İngilizce sürüm: istek dili (x-poseidon-lang; yoksa Türkçe).
  registerLocale(app);

  // Güvenlik eklentileri önce yüklenir; tüm rotalar alt kapsamda tanımlanır ki eklentiler hepsine uygulansın.
  registerSecurity(app, options.rateLimit ?? DEFAULT_RATE_LIMIT, options.corsOrigins ?? []);
  void app.register(async (scope) => registerRoutes(scope, options));

  return app;
}

function registerRoutes(app: FastifyInstance, options: BuildAppOptions): void {
  const { config } = options;

  app.get('/health', async () => ({
    status: 'ok',
    service: SERVICE_NAME,
    version: API_VERSION,
  }));

  const update = options.appUpdate;
  const latest = (l?: AppLatest) => ({ yapi: l?.build ?? 0, metin: l?.build ? l.note ?? null : null });
  const guncelleme = {
    enAzSurum: { android: update?.minAndroid ?? 0, ios: update?.minIos ?? 0 },
    magaza: { ios: update?.iosStoreUrl ?? null },
    sonSurum: { android: latest(update?.latestAndroid), ios: latest(update?.latestIos) },
  };
  /**
   * Genel istemci yapılandırması (oturumsuz): uygulama zorunlu güncelleme sınırını (enAzSurum: yapı numarası; 0 = kapalı)
   * ve kapatılabilen yeni sürüm uyarısını (sonSurum; 0 = kapalı) buradan okur. Yayındaki sürümler sonSurum'u yok sayar.
   */
  app.get('/v1/config', async (_request, reply) => {
    void reply.header('cache-control', 'public, max-age=300');
    return { guncelleme };
  });

  if (options.auth) {
    registerAuthRoutes(app, options.auth);
    registerAdminRoutes(app, options.auth);
    registerMemberRoutes(app, options.auth);
    registerProfileRoutes(app, options.auth, config.APP_TIME_ZONE);
    if (options.auth.usage) registerUsageHook(app, options.auth.db, options.auth.usage);
    // Satın alma hunisi olayları (24.12.2026): takip kapalıyken de uç nokta 204 döner, kayıt yazılmaz.
    registerFunnelRoutes(app, options.auth);
    registerPrivacyRoutes(app, options.auth);
    // F4-02: Google Play hesap silme bağlantısı (uygulama yüklenmeden erişilebilir web sayfası).
    registerAccountDeletionPage(app, options.legalEnPublished ?? false);
    // Gizlilik Politikası ve KVKK Aydınlatma Metni (avukat onaylı, 01.12.2026).
    registerPrivacyPolicyPage(app, options.legalContact, options.legalEnPublished ?? false);
    // Kullanım Koşulları ve Abonelik Sözleşmesi (avukat imzalı metin 29.11.2026).
    registerTermsPage(app, options.legalEnPublished ?? false);
    // Mesafeli sözleşme ön bilgilendirme formu (avukat onaylı, 01.12.2026) ve uygulama için satıcı bilgileri.
    registerPreContractPage(app, options.legalContact);
    registerSourceCodePage(app);
    // Destek ve tanıtım sayfası (App Store destek adresi; www kök adresi de buraya yönlenir)
    registerSupportPage(app, options.legalEnPublished ?? false);
    // Destek Merkezi talep sistemi (04.12.2026): talep oluşturma, takip, yönetim paneli
    registerSupportRoutes(app, options.auth);
    // K121: yakın profili açık rıza sayfası (/onay/:anahtar); K7: İngilizce sayfa yasal metne LEGAL_EN_PUBLISHED'a göre bağlanır
    registerConsentPage(app, options.auth, { legalEnPublished: options.legalEnPublished ?? false });
    registerPlaceRoutes(app, options.auth);
    // Arkadaşlarım (09.12.2026): karşılıklı, açık rızalı harita paylaşımı; arkadaş sinastrisi astrology/routes.ts içinde
    registerFriendRoutes(app, options.auth, config.APP_TIME_ZONE);
    registerAstrologyRoutes(app, options.auth, config.APP_TIME_ZONE);
    registerInterpretationRoutes(app, options.auth, {}, config.APP_TIME_ZONE);
    registerNumerologyRoutes(app, options.auth, config.APP_TIME_ZONE);
    registerBillingRoutes(app, options.auth, options.stores ?? { apple: null, google: null }, options.legalContact);
  }
}
