import type { NatalChart } from './natal.ts';
import { SIGNS, zodiacOf, type Sign } from './zodiac.ts';

/**
 * Yöneticilik ve asalet tabloları — TEK KAYNAK (K41-2, K41-3). Rapor (natal-details.ts) ve yorum motoru (emphasis.ts) bunları kullanır.
 *
 * Geleneksel öz asalet puanı (William Lilly, Christian Astrology, 1647: asalet tablosu s. 104, puan cetveli s. 115):
 *   yönetici +5, yücelim +4, üçlü +3, term +2, face (dekan) +1; zarar −5, düşüş −4, peregrine −5.
 * - Yalnızca 7 klasik gezegen puanlanır. Uranüs, Neptün, Plüton puan almaz; modern yöneticilikleri ayrı bilgi olarak verilir.
 * - Üçlü yöneticileri: Lilly tablosu, gündüz/gece (ortak yönetici kullanılmaz): Ateş ☉/♃, Toprak ♀/☽, Hava ♄/☿, Su ♂/♂.
 *   (Doroteus'ta su gündüz Venüs, gece Mars ve ortak yöneticiler vardır; burada Lilly izlenir.)
 * - Termler: Mısır termleri (K41-2 kararı). Not: Lilly'nin kendi tablosu Ptolemaios termlerini kullanır; seçim kararla yapıldı.
 * - Face: Kaldeli dekanlar (Koç 0–10° Mars'tan başlayarak Kaldeli sırayla).
 * - Peregrine: gezegenin hiçbir olumlu öz asaleti (yönetici, yücelim, üçlü, term, face) yoksa; zarar/düşüşle birlikte de uygulanır.
 * - Puan gezegenin "iyi/kötü" ya da "güçlü/güçsüz" olduğunu göstermez; açısallık, hareket, ev ve açılar ayrı göstergelerdir.
 */

