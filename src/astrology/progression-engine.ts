import { bodyPosition, housesFromMidheaven, obliquity, type Body, type HouseSystem } from '../ephemeris/swiss.ts';
import { L, localized } from '../i18n/locale.ts';
import { applyingOf, MAJOR_ASPECTS, MINOR_ASPECTS, separation, type AspectType } from './aspects.ts';
import type { NatalChart, NodeType } from './natal.ts';
import { progressMs, PROGRESSION_ORB, TROPICAL_YEAR_DAYS } from './returns.ts';
import { houseOf, zodiacOf, type Sign } from './zodiac.ts';

/**
 * İlerletilmiş Haritalar hesap motoru (İlerletilmiş Haritalar talimatı, Aşama 2, 24.11.2026). Saf fonksiyonlar; yorum yok.
 *
 * Yöntemler (yanıtta adlarıyla yazılır):
 * - İkincil progresyon "gün = yıl": doğumdan sonraki her gerçek tropikal yıl (365,242189 gün) efemeriste bir güne karşılık
 *   gelir. İlerletilmiş an = doğum + yaş(yıl) gün. Tersi: gerçek tarih = doğum + (ilerletilmiş an − doğum) × 365,242189.
 * - Solar ark: "gerçek" = ilerletilmiş Güneş − natal Güneş (boylamda); "naibod" = 0,98564733° × yaş. Yönlendirilmiş noktalar
 *   natal boylam + ark (boylamda solar ark; Yükselen ve MC dahil hepsine aynı ark).
 * - İkincil progresyon eksenleri (solar ark eksenlerinden AYRI): ilerletilmiş RAMC = natal RAMC + yay; yay "gunes-ra-arki" için
 *   ilerletilmiş Güneş'in sağ açıklığı − natal Güneş'in sağ açıklığı, "naibod-ra" için 0,98564733° × yaş. MC bu RAMC'den,
 *   Yükselen ve evler doğum enleminde, seçili ev sistemiyle (kutup dairesinde Porphyry ve uyarı). Güneş'in sağ açıklığında
 *   ekliptik enlemi 0 alınır (en çok ~1″).
 * - Açılar: ana açılar (isteğe bağlı küçük açılar), tek orb (varsayılan PROGRESSION_ORB = 1°). Gruplar: İP→Natal, İP→İP,
 *   SA→Natal. Yaklaşma/ayrılma göreli hızdan (analitik). Kesinleşme tarihleri sayısal (örnekleme + ikiye bölme, ~1 dakika).
 * - İlerletilmiş Ay fazı: ilerletilmiş Ay − ilerletilmiş Güneş uzanımı, 45°'lik 8 faz.
 * Saat bilinmiyorsa eksenler ve evler hesaplanmaz; Ay yaklaşıktır (uyarı): İP noktası içeren ve Ay'a bağlı SA olaylarına kesin tarih verilmez,
 * `yaklasik` işareti ve ay/yıl aralığı döner (denetim 29.11.2026, bulgu 7).
 */

export const PROGRESSION_ENGINE_VERSION = 'ilerletim-1';
export const NAIBOD_RATE = 0.98564733;
const DAY = 86_400_000;
const R = Math.PI / 180;

export type SolarArcMethod = 'gercek' | 'naibod';
export type AxisMethod = 'gunes-ra-arki' | 'naibod-ra';
export type ProgressionGroup = 'ip-natal' | 'ip-ip' | 'sa-natal';

export type ProgressionOptions = {
  /** Doğum enlemi (eksenler ve evler için); yoksa eksen ve ev hesaplanmaz. */
  readonly birthLatitude: number | null;
  readonly houseSystem?: HouseSystem;
  readonly nodeType?: NodeType;
  readonly solarArc?: SolarArcMethod;
  readonly axisMethod?: AxisMethod;
  /** Bütün açılar için tek orb, derece. */
  readonly orb?: number;
  readonly includeMinor?: boolean;
};

export const METHOD_TEXT = localized({
  zaman: 'İkincil progresyon, gün = yıl (1 gün efemeris = 1 tropikal yıl, 365,242189 gün)',
  solarArk: { gercek: 'Gerçek solar ark (ilerletilmiş Güneş − natal Güneş, boylamda)', naibod: 'Naibod solar ark (0,98564733°/yıl)' },
  eksen: {
    'gunes-ra-arki': 'İlerletilmiş eksenler: Güneş\'in sağ açıklıktaki arkı (RAMC + ilerletilmiş Güneş RA − natal Güneş RA)',
    'naibod-ra': 'İlerletilmiş eksenler: sağ açıklıkta Naibod (RAMC + 0,98564733° × yaş)',
  },
}, {
  zaman: 'Secondary progression, a day for a year (1 ephemeris day = 1 tropical year, 365.242189 days)',
  solarArk: { gercek: 'True solar arc (progressed Sun − natal Sun, in longitude)', naibod: 'Naibod solar arc (0.98564733° per year)' },
  eksen: {
    'gunes-ra-arki': 'Progressed angles: solar arc in right ascension (RAMC + progressed Sun RA − natal Sun RA)',
    'naibod-ra': 'Progressed angles: Naibod in right ascension (RAMC + 0.98564733° × age)',
  },
});

/** Hesaba giren noktalar. İlerleyen (hızlı) taraf: Güneş–Mars ve eksenler; dış gezegenler ömür boyu neredeyse yerinde kalır. */
const PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
const MOVERS = new Set<string>(['sun', 'moon', 'mercury', 'venus', 'mars', 'ascendant', 'midheaven']);
const TABLE_POINTS = [...PLANETS, 'chiron', 'northNode'] as const;
type PointKey = (typeof TABLE_POINTS)[number] | 'southNode' | 'lilith' | 'ascendant' | 'midheaven';

const norm = (x: number) => ((x % 360) + 360) % 360;
const signedDiff = (x: number) => ((((x % 360) + 540) % 360) - 180);
const raOf = (lon: number, eps: number) => norm(Math.atan2(Math.sin(lon * R) * Math.cos(eps * R), Math.cos(lon * R)) / R);
/** Enlemli cismin sağ açıklığı (Güneş'in ekliptik enlemi < 1″ ama RA arkında ihmal edilmez; nihai kalite §10, 03.12.2026). */
const raOfBody = (lon: number, lat: number, eps: number) =>
  norm(Math.atan2(Math.sin(lon * R) * Math.cos(eps * R) - Math.tan(lat * R) * Math.sin(eps * R), Math.cos(lon * R)) / R);
const sunRa = (ms: number, eps: number) => { const p = bodyPosition(new Date(ms), 'sun'); return raOfBody(p.longitude, p.latitude, eps); };
const lonOfRa = (ra: number, eps: number) => norm(Math.atan2(Math.sin(ra * R), Math.cos(ra * R) * Math.cos(eps * R)) / R);

