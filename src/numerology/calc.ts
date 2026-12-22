/**
 * Merkezi numeroloji hesaplama servisi (Numeroloji Merkezi, K32). Bütün sayılar yalnızca burada hesaplanır;
 * ekranlar ve uç noktalar kendi algoritmasını yazmaz. Hesaplar deterministiktir: aynı girdi + aynı yöntem sürümü →
 * aynı sonuç ve aynı ara adımlar. Yapay zekâ kullanılmaz.
 *
 * Yöntem (METHOD_VERSION):
 * - Harf değerleri: Pisagor tablosu (1: A J S · 2: B K T · 3: C L U · 4: D M V · 5: E N W · 6: F O X · 7: G P Y · 8: H Q Z · 9: I R).
 * - Türkçe harfler: Ç→C, Ğ→G, I/İ→I, Ö→O, Ş→S, Ü→U; şapkalı Â, Î, Û → A, I, U. Orijinal ad ekranda korunur.
 * - Sesli harfler A, E, I, O, U; Y her zaman sessiz sayılır.
 * - Yaşam yolu: gün, ay ve yıl ayrı ayrı indirgenir (usta sayılar 11, 22, 33 korunur), toplanır, yine indirgenir.
 * - İsim sayıları: kelime toplamları birleştirilir, toplam indirgenir (usta sayılar korunur).
 * - Kişisel yıl: doğum günü ve ayı ile analiz yılı tek basamağa indirgenip toplanır; kişisel ay = kişisel yıl + takvim ayı;
 *   kişisel gün = kişisel ay + ayın günü; hepsi tek basamağa indirgenir.
 * - Evrensel gün: tarihin bütün rakamları toplanıp tek basamağa indirgenir.
 * - Zirveler: ay+gün, gün+yıl, 1.+2. zirve, ay+yıl (bileşenler tek basamak; usta sayılar korunur).
 *   Zorluklar: |ay−gün|, |gün−yıl|, |1.−2.|, |ay−yıl| (0–8). Birinci zirve 36 − yaşam yolu (tek basamağa indirgenmiş) yaşında biter,
 *   sonraki iki zirve dokuzar yıl sürer, dördüncüsü ömür boyu.
 * - Karmik borç (13/4, 14/5, 16/7, 19/1) yalnızca şu aşamalarda işaretlenir: yaşam yolu, ifade, ruh arzusu ve kişilik sayılarının
 *   indirgeme zinciri ile doğum günü sayısı. Başka ara toplamlar (ör. kişisel yıl, zirve) karmik sayılmaz.
 * - Rakam matrisi: doğum tarihindeki 1–9 rakamlarının sıklığı (sıfırlar alınmaz); Lo Shu'dan bağımsızdır.
 *   Çizgiler (pisagor-2): üç rakamın üçü de varsa "dolu", üçü de yoksa "boş" çizgi; satırlar 1-2-3, 4-5-6, 7-8-9, sütunlar 1-4-7,
 *   2-5-8, 3-6-9, çaprazlar 1-5-9, 3-5-7. Pisagor doğum tablosu geleneğinde tablo farklı yönde çizilse de çizgi kümesi aynıdır.
 *   Kısmi çizgilere ve başka kombinasyonlara anlam verilmez.
 * - Olgunluk (pisagor-2): yaşam yolu + ifade sayısı (ikisi de son, indirgenmiş değerleriyle; bu değerlerde usta sayı 11/22/33 korunur,
 *   ör. 11 + 11 = 22), toplam indirgenir (usta korunur). Metodoloji: docs/numeroloji/metodoloji.md "Usta sayılar … olgunlukta korunur".
 * - Gizli tutku: isimde en sık geçen harf değer(ler)i (eşitlikte hepsi). Karmik dersler: isimde hiç geçmeyen 1–9 değerleri.
 * - Denge: isimdeki her kelimenin baş harf değerlerinin toplamı, tek basamağa indirgenir.
 * - Evrensel yıl: yılın rakamları toplanıp tek basamağa indirgenir; evrensel ay = evrensel yıl + takvim ayı (tek basamak).
 * Bkz. docs/numeroloji/metodoloji.md (yöntem, ekoller, erişilemeyen kaynaklar).
 */

import { EN_MONTHS, ordinal } from '../i18n/en.ts';
import { isEn, L } from '../i18n/locale.ts';

