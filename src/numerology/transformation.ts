/**
 * Dönüşüm Yılları hesabı (kullanıcı kararı K93, 28.11.2026; docs/numeroloji/metodoloji.md §10). Deterministik; yapay zekâ yok.
 * Kullanıcıya görünen metinlerde yöntemin kaynağına atıf yapılmaz (K93).
 *
 * Yöntem (TRANSFORMATION_METHOD):
 * - Başlangıç sayısı: doğum tarihindeki (GG AA YYYY) bütün rakamların toplamı S. S tek basamaklıysa olduğu gibi, iki
 *   basamaklıysa rakamları BİR KEZ toplanır (28 → 10; 29 → 11). Tam indirgeme yapılmaz.
 * - İlk dönüşüm yılı = doğum yılı + başlangıç sayısı.
 * - Sonraki dönüşüm yılı = önceki dönüşüm yılı + o yılın rakam toplamının tek basamağa indirgenmiş değeri.
 * - Bir yılın dönüşüm sayısı: o yılın rakam toplamı tek basamağa indirgenir (1986 → 24 → 6). İki basamaklı ara toplam
 *   "bileşik sayı" olarak gösterilir (24/6). Döngü göstergesi olduğu için usta sayı korunmaz (2009 → 11 → 2, bileşik 11/2);
 *   bileşik sayıdaki 13, 14, 16, 19 karmik borç sayılmaz (karmik tespit yalnız metodolojideki çekirdek sayılarda).
 * - Aralık: doğum yılından 100 yaşa kadar (yaşam süresi tahmini değildir).
 * - Yaş: dönüşüm yılı − doğum yılı (o yıl içinde doldurulan yaş).
 */

import type { CivilDate } from './calc.ts';

export const TRANSFORMATION_METHOD = 'donusum-1';
export const TRANSFORMATION_SPAN = 100;

const digitSum = (n: number) => String(n).split('').reduce((a, c) => a + Number(c), 0);
const toSingle = (n: number) => { let x = n; while (x > 9) x = digitSum(x); return x; };

export type TransformationYear = {
  readonly year: number;
  /** O yıl içinde doldurulan yaş. */
  readonly age: number;
  /** Yılın rakam toplamı (ör. 1986 → 24). */
  readonly sum: number;
  /** Tek basamağa indirgenmiş dönüşüm sayısı (1–9). */
  readonly number: number;
  /** İki basamaklı ara toplam varsa "24/6" biçiminde gösterilecek bileşik sayı; yoksa null. */
  readonly compound: number | null;
  /** İndirgeme zinciri (ör. [24, 6] ya da [29, 11, 2]). */
  readonly chain: readonly number[];
  /** Sonraki dönüşüm yılına eklenen sayı (= number). */
  readonly step: number;
};

export type TransformationResult = {
  readonly method: typeof TRANSFORMATION_METHOD;
  readonly birthDigits: readonly number[];
  /** Doğum tarihi rakam toplamı (S). */
  readonly birthSum: number;
  /** Başlangıç sayısı (S tek basamaklıysa S; değilse rakamlarının bir kez toplamı). */
  readonly start: number;
  readonly firstYearExpr: string;
  readonly years: readonly TransformationYear[];
};

function chainOf(n: number): number[] {
  const c = [n];
  while (c.at(-1)! > 9) c.push(digitSum(c.at(-1)!));
  return c;
}

export function transformationYears(birth: CivilDate): TransformationResult {
  const pad = (n: number) => String(n).padStart(2, '0');
  const birthDigits = `${pad(birth.day)}${pad(birth.month)}${birth.year}`.split('').map(Number);
  const birthSum = birthDigits.reduce((a, b) => a + b, 0);
  const start = birthSum > 9 ? digitSum(birthSum) : birthSum;
  const years: TransformationYear[] = [];
  let y = birth.year + start;
  const last = birth.year + TRANSFORMATION_SPAN;
  while (y <= last) {
    const sum = digitSum(y);
    const chain = chainOf(sum);
    const number = toSingle(sum);
    years.push({ year: y, age: y - birth.year, sum, number, compound: sum > 9 ? sum : null, chain, step: number });
    y += number;
  }
  return { method: TRANSFORMATION_METHOD, birthDigits, birthSum, start, firstYearExpr: `${birth.year} + ${start} = ${birth.year + start}`, years };
}

/** Bugüne göre önceki, mevcut ve sonraki dönüşüm yılı (mevcut: bu takvim yılı bir dönüşüm yılıysa). */
export function transformationContext(result: TransformationResult, currentYear: number) {
  const current = result.years.find((t) => t.year === currentYear) ?? null;
  const previous = [...result.years].reverse().find((t) => t.year < currentYear) ?? null;
  const next = result.years.find((t) => t.year > currentYear) ?? null;
  return { current, previous, next, yearsUntilNext: next ? next.year - currentYear : null };
}

/** Tekrarlanan dönüşüm sayıları: sıklık (çoktan aza), tekrarlanan bileşik sayılar ve ardışık sayı geçişleri. */
export function transformationRepeats(result: TransformationResult) {
  const freq = new Map<number, number>();
  const comp = new Map<number, number>();
  for (const t of result.years) {
    freq.set(t.number, (freq.get(t.number) ?? 0) + 1);
    if (t.compound !== null) comp.set(t.compound, (comp.get(t.compound) ?? 0) + 1);
  }
  const numbers = [...freq.entries()].map(([number, count]) => ({ number, count })).sort((a, b) => b.count - a.count || a.number - b.number);
  const compounds = [...comp.entries()].filter(([, c]) => c > 1).map(([compound, count]) => ({ compound, count })).sort((a, b) => b.count - a.count || a.compound - b.compound);
  const pairs = new Map<string, number>();
  for (let i = 1; i < result.years.length; i++) {
    const k = `${result.years[i - 1]!.number}-${result.years[i]!.number}`;
    pairs.set(k, (pairs.get(k) ?? 0) + 1);
  }
  const transitions = [...pairs.entries()].map(([pair, count]) => ({ pair, count })).sort((a, b) => b.count - a.count || a.pair.localeCompare(b.pair));
  return { numbers, compounds, transitions };
}