// ---------- Zaman dönüşümü ----------
/**
 * İkincil progresyon sürekli zaman ölçeğinde (UT1) yapılır: JD_p = JD_doğum + (JD_hedef − JD_doğum) / 365,242189.
 * Doğrulanmış hata düzeltmesi (nihai kalite talimatı §3, §6; 03.12.2026): önceden aritmetik Unix zamanında (UTC, artık
 * saniyesiz) yapılıyordu; doğum ile ilerletilmiş an arasına bir artık saniye girdiğinde ilerletilmiş an ~1 sn kayıyor,
 * bu da olay saatlerini gerçek zamanda ~6 dakika kaydırıyordu (bağımsız betik: scripts/ay-dogrulama.ts). Girdi ve çıktı yine
 * UTC ms'dir; yalnız aradaki oran işlemi UT1'de yapılır. Artık saniye anındaki ±1 sn belirsizlik gerçek ölçekte önemsizdir.
 */
/** Gerçek tarih (ms) → ilerletilmiş an (ms). */
export function toProgressed(natal: NatalChart, realMs: number): number {
  return progressMs(Date.parse(natal.utc), realMs, 1 / TROPICAL_YEAR_DAYS);
}
/** İlerletilmiş an (ms) → gerçek tarih (ms). */
export function toReal(natal: NatalChart, progressedMs: number): number {
  return progressMs(Date.parse(natal.utc), progressedMs, TROPICAL_YEAR_DAYS);
}
/**
 * Olay kök bulma toleransı (gerçek zaman, ms). İkiye bölme aralığı bu değere inince orta nokta döner: sayısal hata ≤ 250 ms.
 * Önceden 60 sn idi (hata ≤ 30 sn). İlerletilmiş an ms tamsayısına yuvarlandığı için (Date) gerçek ölçekteki taban ~0,37 sn'dir.
 */
export const ROOT_TOL_MS = 500;
export const ageYears = (natal: NatalChart, realMs: number) => (realMs - Date.parse(natal.utc)) / DAY / TROPICAL_YEAR_DAYS;

// ---------- Konumlar ----------
const bodyOf = (key: string, nodeType: NodeType | undefined): Body => (key === 'northNode' ? (nodeType === 'mean' ? 'meanNode' : 'trueNode') : (key as Body));

/** İlerletilmiş andaki bir noktanın boylamı ve hızı (derece/ilerletilmiş gün = derece/gerçek yıl). */
function progPoint(key: string, progMs: number, nodeType: NodeType | undefined): { longitude: number; speed: number; retrograde: boolean } {
  if (key === 'southNode') {
    const n = bodyPosition(new Date(progMs), bodyOf('northNode', nodeType));
    return { longitude: norm(n.longitude + 180), speed: n.speed, retrograde: false };
  }
  const p = bodyPosition(new Date(progMs), bodyOf(key, nodeType));
  return { longitude: p.longitude, speed: p.speed, retrograde: key === 'northNode' ? p.speed < 0 : p.retrograde };
}

/**
 * İP eksenlerinin çekirdeği (sayılarla): natal doğum anı (ms), natal MC ve Güneş boylamı, ilerletilmiş an.
 * progressedAxes bu hesabı kullanır.
 * Güneş'in ilerletilmiş boylamı biliniyorsa verilir (tekrar hesaplanmaz).
 */
export function progressedHouses(
  natalMs: number, natalMc: number, natalSun: number, progMs: number, latitude: number,
  method: AxisMethod, houseSystem: HouseSystem, progSun?: number,
) {
  const epsN = obliquity(new Date(natalMs));
  const epsP = obliquity(new Date(progMs));
  const ramcN = raOf(natalMc, epsN);
  let arc: number;
  if (method === 'naibod-ra') arc = NAIBOD_RATE * ((progMs - natalMs) / DAY);
  else {
    // Güneş'in gerçek sağ açıklığı (boylam + enlem). Enlem yok sayılırsa (β = 0) eksen olayları bağımsız referanstan
    // 80 sn'ye kadar sapıyordu; boylam parametreleri imza uyumu için korunur.
    void natalSun; void progSun;
    arc = norm(sunRa(progMs, epsP) - sunRa(natalMs, epsN));
  }
  const mc = lonOfRa(norm(ramcN + arc), epsP);
  return housesFromMidheaven(mc, latitude, epsP, houseSystem);
}

export type ProgAxes = {
  readonly yontem: AxisMethod;
  readonly aciklama: string;
  readonly ascendant: number; readonly midheaven: number; readonly descendant: number; readonly imumCoeli: number;
  readonly evSistemi: HouseSystem; readonly cusps: readonly number[]; readonly uyari: string | null;
};

/** İkincil progresyon eksenleri ve evleri (solar ark eksenlerinden ayrı). Natal eksen ya da enlem yoksa null. */
export function progressedAxes(natal: NatalChart, progMs: number, opts: ProgressionOptions): ProgAxes | null {
  if (!natal.angles || opts.birthLatitude === null) return null;
  const method = opts.axisMethod ?? 'gunes-ra-arki';
  const sunN = natal.bodies.find((b) => b.key === 'sun')!.longitude;
  const h = progressedHouses(Date.parse(natal.utc), natal.angles.midheaven.longitude, sunN, progMs, opts.birthLatitude, method, opts.houseSystem ?? 'placidus');
  return {
    yontem: method, aciklama: METHOD_TEXT.eksen[method],
    ascendant: h.ascendant, midheaven: h.midheaven, descendant: norm(h.ascendant + 180), imumCoeli: norm(h.midheaven + 180),
    evSistemi: h.used, cusps: h.cusps, uyari: h.warning,
  };
}

export type ProgBody = {
  readonly key: PointKey; readonly longitude: number; readonly sign: Sign; readonly degreeInSign: number;
  /** Derece/gerçek yıl (ilerletilmiş günlük hız). */
  readonly hizYillik: number; readonly retrograde: boolean;
  /** İlerletilmiş hız mutlak değeri 0,01°/yıl altında: istasyona yakın. */
  readonly istasyonda: boolean;
  readonly natalEv: number | null; readonly ipEv: number | null;
};

export type ProgressedState = {
  readonly surum: string;
  readonly yontem: { readonly zaman: string; readonly eksen: string | null };
  readonly tarih: string; readonly ilerletilmisAn: string; readonly yas: number;
  readonly noktalar: readonly ProgBody[];
  readonly eksenler: ProgAxes | null;
  readonly uyarilar: readonly string[];
};

const natalCusps = (n: NatalChart) => (n.houses ? n.houses.cusps.map((c) => c.longitude) : null);

