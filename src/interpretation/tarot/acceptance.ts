import { certaintyIssues } from '../consistency.ts';
import type { Card, TarotLibrary } from '../content/tarot.ts';
import type { DrawnCard } from './engine.ts';

/**
 * Tarot kabul denetimi (talimat: "Tarot modülü – tüm açılımların profesyonel yeniden yapılandırılması", 24.11.2026;
 * docs/talimatlar/tarot-yeniden-yapilandirma.md). Denetçi aracı: motor çıktısının yapısından bağımsız, normalize edilmiş bir
 * girdi (AcceptanceInput) üzerinde çalışır; motorun yanıtını bu girdiye çeviren bağdaştırıcı modül testinde yazılır.
 *
 * Denetlenenler (talimat bölümleri):
 *  §7  dağılım matematiği: Büyük/Küçük Arkana, düz/ters, element (yalnız Küçük Arkana; Küçük Arkana yoksa hesaplanmaz)
 *  §19 tutarlılık: çekilmemiş kart anılmaz, kartın yönü bölümler arasında karışmaz, kart sayısı doğru
 *  §14 başlıklar: eski başlıklar ("Temalar", "Gerilim", "Açılımın deseni", "Üzerine düşünmek için") yok
 *  §17 Genel Özet: zorunlu, kart sayısına göre kelime ve paragraf aralığı, yasak kalıplar, zaman sırası olmayan açılımda
 *      başlangıç/bitiş kurgusu yok
 *  §5  kart yorumu uzunluğu (açılım büyüklüğüne göre)
 *  §6  ters kart otomatik olumsuz değil; §9 saray kartı kişi/cinsiyet/yaş eşlemesi yok; §7 oranlar başarı olasılığına dönmez
 *  §12 12 ev açılımında altı karşıt ev ekseni, her biri iki kartı anar, 45–80 kelime
 *  §16 farkındalık sorusu sayısı ve biçimi; §20/§28 kesinlik, korku ve kader dili (BANNED)
 *  §14 bölümler arası içerik tekrarı (8+ ardışık ortak kelime)
 */

export type Seviye = 'hata' | 'uyari';
export type Bulgu = { readonly kod: string; readonly seviye: Seviye; readonly mesaj: string };

export type ElementKey = 'ates' | 'su' | 'hava' | 'toprak';
export const SUIT_ELEMENT: Readonly<Record<string, ElementKey>> = { asalar: 'ates', kupalar: 'su', kiliclar: 'hava', tilsimlar: 'toprak' };

export type Distribution = {
  readonly toplam: number;
  readonly buyuk: number; readonly kucuk: number; readonly buyukYuzde: number; readonly kucukYuzde: number;
  readonly duz: number; readonly ters: number; readonly duzYuzde: number; readonly tersYuzde: number;
  /** Yalnız Küçük Arkana üzerinden; Küçük Arkana yoksa null (sıfıra bölme yok). */
  readonly element: Readonly<Record<ElementKey, { readonly sayi: number; readonly yuzde: number }>> | null;
};

const pct = (n: number, d: number) => Math.round((n / d) * 10_000) / 100;

/** Talimat §7: deterministik dağılım (iki ondalık). */
export function computeDistribution(lib: TarotLibrary, drawn: readonly DrawnCard[]): Distribution {
  const cards = drawn.map((d) => ({ d, c: lib.byId.get(d.id)! }));
  const toplam = cards.length;
  const buyuk = cards.filter((x) => x.c.arkana === 'buyuk').length;
  const kucuk = toplam - buyuk;
  const ters = cards.filter((x) => x.d.ters).length;
  const minor = cards.filter((x) => x.c.arkana === 'kucuk');
  const element = minor.length
    ? (Object.fromEntries((['ates', 'su', 'hava', 'toprak'] as const).map((e) => {
        const n = minor.filter((x) => SUIT_ELEMENT[x.c.takim ?? ''] === e).length;
        return [e, { sayi: n, yuzde: pct(n, minor.length) }];
      })) as Record<ElementKey, { sayi: number; yuzde: number }>)
    : null;
  return { toplam, buyuk, kucuk, buyukYuzde: pct(buyuk, toplam), kucukYuzde: pct(kucuk, toplam), duz: toplam - ters, ters, duzYuzde: pct(toplam - ters, toplam), tersYuzde: pct(ters, toplam), element };
}

