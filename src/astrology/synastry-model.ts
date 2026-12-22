import { LUMINARY_ORB_BONUS, MAJOR_ASPECTS, separation, type AspectType } from './aspects.ts';
import type { NatalChart } from './natal.ts';
import { L } from '../i18n/locale.ts';
import { computeSynastry } from './synastry.ts';
import { houseOf, zodiacOf } from './zodiac.ts';
import { aspectValence } from '../interpretation/consistency.ts';

/**
 * Sinastri merkezi veri yapısı (sinastri talimatı §7, 23.11.2026). Bütün sinastri menüleri (genel, aşk, duygusal, iletişim,
 * evlilik, karmik, açılar, evler, harita) yalnızca bu yapıdan beslenir; menüler kendi hesabını yapmaz.
 *
 * Hesap temeli `computeSynastry` (A × B açıları, iki yönlü ev yerleşimi; doğum haritasıyla aynı motor ve ayarlar). Buraya eklenenler:
 * - açıklanabilir orb politikası: her açının hangi kurala göre girdiği (taban orb + ışık payı = izin verilen) yanıtta yazılı;
 * - Ay düğümleri ve Chiron (karmik menü) ayrı, daha dar bir orb tablosuyla (K16 bu noktaları kapsamıyordu);
 * - kategori (kişisel / sosyal / dış / eksen / nokta), kuşaksal açı işareti (iki dış gezegen), önem puanı;
 * - doğum saati bilinmeyen kişide Ay'ın gün içi hareketiyle değişebilecek açıların işaretlenmesi.
 */

export const SYNASTRY_MODEL_VERSION = 'sinastri-1';

export type PersonKey = 'a' | 'b';
export type SynCategory = 'kisisel' | 'sosyal' | 'dis' | 'eksen' | 'nokta';
/** Açı niteliği: kavuşum gezegenlerin doğasına göre (talimat §3.8: kavuşum kendiliğinden olumlu ya da olumsuz sayılmaz). */
export type SynNature = 'destekleyici' | 'zorlayici' | 'yogun' | 'notr';

const PERSONAL = new Set(['sun', 'moon', 'mercury', 'venus', 'mars']);
const SOCIAL = new Set(['jupiter', 'saturn']);
const OUTER = new Set(['uranus', 'neptune', 'pluto']);
const AXES = new Set(['ascendant', 'midheaven']);
const NODE_POINTS = ['northNode', 'chiron'] as const;
const SOFT = new Set(['venus', 'jupiter', 'moon', 'sun']);
const HARD = new Set(['mars', 'saturn', 'pluto', 'uranus']);

/** Ay düğümü ve Chiron için orb (derece): ana açılardan yalnız kavuşum, karşıt ve kare; daha dar tutulur (sembolik noktalar). */
export const POINT_ORBS: Readonly<Partial<Record<AspectType, number>>> = { conjunction: 3, opposition: 3, square: 2 };

export const ORB_POLICY = {
  /** İstek dilinde (getter: yanıt yazılırken okunur). */
  get aciklama(): string {
    return L(
      'Gezegenler ve Yükselen/Tepe Noktası: doğum haritasıyla aynı orb tablosu (K16). Güneş ya da Ay içeren açılara +2° ışık payı. ' +
      'Ay düğümü ve Chiron: yalnızca kavuşum, karşıt (3°) ve kare (2°). Açı, iki nokta arasındaki en kısa açısal mesafeden hesaplanır; ' +
      'orb = |mesafe − tam açı|.',
      'Planets, Ascendant, and Midheaven: the same orb table as the birth chart. Among these, aspects involving the Sun or the Moon get an extra 2° luminary allowance. ' +
      'North Node and Chiron: only conjunctions and oppositions (3°) and squares (2°). Each aspect is calculated from the shortest angular distance between the two points; ' +
      'orb = |distance − exact angle|.',
    );
  },
  tablo: (Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number; orb: number }]>).map(([tur, d]) => ({ tur, aci: d.angle, orb: d.orb })),
  isikPayi: LUMINARY_ORB_BONUS,
  noktalar: POINT_ORBS,
} as const;

export type SynPoint = { readonly kisi: PersonKey; readonly nokta: string; readonly longitude: number };

