import { createHash } from 'node:crypto';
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

const NAME: Record<string, string> = {
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'Tepe Noktası',
};
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };
// Açı niteliği tek kaynaktan (modüller arası tutarlılık).
const classOf = aspectValence;

function picker(...seed: string[]) {
  const h = createHash('sha256').update([PERIODIC_VERSION, ...seed].join('|')).digest();
  let i = 0;
  return (v: readonly string[]) => v[h[i++ % h.length]! % v.length]!;
}
const fill = (tpl: string, vars: Record<string, string>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Kalıpta eksik değişken: ${k}`);
    return v;
  });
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
      baslik: `Transit ${NAME[a.transiting]} → ${NAME[a.natal]} · ${ASPECT_TR[a.type] ?? a.type}${a.retrograde ? ' (geri)' : ''}`,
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
        ? fill(pick(Y['dinamik-ayni'][classOf(a.type)]), { gezegen: ek(NAME[a.fromA]!, 'accusative'), a: rol[a.fromA]! })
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
        baslik: `${from} · ${NAME[o.body]} → ${to} · ${o.house}. ev`,
        metin: fill(pick(Y['ev-kalip']), { gezegen: NAME[o.body]!, n: String(o.house), rol: rol[o.body]!, alan: areas[String(o.house)]! }),
      });
    }
  }
  const harmonious = ranked.filter((a) => classOf(a.type) === 'uyumlu').length;
  const tense = ranked.filter((a) => classOf(a.type) === 'zorlayici').length;
  if (harmonious + tense > 0) {
    const key = harmonious >= tense * 1.5 ? 'uyumlu' : tense >= harmonious * 1.5 ? 'zorlayici' : 'dengeli';
    out.push({ tur: 'denge', baslik: 'Genel görünüm', metin: Y.denge[key] });
  }
  out.push({ tur: 'kapanis', metin: pick(Y.kapanis) });
  return done(lib, out);
}

export function interpretSolarReturn(lib: AstroLibrary, year: number, chart: ChartAt): PeriodicReading {
  const R = lib.solarReturn;
  const out: PeriodicSection[] = [];
  if (chart.angles) out.push({ tur: 'madde', baslik: `${year} yılının Yükseleni`, metin: (R.yukselen as Record<string, string>)[chart.angles.ascendant.sign]! });
  for (const [key, label, texts] of [['sun', 'Güneş', R.gunesEv], ['moon', 'Ay', R.ayEv]] as const) {
    const b = chart.bodies.find((x) => x.key === key);
    if (b?.house) out.push({ tur: 'madde', baslik: `${year} · ${label} ${b.house}. evde`, metin: (texts as Record<string, string>)[String(b.house)]! });
  }
  // Denetim #18: evler iki nedenle hesaplanamaz (saat ya da yer bilinmiyor); gerekçe ikisini doğru kapsar.
  if (!out.length) out.push({ tur: 'not', metin: 'Doğum saati ya da doğum yeri bilinmediği için yıllık haritanın evleri ve Yükseleni hesaplanamadı; ev yorumları için ikisi de gerekir.' });
  return done(lib, [
    { tur: 'cerceve', metin: 'Solar return, Güneş’in doğumdaki konumuna döndüğü anın haritasıdır; geleneksel olarak doğum gününüzden sonraki bir yılın temaları için okunur.' },
    ...out,
    { tur: 'kapanis', metin: 'Sembolik bir yıllık yorumdur; yılın olaylarını önceden bildirmez.' },
  ]);
}

export function interpretProgressions(lib: AstroLibrary, p: Progressions): PeriodicReading {
  const P = lib.progression;
  const out: PeriodicSection[] = [{ tur: 'cerceve', metin: 'İkincil progresyonda doğumdan sonraki her gün hayatın bir yılına karşılık gelir; ilerletilmiş gezegenler iç gelişimin yavaş temalarını sembolize eder.' }];
  for (const [key, label, texts] of [['moon', 'İlerletilmiş Ay', P.ayBurc], ['sun', 'İlerletilmiş Güneş', P.gunesBurc]] as const) {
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
      baslik: `İlerletilmiş ${NAME[a.progressed]} → ${NAME[a.natal]} · ${ASPECT_TR[a.type]}`,
      metin: fill(P.aci[classOf(a.type)], { gezegen: NAME[a.progressed]!, nokta: NAME[a.natal]!, hedef }),
    });
  }
  out.push({ tur: 'kapanis', metin: 'Sembolik bir gelişim yorumudur; kesin bir zaman çizelgesi ya da gelecek tahmini değildir.' });
  return done(lib, out);
}

const NAME_SIGN: Record<string, string> = {
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
};
