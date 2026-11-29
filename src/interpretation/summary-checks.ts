import { certaintyIssues } from './consistency.ts';
import { lowerTr } from './text/normalize.ts';

/**
 * Genel Özet standardı denetimleri (kullanıcı talimatı, 24.11.2026: "Tüm modüllerde Genel Özet standardı").
 * Her modülün testi kendi ürettiği özeti burada denetler:
 *  - uzunluk (kelime) ve paragraf sayısı (§5),
 *  - madde işareti, puan, alt başlık yok (§5),
 *  - kesinlik ve garanti dili yok (§6),
 *  - özette geçen gezegen, burç, ev, açı ve ek terimler aynı yanıtın bölümlerinde de geçer: hesaplanmamış veri üretilmez (§6),
 *  - özet cümleleri bölüm cümlelerinin kopyası değildir (§4),
 *  - farklı girdilerin özetleri kalıp metin olarak aynılaşmaz (§6, sharedSentences).
 * Ayrıca kaynak kodda "Genel Özet" dışındaki özet başlıkları taranır (§3, forbiddenHeadingHits).
 */

export type SummaryIssue = { readonly kod: SummaryIssueCode; readonly mesaj: string };
export type SummaryIssueCode =
  | 'bos' | 'paragraf-sayisi' | 'kelime-az' | 'kelime-fazla' | 'madde' | 'puan' | 'rakam' | 'alt-baslik'
  | 'kesinlik' | 'dayanaksiz-terim' | 'kopya-cumle' | 'yakin-kopya';

export type SummaryOptions = {
  /** Kelime alt sınırı (varsayılan 120). İçerik azsa modül testi daha düşük verir; kelime doldurulmaz. */
  readonly min?: number;
  /** Kelime üst sınırı (varsayılan 180). */
  readonly max?: number;
  /** Paragraf sayısı aralığı (varsayılan 2–3). */
  readonly minParagraphs?: number;
  readonly maxParagraphs?: number;
  /** Rakam serbest mi (numeroloji: "7 sayısı"). Puan biçimleri (%, /10, puan) her durumda yasak. */
  readonly allowDigits?: boolean;
  /** Modüle özgü, kaynakta geçmesi gereken ek terimler (tarot kartı, rune adı, sayı adı...). */
  readonly extraTerms?: readonly string[];
  /** Yakın kopya eşiği: kaynak cümleyle ortak ardışık kelime sayısı (varsayılan 8). */
  readonly nearCopyWords?: number;
};

