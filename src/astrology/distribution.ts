import type { NatalChart } from './natal.ts';
import { PLANETS, type Planet } from './dignities.ts';

/**
 * Gezegen dağılım modelleri (Tracy Marks yaklaşımı; astroloji ek kaynağı 06.1A). Yalnız on gezegen kullanılır; ASC, MC,
 * düğümler ve Chiron listeye eklenmez. Ölçütler evrensel astronomik sınır değil, sınıflandırma yaklaşımıdır.
 * Birden çok model uyuyorsa ya da hiçbiri uymuyorsa model verilmez ("karma veya belirsiz"); yorumda bölüm çıkmaz.
 * Saat bilinmiyorsa ev ölçütleri (Dağınık, Tahterevalli) kurulamaz ve Ay ~13° kayabilir → hesaplanmaz.
 * Kaynaktaki "60° veya 2 ev" ölçütü açı ile uygulanır (ev genişlikleri enleme göre değişir).
 */
export const DISTRIBUTION_METHOD = 'dagilim-marks-1';
export type ShapeModel = 'daginik' | 'kase' | 'kova' | 'lokomotif' | 'tahterevalli' | 'demet' | 'yelpaze' | 'sacayak';
export type PlanetShape = {
  readonly model: ShapeModel | null;
  /** Kova sapı, yelpazenin dış gezegeni ya da lokomotifin öncü gezegeni. */
  readonly odak: readonly Planet[];
  /** Odak gezegenin (ilk) evi. */
  readonly odakEv: number | null;
  /** Uyan bütün modeller (birden çoksa model null). */
  readonly adaylar: readonly ShapeModel[];
  /** En geniş boş yay (derece, bir ondalık). */
  readonly enGenisBosluk: number;
};

const GAP = 60; // grupları ayıran boşluk
const CLOSE = 8; // sapta "yakın kavuşum" çifti
const OPP_ORB = 10;
const TRINE_ORB = 10;

type Pt = { readonly key: Planet; readonly lon: number; readonly house: number | null };
const ccw = (a: number, b: number) => (((b - a) % 360) + 360) % 360;
const sep = (a: number, b: number) => { const d = ccw(a, b); return d > 180 ? 360 - d : d; };
/** Sıralı (çembersel) noktalar arasındaki boşluklar: gaps[i] = pts[i] → pts[i+1]. */
const gapsOf = (pts: readonly Pt[]) => pts.map((p, i) => ccw(p.lon, pts[(i + 1) % pts.length]!.lon) || (pts.length === 1 ? 360 : 0));
/** Bir alt kümenin kapladığı yay ve iç boşlukları (en geniş boşluk dışarıda). */
function arcOf(pts: readonly Pt[]) {
  const g = gapsOf(pts);
  const iMax = g.indexOf(Math.max(...g));
  return { span: 360 - g[iMax]!, inner: g.filter((_, i) => i !== iMax), iMax };
}
/** Boşluğu ≥ GAP olan yerlerden kesilmiş ardışık gruplar. */
function groups(pts: readonly Pt[]): Pt[][] {
  const g = gapsOf(pts);
  const cuts = g.map((x, i) => (x >= GAP ? i : -1)).filter((i) => i >= 0);
  if (cuts.length < 2) return cuts.length ? [rotate(pts, cuts[0]! + 1)] : [[...pts]];
  const out: Pt[][] = [];
  for (let c = 0; c < cuts.length; c++) {
    const from = cuts[c]! + 1, to = cuts[(c + 1) % cuts.length]!;
    const grp: Pt[] = [];
    for (let i = from; ; i++) { grp.push(pts[i % pts.length]!); if (i % pts.length === to) break; }
    out.push(grp);
  }
  return out;
}
const rotate = (pts: readonly Pt[], k: number) => pts.map((_, i) => pts[(i + k) % pts.length]!);
const opposes = (a: readonly Pt[], b: readonly Pt[]) => a.some((x) => b.some((y) => Math.abs(sep(x.lon, y.lon) - 180) <= OPP_ORB));
/** Grubun kapladığı ev aralığında (ilk gezegenin evinden sonuncunun evine) boş kalan ev sayısı. */
function emptyHousesWithin(grp: readonly Pt[]): number {
  const hs = grp.map((p) => p.house!);
  const first = hs[0]!, last = hs[hs.length - 1]!;
  const len = ((last - first + 12) % 12) + 1;
  let empty = 0;
  for (let k = 0; k < len; k++) if (!hs.includes(((first - 1 + k) % 12) + 1)) empty++;
  return empty;
}

