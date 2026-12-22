import type { FastifyReply } from 'fastify';

import { isPremium } from '../billing/entitlements.ts';
import type { Db } from '../db/types.ts';
import { CONSENT_PENDING_MESSAGE, CONSENT_PENDING_MESSAGE_EN } from './consent.ts';
import { L } from '../i18n/locale.ts';

/**
 * Profil kapasitesi (profil yönetimi ve üyelik limitleri talimatı, 29.11.2026; K104).
 * - Toplam doğum profili sınırı: ücretsiz 5 (1 kişisel + 4 ek), Premium 20 (1 kişisel + 19 ek); aylık, 6 aylık ve yıllık Premium aynı.
 * - Sınırlar kodda sabit değildir: sunucu yapılandırmasından gelir (PROFILE_LIMIT_FREE, PROFILE_LIMIT_PREMIUM).
 * - Premium biterse hiçbir profil silinmez. Ücretsiz sınırı aşan profiller pasif olur: kullanıcı aktif kalacak profilleri seçer
 *   (kişisel profil her zaman aktiftir); seçim yapılmamışsa kişisel profil ve en eski profiller aktiftir. Pasif profil görüntülenir,
 *   güncellenir ve silinir ama üzerinden yeni analiz alınamaz. Premium yeniden başlayınca hepsi kendiliğinden aktiftir.
 * - Kapasite ve aktiflik her istekte sunucuda hesaplanır (uygulamanın silinip yüklenmesi bir şeyi sıfırlamaz).
 */
export type ProfileLimits = { readonly free: number; readonly premium: number };
export const DEFAULT_PROFILE_LIMITS: ProfileLimits = { free: 5, premium: 20 };

export type Capacity = {
  readonly plan: 'ucretsiz' | 'premium';
  readonly limit: number;
  readonly kullanilan: number;
  readonly ucretsizLimit: number;
  readonly premiumLimit: number;
  /** Pasif profil sayısı (yalnız ücretsizde ve sınır aşılmışsa > 0). */
  readonly pasif: number;
};

type Row = { id: string; subject: string; free_slot: boolean };

/** Aktif profillerin iç kimlikleri: Premium'da ya da sınır içindeyse hepsi; değilse kişisel + seçilenler + en eskiler. */
export function activeIds(rows: readonly Row[], premium: boolean, limits: ProfileLimits): Set<string> {
  if (premium || rows.length <= limits.free) return new Set(rows.map((r) => r.id));
  const rank = (r: Row) => (r.subject === 'self' ? 0 : r.free_slot ? 1 : 2);
  // rows created_at sırasıyla gelir; sort kararlıdır, aynı sıradakiler en eski önce kalır.
  return new Set([...rows].sort((a, b) => rank(a) - rank(b)).slice(0, limits.free).map((r) => r.id));
}

export async function loadCapacity(db: Db, userId: string, now: Date, limits: ProfileLimits): Promise<{ capacity: Capacity; active: Set<string>; rows: Row[] }> {
  const premium = await isPremium(db, userId, now);
  const { rows } = await db.query<Row>('select id::text as id, subject, free_slot from birth_profiles where user_id = $1 order by created_at, id', [userId]);
  const active = activeIds(rows, premium, limits);
  return {
    capacity: {
      plan: premium ? 'premium' : 'ucretsiz', limit: premium ? limits.premium : limits.free, kullanilan: rows.length,
      ucretsizLimit: limits.free, premiumLimit: limits.premium, pasif: rows.length - active.size,
    },
    active,
    rows,
  };
}

/** Analiz uçları için: profil pasifse 403 PROFILE_INACTIVE gönderir ve false döner. */
export async function ensureActiveProfile(db: Db, userId: string, internalId: string, now: Date, limits: ProfileLimits, reply: FastifyReply): Promise<boolean> {
  // K121: yakın profili, profil sahibi açık rıza verene kadar hiçbir hesapta kullanılmaz (avukat görüşü 01.12.2026 m.3)
  const c = await db.query<{ consent_status: string }>('select consent_status from birth_profiles where id = $1', [internalId]);
  if (c.rows[0]?.consent_status === 'bekliyor') {
    void reply.status(403).send({ error: 'PROFILE_CONSENT_PENDING', message: L(CONSENT_PENDING_MESSAGE, CONSENT_PENDING_MESSAGE_EN) });
    return false;
  }
  const { active } = await loadCapacity(db, userId, now, limits);
  if (active.has(internalId)) return true;
  void reply.status(403).send({
    error: 'PROFILE_INACTIVE',
    message: L(`Bu profil ücretsiz üyelikteki ${limits.free} aktif profilin dışında kaldığı için pasif. Profil sayfasından aktif profillerinizi değiştirebilir ya da Premium ile ${limits.premium} profile kadar kullanabilirsiniz.`, `This profile is inactive because it is outside the ${limits.free} active profiles of the free membership. You can change your active profiles on the Profile page, or use up to ${limits.premium} profiles with Premium.`),
  });
  return false;
}
