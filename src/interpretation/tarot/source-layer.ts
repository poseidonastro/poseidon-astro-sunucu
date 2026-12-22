import { bilingual, parseEn, readContent } from '../content/overlay.ts';

import { z } from 'zod';

import { isEn } from '../../i18n/locale.ts';
import { labelEn, lowerL, up1En } from './en-text.ts';

import type { Area, Card } from '../content/tarot.ts';
import { SOURCE_KB_DIR } from './source-kb.ts';
import type { SourceReadingLib } from './source-reading.ts';

/**
 * Tarot kaynak katmanı (K95; Tarot bilgi tabanı talimatı §6–§9). Mevcut kural tabanlı yorumun üzerine, kaynak kitaptan
 * türetilmiş yorum katmanını ekler: kart yorumlarına kitabın sembol dili ve konu anlamı; "Astrolojik ve Elementel
 * Dinamikler", "Olası Gelişim Süreci" ve "Kartların Size Rehberliği" bölümleri; destekleyici ve dikkat bölümlerine kitaptaki
 * destek ve dikkat notları. Yalnız tarot kartlarında çalışır (rune etkilenmez). Kitapta olmayan alan için metin üretmez.
 */

const SeriDef = z.object({ element: z.string(), burclar: z.string(), mevsim: z.string(), zaman: z.string(), tema: z.string() }).strict();
const Kaliplar = z.object({
  aciklama: z.string(),
  seri: z.object({ asalar: SeriDef, tilsimlar: SeriDef, kupalar: SeriDef, kiliclar: SeriDef }).strict(),
  astroloji: z.object({
    giris: z.array(z.string()).min(1), elementTek: z.string(), elementBaskin: z.string(), elementDengeli: z.string(), elementEksik: z.string(), elementEksikCok: z.string(),
    buyukArkana: z.string(), zaman: z.string(), zamanKart: z.string(),
  }).strict(),
  gelisim: z.object({ giris: z.array(z.string()).min(1), kart: z.string() }).strict(),
  rehberlik: z.object({ giris: z.array(z.string()).min(1), kart: z.string(), ters: z.array(z.string()).min(1), duz: z.array(z.string()).min(1) }).strict(),
  atif: z.string(),
  aciklamaNotu: z.string(),
}).strict();
export type SourceTemplates = z.infer<typeof Kaliplar>;
export const loadSourceTemplates = (dir: URL = SOURCE_KB_DIR): SourceTemplates => {
  const u = new URL('kaliplar.json', dir);
  return bilingual([u], (en) => { const c = readContent(u, en); return parseEn(u, en, () => Kaliplar.parse(c.json)); });
};

type Seri = keyof SourceTemplates['seri'];
const SERI: readonly Seri[] = ['asalar', 'tilsimlar', 'kupalar', 'kiliclar'];

export type LayerCtx = {
  readonly src: SourceReadingLib;
  readonly T: SourceTemplates;
  readonly cards: readonly Card[];
  readonly positionNames: readonly string[];
  /** Konum kimlikleri (ör. engel, oneri, olasi-gelisme): kitap metni kartın açılımdaki rolüne göre seçilir. */
  readonly positionIds: readonly string[];
  /** Kart metninde kullanılan kitap notları (destek/dikkat/tavsiye); bölümlerde tekrar edilmez. */
  readonly used: Set<string>;
  /** Kartın konumu gelecek/sonuç türünde mi (olası gelişim süreci için). */
  readonly futurePositions: readonly number[];
  /** Tavsiye/öneri konumları önce (rehberlik sırası). */
  readonly area: Area;
  readonly keywords: ReadonlyArray<readonly string[]>;
  /** Kartın ters gelip gelmediği. K96 (kullanıcı, 28.11.2026): ters açılım sürer, ters anlam uygulamadaki mevcut içerikten gelir;
   * kitapta ters anlam olmadığı için ters karta kitabın düz anlamları (konu, destek, dikkat, tavsiye) eklenmez, yalnız yöne
   * bağlı olmayan sembol ve astroloji bilgisi eklenir. */
  readonly reversed: readonly boolean[];
  readonly pick: (xs: readonly string[]) => string;
  readonly fill: (tpl: string, vars: Record<string, string | number>) => string;
  /** Metinle 8 kelimelik örtüşme varsa true (aynı bilgi iki kez yazılmaz). */
  readonly overlaps: (existing: string, add: string) => boolean;
  /** Ters kartlar için uygulamanın kendi içeriğinden öneri cümlesi (rehberlik); kart metninde geçmişse null. */
  readonly tersOneri?: ReadonlyArray<string | null>;
};

