import { L } from '../i18n/locale.ts';
import { resolveLocalTime, type UtcCandidate } from '../domain/local-time.ts';
import { bodyDeclination, bodyPosition, declinationOf, ephemerisVersion, houses as computeHouses, obliquity, type Body, type HouseSystem } from '../ephemeris/swiss.ts';
import { findAspects, type Aspect, type AspectPoint } from './aspects.ts';
import { motionOf, type Motion } from './motion.ts';
import { houseOf, zodiacOf, type Sign } from './zodiac.ts';

/**
 * Doğum haritası hesabı (saf; veritabanına dokunmaz).
 * Varsayılanlar K16: tropikal burç kuşağı, Placidus, ana açılar (orb'lar aspects.ts'de).
 * Kuzey Ay Düğümü: varsayılan gerçek düğüm (true node), istenirse ortalama düğüm (mean node; K33); Güney düğüm onun tam karşısıdır.
 * Lilith: ortalama Ay apojesi.
 * Düğümler, Lilith ve Chiron listelenir ama açı hesabına katılmaz.
 * Deklinasyon: gök ekvatoruna göre (gerçek tarih ekinoksu). Eksenler (ASC/MC) açılarda SABİT NOKTA sayılır (hız 0): uygulayan/ayrılan
 * yalnızca gezegenin gerçek hızına göre belirlenir (eksenlerin günlük dönüşü dikkate alınmaz; K41).
 */

export type ChartBodyKey =
  | 'sun' | 'moon' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto'
  | 'northNode' | 'southNode' | 'lilith' | 'chiron';

const SOURCE: ReadonlyArray<[ChartBodyKey, Body]> = [
  ['sun', 'sun'], ['moon', 'moon'], ['mercury', 'mercury'], ['venus', 'venus'], ['mars', 'mars'],
  ['jupiter', 'jupiter'], ['saturn', 'saturn'], ['uranus', 'uranus'], ['neptune', 'neptune'], ['pluto', 'pluto'],
  ['northNode', 'trueNode'], ['lilith', 'lilith'], ['chiron', 'chiron'],
];
const ASPECT_BODIES: ReadonlySet<ChartBodyKey> = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

export type BirthData = {
  readonly birthDate: string; // YYYY-MM-DD
  readonly birthTime: string | null; // HH:MM yerel saat
  readonly timeZone: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
};

export type NatalOptions = {
  readonly houseSystem?: HouseSystem;
  readonly includeMinorAspects?: boolean;
  /** Ay düğümü: gerçek (varsayılan) ya da ortalama. Seçim haritanın tamamına uygulanır. */
  readonly nodeType?: NodeType;
  /** Saatlerin geri alındığı belirsiz saatte hangi adayın kullanılacağı (varsayılan: önce yaşanan). */
  readonly ambiguousChoice?: 'earlier' | 'later';
};

export type NodeType = 'true' | 'mean';

type Placed = { readonly longitude: number; readonly sign: Sign; readonly degreeInSign: number };

export type NatalChart = {
  readonly utc: string;
  readonly timeKnown: boolean;
  readonly locationKnown: boolean;
  readonly time: {
    readonly status: 'exact' | 'ambiguous' | 'nonexistent' | 'unknown';
    readonly offsetSeconds: number | null;
    readonly alternatives: ReadonlyArray<{ readonly utc: string; readonly offsetSeconds: number }>;
    /** Doğum yerindeki yerel doğum tarihi (YYYY-AA-GG). Saat bilinmese de kesindir; solar return yılı buna göre belirlenir. */
    readonly localDate?: string;
  };
  readonly bodies: ReadonlyArray<Placed & {
    readonly key: ChartBodyKey;
    readonly latitude: number;
    readonly speed: number;
    readonly retrograde: boolean;
    /** Deklinasyon, derece (kuzey +). */
    readonly declination: number;
    /** direkt / retro / durağan (motion.ts); düğümler ve Lilith için null. */
    readonly motion: Motion | null;
    readonly house: number | null;
  }>;
  readonly angles: { readonly ascendant: Placed & { readonly declination: number }; readonly midheaven: Placed & { readonly declination: number } } | null;
  readonly houses: { readonly requested: HouseSystem; readonly used: HouseSystem; readonly cusps: ReadonlyArray<Placed & { readonly house: number }> } | null;
  readonly aspects: readonly Aspect[];
  readonly warnings: readonly string[];
  readonly engine: { readonly swissEphemeris: string; readonly tzdb: string; readonly zodiac: 'tropical'; readonly node: NodeType };
};

export type NatalResult =
  | { readonly ok: true; readonly chart: NatalChart }
  | { readonly ok: false; readonly code: 'TIME_ZONE_REQUIRED' | 'INVALID_TIME_ZONE' | 'INVALID_INPUT'; readonly message: string };

const place = (longitude: number): Placed => ({ longitude, ...zodiacOf(longitude) });
const iso = (c: UtcCandidate) => ({ utc: c.utc.toISOString(), offsetSeconds: c.offsetSeconds });

