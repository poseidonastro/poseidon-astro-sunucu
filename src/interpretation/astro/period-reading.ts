import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import type { NatalChart } from '../../astrology/natal.ts';
import { fillEn } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { moonCalendar } from '../../astrology/moon-calendar.ts';
import { weekOf } from '../../astrology/sign-weekly.ts';
import { splitApproximateHits, transitsAt, transitTimeline } from '../../astrology/transits.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { SADE_CONTENT, type Sade, type SadeMenu } from '../sade/sade.ts';
import { ASPECT, PLANET, PLANET_L } from './daily-reading.ts';
import { transitShort } from './transit-reading.ts';

/**
 * Kişiye özel haftalık ve aylık yorum (K-RA-5, 0.1.12). Kaynak: dönem içinde tamlaşan transitler (transitTimeline) ve dönem
 * boyunca süren yavaş transitler. Kurala dayalıdır, yapay zekâ yok. Sade cümleler content/astro/donem.json'dan gelir (günlük ve
 * transit sayfasının cümlelerinden ayrı havuz); bir yanıtta aynı öneri iki kez kullanılmaz. "Uygun gün" denmez.
 */
export const PERIOD_READING_VERSION = 'donem-yorum-3';
export type PeriodKind = 'hafta' | 'ay';

const T = z.string().min(5);
const POINTS = [...Object.keys(PLANET), 'ascendant', 'midheaven'];
const keys = <V extends z.ZodType>(ks: readonly string[], v: V) => z.object(Object.fromEntries(ks.map((k) => [k, v]))).strict() as unknown as z.ZodRecord<z.ZodString, V>;
const cls = <V extends z.ZodType>(v: V) => z.object({ uyumlu: v, zorlayici: v, kavusum: v }).strict();
const Two = z.array(T).length(2);
const Uc = z.array(T).length(3);
const Fast = keys(['sun', 'mercury', 'venus', 'mars'], cls(T));
const Yavas = keys(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'], cls(T));
const File = z.object({
  aciklama: z.string(),
  gun: keys(POINTS, cls(T)),
  /** Doğum noktasının konusuna bağlı öneriler: konu ile öğüt her zaman aynı şeyden söz eder. */
  oneri: keys(POINTS, cls(Uc)),
  menu: z.object({ ask: Fast, kariyerPara: Fast, duygusal: Fast }).strict(),
  ornek: keys(POINTS, Two),
  sonuc: cls(Two),
  hafta: cls(Uc),
  /** Yıl ekranı: ay satırı kalıpları, yılın örneği ve üç alan (yavaş gezegenlere göre). */
  ay: cls(Uc),
  ornekYil: keys(POINTS, T),
  yilAlan: z.object({ ask: Yavas, kariyerPara: Yavas, duygusal: Yavas }).strict(),
  sakin: z.object({ hafta: T, ay: T, yil: T, haftaKisa: T, menu: T, yilAlan: T, ornek: Two }).strict(),
  suren: T,
  /** İkinci cümle: ayın ikinci Yeni Ay'ı ya da Dolunay'ı. */
  lunasyon: z.object({ new: Two, full: Two }).strict(),
}).strict();
const readJson = (path: string): object => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as object;
const TR = File.parse(readJson('../../../content/astro/donem.json'));
/** İngilizce sürüm: content/en/astro/donem.json aynı şemayla doğrulanır; tablo okuma anındaki istek diline göre seçilir. */
const C = localized(TR, File.parse({ ...TR, ...readJson('../../../content/en/astro/donem.json') }));
export const PERIOD_CONTENT = C;

export type Hit = { readonly transiting: string; readonly natal: string; readonly type: string; readonly tarih: string };
export type PeriodReading = {
  readonly surum: string;
  readonly tur: PeriodKind;
  readonly baslangic: string;
  readonly bitis: string;
  readonly saatBiliniyor: boolean;
  readonly sade: Sade;
  /** Yalnız haftada: üç alan. */
  readonly alanlar: Readonly<Record<SadeMenu, string>> | null;
  /** Yalnız ayda: aya değen takvim haftaları (pazartesi–pazar, hafta ekranıyla aynı). */
  readonly haftalar: ReadonlyArray<{ readonly baslangic: string; readonly bitis: string; readonly metin: string }> | null;
  readonly gunler: ReadonlyArray<{ readonly tarih: string; readonly metin: string }>;
  readonly suren: string | null;
  readonly ayrinti: ReadonlyArray<{ readonly tarih: string; readonly baslik: string; readonly metin: string }>;
};

// Önem: yavaş gezegen ve kişisel nokta önde (yorumlama yöntemi; astronomik ölçü değil)
const W_T: Readonly<Record<string, number>> = { mercury: 2, sun: 3, venus: 3, mars: 3, jupiter: 5, saturn: 5, uranus: 5, neptune: 4.5, pluto: 5 };
const W_N: Readonly<Record<string, number>> = { sun: 3, moon: 3, ascendant: 3, midheaven: 2.5, mercury: 2, venus: 2, mars: 2, jupiter: 1.5, saturn: 1.5 };
const score = (h: Hit) => (W_T[h.transiting] ?? 1) * (W_N[h.natal] ?? 1);
export const byScore = (xs: readonly Hit[]) => [...xs].sort((a, b) => score(b) - score(a) || a.tarih.localeCompare(b.tarih));
export const SLOW = new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

/** Menünün göstergeleri: ilgili doğum noktaları ya da o alanı simgeleyen transit gezegen. */
export const MENU_OF: Readonly<Record<SadeMenu, { readonly natal: ReadonlySet<string>; readonly transiting: ReadonlySet<string> }>> = {
  ask: { natal: new Set(['venus', 'mars', 'moon']), transiting: new Set(['venus', 'mars']) },
  kariyerPara: { natal: new Set(['midheaven', 'saturn', 'jupiter', 'sun', 'mercury']), transiting: new Set(['mercury', 'saturn', 'jupiter']) },
  duygusal: { natal: new Set(['moon', 'neptune', 'pluto', 'venus']), transiting: new Set(['moon', 'neptune', 'pluto']) },
};

export const hash = (s: string) => createHash('sha256').update(`donem|${s}`).digest()[0]!;
export const cap = (s: string) => s.charAt(0).toLocaleUpperCase(isEn() ? 'en' : 'tr') + s.slice(1);
export const fill = (tpl: string, v: Readonly<Record<string, string>>) => {
  const get = (k: string) => {
    const x = v[k];
    if (x === undefined) throw new Error(`Dönem kalıbında eksik değişken: ${k}`);
    return x;
  };
  return isEn() ? fillEn(tpl, get) : cap(tpl.replace(/\{(\w+)\}/g, (_, k: string) => get(k)));
};
export const konu = (h: Hit) => SADE_CONTENT.nokta[h.natal]!.konu;

export function periodRange(tur: PeriodKind, date: string): { start: string; end: string } {
  if (tur === 'hafta') { const w = weekOf(date); return { start: w.start, end: w.end }; }
  const d = Temporal.PlainDate.from(date, { overflow: 'reject' });
  return { start: d.with({ day: 1 }).toString(), end: d.with({ day: d.daysInMonth }).toString() };
}

const gunEkle = (d: string, days: number) => Temporal.PlainDate.from(d).add({ days });
export const donemOrta = (start: string, end: string) => {
  const len = Temporal.PlainDate.from(start).until(Temporal.PlainDate.from(end), { largestUnit: 'days' }).days + 1;
  return { len, mid: gunEkle(start, Math.ceil(len / 2)).toString() };
};

/** Aralıktaki tam açılar, yerel günüyle. Doğum saati bilinmiyorsa günü kesin olmayanlar alınmaz. Uzun aralık parçalara bölünür. */
export function etkiler(natal: NatalChart, start: string, end: string, timeZone: string): Hit[] {
  const at = (d: Temporal.PlainDate) => new Date(d.toZonedDateTime(timeZone).epochMilliseconds);
  const son = gunEkle(end, 1), out: Hit[] = [];
  for (let a = Temporal.PlainDate.from(start); Temporal.PlainDate.compare(a, son) < 0;) {
    const b = [a.add({ days: 190 }), son].sort(Temporal.PlainDate.compare)[0]!;
    for (const h of splitApproximateHits(natal, transitTimeline(natal, at(a), at(b))).kesin) {
      const tarih = Temporal.Instant.from(h.exactAt).toZonedDateTimeISO(timeZone).toPlainDate().toString();
      if (tarih >= start && tarih <= end) out.push({ transiting: h.transiting, natal: h.natal, type: h.type, tarih });
    }
    a = b;
  }
  return out.sort((a, b) => a.tarih.localeCompare(b.tarih));
}

/** Bir aralığın iki yarısından birer öne çıkan etki; hafta, ay ve yıl ekranları aynı seçimi kullanır. */
export const yarilar = (xs: readonly Hit[], mid: string): readonly [Hit | null, Hit | null] => {
  const a = byScore(xs.filter((h) => h.tarih < mid)), b = byScore(xs.filter((h) => h.tarih >= mid));
  const ilk = a[0] ?? null;
  return [ilk, b.find((h) => h.natal !== ilk?.natal) ?? b[0] ?? null];
};
/** İki adaydan biri: önce daha önce anılmamış konu, sonra aynı nitelikte anılmış olan. */
const konuSec = (adaylar: readonly (Hit | null)[], onceki: readonly (Hit | null)[]): Hit | null => {
  const xs = byScore(adaylar.filter((h): h is Hit => !!h)), anilan = (h: Hit) => onceki.find((x) => x?.natal === h.natal) ?? null;
  return xs.find((x) => !anilan(x)) ?? xs.find((x) => aspectValence(anilan(x)!.type) === aspectValence(x.type)) ?? xs[0] ?? null;
};
export type HaftaSecimi = { readonly s: string; readonly e: string; readonly h: Hit | null };
/** Ayın haftaları: her haftanın konusu, hafta ekranının iki konusundan biri. */
export function haftaSec(genis: readonly Hit[], genisStart: string, genisEnd: string): HaftaSecimi[] {
  const out: HaftaSecimi[] = [];
  for (let s = genisStart; s <= genisEnd;) {
    const e = weekOf(s).end;
    out.push({ s, e, h: konuSec(yarilar(genis.filter((h) => h.tarih >= s && h.tarih <= e), gunEkle(s, 4).toString()), out.map((x) => x.h)) });
    s = gunEkle(e, 1).toString();
  }
  return out;
}
/** Ay özetinin iki konusu: haftalarda yazılan etkilerden, aya düşenler. */
const aySonuc = (haftalar: readonly HaftaSecimi[], start: string, end: string) =>
  yarilar(haftalar.flatMap((x) => (x.h && x.h.tarih >= start && x.h.tarih <= end ? [x.h] : [])), donemOrta(start, end).mid);
/** Satır kalıbı: aynı nitelikteki satırlar sırayla ayrı kalıp alır; aynı konu öncekinin tersiyse "bu kez" denir. */
export function satirKalibi(kaliplar: Readonly<Record<'uyumlu' | 'zorlayici' | 'kavusum', readonly string[]>>, h: Hit, once: readonly Hit[]): string {
  const n = aspectValence(h.type), onceki = once.findLast((x) => x.natal === h.natal);
  const ters = !!onceki && n !== 'kavusum' && aspectValence(onceki.type) !== n && aspectValence(onceki.type) !== 'kavusum';
  const kalip = kaliplar[n][once.filter((x) => aspectValence(x.type) === n).length % 3]!;
  if (!ters) return kalip;
  return isEn() ? `This time, ${kalip.charAt(0).toLowerCase()}${kalip.slice(1)}` : kalip.replace('konusunda ', 'konusunda bu kez ');
}

/**
 * Kısa sonucun cümleleri. İki yarı aynı konuya düşerse: aynı nitelikte tek cümle ("boyunca"), değilse ikincisinde "bu kez".
 */
export function ikiYari(ad: string, secim: readonly [Hit | null, Hit | null], cumle: (zaman: string, h: Hit, i: number) => string | null): string[] {
  const [a, b] = secim;
  const ayni = !!a && !!b && a.natal === b.natal;
  // İngilizce kalıp "{zaman}, …" biçimindedir: zaman virgülsüz verilir
  const en = isEn() ? (ad === 'Hafta' ? 'week' : ad === 'Ay' ? 'month' : 'year') : null;
  if (ayni && aspectValence(a.type) === aspectValence(b.type)) return [cumle(en ? `Throughout the ${en}` : `${ad} boyunca`, a, 0)].filter((x): x is string => !!x);
  const ikinci = b ? cumle(en ? `In the second half of the ${en}${ayni ? ', by contrast' : ''}` : `${ad === 'Hafta' ? 'Haftanın' : ad === 'Ay' ? 'Ayın' : 'Yılın'} ikinci yarısında${ayni ? ' bu kez' : ''}`, b, 1) : null;
  return [a ? cumle(en ? `In the first half of the ${en}` : `${ad === 'Hafta' ? 'Haftanın' : ad === 'Ay' ? 'Ayın' : 'Yılın'} ilk yarısında`, a, 0) : null, ikinci].filter((x): x is string => !!x);
}
/** Önerisi tükenen konu: kalıbın öneri gelmeden önceki yarısı ("… konusunda sabır gerekebilir."). */
export const onerisiz = (kalip: string, h: Hit) => `${fill(kalip.split(';')[0]!, { konu: konu(h) })}.`;

/** İngilizce başlıkta açının kısa biçimi (sözlük §1.14): "Transiting Mars square natal Venus". */
const ASPECT_SHORT_EN: Readonly<Record<string, string>> = { conjunction: 'conjunct', opposition: 'opposite', square: 'square', trine: 'trine', sextile: 'sextile' };
export const ayrintiSatiri = (lib: AstroLibrary, h: Hit) => ({
  tarih: h.tarih,
  baslik: isEn()
    ? `Transiting ${PLANET_L[h.transiting]} ${ASPECT_SHORT_EN[h.type] ?? h.type} natal ${h.natal === 'ascendant' ? 'Ascendant' : h.natal === 'midheaven' ? 'Midheaven' : PLANET_L[h.natal]}`
    : `Transit ${PLANET[h.transiting]} ile natal ${h.natal === 'ascendant' ? 'Yükselen' : h.natal === 'midheaven' ? 'Tepe Noktası' : PLANET[h.natal]} · ${ASPECT[h.type]!.ad}`,
  metin: transitShort(lib, h),
});

export function periodReading(lib: AstroLibrary, natal: NatalChart, tur: PeriodKind, date: string, timeZone: string): PeriodReading {
  const { start, end } = periodRange(tur, date);
  const at = (d: string, days = 0) => new Date(gunEkle(d, days).toZonedDateTime(timeZone).epochMilliseconds);
  const local = (iso: string) => Temporal.Instant.from(iso).toZonedDateTimeISO(timeZone).toPlainDate().toString();
  const ay = tur === 'ay' ? 1 : 0;
  // Ayda ilk ve son hafta tam alınır: ay ekranındaki hafta, hafta ekranındakiyle aynı etkilerden yazılır
  const genisStart = ay ? weekOf(start).start : start, genisEnd = ay ? weekOf(end).end : end;
  // Saat bilinmiyorsa doğum Ay'ına yapılan açıların günü kesin değildir: alınmaz
  const genis = etkiler(natal, genisStart, genisEnd, timeZone);
  const hits = genis.filter((h) => h.tarih >= start && h.tarih <= end);

  const used = new Set<string>();
  /** Konunun kullanılmamış önerisi; üçü de kullanıldıysa null. */
  const etken = (h: Hit): string | null => {
    const v = C.oneri[h.natal]![aspectValence(h.type)];
    const i = (hash(`${h.transiting}|${h.natal}`) + ay) % 3;
    const e = [v[i]!, v[(i + 1) % 3]!, v[(i + 2) % 3]!].find((x) => !used.has(x)) ?? null;
    if (e) used.add(e);
    return e;
  };

  const haftaSecim = ay ? haftaSec(genis, genisStart, genisEnd) : [];

  // --- Kısa sonuç: dönemin iki yarısından birer öne çıkan etki; ayda haftalarda yazılan etkilerden ---
  const { len, mid } = donemOrta(start, end);
  const halves = [byScore(hits.filter((h) => h.tarih < mid)), byScore(hits.filter((h) => h.tarih >= mid))] as const;
  const [first, second] = ay ? aySonuc(haftaSecim, start, end) : yarilar(hits, mid);
  const cumle = (zaman: string, h: Hit, i: number) => {
    const e = etken(h);
    return e ? fill(C.sonuc[aspectValence(h.type)][(hash(start) + i) % 2]!, { zaman, konu: konu(h), etken: e }) : null;
  };
  const parts = ikiYari(ay ? 'Ay' : 'Hafta', [first, second], cumle);
  const lead = first && second ? byScore([first, second])[0]! : first ?? second;
  const sade: Sade = parts.length && lead
    ? { sonuc: parts.join(' '), ornek: C.ornek[lead.natal]![ay]! }
    : { sonuc: C.sakin[tur], ornek: C.sakin.ornek[ay]! };

  // --- Dönem boyunca süren yavaş etki ---
  // Önce kısa sonuçta anılmayan bir konu; yoksa en güçlüsü
  const yavaslar = byScore(transitsAt(natal, at(start, Math.floor(len / 2))).filter((t) => SLOW.has(t.transiting) && !t.yaklasik).map((t) => ({ transiting: t.transiting, natal: t.natal, type: t.type, tarih: start })));
  const back = yavaslar.find((h) => h.natal !== first?.natal && h.natal !== second?.natal) ?? yavaslar[0];
  const backE = back ? etken(back) : null;
  const suren = back && backE ? fill(C.suren, { konu: konu(back), etken: backE }) : null;

  // --- Hafta: üç alan; en belirgin etki + varsa ters nitelikte ikinci etki ---
  const alan = (m: SadeMenu): string => {
    const f = C.menu[m];
    const xs = byScore(hits.filter((h) => f[h.transiting] && (MENU_OF[m].natal.has(h.natal) || MENU_OF[m].transiting.has(h.transiting))));
    const a = xs[0];
    if (!a) return C.sakin.menu;
    const ca = aspectValence(a.type), b = xs.find((h) => h.transiting !== a.transiting && aspectValence(h.type) !== ca) ?? xs.find((h) => h.transiting !== a.transiting);
    const text = (h: Hit) => f[h.transiting]![aspectValence(h.type)];
    const gecis = b && aspectValence(b.type) === 'zorlayici' && ca !== 'zorlayici' ? L('Yine de ', 'Still, ') : b && ca === 'zorlayici' && aspectValence(b.type) !== 'zorlayici' ? L('Öte yandan ', 'On the other hand, ') : '';
    return `${cap(text(a))}.${b ? ` ${gecis ? gecis + text(b) : cap(text(b))}.` : ''}`;
  };

  // --- Ay: takvim haftaları ---
  const gunCumle = (h: Hit) => C.gun[h.natal]![aspectValence(h.type)];
  const haftaKalibi = (i: number, h: Hit) => satirKalibi(C.hafta, h, haftaSecim.slice(0, i).map((x) => x.h).filter((x): x is Hit => !!x));
  const haftalar = ay ? haftaSecim.map(({ s, e, h }, i) => {
    const t = h ? etken(h) : null;
    // Önerisi tükenen konuda önerisiz satır: etki varken "sakin", haftada "bir gün" denmez
    const metin = !h ? C.sakin.haftaKisa : t ? fill(haftaKalibi(i, h), { konu: konu(h), etken: t }) : onerisiz(haftaKalibi(i, h), h);
    return { baslangic: s, bitis: e, metin };
  }) : null;
  /** Aynı hafta (hafta ekranında aynı yarı) için yazılan konunun tersi, gün olarak yazılmaz. */
  const celisir = (h: Hit) => {
    const yazilan = ay ? haftaSecim.find((x) => h.tarih >= x.s && h.tarih <= x.e)?.h : h.tarih < mid ? first : second;
    return !!yazilan && yazilan.natal === h.natal && aspectValence(yazilan.type) !== aspectValence(h.type);
  };

  // --- Öne çıkan günler: haftada en çok 3, ayda her yarıdan en çok 2 (her gün ve her konu bir kez); ayda Yeni Ay ve Dolunay eklenir ---
  const gunler: Array<{ tarih: string; metin: string }> = [];
  const natals = new Set<string>();
  for (const [xs, n] of (ay ? [[halves[0], 2], [halves[1], 2]] : [[byScore(hits), 3]]) as ReadonlyArray<readonly [readonly Hit[], number]>) for (let k = 0, i = 0; i < xs.length && k < n; i++) {
    const h = xs[i]!;
    if (celisir(h) || natals.has(h.natal) || gunler.some((g) => g.tarih === h.tarih)) continue;
    natals.add(h.natal); k++;
    gunler.push({ tarih: h.tarih, metin: gunCumle(h) });
  }
  if (ay) {
    const d = Temporal.PlainDate.from(start), gorulen = { new: 0, full: 0 };
    for (const day of moonCalendar(d.year, d.month, timeZone).days) for (const e of day.events) {
      if (e.kind === 'phase' && (e.phase === 'new' || e.phase === 'full')) gunler.push({ tarih: local(e.at), metin: C.lunasyon[e.phase][gorulen[e.phase]++]! });
    }
  }
  gunler.sort((a, b) => a.tarih.localeCompare(b.tarih));

  const ayrinti = hits.map((h) => ayrintiSatiri(lib, h));
  return {
    surum: PERIOD_READING_VERSION, tur, baslangic: start, bitis: end, saatBiliniyor: natal.timeKnown, sade,
    alanlar: ay ? null : { ask: alan('ask'), kariyerPara: alan('kariyerPara'), duygusal: alan('duygusal') },
    haftalar, gunler, suren, ayrinti,
  };
}