/** Bir gerçek tarihteki ikincil progresyon: noktalar, natal ve ilerletilmiş evleri, eksenler. */
export function progressedState(natal: NatalChart, at: Date, opts: ProgressionOptions): ProgressedState {
  const realMs = at.getTime();
  if (!(realMs >= Date.parse(natal.utc))) throw new RangeError(L('Tarih doğumdan önce olamaz.', 'The date cannot be before birth.'));
  const progMs = toProgressed(natal, realMs);
  const axes = progressedAxes(natal, progMs, opts);
  const nc = natalCusps(natal);
  const pts: ProgBody[] = [...TABLE_POINTS, 'southNode' as const].map((key) => {
    const p = progPoint(key, progMs, opts.nodeType);
    const z = zodiacOf(p.longitude);
    return {
      key, longitude: p.longitude, sign: z.sign, degreeInSign: z.degreeInSign, hizYillik: p.speed, retrograde: p.retrograde,
      istasyonda: key !== 'sun' && key !== 'moon' && key !== 'northNode' && key !== 'southNode' && Math.abs(p.speed) < 0.01,
      natalEv: nc ? houseOf(p.longitude, nc) : null, ipEv: axes ? houseOf(p.longitude, axes.cusps) : null,
    };
  });
  const uyarilar: string[] = [];
  if (!natal.timeKnown) uyarilar.push(L('Doğum saati bilinmediği için ilerletilmiş Ay yaklaşıktır; eksenler ve evler hesaplanmadı.', 'Because the birth time is unknown, the progressed Moon is approximate; the angles and houses were not calculated.'));
  else if (!axes) uyarilar.push(L('Doğum yeri bilinmediği için ilerletilmiş eksenler ve evler hesaplanmadı.', 'Because the birthplace is unknown, the progressed angles and houses were not calculated.'));
  if (axes?.uyari) uyarilar.push(axes.uyari);
  return {
    surum: PROGRESSION_ENGINE_VERSION,
    yontem: { zaman: METHOD_TEXT.zaman, eksen: axes ? axes.aciklama : null },
    tarih: at.toISOString(), ilerletilmisAn: new Date(progMs).toISOString(), yas: ageYears(natal, realMs),
    noktalar: pts, eksenler: axes, uyarilar,
  };
}

// ---------- Solar ark ----------
export type SolarArcState = {
  readonly surum: string; readonly yontem: SolarArcMethod; readonly aciklama: string;
  readonly ark: number; readonly yas: number;
  readonly noktalar: ReadonlyArray<{ readonly key: PointKey; readonly natalBoylam: number; readonly longitude: number; readonly sign: Sign; readonly degreeInSign: number; readonly natalEv: number | null }>;
};

/** Solar ark (derece) bir gerçek tarihte. */
export function solarArcValue(natal: NatalChart, realMs: number, method: SolarArcMethod): number {
  const age = ageYears(natal, realMs);
  if (method === 'naibod') return NAIBOD_RATE * age;
  const sunN = natal.bodies.find((b) => b.key === 'sun')!.longitude;
  const sunP = bodyPosition(new Date(toProgressed(natal, realMs)), 'sun').longitude;
  // Gerçek ark yaşla birlikte birikir (360°'yi ancak ~360 yılda geçer): normalize edilir.
  return norm(sunP - sunN);
}

function natalPoint(natal: NatalChart, key: string): number | null {
  if (key === 'ascendant') return natal.angles?.ascendant.longitude ?? null;
  if (key === 'midheaven') return natal.angles?.midheaven.longitude ?? null;
  return natal.bodies.find((b) => b.key === key)?.longitude ?? null;
}

/** Solar ark yönlendirmeleri (boylamda; bütün noktalara aynı ark). Yükselen/MC natal eksen varsa. */
export function solarArcState(natal: NatalChart, at: Date, method: SolarArcMethod = 'gercek'): SolarArcState {
  const realMs = at.getTime();
  if (!(realMs >= Date.parse(natal.utc))) throw new RangeError(L('Tarih doğumdan önce olamaz.', 'The date cannot be before birth.'));
  const ark = solarArcValue(natal, realMs, method);
  const nc = natalCusps(natal);
  const keys: PointKey[] = [...TABLE_POINTS, 'southNode', ...(natal.angles ? (['ascendant', 'midheaven'] as const) : [])];
  const noktalar = keys.flatMap((key) => {
    const n = natalPoint(natal, key);
    if (n === null) return [];
    const lon = norm(n + ark);
    const z = zodiacOf(lon);
    return [{ key, natalBoylam: n, longitude: lon, sign: z.sign, degreeInSign: z.degreeInSign, natalEv: nc ? houseOf(lon, nc) : null }];
  });
  return { surum: PROGRESSION_ENGINE_VERSION, yontem: method, aciklama: METHOD_TEXT.solarArk[method], ark, yas: ageYears(natal, realMs), noktalar };
}

// ---------- Açılar ----------
export type ProgAspect = {
  readonly grup: ProgressionGroup;
  /** Hareketli taraf (İP ya da SA noktası) ve hedef (natal ya da İP noktası). */
  readonly a: string; readonly b: string;
  readonly type: AspectType; readonly angle: number; readonly orb: number; readonly maxOrb: number;
  readonly applying: boolean | null;
  /** Gerçek tarihlerde tam anlar (ISO), aramanın penceresi içinde; geri harekette birden çok olabilir. Yaklaşıksa boş. */
  readonly kesinlesme: readonly string[];
  /**
   * Doğum saati bilinmiyorsa İP noktası içeren ya da Ay'a bağlı SA açısı yaklaşıktır (denetim bulgu 7): kesin an verilmez, kesinleşmeler
   * ay/yıl aralığı olarak `kesinlesmeAraligi`nda. Saat biliniyorsa false ve boş.
   */
  readonly yaklasik: boolean;
  readonly kesinlesmeAraligi: readonly YaklasikAralik[];
};

// ---------- Saat bilinmiyorsa belirsizlik (denetim 29.11.2026, bulgu 7) ----------
/** Ay/yıl aralığı (YYYY-MM, UTC). */
export type YaklasikAralik = { readonly bas: string; readonly son: string };
/** Doğum saati bilinmiyorsa harita yerel 12:00'ye kurulur; gerçek doğum anı ±12 saat (gün cinsinden yarı aralık). */
const BIRTH_HALF_DAY = 0.5;
const MAX_UNCERTAIN_YEARS = 10;
/**
 * Saat bilinmiyorsa yaklaşık sayılan açı olayları: İP noktası içeren her açı (İP→natal, İP→İP; ilerletilmiş an doğumla
 * birlikte kaydığı için tarih ~±6 aya kadar kayar, Ay'da derece de ±6–7°) ve Ay'a bağlı SA→natal açıları (denetim bulgu 7;
 * koordinatör notu 29.11.2026: İP Güneş–Mars olayları da). Ay'sız SA→natal açıları kesin kalır (solar ark doğum anına duyarsız).
 */
const approxAspect = (natal: NatalChart, grup: ProgressionGroup, ...keys: Array<string | undefined>) => !natal.timeKnown && (grup !== 'sa-natal' || keys.includes('moon'));
/**
 * Bir İP noktasının kendi hareketine bağlı olayların (burç geçişi, Ay–Güneş fazı, istasyon) yarı belirsizliği, gün: olay
 * ilerletilmiş takvimde sabit anda olur; doğum ±12 sa kayınca gerçek tarih ±(Y − 1)/2 ≈ ±182 gün kayar (noktanın hızından bağımsız).
 */
const IP_SELF_HALF_DAYS = BIRTH_HALF_DAY * (TROPICAL_YEAR_DAYS - 1);
const ipSelfApprox = (natal: NatalChart, at: number) => (natal.timeKnown ? {} : { yaklasik: true as const, aralik: monthRange(natal, at, IP_SELF_HALF_DAYS) });
const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);
export function monthRange(natal: NatalChart, centerMs: number, halfDays: number): YaklasikAralik {
  const h = Math.min(halfDays, MAX_UNCERTAIN_YEARS * TROPICAL_YEAR_DAYS) * DAY;
  return { bas: monthOf(Math.max(Date.parse(natal.utc), centerMs - h)), son: monthOf(centerMs + h) };
}

