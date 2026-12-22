import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';

import { z } from 'zod';

import { localized } from '../../i18n/locale.ts';
import { enUrlOf, parseEn, readContent } from './overlay.ts';

import { loadSourceReadings, type SourceReadingLib } from '../tarot/source-reading.ts';

import { loadTarotSummaryTemplates, type TarotSummaryTemplates } from '../tarot/summary.ts';

/**
 * Tarot içerik kütüphanesi: backend/content/tarot/. JSON dosyaları sunucu açılırken zod ile doğrulanır;
 * hatalı içerikle sunucu başlamaz. İçerik sürümü, dosyaların SHA-256 özetidir (aynı sürüm → aynı yorum).
 */

export const CONTENT_DIR = new URL('../../../content/tarot/', import.meta.url);

export const AREAS = ['genel', 'ask', 'ayrilik-barisma', 'evlilik-aile', 'kariyer', 'para', 'kisisel-gelisim'] as const;
export type Area = (typeof AREAS)[number];
export const POSITIONS = ['gecmis', 'simdi', 'olasi-gelisme'] as const;
export type Position = (typeof POSITIONS)[number];

const Text = z.string().min(40).max(280);
const AreaTexts = z.object(Object.fromEntries(AREAS.map((a) => [a, Text])) as Record<Area, typeof Text>).strict();
const Themes = z.record(z.string(), z.number().gt(0).max(1));

export const CardSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    numara: z.number().int().min(0),
    ad: z.string().min(2),
    /** Ad 3. tekil iyelik ekiyle bitiyor mu (Kader Çarkı → "Kader Çarkı'nın"): ek çekimi için. */
    iyelik: z.boolean(),
    /** Tarot: büyük/küçük arkana. Rune: "rune". */
    arkana: z.enum(['buyuk', 'kucuk', 'rune']),
    /** Tarot takımı ya da rune ailesi (aett: Freyr, Hagal, Tyr). */
    takim: z.enum(['asalar', 'kupalar', 'kiliclar', 'tilsimlar', 'freyr', 'hagal', 'tyr']).optional(),
    /** Rune işareti (Unicode, ör. ᚠ). */
    isaret: z.string().min(1).max(4).optional(),
    astroloji: z.string().optional(),
    element: z.enum(['ateş', 'su', 'hava', 'toprak']).optional(),
    semboller: z.array(z.string().min(3)).min(3),
    sembolAciklama: Text,
    /** Runeler için kültürel bilgi (ortaçağ rune şiirlerine dayalı, özgün anlatım; avukat görüşü m.11). */
    kultur: z.string().min(40).max(400).optional(),
    /** Simetrik runeler (Gebo, Isa…) ters gelmez: ters alanları yazılmaz. */
    tersOlmaz: z.boolean().optional(),
    anahtar: z.object({ duz: z.array(z.string()).min(3), ters: z.array(z.string()).min(3).optional() }).strict(),
    temalar: z.object({ duz: Themes, ters: Themes.optional() }).strict(),
    anlam: z.object({ duz: AreaTexts, ters: AreaTexts.optional() }).strict(),
    pozisyon: z.object(Object.fromEntries(POSITIONS.map((p) => [p, Text])) as Record<Position, typeof Text>).strict(),
    soru: z.object({ duz: z.string().endsWith('?'), ters: z.string().endsWith('?').optional() }).strict(),
    kaynak: z.string().optional(),
    durum: z.enum(['taslak', 'gozden-gecirildi']).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const has = [c.anahtar.ters, c.temalar.ters, c.anlam.ters, c.soru.ters].map((x) => x !== undefined);
    if (c.tersOlmaz && has.some(Boolean)) ctx.addIssue({ code: 'custom', message: `${c.id}: ters gelmeyen kartta ters alanı olamaz` });
    if (!c.tersOlmaz && !has.every(Boolean)) ctx.addIssue({ code: 'custom', message: `${c.id}: ters alanları eksik` });
  });
export type Card = z.infer<typeof CardSchema>;

