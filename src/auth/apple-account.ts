import { randomBytes } from 'node:crypto';

import type { Db } from '../db/types.ts';
import { AppleSiwaError, type AppleSiwa } from './apple-siwa.ts';
import { sha256Hex } from './crypto.ts';
import { openToken, sealToken } from './token-box.ts';

/** Tek kullanımlık giriş değerinin geçerlilik süresi. */
export const NONCE_TTL_MS = 10 * 60 * 1000;
const MAX_REVOKE_ATTEMPTS = 10;

/** Apple ile giriş için tek kullanımlık değer üretir; veritabanında yalnızca özeti tutulur. */
export async function issueNonce(db: Db, now: Date): Promise<string> {
  const nonce = randomBytes(24).toString('base64url');
  await db.query('insert into auth_nonces (nonce_hash, expires_at) values ($1, $2)', [sha256Hex(nonce), new Date(now.getTime() + NONCE_TTL_MS)]);
  return nonce;
}

/** Değeri tüketir: yalnızca bir kez ve süresi içinde başarılı olur. */
export async function consumeNonce(db: Db, nonce: string, now: Date): Promise<boolean> {
  const { rows } = await db.query('delete from auth_nonces where nonce_hash = $1 and expires_at > $2 returning 1', [sha256Hex(nonce), now]);
  return rows.length > 0;
}

/**
 * Belgedeki nonce, sunucunun verdiği değerle eşleşiyor mu? Apple, isteğe verilen değeri belgeye olduğu gibi
 * yazar; bazı istemciler özetini (SHA-256, onaltılık) gönderir. Değer sunucuda üretildiği ve tek kullanımlık
 * olduğu için iki biçim de güvenlidir (telefonda doğrulanacak: F3-07).
 */
export function nonceMatches(tokenNonce: string | null | undefined, issued: string): boolean {
  return !!tokenNonce && (tokenNonce === issued || tokenNonce === sha256Hex(issued));
}

/** Apple yenileme belirtecini kimlik kaydına şifreli yazar (hesap silinince iptal için). */
export async function storeAppleToken(db: Db, secret: string, subject: string, refreshToken: string): Promise<void> {
  await db.query(`update auth_identities set provider_token_enc = $3 where provider = $1 and provider_subject = $2`, ['apple', subject, sealToken(secret, refreshToken)]);
}

/** Hesap silinirken (aynı işlem içinde): kullanıcının Apple belirteçleri iptal kuyruğuna alınır. Kuyruk kimliklerini döner. */
export async function enqueueAppleRevocations(tx: Db, userId: string, now: Date): Promise<string[]> {
  const { rows } = await tx.query<{ id: string }>(
    `insert into apple_revocations (token_enc, next_attempt_at)
     select provider_token_enc, $2 from auth_identities
      where user_id = $1 and provider = 'apple' and provider_token_enc is not null
     returning id::text as id`,
    [userId, now],
  );
  return rows.map((r) => r.id);
}

export type RevocationSummary = { readonly revoked: number; readonly retrying: number; readonly dropped: number };

/**
 * Kuyruktaki iptalleri Apple'a gönderir. Başarılı ya da kalıcı hatalı (4xx) olanlar silinir; geçici hatada
 * üstel bekleme ile yeniden denenir (en fazla 10 deneme, sonra kayıt düşürülür ve günlüğe yazılır).
 * ids verilirse yalnızca onlar (hesap silme anındaki hemen deneme), verilmezse süresi gelmiş hepsi (günlük iş).
 */
export async function processAppleRevocations(db: Db, siwa: AppleSiwa, secret: string, now: Date, ids?: readonly string[]): Promise<RevocationSummary> {
  const { rows } = ids
    ? await db.query<{ id: string; token_enc: string; attempts: number }>(
        'select id::text as id, token_enc, attempts from apple_revocations where id = any($1::bigint[])', [ids])
    : await db.query<{ id: string; token_enc: string; attempts: number }>(
        'select id::text as id, token_enc, attempts from apple_revocations where next_attempt_at <= $1 order by id limit 500', [now]);
  let revoked = 0, retrying = 0, dropped = 0;
  for (const r of rows) {
    try {
      await siwa.revoke(openToken(secret, r.token_enc));
      await db.query('delete from apple_revocations where id = $1', [r.id]);
      revoked += 1;
    } catch (err) {
      const retryable = err instanceof AppleSiwaError && err.retryable;
      const attempts = r.attempts + 1;
      if (!retryable || attempts >= MAX_REVOKE_ATTEMPTS) {
        await db.query('delete from apple_revocations where id = $1', [r.id]);
        dropped += 1;
      } else {
        const wait = Math.min(24, 2 ** attempts) * 3_600_000;
        await db.query('update apple_revocations set attempts = $2, next_attempt_at = $3, last_error = $4 where id = $1',
          [r.id, attempts, new Date(now.getTime() + wait), err instanceof Error ? err.message.slice(0, 200) : 'bilinmiyor']);
        retrying += 1;
      }
    }
  }
  return { revoked, retrying, dropped };
}
