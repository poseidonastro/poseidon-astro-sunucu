import { bodyPosition, type Body } from '../ephemeris/swiss.ts';
import { MAJOR_ASPECTS, separation, type AspectType } from './aspects.ts';
import type { NatalChart } from './natal.ts';

/**
 * Transitler: gökyüzündeki gezegenlerin doğum haritasındaki noktalara yaptığı açılar.
 * Koordinatör varsayılanı (21.11.2026, kayıtlı; değiştirilebilir): orb 1°, yalnızca ana açılar,
 * transit eden cisimler Güneş–Plüton (Ay hariç: günde ~13° ilerler, anlık transitleri gürültü oluşturur).
 * Hedef noktalar: doğumdaki 10 gezegen + (saat biliniyorsa) Yükselen ve Tepe Noktası.
 */
export const TRANSIT_ORB = 1;
export const TRANSITING: readonly Body[] = ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const NATAL_TARGETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
export const MAX_TIMELINE_DAYS = 366;

type Target = { readonly key: string; readonly longitude: number };

function natalTargets(natal: NatalChart): Target[] {
  const t: Target[] = natal.bodies.filter((b) => NATAL_TARGETS.has(b.key)).map((b) => ({ key: b.key, longitude: b.longitude }));
  if (natal.angles) {
    t.push({ key: 'ascendant', longitude: natal.angles.ascendant.longitude }, { key: 'midheaven', longitude: natal.angles.midheaven.longitude });
  }
  return t;
}

const ASPECTS = Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number }]>;

export type TransitAspect = {
  readonly transiting: Body;
  readonly natal: string;
  readonly type: AspectType;
  readonly orb: number;
  readonly applying: boolean;
  readonly retrograde: boolean;
  /**
   * Doğum saati bilinmiyorsa natal Ay hedefi yaklaşıktır (harita yerel 12:00; Ay gün içinde ~12–15° yol alır): `orb` öğle
   * konumuna göredir ve kesin değildir; `orbAraligi` Ay'ın gün içi bütün konumlarındaki en küçük ve en büyük orb. Günlük
   * astroloji (daily-engine `yaklasik`) ve sinastri (synastry-model `moonRange`) ile aynı kural (denetim 29.11.2026, bulgu 6).
   */
  readonly yaklasik?: boolean;
  readonly orbAraligi?: { readonly min: number; readonly max: number } | null;
};

/** Saat bilinmiyorsa natal Ay'ın gün içi yarı aralığı (derece; öğle ±12 saat × Ay hızı). Saat biliniyorsa null. */
export function natalMoonHalfRange(natal: NatalChart): { readonly center: number; readonly half: number } | null {
  if (natal.timeKnown) return null;
  const m = natal.bodies.find((b) => b.key === 'moon');
  return m ? { center: m.longitude, half: Math.abs(m.speed) / 2 } : null;
}

/** Hedef saat bilinmediği için yaklaşık mı (yalnız natal Ay; saat bilinmiyorsa ASC/MC zaten hesaplanmaz). */
export const isApproximateTarget = (natal: NatalChart, key: string) => !natal.timeKnown && key === 'moon';

/** Yaklaşık Ay hedefinde transit noktasının olası orb aralığı (Ay'ın gün içi konumları 49 örnekle taranır). */
export function moonOrbRange(natal: NatalChart, transitLon: number, angle: number): { min: number; max: number } | null {
  const r = natalMoonHalfRange(natal);
  if (!r) return null;
  let min = Infinity, max = 0;
  for (let k = -24; k <= 24; k++) {
    const x = (r.center + (r.half * k) / 24 + 360) % 360;
    const o = Math.abs(separation(transitLon, x) - angle);
    if (o < min) min = o;
    if (o > max) max = o;
  }
  // Kesin açı noktası iki örnek arasına düşebilir: aralığın içindeyse en küçük orb 0'dır
  const arms = angle === 0 || angle === 180 ? [angle] : [angle, -angle];
  if (arms.some((a) => Math.abs(signedDiff(transitLon, r.center, a)) <= r.half)) min = 0;
  return { min: Math.round(min * 100) / 100, max: Math.round(max * 100) / 100 };
}

