import { bodyPosition, ephemerisVersion, type Body } from '../ephemeris/swiss.ts';
import { MAJOR_ASPECTS } from './aspects.ts';
import { localDayBounds, moonPhaseName, type MoonPhaseName } from './sky.ts';
import { SIGNS, zodiacOf, type Sign } from './zodiac.ts';

/**
 * Ay takvimi (Keşfet → Ay Takvimi). Kişisel veri kullanmaz; yalnızca yıl, ay ve saat dilimi.
 * - Her gün için yerel öğlende Ay'ın burcu, evresi ve aydınlanma oranı.
 * - Ay'ın ana evreleri ve burç geçişleri (tam anlarıyla).
 * - Boşta Ay (void of course): Ay'ın bir burçtaki son tam ana açısından (Güneş–Plüton, modern yöntem)
 *   bir sonraki burca girişine kadar geçen süre. Hiç açı yoksa bütün burç süresi boştadır.
 * - Retro dönemleri: Merkür–Plüton; ay içinde kalan kısmı, ay dışına taşan uçlar işaretlenir.
 */

export const MOON_CAL_MIN_YEAR = 1900;
export const MOON_CAL_MAX_YEAR = 2100;

const ASPECT_TARGETS: readonly Body[] = ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const RETRO_BODIES = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
type RetroBody = (typeof RETRO_BODIES)[number];
/** Ana açılar ve yönlü açı değerleri (kavuşum ve karşıt tek, diğerleri iki yönlü). */
// Ana açı listesi tek kaynaktan (aspects.ts, K16): modüller arası tutarlılık.
const MOON_ASPECT_ANGLES: readonly number[] = [...new Set(Object.values(MAJOR_ASPECTS).flatMap(({ angle }) => (angle === 0 || angle === 180 ? [angle] : [angle, -angle])))];
const PHASES = [
  { angle: 0, phase: 'new' },
  { angle: 90, phase: 'firstQuarter' },
  { angle: 180, phase: 'full' },
  { angle: 270, phase: 'lastQuarter' },
] as const;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const norm = (x: number) => ((x % 360) + 360) % 360;
/** (a − b − açı), (−180, 180] aralığında; tam açıda 0'dan geçer. */
const signed = (a: number, b: number, angle: number) => ((((a - b - angle) % 360) + 540) % 360) - 180;

export type MoonCalendarEvent =
  | { readonly at: string; readonly kind: 'phase'; readonly phase: 'new' | 'firstQuarter' | 'full' | 'lastQuarter' }
  | { readonly at: string; readonly kind: 'ingress'; readonly sign: Sign }
  | { readonly at: string; readonly kind: 'vocStart' }
  | { readonly at: string; readonly kind: 'vocEnd' };

export type MoonCalendarDay = {
  readonly date: string;
  readonly moon: { readonly sign: Sign; readonly degreeInSign: number; readonly phase: MoonPhaseName; readonly illumination: number };
  readonly events: readonly MoonCalendarEvent[];
};

export type RetroPeriod = {
  readonly body: RetroBody;
  /** Retronun başladığı an; ay başından önce başladıysa null. */
  readonly start: string | null;
  /** Retronun bittiği an; ay sonundan sonra bitiyorsa null. */
  readonly end: string | null;
};

export type MoonCalendar = {
  readonly year: number;
  readonly month: number;
  readonly timeZone: string;
  readonly days: readonly MoonCalendarDay[];
  readonly voidOfCourse: ReadonlyArray<{ readonly start: string; readonly end: string; readonly lastAspect: { readonly body: Body; readonly angle: number } | null }>;
  readonly retrogrades: readonly RetroPeriod[];
  readonly engine: { readonly swissEphemeris: string; readonly zodiac: 'tropical'; readonly voidOfCourse: 'modern' };
};

