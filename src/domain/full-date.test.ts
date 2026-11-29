import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { calendarDateIn, formatTurkish, parseFullDate } from './full-date.ts';

describe('parseFullDate — rektifikasyon tam tarih kuralı', () => {
  it('gün, ay ve yıl içeren tarihleri kabul eder', () => {
    const cases: Array<[string, string]> = [
      ['14.03.2015', '2015-03-14'],
      ['4.3.2015', '2015-03-04'],
      ['14/03/2015', '2015-03-14'],
      ['14-03-2015', '2015-03-14'],
      ['  14.03.2015  ', '2015-03-14'],
      ['2015-03-14', '2015-03-14'],
    ];
    for (const [input, iso] of cases) {
      const r = parseFullDate(input);
      assert.equal(r.ok, true, input);
      if (r.ok) assert.equal(r.iso, iso, input);
    }
  });

  it('yalnızca ay ve yıl girişini reddeder', () => {
    for (const input of ['03.2015', '3/2015', '03-2015', '2015-03', '2015/3']) {
      const r = parseFullDate(input);
      assert.equal(r.ok, false, input);
      if (!r.ok) {
        assert.equal(r.code, 'PARTIAL_DATE', input);
        assert.match(r.message, /Yalnızca ay ve yıl/);
      }
    }
  });

  it('yalnızca yıl girişini reddeder', () => {
    const r = parseFullDate('2015');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'PARTIAL_DATE');
  });

  it('boş ve hatalı biçimleri reddeder', () => {
    const expected: Array<[string, string]> = [
      ['', 'EMPTY'],
      ['   ', 'EMPTY'],
      ['14.03.15', 'INVALID_FORMAT'],
      ['2015.03.14', 'INVALID_FORMAT'],
      ['abc', 'INVALID_FORMAT'],
      ['14 Mart 2015', 'INVALID_FORMAT'],
    ];
    for (const [input, code] of expected) {
      const r = parseFullDate(input);
      assert.equal(r.ok, false, input);
      if (!r.ok) assert.equal(r.code, code, input);
    }
  });

  it('takvimde olmayan günleri reddeder, artık yılı tanır', () => {
    for (const input of ['31.02.2020', '29.02.2023', '00.05.2020', '31.04.2020', '2023-02-29']) {
      const r = parseFullDate(input);
      assert.equal(r.ok, false, input);
      if (!r.ok) assert.equal(r.code, 'INVALID_DAY', input);
    }
    const month13 = parseFullDate('10.13.2020');
    assert.equal(month13.ok, false);
    if (!month13.ok) assert.equal(month13.code, 'INVALID_MONTH');

    assert.equal(parseFullDate('29.02.2024').ok, true);
    assert.equal(parseFullDate('29.02.2000').ok, true);
    assert.equal(parseFullDate('29.02.1900').ok, false);
  });

  it('izin verilen aralığın dışını reddeder', () => {
    const notAfter = { year: 2026, month: 11, day: 21 };
    const notBefore = { year: 1900, month: 1, day: 1 };
    assert.equal(parseFullDate('21.11.2026', { notAfter }).ok, true);

    const late = parseFullDate('22.11.2026', { notAfter });
    assert.equal(late.ok, false);
    if (!late.ok) assert.equal(late.code, 'TOO_LATE');

    const early = parseFullDate('31.12.1899', { notBefore });
    assert.equal(early.ok, false);
    if (!early.ok) assert.equal(early.code, 'TOO_EARLY');
  });

  it('Türkçe gösterim biçimini üretir', () => {
    assert.equal(formatTurkish({ year: 2015, month: 3, day: 4 }), '04.03.2015');
  });
});

describe('calendarDateIn', () => {
  it('aynı anı farklı saat dilimlerinde doğru güne çevirir', () => {
    // 2026-11-20 22:30 UTC = İstanbul'da 21 Kasım 01:30 (UTC+3)
    const instant = new Date(Date.UTC(2026, 10, 20, 22, 30));
    assert.deepEqual(calendarDateIn(instant, 'UTC'), { year: 2026, month: 11, day: 20 });
    assert.deepEqual(calendarDateIn(instant, 'Europe/Istanbul'), { year: 2026, month: 11, day: 21 });
  });
});
