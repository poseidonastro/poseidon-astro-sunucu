import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp, SERVICE_NAME } from './app.ts';

// 2026-11-20 22:30 UTC = İstanbul'da 21 Kasım 2026, 01:30
const FIXED_NOW = new Date(Date.UTC(2026, 10, 20, 22, 30));

describe('API', () => {
  const app = buildApp({
    config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
    now: () => FIXED_NOW,
  });

  before(async () => {
    await app.ready();
  });
  after(async () => {
    await app.close();
  });

  const validate = (payload: unknown) =>
    app.inject({ method: 'POST', url: '/v1/rectification/event-dates/validate', payload: payload as object });

  it('GET /health çalışır', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { status: 'ok', service: SERVICE_NAME, version: '0.1.0' });
  });

  it('bilinmeyen adres Türkçe 404 döner', async () => {
    const res = await app.inject({ method: 'GET', url: '/yok' });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error, 'NOT_FOUND');
  });

  it('tam tarihi kabul eder', async () => {
    const res = await validate({ date: '14.03.2015' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { valid: true, date: '2015-03-14' });
  });

  it('yalnızca ay ve yıl girişini 422 ile reddeder', async () => {
    const res = await validate({ date: '03.2015' });
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().code, 'PARTIAL_DATE');
  });

  it('İstanbul saatine göre bugünü kabul eder, yarını reddeder', async () => {
    // UTC'de hâlâ 20 Kasım ama İstanbul'da 21 Kasım
    assert.equal((await validate({ date: '21.11.2026' })).statusCode, 200);
    const tomorrow = await validate({ date: '22.11.2026' });
    assert.equal(tomorrow.statusCode, 422);
    assert.equal(tomorrow.json().code, 'TOO_LATE');
  });

  it('1900 öncesini reddeder', async () => {
    const res = await validate({ date: '31.12.1899' });
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().code, 'TOO_EARLY');
  });

  it('bozuk JSON gövdesini Türkçe 400 ile reddeder (hata işleyici)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/rectification/event-dates/validate',
      headers: { 'content-type': 'application/json' },
      payload: '{"date": ',
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.json(), { error: 'BAD_REQUEST', message: 'İstek işlenemedi.' });
  });

  it('hatalı gövdeyi 400 ile reddeder', async () => {
    for (const payload of [{}, { date: 2015 }, { tarih: '14.03.2015' }]) {
      const res = await validate(payload);
      assert.equal(res.statusCode, 400, JSON.stringify(payload));
      assert.equal(res.json().code, 'INVALID_BODY');
    }
  });
});