type Table = Array<[AspectType, number]>;
const aspectTable = (minor: boolean): Table => [
  ...(Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number }]>).map(([t, d]) => [t, d.angle] as [AspectType, number]),
  ...(minor ? (Object.entries(MINOR_ASPECTS) as Array<[AspectType, { angle: number }]>).map(([t, d]) => [t, d.angle] as [AspectType, number]) : []),
];

/** Bir gerçek tarihte noktanın boylamı (grup tarafına göre). */
type Side = { kind: 'ip' | 'sa' | 'natal'; key: string };
function sideLon(natal: NatalChart, s: Side, realMs: number, opts: ProgressionOptions, cache: Map<string, number>): number | null {
  const ck = `${s.kind}:${s.key}:${realMs}`;
  const hit = cache.get(ck);
  if (hit !== undefined) return hit;
  let v: number | null;
  if (s.kind === 'natal') v = natalPoint(natal, s.key);
  else if (s.kind === 'sa') {
    const n = natalPoint(natal, s.key);
    v = n === null ? null : norm(n + solarArcValue(natal, realMs, opts.solarArc ?? 'gercek'));
  } else if (s.key === 'ascendant' || s.key === 'midheaven') {
    const ax = progressedAxes(natal, toProgressed(natal, realMs), opts);
    v = ax ? (s.key === 'ascendant' ? ax.ascendant : ax.midheaven) : null;
  } else v = progPoint(s.key, toProgressed(natal, realMs), opts.nodeType).longitude;
  if (v !== null) cache.set(ck, v);
  return v;
}

/**
 * İki taraf arasındaki açının tam anları [fromMs, toMs] içinde (örnekleme + ikiye bölme). f(t) = (λa − λb ∓ açı) işaretli farkı;
 * işaret değiştiren ve sıçramayan (|Δ| < 90) aralıklar kesin an içerir.
 */
function exactTimes(natal: NatalChart, a: Side, b: Side, angle: number, fromMs: number, toMs: number, stepMs: number, opts: ProgressionOptions, cache: Map<string, number>): number[] {
  const arms = angle === 0 || angle === 180 ? [angle] : [angle, -angle];
  const out: number[] = [];
  for (const arm of arms) {
    const f = (t: number) => {
      const la = sideLon(natal, a, t, opts, cache), lb = sideLon(natal, b, t, opts, cache);
      return la === null || lb === null ? NaN : signedDiff(la - lb - arm);
    };
    let pt = fromMs, pf = f(fromMs);
    for (let t = fromMs + stepMs; t <= toMs + 1; t += stepMs) {
      const tt = Math.min(t, toMs);
      const v = f(tt);
      if (Number.isFinite(v) && Number.isFinite(pf) && Math.sign(v) !== Math.sign(pf) && Math.abs(v - pf) < 90) {
        let lo = pt, hi = tt, flo = pf;
        while (hi - lo > ROOT_TOL_MS) {
          const mid = (lo + hi) / 2;
          const fm = f(mid);
          if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid;
        }
        out.push((lo + hi) / 2);
      }
      pt = tt; pf = v;
      if (tt === toMs) break;
    }
  }
  return out.sort((x, y) => x - y);
}

/**
 * Bir İP noktasının (ör. Ay) natal ya da İP hedefle açısının orb penceresi: |açısal uzaklık − açı| ≤ orb olduğu ve kesinleşme anını
 * içeren gerçek tarih aralığı. Gerçek hareketten bulunur (5 günlük adımla dışarı doğru tarama + ikiye bölme, ROOT_TOL_MS);
 * sabit hız varsayımı yoktur. Doğumdan önceye taşan ya da hesaplanamayan uçta null (nihai kalite talimatı §16, 03.12.2026).
 */
export function aspectOrbWindow(
  natal: NatalChart, mover: string, target: string, targetChart: 'natal' | 'ip', angle: number, exactMs: number,
  opts: ProgressionOptions, orb = opts.orb ?? PROGRESSION_ORB,
): { bas: number | null; bitis: number | null } {
  const cache = new Map<string, number>();
  const a: Side = { kind: 'ip', key: mover }, b: Side = { kind: targetChart, key: target };
  const dev = (t: number) => {
    const la = sideLon(natal, a, t, opts, cache), lb = sideLon(natal, b, t, opts, cache);
    return la === null || lb === null ? NaN : Math.abs(Math.abs(signedDiff(la - lb)) - angle) - orb;
  };
  const birth = Date.parse(natal.utc);
  const edge = (dir: 1 | -1): number | null => {
    let inside = exactMs;
    for (let i = 0; i < 2000; i++) {
      const t = inside + dir * 5 * DAY;
      if (dir < 0 && t < birth) return null;
      const v = dev(t);
      if (!Number.isFinite(v)) return null;
      if (v > 0) {
        let lo = inside, hi = t;
        while (Math.abs(hi - lo) > ROOT_TOL_MS) { const mid = (lo + hi) / 2; if (dev(mid) <= 0) lo = mid; else hi = mid; }
        return (lo + hi) / 2;
      }
      inside = t;
    }
    return null;
  };
  return { bas: edge(-1), bitis: edge(1) };
}

const moverKeys = (natal: NatalChart, opts: ProgressionOptions) => [...PLANETS.filter((k) => MOVERS.has(k)), ...(natal.angles && opts.birthLatitude !== null ? ['ascendant', 'midheaven'] : [])];
const natalTargets = (natal: NatalChart) => [...PLANETS, ...(natal.angles ? ['ascendant', 'midheaven'] : [])];

/** Hızlar (derece/gerçek yıl): İP noktası ilerletilmiş günlük hız; SA noktası ark hızı; natal 0. */
function speedOf(natal: NatalChart, s: Side, realMs: number, opts: ProgressionOptions): number | undefined {
  if (s.kind === 'natal') return 0;
  const progMs = toProgressed(natal, realMs);
  if (s.kind === 'sa') return (opts.solarArc ?? 'gercek') === 'naibod' ? NAIBOD_RATE : bodyPosition(new Date(progMs), 'sun').speed;
  if (s.key === 'ascendant' || s.key === 'midheaven') return undefined; // eksen hızı yönteme bağlı: yaklaşma hesaplanmaz
  return progPoint(s.key, progMs, opts.nodeType).speed;
}

/**
 * Doğum anı 1 gün kayarsa noktanın boylamı kaç derece kayar: natal ve SA noktası natal hızıyla (solar ark doğum anına
 * duyarsızdır: ilerletilmiş ve natal Güneş birlikte kayar), İP noktası ilerletilmiş hız × (1 − 1/Y) ile (ilerletilmiş an
 * doğumla birlikte kayar, yaş günü kadar geri çekilir).
 */
