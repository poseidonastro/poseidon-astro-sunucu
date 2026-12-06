import type { NatalChart } from '../../astrology/natal.ts';
import { ELEMENT as EL, EXALTATION, isClassical, MODALITY as MO, MODERN_RULER, modernRulership, opposite, rulerOf, TRADITIONAL_RULER, WEIGHTS, type RulerSystem } from '../../astrology/dignities.ts';
import { STELLIUM_MIN } from '../../astrology/formations.ts';
import { moonDayRange } from '../../astrology/moon-range.ts';
import { SIGNS, type Sign } from '../../astrology/zodiac.ts';

/**
 * Doğum haritasında önem sıralaması (yorum motoru 7. adım). İçerik gerektirmez; saf hesap.
 * Hangi yerleşimin yorumda öne çıkacağını belirler: gezegen ağırlığı, harita yöneticisi, açısal konum,
 * açı noktalarına yakınlık, açıların darlığı, asalet. Ayrıca element/nitelik dengesi, yığılmalar, yarımküreler.
 *
 * Geleneksel tablolar (yönetici, yücelim, zarar, düşüş) yaygın kabul gören değerlerdir.
 * Puan ağırlıkları tasarım kararıdır (EMPHASIS_VERSION ile sürümlenir); yorum metnini değil, sırayı etkiler.
 */

export const EMPHASIS_VERSION = '0.2.0'; // 0.2.0: dominantElements/dominantModalities (eşitlik);

export const PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
export type Planet = (typeof PLANETS)[number];

// Tablolar tek kaynaktan (astrology/dignities.ts, K41-3): rapor ve yorum aynı yöneticilik, asalet ve element ağırlıklarını kullanır.
const EL_TR = { ates: 'ateş', toprak: 'toprak', hava: 'hava', su: 'su' } as const;
const MO_TR = { oncu: 'öncü', sabit: 'sabit', degisken: 'değişken' } as const;
export const ELEMENT: Record<Sign, 'ateş' | 'toprak' | 'hava' | 'su'> = Object.fromEntries(SIGNS.map((s) => [s, EL_TR[EL[s]]])) as Record<Sign, 'ateş' | 'toprak' | 'hava' | 'su'>;
export const MODALITY: Record<Sign, 'öncü' | 'sabit' | 'değişken'> = Object.fromEntries(SIGNS.map((s) => [s, MO_TR[MO[s]]])) as Record<Sign, 'öncü' | 'sabit' | 'değişken'>;

/** Modern yönetici (geriye dönük uyumluluk için dışa aktarılır). Harita yöneticisi hesap ayarındaki sisteme göre seçilir. */
export const RULER: Readonly<Record<Sign, Planet>> = MODERN_RULER;

export type Dignity = 'yonetim' | 'yucelim' | 'zarar' | 'dusus' | null;

/**
 * Yorumda anılan temel asalet. Klasik gezegenler: geleneksel (Lilly) yönetici/yücelim/zarar/düşüş (rapordaki gezegen güçleriyle aynı).
 * Uranüs/Neptün/Plüton: modern yöneticilik ve karşısı (raporda "modern yöneticilik" olarak, puansız gösterilen bilgi).
 */
export function dignityOf(planet: Planet, sign: Sign): Dignity {
  if (isClassical(planet)) {
    if (TRADITIONAL_RULER[sign] === planet) return 'yonetim';
    if (EXALTATION[planet] === sign) return 'yucelim';
    if (TRADITIONAL_RULER[opposite(sign)] === planet) return 'zarar';
    if (opposite(EXALTATION[planet]) === sign) return 'dusus';
    return null;
  }
  const m = modernRulership(planet, sign);
  return m.yonetici ? 'yonetim' : m.zarar ? 'zarar' : null;
}

const BASE: Record<Planet, number> = { sun: 10, moon: 10, mercury: 6, venus: 6, mars: 6, jupiter: 5, saturn: 5, uranus: 3, neptune: 3, pluto: 3 };
const ASPECT_WEIGHT: Record<string, number> = { conjunction: 3, opposition: 2.5, square: 2.5, trine: 2, sextile: 1.5 };

export type PlacementEmphasis = {
  readonly planet: Planet;
  readonly sign: Sign;
  readonly house: number | null;
  readonly retrograde: boolean;
  readonly dignity: Dignity;
  readonly score: number;
  /** Puanın gerekçeleri (önizleme ve testler için). */
  readonly reasons: readonly string[];
};

export type AspectEmphasis = { readonly a: string; readonly b: string; readonly type: string; readonly orb: number; readonly score: number };

