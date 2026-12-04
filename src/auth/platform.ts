import type { FastifyRequest } from 'fastify';

import type { Db } from '../db/types.ts';

/**
 * İstemci platformu (kullanıcı talebi 04.12.2026).
 * - Tarayıcıdan gelen her POST isteğinde Origin başlığı bulunur; web sitesi kökenlerinden biriyse platform "web" sayılır.
 *   Başlık tarayıcıda değiştirilemez, bu yüzden web'den yeni hesap açma engeli buna dayanır (uygulamanın bildirdiği başlığa değil).
 * - Telefon uygulaması Origin göndermez; "X-Poseidon-Platform: ios | android" başlığını bildirir (0.1.3 ve sonrası).
 * - Hiçbiri yoksa (eski uygulama sürümleri) platform bilinmiyor: null.
 */
export type Platform = 'ios' | 'android' | 'web';

const HEADER = 'x-poseidon-platform';

export function clientPlatform(request: FastifyRequest, webOrigins: readonly string[]): Platform | null {
  const origin = request.headers.origin;
  if (typeof origin === 'string' && webOrigins.includes(origin)) return 'web';
  const h = request.headers[HEADER];
  const v = Array.isArray(h) ? h[0] : h;
  return v === 'ios' || v === 'android' || v === 'web' ? v : null;
}

/** Web'den yeni hesap açılmaz; önce telefon uygulamasından kayıt olunmalı. */
export const WEB_SIGNUP_MESSAGE =
  'Web sitesinden yalnızca telefon uygulamasında açılmış hesaplarla giriş yapılabilir. Lütfen önce Poseidon Astro uygulamasını ' +
  'App Store ya da Google Play\'den indirip uygulama üzerinden kayıt olun; ardından aynı e-posta adresiyle buradan giriş yapabilirsiniz.';

/** Aynı kullanıcı için en çok saatte bir yazılır (her istekte veritabanına gitmemek için bellek önbelleği). */
const HOUR = 3_600_000;
const seen = new Map<string, { platform: Platform; at: number }>();

export async function recordLastPlatform(db: Db, userId: string, platform: Platform | null, now: Date): Promise<void> {
  if (!platform) return;
  const prev = seen.get(userId);
  if (prev && prev.platform === platform && now.getTime() - prev.at < HOUR) return;
  seen.set(userId, { platform, at: now.getTime() });
  if (seen.size > 50_000) seen.clear();
  await db.query('update users set last_platform = $1, last_platform_at = $2 where id = $3', [platform, now, userId]);
}

/** Yalnız testler için. */
export function _resetPlatformCache(): void {
  seen.clear();
}
