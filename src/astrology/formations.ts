import { findAspects, separation, type AspectType } from './aspects.ts';
import { PLANETS } from './dignities.ts';
import { moonDayRange, moonSamples, withMoonAt } from './moon-range.ts';
import type { NatalChart } from './natal.ts';
import type { Sign } from './zodiac.ts';

/**
 * Harita formasyonları (K41-6). Yalnızca 10 gezegen (Güneş–Plüton); düğümler, Lilith, Chiron, eksenler sayılmaz.
 * - Açılar AÇI LİSTESİYLE AYNI kaynaktan ve orb'larla kurulur (findAspects, K16: kavuşum/karşıt 8°, üçgen/kare 7°, altmışlık 5°,
 *   Güneş/Ay içeren çiftlerde +2°). Açı listesinde olmayan bir bağ formasyona girmez.
 * - Quincunx (150°) ana açı listesinde yoktur; yalnızca Yod için 3° orb ile kullanılır.
 * - Tanımlar:
 *   T-kare: iki gezegen karşıt, üçüncüsü ikisine de kare (odak = kare yapan gezegen; geometriyle belirlenir).
 *   Büyük haç: iki karşıtlık ve dört kare (dört köşe).
 *   Büyük üçgen: üç gezegen birbirine üçgen.
 *   Küçük üçgen: iki gezegen üçgen, üçüncüsü ikisine de altmışlık (odak = altmışlıkların buluştuğu gezegen).
 *   Yod: iki gezegen altmışlık, üçüncüsü ikisine de quincunx (odak).
 *   Uçurtma: büyük üçgen + bir köşeye karşıt, diğer iki köşeye altmışlık gezegen (odak = karşıt yapan gezegen).
 *   Mistik dikdörtgen: iki karşıtlık; uçlar birbirine üçgen ve altmışlıkla bağlı.
 *   Stelyum: aynı burçta (burç stelyumu) ya da aynı evde (ev stelyumu) en az 3 gezegen; ikisi ayrı değerlendirilir.
 * - Tekrar önleme: Aynı türde iki kalıp, tek bir gezegen dışında aynıysa ve farklı olan iki gezegen birbirine kavuşumdaysa
 *   (açı listesinde) aynı ana formasyondur; en dar orb toplamlı kombinasyon "temel", diğerleri köşeye "ek gezegen" olarak eklenir.
 *   Bir büyük haçın parçası olan T-kareler ve bir uçurtmanın parçası olan büyük üçgenler ayrıca listelenmez.
 * - Formasyon bulunmazsa boş liste döner; yaklaşık ya da sahte sonuç üretilmez.
 */

export const YOD_QUINCUNX_ORB = 3;
export const STELLIUM_MIN = 3;

type Kind = 'conjunction' | 'opposition' | 'trine' | 'square' | 'sextile' | 'quincunx';
export type FormationAspect = { readonly a: string; readonly b: string; readonly tur: Kind; readonly orb: number };
type PatternTur = 'buyuk-ucgen' | 't-kare' | 'buyuk-hac' | 'yod' | 'ucurtma' | 'mistik-dikdortgen' | 'kucuk-ucgen';

export type Formation = {
  readonly tur: 'stelyum-burc' | 'stelyum-ev' | PatternTur;
  readonly gezegenler: readonly string[];
  readonly odak?: string;
  readonly burc?: Sign;
  readonly ev?: number;
  /** Köşeler: her köşede temel gezegen önce, ona kavuşumdaki ek gezegenler sonra (açı kalıpları). */
  readonly koseler?: ReadonlyArray<readonly string[]>;
  /** Karşıtlık eksenleri (temel kombinasyon). */
  readonly eksenler?: ReadonlyArray<readonly [string, string]>;
  /** Temel kombinasyonun açıları ve orb'ları. */
  readonly acilar?: readonly FormationAspect[];
  /** Temel kombinasyona kavuşumla katılan ek gezegenler. */
  readonly ekGezegenler?: readonly string[];
  /** Bu ana formasyonda birleştirilen kombinasyon sayısı (1 = tek). */
  readonly kombinasyon?: number;
  /** Saat bilinmiyorsa Ay içeren formasyon: Ay'ın gün içindeki bütün konumlarında geçerli, orb'lar öğle konumuna göre yaklaşık. */
  readonly yaklasik?: true;
};

