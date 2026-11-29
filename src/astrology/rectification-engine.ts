import { bodyPosition, ephemerisVersion, houses, type Body, type HouseSystem } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { rulerOf, type Planet, type RulerSystem } from './dignities.ts';
import type { NodeType } from './natal.ts';
import { NAIBOD_RATE, progressedHouses, type AxisMethod, type SolarArcMethod } from './progression-engine.ts';
import { EVENT_CATALOG, isEventTypeV2, type AngleEnd, type CatalogEntry } from './rectification-catalog.ts';
import { ASPECT_ANGLE, ASPECT_KEYS, DEFAULT_RECT_CONFIG, MINOR, TECHNIQUES, validateRectConfig, type AspectKey, type RectConfig, type Technique } from './rectification-config.ts';
import { TROPICAL_YEAR_DAYS } from './returns.ts';
import { SIGNS, zodiacOf } from './zodiac.ts';

/**
 * Profesyonel Rektifikasyon hesap motoru (rek-2; talimat §19–§26, §31; 24.11.2026). Saf ve deterministik: aynı girdi,
 * yapılandırma ve seed aynı sonucu verir. Veritabanı okumaz; yorum üretmez. Sonuç kesin doğum saati DEĞİLDİR: olaylarla
 * en çok örtüşen aday saatler, puanın bileşenleri ve doğrulama ölçüleri döner. Nihai değerlendirme yöneticidedir (§2).
 *
 * Tarama UTC anları üzerinde yapılır: saatlerin geri alındığı gece iki kez yaşanan yerel saatlerin ikisi de taranır,
 * hiç yaşanmamış saatler zaten yoktur (eski motorun R4 hatası bu yolla giderildi). Her aday için ASC/MC ve ev başlangıçları
 * Swiss Ephemeris ile yeniden hesaplanır (§25).
 *
 * Puan (§24):
 * - Temas değeri = (1 − orb/orb sınırı) × açı ağırlığı × uygunluk çarpanları. Yalnız doğum saatine duyarlı temaslar sayılır:
 *   eksenler, ev başlangıçları, ev yöneticileri ve yönlendirilmiş/ilerletilmiş/SR eksenleri. Saatle değişmeyen
 *   gezegen–gezegen açıları sayılmaz. Bir eksenin iki ucu tek kanıttır (açı eksenin boylamına bir kez ölçülür).
 * - Teknik puanı = min(1, temas toplamı / doyma değeri); olay katkısı = Σ normalize teknik ağırlığı × teknik puanı (0–1).
 * - Olay ağırlığı = kullanıcının önem derecesi / 10 × tarih güvenilirliği katsayısı. Kategori önemi yalnız varsayılan değerdir;
 *   aynı faktör iki kez çarpılmaz. Bağlantılı olaylar (aynı linkGroup) tek kanıt sayılır.
 * - Uyum (fit, 0–100) = olay katkılarının ağırlıklı ortalaması × 100. En yüksek aday 100'e çekilmez.
 * - Anlamlılık (significance, 0–100) = olay tarihleri rastgele seçilmiş kümelerin en iyi uyumunun bu adayın uyumundan düşük
 *   kaldığı oran. Olasılık değildir.
 */

export const RECT_ALGORITHM_VERSION = 'rek-2';
export const RECT_OUTPUT_SCHEMA = 'rek-cikti-1';

