import type { ChartAt, NatalChart } from '../../astrology/natal.ts';
import type { NatalSolarAspect } from '../../astrology/returns.ts';
import type { solarReturnDetails } from '../../astrology/solar-return-details.ts';
import type { solarReturnTimeline } from '../../astrology/solar-return-timeline.ts';
import { EN_SIGN, fillEn, houseEn, housesEn, listEn, withThe } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';

/**
 * Solar Return yorum motoru (Aşama 6, talimat §7, 24.11.2026). Kurallar:
 * - Öncelik (mutlak değil): 1 Solar ASC, 2 ASC yöneticisi, 3 Güneş ve açıları, 4 Ay ve açıları, 5 MC ve yöneticisi,
 *   6 köşe evlerdeki gezegenler, 7 solar gezegenlerin natal evleri, 8 Natal–Solar açılar, 9 stelyum/yoğunluk, 10 natal tekrar.
 * - Yöntem: önce göstergeler tek tek yorumlanır, sonra ev temaları puanlanarak ortak temalar bulunur, sonra bütünlüklü
 *   değerlendirme yazılır (rastgele birleştirme yok).
 * - Tekrar engelleme (§7.2): her yorum kaydı gösterge, bağlam, natal ilişki, yıllık tema, kapsam ve yöntemi taşır; bir
 *   göstergenin metni tek bir yerde; genel bakış yalnızca başlık ve ilk cümleyle anar.
 * - Solar Güneş–natal Güneş kavuşumu tanım gereğidir; gösterge sayılmaz.
 */
export const SR_READING_VERSION = 'sr-yorum-1';

export type SrMenuKey = 'gostergeler' | 'karsilastirma' | 'acilar';
export type SrIndicator = {
  readonly id: string;
  readonly oncelik: number;
  readonly menu: SrMenuKey;
  readonly baslik: string;
  readonly gosterge: string;
  readonly baglam: string;
  readonly natalIliski: string | null;
  /** Yıllık tema: ilgili SR evleri (yaşam alanı). */
  readonly tema: readonly number[];
  readonly kapsam: 'yillik';
  readonly yontem: string;
  readonly metin: string;
};
export type SrArea = {
  readonly id: string; readonly ad: string; readonly evler: readonly number[];
  readonly yogunluk: 'yuksek' | 'orta' | 'dusuk'; readonly puan: number;
  readonly bolumler: ReadonlyArray<{ readonly ev?: number; readonly metin: string }>;
};
export type SrReading = {
  readonly surum: { readonly motor: string; readonly icerik: string };
  /** Aşama 7: yedi yaşam alanı (talimat §6.4). Aynı ev iki alanda geçerse yönetici ayrıntısı yalnız ilkinde. */
  readonly alanlar: readonly SrArea[];
  /** Aşama 8: dönem temaları (dönemlendirme göstergesi; zaman çizelgesi verisinden). */
  readonly donemTemalari: ReadonlyArray<{ readonly no: number; readonly tema: string }>;
  readonly gostergeler: readonly SrIndicator[];
  readonly temalar: ReadonlyArray<{ readonly ev: number; readonly alan: string; readonly puan: number }>;
  readonly anaTema: string;
  readonly belirgin: readonly string[];
  readonly kapanis: string;
};

type Details = ReturnType<typeof solarReturnDetails>;
const SIGN_TR = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
const PERSONAL = new Set(['sun', 'moon', 'mercury', 'venus', 'mars']);
const OUTER = new Set(['uranus', 'neptune', 'pluto']);
const WEIGHT: Record<number, number> = { 1: 5, 2: 4, 3: 4, 4: 3.5, 5: 3, 6: 2.5, 7: 1.5, 8: 2, 9: 2, 10: 1.5 };
const fmtOrb = (d: number) => { let g = Math.floor(d); let m = Math.round((d - g) * 60); if (m === 60) { g += 1; m = 0; } return `${g}°${String(m).padStart(2, '0')}′`; };

