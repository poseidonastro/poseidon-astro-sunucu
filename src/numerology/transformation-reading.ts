import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { capSentences, listEn } from '../i18n/en.ts';
import { isEn, L, localized } from '../i18n/locale.ts';
import { coreNumbers, lifeCycles, lifePath, maturity, personalYear, reduce, type CivilDate, type ParsedName } from './calc.ts';
import { readEnOverlay, type NumerologyLibrary } from './content.ts';
import { joinTr } from './reading.ts';
import { ageBand, loadTransformationLibrary, TRANSFORMATION_CONTENT_DIR, type AgeBand, type TransformationEntryT } from './transformation-content.ts';
import { TRANSFORMATION_METHOD, transformationContext, transformationRepeats, transformationYears, type TransformationResult, type TransformationYear } from './transformation.ts';

/**
 * Dönüşüm Yılları kural tabanlı yorum birleştiricisi (K92-A; talimat §13–§27). Bütün sayılar hesap motorundan gelir;
 * metinler içerik kütüphanesinden (n1–n9.json + ortak.json) seçilip doğrulanmış değerlerle doldurulur. Aynı profil + aynı
 * yıl + aynı içerik sürümü → aynı metin (deterministik). Yapay zekâ ve API çağrısı yok.
 */

const Common = z.object({}).passthrough();
type CommonT = Record<string, any>; // ortak.json kalıpları (anahtarlar testlerle denetlenir)

export type Period = 'gecmis' | 'simdi' | 'gelecek';
export type Section = { readonly id: string; readonly baslik: string; readonly paragraflar: readonly string[] };
export type YearReading = {
  readonly year: number;
  readonly age: number;
  readonly number: number;
  readonly compound: number | null;
  readonly period: Period;
  readonly band: AgeBand;
  readonly personalYear: number;
  readonly pinnacle: { readonly index: number; readonly value: number; readonly challenge: number };
  /** Başlıkların üstünde gösterilen kısa notlar: yaş/evre, bileşik sayı hesabı, zaman çerçevesi (olay tahmini değildir). */
  readonly notes: readonly string[];
  readonly sections: readonly Section[];
  readonly words: { readonly main: number; readonly general: number };
};

export const YEAR_HEADINGS = [
  ['ana-tema', 'Dönüşüm Yılının Ana Teması'],
  ['genel-donem', 'Genel Dönem Analizi'],
  ['degisim', 'Değişim ve Yenilenme Potansiyeli'],
  ['kisilik', 'Kişilik ve Davranış Eğilimleri'],
  ['kariyer', 'Kariyer ve Mesleki Hayat'],
  ['finans', 'Finans ve Maddi İmkânlar'],
  ['ask', 'Aşk ve Duygusal İlişkiler'],
  ['aile', 'Aile ve Sosyal Yaşam'],
  ['icsel', 'İçsel ve Ruhsal Gelişim'],
  ['guclu', 'Güçlü Yönler ve Olumlu Potansiyeller'],
  ['golge', 'Gölge Yönler ve Zorlayıcı Potansiyeller'],
  ['gelisim', 'Kişisel Gelişim ve Farkındalık Önerileri'],
  ['yasam-yolu', 'Yaşam Yolu Sayısıyla İlişkisi'],
  ['kisisel-yil', 'Kişisel Yıl Sayısıyla İlişkisi'],
  ['dongu', 'Zirve ve Zorluk Döngüleriyle İlişkisi'],
  ['genel-yorum', 'Dönüşüm Yılının Genel Yorumu'],
  ['rehber', 'Dönüşüm Yılının Rehber Mesajı'],
] as const;
/** Çocukluk ve gençlik evresinde yetişkin başlıkları yaşa uygun adla gösterilir (§17). */
const BAND_TITLES: Partial<Record<AgeBand, Partial<Record<string, string>>>> = {
  cocukluk: { kariyer: 'Öğrenme, Okul ve Merak', finans: 'Paylaşma ve Değer Verme', ask: 'Arkadaşlık ve Duygusal Bağlar' },
  genclik: { kariyer: 'Eğitim Yönü ve İlk Deneyimler', ask: 'Duygusal Bağlar ve Yakınlık' },
};

