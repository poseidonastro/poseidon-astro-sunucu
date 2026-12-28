import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import {
  EMAIL_CODE_DAILY_LIMIT,
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_CODE_RATE_LIMIT,
  EMAIL_CODE_TTL_MS,
  EMAIL_FAIL_DAILY_LIMIT,
  EMAIL_FAIL_HOURLY_LIMIT,
  EmailLoginLockedError,
  RateLimitedError,
  purgeEmailLoginGuards,
  requestEmailCode,
  verifyEmailCode,
} from './email-codes.ts';
import { DEFAULT_SESSION_MAX_DAYS, createSession, resolveSession, revokeAllSessions, revokeSession } from './sessions.ts';
import { findExistingUserByEmail, findOrCreateUser } from './users.ts';

const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
const T0 = new Date('2026-11-21T10:00:00Z');
const plus = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;

describe('kimlik doğrulama (alan katmanı)', () => {
  let db: Db;
  before(async () => {
    db = await createTestDb();
  });
  after(async () => {
    await db.close();
  });
  beforeEach(async () => {
    await db.exec('delete from users; delete from email_login_codes; delete from email_login_events; delete from email_login_locks;');
  });

  describe('oturumlar', () => {
    it('oturum açar, çözer, iptal eder; veritabanında anahtarın kendisi tutulmaz', async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'a@b.co', email: 'a@b.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 30);
      assert.match(token, /^[A-Za-z0-9_-]{43}$/);

      const stored = await db.query<{ token_hash: string }>('select token_hash from sessions');
      assert.notEqual(stored.rows[0]!.token_hash, token);

      assert.equal((await resolveSession(db, token, plus(MIN)))?.publicId, u.publicId);
      await revokeSession(db, token, plus(2 * MIN));
      assert.equal(await resolveSession(db, token, plus(3 * MIN)), null);
    });

    it('süresi dolmuş oturumu ve silinmiş kullanıcının oturumunu kabul etmez', async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'c@d.co', email: 'c@d.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 1);
      assert.equal(await resolveSession(db, token, plus(25 * 60 * MIN)), null);

      const token2 = await createSession(db, u.userId, T0, 30);
      await db.query('update users set deleted_at = $2 where id = $1', [u.userId, T0]);
      assert.equal(await resolveSession(db, token2, plus(MIN)), null);
    });

    // "Beni hatırla" (06.12.2026): kayan oturum, en çok günde bir yazma; sabit oturum uzamaz; tüm cihazlardan çıkış.
    const DAY = 24 * 60 * MIN;
    const expiresOf = async (userId: string) =>
      new Date((await db.query<{ expires_at: Date | string }>('select expires_at from sessions where user_id = $1 order by id desc limit 1', [userId])).rows[0]!.expires_at).getTime();

    it('kayan oturum kullanıldıkça uzar; bitiş en çok günde bir yazılır; açılıştan maxDays (90) günü hiçbir zaman aşmaz', async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'k@y.co', email: 'k@y.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 30, { sliding: true, maxDays: 90 });
      assert.equal(await expiresOf(u.userId), T0.getTime() + 30 * DAY);

      // 1 günden az sonra: geçerli, ama bitiş yazılmaz
      assert.ok(await resolveSession(db, token, plus(23 * 60 * MIN), 90));
      assert.equal(await expiresOf(u.userId), T0.getTime() + 30 * DAY);
      // 1 gün sonra: bitiş "şimdi + 30 gün" olur
      assert.ok(await resolveSession(db, token, plus(DAY), 90));
      assert.equal(await expiresOf(u.userId), T0.getTime() + 31 * DAY);
      // aynı gün içinde yeniden kullanım: yazma yok
      assert.ok(await resolveSession(db, token, plus(DAY + 12 * 60 * MIN), 90));
      assert.equal(await expiresOf(u.userId), T0.getTime() + 31 * DAY);

      // Düzenli kullanımda uzar, ama mutlak sınırı (açılış + 90 gün) aşmaz (kullanıcı kararı 06.12.2026)
      assert.ok(await resolveSession(db, token, plus(25 * DAY), 90));
      assert.ok(await resolveSession(db, token, plus(50 * DAY), 90));
      assert.ok(await resolveSession(db, token, plus(75 * DAY), 90));
      assert.equal(await expiresOf(u.userId), T0.getTime() + 90 * DAY);
      assert.ok(await resolveSession(db, token, plus(89 * DAY), 90), '89. gün geçerli');
      assert.equal(await expiresOf(u.userId), T0.getTime() + 90 * DAY);
      assert.equal(await resolveSession(db, token, plus(91 * DAY), 90), null, '91. gün reddedilir');
    });

    it('uzun pencere verilse de oturum açılıştan maxDays (90) gün sonra reddedilir', async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'm@y.co', email: 'm@y.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 180, { sliding: true, maxDays: 90 });
      assert.equal(await expiresOf(u.userId), T0.getTime() + 90 * DAY);
      assert.ok(await resolveSession(db, token, plus(89 * DAY), 90));
      assert.equal(await resolveSession(db, token, plus(91 * DAY), 90), null);
      // Sınır parametreyle değiştirilebilir (SESSION_MAX_DAYS)
      const t2 = await createSession(db, u.userId, T0, 180, { sliding: true, maxDays: 120 });
      assert.ok(await resolveSession(db, t2, plus(100 * DAY), 120));
      assert.equal(await resolveSession(db, t2, plus(100 * DAY), 90), null);
    });

    it('sabit oturum kullanılınca uzamaz; süresi dolunca reddedilir', async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 's@b.co', email: 's@b.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 30);
      assert.ok(await resolveSession(db, token, plus(10 * DAY)));
      assert.equal(await expiresOf(u.userId), T0.getTime() + 30 * DAY);
      assert.ok(await resolveSession(db, token, plus(30 * DAY - MIN)));
      assert.equal(await resolveSession(db, token, plus(30 * DAY)), null);
    });

    it('çıkış yapılmış kayan oturum uzatılmaz ve reddedilir', async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'r@b.co', email: 'r@b.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 180, { sliding: true, maxDays: 90 });
      await revokeSession(db, token, plus(MIN));
      assert.equal(await resolveSession(db, token, plus(2 * DAY)), null);
      assert.equal(await expiresOf(u.userId), T0.getTime() + 90 * DAY);
    });

    it('varsayılan üst sınır pratikte süresizdir (kullanıcı kararı 28.12.2026: "oturum sürekli açık kalsın")', async () => {
      assert.equal(DEFAULT_SESSION_MAX_DAYS, 36500);
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'z@s.co', email: 'z@s.co', emailVerified: true });
      const token = await createSession(db, u.userId, T0, 36500);
      assert.equal(await expiresOf(u.userId), T0.getTime() + 36500 * DAY);
      assert.ok(await resolveSession(db, token, plus(400 * DAY)), '400. gün geçerli');
      assert.ok(await resolveSession(db, token, plus(3650 * DAY)), '10. yıl geçerli');
      await revokeSession(db, token, plus(3651 * DAY));
      assert.equal(await resolveSession(db, token, plus(3652 * DAY)), null, 'çıkıştan sonra reddedilir');
    });

    it('tüm cihazlardan çıkış yalnız o kullanıcının bütün oturumlarını iptal eder', async () => {
      const a = await findOrCreateUser(db, { provider: 'email', subject: 'a@c.co', email: 'a@c.co', emailVerified: true });
      const b = await findOrCreateUser(db, { provider: 'email', subject: 'b@c.co', email: 'b@c.co', emailVerified: true });
      const tokensA = [
        await createSession(db, a.userId, T0, 30),
        await createSession(db, a.userId, T0, 180, { sliding: true }),
        await createSession(db, a.userId, T0, 30, { sliding: true }),
      ];
      const tokenB = await createSession(db, b.userId, T0, 30);
      assert.equal(await revokeAllSessions(db, a.userId, plus(MIN)), 3);
      for (const t of tokensA) assert.equal(await resolveSession(db, t, plus(2 * MIN)), null);
      assert.equal((await resolveSession(db, tokenB, plus(2 * MIN)))?.publicId, b.publicId);
      assert.equal(await revokeAllSessions(db, a.userId, plus(3 * MIN)), 0);
    });

    it('biçimi bozuk anahtarı veritabanına sormadan reddeder', async () => {
      assert.equal(await resolveSession(db, "x' or 1=1 --", T0), null);
    });
  });

  describe('e-posta kodları', () => {
    it('doğru kod bir kez kabul edilir (tek kullanımlık)', async () => {
      const code = await requestEmailCode(db, ' Kisi@Ornek.com ', T0, SECRET);
      assert.match(code, /^\d{6}$/);
      assert.equal(await verifyEmailCode(db, 'kisi@ornek.com', code, plus(MIN), SECRET), true);
      assert.equal(await verifyEmailCode(db, 'kisi@ornek.com', code, plus(MIN), SECRET), false);
    });

    it('kod veritabanında açık metin olarak tutulmaz', async () => {
      const code = await requestEmailCode(db, 'k@o.com', T0, SECRET);
      const { rows } = await db.query<{ code_hash: string }>('select code_hash from email_login_codes');
      assert.ok(!rows[0]!.code_hash.includes(code));
    });

    it('süresi geçen kod reddedilir', async () => {
      const code = await requestEmailCode(db, 'k@o.com', T0, SECRET);
      assert.equal(await verifyEmailCode(db, 'k@o.com', code, plus(EMAIL_CODE_TTL_MS + 1), SECRET), false);
    });

    it(`${EMAIL_CODE_MAX_ATTEMPTS} yanlış denemeden sonra doğru kod da reddedilir`, async () => {
      const code = await requestEmailCode(db, 'k@o.com', T0, SECRET);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < EMAIL_CODE_MAX_ATTEMPTS; i++) {
        assert.equal(await verifyEmailCode(db, 'k@o.com', wrong, plus(MIN), SECRET), false);
      }
      assert.equal(await verifyEmailCode(db, 'k@o.com', code, plus(MIN), SECRET), false);
    });

    it('farklı gizli anahtarla üretilmiş kodu kabul etmez', async () => {
      const code = await requestEmailCode(db, 'k@o.com', T0, SECRET);
      assert.equal(await verifyEmailCode(db, 'k@o.com', code, plus(MIN), `${SECRET}-baska`), false);
    });

    it(`15 dakikada en fazla ${EMAIL_CODE_RATE_LIMIT} kod gönderilir`, async () => {
      for (let i = 0; i < EMAIL_CODE_RATE_LIMIT; i++) await requestEmailCode(db, 'k@o.com', plus(i * MIN), SECRET);
      await assert.rejects(requestEmailCode(db, 'k@o.com', plus(5 * MIN), SECRET), RateLimitedError);
      await requestEmailCode(db, 'k@o.com', plus(20 * MIN), SECRET);
    });
  });

  describe('e-posta kodu kaba kuvvet koruması (denetim 29.11.2026, bulgu 1)', () => {
    const HOUR = 60 * MIN;
    const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');

    /** Adrese `n` yanlış deneme yapar; her 5 denemede yeni kod ister. Son kodu döner. */
    async function fail(email: string, n: number, at: Date): Promise<string> {
      let code = '';
      for (let i = 0; i < n; i++) {
        if (i % EMAIL_CODE_MAX_ATTEMPTS === 0) code = await requestEmailCode(db, email, new Date(at.getTime() + i), SECRET);
        assert.equal(await verifyEmailCode(db, email, wrongFor(code), new Date(at.getTime() + i), SECRET), false);
      }
      return code;
    }

    it(`saatte ${EMAIL_FAIL_HOURLY_LIMIT} hatada adres kilitlenir; kilitliyken doğru kod ve kod isteği reddedilir; 1 saat sonra açılır`, async () => {
      const email = 'kurban@ornek.com';
      const code = await fail(email, EMAIL_FAIL_HOURLY_LIMIT - 1, T0);
      // 10. hata kilidi tetikler ve kilit hatası döner
      await assert.rejects(verifyEmailCode(db, email, wrongFor(code), plus(1000), SECRET), EmailLoginLockedError);
      // Kilitliyken yeni kod istenemez, doğru kod da kabul edilmez
      await assert.rejects(requestEmailCode(db, email, plus(2 * MIN), SECRET), (err: unknown) => {
        assert.ok(err instanceof EmailLoginLockedError);
        assert.match(err.message, /Google veya Apple ile giriş bu durumdan etkilenmez/);
        assert.ok(err.retryAfterSeconds > 0 && err.retryAfterSeconds <= 3600);
        return true;
      });
      await assert.rejects(verifyEmailCode(db, email, code, plus(2 * MIN), SECRET), EmailLoginLockedError);
      // Başka adres etkilenmez
      const other = await requestEmailCode(db, 'baska@ornek.com', plus(2 * MIN), SECRET);
      assert.equal(await verifyEmailCode(db, 'baska@ornek.com', other, plus(2 * MIN), SECRET), true);
      // Süre dolunca açılır ve giriş yapılabilir
      const fresh = await requestEmailCode(db, email, plus(HOUR + 2 * MIN), SECRET);
      assert.equal(await verifyEmailCode(db, email, fresh, plus(HOUR + 3 * MIN), SECRET), true);
    });

    it(`24 saatte ${EMAIL_FAIL_DAILY_LIMIT} hatada adres 24 saat kilitlenir`, async () => {
      const email = 'gunluk@ornek.com';
      await fail(email, EMAIL_FAIL_HOURLY_LIMIT - 1, T0);
      await assert.rejects(fail(email, 1, plus(MIN)), EmailLoginLockedError); // 10. hata: 1 saat kilit
      const code = await fail(email, EMAIL_FAIL_HOURLY_LIMIT - 1, plus(2 * HOUR));
      // 20. hata (24 saat içinde): 24 saat kilit
      await assert.rejects(verifyEmailCode(db, email, wrongFor(code), plus(2 * HOUR + MIN), SECRET), (err: unknown) => {
        assert.ok(err instanceof EmailLoginLockedError);
        assert.ok(err.retryAfterSeconds > 23 * 3600);
        assert.match(err.message, /saat/);
        return true;
      });
      await assert.rejects(requestEmailCode(db, email, plus(20 * HOUR), SECRET), EmailLoginLockedError);
      const fresh = await requestEmailCode(db, email, plus(26 * HOUR + 2 * MIN), SECRET);
      assert.equal(await verifyEmailCode(db, email, fresh, plus(26 * HOUR + 3 * MIN), SECRET), true);
    });

    it('hata sayacı kodlardan bağımsızdır: yeni kod istemek sayacı sıfırlamaz; başarılı giriş sıfırlar', async () => {
      const email = 'sayac@ornek.com';
      await fail(email, EMAIL_FAIL_HOURLY_LIMIT - 1, T0);
      const ok = await requestEmailCode(db, email, plus(20 * MIN), SECRET);
      assert.equal(await verifyEmailCode(db, email, ok, plus(20 * MIN), SECRET), true); // sayaç sıfırlandı
      // Sıfırlandığı için 9 yeni hata daha kilitlemez
      await fail(email, EMAIL_FAIL_HOURLY_LIMIT - 1, plus(40 * MIN));
      const again = await requestEmailCode(db, email, plus(56 * MIN), SECRET);
      assert.equal(await verifyEmailCode(db, email, again, plus(56 * MIN), SECRET), true);

      // Sıfırlama olmadan: yeni kod istense de 10. hata kilitler
      const email2 = 'sayac2@ornek.com';
      await fail(email2, EMAIL_FAIL_HOURLY_LIMIT - 1, T0);
      const c = await requestEmailCode(db, email2, plus(20 * MIN), SECRET);
      await assert.rejects(verifyEmailCode(db, email2, wrongFor(c), plus(20 * MIN), SECRET), EmailLoginLockedError);
    });

    it(`24 saatte en fazla ${EMAIL_CODE_DAILY_LIMIT} kod istenebilir; pencere kayınca yeniden istenebilir`, async () => {
      const email = 'istek@ornek.com';
      for (let i = 0; i < EMAIL_CODE_DAILY_LIMIT; i++) await requestEmailCode(db, email, plus(i * 20 * MIN), SECRET);
      await assert.rejects(requestEmailCode(db, email, plus(EMAIL_CODE_DAILY_LIMIT * 20 * MIN), SECRET), (err: unknown) => {
        assert.ok(err instanceof RateLimitedError);
        assert.match(err.message, /son 24 saatte/);
        return true;
      });
      // Kullanılmış/süresi geçmiş kodlar bakım işinde silinse de günlük sayaç korunur
      await db.exec('delete from email_login_codes');
      await assert.rejects(requestEmailCode(db, email, plus(EMAIL_CODE_DAILY_LIMIT * 20 * MIN), SECRET), RateLimitedError);
      // İlk istek 24 saat dışına çıkınca bir hak açılır
      await requestEmailCode(db, email, plus(24 * HOUR + MIN), SECRET);
    });

    it('sayaç tablolarında e-posta açık metin tutulmaz; bakım temizliği eski kayıtları siler', async () => {
      await fail('gizli@ornek.com', EMAIL_FAIL_HOURLY_LIMIT - 1, T0);
      await assert.rejects(fail('gizli@ornek.com', 1, plus(MIN)), EmailLoginLockedError);
      const ev = await db.query<{ email_key: string }>('select email_key from email_login_events');
      const lk = await db.query<{ email_key: string }>('select email_key from email_login_locks');
      assert.ok(ev.rows.length > 0 && lk.rows.length === 1);
      for (const r of [...ev.rows, ...lk.rows]) assert.match(r.email_key, /^[0-9a-f]{64}$/);
      await purgeEmailLoginGuards(db, plus(25 * HOUR));
      assert.equal((await db.query('select 1 from email_login_events')).rows.length, 0);
      assert.equal((await db.query('select 1 from email_login_locks')).rows.length, 0);
    });
  });

  describe('mevcut hesabı bulma (hesap silme sayfası; bulgu 3)', () => {
    it('yeni hesap açmaz; e-posta kimliği, hesap e-postası ve Google/Apple kimlik e-postasıyla eşleşir', async () => {
      assert.equal(await findExistingUserByEmail(db, 'yok@ornek.com'), 'not_found');
      assert.equal((await db.query('select 1 from users')).rows.length, 0, 'arama yeni hesap açmadı');

      const e = await findOrCreateUser(db, { provider: 'email', subject: 'e@ornek.com', email: 'e@ornek.com', emailVerified: true });
      const byEmail = await findExistingUserByEmail(db, ' E@Ornek.com ');
      assert.ok(typeof byEmail === 'object');
      assert.equal(byEmail.userId, e.userId);

      // Gmail dışı adresli Google hesabı: users.email boş, adres yalnız kimlikte
      const g = await findOrCreateUser(db, { provider: 'google', subject: 'g-1', email: 'is@sirket.com', emailVerified: false });
      assert.equal((await db.query<{ email: string | null }>('select email from users where id = $1', [g.userId])).rows[0]!.email, null);
      const found = await findExistingUserByEmail(db, 'is@sirket.com');
      assert.ok(typeof found === 'object');
      assert.equal(found.userId, g.userId);

      // Aynı adres iki ayrı hesabın Google/Apple kimliğinde: belirsiz
      await findOrCreateUser(db, { provider: 'apple', subject: 'a-1', email: 'is@sirket.com', emailVerified: false });
      assert.equal(await findExistingUserByEmail(db, 'is@sirket.com'), 'ambiguous');

      // Silinmiş hesap eşleşmez
      await db.query('update users set deleted_at = $2 where id = $1', [e.userId, T0]);
      assert.equal(await findExistingUserByEmail(db, 'e@ornek.com'), 'not_found');
    });
  });

  describe('hesap bulma / oluşturma', () => {
    it('eşzamanlı ilk girişte benzersizlik çakışması 500 yerine mevcut kullanıcıyı döner', async () => {
      const first = await findOrCreateUser(db, { provider: 'google', subject: 'g-race', email: 'r@gmail.com', emailVerified: true });
      // Başka bir isteğin kimliği tam o anda eklediği durum: ilk işlem PostgreSQL 23505 ile düşer, ikincisi kimliği bulur.
      let calls = 0;
      const racing: Db = {
        ...db,
        transaction: async (fn) => {
          calls += 1;
          if (calls === 1) throw Object.assign(new Error('duplicate key'), { code: '23505' });
          return db.transaction(fn);
        },
      };
      const second = await findOrCreateUser(racing, { provider: 'google', subject: 'g-race', email: 'r@gmail.com', emailVerified: true });
      assert.equal(second.userId, first.userId);
      assert.equal(calls, 2);
      // Başka hatalar yeniden denenmez
      const broken: Db = { ...db, transaction: async () => { throw new Error('bağlantı koptu'); } };
      await assert.rejects(findOrCreateUser(broken, { provider: 'google', subject: 'g-x', email: null, emailVerified: false }), /bağlantı koptu/);
    });

    it('aynı sağlayıcı + subject aynı kullanıcıyı döner', async () => {
      const a = await findOrCreateUser(db, { provider: 'google', subject: 'g-1', email: 'x@y.co', emailVerified: true });
      const b = await findOrCreateUser(db, { provider: 'google', subject: 'g-1', email: 'x@y.co', emailVerified: true });
      assert.equal(a.userId, b.userId);
    });

    it('doğrulanmış aynı e-posta farklı sağlayıcılarda tek hesapta birleşir', async () => {
      const g = await findOrCreateUser(db, { provider: 'google', subject: 'g-2', email: 'Ayse@Y.co', emailVerified: true });
      const e = await findOrCreateUser(db, { provider: 'email', subject: 'ayse@y.co', email: 'ayse@y.co', emailVerified: true });
      assert.equal(g.userId, e.userId);
      const { rows } = await db.query<{ n: number }>('select count(*)::int as n from auth_identities where user_id = $1', [g.userId]);
      assert.equal(rows[0]!.n, 2);
    });

    it('doğrulanmamış e-posta ile başkasının hesabına bağlanılamaz', async () => {
      const owner = await findOrCreateUser(db, { provider: 'email', subject: 'z@y.co', email: 'z@y.co', emailVerified: true });
      const attacker = await findOrCreateUser(db, { provider: 'apple', subject: 'a-1', email: 'z@y.co', emailVerified: false });
      assert.notEqual(owner.userId, attacker.userId);
      assert.equal(attacker.email, null);
    });

    it('e-postasız Apple girişi kullanıcı oluşturur', async () => {
      const u = await findOrCreateUser(db, { provider: 'apple', subject: 'a-2', email: null, emailVerified: false });
      assert.equal(u.email, null);
    });
  });
});
