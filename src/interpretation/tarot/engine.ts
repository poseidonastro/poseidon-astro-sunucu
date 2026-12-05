import { createHash, randomInt } from 'node:crypto';

import type { QuestionAnalysis } from '../nlu/analyze.ts';
import type { Topic } from '../nlu/lexicon.ts';
import { AREAS, isCardPosition, side, type Area, type Card, type SpreadDef, type TarotLibrary } from '../content/tarot.ts';
import { ek, type Case } from '../text/suffix.ts';
import { analyzeSpread, type Analysis } from './analysis.ts';
import { loadMethodology, methodologyOf, type MethodologyFile } from './methodology.ts';
import { buildSections, CHALLENGE, loadSectionTemplates, type SectionTemplates, type SectionTur } from './sections.ts';
import { tarotSummary } from './summary.ts';
import { questionLink } from './question-link.ts';

/** Yumuşak sıkıntı sinyalinde çerçevenin başına eklenen destek bilgisi (kriz mesajıyla aynı yardım hattı). */
export const DESTEK_NOTU = 'Zor bir dönemden geçiyor olabilirsiniz ve bu duygularla yalnız değilsiniz. Kendinizi güvende hissetmiyorsanız 112\'yi arayın; güvendiğiniz biriyle ya da bir uzmanla konuşmak da iyi gelebilir.';
import { astrologySection, cardSourceText, developmentSection, guidanceSection, loadSourceTemplates, supportNotes, type SourceTemplates } from './source-layer.ts';
import { loadRuneKnowledge, type RuneKnowledge } from '../rune/knowledge.ts';
import { buildRuneReading, type RuneBuilt } from '../rune/reading.ts';

/**
 * Kurala dayalı tarot yorum motoru (üretken yapay zekâ yok).
 * Girdi: soru analizi (soru metni değil) + kartlar. Çıktı: bölümlenmiş Türkçe yorum.
 * Aynı motor sürümü + içerik sürümü + kartlar + konu + soru türü → her zaman aynı metin.
 */

export const ENGINE_VERSION = '0.4.0';
/** Kaynak katmanı kalıpları (önbellekli). */
let sourceTpl: SourceTemplates | null = null;
const sourceTemplates = () => (sourceTpl ??= loadSourceTemplates());

/** Açılımlar içerikten gelir (acilimlar.json): kimlik, pozisyonlar, ücretsiz/Premium. */
export type Spread = string;
const AREA_NAMES: Record<Area, string> = {
  genel: 'genel durum', ask: 'aşk', 'ayrilik-barisma': 'ayrılık ve barışma', 'evlilik-aile': 'evlilik ve aile',
  kariyer: 'kariyer', para: 'para', 'kisisel-gelisim': 'kişisel gelişim',
};
/** Bir temanın "ortak" ya da "çatışan" sayılması için en düşük ağırlık. */
const THEME_MIN = 0.5;

export type DrawnCard = { readonly id: string; readonly ters: boolean };

export type ReadingSection =
  | { readonly tur: 'cerceve' | 'kultur' | 'kapanis' | 'egilim' | 'astroloji' | 'gelisim' | 'rehberlik' | 'ruh' | SectionTur; readonly metin: string }
  | { readonly tur: 'kart'; readonly baslik: string; readonly metin: string; readonly kart: string; readonly ters: boolean; readonly pozisyon: string }
  | { readonly tur: 'sorular'; readonly metin: readonly string[] };

export type Reading = {
  readonly acilim: Spread;
  readonly acilimAd: string;
  /** Kaynak atıf cümlesi ve açıklama notu (§18). */
  readonly kaynakNotu?: { readonly atif: string; readonly aciklama: string };
  readonly alan: Area;
  readonly kartlar: ReadonlyArray<{ readonly id: string; readonly ad: string; readonly numara: number; readonly isaret: string | null; readonly ters: boolean; readonly pozisyon: string; readonly pozisyonAd: string; readonly yonBagimsiz?: true }>;
  readonly bolumler: readonly ReadingSection[];
  readonly temalar: ReadonlyArray<{ readonly id: string; readonly ad: string; readonly puan: number }>;
  /** Açılımın metodolojisi (§10): tür, amaç, zaman sıralı olup olmadığı. */
  readonly metodoloji: { readonly tur: string; readonly amac: string; readonly zamanSirali: boolean };
  /** Sayısal analiz (§7, §9): Arkana, element/aett ve düz/ters dağılımı, tekrarlar; deterministik. */
  readonly analiz: Analysis;
  /** Genel Özet: her açılımda. Rune: ayrıca "Açılımın temel mesajı" satırı (rune düzeltme §16; tek runede yok). */
  readonly genelOzet?: { readonly paragraflar: readonly string[]; readonly temelMesaj?: string };
  readonly surum: { readonly motor: string; readonly icerik: string };
};

export class ReadingInputError extends Error {}

/** Açılım metodolojileri (content/tarot/metodoloji.json): bir kez yüklenir. */
let METHODS: MethodologyFile | null = null;
const methods = () => (METHODS ??= loadMethodology());
let SECTIONS: SectionTemplates | null = null;
const sectionTemplates = () => (SECTIONS ??= loadSectionTemplates());
/** Rune bilgi tabanı (rune düzeltme): kütüphane başına bir kez yüklenir ve kütüphaneyle karşılaştırılır. */
const RUNE_K = new WeakMap<TarotLibrary, RuneKnowledge>();
export const runeKnowledge = (lib: TarotLibrary): RuneKnowledge => {
  let k = RUNE_K.get(lib);
  if (!k) { k = loadRuneKnowledge(lib); RUNE_K.set(lib, k); }
  return k;
};

