import type { ChartBodyKey, NatalChart } from './natal.ts';
import { ELEMENT } from './dignities.ts';
import { elementsAndModalities } from './natal-details.ts';
import type { Sign } from './zodiac.ts';
import { L } from '../i18n/locale.ts';

/**
 * Element ve Nitelikler modülü — MERKEZİ HESAP (talimat 02.12.2026, docs/talimatlar/element-nitelik-modulu.md).
 * Ekran, yorum motoru ve PDF bu fonksiyonun çıktısını kullanır; puanlar elementsAndModalities ile aynı kaynaktan (15 puan, WEIGHTS) gelir.
 *
 * Yüzde: puan / toplam × 100, virgülden sonra bir basamak (§3). Toplam 100'e zorlanmaz; eşit puan eşit yüzde. Baskınlık ham puanla.
 *
 * Sınıflandırma yöntemi (§8/09 "merkezi, belgelenmiş ve tutarlı yöntem"; BALANCE_METHOD ile sürümlenir):
 *   Beklenen pay: element için %25 (4 element), nitelik için %33,3 (3 nitelik).
 *   - yok:     puan 0 (yalnız puanlama kapsamında; haritanın tamamında yokluk anlamına gelmez)
 *   - dusuk:   0 < pay ≤ beklenen × 0,5   (element ≤ %12,5; nitelik ≤ %16,7)
 *   - fazla:   pay ≥ beklenen × 1,6       (element ≥ %40;   nitelik ≥ %53,3)
 *   - dengeli: arada kalan
 *   Bir element yalnız en yüksek puanlı olduğu için "fazla" sayılmaz; eşiği geçmesi gerekir.
 * Polarite: Aktif (eril) = Ateş + Hava; Alıcı (dişil) = Toprak + Su. Geleneksel sembolizmdir; cinsiyetle ilgisi yoktur.
 */

export const BALANCE_METHOD = {
  surum: 'element-denge-v1',
  fazlaKat: 1.6,
  dusukKat: 0.5,
  aciklama:
    'Her elementin beklenen payı %25, her niteliğin %33,3 kabul edilir. Payı beklenenin 1,6 katına ulaşan (element için %40 ve üstü) "fazla", ' +
    'yarısını geçmeyen (element için %12,5 ve altı) "düşük", puan almayan "puanlamada temsil edilmiyor" sayılır. Yalnız en yüksek puanı almak ' +
    '"fazla" sayılmak için yeterli değildir.',
} as const;
/** İngilizce yöntem notu (aynı anahtarlar ve sayılar; yalnız açıklama metni çevrilir). */
const BALANCE_METHOD_EN = {
  ...BALANCE_METHOD,
  aciklama:
    'Each element’s expected share is taken as 25%, and each modality’s as 33.3%. A share that reaches 1.6 times the expected value (40% or more for an element) counts as ' +
    '“overrepresented”; a positive share no higher than half the expected value (12.5% or less for an element) counts as “low”, and a score of zero counts as “not represented in the scoring”. ' +
    'Simply having the highest score isn’t enough to count as “overrepresented”.',
};
export type BalanceMethod = { readonly surum: string; readonly fazlaKat: number; readonly dusukKat: number; readonly aciklama: string };

export type ElementKey = 'ates' | 'toprak' | 'hava' | 'su';
export type ModalityKey = 'oncu' | 'sabit' | 'degisken';
export type Level = 'yok' | 'dusuk' | 'dengeli' | 'fazla';
export type Indicator = { readonly key: string; readonly sign: Sign; readonly puan: number };
export type Category = { readonly puan: number; readonly yuzde: number; readonly seviye: Level; readonly gostergeler: readonly Indicator[] };

export const ELEMENT_KEYS: readonly ElementKey[] = ['ates', 'toprak', 'hava', 'su'];
export const MODALITY_KEYS: readonly ModalityKey[] = ['oncu', 'sabit', 'degisken'];
/** Doğal evler: Ateş 1-5-9, Toprak 2-6-10, Hava 3-7-11, Su 4-8-12 (telafi edici göstergelerde kullanılır). */
export const NATURAL_HOUSES: Readonly<Record<ElementKey, readonly number[]>> = { ates: [1, 5, 9], toprak: [2, 6, 10], hava: [3, 7, 11], su: [4, 8, 12] };

