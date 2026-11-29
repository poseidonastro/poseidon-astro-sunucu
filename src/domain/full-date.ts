/**
 * Gün, ay ve yılın ÜÇÜNÜ BİRDEN zorunlu tutan tarih ayrıştırıcısı.
 *
 * Değişmez ürün kuralı (CLAUDE.md): rektifikasyon olay tarihleri gün + ay + yıl
 * içermelidir. Yalnızca "ay + yıl" veya yalnızca "yıl" kabul edilmez.
 *
 * Desteklenen girişler:
 *  - GG.AA.YYYY, GG/AA/YYYY, GG-AA-YYYY (gün ve ay tek haneli olabilir)
 *  - YYYY-AA-GG (ISO 8601 takvim tarihi; API istemcileri için)
 *
 * Tarih bir takvim günüdür; saat dilimi içermez. Saat ve saat dilimi dönüşümü
 * hesaplama motorunun işidir (Faz 2).
 */

export type CalendarDate = {
  readonly year: number;
  readonly month: number; // 1-12
  readonly day: number; // 1-31
};

export type FullDateErrorCode =
  | 'EMPTY'
  | 'PARTIAL_DATE'
  | 'INVALID_FORMAT'
  | 'INVALID_MONTH'
  | 'INVALID_DAY'
  | 'TOO_EARLY'
  | 'TOO_LATE';

export type FullDateResult =
  | { readonly ok: true; readonly date: CalendarDate; readonly iso: string }
  | { readonly ok: false; readonly code: FullDateErrorCode; readonly message: string };

export type FullDateBounds = {
  readonly notBefore?: CalendarDate;
  readonly notAfter?: CalendarDate;
};

export const FULL_DATE_FORMAT_HINT = 'GG.AA.YYYY';

const DMY = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_YEAR_ONLY = /^(\d{1,2}[./-]\d{4}|\d{4}[./-]\d{1,2})$/;
const YEAR_ONLY = /^\d{4}$/;

function fail(code: FullDateErrorCode, message: string): FullDateResult {
  return { ok: false, code, message };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function toIsoDate(d: CalendarDate): string {
  return `${String(d.year).padStart(4, '0')}-${pad2(d.month)}-${pad2(d.day)}`;
}

/** Kullanıcıya gösterim biçimi: GG.AA.YYYY */
export function formatTurkish(d: CalendarDate): string {
  return `${pad2(d.day)}.${pad2(d.month)}.${d.year}`;
}

export function compareDates(a: CalendarDate, b: CalendarDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

/** Bir anın verilen IANA saat dilimindeki takvim günü (ör. bugün, Europe/Istanbul). */
export function calendarDateIn(instant: Date, timeZone: string): CalendarDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

function isRealDate(year: number, month: number, day: number): boolean {
  if (day < 1) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function parseFullDate(input: string, bounds: FullDateBounds = {}): FullDateResult {
  const text = input.trim();

  if (text === '') {
    return fail('EMPTY', `Tarih gerekli. Gün, ay ve yılı ${FULL_DATE_FORMAT_HINT} biçiminde girin.`);
  }

  if (MONTH_YEAR_ONLY.test(text) || YEAR_ONLY.test(text)) {
    return fail(
      'PARTIAL_DATE',
      `Yalnızca ay ve yıl (veya yalnızca yıl) kabul edilmez. Lütfen günü de girin (${FULL_DATE_FORMAT_HINT}).`,
    );
  }

  let year: number;
  let month: number;
  let day: number;

  const iso = ISO.exec(text);
  const dmy = DMY.exec(text);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
  } else {
    return fail('INVALID_FORMAT', 'Geçersiz tarih biçimi. Örnek: 14.03.2015');
  }

  if (month < 1 || month > 12) {
    return fail('INVALID_MONTH', 'Ay 1 ile 12 arasında olmalıdır.');
  }
  if (!isRealDate(year, month, day)) {
    return fail('INVALID_DAY', 'Bu ayda böyle bir gün bulunmuyor.');
  }

  const date: CalendarDate = { year, month, day };

  if (bounds.notBefore && compareDates(date, bounds.notBefore) < 0) {
    return fail('TOO_EARLY', `Tarih ${formatTurkish(bounds.notBefore)} tarihinden önce olamaz.`);
  }
  if (bounds.notAfter && compareDates(date, bounds.notAfter) > 0) {
    return fail('TOO_LATE', `Tarih ${formatTurkish(bounds.notAfter)} tarihinden sonra olamaz.`);
  }

  return { ok: true, date, iso: toIsoDate(date) };
}