const DAY = 86_400_000;
const MIN = 60_000;
const PLANET_KEYS: readonly Planet[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const PROG_MOVERS: readonly Planet[] = ['sun', 'moon', 'mercury', 'venus', 'mars'];
const TRANSITING: readonly Planet[] = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const APPLIED_TECHS = TECHNIQUES.filter((t) => t !== 'primaryDirections');
const norm = (x: number) => ((x % 360) + 360) % 360;
const signedDiff = (x: number) => ((((x % 360) + 540) % 360) - 180);

// ---------- Girdi ----------

export type Reliability = 'belge' | 'kesin' | 'yaklasik';
export type RectEventInput = {
  readonly id: string;
  readonly type: string;
  readonly date: string; // YYYY-MM-DD
  readonly reliability: Reliability;
  /** 0 = belirsizlik yok. Kayıt amaçlıdır; yaklaşık tarihin etkisi güvenilirlik katsayısıyla verilir. */
  readonly uncertaintyDays?: number;
  readonly importance: number; // 1–10
  /** Olayın yaşandığı yer: yalnız olayın yerel öğlesi ve o yılın solar return konumu için. Yoksa doğum yeri. */
  readonly place?: { readonly latitude: number; readonly longitude: number; readonly timeZone: string } | null;
  readonly linkGroup?: string | null;
};

export type TimeKnowledge =
  | { readonly kind: 'kayitli'; readonly time: string; readonly toleranceMinutes: number }
  | { readonly kind: 'yaklasik'; readonly time: string; readonly toleranceMinutes: number }
  | { readonly kind: 'aralik'; readonly from: string; readonly to: string }
  | { readonly kind: 'bilinmiyor' };

export type RectSettings = {
  readonly houseSystem: HouseSystem;
  readonly nodeType: NodeType;
  readonly rulerSystem: RulerSystem;
  readonly solarArc: SolarArcMethod;
  readonly axisMethod: AxisMethod;
};

export type RectInput = {
  readonly birth: { readonly date: string; readonly timeZone: string; readonly latitude: number; readonly longitude: number };
  readonly timeKnowledge: TimeKnowledge;
  readonly events: readonly RectEventInput[];
  readonly settings: RectSettings;
  readonly seed?: number;
};

export type RectProgress = { readonly stage: 'genel' | 'karsilastirma' | 'hassas' | 'dogrulama'; readonly done: number; readonly total: number; readonly percent: number };

// ---------- Çıktı ----------

export type Contact = {
  readonly technique: Technique;
  readonly mover: string;
  readonly target: string;
  readonly aspect: AspectKey | null;
  readonly orb: number | null;
  /** Açı kesinliği × açı ağırlığı (uygunluk çarpanlarından önce). */
  readonly raw: number;
  readonly weighted: number;
};

type LocalStamp = { readonly utc: string; readonly localDate: string; readonly localTime: string; readonly utcOffset: string; readonly dstNote: string | null };

export type RectOutput =
  | { readonly ok: false; readonly code: 'NOT_ENOUGH_EVENTS' | 'INVALID_INPUT' | 'INVALID_WINDOW' | 'INVALID_CONFIG'; readonly message: string; readonly details?: readonly string[] }
  | {
      readonly ok: true;
      readonly schemaVersion: string;
      readonly algorithmVersion: string;
      readonly configVersion: string;
      readonly ephemerisVersion: string;
      readonly tzdbVersion: string;
      readonly calculationSettings: RectSettings & { readonly seed: number; readonly zodiac: 'tropical' };
      readonly searchInterval: { readonly fromUtc: string; readonly toUtc: string; readonly fromLocal: string; readonly toLocal: string; readonly crossesMidnight: boolean; readonly knowledge: TimeKnowledge['kind'] };
      readonly techniqueWeights: { readonly configured: Readonly<Record<Technique, number>>; readonly applied: Partial<Record<Technique, number>>; readonly notApplied: ReadonlyArray<{ readonly technique: Technique; readonly reason: string }> };
      readonly aspectSettings: { readonly aspects: ReadonlyArray<{ readonly key: AspectKey; readonly angle: number; readonly weight: number }>; readonly orbs: RectConfig['orbs']; readonly coarsePadDegrees: number };
      readonly scanResults: {
        readonly stages: ReadonlyArray<{ readonly name: 'genel' | 'hassas' | 'ince'; readonly stepSeconds: number; readonly count: number }>;
        readonly curve: ReadonlyArray<{ readonly utc: string; readonly local: string; readonly fit: number }>;
        readonly clusters: ReadonlyArray<{ readonly fromUtc: string; readonly toUtc: string; readonly peakUtc: string; readonly peakFit: number }>;
      };
      readonly candidateTimes: ReadonlyArray<LocalStamp & {
        readonly rank: number;
        readonly fit: number;
        readonly significance: number;
        readonly interval: { readonly fromLocal: string; readonly toLocal: string; readonly openEnded: boolean };
        readonly clusterIndex: number;
        readonly matched: { readonly uyumlu: number; readonly zayif: number; readonly eslesmeyen: number };
      }>;
      readonly candidateCharts: ReadonlyArray<{
        readonly rank: number;
        readonly ascendant: Placed; readonly descendant: Placed; readonly midheaven: Placed; readonly imumCoeli: Placed;
        readonly houseSystem: HouseSystem;
        readonly cusps: ReadonlyArray<Placed & { readonly house: number }>;
        readonly planets: ReadonlyArray<Placed & { readonly key: Planet; readonly house: number }>;
      }>;
      readonly eventMatches: ReadonlyArray<{
        readonly rank: number; readonly eventId: string; readonly holdout: boolean;
        readonly status: 'uyumlu' | 'zayif' | 'eslesmeyen';
        readonly eventWeight: number; readonly contribution: number;
        readonly techniques: Partial<Record<Technique, number>>;
        readonly contacts: readonly Contact[];
      }>;
      readonly techniqueScores: ReadonlyArray<{ readonly rank: number; readonly technique: Technique; readonly applied: boolean; readonly weight: number; readonly score: number }>;
      /**
       * Kayıtlı ya da yaklaşık doğum saatinin kendisi (§14 A karşılaştırması, §30.5); diğer bilgi düzeylerinde null.
       * Puanlar adaylarla aynı yöntemle (gerçek orb'lar, aynı eğitim olayları) hesaplanır.
       */
      readonly recordedChart: (LocalStamp & {
        readonly fit: number;
        readonly significance: number;
        /** Genel tarama ızgarasında bu saatten düşük uyumlu noktaların yüzdesi (0–100). */
        readonly coarsePercentile: number;
        /** Uyum puanına göre adaylar arasındaki yeri (1 = en iyi); bütün adaylardan düşükse null. */
        readonly rankAmongCandidates: number | null;
        readonly matched: { readonly uyumlu: number; readonly zayif: number; readonly eslesmeyen: number };
        readonly chart: ChartOut;
        readonly eventMatches: ReadonlyArray<Omit<EventMatchOut, 'rank'>>;
        readonly techniqueScores: ReadonlyArray<Omit<TechScoreOut, 'rank'>>;
      }) | null;
      readonly validationResults: {
        readonly usedEvents: number;
        readonly holdoutEvents: number;
        readonly holdout: { readonly eventIds: readonly string[]; readonly percentileAtTop: number } | null;
        readonly leaveOneOut: ReadonlyArray<{ readonly eventIds: readonly string[]; readonly topShiftMinutes: number }>;
        readonly stability: 'kararli' | 'kararsiz';
        readonly techniqueAgreement: { readonly agreeing: number; readonly total: number; readonly perTechnique: ReadonlyArray<{ readonly technique: Technique; readonly bestLocal: string; readonly agrees: boolean }> };
        readonly gapToSecond: number | null;
        readonly permutations: number;
        readonly outcome: 'aday-var' | 'birden-fazla-guclu-aday' | 'ayrim-yapilamadi' | 'ek-olay-gerekli';
        readonly note: string;
      };
      readonly limitations: readonly string[];
      readonly calculationErrors: ReadonlyArray<{ readonly stage: string; readonly message: string }>;
    };

type Placed = { readonly longitude: number; readonly sign: string; readonly degreeInSign: number };
type OkOut = Extract<RectOutput, { ok: true }>;
type ChartOut = Omit<OkOut['candidateCharts'][number], 'rank'>;
type EventMatchOut = OkOut['eventMatches'][number];
type TechScoreOut = OkOut['techniqueScores'][number];
const place = (longitude: number): Placed => ({ longitude, ...zodiacOf(longitude) });

// ---------- Yardımcılar ----------

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Yerel duvar saati → UTC (ms). Pencere başı ('start'): iki kez yaşanan saatte ilki, yaşanmamış saatte ileri kaydırılmış an.
 * Pencere sonu ('end'): iki kez yaşanan saatte ikincisi, yaşanmamış saatte geri kaydırılmış an. Böylece pencere hiçbir zaman
 * yaşanmamış saate taşmaz ve iki kez yaşanan saati bütünüyle kapsar.
 */
function zoned(date: string, time: string, tz: string, which: 'start' | 'end'): number {
  const wall = Temporal.PlainDateTime.from(`${date}T${time}`);
  const e = wall.toZonedDateTime(tz, { disambiguation: 'earlier' });
  const l = wall.toZonedDateTime(tz, { disambiguation: 'later' });
  const exists = (z: Temporal.ZonedDateTime) => Temporal.PlainDateTime.compare(z.toPlainDateTime(), wall) === 0;
  if (which === 'start') return (exists(e) ? e : l).epochMilliseconds;
  return (exists(l) ? l : e).epochMilliseconds;
}

function stamp(ms: number, tz: string): LocalStamp {
  const z = Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz);
  const pdt = z.toPlainDateTime();
  const e = pdt.toZonedDateTime(tz, { disambiguation: 'earlier' }).epochMilliseconds;
  const l = pdt.toZonedDateTime(tz, { disambiguation: 'later' }).epochMilliseconds;
  let dstNote: string | null = null;
  if (e !== l) {
    const first = Math.abs(ms - e) <= Math.abs(ms - l);
    dstNote = `Saatler geri alındığı için bu yerel saat o gün iki kez yaşandı; bu aday ${first ? 'ilk' : 'ikinci'} yaşanan saattir (UTC farkı ${z.offset}).`;
  }
  const t = pdt.toPlainTime();
  const p2 = (n: number) => String(n).padStart(2, '0');
  return { utc: new Date(ms).toISOString(), localDate: pdt.toPlainDate().toString(), localTime: `${p2(t.hour)}:${p2(t.minute)}:${p2(t.second)}`, utcOffset: z.offset, dstNote };
}
const localIso = (ms: number, tz: string) => {
  const s = stamp(ms, tz);
  return `${s.localDate}T${s.localTime}${s.utcOffset}`;
};

// ---------- Hazırlık ----------

type Cand = {
  readonly ms: number;
  readonly planets: Float64Array; // PLANET_KEYS sırasıyla
  readonly asc: number;
  readonly mc: number;
  readonly cusps: readonly number[];
  readonly rulers: readonly Planet[]; // ev 1..12 yöneticisi
  readonly ascSign: number;
  readonly houseSystem: HouseSystem;
};