function birthSensitivity(natal: NatalChart, s: Side, realMs: number, opts: ProgressionOptions): number {
  if (s.kind !== 'ip') return natal.bodies.find((b) => b.key === s.key)?.speed ?? 0;
  return progPoint(s.key, toProgressed(natal, realMs), opts.nodeType).speed * (1 - 1 / TROPICAL_YEAR_DAYS);
}
/**
 * Açı kesinleşmesinin yarı belirsizliği (gün): doğum ±12 saat → fark kayması / göreli hız (en çok 10 yıl). Göreli hız
 * pencerede değişebilir (İP Merkür–Mars istasyona yaklaşırken yavaşlar): ilk tahminin iki ucundaki hız da denenir, en
 * küçüğü kullanılır (aralık daraltılmaz, gerekirse genişler).
 */
function aspectHalfDays(natal: NatalChart, a: Side, b: Side, realMs: number, opts: ProgressionOptions): number {
  const cap = MAX_UNCERTAIN_YEARS * TROPICAL_YEAR_DAYS;
  const shift = BIRTH_HALF_DAY * Math.abs(birthSensitivity(natal, a, realMs, opts) - birthSensitivity(natal, b, realMs, opts));
  const birth = Date.parse(natal.utc);
  const rel = (t: number) => Math.abs((speedOf(natal, a, Math.max(birth, t), opts) ?? 0) - (speedOf(natal, b, Math.max(birth, t), opts) ?? 0));
  const days = (r: number) => (r > 1e-6 ? Math.min((shift / r) * TROPICAL_YEAR_DAYS, cap) : cap);
  const first = days(rel(realMs));
  if (first >= cap) return cap;
  const r2 = Math.min(rel(realMs), rel(realMs - first * DAY), rel(realMs + first * DAY));
  return days(r2);
}

/**
 * Üç grubun nokta çiftleri. İP→Natal: hızlı İP noktaları (Güneş–Mars, eksenler) × natal gezegen ve eksenler. İP→İP: en az
 * biri hızlı olan İP çiftleri (iki yavaş nokta ömür boyu sabit açıda kalır; ASC–MC arası da sabittir). SA→Natal: yönlendirilmiş
 * gezegenler, Chiron, Kuzey Düğüm ve eksenler × natal gezegen ve eksenler (aynı nokta hariç).
 */
function buildPairs(natal: NatalChart, opts: ProgressionOptions): Array<[ProgressionGroup, Side, Side]> {
  const pairs: Array<[ProgressionGroup, Side, Side]> = [];
  const movers = moverKeys(natal, opts);
  // İP Güneş, Yükselen ve MC'nin kendi natal noktasıyla kavuşumu yalnız doğumdan sonraki ilk yıllarda ve tanım gereği oluşur
  // (gösterge değildir). Ay, Merkür, Venüs, Mars için geri dönüş anlamlıdır, kalır. (Bağımsız kontrol, İP Aşama 7.)
  const SELF_TRIVIAL = new Set(['sun', 'ascendant', 'midheaven']);
  for (const m of movers) for (const t of natalTargets(natal)) if (!(m === t && SELF_TRIVIAL.has(m))) pairs.push(['ip-natal', { kind: 'ip', key: m }, { kind: 'natal', key: t }]);
  const progAll = [...PLANETS, ...(natal.angles && opts.birthLatitude !== null ? ['ascendant', 'midheaven'] : [])];
  for (let i = 0; i < progAll.length; i++) for (let j = i + 1; j < progAll.length; j++) {
    const x = progAll[i]!, y = progAll[j]!;
    if (!movers.includes(x) && !movers.includes(y)) continue;
    if (x === 'ascendant' && y === 'midheaven') continue;
    pairs.push(['ip-ip', { kind: 'ip', key: x }, { kind: 'ip', key: y }]);
  }
  // Gerçek solar arkta SA Güneş = İP Güneş (tanım): açıları İP→Natal'da zaten var, SA'da tekrar sayılmaz.
  const saSun = (opts.solarArc ?? 'gercek') === 'naibod';
  for (const s of [...PLANETS, 'chiron', 'northNode', ...(natal.angles ? ['ascendant', 'midheaven'] : [])]) {
    if (s === 'sun' && !saSun) continue;
    for (const t of natalTargets(natal)) if (s !== t) pairs.push(['sa-natal', { kind: 'sa', key: s }, { kind: 'natal', key: t }]);
  }
  return pairs;
}
/**
 * Kendi natal noktasıyla kavuşum (Ay, Merkür, Venüs, Mars): yalnız gezegen doğumdan sonra orb dışına çıkıp geri döndüyse
 * (geri hareketle ya da Ay'ın turu) gösterge sayılır. Doğumdan beri orb içinde kalmışsa tanım gereğidir (bebeklikte
 * İP Mars–natal Mars kavuşumu gibi). İlerletilmiş günde 6 saatlik adımla taranır (ömür boyu en çok ~400 örnek).
 */
function leftOrbSinceBirth(natal: NatalChart, key: string, untilRealMs: number, orb: number, opts: ProgressionOptions): boolean {
  const n = natalPoint(natal, key);
  if (n === null) return false;
  const b = Date.parse(natal.utc), end = toProgressed(natal, untilRealMs);
  for (let t = b; t <= end; t += DAY / 4) {
    if (separation(progPoint(key, t, opts.nodeType).longitude, n) > orb) return true;
  }
  return false;
}
const isSelf = (a: Side, b: Side) => a.kind === 'ip' && b.kind === 'natal' && a.key === b.key;
/**
 * İP→İP'de yavaş taraf (Jüpiter–Plüton) doğum konumundan orb kadar ayrılmamışsa açı İP→Natal'daki açının tekrarıdır
 * (bebeklikte "İP Güneş–İP Neptün" = "İP Güneş–natal Neptün"); sayılmaz. Bağımsız kontrol, İP Aşama 7.
 */
function duplicateOfNatal(natal: NatalChart, a: Side, b: Side, realMs: number, orb: number, opts: ProgressionOptions, cache: Map<string, number>): boolean {
  if (a.kind !== 'ip' || b.kind !== 'ip') return false;
  for (const s of [a, b]) {
    if (MOVERS.has(s.key)) continue;
    const p = sideLon(natal, s, realMs, opts, cache), n = natalPoint(natal, s.key);
    if (p !== null && n !== null && separation(p, n) <= orb) return true;
  }
  return false;
}

const isFast = (a: Side, b: Side) => [a.key, b.key].some((k) => k === 'moon' || ((k === 'ascendant' || k === 'midheaven') && (a.kind === 'ip' || b.kind === 'ip')));

