import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { localized, runWithLocale, shapeDiff } from '../i18n/locale.ts';
import { lifeCycles, lifePath, parseDate, reduce } from './calc.ts';
import { loadNumerologyLibrary, NUMEROLOGY_CONTENT_DIR, RELATION_TYPES } from './content.ts';
import { meaning, numberText, personalityText, pinnacleText, relationshipText, soulPersonalityText, soulText, themeText, yearText } from './reading.ts';
import { loadNumerologySummaryTemplates, numerologySummaries } from './summary.ts';
import { buildContext, loadTransformationReadingLibrary, transformationOverview, yearReading } from './transformation-reading.ts';
import { transformationYears } from './transformation.ts';
import { loadVedicLibrary } from './vedic-content.ts';
import { forAge, forAgeOf, vedicReading, vedicRelation } from './vedic-reading.ts';

/**
 * Numeroloji İngilizce sürümü (content/en/numeroloji/): dosyalar Türkçeyle aynı şekilde (iç alanlar aciklama, kaynak, dayanak
 * hariç), yükleyiciler İngilizceyi bindirir, Türkçe aynı kalır, üretilen İngilizce metinde Türkçe ve kesinlik dili yok.
 * Henüz çevrilmemiş dosya (İngilizcesi yok) Türkçeye düşer; bu test yalnız var olan İngilizce dosyaları denetler.
 */
const EN_DIR = new URL('../../content/en/numeroloji/', import.meta.url);
const INTERNAL = new Set(['aciklama', 'kaynak', 'dayanak']);
const strip = (x: unknown): unknown => (Array.isArray(x) ? x.map(strip) : x && typeof x === 'object'
  ? Object.fromEntries(Object.entries(x).filter(([k]) => !INTERNAL.has(k)).map(([k, v]) => [k, strip(v)])) : x);
const files = (dir: URL, rel = ''): string[] => readdirSync(new URL(rel, dir), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? (d.name === 'kaynak' ? [] : files(dir, `${rel}${d.name}/`)) : d.name.endsWith('.json') ? [`${rel}${d.name}`] : []);
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const en = <T>(fn: () => T): T => runWithLocale('en', fn);
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/u;
const check = (t: string) => {
  assert.doesNotMatch(t, TURKISH, t);
  assert.doesNotMatch(t, /[{}]|undefined|NaN/u, t);
  assert.doesNotMatch(t, /\b(will|definitely|certainly|guaranteed|destined|fated|inevitabl\w*|bound to|sure to|must|always|never|going to|meant to be|promises)\b/iu, t);
  assert.doesNotMatch(t, /\b(\w+) \1\b/iu, t);
  assert.doesNotMatch(t, /\ba [aeio]/iu, t);
  assert.doesNotMatch(t, /(^|[.!?] )[a-z]/u, t);
};