/** Saatlik örneklenmiş boylamlar: hesap ayında aynı konumu defalarca istememek için. */
class Samples {
  private readonly cache = new Map<Body, Float64Array>();
  readonly start: number;
  readonly count: number;
  constructor(start: number, count: number) {
    this.start = start;
    this.count = count;
  }
  lon(body: Body): Float64Array {
    let arr = this.cache.get(body);
    if (!arr) {
      arr = new Float64Array(this.count);
      for (let i = 0; i < this.count; i++) arr[i] = bodyPosition(new Date(this.start + i * HOUR), body).longitude;
      this.cache.set(body, arr);
    }
    return arr;
  }
  at(i: number): number {
    return this.start + i * HOUR;
  }
}

/** f'nin işaret değiştirdiği anı ikiye bölerek 1 saniyeye daraltır (denetim G1: Günlük Astroloji ile aynı çözünürlük). */
function bisect(f: (ms: number) => number, lo: number, hi: number): number {
  let fLo = f(lo);
  while (hi - lo > 1_000) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(fLo)) {
      lo = mid;
      fLo = fm;
    } else hi = mid;
  }
  return (lo + hi) / 2;
}

const lonAt = (body: Body, ms: number) => bodyPosition(new Date(ms), body).longitude;

/** Ay ile bir cisim arasında belirli açının tam olduğu anlar (örneklerden işaret değişimi + ikiye bölme). */
function moonAspectTimes(s: Samples, body: Body, angle: number): number[] {
  const m = s.lon('moon');
  const b = s.lon(body);
  const out: number[] = [];
  let f0 = signed(m[0]!, b[0]!, angle);
  for (let i = 1; i < s.count; i++) {
    const f1 = signed(m[i]!, b[i]!, angle);
    if (f0 !== 0 && Math.sign(f0) !== Math.sign(f1) && Math.abs(f0 - f1) < 90) {
      out.push(bisect((ms) => signed(lonAt('moon', ms), lonAt(body, ms), angle), s.at(i - 1), s.at(i)));
    }
    f0 = f1;
  }
  return out;
}

function moonIngresses(s: Samples): Array<{ at: number; sign: Sign }> {
  const m = s.lon('moon');
  const out: Array<{ at: number; sign: Sign }> = [];
  for (let i = 1; i < s.count; i++) {
    const a = Math.floor(m[i - 1]! / 30);
    const b = Math.floor(m[i]! / 30);
    if (a !== b) {
      const boundary = b * 30;
      const t = bisect((ms) => signed(lonAt('moon', ms), boundary, 0), s.at(i - 1), s.at(i));
      out.push({ at: t, sign: SIGNS[b % 12]! });
    }
  }
  return out;
}

