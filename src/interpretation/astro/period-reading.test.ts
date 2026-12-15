import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { BANNED } from '../content/tarot.ts';
import { SADE_CONTENT } from '../sade/sade.ts';
import { ikiYari, onerisiz, PERIOD_CONTENT, periodRange, periodReading, type Hit } from './period-reading.ts';

/** Kişiye özel haftalık ve aylık yorum. Kurgusal doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const chart = (birthDate: string, birthTime: string | null) => { const r = computeNatal({ birthDate, birthTime, ...IST }); assert.ok(r.ok); return r.chart; };
const TEKNIK = /(?<!\p{L})(transit|natal|orb|retro|kavuşum|karşıt|kare|üçgen|altmışlık|sekstil|yükselen|açı|derece|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton|Güneş|MC|ASC)(?!\p{L})/iu;
const SEN = /(?<!\p{L})(sen|sana|seni|senin|kendine|kendini)(?!\p{L})/iu;
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);

describe('Dönem yorumu', () => {
  before(() => initEphemeris());

  it('içerik: teknik terim, rakam, kesinlik/korku dili, "sen" ve "uygun gün" yok; günlük cümlelerle ortak öneri yok', () => {
    const { aciklama: _a, ...rest } = PERIOD_CONTENT;
    const all = strings(rest);
    for (const t of all) {
      assert.doesNotMatch(t, TEKNIK, t);
      assert.doesNotMatch(t, /[0-9]|uygun/iu, t);
      assert.doesNotMatch(t, SEN, t);
      for (const b of BANNED) assert.doesNotMatch(t, b.re, `${b.why}: ${t}`);
    }
    assert.equal(new Set(all).size, all.length, 'havuzda yinelenen cümle');
    const gunluk = new Set([...strings(SADE_CONTENT.etken), ...strings(SADE_CONTENT.menuEtken), ...strings(SADE_CONTENT.nokta)]);
    for (const t of [...strings(PERIOD_CONTENT.oneri), ...strings(PERIOD_CONTENT.menu), ...strings(PERIOD_CONTENT.ornek), ...strings(PERIOD_CONTENT.ornekYil), ...strings(PERIOD_CONTENT.yilAlan)]) assert.ok(!gunluk.has(t), t);
  });

  it('aralık: hafta pazartesi–pazar, ay ilk–son gün; yıl geçişi ve artık yıl', () => {
    assert.deepEqual(periodRange('hafta', '2026-12-31'), { start: '2026-12-28', end: '2027-01-03' });
    assert.deepEqual(periodRange('ay', '2028-02-10'), { start: '2028-02-01', end: '2028-02-29' });
  });

  it('iki yarı aynı konudaysa: aynı nitelikte tek cümle, ters nitelikte "bu kez"; önerisi tükenen satır tam cümle', () => {
    const h = (natal: string, type: string): Hit => ({ transiting: 'mars', natal, type, tarih: '2027-01-05' });
    const yaz = (zaman: string, x: Hit) => `${zaman} ${x.natal}`;
    assert.deepEqual(ikiYari('Hafta', [h('sun', 'trine'), h('sun', 'sextile')], yaz), ['Hafta boyunca sun']);
    assert.deepEqual(ikiYari('Ay', [h('sun', 'trine'), h('sun', 'square')], yaz), ['Ayın ilk yarısında sun', 'Ayın ikinci yarısında bu kez sun']);
    assert.deepEqual(ikiYari('Yıl', [h('sun', 'trine'), h('moon', 'square')], yaz), ['Yılın ilk yarısında sun', 'Yılın ikinci yarısında moon']);
    assert.deepEqual(ikiYari('Hafta', [null, h('moon', 'square')], yaz), ['Haftanın ikinci yarısında moon']);
    for (const k of Object.values(PERIOD_CONTENT.hafta).flat()) assert.match(onerisiz(k, h('sun', 'square')), /^\p{Lu}[^;{}]+\.$/u);
  });

  it('bir yıl boyunca her hafta ve ay: günler aralıkta, cümleler tam, bir yanıtta aynı cümle iki kez yok', () => {
    const lib = loadAstroLibrary();
    for (const c of [chart('1990-05-17', '14:35'), chart('2001-08-29', '03:10'), chart('1988-09-02', null)]) {
      const runs = [...Array.from({ length: 52 }, (_, i) => ['hafta', Temporal.PlainDate.from('2026-12-14').add({ weeks: i }).toString()] as const), ...Array.from({ length: 12 }, (_, i) => ['ay', Temporal.PlainDate.from('2026-12-01').add({ months: i }).toString()] as const)];
      for (const [tur, date] of runs) {
        const r = periodReading(lib, c, tur, date, 'Europe/Istanbul'), yer = `${tur} ${date}`;
        const cumle = [r.sade.sonuc, r.sade.ornek, ...Object.values(r.alanlar ?? {}), ...(r.haftalar ?? []).map((h) => h.metin), ...r.gunler.map((g) => g.metin), ...(r.suren ? [r.suren] : [])];
        for (const t of cumle) {
          assert.match(t, /^\p{Lu}/u, t); assert.match(t, /\.$/u, t); assert.doesNotMatch(t, /[0-9{}]/u, t);
          for (const s of t.split(/(?<=\.)\s+/u)) assert.ok(s.split(/\s+/).length <= 32, s);
        }
        const oneri = cumle.filter((t) => !/olağan düzeninizi|^(Yeni Ay|Dolunay):/u.test(t)).flatMap((t) => t.split(/(?<=\.)\s+/u)).map((s) => s.split('; ').at(-1)!.toLocaleLowerCase('tr'));
        assert.equal(new Set(oneri).size, oneri.length, `${yer}: ${oneri.filter((x, i) => oneri.indexOf(x) !== i).join(' | ')}`);
        for (const g of [...r.gunler, ...r.ayrinti]) assert.ok(g.tarih >= r.baslangic && g.tarih <= r.bitis, yer);
        assert.deepEqual(r.gunler.map((g) => g.tarih), r.gunler.map((g) => g.tarih).sort());
        if (!c.timeKnown) for (const a of r.ayrinti) assert.doesNotMatch(a.baslik, /natal Ay |Yükselen|Tepe/u, a.baslik);
        if (tur === 'ay') {
          for (const h of r.haftalar!) assert.doesNotMatch(h.metin, /bir gün olabilir|Kendinizi anlatırken/u, yer);
          const konu = r.haftalar!.map((h) => Object.values(SADE_CONTENT.nokta).find((x) => h.metin.split(';')[0]!.toLocaleLowerCase('tr').includes(x.konu))?.konu).filter(Boolean);
          assert.ok(new Set(konu).size >= Math.min(konu.length, 3), `${yer}: haftaların konusu yineleniyor: ${konu.join(' | ')}`);
          assert.ok(r.haftalar![0]!.baslangic <= r.baslangic && r.haftalar!.at(-1)!.bitis >= r.bitis);
          // Ay özetindeki her konu haftalardan birinde, aynı nitelikte geçer (K-RA-6 madde 1)
          const nit = (t: string) => (/kolaylık|rahat/u.test(t) ? 'uyumlu' : /sabır|emek gerek|acele etme/u.test(t) ? 'zorlayici' : 'kavusum');
          for (const c of r.sade.sonuc.split(/(?<=\.)\s+/u)) {
            const ilk = c.split(';')[0]!.toLocaleLowerCase('tr'), n = Object.values(SADE_CONTENT.nokta).find((x) => ilk.includes(x.konu));
            if (n) assert.ok(r.haftalar!.some((h) => { const b = h.metin.split(';')[0]!.toLocaleLowerCase('tr'); return b.includes(n.konu) && nit(b) === nit(ilk); }) , `${yer}: ${c} | ${r.haftalar!.map((h) => h.metin).join(' | ')}`);
          }
          // Her haftanın konusu hafta ekranında da geçer (madde 2)
          for (const h of r.haftalar!) {
            const n = Object.values(SADE_CONTENT.nokta).find((x) => h.metin.split(';')[0]!.toLocaleLowerCase('tr').includes(x.konu));
            if (n) assert.ok(periodReading(lib, c, 'hafta', h.baslangic, 'Europe/Istanbul').sade.sonuc.toLocaleLowerCase('tr').includes(n.konu), `${yer} ${h.baslangic}: ${h.metin}`);
          }
          assert.ok(r.gunler.filter((g) => /^(Yeni Ay|Dolunay):/u.test(g.metin)).length >= 1, yer);
        }
      }
    }
  });
});
