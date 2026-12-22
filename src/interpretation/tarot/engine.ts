import { createHash, randomInt } from 'node:crypto';

import type { QuestionAnalysis } from '../nlu/analyze.ts';
import type { Topic } from '../nlu/lexicon.ts';
import { AREAS, isCardPosition, side, type Area, type Card, type SpreadDef, type TarotLibrary } from '../content/tarot.ts';
import { ek, type Case } from '../text/suffix.ts';
import { analyzeSpread, type Analysis } from './analysis.ts';
import { loadMethodology, methodologyOf, type MethodologyFile } from './methodology.ts';
import { buildSections, CHALLENGE, loadSectionTemplates, type SectionTemplates, type SectionTur } from './sections.ts';
import { tarotSummary } from './summary.ts';
import { questionLink, shortTopicPhrase } from './question-link.ts';
import { alanOnce, anchorCardSentence, capHedges, comboSentence, firstSentences, flowText, integrative, linkSentence, naturalCardSentence, positionSentence, rolesOf, shortAnswer, egilimOf, kararKonu, varyPositionOpener, type ShortCard } from './short.ts';

/** Yumuşak sıkıntı sinyalinde çerçevenin başına eklenen destek bilgisi (kriz mesajıyla aynı yardım hattı). */
export const DESTEK_NOTU = 'Zor bir dönemden geçiyor olabilirsiniz ve bu duygularla yalnız değilsiniz. Kendinizi güvende hissetmiyorsanız 112\'yi arayın; güvendiğiniz biriyle ya da bir uzmanla konuşmak da iyi gelebilir.';
export const DESTEK_NOTU_EN = 'You may be going through a hard time, and you are not alone with these feelings. If you don’t feel safe, call your local emergency number (112 in Türkiye and Europe, 911 in the US); talking with someone you trust or with a professional can also help.';
import { isEn, L, locale, type Locale } from '../../i18n/locale.ts';
import { ordinal } from '../../i18n/en.ts';
import { labelEn, lowerL, low1En, polishEn, possEn, up1En } from './en-text.ts';
import { guideClash } from './guide-tone.ts';
import { astrologySection, cardSourceText, developmentSection, guidanceItems, guidanceSection, loadSourceTemplates, supportNotes, type SourceTemplates } from './source-layer.ts';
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
const AREA_NAMES_EN: Record<Area, string> = {
  genel: 'the overall situation', ask: 'love', 'ayrilik-barisma': 'breakup and reconciliation', 'evlilik-aile': 'marriage and family',
  kariyer: 'career', para: 'money', 'kisisel-gelisim': 'personal growth',
};
/** Bir temanın "ortak" ya da "çatışan" sayılması için en düşük ağırlık. */
const THEME_MIN = 0.5;

export type DrawnCard = { readonly id: string; readonly ters: boolean };

export type ReadingSection =
  | { readonly tur: 'cerceve' | 'cevap' | 'kultur' | 'kapanis' | 'egilim' | 'astroloji' | 'gelisim' | 'rehberlik' | 'ruh' | SectionTur; readonly metin: string }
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
  /**
   * Ayrıntılı okuma (kullanıcı kararı 06.12.2026): `bolumler` kısa ana metindir (önce cevap); bütün bölümler ve Genel Özet
   * burada. Bu alanı tanımayan uygulama sürümü yalnız kısa okumayı gösterir; kısa okuma tek başına eksiksizdir.
   */
  readonly ayrinti?: { readonly bolumler: readonly ReadingSection[]; readonly genelOzet?: { readonly paragraflar: readonly string[]; readonly temelMesaj?: string } };
  readonly surum: { readonly motor: string; readonly icerik: string };
};

export class ReadingInputError extends Error {}