/**
 * Yaklaşan mı (K97 karşılaştırması, bağımsız denetim bulgusu): en yakın açı kolundaki işaretli fark ile gezegen hızı ters
 * işaretliyse fark küçülüyordur. Transit Analizi (transit-analysis.ts) ile aynı yöntem. Önceki yöntem gezegeni 1 saat ileri
 * alıyordu; tam açıya 1 saatten az kalınca yanlışlıkla "ayrılan" veriyordu.
 */
export function applyingNow(lon: number, speed: number, target: number, angle: number): boolean {
  const signed = (a: number) => (((lon - target - a) % 360) + 540) % 360 - 180;
  const arms = angle === 0 || angle === 180 ? [angle] : [angle, -angle];
  const d = arms.map(signed).reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x));
  return d * speed < 0;
}

/** Belirli bir andaki transit açıları (orb ≤ 1°), en dar orb önce. */
export function transitsAt(natal: NatalChart, at: Date): TransitAspect[] {
  const targets = natalTargets(natal);
  const out: TransitAspect[] = [];
  for (const body of TRANSITING) {
    const p = bodyPosition(at, body);
    for (const t of targets) {
      const sep = separation(p.longitude, t.longitude);
      for (const [type, def] of ASPECTS) {
        const orb = Math.abs(sep - def.angle);
        if (orb > TRANSIT_ORB) continue;
        const yaklasik = isApproximateTarget(natal, t.key);
        out.push({
          transiting: body, natal: t.key, type, orb, applying: applyingNow(p.longitude, p.speed, t.longitude, def.angle), retrograde: p.retrograde,
          yaklasik, orbAraligi: yaklasik ? moonOrbRange(natal, p.longitude, def.angle) : null,
        });
      }
    }
  }
  return out.sort((a, b) => a.orb - b.orb);
}

export type TransitHit = {
  readonly transiting: Body;
  readonly natal: string;
  readonly type: AspectType;
  /** Açının tam olduğu an (UTC), ~1 dakika hassasiyet. */
  readonly exactAt: string;
  readonly retrograde: boolean;
};

/** (transit − doğum − açı) farkı, (−180, 180]; tam açıda 0'dan geçer. */
const signedDiff = (lon: number, target: number, angle: number) => {
  const d = (((lon - target - angle) % 360) + 540) % 360 - 180;
  return d;
};

const DAY_MS = 86_400_000;

/**
 * Tarih aralığındaki tüm tam transit anları (zaman çizelgesi). Geri harekette aynı açı birden çok kez tamlaşabilir.
 * Yöntem: günlük örnekleme ile işaret değişimi bulunur, ikiye bölme ile ~1 dakikaya daraltılır.
 */
export function transitTimeline(natal: NatalChart, from: Date, to: Date): TransitHit[] {
  const days = Math.ceil((to.getTime() - from.getTime()) / DAY_MS);
  if (!(days > 0) || days > MAX_TIMELINE_DAYS) throw new RangeError(`Aralık 1–${MAX_TIMELINE_DAYS} gün olmalı.`);
  const targets = natalTargets(natal);
  const hits: TransitHit[] = [];

  for (const body of TRANSITING) {
    const lonAt = (ms: number) => bodyPosition(new Date(ms), body).longitude;
    const samples: number[] = [];
    for (let i = 0; i <= days; i++) samples.push(lonAt(from.getTime() + i * DAY_MS));

    for (const t of targets) {
      for (const [type, def] of ASPECTS) {
        // Simetrik açılar (kavuşum, karşıt) tek yönlü; diğerleri iki yönlü (+açı ve −açı).
        const angles = def.angle === 0 || def.angle === 180 ? [def.angle] : [def.angle, -def.angle];
        for (const angle of angles) {
          for (let i = 0; i < days; i++) {
            const d0 = signedDiff(samples[i]!, t.longitude, angle);
            const d1 = signedDiff(samples[i + 1]!, t.longitude, angle);
            // 0'dan geçiş (±180 sarmasını dışarıda bırak: o noktada fark büyüktür)
            if (Math.sign(d0) === Math.sign(d1) || Math.abs(d0 - d1) > 90) continue;
            let lo = from.getTime() + i * DAY_MS;
            let hi = lo + DAY_MS;
            let dLo = d0;
            while (hi - lo > 60_000) {
              const mid = (lo + hi) / 2;
              const dm = signedDiff(lonAt(mid), t.longitude, angle);
              if (Math.sign(dm) === Math.sign(dLo)) {
                lo = mid;
                dLo = dm;
              } else hi = mid;
            }
            const exact = new Date((lo + hi) / 2);
            hits.push({ transiting: body, natal: t.key, type, exactAt: exact.toISOString(), retrograde: bodyPosition(exact, body).retrograde });
          }
        }
      }
    }
  }
  return hits.sort((a, b) => a.exactAt.localeCompare(b.exactAt));
}

