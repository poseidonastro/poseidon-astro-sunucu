import { createHash } from 'node:crypto';
import { EN_ASPECT, EN_POINT, EN_SIGN, fillEn, houseEn } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';

import type { ChartAt } from '../../astrology/natal.ts';
import type { Progressions } from '../../astrology/returns.ts';
import type { Synastry } from '../../astrology/synastry.ts';
import type { TransitAspect } from '../../astrology/transits.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { ek } from '../text/suffix.ts';
import { PLANETS, type Planet } from './emphasis.ts';

/**
 * Dönemsel yorumlar (yorum motoru 8. adım): transit, sinastri, solar return, progresyon.
 * Hesap uç noktalarının çıktısını alır, kütüphanedeki kalıplarla bölümlü yorum kurar. Üretken yapay zekâ yok.
 */

export const PERIODIC_VERSION = '0.1.0';
export type PeriodicSection = { readonly tur: 'cerceve' | 'madde' | 'denge' | 'not' | 'kapanis'; readonly baslik?: string; readonly metin: string };
export type PeriodicReading = { readonly bolumler: readonly PeriodicSection[]; readonly surum: { readonly motor: string; readonly icerik: string } };

const NAME = localized<Record<string, string>>({
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'Tepe Noktası',
}, EN_POINT);
const ASPECT_TR = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' }, EN_ASPECT);
// Açı niteliği tek kaynaktan (modüller arası tutarlılık).
const classOf = aspectValence;