describe('Numeroloji İngilizce içerik', () => {
  it('var olan İngilizce dosyalar Türkçeyle aynı şekilde (anahtar, dizi uzunluğu, {değişken})', () => {
    const found = files(NUMEROLOGY_CONTENT_DIR).filter((f) => existsSync(new URL(f, EN_DIR)));
    assert.ok(found.includes('sayilar.json') && found.includes('rehber.json') && found.includes('genel-ozet.json'));
    for (const f of found) {
      const tr = JSON.parse(readFileSync(new URL(f, NUMEROLOGY_CONTENT_DIR), 'utf8')) as unknown;
      const e = JSON.parse(readFileSync(new URL(f, EN_DIR), 'utf8')) as unknown;
      assert.deepEqual(shapeDiff(strip(tr), strip(e)), [], f);
      for (const t of strings(strip(e))) assert.doesNotMatch(t, TURKISH, `${f}: ${t}`);
    }
  });

  it('yükleyiciler dile göre okur; sürüm Türkçeden', () => {
    const lib = loadNumerologyLibrary();
    assert.equal(lib.numbers['1']!.ad, 'Başlangıç ve öncülük');
    assert.equal(en(() => lib.numbers['1']!.ad), 'Beginnings and leadership');
    assert.equal(en(() => lib.guide[0]!.baslik), 'What is numerology?');
    const T = loadNumerologySummaryTemplates();
    assert.match(en(() => T['yy-ana']![0]!), /^Your Life Path/u);
    assert.equal(loadNumerologyLibrary().version, lib.version);
    loadTransformationReadingLibrary();
    loadVedicLibrary();
  });

  it('üretilen İngilizce metin: Türkçe kalmıyor, kesinlik dili yok', () => {
    const lib = loadNumerologyLibrary();
    const S = numerologySummaries(lib);
    const out = en(() => {
      const xs: string[] = [];
      const add = (x: unknown) => xs.push(...strings(x));
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 22, 33]) {
        add(meaning(lib, n, 'Life Path', 30)); add(meaning(lib, n, 'Life Path', 10));
        xs.push(soulText(lib, n), personalityText(lib, n), yearText(lib, 2026, n), themeText(lib, n), numberText(lib, n), pinnacleText(lib, 2, n));
        for (const m of [1, 5, 11]) xs.push(soulPersonalityText(lib, n, m));
        for (const k of [null, '13', '14', '16', '19']) add(S.yasamYolu(n, n > 9, k ? lib.karmic[k]!.ad : null, n % 2 === 0));
        add(S.isim({ ifade: n, ruh: reduce(n + 2, true), kisilik: reduce(n + 4, true), guncel: n % 3 ? reduce(n + 1, true) : n }));
        add(S.ruh({ ruh: n, kisilik: reduce(n + 3, true), ifade: reduce(n + 5, true) }));
        add(S.ruh({ ruh: n, kisilik: n, ifade: reduce(n + 5, true) }));
        for (const t of RELATION_TYPES) { const r = relationshipText(lib, n, reduce(n + 4, true), t); add({ ...r, tur: r.tur.ad }); }
        add(S.iliski({ e1: 'Alex', e2: 'Sam', a: n, b: reduce(n + 4, true), tur: 'a friendship' }));
        add(S.iliski({ e1: 'Alex', e2: 'Sam', a: n, b: n, tur: 'a marriage' }));
        add(S.tarih({ tarih: '24.12.2026', tarihYazi: '24 December 2026', u: reduce(n, false), pd: reduce(n + 3, false) }));
        add(S.tarih({ tarih: '24.12.2026', tarihYazi: '24 December 2026', u: reduce(n, false), pd: reduce(n, false) }));
      }
      for (let py = 1; py <= 9; py++) add(S.donem({ yil: 2026, py, pm: reduce(py + 12, false), pd: reduce(py + 3, false), next: reduce(py + 1, false) }));
      add(S.ozel({ usta: [{ kaynak: 'Life Path', sayi: 11 }], karmik: [{ kaynak: 'Life Path and Birthday', sayi: 13, ad: lib.karmic['13']!.ad }] }));
      for (const birth of ['1990-05-17', '1962-03-03', '2016-02-29', '1977-11-11', '2001-09-13']) {
        const b = parseDate(birth);
        const c = lifeCycles(b);
        add(c.rule); add(c.periods.map((p) => [p.pinnacle.steps, p.challenge.steps]));
        add(S.donguler({ yil: 2026, donemler: c.periods.map((x) => ({ no: x.index, yilBaslangic: x.fromYear, yilBitis: x.toYear, zirve: x.pinnacle.value, zorluk: x.challenge.value })) }));
        add(lifePath(b).steps);
        add(S.matris({ sayilar: { 1: 2, 2: 0, 3: 0, 4: 0, 5: 1, 6: 0, 7: 1, 8: 0, 9: 2 }, eksik: [2, 3, 4, 6, 8], seed: birth }));
      }
      return xs;
    });
    assert.ok(out.length > 500);
    for (const t of out) check(t);
    assert.match(soulText(lib, 1), /^Ruh arzusu 1/u);
  });

  it('İngilizce özetlerde varyant seçimi Türkçeyle aynı (karmik adın tohumu Türkçeden)', () => {
    const lib = loadNumerologyLibrary();
    const S = numerologySummaries(lib);
    const T = loadNumerologySummaryTemplates();
    const which = (ps: readonly string[], tpl: readonly string[]) => tpl.findIndex((t) => ps.join(' ').includes(t.split('{')[0]!.trim().slice(0, 14)));
    for (const n of [1, 4, 7]) for (const k of ['13', '14', '16', '19']) {
      const tr = which(S.yasamYolu(n, false, lib.karmic[k]!.ad)!.paragraflar, T['yy-karmik']!);
      const e = en(() => which(S.yasamYolu(n, false, lib.karmic[k]!.ad)!.paragraflar, T['yy-karmik']!));
      assert.ok(tr >= 0);
      assert.equal(e, tr, `${n}/${k}`);
    }
  });

  it('Vedik yaş süzmesi İngilizcede Türkçe cümle eşleşmesiyle yapılır; Türkçe değişmez', () => {
    const tr = 'Birinci cümle. Kariyerinizde ilerleme. Üçüncü cümle.';
    const e = 'First sentence. Progress in your work. Third sentence.';
    const P = localized({ t: tr }, { t: e });
    assert.equal(forAgeOf(() => P.t, 10), forAge(tr, 10));
    assert.equal(en(() => forAgeOf(() => P.t, 10)), 'First sentence. Third sentence.');
    assert.equal(en(() => forAgeOf(() => P.t, 30)), e);
  });

  it('Dönüşüm Yılları ve Vedik: İngilizce dosyaları tam olan bölümlerde üretilen metin Türkçe taşımaz', () => {
    const lib = loadNumerologyLibrary();
    const tlib = loadTransformationReadingLibrary();
    const donusumEn = [...Array.from({ length: 9 }, (_, i) => `donusum/n${i + 1}.json`), 'donusum/ortak.json'].every((f) => existsSync(new URL(f, EN_DIR)));
    const vedikEn = ['vedik/sayilar.json', 'vedik/bilesik.json'].every((f) => existsSync(new URL(f, EN_DIR)));
    const b = parseDate('1990-05-17');
    if (donusumEn) {
      const ctx = buildContext(b, lib, tlib);
      const xs = en(() => [...strings(transformationOverview(ctx, 2026, null)), ...transformationYears(b).years.slice(0, 4).flatMap((y) => strings(yearReading(ctx, y, 2026)))]);
      for (const t of xs) assert.doesNotMatch(t, TURKISH, t);
    }
    if (vedikEn) {
      const v = loadVedicLibrary();
      for (const age of [36, 9]) {
        const xs = en(() => [...strings(vedicReading(v, b, { year: 2026, month: 12, day: 21 }, age)), ...strings(vedicRelation(v, 5, 7, { id: 'romantik', ad: lib.relationTypes.romantik.ad }, age))]);
        for (const t of xs) assert.doesNotMatch(t, TURKISH, t);
      }
    }
  });
});
