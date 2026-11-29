import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { dispositors, houseDistributions, MODERN_RULER } from './natal-details.ts';
import { SIGNS, type Sign } from './zodiac.ts';

/** PDF raporu ileri teknik veriler (22.11.2026): dispozitör zinciri, son dispozitör, karşılıklı ağırlama, ev dağılımları. */
const P = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
type Pl = (typeof P)[number];
/** Kurgusal harita: gezegenler verilen burç ve evde (yalnızca dispozitör ve dağılımın kullandığı alanlar). */
function fake(place: Record<Pl, [Sign, number | null]>, withHouses = true): NatalChart {
  return {
    bodies: P.map((key) => ({ key, sign: place[key][0], house: place[key][1], longitude: SIGNS.indexOf(place[key][0]) * 30 + 10, degreeInSign: 10, latitude: 0, speed: 1, retrograde: false })),
    houses: withHouses ? { requested: 'placidus', used: 'placidus', cusps: [] } : null,
  } as unknown as NatalChart;
}

describe('Dispozitörler ve ev dağılımları', () => {
  before(() => initEphemeris());

  it('son dispozitör: tek kendi burcunda gezegen ve bütün zincirler ona çıkar', () => {
    // Güneş Aslan'da (kendi burcu); diğerleri Aslan'da ya da Güneş'e çıkan zincirde
    const c = fake({
      sun: ['leo', 1], moon: ['leo', 1], mercury: ['leo', 2], venus: ['gemini', 3], mars: ['leo', 1],
      jupiter: ['taurus', 10], saturn: ['libra', 4], uranus: ['leo', 2], neptune: ['virgo', 3], pluto: ['leo', 12],
    });
    const d = dispositors(c);
    assert.equal(d.sistem, 'modern');
    assert.deepEqual(d.kendiBurcunda, ['sun']);
    assert.equal(d.sonDispozitor, 'sun');
    // Jüpiter Boğa → Venüs İkizler → Merkür Aslan → Güneş
    assert.deepEqual(d.tablo.find((t) => t.gezegen === 'jupiter')!.zincir, ['jupiter', 'venus', 'mercury', 'sun']);
    assert.deepEqual(d.karsilikliAgirlama, []);
  });

  it('karşılıklı ağırlama: iki gezegen birbirinin burcunda; o zaman son dispozitör yok (döngü)', () => {
    const c = fake({
      sun: ['cancer', 1], moon: ['leo', 2], mercury: ['leo', 2], venus: ['leo', 2], mars: ['leo', 2],
      jupiter: ['leo', 2], saturn: ['leo', 2], uranus: ['leo', 2], neptune: ['leo', 2], pluto: ['leo', 2],
    });
    const d = dispositors(c);
    assert.deepEqual(d.karsilikliAgirlama, [['sun', 'moon']]);
    assert.equal(d.sonDispozitor, null);
    assert.deepEqual(d.tablo.find((t) => t.gezegen === 'mars')!.zincir, ['mars', 'sun', 'moon']);
  });

  it('gerçek harita: her zincir adımı modern yöneticiyi izler; tablo yönetici konumu haritayla aynı', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' });
    assert.ok(r.ok);
    const sign = (k: string) => r.chart.bodies.find((b) => b.key === k)!;
    for (const t of dispositors(r.chart).tablo) {
      assert.equal(t.yonetici, MODERN_RULER[t.burc]);
      assert.equal(t.yoneticiBurc, sign(t.yonetici).sign);
      assert.equal(t.yoneticiEv, sign(t.yonetici).house);
      for (let i = 0; i + 1 < t.zincir.length; i++) assert.equal(t.zincir[i + 1], MODERN_RULER[sign(t.zincir[i]!).sign]);
    }
  });

  it('ev dağılımları: yarımküreler ve ev türleri 10 gezegeni eksiksiz böler; saat bilinmiyorsa null', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' });
    assert.ok(r.ok);
    const d = houseDistributions(r.chart)!;
    assert.equal(d.yarimkure.kuzey.length + d.yarimkure.guney.length, 10);
    assert.equal(d.yarimkure.dogu.length + d.yarimkure.bati.length, 10);
    assert.equal(d.evTuru.acisal.length + d.evTuru.ardil.length + d.evTuru.dusen.length, 10);
    assert.equal(d.evYogunlugu.reduce((s, e) => s + e.gezegenler.length, 0), 10);
    for (const e of d.evYogunlugu) for (const g of e.gezegenler) assert.equal(r.chart.bodies.find((b) => b.key === g)!.house, e.ev);
    const nt = computeNatal({ birthDate: '1990-05-17', birthTime: null, latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' });
    assert.ok(nt.ok);
    assert.equal(houseDistributions(nt.chart), null);
  });
});
