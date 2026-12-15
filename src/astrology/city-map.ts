import { bodyEquatorial, greenwichSiderealDegrees, type Body } from '../ephemeris/swiss.ts';

/**
 * Şehir haritası (K-456; astrokartografi): doğum anında her gezegenin yeryüzünde tam tepede (MC), tam altta (IC), doğarken (ASC)
 * ve batarken (DSC) olduğu çizgiler. Sağ açıklık ve deklinasyondan (gerçek gökyüzü konumu) hesaplanır; merkez etki genişliği 800 km.
 * MC boylamı = RA − GAST; doğuş/batış boylamı = RA ∓ acos(−tan φ · tan δ) − GAST.
 */
export const CITY_MAP_VERSION = 'sehir-haritasi-1';
export const CITY_MAP_KM = 800;
export const CITY_PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const satisfies readonly Body[];
export type CityPlanet = (typeof CITY_PLANETS)[number];
export type Kose = 'asc' | 'dsc' | 'mc' | 'ic';
/** Astrokartografi (K-AK): sürüm ve ücretsiz gezegenler. */
export const ASTROCARTO_VERSION = 'astrokartografi-1';
export const ASTROCARTO_FREE: readonly CityPlanet[] = ['sun', 'moon', 'venus', 'jupiter'];
type Yer = { readonly latitude: number; readonly longitude: number };

const RAD = Math.PI / 180, R_KM = 6371;
const wrap180 = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;

export type LineBase = { readonly gezegen: CityPlanet; readonly dec: number; readonly mc: number };
export function lineBases(utc: Date): LineBase[] {
  const gast = greenwichSiderealDegrees(utc);
  return CITY_PLANETS.map((gezegen) => { const { ra, dec } = bodyEquatorial(utc, gezegen); return { gezegen, dec, mc: wrap180(ra - gast) }; });
}

/** Çizginin verilen enlemdeki boylamı; gezegen o enlemde doğmuyor ya da batmıyorsa null. */
export function lineLongitude(b: LineBase, kose: Kose, latitude: number): number | null {
  if (kose === 'mc') return b.mc;
  if (kose === 'ic') return wrap180(b.mc + 180);
  const c = -Math.tan(latitude * RAD) * Math.tan(b.dec * RAD);
  if (Math.abs(c) > 1) return null;
  const h = Math.acos(c) / RAD;
  return wrap180(kose === 'asc' ? b.mc - h : b.mc + h);
}

export function distanceKm(a: Yer, b: Yer): number {
  const s = Math.sin(((b.latitude - a.latitude) * RAD) / 2) ** 2 + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin(((b.longitude - a.longitude) * RAD) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Yerin çizgiye en kısa uzaklığı (km). Enlemde ±10° taranır; daha uzaktaki çizgi zaten eşik dışıdır (Infinity dönebilir). */
export function lineDistanceKm(b: LineBase, kose: Kose, yer: Yer): number {
  let min = Infinity;
  for (let d = -10; d <= 10; d += 0.1) {
    const latitude = yer.latitude + d;
    if (Math.abs(latitude) > 89) continue;
    const longitude = lineLongitude(b, kose, latitude);
    if (longitude !== null) min = Math.min(min, distanceKm(yer, { latitude, longitude }));
  }
  return min;
}

export type CityHit = { readonly gezegen: CityPlanet; readonly kose: Kose; readonly km: number };
const KOSELER: readonly Kose[] = ['asc', 'dsc', 'mc', 'ic'];
/** Şehrin 800 km içindeki çizgiler, yakından uzağa; bir gezegen bir kez (en yakın köşesiyle). Uzaklık 10 km'ye yuvarlanır. */
export function cityHits(bases: readonly LineBase[], yer: Yer): CityHit[] {
  return bases.flatMap((b) => {
    const best = KOSELER.map((kose) => ({ gezegen: b.gezegen, kose, km: lineDistanceKm(b, kose, yer) })).sort((x, y) => x.km - y.km)[0]!;
    return best.km <= CITY_MAP_KM ? [best] : [];
  }).sort((x, y) => x.km - y.km).map((x) => ({ ...x, km: Math.round(x.km / 10) * 10 }));
}

/** Harita çizimi: MC/IC tek boylam, ASC/DSC enlem boyunca noktalar [boylam, enlem]. */
export function mapLines(bases: readonly LineBase[]) {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return bases.map((b) => ({
    gezegen: b.gezegen, mc: r1(b.mc), ic: r1(wrap180(b.mc + 180)),
    ...(Object.fromEntries((['asc', 'dsc'] as const).map((k) => [k, Array.from({ length: 67 }, (_, i) => -57 + i * 2).flatMap((lat) => { const l = lineLongitude(b, k, lat); return l === null ? [] : [[r1(l), lat]]; })])) as { asc: number[][]; dsc: number[][] }),
  }));
}
