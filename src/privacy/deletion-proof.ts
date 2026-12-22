import { hmacHex } from '../auth/crypto.ts';
import type { Db } from '../db/types.ts';

/**
 * Silinen hesaplar için asgari ispat kayıtlarının saklama süresi (yıl).
 * Avukat görüşü (21.11.2026): silme/imha kayıtları mevzuat gereği en az 3 yıl; rıza kanıtı için
 * başlangıç politikası 3 yıl. Veritabanı 3 yıldan kısa süreyi CHECK ile reddeder.
 */
export const PROOF_RETENTION_YEARS = 3;

/** E-posta adresi saklanmaz; yalnızca kişi ileride adresini bildirirse eşleştirmeye yarayan HMAC özeti tutulur. */
export function proofEmailHash(secret: string, email: string): string {
  return hmacHex(secret, `deletion-proof:${email.trim().toLowerCase()}`);
}

/**
 * Hesap silinmeden ÖNCE, aynı işlem (transaction) içinde çağrılır: silme kaydını ve
 * kullanıcının onay geçmişinin asgari kopyasını (tür, metin sürümü, durum, tarih) yazar.
 */
export async function recordDeletionProof(
  tx: Db,
  userId: string,
  emails: readonly string[],
  now: Date,
  secret: string,
  /** Silme nedeni (0045): kullanıcı isteği ya da hareketsizlik. Yönetim panelinde sayılır. */
  reason: 'kullanici' | 'hareketsizlik' = 'kullanici',
): Promise<void> {
  const { rows } = await tx.query<{ id: string }>(
    `insert into deletion_log (subject_ref, email_hashes, scope, deleted_at, retain_until, reason)
     select public_id, $2::text[], 'account', $3::timestamptz, $3::timestamptz + make_interval(years => $4), $5
       from users where id = $1
     returning id`,
    [userId, emails.map((e) => proofEmailHash(secret, e)), now, PROOF_RETENTION_YEARS, reason],
  );
  const deletionId = rows[0]?.id;
  if (!deletionId) throw new Error('silme kaydı yazılamadı: kullanıcı bulunamadı');
  await tx.query(
    `insert into consent_proofs (deletion_id, kind, document_version, granted, recorded_at, kanal, dil)
     select $1, kind, document_version, granted, created_at, kanal, dil from consents where user_id = $2 order by id`,
    [deletionId, userId],
  );
}
