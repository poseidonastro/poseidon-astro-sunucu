import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../../ephemeris/swiss.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { natalSolarAspects, solarReturn } from '../../astrology/returns.ts';
import { solarReturnDetails } from '../../astrology/solar-return-details.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { BANNED } from '../content/tarot.ts';
import { interpretSolarReturnYear } from './solar-return-reading.ts';

/** Solar Return yorum motoru (Aşama 6): öncelik, tekrar yok, kayıt alanları, temalar, dil (kişisel veri yok). */
describe('Solar Return yorum motoru', () => {
  before(() => initEphemeris());
  const lib = loadAstroLibrary();
  const loc = { latitude: 41.01384, longitude: 28.94966 };
  const read = (birthDate: string, birthTime: string, year: number) => {
    const n = computeNatal({ birthDate, birthTime, timeZone: 'Europe/Istanbul', ...loc });
    assert.ok(n.ok);
    const sr = solarReturn(n.chart, year, loc);
    const d = solarReturnDetails(n.chart, sr.chart, sr.returnAt, null, 'modern');
    return { n: n.chart, sr, d, r: interpretSolarReturnYear(lib, year, n.chart, sr.chart, d, natalSolarAspects(n.chart, sr.chart))! };
  };

  it('öncelik sırası §7: ASC, yönetici, Güneş, Ay, MC ilk beşte; her kayıtta gösterge, bağlam, kapsam, yöntem', () => {
    const { r } = read('1990-05-17', '14:35', 2026);
    assert.deepEqual(r.gostergeler.slice(0, 5).map((x) => x.id), ['asc', 'asc-yonetici', 'gunes', 'ay', 'mc']);
    for (const x of r.gostergeler) {
      assert.ok(x.gosterge && x.baglam && x.kapsam === 'yillik' && x.yontem === 'Solar Return 2026', x.id);
      assert.ok(x.metin.length > 40, x.id);
    }
    // Belirgin üçlü veriye göre: ASC dışarıda, üç farklı gösterge, hepsi listede
    assert.equal(r.belirgin.length, 3);
    assert.ok(!r.belirgin.includes('asc'));
    for (const id of r.belirgin) assert.ok(r.gostergeler.some((x) => x.id === id));
  });

  it('tekrar yok: kimlikler ve metinler benzersiz; Güneş–Güneş tanım gereği gösterge değil', () => {
    for (const [d, t, y] of [['1990-05-17', '14:35', 2026], ['2014-01-01', '03:40', 2027], ['1975-02-11', '09:10', 2030]] as const) {
      const { r } = read(d, t, y);
      const ids = r.gostergeler.map((x) => x.id);
      assert.equal(new Set(ids).size, ids.length, `${d} kimlik`);
      const texts = r.gostergeler.map((x) => x.metin);
      assert.equal(new Set(texts).size, texts.length, `${d} metin`);
      assert.ok(!ids.some((x) => x.startsWith('capraz-sun-sun')), 'Güneş–Güneş yok');
      assert.ok(!ids.includes('natal-ev-sun'), 'Solar Güneş natal evi tanım gereği');
    }
  });

  it('temalar göstergelerden ağırlıklı; ana tema ilk üç alanı sayar; farklı kişi/yıl farklı ana tema; dil kuralları', () => {
    const a = read('1990-05-17', '14:35', 2026).r, b = read('2014-01-01', '03:40', 2027).r;
    assert.ok(a.temalar.length >= 3);
    for (let i = 1; i < a.temalar.length; i++) assert.ok(a.temalar[i - 1]!.puan >= a.temalar[i]!.puan);
    assert.match(a.anaTema, new RegExp(`${a.temalar[0]!.ev}\\. ev`));
    assert.notEqual(a.anaTema, b.anaTema);
    const texts = [...a.gostergeler, ...b.gostergeler].map((x) => x.metin).concat([a.anaTema, b.anaTema, a.kapanis]);
    for (const t of texts) for (const ban of BANNED) assert.ok(!ban.re.test(t), `${ban.why}: ${t}`);
    for (const t of texts) assert.ok(!/(^|\s)(hastal|ameliyat|tedavi|ölüm|kazanç garantisi)/iu.test(t), t);
  });

  it('yaşam alanları (Aşama 7): yedi alan sırayla; alanlar arası cümle tekrarı yok; ortak ev yöneticisi tek yerde; sağlık ve finans uyarısı', () => {
    for (const [dt, tm, y] of [['1990-05-17', '14:35', 2026], ['2014-01-01', '03:40', 2027], ['1975-02-11', '09:10', 2030]] as const) {
      const { r } = read(dt, tm, y);
      assert.deepEqual(r.alanlar.map((a) => a.ad), ['Aşk ve İlişkiler', 'Kariyer ve Hedefler', 'Para ve Kaynaklar', 'Aile ve Ev Yaşamı', 'Yaratıcılık ve Çocuklar', 'Eğitim ve Kişisel Gelişim', 'Günlük Yaşam ve Esenlik']);
      // Bütün alan bölümleri ve göstergeler (denetçi bulgusu: muafiyet yok). Cümle sonu: harf ya da kapanış parantezinden sonra nokta
      // (ör. "10. ev" sıra sayısı bölünmez).
      const all = [...r.alanlar.flatMap((a) => a.bolumler.map((b) => b.metin)), ...r.gostergeler.map((x) => x.metin)];
      const sentences = all.flatMap((t) => t.split(/(?<=[a-zçğıöşü)][.])\s+/iu)).filter((x) => x.length > 25);
      const counts = new Map<string, number>();
      for (const x of sentences) counts.set(x, (counts.get(x) ?? 0) + 1);
      const dup = [...counts.entries()].filter(([, n]) => n > 1);
      assert.deepEqual(dup, [], `${dt}: tekrar eden cümle`);
      const yar = r.alanlar.find((a) => a.id === 'yaraticilik')!;
      assert.match(yar.bolumler.map((b) => b.metin).join(' '), /"Aşk ve İlişkiler" bölümünde ele alındı/);
      assert.match(r.alanlar.find((a) => a.id === 'esenlik')!.bolumler[0]!.metin, /sağlık durumu hakkında tahmin yapmaz/);
      assert.match(r.alanlar.find((a) => a.id === 'para')!.bolumler[0]!.metin, /finansal sonuç tahmini yapmaz/);
      for (const a of r.alanlar) assert.ok(['yuksek', 'orta', 'dusuk'].includes(a.yogunluk));
      for (const t of r.alanlar.flatMap((a) => a.bolumler.map((b) => b.metin))) for (const ban of BANNED) assert.ok(!ban.re.test(t), `${ban.why}: ${t}`);
    }
  });

  it('konum yoksa yorum kurulmaz (null); natal ilişkiler natal evlerden', () => {
    const n = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...loc });
    assert.ok(n.ok);
    const sr = solarReturn(n.chart, 2026, null);
    assert.equal(interpretSolarReturnYear(lib, 2026, n.chart, sr.chart, solarReturnDetails(n.chart, sr.chart, sr.returnAt, null, 'modern'), []), null);
    const { r, d } = read('1990-05-17', '14:35', 2026);
    const ay = r.gostergeler.find((x) => x.id === 'ay')!;
    assert.match(ay.natalIliski!, new RegExp(`${d.natalEvler!.find((x) => x.key === 'moon')!.natalEv}\\. evinde`));
  });
});