const AREA_KEY: Record<Area, 'genel' | 'ask' | 'kariyer' | 'para' | 'kisisel-gelisim'> = {
  genel: 'genel', ask: 'ask', 'ayrilik-barisma': 'ask', 'evlilik-aile': 'ask', kariyer: 'kariyer', para: 'para', 'kisisel-gelisim': 'kisisel-gelisim',
};

/** Kart yorumuna eklenecek kaynak metni (sembol dili + konu anlamı); kart için katman yoksa null. */
export function cardSourceText(ctx: LayerCtx, i: number, existing: string): string | null {
  const c = ctx.cards[i]!;
  const r = ctx.src.cards.get(c.id);
  if (!r) return null;
  const areaText = r.alan[AREA_KEY[ctx.area]] ?? r.alan.genel;
  // Konuma uygun kitap notu (kullanıcı isteği 28.11.2026: uzun yorumlarda açılım uyumu): engel/zorluk → dikkat,
  // öneri/eylem → tavsiye, olası gelişme/hedef/güçlü yan → destek; diğerleri konu anlamı. Not yoksa konu anlamı.
  const pos = ctx.positionIds[i] ?? '';
  const role = /engel|zorluk|gizli-etki|umut-kaygi/.test(pos) ? r.dikkat : /oneri|eylem/.test(pos) ? r.tavsiye : /olasi-gelisme|hedef|guclu-yan|gelisme/.test(pos) ? r.destek : null;
  if (role && !ctx.reversed[i]) ctx.used.add(role);
  let fullArea = ctx.reversed[i] ? null : role ?? areaText;
  // Alan açılışı tekrarı (bağımsız okuma D4, 28.11.2026): ilk karttan sonra "Kişisel gelişim açısından" atlanır; "İş hayatında bu kart"
  // kartın adıyla kurulur. Soru alanı açılımda zaten belli; anlam değişmez.
  if (fullArea && fullArea === areaText && isEn()) {
    // İngilizce karşılık (koordinatör notu 2): "At work, this card …", "In terms of personal growth, …"
    if (/(^|[.!?] )At work,/u.test(existing)) fullArea = fullArea.replace(/^At work, this card /u, `${c.ad} `).replace(/^At work, /u, '').replace(/^\p{Ll}/u, (ch) => ch.toUpperCase());
    else if (ctx.used.has('#alan-acilisi')) fullArea = fullArea.replace(/^At work, this card /u, `At work, ${c.ad} `);
    if (ctx.used.has('#alan-acilisi') || /In terms of personal growth,/u.test(existing)) fullArea = fullArea.replace(/^In terms of personal growth, (\p{L})/u, (_m, ch: string) => ch.toUpperCase());
    ctx.used.add('#alan-acilisi');
  } else if (fullArea && fullArea === areaText) {
    if (/İş hayatında/u.test(existing)) {
      // Kartın kendi metni zaten "İş hayatında…" diyorsa açılış tekrar edilmez: "Kupa Ası yeni bir iş…" (kart adlarında düzenli
      // ifade özel karakteri yok)
      fullArea = fullArea.replace(/^İş hayatında bu kart,?\s/u, `${c.ad} `);
      if (fullArea.startsWith(`İş hayatında ${c.ad}`)) fullArea = fullArea.slice('İş hayatında '.length).replace(new RegExp(`^${c.ad},?\\s`, 'u'), `${c.ad} `);
    } else if (ctx.used.has('#alan-acilisi')) {
      fullArea = fullArea.replace(/^İş hayatında bu kart,?\s/u, `${c.ad} iş hayatında `);
    }
    if (ctx.used.has('#alan-acilisi') || /Kişisel gelişim açısından/u.test(existing)) fullArea = fullArea.replace(/^Kişisel gelişim açısından (?=\p{Lu})/u, '');
    ctx.used.add('#alan-acilisi');
  }
  // Uzun açılımda toplam uzunluk §8 aralığına yaklaşsın; kartın ana anlamı ilk cümlelerdedir.
  // 6+ kart: konuma özel not (dikkat/tavsiye/destek) ilk iki cümle, genel konu anlamı ilk cümle.
  const cut = ctx.cards.length >= 6 ? (role ? 2 : 1) : 99;
  const area = fullArea ? fullArea.split(/(?<=[.!?])\s+/).slice(0, cut).join(' ') : null;
  // Uzunluk dengesi (talimat §8): kart sayısı arttıkça kart başına eklenen kitap metni azalır.
  // 1 kart: sembol + konu + astroloji (§9: tek kartta ayrı bölüm yok); 2–3: sembol + konu; 4–6: konu (sembol yalnız ilk kartta);
  // 7+: yalnız konu. Ters kartta konu anlamı eklenmez (K96).
  const n = ctx.cards.length;
  // Uzunluk dengesi (§8): 1 kart → sembolün tamamı; 2–3 kart → sembolün ilk iki cümlesi; 4+ kart → yalnız konuma uygun not.
  const sentences = r.sembol.split(/(?<=[.!?])\s+/);
  const symbol = n === 1 ? r.sembol : n <= 3 ? sentences.slice(0, 2).join(' ') : null;
  const parts = [symbol, area, ...(n === 1 && r.astroloji ? [r.astroloji] : [])].filter((t): t is string => !!t && !ctx.overlaps(existing, t));
  return parts.length ? parts.join(' ') : null;
}

