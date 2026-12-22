import { L } from '../i18n/locale.ts';
import { bodyPosition, ut1OffsetMs } from '../ephemeris/swiss.ts';
import { findAspects, type Aspect, type AspectPoint } from './aspects.ts';
import { chartAt, type ChartAt, type NatalChart, type NodeType } from './natal.ts';
import type { HouseSystem } from '../ephemeris/swiss.ts';

/**
 * K39-A hesap ayarları (denetim bulgusu B5-1/B5-2, 23.11.2026): dönüş ve progresyon haritası doğum haritasıyla AYNI ev sistemi
 * ve düğüm türüyle hesaplanır. Verilmezse doğum haritasının kendi ayarı kullanılır (istenen ev sistemi; düğüm).
 */
export type ChartSettings = { readonly houseSystem?: HouseSystem; readonly nodeType?: NodeType };
const settingsOf = (natal: NatalChart, s: ChartSettings) => ({
  houseSystem: s.houseSystem ?? natal.houses?.requested ?? 'placidus',
  nodeType: s.nodeType ?? natal.engine.node,
});

const DAY_MS = 86_400_000;
/** Tropikal yıl (gün) · ikincil progresyonda "bir gün = bir yıl" ölçeği. */
export const TROPICAL_YEAR_DAYS = 365.242189;
/**
 * İkincil progresyon zaman eşlemesi, sürekli zaman ölçeğinde (UT1): t' = t₀ + (t − t₀) × k (k = 1/365,242189 ileri, 365,242189 geri).
 * Girdi ve çıktı UTC ms'dir; oran işlemi UT1'de yapılır. Unix zamanı artık saniyeleri saymadığından, doğum ile ilerletilmiş an
 * arasına artık saniye girdiğinde UTC aritmetiği ilerletilmiş anı ~1 sn kaydırıyor, olay saatlerini ~6 dk değiştiriyordu
 * (doğrulanmış hata, nihai kalite talimatı §3/§6, 03.12.2026; bağımsız betik scripts/ay-dogrulama.ts).
 */
export function progressMs(birthUtcMs: number, utcMs: number, k: number): number {
  const toUt1 = (u: number) => u + ut1OffsetMs(u);
  const b = toUt1(birthUtcMs), target = b + (toUt1(utcMs) - b) * k;
  let u = target - ut1OffsetMs(target);
  u = target - ut1OffsetMs(u);
  return u;
}
/** Efemeris veri dosyalarının kapsamı (ephe/README.md). */
export const MIN_YEAR = 1800;
export const MAX_YEAR = 2399;

const signedDiff = (lon: number, target: number) => ((((lon - target) % 360) + 540) % 360) - 180;

export class ReturnRangeError extends RangeError {}

export type SolarReturn = {
  readonly year: number;
  /** Güneş'in doğumdaki boylamına döndüğü an (UTC, ~1 saniye). */
  readonly returnAt: string;
  readonly location: { readonly latitude: number; readonly longitude: number } | null;
  readonly chart: ChartAt;
};

/**
 * Solar return: Güneş'in doğum haritasındaki boylamına döndüğü an ve o anın haritası.
 * Konum verilmezse doğum yeri kullanılır; o da yoksa evler hesaplanmaz.
 * Doğum günü ±3 gün aranır (artık yıl ve saat dilimi kaymalarını kapsar).
 */
/** Saati bilinmeyen doğum: harita yerel 12:00'ye kuruludur; yerel ofset (ms) = yerel doğum tarihi 12:00 − UTC anı. */
function noonOffsetMs(natal: NatalChart): number {
  const d = natal.time.localDate;
  if (!d) return 0; // eski ya da elle kurulmuş harita: önceki davranış
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, day, 12, 0) - Date.parse(natal.utc);
}

