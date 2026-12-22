import { bodyPosition, fixedStarPosition, type Body } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import type { ChartBodyKey, NatalChart } from './natal.ts';
import { ELEMENT, isClassical, lillyDignity, MODALITY, MODERN_RULER, modernRulership, PLANETS, rulerOf, sectOf, TRADITIONAL_RULER, WEIGHTS, type Planet, type RulerSystem } from './dignities.ts';
import { moonDayRange, moonSamples } from './moon-range.ts';
import { houseOf, zodiacOf, type Sign } from './zodiac.ts';
import { L } from '../i18n/locale.ts';

/**
 * Doğum Haritası Merkezi ayrıntıları (K33). Saf hesap: yorum metni içermez; harita (natal.ts) ile aynı ayarlarla çağrılır.
 * - Ev yöneticileri: modern yöneticiler (Akrep → Plüton, Kova → Uranüs, Balık → Neptün) ve geleneksel yöneticiler birlikte verilir.
 * - Element/nitelik ağırlıkları (açıkça tanımlı, 15 puan): Güneş, Ay ve Yükselen 3 puan; Merkür, Venüs, Mars, Jüpiter, Satürn ve MC 1 puan.
 *   Uranüs, Neptün, Plüton, DSC, IC 0 puan. Düğümler, Lilith, Chiron ve asteroitler sayılmaz. Saat bilinmiyorsa Yükselen ve MC sayılmaz (toplam 11).
 * - Gezegen güçleri: geleneksel öz asalet (William Lilly puanlaması, dignities.ts; yalnız 7 klasik gezegen); dış gezegenler puan almaz,
 *   modern yöneticilikleri ayrı verilir. Ek olarak açısal ev (1, 4, 7, 10) ve geri hareket bilgisi (puana katılmaz).
 * - Formasyonlar: formations.ts (K41-6; açı listesiyle aynı orb'lar, tekrarlar gruplanır).
 */

export { ELEMENT, MODALITY, MODERN_RULER, TRADITIONAL_RULER, WEIGHTS } from './dignities.ts';

const find = (chart: NatalChart, key: ChartBodyKey) => chart.bodies.find((b) => b.key === key)!;
const r1 = (x: number) => Math.round(x * 10) / 10;

/** 12 ev: başlangıç burcu, modern ve geleneksel yönetici, yöneticinin yerleşimi. Saat ya da yer bilinmiyorsa null. */
export function houseRulers(chart: NatalChart, system: RulerSystem = 'modern') {
  if (!chart.houses) return null;
  const place = (p: Planet) => {
    const b = find(chart, p);
    return { gezegen: p, burc: b.sign, ev: b.house };
  };
  return chart.houses.cusps.map((c) => ({
    ev: c.house,
    burc: c.sign,
    derece: c.degreeInSign,
    yonetici: place(MODERN_RULER[c.sign]),
    gelenekselYonetici: MODERN_RULER[c.sign] !== TRADITIONAL_RULER[c.sign] ? place(TRADITIONAL_RULER[c.sign]) : null,
    /** Hesap ayarındaki sisteme göre yönetici (K41-3); diğer analizler bunu kullanır. */
    secilenYonetici: place(rulerOf(c.sign, system)),
    sistem: system,
    evTuru: HOUSE_TYPE[(c.house - 1) % 3]!,
  }));
}

const HOUSE_TYPE = ['acisal', 'ardil', 'dusen'] as const;

/** Harita yöneticisi: Yükselen burcunun yöneticisi (seçilen sistem). Saat ya da yer bilinmiyorsa null. Tek kaynak (yorum motoru da aynı kuralı kullanır). */
export function chartRuler(chart: NatalChart, system: RulerSystem = 'modern') {
  if (!chart.angles) return null;
  const p = rulerOf(chart.angles.ascendant.sign, system);
  const b = find(chart, p);
  return { gezegen: p, burc: b.sign, ev: b.house, yukselen: chart.angles.ascendant.sign, sistem: system };
}

/** Güneş, Ay, Yükselen. Saat bilinmiyorsa Yükselen null (kesin gösterilmez); Ay saat bilinmiyorsa yaklaşık. */
export function bigThree(chart: NatalChart) {
  const sun = find(chart, 'sun');
  const moon = find(chart, 'moon');
  return {
    gunes: { burc: sun.sign, derece: sun.degreeInSign, ev: sun.house },
    ay: { burc: moon.sign, derece: moon.degreeInSign, ev: moon.house, yaklasik: !chart.timeKnown },
    yukselen: chart.angles ? { burc: chart.angles.ascendant.sign, derece: chart.angles.ascendant.degreeInSign } : null,
  };
}