/**
 * Doğum haritası formasyonları (Ayrıntılar ekranı). Saat biliniyorsa `formations` ile aynı. Saat bilinmiyorsa (denetim bulgu
 * 17) Ay içeren bir formasyon yalnız Ay'ın gün içi (00:00–23:59) aralığındaki örnek konumların hepsinde aynı biçimde
 * (tür, gezegenler, odak, burç) bulunuyorsa gösterilir ve `yaklasik` işaretlenir; Ay'sız formasyonlar değişmez.
 */
const FORMATION_SAMPLES = 8;
export function natalFormations(chart: Pick<NatalChart, 'bodies' | 'timeKnown' | 'utc'>): Formation[] {
  const base = formations(chart);
  const r = moonDayRange(chart);
  if (!r) return base;
  const key = (f: Formation) => `${f.tur}|${[...f.gezegenler].sort().join(',')}|${f.odak ?? ''}|${f.burc ?? ''}`;
  const variants = moonSamples(r, FORMATION_SAMPLES).map((lon) => new Set(formations({ bodies: withMoonAt(chart.bodies, lon) }).map(key)));
  return base.flatMap((f) => (!f.gezegenler.includes('moon') ? [f] : variants.every((v) => v.has(key(f))) ? [{ ...f, yaklasik: true as const }] : []));
}

type Pattern = { tur: PatternTur; corners: string[]; focus: number | null; aspects: FormationAspect[]; axes: Array<[string, string]> };

