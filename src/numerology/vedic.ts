/**
 * Vedik (Hint) numeroloji hesapları — Johari sistemi (K99; iç bilgi tabanı content/numeroloji/kaynak/johari-kurallar.json · hesap).
 * Uygulamanın Pisagor hesaplarından (calc.ts) AYRIDIR; iki sistem karıştırılmaz. Deterministik; yapay zekâ yok.
 *
 * - İndirgeme: dr(n) = 1 + (n − 1) mod 9 (n ≥ 1). Usta sayı yoktur (11 → 2, 22 → 4).
 * - Psişik sayı: yalnız ayın günü (1–31) indirgenir; 10–31 arası günler bileşik sayı olarak da tutulur.
 * - Kader sayısı: gün, ay ve yılın bütün rakamları tek tek toplanır ve indirgenir; ilk toplam bileşik olarak tutulur.
 * - Yıl sayısı (geleceğe projeksiyon): ay + gün + incelenen yılın son iki hanesi + o yıl doğum gününün denk geldiği günün
 *   gezegen sayısı (Pazar 1, Pazartesi 2, Salı 9, Çarşamba 5, Perşembe 3, Cuma 6, Cumartesi 8); sayılar indirgenmeden toplanır,
 *   sonra indirgenir. Kitap yılın sınırını yazmıyor; hesap o yılki doğum gününün hafta gününe dayandığı için yıl, doğum gününden
 *   bir sonraki doğum gününe kadar sayılır (koordinatör kararı, kaynak raporunda). 29 Şubat doğumlularda artık olmayan yılda
 *   doğum günü 28 Şubat kabul edilir (kitapta yok; kaynak raporunda).
 * - Gün sınırı: kitaptaki "gün doğumundan önce doğanlar" notu çeviride tutarsız; resmi doğum tarihi kullanılır.
 */

import { L, localized } from '../i18n/locale.ts';

export const VEDIC_METHOD = 'vedik-johari-1';

export const dr = (n: number): number => {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(L('İndirgenecek sayı pozitif tam sayı olmalı.', 'The number to reduce has to be a positive integer.'));
  return 1 + ((n - 1) % 9);
};
const digitSum = (n: number) => String(n).split('').reduce((a, c) => a + Number(c), 0);

/** Sayı ↔ gezegen (Vedik): 4 Rahu, 7 Ketu. */
const VEDIC_PLANET_TR = { 1: 'Güneş', 2: 'Ay', 3: 'Jüpiter', 4: 'Rahu', 5: 'Merkür', 6: 'Venüs', 7: 'Ketu', 8: 'Satürn', 9: 'Mars' } as const;
export const VEDIC_PLANET: Readonly<Record<keyof typeof VEDIC_PLANET_TR, string>> = localized<Record<keyof typeof VEDIC_PLANET_TR, string>>(VEDIC_PLANET_TR,
  { 1: 'Sun', 2: 'Moon', 3: 'Jupiter', 4: 'Rahu', 5: 'Mercury', 6: 'Venus', 7: 'Ketu', 8: 'Saturn', 9: 'Mars' });
/** Haftanın günlerinin gezegen sayısı (getUTCDay sırası: Pazar = 0). */
export const WEEKDAY_NUMBER = [1, 2, 9, 5, 3, 6, 8] as const;

type CivilDate = { readonly day: number; readonly month: number; readonly year: number };
const check = (d: CivilDate) => {
  if (!Number.isInteger(d.day) || d.day < 1 || d.day > 31 || !Number.isInteger(d.month) || d.month < 1 || d.month > 12 || !Number.isInteger(d.year) || d.year < 1000 || d.year > 9999) {
    throw new RangeError(L('Geçersiz tarih.', 'Invalid date.'));
  }
};

export type VedicNumber = { readonly sayi: number; readonly bilesik: number | null; readonly gezegen: string };
const withPlanet = (sayi: number, bilesik: number | null): VedicNumber => ({ sayi, bilesik, gezegen: VEDIC_PLANET[sayi as keyof typeof VEDIC_PLANET] });

/** Psişik sayı: ayın günü. 10–31 → bileşik. */
export function psychicNumber(d: CivilDate): VedicNumber {
  check(d);
  return withPlanet(dr(d.day), d.day >= 10 ? d.day : null);
}

/** Kader sayısı: bütün rakamların toplamı (ilk toplam bileşik; 10'un altındaysa null). */
export function destinyNumber(d: CivilDate): VedicNumber {
  check(d);
  const total = digitSum(d.day) + digitSum(d.month) + digitSum(d.year);
  return withPlanet(dr(total), total >= 10 ? total : null);
}

export type VedicYear = {
  readonly yil: number;
  /** Bu yıl sayısının geçerli olduğu aralık: o yılki doğum gününden bir sonraki doğum gününe (ISO tarih, bitiş hariç). */
  readonly baslangic: string;
  readonly bitis: string;
  readonly gun: string;
  readonly gunSayisi: number;
  readonly toplam: number;
  readonly sayi: number;
  readonly gezegen: string;
};
const DAY_TR: readonly string[] = localized(['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'], ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const birthdayIn = (b: CivilDate, y: number) => (b.month === 2 && b.day === 29 && !isLeap(y) ? { y, m: 2, d: 28 } : { y, m: b.month, d: b.day });
const iso = (x: { y: number; m: number; d: number }) => `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;

/** Yıl sayısı: `year` yılındaki doğum gününden başlayan bir yıl. */
export function vedicYear(birth: CivilDate, year: number): VedicYear {
  check(birth);
  if (!Number.isInteger(year) || year < birth.year || year > 9999) throw new RangeError(L('Geçersiz yıl.', 'Invalid year.'));
  const bd = birthdayIn(birth, year);
  const weekday = new Date(Date.UTC(bd.y, bd.m - 1, bd.d)).getUTCDay();
  const gunSayisi = WEEKDAY_NUMBER[weekday]!;
  const toplam = birth.month + birth.day + (year % 100) + gunSayisi;
  const sayi = dr(toplam);
  return { yil: year, baslangic: iso(bd), bitis: iso(birthdayIn(birth, year + 1)), gun: DAY_TR[weekday]!, gunSayisi, toplam, sayi, gezegen: VEDIC_PLANET[sayi as keyof typeof VEDIC_PLANET] };
}

/** Bugünü içeren yıl sayısı: bugün bu yılki doğum gününden önceyse önceki yılın sayısı geçerlidir. */
export function currentVedicYear(birth: CivilDate, today: CivilDate): VedicYear {
  const bd = birthdayIn(birth, today.year);
  const before = today.month < bd.m || (today.month === bd.m && today.day < bd.d);
  return vedicYear(birth, before ? today.year - 1 : today.year);
}
