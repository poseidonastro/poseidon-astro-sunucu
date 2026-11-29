import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { computeComposite, midpoint } from './composite.ts';
import { computeNatal } from './natal.ts';

/** Kompozit harita (ek kaynak 09.1; test T14: 350° + 10° → 0°). Kurgusal doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const natal = (d: string, t: string | null) => {
  const r = computeNatal({ birthDate: d, birthTime: t, ...IST });
  assert.ok(r.ok);
  return r.chart;
};
const ccw = (a: number, b: number) => (((b - a) % 360) + 360) % 360;

describe('Kompozit harita', () => {
  before(() => initEphemeris());

  it('kısa yay orta noktası: 350° + 10° → 0°, sıradan bağımsız; tam karşıtlıkta sabit kural (A − 90°)', () => {
    assert.equal(midpoint(350, 10), 0);
    assert.equal(midpoint(10, 350), 0);
    assert.equal(midpoint(20, 80), 50);
    assert.equal(midpoint(300, 100), 20); // kısa yay 300 → 360 → 100 (160°), orta 20°
    assert.equal(midpoint(0, 180), 270);
  });

  it('gezegenler iki haritanın orta noktası; A–B ve B–A aynı harita', () => {
    const a = natal('1990-05-17', '14:35'), b = natal('1988-09-02', '07:10');
    const c1 = computeComposite(a, b), c2 = computeComposite(b, a);
    for (const k of ['sun', 'moon', 'venus', 'pluto', 'northNode']) {
      const x = c1.bodies.find((p) => p.key === k)!, y = c2.bodies.find((p) => p.key === k)!;
      const pa = a.bodies.find((p) => p.key === k)!.longitude, pb = b.bodies.find((p) => p.key === k)!.longitude;
      assert.ok(Math.abs(x.longitude - midpoint(pa, pb)) < 1e-9, k);
      assert.ok(Math.abs(x.longitude - y.longitude) < 1e-9, k);
    }
    const nn = c1.bodies.find((p) => p.key === 'northNode')!, sn = c1.bodies.find((p) => p.key === 'southNode')!;
    assert.ok(Math.abs(ccw(nn.longitude, sn.longitude) - 180) < 1e-9);
  });

  it('evler: MC orta nokta; 11–3. ev başlangıçları MC sonrası yarım çemberde ve sıralı; 4–9 karşıt; gezegen evleri tutarlı', () => {
    const c = computeComposite(natal('1990-05-17', '14:35'), natal('1988-09-02', '07:10'));
    assert.ok(c.timeKnown && c.houses && c.angles);
    const cu = c.houses.cusps.map((x) => x.longitude);
    const order = [9, 10, 11, 0, 1, 2, 3];
    for (let k = 1; k < order.length; k++) assert.ok(ccw(cu[9]!, cu[order[k]!]!) > ccw(cu[9]!, cu[order[k - 1]!]!) || order[k] === 3, `sıra ${order[k]}`);
    for (let i = 3; i <= 8; i++) assert.ok(Math.abs(ccw(cu[(i + 6) % 12]!, cu[i]!) - 180) < 1e-9);
    assert.equal(c.angles.ascendant.longitude, cu[0]);
    for (const p of c.bodies) assert.ok(p.house! >= 1 && p.house! <= 12);
    assert.ok(c.aspects.every((x) => x.applying === null));
  });

  it('saatlerden biri bilinmiyorsa ev, Yükselen ve MC yok; uyarı var', () => {
    const c = computeComposite(natal('1990-05-17', '14:35'), natal('1988-09-02', null));
    assert.equal(c.timeKnown, false);
    assert.equal(c.houses, null);
    assert.equal(c.angles, null);
    assert.ok(c.bodies.every((p) => p.house === null));
    assert.ok(!c.aspects.some((x) => x.a === 'ascendant' || x.b === 'ascendant'));
    assert.equal(c.warnings.length, 1);
  });
});