export type NatalEmphasis = {
  readonly version: string;
  readonly timeKnown: boolean;
  readonly placements: readonly PlacementEmphasis[];
  readonly aspects: readonly AspectEmphasis[];
  readonly chartRuler: { readonly planet: Planet; readonly sign: Sign; readonly house: number | null } | null;
  readonly ascendant: Sign | null;
  readonly elements: Record<'ateş' | 'toprak' | 'hava' | 'su', number>;
  readonly modalities: Record<'öncü' | 'sabit' | 'değişken', number>;
  readonly dominantElement: 'ateş' | 'toprak' | 'hava' | 'su';
  /** Hiç temsil edilmeyen elementler (raporla aynı kural: ağırlıklı puan 0). */
  readonly lackingElements: ReadonlyArray<'ateş' | 'toprak' | 'hava' | 'su'>;
  readonly dominantModality: 'öncü' | 'sabit' | 'değişken';
  /**
   * En yüksek puanı paylaşan bütün elementler / nitelikler (denetim 06.12.2026: eşitlikte tek değer "baskın" diye yazılıyordu).
   * Uzunluk 1 ise gerçek bir baskınlık var; 2+ ise eşitlik: yorum "eşit ağırlıkta" dili kullanır. Sıra sabit (ateş, toprak, hava, su).
   */
  readonly dominantElements: ReadonlyArray<'ateş' | 'toprak' | 'hava' | 'su'>;
  readonly dominantModalities: ReadonlyArray<'öncü' | 'sabit' | 'değişken'>;
  /** 3+ kişisel/sosyal gezegenin aynı burçta ya da evde toplanması. */
  readonly stelliums: ReadonlyArray<{ readonly kind: 'burc' | 'ev'; readonly where: string; readonly planets: readonly Planet[] }>;
  /** Gezegenlerin ufkun altında (1–6. evler) / üstünde (7–12) dağılımı; saat bilinmiyorsa null. */
  readonly hemisphere: { readonly below: number; readonly above: number } | null;
};

const round = (x: number) => Math.round(x * 100) / 100;

