import { L } from '../i18n/locale.ts';
import type { HouseSystem } from '../ephemeris/swiss.ts';
import { midpoint } from './composite.ts';
import { chartAt, type ChartAt, type NatalChart, type NodeType } from './natal.ts';

/**
 * Davison ilişki haritası (K-456): iki doğum anının tam ortası (UTC) ve iki doğum yerinin ortası için kurulan harita.
 * Kompozitten farkı: gerçek bir gökyüzü anıdır. Enlem ortalaması ve kısa yay boylam ortası kullanılır (Davison yöntemi).
 * Saat ya da yer eksikse ev, Yükselen ve Tepe Noktası hesaplanmaz; Ay yaklaşık olduğu için yorumlanmaz ve açıları çıkarılır.
 */
export const DAVISON_METHOD = 'davison-zaman-mekan-ortasi-1';
type Yer = { readonly latitude: number; readonly longitude: number } | null;
export type DavisonChart = ChartAt & { readonly timeKnown: boolean; readonly yontem: string; readonly utc: string };

/** Boylam −180…180; iki yer arasındaki kısa yayın ortası. */
export function placeMidpoint(a: NonNullable<Yer>, b: NonNullable<Yer>): NonNullable<Yer> {
  const l = midpoint(a.longitude + 360, b.longitude + 360);
  return { latitude: (a.latitude + b.latitude) / 2, longitude: l > 180 ? l - 360 : l };
}

export function computeDavison(a: NatalChart, b: NatalChart, yerA: Yer, yerB: Yer, options: { houseSystem?: HouseSystem; nodeType?: NodeType } = {}): DavisonChart {
  const timeKnown = a.timeKnown && b.timeKnown && !!yerA && !!yerB;
  const utc = new Date(Math.round((Date.parse(a.utc) + Date.parse(b.utc)) / 2));
  const chart = chartAt(utc, timeKnown ? placeMidpoint(yerA, yerB) : null, options);
  return {
    ...chart, timeKnown, yontem: DAVISON_METHOD, utc: utc.toISOString(),
    aspects: timeKnown ? chart.aspects : chart.aspects.filter((x) => x.a !== 'moon' && x.b !== 'moon'),
    warnings: timeKnown ? chart.warnings : [...chart.warnings, L('Kişilerden birinin doğum saati ya da yeri bilinmediği için Davison evleri, Yükselen ve Tepe Noktası hesaplanmadı; Ay konumu yaklaşıktır.', 'Because the birth time or birthplace of one of the two people is unknown, the Davison houses, Ascendant, and Midheaven were not calculated; the position of the Moon is approximate.')],
  };
}
