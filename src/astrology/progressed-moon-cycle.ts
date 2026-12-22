import { L as dil, localized } from '../i18n/locale.ts';
import { bodyPosition } from '../ephemeris/swiss.ts';
import type { NatalChart } from './natal.ts';
import { ageYears, aspectOrbWindow, PHASES, phaseOf, progressionAspects, progressionTimeline, ROOT_TOL_MS, toProgressed, type Phase, type ProgAspect, type ProgressedState, type ProgressionOptions } from './progression-engine.ts';
import { TROPICAL_YEAR_DAYS } from './returns.ts';
import { MAJOR_ASPECTS, MINOR_ASPECTS, type AspectType } from './aspects.ts';
import { zodiacOf, type Sign } from './zodiac.ts';

/**
 * İlerletilmiş Ay Döngüleri modülü (talimat 03.12.2026, docs/talimatlar/ilerletilmis-ay-donguleri.md).
 *
 * Bu dosya mevcut motoru (progression-engine.ts) DEĞİŞTİRMEZ; onun üzerine kurulur:
 * - İP Güneş ve İP Ay boylamları aynı yoldan gelir: Swiss Ephemeris, ikincil progresyon (1 gün = 1 tropikal yıl, toProgressed).
 * - Faz açısı = (İP Ay − İP Güneş + 360) mod 360; sınıflandırma motorun phaseOf'u (45°'lik dilimler, alt sınır dahil).
 * - Faz sınırlarının gerçek tarihleri: faz açısının 0°, 45°, …, 315° değerlerinden geçtiği an ikiye bölmeyle (0,5 sn tolerans) bulunur.
 *   Sabit dönem süresi (2,5 yıl, 3,7 yıl, 29,5 yıl) hiçbir yerde kullanılmaz.
 * - İP Ay İP Güneş'ten her zaman hızlıdır (İP Ay ~12–15°/yıl, İP Güneş ~1°/yıl), bu yüzden faz açısı doğum sonrası tek yönde artar;
 *   tarama adımı 30 gün (~1°) bir sınırı atlamaz.
 */

const DAY = 86_400_000;
const YEAR = TROPICAL_YEAR_DAYS * DAY;
const norm = (x: number) => ((x % 360) + 360) % 360;
const signedDiff = (x: number) => ((((x % 360) + 540) % 360) - 180);

/** Gerçek tarihte (ms) İP Güneş ve İP Ay boylamı. */
export function progressedLights(natal: NatalChart, realMs: number): { sun: number; moon: number } {
  const p = new Date(toProgressed(natal, realMs));
  return { sun: bodyPosition(p, 'sun').longitude, moon: bodyPosition(p, 'moon').longitude };
}

/** Faz açısı (yönlü Güneş–Ay açısı) = (Ay − Güneş + 360) mod 360. */
export const phaseAngle = (moon: number, sun: number) => norm(moon - sun);

const elongationAt = (natal: NatalChart, realMs: number) => { const l = progressedLights(natal, realMs); return phaseAngle(l.moon, l.sun); };

