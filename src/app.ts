import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';

import { logSerializers } from './log-serializers.ts';
import { registerAstrologyRoutes } from './astrology/routes.ts';
import { registerAuthRoutes, type AuthDeps } from './auth/routes.ts';
import { registerBillingRoutes } from './billing/routes.ts';
import { registerRectificationRoutes } from './rectification/routes.ts';
import { registerAdminRoutes, type AdminDeps } from './rectification/admin-routes.ts';
import type { StoreClients } from './billing/store-types.ts';
import type { AppConfig } from './config.ts';
import { calendarDateIn, parseFullDate } from './domain/full-date.ts';
import { registerInterpretationRoutes } from './interpretation/routes.ts';
import { registerNumerologyRoutes } from './numerology/routes.ts';
import { registerPlaceRoutes } from './places/routes.ts';
import { registerPrivacyRoutes } from './privacy/routes.ts';
import { registerProfileRoutes } from './profiles/routes.ts';
import { registerPushRoutes } from './push/expo.ts';
import { registerAccountDeletionPage } from './web/account-deletion-page.ts';
import { registerPrivacyPolicyPage } from './web/privacy-policy-page.ts';
import { registerTermsPage } from './web/terms-page.ts';
import { registerPreContractPage } from './web/pre-contract-page.ts';
import { registerSourceCodePage } from './web/source-code-page.ts';
import { registerAdminPanel } from './web/admin-panel.ts';
import { EARLIEST_EVENT_DATE } from './profiles/validation.ts';
import { DEFAULT_RATE_LIMIT, RATE_LIMITED_MESSAGE, registerSecurity, type RateLimitOptions } from './security.ts';

export const SERVICE_NAME = 'poseidon-astro-api';
export const API_VERSION = '0.1.0';

const EventDateBody = z.object({
  date: z.string().max(32),
});

export type BuildAppOptions = {
  readonly config: Pick<AppConfig, 'LOG_LEVEL' | 'APP_TIME_ZONE'>;
  /** Testlerde "şimdi"yi sabitlemek için. */
  readonly now?: () => Date;
  /** Verilirse giriş ve oturum uç noktaları etkinleşir (veritabanı gerekir). */
  readonly auth?: AuthDeps;
  /** Mağaza doğrulama istemcileri (K26-A). Verilmezse satın alma uç noktaları 503 döner. */
  readonly stores?: StoreClients;
  /** Rektifikasyon hesap kuyruğu (sunucuda iş parçacığıyla; testte aynı iş parçacığında). Yoksa gönderilen başvuru açılışta toplanır. */
  readonly rectQueue?: { enqueue(appId: string): void };
  /** Rektifikasyon Yönetimi (talimat §35): özel depo ve yükleme sınırı. Verilmezse yönetici uç noktaları kayıtlı değildir. */
  readonly rectAdmin?: AdminDeps;
  /** RECTIFICATION_ENABLED (revizyon §5): verilmezse kapalı; yeni rektifikasyon işlemi başlatan uçlar 403 FEATURE_DISABLED döner. */
  readonly rectificationEnabled?: boolean;
  /** Zorunlu güncelleme: desteklenen en düşük yapı numaraları (0 = kapalı) ve iOS mağaza bağlantısı. Verilmezse kapalı. */
  readonly appUpdate?: { readonly minAndroid: number; readonly minIos: number; readonly iosStoreUrl?: string | undefined };
  /** IP başına istek sınırı. Varsayılan açık; false yalnızca testlerde kullanılır. */
  readonly rateLimit?: RateLimitOptions | false;
  /** Ters vekil (load balancer) arkasında gerçek istemci IP'si için güvenilen vekil sayısı. 0 = doğrudan bağlantı. */
  readonly trustProxyHops?: number;
  /** CORS izinli kaynaklar; boşsa CORS kapalı. */
  readonly corsOrigins?: readonly string[];
};

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { config } = options;
  const now = options.now ?? (() => new Date());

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
      return reply.status(429).send({ error: 'RATE_LIMITED', message: RATE_LIMITED_MESSAGE, retryAfterSeconds: retry });
    }
    if (status >= 500) request.log.error({ err: error }, 'beklenmeyen hata');
    return reply.status(status).send({
      error: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
      message: status >= 500 ? 'Beklenmeyen bir hata oluştu.' : 'İstek işlenemedi.',
    });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: 'NOT_FOUND', message: 'Kaynak bulunamadı.' }),
  );

  // Güvenlik eklentileri önce yüklenir; tüm rotalar alt kapsamda tanımlanır ki eklentiler hepsine uygulansın.
  registerSecurity(app, options.rateLimit ?? DEFAULT_RATE_LIMIT, options.corsOrigins ?? []);
  void app.register(async (scope) => registerRoutes(scope, options, now));

  return app;
}

