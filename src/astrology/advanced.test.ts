import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { fixedStarPosition, initEphemeris } from '../ephemeris/swiss.ts';
import { midpoints, moonPhase, partOfFortune } from './advanced.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { fixedStars } from './natal-details.ts';
import { zodiacOf } from './zodiac.ts';

describe('İleri analizler: Ay fazı, orta noktalar, Şans Noktası, sabit yıldız yöntemi (K41-4)', () => {
  before(() => initEphemeris());
  const SIRAC = { birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 } as const;

  it('Ay fazı: 01.01.2014 01:40 UT yeni Ay öncesi (küçülen); aydınlanma JPL Horizons Illu% 0,39109 ile aynı', () => {
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const f = moonPhase(r.chart, new Date(r.chart.utc));
    // 354,31°: sekizli lunasyon modelinde (0°'dan 45° dilimler; İlerletilmiş Ay ile aynı model) Balzamik Ay (315–360°).
    assert.equal(f.faz, 'waningCrescent');
    assert.equal(f.evre, 'balzamik');
    assert.equal(f.ad, 'Balzamik Ay');
    assert.equal(f.buyuyen, false);
    assert.ok(Math.abs(f.elongasyon - 354.31) < 0.01);
    assert.ok(Math.abs(f.aydinlanma * 100 - 0.39109) < 0.002);
  });

  it('Şans Noktası: gece ASC + Güneş − Ay, gündüz ASC + Ay − Güneş; saat yoksa yok', () => {
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const p = partOfFortune(r.chart)!;
    const b = (k: string) => r.chart.bodies.find((x) => x.key === k)!.longitude;
    assert.equal(p.mezhep, 'night');
    assert.ok(Math.abs(p.boylam - ((r.chart.angles!.ascendant.longitude + b('sun') - b('moon') + 360) % 360)) < 1e-9);
    assert.equal(p.sign, 'scorpio'); // 236,38° = Akrep 26°23′
    const day = computeNatal({ ...SIRAC, birthTime: '12:00' });
    assert.ok(day.ok);
    const d = partOfFortune(day.chart)!;
    const bd = (k: string) => day.chart.bodies.find((x) => x.key === k)!.longitude;
    assert.equal(d.mezhep, 'day');
    assert.ok(Math.abs(d.boylam - ((day.chart.angles!.ascendant.longitude + bd('moon') - bd('sun') + 720) % 360)) < 1e-9);
    const noTime = computeNatal({ ...SIRAC, birthTime: null });
    assert.ok(noTime.ok);
    assert.equal(partOfFortune(noTime.chart), null);
  });

  it('orta noktalar: 360° dairede kısa yay (0°/360° geçişi), kavuşum ve karşıt ilişkisi 1,5° orb', () => {
    const lons: Record<string, number> = { sun: 350, moon: 10, mercury: 0.8, venus: 181, mars: 100, jupiter: 130, saturn: 210, uranus: 250, neptune: 290, pluto: 60 };
    const chart = { bodies: Object.entries(lons).map(([key, longitude]) => ({ key, longitude, ...zodiacOf(longitude) })), angles: null, houses: null } as unknown as NatalChart;
    const m = midpoints(chart);
    assert.equal(m.length, 45); // 10 gezegen, eksen yok
    const sm = m.find((x) => x.a === 'sun' && x.b === 'moon')!;
    assert.equal(sm.boylam, 0); // 350 ile 10'un kısa yay ortası 0° (uzak orta 180° değil)
    assert.deepEqual(sm.iliskiler.map((x) => [x.nokta, x.tur]), [['mercury', 'kavusum'], ['venus', 'karsit']]);
    // Tam karşıt çift: kısa yay tanımsız, işaretlenir
    const opp = midpoints({ ...chart, bodies: chart.bodies.map((b) => (b.key === 'moon' ? { ...b, longitude: 170 } : b)) } as NatalChart).find((x) => x.a === 'sun' && x.b === 'moon')!;
    assert.equal(opp.karsitCift, true);
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    assert.equal(midpoints(r.chart).length, 66); // 12 nokta
    for (const x of midpoints(r.chart)) for (const i of x.iliskiler) assert.ok(i.orb <= 1.5 && i.nokta !== x.a && i.nokta !== x.b);
  });

  it('sabit yıldızlar: presesyon (J2000 → 2014, ~0,196°), yalnız boylam kavuşumu ile enlemli uzaklık ayrı', () => {
    const j2000 = fixedStarPosition(new Date('2000-01-01T12:00:00Z'), 'Regulus');
    const y2014 = fixedStarPosition(new Date('2014-01-01T01:40:00Z'), 'Regulus');
    // Genel presesyon ~50,29″/yıl × 14 yıl ≈ 0,1956° (özhareket ve nütasyon küçük fark yaratır)
    assert.ok(Math.abs(y2014.longitude - j2000.longitude - 0.1956) < 0.01, `${y2014.longitude - j2000.longitude}`);
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const stars = fixedStars(r.chart, new Date(r.chart.utc));
    const fom = stars.find((s) => s.ad === 'Fomalhaut')!;
    const nep = fom.kavusumlar.find((k) => k.nokta === 'neptune')!;
    assert.equal(nep.yontem, 'boylam');
    assert.ok(nep.orb <= 1);
    // Fomalhaut'un enlemi ~−21°: boylamca kavuşumda ama gök küresinde ~20° uzak → enlemle uyumlu değil
    assert.ok(fom.enlem < -20);
    assert.ok(nep.aciMesafe > 19 && nep.enlemleUyumlu === false);
  });
});
