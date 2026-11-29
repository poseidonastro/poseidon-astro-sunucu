import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  balance, birthdayNumber, digitMatrix, expression, hiddenPassion, karmicLessons, lifeCycles, lifePath, maturity, parseName,
  personality, personalDay, personalMonth, personalYear, soulUrge, universalDay, universalMonth, universalYear, type CivilDate,
} from './calc.ts';

/**
 * F1 (numeroloji profesyonel yorum talimatı §19, 28.11.2026): hesap motoru, ondan BAĞIMSIZ yazılmış basit bir referans
 * uygulamayla binlerce rastgele girdi üzerinde karşılaştırılır. Referans yalnız docs/numeroloji/metodoloji.md'deki kuralları
 * metin olarak uygular (motorun yardımcı fonksiyonlarını kullanmaz).
 */

// ---- Bağımsız referans ----
const MASTER = new Set([11, 22, 33]);
const sumDigits = (n: number) => String(n).split('').reduce((a, c) => a + Number(c), 0);
function red(n: number, keepMaster: boolean): number {
  let x = n;
  while (x > 9) {
    if (keepMaster && MASTER.has(x)) return x;
    x = sumDigits(x);
  }
  return x;
}
function redChain(n: number, keepMaster: boolean): number[] {
  const c = [n];
  while (c.at(-1)! > 9 && !(keepMaster && MASTER.has(c.at(-1)!))) c.push(sumDigits(c.at(-1)!));
  return c;
}
const KARMIC = new Set([13, 14, 16, 19]);
const TABLE: Record<string, number> = {};
'AJS BKT CLU DMV ENW FOX GPY HQZ IR'.split(' ').forEach((g, i) => { for (const ch of g) TABLE[ch] = i + 1; });
const TR: Record<string, string> = { ç: 'C', Ç: 'C', ğ: 'G', Ğ: 'G', ı: 'I', I: 'I', i: 'I', İ: 'I', ö: 'O', Ö: 'O', ş: 'S', Ş: 'S', ü: 'U', Ü: 'U', â: 'A', Â: 'A', î: 'I', Î: 'I', û: 'U', Û: 'U' };
const letterOf = (ch: string) => TR[ch] ?? ch.toUpperCase();
const words = (name: string) => name.trim().split(/\s+/).map((w) => [...w].filter((c) => /\p{L}/u.test(c)).map(letterOf)).filter((w) => w.length);
const VOW = new Set(['A', 'E', 'I', 'O', 'U']);
function nameNum(name: string, pick: (l: string) => boolean) {
  const total = words(name).map((w) => w.filter(pick).reduce((a, l) => a + TABLE[l]!, 0)).filter((t) => t > 0).reduce((a, b) => a + b, 0);
  const chain = redChain(total, true);
  return { value: chain.at(-1)!, karmic: chain.find((x) => KARMIC.has(x)) ?? null };
}
function refLifePath(d: CivilDate) {
  const s = red(d.day, true) + red(d.month, true) + red(d.year, true);
  const chain = redChain(s, true);
  return { value: chain.at(-1)!, karmic: chain.find((x) => KARMIC.has(x)) ?? null };
}
const refPY = (b: CivilDate, y: number) => red(red(b.day, false) + red(b.month, false) + red(y, false), false);

