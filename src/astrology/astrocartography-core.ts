/**
 * Astrokartografi geometrisi (saf; başka dosyaya bağlı değildir, ön izleme de bu dosyadan üretilir).
 * Girdi: gezegenin deklinasyonu (dec) ve tepe noktasında olduğu boylam (mc = RA − GAST). Yer küre, ufuk geometrik, konum jeosantriktir.
 * MC/IC: yarım meridyen. ASC/DSC: gezegenin ufukta olduğu büyük çemberin doğuş ve batış yarısı.
 */
export type AngleType = 'asc' | 'dsc' | 'mc' | 'ic';
export const ANGLE_TYPES: readonly AngleType[] = ['asc', 'dsc', 'mc', 'ic'];
export type PlanetBase = { readonly gezegen: string; readonly dec: number; readonly mc: number };
export type AstroLine = { readonly id: string; readonly planetId: string; readonly angleType: AngleType; readonly dec: number; readonly mc: number };
type V3 = readonly [number, number, number];

const RAD = Math.PI / 180, R_KM = 6371;
export const wrap180 = (x: number): number => ((((x + 180) % 360) + 360) % 360) - 180;
export const unitVector = (lat: number, lon: number): V3 => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const arcKm = (a: V3, b: V3): number => R_KM * Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), dot(a, b));

export const lineId = (planetId: string, angleType: AngleType): string => `${planetId}:${angleType}`;
/** Her gezegen için dört ayrı hat; kimlik gezegen ve açı türünden oluşur. */
export const buildLines = (bases: readonly PlanetBase[]): AstroLine[] =>
  bases.flatMap((b) => ANGLE_TYPES.map((angleType) => ({ id: lineId(b.gezegen, angleType), planetId: b.gezegen, angleType, dec: b.dec, mc: b.mc })));

type Geo = Pick<AstroLine, 'angleType' | 'dec' | 'mc'>;
/** Hattın verilen enlemdeki boylamı (−180…180); gezegen o enlemde doğmuyor ya da batmıyorsa null. */
export function longitudeAt(l: Geo, latitude: number): number | null {
  if (l.angleType === 'mc') return wrap180(l.mc);
  if (l.angleType === 'ic') return wrap180(l.mc + 180);
  const c = -Math.tan(latitude * RAD) * Math.tan(l.dec * RAD);
  if (Math.abs(c) > 1) return null;
  const h = Math.acos(c) / RAD;
  return wrap180(l.angleType === 'asc' ? l.mc - h : l.mc + h);
}

/** ASC ve DSC'nin birleştiği iki nokta [enlem, boylam]: deklinasyonla aynı yarımkürede IC, karşı yarımkürede MC boylamında. */
export function horizonEnds(l: Geo): ReadonlyArray<readonly [number, number]> {
  const limit = 90 - Math.abs(l.dec), s = l.dec >= 0 ? 1 : -1;
  return [[s * limit, wrap180(l.mc + 180)], [-s * limit, wrap180(l.mc)]];
}

/** Yerin hatta en kısa uzaklığı (km), analitik. */
export function distanceToLineKm(l: Geo, latitude: number, longitude: number): number {
  if (l.angleType === 'mc' || l.angleType === 'ic') {
    const d = (longitude - (l.angleType === 'mc' ? l.mc : l.mc + 180)) * RAD;
    return Math.cos(d) >= 0 ? R_KM * Math.asin(Math.min(1, Math.cos(latitude * RAD) * Math.abs(Math.sin(d)))) : R_KM * (90 - Math.abs(latitude)) * RAD;
  }
  const p = unitVector(latitude, longitude), n = unitVector(l.dec, l.mc), k = dot(p, n);
  const side = Math.sin(Math.atan2(p[1] - k * n[1], p[0] - k * n[0]) - l.mc * RAD);
  if (l.angleType === 'asc' ? side <= 0 : side >= 0) return R_KM * Math.asin(Math.min(1, Math.abs(k)));
  return Math.min(...horizonEnds(l).map(([a, o]) => arcKm(p, unitVector(a, o))));
}

/** Çizim noktaları [boylam, enlem]; boylam kesintisizdir (180°'de sıçramaz, −180/180 dışına taşabilir), ASC/DSC uçları birleşim noktasındadır. */
export function linePoints(l: Geo): Array<[number, number]> {
  if (l.angleType === 'mc' || l.angleType === 'ic') { const o = wrap180(l.angleType === 'mc' ? l.mc : l.mc + 180); return [-85, -40, 0, 40, 85].map((a) => [o, a]); }
  const limit = 90 - Math.abs(l.dec), sign = l.angleType === 'asc' ? -1 : 1, out: Array<[number, number]> = [];
  for (let t = -90; t <= 90; t += 1) {
    const lat = limit * Math.sin(t * RAD);
    const c = Math.max(-1, Math.min(1, -Math.tan(lat * RAD) * Math.tan(l.dec * RAD)));
    if (Math.abs(lat) <= 85.05) out.push([l.mc + (sign * Math.acos(c)) / RAD, lat]);
  }
  return out;
}
