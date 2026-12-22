import { z } from 'zod';
import { L } from '../i18n/locale.ts';

import { BIRTH_TOO_EARLY_MESSAGE, EPHEMERIS_START } from '../astrology/ephemeris-range.ts';
import { calendarDateIn, parseFullDate, type CalendarDate, type FullDateErrorCode } from '../domain/full-date.ts';
import { resolveLocalTime } from '../domain/local-time.ts';
import { normalizeTimeInput, TIME_FORMAT_MESSAGE } from '../domain/time-input.ts';

export const BIRTH_TIME_ACCURACY = ['exact', 'approximate', 'unknown'] as const;

/**
 * 'self': kullanıcının kendisi (en fazla bir). 'other': yakını; "bilgilendirme ve yetki beyanı" zorunlu (avukat görüşü m.2, §7).
 * Beyan, hesap sahibinin ilgili kişiyi bilgilendirdiğini ve bilgilerini paylaşmak için gerekli yetkiye veya izne sahip
 * olduğunu bildirmesidir; ilgili kişinin kendi iradesi olarak kaydedilmez ve öyle adlandırılmaz.
 */
export const PROFILE_SUBJECTS = ['self', 'other'] as const;
export type ProfileSubject = (typeof PROFILE_SUBJECTS)[number];

export const EARLIEST_BIRTH_DATE: CalendarDate = { year: 1800, month: 1, day: 1 };
export const EARLIEST_EVENT_DATE: CalendarDate = { year: 1900, month: 1, day: 1 };

export type FieldError = { readonly field: string; readonly code: string; readonly message: string };

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const ProfileBody = z.object({
  subject: z.enum(PROFILE_SUBJECTS),
  // Yakın profili: kullanıcının onayladığı beyan metninin sürümü (mobile/src/legal/related-person.ts DECLARATION_VERSION;
  // güncel: taslak-3 — taslak, avukat onayı bekliyor). Kendi profilinde gönderilmez. Bilerek yalnızca biçim denetlenir, sürüm
  // listesi değil: mağazadaki eski uygulama sürümleri (taslak-2) profil eklemeye devam eder ve eski sürümle kaydedilmiş
  // profiller (taslak-2, 0007'deki onceki-kayit) geçerli kalır. Hangi metnin onaylandığı sürüm dizesinden izlenir.
  declarationVersion: z.string().regex(/^[0-9A-Za-z._-]{1,32}$/).nullable().default(null),
  // Veri minimizasyonu (§7): etiket serbest metindir (takma ad, "Annem" vb.); gerçek ad veya ad-soyad biçimi aranmaz.
  label: z.string().trim().min(1).max(60),
  birthDate: z.string().max(32),
  // Saat girişi denetimi (29.11.2026, S1): "14.35", "9:30", "1435" gibi yazımlar SS:DD'ye çevrilir (eski uygulama sürümleri
  // dahil); boş metin "saat yok" sayılır. Çevrilemeyen değer olduğu gibi kalır ve aşağıdaki biçim kuralına takılır.
  birthTime: z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? null : normalizeTimeInput(v) ?? v) : v),
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null),
  ),
  birthTimeAccuracy: z.enum(BIRTH_TIME_ACCURACY).default('unknown'),
  birthPlaceName: z.string().trim().min(1).max(200).nullable().default(null),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  timeZone: z.string().max(64).nullable().default(null),
});

export type ProfileInput = {
  readonly subject: ProfileSubject;
  readonly declarationVersion: string | null;
  readonly label: string;
  readonly birthDate: string; // ISO YYYY-MM-DD
  readonly birthTime: string | null;
  readonly birthTimeAccuracy: (typeof BIRTH_TIME_ACCURACY)[number];
  readonly birthPlaceName: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly timeZone: string | null;
};

export type Validated<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] };

function zodErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((i) => {
    const field = i.path.join('.') || 'body';
    if (field === 'birthTime') return { field, code: 'INVALID_TIME', message: L(TIME_FORMAT_MESSAGE, 'Enter the time in 24-hour format, e.g. 14:35 or 14.35.') };
    return { field, code: 'INVALID', message: L('Alan eksik veya geçersiz.', 'This field is missing or invalid.') };
  });
}

function dateError(field: string, code: FullDateErrorCode, message: string): FieldError {
  return { field, code, message };
}

export const UNDERAGE_SELF_MESSAGE = 'Poseidon Astro 18 yaşını doldurmuş kişiler içindir. Kendi profilinizde 18 yaşından küçük bir doğum tarihi kaydedilemez. Bir yakınınız için profil ekliyorsanız profil türü olarak "Yakınım"ı seçin.';
export const UNDERAGE_SELF_MESSAGE_EN = 'You must be at least 18 years old and have reached the age of legal majority in your jurisdiction to use this service. A birth date under 18 can’t be saved in your own profile. If you’re adding a profile for a loved one, choose “A loved one” as the profile type.';

