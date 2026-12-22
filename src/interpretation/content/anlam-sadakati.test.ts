import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { anlamDenetimi } from './anlam-sadakati.ts';

/** Kart anlam sadakati (talimat kart-anlam-sadakati.md §2.3): tarot ve rune anlam metinlerinde bulgu olmamalı. */
describe('kart anlam sadakati', () => {
  const { metin, bulgular } = anlamDenetimi();
  const of = (t: string) => bulgular.filter((b) => b.tur === t).map((b) => `${b.kart} ${b.yer}${b.ayrinti ? ` (${b.ayrinti})` : ''}`);

  it('bütün anlam metinleri denetlenir', () => assert.equal(metin, 1365));
  it('her metin kartın anahtar kavramlarından birini taşır', () => assert.deepEqual(of('anahtar'), []));
  it('aynı alan ve yöndeki iki kartın metni birbirine benzemez (Jaccard < 0,5)', () => assert.deepEqual(of('benzerlik'), []));
  it('kitabın düz anahtar kavramı yalnız ters metinlerde geçmez', () => assert.deepEqual(of('yon'), []));
  it('her karta uyabilecek genel öğüt kalıbı kullanılmaz', () => assert.deepEqual(of('kalip'), []));
});

/** İngilizce sürüm: aynı denetim İngilizce kart metinlerinde (content/en). Metin sayısı Türkçeyle aynıdır; bulgular çeviri
 * sahiplerine raporlanır (sayılar tanı çıktısında). */
describe('kart anlam sadakati (İngilizce)', () => {
  const { metin, bulgular } = anlamDenetimi(0.5, 'en');
  it('bütün İngilizce anlam metinleri denetlenir (1365)', (t) => {
    assert.equal(metin, 1365);
    for (const tur of ['anahtar', 'benzerlik', 'yon', 'kalip'] as const) t.diagnostic(`${tur}: ${bulgular.filter((b) => b.tur === tur).length}`);
  });
});
