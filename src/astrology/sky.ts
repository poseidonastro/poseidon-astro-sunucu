import { bodyPosition, ephemerisVersion, type Body } from '../ephemeris/swiss.ts';
import { MAJOR_ASPECTS, type AspectType } from './aspects.ts';
import { SIGNS, zodiacOf, type Sign } from './zodiac.ts';

/**
 * Günlük gökyüzü (Keşfet → Günlük Astroloji). Kişisel veri kullanmaz; yalnızca tarih ve saat dilimi.
 * Gün sınırları verilen saat dilimindeki yerel gece yarısıdır (varsayılan Europe/Istanbul).
 * Olaylar: Ay'ın ana evreleri, burç değişimleri (Ay dahil), duruşlar (geri/düz harekete geçiş),
 * gezegenler arası tam ana açılar (Ay hariç: Ay her gün çok sayıda açı yapar).
 */

export const SKY_PLANETS: readonly Body[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
/** Duruş yapabilen cisimler (Güneş ve Ay geri hareket yapmaz). */
const STATIONING: readonly Body[] = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const ASPECTING: readonly Body[] = ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

export const SKY_MIN_YEAR = 1900;
export const SKY_MAX_YEAR = 2100;

export type MoonPhaseName =
  | 'new' | 'waxingCrescent' | 'firstQuarter' | 'waxingGibbous'
  | 'full' | 'waningGibbous' | 'lastQuarter' | 'waningCrescent';

const PHASE_BINS: readonly MoonPhaseName[] = ['new', 'waxingCrescent', 'firstQuarter', 'waxingGibbous', 'full', 'waningGibbous', 'lastQuarter', 'waningCrescent'];
const MAIN_PHASES = [
  { angle: 0, phase: 'new' },
  { angle: 90, phase: 'firstQuarter' },
  { angle: 180, phase: 'full' },
  { angle: 270, phase: 'lastQuarter' },
] as const;

export type SkyEvent =
  | { readonly at: string; readonly kind: 'moonPhase'; readonly phase: 'new' | 'firstQuarter' | 'full' | 'lastQuarter' }
  | { readonly at: string; readonly kind: 'ingress'; readonly body: Body; readonly sign: Sign; readonly retrograde: boolean }
  | { readonly at: string; readonly kind: 'station'; readonly body: Body; readonly direction: 'retrograde' | 'direct' }
  | { readonly at: string; readonly kind: 'aspect'; readonly a: Body; readonly b: Body; readonly type: AspectType };

export type DailySky = {
  readonly date: string;
  readonly timeZone: string;
  /** Konumların hesaplandığı an: yerel öğle 12:00. */
  readonly noonUtc: string;
  readonly dayStartUtc: string;
  readonly dayEndUtc: string;
  readonly moon: {
    readonly sign: Sign;
    readonly degreeInSign: number;
    readonly phase: MoonPhaseName;
    /** Ay–Güneş uzanımı, derece [0, 360). */
    readonly elongation: number;
    /** Aydınlanan oran (yaklaşık, uzanımdan), [0, 1]. */
    readonly illumination: number;
  };
  readonly bodies: ReadonlyArray<{ readonly key: Body; readonly sign: Sign; readonly degreeInSign: number; readonly retrograde: boolean }>;
  readonly events: readonly SkyEvent[];
  readonly engine: { readonly swissEphemeris: string; readonly zodiac: 'tropical' };
};

const HOUR = 3_600_000;
const norm = (x: number) => ((x % 360) + 360) % 360;
/** (a − b − açı), (−180, 180] aralığında; tam açıda 0'dan geçer. */
const signed = (a: number, b: number, angle: number) => ((((a - b - angle) % 360) + 540) % 360) - 180;

/** f'nin işaret değiştirdiği anı ikiye bölerek 1 saniyeye daraltır (denetim G1: modüller aynı olayı aynı saniyede gösterir). */
function bisect(f: (ms: number) => number, lo: number, hi: number, fLo: number): number {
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

/** Saatlik örneklerde sıfırdan geçişler (±180 sarması hariç). */
function zeroCrossings(f: (ms: number) => number, start: number, end: number): number[] {
  const out: number[] = [];
  let t0 = start;
  let f0 = f(t0);
  while (t0 < end) {
    const t1 = Math.min(t0 + HOUR, end);
    const f1 = f(t1);
    if (f0 !== 0 && Math.sign(f0) !== Math.sign(f1) && Math.abs(f0 - f1) < 90) out.push(bisect(f, t0, t1, f0));
    t0 = t1;
    f0 = f1;
  }
  return out;
}

export function moonPhaseName(elongation: number): MoonPhaseName {
  return PHASE_BINS[Math.floor(norm(elongation + 22.5) / 45) % 8]!;
}

/** Yerel takvim gününün UTC sınırları (yaz saati geçişleri dahil: gün 23 veya 25 saat olabilir). */
export function localDayBounds(date: string, timeZone: string): { start: number; end: number; noon: number } {
  const day = Temporal.PlainDate.from(date, { overflow: 'reject' });
  const start = day.toZonedDateTime({ timeZone }).epochMilliseconds;
  const end = day.add({ days: 1 }).toZonedDateTime({ timeZone }).epochMilliseconds;
  const noon = day.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from('12:00') }).epochMilliseconds;
  return { start, end, noon };
}

