import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { createReviewLogin, REVIEW_MAX_FAILURES, reviewLoginFromEnv } from './review-login.ts';

/** K82-A: mağaza inceleme hesabı — tek adres, sunucu ortamındaki sabit kod, kaba kuvvete karşı kilit. */
describe('inceleme hesabı (K82-A)', () => {
  it('yapılandırma: ikisi de boşsa kapalı; yalnız biri ya da 6 hane olmayan kod başlatma hatası', () => {
    assert.equal(reviewLoginFromEnv(undefined, undefined), null);
    assert.throws(() => reviewLoginFromEnv('inceleme@example.com', undefined));
    assert.throws(() => reviewLoginFromEnv(undefined, '123456'));
    assert.throws(() => reviewLoginFromEnv('inceleme@example.com', '12345'));
  });

  it('yalnız inceleme adresi eşleşir (harf ve boşluk farkı gözetmez); yanlış kodlar sayılır ve sınırda kilitlenir', () => {
    const r = createReviewLogin('Inceleme@Example.com', '246810', 3);
    assert.equal(r.isReviewEmail(' inceleme@example.com '), true);
    assert.equal(r.isReviewEmail('baska@example.com'), false);
    assert.equal(r.verify('246810'), true);
    assert.equal(r.verify('000000'), false);
    assert.equal(r.verify('111111'), false);
    assert.equal(r.locked(), false);
    assert.equal(r.verify('222222'), false);
    assert.equal(r.locked(), true);
    // Kilitliyken doğru kod da kabul edilmez
    assert.equal(r.verify('246810'), false);
    assert.equal(REVIEW_MAX_FAILURES, 10);
  });

  describe('uç noktalar', () => {
    let db: Db;
    let app: ReturnType<typeof buildApp>;
    const sent: string[] = [];

    before(async () => {
      db = await createTestDb();
      app = buildApp({
        config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
        rateLimit: false,
        auth: {
          db,
          secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
          sessionTtlDays: 30,
          emailSender: { sendLoginCode: async (email: string) => { sent.push(email); } },
          google: async () => { throw new Error('kullanılmıyor'); },
          apple: async () => { throw new Error('kullanılmıyor'); },
          now: () => new Date('2026-11-27T10:00:00Z'),
          review: createReviewLogin('inceleme@example.com', '135790'),
        },
      });
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });

    it('inceleme adresine e-posta gönderilmez; sabit kodla oturum açılır; yanlış kod 401', async () => {
      assert.equal((await post('/v1/auth/email/request', { email: 'inceleme@example.com' })).statusCode, 202);
      assert.deepEqual(sent, []);
      assert.equal((await post('/v1/auth/email/verify', { email: 'inceleme@example.com', code: '000000' })).statusCode, 401);
      const ok = await post('/v1/auth/email/verify', { email: 'inceleme@example.com', code: '135790' });
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.json().user.email, 'inceleme@example.com');
      // Kod tek kullanımlık değildir: inceleme ekibi tekrar girebilir
      assert.equal((await post('/v1/auth/email/verify', { email: 'inceleme@example.com', code: '135790' })).statusCode, 200);
    });

    it('sabit kod başka adreste geçmez; diğer adresler normal e-posta akışında kalır', async () => {
      assert.equal((await post('/v1/auth/email/verify', { email: 'baska@example.com', code: '135790' })).statusCode, 401);
      assert.equal((await post('/v1/auth/email/request', { email: 'baska@example.com' })).statusCode, 202);
      assert.deepEqual(sent, ['baska@example.com']);
    });
  });
});
