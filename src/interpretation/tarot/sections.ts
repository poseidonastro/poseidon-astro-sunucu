import { bilingual, parseEn, readContent } from '../content/overlay.ts';

import { z } from 'zod';

import { capSentences } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import type { Area, Card } from '../content/tarot.ts';
import { ek } from '../text/suffix.ts';
import { ELEMENT_AD, ELEMENT_AD_EN, RUTBE_AD_EN_PL, SAYI_AD_EN_PL, SERI_AD_EN, seriAdEn, SAYI_AD, SERI_AD, SUIT_ELEMENT, RUTBE_AD, type Analysis, type ElementKey } from './analysis.ts';
import { labelEn, listEnT, lowerL, numWordEn, ratioEn } from './en-text.ts';
import type { Methodology } from './methodology.ts';

/**
 * Açılım bölümleri (tarot yeniden yapılandırma §7–9, §12, §14–16, §25; K73-B ile rune dahil). Kalıplar:
 * content/tarot/bolumler.json. Her bölüm kendi bilgisini anlatır; kart yorumlarındaki cümleler burada tekrar edilmez
 * (bölümler kart adları, temalar, anahtar nitelikler ve hesaplanmış dağılımlarla kurulur). Görünürlük:
 * - dağılım: iki ve üzeri kartta (2–3 kartta tek sade cümle, 4 ve üzerinde tam);
 * - pozisyon etkileşimleri: metodolojide tanımlı çiftler varsa; karşıt evler: yalnız 12 ev açılımı;
 * - kartlar arasındaki etkileşim: iki ve üzeri kartta, en çok üç ilişki;
 * - baskın kartlar ve tekrarlayan semboller: beş ve üzeri kartta, anlamlı tekrar varsa;
 * - destekleyici potansiyeller ve dikkat edilmesi gerekenler: dört ve üzeri kartta ayrı (kısa açılımda kart yorumunda);
 * - ana mesaj ve farkındalık soruları: her açılımda (soru sayısı: 1 kartta 1–2, 2–3 kartta 2–3, kapsamlıda 3–5).
 */
const V = z.array(z.string().min(10)).min(1);
const File = z.object({
  aciklama: z.string(),
  basliklar: z.record(z.string(), z.string()),
  dagilim: z.record(z.string(), V),
  elementAlan: z.record(z.string(), z.string()),
  aettAlan: z.record(z.string(), z.string()),
  pozisyon: z.record(z.string(), V),
  karsitEv: z.record(z.string(), V),
  etkilesim: z.record(z.string(), V),
  baskin: z.record(z.string(), V),
  sayiAnlam: z.record(z.string(), z.string()),
  rutbeAnlam: z.record(z.string(), z.string()),
  temalar: z.record(z.string(), V),
  destek: z.record(z.string(), V),
  dikkat: z.record(z.string(), V),
  tersOkumaAd: z.record(z.string(), z.string()),
  anaMesaj: z.record(z.string(), V),
  sorular: z.record(z.string(), V),
}).strict();
export type SectionTemplates = z.infer<typeof File>;
/** İki dilli: content/en/tarot/bolumler.json varsa isteğin diline göre okunur. */
export const loadSectionTemplates = (file = new URL('../../../content/tarot/bolumler.json', import.meta.url)): SectionTemplates =>
  bilingual([file], (en) => { const c = readContent(file, en); return parseEn(file, en, () => File.parse(c.json)); });

/** Dikkat isteyen (zorlayıcı) temalar: destek/dikkat ayrımı ve Genel Özet. */
export const CHALLENGE: ReadonlySet<string> = new Set(['belirsizlik', 'yanilsama', 'asirilik', 'bagimlilik', 'durgunluk', 'eksiklik', 'kararsizlik', 'duygu-bastirma', 'ayrilik', 'kontrol',
  'catisma', 'hile', 'kaygi', 'sert-soz', 'kiskanclik', 'atalet', 'iletisim-kopuklugu', 'sonen-isik']);