export function dailySky(date: string, timeZone: string): DailySky {
  const { start, end, noon } = localDayBounds(date, timeZone);
  const lon = (body: Body, ms: number) => bodyPosition(new Date(ms), body).longitude;
  const events: SkyEvent[] = [];

  // Ay evreleri: Ay − Güneş uzanımı 0/90/180/270
  for (const p of MAIN_PHASES) {
    for (const t of zeroCrossings((ms) => signed(lon('moon', ms), lon('sun', ms), p.angle), start, end)) {
      events.push({ at: new Date(t).toISOString(), kind: 'moonPhase', phase: p.phase });
    }
  }

  // Burç değişimleri: en yakın burç sınırına göre işaretli fark
  for (const body of SKY_PLANETS) {
    const startIdx = Math.floor(lon(body, start) / 30);
    // Gün içinde en fazla bir sınır geçilir (Ay ~2,5 günde bir burç); başlangıç burcunun iki sınırını da izle.
    for (const boundary of [startIdx * 30, (startIdx + 1) * 30]) {
      for (const t of zeroCrossings((ms) => signed(lon(body, ms), boundary, 0), start, end)) {
        // Girilen burç: geçişten 2 dakika sonraki konum (geri harekette önceki burca dönülür)
        const after = bodyPosition(new Date(t + 120_000), body);
        events.push({ at: new Date(t).toISOString(), kind: 'ingress', body, sign: SIGNS[Math.floor(norm(after.longitude) / 30)]!, retrograde: after.retrograde });
      }
    }
  }

  // Duruşlar: boylamdaki günlük hız işaret değiştirir
  for (const body of STATIONING) {
    const speed = (ms: number) => bodyPosition(new Date(ms), body).speed;
    for (const t of zeroCrossings(speed, start, end)) {
      events.push({ at: new Date(t).toISOString(), kind: 'station', body, direction: speed(t + HOUR) < 0 ? 'retrograde' : 'direct' });
    }
  }

  // Gezegenler arası tam ana açılar
  const aspects = Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number }]>;
  for (let i = 0; i < ASPECTING.length; i++) {
    for (let j = i + 1; j < ASPECTING.length; j++) {
      const a = ASPECTING[i]!;
      const b = ASPECTING[j]!;
      for (const [type, def] of aspects) {
        const angles = def.angle === 0 || def.angle === 180 ? [def.angle] : [def.angle, -def.angle];
        for (const angle of angles) {
          for (const t of zeroCrossings((ms) => signed(lon(a, ms), lon(b, ms), angle), start, end)) {
            events.push({ at: new Date(t).toISOString(), kind: 'aspect', a, b, type });
          }
        }
      }
    }
  }

  events.sort((x, y) => x.at.localeCompare(y.at));

  const noonDate = new Date(noon);
  const bodies = SKY_PLANETS.map((key) => {
    const p = bodyPosition(noonDate, key);
    return { key, ...zodiacOf(p.longitude), retrograde: p.retrograde };
  });
  const moonLon = lon('moon', noon);
  const elongation = norm(moonLon - lon('sun', noon));

  return {
    date,
    timeZone,
    noonUtc: noonDate.toISOString(),
    dayStartUtc: new Date(start).toISOString(),
    dayEndUtc: new Date(end).toISOString(),
    moon: { ...zodiacOf(moonLon), phase: moonPhaseName(elongation), elongation, illumination: (1 - Math.cos((elongation * Math.PI) / 180)) / 2 },
    bodies,
    events,
    engine: { swissEphemeris: ephemerisVersion(), zodiac: 'tropical' },
  };
}
