import type { Db } from '../db/types.ts';
import { locale, type Locale } from '../i18n/locale.ts';

/**
 * Kullanım Koşulları ve Abonelik Sözleşmesi'nin yürürlükteki sürümü (avukat imzalı metin 29.11.2026; GET /kosullar).
 * Metin değişirse yeni sürüm yazılır; kabul ettiği sürüm bundan farklı olan kullanıcı uygulamada yeniden onay ekranını görür.
 * Mobil uygulamadaki karşılığı: mobile/src/legal/links.ts TERMS_VERSION (ikisi aynı olmalı).
 */
export const TERMS_VERSION = 'kosullar-2026-12-26-v5'; // v5 (26.12.2026, K-DENEME-1): §7 deneme süresi plana göre: aylık 3 gün, 6 aylık ve yıllık 7 gün
/** Önceki sürüm (v4, 22.12.2026, avukat cevabı m.2): §9'daki "en geç 15 gün" iade cümlesi yerine avukatın "yürürlükteki mevzuatta öngörülen süreler" cümlesi. Kaynak dosyası değişmeden kalır. */
export const TERMS_PREVIOUS = 'kosullar-2026-12-22-v4';
/** v3 (avukat 29.11.2026): rektifikasyon maddesi çıkarıldı, 6 aylık plan ve üç planda deneme, destek@ e-postası. */
export const TERMS_V3 = 'kosullar-2026-11-29-v3';
/**
 * Daha önce yürürlükte olan ve kabul kayıtlarında bulunabilen sürümler. Bu sürümü kabul etmiş kullanıcı güncel sürümü kabul
 * etmiş sayılmaz: GET /v1/me'de termsVersion ≠ currentTermsVersion olur ve uygulama yeniden onay ekranını gösterir
 * (mobile/src/components/TermsGate.tsx); POST /v1/me/kosullar-onayi bu sürümleri 409 ile reddeder.
 */
export const TERMS_OLDER: readonly string[] = [TERMS_PREVIOUS, TERMS_V3];

/**
 * Kullanıcının verilen dilde (varsayılan: istek dili) en son kabul ettiği koşul sürümü (terms_of_use onayı); hiç kabul yoksa
 * veya son kayıt geri alma ise null. K8: dil başına ayrı bakılır; Türkçe kullanıcının Türkçe onayı aynen geçerli kalır,
 * İngilizceye geçen kullanıcı İngilizce metni bir kez onaylar, Türkçeye dönünce güncel Türkçe onayı yeniden geçerli olur.
 */
export async function acceptedTermsVersion(db: Db, userId: string, lang: Locale = locale()): Promise<string | null> {
  const { rows } = await db.query<{ document_version: string; granted: boolean }>(
    `select document_version, granted from consents
      where user_id = $1 and kind = 'terms_of_use' and dil = $2
      order by created_at desc, id desc limit 1`,
    [userId, lang],
  );
  const r = rows[0];
  return r?.granted ? r.document_version : null;
}