export const METHOD_VERSION = 'pisagor-2';
export const MASTER_NUMBERS = [11, 22, 33] as const;
export const KARMIC_DEBTS = [13, 14, 16, 19] as const;

export type Step = { readonly label: string; readonly expr: string; readonly value: number };
export type NumResult = {
  readonly value: number;
  /** İndirgeme zinciri (ör. 63 → 9; 49 → 13 → 4). */
  readonly chain: readonly number[];
  readonly master: boolean;
  /** Tanımlı aşamalarda bulunan karmik borç (13, 14, 16, 19) ya da null. */
  readonly karmic: number | null;
  readonly steps: readonly Step[];
};

export class NumerologyInputError extends Error {}

const isMaster = (n: number) => (MASTER_NUMBERS as readonly number[]).includes(n);
const digits = (n: number) => String(n).split('').map(Number);
const digitSum = (n: number) => digits(n).reduce((a, b) => a + b, 0);

/** n'i tek basamağa indirger (keepMaster: 11, 22, 33'te durur); zincir başlangıç değerini de içerir. */
export function reduceChain(n: number, keepMaster: boolean): number[] {
  const chain = [n];
  let x = n;
  while (x > 9 && !(keepMaster && isMaster(x))) {
    x = digitSum(x);
    chain.push(x);
  }
  return chain;
}
export const reduce = (n: number, keepMaster: boolean) => reduceChain(n, keepMaster).at(-1)!;

/** "63 → 6 + 3 = 9" biçiminde indirgeme adımları. */
function reductionSteps(label: string, chain: readonly number[]): Step[] {
  const out: Step[] = [];
  for (let i = 1; i < chain.length; i++) out.push({ label, expr: `${digits(chain[i - 1]!).join(' + ')} = ${chain[i]}`, value: chain[i]! });
  return out;
}

function result(chain: number[], steps: Step[], karmicStage: boolean): NumResult {
  const value = chain.at(-1)!;
  const karmic = karmicStage ? (chain.find((x) => (KARMIC_DEBTS as readonly number[]).includes(x)) ?? null) : null;
  return { value, chain, master: isMaster(value), karmic, steps };
}

// ---------- Tarih ----------

export type CivilDate = { readonly year: number; readonly month: number; readonly day: number };

/** YYYY-MM-DD → tarih; geçersiz (ör. 30 Şubat, 29 Şubat artık olmayan yıl) tarihleri reddeder. */
export function parseDate(iso: string): CivilDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new NumerologyInputError(L('Tarih YYYY-MM-DD biçiminde olmalı.', 'Please use the YYYY-MM-DD date format.'));
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (year < 1800 || year > 2399 || !dim || day < 1 || day > dim) throw new NumerologyInputError(L('Geçersiz tarih.', 'Invalid date.'));
  return { year, month, day };
}
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: CivilDate) => (isEn() ? `${d.day} ${EN_MONTHS[d.month - 1]} ${d.year}` : `${pad(d.day)}.${pad(d.month)}.${d.year}`);
/** Adım etiketleri (ekranda görünür). */
const DAY = () => L('Gün', 'Day');
const MONTH = () => L('Ay', 'Month');
const YEAR = () => L('Yıl', 'Year');
const TOTAL = () => L('Toplam', 'Total');

/** Bileşen indirgeme: "Gün: 1 + 5 = 6". */
function component(label: string, n: number, keepMaster: boolean, width: number): { value: number; steps: Step[] } {
  const raw = String(n).padStart(width, '0');
  const first = raw.split('').map(Number);
  const sum = first.reduce((a, b) => a + b, 0);
  if (raw.length === 1 || (keepMaster && isMaster(n))) return { value: n, steps: [{ label, expr: `${raw}`, value: n }] };
  const chain = reduceChain(sum, keepMaster);
  const steps: Step[] = [{ label, expr: `${first.join(' + ')} = ${sum}`, value: sum }, ...reductionSteps(label, chain)];
  return { value: chain.at(-1)!, steps };
}

