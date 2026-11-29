import type { Db } from '../db/types.ts';

/**
 * Kullanım Koşulları ve Abonelik Sözleşmesi'nin yürürlükteki sürümü (avukat imzalı metin 29.11.2026; GET /kosullar).
 * Metin değişirse yeni sürüm yazılır; kabul ettiği sürüm bundan farklı olan kullanıcı uygulamada yeniden onay ekranını görür.
 * Mobil uygulamadaki karşılığı: mobile/src/legal/links.ts TERMS_VERSION (ikisi aynı olmalı).
 */
export const TERMS_VERSION = 'kosullar-2026-11-29-v3'; // v3 (avukat, 29.11.2026): rektifikasyon maddesi çıkarıldı, 6 aylık plan ve üç planda deneme, destek@ e-postası

/** Kullanıcının en son kabul ettiği koşul sürümü (terms_of_use onayı); hiç kabul yoksa veya son kayıt geri alma ise null. */
export async function acceptedTermsVersion(db: Db, userId: string): Promise<string | null> {
  const { rows } = await db.query<{ document_version: string; granted: boolean }>(
    `select document_version, granted from consents
      where user_id = $1 and kind = 'terms_of_use'
      order by created_at desc, id desc limit 1`,
    [userId],
  );
  const r = rows[0];
  return r?.granted ? r.document_version : null;
}
