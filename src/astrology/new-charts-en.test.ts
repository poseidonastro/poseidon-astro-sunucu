import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { runWithLocale, shapeDiff } from '../i18n/locale.ts';
import { BIG_CITIES, citiesByPlanet, cityReading, lineTexts, lunarFull, lunarSade, NEW_CHART_CONTENT, relocationReading } from '../interpretation/astro/new-charts.ts';
import { chartAt, computeNatal } from './natal.ts';
import { CITY_PLANETS, lineBases } from './city-map.ts';
import { lunarReturn } from './lunar-return.ts';

/** İngilizce sürüm: Ay dönüşü, şehir haritası, astrokartografi, relokasyon ve büyük şehirler. Kurgusal doğum verileri. */
const FILES = ['ay-donusu', 'sehir-haritasi', 'buyuk-sehirler', 'astrokartografi', 'relokasyon'];
const json = (dir: string, f: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(`../../content/${dir}${f}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const YER = { latitude: 41.008238, longitude: 28.978359 }, TZ = 'Europe/Istanbul';
const chart = (birthDate: string, birthTime: string) => { const r = computeNatal({ birthDate, birthTime, timeZone: TZ, ...YER }); assert.ok(r.ok); return r.chart; };
const en = <T>(fn: () => T): T => runWithLocale('en', fn);
/** Türkçe harf (yer adı Diyarbakır hariç), değişken sızıntısı, kesinlik dili, yinelenen sözcük, "a" + ünlü. */
const check = (t: string) => {
  assert.doesNotMatch(t.replace(/Diyarbakır/gu, ''), /[çğıöşüÇĞİÖŞÜ]/u, t);
  assert.doesNotMatch(t, /[{}]|undefined/u, t);
  assert.doesNotMatch(t, /\b(will|definitely|certainly|guaranteed|destined|fated|inevitabl\w*|bound to|sure to|must|always|never|going to|meant to be|promises|move to|relocate)\b/iu, t);
  assert.doesNotMatch(t, /\b(\w+) \1\b/iu, t);
  assert.doesNotMatch(t, /\ba [aeio]/iu, t);
};

describe('Şehir ve Ay dönüşü haritaları (İngilizce)', () => {
  before(() => initEphemeris());

  it('İngilizce dosyalar Türkçeyle aynı şekilde; şehir kimlikleri ve koordinatları aynı', () => {
    for (const f of FILES) {
      const { aciklama: _a, ...tr } = json('astro/', f), e = json('en/astro/', f);
      assert.deepEqual(shapeDiff(tr, e), [], f);
    }
    const tr = json('astro/', 'buyuk-sehirler').sehirler as Array<Record<string, unknown>>, e = json('en/astro/', 'buyuk-sehirler').sehirler as Array<Record<string, unknown>>;
    assert.deepEqual(e.map(({ ad: _a, ...x }) => x), tr.map(({ ad: _a, ...x }) => x));
    assert.equal(en(() => BIG_CITIES[0]!.ad), 'Istanbul');
    assert.equal(BIG_CITIES[0]!.ad, 'İstanbul');
  });

  it('içerik ve üretilen metin: Türkçe kalmıyor, kesinlik dili yok', () => {
    for (const t of en(() => Object.entries(NEW_CHART_CONTENT).filter(([k]) => k !== 'davison').map(([, v]) => v).flatMap(({ aciklama: _a, ...c }) => strings(c)))) check(t.replace(/\{(konu|yukselen|gezegen|ev)\}/gu, 'x'));
    const c = chart('1990-05-17', '14:35'), bases = lineBases(new Date(c.utc));
    const out = en(() => {
      const xs: string[] = [];
      for (let i = 0; i < 6; i++) {
        const r = lunarReturn(c, Temporal.PlainDate.from('2026-12-15').add({ days: i * 28 }).toString(), TZ, YER);
        const s = lunarSade(r.chart), f = lunarFull(r.chart);
        xs.push(s.sonuc, s.ornek, ...f.gezegenler.map((x) => x.metin), ...f.duygular.map((x) => x.metin));
      }
      for (const s of BIG_CITIES.slice(0, 20)) { const r = cityReading(bases, { latitude: s.enlem, longitude: s.boylam }); xs.push(r.sade.sonuc, r.sade.ornek, ...r.etkiler.flatMap((x) => [x.ad, x.metin])); }
      xs.push(...strings(citiesByPlanet(bases)), ...strings(lineTexts(CITY_PLANETS, true)));
      const rel = relocationReading(c, chartAt(new Date(c.utc), { latitude: 51.5074, longitude: -0.1278 }));
      xs.push(rel.yukselen.metin, rel.mc.metin, ...rel.gezegenler.flatMap((x) => (x.metin ? [x.metin] : [])));
      return xs;
    });
    assert.ok(out.length > 100);
    for (const t of out) check(t);
    assert.match(en(() => lunarSade(lunarReturn(c, '2026-12-15', TZ, YER).chart).sonuc), /^Over these four weeks, the focus may be on [a-z]/u);
  });
});