export function solarReturn(
  natal: NatalChart,
  year: number,
  location: { readonly latitude: number; readonly longitude: number } | null,
  settings: ChartSettings = {},
): SolarReturn {
  // Yıl, doğum yerindeki YEREL doğum gününe göre (Aşama 2 bulgusu, 24.11.2026): eskiden UTC tarihi kullanılıyordu; yılbaşına
  // yakın doğumlarda (ör. 1 Ocak 00:30 İstanbul = 31 Aralık UTC) "2026" istenince bir sonraki yılın dönüşü bulunuyordu.
  // Saat bilinmiyorsa harita yerel 12:00'ye kurulu ve ofset null. Ofset 0 sayılamaz: UTC+13/+14'te (ör. Yeni Zelanda yaz
  // saati, Kiribati) yerel öğle önceki günün UTC'sine düşer ve 1 Ocak doğumlarında yıl kayar (bağımsız kontrol, 24.11.2026).
  // UTC anından tahmin de yetmez (22:00 UTC hem +14 hem −10 diliminde yerel öğledir); ofset yerel doğum tarihinden bulunur.
  const offsetMs = natal.time.offsetSeconds !== null ? natal.time.offsetSeconds * 1000 : noonOffsetMs(natal);
  const birth = new Date(Date.parse(natal.utc) + offsetMs); // yerel takvim değerleri UTC alanlarında
  if (!Number.isInteger(year) || year <= birth.getUTCFullYear() || year > MAX_YEAR) {
    throw new ReturnRangeError(L(`Yıl, doğum yılından sonra ve en fazla ${MAX_YEAR} olmalı.`, `The year must be after the birth year and no later than ${MAX_YEAR}.`));
  }
  const target = natal.bodies.find((b) => b.key === 'sun')!.longitude;
  const sunAt = (ms: number) => signedDiff(bodyPosition(new Date(ms), 'sun').longitude, target);

  // Arama merkezi: seçilen yıldaki yerel doğum günü ve saati (UTC'ye doğum anındaki ofsetle çevrilir; ±3 gün aranır)
  const center = Date.UTC(year, birth.getUTCMonth(), birth.getUTCDate(), birth.getUTCHours(), birth.getUTCMinutes()) - offsetMs;
  let lo = center - 3 * DAY_MS;
  let dLo = sunAt(lo);
  let hi = NaN;
  for (let t = lo + DAY_MS / 2; t <= center + 3 * DAY_MS; t += DAY_MS / 2) {
    const d = sunAt(t);
    if (Math.sign(d) !== Math.sign(dLo) && Math.abs(d - dLo) < 90) {
      hi = t;
      break;
    }
    lo = t;
    dLo = d;
  }
  if (Number.isNaN(hi)) throw new ReturnRangeError(L('Güneş dönüşü bulunamadı.', 'The solar return could not be found.'));
  while (hi - lo > 1000) {
    const mid = (lo + hi) / 2;
    const d = sunAt(mid);
    if (Math.sign(d) === Math.sign(dLo)) {
      lo = mid;
      dLo = d;
    } else hi = mid;
  }
  const returnAt = new Date(Math.round((lo + hi) / 2));
  return { year, returnAt: returnAt.toISOString(), location, chart: chartAt(returnAt, location, settingsOf(natal, settings)) };
}

/**
 * Natal–Solar çapraz açıları (Solar Return Aşama 4, talimat §5.2 ve §6.5): SR gezegen ve eksenleri ile doğum haritasının gezegen
 * ve eksenleri arasındaki ana açılar. Orb'lar doğum haritası ve sinastriyle aynı tablodan (K16, ışıklara +2°): modüller arası
 * aynı kural (K49-A). Yaklaşma/ayrılma anlamsızdır (iki ayrı anın haritası).
 */
export type NatalSolarAspect = Aspect & { readonly solar: string; readonly natal: string };
const CROSS_POINTS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
export function natalSolarAspects(natal: NatalChart, sr: ChartAt): NatalSolarAspect[] {
  const pts = (c: Pick<ChartAt, 'bodies' | 'angles'>, pre: string): AspectPoint[] => [
    ...c.bodies.filter((b) => CROSS_POINTS.has(b.key)).map((b) => ({ key: `${pre}:${b.key}`, longitude: b.longitude, luminary: b.key === 'sun' || b.key === 'moon' })),
    ...(c.angles ? [{ key: `${pre}:ascendant`, longitude: c.angles.ascendant.longitude }, { key: `${pre}:midheaven`, longitude: c.angles.midheaven.longitude }] : []),
  ];
  return findAspects([...pts(sr, 's'), ...pts(natal, 'n')])
    .filter((x) => x.a.slice(0, 2) !== x.b.slice(0, 2))
    .map((x) => {
      const [s, n] = x.a.startsWith('s:') ? [x.a, x.b] : [x.b, x.a];
      return { ...x, applying: null, solar: s.slice(2), natal: n.slice(2) };
    })
    .sort((p, q) => p.orb - q.orb);
}

export type Progressions = {
  /** Progresyonun hesaplandığı gerçek tarih. */
  readonly at: string;
  /** "Bir gün = bir yıl" ile karşılık gelen gökyüzü anı. */
  readonly progressedUtc: string;
  readonly ageYears: number;
  readonly bodies: ChartAt['bodies'];
  /** İlerletilmiş gezegenlerin doğum gezegenlerine açıları (orb 1°). */
  readonly aspectsToNatal: ReadonlyArray<Aspect & { readonly progressed: string; readonly natal: string }>;
  /** Solar ark (derece): ilerletilmiş Güneş − doğum Güneşi. */
  readonly solarArc: number;
  /** İlerletilmiş Yükselen/Tepe Noktası (K17: solar ark). Doğum saati veya yeri bilinmiyorsa null. */
  readonly angles: { readonly ascendant: number; readonly midheaven: number } | null;
  readonly warnings: readonly string[];
};

