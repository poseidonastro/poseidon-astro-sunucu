import { purgeEmailLoginGuards } from '../auth/email-codes.ts';
import type { Db } from '../db/types.ts';
import { purgeFriendInvites } from '../friends/friends.ts';
import { purgePendingProfiles } from '../profiles/consent.ts';
import { purgeOldTickets } from '../support/tickets.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export type PurgeResult = { readonly usageEvents: number; readonly pendingProfiles: number; readonly emailCodes: number; readonly sessions: number; readonly deletionRecords: number; readonly nonces: number; readonly supportTickets: number };

/**
 * Veri minimizasyonu: süresi dolmuş e-posta kodlarını hemen, süresi dolmuş veya iptal edilmiş
 * oturumları 30 gün sonra siler (kısa süreli güvenlik incelemesi için tutulur). Saklama süresi dolan
 * silme/onay ispat kayıtlarını (deletion_log + consent_proofs) siler.
 * Düzenli olarak (ör. günde bir) çalıştırılır.
 */
export async function purgeExpired(db: Db, now: Date): Promise<PurgeResult> {
  const codes = await db.query<{ n: number }>(
    `with d as (delete from email_login_codes where expires_at < $1 or consumed_at is not null returning 1)
     select count(*)::int as n from d`,
    [now],
  );
  const sessions = await db.query<{ n: number }>(
    `with d as (delete from sessions where coalesce(revoked_at, expires_at) < $1 returning 1)
     select count(*)::int as n from d`,
    [new Date(now.getTime() - 30 * DAY_MS)],
  );
  const proofs = await db.query<{ n: number }>(
    `with d as (delete from deletion_log where retain_until < $1 returning 1)
     select count(*)::int as n from d`,
    [now],
  );
  const nonces = await db.query<{ n: number }>(
    `with d as (delete from auth_nonces where expires_at < $1 returning 1) select count(*)::int as n from d`,
    [now],
  );
  // Denetim bulgu 1: e-posta girişi koruma kayıtları (24 saatten eski olaylar, süresi dolmuş kilitler)
  await purgeEmailLoginGuards(db, now);
  // K121: 14 gün içinde profil sahibinin onaylamadığı yakın profilleri ve süresi dolan onay bağlantıları
  const pendingProfiles = await purgePendingProfiles(db, now);
  // Kullanım takibi (talimat 02.12.2026): olaylar 12 ay saklanır; yönetici erişim denetim kayıtları da 12 ay.
  const yearAgo = new Date(now.getTime() - 365 * DAY_MS);
  const usage = await db.query<{ n: number }>(`with d as (delete from usage_events where created_at < $1 returning 1) select count(*)::int as n from d`, [yearAgo]);
  await db.query('delete from usage_admin_audit where created_at < $1', [yearAgo]);
  // Destek Merkezi (04.12.2026): saklama süresi dolan destek talepleri
  const supportTickets = await purgeOldTickets(db, now);
  // Arkadaşlarım: süresi dolmuş ya da kullanılmış davetler (7 gün sonra)
  await purgeFriendInvites(db, now);
  return {
    supportTickets,
    usageEvents: usage.rows[0]?.n ?? 0,
    pendingProfiles,
    emailCodes: codes.rows[0]?.n ?? 0,
    sessions: sessions.rows[0]?.n ?? 0,
    deletionRecords: proofs.rows[0]?.n ?? 0,
    nonces: nonces.rows[0]?.n ?? 0,
  };
}