/** "Astrolojik ve Elementel Dinamikler": kartların kitaptaki astrolojik karşılıkları, seri element dağılımı ve sembolik zaman. */
export function astrologySection(ctx: LayerCtx): string | null {
  const out: string[] = [];
  // Kart başına astrolojik karşılık en fazla 3 kartta (§8 uzunluk dengesi): önce durum/ilk konum, sonra Büyük Arkana, sonra sıra.
  const order = ctx.cards.map((c, i) => ({ c, i })).sort((a, b) => rank(a) - rank(b));
  function rank(x: { c: Card; i: number }) { return x.i === 0 ? -100 : (x.c.arkana === 'buyuk' ? -50 : 0) + x.i; }
  // Aynı seriden ikinci ve sonraki kartta seri burçlarını sayan cümle atlanır (seri bilgisi aşağıda bir kez verilir; bağımsız okuma
  // bulgusu D1, 28.11.2026). Kalan metin kartın adını anmıyorsa başına kart adı konur.
  const seenSeries = new Set<string>();
  const astro = order.map(({ c }) => {
    const t = ctx.src.cards.get(c.id)?.astroloji ?? null;
    if (!t) return null;
    const ser = (SERI as readonly string[]).includes(c.takim ?? '') ? (c.takim as Seri) : null;
    if (!ser) return withName(c, t);
    if (!seenSeries.has(ser)) { seenSeries.add(ser); return withName(c, t); }
    const signs = ctx.T.seri[ser].burclar.split(isEn() ? /,\s*(?:and\s+)?|\s+and\s+/ : /,\s*|\s+ve\s+/).filter(Boolean);
    const kept = t.split(/(?<=[.!?])\s+/).filter((x) => !signs.every((g) => x.includes(g))).join(' ');
    if (!kept) return null;
    return withName(c, kept);
  }).filter((x): x is string => !!x).slice(0, 3);
  const minor = ctx.cards.filter((c) => (SERI as readonly string[]).includes(c.takim ?? ''));
  const major = ctx.cards.filter((c) => c.arkana === 'buyuk');
  if (!astro.length && !minor.length) return null;
  out.push(ctx.pick(ctx.T.astroloji.giris));
  out.push(...astro);
  if (minor.length) {
    const count = new Map<Seri, number>();
    for (const c of minor) count.set(c.takim as Seri, (count.get(c.takim as Seri) ?? 0) + 1);
    const sorted = [...count.entries()].sort((a, b) => b[1] - a[1]);
    const [top, n] = sorted[0]!;
    const S = ctx.T.seri;
    if (sorted.length === 1) out.push(ctx.fill(ctx.T.astroloji.elementTek, { element: S[top].element, seri: serName(top), tema: S[top].tema }));
    else if (n > (sorted[1]?.[1] ?? 0)) out.push(ctx.fill(ctx.T.astroloji.elementBaskin, { element: S[top].element, seri: serName(top), sayi: n, tema: S[top].tema }));
    else out.push(ctx.fill(ctx.T.astroloji.elementDengeli, { dagilim: sorted.map(([s, k]) => `${S[s].element} ${k}`).join(', ') }));
    if (minor.length >= 3) {
      const missing = SERI.filter((s) => !count.has(s));
      const els = missing.map((s) => S[s].element);
      const elList = els.length <= 1 ? els.join('') : `${els.slice(0, -1).join(', ')}${isEn() ? (els.length > 2 ? ', and' : ' and') : ' ve'} ${els.at(-1)}`;
      if (missing.length === 1) out.push(ctx.fill(ctx.T.astroloji.elementEksik, { elementler: elList, temalar: S[missing[0]!].tema }));
      else if (missing.length > 1 && missing.length < 4) out.push(ctx.fill(ctx.T.astroloji.elementEksikCok, { elementler: elList }));
    }
    // Serinin sembolik zamanlaması (haftalar, aylar, yıllar) yazılmaz: yorumda süre ve zaman ifadesi yok (tarot soru düzeltmesi, 05.12.2026)
  }
  if (major.length) out.push(ctx.fill(ctx.T.astroloji.buyukArkana, { sayi: major.length }));
  return out.join(' ');
}
/**
 * Kart adını anmayan kitap cümlesi kart adıyla kurulur (rakip kıyası bulgusu 06.12.2026: "Hava elementine bağlı bu kart…",
 * "Bu kart, Merkür ile…" bölümde hangi kartın kastedildiği belli değildi). "bu kart" yalın hâldeyse ad yerine konur.
 */
