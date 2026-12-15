import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { SADE_CONTENT } from '../sade/sade.ts';
import { periodReading } from './period-reading.ts';
import { oneCikanYil, yearReading, yearSky } from './year-reading.ts';

/** Kişiye özel takvim yılı yorumu (K-RA-7). Kurgusal doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const chart = (birthDate: string, birthTime: string | null) => { const r = computeNatal({ birthDate, birthTime, ...IST }); assert.ok(r.ok); return r.chart; };

describe('Yıl yorumu', () => {
  before(() => initEphemeris());

  it('öne çıkan yıl: kasım ve aralıkta gelecek yıl', () => {
    assert.deepEqual(['2026-10-31', '2026-11-01', '2026-12-31', '2027-01-01'].map(oneCikanYil), [2026, 2027, 2027, 2027]);
  });

  it('2027 gökyüzü tarihleri Türkiye gününe göre (bilinen tutulma ve Merkür tarihleri)', () => {
    const x = yearSky(2027, 'Europe/Istanbul');
    assert.deepEqual(x.filter((e) => e.tur === 'gunes-tutulmasi').map((e) => e.tarih), ['2027-02-06', '2027-08-02']);
    assert.deepEqual(x.filter((e) => e.tur === 'ay-tutulmasi').map((e) => e.tarih), ['2027-02-21', '2027-07-18', '2027-08-17']);
    assert.deepEqual(x.filter((e) => e.tur === 'merkur-geri').map((e) => e.tarih.slice(0, 7)), ['2027-02', '2027-06', '2027-10']);
    for (const e of x) if (e.bitis) assert.ok(e.bitis > e.tarih);
  });

  it('on iki ay; cümleler tam ve yinelenmez; özet aylarla, aylar ay ekranıyla, alanlar aylarla uyumlu', () => {
    const lib = loadAstroLibrary();
    const nit = (t: string) => (/kolay|rahat/u.test(t) ? 'uyumlu' : /sabır|emek gerek|acele etme/u.test(t) ? 'zorlayici' : 'kavusum');
    const bas = (m: string) => m.split(';')[0]!.toLocaleLowerCase('tr');
    const bul = (m: string) => Object.values(SADE_CONTENT.nokta).find((x) => bas(m).includes(x.konu))?.konu;
    for (const c of [chart('1990-05-17', '14:35'), chart('2001-08-29', '03:10'), chart('1988-09-02', null), chart('1975-02-11', '22:00')]) for (const yil of [2026, 2027, 2028]) {
      const r = yearReading(lib, c, yil, 'Europe/Istanbul');
      assert.deepEqual(r.aylar.map((a) => a.ay), Array.from({ length: 12 }, (_, i) => `${yil}-${String(i + 1).padStart(2, '0')}`));
      const cumle = [...r.sade.sonuc.split(/(?<=\.)\s+/u), r.sade.ornek, ...Object.values(r.alanlar).map((a) => a.metin), ...r.aylar.map((a) => a.metin)].filter((t) => !/olağan düzeninizi/u.test(t));
      assert.equal(new Set(cumle.map((t) => t.split('; ').at(-1))).size, cumle.length, `${yil}: yinelenen cümle\n${cumle.join('\n')}`);
      for (const t of cumle) { assert.match(t, /^\p{Lu}.*\.$/u); assert.doesNotMatch(t, /[0-9{}]/u, t); assert.ok(t.split(/\s+/).length <= 32, t); }
      for (const s of r.sade.sonuc.split(/(?<=\.)\s+/u)) {
        const k = bul(s);
        if (k) assert.ok(r.aylar.some((a) => bas(a.metin).includes(k) && nit(bas(a.metin).replace(k, '')) === nit(bas(s).replace(k, ''))), `${yil} özet: ${s}`);
      }
      assert.ok(new Set(r.aylar.map((a) => bul(a.metin))).size >= 6, `${yil}: konu çeşidi az`);
      if (yil === 2027) for (const a of r.aylar) { const k = bul(a.metin); if (k) assert.ok(periodReading(lib, c, 'ay', `${a.ay}-01`, 'Europe/Istanbul').haftalar!.some((h) => h.metin.toLocaleLowerCase('tr').includes(k)), `${a.ay}: ${a.metin}`); }
      for (const a of Object.values(r.alanlar)) for (const m of a.aylar) assert.equal(m.slice(0, 4), String(yil));
      if (!c.timeKnown) for (const a of r.ayrinti) assert.doesNotMatch(a.baslik, /natal Ay |Yükselen|Tepe/u);
    }
  });
});
