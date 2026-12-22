import { bodyPosition, ephemerisVersion, moonIllumination, nextEclipse, type Body, type EclipseType } from '../ephemeris/swiss.ts';
import { L } from '../i18n/locale.ts';
import { MAJOR_ASPECTS, type AspectType } from './aspects.ts';
import { moonCalendar } from './moon-calendar.ts';
import { motionOf, type Motion } from './motion.ts';
import type { NatalChart } from './natal.ts';
import { chartRuler, houseRulers } from './natal-details.ts';
import type { RulerSystem } from './dignities.ts';
import { backgroundOrb, DAILY_ORB_POLICY } from './orb-policy.ts';
import { dailySky, localDayBounds, type DailySky } from './sky.ts';
import { LIFE_AREAS, passPosition, transitPass, W_ASPECT, W_TARGET, W_TRANSIT, type TransitPass } from './transit-analysis.ts';
import { houseOf, SIGNS, zodiacOf, type Sign } from './zodiac.ts';

/**
 * Günlük Astroloji gösterge paketi (günlük astroloji geliştirme talimatı §3–§8, §16–§18; 25.11.2026).
 *
 * Bütün alt menüler bu tek paketten beslenir (§22): hesap bir kez yapılır, yorum katmanı yalnız buradaki doğrulanmış
 * göstergeleri anlatır, denetim (daily-check.ts) metindeki iddiaları bu paketle karşılaştırır. Yöntem:
 * - Seçilen yerel takvim günü [00:00, ertesi gün 00:00) UTC aralığına çevrilir (yaz saati geçişinde gün 23 ya da 25 saat).
 * - Gün düzenli örneklenir (Ay 20 dakika, Güneş–Mars 2 saat, yavaş gezegenler 6 saat); işaret değişimi bulunan aralıkta
 *   ikiye bölme ile kök aranır (tolerans 1 saniye). Kesinleşme, orb sınırına giriş/çıkış, burç ve natal ev geçişleri bu
 *   yöntemle bulunur; öğle 12:00 yalnızca konumların özet gösterimidir.
 * - Orb politikası merkezi (orb-policy.ts): hassas 1°, arka plan gezegene göre 2° / 2,5°.
 * - Yaklaşan / uzaklaşan: gerçek açı farkının zamanla değişimi (hız işaretine değil, |fark|'ın türevine bakılır).
 * - Uzun vadeli transitlerde (Jüpiter–Plüton) geçiş: Transit Analizi'nin geçiş motoru (aynı yöntem), arka plan orb'u ile.
 * - Öncelik puanı Transit Analizi'nin ağırlıklarıyla aynı temelden; kategoriler A–D (açıklanabilir, olasılık değildir).
 * Doğum saati bilinmiyorsa evler, Yükselen, Tepe Noktası ve ev yöneticileri kullanılmaz (§4).
 */

export const DAILY_ENGINE_VERSION = 'gunluk-motor-2';

