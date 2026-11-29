import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { dailySky, localDayBounds, moonPhaseName, type SkyEvent } from './sky.ts';

const IST = 'Europe/Istanbul';
const MIN = 60_000;

/** Olayın beklenen UTC anına ±tol dakika yakın olduğunu doğrular. */
function near(e: SkyEvent | undefined, utc: string, tolMin: number) {
  assert.ok(e, `olay bulunamadı (${utc})`);
  const diff = Math.abs(Date.parse(e.at) - Date.parse(utc));
  assert.ok(diff <= tolMin * MIN, `${e.at} ≠ ${utc} (${(diff / MIN).toFixed(1)} dk)`);
}

describe('Günlük gökyüzü', () => {
  before(() => initEphemeris());

  // Referans anlar: NASA/USNO ay evresi tabloları ve yayımlanmış efemeris değerleri (2024).
  it('dolunay 23.04.2024 23:49 UTC → İstanbul takviminde 24.04.2024', () => {
    const sky = dailySky('2024-04-24', IST);
    near(sky.events.find((e) => e.kind === 'moonPhase' && e.phase === 'full'), '2024-04-23T23:49:00Z', 3);
    assert.equal(sky.moon.phase, 'full');
    assert.ok(sky.moon.illumination > 0.97);
  });

  it('yeniay (tam güneş tutulması) 08.04.2024 18:21 UTC', () => {
    const sky = dailySky('2024-04-08', IST);
    near(sky.events.find((e) => e.kind === 'moonPhase' && e.phase === 'new'), '2024-04-08T18:21:00Z', 3);
    assert.ok(sky.moon.illumination < 0.03);
  });

  it('Merkür geri harekete geçiş 01.04.2024 22:14 UTC (İstanbul 02.04.2024)', () => {
    const sky = dailySky('2024-04-02', IST);
    const st = sky.events.find((e) => e.kind === 'station' && e.body === 'mercury');
    near(st, '2024-04-01T22:14:00Z', 30); // duruşta hız ~0: an, boylamdan daha az keskin belirlenir
    assert.equal(st?.kind === 'station' && st.direction, 'retrograde');
    assert.equal(sky.bodies.find((b) => b.key === 'mercury')?.retrograde, true);
  });

  it('ilkbahar ekinoksu: Güneş Koç burcuna 20.03.2024 03:06 UTC', () => {
    const sky = dailySky('2024-03-20', IST);
    const ing = sky.events.find((e) => e.kind === 'ingress' && e.body === 'sun');
    near(ing, '2024-03-20T03:06:00Z', 2);
    assert.equal(ing?.kind === 'ingress' && ing.sign, 'aries');
  });

  it('Ay burç değiştirdiğinde olay listesinde yer alır; olaylar gün sınırları içinde ve sıralı', () => {
    // Ay ~2,5 günde bir burç değiştirir: 3 ardışık günde en az bir Ay geçişi olmalı.
    const days = ['2026-11-20', '2026-11-21', '2026-11-22'].map((d) => dailySky(d, IST));
    assert.ok(days.some((s) => s.events.some((e) => e.kind === 'ingress' && e.body === 'moon')));
    for (const s of days) {
      const times = s.events.map((e) => Date.parse(e.at));
      assert.deepEqual(times, [...times].sort((a, b) => a - b));
      for (const t of times) assert.ok(t >= Date.parse(s.dayStartUtc) && t <= Date.parse(s.dayEndUtc));
      assert.equal(s.bodies.length, 10);
    }
  });

  it('yaz saati geçişinde gün 23 saattir (Berlin 31.03.2024)', () => {
    const b = localDayBounds('2024-03-31', 'Europe/Berlin');
    assert.equal(b.end - b.start, 23 * 3_600_000);
    assert.equal(new Date(b.start).toISOString(), '2024-03-30T23:00:00.000Z');
  });

  it('ay evresi adları 45° dilimlere göre', () => {
    assert.equal(moonPhaseName(0), 'new');
    assert.equal(moonPhaseName(350), 'new');
    assert.equal(moonPhaseName(45), 'waxingCrescent');
    assert.equal(moonPhaseName(90), 'firstQuarter');
    assert.equal(moonPhaseName(180), 'full');
    assert.equal(moonPhaseName(270), 'lastQuarter');
    assert.equal(moonPhaseName(315), 'waningCrescent');
  });
});

describe('Günlük gökyüzü ve numeroloji uç noktaları', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const NOW = new Date('2026-11-21T22:30:00Z'); // İstanbul'da 22.11.2026 01:30

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: IST },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => {
          throw new Error('kullanılmıyor');
        },
        apple: async () => {
          throw new Error('kullanılmıyor');
        },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('/v1/sky oturumsuz çalışır; varsayılan gün uygulama saat dilimindeki bugün; hatalı sorgular reddedilir', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/sky' });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().date, '2026-11-22');
    assert.equal(res.json().timeZone, IST);
    const ny = await app.inject({ method: 'GET', url: '/v1/sky?date=2024-04-24&timeZone=America/New_York' });
    assert.equal(ny.json().timeZone, 'America/New_York');
    assert.equal((await app.inject({ method: 'GET', url: '/v1/sky?timeZone=Mars/Olympus' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/sky?date=2024-02-30' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/sky?date=1850-01-01' })).statusCode, 422);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/sky?x=1' })).statusCode, 400);
  });

  it('/v1/moon-calendar oturumsuz; varsayılan bu ay; yıl ve ay birlikte verilir', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/moon-calendar' });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().year, 2026);
    assert.equal(res.json().month, 11);
    assert.equal(res.json().days.length, 30);
    const apr = await app.inject({ method: 'GET', url: '/v1/moon-calendar?year=2024&month=4&timeZone=UTC' });
    assert.equal(apr.json().days.length, 30);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/moon-calendar?year=2024' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/moon-calendar?year=2024&month=13' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/moon-calendar?year=2024&month=4&timeZone=Mars/Olympus' })).statusCode, 400);
  });

  it('/v1/planetary-hours oturumsuz; konum zorunlu; kutup gecesinde 422', async () => {
    const ok = await app.inject({ method: 'GET', url: '/v1/planetary-hours?date=2024-06-21&latitude=41.0082&longitude=28.9784&timeZone=Europe/Istanbul' });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().hours.length, 24);
    assert.equal('ok' in ok.json(), false);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/planetary-hours?latitude=41&longitude=29' })).statusCode, 400);
    const polar = await app.inject({ method: 'GET', url: '/v1/planetary-hours?date=2024-12-21&latitude=69.65&longitude=18.96&timeZone=Europe/Oslo' });
    assert.equal(polar.statusCode, 422);
    assert.equal(polar.json().error, 'NO_SUNRISE');
  });

});
