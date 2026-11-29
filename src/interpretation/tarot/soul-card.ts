/**
 * Ruh kartı ve kişilik kartı hesabı (Tarot bilgi tabanı talimatı §13; kaynak kitap s. 43–44). Deterministik; yapay zekâ yok.
 * Kart numaraları uygulamanın Büyük Arkana numaralarıdır (0 Deli … 21 Dünya; kitaptaki sıra ile aynı).
 *
 * Ruh kartı (kaynak s. 43): doğum tarihinin bütün rakamları toplanır; sonuç 10'dan büyük olduğu sürece rakamları toplanarak
 * sadeleştirilir. Ruh kartı her zaman 2–10 arasındadır; 1 (Büyücü) olamaz, çünkü kaynakta 1 "mutlak birliği" temsil eder.
 * Örnek (s. 44): 28.07.1979 (kurgusal tarih; kaynaktaki örnekle aynı yapı) → 2+8+0+7+1+9+7+9 = 43 → 4+3 = 7 (Savaş Arabası).
 *
 * Kişilik kartı (s. 44): doğulan günün sayısı. 21'e kadar doğrudan o kart; 21'den büyükse sadeleştirilir. Sadeleştirmeden gelen
 * kart "altta çalışan" kart olarak birlikte değerlendirilir: 18 → 18 ve 9; 21 → 21 ve 3; 28 → 10 (Kader Çarkı) ve 10'un
 * rakamlarından 1 (Büyücü) ile 0 (Deli). Kaynakta yalnız bu örnekler var; genelleme (iki basamaklı her ana kartın rakam
 * toplamı altta çalışır; 10'a ulaşıldığında 1 ve 0 da eklenir) uygulama sahibinin onayına sunulmuştur (docs/tarot/kaynak-raporu.md).
 */

const digitSum = (n: number) => String(n).split('').reduce((a, c) => a + Number(c), 0);

export type SoulCardResult = {
  /** Doğum tarihi rakamları toplamı. */
  readonly toplam: number;
  /** Sadeleştirme zinciri (ör. [34, 7]). */
  readonly zincir: readonly number[];
  /** Ruh kartı numarası (2–10). */
  readonly kart: number;
};

export type PersonalityCardResult = {
  readonly gun: number;
  /** Ana kişilik kartı (0–21). */
  readonly kart: number;
  /** Altta çalışan kartlar (sadeleştirmeden gelen). */
  readonly altKartlar: readonly number[];
  readonly zincir: readonly number[];
};

export function soulCard(day: number, month: number, year: number): SoulCardResult {
  if (!Number.isInteger(day) || day < 1 || day > 31 || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new RangeError('Geçersiz doğum tarihi.');
  }
  const digits = `${String(day).padStart(2, '0')}${String(month).padStart(2, '0')}${year}`.split('').map(Number);
  const toplam = digits.reduce((a, b) => a + b, 0);
  const zincir = [toplam];
  while (zincir.at(-1)! > 10) zincir.push(digitSum(zincir.at(-1)!));
  const kart = zincir.at(-1)!;
  // Kaynak: 1 olamaz. Gerçek tarihlerde toplam en az 2'dir ve 10'un üstündeki sayıların sadeleşmesi 1 vermez (10'da durur);
  // yine de kural açıkça korunur.
  if (kart < 2) throw new RangeError('Ruh kartı 2–10 arasında olmalı.');
  return { toplam, zincir, kart };
}

export function personalityCard(day: number): PersonalityCardResult {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new RangeError('Geçersiz gün.');
  const zincir = [day];
  while (zincir.at(-1)! > 21) zincir.push(digitSum(zincir.at(-1)!));
  const kart = zincir.at(-1)!;
  const alt: number[] = [];
  let x = kart;
  while (x >= 10) {
    if (x === 10) { alt.push(1, 0); break; }
    x = digitSum(x);
    alt.push(x);
  }
  // 28 → 10 örneğinde ana kart zaten 10: kaynakta "hem Deli hem Büyücü hem Kader Çarkı" (1 ve 0 altta çalışır).
  return { gun: day, kart, altKartlar: [...new Set(alt.filter((n) => n !== kart))], zincir };
}
