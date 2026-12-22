import { createHash } from 'node:crypto';

import { capSentences, fillEn, listEn } from '../../i18n/en.ts';
import { isEn, L } from '../../i18n/locale.ts';

/**
 * Genel Özet (talimat: "Tüm modüllerde Genel Özet standardı"). Kurala dayalı, aynı istekte üretilir; ayrı yapay zekâ isteği
 * ve ek maliyet yok. Sayfadaki yorumların sentezi: her cümle, aynı yanıtta gösterilen bir göstergeden kurulur
 * (sayfada olmayan veri kullanılmaz). Başlık her yerde "Genel Özet"tir; istemci sabit başlığı kendisi yazar.
 *
 * Biçim: 2–3 paragraf, madde, puan ya da alt başlık yok. İçerik yeterliyse 120–180 kelime; az göstergeli sayfalarda
 * kelime doldurulmaz (daha kısa kalır).
 */
export const genelOzetTitle = () => L('Genel Özet', 'Overview');
export const GENEL_OZET_VERSION = '1.0.0';

export type GenelOzet = { readonly paragraflar: readonly string[] };

/**
 * Tohumlu seçim ve kalıp doldurma: aynı girdi aynı metni verir; değişken eksikse hata (sessiz "undefined" yok).
 * Tohum yalnız kişinin verisinden kurulur, kütüphane sürümünü içermez: kütüphaneye yeni bir kalıp eklemek, başka modüllerin
 * özetlerinde seçilen varyantları değiştirmez.
 */
export function summaryWriter(seedParts: readonly string[]) {
  const seed = createHash('sha256').update(['genel-ozet', GENEL_OZET_VERSION, ...seedParts].join('|')).digest();
  let salt = 0;
  const pick = (v: readonly string[]): string => v[seed[salt++ % seed.length]! % v.length]!;
  const fill = (tpl: string, vars: Readonly<Record<string, string>>): string => {
    const get = (k: string) => {
      const v = vars[k];
      if (v === undefined) throw new Error(`Genel Özet kalıbında eksik değişken: ${k}`);
      return v;
    };
    return isEn() ? fillEn(tpl, get) : tpl.replace(/\{(\w+)\}/g, (_, k: string) => get(k));
  };
  const say = (variants: readonly string[], vars: Readonly<Record<string, string>> = {}) => fill(pick(variants), vars);
  return { pick, fill, say };
}

export const wordCount = (paragraphs: readonly string[]): number => paragraphs.join(' ').split(/\s+/).filter(Boolean).length;

/**
 * Cümle düzeltmesi (rakip analizi 15.12.2026): açı adı zaten "karşıt açı" iken kalıptaki "açısı" ikinci kez yazılmaz
 * ("karşıt açı açısı" → "karşıt açı", "açısıyla" → "açıyla"); değişkenle başlayan kalıp büyük harfle başlar.
 */
const EK: Readonly<Record<string, string>> = { açısı: 'açı', açısıyla: 'açıyla', açısının: 'açının', açısından: 'açıdan', açısında: 'açıda', açısını: 'açıyı', açısına: 'açıya' };
export const sentenceTr = (s: string): string => {
  if (isEn()) return capSentences(s);
  const t = s.replace(/karşıt açı (açısı\p{L}*)/gu, (_, w: string) => `karşıt ${EK[w] ?? w}`);
  return t.charAt(0).toLocaleUpperCase('tr') + t.slice(1);
};

/** Boş paragrafları atar; en fazla üç paragraf. */
export const paragraphs = (...ps: Array<ReadonlyArray<string | null | undefined>>): string[] =>
  ps.map((p) => p.filter((x): x is string => !!x).map(sentenceTr).join(' ')).filter(Boolean).slice(0, 3);

/** Aynı içerik İngilizcede daha çok sözcük tutar (artikel ve edatlar ayrı yazılır); sınır buna göre geniştir. */
export const summaryMaxWords = (): number => L(180, 240);

/**
 * Üst sınır (180 kelime) aşılırsa isteğe bağlı cümleler verilen öncelik sırasıyla (ilk önce düşen) çıkarılır.
 * Zorunlu cümleler (giriş, kapanış) hiç çıkarılmaz. Gruplar paragraf adaylarıdır.
 */
export function fitSummary(groups: ReadonlyArray<ReadonlyArray<string | null | undefined>>, optional: ReadonlyArray<string | null | undefined>, max = summaryMaxWords()): string[][] {
  const drop = new Set<string>();
  const current = () => groups.map((g) => g.filter((x): x is string => !!x && !drop.has(x)));
  for (const o of optional) {
    if (wordCount(current().flat()) <= max) break;
    if (o) drop.add(o);
  }
  return current();
}

const BIR = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const ON = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
/** Özette rakam kullanılmaz (talimat: puan ve sayısal döküm yok): sayılar yazıyla (0–99); daha büyüğü "yüzden fazla". */
const EN_BIR = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_ON = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export const sayiYazi = (n: number): string => {
  if (isEn()) {
    if (!Number.isInteger(n) || n < 0 || n > 99) return 'more than a hundred';
    if (n < 20) return EN_BIR[n]!;
    return n % 10 ? `${EN_ON[Math.floor(n / 10)]}-${EN_BIR[n % 10]}` : EN_ON[n / 10]!;
  }
  if (!Number.isInteger(n) || n < 0 || n > 99) return 'yüzden fazla';
  if (n < 10) return BIR[n]!;
  return n % 10 ? `${ON[Math.floor(n / 10)]} ${BIR[n % 10]}` : ON[n / 10]!;
};

/** "a, b ve c" */
export const listTr = (xs: readonly string[]): string => isEn() ? listEn(xs) : (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}`);