/**
 * Doğum saati bilinmiyorsa natal Ay'a yapılan tam anlar kesin değildir (Ay'ın doğum anındaki derecesi ±6–7° belirsiz). Bu
 * hitler kesin anlı listeden çıkarılır; yerine transit gezegenin açı noktasının Ay'ın gün içi aralığından geçtiği gün aralığı
 * verilir (yaklaşık; saat yok). Geri harekette çakışan aralıklar birleştirilir. Saat biliniyorsa liste değişmez.
 */
export type ApproximateTransitHit = {
  readonly transiting: Body; readonly natal: string; readonly type: AspectType;
  /** Olası tam açı gün aralığı (YYYY-MM-DD, UTC; saat verilmez). */
  readonly bas: string; readonly son: string;
  readonly yaklasik: true;
};
const MAX_WINDOW_DAYS = 400;
export function splitApproximateHits(natal: NatalChart, hits: readonly TransitHit[]): { kesin: TransitHit[]; yaklasik: ApproximateTransitHit[] } {
  const r = natalMoonHalfRange(natal);
  if (!r) return { kesin: [...hits], yaklasik: [] };
  const kesin: TransitHit[] = [];
  const raw: Array<{ transiting: Body; natal: string; type: AspectType; lo: number; hi: number }> = [];
  for (const h of hits) {
    if (!isApproximateTarget(natal, h.natal)) { kesin.push(h); continue; }
    const angle = MAJOR_ASPECTS[h.type as keyof typeof MAJOR_ASPECTS].angle;
    const at = Date.parse(h.exactAt);
    const lonAt = (ms: number) => bodyPosition(new Date(ms), h.transiting).longitude;
    const arms = angle === 0 || angle === 180 ? [angle] : [angle, -angle];
    const l0 = lonAt(at);
    const arm = arms.reduce((b, a) => (Math.abs(signedDiff(l0, r.center, a)) < Math.abs(signedDiff(l0, r.center, b)) ? a : b), arms[0]!);
    const inside = (ms: number) => Math.abs(signedDiff(lonAt(ms), r.center, arm)) <= r.half;
    let lo = at, hi = at;
    for (let i = 1; i <= MAX_WINDOW_DAYS && inside(at - i * DAY_MS); i++) lo = at - i * DAY_MS;
    for (let i = 1; i <= MAX_WINDOW_DAYS && inside(at + i * DAY_MS); i++) hi = at + i * DAY_MS;
    raw.push({ transiting: h.transiting, natal: h.natal, type: h.type, lo: lo - DAY_MS, hi: hi + DAY_MS });
  }
  const merged: typeof raw = [];
  for (const x of raw.sort((a, b) => a.lo - b.lo)) {
    const m = merged.find((y) => y.transiting === x.transiting && y.natal === x.natal && y.type === x.type && x.lo <= y.hi);
    if (m) m.hi = Math.max(m.hi, x.hi); else merged.push({ ...x });
  }
  const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { kesin, yaklasik: merged.map((x) => ({ transiting: x.transiting, natal: x.natal, type: x.type, bas: d(x.lo), son: d(x.hi), yaklasik: true as const })) };
}