export function formations(chart: Pick<NatalChart, 'bodies'>): Formation[] {
  const ps = PLANETS.map((p) => chart.bodies.find((b) => b.key === p)!);
  const out: Formation[] = [];

  // Stelyumlar
  const bySign = new Map<Sign, string[]>();
  const byHouse = new Map<number, string[]>();
  for (const b of ps) {
    bySign.set(b.sign, [...(bySign.get(b.sign) ?? []), b.key]);
    if (b.house !== null) byHouse.set(b.house, [...(byHouse.get(b.house) ?? []), b.key]);
  }
  for (const [sign, list] of bySign) if (list.length >= STELLIUM_MIN) out.push({ tur: 'stelyum-burc', gezegenler: list, burc: sign });
  for (const [house, list] of byHouse) if (list.length >= STELLIUM_MIN) out.push({ tur: 'stelyum-ev', gezegenler: list, ev: house });

  // Açı listesi (haritadakiyle aynı fonksiyon ve orb'lar) + Yod için quincunx
  const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const asp = new Map<string, FormationAspect>();
  for (const x of findAspects(ps.map((b) => ({ key: b.key, longitude: b.longitude, luminary: b.key === 'sun' || b.key === 'moon' })))) {
    asp.set(pair(x.a, x.b), { a: x.a, b: x.b, tur: x.type as Exclude<AspectType, 'semisextile' | 'semisquare' | 'quintile' | 'sesquiquadrate' | 'quincunx'>, orb: x.orb });
  }
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i]!, b = ps[j]!;
    const orb = Math.abs(separation(a.longitude, b.longitude) - 150);
    if (!asp.has(pair(a.key, b.key)) && orb <= YOD_QUINCUNX_ORB) asp.set(pair(a.key, b.key), { a: a.key, b: b.key, tur: 'quincunx', orb });
  }
  const has = (a: string, b: string, k: Kind) => { const x = asp.get(pair(a, b)); return x && x.tur === k ? x : null; };
  const all = (...xs: Array<FormationAspect | null>) => (xs.every(Boolean) ? (xs as FormationAspect[]) : null);

  const keys = ps.map((b) => b.key);
  const n = keys.length;
  const patterns: Pattern[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const [a, b, c] = [keys[i]!, keys[j]!, keys[k]!];
    const gt = all(has(a, b, 'trine'), has(b, c, 'trine'), has(a, c, 'trine'));
    if (gt) patterns.push({ tur: 'buyuk-ucgen', corners: [a, b, c], focus: null, aspects: gt, axes: [] });
    for (const [x, y, z] of [[a, b, c], [a, c, b], [b, c, a]] as const) {
      const t = all(has(x, y, 'opposition'), has(z, x, 'square'), has(z, y, 'square'));
      if (t) patterns.push({ tur: 't-kare', corners: [x, y, z], focus: 2, aspects: t, axes: [[x, y]] });
      const yod = all(has(x, y, 'sextile'), has(z, x, 'quincunx'), has(z, y, 'quincunx'));
      if (yod) patterns.push({ tur: 'yod', corners: [x, y, z], focus: 2, aspects: yod, axes: [] });
      const st = all(has(x, y, 'trine'), has(z, x, 'sextile'), has(z, y, 'sextile'));
      if (st) patterns.push({ tur: 'kucuk-ucgen', corners: [x, y, z], focus: 2, aspects: st, axes: [] });
    }
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) for (let l = k + 1; l < n; l++) {
    const q = [keys[i]!, keys[j]!, keys[k]!, keys[l]!];
    // Üç olası köşegen eşleşmesi: (0-1|2-3), (0-2|1-3), (0-3|1-2)
    for (const [[p1, p2], [p3, p4]] of [[[q[0], q[1]], [q[2], q[3]]], [[q[0], q[2]], [q[1], q[3]]], [[q[0], q[3]], [q[1], q[2]]]] as Array<[[string, string], [string, string]]>) {
      const o1 = has(p1, p2, 'opposition');
      const o2 = has(p3, p4, 'opposition');
      if (!o1 || !o2) continue;
      const cross = all(o1, o2, has(p1, p3, 'square'), has(p3, p2, 'square'), has(p2, p4, 'square'), has(p4, p1, 'square'));
      if (cross) patterns.push({ tur: 'buyuk-hac', corners: [p1, p3, p2, p4], focus: null, aspects: cross, axes: [[p1, p2], [p3, p4]] });
      // Mistik dikdörtgen: p1–p3 üçgen ve p2–p4 üçgen, p1–p4 ve p2–p3 altmışlık (ya da tersi)
      for (const [s1, s2] of [[p3, p4], [p4, p3]] as const) {
        const mr = all(o1, o2, has(p1, s1, 'trine'), has(p2, s2, 'trine'), has(p1, s2, 'sextile'), has(p2, s1, 'sextile'));
        if (mr) patterns.push({ tur: 'mistik-dikdortgen', corners: [p1, s1, p2, s2], focus: null, aspects: mr, axes: [[p1, p2], [p3, p4]] });
      }
    }
  }
  // Uçurtma: büyük üçgen + bir köşeye karşıt, diğer ikisine altmışlık
  for (const g of patterns.filter((p) => p.tur === 'buyuk-ucgen')) {
    for (const d of keys) {
      if (g.corners.includes(d)) continue;
      for (const [apex, o1, o2] of [[0, 1, 2], [1, 0, 2], [2, 0, 1]] as const) {
        const kite = all(has(d, g.corners[apex]!, 'opposition'), has(d, g.corners[o1]!, 'sextile'), has(d, g.corners[o2]!, 'sextile'));
        if (kite) patterns.push({ tur: 'ucurtma', corners: [...g.corners, d], focus: 3, aspects: [...g.aspects, ...kite], axes: [[d, g.corners[apex]!]] });
      }
    }
  }

  const conj = (a: string, b: string) => has(a, b, 'conjunction') !== null;
  // Önce kapsayan kalıplar (büyük haç, uçurtma) gruplanır; tamamı bunların içinde kalan T-kare / büyük üçgen kombinasyonları
  // gruplamadan ÖNCE çıkarılır (yalnızca dışarıda kalan, yeni bilgi taşıyan kombinasyonlar listelenir).
  const lon = new Map(ps.map((b) => [b.key, b.longitude] as const));
  const parentPatterns = patterns.filter((p) => p.tur === 'buyuk-hac' || p.tur === 'ucurtma');
  const parents = groupPatterns(parentPatterns, conj, lon);
  // Tek bir kapsayan kombinasyonun (gruplanmış birleşimin değil) bütün köşelerini içeriyorsa elenir.
  const inside = (p: Pattern, parentTur: PatternTur) => parentPatterns.some((h) => h.tur === parentTur && p.corners.every((c) => h.corners.includes(c)));
  const rest = patterns.filter((p) => p.tur !== 'buyuk-hac' && p.tur !== 'ucurtma'
    && !(p.tur === 't-kare' && inside(p, 'buyuk-hac'))
    && !(p.tur === 'buyuk-ucgen' && inside(p, 'ucurtma')));
  for (const g of [...parents, ...groupPatterns(rest, conj, lon)]) {
    const base = g.base;
    out.push({
      tur: g.tur,
      gezegenler: g.planets,
      ...(base.focus !== null ? { odak: base.corners[base.focus]! } : {}),
      koseler: g.corners,
      eksenler: base.axes,
      acilar: base.aspects,
      ekGezegenler: g.planets.filter((p) => !base.corners.includes(p)),
      kombinasyon: g.size,
    });
  }
  return out;
}