/** İngilizce başlıklar (YEAR_HEADINGS ve BAND_TITLES ile aynı kimlikler). */
const YEAR_HEADINGS_EN: Readonly<Record<(typeof YEAR_HEADINGS)[number][0], string>> = {
  'ana-tema': 'Main Theme of the Transformation Year', 'genel-donem': 'Overview of the Period', degisim: 'Potential for Change and Renewal',
  kisilik: 'Personality and Behavioral Tendencies', kariyer: 'Career and Professional Life', finans: 'Finances and Material Resources',
  ask: 'Love and Emotional Relationships', aile: 'Family and Social Life', icsel: 'Inner and Spiritual Growth',
  guclu: 'Strengths and Positive Potential', golge: 'Shadow Traits and Potential Challenges', gelisim: 'Personal Growth and Awareness Tips',
  'yasam-yolu': 'Connection to Your Life Path Number', 'kisisel-yil': 'Connection to Your Personal Year Number', dongu: 'Connection to Your Pinnacle and Challenge Cycles',
  'genel-yorum': 'Overall Reading of the Transformation Year', rehber: 'Guiding Message of the Transformation Year',
};
const BAND_TITLES_EN: Partial<Record<AgeBand, Partial<Record<string, string>>>> = {
  cocukluk: { kariyer: 'Learning, School, and Curiosity', finans: 'Sharing and Valuing Things', ask: 'Friendship and Emotional Bonds' },
  genclik: { kariyer: 'Educational Direction and First Experiences', ask: 'Emotional Bonds and Closeness' },
};
/** Kod içinde kurulan kısa öbekler (ortak.json kalıplarındaki yer tutuculara girer). */
const yasAraligi = (from: number, to: number | null) => (to === null ? L(`${from} yaş ve sonrası`, `age ${from} and older`) : L(`${from}–${to} yaş`, `ages ${from}–${to}`));
const kez = (n: number) => L(`${n} kez`, n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const fillRaw = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => (k in v ? String(v[k]) : `{${k}}`));
/** İngilizcede küçük harfle başlayan değişkenle açılan cümlenin ilk harfi büyütülür. */
const fill = (t: string, v: Record<string, string | number>) => (isEn() ? capSentences(fillRaw(t, v)) : fillRaw(t, v));
const pick = <T,>(arr: readonly T[], seed: string): T => arr[parseInt(createHash('sha256').update(seed).digest('hex').slice(0, 8), 16) % arr.length]!;

export type TransformationLibrary = { readonly entries: Record<number, TransformationEntryT>; readonly common: CommonT; readonly version: string };
export function loadTransformationReadingLibrary(dir: URL = TRANSFORMATION_CONTENT_DIR): TransformationLibrary {
  const { entries, version } = loadTransformationLibrary(dir);
  const file = new URL('ortak.json', dir);
  const raw = readFileSync(file, 'utf8');
  const obj = JSON.parse(raw) as unknown;
  const trC = Common.parse(obj) as CommonT;
  // İngilizce bindirme (content/en/numeroloji/donusum/ortak.json); sürüm yalnız Türkçeden
  const enO = readEnOverlay(file, obj);
  const common = localized(trC, enO === null ? trC : (Common.parse(enO) as CommonT));
  return { entries, common, version: `${version}-${createHash('sha256').update(raw).digest('hex').slice(0, 8)}` };
}

type Ctx = {
  readonly birth: CivilDate;
  readonly seed: string;
  readonly lib: NumerologyLibrary;
  readonly t: TransformationLibrary;
  readonly lp: number;
  readonly cycles: ReturnType<typeof lifeCycles>;
  readonly years: readonly TransformationYear[];
};

/** Bir sayının (1–9 ya da usta) tema öbekleri. Usta sayılar temel sayısının kaydıyla birlikte anılır. */
function themes(ctx: Ctx, n: number) {
  const base = n > 9 ? reduce(n, false) : n;
  const e = ctx.t.entries[base]!;
  const libE = ctx.lib.numbers[String(n)];
  return { tema: n > 9 && libE ? joinTr(libE.anahtar.slice(0, 3)) : e.temaOzu, katki: e.katki, denge: e.denge, ad: libE?.ad ?? e.ad };
}

