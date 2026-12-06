import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { loadDailyContent } from '../../astrology/daily-personal.ts';
import { loadSignContent, weeklySignReading } from '../../astrology/sign-weekly.ts';
import { SIGNS } from '../../astrology/zodiac.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { weeklySummary } from './daily-summary.ts';

/**
 * Genel Özet · Burçlar haftalık yorum. Günlük Astroloji Genel Özetleri 25.11.2026'dan beri gösterge paketinden üretilir;
 * testleri interpretation/astro/daily-reading.test.ts dosyasındadır.
 */
describe('Genel Özet · Burçlar', () => {
  const lib = loadAstroLibrary();
  const daily = loadDailyContent();
  before(() => initEphemeris());
  const items = (xs: ReadonlyArray<{ baslik: string; metin: string }>) => xs.flatMap((m) => [m.baslik, m.metin]);

  it('Burçlar · haftalık: 12 burç × 4 hafta; sayfaya dayanır; ortalama ≥ 100 kelime; kalıp cümle yok', () => {
    const signs = loadSignContent();
    const xs: string[][] = [];
    for (const date of ['2026-11-24', '2027-02-10', '2027-05-05', '2027-08-18']) for (const sign of SIGNS) {
      const w = weeklySignReading(signs, daily, sign, date, 'Europe/Istanbul');
      const g = weeklySummary(lib, w, daily.evTema);
      assert.ok(g, `${sign} ${date}`);
      const src = [w.giris, ...items(w.konumlar), ...items(w.olaylar), w.bos ?? '', w.yontem];
      assert.deepEqual(checkSummary(g.paragraflar, src, { min: 80 }), [], `${sign} ${date}: ${g.paragraflar.join(' ')}`);
      const t = g.paragraflar.join(' ');
      for (const ph of [...Object.values(lib.genelOzet.gezegen), ...Object.values(daily.evTema)]) assert.ok(t.split(ph).length <= 2, `${sign} ${date}: "${ph}" → ${t}`);
      // Denetim B1: sinastri (iki kişilik ilişki) ev sözlüğü haftalık özete sızmaz.
      for (const ph of Object.values(lib.synastry['ev-alani'] as Record<string, string>)) assert.ok(!t.includes(ph), `${sign} ${date}: sinastri ev metni "${ph}" → ${t}`);
      xs.push([...g.paragraflar]);
    }
    for (const x of sharedSentences(xs)) assert.ok(x.oran < 0.5, `haftalık kalıp cümle (${x.oran}): ${x.cumle}`);
    const avg = xs.reduce((n, p) => n + p.join(' ').split(/\s+/).length, 0) / xs.length;
    assert.ok(avg >= 100, `haftalık ortalama ${avg.toFixed(0)}`);
  });
});