export function computeNatal(birth: BirthData, options: NatalOptions = {}): NatalResult {
  const warnings: string[] = [];
  const timeKnown = birth.birthTime !== null;
  const locationKnown = birth.latitude !== null && birth.longitude !== null;

  if (timeKnown && birth.timeZone === null) {
    return { ok: false, code: 'TIME_ZONE_REQUIRED', message: L('Doğum saati için doğum yerinin saat dilimi gerekli; doğum yerini seçin.', 'Please select the birthplace so its time zone can be used to interpret the birth time.') };
  }

  // Saat bilinmiyorsa yerel öğle kullanılır (Ay ±6,5° belirsiz); ev ve açılar (ASC/MC) hesaplanmaz.
  const res = resolveLocalTime(birth.birthDate, birth.birthTime ?? '12:00', birth.timeZone ?? 'UTC');
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  let utc = res.utc;
  if (res.status === 'ambiguous' && options.ambiguousChoice === 'later') utc = res.alternatives[1]!.utc;
  if (timeKnown && res.warning) warnings.push(res.warning);
  if (!timeKnown) {
    warnings.push(L('Doğum saati bilinmediği için öğle saati kullanıldı: Ay\'ın konumu yaklaşıktır; yükselen, tepe noktası ve evler hesaplanmadı.', 'Because the birth time is unknown, noon was used: the position of the Moon is approximate; the Ascendant, Midheaven, and houses were not calculated.'));
  }
  if (!locationKnown) warnings.push(L('Doğum yeri koordinatı olmadığı için yükselen, tepe noktası ve evler hesaplanmadı.', 'Because the coordinates of the birthplace are missing, the Ascendant, Midheaven, and houses were not calculated.'));

  const location = timeKnown && locationKnown ? { latitude: birth.latitude!, longitude: birth.longitude! } : null;
  const at = chartAt(utc, location, options);
  warnings.push(...at.warnings);

  return {
    ok: true,
    chart: {
      utc: utc.toISOString(),
      timeKnown,
      locationKnown,
      time: {
        status: timeKnown ? res.status : 'unknown',
        offsetSeconds: timeKnown ? res.offsetSeconds : null,
        alternatives: timeKnown ? res.alternatives.map(iso) : [],
        localDate: birth.birthDate,
      },
      bodies: at.bodies,
      angles: at.angles,
      houses: at.houses,
      aspects: at.aspects,
      warnings,
      engine: { swissEphemeris: ephemerisVersion(), tzdb: res.tzdbVersion, zodiac: 'tropical', node: options.nodeType ?? 'true' },
    },
  };
}

export type ChartAt = Pick<NatalChart, 'bodies' | 'angles' | 'houses' | 'aspects' | 'warnings'>;

/**
 * Herhangi bir UTC anı için harita (doğum, solar return, progresyon). Konum verilmezse ev ve ASC/MC hesaplanmaz.
 */
export function chartAt(
  utc: Date,
  location: { readonly latitude: number; readonly longitude: number } | null,
  options: Pick<NatalOptions, 'houseSystem' | 'includeMinorAspects' | 'nodeType'> = {},
): ChartAt {
  const warnings: string[] = [];
  const h = location ? computeHouses(utc, location.latitude, location.longitude, options.houseSystem ?? 'placidus') : null;
  if (h?.warning) warnings.push(h.warning);

  const raw = SOURCE.map(([key, body]) => {
    const src: Body = key === 'northNode' && options.nodeType === 'mean' ? 'meanNode' : body;
    return { key, p: bodyPosition(utc, src), dec: bodyDeclination(utc, src) };
  });
  const northRaw = raw.find((r) => r.key === 'northNode')!;
  const north = northRaw.p;
  const all = [
    ...raw.map(({ key, p, dec }) => ({ key, longitude: p.longitude, latitude: p.latitude, speed: p.speed, retrograde: p.retrograde, declination: dec, motion: motionOf(key, p.speed) })),
    { key: 'southNode' as const, longitude: (north.longitude + 180) % 360, latitude: -north.latitude, speed: north.speed, retrograde: false, declination: -northRaw.dec, motion: null },
  ];
  const bodies = all.map((b) => ({ ...b, ...zodiacOf(b.longitude), house: h ? houseOf(b.longitude, h.cusps) : null }));

  const points: AspectPoint[] = all
    .filter((b) => ASPECT_BODIES.has(b.key))
    .map((b) => ({ key: b.key, longitude: b.longitude, speed: b.speed, luminary: b.key === 'sun' || b.key === 'moon' }));
  // Eksenler sabit nokta (hız 0): uygulayan/ayrılan gezegenin hareketinden.
  if (h) points.push({ key: 'ascendant', longitude: h.ascendant, speed: 0 }, { key: 'midheaven', longitude: h.midheaven, speed: 0 });
  const eps = h ? obliquity(utc) : 0;

  return {
    bodies,
    angles: h ? { ascendant: { ...place(h.ascendant), declination: declinationOf(h.ascendant, 0, eps) }, midheaven: { ...place(h.midheaven), declination: declinationOf(h.midheaven, 0, eps) } } : null,
    houses: h ? { requested: h.requested, used: h.used, cusps: h.cusps.map((c, i) => ({ house: i + 1, ...place(c) })) } : null,
    aspects: findAspects(points, { includeMinor: options.includeMinorAspects ?? false }),
    warnings,
  };
}
