import { bodyPosition } from '../ephemeris/swiss.ts';
import type { NatalChart } from './natal.ts';
import { zodiacOf, type Sign } from './zodiac.ts';

/**
 * Doğum saati bilinmeyen haritada Ay'ın gün içi aralığı (denetim 29.11.2026, bulgu 17). Harita yerel 12:00'ye kurulur
 * (natal.ts); Ay'ın olası konumları yerel 00:00 ile 23:59 arasıdır = öğle −12 saat … +11 saat 59 dakika (yaz saati geçiş
 * günlerinde ±1 saat fark kabul edilir). Ay her zaman ileri hareket eder; aralık `bas`'tan `son`'a saat yönünün tersinedir.
 */
export type MoonDayRange = {
  /** Yerel 00:00 ve 23:59'daki ekliptik boylam (derece). */
  readonly bas: number;
  readonly son: number;
  /** Gün içinde kat edilen yay (derece). */
  readonly derece: number;
  /** Aralığın değdiği burçlar (sırayla; en çok iki). */
  readonly burclar: readonly Sign[];
  readonly burcDegisiyor: boolean;
};

const HOUR = 3_600_000;

export function moonDayRange(chart: Pick<NatalChart, 'timeKnown' | 'utc'>): MoonDayRange | null {
  // Yalnız açıkça saatsiz harita (timeKnown === false); eksik alanlı test/ara nesnelerde aralık kurulmaz.
  if (chart.timeKnown !== false) return null;
  const noon = Date.parse(chart.utc);
  if (!Number.isFinite(noon)) return null;
  const bas = bodyPosition(new Date(noon - 12 * HOUR), 'moon').longitude;
  const son = bodyPosition(new Date(noon + 12 * HOUR - 60_000), 'moon').longitude;
  const derece = (((son - bas) % 360) + 360) % 360;
  const burclar = [...new Set([zodiacOf(bas).sign, zodiacOf(son).sign])];
  return { bas, son, derece, burclar, burcDegisiyor: burclar.length > 1 };
}

/** Saat bilinmiyorsa Güneş ve Ay'ın gün içinde burç değiştirip değiştirmediği (saat biliniyorsa null). */
export function dayIngress(chart: Pick<NatalChart, 'timeKnown' | 'utc'>): { readonly sun: boolean; readonly moon: boolean } | null {
  const r = moonDayRange(chart);
  if (!r) return null;
  const noon = Date.parse(chart.utc), sun = (ms: number) => zodiacOf(bodyPosition(new Date(ms), 'sun').longitude).sign;
  return { sun: sun(noon - 12 * HOUR) !== sun(noon + 12 * HOUR - 60_000), moon: r.burcDegisiyor };
}

/** Aralık boyunca eşit aralıklı `n + 1` boylam (uçlar dahil). */
export function moonSamples(r: MoonDayRange, n = 24): number[] {
  return Array.from({ length: n + 1 }, (_, i) => (r.bas + (r.derece * i) / n) % 360);
}

/** Ay'ı verilen boylama taşınmış harita gövdeleri (yalnız Ay değişir; burç ve burç içi derece yeniden). */
export function withMoonAt<T extends { readonly key: string; readonly longitude: number }>(bodies: readonly T[], lon: number): T[] {
  return bodies.map((b) => (b.key === 'moon' ? { ...b, longitude: lon, ...zodiacOf(lon) } : b));
}
