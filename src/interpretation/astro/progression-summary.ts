import type { ProgAspect, ProgMoon, TimelineEvent } from '../../astrology/progression-engine.ts';
import { PHASE_TR as PHASE_NAMES } from '../../astrology/progression-engine.ts';
import type { Progressions } from '../../astrology/returns.ts';
import { EN_ASPECT_ALL, EN_PLANET, EN_SIGN, houseEn } from '../../i18n/en.ts';
import { L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { fitSummary, paragraphs, summaryWriter, type GenelOzet } from './genel-ozet.ts';

/**
 * İlerletilmiş Haritalar Genel Özetleri (talimat: Tüm modüllerde Genel Özet standardı). Yalnız Premium (ücretsiz yanıtta yorum
 * ve okuma yok). İki sayfa: merkez ekrandaki kısa yorum (interpretProgressions: ilerletilmiş Güneş/Ay burcu ve natal açılar) ve
 * Kapsamlı Analiz Raporu (sekiz bölüm). Rapor özeti "Dönemin Ana Teması"nı tekrar etmez: ışıklar ve Ay evresi, açıların
 * bölümlere dağılımı, destek–gerilim dengesi, sıradaki değişim. Rakam ve tarih yok; iki sayfa ayrı kalıp aileleri kullanır.
 */
const NAME = localized<Record<string, string>>({
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'Tepe Noktası', northNode: 'Kuzey Düğüm', southNode: 'Güney Düğüm', chiron: 'Chiron',
}, { ...EN_PLANET, ascendant: 'Ascendant', midheaven: 'Midheaven', northNode: 'North Node', southNode: 'South Node', chiron: 'Chiron' });
const SIGN_TR = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
const PHASE_TR: Readonly<Record<string, string>> = PHASE_NAMES; // tek sözlük (progression-engine)
const ACI_ADI = localized<Record<string, string>>({ conjunction: 'kavuşumu', opposition: 'karşıtlığı', square: 'karesi', trine: 'üçgeni', sextile: 'altmışlığı', semisquare: 'yarım karesi', sesquiquadrate: 'bir buçuk karesi', quincunx: 'yüz elli derece açısı' }, EN_ASPECT_ALL);
/** Belirtme (tamlayan) hâli: "karenin kesinleşmesi". */
/** Yalın açı adı ("… arasındaki kare"); iyelikli biçim (ACI_ADI) tireli yapıda ("Ay–Güneş karesi"). */
const ACI_YALIN = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıt açı', square: 'kare', trine: 'üçgen', sextile: 'altmışlık', semisquare: 'yarım kare', sesquiquadrate: 'bir buçuk kare', quincunx: 'yüz elli derece açısı' }, EN_ASPECT_ALL);
const ACI_GEN: Record<string, string> = { conjunction: 'kavuşumun', opposition: 'karşıtlığın', square: 'karenin', trine: 'üçgenin', sextile: 'altmışlığın', semisquare: 'yarım karenin', sesquiquadrate: 'bir buçuk karenin', quincunx: 'yüz elli derece açısının' };
const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];
const signOf = (lon: number) => SIGNS[Math.floor((((lon % 360) + 360) % 360) / 30)]!;
const PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
/** Raporun açı bölümleri (progression-reading.ts ile aynı eşleme). */
const SECTIONS = localized<ReadonlyArray<[string, readonly string[]]>>([
  ['İçsel Gelişim', ['sun']], ['Duygusal Süreç', ['moon']], ['İlişkiler ve Değerler', ['venus']], ['Kariyer ve Sorumluluklar', ['midheaven', 'saturn']],
  ['İletişim ve Öğrenme', ['mercury']], ['Enerji ve Motivasyon', ['mars']],
], [
  ['Inner Growth', ['sun']], ['Emotional Life', ['moon']], ['Relationships and Values', ['venus']], ['Career and Responsibilities', ['midheaven', 'saturn']],
  ['Communication and Learning', ['mercury']], ['Energy and Motivation', ['mars']],
]);

