import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { applyingOf } from './aspects.ts';
import { declinationAspects } from './declinations.ts';
import { motionOf } from './motion.ts';
import { computeNatal, type NatalChart } from './natal.ts';

describe('Gezegen verisi: deklinasyon, hareket durumu, eksen açıları, paraleller (K41)', () => {
  before(() => initEphemeris());
  const SIRAC = { birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 } as const;

  it('deklinasyon bağımsız kaynakla aynı: JPL Horizons (2014-01-01 01:40 UT, yermerkezli görünür) Güneş −23,01586°, Ay −19,00349°, Satürn −15,74289°', () => {
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const dec = (k: string) => r.chart.bodies.find((b) => b.key === k)!.declination;
    assert.ok(Math.abs(dec('sun') - -23.015862664) < 0.001);
    assert.ok(Math.abs(dec('moon') - -19.003489455) < 0.001);
    assert.ok(Math.abs(dec('saturn') - -15.742885885) < 0.001);
    // Güney düğüm kuzeyin tam karşısı: deklinasyon ters işaretli
    assert.equal(r.chart.bodies.find((b) => b.key === 'southNode')!.declination, -r.chart.bodies.find((b) => b.key === 'northNode')!.declination);
    // Eksen deklinasyonu: ekliptik üzerindeki nokta (enlem 0), sin δ = sin ε sin λ
    const asc = r.chart.angles!.ascendant;
    assert.ok(Math.abs(asc.declination - Math.asin(Math.sin(23.4376 * Math.PI / 180) * Math.sin(asc.longitude * Math.PI / 180)) * 180 / Math.PI) < 0.01);
  });

  it('hareket durumu: direkt, retro, durağan (ortalama hızın %10\'undan yavaş); Merkür 6 Şubat 2014 istasyonu', () => {
    assert.equal(motionOf('sun', 1), 'direkt');
    assert.equal(motionOf('mars', 0.3), 'direkt');
    assert.equal(motionOf('mars', -0.3), 'retro');
    assert.equal(motionOf('mars', 0.04), 'duragan');
    assert.equal(motionOf('northNode', -0.05), null);
    // Merkür 6 Şubat 2014 ~21:40 UT'de geri harekete geçti; birkaç saat önce durağan, iki hafta önce direkt
    const at = (d: string) => computeNatal({ birthDate: d, birthTime: '23:00', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 });
    const st = at('2014-02-06');
    const early = at('2014-01-20');
    assert.ok(st.ok && early.ok);
    assert.equal(st.chart.bodies.find((b) => b.key === 'mercury')!.motion, 'duragan');
    assert.equal(early.chart.bodies.find((b) => b.key === 'mercury')!.motion, 'direkt');
    const sirac = computeNatal(SIRAC);
    assert.ok(sirac.ok);
    assert.equal(sirac.chart.bodies.find((b) => b.key === 'venus')!.motion, 'retro');
  });

  it('eksen açıları sabit noktaya göre uygulayan/ayrılan: Satürn ASC\'ye yaklaşıyor (0°19′), Neptün MC karşıtından ayrılıyor', () => {
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const find = (a: string, b: string) => r.chart.aspects.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))!;
    const sa = find('saturn', 'ascendant');
    assert.equal(sa.type, 'conjunction');
    assert.equal(sa.applying, true);
    assert.equal(find('neptune', 'midheaven').applying, false);
    const axis = (k: string) => k === 'ascendant' || k === 'midheaven';
    for (const x of r.chart.aspects) if (!(axis(x.a) && axis(x.b))) assert.notEqual(x.applying, null, `${x.a}-${x.b}`);
    // İki sabit nokta (ASC–MC) arasında yön belirsizdir
    assert.equal(applyingOf({ key: 'ascendant', longitude: 0, speed: 0 }, { key: 'midheaven', longitude: 270, speed: 0 }, 90), null);
    // Retro gezegen sabit noktadan uzaklaşıyorsa ayrılan
    assert.equal(applyingOf({ key: 'mars', longitude: 10, speed: -0.3 }, { key: 'ascendant', longitude: 12, speed: 0 }, 0), false);
    assert.equal(applyingOf({ key: 'mars', longitude: 10, speed: 0.3 }, { key: 'ascendant', longitude: 12, speed: 0 }, 0), true);
    // Hızlı Ay tam açıya 0,1° kala: sonlu adımın aksine anlık yön doğru (uygulayan); karşıt ve kare de
    assert.equal(applyingOf({ key: 'moon', longitude: 11.9, speed: 13 }, { key: 'ascendant', longitude: 12, speed: 0 }, 0), true);
    assert.equal(applyingOf({ key: 'moon', longitude: 12.1, speed: 13 }, { key: 'ascendant', longitude: 12, speed: 0 }, 0), false);
    assert.equal(applyingOf({ key: 'moon', longitude: 191.95, speed: 13 }, { key: 'ascendant', longitude: 12, speed: 0 }, 180), true);
    assert.equal(applyingOf({ key: 'moon', longitude: 191.95, speed: -13 }, { key: 'ascendant', longitude: 12, speed: 0 }, 180), false);
    // İki hareketli gezegen: ayrım 88° ve Güneş daha hızlı uzaklaşıyor → 90°'ye yaklaşır (uygulayan); Mars daha hızlıysa ayrılan
    assert.equal(applyingOf({ key: 'sun', longitude: 100, speed: 1 }, { key: 'mars', longitude: 12, speed: 0.5 }, 90), true);
    assert.equal(applyingOf({ key: 'sun', longitude: 100, speed: 0.2 }, { key: 'mars', longitude: 12, speed: 0.7 }, 90), false);
  });

  it('paralel ve kontraparalel (orb 1°) boylam açılarından ayrı: işaret ve fark kuralları', () => {
    const fake = (decs: Record<string, number>, angles: [number, number] | null = null) => ({
      bodies: Object.entries(decs).map(([key, declination]) => ({ key, declination })),
      angles: angles ? { ascendant: { declination: angles[0] }, midheaven: { declination: angles[1] } } : null,
    }) as unknown as NatalChart;
    const base = { sun: 20, moon: 20.6, mercury: -20.4, venus: 5, mars: -5.5, jupiter: 12, saturn: -30, uranus: 0, neptune: 0.5, pluto: -14 };
    const d = declinationAspects(fake(base));
    const has = (a: string, b: string, tur: string) => d.some((x) => ((x.a === a && x.b === b) || (x.a === b && x.b === a)) && x.tur === tur);
    assert.ok(has('sun', 'moon', 'paralel'));
    assert.ok(has('sun', 'mercury', 'kontraparalel'));
    assert.ok(has('moon', 'mercury', 'kontraparalel'));
    assert.ok(has('venus', 'mars', 'kontraparalel'));
    assert.ok(has('uranus', 'neptune', 'paralel'));
    assert.ok(!has('venus', 'jupiter', 'paralel'));
    for (const x of d) assert.ok(x.orb <= 1);
    assert.ok(declinationAspects(fake(base, [12.4, -30.2])).some((x) => x.a === 'jupiter' && x.b === 'ascendant' && x.tur === 'paralel'));
    // Örnek haritada (gerçek veri) Mars–Uranüs kontraparalel: −2,62° ve +2,81°
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    assert.ok(declinationAspects(r.chart).some((x) => x.a === 'mars' && x.b === 'uranus' && x.tur === 'kontraparalel'));
  });
});
