import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeComposite } from '../../astrology/composite.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { compositeProblems, COMPOSITE_PAIRS, loadCompositeTexts } from '../content/composite-content.ts';
import { COMPOSITE_GROUPS, interpretComposite } from './composite-reading.ts';

/** Kompozit harita yorumu (ek kaynak 09.2 sırası). Kurgusal doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const PLANET_TR = ['Güneş', 'Ay', 'Merkür', 'Venüs', 'Mars', 'Jüpiter', 'Satürn', 'Uranüs', 'Neptün', 'Plüton'];
const names = (t: string) => PLANET_TR.filter((n) => new RegExp(String.raw`(?<!\p{L})${n}(?=['’\s.,;:]|$)`, 'u').test(t));
const natal = (d: string, t: string | null) => {
  const r = computeNatal({ birthDate: d, birthTime: t, ...IST });
  assert.ok(r.ok);
  return r.chart;
};

describe('Kompozit yorum içeriği', () => {
  const L = loadCompositeTexts();
  it('dosya şemadan ve dil denetiminden geçer; 33 açı çifti', () => {
    assert.ok(L);
    assert.deepEqual(compositeProblems(L.t).slice(0, 5), []);
    assert.equal(COMPOSITE_PAIRS.length, 33);
  });
  it('yerleşim metinleri yalnız kendi gezegenini anar (ev kartları hiçbir gezegeni anmaz: evdeki gezegenler başlıkta)', () => {
    const T = L!.t;
    for (const t of Object.values(T.evler)) assert.deepEqual(names(t), [], t.slice(0, 60));
    const own: Array<[Record<string, string>, string]> = [[T.gunesBurc, 'Güneş'], [T.gunesEv, 'Güneş'], [T.ayBurc, 'Ay'], [T.ayEv, 'Ay'], [T.yukselen, ''], [T.mc, '']];
    for (const p of ['mercury', 'venus', 'mars', 'saturn'] as const) {
      const n = PLANET_TR[['sun', 'moon', 'mercury', 'venus', 'mars'].indexOf(p)] ?? 'Satürn';
      own.push([T.gezegenEv[p]!, n], [T.gezegenBurc[p]!, n]);
    }
    for (const [m, n] of own) for (const t of Object.values(m)) assert.deepEqual(names(t).filter((x) => x !== n), [], t.slice(0, 60));
  });
});

describe('Kompozit yorum', () => {
  before(() => initEphemeris());
  const L = loadCompositeTexts()!;
  it('iki saat biliniyorsa: altı başlık sırasıyla; Güneş, Ay, Yükselen, MC, dört gezegen; en çok beş açı ve üç ev', () => {
    const r = interpretComposite(L.t, L.version, computeComposite(natal('1990-05-17', '14:35'), natal('1988-09-02', '07:10')), 'x');
    const groups = [...new Set(r.bolumler.map((s) => s.grup).filter(Boolean))];
    assert.deepEqual(groups, [...COMPOSITE_GROUPS]);
    const titles = r.bolumler.map((s) => s.baslik ?? '');
    for (const p of ['Güneş', 'Ay', 'Yükselen', 'MC', 'Merkür', 'Venüs', 'Mars', 'Satürn']) assert.ok(titles.some((t) => t.startsWith(`Kompozit ${p} · `)), p);
    assert.ok(r.bolumler.filter((s) => s.tur === 'aci').length <= 5);
    assert.ok(r.bolumler.filter((s) => s.tur === 'ev').length <= 3);
    assert.equal(r.bolumler.at(-1)!.tur, 'kapanis');
    assert.ok(r.bolumler.every((s) => s.metin.length > 100));
  });
  it('saatlerden biri bilinmiyorsa: not; Ay, Yükselen, MC, evler ve Ay açıları yok; gezegen başlıklarında ev yok', () => {
    const r = interpretComposite(L.t, L.version, computeComposite(natal('1990-05-17', '14:35'), natal('1988-09-02', null)), 'x');
    assert.ok(r.bolumler.some((s) => s.tur === 'not'));
    const titles = r.bolumler.map((s) => s.baslik ?? '');
    assert.ok(!titles.some((t) => /Kompozit (Ay|Yükselen|MC) /.test(t) || /\. ev/.test(t)));
    assert.ok(!r.bolumler.some((s) => s.tur === 'aci' && /(^|– )Ay /.test(s.baslik!)));
    assert.ok(!r.bolumler.some((s) => s.tur === 'ev'));
  });
  it('aynı girdi aynı yorum (belirlenimci)', () => {
    const c = computeComposite(natal('1990-05-17', '14:35'), natal('1988-09-02', '07:10'));
    assert.deepEqual(interpretComposite(L.t, L.version, c, 'k'), interpretComposite(L.t, L.version, c, 'k'));
  });
});

describe('Kompozit Genel Özet (standart denetimleri)', () => {
  before(() => initEphemeris());
  it('çeşitli çiftlerde 2–3 paragraf, ≤ 180 kelime, dayanaksız terim, kopya cümle ve kesinlik dili yok; kapanıştan önce', async () => {
    const { loadAstroLibrary } = await import('../content/astro.ts');
    const { checkSummary, sharedSentences } = await import('../summary-checks.ts');
    const lib = loadAstroLibrary();
    const L = loadCompositeTexts()!;
    const pairs: Array<[string, string | null, string, string | null]> = [
      ['1990-05-17', '14:35', '1988-09-02', '07:10'], ['1975-01-30', '23:50', '1979-07-14', '12:05'], ['1962-11-08', '06:20', '1995-03-21', '18:45'],
      ['2001-08-12', '09:00', '1999-12-31', '21:30'], ['1984-04-04', '04:04', '1986-10-19', null], ['1993-06-15', null, '1991-02-02', null],
      ['1970-02-14', '10:10', '1972-08-08', '16:40'], ['1958-05-05', '05:55', '1960-09-09', '22:15'], ['2004-12-12', '13:13', '2003-03-03', '03:30'],
      ['1981-07-07', '19:20', '1983-01-25', '08:45'], ['1966-10-10', '11:11', '1968-06-06', '14:14'], ['1997-09-29', '02:50', '1996-04-17', '17:05'],
    ];
    const all: Array<readonly string[]> = [];
    for (const [d1, t1, d2, t2] of pairs) {
      const r = interpretComposite(L.t, L.version, computeComposite(natal(d1, t1), natal(d2, t2)), `${d1}|${d2}`, lib);
      const i = r.bolumler.findIndex((s) => s.tur === 'genel-ozet');
      assert.equal(i, r.bolumler.length - 2);
      const ps = r.bolumler[i]!.paragraflar!;
      const src = r.bolumler.filter((s) => s.tur !== 'genel-ozet').flatMap((s) => [s.baslik ?? '', s.metin]);
      assert.deepEqual(checkSummary(ps, src, { min: t1 && t2 ? 100 : 60 }), [], `${d1}–${d2}: ${ps.join(' ')}`);
      all.push(ps);
    }
    for (const x of sharedSentences(all)) assert.ok(x.oran < 0.5, `kalıp cümle (${x.oran}): ${x.cumle}`);
  });
});
