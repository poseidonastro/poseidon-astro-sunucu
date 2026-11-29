import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { personalityCard, soulCard } from './soul-card.ts';

/** Ruh kartı ve kişilik kartı (kaynak kitap s. 43–44; Tarot bilgi tabanı talimatı §13, §19). */
describe('Ruh kartı', () => {
  it('kaynaktaki örnekle aynı yapı (kurgusal tarih 28.07.1979): 43 → 7 (Savaş Arabası)', () => {
    const r = soulCard(28, 7, 1979);
    assert.equal(r.toplam, 43);
    assert.deepEqual(r.zincir, [43, 7]);
    assert.equal(r.kart, 7);
  });
  it('her zaman 2–10 arasında; hiçbir zaman 1 (Büyücü) değil — 1900–2099 bütün tarihler', () => {
    const seen = new Set<number>();
    for (let y = 1900; y <= 2099; y++) for (let m = 1; m <= 12; m++) {
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let d = 1; d <= dim; d++) {
        const k = soulCard(d, m, y).kart;
        assert.ok(k >= 2 && k <= 10, `${d}.${m}.${y} → ${k}`);
        seen.add(k);
      }
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it('10 sadeleştirilmez: toplam 10 → 10, toplam 19 → 10; 47 → 11 → 2', () => {
    assert.deepEqual(soulCard(1, 1, 2006).zincir, [10]); // 0+1+0+1+2+0+0+6 = 10
    assert.deepEqual(soulCard(4, 5, 1900).zincir, [19, 10]); // 0+4+0+5+1+9+0+0 = 19
    assert.deepEqual(soulCard(19, 9, 1999).zincir, [47, 11, 2]);
  });
  it('geçersiz tarih reddedilir', () => {
    assert.throws(() => soulCard(32, 1, 1990));
    assert.throws(() => soulCard(1, 13, 1990));
  });
});

describe('Kişilik kartı', () => {
  it('kaynak örnekleri: 18 → 18 + 9; 21 → 21 + 3; 28 → 10 + 1 + 0', () => {
    assert.deepEqual([personalityCard(18).kart, personalityCard(18).altKartlar], [18, [9]]);
    assert.deepEqual([personalityCard(21).kart, personalityCard(21).altKartlar], [21, [3]]);
    assert.deepEqual([personalityCard(28).kart, personalityCard(28).altKartlar, personalityCard(28).zincir], [10, [1, 0], [28, 10]]);
  });
  it('1–9 tek kart; 22–31 sadeleşir; bütün sonuçlar 0–21 arasında', () => {
    for (let d = 1; d <= 9; d++) assert.deepEqual([personalityCard(d).kart, personalityCard(d).altKartlar], [d, []]);
    assert.equal(personalityCard(22).kart, 4);
    assert.equal(personalityCard(29).kart, 11);
    assert.deepEqual(personalityCard(29).altKartlar, [2]);
    assert.equal(personalityCard(31).kart, 4);
    for (let d = 1; d <= 31; d++) {
      const r = personalityCard(d);
      assert.ok(r.kart >= 0 && r.kart <= 21);
      for (const a of r.altKartlar) assert.ok(a >= 0 && a <= 21 && a !== r.kart);
    }
  });
});