/**
 * Günlük açılım (K36-1): aynı tohum → aynı kartlar ve yönler. Tohum, sunucu sırrı + kullanıcı + gün + açılımdan HMAC ile
 * türetilir; kayıt tutulmaz. Kartlar tekrarsız (Fisher–Yates; her adımda SHA-256 zincirinden tarafsız sayı).
 */
export function drawCardsSeeded(lib: TarotLibrary, n: number, seed: Buffer): DrawnCard[] {
  let state = seed;
  const next = (max: number) => {
    // Reddetme örneklemesi: 2^32'nin max'a bölünemeyen kısmı atılır (tarafsız).
    const limit = Math.floor(0x100000000 / max) * max;
    for (;;) {
      state = createHash('sha256').update(state).digest();
      const x = state.readUInt32BE(0);
      if (x < limit) return x % max;
    }
  };
  const pool = lib.cards.map((c) => c.id);
  const out: DrawnCard[] = [];
  for (let i = 0; i < n; i++) {
    const [id] = pool.splice(next(pool.length), 1);
    out.push({ id: id!, ters: !lib.byId.get(id!)!.tersOlmaz && next(2) === 1 });
  }
  return out;
}

/** Desteden n farklı kart, her biri %50 olasılıkla ters (ters gelmeyen runeler hariç; kriptografik rastgelelik). */
export function drawCards(lib: TarotLibrary, n: number): DrawnCard[] {
  const pool = lib.cards.map((c) => c.id);
  const out: DrawnCard[] = [];
  for (let i = 0; i < n; i++) {
    const [id] = pool.splice(randomInt(pool.length), 1);
    out.push({ id: id!, ters: !lib.byId.get(id!)!.tersOlmaz && randomInt(2) === 1 });
  }
  return out;
}

const topicToArea = (t: Topic | undefined): Area => (t && (AREAS as readonly string[]).includes(t) ? (t as Area) : 'genel');

/** Açılım tanımı; bilinmeyen kimlikte hata. */
export function spreadOf(lib: TarotLibrary, id: Spread): SpreadDef {
  const s = lib.spreadById.get(id);
  if (!s) throw new ReadingInputError(`Bilinmeyen açılım: ${id}`);
  return s;
}

/** Küçük harfli sözcükler (örtüşme denetimi); içerik metinleri sabit olduğundan önbelleklenir. */
const NORM_CACHE = new Map<string, readonly string[]>();
function normWords(t: string): readonly string[] {
  let w = NORM_CACHE.get(t);
  if (!w) {
    w = t.toLocaleLowerCase('tr').split(/[^\p{L}]+/u).filter(Boolean);
    if (NORM_CACHE.size > 20000) NORM_CACHE.clear();
    NORM_CACHE.set(t, w);
  }
  return w;
}
const LETTER = /\p{L}/u;
const isLetter = (ch: string | undefined) => !!ch && LETTER.test(ch);
/** Cümlenin ilk/son sözcüğü (küçük harf; noktalama ve kesme işareti sözcük sınırı). */
function firstWordOf(t: string): string {
  let i = 0;
  while (i < t.length && !isLetter(t[i])) i++;
  let j = i;
  while (j < t.length && isLetter(t[j])) j++;
  return t.slice(i, j).toLocaleLowerCase('tr');
}
function lastWordOf(t: string): string {
  let j = t.length - 1;
  while (j >= 0 && !isLetter(t[j])) j--;
  let i = j;
  while (i >= 0 && isLetter(t[i])) i--;
  return t.slice(i + 1, j + 1).toLocaleLowerCase('tr');
}
const LOW: Readonly<Record<string, string>> = { İ: 'i', I: 'ı', Ç: 'ç', Ğ: 'ğ', Ö: 'ö', Ş: 'ş', Ü: 'ü' };
/** Türkçe güvenli küçük harf (yalnız ilk harf). */
const UP_TR: Readonly<Record<string, string>> = { i: 'İ', ı: 'I', ç: 'Ç', ğ: 'Ğ', ö: 'Ö', ş: 'Ş', ü: 'Ü' };
/** Türkçe güvenli büyük harf (yalnız ilk harf; toUpperCase'in i → I sorunu yok). */
const upperFirst = (t: string) => (UP_TR[t.charAt(0)] ?? t.charAt(0).toLocaleUpperCase('tr')) + t.slice(1);
const lowerFirst = (t: string) => (LOW[t.charAt(0)] ?? t.charAt(0).toLowerCase()) + t.slice(1);
const CONN_KART = ['Kart', 'Bu kart', 'Söz konusu kart'] as const;
const CONN_RUNE = ['Rune', 'Bu rune', 'Söz konusu rune'] as const;
const SIMGELER = ['simgeler;', 'anlatır;', 'yansıtır;', 'çağrıştırır;'] as const;
/** 12 ev giriş cümlesi çeşidi: evler arasında ortak sıra (her evin kendi dizisi olduğundan kayıt dizin üzerinden tutulur; denetçi P-4b). */
const EV_IX_D = ['0', '1', '2', '3', '4', '5'] as const;
const EV_IX_T = ['0', '1', '2', '3', '4', '5'] as const;

