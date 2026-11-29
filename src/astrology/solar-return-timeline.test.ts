import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris, type Body } from '../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../interpretation/content/astro.ts';
import { interpretSolarReturnYear } from '../interpretation/astro/solar-return-reading.ts';
import { separation } from './aspects.ts';
import { computeNatal } from './natal.ts';
import { natalSolarAspects, solarReturn } from './returns.ts';
import { solarReturnDetails } from './solar-return-details.ts';
import { solarReturnTimeline } from './solar-return-timeline.ts';
import { transitTimeline } from './transits.ts';

/** Solar Return Aşama 8: zaman çizelgesi (kişisel veri yok). */
describe('Solar Return zaman çizelgesi', () => {
  before(() => initEphemeris());
  const loc = { latitude: 41.01384, longitude: 28.94966 };
  const ANG: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180 };
  const setup = () => {
    const n = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...loc });
    assert.ok(n.ok);
    const sr = solarReturn(n.chart, 2026, loc);
    const next = solarReturn(n.chart, 2027, null).returnAt;
    const d = solarReturnDetails(n.chart, sr.chart, sr.returnAt, next, 'modern');
    const t = solarReturnTimeline(n.chart, sr.chart, sr.returnAt, next, d.ayDonusleri.map((x) => x.at));
    return { n: n.chart, sr, next, d, t };
  };

  it('dönemler SR yılını boşluksuz kaplar; sınırlar Ay dönüşleri; her tam açı tek bir dönemde', () => {
    const { sr, next, d, t } = setup();
    assert.equal(t.donemler.length, d.ayDonusleri.length + 1);
    assert.equal(t.donemler[0]!.bas, sr.returnAt);
    assert.equal(t.donemler.at(-1)!.bit, next);
    for (let i = 1; i < t.donemler.length; i++) assert.equal(t.donemler[i]!.bas, t.donemler[i - 1]!.bit);
    const inPeriods = t.donemler.flatMap((p) => p.srTransitleri).length;
    assert.equal(inPeriods, t.srTransitleri.length);
    assert.equal(t.donemler.flatMap((p) => p.natalTransitleri).length, t.natalTransitleri.length);
  });

  it('Transit Analizi motoruyla aynı: natal transitler transitTimeline çıktısının süzülmüş alt kümesi; her an açı tam (≤1′)', () => {
    const { n, sr, next, t } = setup();
    const ref = transitTimeline(n, new Date(sr.returnAt), new Date(next));
    const key = (h: { transiting: string; natal: string; type: string; exactAt: string }) => `${h.transiting}|${h.natal}|${h.type}|${h.exactAt}`;
    const refKeys = new Set(ref.map(key));
    for (const h of t.natalTransitleri) assert.ok(refKeys.has(key(h)), key(h));
    for (const h of [...t.srTransitleri.map((x) => ({ ...x, c: sr.chart })), ...t.natalTransitleri.map((x) => ({ ...x, c: n }))]) {
      assert.ok(['mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(h.transiting));
      const lon = bodyPosition(new Date(h.exactAt), h.transiting as Body).longitude;
      const tl = h.natal === 'ascendant' ? h.c.angles!.ascendant.longitude : h.natal === 'midheaven' ? h.c.angles!.midheaven.longitude : h.c.bodies.find((b) => b.key === h.natal)!.longitude;
      assert.ok(Math.abs(separation(lon, tl) - ANG[h.type]!) < 1 / 60, `${h.transiting}-${h.natal} ${h.type}`);
    }
  });

  it('dönem temaları dönem sayısıyla aynı; dönemde SR transiti yoksa "sakin" metni', () => {
    const { n, sr, d, t } = setup();
    const r = interpretSolarReturnYear(loadAstroLibrary(), 2026, n, sr.chart, d, natalSolarAspects(n, sr.chart), t)!;
    assert.equal(r.donemTemalari.length, t.donemler.length);
    t.donemler.forEach((p, i) => assert.match(r.donemTemalari[i]!.tema, p.evler.length ? /SR transitleri en çok/ : /daha sakin/));
  });
});
