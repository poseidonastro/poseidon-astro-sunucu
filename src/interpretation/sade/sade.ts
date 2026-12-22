import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { possessive } from '../../i18n/en.ts';
import { isEn, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import { nameGenitive } from '../text/suffix.ts';

/**
 * Sade sonuç (rakip analizi 15.12.2026, madde 1): her yorumun en üstünde gösterilen, astroloji bilmeyenler için tek bir sonuç
 * cümlesi ve günlük hayattan bir örnek. Kurala dayalıdır; yalnız aynı yanıtta zaten gösterilen bir göstergeden kurulur
 * (yeni hesap ya da yapay zekâ yok). Teknik terim, derece ve rakam içermez; teknik metin altında "Ayrıntılı açıklama"dadır.
 * Yanıtta isteğe bağlı alandır: eski uygulama sürümleri görmezden gelir.
 */
export type Sade = { readonly sonuc: string; readonly ornek: string };

const T = z.string().min(5);
const Two = z.array(z.string().min(20)).min(2);
/** 0 ve 1: günlük yorum (güne göre değişir); 2: dönem (transit sayfası). Aynı gösterge iki sayfada aynı cümleyi almaz. */
const Uc = z.array(T).length(3);
const Cls = z.object({ uyumlu: T, zorlayici: T, kavusum: T }).strict();
const ClsUc = z.object({ uyumlu: Uc, zorlayici: Uc, kavusum: Uc }).strict();
const Konu = z.object({ konu: T, uyumlu: Two, zorlayici: Two, kavusum: Two }).strict();
const keys = <V extends z.ZodType>(ks: readonly string[], v: V) => z.object(Object.fromEntries(ks.map((k) => [k, v]))).strict() as unknown as z.ZodRecord<z.ZodString, V>;
const PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];
const HOUSES = Array.from({ length: 12 }, (_, i) => String(i + 1));
const BAL = z.object({ destek: T, zor: T, dengeli: T, yok: T }).strict();
const SadeFile = z.object({
  aciklama: z.string(),
  etken: keys(PLANETS, ClsUc),
  menuEtken: z.object({ ask: keys(PLANETS, Cls), kariyerPara: keys(PLANETS, Cls), duygusal: keys(PLANETS, Cls) }).strict(),
  karsi: z.object({ uyumlu: T, zorlayici: T }).strict(),
  alan: T,
  /** Menü kalıpları: üç menü aynı gün üç ayrı kalıp alır. */
  menuSonuc: z.object({ uyumlu: Uc, zorlayici: Uc, kavusum: Uc }).strict(),
  nokta: keys([...PLANETS, 'ascendant', 'midheaven'], Konu),
  menu: keys(['ask', 'kariyerPara', 'duygusal'], Konu),
  sonuc: z.object({ uyumlu: Two, zorlayici: Two, kavusum: Two, sakin: z.array(T).min(1) }).strict(),
  ornekSakin: Two,
  ev: keys(HOUSES, z.object({ konu: T, ornek: T }).strict()),
  evSonuc: z.object({ gun: Two }).strict(),
  burc: keys(SIGNS, z.object({ gunes: T, ay: T, yukselen: T, donem: T, ornek: T }).strict()),
  natal: z.object({ ikili: T, ayri: T, yukselen: T }).strict(),
  donem: z.array(T).min(1),
  donemOrnek: keys(SIGNS, T),
  sinastri: z.object({
    tema: keys([...PLANETS, 'ascendant', 'midheaven', 'northNode', 'chiron'], T),
    bag: z.object({ destek: T, zor: T }).strict(),
    ayrintili: z.object({ destek: T, zor: T, dengeli: T }).strict(),
    alanlar: z.object({ ikisi: T, iyi: T, zor: T }).strict(),
    konu: keys(['genel', 'ask', 'ask-diger', 'duygusal', 'iletisim', 'evlilik', 'evlilik-diger', 'karmik'], T),
    sonuc: BAL,
    ornek: keys(['genel', 'ask', 'ask-diger', 'duygusal', 'iletisim', 'evlilik', 'evlilik-diger', 'karmik'], BAL),
  }).strict(),
}).strict();