/** YYYY-MM-DD doğum tarihine göre, verilen günde 18 yaşı doldurulmamış mı (18. doğum günü dolmuş sayılır; 29 Şubat → 1 Mart). */
export function isUnder18(birthIso: string, today: CalendarDate): boolean {
  const [y, m, d] = birthIso.split('-').map(Number) as [number, number, number];
  const ty = today.year - 18;
  if (y !== ty) return y > ty;
  if (m !== today.month) return m > today.month;
  return d > today.day;
}

export function validateProfile(body: unknown, now: Date, timeZone: string): Validated<ProfileInput> {
  const parsed = ProfileBody.safeParse(body);
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  const p = parsed.data;
  const errors: FieldError[] = [];

  const date = parseFullDate(p.birthDate, { notBefore: EARLIEST_BIRTH_DATE, notAfter: calendarDateIn(now, timeZone) });
  if (!date.ok) errors.push(dateError('birthDate', date.code, date.message));

  if ((p.birthTime === null) !== (p.birthTimeAccuracy === 'unknown')) {
    errors.push({
      field: 'birthTime',
      code: 'TIME_ACCURACY_MISMATCH',
      message: L('Doğum saati biliniyorsa saat girilmeli; bilinmiyorsa "unknown" seçilmeli.', 'If the birth time is known, enter it; if not, choose "unknown".'),
    });
  }
  if (p.subject === 'other' && p.declarationVersion === null) {
    errors.push({
      field: 'declarationVersion',
      code: 'DECLARATION_REQUIRED',
      // Taslak — avukat onayı bekliyor.
      message: L('Yakınınızın bilgilerini eklemek için bilgilendirme ve yetki beyanını onaylamalısınız.', 'To add a loved one’s details, you need to accept the information notice and authorization declaration.'), // EN: hukuki inceleme bekliyor
    });
  }
  if (p.subject === 'self' && p.declarationVersion !== null) {
    errors.push({ field: 'declarationVersion', code: 'DECLARATION_NOT_ALLOWED', message: L('Kendi profiliniz için beyan gerekmez.', 'No declaration is needed for your own profile.') });
  }
  // Avukat görüşü §7 (29.11.2026, kullanıcı kararı K112): uygulama 18 yaşını doldurmuş kişilere yöneliktir (Kullanım Koşulları
  // m.2). Ölçülü kontrol: "Kendim" profilinde 18 yaşından küçük doğum tarihi kaydedilmez (kimlik doğrulaması yapılmaz).
  // Yakını için ("other") profil bu kurala girmez. Yaş, uygulama saat dilimindeki bugüne göre: 18. doğum günü dahil.
  if (p.subject === 'self' && date.ok && isUnder18(date.iso, calendarDateIn(now, timeZone))) {
    errors.push({ field: 'birthDate', code: 'UNDERAGE_SELF', message: L(UNDERAGE_SELF_MESSAGE, UNDERAGE_SELF_MESSAGE_EN) });
  }
  if ((p.latitude === null) !== (p.longitude === null)) {
    errors.push({ field: 'latitude', code: 'COORDINATES_PAIR', message: L('Enlem ve boylam birlikte girilmeli.', 'Latitude and longitude must be entered together.') });
  }
  // Saat girişi denetimi (29.11.2026, S2): saat, doğum yerinin saat dilimi olmadan UTC'ye çevrilemez; böyle bir profil
  // kaydedilirse bütün saatli hesaplar TIME_ZONE_REQUIRED ile durur ("saat uygulanmıyor"). Yeni kayıt ve güncellemede reddedilir.
  if (p.birthTime !== null && p.timeZone === null) {
    errors.push({
      field: 'timeZone',
      code: 'PLACE_REQUIRED_FOR_TIME',
      message: L('Doğum saati girildiğinde doğum yerini listeden seçin; saat, doğum yerinin saat dilimine göre hesaplanır.', 'When you enter a birth time, choose the birthplace from the list; the time is calculated in the birthplace’s time zone.'),
    });
  }
  if (p.timeZone !== null && !isValidTimeZone(p.timeZone)) {
    errors.push({ field: 'timeZone', code: 'INVALID_TIME_ZONE', message: L('Geçersiz saat dilimi (ör. Europe/Istanbul).', 'Invalid time zone (e.g. Europe/Istanbul).') });
  }

  // Denetim bulgu 19: takvim tarihi 1800'den önce olmasa da doğum anı UTC'de efemeris başlangıcından önce kalabilir (ör.
  // 01.01.1800 03:00 İstanbul = 31.12.1799 UTC; saat bilinmiyorsa Ay aralığı için yerel 00:00 kullanılır). Bu durumda harita
  // hiç hesaplanamaz; kayıt baştan reddedilir. Saat dilimi geçersizse yukarıdaki hata yeterli.
  if (date.ok && !errors.some((e) => e.field === 'timeZone')) {
    const start = resolveLocalTime(date.iso, p.birthTime ?? '00:00', p.timeZone ?? 'UTC');
    if (start.ok && start.utc.getTime() < EPHEMERIS_START) errors.push({ field: 'birthDate', code: 'TOO_EARLY', message: BIRTH_TOO_EARLY_MESSAGE });
  }

  if (errors.length || !date.ok) return { ok: false, errors };
  return { ok: true, value: { ...p, birthDate: date.iso } };
}

