import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseDate } from './calc.ts';
import { TRANSFORMATION_SPAN, transformationContext, transformationRepeats, transformationYears } from './transformation.ts';

/** Dönüşüm Yılları hesabı (K93, 28.11.2026). Örnek ve bağımsız referans karşılaştırması. */

// Bağımsız referans (motor yardımcılarını kullanmaz)
const ds = (n: number) => [...String(n)].reduce((a, c) => a + +c, 0);
function ref(day: number, month: number, year: number) {
  const s = ds(day) + ds(month) + ds(year);
  let y = year + (s > 9 ? ds(s) : s);
  const out: Array<[number, number]> = [];
  while (y <= year + 100) {
    let n = ds(y);
    while (n > 9) n = ds(n);
    out.push([y, n]);
    y += n;
  }
  return out;
}

describe('Dönüşüm Yılları hesabı', () => {
  it('02.12.1976 örneği: 28 → 10; 1986, 1992, 1995, 2001, 2004, 2010, 2013, 2019, 2022, 2028', () => {
    const r = transformationYears(parseDate('1976-12-02'));
    assert.equal(r.birthSum, 28);
    assert.equal(r.start, 10);
    assert.equal(r.firstYearExpr, '1976 + 10 = 1986');
    assert.deepEqual(r.years.slice(0, 10).map((t) => t.year), [1986, 1992, 1995, 2001, 2004, 2010, 2013, 2019, 2022, 2028]);
    const y1986 = r.years[0]!;
    assert.deepEqual([y1986.sum, y1986.number, y1986.compound, y1986.age], [24, 6, 24, 10]);
    const y2001 = r.years[3]!;
    assert.deepEqual([y2001.sum, y2001.number, y2001.compound], [3, 3, null]);
    // 1992 − 1976 = 16 (ders anlatımındaki 18 değil)
    assert.equal(r.years[1]!.age, 16);
  });

  it('usta sayı korunmaz; 11/2 bileşik olarak gösterilir ve adım 2 olur', () => {
    // 2009 rakam toplamı 11
    const r = transformationYears(parseDate('1999-01-01'));
    const t = r.years.find((x) => x.sum === 11);
    if (t) { assert.equal(t.number, 2); assert.equal(t.compound, 11); assert.deepEqual(t.chain, [11, 2]); }
    for (const x of r.years) assert.ok(x.number >= 1 && x.number <= 9);
  });

  it('başlangıç: tek basamaklı toplam olduğu gibi (01.01.2000 → 4), iki basamaklıysa bir kez toplanır (29 → 11)', () => {
    assert.equal(transformationYears(parseDate('2000-01-01')).start, 4);
    // 29.09.1989 → 2+9+0+9+1+9+8+9 = 47 → 11 (tam indirgeme yapılmaz)
    const r = transformationYears(parseDate('1989-09-29'));
    assert.equal(r.birthSum, 47);
    assert.equal(r.start, 11);
    assert.equal(r.years[0]!.year, 2000);
  });

  it('artık yıl 29.02 doğum tarihi kabul edilir', () => {
    const r = transformationYears(parseDate('1996-02-29'));
    assert.equal(r.birthSum, 2 + 9 + 0 + 2 + 1 + 9 + 9 + 6);
    assert.ok(r.years.length > 5);
  });

  it('3.000 rastgele tarih: bağımsız referansla birebir; sıralı, aralık içinde, yaş doğru', () => {
    let seed = 99;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 3000; i++) {
      const year = 1900 + Math.floor(rnd() * 200), month = 1 + Math.floor(rnd() * 12);
      const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const day = 1 + Math.floor(rnd() * dim);
      const r = transformationYears({ year, month, day });
      assert.deepEqual(r.years.map((t) => [t.year, t.number]), ref(day, month, year), `${day}.${month}.${year}`);
      for (let k = 0; k < r.years.length; k++) {
        const t = r.years[k]!;
        assert.equal(t.age, t.year - year);
        assert.ok(t.year <= year + TRANSFORMATION_SPAN);
        if (k > 0) assert.equal(t.year - r.years[k - 1]!.year, r.years[k - 1]!.step);
      }
    }
  });

  it('önceki, mevcut ve sonraki dönüşüm yılı; mevcut yıl dönüşüm yılı olabilir ya da olmayabilir', () => {
    const r = transformationYears(parseDate('1976-12-02'));
    const a = transformationContext(r, 2026);
    assert.equal(a.current, null);
    assert.equal(a.previous!.year, 2022);
    assert.equal(a.next!.year, 2028);
    assert.equal(a.yearsUntilNext, 2);
    const b = transformationContext(r, 2022);
    assert.equal(b.current!.year, 2022);
    assert.equal(b.previous!.year, 2019);
    assert.equal(b.next!.year, 2028);
    // Doğumdan önceki bir yıl: önceki yok
    assert.equal(transformationContext(r, 1980).previous, null);
  });

  it('tekrarlanan sayılar: 02.12.1976 için 3 ve 6 dönüşümlü olarak öne çıkar', () => {
    const rep = transformationRepeats(transformationYears(parseDate('1976-12-02')));
    const top = rep.numbers.slice(0, 2).map((x) => x.number).sort();
    assert.deepEqual(top, [3, 6]);
    assert.ok(rep.transitions.some((t) => t.pair === '6-3') && rep.transitions.some((t) => t.pair === '3-6'));
  });
});
