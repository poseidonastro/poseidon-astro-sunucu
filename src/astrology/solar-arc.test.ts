import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { computeNatal } from './natal.ts';
import { progressions } from './returns.ts';

// K67-A (24.11.2026): eski aday saat hesabı (rectification.ts) kaldırıldı; solar ark testi o dosyadan buraya taşındı.
const IZMIR = { latitude: 38.419, longitude: 27.128, timeZone: 'Europe/Istanbul' };
const BIRTH = { birthDate: '1984-02-21', birthTime: '22:50', ...IZMIR };

describe('İlerletilmiş açılar (K17: solar ark)', () => {
  before(() => initEphemeris());

  it('MC\' = doğum MC + solar ark; ark ≈ yaş (yılda ~1°); konum yoksa açılar yok', () => {
    const r = computeNatal(BIRTH);
    assert.ok(r.ok);
    const p = progressions(r.chart, new Date('2026-02-21T12:00:00Z'), IZMIR.latitude);
    assert.ok(p.angles);
    const expected = (r.chart.angles!.midheaven.longitude + p.solarArc) % 360;
    assert.ok(Math.abs(p.angles.midheaven - expected) < 1e-9);
    assert.ok(p.solarArc > 40 && p.solarArc < 44, `ark ${p.solarArc}`); // 42 yaş
    assert.equal(progressions(r.chart, new Date('2026-02-21T12:00:00Z')).angles, null);
  });
});
