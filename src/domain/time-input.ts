/**
 * Kullanıcının yazdığı saati "SS:DD" (24 saat) biçimine çevirir (saat girişi denetimi, 29.11.2026, S1).
 * Türkiye'de yaygın yazımlar kabul edilir: "14:35", "14.35", "14,35", "14 35", "9:30", "9.30", "1435", "935".
 * Baştaki ve sondaki boşluk silinir. Dakika iki hanelidir ("14:5" belirsiz olduğu için reddedilir).
 * Geçersizse (ör. "24:00", "23:60", harf) null döner.
 *
 * Aynı kural mobil uygulamada da vardır (mobile/src/time-input.ts); iki dosya aynı test tablosuyla korunur.
 */
export function normalizeTimeInput(raw: string): string | null {
  const s = raw.trim();
  const m = /^(\d{1,2})\s*[:.,\s]\s*(\d{2})$/.exec(s) ?? /^(\d{1,2})(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Biçim hatasında kullanıcıya gösterilen metin. */
export const TIME_FORMAT_MESSAGE = 'Saati 24 saat biçiminde yazın, ör. 14:35 veya 14.35.';