export function natalEmphasis(chart: NatalChart, opts: { readonly rulerSystem?: RulerSystem } = {}): NatalEmphasis {
  const bodies = new Map(chart.bodies.map((b) => [b.key, b]));
  const asc = chart.angles?.ascendant.sign ?? null;
  // Harita yöneticisi: Yükselen burcunun yöneticisi, hesap ayarındaki sisteme göre (K41-3; varsayılan modern).
  const ruler = asc ? rulerOf(asc, opts.rulerSystem ?? 'modern') : null;
  // Denetim bulgu 17: saat bilinmiyorsa ve Ay gün içinde burç değiştiriyorsa Ay'ın burcu belirsiz: element/nitelik puanına,
  // burca bağlı asalete ve burç yığılmasına katılmaz (elementsAndModalities ile aynı kural).
  const moonSignUnsure = !!moonDayRange(chart)?.burcDegisiyor;

  const placements: PlacementEmphasis[] = PLANETS.map((p) => {
    const b = bodies.get(p)!;
    const reasons: string[] = [];
    let score = BASE[p];
    if (p === ruler) {
      score += 5;
      reasons.push('harita yöneticisi');
    }
    if (b.house !== null) {
      if (b.house === 1 || b.house === 10) score += 4;
      else if (b.house === 4 || b.house === 7) score += 3;
      else if ([2, 5, 8, 11].includes(b.house)) score += 1;
      if ([1, 4, 7, 10].includes(b.house)) reasons.push(`açısal ev (${b.house})`);
    }
    for (const a of chart.aspects) {
      if (a.a !== p && a.b !== p) continue;
      const other = a.a === p ? a.b : a.a;
      const tight = 1 - a.orb / a.maxOrb;
      const angle = other === 'ascendant' || other === 'midheaven';
      if (angle && a.type === 'conjunction') {
        score += 5 * tight;
        reasons.push(other === 'ascendant' ? 'Yükselen ile kavuşum' : 'Tepe Noktası ile kavuşum');
      } else if (angle && a.type === 'opposition') {
        // ASC/MC karşıtı = Alçalan (DSC) / Dip Noktası (IC) ile kavuşum
        score += 4 * tight;
        reasons.push(other === 'ascendant' ? 'Alçalan ile kavuşum' : 'Dip Noktası ile kavuşum');
      } else {
        score += (ASPECT_WEIGHT[a.type] ?? 0) * tight;
      }
    }
    const dignity = p === 'moon' && moonSignUnsure ? null : dignityOf(p, b.sign);
    if (dignity === 'yonetim') score += 2;
    else if (dignity === 'yucelim') score += 1.5;
    else if (dignity) score += 1; // zorlanma da vurgudur
    if (dignity) reasons.push(dignity);
    if (b.retrograde) {
      score += 0.5;
      reasons.push('geri hareket');
    }
    return { planet: p, sign: b.sign, house: b.house, retrograde: b.retrograde, dignity, score: round(score), reasons };
  }).sort((x, y) => y.score - x.score || PLANETS.indexOf(x.planet) - PLANETS.indexOf(y.planet));

  const weightOf = (k: string) => (PLANETS as readonly string[]).includes(k) ? BASE[k as Planet] : k === 'ascendant' || k === 'midheaven' ? 8 : 0;
  const isAngle = (k: string) => k === 'ascendant' || k === 'midheaven';
  const aspects = chart.aspects
    // Yükselen–Tepe Noktası açısı haritanın yapısından gelir (çoğu enlemde ~90°); yorumlanmaz.
    .filter((a) => ASPECT_WEIGHT[a.type] !== undefined && !(isAngle(a.a) && isAngle(a.b)))
    .map((a) => ({ a: a.a, b: a.b, type: a.type, orb: round(a.orb), score: round((ASPECT_WEIGHT[a.type]! * (1 - a.orb / a.maxOrb) * (weightOf(a.a) + weightOf(a.b))) / 10) }))
    .sort((x, y) => y.score - x.score || x.orb - y.orb);

  const elements = { ateş: 0, toprak: 0, hava: 0, su: 0 };
  const modalities = { öncü: 0, sabit: 0, değişken: 0 };
  const count = (key: string, sign: Sign) => {
    const w = WEIGHTS[key] ?? 0; // rapordaki element/nitelik ağırlıklarıyla aynı (K41-3)
    elements[ELEMENT[sign]] += w;
    modalities[MODALITY[sign]] += w;
  };
  for (const p of PLANETS) if (!(p === 'moon' && moonSignUnsure)) count(p, bodies.get(p)!.sign);
  if (asc) count('ascendant', asc);
  if (chart.angles) count('midheaven', chart.angles.midheaven.sign); // MC 1 puan (element/nitelik raporuyla aynı ağırlıklar)
  const top = <K extends string>(r: Record<K, number>) => (Object.entries(r) as Array<[K, number]>).sort((a, b) => b[1] - a[1])[0]![0];
  // Eşitlik: yuvarlanmış puanlar üzerinden (ağırlıklar ondalıklı; kayan nokta farkı eşitliği bozmasın)
  const tops = <K extends string>(r: Record<K, number>): K[] => {
    const xs = Object.entries(r) as Array<[K, number]>;
    const max = Math.max(...xs.map(([, v]) => round(v)));
    return xs.filter(([, v]) => round(v) === max).map(([k]) => k);
  };

  const stelliums: Array<{ kind: 'burc' | 'ev'; where: string; planets: Planet[] }> = [];
  const PERSONAL: readonly Planet[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
  const groupBy = (kind: 'burc' | 'ev', keyOf: (p: Planet) => string | null) => {
    const g = new Map<string, Planet[]>();
    for (const p of PLANETS) {
      const k = keyOf(p);
      if (k !== null) g.set(k, [...(g.get(k) ?? []), p]);
    }
    // Tespit rapordaki stelyumla aynı (≥ STELLIUM_MIN gezegen); yorumda yalnızca en az iki kişisel/sosyal gezegen içerenler anılır.
    for (const [where, ps] of g) if (ps.length >= STELLIUM_MIN && ps.filter((p) => PERSONAL.includes(p)).length >= 2) stelliums.push({ kind, where, planets: ps });
  };
  groupBy('burc', (p) => (p === 'moon' && moonSignUnsure ? null : bodies.get(p)!.sign));
  if (chart.timeKnown && chart.houses) groupBy('ev', (p) => (bodies.get(p)!.house === null ? null : String(bodies.get(p)!.house)));

  let hemisphere: NatalEmphasis['hemisphere'] = null;
  if (chart.timeKnown && chart.houses) {
    const houses = PLANETS.map((p) => bodies.get(p)!.house!);
    hemisphere = { below: houses.filter((h) => h <= 6).length, above: houses.filter((h) => h >= 7).length };
  }

  const r = ruler ? bodies.get(ruler)! : null;
  return {
    version: EMPHASIS_VERSION,
    timeKnown: chart.timeKnown,
    placements,
    aspects,
    chartRuler: ruler && r ? { planet: ruler, sign: r.sign, house: r.house } : null,
    ascendant: asc,
    elements: Object.fromEntries(Object.entries(elements).map(([k, v]) => [k, round(v)])) as NatalEmphasis['elements'],
    modalities: Object.fromEntries(Object.entries(modalities).map(([k, v]) => [k, round(v)])) as NatalEmphasis['modalities'],
    dominantElement: top(elements),
    // Raporla aynı kural: puanlanan hiçbir gösterge (7 gezegen, Yükselen, MC) bulunmayan element eksiktir.
    lackingElements: (Object.entries(elements) as Array<[keyof typeof elements, number]>).filter(([, v]) => v === 0).map(([k]) => k),
    dominantModality: top(modalities),
    dominantElements: tops(elements),
    dominantModalities: tops(modalities),
    stelliums,
    hemisphere,
  };
}