function activePeriod(ctx: Ctx, age: number) {
  return ctx.cycles.periods.find((p) => age >= p.fromAge && (p.toAge === null || age <= p.toAge)) ?? ctx.cycles.periods[0]!;
}

export function buildContext(birth: CivilDate, lib: NumerologyLibrary, t: TransformationLibrary): Ctx {
  const pad = (n: number) => String(n).padStart(2, '0');
  return { birth, seed: `${birth.year}-${pad(birth.month)}-${pad(birth.day)}`, lib, t, lp: lifePath(birth).value, cycles: lifeCycles(birth), years: transformationYears(birth).years };
}

export function yearReading(ctx: Ctx, ty: TransformationYear, currentYear: number): YearReading {
  const C = ctx.t.common;
  const e = ctx.t.entries[ty.number]!;
  const band = ageBand(ty.age);
  const period: Period = ty.year < currentYear ? 'gecmis' : ty.year > currentYear ? 'gelecek' : 'simdi';
  const py = personalYear(ctx.birth, ty.year).value;
  const per = activePeriod(ctx, ty.age);
  const lpT = themes(ctx, ctx.lp);
  const pyT = themes(ctx, py);
  const zT = themes(ctx, per.pinnacle.value);
  const v: Record<string, string | number> = {
    yil: ty.year, yas: ty.age, n: ty.number, bilesik: ty.compound ?? ty.sum, evre: C.evreAd[band],
    temaOzu: e.temaOzu, katki: e.katki, denge: e.denge, kisaTema: e.kisaTema,
    lp: ctx.lp > 9 ? reduce(ctx.lp, false) : ctx.lp, lpUsta: ctx.lp, lpAd: lpT.ad, lpTema: lpT.tema, lpKatki: lpT.katki, lpDenge: lpT.denge,
    py, pyTema: pyT.tema, pyKatki: pyT.katki, pyDenge: pyT.denge,
    donem: per.index, zirve: per.pinnacle.value, zirveAd: zT.ad, zirveTema: zT.tema, zorluk: per.challenge.value,
    zirveYas: yasAraligi(per.fromAge, per.toAge),
    evreCumlesi: fill(C.evreCumlesi[band], { yil: ty.year, yas: ty.age }),
  };
  const s = (k: string) => `${ctx.seed}|${ty.year}|${k}`;
  // Aynı sayının aynı yaş evresindeki kaçıncı görünümü (0 tabanlı): 1. görünüm asıl metin, sonrakiler varyant (§19).
  const occ = ctx.years.filter((y) => y.number === ty.number && ageBand(y.age) === band && y.year < ty.year).length;
  const V = e.varyant;
  // 1.–3. görünüm: asıl, varyant 1, varyant 2. 4. ve sonrası (uzun yetişkinlik evresinde olabilir): her başlık farklı bir
  // kaydırmayla seçilir; böylece hiçbir önceki görünümle başlıkların üçte birinden fazlası örtüşmez (denetçi koşulu 1).
  let slot = 0;
  const alt = <T,>(base: T, vs: readonly T[] | undefined): T => {
    const all = [base, ...(vs ?? [])];
    const i = slot++;
    return all[(occ < all.length ? occ : occ + 1 + i) % all.length]!;
  };
  const band2 = <K extends 'genelDonem' | 'kariyer' | 'finans' | 'ask' | 'aile'>(k: K) => alt(e[k][band], V?.[k][band] as string[] | undefined);
  const anaTema = !V ? e.anaTema.slice(0, 2) : alt(e.anaTema.slice(0, 2), V.anaTema);
  // Yıla özgü not (denetçi önerisi a): sayının kaçıncı kez görüldüğü ve önceki dönüşüm sayısından geçiş.
  const idx = ctx.years.findIndex((y) => y.year === ty.year);
  const prevY = idx > 0 ? ctx.years[idx - 1]! : null;
  const nth = ctx.years.filter((y) => y.number === ty.number && y.year <= ty.year).length;
  const total = ctx.years.filter((y) => y.number === ty.number).length;
  const lpPara = ctx.lp > 9
    ? [fill(C.yasamYolu.usta, v)]
    : [fill(pick((ctx.lp === ty.number ? C.yasamYolu.ayni : C.yasamYolu.farkli) as string[], s('lp')), v)];
  // Denetim 06.12.2026-2 (bulgu 3): kişisel yıl ve zirve paragrafında iki dal birden yazılmaz; hesaplanan eşleşmeye göre biri seçilir
  const B = C.yilGenelBag as Record<'kisiselAyni' | 'kisiselFarkli' | 'zirveAyni' | 'zirveFarkli', string>;
  const bag = { pyBag: py === ty.number ? B.kisiselAyni : B.kisiselFarkli, zirveYon: fill(per.pinnacle.value === ty.number ? B.zirveAyni : B.zirveFarkli, v) };
  const general = (C.yilGenel as string[]).map((p) => fill(p, { ...v, ...bag }));
  const titles = (isEn() ? BAND_TITLES_EN : BAND_TITLES)[band] ?? {};
  const body: Record<string, string[]> = {
    // Ana temanın ilk iki paragrafı ana analizde; varsa üçüncüsü yılın Genel Yorumu'nu açar (§21 uzunluk dengesi; metin tekrar etmez).
    'ana-tema': anaTema,
    'genel-donem': [band2('genelDonem')],
    degisim: [alt(e.degisim, V?.degisim)], kisilik: [alt(e.kisilik, V?.kisilik)], kariyer: [band2('kariyer')], finans: [band2('finans')], ask: [band2('ask')], aile: [band2('aile')],
    icsel: [alt(e.icsel, V?.icsel)], guclu: [alt(e.guclu, V?.guclu)], golge: [alt(e.golge, V?.golge)], gelisim: [alt(e.gelisim, V?.gelisim)],
    'yasam-yolu': lpPara,
    'kisisel-yil': [fill(py === ty.number ? C.kisiselYil.ayni : C.kisiselYil.farkli, v)],
    // Denetim 06.12.2026 (bulgu 8): yılın sayısı zirve sayısıyla aynıysa tema öbeği kendine eklenmez
    dongu: [fill(C.dongu.metin, { ...v, zirveBag: fillRaw(ty.number === per.pinnacle.value ? C.dongu.bagAyni : C.dongu.bagFarkli, v) })],
    'genel-yorum': [...(occ === 0 || !V ? e.anaTema.slice(2) : []), ...general],
    rehber: [pick(e.rehber, s('rehber'))],
  };
  const sections = YEAR_HEADINGS.map(([id, baslik]) => ({ id, baslik: titles[id] ?? (isEn() ? YEAR_HEADINGS_EN[id] : baslik), paragraflar: body[id]! }));
  const count = (ids: (id: string) => boolean) => sections.filter((x) => ids(x.id)).reduce((a, x) => a + x.paragraflar.reduce((b, p) => b + words(p), 0), 0);
  return {
    year: ty.year, age: ty.age, number: ty.number, compound: ty.compound, period, band, personalYear: py,
    pinnacle: { index: per.index, value: per.pinnacle.value, challenge: per.challenge.value },
    notes: [fill(C.yasCumlesi[period], v), fill(ty.compound !== null ? C.bilesik : C.tekBasamak, v),
      fill(total > 1 ? C.siraNotu.tekrar : C.siraNotu.tek, { n: ty.number, sira: nth, toplam: total }) + (prevY ? ' ' + fill(prevY.number === ty.number ? C.gecisNotu.ayni : C.gecisNotu.farkli, { onceki: prevY.year, oncekiN: prevY.number, n: ty.number }) : ' ' + C.gecisNotu.ilk),
      fill(C.zamanNotu[period], v)],
    sections,
    words: { main: count((id) => id !== 'genel-yorum' && id !== 'rehber'), general: count((id) => id === 'genel-yorum') },
  };
}