/**
 * Kart derinlik içeriği (tarot yeniden yapılandırma §4–6): arketip, düz gelişte destekleyici potansiyel ve gölge yön, ters
 * gelişte okuma türü (§6 listesi), yapıcı imkân ve dikkat noktası. Ters kart otomatik olumsuz yorumlanmaz: ters.potansiyel
 * her kartta yapıcı bir imkân anlatır. Ters gelmeyen runelerde ters alanı yoktur. Dosya: <kütüphane>/derinlik.json.
 */
export const TERS_OKUMA = ['engellenmis-potansiyel', 'ice-yonelim', 'gecikme', 'dengesizlik', 'bastirilmis-duygu', 'asirilik', 'kontrol-eksikligi', 'icsel-direnc', 'farkindalik-eksikligi', 'sinirin-asilmasi', 'iyilesme', 'sorgulama'] as const;
const DepthText = z.string().min(60).max(320);
const OdakText = z.string().min(120).max(480);
const DepthEntry = z.object({
  arketip: z.string().min(50).max(280),
  /** odak: ana mesaj ve kişisel farkındalık açısı (iki cümle); kısa açılımlarda ayrı bir öğe olarak kullanılır. */
  duz: z.object({ potansiyel: DepthText, golge: DepthText, odak: OdakText }).strict(),
  ters: z.object({ okuma: z.array(z.enum(TERS_OKUMA)).min(1).max(2), potansiyel: DepthText, dikkat: DepthText, odak: OdakText }).strict().optional(),
}).strict();
export type CardDepth = z.infer<typeof DepthEntry>;
export type Orientation = 'duz' | 'ters';

/** Kartın bir yönü (ters alanları şema gereği tersOlmaz olmayan kartlarda vardır). */
export function side(c: Card, o: Orientation) {
  if (o === 'ters' && c.tersOlmaz) throw new Error(`${c.id} ters gelmez`);
  return { anahtar: c.anahtar[o]!, temalar: c.temalar[o]!, anlam: c.anlam[o]!, soru: c.soru[o]! };
}

const ThemeFile = z.object({
  aciklama: z.string(),
  temalar: z.record(z.string(), z.object({ ad: z.string(), karsit: z.string().optional() }).strict()),
});
export type ThemeDictionary = z.infer<typeof ThemeFile>['temalar'];

const Variants = z.array(z.string().min(10)).min(1);
const TemplateFile = z
  .object({
    aciklama: z.string(),
    cerceve: z.object({ kehanet: Variants, zaman: Variants, zihin: Variants, karar: Variants, diger: Variants }).strict(),
    'pozisyon-ters': z.object(Object.fromEntries(POSITIONS.map((p) => [p, Variants])) as Record<Position, typeof Variants>).strict(),
    'ortak-iki': Variants,
    'ortak-bir': Variants,
    'ortak-yok': Variants,
    gerilim: Variants,
    'soru-gerilim-birlik': Variants,
    'desen-ters': Variants,
    'desen-buyuk': Variants,
    'desen-takim': z.record(z.string(), Variants),
    'ikinci-konu': Variants,
    kapanis: Variants,
  })
  .strict();
export type Templates = z.infer<typeof TemplateFile>;

const PairFile = z.object({
  aciklama: z.string(),
  ciftler: z.array(z.object({ a: z.string(), b: z.string(), yon: z.enum(['duz', 'herhangi']).optional(), metin: Text }).strict()),
});
export type PairRule = z.infer<typeof PairFile>['ciftler'][number];