function registerRoutes(app: FastifyInstance, options: BuildAppOptions, now: () => Date): void {
  const { config } = options;

  app.get('/health', async () => ({
    status: 'ok',
    service: SERVICE_NAME,
    version: API_VERSION,
  }));

  const rectificationEnabled = options.rectificationEnabled === true;
  const update = options.appUpdate;
  const guncelleme = {
    enAzSurum: { android: update?.minAndroid ?? 0, ios: update?.minIos ?? 0 },
    magaza: { ios: update?.iosStoreUrl ?? null },
  };
  /**
   * Genel istemci yapılandırması (oturumsuz): uygulama hangi modülleri göstereceğini (revizyon §5) ve zorunlu güncelleme
   * sınırını (enAzSurum: yapı numarası; 0 = kapalı) buradan okur.
   */
  app.get('/v1/config', async (_request, reply) => {
    void reply.header('cache-control', 'public, max-age=300');
    return { ozellikler: { rektifikasyon: rectificationEnabled }, guncelleme };
  });

  /**
   * Rektifikasyon olay tarihi doğrulaması (tam tarih kuralı).
   * Faz 1-04'te olay kaydetme uç noktası aynı kuralı kullanacak.
   */
  app.post('/v1/rectification/event-dates/validate', async (request, reply) => {
    const body = EventDateBody.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({
        valid: false,
        code: 'INVALID_BODY',
        message: 'İstek gövdesi { "date": "GG.AA.YYYY" } biçiminde olmalıdır.',
      });
    }

    const result = parseFullDate(body.data.date, {
      notBefore: EARLIEST_EVENT_DATE,
      notAfter: calendarDateIn(now(), config.APP_TIME_ZONE),
    });

    if (!result.ok) {
      return reply.status(422).send({ valid: false, code: result.code, message: result.message });
    }
    return reply.status(200).send({ valid: true, date: result.iso });
  });

  if (options.auth) {
    registerAuthRoutes(app, options.auth);
    registerProfileRoutes(app, options.auth, config.APP_TIME_ZONE);
    registerPrivacyRoutes(app, options.auth, options.rectAdmin?.storage);
    registerPushRoutes(app, options.auth); // K70
    // F4-02: Google Play hesap silme bağlantısı (uygulama yüklenmeden erişilebilir web sayfası).
    registerAccountDeletionPage(app);
    // Google Play gizlilik politikası adresi (taslak; nihai metin H-11).
    registerPrivacyPolicyPage(app);
    // Kullanım Koşulları ve Abonelik Sözleşmesi (avukat imzalı metin 29.11.2026).
    registerTermsPage(app);
    // Mesafeli sözleşme ön bilgilendirme formu (taslak — avukat onayı bekliyor).
    registerPreContractPage(app);
    registerSourceCodePage(app);
    registerPlaceRoutes(app, options.auth);
    registerAstrologyRoutes(app, options.auth, config.APP_TIME_ZONE);
    registerInterpretationRoutes(app, options.auth, {}, config.APP_TIME_ZONE);
    registerNumerologyRoutes(app, options.auth, config.APP_TIME_ZONE);
    registerBillingRoutes(app, options.auth, options.stores ?? { apple: null, google: null });
    registerRectificationRoutes(app, options.auth, options.stores ?? { apple: null, google: null }, config.APP_TIME_ZONE, rectificationEnabled ? options.rectQueue : undefined, options.rectAdmin?.storage, rectificationEnabled);
    if (options.rectAdmin) { registerAdminRoutes(app, options.auth, { ...options.rectAdmin, enabled: rectificationEnabled }); registerAdminPanel(app); }
  }
}