export type Classical = 'sun' | 'moon' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn';
export type Planet = Classical | 'uranus' | 'neptune' | 'pluto';
export const CLASSICAL: readonly Classical[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
export const PLANETS: readonly Planet[] = [...CLASSICAL, 'uranus', 'neptune', 'pluto'];
export const isClassical = (p: string): p is Classical => (CLASSICAL as readonly string[]).includes(p);

export type RulerSystem = 'modern' | 'traditional';

export const TRADITIONAL_RULER: Readonly<Record<Sign, Classical>> = {
  aries: 'mars', taurus: 'venus', gemini: 'mercury', cancer: 'moon', leo: 'sun', virgo: 'mercury',
  libra: 'venus', scorpio: 'mars', sagittarius: 'jupiter', capricorn: 'saturn', aquarius: 'saturn', pisces: 'jupiter',
};
export const MODERN_RULER: Readonly<Record<Sign, Planet>> = { ...TRADITIONAL_RULER, scorpio: 'pluto', aquarius: 'uranus', pisces: 'neptune' };
export const rulerOf = (sign: Sign, system: RulerSystem): Planet => (system === 'traditional' ? TRADITIONAL_RULER : MODERN_RULER)[sign];

export const EXALTATION: Readonly<Record<Classical, Sign>> = {
  sun: 'aries', moon: 'taurus', mercury: 'virgo', venus: 'pisces', mars: 'capricorn', jupiter: 'cancer', saturn: 'libra',
};
export const opposite = (s: Sign): Sign => SIGNS[(SIGNS.indexOf(s) + 6) % 12]!;

export const ELEMENT: Readonly<Record<Sign, 'ates' | 'toprak' | 'hava' | 'su'>> = {
  aries: 'ates', leo: 'ates', sagittarius: 'ates', taurus: 'toprak', virgo: 'toprak', capricorn: 'toprak',
  gemini: 'hava', libra: 'hava', aquarius: 'hava', cancer: 'su', scorpio: 'su', pisces: 'su',
};
export const MODALITY: Readonly<Record<Sign, 'oncu' | 'sabit' | 'degisken'>> = {
  aries: 'oncu', cancer: 'oncu', libra: 'oncu', capricorn: 'oncu', taurus: 'sabit', leo: 'sabit', scorpio: 'sabit', aquarius: 'sabit',
  gemini: 'degisken', virgo: 'degisken', sagittarius: 'degisken', pisces: 'degisken',
};

/**
 * Element ve nitelik ağırlıkları (POSEIDON ASTRO yöntemi, kullanıcı ürün kararı 23.11.2026; evrensel standart değildir).
 * Güneş, Ay, Yükselen 3; Merkür, Venüs, Mars, Jüpiter, Satürn, MC 1 — toplam 15 (doğum saati biliniyorsa).
 * Uranüs, Neptün, Plüton, düğümler, Lilith, Chiron, asteroitler, DSC ve IC sayılmaz (listede yoklar = 0 puan).
 */
export const WEIGHTS: Readonly<Record<string, number>> = {
  sun: 3, moon: 3, ascendant: 3, mercury: 1, venus: 1, mars: 1, jupiter: 1, saturn: 1, midheaven: 1,
};
/** Doğum saati biliniyorsa toplam ağırlık. */
export const WEIGHT_TOTAL = 15;

export const TRIPLICITY: Readonly<Record<'ates' | 'toprak' | 'hava' | 'su', { readonly day: Classical; readonly night: Classical }>> = {
  ates: { day: 'sun', night: 'jupiter' },
  toprak: { day: 'venus', night: 'moon' },
  hava: { day: 'saturn', night: 'mercury' },
  su: { day: 'mars', night: 'mars' },
};

/** Mısır termleri: her burç için [yönetici, bitiş derecesi]. */
export const EGYPTIAN_TERMS: Readonly<Record<Sign, ReadonlyArray<readonly [Classical, number]>>> = {
  aries: [['jupiter', 6], ['venus', 12], ['mercury', 20], ['mars', 25], ['saturn', 30]],
  taurus: [['venus', 8], ['mercury', 14], ['jupiter', 22], ['saturn', 27], ['mars', 30]],
  gemini: [['mercury', 6], ['jupiter', 12], ['venus', 17], ['mars', 24], ['saturn', 30]],
  cancer: [['mars', 7], ['venus', 13], ['mercury', 19], ['jupiter', 26], ['saturn', 30]],
  leo: [['jupiter', 6], ['venus', 11], ['saturn', 18], ['mercury', 24], ['mars', 30]],
  virgo: [['mercury', 7], ['venus', 17], ['jupiter', 21], ['mars', 28], ['saturn', 30]],
  libra: [['saturn', 6], ['mercury', 14], ['jupiter', 21], ['venus', 28], ['mars', 30]],
  scorpio: [['mars', 7], ['venus', 11], ['mercury', 19], ['jupiter', 24], ['saturn', 30]],
  sagittarius: [['jupiter', 12], ['venus', 17], ['mercury', 21], ['saturn', 26], ['mars', 30]],
  capricorn: [['mercury', 7], ['jupiter', 14], ['venus', 22], ['saturn', 26], ['mars', 30]],
  aquarius: [['mercury', 7], ['venus', 13], ['jupiter', 20], ['mars', 25], ['saturn', 30]],
  pisces: [['venus', 12], ['jupiter', 16], ['mercury', 19], ['mars', 28], ['saturn', 30]],
};

const CHALDEAN: readonly Classical[] = ['mars', 'sun', 'venus', 'mercury', 'moon', 'saturn', 'jupiter'];
/** Face (dekan) yöneticisi: 36 dekan, Koç 0–10° Mars'tan başlayarak Kaldeli sıra. */
export function faceRuler(longitude: number): Classical {
  const lon = ((longitude % 360) + 360) % 360;
  return CHALDEAN[Math.floor(lon / 10) % 7]!;
}
export function termRuler(longitude: number): Classical {
  const { sign, degreeInSign } = zodiacOf(longitude);
  return EGYPTIAN_TERMS[sign].find(([, end]) => degreeInSign < end)![0];
}

export type Sect = 'day' | 'night';
/**
 * Gündüz/gece haritası: Güneş ufkun üstündeyse gündüz. Ufkun üstü = Yükselen'den geriye, Tepe Noktası üzerinden Alçalan'a uzanan
 * ekliptik yarısı (Güneş'in enlemi ~0 olduğundan ekliptik yaklaşımı yeterlidir; ev sisteminden bağımsız). Saat/yer yoksa null.
 */
export function sectOf(chart: Pick<NatalChart, 'angles' | 'bodies'>): Sect | null {
  if (!chart.angles) return null;
  const sun = chart.bodies.find((b) => b.key === 'sun');
  if (!sun) return null;
  const d = (((chart.angles.ascendant.longitude - sun.longitude) % 360) + 360) % 360;
  return d > 0 && d < 180 ? 'day' : 'night';
}

export type DignityKind = 'yonetici' | 'yucelim' | 'uclu' | 'term' | 'yuz' | 'zarar' | 'dusus' | 'peregrine';
export const LILLY_POINTS: Readonly<Record<DignityKind, number>> = { yonetici: 5, yucelim: 4, uclu: 3, term: 2, yuz: 1, zarar: -5, dusus: -4, peregrine: -5 };

export type LillyResult = {
  readonly bilesenler: ReadonlyArray<{ readonly tur: DignityKind; readonly puan: number }>;
  readonly toplam: number;
  /** Mezhep (gündüz/gece) bilinmediği için üçlü yöneticiliği değerlendirilemedi. */
  readonly ucluBelirsiz: boolean;
};

export function lillyDignity(planet: Classical, longitude: number, sect: Sect | null): LillyResult {
  const { sign } = zodiacOf(longitude);
  const kinds: DignityKind[] = [];
  if (TRADITIONAL_RULER[sign] === planet) kinds.push('yonetici');
  if (EXALTATION[planet] === sign) kinds.push('yucelim');
  const tri = TRIPLICITY[ELEMENT[sign]];
  // Mezhep bilinmiyorsa yalnızca gündüz ve gece yöneticisi aynıysa (Su: Mars) üçlü kesindir.
  const triRuler = sect !== null ? tri[sect] : tri.day === tri.night ? tri.day : null;
  const triUnknown = sect === null && tri.day !== tri.night;
  if (triRuler === planet) kinds.push('uclu');
  if (termRuler(longitude) === planet) kinds.push('term');
  if (faceRuler(longitude) === planet) kinds.push('yuz');
  const positive = kinds.length > 0;
  if (TRADITIONAL_RULER[opposite(sign)] === planet) kinds.push('zarar');
  if (opposite(EXALTATION[planet]) === sign) kinds.push('dusus');
  // Mezhep bilinmiyorsa, iki mezhepten birinde üçlü yöneticisi olan gezegen peregrine sayılmaz (belirsiz).
  const maybeTri = triUnknown && (tri.day === planet || tri.night === planet);
  if (!positive && !maybeTri) kinds.push('peregrine');
  const bilesenler = kinds.map((tur) => ({ tur, puan: LILLY_POINTS[tur] }));
  return { bilesenler, toplam: bilesenler.reduce((s, b) => s + b.puan, 0), ucluBelirsiz: triUnknown };
}

/** Dış gezegenler için modern yöneticilik bilgisi (puan yok). */
export function modernRulership(planet: Planet, sign: Sign): { readonly yonetici: boolean; readonly zarar: boolean } {
  return { yonetici: MODERN_RULER[sign] === planet, zarar: MODERN_RULER[opposite(sign)] === planet };
}

export const STRENGTH_METHOD = {
  sistem: 'Geleneksel öz asalet (William Lilly puanlaması)',
  puanlar: LILLY_POINTS,
  uclu: 'Lilly gündüz/gece üçlü yöneticileri (Su: Mars, gündüz ve gece)',
  term: 'Mısır termleri',
  yuz: 'Kaldeli dekanlar',
  disGezegenler: 'Uranüs, Neptün ve Plüton geleneksel puan almaz; modern yöneticilikleri ayrıca gösterilir.',
  not: 'Puan, gezegenin burçtaki geleneksel rahatlığıdır; genel etkinliği değildir. Puanı 0 ya da eksi olan gezegen güçsüz sayılmaz. Açısallık, hareket (retro/durağan), ev ve açılar ayrı göstergelerdir.',
} as const;

/** STRENGTH_METHOD'un İngilizcesi (aynı alanlar). */
export const STRENGTH_METHOD_EN = {
  sistem: 'Traditional essential dignity (William Lilly scoring)',
  puanlar: LILLY_POINTS,
  uclu: 'Lilly’s day/night triplicity rulers (Water: Mars, by day and by night)',
  term: 'Egyptian terms',
  yuz: 'Chaldean decans (faces)',
  disGezegenler: 'Uranus, Neptune, and Pluto receive no traditional points; their modern rulerships are shown separately.',
  not: 'The score reflects how comfortable a planet traditionally is in its sign, not its overall effectiveness. A planet with a score of 0 or below is not considered weak. Angularity, motion (retrograde/stationary), house, and aspects are separate indicators.',
} as const;
