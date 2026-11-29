import { createHash } from 'node:crypto';

import type { CompositeChart } from '../../astrology/composite.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { COMPOSITE_PAIRS, COMPOSITE_PLANETS, type CompositeTexts } from '../content/composite-content.ts';
import { GENEL_OZET_TITLE, paragraphs, SUMMARY_MAX_WORDS, summaryWriter, wordCount } from './genel-ozet.ts';

/**
 * Kompozit harita yorumu (astroloji ek kaynağı 09.2 yorum sırası): ortak odak (Güneş) ve duygusal atmosfer (Ay) → dış görünüm (Yükselen)
 * ve ortak hedef (MC) → vurgulu evler → Merkür, Venüs, Mars, Satürn (iletişim, değer, eylem, sürdürülebilir sorumluluk) → açılar.
 * Saat bilinmiyorsa Ay, evler, Yükselen ve MC yorumlanmaz. İlişki türünden bağımsız nötr metin; sonuç garanti edilmez.
 */
export const COMPOSITE_READING_VERSION = '1.0.0';
export const COMPOSITE_GROUPS = [
  'Kompozit haritanın anlamı',
  'İlişkinin ortak odağı ve duygusal atmosferi',
  'Dış görünüm ve ortak hedefler',
  'Vurgulu yaşam alanları',
  'İletişim, değerler, eylem ve sorumluluk',
  'Kompozit açılar',
] as const;

export type CompositeSection = { readonly tur: 'cerceve' | 'not' | 'isik' | 'eksen' | 'ev' | 'gezegen' | 'aci' | 'genel-ozet' | 'kapanis'; readonly grup?: string; readonly baslik?: string; readonly metin: string; readonly paragraflar?: readonly string[] };
export type CompositeReading = { readonly bolumler: readonly CompositeSection[]; readonly surum: { readonly motor: string; readonly icerik: string; readonly yontem: string } };

const PLANET_TR: Record<string, string> = { sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton' };
const SIGN_TR: Record<string, string> = { aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık' };
const ASPECT_TR: Record<string, string> = { conjunction: 'Kavuşum', opposition: 'Karşıt', square: 'Kare', trine: 'Üçgen', sextile: 'Altmışlık' };
const ORDER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const TEN = new Set(ORDER);
/** Yorumlanan en çok açı ve vurgulu ev. */
const MAX_ASPECTS = 5;
const MAX_HOUSES = 3;

export function interpretComposite(T: CompositeTexts, contentVersion: string, c: CompositeChart, seedKey: string, lib?: AstroLibrary): CompositeReading {
  const seed = createHash('sha256').update([COMPOSITE_READING_VERSION, contentVersion, seedKey].join('|')).digest();
  let salt = 0;
  const pick = (v: readonly string[]) => v[seed[salt++ % seed.length]! % v.length]!;
  const body = (k: string) => c.bodies.find((b) => b.key === k)!;
  const where = (k: string) => `${SIGN_TR[body(k).sign]}${body(k).house ? ` · ${body(k).house}. ev` : ''}`;
  const [G1, G2, G3, G4, G5, G6] = COMPOSITE_GROUPS;
  const out: CompositeSection[] = [{ tur: 'cerceve', grup: G1, metin: pick(T.cerceve) }];
  if (!c.timeKnown) out.push({ tur: 'not', grup: G1, metin: T.saatYok });

  // 1. Güneş (her zaman) ve Ay (iki saat de biliniyorsa)
  const sun = body('sun');
  out.push({ tur: 'isik', grup: G2, baslik: `Kompozit Güneş · ${where('sun')}`, metin: [T.gunesBurc[sun.sign], sun.house ? T.gunesEv[String(sun.house)] : null].filter(Boolean).join(' ') });
  if (c.timeKnown) {
    const moon = body('moon');
    out.push({ tur: 'isik', grup: G2, baslik: `Kompozit Ay · ${where('moon')}`, metin: [T.ayBurc[moon.sign], moon.house ? T.ayEv[String(moon.house)] : null].filter(Boolean).join(' ') });
  }
  // 2. Yükselen ve MC
  if (c.angles) {
    out.push({ tur: 'eksen', grup: G3, baslik: `Kompozit Yükselen · ${SIGN_TR[c.angles.ascendant.sign]}`, metin: T.yukselen[c.angles.ascendant.sign]! });
    out.push({ tur: 'eksen', grup: G3, baslik: `Kompozit MC · ${SIGN_TR[c.angles.midheaven.sign]}`, metin: T.mc[c.angles.midheaven.sign]! });
  }
  // 3. Vurgulu evler: en az iki gezegen ya da köşe evinde (1, 4, 7, 10) gezegen; çok gezegenli ve köşe evleri önce
  if (c.houses) {
    const count = new Map<number, string[]>();
    for (const b of c.bodies) if (TEN.has(b.key) && b.house) count.set(b.house, [...(count.get(b.house) ?? []), b.key]);
    const angular = (h: number) => h % 3 === 1;
    const hs = [...count.entries()].filter(([h, ps]) => ps.length >= 2 || angular(h))
      .sort((x, y) => y[1].length - x[1].length || Number(angular(y[0])) - Number(angular(x[0])) || x[0] - y[0]).slice(0, MAX_HOUSES);
    for (const [h, ps] of hs) {
      const names = ps.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((p) => PLANET_TR[p]!);
      out.push({ tur: 'ev', grup: G4, baslik: `${h}. ev · ${names.join(', ')}`, metin: T.evler[String(h)]! });
    }
  }
  // 4. Merkür, Venüs, Mars, Satürn: burç + (varsa) ev
  for (const p of COMPOSITE_PLANETS) {
    const b = body(p);
    const metin = [T.gezegenBurc[p]![b.sign], b.house ? T.gezegenEv[p]![String(b.house)] : null].filter(Boolean).join(' ');
    out.push({ tur: 'gezegen', grup: G5, baslik: `Kompozit ${PLANET_TR[p]} · ${where(p)}`, metin });
  }
  // 5. Açılar: yorumlanan çiftlerde en dar orb'lu ana açılar (saat bilinmiyorsa Ay'lı açılar yok)
  const pairKey = (a: string, b: string) => [a, b].sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y)).join('-');
  const aspects = c.aspects
    .filter((x) => ASPECT_TR[x.type] && COMPOSITE_PAIRS.includes(pairKey(x.a, x.b)) && (c.timeKnown || (x.a !== 'moon' && x.b !== 'moon')))
    .slice().sort((x, y) => x.orb - y.orb).slice(0, MAX_ASPECTS);
  for (const x of aspects) {
    const k = pairKey(x.a, x.b);
    const [p, q] = k.split('-');
    out.push({ tur: 'aci', grup: G6, baslik: `${PLANET_TR[p!]} – ${PLANET_TR[q!]} · ${ASPECT_TR[x.type]} · orb ${x.orb.toFixed(1)}°`, metin: T.acilar[k]![aspectValence(x.type)] });
  }
  if (lib) {
    const ps = compositeSummary(lib, c, seedKey, aspects[0] ?? null, out);
    out.push({ tur: 'genel-ozet', baslik: GENEL_OZET_TITLE, metin: ps.join('\n\n'), paragraflar: ps });
  }
  out.push({ tur: 'kapanis', metin: pick(T.kapanis) });
  return { bolumler: out, surum: { motor: COMPOSITE_READING_VERSION, icerik: contentVersion, yontem: c.yontem } };
}