/** Bir gerçek tarihte üç gruptaki açılar; her biri için yaklaşma ve ±pencere içindeki kesinleşme tarihleri. */
export function progressionAspects(natal: NatalChart, at: Date, opts: ProgressionOptions, windowYears = 5): ProgAspect[] {
  const realMs = at.getTime();
  const orb = opts.orb ?? PROGRESSION_ORB;
  const table = aspectTable(!!opts.includeMinor);
  const cache = new Map<string, number>();
  const pairs = buildPairs(natal, opts);
  const out: ProgAspect[] = [];
  const W = windowYears * TROPICAL_YEAR_DAYS * DAY;
  for (const [grup, a, b] of pairs) {
    const la = sideLon(natal, a, realMs, opts, cache), lb = sideLon(natal, b, realMs, opts, cache);
    if (la === null || lb === null) continue;
    const sep = separation(la, lb);
    let best: [AspectType, number, number] | null = null;
    for (const [type, angle] of table) {
      const o = Math.abs(sep - angle);
      if (o <= orb && (!best || o < best[2])) best = [type, angle, o];
    }
    if (!best) continue;
    const [type, angle, o] = best;
    if (isSelf(a, b) && angle === 0 && !leftOrbSinceBirth(natal, a.key, realMs, orb, opts)) continue; // tanım gereği kavuşum
    if (duplicateOfNatal(natal, a, b, realMs, orb, opts, cache)) continue; // İP→Natal'daki açının tekrarı
    const va = speedOf(natal, a, realMs, opts), vb = speedOf(natal, b, realMs, opts);
    const applying = va === undefined || vb === undefined ? null : applyingOf({ key: 'a', longitude: la, speed: va }, { key: 'b', longitude: lb, speed: vb }, angle);
    // İP Ay ve İP eksenler hızlı (yılda ~13° / ~1°): 15 günde bir örnek; diğerleri 60 günde bir
    const step = (isFast(a, b) ? 15 : 60) * DAY;
    const lo = Math.max(Date.parse(natal.utc), realMs - W);
    const times = exactTimes(natal, a, b, angle, lo, realMs + W, step, opts, cache);
    // Eksen içeren açılarda hız tanımsız (yönteme bağlı): yön, seçilen ana en yakın kesinleşmenin ileride ya da geride
    // olmasından bulunur (bağımsız kontrol, İP Aşama 4: önceden null kalıyor ve ekranda "tam" görünüyordu).
    let dir = applying;
    if (dir === null && times.length) {
      const nearest = times.reduce((x, y) => (Math.abs(y - realMs) < Math.abs(x - realMs) ? y : x));
      if (Math.abs(nearest - realMs) > 60_000) dir = nearest > realMs;
    }
    const yaklasik = approxAspect(natal, grup, a.key, b.key);
    out.push({
      grup, a: a.key, b: b.key, type, angle, orb: o, maxOrb: orb, applying: dir,
      kesinlesme: yaklasik ? [] : times.map((t) => new Date(t).toISOString()),
      yaklasik, kesinlesmeAraligi: yaklasik ? times.map((t) => monthRange(natal, t, aspectHalfDays(natal, a, b, t, opts))) : [],
    });
  }
  return out.sort((x, y) => x.orb - y.orb);
}