/** Solar ark: ilerletilmiş Güneş'in doğum Güneşi'nden ilerlediği yay (yaklaşık yılda 1°). */
export function solarArcAt(natalSun: number, progressedSun: number): number {
  return (((progressedSun - natalSun) % 360) + 360) % 360;
}

export const PROGRESSION_ORB = 1;
const PLANETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
/** İlerleyen (hareketli) taraf: dış gezegenler birkaç on günde neredeyse hiç ilerlemez, kendi konumlarıyla ömür boyu "kavuşum" gösterirdi. */
const PROGRESSED_MOVERS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars']);

/**
 * İkincil progresyon (secondary progressions): doğumdan sonraki her gün, hayatın bir yılına karşılık gelir.
 * İlerletilmiş açılar K17 (kullanıcı onayı 21.11.2026): solar ark. MC' = MC + ark; Yükselen, MC''den doğum enleminde türetilir.
 */
// Progresyonda ev hesaplanmaz (ASC/MC solar arkla türetilir, ev sisteminden bağımsız); yalnızca düğüm türü uygulanır.
export function progressions(natal: NatalChart, at: Date, birthLatitude: number | null = null, settings: Pick<ChartSettings, 'nodeType'> = {}): Progressions {
  const birth = new Date(natal.utc);
  const ageDays = (at.getTime() - birth.getTime()) / DAY_MS;
  if (!(ageDays >= 0)) throw new ReturnRangeError(L('Tarih doğumdan önce olamaz.', 'The date cannot be before birth.'));
  if (at.getUTCFullYear() > MAX_YEAR) throw new ReturnRangeError(L(`Tarih en fazla ${MAX_YEAR} olabilir.`, `The date cannot be later than ${MAX_YEAR}.`));
  const ageYears = ageDays / TROPICAL_YEAR_DAYS;
  const progressedUtc = new Date(progressMs(birth.getTime(), at.getTime(), 1 / TROPICAL_YEAR_DAYS));
  const prog = chartAt(progressedUtc, null, { nodeType: settingsOf(natal, settings).nodeType });

  const pts: AspectPoint[] = [
    ...prog.bodies.filter((b) => PROGRESSED_MOVERS.has(b.key)).map((b) => ({ key: `p:${b.key}`, longitude: b.longitude })),
    ...natal.bodies.filter((b) => PLANETS.has(b.key)).map((b) => ({ key: `n:${b.key}`, longitude: b.longitude })),
  ];
  const aspectsToNatal = findAspects(pts, { orbOverride: PROGRESSION_ORB })
    .filter((x) => x.a.slice(0, 2) !== x.b.slice(0, 2))
    .map((x) => {
      const [p, n] = x.a.startsWith('p:') ? [x.a, x.b] : [x.b, x.a];
      return { ...x, progressed: p.slice(2), natal: n.slice(2) };
    });

  const solarArc = solarArcAt(
    natal.bodies.find((b) => b.key === 'sun')!.longitude,
    prog.bodies.find((b) => b.key === 'sun')!.longitude,
  );
  let angles: Progressions['angles'] = null;
  // Saf solar ark (K97 karşılaştırması, bağımsız denetim bulgusu): her eksen doğumdaki konumuna ark eklenerek ilerler; ekranda
  // "solar ark" etiketiyle gösterilen değer ilerletilmiş haritalar motorundaki SA eksenleriyle aynı yöntemdir. (Önceki: SA MC'den
  // doğum enlemiyle türetilen Yükselen; ne saf solar ark ne ikincil progresyon ekseniydi.)
  if (natal.angles && birthLatitude !== null) {
    angles = { midheaven: (natal.angles.midheaven.longitude + solarArc) % 360, ascendant: (natal.angles.ascendant.longitude + solarArc) % 360 };
  }

  const warnings: string[] = [];
  if (!natal.timeKnown) warnings.push(L('Doğum saati bilinmediği için ilerletilmiş Ay\'ın konumu yaklaşıktır; ilerletilmiş yükselen hesaplanmadı.', 'Because the birth time is unknown, the position of the progressed Moon is approximate; the progressed Ascendant was not calculated.'));
  return { at: at.toISOString(), progressedUtc: progressedUtc.toISOString(), ageYears, bodies: prog.bodies, aspectsToNatal, solarArc, angles, warnings };
}
