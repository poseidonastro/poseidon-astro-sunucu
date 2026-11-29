import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { normalizeTimeInput } from './time-input.ts';

/** Saat girişi denetimi (29.11.2026, S1): aynı tablo mobile/src/time-input.test.ts içinde de vardır. */
export const TIME_CASES: ReadonlyArray<readonly [string, string | null]> = [
  ['14:35', '14:35'], ['09:30', '09:30'], ['9:30', '09:30'], ['9.30', '09:30'], ['14.35', '14:35'], ['14,35', '14:35'],
  ['14 35', '14:35'], ['1435', '14:35'], ['935', '09:35'], ['14:35 ', '14:35'], [' 14.35', '14:35'], ['0:00', '00:00'],
  ['23:59', '23:59'], ['14 . 35', '14:35'],
  ['24:00', null], ['23:60', null], ['14:5', null], ['', null], ['ab:cd', null], ['14:355', null], ['12345', null], ['1', null], ['-1:30', null],
];

describe('saat girişi normalleştirme', () => {
  for (const [input, expected] of TIME_CASES) {
    it(`${JSON.stringify(input)} → ${expected ?? 'red'}`, () => assert.equal(normalizeTimeInput(input), expected));
  }
});