const readJson = (path: string): object => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as object;
const TR = SadeFile.parse(readJson('../../../content/astro/sade.json'));
/** İngilizce sürüm: content/en/astro/sade.json aynı şemayla doğrulanır; tablo okuma anındaki istek diline göre seçilir (localized). */
const C = localized(TR, SadeFile.parse({ ...TR, ...readJson('../../../content/en/astro/sade.json') }));
export const SADE_CONTENT = C;

/** Çağıranların Türkçe verdiği zaman sözcükleri (rotalar, haftalık burç yorumu): İngilizce istekte karşılığı yazılır. Tabloda olmayan değer olduğu gibi kalır. */
const ZAMAN_EN: Readonly<Record<string, string>> = { 'Bugün': 'Today', 'Seçilen günde': 'On the selected day', 'Bu dönemde': 'During this period', 'Bu yaş yılınızda': 'In this year of your life', 'Haftanın genelinde': 'Over the week' };
const zamanOf = (z: string): string => (isEn() ? ZAMAN_EN[z] ?? z : z);
/** Sinastri kalıbının paylaşım kartında atılan ad ön eki. */
const AB_ONEK = { tr: '{A} ile {B} için ', en: 'For {A} and {B}, ' } as const;

const pick = (v: readonly string[], seed: string): string => v[createHash('sha256').update(`sade|${seed}`).digest()[0]! % v.length]!;
const fill = (tpl: string, vars: Readonly<Record<string, string>>): string => {
  const s = tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Sade sonuç kalıbında eksik değişken: ${k}`);
    return v;
  });
  return s.charAt(0).toLocaleUpperCase(isEn() ? 'en' : 'tr') + s.slice(1);
};

type Hit = { readonly transiting: string; readonly natal: string; readonly type: string };
/** Alçalan, Yükselen ile aynı eksenin (ilişki yönü), Dip Noktası Tepe Noktası ile aynı eksenin (ev yönü) öteki ucudur: kendi konuları ev sözlüğünden. */
const AXIS_HOUSE: Readonly<Record<string, string>> = { descendant: '7', imumCoeli: '4' };
export type SadeMenu = 'ask' | 'kariyerPara' | 'duygusal';

/** Günlük yorum tarihe göre 0/1 arasında döner (uzun süren bir gösterge her gün aynı cümleyi vermez). */
const gunSirasi = (seed: string): number => { const d = Date.parse(seed.slice(0, 10)); return Number.isNaN(d) ? createHash('sha256').update(`sade|${seed}`).digest()[0]! : Math.floor(d / 86_400_000); };
export type SadeOpts = {
  readonly menu?: SadeMenu;
  /** Dönem yorumu (transit sayfası): günlük yorumdan ayrı cümle kümesi. */
  readonly donem?: boolean;
  /** Aynı ekranda gösterilen, niteliği ters yöndeki gösterge: sonuç yalnız bir yanı anlatmasın. */
  readonly karsi?: Hit | null;
  /** Göstergenin dokunduğu başlıca ev (kişisel günlük yorum). */
  readonly ev?: number | null;
};

/** Transitten sade sonuç: konu natal noktadan (ya da menüden), öneri transit gezegenden, ton açının niteliğinden. */
export function sadeTransit(zamanTr: string, t: Hit | null | undefined, seed: string, o: SadeOpts = {}): Sade | null {
  const { menu } = o;
  const zaman = zamanOf(zamanTr);
  if (!t) return menu ? { sonuc: fill(C.sonuc.sakin[0]!, { zaman, konu: C.menu[menu]!.konu }), ornek: pick(C.ornekSakin, seed) } : null;
  const g = gunSirasi(seed);
  const etkenOf = (h: Hit) => { const c = aspectValence(h.type); return menu ? C.menuEtken[menu][h.transiting]?.[c] : C.etken[h.transiting]?.[c][o.donem ? 2 : g % 2]; };
  const cls = aspectValence(t.type);
  const etken = etkenOf(t);
  if (!etken) return null;
  const axis = AXIS_HOUSE[t.natal];
  const k = menu ? C.menu[menu] : C.nokta[t.natal];
  const ev = axis && !menu ? C.ev[axis] : undefined;
  if (!k && !ev) return null;
  // Aynı göstergenin tonu her sayfada aynı kalıpla yazılır ("özen" ile "iki istek arasında" karışmaz)
  const kalip = menu ? C.menuSonuc[cls][(g + ['ask', 'kariyerPara', 'duygusal'].indexOf(menu)) % 3]! : pick(C.sonuc[cls], `${t.transiting}|${t.natal}|${t.type}`);
  let sonuc = fill(kalip, { zaman, konu: k?.konu ?? ev!.konu, etken });
  const kc = o.karsi ? aspectValence(o.karsi.type) : null;
  const ke = o.karsi && kc && kc !== 'kavusum' && cls !== 'kavusum' && kc !== cls ? etkenOf(o.karsi) : undefined;
  if (ke && ke !== etken) sonuc += ` ${fill(C.karsi[kc as 'uyumlu' | 'zorlayici'], { etken: ke })}`;
  if (o.ev && C.ev[String(o.ev)] && C.ev[String(o.ev)] !== ev) sonuc += ` ${fill(C.alan, { konu: C.ev[String(o.ev)]!.konu })}`;
  // Örnek ile öneri farklı günlerde değişir: iki günde bir yeni eşleşme
  const ornek = !k ? ev!.ornek : o.donem && !menu ? k[cls][2] ?? k[cls][0]! : k[cls][(g >> 1) % 2]!;
  return { sonuc, ornek };
}

/** Ev vurgusundan sade sonuç (yıllık yorum, yaşam alanları, haftalık burç yorumu). */
export function sadeEv(zaman: string, ev: number | null | undefined, seed: string): Sade | null {
  const e = ev ? C.ev[String(ev)] : undefined;
  return e ? { sonuc: fill(pick(C.evSonuc.gun, seed), { zaman: zamanOf(zaman), konu: e.konu }), ornek: e.ornek } : null;
}

/** Doğum haritası: Güneş, Ay ve Yükselen tek paragrafta. Saat bilinmiyorsa Ay ve Yükselen yazılmaz (burçları kesin değildir). */
export function sadeNatal(b: { readonly sun: string; readonly moon: string | null; readonly ascendant: string | null }): Sade | null {
  const g = C.burc[b.sun];
  if (!g) return null;
  const ay = b.moon ? C.burc[b.moon] : undefined;
  const asc = b.ascendant ? C.burc[b.ascendant] : undefined;
  const temel = ay ? fill(C.natal.ikili, { gunes: g.gunes, ay: ay.ay }) : fill(C.natal.ayri, { gunes: g.gunes });
  return { sonuc: temel + (asc ? C.natal.yukselen.replace('{yukselen}', asc.yukselen) : ''), ornek: g.ornek };
}

/** Haritadan (saat biliniyorsa Ay ve Yükselen ile). */
export function sadeNatalChart(chart: { readonly timeKnown: boolean; readonly bodies: ReadonlyArray<{ readonly key: string; readonly sign: string }>; readonly angles: { readonly ascendant: { readonly sign: string } } | null }): Sade | null {
  const sign = (k: string) => chart.bodies.find((b) => b.key === k)?.sign ?? null;
  const sun = sign('sun');
  if (!sun) return null;
  return sadeNatal({ sun, moon: chart.timeKnown ? sign('moon') : null, ascendant: chart.timeKnown ? chart.angles?.ascendant.sign ?? null : null });
}

/** İlerletilmiş harita: ilerletilmiş Ay burcunun dönem teması. */
export function sadeDonem(moonSign: string | null | undefined): Sade | null {
  const b = moonSign ? C.burc[moonSign] : undefined;
  return b ? { sonuc: fill(C.donem[0]!, { donem: b.donem }), ornek: C.donemOrnek[moonSign!]! } : null;
}

export type SadeBalance = 'destek' | 'zor' | 'dengeli' | 'yok';
/** Bir açının iki ucu: a birinci kişinin, b ikinci kişinin noktası. */
export type SadeCift = { readonly a: string; readonly b: string };
export type SadeSinastriEk = {
  /** Menüdeki en belirgin destekleyici ve zorlayıcı gösterge. */
  readonly destek?: SadeCift | null; readonly zor?: SadeCift | null;
  /** Yalnız genel menü: en kolay ve en çok emek isteyen alan. */
  readonly iyiAlan?: string | null; readonly zorAlan?: string | null;
};
/**
 * Sinastri menüsü: menünün dengesinden ve ekranda gösterilen en belirgin göstergeden. Böylece kısa sonuç her çifte uyan bir
 * cümle olmaz. Romantik olmayan ilişkide aşk ve evlilik menüleri ayrı konu kullanır.
 */
/**
 * Paylaşım kartı cümlesi: aynı sonuç, kişi adı ve gösterge ayrıntısı olmadan ("Duyguları paylaşmak daha kolay olabilir; …").
 * Kart iki kişiyi de tanıtmamalı; ad metinden ayıklanmaz, kalıp baştan adsız doldurulur.
 */
export function sadeSinastriPaylasim(menu: string, bal: SadeBalance, romantic: boolean, ek: Pick<SadeSinastriEk, 'iyiAlan' | 'zorAlan'> = {}): string | null {
  const S = C.sinastri, konuOf = (m: string) => S.konu[!romantic && (m === 'ask' || m === 'evlilik') ? `${m}-diger` : m];
  const konu = konuOf(menu);
  if (!konu) return null;
  const iyi = menu === 'genel' && ek.iyiAlan ? konuOf(ek.iyiAlan) : undefined, zorKonu = menu === 'genel' && ek.zorAlan ? konuOf(ek.zorAlan) : undefined;
  const kalip = iyi && zorKonu ? S.alanlar.ikisi : iyi ? S.alanlar.iyi : zorKonu ? S.alanlar.zor : S.sonuc[bal];
  return fill(kalip.replace(isEn() ? AB_ONEK.en : AB_ONEK.tr, ''), { konu, ...(iyi ? { iyi } : {}), ...(zorKonu ? { zorKonu } : {}) });
}

export function sadeSinastri(menu: string, bal: SadeBalance, names: { readonly a: string; readonly b: string }, romantic: boolean, ek: SadeSinastriEk = {}): Sade | null {
  const anahtar = (m: string) => (!romantic && (m === 'ask' || m === 'evlilik') ? `${m}-diger` : m);
  const S = C.sinastri, k = anahtar(menu), konu = S.konu[k];
  if (!konu) return null;
  const v = { A: names.a, B: names.b };
  const gen = (n: string) => (isEn() ? possessive(n) : nameGenitive(n));
  const bag = (tur: 'destek' | 'zor', c: SadeCift | null | undefined): string | null => {
    const x = c ? S.tema[c.a] : undefined, y = c ? S.tema[c.b] : undefined;
    return x && y ? S.bag[tur].replace('{Ain}', gen(names.a)).replace('{x}', x).replace('{Bin}', gen(names.b)).replace('{y}', y) : null;
  };
  const ornek = S.ornek[k]![bal];
  if (menu === 'genel') {
    const iyi = ek.iyiAlan ? S.konu[anahtar(ek.iyiAlan)] : undefined, zorKonu = ek.zorAlan ? S.konu[anahtar(ek.zorAlan)] : undefined;
    if (iyi && zorKonu) return { sonuc: fill(S.alanlar.ikisi, { ...v, iyi, zorKonu }), ornek };
    if (iyi) return { sonuc: fill(S.alanlar.iyi, { ...v, iyi }), ornek };
    if (zorKonu) return { sonuc: fill(S.alanlar.zor, { ...v, zorKonu }), ornek };
  }
  const destek = bag('destek', ek.destek), zor = bag('zor', ek.zor);
  if (bal === 'destek' && destek) return { sonuc: fill(S.ayrintili.destek, { ...v, konu, destek }), ornek };
  if (bal === 'zor' && zor) return { sonuc: fill(S.ayrintili.zor, { ...v, konu, zor }), ornek };
  if (bal === 'dengeli' && destek && zor) return { sonuc: fill(S.ayrintili.dengeli, { konu, destek, zor }), ornek };
  return { sonuc: fill(S.sonuc[bal], { ...v, konu }), ornek };
}
