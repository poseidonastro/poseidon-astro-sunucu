import assert from 'node:assert/strict';
import { test } from 'node:test';

import Fastify from 'fastify';

import { L, locale, localeKey, localized, parseLocale, registerLocale, runWithLocale, shapeDiff } from './locale.ts';

test('başlık yoksa veya tanınmıyorsa Türkçe', () => {
  assert.equal(locale(), 'tr');
  for (const v of [undefined, '', 'de', 'en-US;q=1', ['en'], 5]) assert.equal(parseLocale(v), 'tr');
  assert.equal(parseLocale(' EN '), 'en');
});

test('L ve localized erişim anındaki dili kullanır', () => {
  const N = localized({ sun: 'Güneş', moon: 'Ay' }, { sun: 'Sun', moon: 'Moon' });
  const A = localized(['a', 'b'], ['x', 'y', 'z']);
  assert.equal(N.sun, 'Güneş');
  assert.equal(runWithLocale('en', () => `${N.sun} ${L('ve', 'and')} ${N.moon}`), 'Sun and Moon');
  assert.deepEqual(runWithLocale('en', () => Object.entries(N)), [['sun', 'Sun'], ['moon', 'Moon']]);
  assert.deepEqual(runWithLocale('en', () => ({ ...N })), { sun: 'Sun', moon: 'Moon' });
  assert.deepEqual([...A], ['a', 'b']);
  assert.deepEqual(runWithLocale('en', () => [A.length, A.map((s) => s + s), Array.isArray(A), JSON.stringify(A)]), [3, ['xx', 'yy', 'zz'], true, '["x","y","z"]']);
  // Dondurulmuş tablolar da okunabilmeli (Proxy kuralı ihlali regresyonu)
  const F = localized(Object.freeze(['a']) as string[], Object.freeze(['x', 'y']) as string[]);
  assert.deepEqual(runWithLocale('en', () => [Object.keys(F), F.length, F.concat(['z'])]), [['0', '1'], 2, ['x', 'y', 'z']]);
  assert.throws(() => Object.freeze(N));
  assert.throws(() => { (N as { sun: string }).sun = 'x'; });
  assert.equal(runWithLocale('en', () => localeKey('k')), 'en|k');
});

test('shapeDiff eksik anahtar, dizi ve değişken farkını bulur', () => {
  assert.deepEqual(shapeDiff({ a: ['{x} var'], n: 1 }, { a: ['has {x}'], n: 1 }), []);
  const d = shapeDiff({ a: '{x}', b: ['1'], c: 'dolu', d: 1 }, { a: '{y}', b: [], c: ' ', e: 1 });
  assert.equal(d.length, 5, d.join('\n'));
});

test('eş zamanlı isteklerin dilleri karışmaz', async () => {
  const app = Fastify();
  registerLocale(app);
  app.get('/x', async () => { const before = locale(); await new Promise((r) => setTimeout(r, Math.random() * 15)); return { before, after: locale() }; });
  const out = await Promise.all(Array.from({ length: 60 }, (_, i) => app.inject({ url: '/x', ...(i % 2 ? { headers: { 'x-poseidon-lang': 'en' } } : {}) })));
  out.forEach((r, i) => { const l = i % 2 ? 'en' : 'tr'; assert.deepEqual(r.json(), { before: l, after: l }); });
  await app.close();
});