/** Açılım metodolojileri (content/tarot/metodoloji.json): bir kez yüklenir. */
let METHODS: MethodologyFile | null = null;
const methods = () => (METHODS ??= loadMethodology());
let SECTIONS: SectionTemplates | null = null;
const sectionTemplates = () => (SECTIONS ??= loadSectionTemplates());
/** Rune bilgi tabanı (rune düzeltme): kütüphane başına bir kez yüklenir ve kütüphaneyle karşılaştırılır. */
const RUNE_K: Record<Locale, WeakMap<TarotLibrary, RuneKnowledge>> = { tr: new WeakMap(), en: new WeakMap() };
export const runeKnowledge = (lib: TarotLibrary): RuneKnowledge => {
  const cache = RUNE_K[locale()];
  let k = cache.get(lib);
  if (!k) { k = loadRuneKnowledge(lib); cache.set(lib, k); }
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
  if (!s) throw new ReadingInputError(L(`Bilinmeyen açılım: ${id}`, `Unknown spread: ${id}`));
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
const upperFirst = (t: string) => (isEn() ? up1En(t) : (UP_TR[t.charAt(0)] ?? t.charAt(0).toLocaleUpperCase('tr')) + t.slice(1));
/** İngilizcede "I" zamiri ve büyük harfle yazılan özel adlar (kart adları, "The Tower") küçülmez. */
const lowerFirst = (t: string) => (isEn() ? (/^(I\b|The [A-Z]|[A-Z][a-z]* of [A-Z]|[A-Z]{2})/.test(t) ? t : low1En(t)) : (LOW[t.charAt(0)] ?? t.charAt(0).toLowerCase()) + t.slice(1));
const CONN_KART_TR = ['Kart', 'Bu kart', 'Söz konusu kart'] as const;
const CONN_RUNE_TR = ['Rune', 'Bu rune', 'Söz konusu rune'] as const;
const CONN_KART_EN = ['The card', 'This card', 'The card in question'] as const;
const CONN_RUNE_EN = ['The rune', 'This rune', 'The rune in question'] as const;
/**
 * İngilizce sürümde Türkçe metin işleme kurallarının karşılıkları (içerik çevirisindeki alan girişleri: "At work,", "In love," …).
 * Türkçe yolda TR_RX kullanılır; değerler eski sabitlerle birebir aynıdır.
 */
type Rx = {
  ALAN_GIRIS: RegExp; AREA_LEAD: RegExp; POS_START: RegExp; JOB_SPECIFIC: RegExp; OFF_LOVE: RegExp; LOVE_TXT: RegExp; OFF_MONEY: RegExp; NEG_KEY: RegExp;
  PRESUME: RegExp; CONNECTOR: RegExp; GENERIC_Q: RegExp; TERS_NOTE: RegExp; META: RegExp; CONNECT: readonly string[];
};
const EN_LEADS = 'In family relationships or marriage plans|In marriage or family life|In family life or on the road to marriage|In marriage and family matters|In family relationships|In family life|In the family|At work|In financial matters|In money matters|In love|In a relationship|After a breakup|Around reconciliation or a breakup|Around a breakup or reconciliation|Around a breakup or a reconciliation|When it comes to reconciliation|In a breakup or reconciliation|In a reconciliation or breakup|Around a breakup|In a reconciliation|Around reconciliation|About a breakup|During a reconciliation|During a breakup|If you are considering reconciliation|In this relationship|In your studies|In school matters';
const EN_RX: Rx = {
  ALAN_GIRIS: new RegExp(`^(${EN_LEADS}), `, 'u'),
  AREA_LEAD: /^(At work|In financial matters|In money matters|In your studies|In school matters|In love|In a relationship|In family relationships|In family life|In the family), /u,
  POS_START: /^(In the past|Right now|At the moment|These days|Looking ahead|Going forward|In the possible|Possible|Reversed|When reversed|In this question|Your question|What you asked)\b/u,
  JOB_SPECIFIC: /salary|promotion|company|client|customer|venture|business|trade|income|workplace|boss|manager|team|job change|new job|your job|job offer|job interview|career|profession|money|financ|wage|earning|invest|your work|workload|delegat|position|colleague|coworker|work environment|collaborat|leadership|authority/iu,
  OFF_LOVE: /romantic|love|lover|partner|flirt|marriage|sexual|dating/iu,
  LOVE_TXT: /this relationship|your relationship|in the relationship|closeness|getting closer|partner|lover|romantic|flirt|dating/iu,
  OFF_MONEY: /financ|money|income|earning|wealth|budget|material/iu,
  NEG_KEY: /indifference|withdraw|upheaval|lowest point|conflict|anxiety|worry|resentment|restrict|hurt/iu,
  PRESUME: /\b(excuse|arrogan|lazy|laziness|selfish|stubborn|blam|instead of complaining|instead of running|scholarship|donat|inner revolution|animals|nature)/iu,
  CONNECTOR: /^(Still|However|But|So|Therefore|For this reason|On the other hand),?\s+/u,
  GENERIC_Q: /^In your daily life|^These days .* mean|position points to|the difference between/u,
  TERS_NOTE: /\b(came up|comes up|appears|is|has come up) reversed\b/u,
  META: /\b(when|in the|in its) (upright|reversed)( position)?\b|\bposition\b/u,
  CONNECT: ['Also,', 'Besides that,', 'At the same time,'],
};
const SIMGELER = ['simgeler;', 'anlatır;', 'yansıtır;', 'çağrıştırır;'] as const;
/** 12 ev giriş cümlesi çeşidi: evler arasında ortak sıra (her evin kendi dizisi olduğundan kayıt dizin üzerinden tutulur; denetçi P-4b). */
const EV_IX_D = ['0', '1', '2', '3', '4', '5'] as const;
const EV_IX_T = ['0', '1', '2', '3', '4', '5'] as const;
/** Kısa cevapta açılışı olumlu yapamayan ağır kartlar (rakip kıyası 2. tur, bulgu 1). */
// Runelerde Hagalaz (yıkıcı dolu), Thurisaz (diken, sıkıntı), Nauthiz (kısıt, ihtiyaç), Isa (donma, durgunluk); denetçi 9187b5d kritik bulgusu
const HEAVY_CARDS: ReadonlySet<string> = new Set(['kule', 'olum', 'seytan', 'kiliclar-03', 'kiliclar-09', 'kiliclar-10', 'hagalaz', 'thurisaz', 'nauthiz', 'isa']);
/** Para dışı sorularda kısa cevabın anahtar sözcüğü olarak seçilmeyen maddi kavramlar. */
const ALAN_GIRIS = /^(Aile ilişkilerinde ya da evlilik planlarında|İş hayatında|Maddi konularda|Evlilik ya da aile konusunda|Aile ilişkilerinde|Ayrılık ya da barışma konusunda|Barışma ya da ayrılık konusunda|Barışma konusunda|Ayrılık konusunda|Ayrılık ve barışma konusunda|Bu ilişki konusunda|Eğitim hayatınızda|Eğitim sürecinde|Aile içinde),? /u;
const SECENEK_NOTR: Readonly<Record<string, string>> = {
  'secenek-a': 'Birinci etken', 'secenek-b': 'İkinci etken', 'secenek-a-gelisme': 'Birinci etkenin gidişi', 'secenek-b-gelisme': 'İkinci etkenin gidişi',
};
const SECENEK_NOTR_EN: Readonly<Record<string, string>> = {
  'secenek-a': 'First Factor', 'secenek-b': 'Second Factor', 'secenek-a-gelisme': 'How the First Factor Unfolds', 'secenek-b-gelisme': 'How the Second Factor Unfolds',
};
/** Seçenek dilini nötr etken diline çevirir ("Birinci seçenek konumunda" → "Birinci etken konumunda"). */
const notrSecenek = (t: string) => (isEn() ? t
  .replace(/\b(First|first|Second|second) (option|path)\b/gu, '$1 factor').replace(/\b(this|that) (option|path)\b/gu, 'this direction') : t
  .replace(/(Birinci|birinci|İkinci|ikinci) yolun olası gelişmesinde/gu, (_m, a: string) => `${a} etkenin gidişinde`)
  .replace(/(Birinci|birinci|İkinci|ikinci) seçeneğin/gu, '$1 etkenin').replace(/(Birinci|birinci|İkinci|ikinci) seçenekte/gu, '$1 etkende')
  .replace(/(Birinci|birinci|İkinci|ikinci) seçenek/gu, '$1 etken').replace(/bu seçenekte/gu, 'bu yönde').replace(/bu yolda/gu, 'bu yönde'));
/** Aşk ve ilişki dışındaki sorularda romantik anahtar ("romantik teklif") seçilmez (tek seferde düzeltme madde 4). */
const OFF_LOVE = /romantik|aşk|sevgili|partner|flört|evlilik|cinsel/u;
const LOVE_AREAS = new Set(['ask', 'ayrilik-barisma', 'evlilik-aile']);
const LOVE_TXT = /bu ilişki|ilişkinizde|ilişkide|yakınlaşma|partner|sevgili|romantik|flört/iu;
const keyFits = (k: string, area: string) => (area === 'para' || !RX().OFF_MONEY.test(k)) && (LOVE_AREAS.has(area) || !RX().OFF_LOVE.test(k));
/** Hem güç hem zorlanma taşıyan kartlar: kısa cevapta destek tonu taşımaz. */
const MIXED_CARDS = new Set(['asalar-09']);
/** "X ihtiyacı" öbeği; anahtar zaten ihtiyaç bildiriyorsa ("dinlenme ihtiyacı") yinelenmez. */
const ihtiyac = (k: string) => (isEn() ? (/\bneed/u.test(k) ? k : `the need for ${k}`) : /ihtiya[cç]/u.test(k) ? k : `${k} ihtiyacı`);
/** Ters kartın destek rolünde anılan düz anahtarı: olumsuz anlamlı anahtarla ("ilgisizlik ihtiyacı") ihtiyaç öbeği kurulmaz. */
const NEG_KEY = /ilgisizlik|içe kapanma|sarsıntı|en zor nokta|çatışma|kaygı|kırgınlık|kısıtlan/u;
const tersIhtiyac = (c: Card): string | undefined => {
  const d = c.anahtar.duz.find((k) => !RX().NEG_KEY.test(k));
  return d && tonT(c.temalar.duz) >= 0.3 ? ihtiyac(lowerL(d)) : undefined;
};
/** Tema ağırlıklarından ton (−1 zorlayıcı … +1 destekleyici). */
const tonT = (temalar: Readonly<Record<string, number>>) => {
  let ch = 0, tot = 0;
  for (const [t, w] of Object.entries(temalar)) { tot += w; if (CHALLENGE.has(t)) ch += w; }
  return tot ? 1 - (2 * ch) / tot : 0;
};
/** Ters gelişi olumlu okunan kart (iyileşme; ters Kılıç Sekizlisi gibi sınırın aşılması + iyileşme): engel rolüne seçilmez. */
const olumluTersOkuma = (o: readonly string[] | undefined) => !!o && (o[0] === 'iyilesme' || (o[0] === 'sinirin-asilmasi' && o.includes('iyilesme')));
/** Kısa okumada eylem çağrısı ve yerinde kalma önerisi (kısa cevaptaki eğilimle çelişmesin; son tur madde 1). */
const OFF_MONEY = /maddi|para|finans|gelir|kazanç|servet|bütçe/u;
/** İş hayatı metninde okula taşınamayan, işe özgü sözcükler (eğitim sorusunda kariyer metni bunlarla kullanılmaz). */
const JOB_SPECIFIC = /maaş|terfi|şirket|müşteri|girişim|ticaret|gelir|iş ?yeri|patron|yönetici|ekip|iş değiş|işe |işten|iş teklif|iş görüş|kariyer|meslek|para|maddi|ücret|kazanç|yatırım|işinizi|işiniz|(?<!\p{L})işin(?!\p{L})|iş yük|görev devr|konumun|iş arkadaş|iş ortam|iş birliğ|çalışma ortam|liderlik|otorite|yetki/u;
/** Alan metinlerinin giriş öbeği; sorunun nesnesi varsa ilk eşleşen kart cümlesinde nesnenin yer öbeğiyle değişir. */
const AREA_LEAD = /^(İş hayatında|Maddi konularda|Eğitim hayatınızda|Eğitim sürecinde|Aşkta|İlişkide|Aile ilişkilerinde|Aile içinde) /u;
/** Konum ya da kart adıyla başlayan cümleye nesne öbeği eklenmez. */
const POS_START = /^(Geçmişte|Şu anda|Şu sıralar|İleriye|Gidişata|Olası|Ters|Bu soruda|Sorunuz|Sorduğunuz)\b/u;
const TR_RX: Rx = {
  ALAN_GIRIS, AREA_LEAD, POS_START, JOB_SPECIFIC, OFF_LOVE, LOVE_TXT, OFF_MONEY, NEG_KEY,
  PRESUME: /\b(bahane|kibir|kibre|tembel|bencil|inat|suçla|şikâyet etmek yerine|kaçmak yerine|burs|bağış|içsel devrim|hayvanlara|doğaya)/iu,
  CONNECTOR: /^(Yine de|Ancak|Ama|Bu yüzden|Bu nedenle|Öte yandan),?\s+/u,
  GENERIC_Q: /^Gündelik hayatınızda|^Şu sıralar .* ne anlama geliyor|konumunun işaret ettiği|arasındaki farkı/u,
  TERS_NOTE: /\bters (geldi|duruyor|çıktı)\b/u,
  META: /\b(düz|ters) (geldiğinde|gelişte|konumda)\b|\bkonumunda\b/u,
  CONNECT: ['Ayrıca', 'Bunun yanında', 'Aynı zamanda'],
};
const RX = (): Rx => (isEn() ? EN_RX : TR_RX);

const LEAD1_TR = ['Sorunuz açısından {kart}, en çok {k} temasına işaret ediyor.', 'Bu soruda {kart} öncelikle {k} yanını öne çıkarıyor.', 'Sorduğunuz konuda {kart} en belirgin biçimde {k} temasını taşıyor.'] as const;
const LEAD1_EN = ['For your question, {kart} points most to the theme of {k}.', 'Here, {kart} brings the {k} side forward first.', 'In what you asked about, {kart} carries the theme of {k} most clearly.'] as const;
const BAG_EN = [
  '{TK} when the cards come together, the line that stands out is {t1}, and the theme that completes it is {t2}.',
  '{TK} the reading’s center of gravity is {t1}; {t2} colors how this theme is lived.',
  '{TK} looking at the spread as a whole, {t1} catches the eye first, then {t2}.',
  '{TK} the cards speak together in the direction of {t1}; the theme that accompanies them is {t2}.',
  '{TK} the theme of {t1} stands at the center of the picture, with {t2} at its edge.',
  '{TK} the theme that holds the reading together is {t1}; the theme that comes into focus beside it is {t2}.',
] as const;

export function interpret(lib: TarotLibrary, analysis: QuestionAnalysis, spread: Spread, drawn: readonly DrawnCard[]): Reading {
  if (analysis.status !== 'tamam') throw new ReadingInputError(L('Yalnızca yorumlanabilir sorular için yorum üretilir.', 'A reading is produced only for questions that can be interpreted.'));
  const R = RX();
  const en = isEn();
  const def = spreadOf(lib, spread);
  const positions = def.pozisyonlar;
  const single = positions.length === 1;
  const P = (p: string) => lib.positions[p]!;
  if (drawn.length !== positions.length) throw new ReadingInputError(L(`Bu açılım ${positions.length} kart ister.`, `This spread needs ${positions.length} cards.`));
  if (new Set(drawn.map((d) => d.id)).size !== drawn.length) throw new ReadingInputError(L('Aynı kart iki kez kullanılamaz.', 'The same card cannot be used twice.'));
  const cards = drawn.map((d) => {
    const c = lib.byId.get(d.id);
    if (!c) throw new ReadingInputError(L(`Bilinmeyen kart: ${d.id}`, `Unknown card: ${d.id}`));
    if (d.ters && c.tersOlmaz) throw new ReadingInputError(L(`${c.ad} ters gelmez.`, `${c.ad} cannot come up reversed.`));
    return c;
  });
  const kind: 'tarot' | 'rune' = cards.every((c) => c.arkana === 'rune') ? 'rune' : 'tarot';
  const meth = methodologyOf(methods(), lib, kind, spread);
  /** Kart bölümü başlığındaki konum adı: 12 ev açılımında kapsamlı ev başlığı (§11; kart üstündeki kısa ad korunur). */
  // Karar açılımı soruda iki seçenek yokken seçenek adıyla anılmaz (tek seferde düzeltme madde 5): nötr etken adları
  const secenekYok = spread === 'karar' && !analysis.ikiSecenek;
  const posAd = (pos: string) => (secenekYok && (en ? SECENEK_NOTR_EN : SECENEK_NOTR)[pos]) || P(pos).ad;
  const posTitle = (pos: string) => (meth.evler?.[pos] ? (en ? `${up1En(ordinal(Number(pos.slice(3))))} House · ${meth.evler[pos]!.baslik}` : `${pos.slice(3)}. Ev · ${meth.evler[pos]!.baslik}`) : posAd(pos));
  /** Her kartın çekilen yönü (temalar, anlamlar, düşünme sorusu). */
  const S = cards.map((c, i) => side(c, drawn[i]!.ters ? 'ters' : 'duz'));

  // Evlenme isteği ("evlenecek miyim"): aile metinleri mevcut evliliğe göre yazıldığından aşk metinleri kullanılır.
  const toArea = (t: Topic | undefined) => (t === 'evlilik-aile' && analysis.altKonu === 'evlilik-istegi' ? 'ask' : topicToArea(t));
  // Soru genel ise açılımın varsayılan alanı (ör. Aşk Hayatım → aşk; K36).
  const asked = toArea(analysis.topics[0]?.topic);
  const area = asked === 'genel' && def.alan ? def.alan : asked;
  const second = analysis.topics[1] ? toArea(analysis.topics[1].topic) : null;
  // Soru nesnesine uymayan alan metni seçilmez (son tur madde 3): kardeş küslüğünde "evlilik planları", yeni tanışılan kişide
  // "miras, ailelerin onayı", spor hedefinde "mutlu aile tablosu", torunun okulunda "işin ve konumun sarsılması".
  const offObj: RegExp | null = (() => {
    const yakin = !!analysis.anaOge?.yakin;
    const evlilikOk = area === 'evlilik-aile' ? analysis.subject !== 'aile' && !yakin : analysis.altKonu === 'evlilik-istegi' || analysis.subject === 'es';
    const aileOk = area === 'evlilik-aile' || area === 'genel' || analysis.subject === 'aile' || yakin || evlilikOk;
    const isOk = area === 'kariyer' || area === 'para' || area === 'genel' || analysis.subject === 'is-ortami';
    const parts = en ? [
      ...(evlilikOk ? [] : ['marriage', 'marry', 'wedding', 'engagement', 'families’ approval', 'your spouse']),
      ...(area === 'para' || area === 'evlilik-aile' ? [] : ['inheritance']),
      ...(aileOk ? [] : ['\\bfamily', '\\bhome\\b']),
      ...(isOk ? [] : ['your work\\b', 'your job', 'at work\\b', 'workload', 'career', 'salary', 'promotion', 'profession']),
    ] : [
      ...(evlilikOk ? [] : ['evlilik', 'düğün', 'nişan', 'ailelerin onay', 'eşiniz']),
      ...(area === 'para' || area === 'evlilik-aile' ? [] : ['miras']),
      ...(aileOk ? [] : ['aile', 'yuva']),
      ...(isOk ? [] : ['(?<!\\p{L})işin(?!\\p{L})', 'işinize', 'işinizi', 'iş hayat', 'iş yük', 'kariyer', 'maaş', 'terfi', 'meslek']),
    ];
    return parts.length ? new RegExp(parts.join('|'), 'iu') : null;
  })();
  const objOk = (t: string) => !offObj || !offObj.test(t);
  /** Evlilik söz konusu değilse çift alan girişi tek alana iner ("Aile ilişkilerinde ya da evlilik planlarında" → "Aile ilişkilerinde"). */
  const objLead = (t: string) => (en ? (offObj?.test('marriage') ? t.replace(/In family relationships or marriage plans|In marriage or family life|In family life or on the road to marriage|In marriage and family matters/u, 'In family relationships') : t) : offObj?.test('evlilik') ? t.replace(/Aile ilişkilerinde ya da evlilik planlarında|Evlilik ya da aile konusunda/u, 'Aile ilişkilerinde') : t);
  const keyOk = (k: string) => keyFits(k, area) && objOk(k);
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
  const name = (c: Card, cs?: Case) => (cs ? (en ? possEn(c.ad) : ek(c.ad, cs, { possessive: c.iyelik })) : c.ad);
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
  const CONNECT = R.CONNECT;
  const startsWithName = (t: string) => cards.some((c) => t.startsWith(c.ad) || (en && t.startsWith(`The ${c.ad}`)));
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
  /** Kısa okumadaki kart metni (2–3 cümle; 7+ kartta 2): konum cümlesi, sorudaki anlam, ters kartta yapıcı imkân. */
  const shorts: string[] = [];
  /** Kısa kart paragrafını tamamlamak için kartın aday cümleleri (alan metni, yapıcı imkân, odak). */
  const pools: string[][] = [];
  // 9+ kartta kart başına tek cümle (ters kartta yapıcı imkân cümlesiyle iki); rakip kıyası 2. tur, bulgu 8
  const SHORT_N = cards.length >= 9 ? 1 : cards.length >= 7 ? 2 : 3;
  const repeats = (kept: readonly string[], sn: string) => {
    // Sözcük kökleri (ilk 5 harf) üzerinden 3 sözcüklük ortak dizi: "görünür hale gelmesi" ile "görünür hale geldiği" aynı fikir
    const stem = (t: string) => normWords(t).map((x) => x.slice(0, 5));
    const prev = ` ${kept.map((k) => stem(k).join(' ')).join(' | ')} `;
    const w = stem(sn);
    for (let k = 0; k + 3 <= w.length; k++) if (prev.includes(` ${w.slice(k, k + 3).join(' ')} `)) return true;
    return false;
  };
  /** Aynı fikir farklı sözcük diziliminde: uzun sözcüklerin ilk 4 harfinden en az 3'ü ortak ("bu duyguyu tanımak, taşımayı kolaylaştırır" ~ "deneyimi tanımak … taşınabilir"). */
  const sameIdea = (kept: readonly string[], sn: string) => {
    const roots = (t: string) => new Set(normWords(t).filter((x) => x.length >= 5).map((x) => x.slice(0, 4)));
    const prev = roots(kept.join(' '));
    let n = 0;
    for (const r of roots(sn)) if (prev.has(r)) n++;
    return n >= 3;
  };
  const sents = (t: string | null | undefined) => (t ? t.split(/(?<=(?<!\d)[.!?…])\s+/u).filter(Boolean) : []);
  /**
   * Eğitim sorusu (kişisel gelişim + eğitim etiketi): kartın iş hayatı metni işe özgü değilse okul bağlamında okunur
   * ("İş hayatında bir uzmandan öğrenmeyi …" → "Eğitim hayatınızda bir uzmandan öğrenmeyi …"); özgünlük talimatı madde 1.
   * İşe özgü metin (maaş, terfi, şirket, ekip …) kişisel gelişim metnine bırakılır.
   */
  const egitim = area === 'kisisel-gelisim' && analysis.konuEtiketi === 'egitim';
  const eduText = (s: (typeof S)[number], a: Area): string => {
    const k = s.anlam.kariyer;
    if (en) {
      if (!egitim || a !== 'kisisel-gelisim' || !k?.startsWith('At work, ') || R.JOB_SPECIFIC.test(k.slice(9))) return s.anlam[a];
      return `${analysis.anaOge?.yakin ? 'In school matters,' : 'In your studies,'} ${k.slice(9)}`;
    }
    if (!egitim || a !== 'kisisel-gelisim' || !k?.startsWith('İş hayatında ') || JOB_SPECIFIC.test(k.slice(13))) return s.anlam[a];
    // Soru bir yakının okulu ya da sınavıysa ("torununuzun okulu") iyeliksiz anılır (denetçi 9b1d560)
    return `${analysis.anaOge?.yakin ? 'Eğitim sürecinde' : 'Eğitim hayatınızda'} ${k.slice(13)}`;
  };
  const deepen = (c: Card, ters: boolean, intro: string | null, text0: string, side: (typeof S)[number], i: number): string => {
    const d = lib.depth?.get(c.id);
    // Pozisyon cümlesi kartın ters geldiğini zaten söylüyorsa sonraki cümleler yeniden "Ters …" diye başlamaz (denetçi D3-2)
    const saidTers = !!intro && (en ? /\breversed\b/iu : /(^|[^\p{L}])ters([^\p{L}]|$)/iu).test(intro);
    // Cümle başındaki "Ters gelişteki mesaj", "Tersinden okunan mesaj", "Ters gelişte …" gibi biçimler de (denetçi F7 notu)
    const own = c.arkana === 'rune' ? 'Runenin' : 'Kartın';
    const unTers = (t: string) => (!saidTers ? t : en ? t
      .replace(/(^|[.!?] )(?:When reversed|Reversed|In its reversed position|When it comes up reversed), (\p{L})/gu, (_m, p: string, ch: string) => `${p}${ch.toUpperCase()}`)
      .replace(/(^|[.!?] )The reversed message, /gu, `$1The ${c.arkana === 'rune' ? 'rune' : 'card'}’s message, `) : t
      .replace(/(^|[.!?] )(?:Ters gelişin mesajı|Ters gelişteki mesaj|Ters konumdaki mesaj|Ters gelişte mesaj|Tersinden (?:bakıldığında|okunduğunda|okunan) mesaj),/gu, `$1${own} mesajı,`)
      .replace(/(^|[.!?] )Ters gelişin /gu, `$1${own} `)
      .replace(/(^|[.!?] )Ters (?:gelen|konumdaki|gelişte|konumda) (\p{L})/gu, (_m, p: string, ch: string) => `${p}${upperFirst(ch)}`)
      .replace(/(^|[.;] )Ters (\p{Lu})/gu, '$1$2'));
    // Pozisyon cümlesi kartın adını zaten andıysa alan metni yeniden adla başlamaz (denetçi P-3)
    const named = !!intro && intro.includes(c.ad);
    const esc = c.ad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Bağlayıcı ve ilk "simgeler;" yüklemi okuma içinde çeşitlenir (denetçi P-3b)
    const conn = () => pickCycle(c.arkana === 'rune' ? (en ? CONN_RUNE_EN : CONN_RUNE_TR) : (en ? CONN_KART_EN : CONN_KART_TR));
    const text = (named ? unTers(text0).replace(new RegExp(en ? `^(?:The |the )?${esc.replace(/^The /u, '')}( reversed)?(,)? ` : `^(Ters )?${esc}(,)? `, 'u'), (_m, _t, comma: string | undefined) => `${conn()}${comma ?? ''} `) : unTers(text0))
      .replace(/ simgeler; /u, () => ` ${pickCycle(SIMGELER)} `);
    const base = intro ? `${intro} ${text}` : text;
    // Aynı fikri yineleyen cümle atlanır (4 sözcüklük ortak dizi; ör. konum cümlesi ile anlam cümlesi aynı ifadeyi taşıyorsa)
    const head: string[] = [];
    // 7+ kartta konum başlıkta yazılı; kalıp konum cümlesi kısa metne alınmaz (ters kartta yön bilgisi yapıcı imkân cümlesindedir)
    // Zaman dışı konumlarda (engel, öneri, gizli etki …) sabit konum kalıbı yerine kart × konum cümlesi (özgünlük talimatı madde 2)
    const k0 = lowerL(side.anahtar.find(keyOk) ?? side.anahtar[0] ?? '');
    // Düz anlamı zorlayıcı kartta ("kaygı", "ilgisizlik") ihtiyaç öbeği kurulmaz (son tur madde 3)
    const kp = ters && c.arkana !== 'rune' ? tersIhtiyac(c) : undefined;
    const posSn = single || cards.length >= 7 || c.arkana === 'rune' ? null
      : positionSentence(positions[i]!, ters ? (en ? labelEn(c.ad, true) : `ters ${c.ad}`) : c.ad, k0, kp, pickCycle);
    const lead = single || cards.length >= 7 ? [] : posSn ? [posSn] : sents(intro);
    for (const sn of [...lead, ...sents(single ? unTers(text0) : text)]) if (!repeats(head, sn)) head.push(sn);
    // Son çare: kartın genel anlam metni (alan metni tek cümleyse ikinci cümle buradan gelir)
    const yedek = sents(side.anlam.genel);
    pools[i] = [...head];
    if (!d) { pools[i]!.push(...yedek); shorts[i] = head.slice(0, SHORT_N).join(' '); return base; }
    const tr0 = ters && d.ters ? d.ters : null;
    const tr = tr0 ? { ...tr0, potansiyel: unTers(tr0.potansiyel), dikkat: unTers(tr0.dikkat), odak: unTers(tr0.odak) } : null;
    // Ters kartta yapıcı imkân cümlesi kısa metinde de yer alır (ters kart otomatik olumsuz okunmaz); tek cümlelik düz metne potansiyel
    const plus = tr ? sents(tr.potansiyel)[0] : head.length < 2 ? sents(d.duz.potansiyel)[0] : undefined;
    const okPlus = !!plus && !repeats(head, plus) && !sameIdea(head, plus);
    // Ters kartta yalnız ters okumanın cümleleri (düz anlam karışmaz)
    pools[i]!.push(...(plus ? [plus] : []), ...(tr ? [...sents(tr.potansiyel), ...sents(tr.odak)] : [...sents(d.duz.potansiyel), ...sents(d.duz.odak)]), ...yedek);
    shorts[i] = (SHORT_N === 1 ? (tr && okPlus ? [head[0]!, plus!] : head.slice(0, 1))
      : okPlus ? [...head.slice(0, SHORT_N - 1), plus!] : head.slice(0, SHORT_N)).join(' ');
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
  if (analysis.destekNotu && sections[0]?.tur === 'cerceve') sections[0] = { tur: 'cerceve', metin: `${L(DESTEK_NOTU, DESTEK_NOTU_EN)} ${sections[0].metin}` };

  // 2) Kart kart okuma
  cards.forEach((c, i) => {
    const ters = drawn[i]!.ters;
    const pos = positions[i]!;
    const pdef = P(pos);
    // Pozisyonun kendi alanı varsa (ör. 10. ev → kariyer) kart o alanda okunur.
    const text = eduText(S[i]!, pdef.alan ?? area);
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
      baslik: single ? `${c.ad}${ters ? L(' (Ters)', ' (Reversed)') : ''}` : `${posTitle(pos)} · ${c.ad}${ters ? L(' (Ters)', ' (Reversed)') : ''}`,
      metin: runeBuilt ? runeBuilt.kartMetinleri[i]! : deepen(c, ters, intro, text, S[i]!, i),
      kart: c.id,
      ters,
      pozisyon: pos,
    });
  });

  // 2b) Evet/Hayır (K36-3): sembolik eğilim; cevap ya da olasılık değildir.
  // Rune (rune denetimi 06.12.2026, bulgu B: "Hayatımda neler oluyor?" gibi genel soruda "Temkin öneren tema" çıkıyordu):
  // eğilim bölümü evet/hayır ya da karar sorusunda, karar odaklı soruda ya da kendi konusunu adlandırmayan (açılımın karar
  // amacıyla okunan, ör. "Bu adımı atarken hangi koşulları göz önünde bulundurmalıyım?") soruda gösterilir; konusu belli
  // açık uçlu sorularda ve sorusuz okumada gösterilmez.
  const egilimSorusu = kind !== 'rune' || (!analysis.soruYok && (analysis.type === 'evet-hayir-gelecek' || analysis.type === 'karar'
    || (analysis.odak ?? []).includes('karar') || (analysis.topics[0]?.topic === 'genel' && analysis.confidence < 0.5)));
  if (def.evetHayir && lib.tendency && egilimSorusu) {
    const t = lib.tendency;
    const c0 = cards[0]!;
    const kind = t.temkinli.includes(c0.id) ? 'temkin' : t.kosullu.includes(c0.id) || drawn[0]!.ters ? 'kosul' : 'destek';
    const label = { destek: 'Destekleyen tema', kosul: 'Koşullara bağlı tema', temkin: 'Temkin öneren tema' }[kind];
    if (en) sections.push({ tur: 'egilim', metin: `Symbolic tendency: ${{ destek: 'A supportive theme', kosul: 'A theme that depends on conditions', temkin: 'A theme that suggests caution' }[kind]}. ${labelEn(c0.ad, drawn[0]!.ters)} symbolizes ${kind === 'destek' ? 'a supportive' : kind === 'kosul' ? 'a condition-dependent' : 'a cautionary'} theme for this question. This is not a yes or no answer or a probability; it is a frame to help you think through your decision.` });
    else sections.push({ tur: 'egilim', metin: `Sembolik eğilim: ${label}. ${c0.ad}${drawn[0]!.ters ? ' (ters)' : ''} bu soruda ${kind === 'destek' ? 'destekleyici' : kind === 'kosul' ? 'koşullara bağlı' : 'temkinli olmayı düşündüren'} bir temayı simgeler. Bu bir evet ya da hayır cevabı veya olasılık değildir; kararınızı düşünmeniz için bir çerçevedir.` });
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
    const item = { tur: 'temalar' as const, metin: fill(pick(T['ikinci-konu']), { konu: (en ? AREA_NAMES_EN : AREA_NAMES)[second], metin: S[cards.length - 1]!.anlam[second] }) };
    if (at >= 0) sections.splice(at + 1, 0, item); else sections.push(item);
  }
  sections.push(...built.sonra.filter((x) => x.tur === 'ana-mesaj'));

  // 8) Kişisel farkındalık soruları (§16): kartların kendi soruları ve açılımdan türeyen sorular; sayı kart sayısına göre
  const want = single ? 2 : cards.length <= 3 ? 3 : 5;
  const questions = runeBuilt ? [...runeBuilt.sorular] : [...new Set([S[0]!.soru, ...(single ? [] : [S[S.length - 1]!.soru]), ...built.sorular])].slice(0, want);
  // Kısa okumanın öneri adayları (kaynak katmanından; kart sırası)
  let guideItems: Array<{ i: number; kart: string; t: string; alts?: readonly string[] }> = [];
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
      keywords: S.map((x) => x.anahtar), reversed: drawn.map((d) => d.ters), pick: pickCycle,
      tersOneri: cards.map((c, i) => {
        if (!drawn[i]!.ters) return null;
        const o = lib.depth?.get(c.id)?.ters?.odak;
        // Ters odak metninin öneri cümlesi (ikinci cümle); kart metninde zaten varsa tekrar edilmez
        const s = o?.split(/(?<=[.!?])\s+/).at(-1) ?? null;
        const kart = sections.find((x) => x.tur === 'kart' && x.kart === c.id)?.metin as string | undefined;
        return s && !(kart ?? '').includes(s.slice(0, 40)) ? s : null;
      }), fill: (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? `{${k}}`)), overlaps,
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
      const at = sections.map((x) => x.tur).lastIndexOf(kind2);
      if (at < 0) continue;
      const existing = sections.filter((x) => x.tur === kind2).map((x) => x.metin as string).join(' ');
      // Yalnız var olan bölüme (kısa açılımlarda ayrı destek/dikkat bölümü açılmaz). Not, aynı kartın paragrafı varsa ona eklenir;
      // yoksa kart adıyla başlayan ayrı paragraf olur (başka kartın paragrafına yapışmaz).
      const extra: ReadingSection[] = [];
      for (const n of supportNotes(ctx, kind2, existing)) {
        const ad = cards[n.i]!.ad;
        const own = sections.findIndex((x) => x.tur === kind2 && (x.metin as string).startsWith(`${ad} (`));
        if (own >= 0) sections[own] = { tur: kind2, metin: `${sections[own]!.metin as string} ${n.raw}` };
        else extra.push({ tur: kind2, metin: n.named });
      }
      sections.splice(sections.map((x) => x.tur).lastIndexOf(kind2) + 1, 0, ...extra);
    }
    // Tek kartta yeni bölüm açılmaz (§9); astrolojik karşılık kart yorumunun içindedir.
    const astro = single ? null : astrologySection(ctx);
    if (astro) {
      const turs = sections.map((x) => x.tur as string);
      const after = Math.max(...['kart', 'egilim', 'pozisyon', 'karsit-ev', 'etkilesim'].map((t) => turs.lastIndexOf(t)));
      sections.splice(after + 1, 0, { tur: 'astroloji', metin: astro });
    }
    // Kısa okumada her kart için tek cümlelik öneri. Danışanın bir kusuru varmış gibi başlayan cümle ("Bahane üretmek yerine…")
    // soruya bağlanmadığından atlanır; kartın sonraki öneri cümlesi kullanılır (denetçi 6660665, madde 7)
    // Rakip kıyası 2. tur (bulgu 6): uygulaması zor ya da soruya yabancı öneri cümleleri ("bir burs ya da bağışla…", "içsel devriminizi") da atlanır.
    const { PRESUME, CONNECTOR } = R;
    const oneAdvice = (t: string) => {
      const ss = t.split(/(?<=[.!?])\s+/u);
      const k = ss.findIndex((s) => !PRESUME.test(s));
      if (k <= 0) return k === 0 ? ss[0]! : firstSentences(t, 1);
      // İlk cümle atlandıysa bağlaç ("Yine de …") düşer
      return upperFirst(ss[k]!.replace(CONNECTOR, ''));
    };
    // Kısa okumada anahtar nitelik şablonundan kurulan öneri kullanılmaz ("… üzerine düşünürken kendinize karşı nazik olmak",
    // "Sezgiyi duymamak ve gizlenen duygular konularını …"; rakip kıyası 2. tur, bulgu 4–5). Ters kartta kartın kendi ters öneri cümlesi alınır.
    const tersOwn = (id: string) => lib.depth?.get(id)?.ters?.odak.split(/(?<=[.!?])\s+/).at(-1) ?? null;
    guideItems = guidanceItems(ctx).flatMap((x) => {
      const t = !x.sablon ? x.t : x.ters ? tersOwn(x.c.id) : null;
      if (!t) return [];
      // Öneri adayları: kartın öneri metnindeki bütün uygun cümleler (ilki varsayılan; eğilimle çelişirse sonraki denenir)
      const alts = t.split(/(?<=[.!?])\s+/u).filter((sn) => !PRESUME.test(sn)).map((sn) => upperFirst(sn.replace(CONNECTOR, '')));
      const first = oneAdvice(t);
      return [{ i: x.i, kart: x.ters ? (en ? labelEn(x.c.ad, true) : `ters ${x.c.ad}`) : x.c.ad, t: first, alts: [first, ...alts.filter((sn) => sn !== first)] }];
    });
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
  const sumPoz = (pos: string) => (meth.evler?.[pos] ? (en ? `${ordinal(Number(pos.slice(3)))} house (${meth.evler[pos]!.baslik})` : `${ORD[Number(pos.slice(3))]} ev (${meth.evler[pos]!.baslik})`) : P(pos).ad);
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

  // Kısa okuma (kullanıcı kararı 06.12.2026): önce cevap → kartlar → bütünleştirici paragraf → öneri → çekince
  const FUT = new Set(['olasi-gelisme', 'sonuc', 'gelecek', 'yakin-gelecek', 'olasi-sonuc']);
  const lastT = meth.zamanSirali ? meth.zaman.at(-1) : undefined;
  const tonOf = (i: number) => {
    const v0 = tonT(S[i]!.temalar);
    // Karma kartlar (Asa Dokuzlusu: dayanıklılık + yorgunluk) "elverişli" diye sunulmaz (tek seferde düzeltme madde 7)
    const v = MIXED_CARDS.has(cards[i]!.id) ? Math.min(v0, 0.2) : v0;
    // Ağır kartlar (Kule, Ölüm, Şeytan, Kılıç Üçlüsü/Dokuzlusu/Onlusu) düz gelse de açılışı "destekleyici" yapmaz (rakip kıyası 2. tur, bulgu 1)
    if (!drawn[i]!.ters) return HEAVY_CARDS.has(cards[i]!.id) ? Math.min(v, -0.3) : v;
    // Ters kart kısa cevapta destek tonu taşımaz (denetçi 5f388a2 kritik bulgusu: ters Ölüm "olumlu eğilim" diye sunuluyordu).
    // İyileşme okumasında koşullu, sorgulama ve içe yönelimde nötr, öteki ters okumalarda (gecikme, direnç, gölge…) zorlayıcı.
    const ok = lib.depth?.get(cards[i]!.id)?.ters?.okuma[0];
    return Math.min(v, olumluTersOkuma(lib.depth?.get(cards[i]!.id)?.ters?.okuma) ? 0.2 : ok === 'sorgulama' || ok === 'ice-yonelim' ? 0 : -0.3);
  };
  const shortCards: ShortCard[] = cards.map((c, i) => ({
    ad: c.ad, ters: drawn[i]!.ters, ton: tonOf(i), ...(HEAVY_CARDS.has(c.id) ? { agir: true } : {}), gelecek: FUT.has(positions[i]!) || (cards.length > 1 && positions[i] === lastT),
    // Sorunun alanına yabancı anahtar ("aşk sorusunda Tılsım Beşlisi ile gelen maddi zorlanma") seçilmez (rakip kıyası 2. tur, bulgu 6)
    key: lowerL(S[i]!.anahtar.find(keyOk) ?? S[i]!.anahtar[0] ?? topThemeOf(i)?.ad ?? c.ad),
    // Ters kart destek konumunda anılırsa gölge teması değil, düz anlamına duyulan ihtiyaç ("ters Ölüm ile gelen dönüşüm ihtiyacı")
    // Düz anlamı zorlayıcı kartta ("ilgisizlik") ihtiyaç öbeği kurulmaz (tek seferde düzeltme madde 7)
    ...(drawn[i]!.ters && tersIhtiyac(c) ? { keyPos: tersIhtiyac(c)! } : {}),
    // Ters gelişi iyileşme okunan kart (ters Kılıç Sekizlisi: özgürleşme) engel rolüne seçilmez
    ...(drawn[i]!.ters && olumluTersOkuma(lib.depth?.get(c.id)?.ters?.okuma) ? { olumluTers: true } : {}),
  }));
  const topic = shortTopicPhrase(analysis, asked === 'genel' && def.alan ? def.alan : asked, second && second !== area ? second : null);
  const kisa: ReadingSection[] = [];
  if (analysis.destekNotu) kisa.push({ tur: 'cerceve', metin: L(DESTEK_NOTU, DESTEK_NOTU_EN) });
  kisa.push({ tur: 'cevap', metin: shortAnswer(analysis, topic, shortCards, pickCycle, kind === 'rune' ? 'rune' : 'kart') });
  let yerDone = false;
  let leadSeen = false;
  for (const x of sections) {
    if (x.tur !== 'kart') continue;
    const i = cards.findIndex((c) => c.id === x.kart);
    const kt = runeBuilt ? firstSentences(runeBuilt.kartMetinleri[i]!, 2) : shorts[i]!;
    const ks = sents(kt).map((sn) => naturalCardSentence(sn, pickCycle));
    // Soru nesnesine uymayan cümle atılır (son tur madde 3); paragrafta uygun cümle kalmazsa kartın öteki cümlelerinden biri alınır
    if (!runeBuilt) {
      for (let k = 0; k < ks.length; k++) ks[k] = objLead(ks[k]!);
      if (ks.some((sn) => !objOk(sn))) {
        const keep = ks.filter(objOk);
        const alt = [...(pools[i] ?? []), ...sents(S[i]!.anlam.genel)].map((sn) => objLead(naturalCardSentence(sn, pickCycle))).filter((sn) => objOk(sn) && !keep.includes(sn));
        const fb = keep.length ? keep : alt.slice(0, 1);
        if (fb.length) { ks.length = 0; ks.push(...fb); }
      }
    }
    // Konum cümlesi olmayan kart paragrafı kartın adıyla ve soruya bağlanarak açılır (tek kart; rune metni kendi kurgusunda)
    // Tek kartta paragraf, kartı soruya bağlayan kısa bir cümleyle açılır; kısa cevapta anılan ilk anahtar yerine kartın ikinci
    // anahtarı kullanılır (yeni bilgi). Sözlük tanımı gibi duran cümle ikinci sıraya geçer (denetçi eadffd4 notu 3).
    if (single && !runeBuilt && ks[0]) {
      const kart = drawn[i]!.ters ? (en ? labelEn(cards[i]!.ad, true) : `ters ${cards[i]!.ad}`) : cards[i]!.ad;
      const keys = S[i]!.anahtar.filter(keyOk);
      const low0 = lowerL(ks[0]);
      const k2 = keys.slice(1).map((k) => lowerL(k)).find((k) => !low0.includes(k) && k !== shortCards[0]!.key);
      if (k2) {
        const lead = pickCycle(en ? LEAD1_EN : LEAD1_TR);
        // Sonraki cümle kartın adıyla başlıyorsa ad yinelenmez ("Kılıç İkilisi, iki seçenek …" → "İki seçenek …")
        const nm = en ? new RegExp(`^(?:The |the )?${cards[i]!.ad.replace(/^The /u, '')}( reversed)?, `, 'u') : new RegExp(`^(Ters )?${cards[i]!.ad}, `, 'u');
        if (nm.test(ks[0])) { const r = ks[0].replace(nm, ''); ks[0] = en ? up1En(r) : r.charAt(0).toLocaleUpperCase('tr') + r.slice(1); }
        ks.unshift(lead.replace('{kart}', kart).replace('{k}', k2).replace(/en çok çok /u, 'öncelikle çok '));
      } else ks[0] = anchorCardSentence(ks[0], drawn[i]!.ters ? (en ? labelEn(cards[i]!.ad, true) : `Ters ${cards[i]!.ad}`) : cards[i]!.ad, pickCycle);
    }
    if (!runeBuilt && ks[0]) ks[0] = varyPositionOpener(ks[0], pickCycle);
    // Akışa sokulamayan "Kart, … simgeleyebilir." cümlesinde özne kartın adı olur
    if (!runeBuilt) for (let k = 0; k < ks.length; k++) ks[k] = ks[k]!.replace(en ? /^(The card in question|This card|The card), /u : /^(Söz konusu kart|Bu kart|Kart), /u, `${drawn[i]!.ters ? (en ? labelEn(cards[i]!.ad, true) : `Ters ${cards[i]!.ad}`) : cards[i]!.ad}, `);
    // Tek cümleye düşen kart paragrafı (ters bildirimi atıldığında) kartın kendi metninden ikinci bir cümleyle tamamlanır
    // (özgünlük talimatı madde 5: tek cümleyle geçilen kart olmasın)
    if (!runeBuilt && flowText(ks, () => '').split(/(?<=(?<!\d)[.!?…])\s+/u).filter(Boolean).length < 2) {
      const { TERS_NOTE, META } = R;
      // Teknik dil ("düz geldiğinde", "Kartın mesajı,") tamamlama cümlesinde kullanılmaz ya da sadeleşir
      const plain = (sn: string) => (en ? naturalCardSentence(sn, pickCycle).replace(/^The (card|rune)’s (upright |reversed )?message, /u, 'The core message, ') : naturalCardSentence(sn, pickCycle).replace(/^(Kartın|Runenin) (düz |ters )?mesajı, /u, 'Asıl mesaj, '));
      const cand = (pools[i] ?? []).map((sn) => objLead(plain(sn))).filter((sn) => !META.test(sn) && objOk(sn));
      const add = cand
        .find((sn) => !TERS_NOTE.test(sn) && !ks.includes(sn) && !repeats(ks, sn) && !sameIdea(ks, sn))
        // Aynı fikir süzgeci uzun cümlelerde katı kalabilir; ikinci turda yalnız birebir tekrar süzülür
        ?? cand.find((sn) => !TERS_NOTE.test(sn) && !ks.includes(sn) && !repeats(ks, sn));
      if (add) ks.push(add);
    }
    // Sorunun nesnesi (patron, okul, spor …) ilk uygun kart cümlesinde açıkça anılır (özgünlük talimatı madde 1):
    // alan girişi ("İş hayatında") nesnenin yer öbeğiyle değişir; giriş yoksa cümlenin başına eklenir
    const yer = analysis.anaOge?.yer;
    if (!runeBuilt && yer && !yerDone) {
      let k = ks.findIndex((sn) => R.AREA_LEAD.test(sn));
      if (k >= 0) ks[k] = ks[k]!.replace(R.AREA_LEAD, `${yer} `);
      else {
        // "… konumunda X ters geldi" bildirimi flowText'te atılır; öbek ona eklenmez
        k = ks.findIndex((sn) => !R.POS_START.test(sn) && !(en ? /\breversed\b|\bposition\b/u : /\bters (geldi|duruyor|çıktı)\b|konumunda/u).test(sn));
        if (k >= 0) {
          const sn = ks[k]!;
          const keep = sn.startsWith(cards[i]!.ad) || /^\p{Lu}{2}/u.test(sn);
          ks[k] = `${yer} ${keep ? sn : en ? lowerFirst(sn) : sn.charAt(0).toLocaleLowerCase('tr') + sn.slice(1)}`;
        }
      }
      if (k >= 0) yerDone = true;
    }
    // İkinci kart paragrafı, ilk iki kartı adıyla bağlayan tek geçiş cümlesiyle açılır (2–8 kart; 9+ kartta kısalık önceliklidir)
    // Kart çifti kuralı (ciftler.json) yalnız çiftteki ikinci kartın paragrafına konur (denetçi 9b1d560: çiftte olmayan kartın
    // paragrafına düşmesin; kart sadakati). İlk iki kart çift değilse 2. paragraf birleşim ya da geçiş cümlesiyle açılır.
    const pairAt = pairHits[0] ? Math.max(cards.findIndex((c) => c.id === pairHits[0]!.a), cards.findIndex((c) => c.id === pairHits[0]!.b)) : -1;
    if (!runeBuilt && cards.length <= 8 && (i === 1 || i === pairAt)) {
      // Öncelik: kart çifti kuralı > birleşim (ağır + umutlu, aynı takım, iki Büyük Arkana) > geçiş cümlesi (özgünlük talimatı madde 3)
      const cc = (j: number) => ({ ...shortCards[j]!, agir: HEAVY_CARDS.has(cards[j]!.id), arkana: cards[j]!.arkana, takim: cards[j]!.takim ?? null });
      const link = i === pairAt ? pairHits[0]!.metin : comboSentence(cc(0), cc(1), pickCycle) ?? linkSentence(shortCards[0]!, shortCards[1]!, pickCycle, ks[0]);
      if (link) ks.unshift(link);
    }
    // Kart paragrafı en çok 3 cümle (kısa okuma yapısı): geçiş cümlesi eklenince fazlası sondan atılır; nesne öbeği taşıyan cümle kalır
    const nSent = () => flowText(ks, () => '').split(/(?<=(?<!\d)[.!?…])\s+/u).filter(Boolean).length;
    // Alan girişi ("Barışma ya da ayrılık konusunda", "İş hayatında") okuma başına bir kez; sonrakilerde atılır (tek seferde düzeltme madde 8)
    if (!runeBuilt) for (let k = 0; k < ks.length; k++) {
      const m = R.ALAN_GIRIS.exec(ks[k]!);
      if (!m) continue;
      if (!leadSeen) { leadSeen = true; continue; }
      const r = ks[k]!.slice(m[0].length);
      ks[k] = en ? up1En(r) : r.charAt(0).toLocaleUpperCase('tr') + r.slice(1);
    }
    // 9+ kartta en çok 2 cümle (tek seferde düzeltme madde 8)
    const maxS = cards.length >= 9 ? 2 : 3;
    while (nSent() > maxS && ks.length > (maxS === 2 ? 1 : 2)) {
      let j = ks.length - 1;
      while (j > 0 && yer && ks[j]!.startsWith(yer)) j--;
      ks.splice(j, 1);
    }
    kisa.push({ ...x, metin: secenekYok ? notrSecenek(flowText(ks, pickCycle)) : flowText(ks, pickCycle) });
  }
  if (single && cards[0]!.kultur) kisa.push({ tur: 'kultur', metin: cards[0]!.kultur });
  const anaMesaj = sections.find((x) => x.tur === 'ana-mesaj')?.metin as string | undefined;
  // Tarot kısa okumasında Ana Tema bölümü yok (tek seferde düzeltme madde 1); rune ana mesajı öneriyi taşıdığı için kalır
  if (!single && runeBuilt) {
    const strongIn = (t: string) => cards.map((_, i) => i).filter((i) => (S[i]!.temalar[t] ?? 0) >= 0.7);
    const top = ranked[0];
    const tc = top ? strongIn(top[0]) : [];
    const heavy = top ? [...cards.keys()].sort((a, b) => (S[b]!.temalar[top[0]] ?? 0) - (S[a]!.temalar[top[0]] ?? 0))[0]! : 0;
    const sonIx = lastT && cards.length >= 3 ? positions.indexOf(lastT) : -1;
    const bag = runeBuilt ? (anaMesaj ? firstSentences(anaMesaj, 3) : null) : integrative({
      ortak: top && tc.length >= 2 ? { a: shortCards[tc[0]!]!, b: shortCards[tc[1]!]!, tema: themeName(top[0]) } : null,
      // Kartın o temadaki ağırlığı zayıfsa (< 0,7) tema o karta atfedilmez (rakip kıyası 2. tur: Kılıç Kraliçesi "içsel güç ve sabır")
      agirlik: top ? { c: shortCards[heavy]!, tema: themeName(top[0]), zayif: (S[heavy]!.temalar[top[0]] ?? 0) < 0.7 } : null,
      gerilim: best ? { a: shortCards[best.a]!, b: shortCards[best.b]!, ta: themeName(best.ta), tb: themeName(best.tb) } : null,
      // Son konumun kartı ağırlık merkezinde zaten anılıyorsa yinelenmez
      son: sonIx >= 0 && !(tc.length < 2 && sonIx === heavy) ? shortCards[sonIx]! : null,
      anaMesaj: anaMesaj ?? null,
      konu: topic,
    }, pickCycle);
    // Rune: öneri ana mesajın sonunda (rune görünümünde "kart" başlığı kullanılmaz)
    const runeOneri = runeBuilt ? runeBuilt.genelOzet.temelMesaj ?? null : null;
    // 7+ kartta bütünleştirici paragraf iki cümleyi geçmez (rakip kıyası 2. tur, bulgu 8)
    // Denetçi eadffd4 notu 4: 3 kartta da ana mesaj en çok iki cümle
    const metin = [bag && (!runeBuilt || cards.length >= 7) ? firstSentences(bag, 2) : bag, runeOneri].filter(Boolean).join(' ');
    if (metin) kisa.push({ tur: 'ana-mesaj', metin: flowText(sents(metin), pickCycle) });
  }
  // 3+ kartlı tarotta Rehberlik'ten önce tek cümlelik bağlama cümlesi (son tur madde 5, holdout bulgusu): kart adı anmaz,
  // soru konusuna döner, açılımın baskın iki temasını birlikte söyler. Eski uzun Ana Tema paragrafı değildir.
  const kararNp = kararKonu(analysis, topic);
  const TK = kararNp ?? (en ? `When it comes to ${topic},` : `${upperFirst(topic)} konusunda`);
  let bagLen = 0;
  if (!runeBuilt && cards.length >= 3) {
    const said = kisa.filter((x) => x.tur === 'cevap').map((x) => lowerL(x.metin as string)).join(' ');
    const names = ranked.map(([id]) => themeName(id)).filter((n, k, a) => a.indexOf(n) === k);
    const fresh = names.filter((n) => !said.includes(lowerL(n)));
    const [t1, t2] = fresh.length >= 2 ? fresh : names;
    if (t1) {
      // İki tema "ve/ile" ile bağlanmaz (tema adı "ilerleme ve hareket" gibi "ve" taşıyabilir); şablonlar okumalar arasında dağılır
      const bh = createHash('sha256').update(['bag', topic, ...drawn.map((d) => `${d.id}:${d.ters ? 1 : 0}`)].join('|')).digest()[0]!;
      const tpl = t2
        ? ((xs: readonly string[]) => xs[bh % xs.length]!)(en ? BAG_EN : [
          '{TK} kartlar bir araya geldiğinde öne çıkan çizgi {t1}, onu tamamlayan tema ise {t2}.',
          '{TK} okumanın ağırlık merkezi {t1}; {t2} bu temanın nasıl yaşandığını renklendiriyor.',
          '{TK} açılımın bütününe bakıldığında önce {t1}, ardından {t2} göze çarpıyor.',
          '{TK} kartların ortak sesi {t1} yönünde; bu sese eşlik eden tema {t2}.',
          '{TK} tablonun merkezinde {t1} duruyor, kenarında ise {t2}.',
          '{TK} okumayı bir arada tutan tema {t1}; onun yanında belirginleşen tema ise {t2}.',
        ])
        : L('{TK} açılımın bütünü {t1} temasında toplanıyor.', '{TK} the whole spread gathers around the theme of {t1}.');
      const metin = tpl.replace('{TK}', TK).replace('{t1}', t1).replace('{t2}', t2 ?? '');
      bagLen = metin.length + 1;
      kisa.push({ tur: 'ana-mesaj', metin });
    }
  }
  if (!runeBuilt) {
    // 1–2 somut öneri: önce kısa cevaptaki destek kartı, sonra dikkat kartı
    const roles = rolesOf(shortCards);
    const pickIx = [shortCards.indexOf(roles.pos), ...(roles.neg && !single ? [shortCards.indexOf(roles.neg)] : [])];
    const want = single ? 1 : 2;
    // Aşk dışı sorularda ilişki çerçeveli öneri ve soru ("Bir yakınlaşma söz konusuysa…", "Bu ilişkide…") seçilmez (tek seferde düzeltme madde 4)
    const offLove = (t: string) => !LOVE_AREAS.has(area) && R.LOVE_TXT.test(t);
    // Öneri kısa cevaptaki eğilimle çelişmez (son tur madde 1): "beklemekten yana" iken eylem çağrısı, "adım atmaktan yana" iken
    // yerinde kalma önerisi seçilmez; kartın öteki öneri cümlesine bakılır. Soru nesnesine uymayan öneri de seçilmez (madde 3).
    const eg = egilimOf(analysis, shortCards);
    // 6. tur (Ek 2 madde 1): sınıflandırma guide-tone.ts'te; "Acele etmek yerine süreci izleyin" gibi bekleme önerileri de yakalanır
    const fitG = (t: string) => !offLove(t) && objOk(t) && !guideClash(eg, t);
    const guides = guideItems.flatMap((g) => { const t = (g.alts ?? [g.t]).find(fitG); return t ? [{ ...g, t }] : []; });
    const chosen = pickIx.map((i) => guides.find((g) => g.i === i)).filter((x): x is (typeof guideItems)[number] => !!x);
    for (const g of guides) if (chosen.length < want && !chosen.includes(g)) chosen.push(g);
    // Kartların kendi öneri cümlesi yoksa (yalnız şablon öneri vardı) destek kartının anahtarından tek öneri kurulur
    if (!chosen.length) {
      const c = roles.pos;
      const i = shortCards.indexOf(c);
      const t = en ? (c.ters && c.keyPos
        ? `Setting aside some calm time for ${c.keyPos.replace(/^the need/u, 'your need')} may offer guidance.`
        : eg === 'bekle'
          ? `Taking time to clarify the theme of ${c.key} may give your next step firmer ground.`
          : `Supporting the theme of ${c.key} with small, concrete steps in daily life may offer guidance.`)
        : c.ters && c.keyPos
        ? `${upperFirst(c.keyPos.replace(/ihtiyacı$/u, 'ihtiyacınıza'))} sakin bir zaman ayırmak yol gösterici olabilir.`
        : eg === 'bekle'
          ? `${upperFirst(c.key)} temasını netleştirmeye zaman ayırmak, sonraki adımı daha sağlam bir zemine oturtabilir.`
          : `${upperFirst(c.key)} temasını gündelik hayatta küçük ve somut adımlarla desteklemek yol gösterici olabilir.`;
      chosen.push({ i, kart: c.ters ? (en ? labelEn(c.ad, true) : `ters ${c.ad}`) : c.ad, t });
    }
    // Öneri, kartı parantez içinde anar; "X şunu hatırlatıyor:" ve "X açısından:" kalıpları yapay bulundu (denetçi 73543a9, rakip kıyası 2. tur)
    const lines = chosen.map((g) => `${g.t.replace(/[.!]$/u, '')} (${g.kart}).`);
    // Öz-yansıtma sorusu (rakip kıyası 3. tur talimatı, madde 4): destek kartının kendi sorusu; kalıp sorular ("Gündelik hayatınızda …
    // en çok nerede", "Şu sıralar … ne anlama geliyor") kullanılmaz
    const { GENERIC_Q } = R;
    const posIx = shortCards.indexOf(roles.pos);
    // Aynı kart her okumada aynı soruyu getirmesin (denetçi eadffd4 notu 5): dikkat kartı varsa iki kartın sorusu dönüşümlü seçilir
    const negIx = roles.neg && !single ? shortCards.indexOf(roles.neg) : -1;
    // Kapanış sorusu kart + soru konusuna göre seçilir (son tur madde 2: aynı soru farklı okumalarda birebir yinelenmesin): adaylar
    // kartların kendi soruları; seçim konu + kartlardan türeyen sırayla, konulu soruda soru konu öbeğiyle açılır.
    // Soru da eğilimle çelişmez (6. tur): "beklemekten yana" iken "atabileceğiniz ilk adım ne olabilir?" seçilmez
    const qOk = (q: string | undefined): q is string => !!q && !GENERIC_Q.test(q) && !offLove(q) && objOk(q) && !guideClash(eg, q);
    const order = [posIx, ...(negIx >= 0 ? [negIx] : []), ...cards.keys()].filter((k, j, a) => a.indexOf(k) === j);
    const own = [...new Set(order.map((k) => S[k]?.soru).filter(qOk))].slice(0, 3);
    const qh = createHash('sha256').update([area, topic, ...drawn.map((d) => `${d.id}:${d.ters ? 1 : 0}`)].join('|')).digest();
    const own0 = own.length ? own[qh[0]! % own.length] : questions.find(qOk);
    // Konulu soruda kartın sorusu konu öbeğiyle açılır ("Maddi durumunuz açısından devrilen kupaların …"); genel soruda olduğu gibi kalır
    const qLead = asked === 'genel' && !kararNp ? null : kararNp ?? (en ? `When it comes to ${topic},` : `${upperFirst(topic)} açısından`);
    const soru = own0 && qLead && !(en ? /decision|decide/iu : /karar/iu).test(own0) ? `${qLead} ${en ? lowerFirst(own0) : `${own0.charAt(0).toLocaleLowerCase('tr')}${own0.slice(1)}`}` : own0;
    // Soru, kısa okumanın uzunluk sınırını aşacaksa eklenmez (tek kart ~1000 karakter)
    const used = kisa.reduce((t, x) => t + (typeof x.metin === 'string' ? x.metin.length : 0), 0) + lines.join(' ').length
      + (sections.find((x) => x.tur === 'kapanis')?.metin.length ?? 0);
    const budget = Math.round((cards.length === 1 ? 1080 : cards.length <= 3 ? 2550 : cards.length <= 5 ? 3650 : 5150) * (en ? 1.1 : 1)) + bagLen;
    if (soru) {
      const q = `${pickCycle(en ? ['You could ask yourself:', 'A question to reflect on:', 'A question to take with you from this reading:'] : ['Kendinize şunu sorabilirsiniz:', 'Üzerine düşünmek için bir soru:', 'Bu okumadan yanınıza alabileceğiniz soru:'])} ${soru}`;
      if (used + q.length + 1 <= budget) lines.push(q);
    }
    if (lines.length) kisa.push({ tur: 'rehberlik', metin: lines.join(' ') });
  } else if (single) {
    // Tek rune: öneri "ana mesaj" bölümünde (rune görünümünde "Kartların Size Rehberliği" başlığı kullanılmaz)
    const r0 = runeBuilt.genelOzet.temelMesaj ?? (runeBuilt.sonra.find((x) => x.tur === 'destek')?.metin as string | undefined);
    if (r0) kisa.push({ tur: 'ana-mesaj', metin: firstSentences(r0, 2) });
  }
  // Okuma bütününde "olabilir / düşündürür" en çok ikişer kez (çerçeve ve kapanış hariç)
  {
    const ix = kisa.map((x, k) => (['cevap', 'kart', 'ana-mesaj', 'rehberlik'].includes(x.tur) && typeof x.metin === 'string' ? k : -1)).filter((k) => k >= 0);
    const capped = capHedges(ix.map((k) => kisa[k]!.metin as string), pickCycle);
    // Alan kalıbı ("Ayrılık ya da barışma …") okuma başına bir kez; çekimli biçimler dahil (6. tur, Ek 2 madde 2)
    const once = alanOnce(capped);
    ix.forEach((k, j) => { kisa[k] = { ...kisa[k]!, metin: once[j]! } as ReadingSection; });
  }
  kisa.push(sections.find((x) => x.tur === 'kapanis')!);
  if (en) {
    const pol = (xs: ReadingSection[]) => xs.map((x) => (x.tur === 'sorular' ? { ...x, metin: x.metin.map(polishEn) } : { ...x, metin: polishEn(x.metin) }) as ReadingSection);
    const k2 = pol(kisa), s2 = pol(sections);
    kisa.length = 0; kisa.push(...k2); sections.length = 0; sections.push(...s2);
  }

  return {
    acilim: spread,
    acilimAd: def.ad,
    alan: area,
    // Yön bağımsız rune (rune düzeltme §4): ekranda ve PDF'te "Yön Bağımsız" etiketi; tarot kartlarında alan yok
    kartlar: cards.map((c, i) => ({ id: c.id, ad: c.ad, numara: c.numara, isaret: c.isaret ?? null, ters: drawn[i]!.ters, pozisyon: positions[i]!, pozisyonAd: posAd(positions[i]!), ...(c.tersOlmaz ? { yonBagimsiz: true as const } : {}) })),
    bolumler: kisa,
    temalar: ranked.slice(0, 5).map(([id, s]) => ({ id, ad: themeName(id), puan: Math.round(s.puan * 100) / 100 })),
    metodoloji: { tur: meth.tur, amac: meth.amac, zamanSirali: meth.zamanSirali },
    analiz,
    ayrinti: { bolumler: sections, ...(genelOzet ? { genelOzet } : {}) },
    // Talimat §18: yorum ekranının sonunda atıf ve açıklama notu (yalnız kaynak tabanlı tarotta).
    ...(kind === 'tarot' && lib.source ? { kaynakNotu: { atif: sourceTemplates().atif, aciklama: sourceTemplates().aciklamaNotu } } : {}),
    surum: { motor: ENGINE_VERSION, icerik: lib.version },
  };
}

/** Ayrıntılı okuma (bütün bölümler ve Genel Özet; kısa okumadan önceki biçim). Kabul denetimi ve ayrıntı testleri için. */
export function fullReading(r: Reading): Reading {
  if (!r.ayrinti) return r;
  const { ayrinti, ...rest } = r;
  return { ...rest, bolumler: ayrinti.bolumler, ...(ayrinti.genelOzet ? { genelOzet: ayrinti.genelOzet } : {}) };
}

/** Ayrıntılı yorum (eski biçim): testler ve araçlar için. */
export const interpretFull = (lib: TarotLibrary, analysis: QuestionAnalysis, spread: Spread, drawn: readonly DrawnCard[]): Reading =>
  fullReading(interpret(lib, analysis, spread, drawn));

/** Yorumun tüm metni (dil denetimi ve testler için): kısa okuma. Ayrıntı için readingText(fullReading(r)). */
export function readingText(r: Reading): string[] {
  return r.bolumler.flatMap((s) => (s.tur === 'sorular' ? [...s.metin] : [s.metin]));
}