/** K29: tarotta yalnızca bu açılımlar ücretsiz olabilir; içerik dosyasındaki bir hata Premium kuralını gevşetemez. */
export const FREE_SPREADS: readonly string[] = ['tek', 'uc'];
/** K36: runede ücretsiz olabilecek açılımlar (kullanıcı talimatı, 22.11.2026). */
/** K107 (29.11.2026 kullanıcı kararı: "runede günlük ücretsiz olsun diğer açılımlar ücretli olsun"): yalnız günlük ücretsiz açılımlar. */
export const RUNE_FREE_SPREADS: readonly string[] = ['gunun-runu', 'gunun-enerjisi'];
/** Bir açılımdaki en fazla kart (astrolojik açılım: 12 ev). */
export const SPREAD_MAX_CARDS = 12;
const Slug = z.string().regex(/^[a-z0-9-]+$/);
const PositionDef = z
  .object({
    ad: z.string().min(2).max(40),
    aciklama: z.string().min(10).max(160),
    /** Kartın bu pozisyonda okunacağı alan (verilmezse sorudan çıkarılan alan). */
    alan: z.enum(AREAS).optional(),
    /** Tema puanlamasındaki ağırlık (varsayılan 1). */
    agirlik: z.number().gt(0).max(2).optional(),
    /** Giriş cümleleri; kart metni olan pozisyonlarda (geçmiş, şimdi, olası gelişme) yazılmaz. */
    duz: Variants.optional(),
    ters: Variants.optional(),
  })
  .strict();
export type PositionDef = z.infer<typeof PositionDef>;
const SpreadDef = z
  .object({
    id: Slug,
    ad: z.string().min(2).max(60),
    /** Ücretsiz planda kullanılamaz (K29: tek ve üç kart ücretsiz). */
    premium: z.boolean(),
    kisa: z.string().min(5).max(80),
    aciklama: z.string().min(20).max(320),
    ipucu: z.string().min(10).max(200).optional(),
    pozisyonlar: z.array(Slug).min(1).max(SPREAD_MAX_CARDS),
    /** K36: kategori (rune menüleri), hazır sorular, yerleşim [sütun, satır], soru genel ise varsayılan alan. */
    kategori: Slug.optional(),
    sorular: z.array(z.string().min(10).max(160).endsWith('?')).max(8).optional(),
    duzen: z.array(z.tuple([z.number().int().min(0).max(4), z.number().int().min(0).max(4)])).optional(),
    alan: z.enum(AREAS).optional(),
    /** Günlük açılım: aynı kullanıcı, aynı gün aynı runeler (kayıt tutmadan; K36-1). */
    gunluk: z.boolean().optional(),
    /** Tek Soruluk Rune: sembolik eğilim bölümü (K36-3). */
    evetHayir: z.boolean().optional(),
    /** Ruh kartı açılımı (Tarot bilgi tabanı talimatı §12–§13): ilk konum profilin doğum tarihinden hesaplanan ruh kartıdır
     * (çekilmez, düz); diğer konumlar için yalnız Büyük Arkana kartları çekilir. */
    ruhKarti: z.boolean().optional(),
  })
  .strict();
export type SpreadDef = z.infer<typeof SpreadDef>;
const Category = z.object({ id: Slug, ad: z.string().min(2).max(60), kisa: z.string().min(5).max(80), aciklama: z.string().min(10).max(320) }).strict();
const Tendency = z.object({ aciklama: z.string(), destekleyen: z.array(Slug), kosullu: z.array(Slug), temkinli: z.array(Slug) }).strict();
export type TendencyTable = z.infer<typeof Tendency>;
/** Açılım dosyası şeması; freeIds dışındaki açılımlar ücretsiz olamaz. */
export const spreadFileSchema = (freeIds: readonly string[]) => z
  .object({
    aciklama: z.string(),
    kategoriler: z.array(Category).optional(),
    /** Giriş cümlesi yazılmamış pozisyonlar için ortak kalıp ({poz}, {kart}). */
    genelGiris: z.object({ duz: Variants, ters: Variants }).strict().optional(),
    egilim: Tendency.optional(),
    acilimlar: z.array(SpreadDef).min(1),
    pozisyonlar: z.record(Slug, PositionDef),
  })
  .strict()
  .superRefine((f, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    const ids = f.acilimlar.map((s) => s.id);
    if (new Set(ids).size !== ids.length) issue('aynı açılım kimliği iki kez');
    for (const s of f.acilimlar) {
      if (!s.premium && !freeIds.includes(s.id)) issue(`${s.id}: yalnızca ${freeIds.join(', ')} ücretsiz olabilir (K29/K36)`);
      if (new Set(s.pozisyonlar).size !== s.pozisyonlar.length) issue(`${s.id}: aynı pozisyon iki kez`);
      for (const p of s.pozisyonlar) if (!f.pozisyonlar[p]) issue(`${s.id}: tanımsız pozisyon ${p}`);
      if (s.kategori && !f.kategoriler?.some((k) => k.id === s.kategori)) issue(`${s.id}: tanımsız kategori ${s.kategori}`);
      if (s.duzen && s.duzen.length !== s.pozisyonlar.length) issue(`${s.id}: yerleşim sayısı pozisyon sayısıyla aynı olmalı`);
      if (s.evetHayir && !f.egilim) issue(`${s.id}: evet/hayır için eğilim tablosu gerekli`);
    }
    for (const [id, p] of Object.entries(f.pozisyonlar)) {
      const cardText = (POSITIONS as readonly string[]).includes(id);
      if (cardText && (p.duz || p.ters)) issue(`${id}: kart metni olan pozisyona giriş cümlesi yazılmaz`);
      if (!cardText && (!p.duz || !p.ters) && !f.genelGiris) issue(`${id}: düz ve ters giriş cümleleri (ya da genelGiris) gerekli`);
    }
  });