type Group = { tur: PatternTur; base: Pattern; corners: string[][]; planets: string[]; size: number };

const orbSum = (p: Pattern) => p.aspects.reduce((s, a) => s + a.orb, 0);

/** Aynı türde, tek gezegeni farklı ve farklı gezegenleri kavuşumda olan kalıpları birleştirir (odak rolü korunur). */
function groupPatterns(patterns: readonly Pattern[], conj: (a: string, b: string) => boolean, lon: ReadonlyMap<string, number>): Group[] {
  const parent = patterns.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const focusOf = (p: Pattern) => (p.focus === null ? null : p.corners[p.focus]!);
  for (let i = 0; i < patterns.length; i++) for (let j = i + 1; j < patterns.length; j++) {
    const a = patterns[i]!, b = patterns[j]!;
    if (a.tur !== b.tur) continue;
    const onlyA = a.corners.filter((x) => !b.corners.includes(x));
    const onlyB = b.corners.filter((x) => !a.corners.includes(x));
    if (onlyA.length !== 1 || onlyB.length !== 1) continue;
    const [x, y] = [onlyA[0]!, onlyB[0]!];
    if (!conj(x, y)) continue;
    // Odak rolü: değişen gezegen bir kalıpta odaksa diğerinde de odak olmalı; değişmeyen odak aynı kalmalı.
    const fa = focusOf(a), fb = focusOf(b);
    if ((fa === x) !== (fb === y)) continue;
    if (fa !== x && fa !== fb) continue;
    parent[root(i)] = root(j);
  }
  const buckets = new Map<number, Pattern[]>();
  patterns.forEach((p, i) => buckets.set(root(i), [...(buckets.get(root(i)) ?? []), p]));
  const out: Group[] = [];
  for (const members of buckets.values()) {
    const base = members.reduce((best, p) => (orbSum(p) < orbSum(best) ? p : best));
    const corners = base.corners.map((c) => [c]);
    const planets = new Set(base.corners);
    for (const m of members) for (const q of m.corners) {
      if (planets.has(q)) continue;
      // Ek gezegen boylamca en yakın temel köşeye eklenir (kavuşum zincirinde temel gezegene doğrudan kavuşmasa da).
      let idx = 0;
      base.corners.forEach((c, i) => { if (separation(lon.get(c)!, lon.get(q)!) < separation(lon.get(base.corners[idx]!)!, lon.get(q)!)) idx = i; });
      corners[idx]!.push(q);
      planets.add(q);
    }
    const order = (xs: Iterable<string>) => PLANETS.filter((p) => [...xs].includes(p));
    out.push({ tur: base.tur, base, corners, planets: [...base.corners, ...order([...planets].filter((p) => !base.corners.includes(p)))], size: members.length });
  }
  return out;
}

export const FORMATION_METHOD = {
  gokcisimleri: 'Güneş, Ay, Merkür, Venüs, Mars, Jüpiter, Satürn, Uranüs, Neptün, Plüton',
  orb: 'Açı listesiyle aynı (kavuşum/karşıt 8°, üçgen/kare 7°, altmışlık 5°; Güneş veya Ay içeren çiftlerde +2°). Yod için quincunx 3°.',
  stelyum: `Aynı burçta ya da aynı evde en az ${STELLIUM_MIN} gezegen (burç ve ev stelyumu ayrı).`,
  gruplama: 'Kavuşumdaki gezegenlerin oluşturduğu alternatif kombinasyonlar tek ana formasyonda gösterilir; büyük haçın içindeki T-kareler ve uçurtmanın içindeki büyük üçgen ayrıca listelenmez.',
} as const;
export const FORMATION_METHOD_EN: { readonly [K in keyof typeof FORMATION_METHOD]: string } = {
  gokcisimleri: 'Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, Pluto',
  orb: 'Same as the aspect list (conjunction and opposition 8°, trine and square 7°, sextile 5°; +2° for pairs that include the Sun or Moon). Quincunx 3° for the yod.',
  stelyum: `At least ${STELLIUM_MIN} planets in the same sign or the same house (sign and house stelliums are counted separately).`,
  gruplama: 'Alternative combinations formed by conjunct planets are shown as one main pattern; the T-squares within a grand cross and the grand trine within a kite are not listed separately.',
};
