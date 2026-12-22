import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { localized } from '../i18n/locale.ts';
import { readEnOverlay } from './content.ts';
import { FORBIDDEN } from './transformation-content.ts';

/**
 * Vedik numeroloji kullanıcı metinleri (K99, K100): content/numeroloji/vedik/sayilar.json ve bilesik.json.
 * İç bilgi tabanından (content/numeroloji/kaynak/johari-*.json) özgün yazılır; kitap metni kopyalanmaz, kaynak atfı yok (K93).
 * Kullanıcıya görünen terimler: "Doğum günü sayısı" (kitapta psychic number; "psişik" kelimesi yasaklı), "Kader sayısı", "Yıl sayısı".
 * Kitabın kendi içinde çelişen bilgileri kesin dille yazılmaz (K100).
 */

export const VEDIC_CONTENT_DIR = new URL('../../content/numeroloji/vedik/', import.meta.url);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const W = (min: number, max: number) => z.string().refine((s) => words(s) >= min && words(s) <= max, { message: `${min}–${max} kelime olmalı` });
const N9 = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const keyed = <V extends z.ZodType>(keys: readonly string[], v: V) => z.object(Object.fromEntries(keys.map((k) => [k, v])) as Record<string, V>).strict();

export const VedicNumberText = z.object({
  /** Dayanak: iç bilgi tabanındaki alanlar (denetim için; kullanıcıya gösterilmez). */
  dayanak: z.array(z.string()).min(1),
  /** Sayının gezegen sembolizmi (Vedik eşleşme). */
  gezegen: W(70, 150),
  /** Doğum günü sayısı (kitapta "psychic number"): kişilik ve günlük ifade. Uzun (K100). */
  dogumGunu: W(220, 400),
  /** Kader sayısı (tam tarih): yaşam yönü. Uzun (K100). */
  kader: W(180, 340),
  /** Dikkat ve gelişim alanları (kitaptaki önlemlerden, yapıcı dille). */
  gelisim: W(100, 200),
  takvim: z.object({
    gunler: W(35, 90),
    renkler: W(25, 80),
    donemler: W(35, 110),
    iyiYaslar: W(25, 80),
  }).strict(),
  /** Bu doğum günü sayısının 1–9 doğum günü sayılarıyla ilişkisi (bu sayının bakışından; iki bölüm çelişiyorsa dengeli). */
  iliskiler: keyed(N9, W(70, 150)),
  /** Yıl sayısı bu sayı olduğunda yılın teması. */
  yil: W(130, 240),
  /**
   * Denetim 06.12.2026 (bulgu 2): gruptaki tek bir güne ait cümleler. Yalnız kişinin doğduğu günün cümlesi doğum günü metnine
   * eklenir; diğer günler gösterilmez ("Ayın 29'unda doğanlar …, 20'sinde doğanlar …" sözlük kipi yerine).
   */
  gunNotlari: z.record(z.string().regex(/^([1-9]|[12][0-9]|3[01])$/), W(8, 60)).optional(),
  /**
   * Kader metninde doğum günü sayısına (ve isteğe bağlı doğum haftası gününe, getUTCDay: Pazar 0) bağlı cümleler. Yalnız
   * koşulu sağlayan cümle kader metninin sonuna eklenir; "{dg}" hesaplanan doğum günü sayısıyla değiştirilir.
   */
  kaderKosullu: z.array(z.object({
    dogumGunu: z.array(z.number().int().min(1).max(9)).min(1),
    haftaGunu: z.number().int().min(0).max(6).optional(),
    metin: W(8, 60),
  }).strict()).optional(),
}).strict();
export const VedicNumbersFile = z.object({ aciklama: z.string(), sayilar: keyed(N9, VedicNumberText) }).strict();

const D = Array.from({ length: 22 }, (_, i) => String(i + 10));
export const VedicCompoundFile = z.object({
  aciklama: z.string(),
  /** Bileşik doğum günleri 10–31. */
  bilesik: keyed(D, z.object({ dayanak: z.array(z.string()).min(1), metin: W(70, 170) }).strict()),
}).strict();

