import { createHash } from 'node:crypto';
import { aspectValence } from '../consistency.ts';

import type { NatalChart } from '../../astrology/natal.ts';
import { formations, type Formation } from '../../astrology/formations.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { EN_ASPECT, EN_ELEMENT, EN_MODALITY, EN_PLANET, EN_POINT, EN_SIGN, fillEn, houseEn, listEn, withThe } from '../../i18n/en.ts';
import { isEn, L, localized, runWithLocale } from '../../i18n/locale.ts';
import { ek } from '../text/suffix.ts';
import type { RulerSystem } from '../../astrology/dignities.ts';
import { dispositors, houseRulers } from '../../astrology/natal-details.ts';
import { moonPhase } from '../../astrology/advanced.ts';
import { planetShape } from '../../astrology/distribution.ts';
import { moonDayRange } from '../../astrology/moon-range.ts';
import { natalEmphasis, PLANETS, type NatalEmphasis, type Planet } from './emphasis.ts';
import { genelOzetTitle, paragraphs, summaryMaxWords, summaryWriter, wordCount } from './genel-ozet.ts';

/**
 * Doğum haritası yorumu (kurala dayalı, üretken yapay zekâ yok; Talimat 7/8).
 *
 * İki ayrı yapı (aynı metnin kısaltılmışı değil):
 * - Kısa: Güneş, Ay ve Yükselen (yalnız burç metinleri) → öne çıkan bir yerleşim → belirgin açı kalıbı (Premium'da) →
 *   güçlü ve gelişime açık temalar.
 * - Ayrıntılı (Premium): on başlık — genel karakter, Güneş-Ay-Yükselen sentezi, yerleşimler, açılar, element ve nitelik dengesi,
 *   formasyonlar, ilişki ve iletişim, meslek ve yönelim, kişisel gelişim, genel sentez.
 *
 * Tutarlılık: bütün veriler tek haritadan (aynı ayarlarla hesaplanan `chart`); açılar yalnızca haritadaki açılardan,
 * formasyonlar uygulamadaki Formasyonlar menüsüyle aynı fonksiyondan (formations), baskın element/nitelik rapordaki
 * ağırlıklardan (natalEmphasis ↔ elementsAndModalities). Bir metin (gezegen-burç, gezegen-ev, açı) aynı yorumda bir kez kullanılır.
 * Her bölüm, haritada gösterilebilecek doğrulanmış bir nesneye (`ref`) bağlanabilir; istemci bağlantıyı yeniden doğrular.
 */

export const NATAL_READING_VERSION = '0.6.0'; // 0.6.0: tek Ay fazı modeli, eşitlik dili, gerçek dispozitör döngüsü, ev tekrarı ve ton köprüsü (denetim 06.12.2026); 0.5.0: gezegen dağılım modeli; 0.4.0: K97 ek metinleri (ev yöneticileri, Ay fazı, düğüm ekseni, Chiron, dispozitör); 0.3.0: Genel Özet
export type Depth = 'kisa' | 'ayrintili';

const PLANET_TR: Record<Planet, string> = localized<Record<Planet, string>>({
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
}, EN_PLANET);
const POINT_TR: Record<string, string> = localized<Record<string, string>>({ ...PLANET_TR, ascendant: 'Yükselen', midheaven: 'MC', northNode: 'Kuzey Ay Düğümü', southNode: 'Güney Ay Düğümü', chiron: 'Chiron', lilith: 'Lilith' }, EN_POINT);
const pointTr = (k: string) => POINT_TR[k] ?? k;
const SIGN_TR: Record<string, string> = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
const ASPECT_TR: Record<string, string> = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' }, EN_ASPECT);
/** Element ve nitelik adı: anahtar Türkçe sözcüktür, ekranda isteğin dilindeki adı görünür. */
const elAd = (k: keyof typeof EN_ELEMENT): string => (isEn() ? EN_ELEMENT[k] : k);
const moAd = (k: keyof typeof EN_MODALITY): string => (isEn() ? EN_MODALITY[k] : k);
/** "7. ev" / "7th house" */
const evAd = (n: number) => L(`${n}. ev`, houseEn(n));
const PERSONAL: ReadonlySet<Planet> = new Set(['mercury', 'venus', 'mars', 'jupiter', 'saturn']);
const OUTER: ReadonlySet<Planet> = new Set(['uranus', 'neptune', 'pluto']);

/** Ayrıntılı yorumun dokuz başlığı (sıra sabit); en altta grup dışı Genel Özet bölümü gelir (eski onuncu sentez başlığının yerine). */
export const DETAILED_GROUPS = localized([
  'Haritanın genel karakteri', 'Güneş, Ay ve Yükselen sentezi', 'Gezegen ve ev yerleşimleri', 'Önemli gezegen açıları',
  'Element ve nitelik dengesi', 'Belirgin harita formasyonları', 'İlişki ve iletişim eğilimleri', 'Meslek, hedef ve yönelim',
  'Kişisel gelişim alanları',
] as const, [
  'Overall character of the chart', 'Sun, Moon, and Ascendant together', 'Planet and house placements', 'Important planetary aspects',
  'Element and modality balance', 'Notable chart patterns', 'Relationship and communication tendencies', 'Career, goals, and direction',
  'Areas of personal growth',
] as unknown as readonly ['Haritanın genel karakteri', 'Güneş, Ay ve Yükselen sentezi', 'Gezegen ve ev yerleşimleri', 'Önemli gezegen açıları', 'Element ve nitelik dengesi', 'Belirgin harita formasyonları', 'İlişki ve iletişim eğilimleri', 'Meslek, hedef ve yönelim', 'Kişisel gelişim alanları']);
export const SHORT_GROUPS: readonly [string, string, string, string] = localized<readonly [string, string, string, string]>(['Güneş, Ay ve Yükselen', 'Öne çıkan yerleşim', 'Belirgin açı kalıbı', 'Güçlü ve gelişime açık temalar'], ['Sun, Moon, and Ascendant', 'Prominent placement', 'Notable aspect pattern', 'Strengths and themes open to growth']);