export const SpreadFile = spreadFileSchema(FREE_SPREADS);

export type TarotLibrary = {
  readonly cards: readonly Card[];
  readonly byId: ReadonlyMap<string, Card>;
  readonly themes: ThemeDictionary;
  readonly templates: Templates;
  readonly pairs: readonly PairRule[];
  readonly spreads: readonly SpreadDef[];
  readonly spreadById: ReadonlyMap<string, SpreadDef>;
  readonly positions: Readonly<Record<string, PositionDef>>;
  readonly categories: ReadonlyArray<z.infer<typeof Category>>;
  readonly generalIntro: { readonly duz: readonly string[]; readonly ters: readonly string[] } | null;
  readonly tendency: TendencyTable | null;
  /** Kart derinlik içeriği (id → derinlik); dosya yoksa null. */
  readonly depth: ReadonlyMap<string, CardDepth> | null;
  /** Genel Özet kalıpları (tarot ve rune ortak; sürüm özetine katılmaz, kart metinleri değişmez). */
  readonly summary?: TarotSummaryTemplates;
  /** Kaynak kitap bilgi tabanı ve yorum katmanı (K95; yalnız tarot dizininde, kaynak/ varsa). */
  readonly source?: SourceReadingLib | null;
  readonly version: string;
};

/** Pozisyon metni kartın kendisinde mi (geçmiş, şimdi, olası gelişme)? */
export const isCardPosition = (p: string): p is Position => (POSITIONS as readonly string[]).includes(p);

/**
 * Yorum metinlerinde bulunmaması gereken ifadeler (avukat görüşü m.10, m.11; K20).
 * Kart adı ("Ölüm") bu denetimin dışındadır; metinler kartın bedensel bir son anlamına gelmediğini söyler.
 */
