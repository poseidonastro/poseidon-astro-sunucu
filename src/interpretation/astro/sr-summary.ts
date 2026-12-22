import type { solarReturnDetails } from '../../astrology/solar-return-details.ts';
import type { solarReturnTimeline } from '../../astrology/solar-return-timeline.ts';
import { EN_ASPECT, EN_POINT, EN_SIGN, houseEn, housesEn, pickKeys } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { fitSummary, listTr, paragraphs, sayiYazi, summaryWriter, type GenelOzet } from './genel-ozet.ts';
import type { SrReading } from './solar-return-reading.ts';

/**
 * Solar Return Genel Özetleri (talimat: Tüm modüllerde Genel Özet standardı). Her menü kendi sayfasında gösterilen veriden:
 * Yıllık Genel Bakış (ana ekran ve menü), Temel Göstergeler, Yaşam Alanları, Natal–Solar Karşılaştırma, Açılar ve Örüntüler
 * (yalnız stelyum yorumu varsa), Zaman Çizelgesi. Ücretsizde yalnız kısa yıllık yorumdan (Yükselen, Güneş ve Ay evleri).
 * Kurallar (denetçi notları): ana temayı yeniden anlatmaz, onu göstergelerle bağlar; rakam ve yıl yok (sayılar ve sıra yazıyla,
 * ev numarası serbest); aynı kalıp çerçevesi iki sayfada kullanılmaz (okuma genelinde kalıp kaydı).
 */
type Details = ReturnType<typeof solarReturnDetails>;
type Timeline = ReturnType<typeof solarReturnTimeline>;
type Chart = { readonly bodies: ReadonlyArray<{ readonly key: string; readonly sign: string; readonly house: number | null }>; readonly angles: { readonly ascendant: { readonly sign: string } } | null; readonly aspects?: ReadonlyArray<{ readonly a: string; readonly b: string; readonly type: string; readonly orb: number }> };
type Cross = ReadonlyArray<{ readonly solar: string; readonly natal: string; readonly type: string; readonly orb: number }>;

export type SrSummaries = {
  readonly genelBakis: GenelOzet | null;
  readonly gostergeler?: GenelOzet | null;
  readonly alanlar?: GenelOzet | null;
  readonly karsilastirma?: GenelOzet | null;
  readonly acilar?: GenelOzet | null;
  readonly zaman?: GenelOzet | null;
};