type Ev = {
  readonly idx: number;
  readonly id: string;
  readonly entry: CatalogEntry;
  readonly ms: number;
  readonly weight: number;
  readonly group: string;
  readonly transits: ReadonlyArray<{ readonly p: Planet; readonly lon: number }>;
  readonly sr: { readonly refMs: number; readonly refSun: number; readonly refSpeed: number; readonly lat: number; readonly lon: number } | null;
  readonly angleHouses: ReadonlySet<number>;
};

type Ctx = {
  readonly cfg: RectConfig;
  readonly settings: RectSettings;
  readonly lat: number;
  readonly lon: number;
  readonly aspects: ReadonlyArray<{ readonly key: AspectKey; readonly angle: number; readonly weight: number }>;
  readonly techW: Partial<Record<Technique, number>>;
  readonly errors: Array<{ stage: string; message: string }>;
  readonly warnings: Set<string>;
  /**
   * Genel taramada orb'lara eklenen pay (derece). Eksenler yaklaşık 4 dakikada 1° ilerler; 5 dakikalık ızgarada gerçek orb'larla
   * dar tepeler iki nokta arasında kaybolabilir (§25). Genel tarama yalnız aday bölge bulmak içindir; hassas ve ince tarama ile
   * raporlanan bütün değerler gerçek orb'larla (pay 0) hesaplanır.
   */
  pad: number;
};

function candidate(ms: number, ctx: Ctx): Cand {
  const at = new Date(ms);
  const planets = new Float64Array(PLANET_KEYS.length);
  PLANET_KEYS.forEach((p, i) => (planets[i] = bodyPosition(at, p as Body).longitude));
  const h = houses(at, ctx.lat, ctx.lon, ctx.settings.houseSystem);
  if (h.warning) ctx.warnings.add(h.warning);
  const rulers = h.cusps.map((c) => rulerOf(zodiacOf(c).sign, ctx.settings.rulerSystem));
  return { ms, planets, asc: h.ascendant, mc: h.midheaven, cusps: h.cusps, rulers, ascSign: Math.floor(norm(h.ascendant) / 30), houseSystem: h.used };
}

const ANGLE_HOUSE: Readonly<Record<AngleEnd, number>> = { ascendant: 1, imumCoeli: 4, descendant: 7, midheaven: 10 };

/** Güneş'in verilen boylama döndüğü an (Newton; birkaç saniye). */
export function sunReturnNear(guessMs: number, lon: number): { ms: number; speed: number } {
  let t = guessMs;
  let speed = 1;
  for (let i = 0; i < 6; i++) {
    const p = bodyPosition(new Date(t), 'sun');
    speed = p.speed;
    const d = signedDiff(lon - p.longitude);
    t += (d / speed) * DAY;
    if (Math.abs(d) < 1e-7) break;
  }
  return { ms: t, speed };
}

function prepareEvent(ev: RectEventInput, idx: number, dateMs: number, birthUtcMs: number, refSun: number, input: RectInput, ctx: Ctx, id = ev.id): Ev {
  const entry = EVENT_CATALOG[ev.type as keyof typeof EVENT_CATALOG] as CatalogEntry;
  const at = new Date(dateMs);
  const transits = TRANSITING.map((p) => ({ p, lon: bodyPosition(at, p as Body).longitude }));
  // Olay yılından önceki son solar return (referans Güneş boylamıyla; her aday için düzeltilir).
  let sr: Ev['sr'] = null;
  const y = at.getUTCFullYear();
  const bd = new Date(birthUtcMs);
  for (const year of [y, y - 1]) {
    const guess = Date.UTC(year, bd.getUTCMonth(), Math.min(bd.getUTCDate(), 28), bd.getUTCHours());
    const r = sunReturnNear(guess, refSun);
    if (r.ms <= dateMs && r.ms > birthUtcMs + 300 * DAY) {
      const pl = ev.place ?? input.birth;
      sr = { refMs: r.ms, refSun, refSpeed: r.speed, lat: pl.latitude, lon: pl.longitude };
      break;
    }
  }
  const angleHouses = new Set<number>([...entry.houses, ...entry.angles.map((a) => ANGLE_HOUSE[a])]);
  const weight = (ev.importance / 10) * ctx.cfg.reliability[ev.reliability];
  return { idx, id, entry, ms: dateMs, weight, group: ev.linkGroup ?? `#${id}`, transits, sr, angleHouses };
}

// ---------- Değerlendirme ----------

function hit(ctx: Ctx, a: number, b: number, orbMax: number): { key: AspectKey; orb: number; raw: number } | null {
  const sep = separation(a, b);
  let best: { key: AspectKey; orb: number; raw: number } | null = null;
  for (const asp of ctx.aspects) {
    const orb = Math.abs(sep - asp.angle);
    const lim = orbMax + ctx.pad;
    if (orb > lim) continue;
    const raw = (1 - orb / lim) * asp.weight;
    if (!best || raw > best.raw) best = { key: asp.key, orb, raw };
  }
  return best;
}

type TechAcc = { sum: number; contacts: Contact[] | null };

/**
 * Bir aday saat ve bir olay için teknik puanları (0–1). withContacts true ise gerekçe temasları da döner.
 */