export const BANNED: ReadonlyArray<{ readonly re: RegExp; readonly why: string }> = [
  { re: /\bkesin(likle)?\b|\bmutlaka\b|\bgaranti\w*|\basla\b/iu, why: 'kesinlik dili' },
  { re: /(acak|ecek)(sınız|siniz|sın|sin|tır|tir)\b/iu, why: 'kesin gelecek bildirimi' },
  // Küçük harf "ölüm" yasak; büyük harfli "Ölüm" kartın adıdır (metinde "Ters Ölüm" geçebilir).
  { re: /(^|\s)(ölüm|ölec|ölür|hastal|Hastal|hamile|Hamile|gebe|Gebe|kanser|Kanser|ameliyat|Ameliyat)/u, why: 'sağlık/ölüm ifadesi' },
  { re: /aldat|\b(sizi|seni) seviyor\b|\bsizi düşünüyor\b/iu, why: 'başkasının duygusunu bilme iddiası' },
  // "büyü" (sihir) yasak; "büyüme", "büyük", "Büyücü" serbest.
  { re: /\blanet|\bnazar\b|(^|\s)büyü(\s|ler|yü\b|sü\b)|\bkaderiniz\b/iu, why: 'korku/kader dili' },
  { re: /(^|\s)(sen|senin|sana|seni)(\s|[.,?!]|$)/iu, why: '"siz" yerine "sen" hitabı' },
  // Şans/uğur kökü kelime sınırıyla (Türkçe harfler için \p{L}); "şanson", "şansölye", "nişansa", "uğurlamak" serbest.
  { re: /(?<!\p{L})(şans(?!on|ölye)\p{L}*|kısmet\p{L}*|talih\p{L}*|uğurlu|uğursuz|uğur(?!\p{L}))/iu, why: 'şans/uğur dili' },
  // "İ" (U+0130) /i bayrağıyla "i"ye katlanmaz; büyük harfli başlangıç ayrıca yazılır.
  { re: /(?<!\p{L})[iİ]yi haber/iu, why: '"iyi haber" kehaneti' },
];

/** Bir kartın tüm metinleri (denetim ve önizleme için), alan adlarıyla. */
export function cardTexts(c: Card): Array<{ field: string; text: string }> {
  const out = [{ field: 'sembolAciklama', text: c.sembolAciklama }];
  if (c.kultur) out.push({ field: 'kultur', text: c.kultur });
  const sides = c.tersOlmaz ? (['duz'] as const) : (['duz', 'ters'] as const);
  for (const o of sides) for (const a of AREAS) out.push({ field: `anlam.${o}.${a}`, text: side(c, o).anlam[a] });
  for (const p of POSITIONS) out.push({ field: `pozisyon.${p}`, text: c.pozisyon[p] });
  for (const o of sides) out.push({ field: `soru.${o}`, text: side(c, o).soru });
  return out;
}

/** Rune içerik kütüphanesi: backend/content/rune/ (tema sözlüğü tarotla ortaktır). */
export const RUNE_DIR = new URL('../../../content/rune/', import.meta.url);
export const loadRuneLibrary = (dir: URL = RUNE_DIR) => loadTarotLibrary(dir, new URL('temalar.json', CONTENT_DIR), RUNE_FREE_SPREADS);

/** Kütüphane yükleyici (tarot ve rune). Tema sözlüğü verilmezse dizindeki temalar.json okunur. */
export function loadTarotLibrary(dir: URL = CONTENT_DIR, themesFile: URL = new URL('temalar.json', dir), freeSpreads: readonly string[] = FREE_SPREADS): TarotLibrary {
  // İngilizce sürüm: content/en/<aynı yol> katmanı isteğin diline göre okunur; sürüm Türkçe dosyalardan (iki dilde aynı tohum)
  const files = [themesFile, ...['kaliplar.json', 'ciftler.json', 'derinlik.json', 'acilimlar.json'].map((f) => new URL(f, dir)),
    ...(existsSync(new URL('kartlar/', dir)) ? readdirSync(new URL('kartlar/', dir)).map((f) => new URL(`kartlar/${f}`, dir)) : [])];
  const tr = buildLibrary(dir, themesFile, freeSpreads, false);
  if (!files.some((u) => enUrlOf(u))) return tr;
  return localized(tr, { ...buildLibrary(dir, themesFile, freeSpreads, true), version: tr.version });
}

