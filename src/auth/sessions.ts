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
  return token;
}

/** Geçerli (süresi dolmamış, iptal edilmemiş, kullanıcısı silinmemiş) oturumun kullanıcısını döner. */
export async function resolveSession(db: Db, token: string, now: Date): Promise<SessionUser | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { rows } = await db.query<{ user_id: string; public_id: string; email: string | null }>(
    `select u.id::text as user_id, u.public_id::text as public_id, u.email
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1
        and s.revoked_at is null
        and s.expires_at > $2
        and u.deleted_at is null`,
    [sha256Hex(token), now],
  );
  const row = rows[0];
  return row ? { userId: row.user_id, publicId: row.public_id, email: row.email } : null;
}

export async function revokeSession(db: Db, token: string, now: Date): Promise<void> {
  await db.query('update sessions set revoked_at = $2 where token_hash = $1 and revoked_at is null', [sha256Hex(token), now]);
}