const AGE_SUFFIX = '(ı|ın|ında|ından|lar|ları|larda|lardan|larında|larından|larınız\\p{L}*)?(?!\\p{L})';
/** "kırklı yaşlar", "otuzlu yaşlarında". */
const AGE_BAND = `(yirmili|otuzlu|kırklı|ellili|altmışlı|yetmişli) yaş${AGE_SUFFIX}`;
/** "yaşından sonra", "35 yaş", "kırklı yaşlar". */
const AGE = `(?<!\\p{L})yaş${AGE_SUFFIX}`;
const MONEY = '(?<!\\p{L})(maddi|servet\\p{L}*|zengin\\p{L}*|refah\\p{L}*|para(lar|nız|yı|ya|da|dan|nın|sal)?(?!\\p{L}))';

/** Ek yasaklar: "psişik" zaten FORBIDDEN'da; Vedik katmana özgü olarak gezegen kehaneti, taş/mantra, sağlık önerisi. */
const EXTRA: ReadonlyArray<readonly [RegExp, string]> = [
  // Kelime başı sınırı: "misafir", "kazanç" gibi masum kelimeler yakalanmaz.
  [/(?<!\p{L})(mantra|yantra|tanrı|tanrıça|ibadet|oruç|değerli taş|yakut|elmas|zümrüt|safir|inci tak|taş tak)/iu, 'ritüel/taş önerisi (iç not)'],
  [/(?<!\p{L})(kaza(?!n)|intihar|hapis|zehir|ameliyat|tedavi|ilaç|teşhis|hamile|gebelik|kısırlık)/iu, 'sağlık/kaza/kehanet (iç not)'],
  [/(acak|ecek)(sınız|siniz|sın|sin|tır|tir)\b/iu, 'kesin gelecek bildirimi'],
  [/kesinlikle|mutlaka|asla (olmaz|başaramaz)|her zaman (başarısız|mutsuz)/iu, 'kesinlik dili'],
  [/en (uğursuz|şanssız|talihsiz)|uğursuz|talihsiz/iu, 'korku/uğursuzluk dili'],
  // Denetim 29.11.2026 (bulgu 5): şans ve zamanlama dili. Kelime başı sınırıyla: "şans" kökünün tüm çekimleri (şanslı,
  // şansınız, şanssız…) yasak; yalnız "şanson" (şarkı türü) muaf. "uğurlu" yasak; "uğurluyor" (uğurlamak fiili) muaf.
  [/(?<!\p{L})(şans(?!on)|uğurlu(?!yor)|elveriş(li|siz))/iu, 'şans/uğur/elverişli zaman dili'],
  // Finans/hukuk zamanlaması. "sözleşmeli" (çalışma statüsü: sözleşmeli personel) muaf: tarih/zamanlama önerisi taşımaz.
  // "yatırım" kökü (yatırımcı, yatırımlar) yasak; "yatırmak" fiili ve "yatıştırmak" eşleşmez.
  [/(?<!\p{L})(yatırım|sözleşme(?!li))/iu, 'yatırım/sözleşme zamanlaması'],
  // Denetim takibi: yaşa bağlı servet tahmini ("maddi rahatlığın kırklı yaşlardan sonra belirginleştiği"). Aynı cümle içinde
  // (80 karakter) onlu yaş dilimi + maddi/servet/zenginlik/refah/para ya da maddi rahatlık/refah/istikrar + yaş. "yaşam", "yaşıt",
  // "parça", "paralel" eşleşmez: yaş ve para yalnız sayılan eklerle, kelime sınırıyla aranır.
  [new RegExp(`(?<!\\p{L})${AGE_BAND}[^.!?]{0,80}${MONEY}|${MONEY}[^.!?]{0,80}(?<!\\p{L})${AGE_BAND}`, 'iu'), 'yaşa bağlı servet tahmini'],
  [new RegExp(`(?<!\\p{L})maddi (rahatl|refah|istikrar|güç)\\p{L}*[^.!?]{0,80}${AGE}|${AGE}[^.!?]{0,80}(?<!\\p{L})maddi (rahatl|refah|istikrar|güç)`, 'iu'), 'yaşa bağlı servet tahmini'],
  [/Johari|Harish|Vedik meydan|Vedik kare/iu, 'kaynak/kitap atfı'],
];