export type ElementBalance = {
  readonly yontem: BalanceMethod;
  readonly toplamPuan: number;
  readonly saatBiliniyor: boolean;
  readonly ayDahil: boolean;
  readonly ayNotu: string | null;
  readonly elementler: Readonly<Record<ElementKey, Category>>;
  readonly nitelikler: Readonly<Record<ModalityKey, Category>>;
  readonly polarite: {
    readonly aktif: { readonly puan: number; readonly yuzde: number };
    readonly alici: { readonly puan: number; readonly yuzde: number };
    readonly baskin: 'aktif' | 'alici' | 'esit';
  };
  readonly ozet: {
    readonly baskinElementler: readonly ElementKey[];
    readonly enDusukElementler: readonly ElementKey[];
    readonly temsilEdilmeyenElementler: readonly ElementKey[];
    readonly fazlaElementler: readonly ElementKey[];
    readonly dusukElementler: readonly ElementKey[];
    readonly baskinNitelikler: readonly ModalityKey[];
    readonly enDusukNitelikler: readonly ModalityKey[];
    readonly temsilEdilmeyenNitelikler: readonly ModalityKey[];
  };
  /** Puanlamaya girmeyen ama ilgili elementi taşıyan göstergeler (dış gezegenler, düğümler, Kiron) ve doğal ev yerleşimleri. */
  readonly telafi: Readonly<Record<ElementKey, { readonly disGostergeler: ReadonlyArray<{ readonly key: ChartBodyKey; readonly sign: Sign }>; readonly evYerlesimleri: ReadonlyArray<{ readonly key: ChartBodyKey; readonly house: number }> }>>;
};

/** Bir basamak, yarım yukarı (53,333 → 53,3; 46,666 → 46,7). */
export const pct1 = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 1000 + 1e-9) / 10 : 0);

const levelOf = (puan: number, total: number, expected: number): Level => {
  if (puan <= 0) return 'yok';
  const share = puan / total;
  if (share >= expected * BALANCE_METHOD.fazlaKat - 1e-9) return 'fazla';
  if (share <= expected * BALANCE_METHOD.dusukKat + 1e-9) return 'dusuk';
  return 'dengeli';
};

const extremes = <K extends string>(keys: readonly K[], puan: (k: K) => number) => {
  const vals = keys.map(puan);
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  return { max: keys.filter((k) => puan(k) === max), min: keys.filter((k) => puan(k) === min) };
};

const SIGN_OF = (chart: NatalChart, key: string): Sign | null => {
  if (key === 'ascendant') return chart.angles?.ascendant.sign ?? null;
  if (key === 'midheaven') return chart.angles?.midheaven.sign ?? null;
  return chart.bodies.find((b) => b.key === key)?.sign ?? null;
};

