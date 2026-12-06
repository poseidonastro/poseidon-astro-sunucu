import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RELATION_TYPES } from './content.ts';
import { psychicNumber, destinyNumber } from './vedic.ts';
import { loadVedicLibrary, RELATION_VERDICT } from './vedic-content.ts';
import { forAge, VEDIC_ADULT_ONLY, VEDIC_RELATION_INTRO, vedicReading, vedicRelation } from './vedic-reading.ts';

/** Denetim 06.12.2026 (numeroloji bulgu 1–3): Vedik metinlerin kişiye bağlanması, yaşa göre süzme, hükümsüz ilişki. Kurgusal tarihler. */
const V = loadVedicLibrary();
const TODAY = { day: 6, month: 12, year: 2026 };
const texts = (r: ReturnType<typeof vedicReading>) => [r.dogumGunu.gezegenMetni, r.dogumGunu.metin, r.dogumGunu.bilesikMetin, r.dogumGunu.gelisim,
  ...Object.values(r.dogumGunu.takvim), r.kader.gezegenMetni, r.kader.metin, r.yil.metin].filter((x): x is string => x !== null);

describe('Vedik metinler kişiye bağlanır (denetim 06.12.2026)', () => {
  it('her gün için: koşul kipi yok, yalnız kişinin gününe ait not gösterilir, {dg} doldurulur', () => {
    const allNotes = Object.values(V.sayilar).flatMap((s) => Object.entries(s.gunNotlari ?? {}));
    for (let day = 1; day <= 31; day++) {
      const birth = { day, month: 1, year: 1990 };
      const r = vedicReading(V, birth, TODAY, 36);
      for (const t of texts(r)) assert.doesNotMatch(t, /doğduysanız|sayınız \d+ ise|isim sayı|isminizdeki|uyumluysa|uyumsuzsa|\{dg\}/iu, `gün ${day}: ${t}`);
      for (const [d, note] of allNotes) {
        if (Number(d) === day) assert.ok(r.dogumGunu.metin.includes(note), `gün ${day}: kendi notu eksik`);
        else assert.ok(!r.dogumGunu.metin.includes(note), `gün ${day}: başka günün notu (${d}) gösterildi`);
      }
      // Grupta başka günleri sözlük gibi sayan cümle kalmadı ("Ayın 29'unda doğanlar …")
      assert.doesNotMatch(r.dogumGunu.metin, /doğanlar/u, `gün ${day}`);
    }
  });

  it('kader metni: yalnız geçerli dal eklenir (kader 5 · doğum günü 2 / 6; kader 4 · Cumartesi ve doğum günü 4/8)', () => {
    // 02.01.2000: doğum günü 2, kader 2+1+2 = 5 → yalnız "daha dolaylı" dalı
    const a = vedicReading(V, { day: 2, month: 1, year: 2000 }, TODAY, 26);
    assert.deepEqual([a.dogumGunu.sayi, a.kader.sayi], [2, 5]);
    assert.match(a.kader.metin, /doğum günü sayınız 2 olduğunda daha dolaylı/);
    assert.doesNotMatch(a.kader.metin, /destekleyici bir zemin olarak görülür|6'nın yavaşlığı/);
    // 06.01.2005: doğum günü 6, kader 6+1+2+5 = 14 → 5: genel destek dalı ve 6'ya özgü dal
    const b = vedicReading(V, { day: 6, month: 1, year: 2005 }, TODAY, 21);
    assert.deepEqual([b.dogumGunu.sayi, b.kader.sayi], [6, 5]);
    assert.match(b.kader.metin, /Doğum günü sayınız 6 ile birlikte bu kader sayısı destekleyici/);
    assert.match(b.kader.metin, /6'nın yavaşlığı ile 5'in hızının/);
    assert.doesNotMatch(b.kader.metin, /daha dolaylı/);
    // Kader 4: Cumartesi doğumu ve doğum günü 4 ya da 8 olduğunda koşullu cümle; aynı kader, Cumartesi olmayan gün → yok
    const find = (sat: boolean) => {
      for (let y = 1950; y < 2010; y++) for (let m = 1; m <= 12; m++) for (const d of [4, 8, 13, 17, 22, 26]) {
        const birth = { day: d, month: m, year: y };
        if (destinyNumber(birth).sayi !== 4) continue;
        if ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 6) === sat) return birth;
      }
      throw new Error('örnek tarih bulunamadı');
    };
    const sat = vedicReading(V, find(true), TODAY, 40);
    assert.match(sat.kader.metin, new RegExp(`Cumartesi günü doğmuş olmanız ve doğum günü sayınızın ${sat.dogumGunu.sayi} olması`));
    assert.doesNotMatch(vedicReading(V, find(false), TODAY, 40).kader.metin, /Cumartesi günü doğmuş/);
  });

  it('18 yaş altı: iş, kâr, evlilik, hayat arkadaşı, kariyer ve yetişkin yaş dilimi cümleleri gösterilmez; yetişkinde metin değişmez', () => {
    // 17.01.2016 (10 yaş, denetim P10): doğum günü 8 (bileşik 17), kader 9, 2026 yıl sayısı 7
    const birth = { day: 17, month: 1, year: 2016 };
    const kid = vedicReading(V, birth, TODAY, 10);
    const adult = vedicReading(V, birth, TODAY, 40);
    assert.deepEqual([kid.dogumGunu.sayi, kid.kader.sayi, kid.yil.sayi], [8, 9, 7]);
    for (const t of texts(kid)) {
      assert.doesNotMatch(t, VEDIC_ADULT_ONLY, t);
      assert.ok(t.split(/\s+/).length >= 15, `süzme sonrası metin boş kalmaz: ${t}`);
    }
    assert.match(adult.yil.metin, /iş hayatında daha fazla emek/);
    assert.doesNotMatch(kid.yil.metin, /iş hayatında/);
    assert.match(adult.dogumGunu.gelisim, /hayat arkadaşınıza, iş ortağınıza/);
    assert.doesNotMatch(kid.dogumGunu.gelisim, /hayat arkadaşınıza/);
    // Bütün sayılar: çocuk metninde yetişkin cümlesi kalmaz
    for (let day = 1; day <= 31; day++) for (const t of texts(vedicReading(V, { day, month: 3, year: 2017 }, TODAY, 9))) assert.doesNotMatch(t, VEDIC_ADULT_ONLY, t);
    assert.equal(forAge('İş hayatında kâr. Merak ve oyun.', 10), 'Merak ve oyun.');
    assert.equal(forAge('İş hayatında kâr. Merak ve oyun.', 18), 'İş hayatında kâr. Merak ve oyun.');
  });

  it('ilişki: 81 çiftin her ilişki türünde hüküm yok; tür giriş cümlesinde; uyum ölçülmez notu', () => {
    for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) for (const id of RELATION_TYPES) {
      const r = vedicRelation(V, a, b, { id, ad: id }, 40);
      assert.equal(r.giris, VEDIC_RELATION_INTRO[id]);
      assert.equal(r.metinler.length, a === b ? 1 : 2);
      for (const t of r.metinler) {
        for (const [re, why] of RELATION_VERDICT) assert.ok(!re.test(t), `${a}-${b} ${id} ${why}: "${t.match(re)?.[0]}"`);
        assert.doesNotMatch(t, /uygun bir eşleşme|önerilir|uyumsuz|keyifli ama hafif|düzeyinde tutmanız/iu);
      }
    }
    // Denetimdeki çift: P5 (14.08.1972 → 5) ile P6 (16.10.1961 → 7), aile
    const p5 = psychicNumber({ day: 14, month: 8, year: 1972 }).sayi, p6 = psychicNumber({ day: 16, month: 10, year: 1961 }).sayi;
    const fam = vedicRelation(V, p5, p6, { id: 'aile', ad: 'Aile ilişkileri' }, 54);
    assert.match(fam.giris, /^Aile ilişkilerinde/);
    assert.doesNotMatch(fam.metinler.join(' '), /evlilik|arkadaşlık|iş ortaklığı/iu);
  });
});