const HOUR = 3_600_000;
const MIN = 60_000;
const DAY = 24 * HOUR;
const TRANSITING: readonly Body[] = ['moon', 'sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const SLOW = new Set<Body>(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
const STEP: Record<string, number> = { moon: 20 * MIN, sun: 2 * HOUR, mercury: 2 * HOUR, venus: 2 * HOUR, mars: 2 * HOUR };
const SLOW_STEP = 6 * HOUR;
const NATAL_PLANETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
const PERSONAL_POINTS = new Set(['sun', 'moon', 'ascendant', 'midheaven', 'descendant', 'imumCoeli']);
const ASPECT_LIST = DAILY_ORB_POLICY.acilar.map((t) => [t, MAJOR_ASPECTS[t].angle] as const);

const norm = (x: number) => ((x % 360) + 360) % 360;
/** (lon − hedef − açı), (−180, 180]; tam açıda 0'dan geçer. */
const signedDiff = (lon: number, target: number, angle: number) => (((lon - target - angle) % 360) + 540) % 360 - 180;
const iso = (ms: number) => new Date(Math.round(ms)).toISOString();
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Kısa ömürlü konum önbelleği (aynı an ve cisim birden çok hesapta kullanılır). */
function makeLon() {
  const cache = new Map<string, { lon: number; speed: number; retro: boolean }>();
  return (body: Body, ms: number) => {
    const k = `${body}|${Math.round(ms)}`;
    let v = cache.get(k);
    if (!v) { const p = bodyPosition(new Date(ms), body); v = { lon: p.longitude, speed: p.speed, retro: p.retrograde }; cache.set(k, v); }
    return v;
  };
}

/** f'nin [lo, hi] içinde işaret değiştirdiği an (ikiye bölme, 1 saniye). */
function bisect(f: (ms: number) => number, lo: number, hi: number): number {
  let fLo = f(lo);
  while (hi - lo > 1000) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(fLo)) { lo = mid; fLo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}
/** Örnek dizisi üzerinde sıfırdan geçişler (±180 sarması hariç). */
function crossings(f: (ms: number) => number, start: number, end: number, step: number, wrapGuard = true): number[] {
  const out: number[] = [];
  let t0 = start;
  let f0 = f(t0);
  while (t0 < end) {
    const t1 = Math.min(t0 + step, end);
    const f1 = f(t1);
    if (f0 !== 0 && Math.sign(f0) !== Math.sign(f1) && (!wrapGuard || Math.abs(f0 - f1) < 90)) out.push(bisect(f, t0, t1));
    t0 = t1;
    f0 = f1;
  }
  return out;
}

// ---------- Tipler ----------

export type NatalPointKey = 'sun' | 'moon' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto' | 'ascendant' | 'midheaven' | 'descendant' | 'imumCoeli';
export type Category = 'A' | 'B' | 'C' | 'D';
export type Phase = 'yaklasan' | 'kesinlesen' | 'uzaklasan';

export type DailyTransit = {
  readonly id: string;
  readonly transiting: Body;
  readonly natal: NatalPointKey;
  readonly type: AspectType;
  /** Öğle 12:00'deki orb (özet gösterimi) ve gün içindeki en küçük orb (derece, tam hassasiyetten). */
  readonly orbOgle: number;
  readonly orbEnKucuk: number;
  /** Gün içinde kesinleştiği anlar (UTC). */
  readonly kesinlesmeler: readonly string[];
  /** Gün içi durum: kesinleşme varsa "kesinlesen", yoksa |fark|'ın öğledeki değişimine göre. */
  readonly durum: Phase;
  /** Hassas (≤ 1°) ya da arka plan (1° < orb ≤ gezegenin arka plan sınırı). */
  readonly kapsam: 'hassas' | 'arka-plan';
  /** Gün içinde hassas orb sınırına giriş ve çıkış anları (varsa). */
  readonly hassasGiris: string | null;
  readonly hassasCikis: string | null;
  /** Gün içinde hassas orbda geçen süre (dakika). Ay gibi hızlı cisimlerde gün başında biten temaslar önceliği düşürür (denetim G4). */
  readonly hassasDakika: number;
  /**
   * Hedefin konumu yaklaşık mı (denetim G2, §4): doğum saati bilinmiyorsa doğum Ay'ı ±6,5° belirsizdir. Bu açılara kesinleşme
   * saati verilmez, A/B/C önceliği verilmez (D) ve metin "yaklaşık" notu taşır.
   */
  readonly yaklasik: boolean;
  readonly retro: boolean;
  readonly hareket: Motion | null;
  readonly vade: 'uzun' | 'kisa';
  /** Transit gezegenin bulunduğu natal ev, hedefin evi, transit gezegenin ve hedefin yönettiği natal evler (saat bilinmiyorsa boş). */
  readonly transitEv: number | null;
  readonly hedefEv: number | null;
  readonly transitYonettigi: readonly number[];
  readonly hedefYonettigi: readonly number[];
  /** Uzun vadeli geçiş (yavaş gezegenler): arka plan orb'una göre başlangıç, kesinleşmeler, bitiş. */
  readonly gecis: (TransitPass & { readonly orb: number; readonly asama: 'baslangic' | 'kesinlesme-oncesi' | 'kesinlesmeler-arasi' | 'kesinlesme-sonrasi' | 'donemde-kesinlesme-yok' | 'bilinmiyor' }) | null;
  readonly puan: number;
  readonly kategori: Category;
  readonly gerekce: readonly string[];
  readonly yasamAlanlari: readonly number[];
};

export type HouseIngress = { readonly body: Body; readonly at: string; readonly fromHouse: number; readonly toHouse: number };
export type Interval<T> = { readonly from: string; readonly to: string } & T;

export type Lunation = {
  readonly tur: 'yeniay' | 'dolunay' | 'gunes-tutulmasi' | 'ay-tutulmasi';
  readonly tutulmaTuru: EclipseType | null;
  readonly at: string;
  /** Lunasyon noktası: Yeni Ay'da Güneş = Ay, Dolunay'da Ay'ın konumu. */
  readonly ay: { readonly lon: number; readonly sign: Sign; readonly degreeInSign: number };
  readonly gunes: { readonly lon: number; readonly sign: Sign; readonly degreeInSign: number };
  readonly kisisel: null | {
    readonly ayEv: number | null;
    readonly gunesEv: number | null;
    /** Etkilenen ev aksı (Dolunay: Güneş ve Ay evleri; Yeni Ay: tek ev ve karşısı). */
    readonly aks: readonly [number, number] | null;
    readonly aksYoneticileri: ReadonlyArray<{ readonly ev: number; readonly yonetici: string }>;
    readonly acilar: ReadonlyArray<{ readonly natal: NatalPointKey; readonly type: AspectType; readonly orb: number; readonly nokta: 'ay' | 'gunes' }>;
    /** Aynı natal noktayı ya da evi etkileyen aktif uzun vadeli transitler (kimlikleri). */
    readonly uzunBaglanti: readonly string[];
  };
};

export type TimeBlock = {
  readonly id: 'gece-erken' | 'sabah' | 'ogle' | 'aksam' | 'gece-gec';
  readonly ad: string;
  readonly from: string;
  readonly to: string;
  readonly ayBurc: ReadonlyArray<Interval<{ readonly sign: Sign }>>;
  readonly ayEv: ReadonlyArray<Interval<{ readonly house: number }>>;
  readonly kesinlesmeler: ReadonlyArray<{ readonly id: string; readonly at: string }>;
  /** Hassas orb sınırına giriş ve çıkış anları (denetim G3, §5). */
  readonly orbSinirlari: ReadonlyArray<{ readonly id: string; readonly at: string; readonly tur: 'giris' | 'cikis' }>;
  readonly evGecisleri: readonly HouseIngress[];
  readonly gokyuzu: ReadonlyArray<{ readonly at: string; readonly olay: string }>;
  readonly alanlar: readonly number[];
};

export type SkyPacket = DailySky & {
  readonly ayBurcAraliklari: ReadonlyArray<Interval<{ readonly sign: Sign }>>;
  /** Ana evrelerin anı ve Ay'ın o andaki konumu (öğle konumundan ayrı, §9.1). */
  readonly evreler: ReadonlyArray<{ readonly at: string; readonly phase: 'new' | 'firstQuarter' | 'full' | 'lastQuarter'; readonly sign: Sign; readonly degreeInSign: number }>;
  /** Swiss Ephemeris pheno_ut aydınlanma oranı: öğle 12:00 ve (varsa) Dolunay/Yeni Ay anında. */
  readonly aydinlanma: { readonly ogle: number; readonly evreAni: number | null };
  readonly ayAcilari: ReadonlyArray<{ readonly at: string; readonly body: Body; readonly type: AspectType }>;
  readonly bosAy: ReadonlyArray<{ readonly start: string; readonly end: string; readonly lastAspect: { readonly body: Body; readonly angle: number } | null }>;
  readonly tutulmalar: ReadonlyArray<{ readonly at: string; readonly kind: 'solar' | 'lunar'; readonly type: EclipseType }>;
  readonly yaklasan: ReadonlyArray<{ readonly at: string; readonly olay: 'yeniay' | 'dolunay' | 'ilk-dordun' | 'son-dordun' | 'retro' | 'direkt' | 'gecis' | 'gunes-tutulmasi' | 'ay-tutulmasi'; readonly body?: Body; readonly sign?: Sign }>;
  readonly yontem: { readonly bosAy: string; readonly aydinlanma: string; readonly tutulma: string };
};

export type DailyPacket = {
  readonly surum: { readonly motor: string; readonly orb: string; readonly efemeris: string; readonly zodyak: 'tropical'; readonly evSistemi: string | null };
  readonly tarih: string;
  readonly saatDilimi: string;
  readonly gun: { readonly start: string; readonly end: string; readonly ogle: string };
  readonly saatBiliniyor: boolean;
  readonly natal: {
    readonly yerlesim: ReadonlyArray<{ readonly key: string; readonly sign: Sign; readonly house: number | null; readonly retro: boolean }>;
    readonly asc: Sign | null; readonly mc: Sign | null;
    readonly haritaYoneticisi: string | null;
    readonly evYoneticileri: ReadonlyArray<{ readonly ev: number; readonly yonetici: string; readonly yoneticiEv: number | null }>;
    readonly element: Readonly<Record<'ates' | 'toprak' | 'hava' | 'su', number>>;
    readonly nitelik: Readonly<Record<'oncu' | 'sabit' | 'degisken', number>>;
    readonly acilar: ReadonlyArray<{ readonly a: string; readonly b: string; readonly type: string; readonly orb: number }>;
  };
  readonly transitler: readonly DailyTransit[];
  readonly evGecisleri: readonly HouseIngress[];
  /** Transit gezegenlerin öğle 12:00 natal evleri ve bu eve giriş tarihi (yavaşlar için "uzun süredir" ayrımı). */
  readonly evler: ReadonlyArray<{ readonly body: Body; readonly house: number; readonly sign: Sign; readonly degreeInSign: number; readonly retro: boolean; readonly bugunGirdi: boolean }>;
  readonly ay: { readonly burcAraliklari: ReadonlyArray<Interval<{ readonly sign: Sign }>>; readonly evAraliklari: ReadonlyArray<Interval<{ readonly house: number }>> };
  readonly gokyuzu: SkyPacket;
  readonly lunasyonlar: readonly Lunation[];
  readonly zamanAkisi: readonly TimeBlock[];
};

const ELEMENT: Record<Sign, 'ates' | 'toprak' | 'hava' | 'su'> = { aries: 'ates', leo: 'ates', sagittarius: 'ates', taurus: 'toprak', virgo: 'toprak', capricorn: 'toprak', gemini: 'hava', libra: 'hava', aquarius: 'hava', cancer: 'su', scorpio: 'su', pisces: 'su' };
const QUALITY: Record<Sign, 'oncu' | 'sabit' | 'degisken'> = { aries: 'oncu', cancer: 'oncu', libra: 'oncu', capricorn: 'oncu', taurus: 'sabit', leo: 'sabit', scorpio: 'sabit', aquarius: 'sabit', gemini: 'degisken', virgo: 'degisken', sagittarius: 'degisken', pisces: 'degisken' };

// ---------- Gökyüzü paketi (kişisel veri yok) ----------

export function skyPacket(date: string, timeZone: string): SkyPacket {
  const sky = dailySky(date, timeZone);
  const { start, end, noon } = localDayBounds(date, timeZone);
  const lon = makeLon();
  // Ay burç aralıkları: günün başı, gün içi Ay geçişleri, günün sonu
  const moonIngress = sky.events.filter((e): e is Extract<typeof e, { kind: 'ingress' }> => e.kind === 'ingress' && e.body === 'moon');
  const ayBurcAraliklari: Array<Interval<{ sign: Sign }>> = [];
  let from = start;
  let sign = zodiacOf(lon('moon', start).lon).sign;
  for (const e of moonIngress) { ayBurcAraliklari.push({ from: iso(from), to: e.at, sign }); from = Date.parse(e.at); sign = e.sign; }
  ayBurcAraliklari.push({ from: iso(from), to: iso(end), sign });
  const evreler = sky.events.flatMap((e) => (e.kind === 'moonPhase' ? [{ at: e.at, phase: e.phase, ...zodiacOf(lon('moon', Date.parse(e.at)).lon) }] : []));
  // Aydınlanma: Swiss Ephemeris pheno_ut (öğle) ve evre anı
  const phase = sky.events.find((e) => e.kind === 'moonPhase' && (e.phase === 'full' || e.phase === 'new'));
  const aydinlanma = { ogle: moonIllumination(new Date(noon)).fraction, evreAni: phase ? moonIllumination(new Date(phase.at)).fraction : null };
  // Ay'ın gezegenlerle gün içi tam ana açıları
  const ayAcilari: Array<{ at: string; body: Body; type: AspectType }> = [];
  // Ay–Güneş açıları ana evrelerdir (Yeni Ay, dördünler, Dolunay); ayrıca listelenmez
  for (const body of TRANSITING.filter((b) => b !== 'moon' && b !== 'sun')) {
    for (const [type, angle] of ASPECT_LIST) {
      for (const a of angle === 0 || angle === 180 ? [angle] : [angle, -angle]) {
        for (const t of crossings((ms) => signedDiff(lon('moon', ms).lon, lon(body, ms).lon, a), start, end, 30 * MIN)) ayAcilari.push({ at: iso(t), body, type });
      }
    }
  }
  ayAcilari.sort((x, y) => x.at.localeCompare(y.at));
  // Boşlukta Ay: Ay Takvimi ile aynı yöntem ve aynı hesap (tek kaynak, §22): günle kesişen dönemler
  const [y, m] = date.split('-').map(Number) as [number, number];
  const bosAy = moonCalendar(y, m, timeZone).voidOfCourse.filter((v) => Date.parse(v.end) > start && Date.parse(v.start) < end);
  // Tutulmalar: günün başından önceki ilk tutulma arandığında maksimum evre gün içindeyse
  const tutulmalar: Array<{ at: string; kind: 'solar' | 'lunar'; type: EclipseType }> = [];
  for (const kind of ['solar', 'lunar'] as const) {
    const e = nextEclipse(kind, new Date(start - MIN));
    if (e.at.getTime() >= start && e.at.getTime() < end) tutulmalar.push({ at: e.at.toISOString(), kind, type: e.type });
  }
  // Yaklaşan önemli olaylar (günün sonundan sonra): 30 gün içindeki ana evreler, duruşlar, Mars–Plüton burç geçişleri;
  // 12 ay içindeki ilk Güneş ve Ay tutulması. Bütün anlar kök bulma ile.
  const yaklasan: Array<SkyPacket['yaklasan'][number]> = [];
  const horizon = end + 30 * DAY;
  const PH = [[0, 'yeniay'], [90, 'ilk-dordun'], [180, 'dolunay'], [270, 'son-dordun']] as const;
  for (const [angle, olay] of PH) {
    for (const t of crossings((ms) => signedDiff(lon('moon', ms).lon, lon('sun', ms).lon, angle), end, horizon, 6 * HOUR)) yaklasan.push({ at: iso(t), olay });
  }
  for (const body of ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const) {
    for (const t of crossings((ms) => lon(body, ms).speed, end, horizon, DAY, false)) yaklasan.push({ at: iso(t), olay: lon(body, t + DAY).speed < 0 ? 'retro' : 'direkt', body });
  }
  for (const body of ['mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const) {
    const s0 = Math.floor(lon(body, end).lon / 30);
    for (const boundary of [s0 * 30, (s0 + 1) * 30]) {
      for (const t of crossings((ms) => signedDiff(lon(body, ms).lon, boundary, 0), end, horizon, DAY)) yaklasan.push({ at: iso(t), olay: 'gecis', body, sign: SIGNS[Math.floor(norm(lon(body, t + 2 * MIN).lon) / 30)]! });
    }
  }
  for (const kind of ['solar', 'lunar'] as const) {
    const e = nextEclipse(kind, new Date(end));
    if (e.at.getTime() < end + 366 * DAY) yaklasan.push({ at: e.at.toISOString(), olay: kind === 'solar' ? 'gunes-tutulmasi' : 'ay-tutulmasi' });
  }
  yaklasan.sort((x, y2) => x.at.localeCompare(y2.at));
  return {
    ...sky,
    moon: { ...sky.moon, illumination: aydinlanma.ogle },
    ayBurcAraliklari, evreler, aydinlanma, ayAcilari, bosAy, tutulmalar, yaklasan,
    yontem: {
      bosAy: L("Boşlukta Ay: Ay'ın bir burçta Güneş'ten Plüton'a kadarki gezegenlerle yaptığı son tam ana açıdan bir sonraki burca girişine kadar geçen süre. Bu bir yorum geleneğidir; olumsuz sonuç anlamına gelmez.",
        'Void-of-course Moon: the interval between the Moon’s last exact major aspect in its current sign with any of the bodies from the Sun through Pluto and its entry into the next sign. This is an interpretive tradition; it does not mean a negative outcome.'),
      aydinlanma: L('Aydınlanma oranı Swiss Ephemeris pheno_ut ile gerçek geometriden hesaplanır; %100 gösterimi yuvarlamadır, kesin Dolunay anı ayrıca verilir.',
        'The illumination percentage is calculated from the actual geometry with Swiss Ephemeris pheno_ut; 100% is a rounded value, and the exact time of the Full Moon is given separately.'),
      tutulma: L('Tutulma saati, tutulmanın en büyük evre anıdır; bulunduğunuz yerden görünüp görünmediği hesaplanmaz.',
        'The eclipse time is the moment of greatest eclipse; whether it is visible from your location is not calculated.'),
    },
  };
}

// ---------- Kişisel paket ----------

type Target = { key: NatalPointKey; lon: number; house: number | null };

export function dailyPacket(natal: NatalChart, date: string, timeZone: string, rulerSystem: RulerSystem = 'modern', sky: SkyPacket = skyPacket(date, timeZone)): DailyPacket {
  const { start, end, noon } = localDayBounds(date, timeZone);
  const lon = makeLon();
  const cusps = natal.houses ? natal.houses.cusps.map((c) => c.longitude) : null;
  const houseAt = (l: number) => (cusps ? houseOf(l + 1e-7, cusps) : null);
  const rulers = houseRulers(natal, rulerSystem);
  const rulerOfHouse = (h: number) => rulers?.find((r) => r.ev === h)?.secilenYonetici.gezegen ?? null;
  const housesRuledBy = (planet: string) => (rulers ? rulers.filter((r) => r.secilenYonetici.gezegen === planet).map((r) => r.ev) : []);
  const ruler = chartRuler(natal, rulerSystem)?.gezegen ?? null;

  // Hedefler: 10 gezegen + (saat biliniyorsa) ASC, MC, DSC, IC. DSC ve IC yalnız kavuşumla hedeflenir; ASC/MC'ye karşıt açı
  // DSC/IC kavuşumu olarak adlandırılır (aynı geometri iki kez sayılmaz).
  const targets: Target[] = natal.bodies.filter((b) => NATAL_PLANETS.has(b.key)).map((b) => ({ key: b.key as NatalPointKey, lon: b.longitude, house: b.house }));
  if (natal.angles) {
    const asc = natal.angles.ascendant.longitude, mc = natal.angles.midheaven.longitude;
    targets.push({ key: 'ascendant', lon: asc, house: houseAt(asc) }, { key: 'midheaven', lon: mc, house: houseAt(mc) });
  }

  // 1) Transit taraması
  const raw: Array<Omit<DailyTransit, 'puan' | 'kategori' | 'gerekce' | 'gecis'> & { arm: number; targetLon: number }> = [];
  for (const body of TRANSITING) {
    const step = STEP[body] ?? SLOW_STEP;
    const bg = backgroundOrb(body);
    for (const t of targets) {
      for (const [type0, angle] of ASPECT_LIST) {
        for (const arm of angle === 0 || angle === 180 ? [angle] : [angle, -angle]) {
          const f = (ms: number) => signedDiff(lon(body, ms).lon, t.lon, arm);
          const samples: number[] = [];
          for (let ms = start; ms < end; ms += step) samples.push(Math.abs(f(ms)));
          samples.push(Math.abs(f(end)));
          const exacts = crossings(f, start, end, step);
          const minOrb = exacts.length ? 0 : Math.min(...samples);
          if (minOrb > bg + 0.5) continue; // örnekler arası küçük sapma için pay; kesin değer aşağıda
          // Gün içi en küçük orb: örnek minimumunun çevresinde altın oran araması
          let best = minOrb;
          if (!exacts.length) {
            const k = samples.indexOf(minOrb);
            let a = start + Math.max(0, k - 1) * step, b = Math.min(end, start + (k + 1) * step);
            const g = (Math.sqrt(5) - 1) / 2;
            for (let i = 0; i < 40 && b - a > 1000; i++) { const x1 = b - g * (b - a), x2 = a + g * (b - a); if (Math.abs(f(x1)) < Math.abs(f(x2))) b = x2; else a = x1; }
            best = Math.min(minOrb, Math.abs(f((a + b) / 2)));
          }
          if (best > bg) continue;
          // Adlandırma: ASC/MC'ye karşıt → DSC/IC kavuşumu
          let natalKey: NatalPointKey = t.key;
          let type: AspectType = type0;
          if (type0 === 'opposition' && (t.key === 'ascendant' || t.key === 'midheaven')) { natalKey = t.key === 'ascendant' ? 'descendant' : 'imumCoeli'; type = 'conjunction'; }
          const orbOgle = Math.abs(f(noon));
          const g1 = (ms: number) => Math.abs(f(ms)) - DAILY_ORB_POLICY.hassas;
          const edges = crossings(g1, start, end, step, false);
          const hassasGiris = edges.find((e) => g1(e + MIN) < 0) ?? null;
          const hassasCikis = edges.find((e) => g1(e + MIN) > 0) ?? null;
          const yaklasik = !natal.timeKnown && t.key === 'moon';
          // Hassas orbda geçen süre: gün sınırları ve giriş/çıkış anlarıyla bölünen aralıklardan orb içinde olanlar
          const cuts = [start, ...edges, end];
          let inside = 0;
          for (let k = 1; k < cuts.length; k++) if (g1((cuts[k - 1]! + cuts[k]!) / 2) <= 0) inside += cuts[k]! - cuts[k - 1]!;
          const hassasDakika = Math.round(inside / MIN);
          const durum: Phase = exacts.length && !yaklasik ? 'kesinlesen' : Math.abs(f(noon + HOUR)) < orbOgle ? 'yaklasan' : 'uzaklasan';
          const p = lon(body, noon);
          const tHouse = houseAt(p.lon);
          const hedefEv = natalKey === 'descendant' ? 7 : natalKey === 'imumCoeli' ? 4 : t.house;
          const areas = [...new Set([tHouse, hedefEv].filter((x): x is number => x !== null))];
          raw.push({
            id: `${body}-${type}-${natalKey}`, transiting: body, natal: natalKey, type,
            orbOgle: r2(orbOgle), orbEnKucuk: r2(best), kesinlesmeler: yaklasik ? [] : exacts.map(iso), durum,
            // 30 dakikadan kısa hassas temas (ör. Ay'ın gün başında orbdan çıkması) hassas sayılmaz (denetim G4)
            kapsam: best <= DAILY_ORB_POLICY.hassas && (hassasDakika >= 30 || exacts.length > 0) ? 'hassas' : 'arka-plan',
            hassasGiris: yaklasik || hassasGiris === null ? null : iso(hassasGiris), hassasCikis: yaklasik || hassasCikis === null ? null : iso(hassasCikis),
            hassasDakika, yaklasik,
            retro: p.retro, hareket: motionOf(body, p.speed), vade: SLOW.has(body) ? 'uzun' : 'kisa',
            transitEv: tHouse, hedefEv, transitYonettigi: housesRuledBy(body),
            hedefYonettigi: natalKey === 'ascendant' || natalKey === 'midheaven' || natalKey === 'descendant' || natalKey === 'imumCoeli' ? [] : housesRuledBy(natalKey),
            yasamAlanlari: areas, arm, targetLon: t.lon,
          });
        }
      }
    }
  }

  // 2) Uzun vadeli geçiş, puan ve kategori
  const transits: DailyTransit[] = raw.map((t) => {
    const gecis = SLOW.has(t.transiting) ? (() => {
      const orb = backgroundOrb(t.transiting);
      const pass = transitPass(t.transiting, t.targetLon, t.arm, new Date(noon), orb);
      // Aşama, öğleyi içeren kesintisiz orb içi döneme göre (burç denetimi 2): başka dönemdeki kesinleşme bu dönemi
      // "kesinleşme öncesi / kesinleşmeler arası" yapmaz.
      const pos = passPosition(pass, noon);
      const giris = pos.donem?.giris ?? pass.giris;
      const asama = !pass.kesinler.length ? 'bilinmiyor' as const
        : pos.gecmis.length && pos.ileride.length ? 'kesinlesmeler-arasi' as const
          : pos.ileride.length ? (giris && noon - Date.parse(giris) < 7 * DAY ? 'baslangic' as const : 'kesinlesme-oncesi' as const)
            : pos.gecmis.length ? 'kesinlesme-sonrasi' as const : 'donemde-kesinlesme-yok' as const;
      return { ...pass, orb, asama };
    })() : null;
    const gerekce: string[] = [];
    const wt = W_TRANSIT[t.transiting] ?? 1;
    const base = t.natal === 'descendant' ? 'ascendant' : t.natal === 'imumCoeli' ? 'midheaven' : t.natal;
    let wg = W_TARGET[base] ?? 1;
    if (ruler && t.natal === ruler) { wg += 1; gerekce.push(L('Hedef harita yöneticisi', 'The target is the chart ruler')); }
    const wa = W_ASPECT[t.type] ?? 1;
    const bg = backgroundOrb(t.transiting);
    const close = 1 - (t.orbEnKucuk / bg) * 0.6;
    let puan = wt * wg * wa * close;
    if (t.kesinlesmeler.length) { puan *= 1.35; gerekce.push(L('Gün içinde kesinleşiyor', 'Becomes exact during the day')); }
    else if (t.durum === 'yaklasan') { puan *= 1.1; gerekce.push(L('Yaklaşan açı', 'Applying aspect')); }
    if (wt >= 3) gerekce.push(L('Yavaş gezegen: haftalar ya da aylar süren tema', 'Slow planet: a theme lasting weeks or months'));
    if (PERSONAL_POINTS.has(t.natal)) gerekce.push(L('Güneş, Ay ya da harita aksıyla bağlantı', 'Contact with the Sun, the Moon, or a chart angle'));
    if (t.kapsam === 'arka-plan') { puan *= 0.6; gerekce.push(L(`Arka plan etkisi (1° dışında, ${String(bg).replace('.', ',')}° içinde)`, `Background influence (outside 1°, within ${bg}°)`)); }
    if (gecis && gecis.kesinler.length > 1) { puan *= 1.15; gerekce.push(L(`Retro hareketle ${gecis.kesinler.length} kez kesinleşiyor`, `Becomes exact ${gecis.kesinler.length} times through retrograde motion`)); }
    // Gün içindeki etkin süre: hızlı cisimlerde hassas orbda kalınan süre önceliğe katılır (denetim G4)
    if (t.vade === 'kisa') puan *= Math.min(1, 0.35 + t.hassasDakika / 360);
    if (t.yaklasik) { puan *= 0.3; gerekce.push(L('Doğum saati bilinmediği için doğum Ay\'ının konumu yaklaşık', 'Because the birth time is unknown, the position of the natal Moon is approximate')); }
    return { ...strip(t), gecis, puan: Math.round(puan * 10) / 10, kategori: 'D' as Category, gerekce };
  });
  // Diğer transitlerle bağlantı: aynı natal noktaya ya da aynı yaşam alanına birden çok transit
  for (const t of transits) {
    const linked = transits.filter((u) => u !== t && (u.natal === t.natal || u.yasamAlanlari.some((h) => t.yasamAlanlari.includes(h))));
    if (linked.length && t.kapsam === 'hassas') { (t as { puan: number }).puan = Math.round(t.puan * 1.05 * 10) / 10; }
  }
  transits.sort((a, b) => b.puan - a.puan || a.orbEnKucuk - b.orbEnKucuk || a.id.localeCompare(b.id));
  // Kategoriler: A — hassas, puanı yüksek ilk üç (Ay hariç ya da Ay'ın kişisel noktaya kesinleşmesi); B — hassas olmayan ya da
  // A'ya girmeyen yavaş gezegen transitleri; C — hızlı gezegenlerin hassas / gün içi kesinleşen transitleri; D — geri kalan.
  let a = 0;
  for (const t of transits) {
    const cat: Category = t.yaklasik ? 'D' : t.kapsam === 'hassas' && a < 3 && t.puan >= 6 && (t.transiting !== 'moon' || (t.kesinlesmeler.length > 0 && PERSONAL_POINTS.has(t.natal)))
      ? 'A' : t.vade === 'uzun' ? 'B' : t.kapsam === 'hassas' ? 'C' : 'D';
    if (cat === 'A') a++;
    (t as { kategori: Category }).kategori = cat;
  }

  // 3) Natal ev geçişleri (gün içi) ve öğle evleri
  const evGecisleri: HouseIngress[] = [];
  const evler: Array<DailyPacket['evler'][number]> = [];
  if (cusps) {
    for (const body of TRANSITING) {
      const h0 = houseAt(lon(body, start).lon)!;
      const h1 = houseAt(lon(body, end).lon)!;
      const step = STEP[body] ?? SLOW_STEP;
      if (h0 !== h1 || body === 'moon') {
        for (const c of cusps) {
          for (const t of crossings((ms) => signedDiff(lon(body, ms).lon, c, 0), start, end, step)) {
            const from = houseAt(lon(body, t - MIN).lon)!, to = houseAt(lon(body, t + MIN).lon)!;
            if (from !== to) evGecisleri.push({ body, at: iso(t), fromHouse: from, toHouse: to });
          }
        }
      }
      const p = lon(body, noon);
      const z = zodiacOf(p.lon);
      evler.push({ body, house: houseAt(p.lon)!, sign: z.sign, degreeInSign: z.degreeInSign, retro: p.retro, bugunGirdi: evGecisleri.some((e) => e.body === body) });
    }
    evGecisleri.sort((x, y) => x.at.localeCompare(y.at));
  }
  const ayEvAraliklari: Array<Interval<{ house: number }>> = [];
  if (cusps) {
    let from = start;
    let house = houseAt(lon('moon', start).lon)!;
    for (const e of evGecisleri.filter((x) => x.body === 'moon')) { ayEvAraliklari.push({ from: iso(from), to: e.at, house }); from = Date.parse(e.at); house = e.toHouse; }
    ayEvAraliklari.push({ from: iso(from), to: iso(end), house });
  }

  // 4) Kişisel lunasyonlar (§17)
  const lunasyonlar: Lunation[] = [];
  const phaseEvents = sky.events.filter((e): e is Extract<typeof e, { kind: 'moonPhase' }> => e.kind === 'moonPhase' && (e.phase === 'new' || e.phase === 'full'));
  for (const e of phaseEvents) {
    const ms = Date.parse(e.at);
    const ecl = sky.tutulmalar.find((x) => Math.abs(Date.parse(x.at) - ms) < 12 * HOUR);
    const tur: Lunation['tur'] = ecl ? (ecl.kind === 'solar' ? 'gunes-tutulmasi' : 'ay-tutulmasi') : e.phase === 'new' ? 'yeniay' : 'dolunay';
    const m = lon('moon', ms).lon, s = lon('sun', ms).lon;
    const zm = zodiacOf(m), zs = zodiacOf(s);
    let kisisel: Lunation['kisisel'] = null;
    {
      const ayEv = houseAt(m), gunesEv = houseAt(s);
      const aks: readonly [number, number] | null = ayEv === null || gunesEv === null ? null : e.phase === 'full' ? [Math.min(gunesEv, ayEv), Math.max(gunesEv, ayEv)] as const : [ayEv, ((ayEv + 5) % 12) + 1] as const;
      const acilar: Array<{ natal: NatalPointKey; type: AspectType; orb: number; nokta: 'ay' | 'gunes' }> = [];
      const points: Array<['ay' | 'gunes', number]> = e.phase === 'full' ? [['ay', m], ['gunes', s]] : [['ay', m]];
      for (const [nokta, l] of points) {
        for (const t of targets) {
          for (const [type0, angle] of ASPECT_LIST) {
            const orb = Math.abs(Math.abs(signedDiff(l, t.lon, 0)) - angle);
            if (orb > DAILY_ORB_POLICY.lunasyon) continue;
            let key: NatalPointKey = t.key, type: AspectType = type0;
            if (type0 === 'opposition' && (t.key === 'ascendant' || t.key === 'midheaven')) { key = t.key === 'ascendant' ? 'descendant' : 'imumCoeli'; type = 'conjunction'; }
            // Dolunayda Güneş ve Ay karşıt: aynı hedefe iki noktadan karşıt/kavuşum tekrarını tek kez say
            if (acilar.some((x) => x.natal === key && Math.abs(x.orb - orb) < 0.01)) continue;
            acilar.push({ natal: key, type, orb: r2(orb), nokta });
          }
        }
      }
      acilar.sort((x, y) => x.orb - y.orb);
      const axisHouses = aks ? [...new Set(aks)] : [];
      const uzunBaglanti = transits.filter((t) => t.vade === 'uzun' && (acilar.some((x) => x.natal === t.natal) || axisHouses.some((h) => t.yasamAlanlari.includes(h)))).map((t) => t.id);
      kisisel = {
        ayEv, gunesEv, aks,
        aksYoneticileri: axisHouses.flatMap((h) => { const y = rulerOfHouse(h); return y ? [{ ev: h, yonetici: y as string }] : []; }),
        acilar, uzunBaglanti,
      };
    }
    lunasyonlar.push({ tur, tutulmaTuru: ecl?.type ?? null, at: e.at, ay: { lon: r2(m), ...zm }, gunes: { lon: r2(s), ...zs }, kisisel });
  }

  // 5) Günün zaman akışı (§16): yerel saat dilimleri
  const day = Temporal.PlainDate.from(date);
  const at = (h: number) => (h >= 24 ? end : day.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from({ hour: h }) }).epochMilliseconds);
  const BLOCKS: Array<[TimeBlock['id'], string, number, number]> = [['gece-erken', L('Gece (00:00–05:59)', 'Night (00:00–05:59)'), 0, 6], ['sabah', L('Sabah (06:00–11:59)', 'Morning (06:00–11:59)'), 6, 12], ['ogle', L('Öğle (12:00–16:59)', 'Midday (12:00–16:59)'), 12, 17], ['aksam', L('Akşam (17:00–21:59)', 'Evening (17:00–21:59)'), 17, 22], ['gece-gec', L('Gece (22:00–23:59)', 'Night (22:00–23:59)'), 22, 24]];
  const clip = <T extends { from: string; to: string }>(xs: readonly T[], a0: number, b0: number) => xs.filter((x) => Date.parse(x.to) > a0 && Date.parse(x.from) < b0).map((x) => ({ ...x, from: iso(Math.max(a0, Date.parse(x.from))), to: iso(Math.min(b0, Date.parse(x.to))) }));
  const exactsAll = transits.flatMap((t) => t.kesinlesmeler.map((k) => ({ id: t.id, at: k })));
  const skyAll = [...sky.events.map((e) => ({ at: e.at, olay: e.kind })), ...sky.ayAcilari.map((e) => ({ at: e.at, olay: 'ay-aci' })), ...sky.bosAy.flatMap((v) => [{ at: v.start, olay: 'bos-ay-basla' }, { at: v.end, olay: 'bos-ay-bitis' }]), ...sky.tutulmalar.map((e) => ({ at: e.at, olay: 'tutulma' }))];
  const zamanAkisi: TimeBlock[] = BLOCKS.map(([id, ad, h0, h1]) => {
    const a0 = Math.max(start, at(h0)), b0 = Math.min(end, at(h1));
    const inB = (s: string) => { const ms = Date.parse(s); return ms >= a0 && ms < b0; };
    const kes = exactsAll.filter((x) => inB(x.at));
    const sinir = transits.filter((t) => t.kapsam === 'hassas' && !t.yaklasik).flatMap((t) => [...(t.hassasGiris ? [{ id: t.id, at: t.hassasGiris, tur: 'giris' as const }] : []), ...(t.hassasCikis ? [{ id: t.id, at: t.hassasCikis, tur: 'cikis' as const }] : [])]).filter((x) => inB(x.at));
    const ev = evGecisleri.filter((x) => inB(x.at));
    const ayEv = clip(ayEvAraliklari, a0, b0);
    const alanlar = [...new Set([...kes.flatMap((x) => transits.find((t) => t.id === x.id)!.yasamAlanlari), ...ev.map((x) => x.toHouse), ...ayEv.map((x) => x.house)])].sort((p, q) => p - q);
    return { id, ad, from: iso(a0), to: iso(b0), ayBurc: clip(sky.ayBurcAraliklari, a0, b0), ayEv, kesinlesmeler: kes, orbSinirlari: sinir, evGecisleri: ev, gokyuzu: skyAll.filter((x) => inB(x.at)).sort((p, q) => p.at.localeCompare(q.at)), alanlar };
  });

  // 6) Natal yapı özeti (Aşama 1): yorum bağlamı
  const planets = natal.bodies.filter((b) => NATAL_PLANETS.has(b.key));
  const element = { ates: 0, toprak: 0, hava: 0, su: 0 };
  const nitelik = { oncu: 0, sabit: 0, degisken: 0 };
  for (const b of planets) { element[ELEMENT[b.sign as Sign]]++; nitelik[QUALITY[b.sign as Sign]]++; }
  return {
    surum: { motor: DAILY_ENGINE_VERSION, orb: DAILY_ORB_POLICY.surum, efemeris: ephemerisVersion(), zodyak: 'tropical', evSistemi: natal.houses?.used ?? null },
    tarih: date, saatDilimi: timeZone, gun: { start: iso(start), end: iso(end), ogle: iso(noon) },
    saatBiliniyor: natal.timeKnown,
    natal: {
      yerlesim: planets.map((b) => ({ key: b.key, sign: b.sign as Sign, house: b.house, retro: b.retrograde })),
      asc: natal.angles?.ascendant.sign as Sign ?? null, mc: natal.angles?.midheaven.sign as Sign ?? null,
      haritaYoneticisi: ruler,
      evYoneticileri: rulers ? rulers.map((r) => ({ ev: r.ev, yonetici: r.secilenYonetici.gezegen, yoneticiEv: r.secilenYonetici.ev })) : [],
      element, nitelik,
      acilar: natal.aspects.filter((x) => NATAL_PLANETS.has(x.a) && NATAL_PLANETS.has(x.b)).slice(0, 40).map((x) => ({ a: x.a, b: x.b, type: x.type, orb: r2(x.orb) })),
    },
    transitler: transits, evGecisleri, evler,
    ay: { burcAraliklari: sky.ayBurcAraliklari, evAraliklari: ayEvAraliklari },
    gokyuzu: sky, lunasyonlar, zamanAkisi,
  };
}

function strip<T extends { arm: number; targetLon: number }>(t: T): Omit<T, 'arm' | 'targetLon'> {
  const { arm: _a, targetLon: _b, ...rest } = t;
  return rest;
}

export { LIFE_AREAS };
