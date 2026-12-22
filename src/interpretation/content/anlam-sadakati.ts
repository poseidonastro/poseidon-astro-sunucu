import { readFileSync } from 'node:fs';

import { normalizeQuestion } from '../text/normalize.ts';

/**
 * Kart anlam sadakati denetimi (talimat kart-anlam-sadakati.md §2.3, 05.12.2026). Tarot ve rune anlam metinlerinde:
 * 1. anahtar kavram: her metin kartın düz ya da ters anahtar kavramlarından (ya da kitabın anahtar listesinden) birini kök düzeyinde taşır;
 * 2. benzerlik: aynı alan ve yöndeki iki kartın metinleri birbirine benzemez (sözcük kümesi Jaccard < 0,5);
 * 3. yön: kitabın düz anahtar kavramı yalnız ters metinlerde geçemez;
 * 4. genel öğüt kalıbı: her karta uyabilecek kalıp bitişler ("gözden geçirmeye davet eder") kullanılmaz.
 */

type Dir = 'duz' | 'ters';
type CardJson = {
  readonly id: string; readonly ad: string;
  readonly anahtar: Readonly<Partial<Record<Dir, readonly string[]>>>;
  /** Yön bağımsız runelerde ters anlam yoktur. */
  readonly anlam: Readonly<Partial<Record<Dir, Readonly<Record<string, string>>>>>;
};
type BookCard = { readonly id: string; readonly alanlar: { readonly anahtar?: { readonly deger: readonly string[]; readonly durum: string } } };

const FILES = [
  'tarot/kartlar/buyuk-arkana-00-10.json', 'tarot/kartlar/buyuk-arkana-11-21.json', 'tarot/kartlar/kucuk-arkana-asalar.json',
  'tarot/kartlar/kucuk-arkana-kiliclar.json', 'tarot/kartlar/kucuk-arkana-kupalar.json', 'tarot/kartlar/kucuk-arkana-tilsimlar.json',
  'rune/kartlar/runler-01-12.json', 'rune/kartlar/runler-13-24.json',
];
const read = <T>(rel: string): T => JSON.parse(readFileSync(new URL(`../../../content/${rel}`, import.meta.url), 'utf8')) as T;
export type Dil = 'tr' | 'en';

/** Her karta uyabilecek genel öğüt kalıpları (denetimde "genel" sayılan metinlerin ortak bitişleri). */
export const GENEL_KALIP: readonly RegExp[] = [
  /\bgozden gecirmeye davet\w*/, /\bdikkatli olmayi hatirlat\w*/, /\bkucuk adimlarla\b/, /\bdengeyi gozetmeye davet\w*/,
  /\bkendinize zaman tanima\w* hatirlat\w*/, /\bsabirli olmaya davet\w*/,
];

/** İngilizce karşılıklar (İngilizce sürüm, koordinatör notu 1): aynı kalıpların İngilizce söyleyişleri. */
export const GENEL_KALIP_EN: readonly RegExp[] = [
  /\binvites? you to (?:review|reconsider|look again)\w*/, /\breminds? you to be careful\b/, /\bin small steps\b/, /\binvites? you to (?:keep|maintain|look after) (?:the |a )?balance\b/,
  /\breminds? you to give yourself time\b/, /\binvites? you to be patient\b/,
];
const STOP_EN = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'over', 'about', 'than', 'that', 'this', 'your', 'you', 'what', 'when', 'something', 'thing', 'things', 'have', 'been', 'being', 'more', 'some', 'their', 'they', 'one', 'own', 'only', 'through', 'need', 'can', 'may', 'might', 'are', 'its']);
const wordsEn = (t: string) => t.toLowerCase().replace(/[’']s\b/gu, '').split(/[^a-z]+/u).filter((w) => w.length > 2 && !STOP_EN.has(w));
const STOP = new Set(['ve', 'ya', 'da', 'de', 'bir', 'bu', 'ile', 'icin', 'olan', 'gibi', 'daha', 'cok', 'ama', 'ki', 'ne', 'mi', 'en', 'ise', 'olarak', 'veya']);
let EN = false;
const words = (t: string) => (EN ? wordsEn(t) : normalizeQuestion(t).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));
/** Kök: sözcüğün ilk beş harfi (Türkçe ekler köke eklenir; "kıskançlık" ~ "kıskanç"). */
const stems = (phrases: readonly string[]) => [...new Set(phrases.flatMap((p) => words(p).filter((w) => w.length >= 4).map((w) => w.slice(0, 5))))];
const hasStem = (text: string, st: readonly string[]) => { const ws = words(text); return st.some((s) => ws.some((w) => w.startsWith(s))); };
const jaccard = (a: string, b: string) => {
  const A = new Set(words(a)), B = new Set(words(b));
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n || 1);
};

