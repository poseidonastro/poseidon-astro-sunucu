/**
 * Efemeris aralığı (denetim 29.11.2026, bulgu 19). Sunucudaki Swiss Ephemeris dosyaları (ephe/sepl_18.se1, semo_18.se1,
 * seas_18.se1) 1800–2399 dönemini kapsar. Ölçüm (bütün cisimler, düğümler, Lilith ve asteroitler; ikiye bölme):
 * ilk geçerli an 1800-01-01 05:45:02 UTC; sonda asteroitler (seas_18) 2399-12-31 00:00 UTC'ye kadar (ayrı süreçlerde, soğuk ölçüm; Swiss Ephemeris sınırda önbellek durumuna göre farklı sonuç verebildiği için pay bırakıldı). Bu aralığın dışında Swiss Ephemeris veri
 * dosyası yerine yedek yönteme düşer ve `bodyPosition` hata verir (önceden 500 dönüyordu).
 *
 * Uygulama sınırları güvenli payla: doğum anı ≥ EPHEMERIS_START (UTC; profil doğrulaması); sorgulardaki tarihler
 * 02.01.1800 – 30.12.2399, yıllar 1800–2399. Hesap sırasında taramalar (geçiş penceresi, ileri yıl) yine aralığı aşarsa
 * astroloji uçları 422 EPHEMERIS_RANGE döner (routes.ts).
 */
export const EPHEMERIS_START = Date.parse('1800-01-01T06:00:00Z');
export const EPHEMERIS_END = Date.parse('2399-12-31T00:00:00Z');
export const QUERY_MIN_DATE = '1800-01-02';
export const QUERY_MAX_DATE = '2399-12-30';
export const QUERY_MIN_YEAR = 1800;
export const QUERY_MAX_YEAR = 2399;

export const EPHEMERIS_RANGE_MESSAGE = 'Bu tarih hesaplanabilir aralığın dışında. Astrolojik hesaplar 02.01.1800 ile 30.12.2399 arasındaki tarihler için yapılabilir.';
export const BIRTH_TOO_EARLY_MESSAGE = 'Doğum anı hesaplanabilir aralığın dışında: astrolojik hesaplar 1 Ocak 1800 06:00 (UTC) sonrasındaki doğumlar için yapılabilir.';

const DATE_KEYS = ['at', 'date', 'from', 'to', 'baslangic', 'bitis'] as const;
const YEAR_KEYS = ['year'] as const;

/**
 * Sorgudaki tarih/yıl alanlarından biri efemeris aralığının dışındaysa true. Biçimi geçersiz değerler burada değerlendirilmez
 * (uç noktanın şeması 400 döndürür). Tarih (YYYY-MM-DD) ve ISO zaman damgası (ofsetli) desteklenir.
 */
export function queryOutOfRange(query: unknown): boolean {
  if (!query || typeof query !== 'object') return false;
  const q = query as Record<string, unknown>;
  for (const k of DATE_KEYS) {
    const v = q[k];
    if (typeof v !== 'string') continue;
    if (/^\d{4}-\d{2}-\d{2}$/u.test(v)) { if (v < QUERY_MIN_DATE || v > QUERY_MAX_DATE) return true; continue; }
    if (/^[+-]?\d{4,6}-\d{2}-\d{2}T/u.test(v)) {
      const ms = Date.parse(v);
      if (Number.isFinite(ms) && (ms < Date.parse(`${QUERY_MIN_DATE}T00:00:00Z`) || ms > Date.parse(`${QUERY_MAX_DATE}T23:59:59.999Z`))) return true;
    }
  }
  for (const k of YEAR_KEYS) {
    const v = q[k];
    if (typeof v !== 'string' || !/^-?\d{1,6}$/u.test(v)) continue;
    const y = Number(v);
    if (y < QUERY_MIN_YEAR || y > QUERY_MAX_YEAR) return true;
  }
  return false;
}
