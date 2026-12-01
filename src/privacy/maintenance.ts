import { purgeEmailLoginGuards } from '../auth/email-codes.ts';
import type { Db } from '../db/types.ts';
import { purgePendingProfiles } from '../profiles/consent.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export type PurgeResult = { readonly pendingProfiles: number; readonly emailCodes: number; readonly sessions: number; readonly deletionRecords: number; readonly nonces: number; readonly pushTokens: number };
/** K70/B1: 180 gündür yenilenmeyen bildirim jetonu silinir. Anlık bildirim 01.12.2026 itibarıyla kaldırıldı; eski jetonlar bu süreyle temizlenir. */
export const PUSH_TOKEN_RETENTION_DAYS = 180;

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
  const push = await db.query<{ n: number }>(
    `with d as (delete from push_tokens where last_seen_at < $1 returning 1) select count(*)::int as n from d`,
    [new Date(now.getTime() - PUSH_TOKEN_RETENTION_DAYS * DAY_MS)],
  );
  // Denetim bulgu 1: e-posta girişi koruma kayıtları (24 saatten eski olaylar, süresi dolmuş kilitler)
  await purgeEmailLoginGuards(db, now);
  // K121: 14 gün içinde profil sahibinin onaylamadığı yakın profilleri ve süresi dolan onay bağlantıları
  const pendingProfiles = await purgePendingProfiles(db, now);
  return {
    pendingProfiles,
    pushTokens: push.rows[0]?.n ?? 0,
    emailCodes: codes.rows[0]?.n ?? 0,
    sessions: sessions.rows[0]?.n ?? 0,
    deletionRecords: proofs.rows[0]?.n ?? 0,
    nonces: nonces.rows[0]?.n ?? 0,
  };
}
