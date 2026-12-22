import type { ActiveTransit } from '../../astrology/transit-analysis.ts';
import { EN_ASPECT, EN_POINT, houseEn } from '../../i18n/en.ts';
import { L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { fitSummary, listTr, paragraphs, sayiYazi, summaryWriter, type GenelOzet } from './genel-ozet.ts';

/**
 * Transit Analizi Genel Özetleri (talimat: Tüm modüllerde Genel Özet standardı). Her menü kendi sayfasında gösterilen
 * veriden özetlenir: Genel Bakış (öne çıkan transitler, etkilenen alanlar, Premium'da yaklaşan tam açı), Aktif Transitler
 * (listenin tamamı), Yaşam Alanları, Detaylı Yorum (Premium bütüncül yorum) ve her transitin detay sayfası.
 * Rakam yok (sayılar yazıyla; ev numarası serbest), tarih yok, puan yok.
 */
const NAME = localized<Record<string, string>>({
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'Tepe Noktası',
}, EN_POINT);
const ASPECT_TR = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' }, EN_ASPECT);
const PERSONAL = new Set(['sun', 'moon', 'mercury', 'venus', 'mars']);
const SOCIAL = new Set(['jupiter', 'saturn']);
const OUTER = new Set(['uranus', 'neptune', 'pluto']);

type Area = { readonly ev: number; readonly baslik: string; readonly transitler: readonly string[] };
type Upcoming = { readonly transiting: string; readonly natal: string; readonly type: string };

export type TransitSummaries = {
  readonly genelBakis: GenelOzet;
  readonly aktif: GenelOzet;
  readonly alanlar: GenelOzet | null;
  /** Detaylı Yorum: Premium'da bütüncül yorumun özeti; ücretsizde kısa yorumun (Genel Bakış ile aynı kaynak) özeti. */
  readonly detayli: GenelOzet;
  /** Transit kimliği → detay sayfasının özeti. */
  readonly detay: Readonly<Record<string, GenelOzet>>;
};

export function transitSummaries(lib: AstroLibrary, opts: {
  readonly at: string;
  readonly transits: readonly ActiveTransit[];
  readonly top: readonly string[];
  readonly areas: readonly Area[];
  readonly upcoming: readonly Upcoming[];
  readonly premium: boolean;
}): TransitSummaries {
  const T = lib.genelOzet.transit as Record<string, readonly string[]>;
  const anahtar = lib.transit.anahtar as Record<string, string>;
  const hedef = lib.transit.hedef as Record<string, string>;
  const evAlani = lib.synastry['ev-alani'] as Record<string, string>;
  const { transits } = opts;
  const w = summaryWriter(['transit', opts.at.slice(0, 13), ...transits.map((t) => t.id)]);
  const say = (k: string, vars: Record<string, string> = {}) => w.say(T[k]!, vars);
  // "Merkür–natal Merkür": transit ve natal nokta aynı gezegen olduğunda da açık okunur
  const label = (t: { transiting: string; natal: string; type: string }) => `${NAME[t.transiting]}–natal ${NAME[t.natal]} ${ASPECT_TR[t.type] ?? t.type}`;
  const kind = (t: ActiveTransit) => aspectValence(t.type);
  const soft = transits.filter((t) => kind(t) === 'uyumlu');
  const hard = transits.filter((t) => kind(t) === 'zorlayici');
  const tone = !transits.length ? 'sakin' : soft.length > hard.length * 1.5 ? 'uyumlu' : hard.length > soft.length * 1.5 ? 'zorlayici' : 'dengeli';
  const byId = new Map(transits.map((t) => [t.id, t]));
  const topT = opts.top.map((id) => byId.get(id)).filter((t): t is ActiveTransit => !!t);
  const lead = topT[0] ?? transits[0];
  // Bir transit gezegenin anahtar ifadesi her özette yalnız bir kez yazılır (denetçi N1); kapanış henüz anılmamış bir
  // gezegeninkini kullanır, yoksa genel kapanış.
  let usedKeys = new Set<string>();
  const key = (p: string) => (usedKeys.add(p), anahtar[p]!);
  const fresh = (ts: readonly ActiveTransit[]) => ts.find((t) => !usedKeys.has(t.transiting));
  const closing = () => {
    const c = fresh([...topT, ...transits]);
    return c && tone !== 'sakin' ? say(`kapanis-${tone}`, { anahtar: key(c.transiting) }) : say('kapanis-genel');
  };
  const areaText = (a: Area) => `${L(`${a.ev}. ev`, `the ${houseEn(a.ev)}`)} (${evAlani[String(a.ev)]})`;
  // Göreli sıra ile mutlak düzey karışmasın (denetçi T2): düzeyi düşük olan ilk transit için "en belirgin" denmez
  const mainSentence = (t: ActiveTransit) => say(t.onem.duzey === 'dusuk' ? 'ana-hafif' : 'ana', { a: NAME[t.transiting]!, b: NAME[t.natal]!, aci: ASPECT_TR[t.type]!, anahtar: key(t.transiting), hedef: hedef[t.natal]! });
  /** Yön cümlesi: yaklaşan/ayrılan sayıları yazıyla; hepsi aynı yöndeyse ayrı kalıp ("sıfır tanesi" yazılmaz). */
  // Geri hareketle yeniden tamlaşacak (gelecekte tam anı olan) açı ayrılıyor olsa da "tamamı geride" denmez (denetçi T1)
  const reExact = (t: ActiveTransit) => !t.applying && (t.gecis?.kesinler ?? []).some((k) => k.at >= opts.at);
  const yon = () => {
    const ap = transits.filter((t) => t.applying).length;
    if (ap === transits.length) return say('yon-hepsi-yaklasan');
    if (ap === 0) return say(transits.some(reExact) ? 'yon-ayrilan-tekrar' : 'yon-hepsi-ayrilan');
    return say('yon', { yaklasan: sayiYazi(ap), ayrilan: sayiYazi(transits.length - ap) });
  };
  const done = (groups: Array<Array<string | null>>, optional: Array<string | null>): GenelOzet => ({ paragraflar: paragraphs(...fitSummary(groups, optional)) });

  // ---- Genel Bakış: öne çıkan transitler + etkilenen alanlar (+ Premium'da yaklaşan tam açı)
  const overview = (): GenelOzet => {
    usedKeys = new Set();
    if (!transits.length) return { paragraflar: [say('ton-sakin')] };
    const eslik = topT.slice(1);
    // Yaklaşan tam açı, ana cümlede anılan transitse yeniden anılmaz
    const up = opts.premium ? opts.upcoming.find((u) => !(lead && u.transiting === lead.transiting && u.natal === lead.natal && u.type === lead.type)) : undefined;
    const areaS = opts.areas.length ? say('alan', { alanlar: listTr([...opts.areas].sort((x, y) => y.transitler.length - x.transitler.length).slice(0, 3).map(areaText)) }) : null;
    const upS = up ? say('yaklasan', { a: NAME[up.transiting]!, b: NAME[up.natal]!, aci: ASPECT_TR[up.type]! }) : null;
    const yonS = yon();
    return done(
      [[say(`ton-${tone}`), lead ? mainSentence(lead) : null], [eslik.length ? say('eslik', { liste: listTr(eslik.map(label)) }) : null, areaS], [upS, yonS, closing()]],
      [yonS, upS],
    );
  };

  // ---- Aktif Transitler: listenin tamamı (dağılım, gezegen grubu ağırlığı, önemi yüksek olanlar)
  const active = (): GenelOzet => {
    usedKeys = new Set();
    if (!transits.length) return { paragraflar: [say('ton-sakin')] };
    const conj = transits.filter((t) => kind(t) === 'kavusum').length;
    const groupCount = { dis: transits.filter((t) => OUTER.has(t.transiting)).length, sosyal: transits.filter((t) => SOCIAL.has(t.transiting)).length, kisisel: transits.filter((t) => PERSONAL.has(t.transiting)).length };
    // "Çoğu" yalnız grup yarıdan fazlaysa (denetçi T3); değilse karma kalıp
    const top = (Object.entries(groupCount) as Array<[string, number]>).sort((a, b) => b[1] - a[1])[0]!;
    const heavy = top[1] * 2 > transits.length ? top[0] : 'karma';
    const GRUP_TR: Record<string, string> = L({ kisisel: 'kişisel gezegenler', sosyal: 'sosyal gezegenler', dis: 'dış gezegenler' }, { kisisel: 'the personal planets', sosyal: 'the social planets', dis: 'the outer planets' });
    const gruplar = listTr((['kisisel', 'sosyal', 'dis'] as const).filter((g) => groupCount[g] > 0).map((g) => GRUP_TR[g]!));
    const high = transits.filter((t) => t.onem.duzey === 'yuksek').slice(0, 3);
    // Dağılım yalnız sıfır olmayan türlerden ("üç tanesi zorlayıcı"); tek türse "tamamı zorlayıcı açı"
    const parts: Array<[number, string, string]> = [[soft.length, 'uyumlu', 'uyumlu açı'], [hard.length, 'zorlayıcı', 'zorlayıcı açı'], [conj, 'kavuşum', 'kavuşum']];
    const nz = parts.filter((x) => x[0] > 0);
    // Denetçi P2 (toplu geçiş): dağılım sayıyla değil tonla (destek, gerilim, denge, kavuşum) ve etkinin kaynağıyla anlatılır
    void nz;
    const ton = conj * 2 > transits.length ? 'kavusum' : soft.length > hard.length * 1.5 ? 'destek' : hard.length > soft.length * 1.5 ? 'gerilim' : 'dengeli';
    const dist = say(`aktif-ton-${ton}`, { gruplar: gruplar || L('gezegenler', 'the planets') });
    const evCount = new Map<number, number>();
    for (const t of transits) for (const ev of new Set([t.transitEv, t.hedefEv])) if (ev) evCount.set(ev, (evCount.get(ev) ?? 0) + 1);
    const topEv = [...evCount.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const evS = topEv && topEv[1] > 1 ? say('aktif-ev', { ev: String(topEv[0]), alan: evAlani[String(topEv[0])]! }) : null;
    return done(
      [
        [dist, say(`aktif-${heavy}`, { gruplar, gezegenler: listTr([...new Set(transits.filter((t) => (heavy === 'dis' ? OUTER : heavy === 'sosyal' ? SOCIAL : PERSONAL).has(t.transiting)).map((t) => NAME[t.transiting]!))]) }), evS],
        [high.length ? say('aktif-onem', { liste: L(`${listTr(high.map(label))} ${high.length > 1 ? 'açıları' : 'açısı'}`, listTr(high.map(label))) }) : lead ? mainSentence(lead) : null,
          (() => {
            // Önemi yüksek diye anılan açı burada yeniden anılmaz
            const sd = soft.find((t) => !high.includes(t)), hd = hard.find((t) => !high.includes(t));
            return sd && hd ? say('aktif-denge', { destek: label(sd), gerilim: label(hd) }) : null;
          })(), yon()],
        [closing()],
      ],
      [],
    );
  };

  // ---- Yaşam Alanları: en çok bağlantı alan alan, oradaki gezegenler, diğer alanlar
  /**
   * Yaşam alanı sıralaması, Yaşam Alanları ve Detaylı Yorum'da ORTAK (cihaz denemesi 26.11.2026, kullanıcı onayı): iki menü
   * "en yoğun alan" için farklı ölçüt kullanıyordu (biri natal hedef ev, öbürü transit gezegenin evi). Ölçüt: natal hedef ev
   * konunun yaşandığı alandır ve iki kat ağırlık alır; transit gezegenin bulunduğu ev ikinci ölçüttür.
   */
  const areaScore = (a: Area) => a.transitler.reduce((n, id) => { const t = byId.get(id); return n + (t?.hedefEv === a.ev ? 2 : 0) + (t?.transitEv === a.ev ? 1 : 0); }, 0);
  const rankedAreas = () => [...opts.areas].sort((x, y) => areaScore(y) - areaScore(x) || y.transitler.length - x.transitler.length || x.ev - y.ev);
  const areas = (): GenelOzet | null => {
    usedKeys = new Set();
    if (!opts.areas.length) return null;
    const sorted = rankedAreas();
    const first = sorted[0]!;
    const inFirst = first.transitler.map((id) => byId.get(id)).filter((t): t is ActiveTransit => !!t);
    const planets = [...new Set(inFirst.map((t) => NAME[t.transiting]!))];
    const firstT = inFirst[0];
    const second = sorted[1];
    const inSecond = second ? second.transitler.map((id) => byId.get(id)).filter((t): t is ActiveTransit => !!t) : [];
    const secondT = inSecond.find((t) => !usedKeys.has(t.transiting) && t.transiting !== firstT?.transiting);
    const rest = sorted.slice(secondT ? 2 : 1, 5);
    return done(
      [
        [say('alan-giris', { sayi: sayiYazi(opts.areas.length), ev: String(first.ev), alan: evAlani[String(first.ev)]! }), firstT ? say(planets.length > 1 ? 'alan-gezegen' : 'alan-gezegen-tek', { gezegenler: listTr(planets), anahtar: key(firstT.transiting) }) : null],
        [second && secondT ? say('alan-ikinci', { ev: String(second.ev), alan: evAlani[String(second.ev)]!, gezegenler: listTr([...new Set(inSecond.map((t) => NAME[t.transiting]!))]), anahtar: key(secondT.transiting) }) : null,
          rest.length ? say('alan-diger', { alanlar: listTr(rest.map(areaText)) }) : null, say('alan-kapanis', { alan: evAlani[String(first.ev)]! })],
      ],
      [],
    );
  };

  // ---- Detaylı Yorum (Premium bütüncül): ton, ana temalar, destek–gerilim dengesi, zamanlama
  const detailed = (): GenelOzet => {
    if (!opts.premium || !transits.length) return genelBakis;
    usedKeys = new Set();
    const seen = new Set<string>();
    const themePlanets = transits.filter((t) => (t.transitEv ?? t.hedefEv) && !seen.has(t.transiting) && (seen.add(t.transiting), true)).slice(0, 3);
    // En yoğun alan Yaşam Alanları ile aynı sıralamadan; o alanın gezegeni (önce natal hedefi orada olan)
    const topArea = opts.areas.length ? rankedAreas()[0]! : null;
    const inTop = topArea ? topArea.transitler.map((id) => byId.get(id)).filter((t): t is ActiveTransit => !!t) : [];
    const th = inTop.find((t) => t.hedefEv === topArea!.ev) ?? inTop[0] ?? themePlanets[0];
    const thEv = topArea ? topArea.ev : th ? th.hedefEv ?? th.transitEv : null;
    // Transit gezegen başka bir evden geçiyorsa ikinci ölçüt adıyla söylenir
    const viaEv = th && thEv && th.transitEv && th.transitEv !== thEv ? th.transitEv : null;
    const s = soft[0], h = hard[0];
    const balance = s && h ? say('detayli-denge', { destek: label(s), gerilim: label(h) }) : s ? say('detayli-tek-destek', { destek: label(s) }) : h ? say('detayli-tek-gerilim', { gerilim: label(h) }) : null;
    const up = opts.upcoming[0];
    const upS = up ? say('detayli-zaman', { a: NAME[up.transiting]!, b: NAME[up.natal]!, aci: ASPECT_TR[up.type]! }) : null;
    return done(
      [
        [say(`ton-${tone}`), themePlanets.length ? say('detayli-tema', { gezegenler: listTr(themePlanets.map((t) => NAME[t.transiting]!)), anahtar: key(themePlanets[0]!.transiting) }) : null],
        [thEv && th ? say('detayli-alan', { alan: evAlani[String(thEv)]!, gezegen: NAME[th.transiting]! }) : null,
          viaEv && th ? say('detayli-transit-ev', { gezegen: NAME[th.transiting]!, ev: String(viaEv), alan: evAlani[String(viaEv)]! }) : null, balance],
        [upS, closing()],
      ],
      [upS],
    );
  };

  // ---- Transit detay sayfası
  const detailFor = (t: ActiveTransit): GenelOzet => {
    const others = transits.some((x) => x.id !== t.id && (x.transiting === t.transiting || x.natal === t.natal));
    const evS = t.transitEv && t.hedefEv && t.transitEv !== t.hedefEv
      ? say('detay-ev', { transitEv: String(t.transitEv), transitAlan: evAlani[String(t.transitEv)]!, hedefEv: String(t.hedefEv), hedefAlan: evAlani[String(t.hedefEv)]! })
      : t.transitEv ?? t.hedefEv ? say('detay-ev-tek', { ev: String(t.transitEv ?? t.hedefEv), alan: evAlani[String(t.transitEv ?? t.hedefEv)]! }) : null;
    return done(
      [
        [say('detay-giris', { a: NAME[t.transiting]!, b: NAME[t.natal]!, aci: ASPECT_TR[t.type]!, anahtar: anahtar[t.transiting]!, hedef: hedef[t.natal]! }), say(t.applying ? 'detay-yaklasan' : reExact(t) ? 'detay-tekrar' : 'detay-ayrilan'), t.retrograde ? say('detay-geri', { a: NAME[t.transiting]! }) : null],
        [evS, say(t.onem.duzey === 'dusuk' && opts.top[0] === t.id ? 'detay-onem-dusuk-ilk' : `detay-onem-${t.onem.duzey}`), others ? say('detay-diger') : null, say('detay-kapanis', { a: NAME[t.transiting]!, b: NAME[t.natal]! })],
      ],
      [],
    );
  };

  const genelBakis = overview();
  return {
    genelBakis,
    aktif: active(),
    alanlar: areas(),
    detayli: detailed(),
    detay: Object.fromEntries(transits.map((t) => [t.id, detailFor(t)])),
  };
}
