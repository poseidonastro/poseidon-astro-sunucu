import type { Db } from '../db/types.ts';
import { newSessionToken, sha256Hex } from './crypto.ts';

export type SessionUser = { readonly userId: string; readonly publicId: string; readonly email: string | null };

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Oturumun mutlak üst ömrü (gün, açılıştan itibaren). Kullanıcı kararı 06.12.2026: "beni hatırla 3 ay bir sıfırlansın".
 * Kayan uzatma bu sınırı aşmaz; sınır dolunca yeniden kod istenir. Yapılandırma: SESSION_MAX_DAYS.
 */
// 28.12.2026 kullanıcı kararı: "oturum sürekli açık kalsın, süre tanımlaması yapma" → pratikte sınırsız (100 yıl).
export const DEFAULT_SESSION_MAX_DAYS = 36500;

/**
 * Yeni oturum açar; istemciye verilecek anahtarı döner (veritabanında yalnızca özeti tutulur).
 * sliding: true ise oturum kayandır (0044): kullanıldıkça bitiş "son kullanım + ttlDays" olur (resolveSession, en çok günde bir yazma).
 * false ise bitiş sabittir (oluşturma + ttlDays).
 */
export async function createSession(db: Db, userId: string, now: Date, ttlDays: number, opts: { readonly sliding?: boolean; readonly maxDays?: number } = {}): Promise<string> {
  const token = newSessionToken();
  const days = Math.min(ttlDays, opts.maxDays ?? DEFAULT_SESSION_MAX_DAYS);
  await db.query('insert into sessions (user_id, token_hash, created_at, expires_at, sliding_days) values ($1, $2, $3, $4, $5)', [
    userId,
    sha256Hex(token),
    now,
    new Date(now.getTime() + days * DAY_MS),
    opts.sliding ? days : null,
  ]);
  await touchActivity(db, userId, now);
  return token;
}

/**
 * Hesap hareketi (0037; gizlilik politikası §7, 2 yıllık hareketsizlik): giriş ve oturumla yapılan istekler hesabı "kullanılmış"
 * sayar. Bekleyen hareketsizlik bildirimi varsa temizlenir (hesap silinmez).
 */
export async function touchActivity(db: Db, userId: string, now: Date): Promise<void> {
  await db.query('update users set last_activity_at = $2, inactivity_notice_at = null where id = $1', [userId, now]);
}

/** Geçerli (süresi dolmamış, iptal edilmemiş, kullanıcısı silinmemiş) oturumun kullanıcısını döner. */
export async function resolveSession(db: Db, token: string, now: Date, maxDays: number = DEFAULT_SESSION_MAX_DAYS): Promise<SessionUser | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { rows } = await db.query<{
    session_id: string; sliding_days: number | null; expires_at: Date | string; created_at: Date | string;
    user_id: string; public_id: string; email: string | null; last_activity_at: Date | string; notice: boolean;
  }>(
    `select s.id::text as session_id, s.sliding_days, s.expires_at, s.created_at,
            u.id::text as user_id, u.public_id::text as public_id, u.email, u.last_activity_at, u.inactivity_notice_at is not null as notice
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1
        and s.revoked_at is null
        and s.expires_at > $2
        and s.created_at > $3
        and u.deleted_at is null`,
    [sha256Hex(token), now, new Date(now.getTime() - maxDays * DAY_MS)],
  );
  const row = rows[0];
  // Kayan oturum (0044, "Beni hatırla"): bitiş "şimdi + pencere" olur. Yazma yükü için en çok günde bir güncellenir:
  // son uzatmadan bu yana 1 gün geçmediyse (hedef bitiş − kayıtlı bitiş < 1 gün) yazılmaz.
  if (row && row.sliding_days !== null) {
    // Mutlak sınır: açılış + maxDays gününü hiçbir zaman aşmaz
    const target = Math.min(now.getTime() + row.sliding_days * DAY_MS, new Date(row.created_at).getTime() + maxDays * DAY_MS);
    if (target - new Date(row.expires_at).getTime() >= DAY_MS) {
      await db.query('update sessions set expires_at = $2 where id = $1 and revoked_at is null', [row.session_id, new Date(target)]);
    }
  }
  // Hareket kaydı ucuz tutulur: en çok günde bir yazılır (bildirim bekliyorsa hemen).
  if (row && (row.notice || now.getTime() - new Date(row.last_activity_at).getTime() >= DAY_MS)) await touchActivity(db, row.user_id, now);
  return row ? { userId: row.user_id, publicId: row.public_id, email: row.email } : null;
}

export async function revokeSession(db: Db, token: string, now: Date): Promise<void> {
  await db.query('update sessions set revoked_at = $2 where token_hash = $1 and revoked_at is null', [sha256Hex(token), now]);
}

/** "Tüm cihazlardan çıkış": kullanıcının bütün açık oturumlarını iptal eder (bu cihaz dahil); iptal edilen oturum sayısını döner. */
export async function revokeAllSessions(db: Db, userId: string, now: Date): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `with r as (update sessions set revoked_at = $2 where user_id = $1 and revoked_at is null returning 1)
     select count(*)::int as n from r`,
    [userId, now],
  );
  return rows[0]?.n ?? 0;
}
