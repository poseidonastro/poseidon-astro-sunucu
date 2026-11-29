import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { allPositions, bodyPosition, ephemerisVersion, EphemerisError, houses, initEphemeris, julianDayUT, type Body } from './swiss.ts';

const ARCSEC = 1 / 3600;
/** İki boylam arasındaki en kısa açısal fark (derece). */
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * Bağımsız referans: NASA JPL Horizons (birincil kaynak), 21.11.2026'da alındı.
 * Sorgu: EPHEM_TYPE=OBSERVER, CENTER=500@399 (yer merkezli), QUANTITIES=31 (ObsEcLon/ObsEcLat, tarih ekliptiği), TIME_TYPE=UT.
 */
const JPL: ReadonlyArray<{ body: Body; utc: string; lon: number; lat: number }> = [
  { body: 'sun', utc: '2000-01-01T12:00:00Z', lon: 280.3689092, lat: 0.0002381 },
  { body: 'moon', utc: '2000-01-01T12:00:00Z', lon: 223.323786, lat: 5.1707422 },
  { body: 'mars', utc: '2000-01-01T12:00:00Z', lon: 327.9632921, lat: -1.0677752 },
  { body: 'sun', utc: '1990-05-17T11:35:00Z', lon: 56.3071148, lat: 0.0000452 },
  { body: 'moon', utc: '1990-05-17T11:35:00Z', lon: 322.2047768, lat: 1.0499855 },
  { body: 'mars', utc: '1990-05-17T11:35:00Z', lon: 349.8055607, lat: -1.7504346 },
];

describe('Efemeris (Swiss Ephemeris)', () => {
  before(() => initEphemeris());

  it('Swiss Ephemeris 2.10.03 yüklü', () => {
    assert.equal(ephemerisVersion(), '2.10.03');
  });

  it('veri dosyası yoksa sessizce düşük doğruluğa geçmez, hata verir', () => {
    assert.throws(() => initEphemeris('C:/olmayan-klasor'), EphemerisError);
    initEphemeris(); // geri yükle
  });

  for (const ref of JPL) {
    it(`${ref.body} ${ref.utc}: JPL Horizons ile 1 yay saniyesi içinde`, () => {
      const p = bodyPosition(new Date(ref.utc), ref.body);
      assert.ok(angleDiff(p.longitude, ref.lon) < ARCSEC, `boylam farkı ${(angleDiff(p.longitude, ref.lon) * 3600).toFixed(3)}″`);
      assert.ok(Math.abs(p.latitude - ref.lat) < ARCSEC, `enlem farkı ${(Math.abs(p.latitude - ref.lat) * 3600).toFixed(3)}″`);
    });
  }

  it('Jülyen günü: J2000.0 = 2451545.0 (UT, ΔUT1 payıyla)', () => {
    assert.ok(Math.abs(julianDayUT(new Date('2000-01-01T12:00:00Z')) - 2451545) < 1e-4);
  });

  it('Merkür geri hareketi: 10.04.2024 geri, 20.03.2024 düz (bilinen dönem 01–25.04.2024)', () => {
    assert.equal(bodyPosition(new Date('2024-04-10T12:00:00Z'), 'mercury').retrograde, true);
    assert.equal(bodyPosition(new Date('2024-03-20T12:00:00Z'), 'mercury').retrograde, false);
  });

  it('tüm cisimler 0–360 aralığında, düğümler geri sayılmaz', () => {
    const all = allPositions(new Date('1990-05-17T11:35:00Z'));
    assert.equal(all.length, 18); // 14 + 4 ana asteroit (K33)
    for (const p of all) assert.ok(p.longitude >= 0 && p.longitude < 360, p.body);
    assert.equal(all.find((p) => p.body === 'meanNode')!.retrograde, false);
  });

  it('evler: 12 ev, 1. ev = Yükselen, 10. ev = Tepe Noktası (Placidus)', () => {
    const h = houses(new Date('1990-05-17T11:35:00Z'), 41.008238, 28.978359);
    assert.equal(h.used, 'placidus');
    assert.equal(h.cusps.length, 12);
    assert.equal(h.cusps[0], h.ascendant);
    assert.equal(h.cusps[9], h.midheaven);
    assert.equal(h.warning, null);
  });

  it('Yükselen, yerel yıldız zamanından bağımsız formülle doğrulanır', () => {
    // ASC = atan2(cos RAMC, −(sin RAMC·cos ε + tan φ·sin ε)); RAMC = MC'nin sağ açıklığı.
    const utc = new Date('1990-05-17T11:35:00Z');
    const phi = 41.008238;
    const h = houses(utc, phi, 28.978359, 'porphyry');
    const eps = 23.4409 * (Math.PI / 180); // 1990 gerçek eğiklik ≈ 23.4409°
    const mc = h.midheaven * (Math.PI / 180);
    const ramc = Math.atan2(Math.sin(mc) * Math.cos(eps), Math.cos(mc));
    const asc = Math.atan2(Math.cos(ramc), -(Math.sin(ramc) * Math.cos(eps) + Math.tan(phi * (Math.PI / 180)) * Math.sin(eps)));
    const ascDeg = ((asc * 180) / Math.PI + 360) % 360;
    assert.ok(angleDiff(ascDeg, h.ascendant) < 0.01, `ASC ${h.ascendant} ↔ formül ${ascDeg}`);
  });

  it('kutup dairesinde Placidus yerine Porphyry kullanılır ve uyarı döner', () => {
    const h = houses(new Date('2000-01-01T12:00:00Z'), 70, 25);
    assert.equal(h.requested, 'placidus');
    assert.equal(h.used, 'porphyry');
    assert.match(h.warning ?? '', /Porphyry/);
  });

  it('geçersiz girdi reddedilir', () => {
    assert.throws(() => julianDayUT(new Date('gecersiz')), EphemerisError);
    assert.throws(() => houses(new Date(), 91, 0), EphemerisError);
  });
});
