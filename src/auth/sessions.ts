import type { Db } from '../db/types.ts';
import { newSessionToken, sha256Hex } from './crypto.ts';

export type SessionUser = { readonly userId: string; readonly publicId: string; readonly email: string | null };

const DAY_MS = 24 * 60 * 60 * 1000;

/** Yeni oturum açar; istemciye verilecek anahtarı döner (veritabanında yalnızca özeti tutulur). */
export async function createSession(db: Db, userId: string, now: Date, ttlDays: number): Promise<string> {
  const token = newSessionToken();
  await db.query('insert into sessions (user_id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)', [
    userId,
    sha256Hex(token),
    now,
    new Date(now.getTime() + ttlDays * DAY_MS),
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
export async function resolveSession(db: Db, token: string, now: Date): Promise<SessionUser | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { rows } = await db.query<{ user_id: string; public_id: string; email: string | null; last_activity_at: Date | string; notice: boolean }>(
    `select u.id::text as user_id, u.public_id::text as public_id, u.email, u.last_activity_at, u.inactivity_notice_at is not null as notice
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1
        and s.revoked_at is null
        and s.expires_at > $2
        and u.deleted_at is null`,
    [sha256Hex(token), now],
  );
  const row = rows[0];
  // Hareket kaydı ucuz tutulur: en çok günde bir yazılır (bildirim bekliyorsa hemen).
  if (row && (row.notice || now.getTime() - new Date(row.last_activity_at).getTime() >= DAY_MS)) await touchActivity(db, row.user_id, now);
  return row ? { userId: row.user_id, publicId: row.public_id, email: row.email } : null;
}

export async function revokeSession(db: Db, token: string, now: Date): Promise<void> {
  await db.query('update sessions set revoked_at = $2 where token_hash = $1 and revoked_at is null', [sha256Hex(token), now]);
}