/** Menü genel görünümü: önceki/mevcut/sonraki yıl, zaman çizelgesi, tekrarlar, bağlantılar ve bütün yaşamın Genel Yorumu. */
export function transformationOverview(ctx: Ctx, currentYear: number, name: ParsedName | null) {
  const C = ctx.t.common;
  const r: TransformationResult = transformationYears(ctx.birth);
  const c = transformationContext(r, currentYear);
  const rep = transformationRepeats(r);
  const T = (n: number) => themes(ctx, n);
  const lpT = T(ctx.lp);
  const timeline = r.years.map((y) => ({
    year: y.year, age: y.age, number: y.number, compound: y.compound, title: ctx.t.entries[y.number]!.ad,
    period: (y.year < currentYear ? 'gecmis' : y.year > currentYear ? 'gelecek' : 'simdi') as Period, band: ageBand(y.age),
  }));

  const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : isEn() ? listEn(xs) : `${xs.slice(0, -1).join(', ')} ve ${xs.at(-1)}`);
  // Tema öbekleri kendi içinde virgül ve "ve" taşır; öbekler noktalı virgülle ayrılır (denetim #21: okunabilirlik).
  const joinP = (xs: string[]) => xs.join('; ');

  // Tekrarlanan sayılar (§24)
  const repeated = rep.numbers.filter((x) => x.count > 1);
  const tekrar: string[] = [fill(C.tekrar.giris, { toplam: r.years.length })];
  // Denetim 06.12.2026 (bulgu 7): eşit sıklıkta birden fazla sayı varsa keyfi biri "en sık" seçilmez; hepsi anılır. "En sık iki
  // sayı" cümleleri (ikili, yoğunluk) yalnız ilk iki sıra eşitlikle bozulmuyorsa yazılır.
  const topTied = repeated.filter((x) => x.count === repeated[0]?.count);
  const topTwo = repeated.length >= 2 && (topTied.length === 2 || (topTied.length === 1 && repeated[2]?.count !== repeated[1]!.count));
  if (repeated[0]) {
    const a = repeated[0];
    if (topTied.length === 1) tekrar.push(fill(C.tekrar.enSik, { n: a.number, kez: a.count, temaOzu: T(a.number).tema, katki: T(a.number).katki }));
    else tekrar.push(fill(C.tekrar.esit, { liste: join(topTied.map((x) => String(x.number))), kez: a.count, temalar: joinP(topTied.map((x) => T(x.number).tema)) }));
    const b = repeated[1];
    // Denetim 06.12.2026-2 (bulgu 7): eşit sıklıkta "her biri N kez" zaten yazıldığı için sayılar ikinci kez verilmez
    if (b && topTwo) tekrar.push(fill(C.tekrar.ikili, { a: a.number, b: b.number, kezler: a.count === b.count ? '' : L(` (${a.count} ve ${b.count} kez)`, ` (${a.count} and ${b.count} times)`), aTema: T(a.number).tema, bTema: T(b.number).tema, aKatki: T(a.number).katki, bKatki: T(b.number).katki, aDenge: T(a.number).denge, bDenge: T(b.number).denge }));
  }
  const evreAd = C.evreAd as Record<AgeBand, string>;
  for (const x of repeated.slice(0, 4)) {
    const ys = r.years.filter((y) => y.number === x.number);
    const bands = [...new Set(ys.map((y) => evreAd[ageBand(y.age)]))];
    tekrar.push(fill(C.tekrar.sayi, { n: x.number, kez: x.count, yillar: ys.map((y) => L(`${y.year} (${y.age} yaş)`, `${y.year} (age ${y.age})`)).join(', '), evreler: join(bands), temaOzu: T(x.number).tema, katki: T(x.number).katki, denge: T(x.number).denge }));
  }
  if (repeated[0]) {
    const ys = r.years.filter((y) => y.number === repeated[0]!.number);
    tekrar.push(fill(C.tekrar.ilkSon, { n: repeated[0].number, ilk: ys[0]!.year, ilkYas: ys[0]!.age, son: ys.at(-1)!.year, sonYas: ys.at(-1)!.age, temaOzu: T(repeated[0].number).tema }));
  }
  if (topTwo) tekrar.push(fill(C.tekrar.yogunluk, { toplam: r.years.length, ikiliSayi: repeated[0]!.count + repeated[1]!.count }));
  const tr = rep.transitions.find((x) => x.count > 1);
  if (tr) {
    const [p, q] = tr.pair.split('-').map(Number) as [number, number];
    tekrar.push(fill(C.tekrar.gecis, { gecis: `${p} → ${q}`, kez: tr.count, aTema: T(p).tema, bTema: T(q).tema }));
  }
  if (rep.compounds.length) tekrar.push(fill(C.tekrar.bilesik, { liste: rep.compounds.map((x) => `${x.compound}/${reduce(x.compound, false)} (${kez(x.count)})`).join(', ') }));
  const single = rep.numbers.filter((x) => x.count === 1).map((x) => x.number);
  if (single.length) tekrar.push(fill(C.tekrar.tekil, { liste: single.join(', ') }));

  // Dönüşüm yılları arasındaki bağlantılar (§25)
  const baglanti: string[] = [C.baglanti.giris];
  if (c.previous && c.next) {
    baglanti.push(fill(C.baglanti.ardisik, { onceki: c.previous.year, oncekiN: c.previous.number, oncekiTema: T(c.previous.number).tema, sonraki: c.next.year, sonrakiN: c.next.number, sonrakiTema: T(c.next.number).tema, oncekiKatki: T(c.previous.number).katki, sonrakiKatki: T(c.next.number).katki }));
  }
  baglanti.push(fill(C.baglanti.yasamYolu, { lp: ctx.lp, lpAd: lpT.ad, lpTema: lpT.tema }));
  const first = r.years[0], last = r.years.at(-1);
  if (first && last && first !== last) {
    const ilkSon = fill(C.baglanti.ilkSon, { ilk: first.year, ilkYas: first.age, ilkN: first.number, ilkTema: T(first.number).tema, son: last.year, sonYas: last.age, sonN: last.number, sonTema: T(last.number).tema, ilkKatki: T(first.number).katki, sonKatki: T(last.number).katki });
    // İlk ve son eşikte aynı vurgu varsa "X vurgusundan X vurgusuna" yazma (hakem bulgusu 22.12)
    const ayni = T(first.number).katki === T(last.number).katki;
    const cut = ilkSon.lastIndexOf('. ');
    baglanti.push(ayni && cut > 0 ? `${ilkSon.slice(0, cut + 1)} ${fill(L('Bu iki uç arasında {katki} vurgusu ilk eşikten son eşiğe kadar sürer ve her yaşta yeniden ele alınabilir.', 'The same emphasis on {katki} runs from the first threshold to the last and can be approached anew at each age.'), { katki: T(first.number).katki })}` : ilkSon);
  }
  const bandCount = (['cocukluk', 'genclik', 'yetiskinlik', 'olgunluk'] as const).map((b) => [b, r.years.filter((y) => ageBand(y.age) === b).length] as const).filter(([, n]) => n > 0);
  baglanti.push(fill(C.baglanti.evreGecis, { dagilim: bandCount.map(([b, n]) => `${(C.evreAd as Record<AgeBand, string>)[b]} ${n}`).join(', ') }));
  const pyNow = personalYear(ctx.birth, currentYear).value;
  baglanti.push(fill(c.current ? C.baglanti.bugun.donusum : C.baglanti.bugun.degil, { yil: currentYear, n: c.current?.number ?? '', temaOzu: c.current ? T(c.current.number).tema : '', py: pyNow, pyTema: T(pyNow).tema }));
  for (const p of ctx.cycles.periods) {
    const ys = r.years.filter((y) => y.age >= p.fromAge && (p.toAge === null || y.age <= p.toAge));
    baglanti.push(fill(C.baglanti.zirveDonem, { index: p.index, yaslar: yasAraligi(p.fromAge, p.toAge), zirve: p.pinnacle.value, zirveTema: T(p.pinnacle.value).tema, zorluk: p.challenge.value,
      sayi: ys.length ? L(`${ys.length} dönüşüm yılı yer alır (${ys.map((y) => `${y.year}/${y.number}`).join(', ')})`, `${ys.length === 1 ? 'there is 1 transformation year' : `there are ${ys.length} transformation years`} (${ys.map((y) => `${y.year}/${y.number}`).join(', ')})`) : L('hesaplanan bir dönüşüm yılı yer almaz', 'there is no calculated transformation year'), zirveKatki: T(p.pinnacle.value).katki }));
  }

  // Bütün yaşamın Genel Yorumu (§26–§27)
  const top = rep.numbers.slice(0, Math.min(3, rep.numbers.length)).map((x) => x.number);
  const core = coreNumbers(ctx.birth, name);
  const coreText = name
    ? (isEn()
      ? join(core.filter((k) => k.key !== 'yasam-yolu').map((k) => `your ${k.label} number ${k.result.value}`).concat([`your Maturity number ${maturity(ctx.birth, name).value}`]))
      : join(core.filter((k) => k.key !== 'yasam-yolu').map((k) => `${k.label.toLocaleLowerCase('tr-TR')} sayınız ${k.result.value}`).concat([`olgunluk sayınız ${maturity(ctx.birth, name).value}`])))
    : L(`doğum günü sayınız ${core.find((k) => k.key === 'dogum-gunu')!.result.value}`, `your Birthday number ${core.find((k) => k.key === 'dogum-gunu')!.result.value}`);
  const v = { lp: ctx.lp, lpAd: lpT.ad, lpTema: lpT.tema, lpKatki: lpT.katki, anaSayilar: join(top.map(String)), anaTemalar: joinP(top.map((n) => T(n).tema)), cekirdek: coreText,
    katkilar: joinP(top.map((n) => T(n).katki)), dengeler: joinP(top.map((n) => T(n).denge)) };
  const genel: Section[] = [{ id: 'tema', baslik: L('Yaşamın genel dönüşüm teması', 'Your life’s overall transformation theme'), paragraflar: [fill(C.genel.tema, v), fill(C.genel.degisim, v), ...(name ? [] : [C.genel.cekirdekYok])] }];
  const bandTitles: Record<AgeBand, string> = L({ cocukluk: 'Çocukluk dönemi', genclik: 'Gençlik dönemi', yetiskinlik: 'Yetişkinlik dönemi', olgunluk: 'Olgunluk dönemi' },
    { cocukluk: 'Childhood', genclik: 'Youth', yetiskinlik: 'Adulthood', olgunluk: 'Maturity' });
  for (const b of ['cocukluk', 'genclik', 'yetiskinlik', 'olgunluk'] as const) {
    const ys = r.years.filter((y) => ageBand(y.age) === b);
    if (!ys.length) continue;
    const nums = [...new Set(ys.map((y) => y.number))];
    genel.push({ id: `evre-${b}`, baslik: bandTitles[b], paragraflar: [fill(C.genel.evre[b], { liste: ys.map((y) => `${y.year} (${y.number})`).join(', '), temalar: joinP(nums.map((n) => T(n).tema)) })] });
  }
  // Aynı ekrandaki "Tekrarlanan dönüşüm sayıları" paragrafları burada yinelenmez (denetim #21); yalnız kısa özet.
  // Üçüncü sıradaki sayıyla eşit sıklıkta olanlar da anılır (eşitlikte keyfi seçim yok)
  const repTop = repeated.filter((x, i) => i < 3 || x.count === repeated[2]?.count);
  genel.push({ id: 'tekrar', baslik: L('Tekrarlanan gelişim temaları', 'Recurring growth themes'), paragraflar: repTop.length
    ? [fill(C.genel.tekrarOzet, { liste: join(repTop.map((x) => `${x.number} (${kez(x.count)})`)), temalar: joinP(repTop.map((x) => T(x.number).tema)) }), fill(C.genel.tekrarYasamYolu, v)]
    : [C.genel.tekrarOzetYok] });
  const coreList = [...core.map((k) => ({ label: isEn() ? k.label : k.label.toLocaleLowerCase('tr-TR'), value: k.result.value })), ...(name ? [{ label: L('olgunluk', 'Maturity'), value: maturity(ctx.birth, name).value }] : [])];
  genel.push({ id: 'cekirdek', baslik: L('Çekirdek sayılar', 'Core numbers'), paragraflar: [fill(C.genel.cekirdek, { ...v, liste: coreList.map((k) => `${k.label} ${k.value} (${T(k.value).tema})`).join('; ') })] });
  const active = activePeriod(ctx, currentYear - ctx.birth.year);
  genel.push({ id: 'donguler', baslik: L('Zirve ve zorluk dönemleri', 'Pinnacle and challenge periods'), paragraflar: [fill(C.genel.donguler, { zirveler: ctx.cycles.periods.map((p) => p.pinnacle.value).join(', '), zorluklar: ctx.cycles.periods.map((p) => p.challenge.value).join(', '), aktif: active.index }),
    fill(C.genel.kisisel, { py: pyNow, pyTema: T(pyNow).tema })] });
  genel.push({ id: 'kariyer', baslik: L('Kariyer ve mesleki gelişim', 'Career and professional growth'), paragraflar: [fill(C.genel.kariyer, v)] });
  genel.push({ id: 'finans', baslik: L('Finans ve maddi kararlar', 'Finances and financial decisions'), paragraflar: [fill(C.genel.finans, v)] });
  genel.push({ id: 'ask', baslik: L('Aşk ve ilişkiler', 'Love and relationships'), paragraflar: [fill(C.genel.ask, v)] });
  genel.push({ id: 'aile', baslik: L('Aile ve sosyal yaşam', 'Family and social life'), paragraflar: [fill(C.genel.aile, v)] });
  genel.push({ id: 'icsel', baslik: L('İçsel gelişim', 'Inner growth'), paragraflar: [fill(C.genel.icsel, v)] });
  genel.push({ id: 'guclu', baslik: L('Güçlü yönler', 'Strengths'), paragraflar: [fill(C.genel.guclu, v)] });
  genel.push({ id: 'golge', baslik: L('Gölge yönler', 'Shadow side'), paragraflar: [fill(C.genel.golge, v)] });
  const future = r.years.filter((y) => y.year > currentYear);
  genel.push({ id: 'gelecek', baslik: L('Gelecek dönüşüm dönemleri', 'Upcoming transformation periods'), paragraflar: [future.length ? fill(C.genel.gelecek, { liste: future.slice(0, 6).map((y) => `${y.year} (${y.number})`).join(', '), temalar: joinP([...new Set(future.slice(0, 6).map((y) => y.number))].map((n) => T(n).tema)) }) : C.genel.gelecekYok] });
  if (c.next) genel.push({ id: 'sonraki', baslik: L('Bir sonraki dönüşüm yılına ilişkin rehberlik', 'Guidance for your next transformation year'), paragraflar: [fill(C.genel.sonraki, { yil: c.next.year, yas: c.next.age, n: c.next.number, temaOzu: T(c.next.number).tema, kalan: c.yearsUntilNext!, lpTema: lpT.tema, katki: T(c.next.number).katki })] });
  // Denetim 06.12.2026 (bulgu 5): aynı usta/karmik sayı birden fazla çekirdek sayıda çıkarsa bir kez yazılır, kaynaklar birlikte anılır
  const grouped = (xs: Array<{ label: string; n: number }>) => [...new Set(xs.map((x) => x.n))].map((n) => {
    const labels = xs.filter((x) => x.n === n).map((x, i) => (i === 0 || isEn() ? x.label : x.label.toLocaleLowerCase('tr-TR')));
    return `${join(labels)} ${n}/${reduce(n, false)}`;
  });
  const masters = grouped(core.filter((k) => k.result.master).map((k) => ({ label: k.label, n: k.result.value })));
  const karmic = grouped(core.filter((k) => k.result.karmic).map((k) => ({ label: k.label, n: k.result.karmic! })));
  const extras = [...(masters.length ? [fill(C.genel.usta, { liste: masters.join(', ') })] : []), ...(karmic.length ? [fill(C.genel.karmik, { liste: karmic.join(', ') })] : [])];
  if (extras.length) genel.push({ id: 'usta-karmik', baslik: L('Usta ve karmik göstergeler', 'Master and karmic indicators'), paragraflar: extras });
  genel.push({ id: 'rehber', baslik: L('Yaşamın rehber mesajı', 'Guiding message for your life'), paragraflar: [fill(C.genel.kapanis, v)] });

  return {
    method: TRANSFORMATION_METHOD,
    calc: { birthSum: r.birthSum, start: r.start, firstYearExpr: r.firstYearExpr },
    lifePath: ctx.lp,
    previous: c.previous?.year ?? null, current: c.current?.year ?? null, next: c.next?.year ?? null, yearsUntilNext: c.yearsUntilNext,
    timeline,
    repeats: { numbers: rep.numbers, compounds: rep.compounds, transitions: rep.transitions, paragraflar: tekrar },
    connections: baglanti,
    general: genel,
    words: { repeats: tekrar.reduce((a, p) => a + words(p), 0), connections: baglanti.reduce((a, p) => a + words(p), 0), general: genel.reduce((a, s) => a + s.paragraflar.reduce((b, p) => b + words(p), 0), 0) },
  };
}
