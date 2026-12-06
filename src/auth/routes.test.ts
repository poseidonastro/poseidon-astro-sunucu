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

  describe('"Beni hatırla" (06.12.2026)', () => {
    const DAY = 24 * 60 * 60_000;
    const login = async (email: string, extra: object = {}) => {
      assert.equal((await post('/v1/auth/email/request', { email })).statusCode, 202);
      const res = await post('/v1/auth/email/verify', { email, code: sent.at(-1)!.code, ...extra });
      assert.equal(res.statusCode, 200, res.body);
      return res.json().token as string;
    };
    const lastSession = async () =>
      (await db.query<{ expires_at: Date | string; created_at: Date | string; sliding_days: number | null }>(
        'select expires_at, created_at, sliding_days from sessions order by id desc limit 1',
      )).rows[0]!;
    const lifetimeDays = (s: { expires_at: Date | string; created_at: Date | string }) =>
      (new Date(s.expires_at).getTime() - new Date(s.created_at).getTime()) / DAY;

    it('remember=true: 90 gün', async () => {
      await login('h1@example.com', { remember: true });
      const s = await lastSession();
      assert.equal(lifetimeDays(s), 90);
      assert.equal(s.sliding_days, 90);
    });

    it('remember=false: 30 gün, sabit (bugünkü davranış); süresi dolunca 401', async () => {
      const token = await login('h2@example.com', { remember: false });
      const s = await lastSession();
      assert.equal(lifetimeDays(s), 30);
      assert.equal(s.sliding_days, null);
      clock = new Date(clock.getTime() + 20 * DAY);
      assert.equal((await me(token)).statusCode, 200);
      assert.equal(new Date((await lastSession()).expires_at).getTime(), new Date(s.expires_at).getTime(), 'sabit oturum uzamaz');
      clock = new Date(clock.getTime() + 10 * DAY);
      assert.equal((await me(token)).statusCode, 401);
    });

    it('eski istemci (remember yok): ilk süre bugünkü gibi 30 gün; kullanıldıkça uzar', async () => {
      const token = await login('h3@example.com');
      const s = await lastSession();
      assert.equal(lifetimeDays(s), 30);
      assert.equal(s.sliding_days, 30);
      clock = new Date(clock.getTime() + 20 * DAY);
      assert.equal((await me(token)).statusCode, 200);
      assert.equal(new Date((await lastSession()).expires_at).getTime(), clock.getTime() + 30 * DAY);
      clock = new Date(clock.getTime() + 25 * DAY); // ilk 30 günü aştı, son kullanımdan 25 gün sonra hâlâ geçerli
      assert.equal((await me(token)).statusCode, 200);
      clock = new Date(clock.getTime() + 31 * DAY); // son kullanımdan 30 günden uzun süre sonra
      assert.equal((await me(token)).statusCode, 401);
    });

    it('remember=true oturum açılıştan 90 gün sonra yeniden kod ister (kullanıcı kararı: 3 ayda bir); 89. gün geçerli, 91. gün 401', async () => {
      const token = await login('h4@example.com', { remember: true });
      clock = new Date(clock.getTime() + 60 * DAY);
      assert.equal((await me(token)).statusCode, 200);
      clock = new Date(clock.getTime() + 29 * DAY); // 89. gün
      assert.equal((await me(token)).statusCode, 200);
      assert.ok(lifetimeDays(await lastSession()) <= 90, 'kayan uzatma sınırı aşmaz');
      clock = new Date(clock.getTime() + 2 * DAY); // 91. gün
      assert.equal((await me(token)).statusCode, 401);
    });

    it('eski istemcinin kayan oturumu da açılıştan 90 gün sonra sona erer', async () => {
      const token = await login('h7@example.com');
      for (let d = 0; d < 80; d += 20) { clock = new Date(clock.getTime() + 20 * DAY); assert.equal((await me(token)).statusCode, 200); } // 20, 40, 60, 80. gün
      clock = new Date(clock.getTime() + 9 * DAY); // 89. gün
      assert.equal((await me(token)).statusCode, 200);
      assert.ok(lifetimeDays(await lastSession()) <= 90);
      clock = new Date(clock.getTime() + 2 * DAY); // 91. gün
      assert.equal((await me(token)).statusCode, 401);
    });

    it('remember boolean değilse 400; Google girişi de remember alır', async () => {
      await post('/v1/auth/email/request', { email: 'h5@example.com' });
      const bad = await post('/v1/auth/email/verify', { email: 'h5@example.com', code: sent.at(-1)!.code, remember: 'evet' });
      assert.equal(bad.statusCode, 400);
      assert.equal((await post('/v1/auth/google', { idToken: 'iyi-belge-'.padEnd(24, 'x'), remember: true })).statusCode, 200);
      assert.equal(lifetimeDays(await lastSession()), 90);
      assert.equal((await post('/v1/auth/google', { idToken: 'iyi-belge-'.padEnd(24, 'x') })).statusCode, 200);
      assert.equal(lifetimeDays(await lastSession()), 30);
    });

    it('çıkıştan sonra "Beni hatırla" anahtarı geçersizdir', async () => {
      const token = await login('h6@example.com', { remember: true });
      assert.equal((await me(token)).statusCode, 200);
      assert.equal((await post('/v1/auth/logout', {}, token)).statusCode, 204);
      assert.equal((await me(token)).statusCode, 401);
    });

    it('tüm cihazlardan çıkış: kullanıcının bütün oturumları geçersiz olur, başka kullanıcınınki etkilenmez; oturumsuz 401', async () => {
      const phone = await login('h7@example.com', { remember: true });
      const web = await login('h7@example.com', { remember: false });
      const old = await login('h7@example.com');
      const other = await login('baska@example.com', { remember: true });
      assert.equal((await post('/v1/auth/logout-all', {})).statusCode, 401);
      assert.equal((await post('/v1/auth/logout-all', {}, web)).statusCode, 204);
      for (const t of [phone, web, old]) assert.equal((await me(t)).statusCode, 401);
      assert.equal((await me(other)).statusCode, 200);
      assert.equal((await post('/v1/auth/logout-all', {}, phone)).statusCode, 401);
    });
  });
});