function picker(...seed: string[]) {
  const h = createHash('sha256').update([PERIODIC_VERSION, ...seed].join('|')).digest();
  let i = 0;
  return (v: readonly string[]) => v[h[i++ % h.length]! % v.length]!;
}
const fill = (tpl: string, vars: Record<string, string>): string => {
  const get = (k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Kalıpta eksik değişken: ${k}`);
    return v;
  };
  return isEn() ? fillEn(tpl, get) : tpl.replace(/\{(\w+)\}/g, (_, k: string) => get(k));
};
const done = (lib: AstroLibrary, bolumler: PeriodicSection[]): PeriodicReading => ({ bolumler, surum: { motor: PERIODIC_VERSION, icerik: lib.version } });

/** Transit önceliği: yavaş gezegen ve kişisel noktalar önce, dar orb önce. */
const SLOW: Record<string, number> = { pluto: 9, neptune: 8, uranus: 7, saturn: 6, jupiter: 5, mars: 4, sun: 3, venus: 2, mercury: 1 };
const TARGET: Record<string, number> = { sun: 3, moon: 3, ascendant: 3, midheaven: 3, mercury: 2, venus: 2, mars: 2 };

export function interpretTransits(lib: AstroLibrary, at: string, aspects: readonly TransitAspect[], limit = 6): PeriodicReading {
  const T = lib.transit;
  const pick = picker('transit', lib.version, at.slice(0, 10), ...aspects.map((a) => `${a.transiting}${a.natal}${a.type}`));
  const out: PeriodicSection[] = [{ tur: 'cerceve', metin: pick(T.cerceve) }];
  const ranked = [...aspects].sort((x, y) => (SLOW[y.transiting] ?? 0) + (TARGET[y.natal] ?? 1) - (SLOW[x.transiting] ?? 0) - (TARGET[x.natal] ?? 1) || x.orb - y.orb);
  if (!ranked.length) out.push({ tur: 'not', metin: pick(T.yok) });
  // Her transit gezegen için yalnızca en önemli açı: aynı gezegenin kalıbı art arda tekrar etmesin.
  const seen = new Set<string>();
  const unique = ranked.filter((a) => (seen.has(a.transiting) ? false : (seen.add(a.transiting), true)));
  for (const a of unique.slice(0, limit)) {
    const cls = classOf(a.type);
    const special = (T.ozel as Record<string, string>)[`${a.transiting}-${a.natal}-${cls}`];
    const tpl = (T.gezegen as Record<string, Record<string, string>>)[a.transiting]?.[cls];
    const hedef = (T.hedef as Record<string, string>)[a.natal];
    if (!tpl || !hedef) continue;
    out.push({
      tur: 'madde',
      baslik: `${L('Transit', 'Transiting')} ${NAME[a.transiting]} → ${NAME[a.natal]} · ${ASPECT_TR[a.type] ?? a.type}${a.retrograde ? L(' (geri)', ' (retrograde)') : ''}`,
      metin: special ?? fill(tpl, { hedef }),
    });
  }
  out.push({ tur: 'kapanis', metin: pick(T.kapanis) });
  return done(lib, out);
}

const PERSON: Record<string, number> = { sun: 5, moon: 5, venus: 4, mars: 4, ascendant: 4, mercury: 3, jupiter: 2, saturn: 3, midheaven: 2, uranus: 1, neptune: 1, pluto: 1 };

export function interpretSynastry(lib: AstroLibrary, s: Synastry, labelA: string, labelB: string, limit = 6): PeriodicReading {
  const Y = lib.synastry;
  const pick = picker('sinastri', lib.version, ...s.aspects.map((a) => `${a.fromA}${a.fromB}${a.type}`));
  const out: PeriodicSection[] = [{ tur: 'cerceve', metin: pick(Y.cerceve) }];
  const rol = Y.rol as Record<string, string>;
  const ranked = [...s.aspects]
    .filter((a) => ASPECT_TR[a.type])
    .sort((x, y) => (PERSON[y.fromA] ?? 1) + (PERSON[y.fromB] ?? 1) - (PERSON[x.fromA] ?? 1) - (PERSON[x.fromB] ?? 1) || x.orb - y.orb);
  for (const a of ranked.slice(0, limit)) {
    if (!rol[a.fromA] || !rol[a.fromB]) continue;
    out.push({
      tur: 'madde',
      baslik: `${labelA} · ${NAME[a.fromA]} – ${labelB} · ${NAME[a.fromB]} · ${ASPECT_TR[a.type]}`,
      // Aynı gezegen (Ay–Ay gibi): "İkinizin Ay'ı…" kalıbı; adlar ünsüzle biter, iyelik eki belirtme hâliyle aynıdır.
      metin: a.fromA === a.fromB
        ? fill(pick(Y['dinamik-ayni'][classOf(a.type)]), { gezegen: L(ek(NAME[a.fromA]!, 'accusative'), NAME[a.fromA]!), a: rol[a.fromA]! })
        : fill(pick(Y.dinamik[classOf(a.type)]), { a: rol[a.fromA]!, b: rol[a.fromB]! }),
    });
  }
  // Ev yerleşimleri: kişisel gezegenler karşı tarafın evlerinde
  const KEY: readonly Planet[] = ['sun', 'moon', 'venus', 'mars'];
  const areas = Y['ev-alani'] as Record<string, string>;
  for (const [overlay, from, to] of [[s.aInBHouses, labelA, labelB], [s.bInAHouses, labelB, labelA]] as const) {
    if (!overlay) continue;
    for (const o of overlay.filter((x) => (KEY as readonly string[]).includes(x.body))) {
      out.push({
        tur: 'madde',
        baslik: `${from} · ${NAME[o.body]} → ${to} · ${L(`${o.house}. ev`, houseEn(o.house))}`,
        metin: fill(pick(Y['ev-kalip']), { gezegen: NAME[o.body]!, n: String(o.house), rol: rol[o.body]!, alan: areas[String(o.house)]! }),
      });
    }
  }
  const harmonious = ranked.filter((a) => classOf(a.type) === 'uyumlu').length;
  const tense = ranked.filter((a) => classOf(a.type) === 'zorlayici').length;
  if (harmonious + tense > 0) {
    const key = harmonious >= tense * 1.5 ? 'uyumlu' : tense >= harmonious * 1.5 ? 'zorlayici' : 'dengeli';
    out.push({ tur: 'denge', baslik: L('Genel görünüm', 'Overall view'), metin: Y.denge[key] });
  }
  out.push({ tur: 'kapanis', metin: pick(Y.kapanis) });
  return done(lib, out);
}

export function interpretSolarReturn(lib: AstroLibrary, year: number, chart: ChartAt): PeriodicReading {
  const R = lib.solarReturn;
  const out: PeriodicSection[] = [];
  if (chart.angles) out.push({ tur: 'madde', baslik: L(`${year} yılının Yükseleni`, `Ascendant of ${year}`), metin: (R.yukselen as Record<string, string>)[chart.angles.ascendant.sign]! });
  for (const [key, label, texts] of [['sun', NAME.sun, R.gunesEv], ['moon', NAME.moon, R.ayEv]] as const) {
    const b = chart.bodies.find((x) => x.key === key);
    if (b?.house) out.push({ tur: 'madde', baslik: `${year} · ${label} ${L(`${b.house}. evde`, `in the ${houseEn(b.house)}`)}`, metin: (texts as Record<string, string>)[String(b.house)]! });
  }
  // Denetim #18: evler iki nedenle hesaplanamaz (saat ya da yer bilinmiyor); gerekçe ikisini doğru kapsar.
  if (!out.length) out.push({ tur: 'not', metin: L('Doğum saati ya da doğum yeri bilinmediği için yıllık haritanın evleri ve Yükseleni hesaplanamadı; ev yorumları için ikisi de gerekir.', 'Because the birth time or birthplace is unknown, the houses and Ascendant of the yearly chart could not be calculated; both are needed for house readings.') });
  return done(lib, [
    { tur: 'cerceve', metin: L('Solar return, Güneş’in doğumdaki konumuna döndüğü anın haritasıdır; geleneksel olarak doğum gününüzden sonraki bir yılın temaları için okunur.', 'The solar return is the chart of the moment when the Sun returns to its position at your birth; traditionally it is read for the themes of the year that follows your birthday.') },
    ...out,
    { tur: 'kapanis', metin: L('Sembolik bir yıllık yorumdur; yılın olaylarını önceden bildirmez.', 'This is a symbolic yearly reading; it does not announce the events of the year in advance.') },
  ]);
}

export function interpretProgressions(lib: AstroLibrary, p: Progressions): PeriodicReading {
  const P = lib.progression;
  const out: PeriodicSection[] = [{ tur: 'cerceve', metin: L('İkincil progresyonda doğumdan sonraki her gün hayatın bir yılına karşılık gelir; ilerletilmiş gezegenler iç gelişimin yavaş temalarını sembolize eder.', 'In secondary progressions, each day after birth corresponds to one year of life; the progressed planets symbolize the slow themes of inner growth.') }];
  for (const [key, label, texts] of [['moon', L('İlerletilmiş Ay', 'Progressed Moon'), P.ayBurc], ['sun', L('İlerletilmiş Güneş', 'Progressed Sun'), P.gunesBurc]] as const) {
    const b = p.bodies.find((x) => x.key === key);
    if (b) out.push({ tur: 'madde', baslik: `${label} · ${NAME_SIGN[b.sign]}`, metin: (texts as Record<string, string>)[b.sign]! });
  }
  // İlerletilmiş gezegenlerin doğum gezegenlerine açıları (hedef ifadeleri transit kütüphanesinden)
  const T = lib.transit;
  for (const a of p.aspectsToNatal.filter((x) => ASPECT_TR[x.type] && (PLANETS as readonly string[]).includes(x.progressed)).slice(0, 3)) {
    const hedef = (T.hedef as Record<string, string>)[a.natal];
    if (!hedef || !NAME[a.progressed] || !NAME[a.natal]) continue;
    out.push({
      tur: 'madde',
      baslik: `${L('İlerletilmiş', 'Progressed')} ${NAME[a.progressed]} → ${NAME[a.natal]} · ${ASPECT_TR[a.type]}`,
      metin: fill(P.aci[classOf(a.type)], { gezegen: NAME[a.progressed]!, nokta: NAME[a.natal]!, hedef }),
    });
  }
  out.push({ tur: 'kapanis', metin: L('Sembolik bir gelişim yorumudur; kesin bir zaman çizelgesi ya da gelecek tahmini değildir.', 'This is a symbolic reading about growth; it is not a definite timeline or a prediction of the future.') });
  return done(lib, out);
}

const NAME_SIGN = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