export function interpretSolarReturnYear(lib: AstroLibrary, year: number, natal: NatalChart, sr: ChartAt, d: Details, cross: readonly NatalSolarAspect[], timeline: ReturnType<typeof solarReturnTimeline> | null = null): SrReading | null {
  if (!sr.angles || !d.yoneticiler) return null; // konum ya da saat yok: göstergeler kurulamaz
  const T = lib.solarReturnText;
  const R = lib.solarReturn;
  const N = T.nokta as Record<string, { ad: string; anlam: string }>;
  const EV = T.ev as Record<string, string>;
  const fill = (tpl: string, v: Record<string, string>) => {
    const get = (k: string) => {
      if (v[k] === undefined) throw new Error(`SR kalıbında eksik değişken: ${k}`);
      return v[k]!;
    };
    return isEn() ? fillEn(tpl, get) : tpl.replace(/\{(\w+)\}/g, (_, k: string) => get(k));
  };
  const en = isEn();
  const names = (xs: readonly string[]) => (en ? listEn(xs) : xs.join(', '));
  const inNatal = (h: number) => L(`doğum haritanızın ${h}. evinde`, `in the ${houseEn(h)} of your birth chart`);
  const inSign = (s: string) => L(`${SIGN_TR[s]} burcu`, `in ${SIGN_TR[s]}`);
  const srHouse = (h: number | null) => (h || !en ? L(`SR ${h}. ev`, `solar return ${houseEn(h ?? 0)}`) : 'solar return chart');
  const body = (k: string) => sr.bodies.find((b) => b.key === k)!;
  // Çapraz açının natal ucu: eksenler natal adlarıyla ve natal anlamıyla ("Solar Yükselen" değil)
  const NATAL_AXIS: Record<string, { ad: string; anlam: string }> = { ascendant: { ad: L('Yükselen', 'Ascendant'), anlam: L('kişisel duruş ve dışa yansıyan tavır', 'personal presence and outward manner') }, midheaven: { ad: 'MC', anlam: L('yaşam yönü ve hedefler', 'life direction and goals') } };
  const natalName = (k: string) => NATAL_AXIS[k] ?? N[k]!;
  const natalEv = (k: string) => d.natalEvler?.find((x) => x.key === k)?.natalEv ?? null;
  const aspectsOf = (k: string) => sr.aspects
    .filter((a) => (a.a === k || a.b === k) && !(OUTER.has(a.a) && OUTER.has(a.b)))
    .slice().sort((p, q) => p.orb - q.orb).slice(0, 3)
    .map((a) => {
      const other = a.a === k ? a.b : a.a, ad = N[other]?.ad ?? other, aci = (T.aci as Record<string, string>)[a.type] ?? a.type;
      return L(`${ad} ile ${aci} (${fmtOrb(a.orb)})`, `${aci} with ${withThe(ad)} (${fmtOrb(a.orb)})`);
    });
  const out: SrIndicator[] = [];
  const add = (x: Omit<SrIndicator, 'kapsam' | 'yontem'>) => out.push({ ...x, kapsam: 'yillik', yontem: `Solar Return ${year}` });

  // 1 · Solar Yükselen
  const asc = sr.angles.ascendant;
  const natalAscSame = natal.angles?.ascendant.sign === asc.sign;
  add({ id: 'asc', oncelik: 1, menu: 'gostergeler', baslik: L(`Solar Yükselen ${SIGN_TR[asc.sign]}`, `Solar return Ascendant in ${SIGN_TR[asc.sign]}`), gosterge: 'ascendant', baglam: inSign(asc.sign), natalIliski: natalEv('ascendant') ? inNatal(natalEv('ascendant')!) : null, tema: [1], metin: (R.yukselen as Record<string, string>)[asc.sign]! });

  // 2 · Yükselen yöneticisi
  const yr = d.yoneticiler.yukselen;
  add({
    id: 'asc-yonetici', oncelik: 2, menu: 'gostergeler', baslik: L(`Yükselen yöneticisi ${N[yr.gezegen]?.ad} ${yr.ev}. evde`, `Ascendant ruler ${N[yr.gezegen]?.ad} in the ${houseEn(yr.ev ?? 0)}`), gosterge: yr.gezegen,
    baglam: `${inSign(yr.burc)}, ${srHouse(yr.ev)}`, natalIliski: yr.natalEv ? inNatal(yr.natalEv) : null, tema: yr.ev ? [yr.ev] : [],
    metin: fill(T.yonetici, { gezegen: N[yr.gezegen]!.ad, burc: SIGN_TR[yr.burc]!, ev: String(yr.ev), anlam: N[yr.gezegen]!.anlam, alan: EV[String(yr.ev)]! }),
  });

  // 3 · Güneş ve açıları
  const sun = body('sun');
  const sunAsp = aspectsOf('sun');
  add({ id: 'gunes', oncelik: 3, menu: 'gostergeler', baslik: L(`Solar Güneş ${sun.house}. evde`, `Solar return Sun in the ${houseEn(sun.house ?? 0)}`), gosterge: 'sun', baglam: `${inSign(sun.sign)}, ${srHouse(sun.house)}`, natalIliski: natalEv('sun') ? `${inNatal(natalEv('sun')!)} ${L('(natal Güneş\'in evi)', '(the house of your natal Sun)')}` : null, tema: sun.house ? [sun.house] : [],
    metin: `${(R.gunesEv as Record<string, string>)[String(sun.house)]}${sunAsp.length ? L(` Güneş'in yıl içindeki belirgin açıları: ${sunAsp.join(', ')}.`, ` Notable aspects of the Sun this year: ${sunAsp.join(', ')}.`) : ''}` });

  // 4 · Ay ve açıları
  const moon = body('moon');
  const moonAsp = aspectsOf('moon');
  add({ id: 'ay', oncelik: 4, menu: 'gostergeler', baslik: L(`Solar Ay ${SIGN_TR[moon.sign]} burcunda, ${moon.house}. evde`, `Solar return Moon in ${SIGN_TR[moon.sign]}, in the ${houseEn(moon.house ?? 0)}`), gosterge: 'moon', baglam: `${inSign(moon.sign)}, ${srHouse(moon.house)}`, natalIliski: natalEv('moon') ? inNatal(natalEv('moon')!) : null, tema: moon.house ? [moon.house] : [],
    metin: `${(R.ayEv as Record<string, string>)[String(moon.house)]} ${(T['ay-burc'] as Record<string, string>)[moon.sign]}${moonAsp.length ? L(` Ay'ın belirgin açıları: ${moonAsp.join(', ')}.`, ` Notable aspects of the Moon: ${moonAsp.join(', ')}.`) : ''}` });

  // 5 · MC ve yöneticisi
  const mc = sr.angles.midheaven;
  const mr = d.yoneticiler.mc;
  add({ id: 'mc', oncelik: 5, menu: 'gostergeler', baslik: L(`Solar MC ${SIGN_TR[mc.sign]}`, `Solar return MC in ${SIGN_TR[mc.sign]}`), gosterge: 'midheaven', baglam: inSign(mc.sign), natalIliski: natalEv('midheaven') ? inNatal(natalEv('midheaven')!) : null, tema: [d.natalEvler?.find((x) => x.key === 'midheaven')?.srEv ?? 10],
    metin: `${(T['mc-burc'] as Record<string, string>)[mc.sign]} ${fill(T['mc-yonetici'], { gezegen: N[mr.gezegen]!.ad, burc: SIGN_TR[mr.burc]!, ev: String(mr.ev), alan: EV[String(mr.ev)]! })}` });

  // 6 · Köşe evlerdeki gezegenler (Güneş ve Ay yukarıda)
  for (const k of d.kosEvler ?? []) {
    for (const g of k.gezegenler.filter((x) => x !== 'sun' && x !== 'moon')) {
      add({ id: `kose-${g}`, oncelik: 6, menu: 'gostergeler', baslik: L(`${N[g]?.ad} ${k.ev}. evde (köşe ev)`, `${N[g]?.ad} in the ${houseEn(k.ev)} (angular house)`), gosterge: g, baglam: srHouse(k.ev), natalIliski: natalEv(g) ? inNatal(natalEv(g)!) : null, tema: [k.ev],
        metin: fill(T.kose, { gezegen: N[g]!.ad, ev: String(k.ev), anlam: N[g]!.anlam, alan: EV[String(k.ev)]! }) });
    }
  }

  // 10 · Natal tekrarlar (çapraz listeden önce: eksen kavuşumları orada tekrar edilmez)
  const usedCross = new Set<string>();
  if (natalAscSame) add({ id: 'tekrar-asc', oncelik: 10, menu: 'karsilastirma', baslik: L('Solar Yükselen = doğum Yükseleni', 'Solar return Ascendant = natal Ascendant'), gosterge: 'ascendant', baglam: inSign(asc.sign), natalIliski: L('aynı burç', 'same sign'), tema: [1], metin: T.tekrar.yukselen });
  const natalMoon = natal.bodies.find((b) => b.key === 'moon');
  if (natalMoon && natalMoon.sign === moon.sign) add({ id: 'tekrar-ay', oncelik: 10, menu: 'karsilastirma', baslik: L('Solar Ay doğum Ay\'ıyla aynı burçta', 'Solar return Moon in the same sign as the natal Moon'), gosterge: 'moon', baglam: inSign(moon.sign), natalIliski: L('aynı burç', 'same sign'), tema: moon.house ? [moon.house] : [], metin: T.tekrar.ay });
  for (const x of cross.filter((c) => c.type === 'conjunction' && (c.natal === 'ascendant' || c.natal === 'midheaven') && c.orb <= 2 && PERSONAL.has(c.solar))) {
    usedCross.add(`${x.solar}|${x.natal}|${x.type}`);
    const b = body(x.solar);
    add({ id: `tekrar-${x.solar}-${x.natal}`, oncelik: 10, menu: 'karsilastirma', baslik: L(`Solar ${N[x.solar]?.ad} doğum ${x.natal === 'ascendant' ? 'Yükseleni' : 'MC'}'si üzerinde`, `Solar return ${N[x.solar]?.ad} on the natal ${x.natal === 'ascendant' ? 'Ascendant' : 'MC'}`), gosterge: x.solar, baglam: `orb ${fmtOrb(x.orb)}`, natalIliski: L(`natal ${x.natal === 'ascendant' ? 'ASC' : 'MC'} kavuşumu`, `conjunct natal ${x.natal === 'ascendant' ? 'Ascendant' : 'MC'}`), tema: b.house ? [b.house] : [],
      metin: fill(T.tekrar.eksen, { gezegen: N[x.solar]!.ad, eksen: x.natal === 'ascendant' ? L('Yükselen', 'Ascendant') : 'MC', anlam: N[x.solar]!.anlam }) });
  }

  // 7 · Solar gezegenlerin natal evleri (Güneş hariç: natal Güneş'in evi, tanım gereği)
  if (d.natalEvler) {
    for (const g of ['moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']) {
      const ne = natalEv(g);
      if (!ne) continue;
      add({ id: `natal-ev-${g}`, oncelik: 7, menu: 'karsilastirma', baslik: L(`Solar ${N[g]?.ad} natal ${ne}. evde`, `Solar return ${N[g]?.ad} in the natal ${houseEn(ne)}`), gosterge: g, baglam: srHouse(body(g).house), natalIliski: L(`doğum haritanızın ${ne}. evi`, `${houseEn(ne)} of your birth chart`), tema: [],
        metin: fill(T['natal-ev'], { gezegen: N[g]!.ad, natalEv: String(ne), anlam: N[g]!.anlam, natalAlan: EV[String(ne)]! }) });
    }
  }

  // 8 · Natal–Solar çapraz açılar: kişisel noktalar, dar orb (≤ 2°); tanım gereği Güneş–Güneş ve kuşaksal çiftler hariç
  const crossTop = cross
    .filter((x) => !(x.solar === 'sun' && x.natal === 'sun'))
    .filter((x) => !(OUTER.has(x.solar) && OUTER.has(x.natal)))
    .filter((x) => x.orb <= 2 && (PERSONAL.has(x.solar) || PERSONAL.has(x.natal) || ['ascendant', 'midheaven'].includes(x.natal) || ['ascendant', 'midheaven'].includes(x.solar)))
    .filter((x) => !usedCross.has(`${x.solar}|${x.natal}|${x.type}`))
    .slice(0, 6);
  for (const x of crossTop) {
    const cls = aspectValence(x.type);
    const key = cls === 'kavusum' ? 'kavusum' : cls === 'uyumlu' ? 'uyumlu' : 'zorlayici';
    const sb = sr.bodies.find((b) => b.key === x.solar);
    add({ id: `capraz-${x.solar}-${x.natal}-${x.type}`, oncelik: 8, menu: 'karsilastirma', baslik: `${L('Solar', 'Solar return')} ${N[x.solar]?.ad} – natal ${natalName(x.natal).ad} · ${(T.aci as Record<string, string>)[x.type]} (orb ${fmtOrb(x.orb)})`, gosterge: x.solar, baglam: `orb ${fmtOrb(x.orb)}, ${L('izin', 'allowed')} ${x.maxOrb}°`, natalIliski: `natal ${natalName(x.natal).ad}`, tema: sb?.house ? [sb.house] : [],
      metin: fill((T.capraz as Record<string, string>)[key]!, { gezegen: N[x.solar]!.ad, hedef: natalName(x.natal).ad, aci: (T.aci as Record<string, string>)[x.type]!, anlam: N[x.solar]!.anlam, hedefAnlam: natalName(x.natal).anlam }) });
  }

  // 9 · Stelyumlar
  for (const f of (d.oruntuler ?? []).filter((x) => x.tur === 'stelyum-ev' || x.tur === 'stelyum-burc')) {
    // Burç stelyumunun gezegenleri birden çok eve dağılabilir: tema bütün evleri kapsar, metin evleri birlikte anar
    const evler = f.tur === 'stelyum-ev' ? [f.ev!] : [...new Set(f.gezegenler.map((g) => body(g).house).filter((h): h is number => !!h))].sort((p, q) => p - q);
    const alan = evler.length === 1 ? EV[String(evler[0])]! : evler.length ? evler.map((h) => L(`${h}. ev (${EV[String(h)]})`, `the ${houseEn(h)} (${EV[String(h)]})`)).join(L(' ve ', ' and ')) : L(`${SIGN_TR[f.burc!]} burcunun temaları`, `the themes of ${SIGN_TR[f.burc!]}`);
    add({ id: `${f.tur}-${f.ev ?? f.burc}`, oncelik: 9, menu: 'acilar', baslik: f.tur === 'stelyum-ev' ? L(`${f.ev}. evde stelyum`, `Stellium in the ${houseEn(f.ev!)}`) : L(`${SIGN_TR[f.burc!]} burcunda stelyum`, `Stellium in ${SIGN_TR[f.burc!]}`), gosterge: f.gezegenler.join(','), baglam: f.tur === 'stelyum-ev' ? srHouse(f.ev!) : inSign(f.burc!), natalIliski: null, tema: evler,
      metin: fill(T.stelyum, { liste: names(f.gezegenler.map((g) => N[g]?.ad ?? g)), yer: f.tur === 'stelyum-ev' ? L(`${f.ev}. evde`, `in the ${houseEn(f.ev!)}`) : L(`burçta (${SIGN_TR[f.burc!]})`, `in the same sign (${SIGN_TR[f.burc!]})`), alan }) });
  }

  // Ortak temalar: göstergelerin ev temaları önceliğe göre ağırlıklı puanlanır
  const score = new Map<number, number>();
  for (const x of out) for (const ev of x.tema) score.set(ev, (score.get(ev) ?? 0) + (WEIGHT[x.oncelik] ?? 1));
  const temalar = [...score.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0]).map(([ev, puan]) => ({ ev, alan: EV[String(ev)]!, puan: Math.round(puan * 10) / 10 }));
  const S = T.sentez;
  const top = temalar.slice(0, 3);
  let anaTema = fill(S.giris, { liste: top.map((t) => L(`${t.ev}. ev (${t.alan})`, `the ${houseEn(t.ev)} (${t.alan})`)).join('; ') });
  if (top[0] && (!top[1] || top[0].puan >= top[1].puan * 1.6)) anaTema += ` ${fill(S.tek, { alan: top[0].alan })}`;
  else if (top[1] && (!top[2] || top[1].puan >= top[2].puan * 1.4)) anaTema += ` ${fill(S.iki, { alan1: top[0]!.alan, alan2: top[1].alan })}`;
  else anaTema += ` ${S.dagitik}`;
  // Belirgin üç gösterge (denetçi notu 1): öncelik ağırlığı + güç. Güç: köşe evde (1, 4, 7, 10) olmak, dar orb (≤1°) çapraz açı
  // ya da Ay/Güneş açısı, stelyum, natal eksen tekrarı. Solar Yükselen ana ekranda ayrı kartta olduğu için üçlüye girmez.
  const strength = (x: SrIndicator) => (WEIGHT[x.oncelik] ?? 1)
    + (x.tema.some((e) => [1, 4, 7, 10].includes(e)) ? 1.5 : 0)
    + (/orb 0°/.test(x.baslik) || /\(0°\d\d′\)/.test(x.metin) ? 1 : 0)
    + (x.id.startsWith('stelyum') ? 1 : 0)
    + (x.id.startsWith('tekrar-') && x.id !== 'tekrar-asc' && x.id !== 'tekrar-ay' ? 1.5 : 0);
  const belirgin = out.filter((x) => x.id !== 'asc').map((x) => ({ id: x.id, g: strength(x), o: x.oncelik })).sort((p, q) => q.g - p.g || p.o - q.o).slice(0, 3).map((x) => x.id);
  // Aşama 7 · Yaşam alanları: ev başlangıcı ve yöneticisi, evdeki gezegenler, yöneticinin en dar açısı, natal bağlantı, yoğunluk
  const AK = T['alan-kalip'];
  const covered = new Map<number, string>();
  const coveredRuler = new Map<string, string>();
  /** Yöneticinin bulunduğu ev cümlesi bir kez (denetçi bulgusu, Aşama 7 B1). */
  const mentionedRulerHouse = new Set<number>();
  const alanlar: SrArea[] = [];
  for (const [id, area] of Object.entries(T.alanlar)) {
    const evNums = Object.keys(area.evler).map(Number);
    const bolumler: Array<{ ev?: number; metin: string }> = [{ metin: area.giris }];
    let puan = 0;
    for (const evNo of evNums) {
      const h = d.evler?.find((x) => x.ev === evNo);
      if (!h) continue;
      const yon = (area.evler as Record<string, string>)[String(evNo)]!;
      const r = h.yonetici;
      const parts = [fill(AK.ev, { ev: String(evNo), yon, burc: SIGN_TR[h.burc]!, gezegen: N[r.gezegen]!.ad, yevi: String(r.ev) })];
      if (r.ev && !mentionedRulerHouse.has(r.ev)) { mentionedRulerHouse.add(r.ev); parts.push(fill(AK['ev-yonetici'], { gezegen: N[r.gezegen]!.ad, yalan: EV[String(r.ev)]! })); }
      parts.push(h.gezegenler.length
        ? fill(AK.gezegen, { liste: names(h.gezegenler.map((g) => N[g]?.ad ?? g)), yon, anlamlar: h.gezegenler.map((g) => N[g]?.anlam ?? g).join('; ') })
        : fill(AK.bos, { ev: String(evNo), yon, gezegen: N[r.gezegen]!.ad }));
      if (covered.has(evNo)) parts.push(fill(AK.onceki, { ev: String(evNo), alan: covered.get(evNo)! }));
      else if (coveredRuler.has(r.gezegen)) {
        // Aynı gezegen birden çok evi yönetiyorsa (ör. Merkür 3. ve 6. ev) açısı ve natal bağlantısı yalnız ilk yerde
        covered.set(evNo, area.ad);
        parts.push(fill(AK['onceki-yonetici'], { ev: String(evNo), gezegen: N[r.gezegen]!.ad, alan: coveredRuler.get(r.gezegen)! }));
      } else {
        covered.set(evNo, area.ad);
        coveredRuler.set(r.gezegen, area.ad);
        const asp = sr.aspects.filter((a) => (a.a === r.gezegen || a.b === r.gezegen) && !(OUTER.has(a.a) && OUTER.has(a.b))).slice().sort((p, q) => p.orb - q.orb)[0];
        if (asp) {
          const other = asp.a === r.gezegen ? asp.b : asp.a;
          const cls = aspectValence(asp.type);
          parts.push(fill(AK.aci, { gezegen: N[r.gezegen]!.ad, hedef: N[other]?.ad ?? other, aci: (T.aci as Record<string, string>)[asp.type]!, orb: fmtOrb(asp.orb), nitelik: (AK.nitelik as Record<string, string>)[cls]! }));
        }
        if (r.natalEv) parts.push(fill(AK.natal, { gezegen: N[r.gezegen]!.ad, natalEv: String(r.natalEv), natalAlan: EV[String(r.natalEv)]! }));
      }
      bolumler.push({ ev: evNo, metin: parts.join(' ') });
      puan += (score.get(evNo) ?? 0) + h.gezegenler.length * 1.5;
    }
    const yogunluk = puan >= 8 ? 'yuksek' : puan >= 3 ? 'orta' : 'dusuk';
    // Yoğunluk cümlesi alan adı ve gerekçeyle kişisel (aynı cümle iki alanda tekrar etmez)
    const planetsIn = evNums.flatMap((e) => d.evler?.find((x) => x.ev === e)?.gezegenler ?? []);
    const neden = planetsIn.length ? `${names(planetsIn.map((g) => N[g]?.ad ?? g))} ${evNums.length > 1 ? L('bu evlerde', 'in these houses') : L('bu evde', 'in this house')}` : L(`${evNums.map((e) => `${e}.`).join(' ve ')} evde gezegen yok`, `no planets in the ${housesEn(evNums)}`);
    bolumler.push({ metin: fill((AK.yogunluk as Record<string, string>)[yogunluk]!, { alan: area.ad, neden }) });
    alanlar.push({ id, ad: area.ad, evler: evNums, yogunluk, puan: Math.round(puan * 10) / 10, bolumler });
  }
  // Aşama 8 · dönem temaları: dönemde SR transitlerinin en çok dokunduğu evler (en çok üç)
  const donemTemalari = (timeline?.donemler ?? []).map((p) => ({
    no: p.no,
    tema: p.evler.length ? fill(T.zaman.donem, { alanlar: isEn() ? listEn(p.evler.slice(0, 3).map((e) => `the ${houseEn(e)} (${EV[String(e)]})`)) : p.evler.slice(0, 3).map((e) => `${e}. ev (${EV[String(e)]})`).join(', ') }) : T.zaman.sakin,
  }));
  return { surum: { motor: SR_READING_VERSION, icerik: lib.version }, alanlar, donemTemalari, gostergeler: out, temalar, anaTema, belirgin, kapanis: S.kapanis };
}