export function interpret(lib: TarotLibrary, analysis: QuestionAnalysis, spread: Spread, drawn: readonly DrawnCard[]): Reading {
  if (analysis.status !== 'tamam') throw new ReadingInputError('Yalnızca yorumlanabilir sorular için yorum üretilir.');
  const def = spreadOf(lib, spread);
  const positions = def.pozisyonlar;
  const single = positions.length === 1;
  const P = (p: string) => lib.positions[p]!;
  if (drawn.length !== positions.length) throw new ReadingInputError(`Bu açılım ${positions.length} kart ister.`);
  if (new Set(drawn.map((d) => d.id)).size !== drawn.length) throw new ReadingInputError('Aynı kart iki kez kullanılamaz.');
  const cards = drawn.map((d) => {
    const c = lib.byId.get(d.id);
    if (!c) throw new ReadingInputError(`Bilinmeyen kart: ${d.id}`);
    if (d.ters && c.tersOlmaz) throw new ReadingInputError(`${c.ad} ters gelmez.`);
    return c;
  });
  const kind: 'tarot' | 'rune' = cards.every((c) => c.arkana === 'rune') ? 'rune' : 'tarot';
  const meth = methodologyOf(methods(), lib, kind, spread);
  /** Kart bölümü başlığındaki konum adı: 12 ev açılımında kapsamlı ev başlığı (§11; kart üstündeki kısa ad korunur). */
  const posTitle = (pos: string) => (meth.evler?.[pos] ? `${pos.slice(3)}. Ev · ${meth.evler[pos]!.baslik}` : P(pos).ad);
  /** Her kartın çekilen yönü (temalar, anlamlar, düşünme sorusu). */
  const S = cards.map((c, i) => side(c, drawn[i]!.ters ? 'ters' : 'duz'));

  // Evlenme isteği ("evlenecek miyim"): aile metinleri mevcut evliliğe göre yazıldığından aşk metinleri kullanılır.
  const toArea = (t: Topic | undefined) => (t === 'evlilik-aile' && analysis.altKonu === 'evlilik-istegi' ? 'ask' : topicToArea(t));
  // Soru genel ise açılımın varsayılan alanı (ör. Aşk Hayatım → aşk; K36).
  const asked = toArea(analysis.topics[0]?.topic);
  const area = asked === 'genel' && def.alan ? def.alan : asked;
  const second = analysis.topics[1] ? toArea(analysis.topics[1].topic) : null;
  const seed = createHash('sha256')
    .update([ENGINE_VERSION, lib.version, spread, area, second ?? '', analysis.type, analysis.reframe ?? '', ...drawn.map((d) => `${d.id}:${d.ters ? 1 : 0}`), ...(kind === 'rune' ? [`odak:${(analysis.odak ?? []).join(',')}`, analysis.soruYok ? 'sorusuz' : ''] : [])].join('|'))
    .digest();
  let salt = 0;
  /** Kalıp çeşidi seçimi: girdiden türetilen sabit sıra. */
  const pick = (variants: readonly string[]) => variants[seed[salt++ % seed.length]! % variants.length]!;
  /** Okuma içi varyant kaydı: aynı kalıp grubundan art arda aynı varyant seçilmez (hepsi kullanılınca baştan; denetçi P-1, P-2). */
  const usedVariants = new Map<readonly string[], Set<number>>();
  const pickCycle = (variants: readonly string[]) => {
    const u = usedVariants.get(variants) ?? new Set<number>();
    if (u.size >= variants.length) u.clear();
    const start = seed[salt++ % seed.length]! % variants.length;
    let ix = start;
    for (let k = 0; k < variants.length; k++) { const c = (start + k) % variants.length; if (!u.has(c)) { ix = c; break; } }
    u.add(ix); usedVariants.set(variants, u);
    return variants[ix]!;
  };
  const name = (c: Card, cs?: Case) => (cs ? ek(c.ad, cs, { possessive: c.iyelik }) : c.ad);
  const themeName = (t: string) => lib.themes[t]?.ad ?? t;
  const fill = (tpl: string, vars: Record<string, Card | string | number>) =>
    tpl.replace(/\{(\w+)(?::(in))?\}/g, (_, key: string, cs?: string) => {
      const v = vars[key];
      if (v === undefined) throw new Error(`Kalıpta eksik değişken: ${key}`);
      return typeof v === 'object' ? name(v, cs === 'in' ? 'genitive' : undefined) : String(v);
    });

  const T = lib.templates;
  const sections: ReadingSection[] = [];

  /**
   * Fiil çeşitlendirme: içerik metinlerinin çoğu "…düşündürür." ile biter. Art arda iki cümle aynı fiille bitiyorsa
   * ikincisinin fiili, belirtme hâlli nesneyle aynı biçimde kullanılan bir karşılıkla değiştirilir (seçim girdiden sabittir).
   */
  const VERBS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
    [/düşündürür\.$/, ['akla getirir.', 'hatırlatır.']],
    [/düşündürebilir\.$/, ['akla getirebilir.', 'hatırlatabilir.']],
    // Art arda aynı yüklem olmasın (denetçi D3-1; talimat §20)
    [/simgeler\.$/, ['ifade eder.', 'yansıtır.']],
    [/düşündürüyor\.$/, ['akla getiriyor.', 'gösteriyor.']],
    [/işaret edebilir\.$/, ['gösterebilir.', 'akla getirebilir.']],
    [/işaret eder\.$/, ['gösterir.', 'anlatır.']],
    [/hatırlatabilir\.$/, ['akla getirebilir.', 'gösterebilir.']],
    [/iyi gelebilir\.$/, ['yararlı olabilir.', 'destekleyici olabilir.']],
    [/yardım edebilir\.$/, ['kolaylık sağlayabilir.', 'katkı sunabilir.']],
    [/alan açabilir\.$/, ['imkân tanıyabilir.', 'fırsat verebilir.']],
    [/yol açabilir\.$/, ['neden olabilir.', 'zemin hazırlayabilir.']],
    [/davet eder\.$/, ['çağırır.', 'yönlendirir.']],
    [/yansıtır\.$/, ['gösterir.', 'anlatır.']],
    [/çağrıştırır\.$/, ['akla getirir.', 'hatırlatır.']],
    [/görülebilir\.$/, ['düşünülebilir.', 'okunabilir.']],
  ];
  // Karşılaştırma son sözcükle yapılır (denetim aracı gibi): "işaret eder." ile "davet eder." de art arda sayılır (§20)
  let lastWord = '';
  const vary = (text: string): string => {
    let out = text;
    if (lastWordOf(text) === lastWord) for (const [re, alts] of VERBS) if (re.test(text)) { out = text.replace(re, pick(alts)); break; }
    lastWord = lastWordOf(out);
    return out;
  };
  /** Art arda iki cümle aynı sözcükle başlıyorsa ikincisine bağlaç eklenir (§20); kart adıyla başlayan cümleye dokunulmaz. */
  const CONNECT = ['Ayrıca', 'Bunun yanında', 'Aynı zamanda'] as const;
  const startsWithName = (t: string) => cards.some((c) => t.startsWith(c.ad));
  const connect = (ss: string[]): string[] => {
    for (let k = 1; k < ss.length; k++) {
      if (firstWordOf(ss[k]!) !== firstWordOf(ss[k - 1]!) || startsWithName(ss[k]!) || !firstWordOf(ss[k]!)) continue;
      const t = ss[k]!;
      ss[k] = `${pickCycle(CONNECT)} ${lowerFirst(t)}`;
    }
    return ss;
  };

  // 1) Çerçeve (K20-A: kehanet ve başkasının zihni soruları yeniden çerçevelenir)
  // Zamanlama sorusu ("ne zaman"): tarih ya da süre verilmez, bunu çerçeve söyler (tarot soru düzeltmesi, 05.12.2026)
  const frame = analysis.reframe === 'zihin' ? T.cerceve.zihin : analysis.zamanSorusu ? T.cerceve.zaman : analysis.reframe === 'kehanet' ? T.cerceve.kehanet : analysis.type === 'karar' ? T.cerceve.karar : T.cerceve.diger;
  sections.push({ tur: 'cerceve', metin: pick(frame) });

  /**
   * Kart yorumunu derinleştirme (§5, §6): konum ve alan metnine, kart sayısına göre hedef aralığa ulaşana kadar derinlik
   * cümleleri eklenir (üst sınır aşılmaz; kelime doldurmak için tekrar yok). Ters kartta yapıcı imkân cümlesi her zaman yer
   * alır (ters kart otomatik olumsuz okunmaz); ardından ters okuma türü ve dikkat noktası. Tek kartta arketip önce gelir.
   */
  const [LO, HI] = methods().kartUzunlugu.find((x) => cards.length <= x.enCok)!.aralik;
  const wc = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const deepen = (c: Card, ters: boolean, intro: string | null, text0: string, side: (typeof S)[number]): string => {
    const d = lib.depth?.get(c.id);
    // Pozisyon cümlesi kartın ters geldiğini zaten söylüyorsa sonraki cümleler yeniden "Ters …" diye başlamaz (denetçi D3-2)
    const saidTers = !!intro && /(^|[^\p{L}])ters([^\p{L}]|$)/iu.test(intro);
    // Cümle başındaki "Ters gelişteki mesaj", "Tersinden okunan mesaj", "Ters gelişte …" gibi biçimler de (denetçi F7 notu)
    const own = c.arkana === 'rune' ? 'Runenin' : 'Kartın';
    const unTers = (t: string) => (!saidTers ? t : t
      .replace(/(^|[.!?] )(?:Ters gelişin mesajı|Ters gelişteki mesaj|Ters konumdaki mesaj|Ters gelişte mesaj|Tersinden (?:bakıldığında|okunduğunda|okunan) mesaj),/gu, `$1${own} mesajı,`)
      .replace(/(^|[.!?] )Ters gelişin /gu, `$1${own} `)
      .replace(/(^|[.!?] )Ters (?:gelen|konumdaki|gelişte|konumda) (\p{L})/gu, (_m, p: string, ch: string) => `${p}${upperFirst(ch)}`)
      .replace(/(^|[.;] )Ters (\p{Lu})/gu, '$1$2'));
    // Pozisyon cümlesi kartın adını zaten andıysa alan metni yeniden adla başlamaz (denetçi P-3)
    const named = !!intro && intro.includes(c.ad);
    const esc = c.ad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Bağlayıcı ve ilk "simgeler;" yüklemi okuma içinde çeşitlenir (denetçi P-3b)
    const conn = () => pickCycle(c.arkana === 'rune' ? CONN_RUNE : CONN_KART);
    const text = (named ? unTers(text0).replace(new RegExp(`^(Ters )?${esc}(,)? `, 'u'), (_m, _t, comma: string | undefined) => `${conn()}${comma ?? ''} `) : unTers(text0))
      .replace(/ simgeler; /u, () => ` ${pickCycle(SIMGELER)} `);
    const base = intro ? `${intro} ${text}` : text;
    if (!d) return base;
    const tr0 = ters && d.ters ? d.ters : null;
    const tr = tr0 ? { ...tr0, potansiyel: unTers(tr0.potansiyel), dikkat: unTers(tr0.dikkat), odak: unTers(tr0.odak) } : null;
    // Ters kartta yapıcı imkân ve dikkat noktası birlikte (§6 ve §20: olumlu telkin zorlayıcı yönü gizlemez)
    const must = tr ? [tr.potansiyel, tr.dikkat] : [];
    // Her öğe farklı bir şey anlatır (arketip, potansiyel, gölge, ters okuma türü); aynı öğe iki kez eklenmez
    // Tek kartta kişisel farkındalık açısı da ayrı bir öğe olarak eklenir (§10: ana mesaj, potansiyel, gölge, farkındalık)
    const awareness = single ? side.anlam[area === 'kisisel-gelisim' ? 'genel' : 'kisisel-gelisim'] : null;
    const extras = (tr ? [pickCycle(methods().tersOkuma[tr.okuma[0]!]!), tr.odak, d.arketip]
      : single ? [d.arketip, d.duz.potansiyel, d.duz.golge, d.duz.odak] : [d.duz.potansiyel, d.duz.golge, d.duz.odak, d.arketip]).concat(awareness ? [awareness] : []);
    /** Eklenecek cümle mevcut metinle 8 ardışık kelime paylaşıyorsa eklenmez (dolgu ve tekrar yok). Metin artımlı tutulur. */
    let out = base, outN = normWords(base).join(' '), outW = wc(base);
    const overlaps = (e: string) => {
      const w = normWords(e);
      for (let i = 0; i + 8 <= w.length; i++) if (outN.includes(w.slice(i, i + 8).join(' '))) return true;
      return false;
    };
    const add = (e: string) => { out += ` ${e}`; outN += ` ${normWords(e).join(' ')}`; outW += wc(e); chosen.push(e); };
    const chosen: string[] = [];
    for (const e of must) if (!overlaps(e)) add(e);
    for (const e of extras) {
      if (outW >= LO) break;
      if (outW + wc(e) <= HI && !overlaps(e)) add(e);
    }
    // Arketip seçildiyse bağlamı kurar: pozisyon cümlesinden hemen sonra gelir, yorumun sonunda kalmaz (denetçi D3-1)
    const arketip = chosen.includes(d.arketip);
    const rest = chosen.filter((e) => e !== d.arketip);
    return [intro, arketip ? d.arketip : null, text, ...rest].filter(Boolean).join(' ');
  };

  // Rune (rune düzeltme): merkezi rune yorum sistemi; kart yorumları, bölümler, sorular ve Genel Özet buradan gelir
  const runeBuilt: RuneBuilt | null = kind === 'rune' ? buildRuneReading({
    K: runeKnowledge(lib), lib, def, amac: meth.amac, positions, cards, reversed: drawn.map((d) => d.ters), analysis, askedArea: asked, area,
    second: second && second !== area ? second : null, analiz: analyzeSpread(cards, drawn.map((d) => d.ters)),
    konuCiftleri: meth.etkilesimler, aettAlan: sectionTemplates().aettAlan, tersOkuma: methods().tersOkuma, pick: pickCycle,
  }) : null;
  if (runeBuilt?.cerceveEk) sections[0] = { tur: 'cerceve', metin: `${sections[0]!.metin} ${runeBuilt.cerceveEk}` };
  // Yumuşak sıkıntı sinyali (denetçi önerisi 05.12.2026): yorum verilir, çerçevenin başında destek bilgisi yer alır
  if (analysis.destekNotu && sections[0]?.tur === 'cerceve') sections[0] = { tur: 'cerceve', metin: `${DESTEK_NOTU} ${sections[0].metin}` };

  // 2) Kart kart okuma
  cards.forEach((c, i) => {
    const ters = drawn[i]!.ters;
    const pos = positions[i]!;
    const pdef = P(pos);
    // Pozisyonun kendi alanı varsa (ör. 10. ev → kariyer) kart o alanda okunur.
    const text = S[i]!.anlam[pdef.alan ?? area];
    // Şimdi pozisyonunun genel cümlesi alan metniyle büyük ölçüde örtüştüğü için yalnızca "genel" alanda kullanılır.
    const intro =
      single ? c.sembolAciklama
      : meth.evler?.[pos] && (ters ? pdef.ters : pdef.duz) ? (() => {
        const vs = (ters ? pdef.ters : pdef.duz)!;
        return fill(vs[Number(pickCycle(ters ? EV_IX_T : EV_IX_D)) % vs.length]!, { kart: c, poz: pdef.ad, nit1: S[i]!.anahtar[0]!, nit2: S[i]!.anahtar[1]! });
      })()
      : !isCardPosition(pos) ? fill(pickCycle((ters ? pdef.ters ?? lib.generalIntro?.ters : pdef.duz ?? lib.generalIntro?.duz)!), { kart: c, poz: pdef.ad })
      : ters ? fill(pickCycle(T['pozisyon-ters'][pos]), { kart: c })
      : pos === 'simdi' && area !== 'genel' ? null
      : c.pozisyon[pos];
    sections.push({
      tur: 'kart',
      baslik: single ? `${c.ad}${ters ? ' (Ters)' : ''}` : `${posTitle(pos)} · ${c.ad}${ters ? ' (Ters)' : ''}`,
      metin: runeBuilt ? runeBuilt.kartMetinleri[i]! : deepen(c, ters, intro, text, S[i]!),
      kart: c.id,
      ters,
      pozisyon: pos,
    });
  });

  // 2b) Evet/Hayır (K36-3): sembolik eğilim; cevap ya da olasılık değildir.
  if (def.evetHayir && lib.tendency) {
    const t = lib.tendency;
    const c0 = cards[0]!;
    const kind = t.temkinli.includes(c0.id) ? 'temkin' : t.kosullu.includes(c0.id) || drawn[0]!.ters ? 'kosul' : 'destek';
    const label = { destek: 'Destekleyen tema', kosul: 'Koşullara bağlı tema', temkin: 'Temkin öneren tema' }[kind];
    sections.push({ tur: 'egilim', metin: `Sembolik eğilim: ${label}. ${c0.ad}${drawn[0]!.ters ? ' (ters)' : ''} bu soruda ${kind === 'destek' ? 'destekleyici' : kind === 'kosul' ? 'koşullara bağlı' : 'temkinli olmayı düşündüren'} bir temayı simgeler. Bu bir evet ya da hayır cevabı veya olasılık değildir; kararınızı düşünmeniz için bir çerçevedir.` });
  }

  // 3) Temalar: pozisyon ağırlıklı toplam; kaç kartta göründüğü
  const scores = new Map<string, { puan: number; kartlar: Set<number> }>();
  cards.forEach((_c, i) => {
    for (const [t, w] of Object.entries(S[i]!.temalar)) {
      const s = scores.get(t) ?? { puan: 0, kartlar: new Set<number>() };
      s.puan += w * (P(positions[i]!).agirlik ?? 1);
      if (w >= THEME_MIN) s.kartlar.add(i);
      scores.set(t, s);
    }
  });
  const ranked = [...scores.entries()].sort((a, b) => b[1].puan - a[1].puan || a[0].localeCompare(b[0]));

  // 4) En güçlü karşıt tema çifti (farklı kartlarda): etkileşim, dikkat, sorular ve Genel Özet için
  let best: { a: number; b: number; ta: string; tb: string; w: number } | null = null;
  for (let i = 0; i < cards.length; i++) {
    const ti = S[i]!.temalar;
    for (let j = i + 1; j < cards.length; j++) {
      const tj = S[j]!.temalar;
      for (const [t, w] of Object.entries(ti)) {
        const opp = lib.themes[t]?.karsit;
        const wj = opp ? tj[opp] : undefined;
        if (!opp || wj === undefined || w < THEME_MIN || wj < THEME_MIN) continue;
        const score = w * wj;
        if (!best || score > best.w) best = { a: i, b: j, ta: t, tb: opp, w: score };
      }
    }
  }

  // 5) Soru ile kartlar arasındaki gerilim (barışma isteği ↔ ayrılık/kapanış teması): dikkat bölümüne
  // Yalnızca soruda barışma isteği açıkça varsa (ör. "barışacak mıyız"); "eski sevgilim ne düşünüyor" bunu varsaymaz.
  let soruGerilim: string | null = null;
  if (area === 'ayrilik-barisma' && !analysis.negated && analysis.altKonu === 'barisma-istegi') {
    let hit: { i: number; t: string; w: number } | null = null;
    cards.forEach((_c, i) => {
      for (const t of ['ayrilik', 'kapanis']) {
        const w = S[i]!.temalar[t];
        if (w !== undefined && w >= 0.7 && (!hit || w > hit.w)) hit = { i, t, w };
      }
    });
    const h = hit as { i: number; t: string; w: number } | null;
    if (h) soruGerilim = fill(pick(T['soru-gerilim-birlik']), { kart: cards[h.i]!, tema: themeName(h.t) });
  }

  // Kart çiftleri (sıra önemsiz; en fazla iki): Kartlar Arasındaki Etkileşim bölümünde
  const present = new Map(drawn.map((d) => [d.id, d.ters]));
  const pairHits = lib.pairs.filter((p) => {
    if (!present.has(p.a) || !present.has(p.b)) return false;
    return p.yon === 'herhangi' || (!present.get(p.a) && !present.get(p.b));
  });

  // 7) Bölümler (§7–9, §12, §14–16, §25): dağılım kart yorumlarından önce, ötekiler sonra
  const analiz = analyzeSpread(cards, drawn.map((d) => d.ters));
  const topThemeOf = (i: number) => {
    const [t] = Object.entries(S[i]!.temalar).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
    return t ? { id: t, ad: themeName(t) } : null;
  };
  const built = runeBuilt ? { once: [...runeBuilt.once], sonra: [...runeBuilt.sonra], sorular: [...runeBuilt.sorular] } : buildSections({
    T: sectionTemplates(), rune: kind === 'rune', cards, reversed: drawn.map((d) => d.ters), posNames: positions.map((p) => meth.evler?.[p]?.baslik ?? P(p).ad),
    topTheme: cards.map((_, i) => topThemeOf(i)), themesOf: S.map((x) => x.temalar), themeName, opposite: (id) => lib.themes[id]?.karsit,
    ranked: ranked.map(([id, sc]) => ({ id, kartlar: [...sc.kartlar].sort((a, b) => a - b) })),
    gerilim: best ? { a: best.a, b: best.b, ta: best.ta, tb: best.tb } : null,
    pairTexts: pairHits.slice(0, 2).map((p) => p.metin), area, konu2: second && second !== area ? second : null, etiket: analysis.konuEtiketi ?? null, analysis: analiz, meth, pick: pickCycle,
    tersOkuma: cards.map((c, i) => (drawn[i]!.ters ? lib.depth?.get(c.id)?.ters?.okuma ?? [] : [])),
  });
  sections.splice(1, 0, ...built.once);
  sections.push(...built.sonra.filter((x) => x.tur !== 'ana-mesaj'));
  if (soruGerilim) sections.push({ tur: 'dikkat', metin: soruGerilim });
  // İkinci konu: son kartın o alandaki anlamı (Baskın Temalar bölümünün sonunda)
  if (!runeBuilt && second && second !== area && cards.length > 1) {
    const at = sections.map((x) => x.tur).lastIndexOf('temalar');
    const item = { tur: 'temalar' as const, metin: fill(pick(T['ikinci-konu']), { konu: AREA_NAMES[second], metin: S[cards.length - 1]!.anlam[second] }) };
    if (at >= 0) sections.splice(at + 1, 0, item); else sections.push(item);
  }
  sections.push(...built.sonra.filter((x) => x.tur === 'ana-mesaj'));

  // 8) Kişisel farkındalık soruları (§16): kartların kendi soruları ve açılımdan türeyen sorular; sayı kart sayısına göre
  const want = single ? 2 : cards.length <= 3 ? 3 : 5;
  const questions = runeBuilt ? [...runeBuilt.sorular] : [...new Set([S[0]!.soru, ...(single ? [] : [S[S.length - 1]!.soru]), ...built.sorular])].slice(0, want);
  // Kaynak katmanı (K95; Tarot bilgi tabanı talimatı §6–§9): yalnız tarotta, kaynak bilgi tabanı yüklüyse.
  if (kind === 'tarot' && lib.source) {
    const src = lib.source;
    const ng = (t: string) => normWords(t).join(' ');
    const overlaps = (existing: string, add: string) => {
      const e = ng(existing), w = normWords(add);
      for (let k = 0; k + 8 <= w.length; k++) if (e.includes(w.slice(k, k + 8).join(' '))) return true;
      return false;
    };
    const FUTURE = new Set(['olasi-gelisme', 'sonuc', 'gelecek', 'yakin-gelecek', 'olasi-sonuc']);
    const lastTime = meth.zaman.at(-1);
    const future = positions.map((p, i) => (FUTURE.has(p) || (cards.length > 1 && p === lastTime) ? i : -1)).filter((i) => i >= 0);
    const ctx = {
      src, T: sourceTemplates(), cards, positionNames: positions.map((p) => posTitle(p)), positionIds: positions, used: new Set<string>(), futurePositions: future, area,
      keywords: S.map((x) => x.anahtar), reversed: drawn.map((d) => d.ters), pick: pickCycle, fill: (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? `{${k}}`)), overlaps,
    };
    for (let k = 0; k < sections.length; k++) {
      const x = sections[k]!;
      if (x.tur !== 'kart') continue;
      const i = cards.findIndex((c) => c.id === x.kart);
      const add = cardSourceText(ctx, i, x.metin);
      if (!add) continue;
      // Kitap metni cümle cümle, kart yorumu üst sınırını (§8) aşmadan eklenir; önceden tek kartta 260+ sözcüğe çıkabiliyordu
      // (tarot soru düzeltmesi ölçümü, 05.12.2026). Kartın ana anlamı ilk cümlelerdedir.
      let metin = x.metin;
      for (const sn of add.split(/(?<=[.!?])\s+/)) {
        // İlk sığmayan cümlede durulur: arkadaki cümleler ("Kartta ayrıca…") öncekine dayanır, atlanırsa bağlam kopar
        if (wc(metin) + wc(sn) > HI) break;
        metin = `${metin} ${sn}`;
      }
      sections[k] = { ...x, metin };
    }
    for (const kind2 of ['destek', 'dikkat'] as const) {
      const at = sections.findIndex((x) => x.tur === kind2);
      const note = supportNotes(ctx, kind2, at >= 0 ? sections[at]!.metin as string : '');
      // Yalnız var olan bölüme eklenir (kısa açılımlarda ayrı destek/dikkat bölümü açılmaz).
      if (note && at >= 0) sections[at] = { tur: kind2, metin: `${sections[at]!.metin as string} ${note}` };
    }
    // Tek kartta yeni bölüm açılmaz (§9); astrolojik karşılık kart yorumunun içindedir.
    const astro = single ? null : astrologySection(ctx);
    if (astro) {
      const turs = sections.map((x) => x.tur as string);
      const after = Math.max(...['kart', 'egilim', 'pozisyon', 'karsit-ev', 'etkilesim'].map((t) => turs.lastIndexOf(t)));
      sections.splice(after + 1, 0, { tur: 'astroloji', metin: astro });
    }
    const dev = single ? null : developmentSection(ctx), guide = single ? null : guidanceSection(ctx);
    const before = sections.findIndex((x) => x.tur === 'ana-mesaj');
    const extra = [...(dev ? [{ tur: 'gelisim' as const, metin: dev }] : []), ...(guide ? [{ tur: 'rehberlik' as const, metin: guide }] : [])];
    if (before >= 0) sections.splice(before, 0, ...extra); else sections.push(...extra);
  }

  // Fiil çeşitlendirme: kart ve bölüm cümleleri okunma sırasıyla tek geçişte.
  const varied = sections.map((x) => {
    if (x.tur === 'cerceve' || x.tur === 'sorular' || x.tur === 'kapanis') return x;
    return { ...x, metin: connect(x.metin.split(/(?<=(?<!\d)\.) /).map(vary)).join(' ') };
  });
  sections.length = 0;
  sections.push(...varied);

  // Runelerde tek rune okumasına kültürel not eklenir (avukat görüşü m.11: kültürel bilgi çerçevesi).
  if (single && cards[0]!.kultur) sections.push({ tur: 'kultur', metin: cards[0]!.kultur });
  sections.push({ tur: 'sorular', metin: questions });
  sections.push({ tur: 'kapanis', metin: pick(T.kapanis) });

  // Genel Özet (§17–18): istisnasız her açılımda
  const ORD = ['', 'birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci', 'altıncı', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu', 'on birinci', 'on ikinci'];
  const sumPoz = (pos: string) => (meth.evler?.[pos] ? `${ORD[Number(pos.slice(3))]} ev (${meth.evler[pos]!.baslik})` : P(pos).ad);
  // Soru alanıyla en ilgili evler (§18 örneği: aşk sorusunda 5. ve 7. ev); öteki açılımlarda pozisyonun kendi alanı
  const EV_ILGI: Record<Area, readonly string[]> = {
    ask: ['ev-5', 'ev-7'], 'ayrilik-barisma': ['ev-7', 'ev-5'], 'evlilik-aile': ['ev-4', 'ev-7'], kariyer: ['ev-10', 'ev-6'],
    para: ['ev-2', 'ev-8'], 'kisisel-gelisim': ['ev-1', 'ev-9'], genel: ['ev-1'],
  };
  const sumArea = area === 'genel' && second ? second : area;
  const ilgi = (pos: string) => (meth.evler ? (() => { const k = EV_ILGI[sumArea].indexOf(pos); return k < 0 ? 0 : 2 - k; })() : P(pos).alan === sumArea ? 1 : 0);
  const ST = sectionTemplates();
  const idOf = new Map(drawn.map((d, i) => [d.id, i]));
  const genelOzet = runeBuilt ? runeBuilt.genelOzet : lib.summary
    ? tarotSummary(lib.summary, {
      rune: kind === 'rune',
      alan: area,
      konu2: second && second !== area ? second : null,
      etiket: analysis.konuEtiketi ?? null,
      oge: analysis.soruYok ? null : analysis.anaOge?.np ?? null,
      kartlar: cards.map((c, i) => {
        const t = topThemeOf(i);
        return {
          card: c, ters: drawn[i]!.ters, poz: sumPoz(positions[i]!), ilgi: ilgi(positions[i]!), agirlik: P(positions[i]!).agirlik ?? 1, tema: t?.ad ?? null, temaId: t?.id ?? null,
          anahtar: S[i]!.anahtar, golge: !drawn[i]!.ters && c.anahtar.ters ? c.anahtar.ters[0]! : null,
        };
      }),
      ranked: ranked.map(([id, sc]) => ({ id, ad: themeName(id), kartlar: [...sc.kartlar].sort((a, b) => a - b) })),
      zaman: meth.zaman.map((p) => positions.indexOf(p)).filter((x) => x >= 0),
      sonGelisme: meth.zaman.at(-1) === 'olasi-gelisme',
      gerilim: best ? { a: best.a, b: best.b, temaA: themeName(best.ta), temaB: themeName(best.tb) } : null,
      ciftler: pairHits.slice(0, 2).map((p) => [idOf.get(p.a)!, idOf.get(p.b)!] as const),
      analiz,
      sozluk: { sayiAnlam: ST.sayiAnlam, rutbeAnlam: ST.rutbeAnlam, elementAlan: ST.elementAlan, aettAlan: ST.aettAlan },
      zorlayici: CHALLENGE,
      seed: [spread, area, analysis.type, ...drawn.map((d) => `${d.id}:${d.ters ? 1 : 0}`)],
      // Genel Özet soruya bağlanan cümleyle açılır (tarot soru düzeltmesi, 05.12.2026); rune özeti soruyu kendi kurgusunda anar
      soruBaglanti: questionLink(analysis, asked === 'genel' && def.alan ? def.alan : asked, second, 'kart', createHash('sha256').update(seed).update('soru-baglanti').digest()),
    })
    : null;

  return {
    acilim: spread,
    acilimAd: def.ad,
    alan: area,
    // Yön bağımsız rune (rune düzeltme §4): ekranda ve PDF'te "Yön Bağımsız" etiketi; tarot kartlarında alan yok
    kartlar: cards.map((c, i) => ({ id: c.id, ad: c.ad, numara: c.numara, isaret: c.isaret ?? null, ters: drawn[i]!.ters, pozisyon: positions[i]!, pozisyonAd: P(positions[i]!).ad, ...(c.tersOlmaz ? { yonBagimsiz: true as const } : {}) })),
    bolumler: sections,
    temalar: ranked.slice(0, 5).map(([id, s]) => ({ id, ad: themeName(id), puan: Math.round(s.puan * 100) / 100 })),
    metodoloji: { tur: meth.tur, amac: meth.amac, zamanSirali: meth.zamanSirali },
    analiz,
    ...(genelOzet ? { genelOzet } : {}),
    // Talimat §18: yorum ekranının sonunda atıf ve açıklama notu (yalnız kaynak tabanlı tarotta).
    ...(kind === 'tarot' && lib.source ? { kaynakNotu: { atif: sourceTemplates().atif, aciklama: sourceTemplates().aciklamaNotu } } : {}),
    surum: { motor: ENGINE_VERSION, icerik: lib.version },
  };
}

/** Yorumun tüm metni (dil denetimi ve testler için). */
export function readingText(r: Reading): string[] {
  return r.bolumler.flatMap((s) => (s.tur === 'sorular' ? [...s.metin] : [s.metin]));
}