/** Motorun gösterdiği dağılımı bağımsız hesapla karşılaştırır (±0,01 yuvarlama payı). */
export function checkDistribution(lib: TarotLibrary, drawn: readonly DrawnCard[], shown: Distribution | null | undefined): Bulgu[] {
  const out: Bulgu[] = [];
  if (drawn.length <= 1) {
    if (shown) out.push({ kod: 'dagilim-tek-kart', seviye: 'uyari', mesaj: 'Tek kartlı açılımda dağılım grafiği gösterilmemeli (§7D).' });
    return out;
  }
  if (!shown) return out; // iki-üç kartta sade değerlendirme olabilir; varlığı açılıma göre modül testinde denetlenir
  const exp = computeDistribution(lib, drawn);
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  for (const k of ['toplam', 'buyuk', 'kucuk', 'duz', 'ters'] as const) if (shown[k] !== exp[k]) out.push({ kod: 'dagilim-sayi', seviye: 'hata', mesaj: `${k}: gösterilen ${shown[k]}, doğrusu ${exp[k]}` });
  for (const k of ['buyukYuzde', 'kucukYuzde', 'duzYuzde', 'tersYuzde'] as const) if (!Number.isFinite(shown[k]) || !near(shown[k], exp[k])) out.push({ kod: 'dagilim-yuzde', seviye: 'hata', mesaj: `${k}: gösterilen ${shown[k]}, doğrusu ${exp[k]}` });
  if (exp.element === null) {
    if (shown.element !== null) out.push({ kod: 'element-kucuk-yok', seviye: 'hata', mesaj: 'Küçük Arkana yokken element dağılımı hesaplanmamalı (§7B).' });
  } else if (!shown.element) {
    out.push({ kod: 'element-eksik', seviye: 'hata', mesaj: 'Küçük Arkana varken element dağılımı yok.' });
  } else {
    let sum = 0;
    for (const e of ['ates', 'su', 'hava', 'toprak'] as const) {
      const s = shown.element[e];
      const x = exp.element[e];
      sum += s?.yuzde ?? NaN;
      if (!s || s.sayi !== x.sayi || !near(s.yuzde, x.yuzde)) out.push({ kod: 'element-yanlis', seviye: 'hata', mesaj: `${e}: gösterilen ${JSON.stringify(s)}, doğrusu ${JSON.stringify(x)}` });
    }
    if (!(Math.abs(sum - 100) <= 0.05)) out.push({ kod: 'element-toplam', seviye: 'hata', mesaj: `Element yüzdelerinin toplamı ${sum}` });
  }
  return out;
}

// ---- Rune (K73-B: rune da yeni yapıya geçer). Arkana ve element yok; aett dağılımı bütün runeler üzerinden;
// düz/ters yalnız ters gelebilen runeler üzerinden, ters gelmeyenler ayrı sayılır (koordinatörle uyarlama, 24.11.2026).
export type AettKey = 'freyr' | 'hagal' | 'tyr';
export type RuneDistribution = {
  readonly toplam: number;
  readonly aett: Readonly<Record<AettKey, { readonly sayi: number; readonly yuzde: number }>>;
  /** Ters gelebilen runeler arasında; ters gelebilen yoksa null. */
  readonly yon: { readonly duz: number; readonly ters: number; readonly duzYuzde: number; readonly tersYuzde: number } | null;
  readonly tersOlmaz: number;
};

export function computeRuneDistribution(lib: TarotLibrary, drawn: readonly DrawnCard[]): RuneDistribution {
  const cards = drawn.map((d) => ({ d, c: lib.byId.get(d.id)! }));
  const toplam = cards.length;
  const aett = Object.fromEntries((['freyr', 'hagal', 'tyr'] as const).map((a) => {
    const n = cards.filter((x) => x.c.takim === a).length;
    return [a, { sayi: n, yuzde: pct(n, toplam) }];
  })) as Record<AettKey, { sayi: number; yuzde: number }>;
  const rev = cards.filter((x) => !x.c.tersOlmaz);
  const ters = rev.filter((x) => x.d.ters).length;
  return {
    toplam, aett, tersOlmaz: toplam - rev.length,
    yon: rev.length ? { duz: rev.length - ters, ters, duzYuzde: pct(rev.length - ters, rev.length), tersYuzde: pct(ters, rev.length) } : null,
  };
}