export type ProgSummaries = { readonly kisaYorum: GenelOzet | null; readonly rapor: GenelOzet | null };

export function progressionSummaries(lib: AstroLibrary, o: {
  readonly prog: Pick<Progressions, 'bodies' | 'aspectsToNatal' | 'angles'>;
  readonly ay: ProgMoon;
  readonly acilar: readonly ProgAspect[];
  readonly olaylar: readonly TimelineEvent[];
  readonly tarih: string;
}): ProgSummaries {
  const P = lib.genelOzet.prog as Record<string, readonly string[]>;
  const FAZ = lib.genelOzet['prog-faz'] as Record<string, string>;
  const BURC = lib.genelOzet.burc as Record<string, string>;
  const sun = o.prog.bodies.find((b) => b.key === 'sun'), moon = o.prog.bodies.find((b) => b.key === 'moon');
  if (!sun || !moon) return { kisaYorum: null, rapor: null };
  const w = summaryWriter(['ilerletim', o.tarih.slice(0, 10), sun.sign, moon.sign, ...o.acilar.map((a) => `${a.grup}${a.a}${a.b}${a.type}`)]);
  const used = new Map<string, Set<number>>();
  const say = (k: string, vars: Record<string, string> = {}) => {
    const v = P[k]!;
    const u = used.get(k) ?? new Set<number>();
    const start = v.indexOf(w.pick(v));
    let ix = start;
    for (let n = 0; n < v.length; n++) { const c = (start + n) % v.length; if (!u.has(c)) { ix = c; break; } }
    u.add(ix); used.set(k, u);
    return w.fill(v[ix]!, vars);
  };
  const done = (groups: Array<Array<string | null>>): GenelOzet => ({ paragraflar: paragraphs(...fitSummary(groups, [])) });
  const lights = { gburc: SIGN_TR[sun.sign]!, aburc: SIGN_TR[moon.sign]!, gtema: BURC[sun.sign]!, atema: BURC[moon.sign]! };
  const balanceOf = (types: readonly string[]) => {
    const u = types.filter((t) => aspectValence(t) === 'uyumlu').length, z = types.filter((t) => aspectValence(t) === 'zorlayici').length;
    return u > z * 1.5 ? 'uyumlu' : z > u * 1.5 ? 'zorlayici' : 'dengeli';
  };

  // Tema bir kez (denetçi P1): bir noktanın (gezegen/eksen) ve bir burcun teması bir özette yalnız ilk anışta yazılır
  const NOKTA = lib.genelOzet['sinastri-nokta'] as Record<string, string>;
  const GEZ = lib.genelOzet.gezegen as Record<string, string>;
  const themeOf = (k: string) => GEZ[k] ?? NOKTA[k] ?? null;
  const valenceKey = (t: string) => { const v = aspectValence(t); return v === 'uyumlu' ? 'uyumlu' : v === 'zorlayici' ? 'zorlayici' : 'kavusum'; };
  /** Açı cümlesi: iki noktanın teması da yeniyse tam kalıp (temalar yazılır ve işaretlenir), değilse "-yalin". */
  const aspectSay = (fam: string, x: { a: string; b: string; type: string }, themed: Set<string>, extra: Record<string, string>) => {
    const ta = themeOf(x.a), tb = themeOf(x.b);
    const base = { ...extra, a: NAME[x.a] ?? x.a, b: NAME[x.b] ?? x.b, aci: ACI_YALIN[x.type] ?? x.type, aciAdi: ACI_ADI[x.type] ?? x.type };
    if (ta && tb && !themed.has(x.a) && !themed.has(x.b) && x.a !== x.b) { themed.add(x.a); themed.add(x.b); return say(`${fam}-${valenceKey(x.type)}`, { ...base, temaA: ta, temaB: tb }); }
    return say(`${fam}-${valenceKey(x.type)}-yalin`, base);
  };

  // ---- Merkez ekran kısa yorumu: ışıkların burçları, solar ark eksenleri ve yorumdaki natal açılar (tema düzeyinde)
  const kisa = (() => {
    const themed = new Set<string>();
    const usedSigns = new Set<string>([sun.sign, moon.sign]);
    const asp = o.prog.aspectsToNatal.filter((a) => ACI_ADI[a.type] && PLANETS.includes(a.progressed) && NAME[a.natal]).slice(0, 3);
    const isik = sun.sign === moon.sign ? say('hub-isiklar-ayni', lights) : say('hub-isiklar', lights);
    const ang = o.prog.angles;
    let eksenS: string | null = null;
    if (ang) {
      const as = signOf(ang.ascendant), ms = signOf(ang.midheaven);
      const ascFresh = !usedSigns.has(as), mcFresh = !usedSigns.has(ms) && ms !== as;
      const v = { ascBurc: SIGN_TR[as]!, mcBurc: SIGN_TR[ms]!, ascTema: BURC[as]!, mcTema: BURC[ms]! };
      eksenS = say(ascFresh && mcFresh ? 'hub-eksen-iki' : mcFresh ? 'hub-eksen-mc' : ascFresh ? 'hub-eksen-asc' : 'hub-eksen-yalin', v);
    }
    const aciS = asp.length ? asp.map((a) => aspectSay('hub-aci', { a: a.progressed, b: a.natal, type: a.type }, themed, {})) : [say('hub-bos')];
    const dengeS = asp.length > 1 ? say(`hub-denge-${balanceOf(asp.map((a) => a.type))}`) : null;
    return done([[isik, eksenS], [...aciS, dengeS, say('hub-kapanis', lights)]]);
  })();

  // ---- Kapsamlı Analiz Raporu: ışıklar ve Ay evresi; en yoğun iki bölümün anlamı (en dar açısıyla); destek ile gerilimin
  // hangi temalarda toplandığı; sıradaki değişim. "Dönemin Ana Teması"ndaki gösterge listesini yeniden saymaz (denetçi P2).
  const rapor = (() => {
    const themed = new Set<string>();
    const fazVars = { ...lights, faz: PHASE_TR[o.ay.faz] ?? o.ay.faz, fazTema: FAZ[o.ay.faz] ?? L('dönüşüm', 'transformation') };
    const isik = sun.sign === moon.sign ? say('rapor-isiklar-ayni', fazVars) : say('rapor-isiklar', fazVars);
    const touches = (a: ProgAspect, keys: readonly string[]) => keys.includes(a.a) || keys.includes(a.b);
    const tightest = (xs: readonly ProgAspect[]) => xs.slice().sort((p, q) => p.orb - q.orb)[0];
    const busy = SECTIONS.map(([ad, keys]) => ({ ad, xs: o.acilar.filter((a) => touches(a, keys)) })).filter((x) => x.xs.length).sort((p, q) => q.xs.length - p.xs.length).slice(0, 2);
    const used = new Set<ProgAspect>();
    const bolumS = busy.map(({ ad, xs }) => {
      const x = tightest(xs.filter((a) => !used.has(a)));
      if (!x) return null;
      used.add(x);
      return aspectSay('rapor-bolum', x, themed, { bolum: ad, yontem: x.grup === 'sa-natal' ? L('solar ark', 'solar arc') : L('ilerletilmiş', 'progressed'), hedef: x.grup === 'ip-ip' ? L('ilerletilmiş', 'progressed') : 'natal' });
    });
    // Destek ve gerilim tema düzeyinde: en dar destekleyici ve en dar zorlayıcı açının noktaları (tema anıldıysa adı)
    // İki tema da yeniyse "A ile B"; biri yeniyse yalnız o tema; ikisi de anıldıysa gezegen adları (tema ile ad karışmaz)
    const pair = (x: ProgAspect) => {
      const fresh = [x.a, x.b].filter((k, i, arr) => arr.indexOf(k) === i && themeOf(k) && !themed.has(k));
      if (!fresh.length) return `${NAME[x.a] ?? x.a}${x.a !== x.b ? `${L(' ve ', ' and ')}${NAME[x.b] ?? x.b}` : ''}`;
      fresh.forEach((k) => themed.add(k));
      return fresh.map((k) => themeOf(k)!).join(L(' ile ', ' as well as '));
    };
    const top = o.acilar.slice().sort((p, q) => p.orb - q.orb).slice(0, 6);
    const sup = top.find((a) => aspectValence(a.type) === 'uyumlu' && !used.has(a));
    const hard = top.find((a) => aspectValence(a.type) === 'zorlayici' && !used.has(a));
    const dengeS = sup && hard ? say('rapor-denge', { destek: pair(sup), gerilim: pair(hard) })
      : sup ? say('rapor-denge-destek', { destek: pair(sup) }) : hard ? say('rapor-denge-gerilim', { gerilim: pair(hard) }) : null;
    const horizon = new Date(Date.parse(o.tarih) + 2 * 365.25 * 86_400_000).toISOString();
    const ev = o.olaylar.find((e) => e.tarih >= o.tarih && e.tarih <= horizon);
    const olay = ev ? eventPhrase(ev) : null;
    const degS = olay ? say('rapor-degisim', { olay }) : say('rapor-degisim-yok');
    return done([[isik], [...bolumS, dengeS], [degS, say('rapor-kapanis', lights)]]);
  })();

  return { kisaYorum: kisa, rapor };
}

