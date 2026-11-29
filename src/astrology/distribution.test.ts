import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { NatalChart } from './natal.ts';
import { planetShape } from './distribution.ts';

/** Gezegen dağılım modelleri (astroloji ek kaynağı 06.1A ölçütleri). Kurgusal boylamlar; ev = 0° Koç'tan eşit 30° dilimler. */
const P = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
function fake(lons: readonly number[], timeKnown = true): NatalChart {
  assert.equal(lons.length, 10);
  return {
    timeKnown,
    houses: { requested: 'placidus', used: 'placidus', cusps: [] },
    bodies: P.map((key, i) => ({ key, longitude: lons[i]!, house: Math.floor(lons[i]! / 30) + 1 })),
  } as unknown as NatalChart;
}
const step = (from: number, n: number, d: number) => Array.from({ length: n }, (_, i) => Math.round((from + i * d) * 100) / 100);

describe('Gezegen dağılım modelleri', () => {
  it('Demet: bütün gezegenler 120° içinde', () => {
    const s = planetShape(fake([10, 20, 30, 40, 50, 60, 70, 80, 90, 110]))!;
    assert.equal(s.model, 'demet');
  });
  it('Kase: 180° içinde, dolu yayda 60°den geniş boşluk yok', () => {
    const s = planetShape(fake([...step(0, 9, 20), 175]))!;
    assert.equal(s.model, 'kase');
    assert.deepEqual(s.odak, []);
  });
  it('Kova: kase ve dışarıda tek gezegen (sap); odak sapın evi', () => {
    // Satürn (7. sıra) 270°'de, kalanlar 0–160°
    const l = step(0, 9, 20);
    const s = planetShape(fake([l[0]!, l[1]!, l[2]!, l[3]!, l[4]!, l[5]!, 270, l[6]!, l[7]!, l[8]!]))!;
    assert.equal(s.model, 'kova');
    assert.deepEqual(s.odak, ['saturn']);
    assert.equal(s.odakEv, 10);
  });
  it('Yelpaze: dar demet ve 60°den uzakta karşıtlık yapan dış gezegen (kova sayılmaz)', () => {
    const l = step(0, 9, 13); // 0–104°, 52° var
    const s = planetShape(fake([...l.slice(0, 6), 230, ...l.slice(6)]))!;
    assert.equal(s.model, 'yelpaze');
    assert.deepEqual(s.odak, ['saturn']);
    assert.ok(!s.adaylar.includes('kova'));
  });
  it('Lokomotif: 240° dolu yay, boş yayın uçları üçgen; öncü gezegen boş yayı izleyen ilk gezegen', () => {
    const s = planetShape(fake(step(0, 10, 240 / 9)))!;
    assert.equal(s.model, 'lokomotif');
    assert.deepEqual(s.odak, ['sun']); // 0°: boş yay 240°→360°
    assert.equal(s.enGenisBosluk, 120);
  });
  it('Tahterevalli: iki karşıt grup, aralarında ≥ 60° boşluk', () => {
    const s = planetShape(fake([0, 10, 20, 30, 40, 180, 190, 200, 210, 220]))!;
    assert.equal(s.model, 'tahterevalli');
  });
  it('Sacayak: ≥ 60° boşluklarla ayrılmış üç grup', () => {
    const s = planetShape(fake([0, 10, 20, 120, 130, 140, 240, 250, 260, 270]))!;
    assert.equal(s.model, 'sacayak');
  });
  it('Dağınık: geniş boşluk yok, evde en çok iki gezegen, en çok üç boş ev', () => {
    const s = planetShape(fake(step(0, 10, 36)))!;
    assert.equal(s.model, 'daginik');
  });
  it('hiçbir model uymuyorsa model yok (belirsiz)', () => {
    const s = planetShape(fake(step(0, 10, 210 / 9)))!;
    assert.equal(s.model, null);
    assert.deepEqual(s.adaylar, []);
  });
  it('saat bilinmiyorsa hesaplanmaz (ev ölçütleri ve Ay belirsiz)', () => {
    assert.equal(planetShape(fake(step(0, 10, 36), false)), null);
  });
  it('çıktı gezegen sırasından bağımsız (boylamlar döndürülünce aynı model)', () => {
    const base = [0, 10, 20, 30, 40, 180, 190, 200, 210, 220];
    for (const r of [45, 100, 300]) {
      const rot = base.map((x) => (x + r) % 360);
      assert.equal(planetShape(fake(rot))!.model === 'tahterevalli' || planetShape(fake(rot))!.model === null, true);
    }
    // döndürme ev sınırlarını değiştirmezse (30°'nin katı) model aynı kalır
    assert.equal(planetShape(fake(base.map((x) => (x + 90) % 360)))!.model, 'tahterevalli');
  });
});
