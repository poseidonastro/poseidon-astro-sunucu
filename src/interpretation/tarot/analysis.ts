import type { Card } from '../content/tarot.ts';

/**
 * Tarot ve rune açılımının sayısal analizi (talimat: tarot yeniden yapılandırma §7, §9; K72-A kural tabanlı). Bütün hesaplar
 * deterministiktir ve yalnız çekilen kartlardan yapılır; yorum metni üretmez (metinler bölüm üreticilerindedir).
 *
 * - Arkana dağılımı (tarot): toplam, Büyük ve Küçük Arkana sayısı ve yüzdesi.
 * - Element dağılımı (tarot): yalnız Küçük Arkana üzerinden (Asalar Ateş, Kupalar Su, Kılıçlar Hava, Tılsımlar Toprak).
 *   Küçük Arkana yoksa hesaplanmaz (null; sıfıra bölme yok).
 * - Aett dağılımı (rune, K73-B uyarlaması): Freyr, Hagal, Tyr aettleri; bütün runeler üzerinden (runelerde Arkana ayrımı yok).
 * - Düz/ters dağılımı: yalnız ters gelebilen kartlar üzerinden; ters gelmeyen runeler ayrıca sayılır.
 * - Tekrarlar (tarot): aynı sayıdaki Küçük Arkana kartları (As–Onlu), aynı rütbedeki saray kartları, aynı seri.
 *
 * Yüzdeler iki ondalıkla ve toplamı tam 100 olacak biçimde (en büyük kalan yöntemi) verilir.
 */
export type Pay = { readonly sayi: number; readonly yuzde: number };
export type RuneYon = {
  readonly toplam: number;
  readonly duz: Pay;
  readonly ters: Pay;
  readonly bagimsiz: Pay;
  readonly uygun: { readonly taban: number; readonly duz: Pay; readonly ters: Pay } | null;
};
export type ElementKey = 'ates' | 'su' | 'hava' | 'toprak';
export type AettKey = 'freyr' | 'hagal' | 'tyr';
export type Analysis = {
  readonly tur: 'tarot' | 'rune';
  readonly toplam: number;
  /** Tarot: Büyük ve Küçük Arkana (rune'da null). */
  readonly arkana: { readonly buyuk: Pay; readonly kucuk: Pay } | null;
  /** Tarot: Küçük Arkana üzerinden element dağılımı; Küçük Arkana yoksa null. */
  readonly element: Readonly<Record<ElementKey, Pay>> | null;
  /** Rune: aett dağılımı (tarot'ta null). */
  readonly aett: Readonly<Record<AettKey, Pay>> | null;
  /** Ters gelebilen kartlar üzerinden düz/ters; hiçbiri ters gelemiyorsa null. */
  readonly yon: { readonly duz: Pay; readonly ters: Pay } | null;
  /** Ters gelemeyen (simetrik) rune sayısı. */
  readonly tersOlmayan: number;
  /**
   * Rune (rune düzeltme §4): üç yön durumu bütün runeler üzerinden (Düz / Ters / Yön Bağımsız; toplam %100) ve
   * ayrıca yalnız yön değişimine uygun runeler üzerinden ikinci hesap (taban açıkça verilir; uygun rune yoksa null).
   * Yalnız rune açılımlarında bulunur (tarot çıktısı değişmez).
   */
  readonly runeYon?: RuneYon;
  /** Tekrar eden sayılar (As=1 … Onlu=10): yalnız iki ve üzeri. */
  readonly sayiTekrar: ReadonlyArray<{ readonly sayi: number; readonly kartlar: readonly number[] }>;
  /** Saray kartları rütbeye göre (Prens, Şövalye, Kraliçe, Kral): yalnız iki ve üzeri; ayrıca toplam saray kartı sayısı. */
  readonly sarayTekrar: ReadonlyArray<{ readonly rutbe: number; readonly kartlar: readonly number[] }>;
  readonly saray: readonly number[];
  /** En kalabalık seri (tarot: seri; rune: aett) en az iki kartla. */
  readonly seri: { readonly ad: string; readonly kartlar: readonly number[] } | null;
  readonly buyukKartlar: readonly number[];
};