/** Yaşam yolu: gün, ay, yıl ayrı indirgenir (usta korunur), toplanır, indirgenir. Karmik aşama. */
export function lifePath(birth: CivilDate): NumResult {
  const d = component(DAY(), birth.day, true, 2);
  const m = component(MONTH(), birth.month, true, 2);
  const y = component(YEAR(), birth.year, true, 4);
  const sum = d.value + m.value + y.value;
  const chain = reduceChain(sum, true);
  const steps = [...d.steps, ...m.steps, ...y.steps, { label: TOTAL(), expr: `${d.value} + ${m.value} + ${y.value} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)];
  return result(chain, steps, true);
}

/** Doğum günü sayısı: ayın günü (usta korunur). 13, 14, 16, 19 günleri karmik borç taşır. */
export function birthdayNumber(birth: CivilDate): NumResult {
  const chain = reduceChain(birth.day, true);
  return result(chain, [{ label: DAY(), expr: String(birth.day), value: birth.day }, ...reductionSteps(DAY(), chain)], true);
}

// ---------- İsim ----------

const LETTER: Readonly<Record<string, number>> = Object.fromEntries(
  ['AJS', 'BKT', 'CLU', 'DMV', 'ENW', 'FOX', 'GPY', 'HQZ', 'IR'].flatMap((g, i) => g.split('').map((ch) => [ch, i + 1])),
);
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
/** Türkçe ve şapkalı harflerin Pisagor tablosundaki karşılığı (büyük harfe çevrildikten sonra). */
const FOLD: Readonly<Record<string, string>> = { Ç: 'C', Ğ: 'G', İ: 'I', I: 'I', Ö: 'O', Ş: 'S', Ü: 'U', Â: 'A', Î: 'I', Û: 'U' };
export const NAME_MAX = 80;

export type NameLetter = { readonly original: string; readonly letter: string; readonly value: number; readonly vowel: boolean };
export type ParsedName = { readonly original: string; readonly normalized: string; readonly words: ReadonlyArray<{ readonly original: string; readonly letters: readonly NameLetter[] }> };

/**
 * Adı harflere ayırır. Büyük harf dönüşümü Türkçe kurallarla yapılır (i → İ, ı → I; toUpperCase kullanılmaz).
 * Harf dışındaki karakterler (kesme, tire, nokta) yok sayılır; tabloda karşılığı olmayan harf varsa hata.
 */
export function parseName(name: string): ParsedName {
  const original = name.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!original) throw new NumerologyInputError(L('İsim boş olamaz.', 'Please enter a name.'));
  if (original.length > NAME_MAX) throw new NumerologyInputError(L(`İsim en fazla ${NAME_MAX} karakter olabilir.`, `A name can be up to ${NAME_MAX} characters long.`));
  const words: Array<{ original: string; letters: NameLetter[] }> = [];
  for (const w of original.split(' ')) {
    const letters: NameLetter[] = [];
    for (const ch of w) {
      if (!/\p{L}/u.test(ch)) {
        if (/[\p{N}]/u.test(ch)) throw new NumerologyInputError(L('İsimde rakam olamaz.', 'A name can’t contain digits.'));
        continue;
      }
      const up = ch.toLocaleUpperCase('tr-TR');
      const letter = FOLD[up] ?? up;
      const value = LETTER[letter];
      if (value === undefined) throw new NumerologyInputError(L(`"${ch}" harfi tabloda yok.`, `The letter “${ch}” isn’t in the letter table.`));
      letters.push({ original: ch, letter, value, vowel: VOWELS.has(letter) });
    }
    if (letters.length) words.push({ original: w, letters });
  }
  if (!words.length) throw new NumerologyInputError(L('İsimde en az bir harf olmalı.', 'The name needs at least one letter.'));
  return { original, normalized: words.map((w) => w.letters.map((l) => l.letter).join('')).join(' '), words };
}

/** İsim sayısı: harfleri seçilen filtreyle toplar (kelime kelime), toplamı indirger. Karmik aşama. */
function nameNumber(p: ParsedName, pick: (l: NameLetter) => boolean, what: string): NumResult {
  const steps: Step[] = [];
  const totals: number[] = [];
  for (const w of p.words) {
    const ls = w.letters.filter(pick);
    if (!ls.length) continue;
    const t = ls.reduce((a, l) => a + l.value, 0);
    totals.push(t);
    steps.push({ label: w.letters.map((l) => l.letter).join(''), expr: `${ls.map((l) => `${l.letter}=${l.value}`).join(', ')} → ${t}`, value: t });
  }
  if (!totals.length) throw new NumerologyInputError(L(`İsimde ${what} yok.`, `The name has no ${WHAT_EN[what] ?? what}.`));
  const sum = totals.reduce((a, b) => a + b, 0);
  if (totals.length > 1) steps.push({ label: TOTAL(), expr: `${totals.join(' + ')} = ${sum}`, value: sum });
  const chain = reduceChain(sum, true);
  steps.push(...reductionSteps(TOTAL(), chain));
  return result(chain, steps, true);
}

const WHAT_EN: Readonly<Record<string, string>> = { harf: 'letters', 'sesli harf': 'vowels', 'sessiz harf': 'consonants' };
/** İfade (kader) sayısı: bütün harfler. */
export const expression = (p: ParsedName) => nameNumber(p, () => true, 'harf');
/** Ruh arzusu: sesli harfler (A, E, I, O, U). */
export const soulUrge = (p: ParsedName) => nameNumber(p, (l) => l.vowel, 'sesli harf');
/** Kişilik: sessiz harfler (Y dahil). */
export const personality = (p: ParsedName) => nameNumber(p, (l) => !l.vowel, 'sessiz harf');

/** İsimdeki harflerin değerleri ve 1–9 sıklığı (harf tablosu ekranı). */
export function letterTable(p: ParsedName) {
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
  for (const w of p.words) for (const l of w.letters) counts[l.value]!++;
  return { words: p.words.map((w) => ({ original: w.original, letters: w.letters })), counts };
}

// ---------- Kişisel döngüler ----------

/** Kişisel yıl: gün, ay ve analiz yılı tek basamağa indirgenip toplanır (usta sayı korunmaz). */
export function personalYear(birth: CivilDate, year: number): NumResult {
  const d = component(DAY(), birth.day, false, 2);
  const m = component(MONTH(), birth.month, false, 2);
  const y = component(`${YEAR()} (${year})`, year, false, 4);
  const sum = d.value + m.value + y.value;
  const chain = reduceChain(sum, false);
  return result(chain, [...d.steps, ...m.steps, ...y.steps, { label: TOTAL(), expr: `${d.value} + ${m.value} + ${y.value} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

/** Kişisel ay: kişisel yıl + takvim ayı. */
export function personalMonth(birth: CivilDate, year: number, month: number): NumResult {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new NumerologyInputError(L('Ay 1–12 olmalı.', 'The month has to be between 1 and 12.'));
  const py = personalYear(birth, year).value;
  const sum = py + month;
  const chain = reduceChain(sum, false);
  return result(chain, [{ label: L('Kişisel yıl + ay', 'Personal year + month'), expr: `${py} + ${month} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

/** Kişisel gün: kişisel ay + ayın günü. */
export function personalDay(birth: CivilDate, date: CivilDate): NumResult {
  const pm = personalMonth(birth, date.year, date.month).value;
  const sum = pm + date.day;
  const chain = reduceChain(sum, false);
  return result(chain, [{ label: L('Kişisel ay + gün', 'Personal month + day'), expr: `${pm} + ${date.day} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

/** 9 yıllık döngü: başlangıç yılından itibaren dokuz kişisel yıl. */
export function nineYearCycle(birth: CivilDate, fromYear: number) {
  return Array.from({ length: 9 }, (_, i) => ({ year: fromYear + i, number: personalYear(birth, fromYear + i).value }));
}

/** Evrensel gün: tarihin bütün rakamları. */
export function universalDay(date: CivilDate): NumResult {
  const ds = `${pad(date.day)}${pad(date.month)}${date.year}`.split('').map(Number);
  const sum = ds.reduce((a, b) => a + b, 0);
  const chain = reduceChain(sum, false);
  return result(chain, [{ label: fmt(date), expr: `${ds.join(' + ')} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

// ---------- Yaşam döngüleri ----------

export type Period = {
  readonly index: 1 | 2 | 3 | 4;
  readonly pinnacle: NumResult;
  readonly challenge: NumResult;
  readonly fromAge: number;
  /** null: ömür boyu. */
  readonly toAge: number | null;
  readonly fromYear: number;
  readonly toYear: number | null;
};

export function lifeCycles(birth: CivilDate) {
  const d = reduce(birth.day, false);
  const m = reduce(birth.month, false);
  const y = reduce(birth.year, false);
  const sumStep = (label: string, a: number, b: number, an: string, bn: string): NumResult => {
    const s = a + b;
    const chain = reduceChain(s, true);
    return result(chain, [{ label, expr: `${an} + ${bn} = ${a} + ${b} = ${s}`, value: s }, ...reductionSteps(label, chain)], false);
  };
  const diffStep = (label: string, a: number, b: number, an: string, bn: string): NumResult => {
    const v = Math.abs(a - b);
    return result([v], [{ label, expr: `|${an} − ${bn}| = |${a} − ${b}| = ${v}`, value: v }], false);
  };
  const P = (i: number) => L(`${i}. zirve`, `${ordinal(i)} pinnacle`);
  const C = (i: number) => L(`${i}. zorluk`, `${ordinal(i)} challenge`);
  const p1 = sumStep(P(1), m, d, MONTH(), DAY());
  const p2 = sumStep(P(2), d, y, DAY(), YEAR());
  const p3 = sumStep(P(3), p1.value, p2.value, P(1), P(2));
  const p4 = sumStep(P(4), m, y, MONTH(), YEAR());
  const c1 = diffStep(C(1), m, d, MONTH(), DAY());
  const c2 = diffStep(C(2), d, y, DAY(), YEAR());
  const c3 = diffStep(C(3), c1.value, c2.value, C(1), C(2));
  const c4 = diffStep(C(4), m, y, MONTH(), YEAR());
  const lp = reduce(lifePath(birth).value, false);
  const end1 = 36 - lp;
  const ages: Array<[number, number | null]> = [[0, end1], [end1 + 1, end1 + 9], [end1 + 10, end1 + 18], [end1 + 19, null]];
  const pins = [p1, p2, p3, p4];
  const chs = [c1, c2, c3, c4];
  const periods: Period[] = ages.map(([from, to], i) => ({
    index: (i + 1) as 1 | 2 | 3 | 4,
    pinnacle: pins[i]!,
    challenge: chs[i]!,
    fromAge: from,
    toAge: to,
    fromYear: birth.year + from,
    toYear: to === null ? null : birth.year + to,
  }));
  return { components: { day: d, month: m, year: y }, lifePathSingle: lp, rule: L(`Birinci zirve 36 − ${lp} = ${end1} yaşında biter; sonraki iki zirve dokuzar yıl sürer.`, `The first pinnacle ends at age ${end1} (36 − ${lp} = ${end1}); the next two pinnacles last nine years each.`), periods };
}

// ---------- Rakam matrisi ----------

/** Doğum tarihindeki 1–9 rakamlarının sıklığı (sıfırlar alınmaz). Satırlar: 1-2-3 / 4-5-6 / 7-8-9. */
export function digitMatrix(birth: CivilDate) {
  const all = `${pad(birth.day)}${pad(birth.month)}${birth.year}`.split('').map(Number);
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
  for (const x of all) if (x > 0) counts[x]!++;
  const grid = [[1, 2, 3], [4, 5, 6], [7, 8, 9]].map((row) => row.map((n) => ({ number: n, count: counts[n]!, display: counts[n] ? String(n).repeat(counts[n]!) : null })));
  return {
    digits: all,
    counts,
    grid,
    repeated: Object.entries(counts).filter(([, c]) => c > 1).map(([n]) => Number(n)),
    missing: Object.entries(counts).filter(([, c]) => c === 0).map(([n]) => Number(n)),
    lines: matrixLines(counts),
  };
}

export type MatrixLineKey = '123' | '456' | '789' | '147' | '258' | '369' | '159' | '357';
export const MATRIX_LINES: ReadonlyArray<{ readonly key: MatrixLineKey; readonly kind: 'satir' | 'sutun' | 'capraz'; readonly digits: readonly [number, number, number] }> = [
  { key: '123', kind: 'satir', digits: [1, 2, 3] }, { key: '456', kind: 'satir', digits: [4, 5, 6] }, { key: '789', kind: 'satir', digits: [7, 8, 9] },
  { key: '147', kind: 'sutun', digits: [1, 4, 7] }, { key: '258', kind: 'sutun', digits: [2, 5, 8] }, { key: '369', kind: 'sutun', digits: [3, 6, 9] },
  { key: '159', kind: 'capraz', digits: [1, 5, 9] }, { key: '357', kind: 'capraz', digits: [3, 5, 7] },
];

/** Dolu (üç rakam da var) ve boş (üçü de yok) çizgiler; kısmi çizgi yorumlanmaz. */
export function matrixLines(counts: Readonly<Record<number, number>>) {
  const full = MATRIX_LINES.filter((l) => l.digits.every((d) => (counts[d] ?? 0) > 0)).map((l) => l.key);
  const empty = MATRIX_LINES.filter((l) => l.digits.every((d) => (counts[d] ?? 0) === 0)).map((l) => l.key);
  return { full, empty };
}

// ---------- İsim ek göstergeleri (pisagor-2) ----------

/** Olgunluk sayısı: yaşam yolu + ifade (son değerleri; usta sayılar korunmuş haliyle), toplam indirgenir; usta korunur. Karmik aşama değil. */
export function maturity(birth: CivilDate, name: ParsedName): NumResult {
  const lp = lifePath(birth).value;
  const ex = expression(name).value;
  const sum = lp + ex;
  const chain = reduceChain(sum, true);
  return result(chain, [{ label: L('Yaşam yolu + ifade', 'Life Path + Expression'), expr: `${lp} + ${ex} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

/** Gizli tutku: isimde en sık geçen harf değer(ler)i ve sıklığı. */
export function hiddenPassion(name: ParsedName): { readonly numbers: readonly number[]; readonly count: number } {
  const { counts } = letterTable(name);
  const max = Math.max(...Object.values(counts));
  return { numbers: Object.entries(counts).filter(([, c]) => c === max).map(([n]) => Number(n)), count: max };
}

/** Karmik dersler: isimde hiç geçmeyen 1–9 harf değerleri. */
export function karmicLessons(name: ParsedName): readonly number[] {
  const { counts } = letterTable(name);
  return Object.entries(counts).filter(([, c]) => c === 0).map(([n]) => Number(n));
}

/** Denge sayısı: kelimelerin baş harf değerleri toplanır, tek basamağa indirgenir. */
export function balance(name: ParsedName): NumResult {
  const initials = name.words.map((w) => w.letters[0]!);
  const sum = initials.reduce((a, l) => a + l.value, 0);
  const chain = reduceChain(sum, false);
  return result(chain, [{ label: L('Baş harfler', 'Initials'), expr: `${initials.map((l) => `${l.letter}=${l.value}`).join(' + ')} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

// ---------- Evrensel döngüler (pisagor-2) ----------

/** Evrensel yıl: yılın rakamları toplanır, tek basamağa indirgenir. */
export function universalYear(year: number): NumResult {
  const ds = String(year).split('').map(Number);
  const sum = ds.reduce((a, b) => a + b, 0);
  const chain = reduceChain(sum, false);
  return result(chain, [{ label: `${YEAR()} (${year})`, expr: `${ds.join(' + ')} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

/** Evrensel ay: evrensel yıl + takvim ayı, tek basamağa indirgenir. */
export function universalMonth(year: number, month: number): NumResult {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new NumerologyInputError(L('Ay 1–12 olmalı.', 'The month has to be between 1 and 12.'));
  const uy = universalYear(year).value;
  const sum = uy + month;
  const chain = reduceChain(sum, false);
  return result(chain, [{ label: L('Evrensel yıl + ay', 'Universal year + month'), expr: `${uy} + ${month} = ${sum}`, value: sum }, ...reductionSteps(TOTAL(), chain)], false);
}

// ---------- Özet ----------

/** Bir profilin bütün çekirdek sayıları (usta/karmik ekranı ve hesaplama yöntemi için). */
export function coreNumbers(birth: CivilDate, name: ParsedName | null) {
  const core: Array<{ key: string; label: string; result: NumResult }> = [
    { key: 'yasam-yolu', label: L('Yaşam yolu', 'Life Path'), result: lifePath(birth) },
    { key: 'dogum-gunu', label: L('Doğum günü', 'Birthday'), result: birthdayNumber(birth) },
  ];
  if (name) {
    core.push({ key: 'ifade', label: L('İfade (kader)', 'Expression'), result: expression(name) });
    // Sesli ya da sessiz harfi olmayan ad (ör. tek harf) bu sayıları üretmez.
    try { core.push({ key: 'ruh-arzusu', label: L('Ruh arzusu', 'Soul Urge'), result: soulUrge(name) }); } catch { /* yok */ }
    try { core.push({ key: 'kisilik', label: L('Kişilik', 'Personality'), result: personality(name) }); } catch { /* yok */ }
  }
  return core;
}
