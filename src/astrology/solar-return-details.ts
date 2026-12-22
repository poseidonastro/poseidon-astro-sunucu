import { L } from '../i18n/locale.ts';
import { bodyPosition, ephemerisVersion } from '../ephemeris/swiss.ts';
import { LUMINARY_ORB_BONUS, MAJOR_ASPECTS } from './aspects.ts';
import { rulerOf, type Planet, type RulerSystem } from './dignities.ts';
import { formations } from './formations.ts';
import type { ChartAt, NatalChart } from './natal.ts';
import { houseRulers } from './natal-details.ts';
import { houseOf, zodiacOf } from './zodiac.ts';

/**
 * Solar Return menülerinin hesap verisi (Aşama 5, talimat §6 ve §9, 24.11.2026). Saf hesap; yorum içermez.
 * - Yöneticiler: Yükselen ve MC yöneticisi (hesap ayarındaki modern/geleneksel sistem, K41-3); SR'deki burç ve ev, natal evi.
 * - Natal evler: SR gezegenleri ve eksenlerinin doğum haritasındaki evleri (natal saat ve yer biliniyorsa).
 * - Ev tablosu: 12 başlangıç, yönetici ve yerleşimi, evdeki gezegenler.
 * - Köşe evler (1, 4, 7, 10) ve yoğunluk; örüntüler ve stelyumlar formations.ts (doğum haritasıyla aynı matematik kural).
 * - Aylık Ay dönüşleri (K52-A): SR anından bir sonraki SR'ye kadar Ay'ın doğumdaki boylamına döndüğü anlar (aynı efemeris).
 * - Hesap bilgileri: yöntem, efemeris, zodyak, ev sistemi, düğüm ve Lilith modeli, orb'lar, yuvarlama, sürüm.
 */