const ORD = ['birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci', 'altıncı', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu', 'on birinci', 'on ikinci'];
const ASPECT_LOW: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };
const ASPECT_IY: Record<string, string> = { conjunction: 'kavuşumu', opposition: 'karşıtı', square: 'karesi', trine: 'üçgeni', sextile: 'altmışlığı' };

/**
 * Kompozit Genel Özet (Genel Özet standardı): yalnız aynı yorumda gösterilen göstergelerden — Güneş (burç, ev), Ay (saat biliniyorsa),
 * Yükselen ve MC, ilk vurgulu ev, Venüs ve Satürn burçları, en dar açı. 180 kelime aşılırsa isteğe bağlı cümleler (değerler, ev)
 * en baştan hiç kurulmaz.
 */
function compositeSummary(lib: AstroLibrary, c: CompositeChart, seedKey: string, top: { a: string; b: string; type: string } | null, out: readonly CompositeSection[]): string[] {
  const G = lib.genelOzet;
  const K = G.kompozit as Record<string, readonly string[]>;
  const alan: Record<string, string> = { ...(lib.synastry['ev-alani'] as Record<string, string>), '5': 'keyif, yaratıcılık ve ortak eğlence' };
  const body = (k: string) => c.bodies.find((b) => b.key === k)!;
  const burc = (k: string) => SIGN_TR[body(k).sign]!;
  const btema = (sign: string) => (G.burc as Record<string, string>)[sign]!;
  const gtema = (p: string) => (G.gezegen as Record<string, string>)[p]!;
  const firstHouse = out.find((s) => s.tur === 'ev')?.baslik?.match(/^(\d+)\. ev/)?.[1];
  const build = (skip: ReadonlySet<'degerler' | 'ev'>) => {
    const w = summaryWriter(['kompozit', seedKey]);
    const sun = body('sun');
    const p1 = [w.say(K.giris!, { gburc: burc('sun'), gtema: btema(sun.sign) }),
      sun.house ? w.say(K.gev!, { gevSira: ORD[sun.house - 1]!, galan: alan[String(sun.house)]! }) : null,
      c.timeKnown ? w.say(K.ay!, { aburc: burc('moon'), atema: btema(body('moon').sign) }) : w.say(K['saat-yok']!)];
    const p2 = [c.angles ? w.say(K.eksen!, { yburc: SIGN_TR[c.angles.ascendant.sign]!, ytema: btema(c.angles.ascendant.sign), mburc: SIGN_TR[c.angles.midheaven.sign]!, mtema: btema(c.angles.midheaven.sign) }) : null,
      firstHouse && !skip.has('ev') ? w.say(K.ev!, { evSira: ORD[Number(firstHouse) - 1]!, alan: alan[firstHouse]! }) : null,
      !skip.has('degerler') ? w.say(K.degerler!, { vburc: burc('venus'), vtema: btema(body('venus').sign), sburc: burc('saturn'), stema: btema(body('saturn').sign) }) : null];
    const v = top ? aspectValence(top.type) : null;
    const p3 = [top && v ? w.say(K[`aci-${v}`]!, { a: PLANET_TR[top.a]!, b: PLANET_TR[top.b]!, aci: ASPECT_LOW[top.type]!, aciIy: ASPECT_IY[top.type]!, atema2: gtema(top.a), btema2: gtema(top.b) }) : null, w.say(K.kapanis!)];
    return paragraphs(p1, p2, p3);
  };
  for (const skip of [new Set<'degerler' | 'ev'>(), new Set<'degerler' | 'ev'>(['ev']), new Set<'degerler' | 'ev'>(['ev', 'degerler'])]) {
    const ps = build(skip);
    if (wordCount(ps) <= SUMMARY_MAX_WORDS) return ps;
  }
  return build(new Set(['ev', 'degerler']));
}
