/**
 * Açılar ve orb'lar · K16 (kullanıcı onayı 21.11.2026).
 * Ana açılar: kavuşum 8°, karşıt 8°, üçgen 7°, kare 7°, altmışlık 5°; Güneş veya Ay içeriyorsa +2°.
 * Küçük açılar (yarım altmışlık, yarım kare, beşte bir, bir buçuk kare, quincunx) 2° orb ile yalnızca Premium'da (çağıran seçer).
 * Yarım kare (45°) ve bir buçuk kare (135°): kullanıcı kararı 27.11.2026 (Harita Çemberi açı çizgileri talimatı).
 */

export const MAJOR_ASPECTS = {
  conjunction: { angle: 0, orb: 8 },
  opposition: { angle: 180, orb: 8 },
  trine: { angle: 120, orb: 7 },
  square: { angle: 90, orb: 7 },
  sextile: { angle: 60, orb: 5 },
} as const;

export const MINOR_ASPECTS = {
  semisextile: { angle: 30, orb: 2 },
  semisquare: { angle: 45, orb: 2 },
  quintile: { angle: 72, orb: 2 },
  sesquiquadrate: { angle: 135, orb: 2 },
  quincunx: { angle: 150, orb: 2 },
} as const;

export const LUMINARY_ORB_BONUS = 2;

export type AspectType = keyof typeof MAJOR_ASPECTS | keyof typeof MINOR_ASPECTS;

export type AspectPoint = {
  readonly key: string;
  readonly longitude: number;
  /** Derece/gün; açılar (ASC/MC) için verilmezse yaklaşma/ayrılma hesaplanmaz. */
  readonly speed?: number;
  readonly luminary?: boolean;
};

export type Aspect = {
  readonly a: string;
  readonly b: string;
  readonly type: AspectType;
  readonly exactAngle: number;
  /** Tam açıdan sapma, derece (her zaman ≥ 0). */
  readonly orb: number;
  /** Bu çift için izin verilen en büyük orb. */
  readonly maxOrb: number;
  /** true: açı tamlaşıyor, false: ayrılıyor, null: hız bilinmiyor. */
  readonly applying: boolean | null;
};

/** İki boylam arasındaki açısal uzaklık, [0, 180]. */
export function separation(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** orbOverride: tüm açılar için tek orb (transit/progresyon 1°); verilmezse K16 orb tablosu. */
export function findAspects(points: readonly AspectPoint[], options: { includeMinor?: boolean; orbOverride?: number } = {}): Aspect[] {
  const table: Array<[AspectType, { angle: number; orb: number }]> = [
    ...(Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number; orb: number }]>),
    ...(options.includeMinor ? (Object.entries(MINOR_ASPECTS) as Array<[AspectType, { angle: number; orb: number }]>) : []),
  ];
  const out: Aspect[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const p = points[i]!;
      const q = points[j]!;
      const sep = separation(p.longitude, q.longitude);
      let best: Aspect | null = null;
      for (const [type, def] of table) {
        const isMajor = type in MAJOR_ASPECTS;
        const maxOrb = options.orbOverride ?? def.orb + (isMajor && (p.luminary || q.luminary) ? LUMINARY_ORB_BONUS : 0);
        const orb = Math.abs(sep - def.angle);
        if (orb <= maxOrb && (best === null || orb < best.orb)) {
          best = { a: p.key, b: q.key, type, exactAngle: def.angle, orb, maxOrb, applying: applyingOf(p, q, def.angle) };
        }
      }
      if (best) out.push(best);
    }
  }
  return out.sort((x, y) => x.orb - y.orb);
}

/**
 * Kısa bir süre sonra tam açıya olan uzaklık azalıyorsa açı tamlaşıyordur (gerçek hızlar, retro dahil).
 * Sabit noktalar (eksenler) hız 0 ile verilir; iki nokta da hareketsizse (ör. ASC–MC) ya da göreli hız 0 ise belirsiz (null).
 */
export function applyingOf(p: AspectPoint, q: AspectPoint, angle: number): boolean | null {
  if (p.speed === undefined || q.speed === undefined) return null;
  if (p.speed === q.speed) return null;
  // Analitik (anlık) türev: sonlu adım, hızlı Ay'ın tam açıyı adım içinde geçmesiyle yanlış sonuç verebilirdi.
  // delta ∈ (−180, 180]; ayrım = |delta|; d(ayrım)/dt = işaret(delta) · (v_p − v_q). Tam açıdan sapma (ayrım − açı) küçülüyorsa uygulayan.
  let delta = (((p.longitude - q.longitude) % 360) + 360) % 360;
  if (delta > 180) delta -= 360;
  const dev = Math.abs(delta) - angle;
  if (Math.abs(dev) < 1e-9) return null; // tam açı anı: yön tanımsız
  const sign = delta === 0 || Math.abs(delta) === 180 ? null : Math.sign(delta);
  // Kavuşum/karşıt tam sınırında işaret tanımsız; bu durum ancak dev = 0 iken oluşur (yukarıda elendi).
  const rate = (sign ?? 1) * (p.speed - q.speed);
  return dev * rate < 0;
}
