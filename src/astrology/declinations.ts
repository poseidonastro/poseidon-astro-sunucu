import type { NatalChart } from './natal.ts';

/**
 * Deklinasyon açıları (K41, A2) — ekliptik boylam açılarından AYRIDIR, açı listesine karışmaz.
 * - Paralel: iki nokta gök ekvatorunun aynı tarafında ve deklinasyon farkı ≤ orb.
 * - Kontraparalel: ekvatorun karşı taraflarında ve |δ1 + δ2| ≤ orb (mutlak değerler yakın).
 * - Orb: 1° (deklinasyon açıları için yaygın uygulamadaki değer; ana açı orb'larından bağımsızdır).
 * - Noktalar: 10 gezegen + Yükselen ve Tepe Noktası (saat ve yer biliniyorsa). Düğümler, Lilith, Chiron dahil edilmez.
 */
export const DECLINATION_ORB = 1;
const POINTS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;

export type DeclinationAspect = { readonly a: string; readonly b: string; readonly tur: 'paralel' | 'kontraparalel'; readonly orb: number; readonly dekA: number; readonly dekB: number };

export function declinationAspects(chart: Pick<NatalChart, 'bodies' | 'angles'>, orb = DECLINATION_ORB): DeclinationAspect[] {
  const pts: Array<{ key: string; dec: number }> = POINTS.map((k) => ({ key: k, dec: chart.bodies.find((b) => b.key === k)!.declination }));
  if (chart.angles) pts.push({ key: 'ascendant', dec: chart.angles.ascendant.declination }, { key: 'midheaven', dec: chart.angles.midheaven.declination });
  const out: DeclinationAspect[] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const p = pts[i]!, q = pts[j]!;
    // Ekvator üzerindeki (δ = 0) nokta her iki tarafa da sayılabilir; aynı işaret (≥ 0 ya da ≤ 0) paralel kabul edilir.
    const sameSide = Math.sign(p.dec) === Math.sign(q.dec) || p.dec === 0 || q.dec === 0;
    const par = Math.abs(p.dec - q.dec);
    const contra = Math.abs(p.dec + q.dec);
    if (sameSide && par <= orb) out.push({ a: p.key, b: q.key, tur: 'paralel', orb: par, dekA: p.dec, dekB: q.dec });
    else if (!sameSide && contra <= orb) out.push({ a: p.key, b: q.key, tur: 'kontraparalel', orb: contra, dekA: p.dec, dekB: q.dec });
  }
  return out.sort((x, y) => x.orb - y.orb);
}

export const DECLINATION_METHOD = {
  orb: DECLINATION_ORB,
  not: 'Paralel: aynı yarıkürede deklinasyon farkı ≤ 1°. Kontraparalel: karşı yarıkürelerde mutlak deklinasyonlar arasındaki fark ≤ 1°. Ekliptik boylam açılarından ayrı değerlendirilir.',
} as const;
export const DECLINATION_METHOD_EN: { readonly orb: number; readonly not: string } = {
  orb: DECLINATION_ORB,
  not: 'Parallel: declinations in the same hemisphere differ by ≤ 1°. Contraparallel: the absolute declinations in opposite hemispheres differ by ≤ 1°. These are assessed separately from aspects in ecliptic longitude.',
};
