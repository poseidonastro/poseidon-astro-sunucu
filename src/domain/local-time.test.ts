import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolveLocalTime } from './local-time.ts';

const ok = (r: ReturnType<typeof resolveLocalTime>) => {
  assert.ok(r.ok, JSON.stringify(r));
  return r;
};

/**
 * Beklenen değerler IANA tzdb "europe" dosyasındaki Europe/Istanbul ve Europe/Berlin kayıtlarına dayanır
 * (Node 26.13.1, tzdata 2026e): LMT +1:55:52 (1880'e kadar), IMT +1:56:56 (1910'a kadar), 2016-09-07'den beri +03.
 */
describe('Yerel saat → UTC (tarihsel saat dilimi)', () => {
  it('güncel Türkiye saati: sürekli +03 (2016 sonrası, kışın da)', () => {
    const r = ok(resolveLocalTime('2020-01-15', '12:00', 'Europe/Istanbul'));
    assert.equal(r.status, 'exact');
    assert.equal(r.offsetSeconds, 3 * 3600);
    assert.equal(r.utc.toISOString(), '2020-01-15T09:00:00.000Z');
  });

  it('2016 öncesi kış saati +02, yaz saati +03', () => {
    assert.equal(ok(resolveLocalTime('2010-01-15', '12:00', 'Europe/Istanbul')).offsetSeconds, 2 * 3600);
    assert.equal(ok(resolveLocalTime('2010-07-15', '12:00', 'Europe/Istanbul')).offsetSeconds, 3 * 3600);
  });

  it('1880 öncesi İstanbul yerel ortalama zamanı +01:55:52 ve uyarı', () => {
    const r = ok(resolveLocalTime('1875-06-01', '12:00', 'Europe/Istanbul'));
    assert.equal(r.offsetSeconds, 6952);
    assert.equal(r.localMeanTime, true);
    assert.match(r.warning ?? '', /yerel ortalama zaman/);
    assert.equal(r.utc.toISOString(), '1875-06-01T10:04:08.000Z');
  });

  it('saatler geri alınınca (08.11.2015 03:30) iki aday döner; önce yaşanan +03', () => {
    const r = ok(resolveLocalTime('2015-11-08', '03:30', 'Europe/Istanbul'));
    assert.equal(r.status, 'ambiguous');
    assert.deepEqual(r.alternatives.map((a) => a.offsetSeconds), [3 * 3600, 2 * 3600]);
    assert.deepEqual(r.alternatives.map((a) => a.utc.toISOString()), ['2015-11-08T00:30:00.000Z', '2015-11-08T01:30:00.000Z']);
    assert.equal(r.utc.toISOString(), '2015-11-08T00:30:00.000Z');
    assert.match(r.warning ?? '', /iki kez/);
  });

  it('saatler ileri alınınca (29.03.2015 03:30) yaşanmamış saat bildirilir', () => {
    const r = ok(resolveLocalTime('2015-03-29', '03:30', 'Europe/Istanbul'));
    assert.equal(r.status, 'nonexistent');
    assert.equal(r.utc.toISOString(), '2015-03-29T01:30:00.000Z'); // 04:30 +03
    assert.match(r.warning ?? '', /hiç yaşanmadı/);
  });

  it('başka ülke: Berlin 1990 yaz saati +02', () => {
    assert.equal(ok(resolveLocalTime('1990-07-01', '08:00', 'Europe/Berlin')).utc.toISOString(), '1990-07-01T06:00:00.000Z');
  });

  it('geçersiz giriş ve saat dilimi reddedilir', () => {
    const bad = resolveLocalTime('2015-02-30', '10:00', 'Europe/Istanbul');
    assert.equal(bad.ok, false);
    assert.equal(!bad.ok && bad.code, 'INVALID_INPUT');
    const tz = resolveLocalTime('2015-02-10', '10:00', 'Mars/Olympus');
    assert.equal(!tz.ok && tz.code, 'INVALID_TIME_ZONE');
    assert.equal(resolveLocalTime('2015-02-10', '25:00', 'Europe/Istanbul').ok, false);
  });

  it('tzdb sürümü sonuçta raporlanır', () => {
    assert.match(ok(resolveLocalTime('2020-01-01', '00:00', 'UTC')).tzdbVersion, /^\d{4}[a-z]$/);
  });
});