const OUTSIDE: readonly ChartBodyKey[] = ['uranus', 'neptune', 'pluto', 'northNode', 'southNode', 'chiron'];
const HOUSED: readonly ChartBodyKey[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

export function elementBalance(chart: NatalChart): ElementBalance {
  const base = elementsAndModalities(chart);
  const total = base.toplamPuan;
  const cat = <K extends string>(table: Record<string, { puan: number; katilanlar: string[] }>, k: K, expected: number): Category => {
    const v = table[k]!;
    return {
      puan: v.puan,
      yuzde: pct1(v.puan, total),
      seviye: levelOf(v.puan, total, expected),
      gostergeler: v.katilanlar.map((key) => ({ key, sign: SIGN_OF(chart, key)!, puan: base.agirliklar[key] ?? 0 })),
    };
  };
  const elementler = Object.fromEntries(ELEMENT_KEYS.map((k) => [k, cat(base.elementler, k, 1 / 4)])) as Record<ElementKey, Category>;
  const nitelikler = Object.fromEntries(MODALITY_KEYS.map((k) => [k, cat(base.nitelikler, k, 1 / 3)])) as Record<ModalityKey, Category>;

  const aktif = elementler.ates.puan + elementler.hava.puan;
  const alici = elementler.toprak.puan + elementler.su.puan;

  const el = extremes(ELEMENT_KEYS, (k) => elementler[k].puan);
  const mo = extremes(MODALITY_KEYS, (k) => nitelikler[k].puan);

  const telafi = Object.fromEntries(ELEMENT_KEYS.map((k) => [k, {
    disGostergeler: OUTSIDE.flatMap((key) => {
      const b = chart.bodies.find((x) => x.key === key);
      return b && ELEMENT[b.sign] === k ? [{ key, sign: b.sign }] : [];
    }),
    evYerlesimleri: chart.houses && chart.timeKnown
      ? HOUSED.flatMap((key) => {
        const b = chart.bodies.find((x) => x.key === key);
        return b && b.house !== null && NATURAL_HOUSES[k].includes(b.house) ? [{ key, house: b.house }] : [];
      })
      : [],
  }])) as unknown as ElementBalance['telafi'];

  return {
    yontem: L<BalanceMethod>(BALANCE_METHOD, BALANCE_METHOD_EN),
    toplamPuan: total,
    saatBiliniyor: chart.timeKnown,
    ayDahil: base.ayDahil,
    ayNotu: base.ayNotu === null ? null : L(base.ayNotu, 'Because the birth time is unknown, the Moon may be in either of two signs on that day, so it was left out of the element and modality scores.'),
    elementler,
    nitelikler,
    polarite: { aktif: { puan: aktif, yuzde: pct1(aktif, total) }, alici: { puan: alici, yuzde: pct1(alici, total) }, baskin: aktif > alici ? 'aktif' : alici > aktif ? 'alici' : 'esit' },
    ozet: {
      baskinElementler: el.max,
      enDusukElementler: el.min,
      temsilEdilmeyenElementler: ELEMENT_KEYS.filter((k) => elementler[k].puan === 0),
      fazlaElementler: ELEMENT_KEYS.filter((k) => elementler[k].seviye === 'fazla'),
      dusukElementler: ELEMENT_KEYS.filter((k) => elementler[k].seviye === 'dusuk' || elementler[k].seviye === 'yok'),
      baskinNitelikler: mo.max,
      enDusukNitelikler: mo.min,
      temsilEdilmeyenNitelikler: MODALITY_KEYS.filter((k) => nitelikler[k].puan === 0),
    },
    telafi,
  };
}

/** Saf hesap testi için: puan tablosundan özet (harita olmadan). Ekrandaki/PDF'teki rakamlarla aynı kurallar. */
export function balanceFromScores(el: Record<ElementKey, number>, mo: Record<ModalityKey, number>) {
  const total = ELEMENT_KEYS.reduce((s, k) => s + el[k], 0);
  const e = extremes(ELEMENT_KEYS, (k) => el[k]);
  const m = extremes(MODALITY_KEYS, (k) => mo[k]);
  const aktif = el.ates + el.hava;
  const alici = el.toprak + el.su;
  return {
    elementYuzde: Object.fromEntries(ELEMENT_KEYS.map((k) => [k, pct1(el[k], total)])) as Record<ElementKey, number>,
    nitelikYuzde: Object.fromEntries(MODALITY_KEYS.map((k) => [k, pct1(mo[k], total)])) as Record<ModalityKey, number>,
    elementSeviye: Object.fromEntries(ELEMENT_KEYS.map((k) => [k, levelOf(el[k], total, 1 / 4)])) as Record<ElementKey, Level>,
    nitelikSeviye: Object.fromEntries(MODALITY_KEYS.map((k) => [k, levelOf(mo[k], total, 1 / 3)])) as Record<ModalityKey, Level>,
    aktif: pct1(aktif, total),
    alici: pct1(alici, total),
    baskinPolarite: aktif > alici ? 'aktif' : alici > aktif ? 'alici' : 'esit',
    baskinElementler: e.max,
    enDusukElementler: e.min,
    temsilEdilmeyen: ELEMENT_KEYS.filter((k) => el[k] === 0),
    baskinNitelikler: m.max,
    enDusukNitelikler: m.min,
  };
}