export function planetShape(chart: NatalChart): PlanetShape | null {
  if (!chart.timeKnown || !chart.houses) return null;
  const pts: Pt[] = PLANETS.map((key) => {
    const b = chart.bodies.find((x) => x.key === key)!;
    return { key, lon: b.longitude, house: b.house };
  }).sort((a, b) => a.lon - b.lon);
  if (pts.some((p) => p.house === null)) return null;
  const all = arcOf(pts);
  const g = gapsOf(pts);
  const cand = new Map<ShapeModel, readonly Pt[]>();

  // Demet: bütün gezegenler 120° (tolerans 130°) içinde.
  if (all.span <= 130) cand.set('demet', []);
  // Kase: 180° (tolerans 190°) içinde; dolu yayda 60°'den geniş boşluk yok.
  if (all.span > 130 && all.span <= 190 && all.inner.every((x) => x <= GAP)) cand.set('kase', []);
  // Lokomotif: 240° (tolerans 250°); dolu yayda 60°'den geniş boşluk yok; boş yayın uçları üçgen (120° ± 10°).
  const maxGap = Math.max(...g);
  if (all.span <= 250 && all.inner.every((x) => x <= GAP) && Math.abs(maxGap - 120) <= TRINE_ORB) {
    cand.set('lokomotif', [rotate(pts, all.iMax + 1)[0]!]); // öncü: boş yayı saat yönünde izleyen ilk gezegen
  }
  // Kova ve Yelpaze: bir gezegen (ya da yakın kavuşumdaki çift) dışarıda; kalan grup kase (kova) ya da demet (yelpaze).
  for (let i = 0; i < pts.length; i++) {
    for (const size of [1, 2]) {
      const handle = [pts[i]!, ...(size === 2 ? [pts[(i + 1) % pts.length]!] : [])];
      if (size === 2 && sep(handle[0]!.lon, handle[1]!.lon) > CLOSE) continue;
      const rest = pts.filter((p) => !handle.includes(p));
      const r = arcOf(rest);
      if (r.inner.some((x) => x > GAP)) continue;
      const before = g[(i - 1 + pts.length) % pts.length]!, after = g[(i + size - 1) % pts.length]!;
      const fan = r.span <= 130 && before >= GAP && after >= GAP && opposes(handle, rest);
      if (fan) cand.set('yelpaze', handle);
      else if (r.span <= 190 && before >= 30 && after >= 30 && all.span > 190) cand.set('kova', handle);
    }
  }
  // Tahterevalli ve Sacayak: ≥ 60° boşluklarla ayrılmış iki / üç grup.
  const grs = groups(pts);
  if (grs.length === 2 && grs.every((x) => x.length >= 2) && opposes(grs[0]!, grs[1]!) && grs.every((x) => emptyHousesWithin(x) <= 1)) cand.set('tahterevalli', []);
  if (grs.length === 3 && grs.every((x) => x.length >= 2)) cand.set('sacayak', []);
  // Dağınık: 60°'den geniş boşluk yok; bir evde en çok 2 gezegen; en çok 3 boş ev.
  const perHouse = new Map<number, number>();
  for (const p of pts) perHouse.set(p.house!, (perHouse.get(p.house!) ?? 0) + 1);
  if (g.every((x) => x <= GAP) && [...perHouse.values()].every((n) => n <= 2) && 12 - perHouse.size <= 3) cand.set('daginik', []);

  // Kaynak: yelpaze kova ile karıştırılmaz (dar demet + karşıtlık yapan dış gezegen yelpazedir).
  if (cand.has('yelpaze')) cand.delete('kova');
  const adaylar = [...cand.keys()];
  const model = adaylar.length === 1 ? adaylar[0]! : null;
  const odak = model ? cand.get(model)!.map((p) => p.key) : [];
  const odakEv = model && cand.get(model)![0] ? cand.get(model)![0]!.house : null;
  return { model, odak, odakEv, adaylar, enGenisBosluk: Math.round(maxGap * 10) / 10 };
}
