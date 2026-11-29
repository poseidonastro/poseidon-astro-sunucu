import { createHmac, randomBytes } from 'node:crypto';

import { newSessionToken, normalizeEmail, sha256Hex } from '../auth/crypto.ts';
import { openToken, sealToken } from '../auth/token-box.ts';
import type { Db } from '../db/types.ts';

/**
 * Yönetici kimlik doğrulaması (talimat §35, §49; K61): normal oturum + TOTP (RFC 6238, SHA-1, 30 sn, 6 hane).
 * Gizli anahtar AUTH_SECRET'tan türetilen anahtarla şifreli saklanır (token-box). Aynı kod iki kez kullanılamaz;
 * 5 hatalı denemede 15 dakika kilit. Yönetici yetkisi her istekte sunucuda doğrulanır; mobil uygulamada yönetici bilgisi yoktur.
 */
export const ADMIN_SESSION_HOURS = 8;
const STEP_SEC = 30;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export type AdminRole = 'rektifikasyon' | 'yonetici';
export type AdminUser = { readonly adminId: string; readonly userId: string; readonly publicId: string; readonly email: string | null; readonly role: AdminRole };

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, '').toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error('geçersiz base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** RFC 6238 / 4226: verilen adım için 6 haneli kod. */
export function totpCode(secretB32: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secretB32)).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  const n = ((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}
export const stepAt = (now: Date) => Math.floor(now.getTime() / 1000 / STEP_SEC);

/** ±1 adım saat kayması toleransı; eşleşen adımı döner (tekrar kontrolü için). */
export function matchTotp(secretB32: string, code: string, now: Date): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const s = stepAt(now);
  for (const d of [0, -1, 1]) if (totpCode(secretB32, s + d) === code) return s + d;
  return null;
}

export function otpauthUri(secretB32: string, email: string): string {
  return `otpauth://totp/${encodeURIComponent(`POSEIDON ASTRO Yönetim:${email}`)}?secret=${secretB32}&issuer=${encodeURIComponent('POSEIDON ASTRO')}&algorithm=SHA1&digits=6&period=30`;
}

/** CLI: kullanıcıya yönetici rolü ve yeni TOTP anahtarı verir (önceki anahtar ve oturumlar geçersizleşir). URI yalnız bir kez gösterilir. */
export async function grantAdmin(db: Db, appSecret: string, rawEmail: string, role: AdminRole): Promise<{ uri: string; secret: string }> {
  const email = normalizeEmail(rawEmail);
  const u = await db.query<{ id: string }>('select id::text from users where lower(email) = $1 and deleted_at is null', [email]);
  if (!u.rows[0]) throw new Error('kullanıcı bulunamadı (önce uygulamaya e-posta ile giriş yapılmalı)');
  const secret = base32Encode(randomBytes(20));
  const a = await db.query<{ id: string }>(
    `insert into admin_users (user_id, role, totp_secret_box, totp_enabled_at, revoked_at, totp_last_step, totp_failures, locked_until)
     values ($1, $2, $3, now(), null, null, 0, null)
     on conflict (user_id) do update set role = excluded.role, totp_secret_box = excluded.totp_secret_box, totp_enabled_at = now(),
       revoked_at = null, totp_last_step = null, totp_failures = 0, locked_until = null
     returning id::text`, [u.rows[0].id, role, sealToken(appSecret, secret)]);
  await db.query('update admin_sessions set revoked_at = now() where admin_user_id = $1 and revoked_at is null', [a.rows[0]!.id]);
  await db.query("insert into rectification_audit_logs (actor_id, action, result, detail) values ($1, 'yonetici_yetki_verildi', 'ok', $2)", [u.rows[0].id, JSON.stringify({ role })]);
  return { uri: otpauthUri(secret, email), secret };
}