export const withName = (c: Card, t: string): string => nameFirst(c, t);
const SER_AD: Record<Seri, string> = { asalar: 'Asa', tilsimlar: 'Tılsım', kupalar: 'Kupa', kiliclar: 'Kılıç' };
const SER_AD_EN: Record<Seri, string> = { asalar: 'Wands', tilsimlar: 'Pentacles', kupalar: 'Cups', kiliclar: 'Swords' };
const serName = (s: Seri) => (isEn() ? SER_AD_EN : SER_AD)[s];

/**
 * Olası Gelişim Süreci: gelecek/sonuç konumlarındaki kartların sembolik yönü. Kartın kaynaktaki zaman göstergesi (ay, gün,
 * tarih aralığı) yazılmaz: kullanıcı talimatı "tarih verilmeyecek" (tarot soru düzeltmesi, 05.12.2026).
 */
export function developmentSection(ctx: LayerCtx): string | null {
  if (!ctx.futurePositions.length) return null;
  const out = [ctx.pick(ctx.T.gelisim.giris)];
  for (const i of ctx.futurePositions) {
    const c = ctx.cards[i]!;
    const kw = ctx.keywords[i] ?? [];
    if (kw.length >= 2) out.push(ctx.fill(ctx.T.gelisim.kart, { poz: ctx.positionNames[i]!, kart: c.ad, nit1: kw[0]!, nit2: kw[1]! }));
  }
  return out.length > 1 ? out.join(' ') : null;
}

/** Kartların Size Rehberliği: kartların kitaptaki tavsiyeleri (en fazla 3), özgür iradeye saygılı giriş cümlesiyle. */
/** Kart başına öneri adayları (kitap tavsiyesi; ters kartta uygulamanın ters önerisi; yoksa anahtar niteliklerle kalıp). */
export function guidanceItems(ctx: LayerCtx): Array<{ readonly i: number; readonly c: Card; readonly ters: boolean; readonly t: string; readonly sablon: boolean }> {
  // Ters kart atlanmaz (rakip kıyası bulgusu: ters Yıldız öneride yoktu): kitapta ters anlam olmadığından (K96) uygulamanın kendi
  // ters içeriğindeki öneri cümlesi kullanılır; kart metninde zaten geçiyorsa kartın ters anahtar nitelikleriyle kurulan öneri.
  // Kitapta tavsiyesi olmayan düz kart da atlanmaz (İmparatoriçe, Dünya…): anahtar niteliklerle kurulan öneri
  const kwT = (i: number) => {
    const kw = ctx.keywords[i] ?? [];
    return kw.length >= 2 ? ctx.fill(ctx.pick(ctx.reversed[i] ? ctx.T.rehberlik.ters : ctx.T.rehberlik.duz), { nit1: lowerL(kw[0]!), nit2: lowerL(kw[1]!) }).replace(/^\p{Ll}/u, (ch) => (isEn() ? ch.toUpperCase() : ch.toLocaleUpperCase('tr'))) : null;
  };
  // sablon: öneri kartın kendi metninden değil, anahtar nitelik şablonundan kuruldu (kısa okumada kullanılmaz; rakip kıyası 2. tur)
  const own = (i: number, c: Card) => (ctx.reversed[i] ? ctx.tersOneri?.[i] : ctx.src.cards.get(c.id)?.tavsiye) ?? null;
  return ctx.cards.map((c, i) => { const o = own(i, c); return { i, c, ters: !!ctx.reversed[i], t: o ?? kwT(i), sablon: !o }; })
    .filter((x): x is { i: number; c: Card; ters: boolean; t: string; sablon: boolean } => !!x.t && !ctx.used.has(x.t));
}