/** Haritada gösterilebilecek nesne. İstemci, haritada gerçekten bulunduğunu yeniden doğrular. */
export type ReadingRef =
  | { readonly tur: 'noktalar'; readonly anahtarlar: readonly string[] }
  | { readonly tur: 'aci'; readonly a: string; readonly b: string; readonly aci: string }
  | { readonly tur: 'formasyon'; readonly formasyon: string; readonly gezegenler: readonly string[]; readonly odak?: string };

export type NatalSection = {
  readonly tur: 'cerceve' | 'buyuk-uclu' | 'yonetici' | 'yerlesim' | 'aci' | 'denge' | 'formasyon' | 'iliski' | 'meslek' | 'gelisim' | 'genel-ozet' | 'not' | 'kapanis';
  /** Yalnız 'genel-ozet': 2–3 paragraf (metin = paragraflar "

" ile birleşik; eski istemciler için). */
  readonly paragraflar?: readonly string[];
  /** Bölümün ait olduğu ana başlık (kısa: SHORT_GROUPS, ayrıntılı: DETAILED_GROUPS). */
  readonly grup?: string;
  readonly baslik?: string;
  readonly metin: string;
  readonly ref?: ReadingRef;
};
export type NatalReading = {
  readonly derinlik: Depth;
  readonly bolumler: readonly NatalSection[];
  readonly surum: { readonly motor: string; readonly icerik: string; readonly vurgu: string };
};

const listIle = (xs: readonly string[]) => isEn() ? listEn(xs) : (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ile ${xs[xs.length - 1]}`);
const list = (xs: readonly string[]) => isEn() ? listEn(xs) : (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}`);
const SIGN_ORDER: readonly string[] = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];
const NODE_AXES = ['koc-terazi', 'boga-akrep', 'ikizler-yay', 'yengec-oglak', 'aslan-kova', 'basak-balik'] as const;
const PATTERNS = new Set(['buyuk-ucgen', 't-kare', 'buyuk-hac', 'yod', 'ucurtma', 'mistik-dikdortgen', 'kucuk-ucgen']);
const FORMATION_TR: Record<string, string> = localized<Record<string, string>>({
  'buyuk-ucgen': 'Büyük üçgen', 't-kare': 'T-kare', 'buyuk-hac': 'Büyük haç', yod: 'Yod', ucurtma: 'Uçurtma', 'mistik-dikdortgen': 'Mistik dikdörtgen', 'kucuk-ucgen': 'Küçük üçgen',
}, { 'buyuk-ucgen': 'Grand trine', 't-kare': 'T-square', 'buyuk-hac': 'Grand cross', yod: 'Yod', ucurtma: 'Kite', 'mistik-dikdortgen': 'Mystic rectangle', 'kucuk-ucgen': 'Minor grand trine' });

