import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris } from '../ephemeris/swiss.ts';
import { moonCalendar } from './moon-calendar.ts';
import { dayRulerOf, planetaryHours } from './planetary-hours.ts';

const IST = 'Europe/Istanbul';
const MIN = 60_000;
const near = (actual: string | null | undefined, expectedUtc: string, tolMin: number) => {
  assert.ok(actual, `an bulunamadı (${expectedUtc})`);
  const diff = Math.abs(Date.parse(actual) - Date.parse(expectedUtc));
  assert.ok(diff <= tolMin * MIN, `${actual} ≠ ${expectedUtc} (${(diff / MIN).toFixed(1)} dk)`);
};
const sep = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

describe('Ay takvimi', () => {
  before(() => initEphemeris());

  // Referanslar: NASA/USNO ay evresi tablosu (2024) ve yayımlanmış Merkür istasyon anları.
  it('Nisan 2024: 30 gün, dolunay İstanbul takviminde 24 Nisan, yeniay 8 Nisan', () => {
    const cal = moonCalendar(2024, 4, IST);
    assert.equal(cal.days.length, 30);
    const full = cal.days.find((d) => d.date === '2024-04-24')!.events.find((e) => e.kind === 'phase' && e.phase === 'full');
    near(full?.at, '2024-04-23T23:49:00Z', 3);
    const nw = cal.days.find((d) => d.date === '2024-04-08')!.events.find((e) => e.kind === 'phase' && e.phase === 'new');
    near(nw?.at, '2024-04-08T18:21:00Z', 3);
    assert.equal(cal.days.find((d) => d.date === '2024-04-24')!.moon.phase, 'full');
  });

  it('Merkür retrosu 1 Nisan 22:14 UTC – 25 Nisan 12:54 UTC (2024)', () => {
    const cal = moonCalendar(2024, 4, IST);
    const merc = cal.retrogrades.filter((r) => r.body === 'mercury');
    assert.equal(merc.length, 1);
    near(merc[0]!.start, '2024-04-01T22:14:00Z', 30);
    near(merc[0]!.end, '2024-04-25T12:54:00Z', 30);
  });

  it('ay sınırını aşan retro uçları null döner (Satürn, Ağustos 2024 boyunca retro)', () => {
    const sat = moonCalendar(2024, 8, IST).retrogrades.find((r) => r.body === 'saturn');
    assert.deepEqual(sat && { start: sat.start, end: sat.end }, { start: null, end: null });
  });

  it('boşta Ay: her dönem bir burç geçişiyle biter, son açı başlangıç anında tamdır', () => {
    const cal = moonCalendar(2024, 4, IST);
    const ingressTimes = new Set(cal.days.flatMap((d) => d.events).filter((e) => e.kind === 'ingress').map((e) => e.at));
    assert.ok(cal.voidOfCourse.length >= 10, `beklenen ~12 dönem, bulunan ${cal.voidOfCourse.length}`);
    for (const v of cal.voidOfCourse) {
      const start = Date.parse(v.start);
      const end = Date.parse(v.end);
      assert.ok(start < end && end - start < 3 * 24 * 60 * MIN);
      if (end < Date.parse('2024-04-30T21:00:00Z')) assert.ok(ingressTimes.has(v.end), `bitiş bir burç geçişi değil: ${v.end}`);
      if (v.lastAspect) {
        const at = new Date(start);
        const diff = sep(bodyPosition(at, 'moon').longitude, bodyPosition(at, v.lastAspect.body).longitude);
        assert.ok(Math.abs(diff - v.lastAspect.angle) < 0.05, `${v.lastAspect.body} ${v.lastAspect.angle}° ≠ ${diff.toFixed(3)}°`);
      }
      // Dönem içinde Ay burç değiştirmez (1 sn çözünürlükte çok kısa dönemler olabilir: 30.04.2024'te 47 sn; ölçüm dönemin içinden)
      const probe = Math.min(MIN, (end - start) / 3);
      const s1 = Math.floor(bodyPosition(new Date(start + probe), 'moon').longitude / 30);
      const s2 = Math.floor(bodyPosition(new Date(end - probe), 'moon').longitude / 30);
      assert.equal(s1, s2);
    }
  });

  // Referans: authorityastrology.com/voc/2025/04 (UTC): 13 dönem; 1 Nisan ~3 saat; en uzun 26–27 Nisan 15 saat;
  // en kısa 16 Nisan ~12 dakika.
  it('boşta Ay, Nisan 2025 (UTC): yayımlanmış özetle uyumlu', () => {
    const v = moonCalendar(2025, 4, 'UTC').voidOfCourse;
    const hours = (x: { start: string; end: string }) => (Date.parse(x.end) - Date.parse(x.start)) / 3_600_000;
    assert.equal(v.length, 13);
    assert.ok(v[0]!.start.startsWith('2025-04-01') && hours(v[0]!) > 2.5 && hours(v[0]!) < 3.1);
    const longest = v.reduce((a, b) => (hours(b) > hours(a) ? b : a));
    assert.ok(longest.start.startsWith('2025-04-26') && Math.abs(hours(longest) - 15) < 0.5);
    const shortest = v.reduce((a, b) => (hours(b) < hours(a) ? b : a));
    assert.ok(shortest.start.startsWith('2025-04-16') && hours(shortest) * 60 < 20);
  });

  it('Şubat 2024 artık yıl: 29 gün', () => {
    assert.equal(moonCalendar(2024, 2, IST).days.length, 29);
  });
});

describe('Gezegen saatleri', () => {
  before(() => initEphemeris());

  it('haftanın günü yöneticileri (Keldani sırası)', () => {
    assert.equal(dayRulerOf('2024-06-23'), 'sun'); // Pazar
    assert.equal(dayRulerOf('2024-06-24'), 'moon');
    assert.equal(dayRulerOf('2024-06-22'), 'saturn');
  });

  // Referans: İstanbul 21.06.2024 gün doğumu 05:32, batımı 20:39 (yerel, UTC+3), timeanddate.com.
  it('İstanbul 21 Haziran 2024: gün doğumu/batımı ve 24 saat', () => {
    const r = planetaryHours('2024-06-21', IST, 41.0082, 28.9784);
    assert.ok(r.ok);
    near(r.sunrise, '2024-06-21T02:32:00Z', 3);
    near(r.sunset, '2024-06-21T17:39:00Z', 3);
    assert.equal(r.hours.length, 24);
    assert.equal(r.dayRuler, 'venus'); // Cuma
    assert.equal(r.hours[0]!.ruler, 'venus');
    assert.equal(r.hours[1]!.ruler, 'mercury');
    assert.equal(r.hours[12]!.period, 'night');
    assert.equal(r.hours[0]!.start, r.sunrise);
    assert.equal(r.hours[11]!.end, r.sunset);
    assert.equal(r.hours[23]!.end, r.nextSunrise);
    // Yaz gündüz saati 60 dakikadan uzun, gece saati kısa
    const len = (h: { start: string; end: string }) => (Date.parse(h.end) - Date.parse(h.start)) / MIN;
    assert.ok(len(r.hours[0]!) > 70 && len(r.hours[12]!) < 50);
  });

  it('kutup gecesinde hesaplanamaz (Tromsø, 21 Aralık)', () => {
    const r = planetaryHours('2024-12-21', 'Europe/Oslo', 69.6496, 18.956);
    assert.equal(r.ok, false);
  });
});