// ---------- İlerletilmiş Ay ----------
export const PHASES = ['yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'dolunay', 'kuculen-siskin', 'son-dordun', 'balzamik'] as const;
export type Phase = (typeof PHASES)[number];
/**
 * Ay fazı modeli (uygulamada TEK model; doğum Ay fazı da bunu kullanır — advanced.moonPhase, natal yorum, İlerletilmiş Ay):
 * Rudhyar'ın sekizli lunasyon modeli, Güneş–Ay açısı 0°'dan başlayan 45°'lik dilimler (alt sınır dahil).
 * Doğum Ay fazı astrolojide bu modelle okunur ve faz metinleri (natal-ek ayFazi, ilerletilmis-ay) bu modelin diliyle yazılmıştır.
 * Ay Takviminin anlık evre adı (sky.moonPhaseName, ana evreler ±22,5° merkezli) gökyüzü takvimi içindir; doğum fazında kullanılmaz.
 */
export const phaseOf = (elongation: number): Phase => PHASES[Math.floor(norm(elongation) / 45) % 8]!;
/** Faz adlarının tek Türkçe sözlüğü (ilerletilmis-ay.json fazAd ile aynı; test korur). */
export const PHASE_TR: Readonly<Record<Phase, string>> = localized<Record<Phase, string>>({ 'yeni-ay': 'Yeni Ay', hilal: 'Büyüyen Hilal', 'ilk-dordun': 'İlk Dördün', 'buyuyen-siskin': 'Büyüyen Şişkin Ay', dolunay: 'Dolunay', 'kuculen-siskin': 'Küçülen Şişkin Ay', 'son-dordun': 'Son Dördün', balzamik: 'Balzamik Ay' }, {
  'yeni-ay': 'New Moon', hilal: 'Waxing Crescent', 'ilk-dordun': 'First Quarter', 'buyuyen-siskin': 'Waxing Gibbous', dolunay: 'Full Moon', 'kuculen-siskin': 'Waning Gibbous', 'son-dordun': 'Last Quarter', balzamik: 'Balsamic Moon',
});

export type ProgMoon = {
  readonly boylam: number; readonly sign: Sign; readonly degreeInSign: number;
  readonly natalEv: number | null; readonly ipEv: number | null;
  readonly uzanim: number; readonly faz: Phase;
  readonly oncekiBurcGecisi: string | null; readonly sonrakiBurcGecisi: { readonly tarih: string; readonly burc: Sign } | null;
  readonly oncekiNatalEvGecisi: string | null; readonly sonrakiNatalEvGecisi: { readonly tarih: string; readonly ev: number } | null;
  /** İP evlerindeki geçişler (İP evleri zamanla döner; saat ya da konum bilinmiyorsa null). */
  readonly oncekiIpEvGecisi: string | null; readonly sonrakiIpEvGecisi: { readonly tarih: string; readonly ev: number } | null;
  /** Bir sonraki temel faz (Yeni Ay, İlk Dördün, Dolunay, Son Dördün) ve gerçek tarihi. */
  readonly sonrakiAnaFaz: { readonly faz: Phase; readonly tarih: string } | null;
  /**
   * Doğum saati bilinmiyorsa İP Ay yaklaşıktır (±6–7°; tarihler ~±6 ay kayar, denetim bulgu 7): yukarıdaki tarihler yalnız
   * sıralama içindir, gösterilmez; yerine `aralik` (ay/yıl). Saat biliniyorsa false ve null.
   */
  readonly yaklasik: boolean;
  readonly aralik: {
    readonly oncekiBurcGecisi: YaklasikAralik | null; readonly sonrakiBurcGecisi: YaklasikAralik | null; readonly sonrakiAnaFaz: YaklasikAralik | null;
  } | null;
};

/** f(t) = 0 kesişimini [from, to] içinde ileri ya da geri ilk olarak bulur. */
function firstCrossing(f: (t: number) => number, from: number, to: number, step: number): number | null {
  const dir = to >= from ? 1 : -1;
  let pt = from, pf = f(from);
  for (let t = from + dir * step; dir > 0 ? t <= to : t >= to; t += dir * step) {
    const v = f(t);
    if (Math.sign(v) !== Math.sign(pf) && Math.abs(v - pf) < 90) {
      let lo = Math.min(pt, t), hi = Math.max(pt, t), flo = f(lo);
      while (hi - lo > ROOT_TOL_MS) { const mid = (lo + hi) / 2; const fm = f(mid); if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid; }
      return (lo + hi) / 2;
    }
    pt = t; pf = v;
  }
  return null;
}

/** İlerletilmiş Ay: konum, evler, faz; önceki/sonraki burç ve natal ev geçişi; sonraki temel faz (gerçek tarihlerle). */
export function progressedMoon(natal: NatalChart, at: Date, opts: ProgressionOptions): ProgMoon {
  const realMs = at.getTime();
  const birth = Date.parse(natal.utc);
  const moonAt = (t: number) => bodyPosition(new Date(toProgressed(natal, t)), 'moon').longitude;
  const sunAt = (t: number) => bodyPosition(new Date(toProgressed(natal, t)), 'sun').longitude;
  const lon = moonAt(realMs);
  const z = zodiacOf(lon);
  const axes = progressedAxes(natal, toProgressed(natal, realMs), opts);
  const nc = natalCusps(natal);
  const step = 15 * DAY;
  const span = 4 * TROPICAL_YEAR_DAYS * DAY; // İP Ay bir burcu ~2,3 yılda geçer
  const signIdx = Math.floor(lon / 30);
  const nextB = (signIdx + 1) * 30, prevB = signIdx * 30;
  const nextSign = firstCrossing((t) => signedDiff(moonAt(t) - nextB), realMs, realMs + span, step);
  const prevSign = firstCrossing((t) => signedDiff(moonAt(t) - prevB), realMs, Math.max(birth, realMs - span), step);
  let nextHouse: { tarih: string; ev: number } | null = null, prevHouse: string | null = null;
  if (nc) {
    const ev = houseOf(lon, nc);
    const nextCusp = nc[ev % 12]!, thisCusp = nc[ev - 1]!;
    const tn = firstCrossing((t) => signedDiff(moonAt(t) - nextCusp), realMs, realMs + 2 * span, step);
    if (tn !== null) nextHouse = { tarih: new Date(tn).toISOString(), ev: (ev % 12) + 1 };
    const tp = firstCrossing((t) => signedDiff(moonAt(t) - thisCusp), realMs, Math.max(birth, realMs - 2 * span), step);
    if (tp !== null) prevHouse = new Date(tp).toISOString();
  }
  const el = norm(lon - sunAt(realMs));
  const nextMain = (Math.floor(el / 90) + 1) * 90;
  const tf = firstCrossing((t) => signedDiff(moonAt(t) - sunAt(t) - nextMain), realMs, realMs + 12 * TROPICAL_YEAR_DAYS * DAY, 30 * DAY);
  return {
    boylam: lon, sign: z.sign, degreeInSign: z.degreeInSign,
    natalEv: nc ? houseOf(lon, nc) : null, ipEv: axes ? houseOf(lon, axes.cusps) : null,
    uzanim: el, faz: phaseOf(el),
    oncekiBurcGecisi: prevSign === null ? null : new Date(prevSign).toISOString(),
    sonrakiBurcGecisi: nextSign === null ? null : { tarih: new Date(nextSign).toISOString(), burc: zodiacOf(norm(nextB + 0.01)).sign },
    oncekiNatalEvGecisi: prevHouse, sonrakiNatalEvGecisi: nextHouse,
    ...(() => {
      if (!axes) return { oncekiIpEvGecisi: null, sonrakiIpEvGecisi: null };
      // İP Ay İP evlerinde ~2–3 yılda bir ev değiştirir: 8 yıllık pencere, 15 günlük adım
      const W8 = 2 * span;
      const next = ipHouseChanges(natal, 'moon', realMs, realMs + W8, step, opts)[0];
      const prevList = ipHouseChanges(natal, 'moon', Math.max(birth, realMs - W8), realMs, step, opts);
      const prev = prevList[prevList.length - 1];
      return { oncekiIpEvGecisi: prev ? new Date(prev.t).toISOString() : null, sonrakiIpEvGecisi: next ? { tarih: new Date(next.t).toISOString(), ev: next.ev } : null };
    })(),
    sonrakiAnaFaz: tf === null ? null : { faz: phaseOf(norm(nextMain) + 0.001), tarih: new Date(tf).toISOString() },
    yaklasik: !natal.timeKnown,
    aralik: natal.timeKnown ? null : {
      oncekiBurcGecisi: prevSign === null ? null : monthRange(natal, prevSign, IP_SELF_HALF_DAYS),
      sonrakiBurcGecisi: nextSign === null ? null : monthRange(natal, nextSign, IP_SELF_HALF_DAYS),
      sonrakiAnaFaz: tf === null ? null : monthRange(natal, tf, IP_SELF_HALF_DAYS),
    },
  };
}

// ---------- Zaman çizelgesi ----------
export type TimelineEvent = {
  readonly tarih: string;
  readonly tur: 'aci' | 'burc-gecisi' | 'ev-gecisi' | 'faz' | 'istasyon';
  readonly grup?: ProgressionGroup;
  readonly a?: string; readonly b?: string; readonly aci?: AspectType;
  readonly nokta?: string; readonly burc?: Sign; readonly ev?: number; readonly faz?: Phase; readonly yon?: 'geri' | 'ileri';
  /** Ev geçişinin ev sistemi: doğum haritası evleri ya da (zamanla dönen) İP evleri. Alan yoksa 'natal'. */
  readonly sistem?: 'natal' | 'ip';
  /**
   * Yalnız doğum saati bilinmiyorsa ve olay İP noktasına ya da Ay'a bağlıysa (denetim bulgu 7): `tarih` öğle haritasına göredir, yalnız sıralama
   * içindir ve gösterilmez; olası ay/yıl aralığı `aralik`. Saat biliniyorsa alanlar yoktur (yanıt değişmez).
   */
  readonly yaklasik?: true;
  readonly aralik?: YaklasikAralik;
};

/**
 * Bir noktanın İP evi zaman içinde (gerçek tarih ms). İP evleri İP eksenleriyle birlikte döner; nokta da hareket eder.
 * Eksen yoksa null.
 */
function ipHouseAt(natal: NatalChart, key: string, realMs: number, opts: ProgressionOptions): number | null {
  const progMs = toProgressed(natal, realMs);
  const ax = progressedAxes(natal, progMs, opts);
  return ax ? houseOf(progPoint(key, progMs, opts.nodeType).longitude, ax.cusps) : null;
}

/**
 * İP ev geçişleri [from, to] içinde: örneklerde İP evi değişince ikiye bölme (~1 dk) ile geçiş anı bulunur. Yön, yeni evin
 * eski evin bir sonrakisi olup olmamasından (ileri) belirlenir. Bir aralıkta birden çok değişim varsa her biri ayrı bulunur.
 */
function ipHouseChanges(natal: NatalChart, key: string, from: number, to: number, step: number, opts: ProgressionOptions): Array<{ t: number; ev: number; yon: 'ileri' | 'geri' }> {
  const out: Array<{ t: number; ev: number; yon: 'ileri' | 'geri' }> = [];
  let pt = from, ph = ipHouseAt(natal, key, from, opts);
  if (ph === null) return out;
  for (let t = from + step; t <= to + step; t += step) {
    const tt = Math.min(t, to);
    const h = ipHouseAt(natal, key, tt, opts)!;
    if (h !== ph) {
      // Aralıkta tek geçiş varsayımıyla ilk değişim anı; sonra kalan kısım yeniden taranır
      let lo = pt, hi = tt;
      while (hi - lo > ROOT_TOL_MS) { const mid = (lo + hi) / 2; if (ipHouseAt(natal, key, mid, opts) === ph) lo = mid; else hi = mid; }
      const at = (lo + hi) / 2, ev = ipHouseAt(natal, key, hi, opts)!;
      out.push({ t: at, ev, yon: ev === (ph % 12) + 1 ? 'ileri' : 'geri' });
      pt = hi; ph = ev;
      if (ph !== h) { t = hi; continue; } // aynı aralıkta ikinci geçiş: oradan sürdür
    }
    pt = tt; ph = h;
    if (tt === to) break;
  }
  return out;
}

/**
 * [from, to] gerçek tarih aralığındaki olaylar, kronolojik: kesinleşen açılar (üç grup), İP Güneş–Mars ve Ay burç geçişleri,
 * natal ev geçişleri, İP Ay–Güneş ana fazları (Yeni Ay, İlk Dördün, Dolunay, Son Dördün), İP gezegen istasyonları.
 */
export function progressionTimeline(natal: NatalChart, from: Date, to: Date, opts: ProgressionOptions): TimelineEvent[] {
  const birth = Date.parse(natal.utc);
  const a0 = Math.max(birth, from.getTime()), a1 = to.getTime();
  if (!(a1 > a0)) return [];
  const cache = new Map<string, number>();
  const table = aspectTable(!!opts.includeMinor);
  const ev: TimelineEvent[] = [];
  const iso = (t: number) => new Date(t).toISOString();
  // Açılar
  for (const [grup, a, b] of buildPairs(natal, opts)) {
    for (const [type, angle] of table) {
      for (const t of exactTimes(natal, a, b, angle, a0, a1, (isFast(a, b) ? 15 : 60) * DAY, opts, cache)) {
        // Kendi natal noktasıyla tam kavuşum yalnız gerçek bir dönüşse (önce orb dışına çıkmışsa) olaydır
        if (isSelf(a, b) && angle === 0 && !leftOrbSinceBirth(natal, a.key, t, opts.orb ?? PROGRESSION_ORB, opts)) continue;
        if (duplicateOfNatal(natal, a, b, t, opts.orb ?? PROGRESSION_ORB, opts, cache)) continue;
        ev.push({ tarih: iso(t), tur: 'aci', grup, a: a.key, b: b.key, aci: type, ...(approxAspect(natal, grup, a.key, b.key) ? { yaklasik: true as const, aralik: monthRange(natal, t, aspectHalfDays(natal, a, b, t, opts)) } : {}) });
      }
    }
  }
  // Burç ve natal ev geçişleri (İP Güneş–Mars ve Ay)
  const nc = natalCusps(natal);
  for (const k of ['sun', 'moon', 'mercury', 'venus', 'mars'] as const) {
    const lonAt = (t: number) => progPoint(k, toProgressed(natal, t), opts.nodeType).longitude;
    const step = (k === 'moon' ? 15 : 60) * DAY;
    const bounds = [...Array.from({ length: 12 }, (_, i) => ({ deg: i * 30, kind: 'burc' as const, i })), ...(nc ? nc.map((c, i) => ({ deg: c, kind: 'ev' as const, i })) : [])];
    let pt = a0, pl = lonAt(a0);
    for (let t = a0 + step; t <= a1 + step; t += step) {
      const tt = Math.min(t, a1);
      const l = lonAt(tt);
      for (const bd of bounds) {
        const f0 = signedDiff(pl - bd.deg), f1 = signedDiff(l - bd.deg);
        if (Math.sign(f0) !== Math.sign(f1) && Math.abs(f1 - f0) < 90) {
          let lo = pt, hi = tt, flo = f0;
          while (hi - lo > ROOT_TOL_MS) { const mid = (lo + hi) / 2; const fm = signedDiff(lonAt(mid) - bd.deg); if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid; }
          const at = (lo + hi) / 2;
          const forward = f1 > f0; // ileri yönde geçiş
          const approx = ipSelfApprox(natal, at);
          if (bd.kind === 'burc') ev.push({ tarih: iso(at), tur: 'burc-gecisi', nokta: k, burc: zodiacOf(norm(bd.deg + (forward ? 0.01 : -0.01))).sign, yon: forward ? 'ileri' : 'geri', ...approx });
          else ev.push({ tarih: iso(at), tur: 'ev-gecisi', nokta: k, ev: forward ? bd.i + 1 : (bd.i === 0 ? 12 : bd.i), yon: forward ? 'ileri' : 'geri', sistem: 'natal', ...approx });
        }
      }
      pt = tt; pl = l;
      if (tt === a1) break;
    }
  }
  // İP ev geçişleri (İP evleri İP eksenleriyle döner; saat ya da konum yoksa yok)
  if (natal.angles && opts.birthLatitude !== null) {
    for (const k of ['sun', 'moon', 'mercury', 'venus', 'mars'] as const) {
      for (const c of ipHouseChanges(natal, k, a0, a1, (k === 'moon' ? 15 : 60) * DAY, opts)) {
        ev.push({ tarih: iso(c.t), tur: 'ev-gecisi', nokta: k, ev: c.ev, yon: c.yon, sistem: 'ip' });
      }
    }
  }
  // Ay–Güneş ana fazları
  const elAt = (t: number) => norm(progPoint('moon', toProgressed(natal, t), opts.nodeType).longitude - progPoint('sun', toProgressed(natal, t), opts.nodeType).longitude);
  for (const target of [0, 90, 180, 270]) {
    let pt = a0, pf = signedDiff(elAt(a0) - target);
    for (let t = a0 + 30 * DAY; t <= a1 + 30 * DAY; t += 30 * DAY) {
      const tt = Math.min(t, a1);
      const v = signedDiff(elAt(tt) - target);
      if (Math.sign(v) !== Math.sign(pf) && Math.abs(v - pf) < 90) {
        let lo = pt, hi = tt, flo = pf;
        while (hi - lo > ROOT_TOL_MS) { const mid = (lo + hi) / 2; const fm = signedDiff(elAt(mid) - target); if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid; }
        const at = (lo + hi) / 2;
        ev.push({ tarih: iso(at), tur: 'faz', faz: PHASES[target / 45]!, ...ipSelfApprox(natal, at) });
      }
      pt = tt; pf = v;
      if (tt === a1) break;
    }
  }
  // İstasyonlar: ilerletilmiş hızın işaret değiştirdiği gerçek tarihler
  for (const k of ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'chiron'] as const) {
    const sp = (t: number) => bodyPosition(new Date(toProgressed(natal, t)), k).speed;
    let pt = a0, pv = sp(a0);
    const step = 30 * DAY;
    for (let t = a0 + step; t <= a1 + step; t += step) {
      const tt = Math.min(t, a1);
      const v = sp(tt);
      if (Math.sign(v) !== Math.sign(pv)) {
        let lo = pt, hi = tt, vlo = pv;
        while (hi - lo > ROOT_TOL_MS) { const mid = (lo + hi) / 2; const vm = sp(mid); if (Math.sign(vm) === Math.sign(vlo)) { lo = mid; vlo = vm; } else hi = mid; }
        const at = (lo + hi) / 2;
        ev.push({ tarih: iso(at), tur: 'istasyon', nokta: k, yon: v < 0 ? 'geri' : 'ileri', ...ipSelfApprox(natal, at) });
      }
      pt = tt; pv = v;
      if (tt === a1) break;
    }
  }
  return ev.sort((x, y) => x.tarih.localeCompare(y.tarih));
}