export type SynAspect = {
  readonly id: string;
  readonly a: SynPoint;
  readonly b: SynPoint;
  readonly type: AspectType;
  /** İki nokta arasındaki en kısa açısal mesafe [0, 180]. */
  readonly aciFarki: number;
  readonly orb: number;
  readonly izinOrb: number;
  /** Açının hangi kuralla girdiği, ör. "Kare 7° + ışık payı 2° = 9°". */
  readonly kural: string;
  readonly kategori: SynCategory;
  /** İki dış gezegen arasında: kuşak etkisi, kişisel açılardan daha az önemli (talimat §4). */
  readonly kusaksal: boolean;
  readonly nitelik: SynNature;
  /** 0–100: noktaların kişisel önemi × orb yakınlığı. */
  readonly onem: number;
  /** Doğum saati bilinmeyen kişide Ay'ın gün içindeki konumuna göre açı oluşmayabilir. */
  readonly saateBagli: boolean;
};

export type SynOverlay = {
  readonly gezegenSahibi: PersonKey; readonly evSahibi: PersonKey; readonly gezegen: string; readonly ev: number;
  /** Saati bilinmeyen kişinin Ay'ı: gün içinde düşebileceği evler (birden fazlaysa saate bağlı). */
  readonly olasiEvler?: readonly number[];
};

/** Saati bilinmeyen Ay'ın öğle konumunda olmayıp günün başka saatlerinde oluşabilen açıları (yorumsuz, bilgi amaçlı). */
export type PossibleMoonAspect = { readonly ayKisi: PersonKey; readonly hedefKisi: PersonKey; readonly hedef: string; readonly type: AspectType; readonly saatler: readonly [string, string] };

export type SynAxis = { readonly asc: number; readonly dsc: number; readonly mc: number; readonly ic: number };

export type SynastryModel = {
  readonly surum: string;
  readonly acilar: readonly SynAspect[];
  readonly evler: { readonly aInB: readonly SynOverlay[] | null; readonly bInA: readonly SynOverlay[] | null };
  readonly eksenler: { readonly a: SynAxis | null; readonly b: SynAxis | null };
  readonly guvenilirlik: {
    readonly seviye: 'tam' | 'kismi';
    readonly saatBiliniyor: { readonly a: boolean; readonly b: boolean };
    /** Saati bilinmeyen kişide Ay'ın gün içinde katettiği aralık (derece) ve iki uç konumun burçları. */
    readonly ayAraligi: { readonly a: AyAraligi | null; readonly b: AyAraligi | null };
    readonly notlar: readonly string[];
  };
  readonly orbPolitikasi: typeof ORB_POLICY;
  readonly olasiAyAcilari: readonly PossibleMoonAspect[];
};
type AyAraligi = { readonly bas: number; readonly son: number; readonly derece: number; readonly burclar: readonly string[] };

const ASPECT_TR: Record<string, string> = { conjunction: 'Kavuşum', opposition: 'Karşıt', trine: 'Üçgen', square: 'Kare', sextile: 'Altmışlık' };
const ASPECT_EN: Record<string, string> = { conjunction: 'Conjunction', opposition: 'Opposition', trine: 'Trine', square: 'Square', sextile: 'Sextile' };
const WEIGHT: Record<string, number> = {
  sun: 10, moon: 10, venus: 9, mars: 8, ascendant: 8, mercury: 7, midheaven: 5, jupiter: 5, saturn: 6, northNode: 4, chiron: 3, uranus: 3, neptune: 3, pluto: 3,
};

function categoryOf(x: string, y: string): SynCategory {
  if ((NODE_POINTS as readonly string[]).includes(x) || (NODE_POINTS as readonly string[]).includes(y)) return 'nokta';
  if (AXES.has(x) || AXES.has(y)) return 'eksen';
  if (PERSONAL.has(x) || PERSONAL.has(y)) return 'kisisel';
  if (SOCIAL.has(x) || SOCIAL.has(y)) return 'sosyal';
  return 'dis';
}

/** Niteliğin tek kaynağı: açı türü (consistency.aspectValence) + kavuşumda gezegenlerin doğası. */
export function natureOf(type: string, x: string, y: string): SynNature {
  const v = aspectValence(type);
  if (v === 'uyumlu') return 'destekleyici';
  if (v === 'zorlayici') return 'zorlayici';
  if (HARD.has(x) || HARD.has(y)) return 'yogun';
  if (SOFT.has(x) && SOFT.has(y)) return 'destekleyici';
  return 'notr';
}

