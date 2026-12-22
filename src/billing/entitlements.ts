import type { FastifyReply } from 'fastify';

import type { Db } from '../db/types.ts';
import { L } from '../i18n/locale.ts';

/** Kullanıcının şu anki planı. Premium: geçerli (başlamış, bitmemiş, geri alınmamış) en az bir hak kaydı var. */
export type Plan = { readonly premium: boolean; readonly premiumUntil: string | null };

/**
 * Tanıtım dönemi (kullanıcı kararı 03.12.2026: App Store çıkışından 08.12.2026 sonuna kadar herkese Premium). Sunucu
 * başlarken PREMIUM_PROMO_UNTIL ile ayarlanır; tarih geçince kendiliğinden etkisiz olur, hak kaydı yazılmaz.
 */
let promoUntil: Date | null = null;
export function setPremiumPromo(until: Date | null): void {
  promoUntil = until;
}
/** Yönetim paneli için: tanıtım döneminin bitişi (yoksa null). */
export function premiumPromoUntil(): Date | null {
  return promoUntil;
}

export async function currentPlan(db: Db, userId: string, now: Date): Promise<Plan> {
  const { rows } = await db.query<{ until: Date | string | null }>(
    `select max(expires_at) as until from entitlements
      where user_id = $1 and revoked_at is null and starts_at <= $2 and expires_at > $2`,
    [userId, now],
  );
  const own = rows[0]?.until ? new Date(rows[0].until) : null;
  const promo = promoUntil && promoUntil > now ? promoUntil : null;
  const until = own && promo ? (own > promo ? own : promo) : (own ?? promo);
  return until ? { premium: true, premiumUntil: until.toISOString() } : { premium: false, premiumUntil: null };
}

export async function isPremium(db: Db, userId: string, now: Date): Promise<boolean> {
  return (await currentPlan(db, userId, now)).premium;
}

/** Premium gerektiren bir uç noktaya ücretsiz kullanıcı geldiğinde (K24-A). Kilitli veri gönderilmez. */
export function premiumRequired(reply: FastifyReply, feature: string): FastifyReply {
  return reply.status(403).send({ error: 'PREMIUM_REQUIRED', message: L(`${feature} Premium'a dahildir.`, `Premium includes ${feature.charAt(0).toLowerCase() + feature.slice(1)}.`) });
}

// Profil sınırları K104 ile profiles/capacity.ts'e taşındı (toplam sınır, yapılandırmadan; eski "ücretsizde 0 / Premium'da 3 yakın" kuralı kalktı).

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Elle Premium hakkı verir (geliştirme/test ya da destek). Uygulamada bir uç noktası yoktur; yalnızca komut satırından
 * (premium-cli.ts) çalışır. Mağaza satın almaları H-05 ile ayrı yoldan gelecek.
 */
export async function grantManual(db: Db, userId: string, days: number, now: Date): Promise<Date> {
  if (!Number.isInteger(days) || days < 1 || days > 366) throw new RangeError('Gün sayısı 1–366 olmalı.');
  const expires = new Date(now.getTime() + days * DAY_MS);
  await db.query(
    `insert into entitlements (user_id, source, product, starts_at, expires_at) values ($1, 'manuel', 'premium-manuel', $2, $3)`,
    [userId, now, expires],
  );
  return expires;
}

/** K37-A: süresiz elle hak (aile ve yakınlar) bu tarihte biter; uygulamada "Süresiz" gösterilir. */
export const PERMANENT_UNTIL = new Date('9999-12-31T00:00:00Z');
export const isPermanent = (until: Date | string) => new Date(until).getTime() >= PERMANENT_UNTIL.getTime();

/**
 * K37-A: süresiz elle Premium (kurucunun ailesi ve yakınları). Yalnızca komut satırından verilir; uygulamada kod girme
 * ekranı yoktur (Apple 3.1.1). Kayıt altındadır ve `geri-al` ile geri alınır.
 */
export async function grantManualPermanent(db: Db, userId: string, now: Date): Promise<Date> {
  await db.query(
    `insert into entitlements (user_id, source, product, starts_at, expires_at) values ($1, 'manuel', 'premium-manuel', $2, $3)`,
    [userId, now, PERMANENT_UNTIL],
  );
  return PERMANENT_UNTIL;
}

/** Elle verilmiş ve hâlâ geçerli hakları geri alır (mağaza kayıtlarına dokunmaz). */
export async function revokeManual(db: Db, userId: string, now: Date): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `with u as (update entitlements set revoked_at = $2
                 where user_id = $1 and source = 'manuel' and revoked_at is null and expires_at > $2 returning 1)
     select count(*)::int as n from u`,
    [userId, now],
  );
  return rows[0]?.n ?? 0;
}
