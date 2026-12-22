import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * Üretim sertleştirmesi: güvenlik başlıkları ve istek sınırlama.
 *
 * CORS: mobil uygulama tarayıcı değildir ve CORS'tan etkilenmez. Varsayılan olarak CORS başlığı gönderilmez; bu,
 * başka sitelerin tarayıcı üzerinden API'yi okumasını engeller. Yalnızca CORS_ORIGINS ile açıkça listelenen kaynaklara
 * (ör. Expo web önizlemesi http://127.0.0.1:8081) izin verilir; joker (*) kabul edilmez. Çerez kullanılmaz (Bearer).
 */
export type RateLimitOptions = {
  /** IP başına dakikada genel istek sınırı. */
  readonly max: number;
  /** IP başına dakikada giriş uç noktaları (/v1/auth/*) sınırı; genel sayaçtan ayrı tutulur. */
  readonly authMax: number;
};

export const DEFAULT_RATE_LIMIT: RateLimitOptions = { max: 120, authMax: 10 };

export const RATE_LIMITED_MESSAGE = 'Çok fazla istek gönderildi. Lütfen biraz bekleyip tekrar deneyin.';
export const RATE_LIMITED_MESSAGE_EN = 'Too many requests. Please wait a moment and try again.';

/**
 * Sınıflandırma ham adrese (request.url) değil eşleşen rota şablonuna göre yapılır: /v1/%61uth/... gibi yüzde kodlu ya da
 * farklı yazılmış adresler aynı rotaya düşer ve giriş sayacından kaçamaz (denetim 29.11.2026, bulgu 2).
 * Hiçbir rotayla eşleşmeyen (404) istek genel sayaçtadır.
 */
const routeTemplate = (request: FastifyRequest): string => request.routeOptions?.url ?? '';
const isAuthRoute = (request: FastifyRequest) => routeTemplate(request).startsWith('/v1/auth/');

/** Kök uygulamaya kaydedilir (eklentiler fastify-plugin ile kapsamı aşar); rotalar bundan sonra tanımlanmalıdır. */
export function registerSecurity(app: FastifyInstance, limits: RateLimitOptions | false, corsOrigins: readonly string[] = []): void {
  if (corsOrigins.length > 0) {
    void app.register(cors, {
      origin: [...corsOrigins],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['authorization', 'content-type', 'x-poseidon-platform', 'x-poseidon-lang'],
      credentials: false,
      maxAge: 600,
    });
  }
  // Yalnızca JSON dönen bir API: hiçbir kaynak yüklenmez, çerçeve içine alınamaz.
  void app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  if (limits === false) return;
  void app.register(rateLimit, {
    timeWindow: '1 minute',
    // Giriş istekleri ayrı sayaçta: kullanıcı uygulamada gezinirken giriş hakkını tüketmesin.
    keyGenerator: (request) => `${isAuthRoute(request) ? 'auth' : 'all'}:${request.ip}`,
    max: (request) => (isAuthRoute(request) ? limits.authMax : limits.max),
    allowList: (request) => routeTemplate(request) === '/health',
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: 'RATE_LIMITED',
      message: RATE_LIMITED_MESSAGE,
      retryAfterSeconds: Math.ceil(context.ttl / 1000),
    }),
  });
}