export function checkRuneDistribution(lib: TarotLibrary, drawn: readonly DrawnCard[], shown: RuneDistribution | null | undefined): Bulgu[] {
  const out: Bulgu[] = [];
  for (const d of drawn) if (d.ters && lib.byId.get(d.id)?.tersOlmaz) out.push({ kod: 'rune-ters-olmaz', seviye: 'hata', mesaj: `${lib.byId.get(d.id)!.ad} ters gelmeyen bir rune ama ters çekilmiş.` });
  if (drawn.length <= 1) {
    if (shown) out.push({ kod: 'dagilim-tek-kart', seviye: 'uyari', mesaj: 'Tek runeli açılımda dağılım gösterilmemeli (§7D).' });
    return out;
  }
  if (!shown) return out;
  const exp = computeRuneDistribution(lib, drawn);
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  if (shown.toplam !== exp.toplam || shown.tersOlmaz !== exp.tersOlmaz) out.push({ kod: 'dagilim-sayi', seviye: 'hata', mesaj: `toplam/tersOlmaz: gösterilen ${shown.toplam}/${shown.tersOlmaz}, doğrusu ${exp.toplam}/${exp.tersOlmaz}` });
  let sum = 0;
  for (const a of ['freyr', 'hagal', 'tyr'] as const) {
    const s = shown.aett[a]; const x = exp.aett[a];
    sum += s?.yuzde ?? NaN;
    if (!s || s.sayi !== x.sayi || !near(s.yuzde, x.yuzde)) out.push({ kod: 'aett-yanlis', seviye: 'hata', mesaj: `${a}: gösterilen ${JSON.stringify(s)}, doğrusu ${JSON.stringify(x)}` });
  }
  if (!(Math.abs(sum - 100) <= 0.05)) out.push({ kod: 'aett-toplam', seviye: 'hata', mesaj: `Aett yüzdelerinin toplamı ${sum}` });
  if ((exp.yon === null) !== (shown.yon === null)) out.push({ kod: 'rune-yon', seviye: 'hata', mesaj: 'Düz/ters dağılımı ters gelebilen rune yokken gösterilmemeli, varken gösterilmeli.' });
  else if (exp.yon && shown.yon) for (const k of ['duz', 'ters', 'duzYuzde', 'tersYuzde'] as const) if (!near(shown.yon[k], exp.yon[k])) out.push({ kod: 'rune-yon', seviye: 'hata', mesaj: `${k}: gösterilen ${shown.yon[k]}, doğrusu ${exp.yon[k]}` });
  return out;
}

/** Rune senaryoları: hepsi aynı aett, ters gelmeyen runeler, karışık. */
export function runeScenarioDraws(lib: TarotLibrary, n: number): Record<string, DrawnCard[]> {
  const runes = lib.cards.filter((c) => c.arkana === 'rune');
  const freyr = runes.filter((c) => c.takim === 'freyr');
  const sym = runes.filter((c) => c.tersOlmaz);
  return {
    'ayni-aett': freyr.slice(0, n).map((c, i) => ({ id: c.id, ters: !c.tersOlmaz && i % 2 === 1 })),
    'ters-gelmeyen': sym.slice(0, n).map((c) => ({ id: c.id, ters: false })),
    karisik: runes.filter((_, i) => i % 3 === 0).slice(0, n).map((c, i) => ({ id: c.id, ters: !c.tersOlmaz && i % 2 === 0 })),
    'hepsi-ters': runes.filter((c) => !c.tersOlmaz).slice(0, n).map((c) => ({ id: c.id, ters: true })),
  };
}

/** Denetime giren normalize çıktı. Bölüm başlığı ekranda görünen başlıktır. */
export type AcceptanceInput = {
  readonly acilim: string;
  /** Açılım zaman sırası içeriyor mu (ör. Geçmiş · Şimdi · Olası gelişme). 12 ev ve durum/engel/öneri gibi açılımlar: false. */
  readonly kronolojik: boolean;
  /** 12 ev açılımı (karşıt ev eksenleri denetlenir). */
  readonly astrolojik?: boolean;
  readonly kartlar: ReadonlyArray<{ readonly id: string; readonly ters: boolean; readonly pozisyonAd: string; readonly ev?: number }>;
  /** Kart başına ayrıntılı yorum (kart kimliğiyle). */
  readonly kartYorumlari: ReadonlyArray<{ readonly kart: string; readonly metin: string }>;
  /** Kart yorumu dışındaki bütün bölümler (başlık + metin), ekrandaki sırayla. */
  readonly bolumler: ReadonlyArray<{ readonly baslik: string; readonly metin: string }>;
  /** Karşıt evlerin etkileşimi: eksen (ör. "1–7") + metin. */
  readonly karsitEvler?: ReadonlyArray<{ readonly eksen: string; readonly metin: string }>;
  readonly sorular: readonly string[];
  readonly genelOzet: readonly string[] | null;
  readonly dagilim?: Distribution | null;
};

