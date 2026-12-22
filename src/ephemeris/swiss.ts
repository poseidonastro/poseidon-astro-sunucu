import { fileURLToPath } from 'node:url';

import sweph from 'sweph';

import { L } from '../i18n/locale.ts';

/**
 * Swiss Ephemeris (sweph 2.10.3-8, SE 2.10.03) üzerine ince katman.
 * - Yalnızca Swiss Ephemeris veri dosyalarıyla çalışır; dosya bulunamazsa sessizce düşük doğruluklu
 *   Moshier yöntemine geçmek yerine hata verir.
 * - Girdi her zaman UTC anıdır. Yerel saat → UTC dönüşümü (tarihsel saat dilimi) F2-02'de, bu katmanın dışında yapılır.
 * - Lisans: geliştirme ücretsiz sürümle; ilk dış testten önce profesyonel lisans (K5).
 */

const C = sweph.constants;

export const DEFAULT_EPHE_PATH = fileURLToPath(new URL('../../ephe', import.meta.url));

export const BODIES = {
  sun: C.SE_SUN,
  moon: C.SE_MOON,
  mercury: C.SE_MERCURY,
  venus: C.SE_VENUS,
  mars: C.SE_MARS,
  jupiter: C.SE_JUPITER,
  saturn: C.SE_SATURN,
  uranus: C.SE_URANUS,
  neptune: C.SE_NEPTUNE,
  pluto: C.SE_PLUTO,
  trueNode: C.SE_TRUE_NODE,
  meanNode: C.SE_MEAN_NODE,
  lilith: C.SE_MEAN_APOG,
  chiron: C.SE_CHIRON,
  // Ana asteroitler (seas_18.se1): doğum haritası merkezi, menü 9 (K33).
  ceres: C.SE_CERES,
  pallas: C.SE_PALLAS,
  juno: C.SE_JUNO,
  vesta: C.SE_VESTA,
} as const;
export type Body = keyof typeof BODIES;

export type BodyPosition = {
  readonly body: Body;
  /** Ekliptik boylam, derece [0, 360): gerçek tarih ekinoksu, görünür konum (Swiss Ephemeris varsayılanı). */
  readonly longitude: number;
  readonly latitude: number;
  /** Yerküreye uzaklık, astronomik birim. */
  readonly distanceAu: number;
  /** Boylamda günlük hız, derece/gün. */
  readonly speed: number;
  /** Geri hareket (düğümler hariç: onların ortalama hareketi zaten geridir). */
  readonly retrograde: boolean;
};

/** Sabit yıldızın ekliptik boylamı (sefstars.txt; K33-1). Yıldız bulunamazsa EphemerisError. */
export function fixedStarLongitude(utc: Date, name: string): number {
  return fixedStarPosition(utc, name).longitude;
}

/**
 * Sabit yıldızın ekliptik boylamı ve enlemi: verilen tarihin gerçek ekinoksuna göre (presesyon, nütasyon, özhareket ve aberasyon
 * Swiss Ephemeris'te uygulanır; tropikal). Yıldız bulunamazsa EphemerisError.
 */
export function fixedStarPosition(utc: Date, name: string): { readonly longitude: number; readonly latitude: number } {
  const r = sweph.fixstar2_ut(name, julianDayUT(utc), C.SEFLG_SWIEPH);
  if (r.flag < 0 || r.error) throw new EphemerisError(`Sabit yıldız hesaplanamadı (${name}): ${r.error}`);
  return { longitude: r.data[0]!, latitude: r.data[1]! };
}

/** Ay'ın aydınlanan kesri (0–1) ve faz açısı (derece; Güneş–Ay–Yer), Swiss Ephemeris pheno_ut (gerçek üç boyutlu geometri). */
export function moonIllumination(utc: Date): { readonly fraction: number; readonly phaseAngle: number } {
  ensureInit();
  const r = sweph.pheno_ut(julianDayUT(utc), C.SE_MOON, C.SEFLG_SWIEPH);
  if (r.flag < 0) throw new EphemerisError(`Ay evresi hesaplanamadı: ${r.error.trim()}`);
  return { fraction: r.data[1]!, phaseAngle: r.data[0]! };
}

