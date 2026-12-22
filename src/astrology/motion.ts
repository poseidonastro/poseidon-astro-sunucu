/**
 * Gezegen hareket durumu: direkt, retro, durağan (K41, A2).
 * Durağan tanımı (POSEIDON ASTRO yöntemi; evrensel bir standart yoktur): boylamdaki günlük hızın mutlak değeri, gezegenin
 * ortalama günlük hareketinin %10'undan küçükse gezegen istasyondadır (yön değiştirmek üzere ya da yeni değiştirmiş).
 * Ortalama günlük hareketler (derece/gün): yaygın astroloji tablolarındaki yaklaşık değerler.
 * Güneş ve Ay geri harekete geçmez; düğümler, Lilith için hareket durumu verilmez (null).
 */

export const MEAN_DAILY_MOTION: Readonly<Record<string, number>> = {
  mercury: 1.383, venus: 1.2, mars: 0.524, jupiter: 0.083, saturn: 0.034, uranus: 0.012, neptune: 0.006, pluto: 0.004, chiron: 0.02,
};
export const STATION_RATIO = 0.1;

export type Motion = 'direkt' | 'retro' | 'duragan';

export function motionOf(key: string, speed: number): Motion | null {
  if (key === 'sun' || key === 'moon') return 'direkt';
  const mean = MEAN_DAILY_MOTION[key];
  if (mean === undefined) return null;
  if (Math.abs(speed) < mean * STATION_RATIO) return 'duragan';
  return speed < 0 ? 'retro' : 'direkt';
}

export const MOTION_METHOD = `Durağan: boylamdaki günlük hızın mutlak değeri, gezegenin ortalama günlük hareketinin %${STATION_RATIO * 100}'undan küçük (POSEIDON ASTRO tanımı; evrensel standart değildir).`;
export const MOTION_METHOD_EN = `Stationary: the absolute daily speed in longitude is less than ${STATION_RATIO * 100}% of the planet’s mean daily motion (a Poseidon Astro definition, not a universal standard).`;