function localDate(ms: number, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(Math.round(ms)).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

export function moonCalendar(year: number, month: number, timeZone: string): MoonCalendar {
  const first = Temporal.PlainDate.from({ year, month, day: 1 }, { overflow: 'reject' });
  const daysInMonth = first.daysInMonth;
  const monthStart = localDayBounds(first.toString(), timeZone).start;
  const monthEnd = localDayBounds(first.add({ days: daysInMonth - 1 }).toString(), timeZone).end;

  // Boşta Ay için ayın ilk burcunun başını da bilmek gerekir (Ay bir burçta en fazla ~2,7 gün kalır).
  const sStart = monthStart - 4 * DAY;
  const samples = new Samples(sStart, Math.ceil((monthEnd + 4 * DAY - sStart) / HOUR) + 1);

  const ingresses = moonIngresses(samples);

  const aspects: Array<{ at: number; body: Body; angle: number }> = [];
  for (const body of ASPECT_TARGETS) {
    for (const angle of MOON_ASPECT_ANGLES) {
      for (const at of moonAspectTimes(samples, body, angle)) aspects.push({ at, body, angle: Math.abs(angle) });
    }
  }
  aspects.sort((a, b) => a.at - b.at);

  const voidOfCourse: Array<{ start: string; end: string; lastAspect: { body: Body; angle: number } | null }> = [];
  const events: MoonCalendarEvent[] = [];
  for (let i = 1; i < ingresses.length; i++) {
    const prev = ingresses[i - 1]!.at;
    const ing = ingresses[i]!;
    const inSign = aspects.filter((a) => a.at > prev && a.at < ing.at);
    const last = inSign.at(-1) ?? null;
    const vStart = last ? last.at : prev;
    if (ing.at > monthStart && vStart < monthEnd) {
      voidOfCourse.push({
        start: new Date(Math.round(vStart)).toISOString(),
        end: new Date(Math.round(ing.at)).toISOString(),
        lastAspect: last ? { body: last.body, angle: last.angle } : null,
      });
      if (vStart >= monthStart) events.push({ at: new Date(Math.round(vStart)).toISOString(), kind: 'vocStart' });
      if (ing.at < monthEnd) events.push({ at: new Date(Math.round(ing.at)).toISOString(), kind: 'vocEnd' });
    }
  }
  for (const ing of ingresses) {
    if (ing.at >= monthStart && ing.at < monthEnd) events.push({ at: new Date(Math.round(ing.at)).toISOString(), kind: 'ingress', sign: ing.sign });
  }

  // Ana evreler: Ay − Güneş uzanımı
  const m = samples.lon('moon');
  const sun = samples.lon('sun');
  for (const p of PHASES) {
    let f0 = signed(m[0]!, sun[0]!, p.angle);
    for (let i = 1; i < samples.count; i++) {
      const f1 = signed(m[i]!, sun[i]!, p.angle);
      if (f0 !== 0 && Math.sign(f0) !== Math.sign(f1) && Math.abs(f0 - f1) < 90) {
        const t = bisect((ms) => signed(lonAt('moon', ms), lonAt('sun', ms), p.angle), samples.at(i - 1), samples.at(i));
        if (t >= monthStart && t < monthEnd) events.push({ at: new Date(Math.round(t)).toISOString(), kind: 'phase', phase: p.phase });
      }
      f0 = f1;
    }
  }
  events.sort((a, b) => a.at.localeCompare(b.at));

  const byDate = new Map<string, MoonCalendarEvent[]>();
  for (const e of events) {
    const d = localDate(Date.parse(e.at), timeZone);
    byDate.set(d, [...(byDate.get(d) ?? []), e]);
  }

  const days: MoonCalendarDay[] = [];
  for (let d = 0; d < daysInMonth; d++) {
    const date = first.add({ days: d }).toString();
    const noon = localDayBounds(date, timeZone).noon;
    const moonLon = lonAt('moon', noon);
    const elongation = norm(moonLon - lonAt('sun', noon));
    days.push({
      date,
      moon: { ...zodiacOf(moonLon), phase: moonPhaseName(elongation), illumination: (1 - Math.cos((elongation * Math.PI) / 180)) / 2 },
      events: byDate.get(date) ?? [],
    });
  }

  return {
    year,
    month,
    timeZone,
    days,
    voidOfCourse,
    retrogrades: retrogradePeriods(monthStart, monthEnd),
    engine: { swissEphemeris: ephemerisVersion(), zodiac: 'tropical', voidOfCourse: 'modern' },
  };
}

/** Ay içindeki retro dönemleri: 6 saatlik örneklerle duruş anları bulunur. */
function retrogradePeriods(start: number, end: number): RetroPeriod[] {
  const out: RetroPeriod[] = [];
  const step = 6 * HOUR;
  for (const body of RETRO_BODIES) {
    const speed = (ms: number) => bodyPosition(new Date(ms), body).speed;
    let open: number | null = speed(start) < 0 ? -1 : null; // -1: ay başından önce başladı
    let t0 = start;
    let v0 = speed(t0);
    while (t0 < end) {
      const t1 = Math.min(t0 + step, end);
      const v1 = speed(t1);
      if (Math.sign(v0) !== Math.sign(v1) && v0 !== 0) {
        const t = bisect(speed, t0, t1);
        if (v1 < 0) open = t;
        else {
          out.push({ body, start: open === -1 || open === null ? null : new Date(Math.round(open)).toISOString(), end: new Date(Math.round(t)).toISOString() });
          open = null;
        }
      }
      t0 = t1;
      v0 = v1;
    }
    if (open !== null) out.push({ body, start: open === -1 ? null : new Date(Math.round(open)).toISOString(), end: null });
  }
  return out;
}
