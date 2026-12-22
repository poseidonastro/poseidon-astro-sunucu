import { L } from '../i18n/locale.ts';

/**
 * Doğum yerindeki duvar saati (yerel saat) → UTC anı.
 *
 * IANA saat dilimi veritabanı (tzdb) Node'un ICU'sundan gelir (Node 26.13.1: tzdata 2026e). Bu veritabanı
 * geçmişteki tüm değişiklikleri içerir: yerel ortalama zaman (İstanbul 1880 öncesi +01:55:52), yaz saati
 * uygulamaları, 2016'dan beri Türkiye'de sürekli +03.
 *
 * İki özel durum kullanıcıya açıkça bildirilir, sessizce tahmin edilmez:
 *  - "ambiguous": saatler geri alındığı için bu yerel saat iki kez yaşandı → iki aday döner.
 *  - "nonexistent": saatler ileri alındığı için bu yerel saat hiç yaşanmadı → saat ileri kaydırılmış aday döner.
 */

export type UtcCandidate = { readonly utc: Date; readonly offsetSeconds: number };

export type LocalTimeResolution =
  | {
      readonly ok: true;
      readonly status: 'exact' | 'ambiguous' | 'nonexistent';
      /** Seçilen aday: belirsizde ilk yaşanan (yaz saati), yaşanmamışta ileri kaydırılmış saat. */
      readonly utc: Date;
      readonly offsetSeconds: number;
      /** Belirsiz durumda iki aday (önce yaşanan ilk sırada); diğer durumlarda boş. */
      readonly alternatives: readonly UtcCandidate[];
      /** Standart saat öncesi yerel ortalama zaman (ofset 15 dakikanın katı değil). */
      readonly localMeanTime: boolean;
      readonly warning: string | null;
      readonly tzdbVersion: string;
    }
  | { readonly ok: false; readonly code: 'INVALID_TIME_ZONE' | 'INVALID_INPUT'; readonly message: string };

const TZDB_VERSION = process.versions.tz ?? 'bilinmiyor';

function candidate(z: Temporal.ZonedDateTime): UtcCandidate {
  return { utc: new Date(z.epochMilliseconds), offsetSeconds: z.offsetNanoseconds / 1e9 };
}

/**
 * @param date ISO tarih (YYYY-MM-DD)
 * @param time Yerel saat (HH:MM)
 * @param timeZone IANA adı, ör. Europe/Istanbul
 */
export function resolveLocalTime(date: string, time: string, timeZone: string): LocalTimeResolution {
  let wall: Temporal.PlainDateTime;
  try {
    wall = Temporal.PlainDateTime.from(`${date}T${time}`, { overflow: 'reject' });
  } catch {
    return { ok: false, code: 'INVALID_INPUT', message: L('Tarih veya saat geçersiz.', 'The date or time is not valid.') };
  }
  let earlier: Temporal.ZonedDateTime;
  let later: Temporal.ZonedDateTime;
  try {
    earlier = wall.toZonedDateTime(timeZone, { disambiguation: 'earlier' });
    later = wall.toZonedDateTime(timeZone, { disambiguation: 'later' });
  } catch {
    return { ok: false, code: 'INVALID_TIME_ZONE', message: L('Geçersiz saat dilimi (ör. Europe/Istanbul).', 'The time zone is not valid (e.g. Europe/Istanbul).') };
  }

  const base = { ok: true as const, tzdbVersion: TZDB_VERSION };
  const lmt = (z: Temporal.ZonedDateTime) => (z.offsetNanoseconds / 1e9) % 900 !== 0;

  if (earlier.epochNanoseconds === later.epochNanoseconds) {
    const c = candidate(earlier);
    return {
      ...base,
      status: 'exact',
      ...c,
      alternatives: [],
      localMeanTime: lmt(earlier),
      warning: lmt(earlier) ? L('Bu tarihte standart saat henüz yoktu; doğum yerinin yerel ortalama zamanı kullanıldı.', 'Standard time did not exist yet on this date; the local mean time of the birthplace was used.') : null,
    };
  }

  // Belirsiz saatte her iki aday da aynı duvar saatine döner; yaşanmamış saatte ikisi de kaydırılmış saate döner.
  const isAmbiguous = Temporal.PlainDateTime.compare(earlier.toPlainDateTime(), wall) === 0;
  if (isAmbiguous) {
    return {
      ...base,
      status: 'ambiguous',
      ...candidate(earlier),
      alternatives: [candidate(earlier), candidate(later)],
      localMeanTime: false,
      warning: L('Bu saatte saatler geri alındı; girilen saat o gün iki kez yaşandı. Hangisi olduğunu seçmeniz gerekir.', 'The clocks were set back at this hour, so the time you entered occurred twice that day. You need to choose which one it was.'),
    };
  }
  const shifted = wall.toZonedDateTime(timeZone, { disambiguation: 'compatible' });
  return {
    ...base,
    status: 'nonexistent',
    ...candidate(shifted),
    alternatives: [],
    localMeanTime: false,
    warning: L('Bu saatte saatler ileri alındı; girilen saat o gün hiç yaşanmadı. Saat, ileri alınan süre kadar kaydırılarak hesaplandı; doğum belgesini kontrol edin.', 'The clocks were set forward at this hour, so the time you entered did not occur that day. The time was shifted by the same amount for the calculation; please check the birth certificate.'),
  };
}
