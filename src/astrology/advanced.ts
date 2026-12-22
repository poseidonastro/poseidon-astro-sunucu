import { moonIllumination } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { PLANETS, sectOf } from './dignities.ts';
import type { NatalChart } from './natal.ts';
import { PHASE_TR, phaseOf, type Phase } from './progression-engine.ts';
import type { MoonPhaseName } from './sky.ts';
import { houseOf, zodiacOf } from './zodiac.ts';
import { L } from '../i18n/locale.ts';

/**
 * İleri teknik analizler (K41-4, A5): doğum anı Ay fazı, orta noktalar (midpoint), Şans Noktası. Saf hesap; yorum metni yok.
 * Hepsi mevcut harita verisinden (ve Swiss Ephemeris'ten) türetilir; ikinci bir hesap motoru yoktur.
 */

const norm = (x: number) => ((x % 360) + 360) % 360;

/**
 * Doğum anı Ay fazı.
 * - Elongasyon: Ay boylamı − Güneş boylamı (0–360°). 0–180 büyüyen, 180–360 küçülen.
 * - Faz: uygulamanın TEK doğum fazı modeli, progression-engine.phaseOf (Rudhyar'ın sekizli lunasyon modeli, 0°'dan başlayan
 *   45° dilimler). Natal yorum, harita ayrıntısı ve İlerletilmiş Ay modülü aynı fazı gösterir (denetim 06.12.2026: önceden burada
 *   Ay Takviminin ±22,5° merkezli adlandırması kullanılıyordu; aynı kişi iki modülde farklı faz görüyordu).
 *   `faz` eski istemciler için Ay Takvimi anahtar adlarıyla (new … waningCrescent) aynı sırada verilir; `evre` modelin anahtarı, `ad` Türkçe adı.
 * - Aydınlanma: Swiss Ephemeris pheno_ut (Ay'ın enlemi dahil gerçek geometri), 0–1.
 */
export function moonPhase(chart: Pick<NatalChart, 'bodies'>, utc: Date): { readonly faz: MoonPhaseName; readonly evre: Phase; readonly ad: string; readonly elongasyon: number; readonly buyuyen: boolean; readonly aydinlanma: number } {
  const sun = chart.bodies.find((b) => b.key === 'sun')!;
  const moon = chart.bodies.find((b) => b.key === 'moon')!;
  const elongasyon = norm(moon.longitude - sun.longitude);
  const evre = phaseOf(elongasyon);
  return { faz: PHASE_KEY[evre], evre, ad: PHASE_TR[evre], elongasyon, buyuyen: elongasyon < 180, aydinlanma: moonIllumination(utc).fraction };
}
/** Model anahtarı → Ay Takvimi anahtar adı (yalnız ad eşlemesi; sınırlar phaseOf'tan). */
export const PHASE_KEY: Readonly<Record<Phase, MoonPhaseName>> = {
  'yeni-ay': 'new', hilal: 'waxingCrescent', 'ilk-dordun': 'firstQuarter', 'buyuyen-siskin': 'waxingGibbous',
  dolunay: 'full', 'kuculen-siskin': 'waningGibbous', 'son-dordun': 'lastQuarter', balzamik: 'waningCrescent',
};

export const MIDPOINT_ORB = 1.5;

/**
 * Orta noktalar (K41-4 A): 10 gezegen + Yükselen ve Tepe Noktası (saat ve yer biliniyorsa) çiftleri.
 * - Yöntem: 360° dairede YAKIN orta nokta (iki noktayı birleştiren kısa yayın ortası). Tam karşıt çiftte (180°) kısa yay
 *   tanımsızdır; ilk noktadan ileri yönde (+90°) olan seçilir ve `karsitCift: true` işaretlenir.
 * - İlişki: başka bir nokta orta noktaya ya da karşı noktasına (uzak orta nokta) ≤ 1,5° ise (kavuşum / karşıt).
 * - Çiftin kendi noktaları ilişkiye katılmaz.
 */