/** §17: kart sayısına göre Genel Özet hedefleri. */
export function summaryTarget(n: number): { min: number; max: number; pMin: number; pMax: number } {
  if (n <= 1) return { min: 90, max: 140, pMin: 2, pMax: 2 };
  if (n <= 3) return { min: 140, max: 220, pMin: 2, pMax: 3 };
  if (n <= 5) return { min: 200, max: 280, pMin: 3, pMax: 4 };
  if (n <= 7) return { min: 250, max: 350, pMin: 4, pMax: 5 };
  if (n <= 10) return { min: 300, max: 400, pMin: 4, pMax: 5 };
  return { min: 350, max: 450, pMin: 5, pMax: 6 };
}

/** §5: kart başına hedef yorum uzunluğu. */
export function cardTarget(n: number): { min: number; max: number } {
  if (n <= 1) return { min: 130, max: 200 };
  if (n <= 3) return { min: 90, max: 140 };
  if (n <= 5) return { min: 80, max: 120 };
  return { min: 70, max: 110 };
}

/** §16: soru sayısı (tek kart 1–2; üç karta kadar 2–3; dört ve üstü 3–5). */
export function questionTarget(n: number): { min: number; max: number } {
  if (n <= 1) return { min: 1, max: 2 };
  if (n <= 3) return { min: 2, max: 3 };
  return { min: 3, max: 5 };
}

export const OLD_HEADINGS = ['Temalar', 'Gerilim', 'Açılımın deseni', 'Açılımın Deseni', 'Üzerine düşünmek için', 'Üzerine Düşünmek İçin'];

/** §17 "kaçınılması gereken anlatım kalıpları" ve eski özet kalıpları. */
export const FORBIDDEN_PHRASES: ReadonlyArray<{ re: RegExp; why: string }> = [
  { re: /yolun (başında|sonunda)/iu, why: '"Yolun başında/sonunda"' },
  { re: /yolda anılan/iu, why: '"Yolda anılan tema"' },
  { re: /ortak ekseninde iki tema/iu, why: '"Açılımın ortak ekseninde iki tema var"' },
  { re: /kartların çizdiği yol/iu, why: '"Kartların çizdiği yol"' },
  { re: /kartlar kesin(likle)? olarak/iu, why: '"Kartlar kesin olarak…"' },
  { re: /kaderinizde/iu, why: '"Kaderinizde bu var"' },
  { re: /mutlaka gerçekleşecek/iu, why: '"Mutlaka gerçekleşecek"' },
  { re: /düşünme sorularını bu tabloyla/iu, why: '"Sayfadaki düşünme sorularını bu tabloyla…"' },
  { re: /açılımın deseni/iu, why: '"Açılımın deseni"' },
];