function importance(x: string, y: string, orb: number, max: number, kusaksal: boolean): number {
  const w = ((WEIGHT[x] ?? 3) + (WEIGHT[y] ?? 3)) / 20; // 0–1
  const close = Math.max(0, 1 - orb / max); // tam açıda 1
  const v = w * (0.45 + 0.55 * close) * (kusaksal ? 0.35 : 1);
  return Math.round(v * 100);
}

const fmtDeg = (d: number) => `${Math.round(d * 10) / 10}`.replace('.', ',');

function point(chart: NatalChart, key: string): number | null {
  if (key === 'ascendant') return chart.angles?.ascendant.longitude ?? null;
  if (key === 'midheaven') return chart.angles?.midheaven.longitude ?? null;
  return chart.bodies.find((b) => b.key === key)?.longitude ?? null;
}

/** Ay'ın gün içi aralığı (saat bilinmiyorsa harita yerel 12:00'ye göre kurulur; ±12 saat Ay hızıyla). */
function moonRange(chart: NatalChart): AyAraligi | null {
  if (chart.timeKnown) return null;
  const m = chart.bodies.find((b) => b.key === 'moon');
  if (!m) return null;
  const bas = (m.longitude - m.speed / 2 + 360) % 360;
  const son = (m.longitude + m.speed / 2 + 360) % 360;
  const burclar = [...new Set([zodiacOf(bas).sign, zodiacOf(m.longitude).sign, zodiacOf(son).sign])];
  return { bas, son, derece: Math.abs(m.speed), burclar };
}

/**
 * Saate bağlılık: saati bilinmeyen kişinin noktası Ay ise gün içindeki konumları (−12 sa … +12 sa) denenir; iki kişinin de
 * saati bilinmiyorsa iki Ay birlikte (uç kombinasyonlar dahil) denenir. Herhangi bir konumda açı orb dışına çıkıyorsa
 * sonuç saate bağlıdır (Codex bulgusu: Ay–Ay ve düğüm/Chiron–Ay).
 */
const STEPS = [-0.5, -0.25, 0, 0.25, 0.5];
function timeSensitive(a: NatalChart, pa: string, b: NatalChart, pb: string, type: AspectType, max: number): boolean {
  const angle = MAJOR_ASPECTS[type as keyof typeof MAJOR_ASPECTS]?.angle;
  if (angle === undefined) return false;
  const moving = (c: NatalChart, p: string) => p === 'moon' && !c.timeKnown;
  const ma = moving(a, pa), mb = moving(b, pb);
  if (!ma && !mb) return false;
  const lonA = point(a, pa)!, lonB = point(b, pb)!;
  const sa = a.bodies.find((x) => x.key === 'moon')?.speed ?? 0, sb = b.bodies.find((x) => x.key === 'moon')?.speed ?? 0;
  for (const ka of ma ? STEPS : [0]) for (const kb of mb ? STEPS : [0]) {
    const la = (lonA + sa * ka + 360) % 360, lb = (lonB + sb * kb + 360) % 360;
    if (Math.abs(separation(la, lb) - angle) > max) return true;
  }
  return false;
}

/** Yerel saat etiketi: harita yerel 12:00'ye göre kuruludur; adım k gün → 12:00 + 24k saat. */
const clock = (k: number) => {
  const mins = Math.round((12 + 24 * k) * 60);
  // Günün sonu "24:00" yazılır ("00:00" günün başıyla karışıyordu; eş oturum notu)
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
};

/**
 * Saati bilinmeyen kişinin Ay'ı için gün boyunca (30 dk adım) karşı haritanın noktalarıyla oluşabilen açılardan öğle
 * konumunda OLMAYANLAR (eş oturum denetimi B1, talimat §5). Yorum üretilmez; yalnızca "saate göre oluşabilir" bilgisi.
 */