/** Bir temanın kartta "belirgin" sayıldığı en düşük ağırlık (ortak tema ve tema listeleri). */
const STRONG = 0.7;
export type SectionTur = 'dagilim' | 'pozisyon' | 'karsit-ev' | 'etkilesim' | 'baskin' | 'temalar' | 'destek' | 'dikkat' | 'ana-mesaj';
export type BuiltSection = { readonly tur: SectionTur; readonly metin: string };

/** Alan ifadesi (küçük, cümle başı). İngilizce istekte İngilizce tablo okunur (localized; anahtarlar aynı). */
export const ALAN_KONU: Record<Area, readonly [string, string]> = localized<Record<Area, readonly [string, string]>>({
  genel: ['bu konuda', 'Bu konuda'], ask: ['aşk hayatınızda', 'Aşk hayatınızda'], 'ayrilik-barisma': ['ayrılık ve barışma konusunda', 'Ayrılık ve barışma konusunda'],
  'evlilik-aile': ['evlilik ve aile konusunda', 'Evlilik ve aile konusunda'], kariyer: ['kariyerinizde', 'Kariyerinizde'],
  para: ['maddi konularda', 'Maddi konularda'], 'kisisel-gelisim': ['kişisel gelişiminizde', 'Kişisel gelişiminizde'],
}, {
  genel: ['in this matter', 'In this matter'], ask: ['in your love life', 'In your love life'], 'ayrilik-barisma': ['when it comes to separation and reconciliation', 'When it comes to separation and reconciliation'],
  'evlilik-aile': ['in marriage and family matters', 'In marriage and family matters'], kariyer: ['in your career', 'In your career'],
  para: ['in money matters', 'In money matters'], 'kisisel-gelisim': ['in your personal growth', 'In your personal growth'],
});
/** Kişisel gelişim alanında okunan alt konuların adı (denetçi bulgusu 2): "eğitim hayatınızda", "arkadaşlıklarınızda". */
export const ETIKET_KONU: Record<'egitim' | 'arkadaslik', readonly [string, string]> = localized<Record<'egitim' | 'arkadaslik', readonly [string, string]>>({
  egitim: ['eğitim hayatınızda', 'Eğitim hayatınızda'], arkadaslik: ['arkadaşlıklarınızda', 'Arkadaşlıklarınızda'],
}, {
  egitim: ['in your education', 'In your education'], arkadaslik: ['in your friendships', 'In your friendships'],
});
export const ETIKET_SORU: Record<'egitim' | 'arkadaslik', string> = localized<Record<'egitim' | 'arkadaslik', string>>(
  { egitim: 'Eğitim sorunuz', arkadaslik: 'Arkadaşlık sorunuz' },
  { egitim: 'Your question about education', arkadaslik: 'Your question about friendship' },
);
const SAYI_YAZI = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on', 'on bir', 'on iki'];
/** Sayının iyelik biçimi ("ikisi", "üçü", "dördü"): oranlar yüzde yerine sözle verilir. */
const IYELIK = ['', 'biri', 'ikisi', 'üçü', 'dördü', 'beşi', 'altısı', 'yedisi', 'sekizi', 'dokuzu', 'onu', 'on biri', 'on ikisi'];
const DAGITMA = ['', 'birer', 'ikişer', 'üçer', 'dörder', 'beşer', 'altışar', 'yedişer', 'sekizer', 'dokuzar', 'onar', 'on birer', 'on ikişer'];
const yazi = (x: number, t: readonly string[]) => t[x] ?? String(x);
/** "beş kartın üçü", "kartların tamamı" (yüzde yazılmaz; okuyan için doğal oran). */
export const oranYazi = (k: number, toplam: number, tekil: string, cogul: string) =>
  (k >= toplam ? `${cogul} tamamı` : `${yazi(toplam, SAYI_YAZI)} ${tekil} ${yazi(k, IYELIK)}`);