/**
 * Denetim 06.12.2026 (bulgu 2): sözlük kipi. Sistem doğum günü, kader ve yıl sayısını hesapladığı için metin bunları koşul olarak
 * yazmaz ("… doğduysanız", "Yıl sayınız 7 ise"); Vedik bölümde hesaplanmayan isim sayısı anılmaz; iki dallı "uyumluysa/uyumsuzsa"
 * cümlesi kurulmaz (geçerli dal kaderKosullu ile seçilir).
 */
const PERSONAL: ReadonlyArray<readonly [RegExp, string]> = [
  [/doğduysanız/iu, 'koşul kipi: değer hesaplı'],
  [/(yıl|kader|doğum günü) sayınız \d+ ise/iu, 'koşul kipi: değer hesaplı'],
  [/isim sayı|isminizdeki/iu, 'Vedik bölümde hesaplanmayan isim sayısı'],
  [/uyumluysa|uyumsuzsa|uyumsuz olduğunda/iu, 'iki dallı koşul'],
];

/**
 * Denetim 06.12.2026 (bulgu 1): Vedik ilişki metinleri ilişkiye uygunluk hükmü vermez ve ilişki türü varsaymaz (tür, kullanıcının
 * seçimi olarak giriş cümlesinde ayrıca anılır). Testler hem içeriği hem uç noktanın her ilişki türündeki yanıtını bununla tarar.
 */
export const RELATION_VERDICT: ReadonlyArray<readonly [RegExp, string]> = [
  [/eşleşme/iu, 'eşleşme hükmü'],
  [/(?<!\p{L})(ideal|uygun|uyumlu|uyumsuz)(?!\p{L})/iu, 'uygunluk hükmü'],
  [/önerilir|önerilmez|tavsiye edil|düzeyinde tut|temkinli olma/iu, 'ilişkiyi sürdürme/sınırlama önerisi'],
  [/(?<!\p{L})(evlilik|romanti|arkadaşlık|dostluk|iş ortaklığı|hayat ortaklığı|hayat arkadaşı|aile|eş adayı|sevgili)/iu, 'ilişki türü varsayımı'],
  // Denetim 06.12.2026-2 (bulgu 4): aynı metin romantik, evlilik, arkadaşlık, aile ve iş türlerinde gösterilir. İlişkinin gidişatına
  // dair (çoğu olumsuz) öngörü, kişileri sıfatla etiketleme ve yalnız iş ilişkisine uyan bağlam yazılmaz.
  [/(?<!\p{L})(zamanla|uzun vadede|uzun soluklu|ileride|ilerleyen|sonunda|doğabilir|dönüşebilir|kayıtsız\p{L}*|ilgisiz\p{L}*|sürtüşme\p{L}*|zarar\p{L}*|yıprat\p{L}*|tüketen)(?!\p{L})/iu, 'ilişkinin gidişatına dair öngörü'],
  [/(?<!\p{L})(ikiniz de|ikinizin de|her ikiniz)(?!\p{L})|(?<!\p{L})(\p{L}+(lı|li|lu|lü|sız|siz|suz|süz)(sınız|siniz|sunuz|sünüz)|birisiniz|çalışkansınız)(?!\p{L})|(?<!\p{L})(doğanız|yapınız|mizacınız|karakteriniz)(?!\p{L})/iu, 'kişiyi etiketleme'],
  [/(?<!\p{L})(ortak iş\p{L}*|iş yürüt\p{L}*|birlikte iş|ekip\p{L}*|toplum yararına|toplumsal (iş|amaç|dava|hedef)\p{L}*|getiri\p{L}*|kâr\p{L}*|üretim gücü|yetki\p{L}*)(?!\p{L})/iu, 'yalnız iş ilişkisine uyan bağlam'],
];