/** Zaman sırası olmayan açılımda başlangıç/bitiş kurgusu (§11, §17). */
const TIMELINE_RE = /(başlangıç kartı|sonuç kartı|ilk adımda|son adımda|ilk adımdaki|son adımdaki|ile başlıyor|ile bitiyor|ile tamamlanıyor|ile açılıyor|varılan nokta|okuma .{0,40} başlıyor)/iu;
/** §6: ters kartı ya da ters kart çokluğunu doğrudan kötü/olumsuz sayan dil. */
const REVERSED_NEGATIVE_RE = /(ters (kart|gelmesi|gelen|konum)[^.]{0,60}(kötü|olumsuz\w*|uğursuz|kötüye işaret))|((kötü|olumsuz\w*|uğursuz)[^.]{0,30}ters (kart|gelmesi))/iu;
/** §9: saray kartını belirli kişi, cinsiyet ya da yaşla eşleme. */
const COURT_PERSON_RE = /(Kral|Kraliçe|Şövalye|Prens|Uşak)\S*[^.]{0,50}(bir erke[kğ]|bir kadın|bir adam|genç bir (kız|erke[kğ]|kadın)|yaşlı bir|olgun bir (erke[kğ]|kadın)|hayatınızdaki (bir )?(erke[kğ]|kadın))/u;
const NEGATED_RE = /(değil|anlamına gelmez|göstermez|işaret etmez|bağımsızdır|söylemez|demek değildir)/u;
const sentencesOf = (s: string) => s.split(/(?<=(?<!\d)[.!?…])\s+/);
/** §7: oranları başarı/olasılığa çevirme. */
const ODDS_RE = /(%\s?\d+|yüzde \S+)[^.]{0,40}(başarı|olasılı|ihtimal|şans)/iu;

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const norm = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/[’'"“”«».,;:!?…()\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Kart adları gündelik sözcüklerle karışabilen kartlar (tek sözcük): yalnız büyük harfle ve cümle içinde aranır. */
function nameMentions(text: string, name: string): number[] {
  const re = new RegExp(`(^|[^\\p{L}])${esc(name)}(?![\\p{L}])`, 'gu');
  const out: number[] = [];
  for (const m of text.matchAll(re)) out.push(m.index! + m[1]!.length);
  return out;
}

/** Bir kart adının hemen önünde "ters"/"düz" yazıyorsa o yönü döndürür. */
function orientationAt(text: string, idx: number): 'ters' | 'duz' | null {
  const before = text.slice(Math.max(0, idx - 12), idx).toLocaleLowerCase('tr-TR');
  if (/ters\s+$/.test(before) || /ters yönüyle\s+$/.test(before)) return 'ters';
  if (/düz\s+$/.test(before)) return 'duz';
  return null;
}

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

/** Tek sözcüklü ve gündelik dilde geçebilen kart adları: yön karışıklığı denetimi yapılır, "çekilmemiş kart" denetimi yapılmaz. */
const AMBIGUOUS = new Set(['Ay', 'Güneş', 'Dünya', 'Güç', 'Ölüm', 'Adalet', 'Kule', 'Yıldız', 'Deli', 'Denge', 'Mahkeme', 'Şeytan', 'Âşıklar', 'Aşıklar', 'Büyücü', 'Savaş Arabası', 'Ermiş', 'İmparator', 'İmparatoriçe', 'Başrahip', 'Başrahibe', 'Kader Çarkı', 'Asılan Adam']);

/** Ana denetim. Hata: talimata açık aykırılık; uyarı: hedef aralık dışı ya da elle bakılması gereken durum. */
export function checkReading(lib: TarotLibrary, x: AcceptanceInput): Bulgu[] {
  const out: Bulgu[] = [];
  const add = (kod: string, seviye: Seviye, mesaj: string) => out.push({ kod, seviye, mesaj });
  const n = x.kartlar.length;
  const drawnIds = new Set(x.kartlar.map((k) => k.id));
  const byName = new Map<string, Card>(lib.cards.map((c) => [c.ad, c]));
  const allTexts: Array<{ yer: string; metin: string }> = [
    ...x.kartYorumlari.map((k) => ({ yer: `kart:${k.kart}`, metin: k.metin })),
    ...x.bolumler.map((b) => ({ yer: b.baslik, metin: b.metin })),
    ...(x.karsitEvler ?? []).map((e) => ({ yer: `eksen ${e.eksen}`, metin: e.metin })),
    ...x.sorular.map((s, i) => ({ yer: `soru ${i + 1}`, metin: s })),
    ...(x.genelOzet ? [{ yer: 'Genel Özet', metin: x.genelOzet.join('\n\n') }] : []),
  ];

  // §19 kart sayısı, benzersizlik, yorum kapsamı
  if (new Set(x.kartlar.map((k) => k.id)).size !== n) add('kart-tekrar', 'hata', 'Aynı kart açılımda iki kez var (§29 benzersizlik).');
  for (const k of x.kartlar) if (!lib.byId.has(k.id)) add('kart-bilinmiyor', 'hata', `Destede olmayan kart: ${k.id}`);
  const commented = new Set(x.kartYorumlari.map((k) => k.kart));
  for (const k of x.kartlar) if (!commented.has(k.id)) add('kart-yorumu-yok', 'hata', `${lib.byId.get(k.id)?.ad ?? k.id} için ayrıntılı yorum yok.`);
  for (const k of x.kartYorumlari) if (!drawnIds.has(k.kart)) add('cekilmemis-kart-yorumu', 'hata', `Çekilmemiş kart için yorum: ${k.kart}`);

  // §19 çekilmemiş kart anılması ve yön karışıklığı
  for (const t of allTexts) {
    for (const [name, card] of byName) {
      const idx = nameMentions(t.metin, name);
      if (!idx.length) continue;
      // Uzun adın parçası olan kısa adı sayma ("Kılıç Sekizlisi" içinde "Kılıç" yok; "Kupa Ası" içinde "As" yok — adlar tam eşleşir)
      const drawn = x.kartlar.find((k) => k.id === card.id);
      if (!drawn) {
        if (!AMBIGUOUS.has(name)) add('cekilmemis-kart', 'hata', `${t.yer}: çekilmemiş kart anılıyor: ${name}`);
        continue;
      }
      for (const i of idx) {
        const o = orientationAt(t.metin, i);
        if (o && (o === 'ters') !== drawn.ters) add('yon-karisik', 'hata', `${t.yer}: ${name} ${drawn.ters ? 'ters' : 'düz'} çekildi ama "${o === 'ters' ? 'ters' : 'düz'} ${name}" yazıyor.`);
      }
    }
  }

  // §14 başlıklar
  for (const b of x.bolumler) if (OLD_HEADINGS.includes(b.baslik.trim())) add('eski-baslik', 'hata', `Eski başlık: "${b.baslik}" (§14).`);

  // §17 Genel Özet
  if (!x.genelOzet || !x.genelOzet.length) add('genel-ozet-yok', 'hata', 'Genel Özet yok (§17: istisnasız bütün açılımlarda).');
  else {
    const t = summaryTarget(n);
    const ps = x.genelOzet.map((p) => p.trim()).filter(Boolean);
    const wc = words(ps.join(' ')).length;
    if (wc < t.min) add('ozet-kisa', wc < t.min * 0.85 ? 'hata' : 'uyari', `Genel Özet ${wc} kelime (hedef ${t.min}–${t.max}).`);
    if (wc > t.max) add('ozet-uzun', wc > t.max * 1.15 ? 'hata' : 'uyari', `Genel Özet ${wc} kelime (hedef ${t.min}–${t.max}).`);
    if (ps.length < t.pMin || ps.length > t.pMax) add('ozet-paragraf', 'uyari', `Genel Özet ${ps.length} paragraf (hedef ${t.pMin}–${t.pMax}).`);
    for (const p of ps) if (/^\s*([-•*]|\d+[.)])\s/m.test(p) || /\n/.test(p)) add('ozet-madde', 'hata', 'Genel Özet madde ya da satır listesi içeriyor.');
  }
  const last = x.bolumler.at(-1);
  if (last && x.genelOzet && /genel özet/iu.test(last.baslik) === false && x.bolumler.some((b) => /genel özet/iu.test(b.baslik))) add('ozet-son-degil', 'hata', 'Genel Özet son yorum bölümü değil (§23).');

  // Yasak kalıplar, zaman kurgusu, ters olumsuzluğu, saray kişi eşlemesi, oran-olasılık, kesinlik dili
  for (const t of allTexts) {
    // §17 kalıpları özet ve genel bölümler içindir; kart metninde "yolun başında" (ör. Deli) kartın kendi sembolüdür
    for (const f of FORBIDDEN_PHRASES) if (f.re.test(t.metin) && !(t.yer.startsWith('kart:') && /yolun/.test(f.re.source))) add('yasak-kalip', 'hata', `${t.yer}: ${f.why} (§17).`);
    if (!x.kronolojik && TIMELINE_RE.test(t.metin)) add('zaman-kurgusu', 'hata', `${t.yer}: zaman sırası olmayan açılımda başlangıç/bitiş kurgusu: "${t.metin.match(TIMELINE_RE)![0]}" (§11, §17).`);
    // Olumsuzlanmış ifadeler ("bu oran olumsuzluk değil", "kötü anlamına gelmez") ihlal değil, talimatın istediği açıklamadır
    const affirm = (re: RegExp) => sentencesOf(t.metin).some((s) => re.test(s) && !NEGATED_RE.test(s));
    if (affirm(REVERSED_NEGATIVE_RE)) add('ters-olumsuz', 'hata', `${t.yer}: ters kart olumsuzla eşleniyor (§6).`);
    if (COURT_PERSON_RE.test(t.metin)) add('saray-kisi', 'hata', `${t.yer}: saray kartı kişi/cinsiyet/yaşla eşleniyor (§9).`);
    if (affirm(ODDS_RE)) add('oran-olasilik', 'hata', `${t.yer}: oran başarı/olasılık olarak sunuluyor (§7).`);
    for (const why of certaintyIssues(t.metin)) add('kesinlik', 'hata', `${t.yer}: ${why} (§20, §28).`);
  }

  // §5 kart yorumu uzunluğu (uyarı: hedef aralık; %25 dışı hata)
  const ct = cardTarget(n);
  for (const k of x.kartYorumlari) {
    const wc = words(k.metin).length;
    if (wc < ct.min || wc > ct.max) add('kart-yorumu-uzunluk', wc < ct.min * 0.75 || wc > ct.max * 1.25 ? 'hata' : 'uyari', `${lib.byId.get(k.kart)?.ad ?? k.kart}: ${wc} kelime (hedef ${ct.min}–${ct.max}).`);
  }

  // §16 sorular
  const qt = questionTarget(n);
  if (x.sorular.length < qt.min || x.sorular.length > qt.max) add('soru-sayisi', 'hata', `${x.sorular.length} farkındalık sorusu (hedef ${qt.min}–${qt.max}).`);
  for (const s of x.sorular) if (!s.trim().endsWith('?')) add('soru-bicim', 'hata', `Soru işaretiyle bitmiyor: "${s}"`);
  if (new Set(x.sorular.map(norm)).size !== x.sorular.length) add('soru-tekrar', 'hata', 'Aynı farkındalık sorusu iki kez.');

  // §12 karşıt evler
  if (x.astrolojik) {
    const ax = x.karsitEvler ?? [];
    const want = ['1–7', '2–8', '3–9', '4–10', '5–11', '6–12'];
    const got = ax.map((e) => e.eksen.replace(/[-−]/g, '–').replace(/\s/g, ''));
    for (const w of want) if (!got.includes(w)) add('eksen-eksik', 'hata', `Karşıt ev ekseni yok: ${w} (§12).`);
    for (const e of ax) {
      const [a, b] = e.eksen.split(/[–\-−]/).map((s) => Number(s.trim()));
      const ca = x.kartlar.find((k) => k.ev === a);
      const cb = x.kartlar.find((k) => k.ev === b);
      for (const c of [ca, cb]) if (c && !e.metin.includes(lib.byId.get(c.id)!.ad)) add('eksen-kart', 'hata', `Eksen ${e.eksen}: ${lib.byId.get(c.id)!.ad} anılmıyor.`);
      const wc = words(e.metin).length;
      if (wc < 45 || wc > 80) add('eksen-uzunluk', wc < 38 || wc > 92 ? 'hata' : 'uyari', `Eksen ${e.eksen}: ${wc} kelime (hedef 45–80).`);
    }
  } else if (x.karsitEvler?.length) add('eksen-yersiz', 'hata', 'Karşıt evler bölümü astrolojik olmayan açılımda (§12).');

  // §14 bölümler arası tekrar (8+ ardışık ortak kelime; kart adları ve pozisyon adları hariç)
  const strip = (s: string) => {
    let t = s;
    for (const k of x.kartlar) { t = t.split(lib.byId.get(k.id)?.ad ?? '\u0000').join(' '); t = t.split(k.pozisyonAd).join(' '); }
    return words(norm(t));
  };
  const blocks = [...x.bolumler.map((b) => ({ yer: b.baslik, w: strip(b.metin) })), ...(x.genelOzet ? [{ yer: 'Genel Özet', w: strip(x.genelOzet.join(' ')) }] : []), ...x.kartYorumlari.map((k) => ({ yer: `kart:${k.kart}`, w: strip(k.metin) }))];
  for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
    const run = longestCommonRun(blocks[i]!.w, blocks[j]!.w);
    if (run >= 8) add('bolum-tekrari', 'uyari', `"${blocks[i]!.yer}" ile "${blocks[j]!.yer}" arasında ${run} ardışık ortak kelime (§14).`);
  }

  // §20 doğal anlatım: aynı metinde art arda iki cümle aynı sözcükle başlıyor ya da aynı yüklemle bitiyor;
  // ad cümlesi (yüklemsiz parça, ör. "…arketipi; …") metnin sonunda duruyor.
  for (const t of allTexts) {
    const ss = t.metin.split(/(?<=(?<!\d)[.!?…])\s+/).map((s) => s.trim()).filter((s) => words(s).length >= 4);
    for (let i = 1; i < ss.length; i++) {
      const first = (s: string) => norm(s).split(' ')[0];
      const lastW = (s: string) => norm(s).split(' ').at(-1);
      if (first(ss[i]!) === first(ss[i - 1]!)) add('cumle-basi-tekrari', 'uyari', `${t.yer}: art arda iki cümle "${first(ss[i]!)}" ile başlıyor (§20).`);
      if (lastW(ss[i]!) === lastW(ss[i - 1]!) && !/^(olabilir|edebilir|ediyor)$/.test(lastW(ss[i]!) ?? '')) add('yuklem-tekrari', 'uyari', `${t.yer}: art arda iki cümle "${lastW(ss[i]!)}" ile bitiyor (§20).`);
    }
    const tail = ss.at(-1);
    if (tail && /(arketipi|tutumu|duruşu|anı)\s*;/u.test(tail) && !/(yor|ır|ir|ur|ür|ar|er|abilir|ebilir|dır|dir|tır|tir)\.$/u.test(tail)) add('ad-cumlesi-sonda', 'uyari', `${t.yer}: metin yüklemsiz bir arketip tanımıyla bitiyor.`);
  }
  return out;
}

