import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from './app.ts';
import { createTestDb } from './db/testing.ts';
import type { Db } from './db/types.ts';
import { RATE_LIMITED_MESSAGE } from './security.ts';

const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
const NOW = new Date('2026-11-21T10:00:00Z');

function makeApp(db: Db, trustProxyHops = 0) {
  return buildApp({
    config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
    rateLimit: { max: 3, authMax: 2 },
    trustProxyHops,
    auth: {
      db,
      secret: SECRET,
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
}

describe('Güvenlik: başlıklar ve istek sınırı', () => {
  let db: Db;
  let n = 0;
  const codeRequest = (app: ReturnType<typeof makeApp>, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/v1/auth/email/request', payload: { email: `k${n++}@x.co` }, headers });
  const validate = (app: ReturnType<typeof makeApp>, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/v1/rectification/event-dates/validate', payload: { date: '14.03.2015' }, headers });

  before(async () => {
    db = await createTestDb();
  });
  after(async () => {
    await db.close();
  });

  it('güvenlik başlıklarını gönderir; CORS izni vermez', async () => {
    const app = makeApp(db);
    const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://kotu-site.example' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['content-security-policy'], "default-src 'none';frame-ancestors 'none'");
    assert.match(String(res.headers['strict-transport-security']), /max-age=\d+/);
    assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    await app.close();
  });

  it('CORS: yalnızca listelenen kaynağa izin verilir, diğerine başlık yok', async () => {
    const app = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, corsOrigins: ['http://127.0.0.1:8081'] });
    const ok = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'http://127.0.0.1:8081', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } });
    assert.equal(ok.headers['access-control-allow-origin'], 'http://127.0.0.1:8081');
    assert.match(String(ok.headers['access-control-allow-headers']), /authorization/);
    const bad = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://kotu-site.example' } });
    assert.equal(bad.headers['access-control-allow-origin'], undefined);
    await app.close();
  });

  it('sınır aşılınca Türkçe 429 ve Retry-After döner; /health muaftır', async () => {
    const app = makeApp(db);
    for (let i = 0; i < 3; i++) assert.equal((await validate(app)).statusCode, 200);
    const res = await validate(app);
    assert.equal(res.statusCode, 429);
    assert.equal(res.json().error, 'RATE_LIMITED');
    assert.equal(res.json().message, RATE_LIMITED_MESSAGE);
    assert.ok(Number(res.headers['retry-after']) > 0);
    for (let i = 0; i < 5; i++) assert.equal((await app.inject({ method: 'GET', url: '/health' })).statusCode, 200);
    await app.close();
  });

  it('giriş istekleri ayrı ve daha sıkı sayaçtadır', async () => {
    const app = makeApp(db);
    assert.equal((await codeRequest(app)).statusCode, 202);
    assert.equal((await codeRequest(app)).statusCode, 202);
    assert.equal((await codeRequest(app)).statusCode, 429);
    // Genel sayaç giriş denemelerinden etkilenmez
    assert.equal((await validate(app)).statusCode, 200);
    await app.close();
  });

  it('yüzde kodlu/farklı yazılmış giriş adresi de giriş sayacına düşer (rota şablonuyla sınıflandırma)', async () => {
    const app = makeApp(db);
    const encoded = (url: string) => app.inject({ method: 'POST', url, payload: { email: `k${n++}@x.co` } });
    // Yüzde kodlu adres gerçekten giriş rotasına ulaşır (202) ve giriş sayacını tüketir
    assert.equal((await encoded('/v1/%61uth/email/request')).statusCode, 202);
    assert.equal((await encoded('/v1/auth/email/%72equest')).statusCode, 202);
    const third = await encoded('/v1/%61uth/email/request');
    assert.equal(third.statusCode, 429, 'giriş sınırı (2) yüzde kodlu adresle aşılamaz');
    assert.equal((await codeRequest(app)).statusCode, 429);
    // Genel sayaç (3) bu isteklerden etkilenmedi
    for (let i = 0; i < 3; i++) assert.equal((await validate(app)).statusCode, 200);
    await app.close();
  });

  it('vekil yokken X-Forwarded-For ile sınır aşılamaz; 1 vekil tanımlıyken istemci IP\'si kullanılır', async () => {
    const direct = makeApp(db, 0);
    for (let i = 0; i < 3; i++) await validate(direct, { 'x-forwarded-for': `203.0.113.${i}` });
    assert.equal((await validate(direct, { 'x-forwarded-for': '203.0.113.99' })).statusCode, 429);
    await direct.close();

    const proxied = makeApp(db, 1);
    for (let i = 0; i < 3; i++) await validate(proxied, { 'x-forwarded-for': '198.51.100.1' });
    assert.equal((await validate(proxied, { 'x-forwarded-for': '198.51.100.1' })).statusCode, 429);
    assert.equal((await validate(proxied, { 'x-forwarded-for': '198.51.100.2' })).statusCode, 200);
    await proxied.close();
  });
});