const SIGNS = ['Koç', 'Boğa', 'İkizler', 'Yengeç', 'Aslan', 'Başak', 'Terazi', 'Akrep', 'Yay', 'Oğlak', 'Kova', 'Balık'];
const PLANETS = ['Güneş', 'Ay', 'Merkür', 'Venüs', 'Mars', 'Jüpiter', 'Satürn', 'Uranüs', 'Neptün', 'Plüton', 'Chiron', 'Lilith', 'Yükselen', 'Ay Düğümü', 'Tepe Noktası'];
/** Açı adları küçük harfle de geçer; "kare" gündelik dilde nadir olduğu için dahil. */
const ASPECTS = ['kavuşum', 'karşıt', 'kare', 'üçgen', 'altmışlık', 'quincunx', 'yarım altmışlık', 'beşte bir', 'yarım kare', 'bir buçuk kare'];
const ORDINALS = ['birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci', 'altıncı', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu', 'on birinci', 'on ikinci'];

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
/** Cümle bölme: sıra sayısı noktası ("5. ev", "Kişi B'nin 7. evinde") cümle sonu sayılmaz. */
const sentences = (s: string) => s.split(/(?<=(?<!\d)[.!?…])\s+/).map((x) => x.trim()).filter(Boolean);
const norm = (s: string) => lowerTr(s).replace(/[’'"“”«».,;:!?…()\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Terim eşleşmesi. Özel adlar (gezegen, burç) büyük harfle ve tam kelime olarak aranır; Türkçede ekleri kesme işaretinden
 * sonra gelir ("Satürn'ün", "Ay’ın"), böylece "Aynı" Ay sayılmaz. Cins adlar (açılar, ek terimler) kelime başında, ekleriyle
 * ("karesi", "üçgeninde") aranır.
 */
function hasTerm(text: string, term: string, caseSensitive: boolean): boolean {
  const tail = caseSensitive ? '(?![\\p{L}])' : '';
  const re = new RegExp(`(^|[^\\p{L}])${esc(caseSensitive ? term : lowerTr(term))}${tail}`, 'u');
  return re.test(caseSensitive ? text : lowerTr(text));
}

/** Metindeki ev numaraları: "1. ev", "10. evde", "birinci ev", "on ikinci evinizde". */
export function houseNumbers(text: string): Set<number> {
  const out = new Set<number>();
  const t = lowerTr(text);
  for (const m of t.matchAll(/(\d{1,2})\s*\.\s*ev/g)) out.add(Number(m[1]));
  // Uzun adlar önce ("on birinci" → 11, "birinci" → 1 değil)
  let rest = t;
  for (let i = ORDINALS.length - 1; i >= 0; i--) {
    const re = new RegExp(`(^|[^\\p{L}])${ORDINALS[i]}\\s+ev`, 'gu');
    if (re.test(rest)) { out.add(i + 1); rest = rest.replace(re, ' '); }
  }
  return out;
}

/** Özette geçen ama kaynak metinlerde hiç geçmeyen astrolojik ya da modüle özgü terimler. */
export function ungroundedTerms(summary: string, sources: readonly string[], extraTerms: readonly string[] = []): string[] {
  const src = sources.join('\n');
  const out: string[] = [];
  for (const t of [...PLANETS, ...SIGNS]) if (hasTerm(summary, t, true) && !hasTerm(src, t, true)) out.push(t);
  for (const t of [...ASPECTS, ...extraTerms]) if (hasTerm(summary, t, false) && !hasTerm(src, t, false)) out.push(t);
  const srcHouses = houseNumbers(src);
  for (const h of houseNumbers(summary)) if (!srcHouses.has(h)) out.push(`${h}. ev`);
  return out;
}

/** İki metnin en uzun ortak ardışık kelime dizisi (normalize edilmiş). */
function longestCommonRun(a: readonly string[], b: readonly string[]): number {
  let best = 0;
  const prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j]! > best) best = prev[j]!;
      diag = tmp;
    }
  }
  return best;
}

/**
 * Genel Özet denetimi. ozet: paragraflar; kaynakMetinler: aynı yanıtta özetin üstünde gösterilen bütün bölüm metinleri.
 * Boş dizi dönerse özet standarda uygundur.
 */