export function interpretNatal(
  lib: AstroLibrary,
  chart: NatalChart,
  depth: Depth,
  opts: { readonly rulerSystem?: RulerSystem; readonly premium?: boolean } = {},
): NatalReading {
  const e = natalEmphasis(chart, opts);
  const S = lib.summary;
  const premium = opts.premium ?? depth === 'ayrintili';
  const seed = createHash('sha256').update([NATAL_READING_VERSION, lib.version, chart.utc, String(chart.timeKnown), depth].join('|')).digest();
  let salt = 0;
  const pick = (v: readonly string[]) => v[seed[salt++ % seed.length]! % v.length]!;
  const fill = (tpl: string, vars: Record<string, string>) => {
    const get = (k: string) => {
      const v = vars[k];
      if (v === undefined) throw new Error(`Kalıpta eksik değişken: ${k}`);
      return v;
    };
    return isEn() ? fillEn(tpl, get) : tpl.replace(/\{(\w+)(?::(in))?\}/g, (_, k: string, cs?: string) => (cs === 'in' ? ek(get(k), 'genitive') : get(k)));
  };
  const placement = (p: Planet) => e.placements.find((x) => x.planet === p)!;
  const signs = lib.planetSign as Record<Planet, Record<string, string>>;
  const houses = lib.planetHouse as Record<Planet, Record<string, string>>;
  // Aynı metin bir yorumda bir kez: gezegen-burç, gezegen-ev ve açı metinleri kullanıldıkça işaretlenir.
  const used = new Set<string>();
  const take = (key: string, text: string | null | undefined): string | null => {
    if (!text || used.has(key)) return null;
    used.add(key);
    return text;
  };
  const signText = (p: Planet) => take(`burc:${p}`, signs[p][placement(p).sign]);
  // Bir yorumda aynı evin konusu kaç kez anlatıldı (denetim 06.12.2026: H5'te 8. ev teması 7–8 bölümde ayrı ayrı anlatılıyordu).
  const houseSeen = new Map<number, number>();
  const seeHouse = (h: number) => houseSeen.set(h, (houseSeen.get(h) ?? 0) + 1);
  const houseText = (p: Planet) => {
    const h = placement(p).house;
    const t = h ? take(`ev:${p}`, houses[p][String(h)]) : null;
    if (t && h) seeHouse(h);
    return t;
  };
  // Burç ve ev metni birbirine ters tonda ise (ör. "ölçülü" burç + "konuşkanlık" evi) iki eğilimi bağlayan kısa bir cümle eklenir;
  // metinler bağımsız yazıldığı için art arda gelince çelişki gibi okunuyordu (denetim 06.12.2026).
  const signHouse = (p: Planet) => signHouseAfter(p, signText(p)) ?? '';
  const signHouseAfter = (p: Planet, st: string | null) => {
    const ht = houseText(p);
    const bridge = st && ht && X && clash(p) ? pickNext(X.evKarsitlik) : null;
    return join(st, ht, bridge) || null;
  };
  /** Ton karşıtlığı her iki dilde Türkçe metinden okunur: aynı harita iki dilde aynı bölümleri verir. */
  const clash = (p: Planet) => runWithLocale('tr', () => {
    const pl = placement(p);
    return !!pl.house && toneClash((lib.planetSign as Record<Planet, Record<string, string>>)[p][pl.sign]!, (lib.planetHouse as Record<Planet, Record<string, string>>)[p][String(pl.house)]!);
  });
  /** Ev konusu yorumda zaten ≥ 2 kez anlatıldıysa ev yöneticisi / Chiron bölümü uzun ev metni yerine kısa bağlantı cümlesi kullanır. */
  const houseOnce = (h: number, full: string, konu: string) => {
    const seen = houseSeen.get(h) ?? 0;
    seeHouse(h);
    return seen >= 2 && X ? fill(pickNext(X.evTekrar), { ev: String(h), konu }) : full;
  };
  const title = (p: Planet) => `${PLANET_TR[p]} · ${SIGN_TR[placement(p).sign]}${placement(p).house ? ` · ${evAd(placement(p).house!)}` : ''}`;
  const pts = (...keys: string[]): ReadingRef => ({ tur: 'noktalar', anahtarlar: keys });
  const join = (...xs: Array<string | null | undefined>) => xs.filter(Boolean).join(' ');
  // Aynı kalıp listesinden art arda seçimde farklı varyant (ör. iki yığılma cümlesi aynı paragrafta aynen tekrar etmesin)
  const lastPick = new Map<readonly string[], number>();
  const pickNext = (v: readonly string[]) => {
    const prev = lastPick.get(v);
    const i = prev === undefined ? seed[salt++ % seed.length]! % v.length : (prev + 1) % v.length;
    lastPick.set(v, i);
    return v[i]!;
  };
  // Saatsiz harita notu: Ay gün içinde gerçekten burç değiştiriyorsa "değişmiş olabilir", değiştirmiyorsa sabit kaldığı söylenir
  // (denetim 06.12.2026: kalıp, Ay gün boyu aynı burçtayken de "değişmiş olabilir" diyordu).
  const noTimeNote = () => (moonDayRange(chart)?.burcDegisiyor === false ? pick(S['saat-bilinmiyor-ay-sabit']) : pick(S['saat-bilinmiyor']));
  // Eşitlikte "baskın" denmez (denetim 06.12.2026; emphasis.dominantElements/dominantModalities)
  const G0 = lib.genelOzet;
  const elementText = () => e.dominantElements.length > 1
    ? fill(pick(S['element-esit']), { elementler: list(e.dominantElements.map(elAd)), temalar: listIle(e.dominantElements.map((x) => G0.element[x])) })
    : S['element-baskin'][e.dominantElement];
  const modalityText = () => e.dominantModalities.length > 1
    ? fill(pick(S['nitelik-esit']), { nitelikler: list(e.dominantModalities.map(moAd)), temalar: listIle(e.dominantModalities.map((x) => G0.nitelik[x])) })
    : S['nitelik-baskin'][e.dominantModality];

  const isPlanet = (k: string): k is Planet => (PLANETS as readonly string[]).includes(k);
  // Saat bilinmiyorsa Ay gün içinde ~13° yol alır: Ay açıları güvenilir değildir, yorumlanmaz.
  const reliable = (x: { a: string; b: string }) => chart.timeKnown || (x.a !== 'moon' && x.b !== 'moon');
  const shortMode = depth === 'kisa';
  const planetAspects = e.aspects.filter((x) => isPlanet(x.a) && isPlanet(x.b) && reliable(x));
  const aspectSection = (a: { a: string; b: string; type: string }, tur: NatalSection['tur'], grup: string): NatalSection | null => {
    const [p1, p2] = [a.a as Planet, a.b as Planet].sort((x, y) => PLANETS.indexOf(x) - PLANETS.indexOf(y));
    const kind = aspectValence(a.type); // tek kaynak
    const pairTexts = (lib.aspects as Record<string, Record<'kavusum' | 'uyumlu' | 'zorlayici', string>>)[`${p1}-${p2}`]!;
    const text = take(`aci:${p1}-${p2}`, pairTexts[kind]);
    if (!text) return null;
    // K97: açı türünün kendi işlevi (kare ≠ karşıt, üçgen ≠ altmışlık); ayrıntılı yorumda her tür için bir kez
    const typeTexts = lib.natalEk && !shortMode ? (lib.natalEk.aciTuru as Record<string, readonly string[]>)[a.type] : undefined;
    const typeNote = typeTexts ? take(`aci-turu:${a.type}`, pick(typeTexts)) : null;
    return { tur, grup, baslik: `${PLANET_TR[p1!]} – ${PLANET_TR[p2!]} · ${ASPECT_TR[a.type] ?? a.type}`, metin: join(text, typeNote), ref: { tur: 'aci', a: a.a, b: a.b, aci: a.type } };
  };
  // Açı kalıpları (stelyum hariç): Formasyonlar menüsüyle aynı hesap. Saat bilinmiyorsa Ay'lı ve eksenli kalıplar yorumlanmaz.
  const patterns = formations(chart).filter((f) => PATTERNS.has(f.tur) && f.gezegenler.every((g) => isPlanet(g) && (chart.timeKnown || g !== 'moon')));
  const formationSection = (f: Formation, grup: string): NatalSection => {
    const extra = new Set((f as { ekGezegenler?: readonly string[] }).ekGezegenler ?? []);
    const core = f.koseler?.length ? f.koseler.map((k) => k[0]!) : f.gezegenler.filter((g) => !extra.has(g));
    const vars: Record<string, string> = { gezegenler: list(core.map(pointTr)), odak: f.odak ? pointTr(f.odak) : '' };
    return {
      tur: 'formasyon', grup,
      baslik: `${FORMATION_TR[f.tur] ?? f.tur}${f.odak ? ` · ${L(`${pointTr(f.odak)} odaklı`, `focus on ${withThe(pointTr(f.odak))}`)}` : ''}`,
      metin: fill(pick((S.formasyon as Record<string, readonly string[]>)[f.tur]!), vars),
      ref: { tur: 'formasyon', formasyon: f.tur, gezegenler: [...f.gezegenler], ...(f.odak ? { odak: f.odak } : {}) },
    };
  };

  const out: NatalSection[] = [{ tur: 'cerceve', metin: pick(S.cerceve) }];

  if (depth === 'kisa') {
    // 1. Güneş, Ay ve Yükselen: yalnızca burç metinleri (ev ayrıntısı Ayrıntılı yorumda).
    const g1 = SHORT_GROUPS[0];
    for (const p of ['sun', 'moon'] as const) out.push({ tur: 'buyuk-uclu', grup: g1, baslik: `${PLANET_TR[p]} · ${SIGN_TR[placement(p).sign]}`, metin: signText(p)!, ref: pts(p) });
    if (e.ascendant) out.push({ tur: 'buyuk-uclu', grup: g1, baslik: `${POINT_TR.ascendant} · ${SIGN_TR[e.ascendant]}`, metin: lib.ascendant[e.ascendant], ref: pts('ascendant') });
    else out.push({ tur: 'not', grup: g1, metin: noTimeNote() });
    // 2. Öne çıkan yerleşim: Güneş ve Ay dışında en yüksek puanlı kişisel/sosyal gezegen.
    const top = e.placements.find((x) => x.planet !== 'sun' && x.planet !== 'moon' && !OUTER.has(x.planet));
    if (top) out.push({ tur: 'yerlesim', grup: SHORT_GROUPS[1], baslik: title(top.planet), metin: signText(top.planet)!, ref: pts(top.planet) });
    // 3. Belirgin açı kalıbı (formasyonlar Premium; ücretsiz kısa yorumda gösterilmez).
    if (premium && patterns[0]) out.push(formationSection(patterns[0], SHORT_GROUPS[2]));
    // 4. Güçlü ve gelişime açık temalar.
    out.push({ tur: 'denge', grup: SHORT_GROUPS[3], baslik: L('Element dengesi', 'Element balance'), metin: join(elementText(), e.lackingElements[0] ? S['element-eksik'][e.lackingElements[0]] : null) });
    // Sıra: Premium notu → Genel Özet → kapanış uyarısı (özet yorumun en altında; not özetin altında kalmaz)
    if (!premium) out.push({ tur: 'not', metin: pick(S['premium-not']) });
    out.push(natalSummary(lib, chart, e, out, depth));
    out.push({ tur: 'kapanis', metin: pick(S.kapanis) });
    return { derinlik: depth, bolumler: out, surum: { motor: NATAL_READING_VERSION, icerik: lib.version, vurgu: e.version } };
  }

  const [G1, G2, G3, G4, G5, G6, G7, G8, G9] = DETAILED_GROUPS;
  const ruler = e.chartRuler?.planet ?? null;
  // K97 ek metinleri (natal-ek.json): mevcut bölümlerin metni değişmez; yalnız ayrıntılı yoruma ek cümle ve bölüm eklenir.
  const X = lib.natalEk;
  const sys = opts.rulerSystem ?? 'modern';
  const rulers = X ? houseRulers(chart, sys) : null;
  const rulerOfHouse = (h: number) => rulers?.find((r) => r.ev === h)?.secilenYonetici ?? null;
  const body = (k: string) => chart.bodies.find((b) => b.key === k) ?? null;

  // 1. Genel karakter: harita yöneticisi + nitelik + yarımküre
  if (e.chartRuler) {
    const r = e.chartRuler;
    const intro = fill(pick(S['harita-yoneticisi']), { gezegen: PLANET_TR[r.planet], burc: SIGN_TR[r.sign]!, ev: r.house ? L(`, ${r.house}. evde`, ` in your ${houseEn(r.house)}`) : '' });
    const extra = r.planet === 'sun' || r.planet === 'moon' ? null : signText(r.planet);
    const evEk = X && r.house ? houseOnce(r.house, X.yoneticiEv[String(r.house)]!, L('harita yöneticisinin teması', 'the theme of the chart ruler')) : null;
    out.push({ tur: 'yonetici', grup: G1, baslik: `${L('Harita yöneticisi', 'Chart ruler')} · ${PLANET_TR[r.planet]}`, metin: join(intro, evEk, extra), ref: pts(r.planet) });
  }
  // Dispozitör zinciri (K97): tek son dispozitör, karşılıklı ağırlama ya da döngü (veri: natal-details.dispositors)
  if (X) {
    const d = dispositors(chart, sys);
    const t = d.sonDispozitor
      ? fill(pick(X.dispozitor.son), { gezegen: PLANET_TR[d.sonDispozitor] })
      : d.karsilikliAgirlama.length
        ? fill(pick(X.dispozitor.karsilikli), { a: PLANET_TR[d.karsilikliAgirlama[0]![0]], b: PLANET_TR[d.karsilikliAgirlama[0]![1]] })
        // Birden çok gezegen kendi burcundaysa her biri kendi zincirinin son durağıdır: ayrı son dispozitörler, döngü DEĞİL
        // (denetim 06.12.2026: bu durumda "kendi içinde dönen bir halka" deniyordu). Döngü metni yalnız gerçek döngüde (≥ 3 gezegen
        // birbirinin burcunda zincir kurup kendine dönüyorsa; iki gezegenlik döngü karşılıklı ağırlamadır).
        : d.kendiBurcunda.length > 1 ? fill(pick(X.dispozitor.coklu), { gezegenler: list(d.kendiBurcunda.map((p) => PLANET_TR[p])) })
        : dispositorCycle(d.tablo) ? fill(pick(X.dispozitor.dongu), { gezegenler: list(dispositorCycle(d.tablo)!.map((p) => PLANET_TR[p])) }) : null;
    if (t) out.push({ tur: 'denge', grup: G1, baslik: L('Dispozitör zinciri', 'Dispositor chain'), metin: t });
  }
  const tone = [modalityText()];
  if (e.hemisphere && Math.abs(e.hemisphere.below - e.hemisphere.above) >= 4) tone.push(pick(e.hemisphere.below > e.hemisphere.above ? S['yarimkure-alt'] : S['yarimkure-ust']));
  out.push({ tur: 'denge', grup: G1, baslik: L('Genel ton', 'Overall tone'), metin: tone.join(' ') });

  // 2. Güneş, Ay ve Yükselen
  for (const p of ['sun', 'moon'] as const) out.push({ tur: 'buyuk-uclu', grup: G2, baslik: title(p), metin: signHouse(p), ref: pts(p) });
  if (e.ascendant) out.push({ tur: 'buyuk-uclu', grup: G2, baslik: `${POINT_TR.ascendant} · ${SIGN_TR[e.ascendant]}`, metin: lib.ascendant[e.ascendant], ref: pts('ascendant') });
  else out.push({ tur: 'not', grup: G2, metin: noTimeNote() });
  // Doğum Ay fazı (K97; ayrı sembolik model): saat bilinmiyorsa Ay gün içinde ~13° yol alır, faz değişebilir → yalnız saat biliniyorsa.
  if (X && chart.timeKnown) {
    // Tek faz modeli (advanced.moonPhase → progression-engine.phaseOf) ve tek ad sözlüğü: İlerletilmiş Ay bölümüyle aynı faz ve ad.
    const f = moonPhase(chart, new Date(chart.utc));
    out.push({ tur: 'buyuk-uclu', grup: G2, baslik: `${L('Doğum Ay fazı', 'Birth Moon phase')} · ${f.ad}`, metin: X.ayFazi[f.faz], ref: pts('moon') });
  }

  // 3. Öne çıkan yerleşimler: Güneş, Ay, yönetici ile "İlişki ve iletişim"e ayrılan Venüs ve Merkür dışında en yüksek üç
  // (en fazla bir dış gezegen: metinleri "kuşak teması" vurgusu taşır, art arda gelirse tekrar gibi okunur).
  // Saat bilinmiyorsa MC yok: Satürn "Meslek, hedef ve yönelim" başlığına ayrılır.
  const reserved = new Set<Planet>(['sun', 'moon', 'venus', 'mercury', ...(ruler ? [ruler] : []), ...(chart.angles ? [] : ['saturn' as const])]);
  let outerUsed = false;
  const featured = e.placements.filter((x) => {
    if (reserved.has(x.planet)) return false;
    if (OUTER.has(x.planet)) {
      if (outerUsed) return false;
      outerUsed = true;
    }
    return true;
  }).slice(0, 3);
  for (const pl of featured) {
    const st = signText(pl.planet);
    const parts = [signHouseAfter(pl.planet, st)];
    // Gezegen–burç metni asaleti zaten anıyorsa (ör. "kendi yönettiği burçtadır") not tekrarlanmaz.
    const stTr = st ? runWithLocale('tr', () => (lib.planetSign as Record<Planet, Record<string, string>>)[pl.planet][pl.sign] ?? '') : '';
    if (pl.dignity && !/yönettiği|yöneticisi olduğu|yönetici(si)? olarak|yüceldiği|yücelim|zararında|zararda|düşüşünde|düşüşte/.test(stTr)) parts.push(fill(pick(S.asalet[pl.dignity]), { gezegen: PLANET_TR[pl.planet] }));
    if (pl.retrograde && PERSONAL.has(pl.planet)) parts.push(fill(pick(S['geri-hareket']), { gezegen: PLANET_TR[pl.planet] }));
    const metin = join(...parts);
    if (metin) out.push({ tur: 'yerlesim', grup: G3, baslik: title(pl.planet), metin, ref: pts(pl.planet) });
  }

  // 4. Önemli açılar (en yüksek puanlı üç gezegen çifti)
  const mainAspects = planetAspects.slice(0, 3);
  for (const a of mainAspects) {
    const sec = aspectSection(a, 'aci', G4);
    if (sec) out.push(sec);
  }

  // 5. Element ve nitelik dengesi: baskın element + yığılmalar (nitelik "Genel karakter"de, eksik element "Kişisel gelişim"de)
  const balance = [elementText()];
  for (const st of e.stelliums) {
    const yer = st.kind === 'burc' ? L(`${SIGN_TR[st.where]} burcunda`, `in ${SIGN_TR[st.where]}`) : L(`${st.where}. evde`, `in your ${houseEn(st.where)}`);
    balance.push(fill(pickNext(S.yigilma), { gezegenler: list(st.planets.map((p) => PLANET_TR[p])), yer }));
  }
  out.push({ tur: 'denge', grup: G5, baslik: L('Element ve nitelik dengesi', 'Element and modality balance'), metin: balance.join(' ') });

  // 6. Belirgin formasyonlar (yalnızca haritada bulunanlar)
  for (const f of patterns) out.push(formationSection(f, G6));
  // Gezegen dağılım modeli (ek kaynak 06.1A): açı kalıplarından sonra (kaynak: kalıpların yorum önceliği daha yüksek).
  // Saat bilinmiyorsa ya da birden çok model / hiçbir model uymuyorsa bölüm yok.
  const shape = X?.dagilim ? planetShape(chart) : null;
  if (X?.dagilim && shape?.model) {
    const D = X.dagilim;
    const parts = [pick(D.modeller[shape.model])];
    const odakT = (D.odak as Record<string, readonly string[]>)[shape.model];
    if (odakT && shape.odak[0] && shape.odakEv) {
      const [g1, g2] = shape.odak;
      parts.push(fill(pick(odakT), {
        gezegen: g2 ? L(`${PLANET_TR[g1!]} (${PLANET_TR[g2]} ile yakın kavuşumda)`, `${PLANET_TR[g1!]} (closely conjunct ${withThe(PLANET_TR[g2])})`) : PLANET_TR[g1!],
        gezegenTema: lib.genelOzet.gezegen[g1!], ev: String(shape.odakEv), evTema: D.evTema[String(shape.odakEv)]!,
      }));
    }
    out.push({ tur: 'denge', grup: G6, baslik: `${L('Gezegen dağılımı', 'Planetary distribution')} · ${SHAPE_TR[shape.model]}${shape.odak[0] ? ` · ${PLANET_TR[shape.odak[0]]}` : ''}`, metin: parts.join(' '), ...(shape.odak[0] ? { ref: pts(...shape.odak) } : {}) });
  }

  // 7. İlişki ve iletişim: Venüs ve Merkür (yönetici olarak kullanıldıysa yalnızca kalan metinler)
  for (const p of ['venus', 'mercury'] as const) {
    const metin = signHouse(p);
    if (metin) out.push({ tur: 'iliski', grup: G7, baslik: title(p), metin, ref: pts(p) });
  }
  // 7. ev yöneticisi (K97): ortaklık temasının hangi yaşam alanıyla bağlandığı
  const r7 = rulerOfHouse(7);
  if (X && r7?.ev) out.push({ tur: 'iliski', grup: G7, baslik: `${L('7. ev yöneticisi', '7th house ruler')} · ${PLANET_TR[r7.gezegen]} · ${evAd(r7.ev)}`, metin: houseOnce(r7.ev, X.iliskiYoneticiEv[String(r7.ev)]!, L('ortaklık ve yakın ilişkiler teması', 'the theme of partnership and close relationships')), ref: pts(r7.gezegen) });

  // 8. Meslek, hedef ve yönelim: MC burcu + 10. evdeki gezegenlerin kullanılmamış ev metinleri (saat bilinmiyorsa Satürn)
  if (chart.angles) {
    const mc = chart.angles.midheaven.sign;
    out.push({ tur: 'meslek', grup: G8, baslik: `${L('Tepe Noktası (MC)', 'Midheaven (MC)')} · ${SIGN_TR[mc]}`, metin: (S.mc as Record<string, string>)[mc]!, ref: pts('midheaven') });
    for (const pl of e.placements.filter((x) => x.house === 10)) {
      const t = houseText(pl.planet);
      if (t) out.push({ tur: 'meslek', grup: G8, baslik: title(pl.planet), metin: t, ref: pts(pl.planet) });
    }
    // 10. ev yöneticisi (K97): meslek ve kamusal rol temasının bağlandığı alan
    const r10 = rulerOfHouse(10);
    if (X && r10?.ev) out.push({ tur: 'meslek', grup: G8, baslik: `${L('10. ev yöneticisi', '10th house ruler')} · ${PLANET_TR[r10.gezegen]} · ${evAd(r10.ev)}`, metin: houseOnce(r10.ev, X.meslekYoneticiEv[String(r10.ev)]!, L('meslek ve toplumsal rol teması', 'the theme of career and public role')), ref: pts(r10.gezegen) });
  } else {
    const t = signHouse('saturn');
    if (t) out.push({ tur: 'meslek', grup: G8, baslik: title('saturn'), metin: t, ref: pts('saturn') });
  }

  // 9. Kişisel gelişim: eksik elementler + yukarıda yorumlanmamış en güçlü zorlayıcı açı
  const growth = e.lackingElements.map((el) => S['element-eksik'][el]);
  if (growth.length) out.push({ tur: 'gelisim', grup: G9, baslik: L('Az temsil edilen element', 'Lightly represented element'), metin: growth.join(' ') });
  const hard = planetAspects.find((a) => !mainAspects.includes(a) && aspectValence(a.type) === 'zorlayici');
  if (hard) {
    const sec = aspectSection(hard, 'gelisim', G9);
    if (sec) out.push(sec);
  }

  // Ay düğümleri ekseni ve Chiron (K97): gelişim yönü ve alışılmış örüntü dili; kader ya da kesin olay dili yok
  if (X) {
    const nn = body('northNode');
    if (nn) {
      let t: string | null = null;
      if (nn.house) {
        const lo = ((nn.house - 1) % 6) + 1;
        t = X.dugumEksen[`${lo}-${lo + 6}` as keyof typeof X.dugumEksen][nn.house <= 6 ? 'kuzeyIlk' : 'kuzeyIkinci'];
      } else {
        const i = SIGN_ORDER.indexOf(nn.sign);
        if (i >= 0) t = X.dugumBurc[NODE_AXES[i % 6]!][i < 6 ? 'kuzeyIlk' : 'kuzeyIkinci'];
      }
      if (t) out.push({ tur: 'gelisim', grup: G9, baslik: `${POINT_TR.northNode} · ${SIGN_TR[nn.sign]!}${nn.house ? ` · ${evAd(nn.house)}` : ''}`, metin: t, ref: pts('northNode') });
    }
    const ch = body('chiron');
    if (ch?.house) out.push({ tur: 'gelisim', grup: G9, baslik: `Chiron · ${SIGN_TR[ch.sign]!} · ${evAd(ch.house)}`, metin: houseOnce(ch.house, X.kironEv[String(ch.house)]!, L("Chiron'un simgelediği kırılganlık ve iyileşme teması", 'the theme of vulnerability and healing symbolized by Chiron')), ref: pts('chiron') });
  }

  // 10. Genel Özet: sayfadaki bölümlerin sentezi (eski onuncu sentez başlığının yerine)
  out.push(natalSummary(lib, chart, e, out, depth));

  out.push({ tur: 'kapanis', metin: pick(S.kapanis) });
  return { derinlik: depth, bolumler: out, surum: { motor: NATAL_READING_VERSION, icerik: lib.version, vurgu: e.version } };
}