/** Swiss Ephemeris ev sistemi kodları. */
export const HOUSE_SYSTEMS = { placidus: 'P', koch: 'K', equal: 'E', wholeSign: 'W', porphyry: 'O', regiomontanus: 'R', campanus: 'C' } as const;
export type HouseSystem = keyof typeof HOUSE_SYSTEMS;

export type Houses = {
  /** İstenen sistem; kutup dairesinde Placidus/Koch hesaplanamazsa Porphyry'ye düşülür. */
  readonly requested: HouseSystem;
  readonly used: HouseSystem;
  /** 1–12. ev başlangıçları, derece. */
  readonly cusps: readonly number[];
  readonly ascendant: number;
  readonly midheaven: number;
  readonly warning: string | null;
};

export class EphemerisError extends Error {
  override readonly name = 'EphemerisError';
}

let configuredPath: string | null = null;

/** Veri dosyası yolunu ayarlar ve dosyaların gerçekten kullanıldığını doğrular. Uygulama başında bir kez çağrılır. */
export function initEphemeris(ephePath: string = DEFAULT_EPHE_PATH): void {
  sweph.set_ephe_path(ephePath);
  configuredPath = ephePath;
  const probe = sweph.calc_ut(2451545, C.SE_SUN, C.SEFLG_SWIEPH);
  if (probe.flag < 0 || (probe.flag & C.SEFLG_SWIEPH) === 0) {
    configuredPath = null;
    throw new EphemerisError(`Swiss Ephemeris veri dosyaları kullanılamıyor (${ephePath}): ${probe.error.trim()}`);
  }
}

function ensureInit(): void {
  if (configuredPath === null) throw new EphemerisError('initEphemeris() çağrılmadı.');
}

/** Swiss Ephemeris sürümü (ör. "2.10.03"). */
export function ephemerisVersion(): string {
  return sweph.version();
}

/** UTC anı → Jülyen günü (Evrensel Zaman, UT1). Artık saniye ve ΔT Swiss Ephemeris tarafından uygulanır. */
export function julianDayUT(utc: Date): number {
  if (Number.isNaN(utc.getTime())) throw new EphemerisError('Geçersiz tarih.');
  const seconds = utc.getUTCSeconds() + utc.getUTCMilliseconds() / 1000;
  const r = sweph.utc_to_jd(
    utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(),
    utc.getUTCHours(), utc.getUTCMinutes(), seconds, C.SE_GREG_CAL,
  );
  if (r.flag < 0) throw new EphemerisError(`Tarih dönüştürülemedi: ${r.error.trim()}`);
  return r.data[1];
}

/**
 * UT1 − UTC farkı (ms), Swiss Ephemeris'in utc_to_jd sonucundan (artık saniyeler + ΔT tablosu). Unix zamanı artık saniyeleri
 * saymaz; sürekli bir zaman ölçeği gereken hesaplar (ikincil progresyon) bu farkla UT1'e çevrilir (nihai kalite talimatı §6, 03.12.2026).
 */
export function ut1OffsetMs(utcMs: number): number {
  return (julianDayUT(new Date(utcMs)) - (utcMs / 86_400_000 + 2440587.5)) * 86_400_000;
}

const norm360 = (x: number) => ((x % 360) + 360) % 360;

export function bodyPosition(utc: Date, body: Body): BodyPosition {
  ensureInit();
  const r = sweph.calc_ut(julianDayUT(utc), BODIES[body], C.SEFLG_SWIEPH | C.SEFLG_SPEED);
  if (r.flag < 0) throw new EphemerisError(`${body} hesaplanamadı: ${r.error.trim()}`);
  if ((r.flag & C.SEFLG_SWIEPH) === 0) throw new EphemerisError(`${body}: veri dosyası yerine yedek yöntem kullanıldı (${r.error.trim()})`);
  const [longitude, latitude, distanceAu, speed] = r.data;
  const isNode = body === 'trueNode' || body === 'meanNode';
  return { body, longitude: norm360(longitude), latitude, distanceAu, speed, retrograde: !isNode && speed < 0 };
}