/** Faz açısının `target` dereceden geçtiği an: [lo, hi] aralığında işaret değişimi varsayımıyla ikiye bölme (ROOT_TOL_MS). */
function bisect(natal: NatalChart, target: number, lo: number, hi: number): number {
  let flo = signedDiff(elongationAt(natal, lo) - target);
  while (hi - lo > ROOT_TOL_MS) {
    const mid = (lo + hi) / 2;
    const fm = signedDiff(elongationAt(natal, mid) - target);
    if (Math.sign(fm) === Math.sign(flo) && fm !== 0) { lo = mid; flo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * [from, to] aralığında faz açısının 45°'nin katlarından geçtiği bütün anlar (kronolojik). Her kesişim: hedef açı ve yeni faz.
 * f = signedDiff(açı − hedef) negatiften pozitife geçer (açı artar); |Δ| < 90 koşulu ±180° sarılmasını eler.
 */
export function phaseBoundaries(natal: NatalChart, from: number, to: number, step = 30 * DAY): Array<{ t: number; aci: number; faz: Phase }> {
  const out: Array<{ t: number; aci: number; faz: Phase }> = [];
  let pt = from, pe = elongationAt(natal, from);
  for (let t = from + step; t <= to + step; t += step) {
    const tt = Math.min(t, to);
    const e = elongationAt(natal, tt);
    // pe → e arasındaki ileri yay (açı tek yönde artar); her 45° katı için kesişim
    const fwd = norm(e - pe);
    if (fwd > 0 && fwd < 90) {
      const firstK = Math.floor(pe / 45) + 1;
      for (let k = firstK; k * 45 <= pe + fwd + 1e-9; k++) {
        const target = norm(k * 45);
        out.push({ t: bisect(natal, target, pt, tt), aci: target, faz: phaseOf(target) });
      }
    }
    pt = tt; pe = e;
    if (tt === to) break;
  }
  return out;
}

/** `at` anından önceki son Yeni Ay (faz açısının 0°'dan geçişi); en çok `maxYears` geriye bakılır. Yoksa null. */
function previousNewMoon(natal: NatalChart, at: number, maxYears = 40): number | null {
  // Geriye doğru 2 yıllık parçalarla tara; her parçada ileri kesişimleri bul, en sondakini al
  const chunk = 2 * YEAR;
  for (let end = at; end > at - maxYears * YEAR; end -= chunk) {
    const start = end - chunk;
    const hits = phaseBoundaries(natal, start, end).filter((b) => b.aci === 0);
    if (hits.length) return hits[hits.length - 1]!.t;
  }
  return null;
}

export type PhaseSpan = {
  readonly faz: Phase;
  /** Fazın başladığı ve bittiği gerçek an (ISO, UTC). */
  readonly bas: string; readonly bitis: string;
  /** Başlangıç ve bitişte yaş (yıl; doğumdan önceyse negatif). */
  readonly basYas: number; readonly bitisYas: number;
  readonly durum: 'tamamlandi' | 'mevcut' | 'yaklasan';
};

export type Lights = {
  readonly gunes: { readonly boylam: number; readonly sign: Sign; readonly degreeInSign: number };
  readonly ay: { readonly boylam: number; readonly sign: Sign; readonly degreeInSign: number };
  /** Yönlü Güneş–Ay faz açısı (derece). */
  readonly fazAcisi: number;
  readonly faz: Phase;
};

export type MoonCycle = {
  /** Doğum anındaki Güneş, Ay ve faz (doğuştan gelen potansiyel). */
  readonly natal: Lights;
  /** Seçili tarihteki İP Güneş, İP Ay ve faz (dönemsel gelişim). */
  readonly ilerletilmis: Lights;
  /** Faz açısının içinde bulunulan 45°'lik dilimdeki konumu, % (açısal ilerleme). */
  readonly acisalIlerleme: number;
  readonly mevcut: {
    readonly faz: Phase; readonly bas: string; readonly bitis: string;
    readonly toplamGun: number; readonly gecenGun: number; readonly kalanGun: number;
    /** Gerçek başlangıç ve bitiş tarihlerine göre zaman içindeki ilerleme, % (açısal ilerlemeden farklı). */
    readonly zamansalIlerleme: number;
  };
  readonly sonraki: { readonly faz: Phase; readonly bas: string };
  /** İçinde bulunulan İP Yeni Ay'dan sonrakine sekiz faz (kronolojik). */
  readonly dongu: readonly PhaseSpan[];
  readonly donguBaslangic: string;
  readonly sonrakiDonguBaslangic: string;
};

const lightsOf = (sun: number, moon: number): Lights => {
  const zs = zodiacOf(sun), zm = zodiacOf(moon), el = phaseAngle(moon, sun);
  return { gunes: { boylam: sun, sign: zs.sign, degreeInSign: zs.degreeInSign }, ay: { boylam: moon, sign: zm.sign, degreeInSign: zm.degreeInSign }, fazAcisi: el, faz: phaseOf(el) };
};

/**
 * Seçili tarihteki faz, mevcut fazın gerçek başlangıç/bitişi ve içinde bulunulan ~30 yıllık döngünün sekiz fazı.
 * Döngü başı doğumdan önceyse (ilk döngü) tarihler yine gerçek efemeris hesabıdır; yaş negatif görünür.
 */
export function moonCycle(natal: NatalChart, at: Date): MoonCycle {
  const realMs = at.getTime();
  const nSun = natal.bodies.find((b) => b.key === 'sun')!.longitude, nMoon = natal.bodies.find((b) => b.key === 'moon')!.longitude;
  const now = progressedLights(natal, realMs);
  const ip = lightsOf(now.sun, now.moon);
  const start = previousNewMoon(natal, realMs);
  if (start === null) throw new RangeError(dil('İlerletilmiş Yeni Ay bulunamadı.', 'The progressed New Moon could not be found.'));
  // Döngünün 8 sınırı (45°…360°): başlangıçtan ileri tarama; 360° = sonraki Yeni Ay
  const bounds = phaseBoundaries(natal, start + 60_000, start + 40 * YEAR).slice(0, 8);
  if (bounds.length < 8) throw new RangeError(dil('İlerletilmiş Ay döngüsü tamamlanamadı.', 'The progressed Moon cycle could not be completed.'));
  const edges = [start, ...bounds.map((b) => b.t)];
  const iso = (t: number) => new Date(t).toISOString();
  const dongu: PhaseSpan[] = PHASES.map((faz, i) => {
    const a = edges[i]!, b = edges[i + 1]!;
    return { faz, bas: iso(a), bitis: iso(b), basYas: ageYears(natal, a), bitisYas: ageYears(natal, b), durum: b <= realMs ? 'tamamlandi' : a <= realMs ? 'mevcut' : 'yaklasan' };
  });
  const idx = Math.max(0, dongu.findIndex((d) => d.durum === 'mevcut'));
  const cur = dongu[idx]!;
  const a = Date.parse(cur.bas), b = Date.parse(cur.bitis);
  const next = idx < 7 ? dongu[idx + 1]! : { faz: 'yeni-ay' as Phase, bas: cur.bitis };
  return {
    natal: lightsOf(nSun, nMoon),
    ilerletilmis: ip,
    acisalIlerleme: ((ip.fazAcisi - Math.floor(ip.fazAcisi / 45) * 45) / 45) * 100,
    mevcut: {
      faz: cur.faz, bas: cur.bas, bitis: cur.bitis,
      toplamGun: (b - a) / DAY, gecenGun: (realMs - a) / DAY, kalanGun: (b - realMs) / DAY,
      zamansalIlerleme: Math.min(100, Math.max(0, ((realMs - a) / (b - a)) * 100)),
    },
    sonraki: { faz: next.faz, bas: next.bas },
    dongu,
    donguBaslangic: iso(start),
    sonrakiDonguBaslangic: iso(edges[8]!),
  };
}

// ---------- Ay'ın açıları ----------
const MOON_MINOR = new Set(['semisextile', 'semisquare', 'sesquiquadrate', 'quincunx']);
const MOON_MAJOR = new Set(['conjunction', 'sextile', 'square', 'trine', 'opposition']);

export type MoonAspect = ProgAspect & {
  /** Ay'ın açı yaptığı nokta ve hangi haritada olduğu. */
  readonly hedef: string; readonly hedefHarita: 'natal' | 'ilerletilmis';
  readonly grubu: 'majör' | 'minör';
  /** İki nokta arasındaki gerçek açısal uzaklık (0–180°). */
  readonly uzaklik: number;
};

/**
 * İP Ay'ın natal ve İP noktalarla açıları: motorun progressionAspects'i (orb varsayılan 1°, yaklaşan/ayrılan gerçek hızlardan,
 * kesinleşme anları) küçük açılarla çağrılır; yalnız Ay'lı olanlar alınır. Quintile (72°) talimat listesinde olmadığı için çıkarılır.
 */
export function moonAspects(natal: NatalChart, at: Date, opts: ProgressionOptions, state: ProgressedState): MoonAspect[] {
  const all = progressionAspects(natal, at, { ...opts, includeMinor: true });
  const ipLon = (k: string): number | null => {
    const n = state.noktalar.find((x) => x.key === k);
    if (n) return n.longitude;
    if (k === 'ascendant') return state.eksenler?.ascendant ?? null;
    if (k === 'midheaven') return state.eksenler?.midheaven ?? null;
    return null;
  };
  const natalLon = (k: string): number | null => {
    const b = natal.bodies.find((x) => x.key === k);
    if (b) return b.longitude;
    if (k === 'ascendant') return natal.angles?.ascendant.longitude ?? null;
    if (k === 'midheaven') return natal.angles?.midheaven.longitude ?? null;
    return null;
  };
  const moon = ipLon('moon')!;
  return all.filter((x) => (x.grup === 'ip-natal' && x.a === 'moon') || (x.grup === 'ip-ip' && (x.a === 'moon' || x.b === 'moon')))
    .filter((x) => MOON_MAJOR.has(x.type) || MOON_MINOR.has(x.type))
    .map((x) => {
      const hedef = x.a === 'moon' ? x.b : x.a;
      const tl = x.grup === 'ip-natal' ? natalLon(hedef) : ipLon(hedef);
      // Gerçek açısal uzaklık doğrudan iki konumdan (0–180°); motorun orb'u |uzaklık − açı|
      const uzaklik = tl === null ? x.angle : Math.abs(signedDiff(moon - tl));
      return { ...x, hedef, hedefHarita: x.grup === 'ip-natal' ? 'natal' as const : 'ilerletilmis' as const, grubu: MOON_MAJOR.has(x.type) ? 'majör' as const : 'minör' as const, uzaklik };
    })
    .sort((p, q) => (p.grubu === q.grubu ? p.orb - q.orb : p.grubu === 'majör' ? -1 : 1));
}


// ---------- Ay olayları ----------
export type MoonEventRaw = {
  readonly tarih: string;
  readonly tur: 'faz' | 'burc' | 'natal-ev' | 'ip-ev' | 'aci';
  readonly faz?: Phase; readonly burc?: Sign; readonly ev?: number; readonly yon?: 'ileri' | 'geri';
  readonly hedef?: string; readonly hedefHarita?: 'natal' | 'ilerletilmis'; readonly aci?: AspectType;
  /** Açı olayları (ve Güneş–Ay açısıyla birleşen faz olayları): 1° orb penceresinin gerçek başlangıç ve bitişi (ISO). */
  readonly orbBas?: string | null; readonly orbBitis?: string | null;
  /**
   * Faz sınırı ile aynı geometrik olay olan İP Güneş–Ay açısı (0° kavuşum, 90°/270° kare, 180° karşıt, 45°/315° yarım kare,
   * 135°/225° bir buçuk kare): ayrı kart yerine faz olayına eklenir (talimat §20).
   */
  readonly birlesikAci?: AspectType;
};

const ANGLE_OF: Record<string, number> = Object.fromEntries([...Object.entries(MAJOR_ASPECTS), ...Object.entries(MINOR_ASPECTS)].map(([k, v]) => [k, v.angle]));
/** Faz sınırı açısı (0, 45, …, 315) → aynı andaki İP Güneş–Ay açısı türü. */
export const PHASE_BOUNDARY_ASPECT: Readonly<Record<number, AspectType>> = { 0: 'conjunction', 45: 'semisquare', 90: 'square', 135: 'sesquiquadrate', 180: 'opposition', 225: 'sesquiquadrate', 270: 'square', 315: 'semisquare' };

/**
 * [from, to] aralığında İP Ay olayları (kronolojik): sekiz fazın başlangıçları (phaseBoundaries), Ay'ın burç geçişleri, natal ve
 * İP ev geçişleri, natal ve İP noktalarla kesinleşen majör açılar (motorun progressionTimeline'ı; ana faz olayları burada
 * phaseBoundaries ile sekiz faza genişletildiği için tekrar alınmaz).
 */
export function moonEvents(natal: NatalChart, from: Date, to: Date, opts: ProgressionOptions): MoonEventRaw[] {
  const a0 = Math.max(Date.parse(natal.utc), from.getTime()), a1 = to.getTime();
  if (!(a1 > a0)) return [];
  const iso = (t: number) => new Date(t).toISOString();
  const out: MoonEventRaw[] = phaseBoundaries(natal, a0, a1).map((b) => ({ tarih: iso(b.t), tur: 'faz' as const, faz: b.faz }));
  for (const e of progressionTimeline(natal, new Date(a0), new Date(a1), opts)) {
    if (e.tur === 'burc-gecisi' && e.nokta === 'moon') out.push({ tarih: e.tarih, tur: 'burc', burc: e.burc!, yon: e.yon! });
    else if (e.tur === 'ev-gecisi' && e.nokta === 'moon') out.push({ tarih: e.tarih, tur: e.sistem === 'ip' ? 'ip-ev' : 'natal-ev', ev: e.ev!, yon: e.yon! });
    else if (e.tur === 'aci' && (e.grup === 'ip-natal' || e.grup === 'ip-ip') && (e.a === 'moon' || e.b === 'moon')) {
      out.push({ tarih: e.tarih, tur: 'aci', aci: e.aci!, hedef: e.a === 'moon' ? e.b! : e.a!, hedefHarita: e.grup === 'ip-natal' ? 'natal' : 'ilerletilmis' });
    }
  }
  // Aynı geometrik olay: faz sınırı ile İP Güneş–Ay açısı (≤ 1 gün arayla, açı türü sınıra karşılık geliyorsa) tek olay
  const merged: MoonEventRaw[] = [];
  const phases = out.filter((e) => e.tur === 'faz');
  const absorbed = new Set<MoonEventRaw>();
  for (const e of out) {
    if (e.tur !== 'aci' || e.hedef !== 'sun' || e.hedefHarita !== 'ilerletilmis') continue;
    const ph = phases.find((f) => Math.abs(Date.parse(f.tarih) - Date.parse(e.tarih)) < DAY && PHASE_BOUNDARY_ASPECT[PHASES.indexOf(f.faz!) * 45] === e.aci);
    if (ph) absorbed.add(e);
  }
  for (const e of out) {
    if (absorbed.has(e)) continue;
    if (e.tur === 'aci') {
      const w = aspectOrbWindow(natal, 'moon', e.hedef!, e.hedefHarita === 'natal' ? 'natal' : 'ip', ANGLE_OF[e.aci!]!, Date.parse(e.tarih), opts, 1);
      merged.push({ ...e, orbBas: w.bas === null ? null : iso(w.bas), orbBitis: w.bitis === null ? null : iso(w.bitis) });
    } else if (e.tur === 'faz') {
      // Her faz sınırı geometrik olarak bir İP Güneş–Ay açısıdır (45°'lik sınırlar küçük açılardır ve olay listesinde ayrıca yoktur)
      const asp = PHASE_BOUNDARY_ASPECT[PHASES.indexOf(e.faz!) * 45]!;
      const w = aspectOrbWindow(natal, 'moon', 'sun', 'ip', ANGLE_OF[asp]!, Date.parse(e.tarih), opts, 1);
      merged.push({ ...e, birlesikAci: asp, orbBas: w.bas === null ? null : iso(w.bas), orbBitis: w.bitis === null ? null : iso(w.bitis) });
    } else merged.push(e);
  }
  return merged.sort((x, y) => x.tarih.localeCompare(y.tarih));
}

// ---------- Gösterim saati ----------
/**
 * Hesap UTC'dedir; kullanıcıya olayın yerel tarihi ve saati gösterilir (yalnız sunum). Saat dilimi profilin yaşadığı yer, yoksa doğum
 * yeri, o da yoksa Türkiye. Ofset o anın gerçek ofsetidir (tarihsel yaz saati dahil; IANA veritabanı).
 */
export type LocalStamp = { readonly tarih: string; readonly saat: string; readonly ofset: string; readonly etiket: string };
const TZ_NAMES = localized<Record<string, string>>({ 'Europe/Istanbul': 'Türkiye saati' }, { 'Europe/Istanbul': 'Türkiye time' });

export function localStamp(iso: string, timeZone: string): LocalStamp {
  const d = new Date(iso);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset' }).formatToParts(d).map((p) => [p.type, p.value]));
  const raw = String(parts.timeZoneName ?? 'GMT');
  const ofset = raw === 'GMT' ? 'UTC+0' : raw.replace('GMT', 'UTC');
  const ad = TZ_NAMES[timeZone] ?? `${timeZone.split('/').pop()!.replace(/_/g, ' ')} ${dil('saati', 'time')}`;
  return { tarih: `${parts.year}-${parts.month}-${parts.day}`, saat: `${parts.hour}:${parts.minute}`, ofset, etiket: `${ad} (${ofset})` };
}
