import { timingSafeEqual } from 'node:crypto';

import { normalizeEmail } from './crypto.ts';

/**
 * Mağaza inceleme hesabı (K82-A, 27.11.2026). Google Play ve App Store incelemecileri yeni hesap açmaz ve e-posta
 * kodunu alamaz; bu yüzden yalnız TEK bir adres için sunucu ortamındaki sabit 6 haneli kod kabul edilir.
 * - Yapılandırma yalnız sunucudadır (REVIEW_LOGIN_EMAIL + REVIEW_LOGIN_CODE); repoya girmez. Tanımsızsa özellik kapalıdır.
 * - O adrese e-posta gönderilmez ve normal kod üretilmez; diğer bütün adresler normal akıştadır.
 * - Kaba kuvvete karşı: MAX_FAILURES yanlış denemeden sonra inceleme girişi süreç yeniden başlatılana kadar kapanır.
 * - Hesap sıradan bir e-posta hesabıdır; Premium yönetici aracıyla (premium-cli) elle verilir, inceleme bitince geri alınır.
 */
export const REVIEW_MAX_FAILURES = 10;

export type ReviewLogin = {
  /** Bu adres inceleme adresi mi (büyük/küçük harf ve boşluk farkı gözetmez)? */
  readonly isReviewEmail: (email: string) => boolean;
  /** Kodu doğrular. Kilitliyse ya da kod yanlışsa false. */
  readonly verify: (code: string) => boolean;
  readonly locked: () => boolean;
};

export function createReviewLogin(rawEmail: string, code: string, maxFailures = REVIEW_MAX_FAILURES): ReviewLogin {
  if (!/^\d{6}$/.test(code)) throw new Error('REVIEW_LOGIN_CODE 6 haneli rakam olmalı');
  const email = normalizeEmail(rawEmail);
  const expected = Buffer.from(code);
  let failures = 0;
  return {
    isReviewEmail: (e) => normalizeEmail(e) === email,
    locked: () => failures >= maxFailures,
    verify: (given) => {
      if (failures >= maxFailures) return false;
      const got = Buffer.from(given);
      const ok = got.length === expected.length && timingSafeEqual(got, expected);
      if (!ok) failures += 1;
      return ok;
    },
  };
}

/** Ortam değişkenlerinden: ikisi de boşsa null (kapalı); yalnız biri verildiyse başlatma hatası. */
export function reviewLoginFromEnv(email: string | undefined, code: string | undefined): ReviewLogin | null {
  if (!email && !code) return null;
  if (!email || !code) throw new Error('REVIEW_LOGIN_EMAIL ve REVIEW_LOGIN_CODE birlikte verilmeli');
  return createReviewLogin(email, code);
}