/**
 * En büyük kalan (Hamilton) yöntemi: değerleri, toplamı tam `target` olan tam sayı yüzdelere çevirir.
 * Önce her pay aşağı yuvarlanır; eksik kalan birimler kesir kısmı en büyük olanlara verilir (eşitlikte önce gelen).
 */
export function largestRemainder(values: readonly number[], target = 100): number[] {
  const vs = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0)); // ağırlıklar negatif olamaz
  const total = vs.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return vs.map(() => 0);
  // Kayan nokta gürültüsü eşit kalanların sırasını bozmasın diye 1e-9'a yuvarlanır.
  const exact = vs.map((v) => Math.round(((v / total) * target) * 1e9) / 1e9);
  const floor = exact.map((x) => Math.floor(x));
  let left = target - floor.reduce((s, x) => s + x, 0);
  const order = exact.map((x, i) => ({ i, r: Math.round((x - floor[i]!) * 1e9) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floor[i]!++;
    left--;
  }
  return floor;
}

/** Element/nitelik yöntem sürümü: 15 puan (Güneş, Ay, ASC 3; Merkür, Venüs, Mars, Jüpiter, Satürn, MC 1). */
export const ELEMENT_METHOD_VERSION = 'element-15-v1';

/** Ağırlıklı element ve nitelik dağılımı (ağırlıklar WEIGHTS). MC burcu hesaplanan gerçek tepe noktasından (10. ev başlangıcından değil). */
export function elementsAndModalities(chart: NatalChart) {
  // Denetim bulgu 17: saat bilinmiyorsa ve Ay gün içinde (00:00–23:59) burç değiştiriyorsa Ay'ın elementi ve niteliği belirsizdir;
  // Ay puanlamaya katılmaz (iki olası burç `ayOlasiBurclar`). Burç değişmiyorsa Ay'ın elementi kesindir, sayılır.
  const moonRange = moonDayRange(chart);
  const moonOut = !!moonRange?.burcDegisiyor;
  // Yalnızca ağırlığı olan göstergeler (dış gezegenler puan almaz ve listelerde yer almaz). Yükselen ve MC doğum saati gerektirir.
  const items: Array<{ key: string; sign: Sign }> = PLANETS.filter((p) => (WEIGHTS[p] ?? 0) > 0 && !(moonOut && p === 'moon')).map((p) => ({ key: p, sign: find(chart, p).sign }));
  if (chart.angles) items.push({ key: 'ascendant', sign: chart.angles.ascendant.sign }, { key: 'midheaven', sign: chart.angles.midheaven.sign });
  const el: Record<string, { puan: number; sayi: number; katilanlar: string[] }> = {};
  const mo: Record<string, { puan: number; sayi: number; katilanlar: string[] }> = {};
  for (const k of ['ates', 'toprak', 'hava', 'su']) el[k] = { puan: 0, sayi: 0, katilanlar: [] };
  for (const k of ['oncu', 'sabit', 'degisken']) mo[k] = { puan: 0, sayi: 0, katilanlar: [] };
  let total = 0;
  for (const it of items) {
    const w = WEIGHTS[it.key]!;
    total += w;
    for (const [table, key] of [[el, ELEMENT[it.sign]], [mo, MODALITY[it.sign]]] as const) {
      table[key]!.puan += w;
      table[key]!.sayi++;
      table[key]!.katilanlar.push(it.key);
    }
  }
  // Gösterilen tam sayı yüzdeler en büyük kalan yöntemiyle dağıtılır: toplam her zaman 100. Ham (yuvarlanmamış) yüzde ayrıca verilir.
  const pct = (t: typeof el) => {
    const entries = Object.entries(t);
    const shown = largestRemainder(entries.map(([, v]) => v.puan));
    return Object.fromEntries(entries.map(([k, v], i) => [k, { ...v, puan: r1(v.puan), yuzde: shown[i]!, yuzdeHam: total > 0 ? (v.puan / total) * 100 : 0 }]));
  };
  // Baskın: en yüksek ağırlıklı puan (ham değer). Eşitlikte sabit sıra (ateş, toprak, hava, su / öncü, sabit, değişken); eşit olanlar ayrıca listelenir.
  const top = (t: typeof el) => Object.entries(t).reduce((best, cur) => (cur[1].puan > best[1].puan ? cur : best))[0];
  const ties = (t: typeof el) => { const m = Math.max(...Object.values(t).map((v) => v.puan)); return Object.entries(t).filter(([, v]) => v.puan === m).map(([k]) => k); };
  const low = (t: typeof el) => Object.entries(t).filter(([, v]) => v.sayi === 0).map(([k]) => k);
  return {
    agirliklar: WEIGHTS,
    yukselenDahil: !!chart.angles,
    /** Ay puanlamada mı (saat bilinmiyor ve Ay gün içinde burç değiştiriyorsa false). */
    ayDahil: !moonOut,
    /** Saat bilinmiyorsa Ay'ın gün içinde bulunabileceği burçlar (saat biliniyorsa null). */
    ayOlasiBurclar: moonRange ? moonRange.burclar : null,
    ayNotu: moonOut ? L('Doğum saati bilinmediği için Ay gün içinde iki burçtan birinde olabilir; Ay element ve nitelik puanına katılmadı.', 'Because the birth time is unknown, the Moon may be in either of two signs during the day; it was not included in the element and modality scores.') : null,
    toplamPuan: r1(total),
    elementler: pct(el),
    nitelikler: pct(mo),
    baskinElement: top(el),
    baskinNitelik: top(mo),
    baskinElementEsit: ties(el),
    baskinNitelikEsit: ties(mo),
    yontem: L('POSEIDON ASTRO ağırlıklandırması (evrensel bir standart değildir); yüzdeler en büyük kalan yöntemiyle toplam 100', 'Poseidon Astro weighting (not a universal standard); percentages add up to 100 using the largest remainder method'),
    /** Yöntem sürümü (Talimat 8/8 §7.11-20): 15 puanlık sistem. İstemci ya da bir önbellek eski sürümü görürse kullanmaz. */
    yontemSurumu: ELEMENT_METHOD_VERSION,
    eksikElementler: low(el),
    eksikNitelikler: low(mo),
  };
}

type BasicDignity = 'yonetici' | 'yucelim' | 'zarar' | 'dusus';
const isBasic = (t: string): t is BasicDignity => t === 'yonetici' || t === 'yucelim' || t === 'zarar' || t === 'dusus';

/**
 * Gezegen güçleri (K41-2). Klasik gezegenler: Lilly öz asalet bileşenleri (`lilly`) ve toplamı (`ozPuan`). Dış gezegenler puan almaz
 * (`puanlanir: false`, `ozPuan: 0`, `lilly: null`); modern yöneticilik/zarar `modern` alanında. `durum` yalnızca dört temel asaleti içerir.
 * Açısallık ve geri hareket ayrı göstergelerdir; puana katılmaz. `mezhep`: gündüz/gece (üçlü yöneticiliği için; saat yoksa null).
 */
export function planetStrengths(chart: NatalChart) {
  const sect = sectOf(chart);
  const moonRange = moonDayRange(chart);
  return PLANETS.map((p) => {
    const b = find(chart, p);
    const common = { gezegen: p, burc: b.sign, ev: b.house, acisal: b.house !== null && [1, 4, 7, 10].includes(b.house), geri: b.retrograde, mezhep: sect };
    // Denetim bulgu 17: saat bilinmiyorsa Ay'ın derecesi ±6–7° belirsiz; burç, term ve yüz değişebilir. Gün içindeki bütün
    // konumlarda asalet aynıysa kesin gösterilir; değilse puan verilmez, olası puan aralığı ve her konumda geçerli temel asaletler.
    if (p === 'moon' && moonRange) {
      const all = moonSamples(moonRange).map((lon) => lillyDignity('moon', lon, sect));
      const sig = (l: (typeof all)[number]) => l.bilesenler.map((x) => `${x.tur}${x.puan}`).join(',');
      if (!all.every((l) => sig(l) === sig(all[0]!))) {
        const totals = all.map((l) => l.toplam);
        const basics = (l: (typeof all)[number]) => l.bilesenler.map((x) => x.tur).filter(isBasic);
        const durum = basics(all[0]!).filter((t) => all.every((l) => basics(l).includes(t)));
        return {
          ...common, durum, ozPuan: 0, puanlanir: false, lilly: null, modern: null,
          yaklasik: true as const, ozPuanAraligi: { min: Math.min(...totals), max: Math.max(...totals) }, olasiBurclar: moonRange.burclar,
        };
      }
    }
    if (!isClassical(p)) {
      return { ...common, durum: [] as BasicDignity[], ozPuan: 0, puanlanir: false, lilly: null, modern: modernRulership(p, b.sign) };
    }
    const lilly = lillyDignity(p, b.longitude, sect);
    return { ...common, durum: lilly.bilesenler.map((x) => x.tur).filter(isBasic), ozPuan: lilly.toplam, puanlanir: true, lilly, modern: null };
  });
}

/**
 * Dispozitör analizi (PDF raporu, 22.11.2026). Ev yöneticileriyle aynı, hesap ayarındaki yöneticilik sistemi kullanılır (K41-3; varsayılan modern; sistemler karıştırılmaz).
 * Her gezegen için bulunduğu burcun yöneticisi ve zincir (yönetici → onun yöneticisi …, tekrar eden gezegende durur).
 * Son dispozitör: kendi burcundaki gezegen ve bütün zincirler ona çıkıyorsa; aksi hâlde yok (ör. birden çok merkez ya da döngü).
 * Karşılıklı ağırlama: iki gezegen birbirinin yönettiği burçtaysa.
 */
export function dispositors(chart: NatalChart, system: RulerSystem = 'modern') {
  const R = (sign: Sign) => rulerOf(sign, system);
  const signOf = (p: Planet) => find(chart, p).sign;
  const chainOf = (p: Planet): Planet[] => {
    const out: Planet[] = [p];
    let cur = p;
    for (;;) {
      const next = R(signOf(cur));
      if (out.includes(next)) break;
      out.push(next);
      cur = next;
    }
    return out;
  };
  const tablo = PLANETS.map((p) => {
    const b = find(chart, p);
    const y = R(b.sign);
    const yb = find(chart, y);
    return { gezegen: p, burc: b.sign, ev: b.house, yonetici: y, yoneticiBurc: yb.sign, yoneticiEv: yb.house, zincir: chainOf(p) };
  });
  const own = PLANETS.filter((p) => R(signOf(p)) === p);
  const ends = new Set(tablo.map((t) => t.zincir[t.zincir.length - 1]!));
  const sonDispozitor = own.length === 1 && ends.size === 1 && ends.has(own[0]!) ? own[0]! : null;
  const karsilikliAgirlama: Array<[Planet, Planet]> = [];
  for (let i = 0; i < PLANETS.length; i++) for (let j = i + 1; j < PLANETS.length; j++) {
    const p = PLANETS[i]!, q = PLANETS[j]!;
    if (R(signOf(p)) === q && R(signOf(q)) === p) karsilikliAgirlama.push([p, q]);
  }
  return { sistem: system, tablo, kendiBurcunda: own, sonDispozitor, karsilikliAgirlama };
}

/**
 * Gezegenlerin ev dağılımları (10 gezegen; konumlardan sayım, yeni hesap yok). Evler bilinmiyorsa (saat yok) null.
 * Yarımküreler ev sırasına göre: kuzey (ufkun altı) 1–6, güney (ufkun üstü) 7–12, doğu 10–3, batı 4–9.
 * Ev türleri: açısal 1-4-7-10, ardıl 2-5-8-11, düşen 3-6-9-12.
 */
export function houseDistributions(chart: NatalChart) {
  if (!chart.houses) return null;
  const at = (hs: readonly number[]) => PLANETS.filter((p) => { const h = find(chart, p).house; return h !== null && hs.includes(h); });
  return {
    yarimkure: { kuzey: at([1, 2, 3, 4, 5, 6]), guney: at([7, 8, 9, 10, 11, 12]), dogu: at([10, 11, 12, 1, 2, 3]), bati: at([4, 5, 6, 7, 8, 9]) },
    evTuru: { acisal: at([1, 4, 7, 10]), ardil: at([2, 5, 8, 11]), dusen: at([3, 6, 9, 12]) },
    evYogunlugu: Array.from({ length: 12 }, (_, i) => ({ ev: i + 1, gezegenler: at([i + 1]) })),
  };
}

/** Gerçek ve ortalama Ay düğümü (Kuzey/Güney) ile Lilith (ortalama Ay apojesi). Harita ayarından bağımsız olarak ikisi de verilir. */
export function nodesAndLilith(chart: NatalChart, utc: Date) {
  const cusps = chart.houses?.cusps.map((c) => c.longitude) ?? null;
  const placed = (lon: number) => ({ ...zodiacOf(lon), boylam: lon, ev: cusps ? houseOf(lon, cusps) : null });
  const node = (body: Body) => {
    const n = bodyPosition(utc, body).longitude;
    return { kuzey: placed(n), guney: placed((n + 180) % 360) };
  };
  return { gercek: node('trueNode'), ortalama: node('meanNode'), lilith: placed(find(chart, 'lilith').longitude), haritadaKullanilan: chart.engine.node };
}

/** Chiron ve dört ana asteroit. */
export function asteroids(chart: NatalChart, utc: Date) {
  const cusps = chart.houses?.cusps.map((c) => c.longitude) ?? null;
  return (['chiron', 'ceres', 'pallas', 'juno', 'vesta'] as const).map((key) => {
    const p = bodyPosition(utc, key);
    return { key, ...zodiacOf(p.longitude), boylam: p.longitude, ev: cusps ? houseOf(p.longitude, cusps) : null, geri: p.retrograde };
  });
}

// Formasyonlar (K41-6): formations.ts
export { FORMATION_METHOD, FORMATION_METHOD_EN, formations, type Formation } from './formations.ts';

// ---------- Sabit yıldızlar (K33-1) ----------

/** Geleneksel astrolojide en çok anılan sabit yıldızlar (Swiss Ephemeris adlarıyla). */
export const FIXED_STARS = [
  'Aldebaran', 'Regulus', 'Antares', 'Fomalhaut', 'Algol', 'Alcyone', 'Sirius', 'Spica', 'Arcturus', 'Vega',
  'Capella', 'Pollux', 'Betelgeuse', 'Rigel', 'Procyon',
] as const;
export const FIXED_STAR_ORB = 1;

/** Gök küresinde iki nokta arasındaki gerçek açısal uzaklık (ekliptik boylam ve enlemle; derece). */
function sphericalDistance(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const r = Math.PI / 180;
  const c = Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon1 - lon2) * r);
  return Math.acos(Math.min(1, Math.max(-1, c))) / r;
}