export function midpoints(chart: Pick<NatalChart, 'bodies' | 'angles' | 'houses'>, orb = MIDPOINT_ORB) {
  const pts: Array<{ key: string; lon: number }> = PLANETS.map((p) => ({ key: p, lon: chart.bodies.find((b) => b.key === p)!.longitude }));
  if (chart.angles) pts.push({ key: 'ascendant', lon: chart.angles.ascendant.longitude }, { key: 'midheaven', lon: chart.angles.midheaven.longitude });
  const cusps = chart.houses?.cusps.map((c) => c.longitude) ?? null;
  const out = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const a = pts[i]!, b = pts[j]!;
    const d = norm(b.lon - a.lon); // a'dan b'ye ileri yay
    const karsitCift = Math.abs(d - 180) < 1e-9;
    // Karşıt çiftte (sayısal tolerans dahil) her zaman ilk noktadan +90° seçilir; işaret ve seçim tutarlı kalır.
    const mid = norm(karsitCift ? a.lon + 90 : d < 180 ? a.lon + d / 2 : b.lon + (360 - d) / 2);
    const iliskiler = pts
      .filter((p) => p.key !== a.key && p.key !== b.key)
      .flatMap((p): Array<{ nokta: string; tur: 'kavusum' | 'karsit'; orb: number }> => {
        const c = separation(p.lon, mid);
        if (c <= orb) return [{ nokta: p.key, tur: 'kavusum', orb: c }];
        if (180 - c <= orb) return [{ nokta: p.key, tur: 'karsit', orb: 180 - c }];
        return [];
      })
      .sort((x, y) => x.orb - y.orb);
    out.push({ a: a.key, b: b.key, boylam: mid, ...zodiacOf(mid), ev: cusps ? houseOf(mid, cusps) : null, karsitCift, iliskiler });
  }
  return out;
}

/**
 * Şans Noktası (Pars Fortunae; K41-4 A): gündüz haritasında ASC + Ay − Güneş, gece haritasında ASC + Güneş − Ay.
 * Gündüz/gece: Güneş ufkun üstünde mi (dignities.ts sectOf; ev sisteminden bağımsız). Saat veya yer yoksa null.
 */
export function partOfFortune(chart: Pick<NatalChart, 'bodies' | 'angles' | 'houses'>) {
  const sect = sectOf(chart);
  if (!chart.angles || !sect) return null;
  const sun = chart.bodies.find((b) => b.key === 'sun')!.longitude;
  const moon = chart.bodies.find((b) => b.key === 'moon')!.longitude;
  const asc = chart.angles.ascendant.longitude;
  const lon = norm(sect === 'day' ? asc + moon - sun : asc + sun - moon);
  const cusps = chart.houses?.cusps.map((c) => c.longitude) ?? null;
  return {
    boylam: lon, ...zodiacOf(lon), ev: cusps ? houseOf(lon, cusps) : null, mezhep: sect,
    formul: sect === 'day' ? L('ASC + Ay − Güneş (gündüz)', 'ASC + Moon − Sun (day)') : L('ASC + Güneş − Ay (gece)', 'ASC + Sun − Moon (night)'),
  };
}

export const ADVANCED_METHOD = {
  ayFazi: 'Elongasyon = Ay − Güneş boylamı; 0–180° büyüyen. Doğum fazı sekizli lunasyon modeliyle okunur: 0 dereceden başlayan 45° dilimler (İlerletilmiş Ay ile aynı model). Aydınlanma: Swiss Ephemeris.',
  ortaNokta: `360° dairede yakın orta nokta (kısa yay). İlişki: orta noktaya ya da karşı noktasına ≤ ${MIDPOINT_ORB}° (kavuşum/karşıt).`,
  sansNoktasi: 'Gündüz (Güneş ufkun üstünde): ASC + Ay − Güneş; gece: ASC + Güneş − Ay.',
} as const;
export const ADVANCED_METHOD_EN: { readonly [K in keyof typeof ADVANCED_METHOD]: string } = {
  ayFazi: 'Elongation = Moon longitude − Sun longitude; 0–180° is waxing. The birth phase is read with the eight-phase lunation model: 45° segments starting at 0° (the same model as the progressed Moon). Illumination: Swiss Ephemeris.',
  ortaNokta: `Nearer midpoint on the 360° circle (shorter arc). Contact: within ${MIDPOINT_ORB}° of the midpoint or its opposite point (conjunction or opposition).`,
  sansNoktasi: 'Day chart (Sun above the horizon): ASC + Moon − Sun; night chart: ASC + Sun − Moon.',
};