function possibleMoonAspects(moonChart: NatalChart, mk: PersonKey, other: NatalChart, ok: PersonKey, present: ReadonlySet<string>): PossibleMoonAspect[] {
  if (moonChart.timeKnown) return [];
  const m = moonChart.bodies.find((x) => x.key === 'moon');
  if (!m) return [];
  const targets = [
    ...other.bodies.filter((x) => PERSONAL.has(x.key) || SOCIAL.has(x.key) || OUTER.has(x.key)).map((x) => [x.key as string, x.longitude] as const),
    ...(other.angles ? [['ascendant', other.angles.ascendant.longitude] as const, ['midheaven', other.angles.midheaven.longitude] as const] : []),
  ];
  const out: PossibleMoonAspect[] = [];
  for (const [q, lq] of targets) {
    if (q === 'moon' && !other.timeKnown) continue;
    const lum = true; // Ay ışıktır: +2°
    for (const [type, def] of Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number; orb: number }]>) {
      const id = mk === 'a' ? `a:moon|b:${q}|${type}` : `a:${q}|b:moon|${type}`;
      if (present.has(id)) continue;
      const max = def.orb + (lum ? LUMINARY_ORB_BONUS : 0);
      const hits: number[] = [];
      for (let k = -0.5; k <= 0.5 + 1e-9; k += 1 / 48) {
        const lon = (m.longitude + m.speed * k + 360) % 360;
        if (Math.abs(separation(lon, lq) - def.angle) <= max) hits.push(k);
      }
      if (hits.length) out.push({ ayKisi: mk, hedefKisi: ok, hedef: q, type, saatler: [clock(hits[0]!), clock(hits[hits.length - 1]!)] });
    }
  }
  return out;
}

/** Saati bilinmeyen Ay'ın karşı haritada gün içinde düşebileceği evler. */
function moonHouses(moonChart: NatalChart, onto: NatalChart): number[] | null {
  if (moonChart.timeKnown || !onto.houses) return null;
  const m = moonChart.bodies.find((x) => x.key === 'moon');
  if (!m) return null;
  const cusps = onto.houses.cusps.map((c) => c.longitude);
  const set = new Set<number>();
  for (let k = -0.5; k <= 0.5 + 1e-9; k += 1 / 48) set.add(houseOf((m.longitude + m.speed * k + 360) % 360, cusps));
  return [...set].sort((p, q) => p - q);
}

function axis(chart: NatalChart): SynAxis | null {
  if (!chart.angles) return null;
  const asc = chart.angles.ascendant.longitude, mc = chart.angles.midheaven.longitude;
  return { asc, dsc: (asc + 180) % 360, mc, ic: (mc + 180) % 360 };
}

/** Düğüm ve Chiron açıları: diğer kişinin gezegenleri ve eksenleriyle (iki yönlü). */
function pointAspects(from: NatalChart, onto: NatalChart): Array<{ p: string; q: string; type: AspectType; sep: number; orb: number; max: number }> {
  const out: Array<{ p: string; q: string; type: AspectType; sep: number; orb: number; max: number }> = [];
  const targets = [...onto.bodies.filter((b) => PERSONAL.has(b.key) || SOCIAL.has(b.key) || OUTER.has(b.key)).map((b) => b.key as string), ...(onto.angles ? ['ascendant', 'midheaven'] : [])];
  for (const p of NODE_POINTS) {
    const lp = point(from, p);
    if (lp === null) continue;
    for (const q of targets) {
      const lq = point(onto, q)!;
      const sep = separation(lp, lq);
      for (const [type, max] of Object.entries(POINT_ORBS) as Array<[AspectType, number]>) {
        const angle = MAJOR_ASPECTS[type as keyof typeof MAJOR_ASPECTS].angle;
        const orb = Math.abs(sep - angle);
        if (orb <= max) out.push({ p, q, type, sep, orb, max });
      }
    }
  }
  return out;
}

