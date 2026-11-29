/** Tropikal burç kuşağı (K16). Anahtarlar makine içindir; Türkçe adlar istemcide gösterilir. */
export const SIGNS = [
  'aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo',
  'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces',
] as const;
export type Sign = (typeof SIGNS)[number];

export type ZodiacPosition = {
  readonly sign: Sign;
  /** Burç içindeki derece, [0, 30). */
  readonly degreeInSign: number;
};

export function zodiacOf(longitude: number): ZodiacPosition {
  const lon = ((longitude % 360) + 360) % 360;
  const index = Math.floor(lon / 30);
  return { sign: SIGNS[index]!, degreeInSign: lon - index * 30 };
}

/**
 * Boylamın hangi evde olduğunu bulur (1–12). Ev başlangıçları sırayla verilir; ev, başlangıcından
 * bir sonraki evin başlangıcına kadar sürer (360°'yi geçen evler dahil).
 */
export function houseOf(longitude: number, cusps: readonly number[]): number {
  if (cusps.length !== 12) throw new Error('12 ev başlangıcı gerekli');
  const lon = ((longitude % 360) + 360) % 360;
  for (let i = 0; i < 12; i++) {
    const start = cusps[i]!;
    const end = cusps[(i + 1) % 12]!;
    const span = (end - start + 360) % 360;
    const offset = (lon - start + 360) % 360;
    if (offset < span) return i + 1;
  }
  return 12; // sayısal sınır durumu
}