export const SR_DETAILS_VERSION = 'sr-ayrinti-1';
const PLANETS: readonly Planet[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const DAY = 86_400_000;
const signed = (x: number, t: number) => ((((x - t) % 360) + 540) % 360) - 180;

/** Ay'ın natal boylamına döndüğü anlar [from, to) aralığında (Ay ≈ 13°/gün; 6 saatlik tarama + ikiye bölme, ~1 sn). */
export function lunarReturns(natalMoon: number, from: Date, to: Date): string[] {
  const out: string[] = [];
  const d = (ms: number) => signed(bodyPosition(new Date(ms), 'moon').longitude, natalMoon);
  const step = DAY / 4;
  let a = from.getTime(), da = d(a);
  for (let b = a + step; b <= to.getTime(); b += step) {
    const db = d(b);
    if (da < 0 && db >= 0 && db - da < 90) {
      let lo = a, hi = b;
      while (hi - lo > 1000) { const mid = (lo + hi) / 2; if (d(mid) < 0) lo = mid; else hi = mid; }
      out.push(new Date(Math.round((lo + hi) / 2)).toISOString());
    }
    a = b; da = db;
  }
  return out;
}

export function solarReturnDetails(natal: NatalChart, sr: ChartAt, returnAt: string, nextReturnAt: string | null, system: RulerSystem) {
  const find = (k: string) => sr.bodies.find((b) => b.key === k);
  const natalCusps = natal.houses ? natal.houses.cusps.map((c) => c.longitude) : null;
  const natalHouse = (lon: number) => (natalCusps ? houseOf(lon, natalCusps) : null);
  const srCusps = sr.houses ? sr.houses.cusps.map((c) => c.longitude) : null;
  const ruler = (sign: Parameters<typeof rulerOf>[0]) => {
    const p = rulerOf(sign, system);
    const b = find(p)!;
    return { gezegen: p, burc: b.sign, derece: b.degreeInSign, ev: b.house, natalEv: natalHouse(b.longitude), geri: b.retrograde, sistem: system };
  };
  const yoneticiler = sr.angles ? { yukselen: ruler(sr.angles.ascendant.sign), mc: ruler(sr.angles.midheaven.sign) } : null;

  const points = [
    ...sr.bodies.filter((b) => (PLANETS as readonly string[]).includes(b.key)).map((b) => ({ key: b.key, longitude: b.longitude, ev: b.house })),
    // ASC/MC'nin evi gerçek başlangıçlardan (Tam Burç ve Eşit evde MC 10. evde olmayabilir; denetçi bulgusu B2, transit H1 ile aynı kural)
    ...(sr.angles ? (['ascendant', 'midheaven'] as const).map((k) => ({ key: k, longitude: sr.angles![k].longitude, ev: srCusps ? houseOf(sr.angles![k].longitude + 1e-7, srCusps) : null })) : []),
  ];
  const natalEvler = natalCusps ? points.map((p) => ({ key: p.key, srEv: p.ev, natalEv: natalHouse(p.longitude)! })) : null;

  const rulers = houseRulers(sr as unknown as NatalChart, system);
  const evler = rulers ? rulers.map((r) => ({
    ev: r.ev, burc: r.burc, derece: r.derece, evTuru: r.evTuru,
    yonetici: { ...r.secilenYonetici, natalEv: natalHouse(find(r.secilenYonetici.gezegen)!.longitude) },
    gezegenler: sr.bodies.filter((b) => (PLANETS as readonly string[]).includes(b.key) && b.house === r.ev).map((b) => b.key),
  })) : null;

  const kosEvler = evler ? evler.filter((e) => [1, 4, 7, 10].includes(e.ev)).map((e) => ({ ev: e.ev, gezegenler: e.gezegenler })) : null;
  const evYogunlugu = evler ? evler.map((e) => ({ ev: e.ev, sayi: e.gezegenler.length })).filter((x) => x.sayi > 0).sort((p, q) => q.sayi - p.sayi || p.ev - q.ev) : null;
  const burcYogunlugu = Object.entries(PLANETS.reduce<Record<string, number>>((acc, p) => { const s = find(p)!.sign; acc[s] = (acc[s] ?? 0) + 1; return acc; }, {}))
    .map(([burc, sayi]) => ({ burc, sayi })).sort((p, q) => q.sayi - p.sayi);

  const moonN = natal.bodies.find((b) => b.key === 'moon')!.longitude;
  const start = new Date(returnAt);
  const end = nextReturnAt ? new Date(nextReturnAt) : new Date(start.getTime() + 365.2422 * DAY);
  const ayDonusleri = lunarReturns(moonN, start, end).map((at) => {
    const m = zodiacOf(moonN);
    return { at, ayBurc: m.sign, ayDerece: m.degreeInSign };
  });

  return {
    surum: SR_DETAILS_VERSION,
    yoneticiler,
    natalEvler,
    evler,
    kosEvler,
    evYogunlugu,
    burcYogunlugu,
    oruntuler: formations(sr),
    ayDonusleri,
    hesap: srCalcInfo(natal, sr, system),
  };
}

/** Hesap bilgileri (Rapor ve Hesap Bilgileri menüsü; ücretsiz planda da açık, ağır hesap yok). */
export function srCalcInfo(natal: NatalChart, sr: ChartAt, system: RulerSystem) {
  return {
    yontem: L('Solar Return: Güneş\'in doğumdaki tropikal, yermerkezli, görünür ekliptik boylamına yeniden ulaştığı an (ikiye bölme, ~1 saniye).', 'Solar return: the moment when the Sun returns to the apparent geocentric ecliptic longitude it occupied at birth, measured in the tropical zodiac (bisection, ~1 second).'),
    efemeris: `Swiss Ephemeris ${ephemerisVersion()}`,
    zodyak: L('Tropikal', 'Tropical'),
    evSistemi: sr.houses ? { istenen: sr.houses.requested, kullanilan: sr.houses.used } : null,
    dugum: natal.engine.node === 'mean' ? L('Ortalama düğüm', 'Mean node') : L('Gerçek düğüm', 'True node'),
    lilith: L('Ortalama apoje (Kara Ay; Swiss Ephemeris ortalama ay apojesi)', 'Mean apogee (Black Moon; Swiss Ephemeris mean lunar apogee)'),
    yonetici: system === 'traditional' ? L('Geleneksel yöneticiler', 'Traditional rulers') : L('Modern yöneticiler', 'Modern rulers'),
    orb: `${L('Ana açılar', 'Major aspects')}: ${Object.entries(MAJOR_ASPECTS).map(([k, v]) => `${L(k === 'conjunction' ? 'kavuşum' : k === 'opposition' ? 'karşıt' : k === 'trine' ? 'üçgen' : k === 'square' ? 'kare' : 'altmışlık', k)} ${v.orb}°`).join(', ')}${L(`; Güneş ya da Ay içeren açılara +${LUMINARY_ORB_BONUS}°. Natal–Solar açılarda da aynı tablo.`, `; +${LUMINARY_ORB_BONUS}° for aspects involving the Sun or the Moon. The same table applies to natal–solar return aspects.`)}`,
    yuvarlama: L('Ekranda dereceler dakikaya yuvarlanır (ör. 28°46,6′ → 28°47′); hesaplar tam duyarlıkla yapılır.', 'Degrees are rounded to the minute on screen (e.g. 28°46.6′ → 28°47′); calculations use full precision.'),
    ayDonusu: L('Aylık dönemlendirme (K52-A): Ay\'ın doğum haritasındaki boylamına her dönüşü; aynı efemeris motoru.', 'Monthly periods: each period begins when the Moon returns to its natal longitude, calculated with the same ephemeris engine.'),
  };
}