function evaluate(c: Cand, ev: Ev, ctx: Ctx, withContacts: boolean): { scores: Float64Array; contacts: Contact[] } {
  const { cfg } = ctx;
  const acc: Record<Technique, TechAcc> = Object.fromEntries(TECHNIQUES.map((t) => [t, { sum: 0, contacts: withContacts ? [] : null }])) as Record<Technique, TechAcc>;
  const add = (t: Technique, mover: string, target: string, h: { key: AspectKey; orb: number; raw: number } | null, factor: number) => {
    if (!h) return;
    const w = h.raw * factor;
    acc[t].sum += w;
    acc[t].contacts?.push({ technique: t, mover, target, aspect: h.key, orb: h.orb, raw: h.raw, weighted: w });
  };
  const ind = ev.entry;
  const indicatedRulers = new Set<Planet>([...ev.entry.houses].map((h) => c.rulers[h - 1]!));
  const planetAff = (p: Planet) => ((ind.planets as readonly Planet[]).includes(p) || indicatedRulers.has(p) ? cfg.affinity.planet : 1);
  const angleAff = (ends: readonly AngleEnd[]) => (ends.some((e) => (ind.angles as readonly AngleEnd[]).includes(e)) ? cfg.affinity.angle : 1);
  const pIdx = (p: Planet) => PLANET_KEYS.indexOf(p);

  // Saate duyarlı natal hedefler: iki eksen, gösterge ev başlangıçları (eksenle çakışmayanlar), gösterge ev yöneticileri.
  const axisTargets = [
    { name: 'ascendant', lon: c.asc, ends: ['ascendant', 'descendant'] as const },
    { name: 'midheaven', lon: c.mc, ends: ['midheaven', 'imumCoeli'] as const },
  ];
  const axisLons = [c.asc, norm(c.asc + 180), c.mc, norm(c.mc + 180)];
  const cuspTargets = ind.houses
    .filter((h) => axisLons.every((a) => separation(a, c.cusps[h - 1]!) > 0.01))
    .map((h) => ({ name: `ev${h}`, lon: c.cusps[h - 1]! }));
  const rulerTargets = [...new Set(ind.houses.map((h) => c.rulers[h - 1]!))].map((p) => ({ name: `yonetici:${p}`, p, lon: c.planets[pIdx(p)]! }));

  const axisName = (base: string, key: AspectKey, ends: readonly [string, string]) => (key === 'opposition' ? ends[1] : key === 'conjunction' ? ends[0] : `${ends[0]}-${ends[1]}`) || base;

  const toNatalSide = (t: Technique, mover: string, moverPlanet: Planet | null, lon: number, orbMax: number, rulers: boolean, baseFactor = 1) => {
    const pf = moverPlanet ? planetAff(moverPlanet) : 1;
    for (const ax of axisTargets) {
      const h = hit(ctx, lon, ax.lon, orbMax);
      if (h) add(t, mover, axisName(ax.name, h.key, ax.ends), h, baseFactor * pf * angleAff(h.key === 'conjunction' ? [ax.ends[0]] : h.key === 'opposition' ? [ax.ends[1]] : ax.ends));
    }
    for (const cu of cuspTargets) add(t, mover, cu.name, hit(ctx, lon, cu.lon, orbMax), baseFactor * pf);
    if (rulers) for (const r of rulerTargets) if (r.p !== moverPlanet) add(t, mover, r.name, hit(ctx, lon, r.lon, orbMax), baseFactor * pf * cfg.rulerTargetFactor);
  };
  /** Yönlendirilmiş/ilerletilmiş eksen → natal gezegenler. */
  const axisToPlanets = (t: Technique, prefix: string, asc: number, mc: number, orbMax: number, onlyIndicated = false) => {
    for (const [axis, lon, ends] of [['ascendant', asc, ['ascendant', 'descendant']], ['midheaven', mc, ['midheaven', 'imumCoeli']]] as const) {
      PLANET_KEYS.forEach((p, i) => {
        if (onlyIndicated && planetAff(p) === 1) return;
        const h = hit(ctx, lon, c.planets[i]!, orbMax);
        if (h) add(t, `${prefix}:${axisName(axis, h.key, ends)}`, p, h, planetAff(p) * angleAff(h.key === 'conjunction' ? [ends[0]] : h.key === 'opposition' ? [ends[1]] : ends));
      });
    }
  };

  const ageDays = (ev.ms - c.ms) / DAY / TROPICAL_YEAR_DAYS; // ilerletilmiş gün = yaş (yıl)
  const progMs = c.ms + ageDays * DAY;
  const natalSun = c.planets[0]!;
  let progSun: number | null = null;

  if (ctx.techW.solarArc !== undefined) {
    let arc: number;
    if (ctx.settings.solarArc === 'naibod') arc = NAIBOD_RATE * ageDays;
    else {
      progSun = bodyPosition(new Date(progMs), 'sun').longitude;
      arc = norm(progSun - natalSun);
    }
    PLANET_KEYS.forEach((p, i) => toNatalSide('solarArc', `sa:${p}`, p, norm(c.planets[i]! + arc), cfg.orbs.solarArc, true));
    axisToPlanets('solarArc', 'sa', norm(c.asc + arc), norm(c.mc + arc), cfg.orbs.solarArc);
  }

  if (ctx.techW.secondary !== undefined) {
    const at = new Date(progMs);
    for (const p of PROG_MOVERS) {
      const lon = p === 'sun' && progSun !== null ? progSun : bodyPosition(at, p as Body).longitude;
      if (p === 'sun') progSun = lon;
      toNatalSide('secondary', `ip:${p}`, p, lon, p === 'moon' ? cfg.orbs.progressedMoon : cfg.orbs.secondary, false);
    }
    const ph = progressedHouses(c.ms, c.mc, natalSun, progMs, ctx.lat, ctx.settings.axisMethod, ctx.settings.houseSystem, progSun ?? undefined);
    axisToPlanets('secondary', 'ip', ph.ascendant, ph.midheaven, cfg.orbs.secondary);
  }

  if (ctx.techW.transit !== undefined) {
    for (const tr of ev.transits) toNatalSide('transit', `transit:${tr.p}`, tr.p, tr.lon, cfg.orbs.transit, true, tr.p === 'jupiter' ? cfg.jupiterTransitFactor : 1);
  }

  if (ctx.techW.solarReturn !== undefined && ev.sr) {
    try {
      let t = ev.sr.refMs + (signedDiff(natalSun - ev.sr.refSun) / ev.sr.refSpeed) * DAY;
      const p = bodyPosition(new Date(t), 'sun');
      t += (signedDiff(natalSun - p.longitude) / p.speed) * DAY;
      const h = houses(new Date(t), ev.sr.lat, ev.sr.lon, ctx.settings.houseSystem);
      for (const [axis, lon, ends] of [['ascendant', h.ascendant, ['ascendant', 'descendant']], ['midheaven', h.midheaven, ['midheaven', 'imumCoeli']]] as const) {
        for (const ax of axisTargets) {
          const hh = hit(ctx, lon, ax.lon, cfg.orbs.solarReturn);
          if (hh) add('solarReturn', `sr:${axisName(axis, hh.key, ends)}`, axisName(ax.name, hh.key, ax.ends), hh, angleAff(ax.ends));
        }
      }
      axisToPlanets('solarReturn', 'sr', h.ascendant, h.midheaven, cfg.orbs.solarReturn, true);
    } catch (err) {
      ctx.errors.push({ stage: 'solarReturn', message: `Olay ${ev.id}: ${(err as Error).message}` });
    }
  }

  const scores = new Float64Array(TECHNIQUES.length);
  TECHNIQUES.forEach((t, i) => (scores[i] = Math.min(1, acc[t].sum / cfg.techniqueSaturation)));

  if (ctx.techW.profection !== undefined) {
    const age = Math.floor(ageDays);
    const house = (age % 12) + 1;
    const lord = rulerOf(SIGNS[(c.ascSign + age) % 12]!, ctx.settings.rulerSystem);
    let s = 0;
    if (ev.angleHouses.has(house)) s += cfg.profection.house;
    if ((ind.planets as readonly Planet[]).includes(lord) || indicatedRulers.has(lord)) s += cfg.profection.lord;
    s = Math.min(1, s);
    scores[TECHNIQUES.indexOf('profection')] = s;
    if (withContacts && s > 0) acc.profection.contacts!.push({ technique: 'profection', mover: `profeksiyon:${age}.yas`, target: `ev${house}/yonetici:${lord}`, aspect: null, orb: null, raw: s, weighted: s });
  }

  const contacts: Contact[] = [];
  if (withContacts) for (const t of TECHNIQUES) contacts.push(...acc[t].contacts!.sort((a, b) => b.weighted - a.weighted).slice(0, cfg.contactsPerTechnique));
  return { scores, contacts };
}

const contribution = (scores: Float64Array, techW: Partial<Record<Technique, number>>) => {
  let s = 0;
  TECHNIQUES.forEach((t, i) => (s += (techW[t] ?? 0) * scores[i]!));
  return s;
};

/** Ağırlıklı ortalama uyum (0–1). Bağlantılı olaylar grupta tek kanıt: grubun en yüksek ağırlıklı katkısı. */
function combine(values: ReadonlyArray<{ readonly ev: Ev; readonly c: number }>): number {
  const groups = new Map<string, { w: number; wc: number }>();
  for (const { ev, c } of values) {
    const g = groups.get(ev.group) ?? { w: 0, wc: 0 };
    g.w = Math.max(g.w, ev.weight);
    g.wc = Math.max(g.wc, ev.weight * c);
    groups.set(ev.group, g);
  }
  let w = 0;
  let wc = 0;
  for (const g of groups.values()) {
    w += g.w;
    wc += g.wc;
  }
  return w > 0 ? wc / w : 0;
}