/**
 * Gezegen-burç ve gezegen-ev metinleri bağımsız yazıldı; tonları ters düştüğünde (bir yanda ölçülü/mesafeli, öbür yanda
 * konuşkan/sıcak bağlanma) art arda okununca çelişki gibi görünür. Basit sözcük taraması: yalnız açıkça ters tonlu çiftleri yakalar.
 */
const RESERVED = /ölçülü|mesafe|temkin|çekingen|içe dönük|ciddi|sessiz|gözlemle|kontrollü|ketum|soğukkanlı|serinkanlı/;
const EXPRESSIVE = /konuşkan|coşku|dışa dönük|bağlanma|kendiliğinden|hızlı düşünme|rahatlık arayışı|gösteriş|neşe|spontan|sahne/;
export const toneClash = (signT: string, houseT: string) => {
  const [sr, se, hr, he] = [RESERVED.test(signT), EXPRESSIVE.test(signT), RESERVED.test(houseT), EXPRESSIVE.test(houseT)];
  return (sr && !se && he && !hr) || (se && !sr && hr && !he);
};

/** Dispozitör tablosunda ≥ 3 gezegenlik gerçek döngü (A→B→C→A; kendi burcunda gezegen ve karşılıklı ağırlama değil). Yoksa null. */
export function dispositorCycle(tablo: ReadonlyArray<{ readonly gezegen: string; readonly yonetici: string }>): Planet[] | null {
  const next = new Map(tablo.map((t) => [t.gezegen, t.yonetici]));
  for (const t of tablo) {
    const path: string[] = [];
    let cur: string | undefined = t.gezegen;
    while (cur && !path.includes(cur)) {
      path.push(cur);
      cur = next.get(cur);
    }
    if (!cur) continue;
    const cyc = path.slice(path.indexOf(cur));
    if (cyc.length >= 3) return [...cyc].sort((a, b) => PLANETS.indexOf(a as Planet) - PLANETS.indexOf(b as Planet)) as Planet[];
  }
  return null;
}

