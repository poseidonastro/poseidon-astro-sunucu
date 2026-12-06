import { enqueueAppleRevocations } from '../auth/apple-account.ts';
import type { Db } from '../db/types.ts';
import { recordDeletionProof } from './deletion-proof.ts';

/**
 * Hesabın kalıcı silinmesi (KVKK m.7 / m.11). Tek yol: DELETE /v1/me (kullanıcı isteği) ve günlük bakımda hareketsiz hesap
 * silme (inactive-accounts.ts) aynı işlevi çağırır; ispat kaydı ve Apple yetki iptali iki yolda da aynıdır.
 *
 * Tek işlem (transaction) içinde: Apple yetki iptali kuyruğa alınır (H-14), asgari ispat kaydı yazılır (deletion-proof.ts,
 * 3 yıl), kullanıcı silinir (profiller, giriş kimlikleri, oturumlar, onaylar cascade) ve hesabın e-posta kodları silinir.
 * Dönen kimlikler hemen denenecek Apple iptalleridir; denenmezse günlük bakım işi (purge-cli.ts) işler.
 */
export async function deleteAccount(
  db: Db, userId: string, now: Date, secret: string,
  /** Silmeden hemen önce, kullanıcı satırı kilitliyken yeniden denetlenecek koşul (hareketsiz hesap: tam o anda giriş yapılmış olabilir). */
  guard?: (tx: Db) => Promise<boolean>,
  /** Silme nedeni (yönetim paneli sayımı): DELETE /v1/me → kullanıcı isteği; günlük bakım → hareketsizlik. */
  reason: 'kullanici' | 'hareketsizlik' = 'kullanici',
): Promise<string[]> {
  let revocations: string[] = [];
  await db.transaction(async (tx) => {
    await tx.query('select id from users where id = $1 for update', [userId]);
    if (guard && !(await guard(tx))) return;
    revocations = await enqueueAppleRevocations(tx, userId, now);
    const emails = await tx.query<{ email: string }>(
      `select lower(email) as email from users where id = $1 and email is not null
       union select lower(email) from auth_identities where user_id = $1 and email is not null`,
      [userId],
    );
    const list = emails.rows.map((r) => r.email);
    await recordDeletionProof(tx, userId, list, now, secret, reason);
    await tx.query('delete from users where id = $1', [userId]);
    if (list.length) await tx.query('delete from email_login_codes where email = any($1::text[])', [list]);
  });
  return revocations;
}