function buildLibrary(dir: URL, themesFile: URL, freeSpreads: readonly string[], en: boolean): TarotLibrary {
  const read = (u: URL) => readContent(u, en);
  const parse = <T>(u: URL, f: () => T): T => parseEn(u, en, f);
  const sha = createHash('sha256');
  // Satır sonları normalize edilir: Windows (CRLF) ve Linux/Docker (LF) kopyaları aynı içerik sürümünü ve aynı metni üretir
  const hash = { update: (s: string) => sha.update(s.replace(/\r\n/g, '\n')), digest: (e: 'hex') => sha.digest(e) };
  const themesC = read(themesFile);
  hash.update(themesC.raw);
  const themes = parse(themesFile, () => ThemeFile.parse(themesC.json)).temalar;
  const templatesU = new URL('kaliplar.json', dir), templatesC = read(templatesU);
  hash.update(templatesC.raw);
  const templates = parse(templatesU, () => TemplateFile.parse(templatesC.json));
  const pairsU = new URL('ciftler.json', dir), pairsC = read(pairsU);
  hash.update(pairsC.raw);
  const pairs = parse(pairsU, () => PairFile.parse(pairsC.json)).ciftler;
  const cardDir = new URL('kartlar/', dir);
  const cards: Card[] = [];
  for (const f of readdirSync(cardDir).filter((x) => x.endsWith('.json')).sort()) {
    const u = new URL(f, cardDir), c = read(u);
    hash.update(c.raw);
    cards.push(...parse(u, () => z.array(CardSchema).parse(c.json)));
  }
  // Derinlik içeriği: her kart için bir kayıt; ters gelmeyen kartta ters alanı yok, ters gelebilen kartta zorunlu
  const depthUrl = new URL('derinlik.json', dir);
  let depth: Map<string, CardDepth> | null = null;
  if (existsSync(depthUrl)) {
    const dc = read(depthUrl);
    hash.update(dc.raw);
    const d = parse(depthUrl, () => z.object({ aciklama: z.string(), kartlar: z.record(z.string(), DepthEntry) }).strict().parse(dc.json)).kartlar;
    for (const c of cards) {
      const e = d[c.id];
      if (!e) throw new Error(`derinlik.json: kart eksik: ${c.id}`);
      if (c.tersOlmaz ? !!e.ters : !e.ters) throw new Error(`derinlik.json: ${c.id} ters alanı ${c.tersOlmaz ? 'olmamalı' : 'eksik'}`);
    }
    for (const id of Object.keys(d)) if (!cards.some((c) => c.id === id)) throw new Error(`derinlik.json: bilinmeyen kart: ${id}`);
    depth = new Map(Object.entries(d));
  }
  const spreadsU = new URL('acilimlar.json', dir), spreadsC = read(spreadsU);
  hash.update(spreadsC.raw);
  const spreadFile = parse(spreadsU, () => spreadFileSchema(freeSpreads).parse(spreadsC.json));
  for (const s of spreadFile.acilimlar) {
    if (s.pozisyonlar.length > cards.length) throw new Error(`${s.id}: destede yeterli kart yok`);
  }
  if (spreadFile.egilim) {
    const ids = new Set(cards.map((c) => c.id));
    const all = [...spreadFile.egilim.destekleyen, ...spreadFile.egilim.kosullu, ...spreadFile.egilim.temkinli];
    for (const id of all) if (!ids.has(id)) throw new Error(`eğilim tablosunda bilinmeyen kart: ${id}`);
    if (new Set(all).size !== all.length || all.length !== cards.length) throw new Error('eğilim tablosu her kartı tam bir kez içermeli');
  }
  // Kaynak katmanı (K95): kaynak/kartlar.json varsa yüklenir; sürüm özetine katılır (içerik değişince önbellek anahtarı değişir).
  const sourceDir = new URL('kaynak/', dir);
  const source = existsSync(new URL('kartlar.json', sourceDir)) ? loadSourceReadings(sourceDir, en) : null;
  if (source) hash.update(source.version);
  return {
    cards, byId: new Map(cards.map((c) => [c.id, c])), themes, templates, pairs, source,
    spreads: spreadFile.acilimlar, spreadById: new Map(spreadFile.acilimlar.map((s) => [s.id, s])), positions: spreadFile.pozisyonlar,
    categories: spreadFile.kategoriler ?? [], generalIntro: spreadFile.genelGiris ?? null, tendency: spreadFile.egilim ?? null,
    summary: loadTarotSummaryTemplates(undefined, en),
    depth,
    version: hash.digest('hex').slice(0, 12),
  };
}