const NAME = localized<Record<string, string>>({
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'MC', northNode: 'Kuzey Ay Düğümü', chiron: 'Chiron',
}, pickKeys(EN_POINT, ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'ascendant', 'midheaven', 'northNode', 'chiron']));
const SIGN_TR = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
const ASPECT_TR = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıt açı', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' }, EN_ASPECT);
const SIRA = localized<string[]>(['birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci', 'altıncı', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu', 'on birinci', 'on ikinci', 'on üçüncü', 'on dördüncü'],
  ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth']);
const FORMATION_TR = localized<Record<string, string>>({ 'buyuk-ucgen': 'büyük üçgen', 't-kare': 'T-kare', 'buyuk-hac': 'büyük haç', yod: 'yod', ucurtma: 'uçurtma', 'mistik-dikdortgen': 'mistik dikdörtgen', 'kucuk-ucgen': 'küçük üçgen' },
  { 'buyuk-ucgen': 'grand trine', 't-kare': 'T-square', 'buyuk-hac': 'grand cross', yod: 'yod', ucurtma: 'kite', 'mistik-dikdortgen': 'mystic rectangle', 'kucuk-ucgen': 'minor grand trine' });
const PLANETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
const OUTER = new Set(['uranus', 'neptune', 'pluto']);

export function srSummaries(lib: AstroLibrary, o: {
  readonly year: number; readonly chart: Chart; readonly premium: boolean;
  readonly okuma?: SrReading | null; readonly ayrinti?: Details | null; readonly cross?: Cross | null; readonly zaman?: Timeline | null;
}): SrSummaries {
  const S = lib.genelOzet.sr as Record<string, readonly string[]>;
  const G = lib.genelOzet;
  // Kısa ev alanı ifadeleri (transit ve sinastri ile ortak sözlük): SR sayfalarındaki uzun ev cümleleriyle yakın kopya oluşmaz
  const EV = lib.synastry['ev-alani'] as Record<string, string>;
  const w = summaryWriter(['sr', String(o.year), o.chart.angles?.ascendant.sign ?? '-', ...o.chart.bodies.map((b) => `${b.key}${b.house ?? ''}`)]);
  // Okuma genelinde kalıp kaydı: bir varyant bir sayfada kullanıldıysa diğer sayfa başka varyant alır (denetçi S1)
  const used = new Map<string, Set<number>>();
  const say = (k: string, vars: Record<string, string> = {}) => {
    const v = S[k]!;
    const u = used.get(k) ?? new Set<number>();
    const start = v.indexOf(w.pick(v));
    let ix = start;
    for (let n = 0; n < v.length; n++) { const c = (start + n) % v.length; if (!u.has(c)) { ix = c; break; } }
    u.add(ix); used.set(k, u);
    return w.fill(v[ix]!, vars);
  };
  const done = (groups: Array<Array<string | null>>, optional: Array<string | null> = []): GenelOzet => ({ paragraflar: paragraphs(...fitSummary(groups, optional)) });
  const body = (k: string) => o.chart.bodies.find((b) => b.key === k);
  const sun = body('sun'), moon = body('moon');
  const asc = o.chart.angles?.ascendant.sign;
  const cerceve = () => (asc ? say('cerceve', { ascBurc: SIGN_TR[asc]!, ascTema: (G.burc as Record<string, string>)[asc]! }) : say('cerceve-yok'));
  const isiklar = () => (sun?.house && moon?.house
    ? sun.house === moon.house
      ? say('isiklar-ayni', { gev: String(sun.house), galan: EV[String(sun.house)]! })
      : say('isiklar', { gev: String(sun.house), galan: EV[String(sun.house)]!, aev: String(moon.house), aalan: EV[String(moon.house)]! })
    : null);
  const AB = { ascBurc: asc ? SIGN_TR[asc]! : 'Solar' };
  const ok = o.okuma ?? null;
  const d = o.ayrinti ?? null;
  const topEvNo = ok?.temalar[0]?.ev ?? sun?.house ?? null;
  const topAlan = topEvNo ? EV[String(topEvNo)]! : L('yılın ana', 'the year’s main subject');

  // ---- Ücretsiz: yalnız kısa yıllık yorumdaki göstergeler (Yükselen, Güneş ve Ay evleri)
  if (!o.premium || !ok || !d) {
    if (!asc && !sun?.house) return { genelBakis: null };
    return { genelBakis: done([[cerceve()], [isiklar(), say('kapanis-serbest')]]) };
  }

  // Bir alan ifadesi bir özette yalnız bir kez yazılır; sonraki anışlarda "aynı alan" kalıpları (tekrar yok)
  const tracker = () => {
    const seen = new Set<string>();
    return { has: (a: string) => seen.has(a), add: (a: string) => (seen.add(a), a) };
  };
  /** "A, B ile C": adlarında "ve" geçen başlıkları listelerken "ve" zinciri oluşmaz. */
  const listIle = (xs: readonly string[]) => (isEn() ? (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')}${xs.length > 2 ? ',' : ''} as well as ${xs[xs.length - 1]}`) : xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ile ${xs[xs.length - 1]}`);
  const pointsOf = (gosterge: string) => gosterge.split(',').map((k) => NAME[k] ?? null).filter((x): x is string => !!x);
  const th = (k: string) => (G.gezegen as Record<string, string>)[k] ?? (lib.solarReturnText.nokta as Record<string, { anlam: string }>)[k]?.anlam ?? NAME[k] ?? k;
  /** Natal uç eksen ise natal anlamı (yalnız İngilizce; Türkçesi yayındaki metinle aynı kalır, düzeltmesi onay bekliyor). */
  const thNatal = (k: string) => (k === 'ascendant' ? L('dışa yansıyan duruş ve tavır', 'personal presence and outward manner') : k === 'midheaven' ? L('yaşam yönü ve hedefler', 'life direction and goals') : th(k));
  /** Aynı gösterge iki tarafta olunca tema yinelenmesin (yalnız İngilizce; Türkçesi onay bekliyor). */
  const thPair = (solar: string, natal: string) => (solar === natal ? L('aynı tema', 'the same theme in your birth chart') : thNatal(natal));
  const personalAspect = (a: { a: string; b: string }) => PLANETS.has(a.a) && PLANETS.has(a.b) && !(OUTER.has(a.a) && OUTER.has(a.b));

  // ---- Yıllık Genel Bakış: çerçeve, yönetici, ışıklar; belirgin göstergeler (ana temayı tekrar etmeden bağlar), en dar açı
  const genelBakis = (() => {
    const t = tracker();
    const y = d.yoneticiler;
    const yEv = y?.yukselen.ev ?? null;
    const yonS = yEv ? say('yonetici', { gezegen: NAME[y!.yukselen.gezegen]!, ev: String(yEv), alan: t.add(EV[String(yEv)]!) }) : null;
    let isikS: string | null = null;
    // Yönetici Güneş ya da Ay ise "yöneticiyle aynı evde" demek anlamsızdır (K-TR-DUZ-1, kullanıcı onayı 22.12.2026)
    const isikYonetici = (y?.yukselen.gezegen === 'moon' || y?.yukselen.gezegen === 'sun');
    if (sun?.house && moon?.house && isikYonetici && sun.house !== moon.house) {
      const oteki = y!.yukselen.gezegen === 'moon' ? sun : moon;
      isikS = w.fill(oteki === sun ? L('Güneş {alan} konularını anlatan {ev}. evde yer alıyor ve yılın ana odağını belirliyor.', 'The Sun is in the {ev} house, which describes {alan}, and sets the main focus of the year.') : L('Ay {alan} konularını anlatan {ev}. evde yer alıyor ve duygusal ritminizi neyin şekillendirebileceğini gösteriyor.', 'The Moon is in the {ev} house, which describes {alan}, and indicates what may shape your emotional rhythm.'), { ev: String(oteki.house), alan: t.add(EV[String(oteki.house)]!) });
    } else if (sun?.house && moon?.house) {
      if (yEv && sun.house === yEv && moon.house === yEv) isikS = say('isiklar-yonetici');
      else if (yEv && moon.house === yEv && sun.house !== yEv) isikS = say('isiklar-yonetici-ay', { gev: String(sun.house), galan: t.add(EV[String(sun.house)]!) });
      else if (yEv && sun.house === yEv) isikS = say('isiklar-yonetici-ayrik', { aev: String(moon.house), aalan: t.add(EV[String(moon.house)]!) });
      else isikS = sun.house === moon.house
        ? say('isiklar-ayni', { gev: String(sun.house), galan: t.add(EV[String(sun.house)]!) })
        : say('isiklar', { gev: String(sun.house), galan: t.add(EV[String(sun.house)]!), aev: String(moon.house), aalan: t.add(EV[String(moon.house)]!) });
    }
    const belirgin = ok.belirgin.map((id) => ok.gostergeler.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => !!x);
    const belirginAd = [...new Set(belirgin.flatMap((x) => pointsOf(x.gosterge)))].slice(0, 3);
    // "Ana temayı destekliyor" yalnız göstergelerin tema evleri ana temanın eviyle kesişiyorsa (denetçi SR1); yoksa nötr kalıp
    const supports = topEvNo !== null && belirgin.some((x) => x.tema.includes(topEvNo));
    const belS = !belirginAd.length ? null
      : !supports ? say('belirgin-notr', { liste: listTr(belirginAd) })
        : t.has(topAlan) ? say('belirgin-ayni', { liste: listTr(belirginAd) }) : say('belirgin', { liste: listTr(belirginAd), alan: t.add(topAlan) });
    const tight = (o.chart.aspects ?? []).filter(personalAspect).slice().sort((p, q) => p.orb - q.orb)[0];
    const darS = tight ? say('dar', { a: NAME[tight.a]!, b: NAME[tight.b]!, aci: ASPECT_TR[tight.type] ?? tight.type }) : null;
    const kapS = t.has(topAlan) ? say('kapanis-ayni', AB) : say('kapanis', { alan: t.add(topAlan) });
    return done([[cerceve(), yonS, isikS], [belS, darS], [kapS]], [darS]);
  })();

  // ---- Temel Göstergeler: gösterge sayısı, en öncelikli gösterge ve alanı, ev tekrarları, köşe evler
  const gost = ok.gostergeler.filter((x) => x.menu === 'gostergeler');
  const gostergeler = (() => {
    if (!gost.length) return null;
    const t = tracker();
    const first = gost[0]!;
    const firstEv = first.tema[0];
    const cnt = new Map<number, number>();
    for (const x of gost) for (const e of x.tema) cnt.set(e, (cnt.get(e) ?? 0) + 1);
    const evs = [...cnt.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0]).map(([e]) => e);
    const giris = firstEv ? say('gost-giris', { sayi: sayiYazi(gost.length), nokta: isEn()
      ? (listTr(pointsOf(first.gosterge)) || 'Ascendant').replace(/^Ascendant$/, asc ? `Ascendant in ${SIGN_TR[asc]}` : 'Ascendant')
      : (listTr(pointsOf(first.gosterge)) || 'Yükselen').replace(/^Yükselen$/, asc ? `${SIGN_TR[asc]} Yükselen` : 'Yükselen'), ev: String(firstEv), alan: t.add(EV[String(firstEv)]!) }) : null;
    const others = evs.filter((e) => !t.has(EV[String(e)]!));
    const evS = others.length >= 2 ? say('gost-ev', { ev: String(others[0]), alan: t.add(EV[String(others[0])]!), ev2: String(others[1]), alan2: t.add(EV[String(others[1])]!) }) : null;
    const kose = (d.kosEvler ?? []).filter((k) => k.gezegenler.length);
    const koseS = d.kosEvler ? (kose.length
      ? say('gost-kose', { gezegenler: listTr([...new Set(kose.flatMap((k) => k.gezegenler.map((g) => NAME[g] ?? g)))]), evler: isEn() ? housesEn(kose.map((k) => k.ev)) : listTr(kose.map((k) => `${k.ev}. ev`)) })
      : say('gost-kose-bos')) : null;
    const mc = d.yoneticiler?.mc;
    const mcSign = (o.chart.angles as { midheaven?: { sign: string } } | null)?.midheaven?.sign;
    const mcS = mc?.ev && mcSign ? say('gost-mc', { burc: SIGN_TR[mcSign]!, gezegen: NAME[mc.gezegen]!, ev: String(mc.ev) }) : null;
    const dens = (d.evYogunlugu ?? []).filter((x) => x.sayi >= 2).map((x) => x.ev);
    const yogS = dens.length ? say('gost-yogunluk', { evler: isEn() ? housesEn(dens) : listTr(dens.map((e) => `${e}. ev`)) }) : null;
    return done([[giris, mcS], [evS, koseS, yogS], [say('kapanis-gostergeler', AB)]], [yogS]);
  })();

  // ---- Yaşam Alanları: belirgin, orta ve sakin alanlar; en yoğun iki alandaki gezegenler
  const alanlar = (() => {
    if (!ok.alanlar.length) return null;
    const hi = ok.alanlar.filter((a) => a.yogunluk === 'yuksek'), mid = ok.alanlar.filter((a) => a.yogunluk === 'orta'), lo = ok.alanlar.filter((a) => a.yogunluk === 'dusuk');
    const sorted = [...ok.alanlar].sort((p, q) => q.puan - p.puan);
    const planetsOf = (a: (typeof sorted)[number]) => [...new Set(a.evler.flatMap((e) => d.evler?.find((h) => h.ev === e)?.gezegenler ?? []))].map((g) => NAME[g] ?? g);
    const [a1, a2] = sorted;
    const p1 = a1 ? planetsOf(a1) : [], p2 = a2 ? planetsOf(a2) : [];
    return done([
      [hi.length ? say('alan-yuksek', { liste: listIle(hi.map((a) => a.ad)) }) : say('alan-yuksek-yok'), mid.length ? say('alan-orta', { liste: listIle(mid.map((a) => a.ad)) }) : null, lo.length ? say('alan-dusuk', { liste: listIle(lo.map((a) => a.ad)) + L(lo.length > 1 ? ' başlıkları' : ' başlığı', '') }) : null],
      [a1 && p1.length ? say('alan-gezegen', { alan: a1.ad, gezegenler: listTr(p1) }) : null, a2 && p2.length ? say('alan-ikinci', { alan: a2.ad, gezegenler: listTr(p2) }) : null, a1 ? (p1[0] ? say('alan-kapanis', { alan: a1.ad, gezegen: p1[0] }) : say('alan-kapanis-yalin', { alan: a1.ad })) : say('kapanis-ayni', AB)],
    ]);
  })();

  // ---- Natal–Solar Karşılaştırma: öne çıkan çapraz açılar, Solar Yükselen ve Güneş'in natal evleri, tekrar eden eksenler
  const kars = ok.gostergeler.filter((x) => x.menu === 'karsilastirma');
  const karsilastirma = (() => {
    const cross = (o.cross ?? []).filter((x) => !(x.solar === 'sun' && x.natal === 'sun')).slice().sort((p, q) => p.orb - q.orb);
    const [c0, c1] = cross;
    const ascNatal = d.natalEvler?.find((x) => x.key === 'ascendant')?.natalEv;
    const sunNatal = d.natalEvler?.find((x) => x.key === 'sun')?.natalEv;
    if (!kars.length && !c0 && !ascNatal) return null;
    const t = tracker();
    return done([
      [
        c0 && c0.solar === c0.natal ? w.fill(L('Karşılaştırmanın öne çıkan bağlantısı olan solar {a}–natal {a} {aci}, {temaA} temasını bu yıl kişisel düzeyde yeniden gündeme getiriyor.', 'The most prominent link in the comparison, the solar return {a}–natal {a} {aci}, brings the theme of {temaA} back into focus on a personal level this year.'), { a: NAME[c0.solar]!, aci: ASPECT_TR[c0.type] ?? c0.type, temaA: th(c0.solar) }) : c0 ? say('kars-giris', { a: NAME[c0.solar]!, b: NAME[c0.natal]!, aci: ASPECT_TR[c0.type] ?? c0.type, temaA: th(c0.solar), temaB: thPair(c0.solar, c0.natal) }) : null,
        c1 && c1.solar !== c0?.solar && c1.natal !== c0?.natal ? c1.solar === c1.natal ? w.fill(L('Bir başka bağlantı olan solar {a}–natal {a} {aci}, {temaA} temasını bu yıl kişisel düzeyde yeniden gündeme getiriyor.', 'Another link, the solar return {a}–natal {a} {aci}, brings the theme of {temaA} back into focus on a personal level this year.'), { a: NAME[c1.solar]!, aci: ASPECT_TR[c1.type] ?? c1.type, temaA: th(c1.solar) }) : say('kars-ikinci', { a: NAME[c1.solar]!, b: NAME[c1.natal]!, aci: ASPECT_TR[c1.type] ?? c1.type, temaA: th(c1.solar), temaB: thPair(c1.solar, c1.natal) }) : null],
      [ascNatal ? say('kars-ev', { ev: String(ascNatal), alan: t.add(EV[String(ascNatal)]!) }) : null,
        sunNatal && sunNatal !== ascNatal ? say('kars-gunes', { ev: String(sunNatal), alan: t.add(EV[String(sunNatal)]!) }) : null,
        kars.some((x) => x.id.startsWith('tekrar-')) ? say('kars-tekrar') : null, (ascNatal ? say('kapanis-karsilastirma', { ev: String(ascNatal), sayi: sayiYazi(kars.length || cross.length) }) : say('kapanis-karsilastirma-yalin', { sayi: sayiYazi(kars.length || cross.length) }))],
    ]);
  })();

  // ---- Açılar ve Örüntüler: yalnız stelyum yorumu gösteriliyorsa (aksi hâlde sayfa veri tablosudur)
  const stel = ok.gostergeler.filter((x) => x.menu === 'acilar');
  const acilar = stel.length ? (() => {
    const f = stel[0]!;
    // Ev stelyumu "5. evde", burç stelyumu "Koç burcunda" (gösterge başlığından; sayfada yazılı)
    const yer = isEn()
      ? (f.id.startsWith('stelyum-ev') ? `in the ${houseEn(f.tema[0]!)}` : (/(in \S+)$/.exec(f.baslik)?.[1] ?? 'in the same sign'))
      : f.id.startsWith('stelyum-ev') ? `${f.tema[0]}. evde` : (/^(\S+ burcunda)/.exec(f.baslik)?.[1] ?? 'aynı burçta');
    const asp = o.chart.aspects ?? [];
    const [tight, second] = asp.filter(personalAspect).slice().sort((p, q) => p.orb - q.orb);
    const pat = (d.oruntuler ?? []).find((x) => !x.tur.startsWith('stelyum'));
    // Açı listesinin tonu (denetçi P2, toplu geçiş): sayı yerine destek–gerilim dengesi
    const soft = asp.filter((x) => aspectValence(x.type) === 'uyumlu').length, hard = asp.filter((x) => aspectValence(x.type) === 'zorlayici').length;
    const tonS = asp.length ? say(`aci-ton-${soft > hard * 1.5 ? 'destek' : hard > soft * 1.5 ? 'gerilim' : 'dengeli'}`, { yer }) : null;
    return done([
      [say('stelyum', { yer, liste: listTr(pointsOf(f.gosterge)) }), tonS,
        pat ? say('aci-oruntu', { ad: FORMATION_TR[pat.tur] ?? pat.tur, gezegenler: listTr(pat.gezegenler.map((g) => NAME[g] ?? g)) }) : null],
      [tight ? say('aci-dar', { a: NAME[tight.a]!, b: NAME[tight.b]!, aci: ASPECT_TR[tight.type] ?? tight.type }) : null, second ? say('aci-ikinci', { a: NAME[second.a]!, b: NAME[second.b]!, aci: ASPECT_TR[second.type] ?? second.type }) : null, say('kapanis-acilar', { yer })],
    ]);
  })() : null;

  // ---- Zaman Çizelgesi: dönem sayısı, en çok tekrar eden ev, en hareketli ve en sakin dönem, ilk ve son dönemin alanı
  const zaman = (() => {
    const ps = o.zaman?.donemler ?? [];
    if (!ps.length) return null;
    const t = tracker();
    const cnt = new Map<number, number>();
    for (const p of ps) for (const e of p.evler) cnt.set(e, (cnt.get(e) ?? 0) + 1);
    const topEv = [...cnt.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0];
    const byHits = [...ps].sort((p, q) => q.srTransitleri.length - p.srTransitleri.length || p.no - q.no);
    const busy = byHits[0]!, calm = byHits.at(-1)!;
    const natalBusy = [...ps].sort((p, q) => q.natalTransitleri.length - p.natalTransitleri.length || p.no - q.no)[0]!;
    const firstEv = ps[0]!.evler[0], lastEv = ps.at(-1)!.evler[0];
    const girisS = topEv ? say('zaman-giris', { sayi: sayiYazi(ps.length), ev: String(topEv), alan: t.add(EV[String(topEv)]!) }) : null;
    const ilkS = firstEv && !t.has(EV[String(firstEv)]!) ? say('zaman-ilk', { alan: t.add(EV[String(firstEv)]!) }) : null;
    const sonS = lastEv && !t.has(EV[String(lastEv)]!) ? say('zaman-son', { alan: t.add(EV[String(lastEv)]!) }) : null;
    return done([
      [girisS, busy.srTransitleri.length ? say('zaman-yogun', { sira: SIRA[busy.no - 1] ?? L('bir', 'fifteenth') }) : null, calm !== busy ? say('zaman-sakin', { sira: SIRA[calm.no - 1] ?? L('bir', 'fifteenth') }) : null],
      [natalBusy.natalTransitleri.length && natalBusy !== busy ? say('zaman-natal', { sira: SIRA[natalBusy.no - 1] ?? L('bir', 'fifteenth') }) : null, ilkS, sonS, (topEv ? say('zaman-kapanis-ayni', { ev: String(topEv) }) : say('zaman-kapanis', { alan: topAlan }))],
    ]);
  })();

  return { genelBakis, gostergeler, alanlar, karsilastirma, acilar, zaman };
}