export type Bulgu = { readonly tur: 'anahtar' | 'benzerlik' | 'yon' | 'kalip'; readonly kart: string; readonly yer: string; readonly ayrinti?: string };

export function anlamDenetimi(esik = 0.5, dil: Dil = 'tr'): { readonly metin: number; readonly bulgular: readonly Bulgu[] } {
  EN = dil === 'en';
  try { return denetle(esik); } finally { EN = false; }
}
function denetle(esik: number): { readonly metin: number; readonly bulgular: readonly Bulgu[] } {
  const pre = EN ? 'en/' : '';
  const cards = FILES.flatMap((f) => read<CardJson[]>(pre + f));
  const trBook = new Map(read<BookCard[]>('tarot/kaynak/kartlar.json').map((b) => [b.id, b]));
  // İngilizce kitap listesi kısmi katmandır (id + alanlar.anahtar.deger); durum Türkçe kayıttan gelir
  const book: Map<string, BookCard> = EN ? new Map(read<BookCard[]>('en/tarot/kaynak/kartlar.json').map((b) => {
    const t = trBook.get(b.id)?.alanlar.anahtar;
    return [b.id, { id: b.id, alanlar: { ...(t ? { anahtar: { deger: b.alanlar.anahtar?.deger ?? [], durum: t.durum } } : {}) } }];
  })) : trBook;
  const KALIP = EN ? GENEL_KALIP_EN : GENEL_KALIP;
  const bulgular: Bulgu[] = [];
  let metin = 0;
  for (const c of cards) {
    const b = book.get(c.id)?.alanlar.anahtar;
    const kitap = b && b.durum === 'kaynakta' ? b.deger : [];
    const st = stems([...(c.anahtar.duz ?? []), ...(c.anahtar.ters ?? []), ...kitap]);
    for (const d of ['duz', 'ters'] as const) for (const [alan, t] of Object.entries(c.anlam[d] ?? {})) {
      metin++;
      if (!hasStem(t, st)) bulgular.push({ tur: 'anahtar', kart: c.id, yer: `${d}.${alan}` });
      const f = EN ? t.toLowerCase() : normalizeQuestion(t);
      for (const re of KALIP) if (re.test(f)) bulgular.push({ tur: 'kalip', kart: c.id, yer: `${d}.${alan}`, ayrinti: re.source });
    }
    // Yön: kitabın düz anahtar kavramı ters metinlerde geçip düz metinlerin hiçbirinde geçmiyorsa anlam terse taşınmıştır
    const duzText = Object.values(c.anlam.duz ?? {}).join(' '), tersText = Object.values(c.anlam.ters ?? {}).join(' ');
    for (const k of kitap) {
      const ks = stems([k]);
      if (ks.length && hasStem(tersText, ks) && !hasStem(duzText, ks)) bulgular.push({ tur: 'yon', kart: c.id, yer: 'duz', ayrinti: k });
    }
  }
  for (const d of ['duz', 'ters'] as const) {
    const alanlar = new Set(cards.flatMap((c) => Object.keys(c.anlam[d] ?? {})));
    for (const alan of alanlar) for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i]!.anlam[d]?.[alan], b = cards[j]!.anlam[d]?.[alan];
      if (!a || !b) continue;
      const s = jaccard(a, b);
      if (s >= esik) bulgular.push({ tur: 'benzerlik', kart: `${cards[i]!.id}~${cards[j]!.id}`, yer: `${d}.${alan}`, ayrinti: s.toFixed(2) });
    }
  }
  return { metin, bulgular };
}

if (import.meta.main) {
  const { metin, bulgular } = anlamDenetimi(0.5, process.argv.includes('--en') ? 'en' : 'tr');
  const say = (t: Bulgu['tur']) => bulgular.filter((b) => b.tur === t).length;
  console.log(`Metin: ${metin} · anahtar eksik ${say('anahtar')} · benzerlik ${say('benzerlik')} · yön ${say('yon')} · genel kalıp ${say('kalip')}`);
  if (process.argv.includes('-v')) for (const b of bulgular) console.log(`  ${b.tur} ${b.kart} ${b.yer}${b.ayrinti ? ` (${b.ayrinti})` : ''}`);
}