export function checkSummary(ozet: readonly string[], kaynakMetinler: readonly string[], opts: SummaryOptions = {}): SummaryIssue[] {
  const { min = 120, max = 180, minParagraphs = 2, maxParagraphs = 3, allowDigits = false, extraTerms = [], nearCopyWords = 8 } = opts;
  const issues: SummaryIssue[] = [];
  const add = (kod: SummaryIssueCode, mesaj: string) => issues.push({ kod, mesaj });
  const paras = ozet.map((p) => p.trim());
  if (!paras.length || paras.some((p) => !p)) add('bos', 'Özet ya da paragraflarından biri boş.');
  if (paras.length < minParagraphs || paras.length > maxParagraphs) add('paragraf-sayisi', `${paras.length} paragraf (beklenen ${minParagraphs}–${maxParagraphs}).`);
  const all = paras.join('\n\n');
  const n = words(all).length;
  if (n < min) add('kelime-az', `${n} kelime (en az ${min}).`);
  if (n > max) add('kelime-fazla', `${n} kelime (en çok ${max}).`);

  for (const [i, p] of paras.entries()) {
    if (/\n/.test(p) || /^\s*([-•*▪●◦]|\d+[.)])\s/m.test(p)) add('madde', `Paragraf ${i + 1} madde ya da satır listesi içeriyor.`);
    if (/^#|\*\*|__/.test(p) || /^[^.!?]{1,60}:\s/.test(p) || !/[.!?…]$/.test(p)) add('alt-baslik', `Paragraf ${i + 1} alt başlık ya da biçim işareti içeriyor veya cümleyle bitmiyor.`);
    for (const why of certaintyIssues(p)) add('kesinlik', `Paragraf ${i + 1}: ${why}.`);
  }
  if (/%|\/\s*10\b|\/\s*100\b|\bpuan/iu.test(all)) add('puan', 'Puan ya da yüzde biçimi var.');
  if (!allowDigits && /\d/.test(all.replace(/(\d{1,2})\s*\.\s*ev/g, ''))) add('rakam', 'Özette rakam var (ev numarası dışında).');

  for (const t of ungroundedTerms(all, kaynakMetinler, extraTerms)) add('dayanaksiz-terim', `"${t}" özette geçiyor ama sayfadaki yorumlarda yok.`);

  const srcSentences = kaynakMetinler.flatMap(sentences).map((s) => words(norm(s)));
  const srcSet = new Set(srcSentences.map((w) => w.join(' ')).filter((k) => k.split(' ').length >= 5));
  for (const s of sentences(all)) {
    const w = words(norm(s));
    if (w.length < 5) continue;
    if (srcSet.has(w.join(' '))) { add('kopya-cumle', `Kaynak cümlesinin aynısı: "${s.slice(0, 80)}"`); continue; }
    const run = Math.max(0, ...srcSentences.map((x) => longestCommonRun(w, x)));
    if (run >= nearCopyWords) add('yakin-kopya', `Kaynakla ${run} ardışık kelime ortak: "${s.slice(0, 80)}"`);
  }
  return issues;
}

/**
 * Kalıp metin denetimi: farklı girdilerden (profil, tarih, açılım) üretilen özetlerde ortak cümleler.
 * oran: bir cümlenin geçtiği özet sayısı / toplam özet. Bağlaç niteliğindeki kısa cümleler (minWords altı) sayılmaz.
 */
export function sharedSentences(ozetler: ReadonlyArray<readonly string[]>, minWords = 6): Array<{ cumle: string; oran: number }> {
  const count = new Map<string, number>();
  for (const o of ozetler) {
    const uniq = new Set(o.flatMap(sentences).map(norm).filter((s) => words(s).length >= minWords));
    for (const s of uniq) count.set(s, (count.get(s) ?? 0) + 1);
  }
  return [...count.entries()].filter(([, c]) => c > 1).map(([cumle, c]) => ({ cumle, oran: c / ozetler.length })).sort((a, b) => b.oran - a.oran);
}

/** §3: "Genel Özet" yerine kullanılmaması gereken özet başlıkları. */
export const FORBIDDEN_SUMMARY_HEADINGS = [
  'Günün Sonucu', 'Sonuç', 'Genel Sonuç', 'Genel Değerlendirme', 'Analiz Özeti', 'Son Değerlendirme', 'Genel Yorum', 'Genel Sentez', 'Bu alanın sentezi',
] as const;

/**
 * Kaynak metinde başlık olarak kullanılan yasak özet başlıkları: tırnak içinde ya da JSX metni olarak tek başına duran
 * (yorum satırı ve cümle içi kullanım sayılmaz). Büyük-küçük harf duyarsız (Türkçe).
 */
export function forbiddenHeadingHits(source: string): Array<{ satir: number; baslik: string }> {
  const out: Array<{ satir: number; baslik: string }> = [];
  const alts = FORBIDDEN_SUMMARY_HEADINGS.map((h) => esc(lowerTr(h))).join('|');
  const re = new RegExp(`(['"\`>])\\s*(${alts})\\s*(['"\`<])`, 'u');
  source.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    const m = re.exec(lowerTr(line));
    if (m) out.push({ satir: i + 1, baslik: m[2]! });
  });
  return out;
}
