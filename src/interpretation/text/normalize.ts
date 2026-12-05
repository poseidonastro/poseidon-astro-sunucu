/**
 * Türkçe metin normalleştirme (soru analizi için).
 *
 * Eşleştirme "katlanmış" (ASCII'ye indirgenmiş) metin üzerinde yapılır: kullanıcılar sık sık Türkçe karakter
 * kullanmadan yazar ("barisacak miyiz"). Sözlük de aynı biçimde katlanır; böylece iki yazım da eşleşir.
 * Bedeli: "kâr/kar", "ölüm/olum" gibi az sayıda ayrım kaybolur; sözlük bunları bağlamla ayırır.
 */

const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** Türkçe kurallarıyla küçük harf (I → ı, İ → i). toUpperCase/toLowerCase Türkçede yanlış sonuç verir. */
export const lowerTr = (s: string) => s.toLocaleLowerCase('tr-TR');

/** Küçük harfli Türkçe metni ASCII harflere indirger. */
export const fold = (s: string) => s.replace(/[çğıöşüâîû]/g, (c) => FOLD[c]!);

/**
 * Soru metnini eşleştirmeye hazırlar: küçük harf, katlama, kesme işaretini sözcük sınırı sayma ("KPSS'de" → "kpss de"; Y99-A: kısaltma tanınır),
 * harf dışı karakterleri boşluğa çevirme, 3+ tekrar eden harfi teke indirme ("lütfeeen" → "lutfen").
 */
export function normalizeQuestion(raw: string): string {
  return fold(lowerTr(raw.normalize('NFC')).replace(/̇/g, ''))
    .replace(/['’`´]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/([a-z])\1{2,}/g, '$1')
    .trim();
}

/** Damerau–Levenshtein uzaklığı (yazım hatası toleransı için; kısa sözcüklerde kullanılır). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}
