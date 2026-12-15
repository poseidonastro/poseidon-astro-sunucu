import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp, SERVICE_NAME } from './app.ts';

describe('API', () => {
  const app = buildApp({
    config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
  });
  // Hata işleyiciyi JSON gövde ayrıştırmasıyla denemek için yalnız teste ait uç (oturumsuz uygulamada gövde alan uç yok).
  app.post('/test/govde', async () => ({ ok: true }));

  before(async () => {
    await app.ready();
  });
  after(async () => {
    await app.close();
  });

  it('GET /health çalışır', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { status: 'ok', service: SERVICE_NAME, version: '0.1.0' });
  });

  it('GET /v1/config yalnız güncelleme bilgisini döner', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/config' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { guncelleme: { enAzSurum: { android: 0, ios: 0 }, magaza: { ios: null }, sonSurum: { android: { yapi: 0, metin: null }, ios: { yapi: 0, metin: null } } } });
  });

  it('bilinmeyen adres Türkçe 404 döner', async () => {
    const res = await app.inject({ method: 'GET', url: '/yok' });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error, 'NOT_FOUND');
  });

  it('bozuk JSON gövdesini Türkçe 400 ile reddeder (hata işleyici)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/test/govde',
      headers: { 'content-type': 'application/json' },
      payload: '{"date": ',
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.json(), { error: 'BAD_REQUEST', message: 'İstek işlenemedi.' });
  });
});
