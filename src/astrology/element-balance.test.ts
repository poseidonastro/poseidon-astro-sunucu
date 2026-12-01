import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { BALANCE_METHOD, balanceFromScores, ELEMENT_KEYS, elementBalance, MODALITY_KEYS, pct1 } from './element-balance.ts';
import { ELEMENT, MODALITY, WEIGHTS } from './dignities.ts';
import { computeNatal } from './natal.ts';
import { elementsAndModalities } from './natal-details.ts';

const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };

describe('element dengesi (talimat 02.12.2026)', () => {
  before(() => initEphemeris());

  it('talimat §14 örneği: Ateş 3, Toprak 8, Hava 0, Su 4 · Öncü 1, Sabit 7, Değişken 7', () => {
    const b = balanceFromScores({ ates: 3, toprak: 8, hava: 0, su: 4 }, { oncu: 1, sabit: 7, degisken: 7 });
    assert.deepEqual(b.elementYuzde, { ates: 20, toprak: 53.3, hava: 0, su: 26.7 });
    assert.deepEqual(b.nitelikYuzde, { oncu: 6.7, sabit: 46.7, degisken: 46.7 });
    assert.equal(b.aktif, 20);
    assert.equal(b.alici, 80);
    assert.equal(b.baskinPolarite, 'alici');
    assert.deepEqual(b.baskinElementler, ['toprak']);
    assert.deepEqual(b.baskinNitelikler, ['sabit', 'degisken']);
    assert.deepEqual(b.temsilEdilmeyen, ['hava']);
    assert.deepEqual(b.enDusukNitelikler, ['oncu']);
    // Yüzdeler toplamı 100'e zorlanmaz: eşit puanlar eşit yüzde (46,7 + 46,7 + 6,7 = 100,1).
    assert.equal(b.nitelikYuzde.sabit, b.nitelikYuzde.degisken);
    assert.equal(b.elementSeviye.toprak, 'fazla');
    assert.equal(b.elementSeviye.hava, 'yok');
    assert.equal(b.elementSeviye.ates, 'dengeli');
    assert.equal(b.elementSeviye.su, 'dengeli');
  });

  it('eşit baskın elementler ve nitelikler birlikte döner', () => {
    const b = balanceFromScores({ ates: 6, toprak: 6, hava: 2, su: 1 }, { oncu: 5, sabit: 5, degisken: 5 });
    assert.deepEqual(b.baskinElementler, ['ates', 'toprak']);
    assert.deepEqual(b.baskinNitelikler, ['oncu', 'sabit', 'degisken']);
    assert.deepEqual(b.enDusukElementler, ['su']);
    assert.equal(b.elementSeviye.ates, 'fazla'); // 6/15 = %40 eşiği
    assert.equal(b.elementSeviye.su, 'dusuk'); // 1/15 = %6,7
    assert.equal(b.elementSeviye.hava, 'dengeli'); // 2/15 = %13,3 (> %12,5)
  });

  it('birden çok sıfır/düşük element; en yüksek olmak tek başına "fazla" değildir', () => {
    const b = balanceFromScores({ ates: 5, toprak: 0, hava: 5, su: 5 }, { oncu: 5, sabit: 5, degisken: 5 });
    assert.deepEqual(b.baskinElementler, ['ates', 'hava', 'su']);
    assert.ok(Object.values(b.elementSeviye).every((s) => s !== 'fazla')); // %33,3 < %40
    const c = balanceFromScores({ ates: 1, toprak: 0, hava: 0, su: 14 }, { oncu: 1, sabit: 0, degisken: 14 });
    assert.deepEqual(c.temsilEdilmeyen, ['toprak', 'hava']);
    assert.deepEqual(c.enDusukElementler, ['toprak', 'hava']);
    assert.equal(c.elementSeviye.su, 'fazla');
    assert.equal(c.elementSeviye.ates, 'dusuk');
  });

  it('dengeli dağılım ve eşit polarite', () => {
    const b = balanceFromScores({ ates: 4, toprak: 4, hava: 4, su: 3 }, { oncu: 5, sabit: 5, degisken: 5 });
    assert.ok(Object.values(b.elementSeviye).every((s) => s === 'dengeli'));
    const e = balanceFromScores({ ates: 4, toprak: 3, hava: 3, su: 4 }, { oncu: 5, sabit: 5, degisken: 4 });
    assert.equal(e.baskinPolarite, 'esit');
    assert.equal(e.aktif, e.alici);
  });

  it('pct1: bir basamak, yarım yukarı', () => {
    assert.equal(pct1(8, 15), 53.3);
    assert.equal(pct1(7, 15), 46.7);
    assert.equal(pct1(1, 15), 6.7);
    assert.equal(pct1(4, 15), 26.7);
    assert.equal(pct1(1, 8), 12.5);
    assert.equal(pct1(0, 0), 0);
  });

  it('gerçek harita: puanlar elementsAndModalities ile aynı, göstergeler burçlarıyla tutarlı, toplam 15', () => {
    for (const [date, time] of [['1990-05-17', '14:35'], ['2014-01-01', '03:40'], ['1985-11-30', '22:10'], ['2001-07-04', '06:05']] as const) {
      const r = computeNatal({ birthDate: date, birthTime: time, ...IST });
      assert.ok(r.ok);
      const b = elementBalance(r.chart);
      const base = elementsAndModalities(r.chart);
      assert.equal(b.toplamPuan, 15);
      for (const k of ELEMENT_KEYS) {
        assert.equal(b.elementler[k].puan, base.elementler[k]!.puan);
        assert.equal(b.elementler[k].yuzde, pct1(b.elementler[k].puan, 15));
        for (const g of b.elementler[k].gostergeler) {
          assert.equal(ELEMENT[g.sign], k);
          assert.equal(g.puan, WEIGHTS[g.key]);
        }
      }
      for (const k of MODALITY_KEYS) for (const g of b.nitelikler[k].gostergeler) assert.equal(MODALITY[g.sign], k);
      assert.equal(ELEMENT_KEYS.reduce((s, k) => s + b.elementler[k].puan, 0), 15);
      assert.equal(MODALITY_KEYS.reduce((s, k) => s + b.nitelikler[k].puan, 0), 15);
      assert.equal(b.polarite.aktif.puan + b.polarite.alici.puan, 15);
      // Dış gezegenler puan almaz; yalnız telafi listesinde görünür.
      for (const k of ELEMENT_KEYS) {
        assert.ok(b.elementler[k].gostergeler.every((g) => !['uranus', 'neptune', 'pluto', 'northNode', 'lilith', 'chiron'].includes(g.key)));
        for (const t of b.telafi[k].disGostergeler) assert.equal(ELEMENT[t.sign], k);
      }
    }
  });

  it('ev sistemi değişince element/nitelik puanı değişmez; yalnız ev yerleşimleri değişebilir', () => {
    const p = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST }, { houseSystem: 'placidus' });
    const w = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST }, { houseSystem: 'wholeSign' });
    assert.ok(p.ok && w.ok);
    const a = elementBalance(p.chart);
    const c = elementBalance(w.chart);
    for (const k of ELEMENT_KEYS) assert.equal(a.elementler[k].puan, c.elementler[k].puan);
    assert.deepEqual(a.polarite, c.polarite);
  });

  it('doğum saati bilinmiyor: Yükselen ve MC sayılmaz, ev yerleşimi telafisi yok', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: null, ...IST });
    assert.ok(r.ok);
    const b = elementBalance(r.chart);
    assert.ok(b.toplamPuan === 11 || b.toplamPuan === 8);
    assert.equal(b.saatBiliniyor, false);
    for (const k of ELEMENT_KEYS) assert.equal(b.telafi[k].evYerlesimleri.length, 0);
    assert.match(BALANCE_METHOD.aciklama, /%40/);
  });
});