// Tekrarlanabilir rastgele (mulberry32)
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = rng(20261128);
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const dim = (y: number, m: number) => [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
const randDate = (): CivilDate => { const year = int(1900, 2099), month = int(1, 12); return { year, month, day: int(1, dim(year, month)) }; };
const SYL = ['ay', 'şe', 'gül', 'can', 'öz', 'ır', 'ma', 'ke', 'ü', 'nur', 'ça', 'ğı', 'de', 'ni', 'İl', 'yı', 'ber', 'kâ', 'xo', 'wa', 'qu', 'el', 'fı', 'ta'];
const randName = () => Array.from({ length: int(1, 4) }, () => Array.from({ length: int(1, 3) }, () => SYL[int(0, SYL.length - 1)]).join('')).join(' ');

describe('Numeroloji hesap motoru · bağımsız referansla karşılaştırma (F1)', () => {
  it('5.000 rastgele tarih: yaşam yolu, doğum günü, kişisel yıl/ay/gün, evrensel yıl/ay/gün, zirve ve zorluklar, matris', () => {
    for (let i = 0; i < 5000; i++) {
      const b = randDate();
      const lp = refLifePath(b);
      assert.equal(lifePath(b).value, lp.value, JSON.stringify(b));
      assert.equal(lifePath(b).karmic, lp.karmic, `karmik ${JSON.stringify(b)}`);
      assert.equal(birthdayNumber(b).value, red(b.day, true));
      assert.equal(birthdayNumber(b).karmic, KARMIC.has(b.day) ? b.day : null);
      const t = randDate();
      assert.equal(personalYear(b, t.year).value, refPY(b, t.year));
      assert.equal(personalMonth(b, t.year, t.month).value, red(refPY(b, t.year) + t.month, false));
      assert.equal(personalDay(b, t).value, red(red(refPY(b, t.year) + t.month, false) + t.day, false));
      assert.equal(universalYear(t.year).value, red(t.year, false));
      assert.equal(universalMonth(t.year, t.month).value, red(red(t.year, false) + t.month, false));
      assert.equal(universalDay(t).value, red(sumDigits(t.day) + sumDigits(t.month) + sumDigits(t.year), false));
      // Zirveler ve zorluklar
      const d = red(b.day, false), m = red(b.month, false), y = red(b.year, false);
      const p1 = red(m + d, true), p2 = red(d + y, true), p3 = red(p1 + p2, true), p4 = red(m + y, true);
      const c1 = Math.abs(m - d), c2 = Math.abs(d - y), c3 = Math.abs(c1 - c2), c4 = Math.abs(m - y);
      const lc = lifeCycles(b);
      assert.deepEqual(lc.periods.map((x) => x.pinnacle.value), [p1, p2, p3, p4], JSON.stringify(b));
      assert.deepEqual(lc.periods.map((x) => x.challenge.value), [c1, c2, c3, c4]);
      const end1 = 36 - red(lp.value, false);
      assert.deepEqual(lc.periods.map((x) => [x.fromAge, x.toAge]), [[0, end1], [end1 + 1, end1 + 9], [end1 + 10, end1 + 18], [end1 + 19, null]]);
      // Matris: rakam sıklıkları ve tam/boş çizgiler
      const s = `${String(b.day).padStart(2, '0')}${String(b.month).padStart(2, '0')}${b.year}`;
      const mx = digitMatrix(b);
      for (let n = 1; n <= 9; n++) assert.equal(mx.counts[n], [...s].filter((c) => Number(c) === n).length);
      const has = (n: number) => s.includes(String(n));
      const lines = ['123', '456', '789', '147', '258', '369', '159', '357'];
      assert.deepEqual(mx.lines.full, lines.filter((l) => [...l].every((c) => has(Number(c)))));
      assert.deepEqual(mx.lines.empty, lines.filter((l) => [...l].every((c) => !has(Number(c)))));
    }
  });

  it('3.000 rastgele Türkçe ad: ifade, ruh arzusu, kişilik, olgunluk, gizli tutku, karmik dersler, denge', () => {
    for (let i = 0; i < 3000; i++) {
      const name = randName();
      const p = parseName(name);
      const ex = nameNum(name, () => true);
      assert.equal(expression(p).value, ex.value, name);
      assert.equal(expression(p).karmic, ex.karmic, `karmik ${name}`);
      const hasV = words(name).some((w) => w.some((l) => VOW.has(l)));
      const hasC = words(name).some((w) => w.some((l) => !VOW.has(l)));
      if (hasV) assert.equal(soulUrge(p).value, nameNum(name, (l) => VOW.has(l)).value, name);
      if (hasC) assert.equal(personality(p).value, nameNum(name, (l) => !VOW.has(l)).value, name);
      const b = randDate();
      assert.equal(maturity(b, p).value, red(refLifePath(b).value + ex.value, true), name);
      const counts = Array.from({ length: 10 }, () => 0);
      for (const w of words(name)) for (const l of w) counts[TABLE[l]!]!++;
      const max = Math.max(...counts.slice(1));
      assert.deepEqual(hiddenPassion(p).numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => counts[n] === max), name);
      assert.deepEqual(karmicLessons(p), [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => counts[n] === 0), name);
      assert.equal(balance(p).value, red(words(name).reduce((a, w) => a + TABLE[w[0]!]!, 0), false), name);
    }
  });

  it('elle doğrulanmış örnekler (metodoloji belgesindeki örnekler)', () => {
    // 17.05.1990: gün 1+7=8, ay 5, yıl 1+9+9+0=19 → 10 → 1; 8+5+1 = 14 → 5 (karmik borç 14/5)
    const b = { year: 1990, month: 5, day: 17 };
    assert.equal(lifePath(b).value, 5);
    assert.equal(lifePath(b).karmic, 14);
    // 29.11.1985: gün 29 → 11 (usta, korunur), ay 11 (usta), yıl 1985 → 23 → 5; 11 + 11 + 5 = 27 → 9
    assert.equal(lifePath({ year: 1985, month: 11, day: 29 }).value, 9);
    // 22.04.1993: 22 + 4 + (22 → usta, korunur) = 48 → 12 → 3
    assert.equal(lifePath({ year: 1993, month: 4, day: 22 }).value, 3);
    // "Ayşe Gül": A1 Y7 S1 E5 = 14 (karmik 14) · G7 U3 L3 = 13 (karmik 13) · 14 + 13 = 27 → 9
    const n = parseName('Ayşe Gül');
    assert.equal(expression(n).value, 9);
    // Ruh arzusu (A, E, U): 1 + 5 + 3 = 9; kişilik (Y, S, G, L; Y sessiz): 7 + 1 + 7 + 3 = 18 → 9
    assert.equal(soulUrge(n).value, 9);
    assert.equal(personality(n).value, 9);
    // Denge: A(1) + G(7) = 8 · karmik dersler: isimde 2, 4, 6, 8, 9 yok · gizli tutku: 1, 3 ve 7 ikişer kez
    assert.equal(balance(n).value, 8);
    assert.deepEqual(karmicLessons(n), [2, 4, 6, 8, 9]);
    assert.deepEqual(hiddenPassion(n), { numbers: [1, 3, 7], count: 2 });
    // Olgunluk: yaşam yolu 5 + ifade 9 = 14 → 5
    assert.equal(maturity(b, n).value, 5);
    // Evrensel yıl 2026: 2+0+2+6 = 10 → 1; evrensel ay (Kasım): 1 + 11 = 12 → 3
    assert.equal(universalYear(2026).value, 1);
    assert.equal(universalMonth(2026, 11).value, 3);
    // Matris 17.05.1990 (1,7,0,5,1,9,9,0 → 1, 5, 7, 9 var): dolu çizgi yalnız 1-5-9; boş çizgi yok (her çizgide en az bir rakam var)
    const mx = digitMatrix(b);
    assert.deepEqual(mx.lines.full, ['159']);
    assert.deepEqual(mx.lines.empty, []);
  });
});