/**
 * Deklinasyon (gök ekvatoruna göre, derece; gerçek tarih ekinoksu, görünür konum). bodyPosition ile aynı an ve bayraklar,
 * yalnızca ekvatoral koordinat (SEFLG_EQUATORIAL). Yalnızca gerektiğinde çağrılır (transit taramalarına ek maliyet getirmez).
 */
export function bodyDeclination(utc: Date, body: Body): number {
  ensureInit();
  const r = sweph.calc_ut(julianDayUT(utc), BODIES[body], C.SEFLG_SWIEPH | C.SEFLG_EQUATORIAL);
  if (r.flag < 0) throw new EphemerisError(`${body} deklinasyonu hesaplanamadı: ${r.error.trim()}`);
  if ((r.flag & C.SEFLG_SWIEPH) === 0) throw new EphemerisError(`${body}: veri dosyası yerine yedek yöntem kullanıldı (${r.error.trim()})`);
  return r.data[1]!;
}

/** Sağ açıklık ve deklinasyon (derece; gerçek tarih ekinoksu, görünür konum). Şehir haritası çizgileri için. */
export function bodyEquatorial(utc: Date, body: Body): { readonly ra: number; readonly dec: number } {
  ensureInit();
  const r = sweph.calc_ut(julianDayUT(utc), BODIES[body], C.SEFLG_SWIEPH | C.SEFLG_EQUATORIAL);
  if (r.flag < 0) throw new EphemerisError(`${body} ekvatoral konumu hesaplanamadı: ${r.error.trim()}`);
  if ((r.flag & C.SEFLG_SWIEPH) === 0) throw new EphemerisError(`${body}: veri dosyası yerine yedek yöntem kullanıldı (${r.error.trim()})`);
  return { ra: norm360(r.data[0]!), dec: r.data[1]! };
}

/** Greenwich görünür yıldız zamanı, derece. */
export function greenwichSiderealDegrees(utc: Date): number {
  ensureInit();
  return norm360(sweph.sidtime(julianDayUT(utc)) * 15);
}

/** Ekliptik boylam/enlemden deklinasyon (eksenler ve türetilmiş noktalar için): sin δ = sin β cos ε + cos β sin ε sin λ. */
export function declinationOf(longitude: number, latitude: number, eps: number): number {
  const rad = Math.PI / 180;
  return Math.asin(Math.sin(latitude * rad) * Math.cos(eps * rad) + Math.cos(latitude * rad) * Math.sin(eps * rad) * Math.sin(longitude * rad)) / rad;
}

export function allPositions(utc: Date): BodyPosition[] {
  return (Object.keys(BODIES) as Body[]).map((b) => bodyPosition(utc, b));
}

export function houses(utc: Date, latitude: number, longitude: number, system: HouseSystem = 'placidus'): Houses {
  ensureInit();
  if (!(latitude >= -90 && latitude <= 90) || !(longitude >= -180 && longitude <= 180)) {
    throw new EphemerisError('Geçersiz koordinat.');
  }
  const r = sweph.houses_ex2(julianDayUT(utc), 0, latitude, longitude, HOUSE_SYSTEMS[system]);
  const fellBack = r.flag < 0;
  if (fellBack && !/Porphyry/i.test(r.error)) throw new EphemerisError(`Evler hesaplanamadı: ${r.error.trim()}`);
  return {
    requested: system,
    used: fellBack ? 'porphyry' : system,
    cusps: r.data.houses.slice(0, 12),
    ascendant: r.data.points[0],
    midheaven: r.data.points[1],
    warning: fellBack ? L('Kutup dairesi içinde bu ev sistemi hesaplanamaz; Porphyry kullanıldı.', 'This house system cannot be calculated within the polar circles; Porphyry was used.') : null,
  };
}

/**
 * Verilen andan sonraki ilk gün doğumu veya batımı (Güneş'in üst kenarı, standart kırılma; Swiss Ephemeris rise_trans).
 * Kutup bölgesinde Güneş o gün doğmuyor ya da batmıyorsa null döner.
 */
