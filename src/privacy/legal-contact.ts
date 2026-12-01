/**
 * Veri sorumlusu / satıcının posta adresi ve telefonu (gizlilik politikası §1, ön bilgilendirme formu §1).
 * Kişisel veridir; depoya yazılmaz. Yalnız sunucu ortamından (.env.production) okunur: LEGAL_CONTACT_ADDRESS, LEGAL_CONTACT_PHONE.
 * Üretimde (NODE_ENV=production) ikisi de zorunludur; eksikse sunucu başlamaz (config.ts). Geliştirme ve testte açıkça
 * sahte yer tutucu kullanılır.
 */
export type LegalContact = { readonly address: string; readonly phone: string };

export const DEV_LEGAL_CONTACT: LegalContact = { address: 'Örnek Mah. Örnek Sk. No:1 Örnek/İL', phone: '0 (000) 000 00 00' };

/** Avukat onaylı metinlerdeki satıcı / veri sorumlusu adı ve iletişim e-postası (depoda; onaylı metnin parçası). */
export const LEGAL_NAME = 'Soykan Eren AYDOĞAR';
export const LEGAL_EMAIL = 'destek@poseidonastro.com';

export type LegalContactEnv = {
  readonly NODE_ENV: string;
  readonly LEGAL_CONTACT_ADDRESS?: string | undefined;
  readonly LEGAL_CONTACT_PHONE?: string | undefined;
};

/** Eksik değer üretimde hata, geliştirme/testte yer tutucu. */
export function legalContactFromConfig(env: LegalContactEnv): LegalContact {
  const address = env.LEGAL_CONTACT_ADDRESS?.trim();
  const phone = env.LEGAL_CONTACT_PHONE?.trim();
  if (env.NODE_ENV === 'production' && (!address || !phone)) {
    throw new Error('Üretimde LEGAL_CONTACT_ADDRESS ve LEGAL_CONTACT_PHONE zorunludur (gizlilik politikası ve ön bilgilendirme formu §1).');
  }
  return { address: address || DEV_LEGAL_CONTACT.address, phone: phone || DEV_LEGAL_CONTACT.phone };
}
