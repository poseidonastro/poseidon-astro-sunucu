import { createHash } from 'node:crypto';
import { aspectValence } from '../consistency.ts';

import type { NatalChart } from '../../astrology/natal.ts';
import { formations, type Formation } from '../../astrology/formations.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { ek } from '../text/suffix.ts';
import type { RulerSystem } from '../../astrology/dignities.ts';
import { dispositors, houseRulers } from '../../astrology/natal-details.ts';
import { moonPhase } from '../../astrology/advanced.ts';
import { planetShape } from '../../astrology/distribution.ts';
import { natalEmphasis, PLANETS, type NatalEmphasis, type Planet } from './emphasis.ts';
import { GENEL_OZET_TITLE, paragraphs, SUMMARY_MAX_WORDS, summaryWriter, wordCount } from './genel-ozet.ts';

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

export const NATAL_READING_VERSION = '0.5.0'; // 0.5.0: gezegen dağılım modeli; 0.4.0: K97 ek metinleri (ev yöneticileri, Ay fazı, düğüm ekseni, Chiron, dispozitör); 0.3.0: Genel Özet
export type Depth = 'kisa' | 'ayrintili';

const PLANET_TR: Record<Planet, string> = {
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
};
const POINT_TR: Record<string, string> = { ...PLANET_TR, ascendant: 'Yükselen', midheaven: 'MC', northNode: 'Kuzey Ay Düğümü', southNode: 'Güney Ay Düğümü', chiron: 'Chiron', lilith: 'Lilith' };
const pointTr = (k: string) => POINT_TR[k] ?? k;
const SIGN_TR: Record<string, string> = {
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
};
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };
const PERSONAL: ReadonlySet<Planet> = new Set(['mercury', 'venus', 'mars', 'jupiter', 'saturn']);
const OUTER: ReadonlySet<Planet> = new Set(['uranus', 'neptune', 'pluto']);

/** Ayrıntılı yorumun dokuz başlığı (sıra sabit); en altta grup dışı Genel Özet bölümü gelir (eski onuncu sentez başlığının yerine). */
export const DETAILED_GROUPS = [
  'Haritanın genel karakteri', 'Güneş, Ay ve Yükselen sentezi', 'Gezegen ve ev yerleşimleri', 'Önemli gezegen açıları',
  'Element ve nitelik dengesi', 'Belirgin harita formasyonları', 'İlişki ve iletişim eğilimleri', 'Meslek, hedef ve yönelim',
  'Kişisel gelişim alanları',
] as const;
export const SHORT_GROUPS = ['Güneş, Ay ve Yükselen', 'Öne çıkan yerleşim', 'Belirgin açı kalıbı', 'Güçlü ve gelişime açık temalar'] as const;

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

