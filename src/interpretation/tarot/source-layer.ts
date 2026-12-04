import { readFileSync } from 'node:fs';

import { z } from 'zod';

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
  rehberlik: z.object({ giris: z.array(z.string()).min(1), kart: z.string() }).strict(),
  atif: z.string(),
  aciklamaNotu: z.string(),
}).strict();
export type SourceTemplates = z.infer<typeof Kaliplar>;
export const loadSourceTemplates = (dir: URL = SOURCE_KB_DIR): SourceTemplates => Kaliplar.parse(JSON.parse(readFileSync(new URL('kaliplar.json', dir), 'utf8')));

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
  if (fullArea && fullArea === areaText) {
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
    if (!ser) return t;
    if (!seenSeries.has(ser)) { seenSeries.add(ser); return t; }
    const signs = ctx.T.seri[ser].burclar.split(/,\s*|\s+ve\s+/);
    const kept = t.split(/(?<=[.!?])\s+/).filter((x) => !signs.every((g) => x.includes(g))).join(' ');
    if (!kept) return null;
    return kept.includes(c.ad) ? kept : `${c.ad}: ${kept}`;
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
      const elList = els.length <= 1 ? els.join('') : `${els.slice(0, -1).join(', ')} ve ${els.at(-1)}`;
      if (missing.length === 1) out.push(ctx.fill(ctx.T.astroloji.elementEksik, { elementler: elList, temalar: S[missing[0]!].tema }));
      else if (missing.length > 1 && missing.length < 4) out.push(ctx.fill(ctx.T.astroloji.elementEksikCok, { elementler: elList }));
    }
    // Serinin sembolik zamanlaması (haftalar, aylar, yıllar) yazılmaz: yorumda süre ve zaman ifadesi yok (tarot soru düzeltmesi, 05.12.2026)
  }
  if (major.length) out.push(ctx.fill(ctx.T.astroloji.buyukArkana, { sayi: major.length }));
  return out.join(' ');
}
const SER_AD: Record<Seri, string> = { asalar: 'Asa', tilsimlar: 'Tılsım', kupalar: 'Kupa', kiliclar: 'Kılıç' };
const serName = (s: Seri) => SER_AD[s];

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
export function guidanceSection(ctx: LayerCtx): string | null {
  const items = ctx.cards.map((c, i) => ({ c, t: ctx.reversed[i] ? null : ctx.src.cards.get(c.id)?.tavsiye ?? null })).filter((x) => x.t && !ctx.used.has(x.t)).slice(0, 3);
  if (!items.length) return null;
  return [ctx.pick(ctx.T.rehberlik.giris), ...items.map((x) => ctx.fill(ctx.T.rehberlik.kart, { kart: x.c.ad, metin: x.t! }))].join(' ');
}

/** Destekleyici ve dikkat bölümlerine eklenecek kitap notları (en fazla 3 kart, 6+ kartlık açılımda 2; tekrar yok). */
export function supportNotes(ctx: LayerCtx, kind: 'destek' | 'dikkat', existing: string): string | null {
  const xs = ctx.cards.map((c, i) => ({ c, t: ctx.reversed[i] ? null : ctx.src.cards.get(c.id)?.[kind] ?? null }))
    .filter((x): x is { c: Card; t: string } => !!x.t && !ctx.used.has(x.t) && !ctx.overlaps(existing, x.t)).slice(0, ctx.cards.length >= 6 ? 2 : 3);
  if (!xs.length) return null;
  // Birden çok kartın notu yan yana: "bu kart" yerine kartın adı (hangi kartın kastedildiği belli olsun); ikinci ve sonraki notta
  // "Destekleyici yönleriyle" açılışı tekrarlanmaz (bağımsız okuma bulgusu D2, 28.11.2026).
  return xs.map(({ c, t }, k) => {
    let s = t.replace(/^Bu kartın /u, `${c.ad} kartının `).replace(/^Destekleyici yönleriyle bu kart([;,])/u, `Destekleyici yönleriyle ${c.ad}$1`);
    if (k > 0) s = s.replace(/^Destekleyici yönleriyle (?=\p{Lu})/u, '');
    // Birden çok not varsa kartın adını anmayan notun başına kart adı (ör. "Kartta görülen asa…" hangi kart?)
    return xs.length > 1 && !s.includes(c.ad) ? `${c.ad}: ${s}` : s;
  }).join(' ');
}