export function checkVedicTexts(obj: unknown): string[] {
  const texts: Array<[string, string]> = [];
  const walk = (k: string, v: unknown) => {
    if (typeof v === 'string') texts.push([k, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${k}[${i}]`, x));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) if (kk !== 'dayanak' && kk !== 'aciklama') walk(k ? `${k}.${kk}` : kk, vv);
  };
  walk('', obj);
  const issues: string[] = [];
  for (const [k, t] of texts) for (const [re, why] of [...FORBIDDEN, ...EXTRA, ...PERSONAL]) if (re.test(t)) issues.push(`${k}: ${why} → "${t.match(re)?.[0]}"`);
  // İlişki metinleri (iliskiler.*): ilişki türünden bağımsız ve hükümsüz yazılır (denetim 06.12.2026 bulgu 1).
  for (const [k, t] of texts) if (/\.iliskiler\.\d$/.test(k)) for (const [re, why] of RELATION_VERDICT) if (re.test(t)) issues.push(`${k}: ${why} → "${t.match(re)?.[0]}"`);
  for (const [k, t] of texts) for (const s of t.split(/(?<=[.!?])\s+/)) if (s && !/^[\p{Lu}"'(«0-9]/u.test(s)) issues.push(`${k}: küçük harfle başlayan cümle → "${s.slice(0, 40)}"`);
  const seen = new Map<string, string>();
  for (const [k, t] of texts) for (const s of t.split(/(?<=[.!?])\s+/).map((x) => x.trim().toLocaleLowerCase('tr-TR')).filter((x) => x.split(/\s+/).length >= 6)) {
    if (seen.has(s)) issues.push(`tekrar eden cümle: ${seen.get(s)} ve ${k}`);
    else seen.set(s, k);
  }
  return issues;
}

export type VedicLibrary = { readonly sayilar: z.infer<typeof VedicNumbersFile>['sayilar']; readonly bilesik: z.infer<typeof VedicCompoundFile>['bilesik']; readonly version: string };

export function loadVedicLibrary(dir: URL = VEDIC_CONTENT_DIR): VedicLibrary {
  const fa = new URL('sayilar.json', dir), fb = new URL('bilesik.json', dir);
  const a = readFileSync(fa, 'utf8');
  const b = readFileSync(fb, 'utf8');
  const oa = JSON.parse(a) as unknown, ob = JSON.parse(b) as unknown;
  const sayilarTr = VedicNumbersFile.parse(oa).sayilar;
  const bilesikTr = VedicCompoundFile.parse(ob).bilesik;
  // İngilizce bindirme (content/en/numeroloji/vedik/); yoksa Türkçe. Sürüm yalnız Türkçeden.
  const ea = readEnOverlay(fa, oa), eb = readEnOverlay(fb, ob);
  const sayilar = localized(sayilarTr, ea === null ? sayilarTr : VedicNumbersFile.parse(ea).sayilar);
  const bilesik = localized(bilesikTr, eb === null ? bilesikTr : VedicCompoundFile.parse(eb).bilesik);
  return { sayilar, bilesik, version: createHash('sha256').update(a).update(b).digest('hex').slice(0, 12) };
}
/**
 * Komut satırı (yazarlar için): node src/numerology/vedic-content.ts <parça.json> [sayilar|bilesik]
 * Parça dosyası: { "sayilar": { "1": {...}, ... } } (yalnız yazılan sayılar) ya da { "bilesik": { "10": {...}, ... } }.
 */
if (process.argv[1]?.endsWith('vedic-content.ts') && process.argv[2]) {
  const raw = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Record<string, unknown>;
  const errs: string[] = [];
  if (raw.sayilar) {
    for (const [k, v] of Object.entries(raw.sayilar as Record<string, unknown>)) {
      const r = VedicNumberText.safeParse(v);
      if (!r.success) errs.push(...r.error.issues.map((i) => `sayilar.${k}.${i.path.join('.')}: ${i.message}`));
    }
  }
  if (raw.bilesik) {
    for (const [k, v] of Object.entries(raw.bilesik as Record<string, unknown>)) {
      const r = z.object({ dayanak: z.array(z.string()).min(1), metin: W(70, 170) }).strict().safeParse(v);
      if (!r.success) errs.push(...r.error.issues.map((i) => `bilesik.${k}.${i.path.join('.')}: ${i.message}`));
    }
  }
  errs.push(...checkVedicTexts({ sayilar: raw.sayilar, bilesik: raw.bilesik }));
  const total = JSON.stringify(raw).split(/\s+/).length;
  console.log(errs.length ? errs.join('\n') : `TAMAM (~${total} kelime)`);
  process.exitCode = errs.length ? 1 : 0;
}
