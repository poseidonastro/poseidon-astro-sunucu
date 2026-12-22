/**
 * Ücretsiz hesaplama sayfaları (21.12.2026, K-UYE-1): tarayıcıdaki hesap (mobile/public/hesap.js + hesap-veri.js)
 * uygulamanın doğum haritası motoruyla aynı burçları vermeli. Dosyalar scripts/hesap-sayfalari.ts ile üretilir.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';

import { computeNatal, type NatalChart, type NatalResult } from '../astrology/natal.ts';
import { SIGNS } from '../astrology/zodiac.ts';
import { resolveLocalTime } from '../domain/local-time.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';

const PUBLIC = new URL('../../../mobile/public/', import.meta.url);
const oku = (ad: string): string => readFileSync(new URL(ad, PUBLIC), 'utf8');
type Kok = {
  PA_VERI: { iller: ReadonlyArray<readonly [string, number, number]> };
  PA: {
    utcBul: (tarih: string, saat: string, dilim: string) => number | null;
    yukselen: (ms: number, enlem: number, boylam: number) => number;
    burc: (veri: unknown, cisim: string, ms: number) => number;
  };
};
const kok = {} as Kok;
Object.assign(kok, { window: kok, Intl, Date, Math });

const iki = (n: number): string => String(n).padStart(2, '0');
const TZ = 'Europe/Istanbul';

describe('ücretsiz hesaplama sayfaları', () => {
  before(() => {
    initEphemeris();
    runInNewContext(oku('hesap-veri.js'), kok);
    runInNewContext(oku('hesap.js'), kok);
  });

  it('1.500 rastgele doğumda bütün burçlar ve yükselen, harita motoruyla aynı', () => {
    let tohum = 20261221;
    const r = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    const cisimler = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
    let enBuyuk = 0;
    for (let i = 0; i < 1500; i += 1) {
      const birthDate = `${1930 + r(97)}-${iki(1 + r(12))}-${iki(1 + r(28))}`;
      const birthTime = `${iki(r(24))}:${iki(r(60))}`;
      const [ad, latitude, longitude] = kok.PA_VERI.iller[r(81)]!;
      const ms = kok.PA.utcBul(birthDate, birthTime, TZ);
      const sonuc: NatalResult = computeNatal({ birthDate, birthTime, timeZone: TZ, latitude, longitude });
      const etiket = `${birthDate} ${birthTime} ${ad}`;
      assert.ok(sonuc.ok, etiket);
      if (sonuc.chart.time.status === 'nonexistent') { assert.equal(ms, null, etiket); continue; }
      assert.equal(new Date(ms!).toISOString(), new Date(sonuc.chart.utc).toISOString(), etiket);
      for (const c of cisimler) {
        const b: NatalChart['bodies'][number] = sonuc.chart.bodies.find((x) => x.key === c)!;
        // Geçiş anları dakikaya yuvarlanır: sınırdaki son dakika dışında birebir aynı olmalı.
        const pay = Math.min(b.degreeInSign, 30 - b.degreeInSign);
        if (pay > Math.abs(b.speed) / 1440) assert.equal(SIGNS[kok.PA.burc(kok.PA_VERI, c, ms!)], b.sign, `${etiket} ${c}`);
      }
      const fark = Math.abs(((kok.PA.yukselen(ms!, latitude, longitude) - sonuc.chart.angles!.ascendant.longitude + 540) % 360) - 180);
      enBuyuk = Math.max(enBuyuk, fark);
    }
    assert.ok(enBuyuk < 0.03, `yükselen farkı ${enBuyuk}`);
  });

  it('ileri alınan saatte yaşanmayan an reddedilir, geri alınanda önceki seçilir', () => {
    for (const [tarih, saat] of [['2015-03-29', '03:30'], ['2015-11-08', '03:30'], ['2020-07-01', '12:00'], ['1985-07-01', '12:00']] as const) {
      const beklenen = resolveLocalTime(tarih, saat, TZ);
      const ms = kok.PA.utcBul(tarih, saat, TZ);
      assert.ok(beklenen.ok, tarih);
      assert.equal(ms, beklenen.status === 'nonexistent' ? null : beklenen.utc.getTime(), `${tarih} ${beklenen.status}`);
    }
  });

  it('81 il vardır, koordinatlar Türkiye içindedir', () => {
    const { iller } = kok.PA_VERI;
    assert.equal(new Set(iller.map((x) => x[0])).size, 81);
    for (const [ad, enlem, boylam] of iller) assert.ok(enlem > 35.8 && enlem < 42.2 && boylam > 25.9 && boylam < 44.9, ad);
  });

  it('sayfalar arama motoruna uygundur ve sitemap ile uyuşur', () => {
    const sitemap = oku('sitemap.xml');
    assert.match(oku('robots.txt'), /Sitemap: https:\/\/www\.poseidonastro\.com\/sitemap\.xml/);
    for (const yol of ['yukselen-burc-hesaplama', 'ay-burcu-hesaplama', 'dogum-haritasi-hesaplama']) {
      const h = oku(`${yol}.html`);
      assert.ok(sitemap.includes(`https://www.poseidonastro.com/${yol}<`), yol);
      assert.ok(h.includes(`<link rel="canonical" href="https://www.poseidonastro.com/${yol}">`), yol);
      assert.equal(h.match(/<h1>/g)?.length, 1);
      const aciklama = /name="description" content="([^"]+)"/.exec(h)![1]!;
      assert.ok(aciklama.length > 70 && aciklama.length < 160, `${yol} açıklama ${aciklama.length}`);
      JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(h)![1]!);
      assert.doesNotMatch(h, /fetch\(|XMLHttpRequest|kesinlikle|yapay zek/i);
    }
    assert.doesNotMatch(oku('hesap.js'), /fetch\(|XMLHttpRequest|sendBeacon|localStorage|document\.cookie/);
  });
});