export const SUIT_ELEMENT: Readonly<Record<string, ElementKey>> = { asalar: 'ates', kupalar: 'su', kiliclar: 'hava', tilsimlar: 'toprak' };
export const ELEMENT_AD: Readonly<Record<ElementKey, string>> = { ates: 'Ateş', su: 'Su', hava: 'Hava', toprak: 'Toprak' };
export const SERI_AD: Readonly<Record<string, string>> = { asalar: 'Asalar', kupalar: 'Kupalar', kiliclar: 'Kılıçlar', tilsimlar: 'Tılsımlar', freyr: 'Freyr aetti', hagal: 'Hagal aetti', tyr: 'Tyr aetti' };
export const SAYI_AD: Readonly<Record<number, string>> = { 1: 'As', 2: 'İkili', 3: 'Üçlü', 4: 'Dörtlü', 5: 'Beşli', 6: 'Altılı', 7: 'Yedili', 8: 'Sekizli', 9: 'Dokuzlu', 10: 'Onlu' };
export const RUTBE_AD: Readonly<Record<number, string>> = { 11: 'Prens', 12: 'Şövalye', 13: 'Kraliçe', 14: 'Kral' };

/*
 * İngilizce görünen adlar (İngilizce sürüm, 22.12.2026). Yukarıdaki Türkçe tablolar makine değeri ve arama anahtarı olarak
 * kalır (Analysis.seri.ad Türkçe kalır; bölüm kalıplarındaki arama bu adla yapılır); metne yalnız İngilizce istekte bunlar girer.
 */
/** Element adları küçük harfle (cümle içinde: "fire", "water"). */
export const ELEMENT_AD_EN: Readonly<Record<ElementKey, string>> = { ates: 'fire', su: 'water', hava: 'air', toprak: 'earth' };
export const SERI_AD_EN: Readonly<Record<string, string>> = { asalar: 'Wands', kupalar: 'Cups', kiliclar: 'Swords', tilsimlar: 'Pentacles', freyr: 'Freyr’s aett', hagal: 'Hagal’s aett', tyr: 'Tyr’s aett' };
/** Çoğul sayı adları ("three Twos", "the repetition of Aces"). */
export const SAYI_AD_EN_PL: Readonly<Record<number, string>> = { 1: 'Aces', 2: 'Twos', 3: 'Threes', 4: 'Fours', 5: 'Fives', 6: 'Sixes', 7: 'Sevens', 8: 'Eights', 9: 'Nines', 10: 'Tens' };
/** Çoğul saray rütbeleri (Prens = Page). */
export const RUTBE_AD_EN_PL: Readonly<Record<number, string>> = { 11: 'Pages', 12: 'Knights', 13: 'Queens', 14: 'Kings' };
/** Türkçe seri adından (Analysis.seri.ad) İngilizce görünen ada. */
export const seriAdEn = (trAd: string): string => {
  const key = Object.entries(SERI_AD).find(([, v]) => v === trAd)?.[0];
  return (key && SERI_AD_EN[key]) ?? trAd;
};

/** Yüzdeler (iki ondalık), toplamı tam 100.00: en büyük kalan yöntemi (yüzde birlik birimlerle). Toplam 0 ise hepsi 0. */
export function percentages(counts: readonly number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const raw = counts.map((c) => (c * 10000) / total);
  const floor = raw.map(Math.floor);
  let rest = 10000 - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - floor[i]!, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (rest <= 0) break; floor[i]! += 1; rest--; }
  return floor.map((x) => x / 100);
}

const pays = <K extends string>(keys: readonly K[], counts: Readonly<Record<K, number>>): Record<K, Pay> => {
  const ps = percentages(keys.map((k) => counts[k]));
  return Object.fromEntries(keys.map((k, i) => [k, { sayi: counts[k], yuzde: ps[i]! }])) as Record<K, Pay>;
};