export function synastryModel(a: NatalChart, b: NatalChart): SynastryModel {
  const base = computeSynastry(a, b);
  const acilar: SynAspect[] = [];
  const ayA = moonRange(a), ayB = moonRange(b);
  for (const x of base.aspects) {
    const la = point(a, x.fromA)!, lb = point(b, x.fromB)!;
    const sep = separation(la, lb);
    const def = MAJOR_ASPECTS[x.type as keyof typeof MAJOR_ASPECTS];
    if (!def) continue;
    const lum = x.fromA === 'sun' || x.fromA === 'moon' || x.fromB === 'sun' || x.fromB === 'moon';
    const kural = L(`${ASPECT_TR[x.type]} ${def.orb}°${lum ? ` + ışık payı ${LUMINARY_ORB_BONUS}°` : ''} = ${x.maxOrb}°`,
      `${ASPECT_EN[x.type]} ${def.orb}°${lum ? ` + luminary allowance ${LUMINARY_ORB_BONUS}°` : ''} = ${x.maxOrb}°`);
    const kusaksal = OUTER.has(x.fromA) && OUTER.has(x.fromB);
    const saateBagli = timeSensitive(a, x.fromA, b, x.fromB, x.type, x.maxOrb);
    acilar.push({
      id: `a:${x.fromA}|b:${x.fromB}|${x.type}`,
      a: { kisi: 'a', nokta: x.fromA, longitude: la }, b: { kisi: 'b', nokta: x.fromB, longitude: lb },
      type: x.type, aciFarki: sep, orb: x.orb, izinOrb: x.maxOrb, kural,
      kategori: categoryOf(x.fromA, x.fromB), kusaksal, nitelik: natureOf(x.type, x.fromA, x.fromB),
      onem: importance(x.fromA, x.fromB, x.orb, x.maxOrb, kusaksal), saateBagli,
    });
  }
  // Düğüm/Chiron: A'nın noktaları B'ye, B'ninkiler A'ya
  for (const [from, fk, onto] of [[a, 'a', b], [b, 'b', a]] as const) {
    for (const r of pointAspects(from, onto)) {
      const own = { kisi: fk, nokta: r.p, longitude: point(from, r.p)! };
      const other = { kisi: (fk === 'a' ? 'b' : 'a') as PersonKey, nokta: r.q, longitude: point(onto, r.q)! };
      const [pa, pb] = fk === 'a' ? [own, other] : [other, own];
      acilar.push({
        id: `a:${pa.nokta}|b:${pb.nokta}|${r.type}`,
        a: pa, b: pb, type: r.type, aciFarki: r.sep, orb: r.orb, izinOrb: r.max,
        kural: L(`${ASPECT_TR[r.type]} (düğüm/Chiron) ${r.max}°`, `${ASPECT_EN[r.type]} (node/Chiron) ${r.max}°`),
        kategori: 'nokta', kusaksal: false, nitelik: natureOf(r.type, pa.nokta, pb.nokta),
        onem: importance(pa.nokta, pb.nokta, r.orb, r.max, false), saateBagli: timeSensitive(a, pa.nokta, b, pb.nokta, r.type, r.max),
      });
    }
  }
  // Aynı çift iki kez gelmesin (düğüm–düğüm gibi); önem sırası
  const seen = new Set<string>();
  const unique = acilar.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))).sort((x, y) => y.onem - x.onem || x.orb - y.orb);

  const ov = (rows: typeof base.aInBHouses, g: PersonKey, e: PersonKey) => {
    if (!rows) return null;
    const [from, onto] = g === 'a' ? [a, b] : [b, a];
    const mh = moonHouses(from, onto);
    return rows.map((r) => ({ gezegenSahibi: g, evSahibi: e, gezegen: r.body, ev: r.house, ...(r.body === 'moon' && mh && mh.length > 1 ? { olasiEvler: mh } : {}) }));
  };
  const present = new Set(unique.map((x) => x.id));
  const olasiAyAcilari = [...possibleMoonAspects(a, 'a', b, 'b', present), ...possibleMoonAspects(b, 'b', a, 'a', present)];
  const notlar: string[] = [];
  for (const [k, c] of [['a', a], ['b', b]] as const) {
    if (!c.timeKnown) {
      const hiz = fmtDeg(Math.abs(c.bodies.find((x) => x.key === 'moon')!.speed));
      notlar.push(L(`${k === 'a' ? 'Birinci' : 'İkinci'} kişinin doğum saati bilinmiyor: yükselen, tepe noktası ve evler hesaba katılmadı; harita teknik varsayım olarak yerel 12:00'ye göre kuruldu. Ay gün içinde yaklaşık ${hiz}° ilerler; Ay açılarından saate bağlı olanlar işaretlidir.`, `The ${k === 'a' ? 'first' : 'second'} person’s birth time is unknown: the Ascendant, Midheaven, and houses were not taken into account, and the chart was set for 12:00 local time as a technical assumption. The Moon moves about ${hiz.replace(",", ".")}° in a day; Moon aspects that depend on the birth time are marked.`));
    }
  }
  return {
    surum: SYNASTRY_MODEL_VERSION,
    acilar: unique,
    evler: { aInB: ov(base.aInBHouses, 'a', 'b'), bInA: ov(base.bInAHouses, 'b', 'a') },
    eksenler: { a: axis(a), b: axis(b) },
    guvenilirlik: { seviye: a.timeKnown && b.timeKnown ? 'tam' : 'kismi', saatBiliniyor: { a: a.timeKnown, b: b.timeKnown }, ayAraligi: { a: ayA, b: ayB }, notlar },
    orbPolitikasi: ORB_POLICY,
    olasiAyAcilari,
  };
}
