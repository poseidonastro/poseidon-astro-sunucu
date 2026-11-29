import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { BANNED } from '../interpretation/content/tarot.ts';
import { explainEvent, fmtOrb, loadDailyContent } from './daily-personal.ts';
import { dailySky } from './sky.ts';

/** K38: Günlük Astroloji · gökyüzü olay açıklamaları. Kişisel yorum testleri: interpretation/astro/daily-reading.test.ts. */
describe('Günlük Astroloji · Haritama Etkisi', () => {
  before(() => initEphemeris());
  const c = loadDailyContent();
  const lint = (texts: string[]) => texts.flatMap((t) => [
    ...BANNED.filter((b, i) => b.re.test(t) && !(i === 0 && /değil|bildirmez/.test(t))).map((b) => `${b.why}: ${t}`),
    ...(/\{|\}|undefined|null|\s{2}/.test(t) ? [`biçim: ${t}`] : []),
  ]);

  it('olay açıklamaları: 30 günlük bütün olaylar için üretilir; dil denetimi ve biçim temiz', () => {
    const problems: string[] = [];
    let n = 0;
    for (let d = 0; d < 30; d++) {
      const date = new Date(Date.UTC(2026, 10, 1 + d)).toISOString().slice(0, 10);
      for (const e of dailySky(date, 'Europe/Istanbul').events) { problems.push(...lint([explainEvent(c, e)])); n++; }
    }
    assert.ok(n > 20, `olay sayısı ${n}`);
    assert.deepEqual(problems, []);
  });
});

describe('fmtOrb', () => {
  it('60′ aktarımı ve burç sınırı', () => {
    assert.equal(fmtOrb(0.995), '1°00′'); // önceden "0°60′"
    assert.equal(fmtOrb(14.995), '15°00′'); // önceden "14°60′"
    assert.equal(fmtOrb(29.995), '29°59′');
    assert.equal(fmtOrb(2.25), '2°15′');
  });
});