// ---------- Ana fonksiyon ----------

export function runRectification(input: RectInput, config: RectConfig = DEFAULT_RECT_CONFIG, opts: { onProgress?: (p: RectProgress) => void } = {}): RectOutput {
  const v = validateRectConfig(config);
  if (!v.ok) return { ok: false, code: 'INVALID_CONFIG', message: 'Rektifikasyon yapılandırması geçersiz.', details: v.errors };
  const cfg = v.config;

  // --- Girdi doğrulama
  const b = input.birth;
  if (!DATE.test(b.date) || !(b.latitude >= -90 && b.latitude <= 90) || !(b.longitude >= -180 && b.longitude <= 180)) {
    return { ok: false, code: 'INVALID_INPUT', message: 'Doğum tarihi ya da koordinatı geçersiz.' };
  }
  try {
    Temporal.PlainDate.from(b.date, { overflow: 'reject' });
    Temporal.Now.instant().toZonedDateTimeISO(b.timeZone);
  } catch {
    return { ok: false, code: 'INVALID_INPUT', message: 'Doğum tarihi ya da saat dilimi geçersiz.' };
  }
  const issues: string[] = [];
  input.events.forEach((e, i) => {
    const at = `Olay ${i + 1}`;
    if (typeof e.id !== 'string' || !e.id) issues.push(`${at}: kimlik yok.`);
    if (!isEventTypeV2(e.type)) issues.push(`${at}: bilinmeyen tür (${e.type}).`);
    if (!DATE.test(e.date)) issues.push(`${at}: tarih YYYY-AA-GG olmalı (gün, ay ve yıl).`);
    else {
      try {
        Temporal.PlainDate.from(e.date, { overflow: 'reject' });
      } catch {
        issues.push(`${at}: geçersiz tarih.`);
      }
      if (e.date <= b.date) issues.push(`${at}: olay doğum tarihinden sonra olmalı.`);
    }
    if (!['belge', 'kesin', 'yaklasik'].includes(e.reliability)) issues.push(`${at}: tarih güvenilirliği geçersiz.`);
    if (!Number.isInteger(e.importance) || e.importance < 1 || e.importance > 10) issues.push(`${at}: önem 1–10 arasında tam sayı olmalı.`);
    if (e.uncertaintyDays !== undefined && ![0, 1, 3, 7, 15].includes(e.uncertaintyDays)) issues.push(`${at}: belirsizlik 0, 1, 3, 7 ya da 15 gün olmalı.`);
    if (e.place && !(e.place.latitude >= -90 && e.place.latitude <= 90 && e.place.longitude >= -180 && e.place.longitude <= 180)) issues.push(`${at}: olay yeri geçersiz.`);
  });
  if (new Set(input.events.map((e) => e.id)).size !== input.events.length) issues.push('Olay kimlikleri benzersiz olmalı.');
  if (issues.length) return { ok: false, code: 'INVALID_INPUT', message: 'Olay bilgileri geçersiz.', details: issues };
  const independent = new Set(input.events.map((e) => e.linkGroup ?? `#${e.id}`)).size;
  if (independent < cfg.minEvents) {
    return { ok: false, code: 'NOT_ENOUGH_EVENTS', message: `Rektifikasyon için gün, ay ve yılı belli en az ${cfg.minEvents} bağımsız olay gerekir (bağlantılı olaylar tek sayılır).` };
  }

  // --- Tarama penceresi (UTC)
  const tz = b.timeZone;
  const tk = input.timeKnowledge;
  let fromMs: number;
  let toMs: number;
  let crossesMidnight = false;
  try {
    if (tk.kind === 'bilinmiyor') {
      fromMs = Temporal.PlainDate.from(b.date).toZonedDateTime({ timeZone: tz }).epochMilliseconds;
      toMs = Temporal.PlainDate.from(b.date).add({ days: 1 }).toZonedDateTime({ timeZone: tz }).epochMilliseconds - 1000;
    } else if (tk.kind === 'aralik') {
      if (!HHMM.test(tk.from) || !HHMM.test(tk.to) || tk.from === tk.to) return { ok: false, code: 'INVALID_WINDOW', message: 'Saat aralığı geçersiz (ör. 05:00–08:00).' };
      crossesMidnight = tk.to < tk.from;
      const toDate = crossesMidnight ? Temporal.PlainDate.from(b.date).add({ days: 1 }).toString() : b.date;
      fromMs = zoned(b.date, tk.from, tz, 'start');
      toMs = zoned(toDate, tk.to, tz, 'end');
    } else {
      if (!HHMM.test(tk.time) || !Number.isInteger(tk.toleranceMinutes) || tk.toleranceMinutes < 1 || tk.toleranceMinutes > 720) {
        return { ok: false, code: 'INVALID_WINDOW', message: 'Saat ya da tolerans geçersiz (tolerans 1–720 dakika).' };
      }
      fromMs = zoned(b.date, tk.time, tz, 'start') - tk.toleranceMinutes * MIN;
      toMs = zoned(b.date, tk.time, tz, 'end') + tk.toleranceMinutes * MIN;
    }
  } catch {
    return { ok: false, code: 'INVALID_WINDOW', message: 'Saat aralığı hesaplanamadı.' };
  }
  if (!(toMs > fromMs)) return { ok: false, code: 'INVALID_WINDOW', message: 'Saat aralığı boş.' };

  const configured = cfg.techniqueWeights;
  const notApplied: Array<{ technique: Technique; reason: string }> = [];
  if (cfg.enabled.primaryDirections || configured.primaryDirections > 0) {
    notApplied.push({ technique: 'primaryDirections', reason: 'Primer direksiyonların matematiği bağımsız kaynakla doğrulanana kadar uygulanmıyor (K61); ağırlığı diğer tekniklere dağıtıldı.' });
  }
  for (const t of APPLIED_TECHS) if (!cfg.enabled[t] || configured[t] <= 0) notApplied.push({ technique: t, reason: 'Yapılandırmada kapalı.' });
  const active = APPLIED_TECHS.filter((t) => cfg.enabled[t] && configured[t] > 0);
  const wSum = active.reduce((s, t) => s + configured[t], 0);
  const techW: Partial<Record<Technique, number>> = Object.fromEntries(active.map((t) => [t, configured[t] / wSum]));

  const aspects = ASPECT_KEYS.filter((k) => cfg.aspectWeights[k] > 0 && (cfg.includeMinor || !MINOR.has(k))).map((k) => ({ key: k, angle: ASPECT_ANGLE[k], weight: cfg.aspectWeights[k] }));
  const ctx: Ctx = { cfg, settings: input.settings, lat: b.latitude, lon: b.longitude, aspects, techW, errors: [], warnings: new Set(), pad: 0 };
  const seed = input.seed ?? 1;
  const rand = rng(seed);

  // --- Izgara
  const coarseStep = (cfg.scan.fullMinute ? cfg.scan.fineSeconds : cfg.scan.coarseSeconds) * 1000;
  const grid: number[] = [];
  for (let t = fromMs; t <= toMs; t += coarseStep) grid.push(t);
  if (grid[grid.length - 1]! < toMs) grid.push(toMs);
  const T = grid.length;
  /** Yarım adımda eksen hareketi (≈0,25°/dk; yüksek enlemde daha hızlı olabilir, payı küçük tutmak için orta enlem değeri). */
  const coarsePad = 0.25 * (coarseStep / MIN / 2);
  ctx.pad = coarsePad;

  // --- Olaylar
  const birthMid = (fromMs + toMs) / 2;
  const refSun = bodyPosition(new Date(birthMid), 'sun').longitude;
  const eventMs = (e: RectEventInput) => zoned(e.date, '12:00', e.place?.timeZone ?? tz, 'start');
  const events = input.events.map((e, i) => prepareEvent(e, i, eventMs(e), birthMid, refSun, input, ctx));
  for (const ev of events) if (!ev.sr && techW.solarReturn !== undefined) ctx.warnings.add('İlk doğum gününden önceki olaylarda solar return kullanılmadı.');
  const E = events.length;

  // Doğrulama ayrımı (§26): kronolojik sırada eşit aralıklı olaylar; bağlantılı grubun tamamı aynı tarafa düşer.
  const groupsChrono = [...new Set([...events].sort((a, b2) => a.ms - b2.ms).map((e) => e.group))];
  const holdoutGroups = new Set<string>();
  if (groupsChrono.length >= cfg.validation.holdoutMinEvents) {
    const k = Math.max(1, Math.round(groupsChrono.length * cfg.validation.holdoutFraction));
    for (let i = 0; i < k; i++) holdoutGroups.add(groupsChrono[Math.floor(((i + 0.5) * groupsChrono.length) / k)]!);
  }
  const train = events.filter((e) => !holdoutGroups.has(e.group));
  const hold = events.filter((e) => holdoutGroups.has(e.group));

  // --- İlerleme
  const D = cfg.validation.decoysPerEvent;
  const clustersMax = cfg.scan.clusters;
  const fineCount = Math.floor((2 * cfg.scan.fineHalfWindowMinutes * 60) / cfg.scan.fineSeconds) + 1;
  const finestCount = Math.floor((2 * cfg.scan.finestHalfWindowSeconds) / cfg.scan.finestSeconds) + 1;
  const totalUnits = T * E + T * train.length * D + clustersMax * 2 * (fineCount + finestCount) * E;
  let doneUnits = 0;
  let lastPct = -1;
  const tick = (stage: RectProgress['stage'], n: number, done: number, total: number) => {
    doneUnits += n;
    const percent = Math.min(100, Math.floor((doneUnits / totalUnits) * 100));
    if (percent !== lastPct) {
      lastPct = percent;
      opts.onProgress?.({ stage, done, total, percent });
    }
  };

  // --- 1. Genel tarama: aday durumları ve gerçek olay katkıları (T × E)
  const cands = grid.map((ms) => candidate(ms, ctx));
  const real = new Float64Array(T * E * TECHNIQUES.length);
  const realC = new Float64Array(T * E);
  for (let ti = 0; ti < T; ti++) {
    for (let ei = 0; ei < E; ei++) {
      const { scores } = evaluate(cands[ti]!, events[ei]!, ctx, false);
      real.set(scores, (ti * E + ei) * TECHNIQUES.length);
      realC[ti * E + ei] = contribution(scores, techW);
    }
    tick('genel', E, ti + 1, T);
  }
  const fitOver = (ti: number, set: readonly Ev[]) => combine(set.map((ev) => ({ ev, c: realC[ti * E + ev.idx]! })));
  const curve = grid.map((_, ti) => fitOver(ti, train));

  // --- 2. Karşılaştırma havuzu: her eğitim olayı için D rastgele tarih (aynı tür, ağırlık, yer)
  const birthLocalMs = fromMs;
  const lastMs = Math.max(...events.map((e) => e.ms));
  const lo = birthLocalMs + 366 * DAY;
  const hi = Math.max(lo + 2 * 366 * DAY, lastMs);
  const decoyC = new Float64Array(train.length * D * T); // [olay][tuzak][t]
  train.forEach((ev, k) => {
    const src = input.events[ev.idx]!;
    for (let d = 0; d < D; d++) {
      const ms = Math.round(lo + rand() * (hi - lo));
      const dateStr = new Date(ms).toISOString().slice(0, 10);
      const decoy = prepareEvent({ ...src, date: dateStr }, ev.idx, zoned(dateStr, '12:00', src.place?.timeZone ?? tz, 'start'), birthMid, refSun, input, ctx, `${ev.id}~${d}`);
      for (let ti = 0; ti < T; ti++) {
        decoyC[(k * D + d) * T + ti] = contribution(evaluate(cands[ti]!, decoy, ctx, false).scores, techW);
      }
      tick('karsilastirma', T, k * D + d + 1, train.length * D);
    }
  });
  const P = cfg.validation.permutations;
  const permMax = new Float64Array(P);
  for (let p = 0; p < P; p++) {
    const pick = train.map(() => Math.floor(rand() * D));
    let best = 0;
    for (let ti = 0; ti < T; ti++) {
      const f = combine(train.map((ev, k) => ({ ev, c: decoyC[(k * D + pick[k]!) * T + ti]! })));
      if (f > best) best = f;
    }
    permMax[p] = best;
  }
  const significanceOf = (f: number) => (100 * permMax.filter((m) => m < f).length) / P;

  // --- Kümeler (genel tarama tepeleri)
  const order = [...curve.keys()].sort((a, c) => curve[c]! - curve[a]! || a - c);
  const peaks: number[] = [];
  for (const ti of order) {
    if (curve[ti]! <= 0) break;
    if (peaks.every((p) => Math.abs(grid[p]! - grid[ti]!) >= cfg.scan.clusterSeparationMinutes * MIN)) peaks.push(ti);
    // Yedekli: iki yakın tepe hassas taramada aynı noktaya yakınsayabilir; tekilleştirmeden sonra clustersMax aday kalır.
    if (peaks.length === clustersMax * 2) break;
  }
  const clusterOf = (p: number) => {
    let a = p;
    let z = p;
    while (a > 0 && curve[a - 1]! >= cfg.scan.intervalFraction * curve[p]!) a--;
    while (z < T - 1 && curve[z + 1]! >= cfg.scan.intervalFraction * curve[p]!) z++;
    return { fromUtc: new Date(grid[a]!).toISOString(), toUtc: new Date(grid[z]!).toISOString(), peakUtc: new Date(grid[p]!).toISOString(), peakFit: round(curve[p]! * 100, 2) };
  };

  // --- 3. Hassas ve ince tarama (yalnız gerçek eğitim olaylarıyla; gerçek orb'lar)
  ctx.pad = 0;
  const fitAtMs = (ms: number) => {
    const c = candidate(ms, ctx);
    const fit = combine(train.map((ev) => ({ ev, c: contribution(evaluate(c, ev, ctx, false).scores, techW) })));
    return { c, fit };
  };
  // Hassas ve ince taramada aynı an birden çok kümenin penceresine düşebilir: bir kez hesaplanır (gerçek orb'larla).
  const fineCache = new Map<number, number>();
  const fineFit = (ms: number) => {
    let f = fineCache.get(ms);
    if (f === undefined) {
      f = fitAtMs(ms).fit;
      fineCache.set(ms, f);
    }
    return f;
  };
  let fineEvaluated = 0;
  let finestEvaluated = 0;
  const refinedAll = peaks.map((p) => {
    const center = grid[p]!;
    const samples: Array<{ ms: number; fit: number }> = [];
    for (let t = Math.max(fromMs, center - cfg.scan.fineHalfWindowMinutes * MIN); t <= Math.min(toMs, center + cfg.scan.fineHalfWindowMinutes * MIN); t += cfg.scan.fineSeconds * 1000) {
      samples.push({ ms: t, fit: fineFit(t) });
      fineEvaluated++;
      tick('hassas', E, fineEvaluated, peaks.length * fineCount);
    }
    const bestFine = samples.reduce((a, c) => (c.fit > a.fit ? c : a), samples[0]!);
    let best = bestFine;
    for (let t = Math.max(fromMs, bestFine.ms - cfg.scan.finestHalfWindowSeconds * 1000); t <= Math.min(toMs, bestFine.ms + cfg.scan.finestHalfWindowSeconds * 1000); t += cfg.scan.finestSeconds * 1000) {
      const f = fineFit(t);
      finestEvaluated++;
      if (!samples.some((x) => x.ms === t)) samples.push({ ms: t, fit: f });
      if (f > best.fit) best = { ms: t, fit: f };
      tick('hassas', E, finestEvaluated, peaks.length * finestCount);
    }
    // Güven aralığı: hassas ve ince örneklerde, en iyinin intervalFraction'ını koruyan ve en iyiyi içeren bitişik bölge.
    // Sınırlar komşu örneklerin orta noktasıdır (örnekleme çözünürlüğü): tek örneklik tepe sıfır genişlikte görünmez.
    samples.sort((a, c) => a.ms - c.ms);
    const i0 = samples.findIndex((x) => x.ms === best.ms);
    let a = i0;
    let z = i0;
    const thr = cfg.scan.intervalFraction * best.fit;
    while (a > 0 && samples[a - 1]!.fit >= thr) a--;
    while (z < samples.length - 1 && samples[z + 1]!.fit >= thr) z++;
    const from = a > 0 ? Math.round((samples[a - 1]!.ms + samples[a]!.ms) / 2) : samples[a]!.ms;
    const to = z < samples.length - 1 ? Math.round((samples[z]!.ms + samples[z + 1]!.ms) / 2) : samples[z]!.ms;
    const openEnded = (a === 0 && samples[0]!.ms > fromMs) || (z === samples.length - 1 && samples[z]!.ms < toMs);
    return { p, ms: best.ms, fit: best.fit, coarseFit: curve[p]!, interval: { from, to, openEnded } };
  });
  refinedAll.sort((a, c) => c.fit - a.fit || a.ms - c.ms);
  // Tekilleştirme: hassas taramada aynı noktaya (ya da birbirine çok yakın noktalara) yakınsayan kümeler tek aday olur.
  const kept: typeof refinedAll = [];
  for (const r of refinedAll) {
    if (kept.every((k) => Math.abs(k.ms - r.ms) >= cfg.scan.clusterSeparationMinutes * MIN)) kept.push(r);
    if (kept.length === clustersMax) break;
  }
  const clusters = kept.map((r) => clusterOf(r.p));
  const refined = kept.map((r, ci) => ({ ...r, ci }));

  // --- 4. Doğrulama (genel tarama ızgarasında)
  const argmax = (f: (ti: number) => number) => {
    let bi = 0;
    let bv = -1;
    for (let ti = 0; ti < T; ti++) {
      const x = f(ti);
      if (x > bv) {
        bv = x;
        bi = ti;
      }
    }
    return bi;
  };
  const topTi = argmax((ti) => curve[ti]!);
  const trainGroups = [...new Set(train.map((e) => e.group))];
  const loo = trainGroups.map((g, i) => {
    const subset = train.filter((e) => e.group !== g);
    const ti = argmax((t) => fitOver(t, subset));
    tick('dogrulama', 0, i + 1, trainGroups.length);
    return { eventIds: train.filter((e) => e.group === g).map((e) => e.id), topShiftMinutes: round(Math.abs(grid[ti]! - grid[topTi]!) / MIN, 1) };
  });
  const stability: 'kararli' | 'kararsiz' = loo.every((l) => l.topShiftMinutes <= cfg.validation.stabilityMinutes) ? 'kararli' : 'kararsiz';

  const perTechnique = active.filter((t) => t !== 'profection').map((t) => {
    const k = TECHNIQUES.indexOf(t);
    const ti = argmax((x) => combine(train.map((ev) => ({ ev, c: real[(x * E + ev.idx) * TECHNIQUES.length + k]! }))));
    return { technique: t, bestLocal: localIso(grid[ti]!, tz), agrees: Math.abs(grid[ti]! - grid[topTi]!) <= cfg.validation.agreementMinutes * MIN };
  });

  let holdout: { eventIds: string[]; percentileAtTop: number } | null = null;
  if (hold.length) {
    const hf = grid.map((_, ti) => fitOver(ti, hold));
    holdout = { eventIds: hold.map((e) => e.id), percentileAtTop: round((100 * hf.filter((x) => x < hf[topTi]!).length) / T, 1) };
  }

  const top = refined[0];
  const second = refined[1];
  const gapToSecond = top && second ? round((top.fit - second.fit) * 100, 2) : null;
  const topSig = top ? significanceOf(top.coarseFit) : 0;
  let outcome: 'aday-var' | 'birden-fazla-guclu-aday' | 'ayrim-yapilamadi' | 'ek-olay-gerekli';
  if (!top || topSig < cfg.validation.minSignificance) outcome = trainGroups.length < 12 ? 'ek-olay-gerekli' : 'ayrim-yapilamadi';
  else if (second && second.fit >= cfg.validation.secondCloseFraction * top.fit) outcome = 'birden-fazla-guclu-aday';
  else if (stability === 'kararsiz') outcome = 'ek-olay-gerekli';
  else outcome = 'aday-var';

  // --- Çıktı: adaylar, haritalar, olay eşleşmeleri
  const candidateTimes: Extract<RectOutput, { ok: true }>['candidateTimes'][number][] = [];
  const candidateCharts: Extract<RectOutput, { ok: true }>['candidateCharts'][number][] = [];
  const eventMatches: Extract<RectOutput, { ok: true }>['eventMatches'][number][] = [];
  const techniqueScores: Extract<RectOutput, { ok: true }>['techniqueScores'][number][] = [];
  /** Bir an için harita, olay eşleşmeleri, teknik puanları ve eşleşme sayıları (gerçek orb'lar). */
  const describe = (ms: number) => {
    const c = candidate(ms, ctx);
    const matched = { uyumlu: 0, zayif: 0, eslesmeyen: 0 };
    const techSum: Record<string, number> = {};
    const evOut: Array<Omit<EventMatchOut, 'rank'>> = [];
    let wSumEv = 0;
    for (const ev of events) {
      const { scores, contacts } = evaluate(c, ev, ctx, true);
      const contrib = contribution(scores, techW);
      const status = contrib >= cfg.status.uyumlu ? 'uyumlu' : contrib >= cfg.status.zayif ? 'zayif' : 'eslesmeyen';
      const isHold = holdoutGroups.has(ev.group);
      if (!isHold) {
        matched[status]++;
        wSumEv += ev.weight;
        TECHNIQUES.forEach((t, k) => (techSum[t] = (techSum[t] ?? 0) + ev.weight * scores[k]!));
      }
      evOut.push({
        eventId: ev.id, holdout: isHold, status, eventWeight: round(ev.weight, 3), contribution: round(contrib, 4),
        techniques: Object.fromEntries(active.map((t) => [t, round(scores[TECHNIQUES.indexOf(t)]!, 4)])),
        contacts: contacts.map((x) => ({ ...x, orb: x.orb === null ? null : round(x.orb, 4), raw: round(x.raw, 4), weighted: round(x.weighted, 4) })),
      });
    }
    const tsOut: Array<Omit<TechScoreOut, 'rank'>> = [];
    for (const t of TECHNIQUES) {
      tsOut.push({ technique: t, applied: techW[t] !== undefined, weight: round(techW[t] ?? 0, 4), score: techW[t] !== undefined && wSumEv > 0 ? round((100 * techSum[t]!) / wSumEv, 2) : 0 });
    }
    const houseOfLon = (lon: number) => {
      for (let h = 0; h < 12; h++) {
        const a = c.cusps[h]!;
        const z = c.cusps[(h + 1) % 12]!;
        if (norm(lon - a) < norm(z - a)) return h + 1;
      }
      return 12;
    };
    const chart: ChartOut = {
      ascendant: place(c.asc), descendant: place(norm(c.asc + 180)), midheaven: place(c.mc), imumCoeli: place(norm(c.mc + 180)),
      houseSystem: c.houseSystem,
      cusps: c.cusps.map((x, h) => ({ house: h + 1, ...place(x) })),
      planets: PLANET_KEYS.map((p, k) => ({ key: p, ...place(c.planets[k]!), house: houseOfLon(c.planets[k]!) })),
    };
    return { matched, chart, events: evOut, techniqueScores: tsOut };
  };
  refined.forEach((r, i) => {
    const rank = i + 1;
    const d = describe(r.ms);
    candidateTimes.push({
      rank, ...stamp(r.ms, tz), fit: round(r.fit * 100, 2), significance: round(significanceOf(r.coarseFit), 1),
      interval: { fromLocal: localIso(r.interval.from, tz), toLocal: localIso(r.interval.to, tz), openEnded: r.interval.openEnded },
      clusterIndex: r.ci, matched: d.matched,
    });
    candidateCharts.push({ rank, ...d.chart });
    for (const m of d.events) eventMatches.push({ rank, ...m });
    for (const t of d.techniqueScores) techniqueScores.push({ rank, ...t });
  });

  // Kayıtlı ya da yaklaşık saatin kendisi (§14 A, §30.5). İki kez yaşanan saatte ilk yaşanan alınır (dstNote yazar).
  let recordedChart: OkOut['recordedChart'] = null;
  if (tk.kind === 'kayitli' || tk.kind === 'yaklasik') {
    const ms = zoned(b.date, tk.time, tz, 'start');
    const fit = fitAtMs(ms).fit;
    ctx.pad = coarsePad;
    const coarseFit = fitAtMs(ms).fit;
    ctx.pad = 0;
    const d = describe(ms);
    const better = refined.filter((r) => r.fit > fit).length;
    recordedChart = {
      ...stamp(ms, tz), fit: round(fit * 100, 2), significance: round(significanceOf(coarseFit), 1),
      coarsePercentile: round((100 * curve.filter((x) => x < coarseFit).length) / T, 1),
      rankAmongCandidates: better < refined.length ? better + 1 : null,
      matched: d.matched, chart: d.chart, eventMatches: d.events, techniqueScores: d.techniqueScores,
    };
  }

  const limitations = [
    'Sonuçlar kesin doğum saati değildir; girilen olaylarla en çok örtüşen aday saatlerdir. Doğum belgesi her zaman önceliklidir.',
    'Uyum puanı (0–100) saatin doğru olma olasılığı değildir; örneğin 94,7 puan, %94,7 olasılık anlamına gelmez.',
    `Anlamlılık, olay tarihleri rastgele seçilmiş ${P} karşılaştırma kümesine göre hesaplanır; olasılık ya da kanıt değildir.`,
    'Olay–gösterge eşleştirmeleri geleneksel yorum hipotezleridir, neden-sonuç ilişkisi değildir.',
    `Saniye düzeyindeki değerler hesap adımıdır (ince tarama ${cfg.scan.finestSeconds} sn); doğruluk garantisi değildir. ±1 dakikalık doğruluk garanti edilmez.`,
    'Yaklaşık tarihli olaylar düşük katsayıyla hesaba girer; tarih belirsizliği aralığı ayrıca taranmaz.',
    'Olaylar, olayın yerel öğle saatinde alınır; yalnız yavaş teknikler kullanıldığından gün içi saat sonuca anlamlı katkı vermez.',
    'Bağımsız doğrulama gerçek doğum saatini kanıtlamaz.',
    `Genel tarama eğrisi (grafik) yalnız aday bölgeleri bulmak içindir ve orb'lara ${round(coarsePad, 2)}° pay eklenerek hesaplanır; adayların uyum puanları gerçek orb'larla hesaplanır. Anlamlılık ve kararlılık genel tarama ızgarasında ölçülür.`,
    ...notApplied.map((n) => `${n.technique}: ${n.reason}`),
    ...ctx.warnings,
  ];
  if (crossesMidnight) limitations.push('Tarama aralığı gece yarısını aşıyor: gece yarısından sonraki adaylarda takvim günü bir sonraki gündür; doğum tarihinin ayrıca doğrulanması gerekir.');

  return {
    ok: true,
    schemaVersion: RECT_OUTPUT_SCHEMA,
    algorithmVersion: RECT_ALGORITHM_VERSION,
    configVersion: cfg.version,
    ephemerisVersion: ephemerisVersion(),
    tzdbVersion: process.versions.tz ?? 'bilinmiyor',
    calculationSettings: { ...input.settings, seed, zodiac: 'tropical' },
    searchInterval: { fromUtc: new Date(fromMs).toISOString(), toUtc: new Date(toMs).toISOString(), fromLocal: localIso(fromMs, tz), toLocal: localIso(toMs, tz), crossesMidnight, knowledge: tk.kind },
    techniqueWeights: { configured, applied: Object.fromEntries(Object.entries(techW).map(([k, x]) => [k, round(x!, 4)])), notApplied },
    aspectSettings: { aspects, orbs: cfg.orbs, coarsePadDegrees: round(coarsePad, 3) },
    scanResults: {
      stages: [
        { name: 'genel', stepSeconds: coarseStep / 1000, count: T },
        { name: 'hassas', stepSeconds: cfg.scan.fineSeconds, count: fineEvaluated },
        { name: 'ince', stepSeconds: cfg.scan.finestSeconds, count: finestEvaluated },
      ],
      curve: grid.map((ms, ti) => ({ utc: new Date(ms).toISOString(), local: localIso(ms, tz), fit: round(curve[ti]! * 100, 2) })),
      clusters,
    },
    candidateTimes,
    candidateCharts,
    eventMatches,
    techniqueScores,
    recordedChart,
    validationResults: {
      usedEvents: train.length,
      holdoutEvents: hold.length,
      holdout,
      leaveOneOut: loo,
      stability,
      techniqueAgreement: { agreeing: perTechnique.filter((x) => x.agrees).length, total: perTechnique.length, perTechnique },
      gapToSecond,
      permutations: P,
      outcome,
      note: 'Bağımsız doğrulama gerçek doğum saatini kanıtlamaz; yalnız sonucun olay seçimine ve tekniklere karşı ne kadar kararlı olduğunu gösterir.',
    },
    limitations,
    calculationErrors: ctx.errors,
  };
}

function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