const joinTr = (xs: readonly string[]) => (isEn() ? listEnT(xs) : xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs.at(-1)}`);
const lower = (s: string) => (isEn() ? lowerL(s) : s.charAt(0).toLocaleLowerCase('tr-TR') + s.slice(1));
/** Karşılaştırma için küçük harf (Türkçede tr-TR; İngilizcede düz). */
const lc = (s: string) => (isEn() ? s.toLowerCase() : s.toLocaleLowerCase('tr-TR'));
/** İngilizce oran: "three of the five cards", "all of the runes". */
const oranL = (k: number, toplam: number, tekil: string, cogul: string, enCogul: string) => (isEn() ? ratioEn(k, toplam, enCogul) : oranYazi(k, toplam, tekil, cogul));
const elAd = (e: string) => (isEn() ? ELEMENT_AD_EN : ELEMENT_AD)[e as ElementKey];

export type SectionInput = {
  readonly T: SectionTemplates;
  readonly rune: boolean;
  readonly cards: readonly Card[];
  readonly reversed: readonly boolean[];
  /** Metinde kullanılan konum adları (12 ev açılımında kapsamlı ev başlığı). */
  readonly posNames: readonly string[];
  /** Her kartın en belirgin teması (ad) ve tema kimliği. */
  readonly topTheme: ReadonlyArray<{ readonly id: string; readonly ad: string } | null>;
  /** Kartın çekilen yönündeki tema ağırlıkları (tema kimliği → ağırlık). */
  readonly themesOf: ReadonlyArray<Readonly<Record<string, number>>>;
  readonly themeName: (id: string) => string;
  readonly opposite: (id: string) => string | undefined;
  /** Puana göre sıralı temalar ve bu temayı taşıyan kart dizinleri. */
  readonly ranked: ReadonlyArray<{ readonly id: string; readonly kartlar: readonly number[] }>;
  /** En güçlü karşıt tema çifti (kart dizinleri ve tema kimlikleri). */
  readonly gerilim: { readonly a: number; readonly b: number; readonly ta: string; readonly tb: string } | null;
  /** Kart çifti kuralları (ciftler.json) eşleşmeleri; metinleri olduğu gibi kullanılır. */
  readonly pairTexts: readonly string[];
  readonly area: Area;
  /** Sorunun ikinci konusu: ana konu "genel" ise bölümler bu alana göre yazılır (Genel Özet ile aynı kural). */
  readonly konu2: Area | null;
  /** Alan kişisel gelişimse ve soru eğitim/arkadaşlık ise alan ifadesi bu adla yazılır. */
  readonly etiket?: 'egitim' | 'arkadaslik' | null;
  readonly analysis: Analysis;
  readonly meth: Methodology;
  readonly pick: (v: readonly string[]) => string;
  /** Ters okuma türleri (derinlik içeriğinden; yoksa boş). */
  readonly tersOkuma: ReadonlyArray<readonly string[]>;
};

export function buildSections(o: SectionInput): { readonly once: BuiltSection[]; readonly sonra: BuiltSection[]; readonly sorular: string[] } {
  const { T, cards, pick } = o;
  const n = cards.length;
  const fill = (tpl: string, vars: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Bölüm kalıbında eksik değişken: ${k}`);
    return String(v);
  });
  const say = (group: Record<string, readonly string[]>, key: string, vars: Record<string, string | number> = {}) => fill(pick(group[key]!), { ...base, ...vars });
  const sArea = o.area === 'genel' && o.konu2 ? o.konu2 : o.area;
  const [alanKonu, alanKonuBas] = o.etiket && sArea === 'kisisel-gelisim' ? ETIKET_KONU[o.etiket] : ALAN_KONU[sArea];
  const en = isEn();
  const nEn = o.rune ? 'rune' : 'card', nsEn = o.rune ? 'runes' : 'cards';
  const base: Record<string, string> = en ? {
    nesne: nEn, nesneler: nsEn, Nesneler: o.rune ? 'Runes' : 'Cards', nesnelerinde: nsEn, nesnesinde: nEn, nesnesinin: nEn, nesnenin: nEn,
    alanKonu, alanKonuBas, nesnelerin: nsEn, Nesnelerin: o.rune ? 'Runes' : 'Cards',
  } : {
    nesne: o.rune ? 'rune' : 'kart', nesneler: o.rune ? 'runeler' : 'kartlar', Nesneler: o.rune ? 'Runeler' : 'Kartlar',
    nesnelerinde: o.rune ? 'runelerinde' : 'kartlarında', nesnesinde: o.rune ? 'runesinde' : 'kartında',
    nesnesinin: o.rune ? 'runesinin' : 'kartının', nesnenin: o.rune ? 'runenin' : 'kartın', alanKonu, alanKonuBas,
    nesnelerin: o.rune ? 'runelerin' : 'kartların', Nesnelerin: o.rune ? 'Runelerin' : 'Kartların',
  };
  const name = (i: number) => (en ? labelEn(cards[i]!.ad, !!o.reversed[i] && !cards[i]!.tersOlmaz) : o.reversed[i] && !cards[i]!.tersOlmaz ? `ters ${cards[i]!.ad}` : cards[i]!.ad);
  const names = (is: readonly number[]) => joinTr(is.map(name));
  const tema = (i: number) => o.topTheme[i]?.ad ?? null;
  // Temayla örtüşen nitelik atlanır ("içsel güç ve sabır temasıyla …; içsel güç ve sabır …" tekrarı olmasın)
  /** Kartın zorlayıcı temalarının toplam ağırlığı (Asa Onlusu: bağımlılık 0,5 + aşırılık 0,5 → "dayanak" diye sunulmaz). */
  const challengeWeight = (i: number) => Object.entries(o.themesOf[i] ?? {}).reduce((s, [id, w]) => s + (CHALLENGE.has(id) ? w : 0), 0);
  const nitelik = (i: number, k = 2, haric = '') => {
    const all = (o.reversed[i] && cards[i]!.anahtar.ters ? cards[i]!.anahtar.ters : cards[i]!.anahtar.duz).map(lower);
    const h = lc(haric);
    const keep = h ? all.filter((x) => !h.includes(lc(x)) && !lc(x).includes(h)) : all;
    return joinTr((keep.length ? keep : all).slice(0, k));
  };
  /** Temayı belirgin taşıyan kartlar (ağırlık >= 0,7). */
  const strong = (id: string, is: readonly number[]) => is.filter((i) => (o.themesOf[i]?.[id] ?? 0) >= STRONG);
  const once: BuiltSection[] = [];
  const sonra: BuiltSection[] = [];
  // Cümle başındaki "ters X" kart adı büyük harfle başlar ("Ters Kılıç Sekizlisi …")
  // İngilizcede cümle başındaki küçük harfli değer ({konu}, {eksen}, {element}) büyük harfle başlar
  const cap = (t: string) => (en ? capSentences(t) : t.replace(/(^|[.!?]\s+)ters /gu, '$1Ters '));
  const push = (arr: BuiltSection[], tur: SectionTur, metin: string | null) => { if (metin) arr.push({ tur, metin: cap(metin) }); };

  // 1 · Sembol ve element dağılımı (§7)
  if (n >= 2) {
    const a = o.analysis;
    const parts: string[] = [];
    if (!o.rune && a.arkana) {
      const b = a.arkana.buyuk.yuzde, k = a.arkana.kucuk.yuzde;
      const kartOran = (x: number) => oranL(x, n, 'kartın', 'kartların', 'cards');
      parts.push(b >= 100 ? say(T.dagilim, 'arkana-buyuk-tam') : k >= 100 ? say(T.dagilim, 'arkana-kucuk-tam')
        : b >= 60 ? say(T.dagilim, 'arkana-buyuk', { buyuk: kartOran(a.arkana.buyuk.sayi) })
          : k >= 60 ? say(T.dagilim, 'arkana-kucuk', { kucuk: kartOran(a.arkana.kucuk.sayi) }) : say(T.dagilim, 'arkana-dengeli'));
      if (n >= 4) {
        if (!a.element) parts.push(say(T.dagilim, 'element-yok'));
        else {
          const es = (Object.entries(a.element) as Array<[string, { sayi: number; yuzde: number }]>).sort((x, y) => y[1].sayi - x[1].sayi);
          const top = es[0]!;
          const seriOf = (e: string) => (en ? SERI_AD_EN : SERI_AD)[Object.entries(SUIT_ELEMENT).find(([, v]) => v === e)![0]]!;
          const sec = es[1]!;
          const minorTop = es.reduce((t, [, p]) => t + p.sayi, 0);
          parts.push(top[1].sayi >= 2 && top[1].sayi > sec[1].sayi
            ? say(T.dagilim, 'element-baskin', { element: elAd(top[0]), seri: `${seriOf(top[0])}; ${oranL(top[1].sayi, minorTop, 'Küçük Arkana kartının', 'Küçük Arkana kartlarının', 'Minor Arcana cards')}`, elementAlan: T.elementAlan[top[0]]! })
            : top[1].sayi >= 2 && top[1].sayi === sec[1].sayi && (es[2]?.[1].sayi ?? 0) < sec[1].sayi
              ? say(T.dagilim, 'element-iki', { e1: elAd(top[0]), e2: elAd(sec[0]), oran: en ? `${numWordEn(top[1].sayi)} cards each` : `${yazi(top[1].sayi, DAGITMA)} kart`, alan1: T.elementAlan[top[0]]!, alan2: T.elementAlan[sec[0]]! })
              : say(T.dagilim, 'element-dengeli'));
          const missing = es.filter(([, p]) => p.sayi === 0).map(([e]) => elAd(e));
          if (missing.length && missing.length < 4) parts.push(say(T.dagilim, 'element-eksik', { eksikler: joinTr(missing) }));
        }
      }
    }
    if (o.rune && a.aett) {
      const es = (Object.entries(a.aett) as Array<[string, { sayi: number; yuzde: number }]>).sort((x, y) => y[1].sayi - x[1].sayi);
      parts.push(es[0]![1].sayi > es[1]![1].sayi
        ? say(T.dagilim, 'aett-baskin', { aett: (en ? SERI_AD_EN : SERI_AD)[es[0]![0]]!, oran: oranL(es[0]![1].sayi, n, 'runenin', 'runelerin', 'runes'), aettAlan: T.aettAlan[es[0]![0]]! })
        : say(T.dagilim, 'aett-dengeli'));
    }
    if (n >= 4 && a.yon) parts.push(a.yon.ters.sayi > 0 ? say(T.dagilim, 'yon-ters', { ters: oranL(a.yon.ters.sayi, a.yon.ters.sayi + a.yon.duz.sayi, base.nesnenin!, base.nesnelerin!, nsEn) }) : say(T.dagilim, 'yon-duz'));
    if (n >= 4) parts.push(say(T.dagilim, o.rune ? 'yontem-rune' : 'yontem'));
    push(once, 'dagilim', parts.join(' '));
  }

  // 2 · Açılıma özel pozisyon etkileşimleri (§25 madde 8)
  const relate = (i: number, j: number) => {
    const ti = o.topTheme[i], tj = o.topTheme[j];
    if (!ti || !tj) return 'tamamlayici';
    if (ti.id === tj.id) return 'ortak';
    if (o.opposite(ti.id) === tj.id) return 'karsit';
    return 'tamamlayici';
  };
  for (const e of o.meth.etkilesimler.slice(0, 3)) {
    const r = relate(e.ia, e.ib);
    push(sonra, 'pozisyon', say(T.pozisyon, r, { konu: e.konu, posA: o.posNames[e.ia]!, posB: o.posNames[e.ib]!, kartA: name(e.ia), kartB: name(e.ib), temaA: tema(e.ia) ?? '-', temaB: tema(e.ib) ?? '-', tema: tema(e.ia) ?? '-' }));
  }

  // 3 · Karşıt evlerin etkileşimi (§12): altı eksenin tamamı
  // Aynı ilişki cümlesi iki eksende yinelenmez (tarot soru ölçümü, 05.12.2026: uzunluk düzeltmesi döngüyü tüketip tekrar üretiyordu)
  const usedRel = new Set<string>();
  for (const e of o.meth.eksenler ?? []) {
    const r = relate(e.ia, e.ib);
    const evA = o.meth.evler![e.a]!, evB = o.meth.evler![e.b]!;
    const ters = [e.ia, e.ib].filter((i) => o.reversed[i]).map((i) => cards[i]!.ad);
    const tersVars = en ? { tersAd: joinTr(ters), tersIn: joinTr(ters) } : { tersAd: joinTr(ters), tersIn: `${joinTr(ters)} ${ters.length > 1 ? (o.rune ? 'runelerinin' : 'kartlarının') : (o.rune ? 'runesinin' : 'kartının')}` };
    const parts = [
      say(T.karsitEv, 'giris', { eksen: e.konu, a: e.ia + 1, b: e.ib + 1, kartA: name(e.ia), kartB: name(e.ib) }),
      say(T.karsitEv, 'temalar', { kartA: cards[e.ia]!.ad, kartB: cards[e.ib]!.ad, alanA: evA.baslik, alanB: evB.baslik, temaA: tema(e.ia) ?? '-', temaB: tema(e.ib) ?? '-' }),
      say(T.karsitEv, r),
      ters.length ? say(T.karsitEv, 'ters', tersVars) : null,
    ];
    // Eksen metni en çok 80 sözcük (§12): uzun ev başlıkları ve ters cümlesiyle aşılırsa ilişki cümlesi kısa çeşitle değiştirilir.
    // Motor, aynı sözcükle başlayan art arda cümlelere sonradan en çok iki sözcüklük bağlaç ekler ("Bunun yanında"); pay 78'dir.
    const MAX = 78;
    const words = (xs: ReadonlyArray<string | null>) => xs.filter(Boolean).join(' ').split(/\s+/).length;
    const fresh = T.karsitEv[r]!.map((v) => fill(v, base)).filter((v) => !usedRel.has(v));
    if (usedRel.has(parts[2]!) && fresh.length) parts[2] = fresh[0]!;
    if (words(parts) > MAX && fresh.length) parts[2] = [...fresh].sort((x, y) => x.length - y.length)[0]!;
    // Kısa ilişki çeşitleri önceki eksenlerde kullanıldıysa ters cümlesinin en kısa çeşidine geçilir (içerik sürümü değişince seçim kayar)
    if (words(parts) > MAX && parts[3]) parts[3] = T.karsitEv.ters!.map((v) => fill(v, { ...base, ...tersVars })).sort((x, y) => x.length - y.length)[0]!;
    usedRel.add(parts[2]!);
    const metin = parts.filter(Boolean).join(' ');
    push(sonra, 'karsit-ev', metin);
  }

  // 4 · Kartlar arasındaki etkileşim (§8): kart çifti kuralları, karşıt temalar, ortak tema, aynı element, aynı serinin iki yönü
  if (n >= 2) {
    const items: string[] = [...o.pairTexts.slice(0, 2)];
    const g = o.gerilim;
    if (g && items.length < 3) items.push(say(T.dikkat, 'karsit', { kartA: name(g.a), kartB: name(g.b), temaA: o.themeName(g.ta), temaB: o.themeName(g.tb) }));
    // Ortak tema yalnız iki kartta da belirginse (ağırlık >= 0,7): zayıf ortaklık "aynı temada buluşuyor" diye sunulmaz
    // (rakip kıyası bulgusu 06.12.2026: Kupa Şövalyesi 0,6 + Savaş Arabası "ilerleme ve hareket")
    const shared = o.ranked.map((t) => ({ id: t.id, kartlar: strong(t.id, t.kartlar) })).find((t) => t.kartlar.length >= 2);
    if (shared && items.length < 3) items.push(say(T.etkilesim, 'destek', { kartA: name(shared.kartlar[0]!), kartB: name(shared.kartlar[1]!), tema: o.themeName(shared.id) }));
    if (!o.rune && n >= 4 && items.length < 3) {
      const minors = cards.map((c, i) => ({ c, i })).filter((x) => x.c.takim && SUIT_ELEMENT[x.c.takim]);
      const bySuit = new Map<string, number[]>();
      for (const x of minors) bySuit.set(x.c.takim!, [...(bySuit.get(x.c.takim!) ?? []), x.i]);
      const mixed = [...bySuit.values()].find((is) => is.some((i) => o.reversed[i]) && is.some((i) => !o.reversed[i]));
      if (mixed) {
        const d = mixed.find((i) => !o.reversed[i])!, t = mixed.find((i) => o.reversed[i])!;
        items.push(say(T.etkilesim, 'yon', { kartA: cards[d]!.ad, kartB: cards[t]!.ad }));
      } else {
        const pair = [...bySuit.entries()].find(([, is]) => is.length >= 2);
        if (pair) {
          const el = SUIT_ELEMENT[pair[0]]!;
          items.push(say(T.etkilesim, 'element', { kartA: name(pair[1][0]!), kartB: name(pair[1][1]!), element: elAd(el), elementAlan: T.elementAlan[el]! }));
        }
      }
    }
    for (const it of items.slice(0, 3)) push(sonra, 'etkilesim', it);
  }

  // 5 · Baskın kartlar ve tekrarlayan semboller (§9): beş ve üzeri kartta, anlamlı tekrar varsa
  if (n >= 5) {
    const a = o.analysis;
    for (const t of a.sayiTekrar.slice(0, 2)) push(sonra, 'baskin', say(T.baskin, 'sayi', { adetYazi: en ? numWordEn(t.kartlar.length) : yazi(t.kartlar.length, SAYI_YAZI), sayiAd: (en ? SAYI_AD_EN_PL : SAYI_AD)[t.sayi]!, kartlar: names(t.kartlar), sayiAnlam: T.sayiAnlam[String(t.sayi)]! }));
    for (const t of a.sarayTekrar.slice(0, 1)) push(sonra, 'baskin', say(T.baskin, 'rutbe', { rutbe: (en ? RUTBE_AD_EN_PL : RUTBE_AD)[t.rutbe]!, kartlar: names(t.kartlar), rutbeAnlam: T.rutbeAnlam[String(t.rutbe)]! }));
    if (!a.sarayTekrar.length && a.saray.length >= 2) push(sonra, 'baskin', say(T.baskin, 'saray', { adet: a.saray.length, kartlar: names(a.saray) }));
    const minorCount = o.rune ? n : n - a.buyukKartlar.length;
    if (a.seri && a.seri.kartlar.length >= Math.max(3, Math.ceil(minorCount / 2))) {
      const key = Object.entries(SERI_AD).find(([, v]) => v === a.seri!.ad)?.[0] ?? '';
      const alan = o.rune ? T.aettAlan[key] : T.elementAlan[SUIT_ELEMENT[key] ?? ''];
      if (alan) push(sonra, 'baskin', say(T.baskin, 'seri', { seri: en ? seriAdEn(a.seri.ad) : a.seri.ad, adet: a.seri.kartlar.length, seriAlan: alan }));
    }
    if (a.buyukKartlar.length >= 3) {
      const common = o.ranked.find((t) => t.kartlar.filter((i) => a.buyukKartlar.includes(i)).length >= 2);
      if (common) push(sonra, 'baskin', say(T.baskin, 'buyuk', { kartlar: names(a.buyukKartlar.slice(0, 4)), tema: o.themeName(common.id) }));
    }
  }

  // 6 · Açılımın baskın temaları (§14): sembolik temalar ve onları taşıyan kartlar
  if (n >= 2) {
    // Aynı kart birden çok temanın tek taşıyıcısı olarak anılmaz (rakip kıyası bulgusu: Kılıç Kralı hem birinci hem ikinci tema)
    const top: Array<{ id: string; kartlar: readonly number[] }> = [];
    const named = new Set<number>();
    for (const t of o.ranked) {
      if (top.length >= 3) break;
      const ks = strong(t.id, t.kartlar).length ? strong(t.id, t.kartlar) : t.kartlar;
      if (!ks.length) continue;
      if (top.length && ks.every((i) => named.has(i))) continue;
      top.push({ id: t.id, kartlar: ks });
      ks.slice(0, 3).forEach((i) => named.add(i));
    }
    top.forEach((t, k) => {
      const key = k === 0 ? (t.kartlar.length >= 2 ? 'ana' : 'ana-tek') : k === 1 ? 'ikinci' : 'ucuncu';
      push(sonra, 'temalar', say(T.temalar, key, { tema: o.themeName(t.id), kartlar: names(t.kartlar.slice(0, 3)) }));
    });
  }

  // 7–8 · Destekleyici potansiyeller ve dikkat edilmesi gerekenler (§15): dört ve üzeri kartta ayrı bölüm
  // Ayrım temanın niteliğine ve ters okuma türüne göre: zorlayıcı temalı düz kart dikkat, yapıcı okumalı ters kart destek bölümüne
  if (n >= 4) {
    const POSITIVE_READ = new Set(['iyilesme', 'sinirin-asilmasi', 'sorgulama']);
    const destek: string[] = [], dikkat: string[] = [];
    cards.forEach((c, i) => {
      const t = o.topTheme[i];
      const rev = o.reversed[i] && !c.tersOlmaz;
      const ok = o.tersOkuma[i]?.[0];
      const vars = { kart: c.ad, poz: o.posNames[i]!, tema: t?.ad ?? '-', nitelikler: nitelik(i, 2, t?.ad ?? '') };
      if (rev) {
        if (ok && POSITIVE_READ.has(ok)) destek.push(say(T.destek, 'ters', { ...vars, okuma: T.tersOkumaAd[ok]! }));
        else dikkat.push(say(T.dikkat, 'ters', { ...vars, okuma: ok ? T.tersOkumaAd[ok]! : L('içe dönük bir süreç', 'an inward process') }));
      } else if (t && (CHALLENGE.has(t.id) || challengeWeight(i) >= 0.8)) dikkat.push(say(T.dikkat, 'duz', vars));
      else if (t) destek.push(say(T.destek, 'kart', vars));
    });
    for (const x of destek.slice(0, 3)) push(sonra, 'destek', x);
    for (const x of dikkat.slice(0, 3)) push(sonra, 'dikkat', x);
  }

  // 9 · Açılımın ana mesajı (§14): merkezdeki düşünce, kısa ve güçlü
  {
    const lead = o.ranked[0];
    const center = lead?.kartlar[0] ?? 0;
    const temaAd = lead ? o.themeName(lead.id) : (tema(center) ?? '');
    const keys = o.reversed[center] && cards[center]!.anahtar.ters ? cards[center]!.anahtar.ters : cards[center]!.anahtar.duz;
    // Ana mesajda aynı sözcük iki kez geçmesin: temayla örtüşmeyen ilk anahtar nitelik
    const low = (x: string) => (en ? x.toLowerCase() : x.toLocaleLowerCase('tr'));
    const nit = keys.find((k) => !low(temaAd).includes(low(k)) && !low(k).includes(low(temaAd))) ?? keys[0]!;
    push(sonra, 'ana-mesaj', n === 1
      ? say(T.anaMesaj, 'tek', { kart: cards[0]!.ad, nitelik: lower(nit) })
      : say(T.anaMesaj, 'ana', { tema: temaAd || '-', kart: cards[center]!.ad, nitelik: lower(nit) }));
  }

  // 10 · Kişisel farkındalık soruları (§16): kartlardan, pozisyonlardan ve ana mesajdan türetilir
  const want = n === 1 ? 2 : n <= 3 ? 3 : 5;
  const qs: string[] = [];
  const add = (q: string | null) => { if (q && !qs.includes(q) && qs.length < want) qs.push(q); };
  const lead = o.ranked[0];
  if (lead) add(say(T.sorular, 'tema', { tema: o.themeName(lead.id) }));
  if (o.gerilim) add(say(T.sorular, 'cift', { kartA: cards[o.gerilim.a]!.ad, kartB: cards[o.gerilim.b]!.ad, temaA: o.themeName(o.gerilim.ta), temaB: o.themeName(o.gerilim.tb) }));
  if (n >= 2) {
    const center = lead?.kartlar[0] ?? 0;
    add(say(T.sorular, o.meth.evler ? 'ev' : 'pozisyon', { poz: o.posNames[center]!, kart: cards[center]!.ad }));
  }
  add(say(T.sorular, 'alan'));
  return { once, sonra, sorular: qs.map(cap) };
}

export const cardName = (c: Card, cs?: 'genitive') => (cs ? ek(c.ad, cs, { possessive: c.iyelik }) : c.ad);
