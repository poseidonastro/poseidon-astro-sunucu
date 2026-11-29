import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadRuneLibrary, loadTarotLibrary } from '../content/tarot.ts';
import { analyzeSpread, percentages } from './analysis.ts';

/** Tarot yeniden yapılandırma §7, §9, §29: dağılım ve tekrar hesapları (deterministik). */
const tarot = loadTarotLibrary();
const rune = loadRuneLibrary();
const pick = (lib: typeof tarot, ids: readonly string[]) => ids.map((id) => lib.byId.get(id)!);

describe('Tarot analizi · dağılımlar ve tekrarlar', () => {
  it('§29 referans 12 ev açılımı: Arkana 4/8 (%33,33 / %66,67), düz/ters 7/5 (%58,33 / %41,67), element Hava 3, Toprak 3, Ateş 1, Su 1', () => {
    // 1 Ay, 2 Tılsım Şövalyesi, 3 ters Kılıç Şövalyesi, 4 ters Tılsım Onlusu, 5 Kader Çarkı, 6 Asa Kralı,
    // 7 Başrahibe, 8 ters Kılıç Sekizlisi, 9 ters Kupa Sekizlisi, 10 Kılıç Onlusu, 11 ters Tılsım Ası, 12 Asılan Adam
    const ids = ['ay', 'tilsimlar-12', 'kiliclar-12', 'tilsimlar-10', 'kader-carki', 'asalar-14', 'basrahibe', 'kiliclar-08', 'kupalar-08', 'kiliclar-10', 'tilsimlar-01', 'asilan-adam'];
    const rev = [false, false, true, true, false, false, false, true, true, false, true, false];
    const a = analyzeSpread(pick(tarot, ids), rev);
    assert.equal(a.toplam, 12);
    assert.deepEqual(a.arkana, { buyuk: { sayi: 4, yuzde: 33.33 }, kucuk: { sayi: 8, yuzde: 66.67 } });
    assert.deepEqual(a.yon, { duz: { sayi: 7, yuzde: 58.33 }, ters: { sayi: 5, yuzde: 41.67 } });
    assert.deepEqual(a.element, { ates: { sayi: 1, yuzde: 12.5 }, su: { sayi: 1, yuzde: 12.5 }, hava: { sayi: 3, yuzde: 37.5 }, toprak: { sayi: 3, yuzde: 37.5 } });
    // Tekrarlar: iki Sekizli, iki Onlu; iki Şövalye; saray kartları Tılsım Şövalyesi, Kılıç Şövalyesi, Asa Kralı
    assert.deepEqual(a.sayiTekrar.map((x) => x.sayi), [8, 10]);
    assert.deepEqual(a.sarayTekrar.map((x) => x.rutbe), [12]);
    assert.deepEqual(a.saray, [1, 2, 5]);
    assert.deepEqual(a.buyukKartlar, [0, 4, 6, 11]);
  });

  it('yüzdelerin toplamı her zaman 100; Küçük Arkana yoksa element dağılımı hesaplanmaz (sıfıra bölme yok)', () => {
    for (const cs of [[1, 1, 1], [1, 2], [3, 3, 1, 1], [7, 0, 0], [1, 1, 1, 1, 1, 1, 1]]) {
      const p = percentages(cs);
      assert.equal(Math.round(p.reduce((a, b) => a + b, 0) * 100), 10000, cs.join(','));
    }
    assert.deepEqual(percentages([0, 0]), [0, 0]);
    const majorsOnly = analyzeSpread(pick(tarot, ['deli', 'buyucu', 'ay']), [true, true, true]);
    assert.equal(majorsOnly.element, null);
    assert.deepEqual(majorsOnly.arkana, { buyuk: { sayi: 3, yuzde: 100 }, kucuk: { sayi: 0, yuzde: 0 } });
    assert.deepEqual(majorsOnly.yon, { duz: { sayi: 0, yuzde: 0 }, ters: { sayi: 3, yuzde: 100 } });
    const minorsOnly = analyzeSpread(pick(tarot, ['kupalar-02', 'kupalar-03', 'kupalar-04']), [false, false, false]);
    assert.deepEqual(minorsOnly.element?.su, { sayi: 3, yuzde: 100 });
    assert.equal(minorsOnly.seri?.ad, 'Kupalar');
    assert.deepEqual(minorsOnly.buyukKartlar, []);
  });

  it('rune (K73-B): Arkana ve element yok; aett dağılımı bütün runeler üzerinden; ters gelmeyen runeler düz/ters oranına girmez', () => {
    const a = analyzeSpread(pick(rune, ['fehu', 'gebo', 'isa', 'tiwaz']), [true, false, false, false]);
    assert.equal(a.tur, 'rune');
    assert.equal(a.arkana, null);
    assert.equal(a.element, null);
    assert.deepEqual(a.aett, { freyr: { sayi: 2, yuzde: 50 }, hagal: { sayi: 1, yuzde: 25 }, tyr: { sayi: 1, yuzde: 25 } });
    assert.equal(a.tersOlmayan, 2);
    assert.deepEqual(a.yon, { duz: { sayi: 1, yuzde: 50 }, ters: { sayi: 1, yuzde: 50 } });
    assert.deepEqual(a.sayiTekrar, []);
    const sym = analyzeSpread(pick(rune, ['gebo', 'isa']), [false, false]);
    assert.equal(sym.yon, null);
  });
});
