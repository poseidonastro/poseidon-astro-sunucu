import { L } from '../i18n/locale.ts';
import { findAspects, type AspectPoint } from './aspects.ts';
import type { NatalChart } from './natal.ts';
import { houseOf, zodiacOf } from './zodiac.ts';

/**
 * Kompozit harita (astroloji ek kaynağı 09.1): iki natal haritanın aynı tür noktalarının kısa yay orta noktaları.
 * İlişkinin sembolik haritasıdır; gerçek bir gökyüzü anı değildir (Davison haritası ayrı tekniktir, burada yok).
 *
 * Yöntem (kayıt altında, MIDPOINT_METHOD):
 * - Orta nokta: Δ = ((B − A + 180) mod 360) − 180; M = (A + Δ/2) mod 360. Tam karşıtlıkta (Δ = −180) M = A − 90 (sabit kural).
 * - Evler (yalnız iki doğum saati de biliniyorsa): ev başlangıçlarının orta noktası. MC kısa yay orta noktası; 11, 12, 1, 2, 3.
 *   ev başlangıçları MC'den sonraki yarım çemberde kalacak biçimde (gerekirse karşı orta nokta) seçilir; 4–9 karşıt uçlardır.
 *   Yükselen = kompozit 1. ev başlangıcı (ASC orta noktası ile MC orta noktasının çelişmesini önler).
 * - Açılar: kompozit noktalar arasında aynı orb tablosu (K16); kompozitte hareket yoktur, uygulayan/ayrılan bilgisi yok.
 * - Saatlerden biri bilinmiyorsa: evler, Yükselen ve MC yok; Ay orta noktası ±6–7° belirsiz olduğu için Ay yorumlanmaz.
 */
export const COMPOSITE_METHOD = 'kompozit-ortanokta-1';
const KEYS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'northNode', 'chiron'] as const;
const ASPECT_KEYS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

const norm = (x: number) => ((x % 360) + 360) % 360;
const ccw = (a: number, b: number) => norm(b - a);
export function midpoint(a: number, b: number): number {
  const d = norm(b - a + 180) - 180;
  return norm(a + d / 2);
}

export type CompositeChart = Pick<NatalChart, 'bodies' | 'angles' | 'houses' | 'aspects' | 'warnings'> & {
  readonly timeKnown: boolean;
  readonly yontem: string;
};

export function computeComposite(a: NatalChart, b: NatalChart): CompositeChart {
  const timeKnown = a.timeKnown && b.timeKnown && !!a.houses && !!b.houses;
  let cusps: number[] | null = null;
  if (timeKnown) {
    const ca = a.houses!.cusps.map((c) => c.longitude), cb = b.houses!.cusps.map((c) => c.longitude);
    const mc = midpoint(ca[9]!, cb[9]!);
    const out: number[] = new Array(12);
    out[9] = mc;
    for (const i of [10, 11, 0, 1, 2]) {
      let m = midpoint(ca[i]!, cb[i]!);
      if (ccw(mc, m) >= 180) m = norm(m + 180);
      out[i] = m;
    }
    for (const i of [3, 4, 5, 6, 7, 8]) out[i] = norm(out[(i + 6) % 12]! + 180);
    cusps = out;
  }
  const warnings: string[] = [];
  if (!timeKnown) warnings.push(L('Kişilerden birinin doğum saati bilinmediği için kompozit evler, Yükselen ve MC hesaplanmadı; Ay konumu yaklaşıktır.', 'Because the birth time of one of the two people is unknown, the composite houses, Ascendant, and MC were not calculated; the position of the Moon is approximate.'));
  const bodies = KEYS.flatMap((key) => {
    const x = a.bodies.find((p) => p.key === key), y = b.bodies.find((p) => p.key === key);
    if (!x || !y) return [];
    const longitude = midpoint(x.longitude, y.longitude);
    return [{ key, longitude, ...zodiacOf(longitude), latitude: 0, speed: 0, retrograde: false, declination: 0, motion: null, house: cusps ? houseOf(longitude, cusps) : null }];
  });
  const sn = bodies.find((x) => x.key === 'northNode');
  if (sn) {
    const longitude = norm(sn.longitude + 180);
    bodies.push({ ...sn, key: 'southNode' as never, longitude, ...zodiacOf(longitude), house: cusps ? houseOf(longitude, cusps) : null });
  }
  const place = (l: number) => ({ longitude: l, ...zodiacOf(l) });
  const points: AspectPoint[] = bodies.filter((x) => ASPECT_KEYS.has(x.key)).map((x) => ({ key: x.key, longitude: x.longitude, luminary: x.key === 'sun' || x.key === 'moon' }));
  if (cusps) points.push({ key: 'ascendant', longitude: cusps[0]! }, { key: 'midheaven', longitude: cusps[9]! });
  return {
    timeKnown,
    yontem: COMPOSITE_METHOD,
    bodies: bodies as unknown as NatalChart['bodies'],
    angles: cusps ? { ascendant: { ...place(cusps[0]!), declination: 0 }, midheaven: { ...place(cusps[9]!), declination: 0 } } : null,
    houses: cusps ? { requested: a.houses!.requested, used: a.houses!.used, cusps: cusps.map((c, i) => ({ house: i + 1, ...place(c) })) } : null,
    aspects: findAspects(points),
    warnings,
  };
}