/**
 * Sabit yıldız konumları ve gezegenlerle / Yükselen ve Tepe Noktası ile kavuşumları (K33-1, K41).
 * - Konum: doğum tarihinin gerçek ekinoksuna göre tropikal ekliptik boylam/enlem (presesyon ve özhareket Swiss Ephemeris'te).
 * - Kavuşum yöntemi (listeleme ölçütü): YALNIZCA EKLİPTİK BOYLAM farkı ≤ 1° (geleneksel yöntem; yıldızın enlemi yok sayılır).
 * - Ek bilgi: `aciMesafe` = enlemler dahil gerçek gök küresi uzaklığı (yüksek enlemli yıldızlarda boylam kavuşumundan çok büyük
 *   olabilir); `enlemleUyumlu` = bu uzaklık da ≤ 1° mi. İki yöntem birbirine karıştırılmaz.
 */
export function fixedStars(chart: NatalChart, utc: Date) {
  const points = [
    ...PLANETS.map((p) => ({ key: p as string, longitude: find(chart, p).longitude, latitude: find(chart, p).latitude })),
    ...(chart.angles ? [{ key: 'ascendant', longitude: chart.angles.ascendant.longitude, latitude: 0 }, { key: 'midheaven', longitude: chart.angles.midheaven.longitude, latitude: 0 }] : []),
  ];
  return FIXED_STARS.map((name) => {
    const { longitude: lon, latitude: lat } = fixedStarPosition(utc, name);
    const kavusumlar = points
      .map((p) => {
        const aciMesafe = sphericalDistance(lon, lat, p.longitude, p.latitude);
        return { nokta: p.key, orb: separation(lon, p.longitude), yontem: 'boylam' as const, aciMesafe, enlemleUyumlu: aciMesafe <= FIXED_STAR_ORB };
      })
      .filter((x) => x.orb <= FIXED_STAR_ORB)
      .sort((a, b) => a.orb - b.orb);
    return { ad: name, boylam: lon, enlem: lat, ...zodiacOf(lon), kavusumlar };
  });
}

export const FIXED_STAR_METHOD = {
  orb: FIXED_STAR_ORB,
  konum: 'Doğum tarihinin gerçek ekinoksuna göre tropikal ekliptik konum (Swiss Ephemeris sefstars.txt; presesyon ve özhareket dahil).',
  kavusum: 'Listeleme ölçütü yalnızca ekliptik boylam farkıdır (≤ 1°). Enlem dahil gerçek gök küresi uzaklığı ayrıca verilir.',
} as const;
export const FIXED_STAR_METHOD_EN: { readonly orb: number; readonly konum: string; readonly kavusum: string } = {
  orb: FIXED_STAR_ORB,
  konum: 'Tropical ecliptic position referred to the true equinox of the birth date (Swiss Ephemeris sefstars.txt; precession and proper motion included).',
  kavusum: 'Stars are listed by ecliptic longitude difference only (≤ 1°). The true distance on the celestial sphere, including latitude, is given separately.',
};