export function sunRiseSet(afterUtc: Date, latitude: number, longitude: number, kind: 'rise' | 'set'): Date | null {
  ensureInit();
  if (!(latitude >= -90 && latitude <= 90) || !(longitude >= -180 && longitude <= 180)) {
    throw new EphemerisError('Geçersiz koordinat.');
  }
  const rsmi = kind === 'rise' ? C.SE_CALC_RISE : C.SE_CALC_SET;
  const r = sweph.rise_trans(julianDayUT(afterUtc), C.SE_SUN, null, C.SEFLG_SWIEPH, rsmi, [longitude, latitude, 0], 1013.25, 10);
  if (r.flag === -2) return null;
  if (r.flag < 0) throw new EphemerisError(`Gün doğumu/batımı hesaplanamadı: ${r.error.trim()}`);
  // UT1 ile UTC farkı 1 saniyenin altındadır; dakika çözünürlüğünde önemsizdir.
  return new Date(Math.round((r.data - 2440587.5) * 86_400_000));
}

/** Jülyen günü (UT) → UTC anı (milisaniye hassasiyetinde). */
export function dateFromJulianDayUT(jd: number): Date {
  const r = sweph.jdut1_to_utc(jd, C.SE_GREG_CAL);
  const s = Math.floor(r.second);
  return new Date(Date.UTC(r.year, r.month - 1, r.day, r.hour, r.minute, s, Math.round((r.second - s) * 1000)));
}

export type EclipseKind = 'solar' | 'lunar';
export type EclipseType = 'total' | 'annular' | 'hybrid' | 'partial' | 'penumbral';
/**
 * Verilen andan sonraki ilk tutulmanın en büyük evresi (Swiss Ephemeris sol_eclipse_when_glob / lun_eclipse_when, global;
 * yerel görünürlük hesaplanmaz). Tür, Swiss Ephemeris'in tutulma bayraklarından okunur.
 */
export function nextEclipse(kind: EclipseKind, afterUtc: Date): { readonly at: Date; readonly type: EclipseType } {
  ensureInit();
  const jd = julianDayUT(afterUtc);
  const r = kind === 'solar' ? sweph.sol_eclipse_when_glob(jd, C.SEFLG_SWIEPH, 0, false) : sweph.lun_eclipse_when(jd, C.SEFLG_SWIEPH, 0, false);
  if (r.flag < 0) throw new EphemerisError(`Tutulma hesaplanamadı: ${r.error.trim()}`);
  const f = r.flag;
  const type: EclipseType = f & C.SE_ECL_ANNULAR_TOTAL ? 'hybrid' : f & C.SE_ECL_TOTAL ? 'total' : f & C.SE_ECL_ANNULAR ? 'annular' : f & C.SE_ECL_PENUMBRAL ? 'penumbral' : 'partial';
  return { at: dateFromJulianDayUT(r.data[0]!), type };
}

/** Gerçek ekliptik eğikliği (derece), verilen anda. */
export function obliquity(utc: Date): number {
  ensureInit();
  const r = sweph.calc_ut(julianDayUT(utc), C.SE_ECL_NUT, C.SEFLG_SWIEPH);
  if (r.flag < 0) throw new EphemerisError(`Eğiklik hesaplanamadı: ${r.error.trim()}`);
  return r.data[0];
}

/**
 * Verilen Tepe Noktası boylamından Yükselen ve evler (solar ark / ilerletilmiş açılar için).
 * MC'nin sağ açıklığı (ARMC) ekliptik üzerindeki noktadan bulunur: tan(RA) = tan(λ)·cos ε.
 */
export function housesFromMidheaven(midheaven: number, latitude: number, eps: number, system: HouseSystem = 'placidus'): Houses {
  ensureInit();
  const rad = Math.PI / 180;
  const armc = norm360(Math.atan2(Math.sin(midheaven * rad) * Math.cos(eps * rad), Math.cos(midheaven * rad)) / rad);
  const r = sweph.houses_armc(armc, latitude, eps, HOUSE_SYSTEMS[system]);
  const fellBack = r.flag < 0;
  return {
    requested: system,
    used: fellBack ? 'porphyry' : system,
    cusps: r.data.houses.slice(0, 12),
    ascendant: r.data.points[0],
    midheaven: r.data.points[1],
    warning: fellBack ? L('Kutup dairesi içinde bu ev sistemi hesaplanamaz; Porphyry kullanıldı.', 'This house system cannot be calculated within the polar circles; Porphyry was used.') : null,
  };
}