/** Rehberlik bölümü: giriş + en fazla 3 kartın önerisi. */
export function guidanceSection(ctx: LayerCtx): string | null {
  const items = guidanceItems(ctx).slice(0, 3);
  if (!items.length) return null;
  return [ctx.pick(ctx.T.rehberlik.giris), ...items.map((x) => guidanceLine(ctx, x))].join(' ');
}

/** Tek kartın öneri cümlesi ("X açısından: …"). */
export const guidanceLine = (ctx: LayerCtx, x: { readonly c: Card; readonly ters: boolean; readonly t: string }) =>
  ctx.fill(ctx.T.rehberlik.kart, { kart: x.ters ? (isEn() ? labelEn(x.c.ad, true) : `Ters ${x.c.ad}`) : x.c.ad, metin: x.t });

/** Destekleyici ve dikkat bölümlerine eklenecek kitap notları (en fazla 3 kart, 6+ kartlık açılımda 2; tekrar yok). */
export function supportNotes(ctx: LayerCtx, kind: 'destek' | 'dikkat', existing: string): Array<{ readonly i: number; readonly raw: string; readonly named: string }> {
  const xs = ctx.cards.map((c, i) => ({ c, i, t: ctx.reversed[i] ? null : ctx.src.cards.get(c.id)?.[kind] ?? null }))
    .filter((x): x is { c: Card; i: number; t: string } => !!x.t && !ctx.used.has(x.t) && !ctx.overlaps(existing, x.t)).slice(0, ctx.cards.length >= 6 ? 2 : 3);
  // Not iki biçimde döner (rakip kıyası bulgusu 06.12.2026: Kılıç Kralı'nın gölgesi Güç (ters) paragrafının ardındaydı):
  // raw → aynı kartın bölüm paragrafına eklenir; named → kartın paragrafı yoksa ilk cümlesinde kart adı olan ayrı paragraf.
  return xs.map(({ c, i, t }) => {
    const raw = isEn()
      ? t.replace(/^On its supportive side, this card([;,])?\s*/u, '').replace(/^On its supportive side, /u, '')
      : t.replace(/^Destekleyici yönleriyle bu kart([;,])\s*/u, '').replace(/^Destekleyici yönleriyle (?=\p{Lu})/u, '');
    return { i, raw: upper1(raw), named: nameFirst(c, upper1(raw)) };
  });
}
const upper1 = (t: string) => (isEn() ? up1En(t) : t.charAt(0).toLocaleUpperCase('tr') + t.slice(1));
/** İlk cümlesinde kart adı geçen biçim: "Bu kartın …" → "X kartının …", "… bu kart …" → "… X …", yoksa "X: …". */
function nameFirst(c: Card, t: string): string {
  const [first = t, ...rest] = t.split(/(?<=[.!?])\s+/);
  if (first.includes(c.ad)) return t;
  if (isEn()) {
    if (/^This card’s /u.test(first)) return t.replace(/^This card’s /u, `${c.ad}’s `);
    const reE = /(^|[\s,;:])([Tt]his card)(?=[\s,;:.])/u;
    if (reE.test(first)) return [first.replace(reE, (_m, p: string) => `${p}${c.ad}`), ...rest].join(' ');
    return `${c.ad}: ${t}`;
  }
  if (/^Bu kartın /u.test(first)) return t.replace(/^Bu kartın /u, `${c.ad} kartının `);
  const re = /(^|[\s,;:])([Bb]u kart)(?=[\s,;:.])/u;
  if (re.test(first)) return [first.replace(re, (_m, p: string) => `${p}${c.ad}`), ...rest].join(' ');
  return `${c.ad}: ${t}`;
}
