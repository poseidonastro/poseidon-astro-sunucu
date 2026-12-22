import { createHash } from 'node:crypto';

import type { CompositeChart } from '../../astrology/composite.ts';
import { EN_ASPECT, EN_PLANET, EN_SIGN, houseEn } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { COMPOSITE_PAIRS, COMPOSITE_PLANETS, type CompositeTexts } from '../content/composite-content.ts';
import { genelOzetTitle, paragraphs, summaryMaxWords, summaryWriter, wordCount } from './genel-ozet.ts';

/**
 * Kompozit harita yorumu (astroloji ek kaynağı 09.2 yorum sırası): ortak odak (Güneş) ve duygusal atmosfer (Ay) → dış görünüm (Yükselen)
 * ve ortak hedef (MC) → vurgulu evler → Merkür, Venüs, Mars, Satürn (iletişim, değer, eylem, sürdürülebilir sorumluluk) → açılar.
 * Saat bilinmiyorsa Ay, evler, Yükselen ve MC yorumlanmaz. İlişki türünden bağımsız nötr metin; sonuç garanti edilmez.
 */
export const COMPOSITE_READING_VERSION = '1.0.0';
type Groups = readonly [string, string, string, string, string, string];
export const COMPOSITE_GROUPS = localized<Groups>([
  'Kompozit haritanın anlamı',
  'İlişkinin ortak odağı ve duygusal atmosferi',
  'Dış görünüm ve ortak hedefler',
  'Vurgulu yaşam alanları',
  'İletişim, değerler, eylem ve sorumluluk',
  'Kompozit açılar',
], [
  'What the composite chart means',
  'The relationship’s shared focus and emotional atmosphere',
  'Outward image and shared goals',
  'Emphasized areas of life',
  'Communication, values, action, and responsibility',
  'Composite aspects',
]);

export type CompositeSection = { readonly tur: 'cerceve' | 'not' | 'isik' | 'eksen' | 'ev' | 'gezegen' | 'aci' | 'genel-ozet' | 'kapanis'; readonly grup?: string; readonly baslik?: string; readonly metin: string; readonly paragraflar?: readonly string[] };
export type CompositeReading = { readonly bolumler: readonly CompositeSection[]; readonly surum: { readonly motor: string; readonly icerik: string; readonly yontem: string } };