const list = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}`);
const PHASE_TR: Record<string, string> = {
  new: 'Yeni Ay', waxingCrescent: 'Hilal', firstQuarter: 'İlk Dördün', waxingGibbous: 'Şişkin Ay', full: 'Dolunay', waningGibbous: 'Azalan Şişkin Ay', lastQuarter: 'Son Dördün', waningCrescent: 'Balzamik Ay',
};
const SIGN_ORDER: readonly string[] = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];
const NODE_AXES = ['koc-terazi', 'boga-akrep', 'ikizler-yay', 'yengec-oglak', 'aslan-kova', 'basak-balik'] as const;
const PATTERNS = new Set(['buyuk-ucgen', 't-kare', 'buyuk-hac', 'yod', 'ucurtma', 'mistik-dikdortgen', 'kucuk-ucgen']);
const FORMATION_TR: Record<string, string> = {
  'buyuk-ucgen': 'Büyük üçgen', 't-kare': 'T-kare', 'buyuk-hac': 'Büyük haç', yod: 'Yod', ucurtma: 'Uçurtma', 'mistik-dikdortgen': 'Mistik dikdörtgen', 'kucuk-ucgen': 'Küçük üçgen',
};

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
  const fill = (tpl: string, vars: Record<string, string>) =>
    tpl.replace(/\{(\w+)(?::(in))?\}/g, (_, k: string, cs?: string) => {
      const v = vars[k];
      if (v === undefined) throw new Error(`Kalıpta eksik değişken: ${k}`);
      return cs === 'in' ? ek(v, 'genitive') : v;
    });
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
  const houseText = (p: Planet) => (placement(p).house ? take(`ev:${p}`, houses[p][String(placement(p).house)]) : null);
  const title = (p: Planet) => `${PLANET_TR[p]} · ${SIGN_TR[placement(p).sign]}${placement(p).house ? ` · ${placement(p).house}. ev` : ''}`;
  const pts = (...keys: string[]): ReadingRef => ({ tur: 'noktalar', anahtarlar: keys });
  const join = (...xs: Array<string | null | undefined>) => xs.filter(Boolean).join(' ');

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
      baslik: `${FORMATION_TR[f.tur] ?? f.tur}${f.odak ? ` · ${pointTr(f.odak)} odaklı` : ''}`,
      metin: fill(pick((S.formasyon as Record<string, readonly string[]>)[f.tur]!), vars),
      ref: { tur: 'formasyon', formasyon: f.tur, gezegenler: [...f.gezegenler], ...(f.odak ? { odak: f.odak } : {}) },
    };
  };

  const out: NatalSection[] = [{ tur: 'cerceve', metin: pick(S.cerceve) }];

  if (depth === 'kisa') {
    // 1. Güneş, Ay ve Yükselen: yalnızca burç metinleri (ev ayrıntısı Ayrıntılı yorumda).
    const g1 = SHORT_GROUPS[0];
    for (const p of ['sun', 'moon'] as const) out.push({ tur: 'buyuk-uclu', grup: g1, baslik: `${PLANET_TR[p]} · ${SIGN_TR[placement(p).sign]}`, metin: signText(p)!, ref: pts(p) });
    if (e.ascendant) out.push({ tur: 'buyuk-uclu', grup: g1, baslik: `Yükselen · ${SIGN_TR[e.ascendant]}`, metin: lib.ascendant[e.ascendant], ref: pts('ascendant') });
    else out.push({ tur: 'not', grup: g1, metin: pick(S['saat-bilinmiyor']) });
    // 2. Öne çıkan yerleşim: Güneş ve Ay dışında en yüksek puanlı kişisel/sosyal gezegen.
    const top = e.placements.find((x) => x.planet !== 'sun' && x.planet !== 'moon' && !OUTER.has(x.planet));
    if (top) out.push({ tur: 'yerlesim', grup: SHORT_GROUPS[1], baslik: title(top.planet), metin: signText(top.planet)!, ref: pts(top.planet) });
    // 3. Belirgin açı kalıbı (formasyonlar Premium; ücretsiz kısa yorumda gösterilmez).
    if (premium && patterns[0]) out.push(formationSection(patterns[0], SHORT_GROUPS[2]));
    // 4. Güçlü ve gelişime açık temalar.
    out.push({ tur: 'denge', grup: SHORT_GROUPS[3], baslik: 'Element dengesi', metin: join(S['element-baskin'][e.dominantElement], e.lackingElements[0] ? S['element-eksik'][e.lackingElements[0]] : null) });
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
    const intro = fill(pick(S['harita-yoneticisi']), { gezegen: PLANET_TR[r.planet], burc: SIGN_TR[r.sign]!, ev: r.house ? `, ${r.house}. evde` : '' });
    const extra = r.planet === 'sun' || r.planet === 'moon' ? null : signText(r.planet);
    const evEk = X && r.house ? X.yoneticiEv[String(r.house)] : null;
    out.push({ tur: 'yonetici', grup: G1, baslik: `Harita yöneticisi · ${PLANET_TR[r.planet]}`, metin: join(intro, evEk, extra), ref: pts(r.planet) });
  }
  // Dispozitör zinciri (K97): tek son dispozitör, karşılıklı ağırlama ya da döngü (veri: natal-details.dispositors)
  if (X) {
    const d = dispositors(chart, sys);
    const t = d.sonDispozitor
      ? fill(pick(X.dispozitor.son), { gezegen: PLANET_TR[d.sonDispozitor] })
      : d.karsilikliAgirlama.length
        ? fill(pick(X.dispozitor.karsilikli), { a: PLANET_TR[d.karsilikliAgirlama[0]![0]], b: PLANET_TR[d.karsilikliAgirlama[0]![1]] })
        : d.kendiBurcunda.length > 1 ? fill(pick(X.dispozitor.dongu), { gezegenler: list(d.kendiBurcunda.map((p) => PLANET_TR[p])) }) : null;
    if (t) out.push({ tur: 'denge', grup: G1, baslik: 'Dispozitör zinciri', metin: t });
  }
  const tone = [S['nitelik-baskin'][e.dominantModality]];
  if (e.hemisphere && Math.abs(e.hemisphere.below - e.hemisphere.above) >= 4) tone.push(pick(e.hemisphere.below > e.hemisphere.above ? S['yarimkure-alt'] : S['yarimkure-ust']));
  out.push({ tur: 'denge', grup: G1, baslik: 'Genel ton', metin: tone.join(' ') });

  // 2. Güneş, Ay ve Yükselen
  for (const p of ['sun', 'moon'] as const) out.push({ tur: 'buyuk-uclu', grup: G2, baslik: title(p), metin: join(signText(p), houseText(p)), ref: pts(p) });
  if (e.ascendant) out.push({ tur: 'buyuk-uclu', grup: G2, baslik: `Yükselen · ${SIGN_TR[e.ascendant]}`, metin: lib.ascendant[e.ascendant], ref: pts('ascendant') });
  else out.push({ tur: 'not', grup: G2, metin: pick(S['saat-bilinmiyor']) });
  // Doğum Ay fazı (K97; ayrı sembolik model): saat bilinmiyorsa Ay gün içinde ~13° yol alır, faz değişebilir → yalnız saat biliniyorsa.
  if (X && chart.timeKnown) {
    const f = moonPhase(chart, new Date(chart.utc)).faz;
    out.push({ tur: 'buyuk-uclu', grup: G2, baslik: `Doğum Ay fazı · ${PHASE_TR[f]!}`, metin: X.ayFazi[f], ref: pts('moon') });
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
    const parts = [st, houseText(pl.planet)];
    // Gezegen–burç metni asaleti zaten anıyorsa (ör. "kendi yönettiği burçtadır") not tekrarlanmaz.
    if (pl.dignity && !/yönettiği|yüceldiği|yücelim|zararında|zararda|düşüşünde|düşüşte/.test(st ?? '')) parts.push(fill(pick(S.asalet[pl.dignity]), { gezegen: PLANET_TR[pl.planet] }));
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
  const balance = [S['element-baskin'][e.dominantElement]];
  for (const st of e.stelliums) {
    const yer = st.kind === 'burc' ? `${SIGN_TR[st.where]} burcunda` : `${st.where}. evde`;
    balance.push(fill(pick(S.yigilma), { gezegenler: list(st.planets.map((p) => PLANET_TR[p])), yer }));
  }
  out.push({ tur: 'denge', grup: G5, baslik: 'Element ve nitelik dengesi', metin: balance.join(' ') });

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
        gezegen: g2 ? `${PLANET_TR[g1!]} (${PLANET_TR[g2]} ile yakın kavuşumda)` : PLANET_TR[g1!],
        gezegenTema: lib.genelOzet.gezegen[g1!], ev: String(shape.odakEv), evTema: D.evTema[String(shape.odakEv)]!,
      }));
    }
    out.push({ tur: 'denge', grup: G6, baslik: `Gezegen dağılımı · ${SHAPE_TR[shape.model]}${shape.odak[0] ? ` · ${PLANET_TR[shape.odak[0]]}` : ''}`, metin: parts.join(' '), ...(shape.odak[0] ? { ref: pts(...shape.odak) } : {}) });
  }

  // 7. İlişki ve iletişim: Venüs ve Merkür (yönetici olarak kullanıldıysa yalnızca kalan metinler)
  for (const p of ['venus', 'mercury'] as const) {
    const metin = join(signText(p), houseText(p));
    if (metin) out.push({ tur: 'iliski', grup: G7, baslik: title(p), metin, ref: pts(p) });
  }
  // 7. ev yöneticisi (K97): ortaklık temasının hangi yaşam alanıyla bağlandığı
  const r7 = rulerOfHouse(7);
  if (X && r7?.ev) out.push({ tur: 'iliski', grup: G7, baslik: `7. ev yöneticisi · ${PLANET_TR[r7.gezegen]} · ${r7.ev}. ev`, metin: X.iliskiYoneticiEv[String(r7.ev)]!, ref: pts(r7.gezegen) });

  // 8. Meslek, hedef ve yönelim: MC burcu + 10. evdeki gezegenlerin kullanılmamış ev metinleri (saat bilinmiyorsa Satürn)
  if (chart.angles) {
    const mc = chart.angles.midheaven.sign;
    out.push({ tur: 'meslek', grup: G8, baslik: `Tepe Noktası (MC) · ${SIGN_TR[mc]}`, metin: (S.mc as Record<string, string>)[mc]!, ref: pts('midheaven') });
    for (const pl of e.placements.filter((x) => x.house === 10)) {
      const t = houseText(pl.planet);
      if (t) out.push({ tur: 'meslek', grup: G8, baslik: title(pl.planet), metin: t, ref: pts(pl.planet) });
    }
    // 10. ev yöneticisi (K97): meslek ve kamusal rol temasının bağlandığı alan
    const r10 = rulerOfHouse(10);
    if (X && r10?.ev) out.push({ tur: 'meslek', grup: G8, baslik: `10. ev yöneticisi · ${PLANET_TR[r10.gezegen]} · ${r10.ev}. ev`, metin: X.meslekYoneticiEv[String(r10.ev)]!, ref: pts(r10.gezegen) });
  } else {
    const t = join(signText('saturn'), houseText('saturn'));
    if (t) out.push({ tur: 'meslek', grup: G8, baslik: title('saturn'), metin: t, ref: pts('saturn') });
  }

  // 9. Kişisel gelişim: eksik elementler + yukarıda yorumlanmamış en güçlü zorlayıcı açı
  const growth = e.lackingElements.map((el) => S['element-eksik'][el]);
  if (growth.length) out.push({ tur: 'gelisim', grup: G9, baslik: 'Az temsil edilen element', metin: growth.join(' ') });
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
      if (t) out.push({ tur: 'gelisim', grup: G9, baslik: `Kuzey Ay Düğümü · ${SIGN_TR[nn.sign]!}${nn.house ? ` · ${nn.house}. ev` : ''}`, metin: t, ref: pts('northNode') });
    }
    const ch = body('chiron');
    if (ch?.house) out.push({ tur: 'gelisim', grup: G9, baslik: `Chiron · ${SIGN_TR[ch.sign]!} · ${ch.house}. ev`, metin: X.kironEv[String(ch.house)]!, ref: pts('chiron') });
  }

  // 10. Genel Özet: sayfadaki bölümlerin sentezi (eski onuncu sentez başlığının yerine)
  out.push(natalSummary(lib, chart, e, out, depth));

  out.push({ tur: 'kapanis', metin: pick(S.kapanis) });
  return { derinlik: depth, bolumler: out, surum: { motor: NATAL_READING_VERSION, icerik: lib.version, vurgu: e.version } };
}

const SHAPE_TR: Record<string, string> = { daginik: 'Dağınık', kase: 'Kase', kova: 'Kova', lokomotif: 'Lokomotif', tahterevalli: 'Tahterevalli', demet: 'Demet', yelpaze: 'Yelpaze', sacayak: 'Sacayak' };
const VALENCE_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };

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
  const p1 = [
    // Güneş ile Ay (ya da Yükselen) aynı burçtaysa aynı tema ifadesi iki kez geçmez
    sign('sun') === sign('moon')
      ? w.say(N['giris-ayni'], { burc: SIGN_TR[sign('sun')]!, tema: G.burc[sign('sun') as keyof typeof G.burc] })
      : w.say(N.giris, { gunesBurc: SIGN_TR[sign('sun')]!, gunesTema: G.burc[sign('sun') as keyof typeof G.burc], ayBurc: SIGN_TR[sign('moon')]!, ayTema: G.burc[sign('moon') as keyof typeof G.burc] }),
    !e.ascendant ? w.say(N['saat-yok'])
      : e.ascendant === sign('sun') || e.ascendant === sign('moon') ? w.say(N['yukselen-ayni'], { burc: SIGN_TR[e.ascendant]! })
      : w.say(N.yukselen, { burc: SIGN_TR[e.ascendant]!, tema: G.burc[e.ascendant as keyof typeof G.burc] }),
    depth === 'ayrintili'
      ? w.say(N.denge, { element: e.dominantElement, elementTema: G.element[e.dominantElement], nitelik: e.dominantModality, nitelikTema: G.nitelik[e.dominantModality] })
      : w.say(N['denge-kisa'], { element: e.dominantElement, elementTema: G.element[e.dominantElement] }),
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
  const sameStart = yerP ? firstWord(G.gezegen[yerP]) === firstWord(G.burc[sign(yerP) as keyof typeof G.burc]) : false;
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
  const formS = !skip.has('form') && form?.ref?.tur === 'formasyon' ? w.say(N.formasyon, { formasyon: FORMATION_TR[form.ref.formasyon] ?? form.ref.formasyon }) : null;
  p2.push(formS);

  // 3. paragraf: eksik element (sayfada anıldıysa), MC (ayrıntılıda), kapanış
  const p3: Array<string | null> = [];
  const lacking = e.lackingElements[0];
  const lackShown = lacking && out.some((s) => s.metin.includes(lib.summary['element-eksik'][lacking]));
  const lackS = !skip.has('lack') && lacking && lackShown ? w.say(N.eksik, { eksik: lacking, eksikTema: G.element[lacking] }) : null;
  p3.push(lackS);
  const mc = shown((s) => s.ref?.tur === 'noktalar' && s.ref.anahtarlar[0] === 'midheaven')[0] && chart.angles ? chart.angles.midheaven.sign : null;
  if (yerP && yerS) usedSigns.add(sign(yerP));
  const mcS = !skip.has('mc') && mc ? w.say(usedSigns.has(mc) ? N['mc-ayni'] : N.mc, { burc: SIGN_TR[mc]!, tema: G.burc[mc as keyof typeof G.burc] }) : null;
  p3.push(mcS);
  p3.push(w.say(N.kapanis, { element: e.dominantElement, elementTema: G.element[e.dominantElement], gunesBurc: SIGN_TR[sign('sun')]! }));

  return [p1, p2, p3].map((g) => g.filter((x): x is string => !!x));
  };
  // 180 kelime aşılırsa önce formasyon, sonra öne çıkan yerleşim, MC ve eksik element cümlesi hiç kurulmaz
  const skip = new Set<Opt>();
  let groups = build(skip);
  for (const o of ['form', 'yer', 'mc', 'lack'] as const) {
    if (wordCount(groups.flat()) <= SUMMARY_MAX_WORDS) break;
    skip.add(o);
    groups = build(skip);
  }
  const [q1, q2, q3] = groups;
  // Kısa yorumda az gösterge var: ikinci ve üçüncü paragraf birleşir (iki paragraf)
  const has2 = q2!.length > 0;
  const ps = depth === 'kisa' ? paragraphs(q1!, [...q2!, ...q3!]) : paragraphs(q1!, has2 ? q2! : q3!.slice(0, -1), has2 ? q3! : q3!.slice(-1));
  return { tur: 'genel-ozet', baslik: GENEL_OZET_TITLE, metin: ps.join('\n\n'), paragraflar: ps };
}
