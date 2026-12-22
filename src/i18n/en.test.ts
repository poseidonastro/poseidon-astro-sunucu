import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fillEn, listEn, ordinal, withThe } from './en.ts';

test('sıra sayıları ve listeler', () => {
  assert.deepEqual([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
  assert.deepEqual([listEn([]), listEn(['a']), listEn(['a', 'b']), listEn(['a', 'b', 'c'])], ['', 'a', 'a and b', 'a, b, and c']);
});

test('the: Güneş, Ay ve noktalar cümlede alır; bileşik ad ve iyelikten sonra almaz', () => {
  const f = (t: string, v: Record<string, string>) => fillEn(t, (k) => { const x = v[k]; if (x === undefined) throw new Error(k); return x; });
  assert.equal(withThe('Sun, Mars and Moon'), 'the Sun, Mars and the Moon');
  assert.equal(f('{a} is in Leo. {b} is not.', { a: 'Sun', b: 'Mars' }), 'The Sun is in Leo. Mars is not.');
  assert.equal(f('The {a}–{b} square and your {a}.', { a: 'Sun', b: 'Moon' }), 'The Sun–Moon square and your Sun.');
  assert.equal(f('Through {a:in} and {b:in} themes', { a: 'Moon', b: 'Mars' }), 'Through the Moon’s and Mars’s themes');
  assert.equal(f('natal {a}, {c}', { a: 'Moon', c: 'North Node' }), 'Natal Moon, the North Node');
  assert.equal(withThe('Sunday, Moon phase'), 'Sunday, Moon phase');
  assert.throws(() => f('{yok}', {}));
});

test('ev numarası "house" önünde sıra sayısı olur; başka yerde sayı kalır', () => {
  const f = (t: string, ev: string) => fillEn(t, () => ev);
  assert.deepEqual(['1', '2', '3', '11'].map((n) => f('In the {ev} house', n)), ['In the 1st house', 'In the 2nd house', 'In the 3rd house', 'In the 11th house']);
  assert.equal(f('Aspects: {n}, houses', '3'), 'Aspects: 3, houses');
});