export async function revokeAdmin(db: Db, rawEmail: string): Promise<boolean> {
  const r = await db.query<{ id: string; user_id: string }>(
    `update admin_users a set revoked_at = now() from users u where u.id = a.user_id and lower(u.email) = $1 and a.revoked_at is null returning a.id::text, a.user_id::text`, [normalizeEmail(rawEmail)]);
  if (!r.rows[0]) return false;
  await db.query('update admin_sessions set revoked_at = now() where admin_user_id = $1 and revoked_at is null', [r.rows[0].id]);
  await db.query("insert into rectification_audit_logs (actor_id, action, result) values ($1, 'yonetici_yetki_kaldirildi', 'ok')", [r.rows[0].user_id]);
  return true;
}

export type AdminLoginResult = { ok: true; token: string; expiresAt: Date; role: AdminRole } | { ok: false; reason: 'yetki_yok' | 'kilitli' | 'kod_hatali' };

/** Normal oturumdaki kullanıcı + TOTP → yönetici oturumu. Satır kilidiyle (FOR UPDATE) eşzamanlı denemeler sıralanır. */
export async function adminLogin(db: Db, appSecret: string, userId: string, code: string, now: Date): Promise<AdminLoginResult> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string; role: AdminRole; box: string | null; last: string | null; failures: number; locked: Date | null }>(
      `select id::text, role, totp_secret_box as box, totp_last_step::text as last, totp_failures as failures, locked_until as locked
         from admin_users where user_id = $1 and revoked_at is null for update`, [userId]);
    const a = rows[0];
    if (!a?.box) return { ok: false, reason: 'yetki_yok' } as const;
    const log = (result: 'ok' | 'reddedildi', detail: object) =>
      tx.query("insert into rectification_audit_logs (actor_id, action, result, detail) values ($1, 'yonetici_giris', $2, $3)", [userId, result, JSON.stringify(detail)]);
    if (a.locked && a.locked > now) { await log('reddedildi', { neden: 'kilitli' }); return { ok: false, reason: 'kilitli' } as const; }
    const step = matchTotp(openToken(appSecret, a.box), code, now);
    if (step === null || (a.last !== null && step <= Number(a.last))) {
      const failures = a.failures + 1;
      const lock = failures >= MAX_FAILURES ? new Date(now.getTime() + LOCK_MS) : null;
      await tx.query('update admin_users set totp_failures = $2, locked_until = $3 where id = $1', [a.id, lock ? 0 : failures, lock]);
      await log('reddedildi', { neden: step === null ? 'kod_hatali' : 'tekrar', kilit: !!lock });
      return { ok: false, reason: lock ? 'kilitli' : 'kod_hatali' } as const;
    }
    await tx.query('update admin_users set totp_last_step = $2, totp_failures = 0, locked_until = null where id = $1', [a.id, step]);
    const token = newSessionToken();
    const expiresAt = new Date(now.getTime() + ADMIN_SESSION_HOURS * 3600_000);
    await tx.query('insert into admin_sessions (admin_user_id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)', [a.id, sha256Hex(token), now, expiresAt]);
    await log('ok', {});
    return { ok: true, token, expiresAt, role: a.role } as const;
  });
}

/** Yönetici oturumu: süresi dolmamış, iptal edilmemiş; yönetici yetkisi ve kullanıcı hesabı hâlâ geçerli. */
export async function resolveAdmin(db: Db, token: string, now: Date): Promise<AdminUser | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { rows } = await db.query<{ aid: string; uid: string; pid: string; email: string | null; role: AdminRole }>(
    `select a.id::text as aid, u.id::text as uid, u.public_id::text as pid, u.email, a.role
       from admin_sessions s join admin_users a on a.id = s.admin_user_id join users u on u.id = a.user_id
      where s.token_hash = $1 and s.revoked_at is null and s.expires_at > $2 and a.revoked_at is null and u.deleted_at is null`, [sha256Hex(token), now]);
  const r = rows[0];
  return r ? { adminId: r.aid, userId: r.uid, publicId: r.pid, email: r.email, role: r.role } : null;
}

export async function adminLogout(db: Db, token: string, now: Date): Promise<void> {
  await db.query('update admin_sessions set revoked_at = $2 where token_hash = $1 and revoked_at is null', [sha256Hex(token), now]);
}