const PLANET_TR = localized<Record<string, string>>({ sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton' }, EN_PLANET);
const SIGN_TR = localized<Record<string, string>>({ aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık' }, EN_SIGN);
const ASPECT_TR = localized<Record<string, string>>({ conjunction: 'Kavuşum', opposition: 'Karşıt', square: 'Kare', trine: 'Üçgen', sextile: 'Altmışlık' },
  { conjunction: 'Conjunction', opposition: 'Opposition', square: 'Square', trine: 'Trine', sextile: 'Sextile' });
/** Başlıklarda ev: "5. ev" / "5th house". */
const evAd = (h: number) => (isEn() ? houseEn(h) : `${h}. ev`);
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
  const where = (k: string) => `${SIGN_TR[body(k).sign]}${body(k).house ? ` · ${evAd(body(k).house!)}` : ''}`;
  const KOMPOZIT = L('Kompozit', 'Composite');
  const [G1, G2, G3, G4, G5, G6] = COMPOSITE_GROUPS;
  const out: CompositeSection[] = [{ tur: 'cerceve', grup: G1, metin: pick(T.cerceve) }];
  if (!c.timeKnown) out.push({ tur: 'not', grup: G1, metin: T.saatYok });

  // 1. Güneş (her zaman) ve Ay (iki saat de biliniyorsa)
  const sun = body('sun');
  out.push({ tur: 'isik', grup: G2, baslik: `${KOMPOZIT} ${PLANET_TR.sun} · ${where('sun')}`, metin: [T.gunesBurc[sun.sign], sun.house ? T.gunesEv[String(sun.house)] : null].filter(Boolean).join(' ') });
  if (c.timeKnown) {
    const moon = body('moon');
    out.push({ tur: 'isik', grup: G2, baslik: `${KOMPOZIT} ${PLANET_TR.moon} · ${where('moon')}`, metin: [T.ayBurc[moon.sign], moon.house ? T.ayEv[String(moon.house)] : null].filter(Boolean).join(' ') });
  }
  // 2. Yükselen ve MC
  if (c.angles) {
    out.push({ tur: 'eksen', grup: G3, baslik: `${KOMPOZIT} ${L('Yükselen', 'Ascendant')} · ${SIGN_TR[c.angles.ascendant.sign]}`, metin: T.yukselen[c.angles.ascendant.sign]! });
    out.push({ tur: 'eksen', grup: G3, baslik: `${KOMPOZIT} MC · ${SIGN_TR[c.angles.midheaven.sign]}`, metin: T.mc[c.angles.midheaven.sign]! });
  }
  let firstHouse: number | null = null;
  // 3. Vurgulu evler: en az iki gezegen ya da köşe evinde (1, 4, 7, 10) gezegen; çok gezegenli ve köşe evleri önce
  if (c.houses) {
    const count = new Map<number, string[]>();
    for (const b of c.bodies) if (TEN.has(b.key) && b.house) count.set(b.house, [...(count.get(b.house) ?? []), b.key]);
    const angular = (h: number) => h % 3 === 1;
    const hs = [...count.entries()].filter(([h, ps]) => ps.length >= 2 || angular(h))
      .sort((x, y) => y[1].length - x[1].length || Number(angular(y[0])) - Number(angular(x[0])) || x[0] - y[0]).slice(0, MAX_HOUSES);
    for (const [h, ps] of hs) {
      const names = ps.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((p) => PLANET_TR[p]!);
      firstHouse ??= h;
      out.push({ tur: 'ev', grup: G4, baslik: `${evAd(h)} · ${names.join(', ')}`, metin: T.evler[String(h)]! });
    }
  }
  // 4. Merkür, Venüs, Mars, Satürn: burç + (varsa) ev
  for (const p of COMPOSITE_PLANETS) {
    const b = body(p);
    const metin = [T.gezegenBurc[p]![b.sign], b.house ? T.gezegenEv[p]![String(b.house)] : null].filter(Boolean).join(' ');
    out.push({ tur: 'gezegen', grup: G5, baslik: `${KOMPOZIT} ${PLANET_TR[p]} · ${where(p)}`, metin });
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
    const ps = compositeSummary(lib, c, seedKey, aspects[0] ?? null, firstHouse);
    out.push({ tur: 'genel-ozet', baslik: genelOzetTitle(), metin: ps.join('\n\n'), paragraflar: ps });
  }
  out.push({ tur: 'kapanis', metin: pick(T.kapanis) });
  return { bolumler: out, surum: { motor: COMPOSITE_READING_VERSION, icerik: contentVersion, yontem: c.yontem } };
}

const ORD = localized<readonly string[]>(['birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci', 'altıncı', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu', 'on birinci', 'on ikinci'],
  ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th']);
const ASPECT_LOW = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' }, EN_ASPECT);
const ASPECT_IY = localized<Record<string, string>>({ conjunction: 'kavuşumu', opposition: 'karşıtı', square: 'karesi', trine: 'üçgeni', sextile: 'altmışlığı' }, EN_ASPECT);

/**
 * Kompozit Genel Özet (Genel Özet standardı): yalnız aynı yorumda gösterilen göstergelerden — Güneş (burç, ev), Ay (saat biliniyorsa),
 * Yükselen ve MC, ilk vurgulu ev, Venüs ve Satürn burçları, en dar açı. 180 kelime aşılırsa isteğe bağlı cümleler (değerler, ev)
 * en baştan hiç kurulmaz.
 */
function compositeSummary(lib: AstroLibrary, c: CompositeChart, seedKey: string, top: { a: string; b: string; type: string } | null, firstHouseNo: number | null): string[] {
  const G = lib.genelOzet;
  const K = G.kompozit as Record<string, readonly string[]>;
  const alan: Record<string, string> = { ...(lib.synastry['ev-alani'] as Record<string, string>), '5': L('keyif, yaratıcılık ve ortak eğlence', 'enjoyment, creativity, and shared fun') };
  const body = (k: string) => c.bodies.find((b) => b.key === k)!;
  const burc = (k: string) => SIGN_TR[body(k).sign]!;
  const btema = (sign: string) => (G.burc as Record<string, string>)[sign]!;
  const gtema = (p: string) => (G.gezegen as Record<string, string>)[p]!;
  // İlk vurgulu ev (başlıktan değil sayıdan: İngilizce başlık "5th house" biçimindedir)
  const firstHouse = firstHouseNo === null ? undefined : String(firstHouseNo);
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
    if (wordCount(ps) <= summaryMaxWords()) return ps;
  }
  return build(new Set(['ev', 'degerler']));
}