const SHAPE_TR: Record<string, string> = localized<Record<string, string>>({ daginik: 'Dağınık', kase: 'Kase', kova: 'Kova', lokomotif: 'Lokomotif', tahterevalli: 'Tahterevalli', demet: 'Demet', yelpaze: 'Yelpaze', sacayak: 'Sacayak' }, { daginik: 'Splash', kase: 'Bowl', kova: 'Bucket', lokomotif: 'Locomotive', tahterevalli: 'Seesaw', demet: 'Bundle', yelpaze: 'Fan', sacayak: 'Splay' });
const VALENCE_TR = ASPECT_TR;

/**
 * Doğum haritası Genel Özeti: yalnız aynı yorumda gösterilen bölümlerden (out) kurulur — kısa yorumda nitelik ve açı yoksa
 * özette de yoktur; Premium'a özel formasyon ücretsiz özette geçmez (formasyon bölümü yoksa anılmaz).
 */
function natalSummary(lib: AstroLibrary, chart: NatalChart, e: NatalEmphasis, out: readonly NatalSection[], depth: Depth): NatalSection {
  const G = lib.genelOzet;
  const N = G.natal;
  const sign = (p: string) => e.placements.find((x) => x.planet === p)!.sign;
  const shown = (pred: (s: NatalSection) => boolean) => out.filter(pred);
  type Opt = 'form' | 'yer' | 'mc' | 'lack';
  // İki geçişli kırpma (denetçi N4): 180 kelime aşılırsa düşecek cümle en baştan hiç kurulmaz; böylece sonraki cümleler
  // anılmamış bir temaya "aynı temalar", "aynı vurgu" diye gönderme yapmaz.
  const build = (skip: ReadonlySet<Opt>) => {
  const w = summaryWriter(['natal', chart.utc, String(chart.timeKnown), depth]);
  // Bir gezegenin teması özette yalnız ilk geçişte yazılır; sonraki geçişlerde yalnız adı (denetçi N1)
  const themed = new Set<string>();
  const theme = (p: string) => (themed.add(p), G.gezegen[p as Planet]);

  // 1. paragraf: Güneş, Ay, Yükselen + element (ve ayrıntılıda nitelik)
  // Eşitlikte (ör. ateş = hava, öncü = sabit = değişken) "baskın" denmez; eşit ağırlık dili kullanılır.
  const elTie = e.dominantElements.length > 1;
  const elVars = elTie
    ? { element: list(e.dominantElements.map(elAd)), elementTema: listIle(e.dominantElements.map((x) => G.element[x])) }
    : { element: elAd(e.dominantElement), elementTema: G.element[e.dominantElement] };
  const dengeCumlesi = () => {
    const moTie = e.dominantModalities.length > 1;
    if (!elTie && !moTie) return w.say(N.denge, { ...elVars, nitelik: moAd(e.dominantModality), nitelikTema: G.nitelik[e.dominantModality] });
    const elS = elTie ? w.say(N['denge-esit'], elVars) : w.say(N['denge-kisa'], elVars);
    const moS = moTie
      ? w.say(N['nitelik-esit'], { nitelik: list(e.dominantModalities.map(moAd)), nitelikTema: listIle(e.dominantModalities.map((x) => G.nitelik[x])) })
      : w.say(N['nitelik-tek'], { nitelik: moAd(e.dominantModality), nitelikTema: G.nitelik[e.dominantModality] });
    return `${elS} ${moS}`;
  };
  const p1 = [
    // Güneş ile Ay (ya da Yükselen) aynı burçtaysa aynı tema ifadesi iki kez geçmez
    sign('sun') === sign('moon')
      ? w.say(N['giris-ayni'], { burc: SIGN_TR[sign('sun')]!, tema: G.burc[sign('sun') as keyof typeof G.burc] })
      : w.say(N.giris, { gunesBurc: SIGN_TR[sign('sun')]!, gunesTema: G.burc[sign('sun') as keyof typeof G.burc], ayBurc: SIGN_TR[sign('moon')]!, ayTema: G.burc[sign('moon') as keyof typeof G.burc] }),
    !e.ascendant ? w.say(N['saat-yok'])
      : e.ascendant === sign('sun') || e.ascendant === sign('moon') ? w.say(N['yukselen-ayni'], { burc: SIGN_TR[e.ascendant]! })
      : w.say(N.yukselen, { burc: SIGN_TR[e.ascendant]!, tema: G.burc[e.ascendant as keyof typeof G.burc] }),
    depth === 'ayrintili' ? dengeCumlesi() : w.say(elTie ? N['denge-esit'] : N['denge-kisa'], elVars),
  ];

  // 2. paragraf: yönetici / öne çıkan yerleşim, destekleyici ve zorlayıcı açı, formasyon (yalnız sayfada gösterilenler)
  const p2: Array<string | null> = [];
  const yonetici = shown((s) => s.tur === 'yonetici')[0] && e.chartRuler ? e.chartRuler.planet : null;
  if (yonetici) p2.push(w.say(N.yonetici, { gezegen: PLANET_TR[yonetici], tema: theme(yonetici) }));
  const yer = shown((s) => s.tur === 'yerlesim' && s.ref?.tur === 'noktalar')[0];
  const yerP = yer && yer.ref?.tur === 'noktalar' ? (yer.ref.anahtarlar[0] as Planet) : null;
  // Tema ifadesi bir kez: Güneş, Ay ya da Yükselen ile aynı burçtaki yerleşim ve MC, burç temasını yeniden yazmaz
  const usedSigns = new Set<string>([sign('sun'), sign('moon'), ...(e.ascendant ? [e.ascendant] : [])]);
  const firstWord = (x: string) => x.split(/[ ,]/)[0];
  const sameStart = yerP ? runWithLocale('tr', () => firstWord(lib.genelOzet.gezegen[yerP]) === firstWord(lib.genelOzet.burc[sign(yerP) as keyof typeof G.burc])) : false;
  const yerS = !skip.has('yer') && yerP && yerP !== yonetici ? w.say(usedSigns.has(sign(yerP)) ? N['yerlesim-ayni'] : sameStart ? N['yerlesim-ortak'] : N.yerlesim, { gezegen: PLANET_TR[yerP], burc: SIGN_TR[sign(yerP)]!, gezegenTema: theme(yerP), burcTema: G.burc[sign(yerP) as keyof typeof G.burc] }) : null;
  p2.push(yerS);
  const aspects = shown((s) => s.ref?.tur === 'aci').map((s) => s.ref as Extract<ReadingRef, { tur: 'aci' }>);
  /** Açı cümlesi: iki gezegenin teması da yeniyse tam kalıp; biri yeniyse "-tek" (yalnız onun teması); ikisi de anıldıysa "-yalin". */
  const aspectSay = (fam: 'destek' | 'kavusum' | 'zorlayici', x: { a: string; b: string; aci: string }) => {
    const base = { a: PLANET_TR[x.a as Planet], b: PLANET_TR[x.b as Planet], aci: VALENCE_TR[x.aci] ?? x.aci };
    const freshA = !themed.has(x.a), freshB = !themed.has(x.b);
    if (freshA && freshB) return w.say(N[fam], { ...base, temaA: theme(x.a), temaB: theme(x.b) });
    if (freshA || freshB) return w.say(N[`${fam}-tek`], { ...base, tema: theme(freshA ? x.a : x.b) });
    return w.say(N[`${fam}-yalin`], base);
  };
  const soft = aspects.find((x) => aspectValence(x.aci) === 'uyumlu');
  const conj = aspects.find((x) => aspectValence(x.aci) === 'kavusum');
  const hard = aspects.find((x) => aspectValence(x.aci) === 'zorlayici');
  if (soft) p2.push(aspectSay('destek', soft));
  else if (conj) p2.push(aspectSay('kavusum', conj));
  if (hard) p2.push(aspectSay('zorlayici', hard));
  const form = shown((s) => s.tur === 'formasyon')[0];
  const formS = !skip.has('form') && form?.ref?.tur === 'formasyon' ? w.say(N.formasyon, { formasyon: isEn() ? (FORMATION_TR[form.ref.formasyon] ?? form.ref.formasyon).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) : FORMATION_TR[form.ref.formasyon] ?? form.ref.formasyon }) : null;
  p2.push(formS);

  // 3. paragraf: eksik element (sayfada anıldıysa), MC (ayrıntılıda), kapanış
  const p3: Array<string | null> = [];
  const lacking = e.lackingElements[0];
  const lackShown = lacking && out.some((s) => s.metin.includes(lib.summary['element-eksik'][lacking]));
  // Kısa yorumda eksik element hemen yukarıdaki "Element dengesi" bölümünde anlatıldı; özette tekrar edilmez.
  const lackS = depth === 'ayrintili' && !skip.has('lack') && lacking && lackShown ? w.say(N.eksik, { eksik: elAd(lacking), eksikTema: G.element[lacking] }) : null;
  p3.push(lackS);
  const mc = shown((s) => s.ref?.tur === 'noktalar' && s.ref.anahtarlar[0] === 'midheaven')[0] && chart.angles ? chart.angles.midheaven.sign : null;
  if (yerP && yerS) usedSigns.add(sign(yerP));
  const mcS = !skip.has('mc') && mc ? w.say(usedSigns.has(mc) ? N['mc-ayni'] : N.mc, { burc: SIGN_TR[mc]!, tema: G.burc[mc as keyof typeof G.burc] }) : null;
  p3.push(mcS);
  // Kısa yorumda element yukarıdaki bölümde ve özetin ilk paragrafında anıldı: kapanış elementi üçüncü kez yazmaz, Güneş ile Ay'ı
  // birleştirerek sentez yapar (denetim 06.12.2026: su elementi kısa yorumda 3 kez geçiyordu).
  p3.push(depth === 'kisa'
    ? w.say(N['kapanis-kisa'], { gunesBurc: SIGN_TR[sign('sun')]!, ayBurc: SIGN_TR[sign('moon')]! })
    : w.say(elTie ? N['kapanis-esit'] : N.kapanis, { ...elVars, gunesBurc: SIGN_TR[sign('sun')]! }));

  return [p1, p2, p3].map((g) => g.filter((x): x is string => !!x));
  };
  // 180 kelime aşılırsa önce formasyon, sonra öne çıkan yerleşim, MC ve eksik element cümlesi hiç kurulmaz
  const skip = new Set<Opt>();
  let groups = build(skip);
  for (const o of ['form', 'yer', 'mc', 'lack'] as const) {
    if (wordCount(groups.flat()) <= summaryMaxWords()) break;
    skip.add(o);
    groups = build(skip);
  }
  const [q1, q2, q3] = groups;
  // Kısa yorumda az gösterge var: ikinci ve üçüncü paragraf birleşir (iki paragraf)
  const has2 = q2!.length > 0;
  const ps = depth === 'kisa' ? paragraphs(q1!, [...q2!, ...q3!]) : paragraphs(q1!, has2 ? q2! : q3!.slice(0, -1), has2 ? q3! : q3!.slice(-1));
  return { tur: 'genel-ozet', baslik: genelOzetTitle(), metin: ps.join('\n\n'), paragraflar: ps };
}