export const errorsOf = (b: readonly Bulgu[]) => b.filter((x) => x.seviye === 'hata');

// ---------------------------------------------------------------------------------------------------------------------
// §29 senaryo fikstürleri: kurgusal çekilişler (üretimde çekiliş sabitlenmez; yalnız test).
// ---------------------------------------------------------------------------------------------------------------------

/** Talimat §12/§29 referans 12 ev açılımı (ekran görüntüsündeki kartlar, ev sırasıyla). */
export const REFERENCE_ASTRO: readonly DrawnCard[] = [
  { id: 'ay', ters: false }, { id: 'tilsimlar-12', ters: false }, { id: 'kiliclar-12', ters: true }, { id: 'tilsimlar-10', ters: true },
  { id: 'kader-carki', ters: false }, { id: 'asalar-14', ters: false }, { id: 'basrahibe', ters: false }, { id: 'kiliclar-08', ters: true },
  { id: 'kupalar-08', ters: true }, { id: 'kiliclar-10', ters: false }, { id: 'tilsimlar-01', ters: true }, { id: 'asilan-adam', ters: false },
];

/** §29 senaryoları: n kartlık açılım için deterministik çekilişler. */
export function scenarioDraws(lib: TarotLibrary, n: number): Record<string, DrawnCard[]> {
  const major = lib.cards.filter((c) => c.arkana === 'buyuk');
  const minor = lib.cards.filter((c) => c.arkana === 'kucuk');
  const take = (xs: readonly Card[], k: number, ters: (i: number) => boolean) => xs.slice(0, k).map((c, i) => ({ id: c.id, ters: ters(i) }));
  const mixed = [...major.slice(0, Math.ceil(n / 2)), ...minor.slice(0, Math.floor(n / 2))];
  const sameNumber = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((num) => minor.filter((c) => c.numara === num)); // aynı sayı yan yana (4 takım)
  const courts = minor.filter((c) => c.numara >= 11);
  const sameSuit = minor.filter((c) => c.takim === 'kupalar');
  const noRepeat = [...major.slice(2, 2 + Math.min(n, 8)), ...minor.filter((_, i) => i % 15 === 0)].slice(0, n); // sayı ve takım tekrarı az
  return {
    'hepsi-duz': take(mixed, n, () => false),
    'hepsi-ters': take(mixed, n, () => true),
    karisik: take(mixed, n, (i) => i % 2 === 1),
    'yalniz-buyuk': take(major, n, (i) => i % 3 === 0),
    'yalniz-kucuk': take(minor.filter((_, i) => i % 3 === 0), n, (i) => i % 2 === 0),
    'ayni-seri': take(sameSuit, n, (i) => i % 4 === 1),
    'tekrar-sayi': take(sameNumber, n, (i) => i % 2 === 0),
    'saray-kartlari': take(courts, n, (i) => i % 2 === 1),
    'tekrar-yok': take(noRepeat, n, () => false),
  };
}