/** Zaman çizelgesi olayının özet içindeki adı (tarihsiz; "ilerletilmiş Venüs'ün Kova burcuna geçişi"). */
function eventPhrase(e: TimelineEvent): string | null {
  const ad = (k?: string) => (k ? NAME[k] ?? k : '');
  switch (e.tur) {
    case 'burc-gecisi': return e.nokta && e.burc ? L(`ilerletilmiş ${ad(e.nokta)} gezegeninin ${SIGN_TR[e.burc]} burcuna geçişi`, `your progressed ${ad(e.nokta)} entering ${SIGN_TR[e.burc]}`) : null;
    case 'ev-gecisi': return e.nokta && e.ev ? L(`ilerletilmiş ${ad(e.nokta)} gezegeninin ${e.sistem === 'ip' ? 'ilerletilmiş haritada ' : ''}${e.ev}. eve geçişi`, `your progressed ${ad(e.nokta)} entering the ${houseEn(e.ev)}${e.sistem === 'ip' ? ' of the progressed chart' : ''}`) : null;
    case 'aci': return e.a && e.b && e.aci ? L(`${e.grup === 'sa-natal' ? 'solar ark' : 'ilerletilmiş'} ${ad(e.a)} ile ${e.grup === 'ip-ip' ? 'ilerletilmiş' : 'natal'} ${ad(e.b)} arasındaki ${ACI_GEN[e.aci] ?? e.aci} kesinleşmesi`,
      `the ${ACI_YALIN[e.aci] ?? e.aci} between your ${e.grup === 'sa-natal' ? 'solar arc' : 'progressed'} ${ad(e.a)} and your ${e.grup === 'ip-ip' ? 'progressed' : 'natal'} ${ad(e.b)} becoming exact`) : null;
    case 'faz': return e.faz ? L(`ilerletilmiş Ay'ın ${PHASE_TR[e.faz] ?? e.faz} evresine geçişi`, `your progressed Moon entering its ${PHASE_TR[e.faz] ?? e.faz} phase`) : null;
    case 'istasyon': return e.nokta ? L(`ilerletilmiş ${ad(e.nokta)} gezegeninin ${e.yon === 'geri' ? 'geri harekete' : 'ileri harekete'} dönüşü`, `your progressed ${ad(e.nokta)} turning ${e.yon === 'geri' ? 'retrograde' : 'direct'}`) : null;
  }
}