export function analyzeSpread(cards: readonly Card[], reversed: readonly boolean[]): Analysis {
  const rune = cards.length > 0 && cards.every((c) => c.arkana === 'rune');
  const idx = cards.map((_, i) => i);
  const minors = idx.filter((i) => cards[i]!.arkana === 'kucuk');
  const majors = idx.filter((i) => cards[i]!.arkana === 'buyuk');

  const arkana = rune ? null : (() => {
    const p = percentages([majors.length, minors.length]);
    return { buyuk: { sayi: majors.length, yuzde: p[0]! }, kucuk: { sayi: minors.length, yuzde: p[1]! } };
  })();

  const ELEMENTS: readonly ElementKey[] = ['ates', 'su', 'hava', 'toprak'];
  const element = rune || !minors.length ? null : pays(ELEMENTS, Object.fromEntries(ELEMENTS.map((e) => [e, minors.filter((i) => SUIT_ELEMENT[cards[i]!.takim ?? ''] === e).length])) as Record<ElementKey, number>);

  const AETTS: readonly AettKey[] = ['freyr', 'hagal', 'tyr'];
  const aett = rune && cards.length ? pays(AETTS, Object.fromEntries(AETTS.map((a) => [a, idx.filter((i) => cards[i]!.takim === a).length])) as Record<AettKey, number>) : null;

  const reversible = idx.filter((i) => !cards[i]!.tersOlmaz);
  const ters = reversible.filter((i) => reversed[i]).length;
  const yon = reversible.length ? (() => {
    const p = percentages([reversible.length - ters, ters]);
    return { duz: { sayi: reversible.length - ters, yuzde: p[0]! }, ters: { sayi: ters, yuzde: p[1]! } };
  })() : null;

  const runeYon: RuneYon | null = rune ? (() => {
    const bag = idx.length - reversible.length, duz = reversible.length - ters;
    const p = percentages([duz, ters, bag]);
    const q = reversible.length ? percentages([duz, ters]) : null;
    return {
      toplam: idx.length, duz: { sayi: duz, yuzde: p[0]! }, ters: { sayi: ters, yuzde: p[1]! }, bagimsiz: { sayi: bag, yuzde: p[2]! },
      uygun: q ? { taban: reversible.length, duz: { sayi: duz, yuzde: q[0]! }, ters: { sayi: ters, yuzde: q[1]! } } : null,
    };
  })() : null;

  const group = (keyOf: (i: number) => number | null) => {
    const m = new Map<number, number[]>();
    for (const i of idx) { const k = keyOf(i); if (k !== null) m.set(k, [...(m.get(k) ?? []), i]); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  };
  const sayiTekrar = rune ? [] : group((i) => (cards[i]!.arkana === 'kucuk' && cards[i]!.numara <= 10 ? cards[i]!.numara : null))
    .filter(([, ks]) => ks.length >= 2).map(([sayi, kartlar]) => ({ sayi, kartlar }));
  const sarayGroups = rune ? [] : group((i) => (cards[i]!.arkana === 'kucuk' && cards[i]!.numara >= 11 ? cards[i]!.numara : null));
  const sarayTekrar = sarayGroups.filter(([, ks]) => ks.length >= 2).map(([rutbe, kartlar]) => ({ rutbe, kartlar }));
  const saray = sarayGroups.flatMap(([, ks]) => ks).sort((a, b) => a - b);

  const bySeri = new Map<string, number[]>();
  for (const i of idx) { const t = cards[i]!.takim; if (t) bySeri.set(t, [...(bySeri.get(t) ?? []), i]); }
  const topSeri = [...bySeri.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
  const seri = topSeri && topSeri[1].length >= 2 ? { ad: SERI_AD[topSeri[0]] ?? topSeri[0], kartlar: topSeri[1] } : null;

  return {
    tur: rune ? 'rune' : 'tarot', toplam: cards.length, arkana, element, aett, yon,
    tersOlmayan: idx.length - reversible.length, ...(runeYon ? { runeYon } : {}), sayiTekrar, sarayTekrar, saray, seri, buyukKartlar: majors,
  };
}
