import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { currentVedicYear, destinyNumber, dr, psychicNumber, vedicYear } from './vedic.ts';

/** Vedik (Johari) hesapları — kurgusal tarihlerle; bağımsız elle hesap ve ikinci bir yöntem (9'ları atma) ile. */
describe('Vedik numeroloji hesapları (K99)', () => {
  it('indirgeme: usta sayı yok; 9 ve katları 9', () => {
    assert.deepEqual([1, 9, 10, 11, 18, 22, 28, 29, 37, 99].map(dr), [1, 9, 1, 2, 9, 4, 1, 2, 1, 9]);
    assert.throws(() => dr(0), RangeError);
  });

  it('psişik sayı: ayın günü; 10–31 bileşik', () => {
    assert.deepEqual(psychicNumber({ day: 7, month: 3, year: 1990 }), { sayi: 7, bilesik: null, gezegen: 'Ketu' });
    assert.deepEqual(psychicNumber({ day: 28, month: 3, year: 1990 }), { sayi: 1, bilesik: 28, gezegen: 'Güneş' });
    assert.deepEqual(psychicNumber({ day: 22, month: 3, year: 1990 }), { sayi: 4, bilesik: 22, gezegen: 'Rahu' });
    // Bütün günler: 1, 10, 19, 28 → 1 … 9, 18, 27 → 9
    for (let d = 1; d <= 31; d++) assert.equal(psychicNumber({ day: d, month: 1, year: 2000 }).sayi, ((d - 1) % 9) + 1);
  });

  it('kader sayısı: bütün rakamlar; 9 atma yöntemiyle aynı sonuç', () => {
    // 23.08.1995 (kurgusal): 2+3+0+8+1+9+9+5 = 37 → 1
    assert.deepEqual(destinyNumber({ day: 23, month: 8, year: 1995 }), { sayi: 1, bilesik: 37, gezegen: 'Güneş' });
    // 29.11.1974: 2+9+1+1+1+9+7+4 = 34 → 7
    assert.deepEqual(destinyNumber({ day: 29, month: 11, year: 1974 }), { sayi: 7, bilesik: 34, gezegen: 'Ketu' });
    // 9 atma (bağımsız yöntem): rakam toplamının 9'a göre kalanı
    for (const [d, m, y] of [[1, 1, 2000], [31, 12, 1999], [15, 6, 1987], [9, 9, 1909]] as const) {
      const all = `${d}${m}${y}`.split('').map(Number).reduce((a, b) => a + b, 0);
      assert.equal(destinyNumber({ day: d, month: m, year: y }).sayi, all % 9 === 0 ? 9 : all % 9);
    }
  });

  it('yıl sayısı: ay + gün + yılın son iki hanesi + doğum gününün gezegen sayısı', () => {
    // 23 Ağustos, 2027 yılı: 23.08.2027 Pazartesi (2) → 8 + 23 + 27 + 2 = 60 → 6
    const y = vedicYear({ day: 23, month: 8, year: 1995 }, 2027);
    assert.deepEqual([y.gun, y.gunSayisi, y.toplam, y.sayi, y.gezegen, y.baslangic, y.bitis], ['Pazartesi', 2, 60, 6, 'Venüs', '2027-08-23', '2028-08-23']);
    // 2030: 23.08.2030 Cuma (6) → 8 + 23 + 30 + 6 = 67 → 4
    assert.deepEqual([vedicYear({ day: 23, month: 8, year: 1995 }, 2030).toplam, vedicYear({ day: 23, month: 8, year: 1995 }, 2030).sayi], [67, 4]);
    // 29 Şubat doğum, artık olmayan yıl → 28 Şubat
    assert.equal(vedicYear({ day: 29, month: 2, year: 1992 }, 2027).baslangic, '2027-02-28');
  });

  it('bugünü içeren yıl: doğum gününden önceyse önceki yılın sayısı', () => {
    const b = { day: 23, month: 8, year: 1995 };
    assert.equal(currentVedicYear(b, { day: 22, month: 8, year: 2027 }).yil, 2026);
    assert.equal(currentVedicYear(b, { day: 23, month: 8, year: 2027 }).yil, 2027);
  });
});
