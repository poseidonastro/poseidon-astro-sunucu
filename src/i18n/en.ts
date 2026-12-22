/**
 * İngilizce adlar ve cümle kurma yardımcıları (docs/ingilizce/sozluk.md). Ad tabloları yorum modüllerinde
 * `localized(türkçeTablo, EN_…)` ile kullanılır; anahtarlar makine içindir.
 */
export const EN_PLANET = {
  sun: 'Sun', moon: 'Moon', mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus', neptune: 'Neptune', pluto: 'Pluto',
} as const;
/** Gezegenler + noktalar. Tablo Türkçe tabloyla aynı anahtarları taşımalıysa gerekli anahtarlar `pickKeys` ile seçilir. */
export const EN_POINT = {
  ...EN_PLANET, ascendant: 'Ascendant', descendant: 'Descendant', midheaven: 'MC', ic: 'IC', northNode: 'North Node', southNode: 'South Node', chiron: 'Chiron', lilith: 'Black Moon Lilith',
} as const;
export const EN_SIGN = {
  aries: 'Aries', taurus: 'Taurus', gemini: 'Gemini', cancer: 'Cancer', leo: 'Leo', virgo: 'Virgo', libra: 'Libra', scorpio: 'Scorpio', sagittarius: 'Sagittarius', capricorn: 'Capricorn', aquarius: 'Aquarius', pisces: 'Pisces',
} as const;
/** Minör açılar dahil (ilerletilmiş harita). */
export const EN_ASPECT_ALL = { conjunction: 'conjunction', opposition: 'opposition', square: 'square', trine: 'trine', sextile: 'sextile', semisextile: 'semisextile', semisquare: 'semisquare', sesquiquadrate: 'sesquiquadrate', quincunx: 'quincunx' } as const;
export const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
export const EN_ASPECT = { conjunction: 'conjunction', opposition: 'opposition', square: 'square', trine: 'trine', sextile: 'sextile' } as const;
/** Element ve nitelik anahtarları içerik dosyalarında Türkçe sözcüktür; ekranda bu adlar görünür. */
export const EN_ELEMENT = { ateş: 'fire', toprak: 'earth', hava: 'air', su: 'water' } as const;
export const EN_MODALITY = { öncü: 'cardinal', sabit: 'fixed', değişken: 'mutable' } as const;

export const pickKeys = <T extends object, K extends keyof T>(t: T, keys: readonly K[]): Pick<T, K> => Object.fromEntries(keys.map((k) => [k, t[k]])) as Pick<T, K>;

/** 1st, 2nd, 3rd, 4th, 11th, 21st … */
export const ordinal = (n: number): string => {
  const r = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${r}`;
};
export const houseEn = (n: number | string): string => `${ordinal(Number(n))} house`;

/** [1] → "1st house"; [1, 4, 10] → "1st, 4th, and 10th houses" */
export const housesEn = (ns: readonly number[]): string => (ns.length === 1 ? houseEn(ns[0]!) : `${listEn(ns.map(ordinal))} houses`);

/** "A, B, and C" */
export const listEn = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join('') : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);
/** İyelik: "Mars’s", "the Moon’s". */
export const possessive = (w: string): string => `${w}’s`;

const ARTICLE = /(^|, | and )(Sun|Moon|Ascendant|Descendant|Midheaven|MC|IC|North Node|South Node|Part of Fortune)\b(?![–-]| (?:phase|sign|rising)s?\b)/g;
/** Cümle içinde the alan adlara "the" ekler: "Sun, Moon, and Mars" → "the Sun, the Moon, and Mars". */
export const withThe = (v: string): string => v.replace(ARTICLE, '$1the $2');
/** Her cümlenin ilk harfi büyük (kalıp küçük harfle başlayan bir değişkenle başlayabilir). */
export const capSentences = (s: string): string => s.replace(/(^|[.!?][”)]?\s+|\n)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Yer tutucudan önceki sözcük "the" almayı engelliyor mu: "your {gezegen}", "natal {gezegen}", "transiting {gezegen}", "{yontem} {gezegen}" (yontem: progressed, solar arc). */
const NO_ARTICLE_BEFORE = /(?:[–-]|\b(?:the|your|their|his|her|its|my|a|an|natal|transiting|progressed|solar return|composite|solar arc) |\{(?:yontem|hedef|hedefHarita)\} )$/i;
/**
 * İngilizce kalıp doldurma. `{ad}` değişkenin kendisi ("the" gerekiyorsa eklenir; "{a}–{b}" bileşiğinde ve "your {a}" kalıbında eklenmez),
 * `{ad:in}` iyelik biçimi. Eksik değişkeni çağıranın `get` işlevi hata olarak bildirir.
 */
export function fillEn(tpl: string, get: (key: string) => string): string {
  return capSentences(tpl.replace(/\{(\w+)(?::(\w+))?\}/g, (m: string, k: string, cs: string | undefined, off: number) => {
    // Sayı + "house": sıra biçimi ("the {ev} house" → "the 7th house")
    if (/^\d+$/.test(get(k)) && /^ house\b/.test(tpl.slice(off + m.length))) return ordinal(Number(get(k)));
    const bare = NO_ARTICLE_BEFORE.test(tpl.slice(0, off)) || /^[–-]/.test(tpl.slice(off + m.length));
    const v = bare ? get(k) : withThe(get(k));
    return cs ? possessive(v) : v;
  }));
}
