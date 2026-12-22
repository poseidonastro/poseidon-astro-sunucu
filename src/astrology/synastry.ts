import { L } from '../i18n/locale.ts';
import { findAspects, type Aspect, type AspectPoint } from './aspects.ts';
import type { NatalChart } from './natal.ts';
import { houseOf } from './zodiac.ts';

/**
 * Sinastri: iki doğum haritası arasındaki açılar ve ev yerleşimleri.
 * Orb'lar doğum haritasıyla aynıdır (K16). Bir kişinin kendi içindeki açılar sayılmaz; yalnızca A × B.
 * Sonuç sembolik yorumdur, "uyum puanı" değildir (ChatGPT önerisi + avukat görüşü m.10).
 */
export type SynastryAspect = Aspect & { readonly fromA: string; readonly fromB: string };

export type HouseOverlay = { readonly body: string; readonly house: number };

export type Synastry = {
  readonly aspects: readonly SynastryAspect[];
  /** A'nın gezegenleri B'nin evlerinde (B'nin saati ve yeri biliniyorsa). */
  readonly aInBHouses: readonly HouseOverlay[] | null;
  readonly bInAHouses: readonly HouseOverlay[] | null;
  readonly warnings: readonly string[];
};

const PLANETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

function points(chart: NatalChart, prefix: 'a' | 'b'): AspectPoint[] {
  const p: AspectPoint[] = chart.bodies
    .filter((x) => PLANETS.has(x.key))
    .map((x) => ({ key: `${prefix}:${x.key}`, longitude: x.longitude, speed: x.speed, luminary: x.key === 'sun' || x.key === 'moon' }));
  if (chart.angles) {
    p.push({ key: `${prefix}:ascendant`, longitude: chart.angles.ascendant.longitude }, { key: `${prefix}:midheaven`, longitude: chart.angles.midheaven.longitude });
  }
  return p;
}

function overlay(from: NatalChart, onto: NatalChart): HouseOverlay[] | null {
  if (!onto.houses) return null;
  const cusps = onto.houses.cusps.map((c) => c.longitude);
  return from.bodies.filter((x) => PLANETS.has(x.key)).map((x) => ({ body: x.key, house: houseOf(x.longitude, cusps) }));
}

export function computeSynastry(a: NatalChart, b: NatalChart, options: { includeMinor?: boolean } = {}): Synastry {
  const pa = points(a, 'a');
  const pb = points(b, 'b');
  // Tüm noktalar tek listede taranır; aynı kişiye ait çiftler elenir.
  const aspects = findAspects([...pa, ...pb], { includeMinor: options.includeMinor ?? false })
    .filter((x) => x.a.slice(0, 2) !== x.b.slice(0, 2))
    .map((x) => {
      const [first, second] = x.a.startsWith('a:') ? [x.a, x.b] : [x.b, x.a];
      // Hız zamana bağlıdır; iki ayrı anın haritasında yaklaşma/ayrılma anlamsızdır.
      return { ...x, applying: null, fromA: first.slice(2), fromB: second.slice(2) };
    });
  const warnings: string[] = [];
  if (!a.timeKnown || !b.timeKnown) warnings.push(L('Doğum saati bilinmeyen kişide yükselen, tepe noktası ve evler sinastriye katılmadı; Ay konumu yaklaşıktır.', 'For a person whose birth time is unknown, the Ascendant, Midheaven, and houses were excluded from the synastry analysis; the position of the Moon is approximate.'));
  return { aspects, aInBHouses: overlay(a, b), bInAHouses: overlay(b, a), warnings };
}
