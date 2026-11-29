import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { InvalidIdTokenError, type IdTokenVerifier } from './oidc.ts';

describe('giriş API uç noktaları', () => {
  let db: Db;
  const sent: Array<{ email: string; code: string }> = [];
  let clock = new Date('2026-11-21T10:00:00Z');

  // Google doğrulayıcısı yerine sahte: "iyi-belge" geçerli, diğerleri geçersiz.
  const fakeGoogle: IdTokenVerifier = async (token) => {
    if (token !== 'iyi-belge-'.padEnd(24, 'x')) throw new InvalidIdTokenError('sahte');
    return { provider: 'google', subject: 'g-42', email: 'mert@example.com', emailVerified: true };
  };
  const rejectAll: IdTokenVerifier = async () => {
    throw new InvalidIdTokenError('kapalı');
  };

  let app: ReturnType<typeof buildApp>;

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false, // sınırın kendisi security.test.ts içinde test edilir
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: {
          sendLoginCode: async (email, code) => {
            if (email.startsWith('gonderilemez')) throw new Error('sağlayıcı hatası');
            sent.push({ email, code });
          },
        },
        google: fakeGoogle,
        apple: rejectAll,
        now: () => clock,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    sent.length = 0;
    clock = new Date(clock.getTime() + 60 * 60_000); // her test için hız sınırını sıfırla
    await db.exec('delete from users; delete from email_login_codes; delete from email_login_events; delete from email_login_locks;');
  });

  const post = (url: string, payload: object, token?: string) =>
    app.inject({ method: 'POST', url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const me = (token?: string) =>
    app.inject({ method: 'GET', url: '/v1/me', headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('e-posta ile tam giriş akışı: kod iste → doğrula → /v1/me → çıkış', async () => {
    const req = await post('/v1/auth/email/request', { email: 'Mert@Example.com' });
    assert.equal(req.statusCode, 202);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.email, 'mert@example.com');

    const ver = await post('/v1/auth/email/verify', { email: 'mert@example.com', code: sent[0]!.code });
    assert.equal(ver.statusCode, 200);
    const { token, user } = ver.json();
    assert.equal(user.email, 'mert@example.com');

    const profile = await me(token);
    assert.equal(profile.statusCode, 200);
    assert.equal(profile.json().id, user.id);

    assert.equal((await post('/v1/auth/logout', {}, token)).statusCode, 204);
    assert.equal((await me(token)).statusCode, 401);
  });

  it('yanlış kod 401 döner', async () => {
    await post('/v1/auth/email/request', { email: 'a@example.com' });
    const wrong = sent[0]!.code === '000000' ? '111111' : '000000';
    const res = await post('/v1/auth/email/verify', { email: 'a@example.com', code: wrong });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error, 'INVALID_CODE');
  });

  it('kod isteme hız sınırı 429 döner', async () => {
    for (let i = 0; i < 3; i++) assert.equal((await post('/v1/auth/email/request', { email: 'b@example.com' })).statusCode, 202);
    const res = await post('/v1/auth/email/request', { email: 'b@example.com' });
    assert.equal(res.statusCode, 429);
  });

  it('adres kilitlenince doğrulama ve kod isteği Türkçe 429 ile reddedilir; aynı adresli Google girişi etkilenmez', async () => {
    const email = 'mert@example.com';
    for (let round = 0; round < 2; round++) {
      await post('/v1/auth/email/request', { email });
      const wrong = sent.at(-1)!.code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) {
        const r = await post('/v1/auth/email/verify', { email, code: wrong });
        assert.equal(r.statusCode, round === 1 && i === 4 ? 429 : 401, `tur ${round} deneme ${i}`);
      }
    }
    const verify = await post('/v1/auth/email/verify', { email, code: '123456' });
    assert.equal(verify.statusCode, 429);
    assert.equal(verify.json().error, 'EMAIL_LOGIN_LOCKED');
    assert.match(verify.json().message, /çok fazla hatalı kod/);
    assert.match(verify.json().message, /Google veya Apple ile giriş bu durumdan etkilenmez/);
    assert.ok(Number(verify.headers['retry-after']) > 0);

    const request = await post('/v1/auth/email/request', { email });
    assert.equal(request.statusCode, 429);
    assert.equal(request.json().error, 'EMAIL_LOGIN_LOCKED');

    // Kilit yalnız e-posta kodu girişini etkiler (sahte Google kimliği aynı adresi taşır).
    assert.equal((await post('/v1/auth/google', { idToken: 'iyi-belge-'.padEnd(24, 'x') })).statusCode, 200);
  });

  it('e-posta sağlayıcısı hata verirse açıklayıcı 503 döner (genel 500 değil)', async () => {
    const r = await post('/v1/auth/email/request', { email: 'gonderilemez@x.co' });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'EMAIL_UNAVAILABLE');
  });

  it('geçersiz e-posta 400 döner', async () => {
    assert.equal((await post('/v1/auth/email/request', { email: 'gecersiz' })).statusCode, 400);
  });

  it('Google ile giriş ve aynı e-postayla e-posta girişi aynı hesaba düşer', async () => {
    const g = await post('/v1/auth/google', { idToken: 'iyi-belge-'.padEnd(24, 'x') });
    assert.equal(g.statusCode, 200);

    await post('/v1/auth/email/request', { email: 'mert@example.com' });
    const e = await post('/v1/auth/email/verify', { email: 'mert@example.com', code: sent[0]!.code });
    assert.equal(e.json().user.id, g.json().user.id);
  });

  it('geçersiz Google/Apple belgesi 401 döner, ayrıntı sızdırmaz', async () => {
    const g = await post('/v1/auth/google', { idToken: 'kotu-belge-'.padEnd(24, 'y') });
    assert.equal(g.statusCode, 401);
    assert.deepEqual(g.json(), { error: 'INVALID_TOKEN', message: 'Giriş doğrulanamadı.' });
    assert.equal((await post('/v1/auth/apple', { idToken: 'herhangi-bir-belge-123', nonce: 'gecerli-bicimde-deger-1' })).statusCode, 401);
  });

  it('oturumsuz veya bozuk anahtarla /v1/me 401 döner', async () => {
    assert.equal((await me()).statusCode, 401);
    assert.equal((await me('a'.repeat(43))).statusCode, 401);
  });
});
