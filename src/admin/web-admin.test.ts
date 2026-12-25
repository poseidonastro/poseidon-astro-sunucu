import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { _resetPlatformCache } from '../auth/platform.ts';
import { InvalidIdTokenError, type IdTokenVerifier } from '../auth/oidc.ts';
import { setPremiumPromo } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';

/** Web sitesi (04.12.2026): yalnız uygulamada açılmış hesaba giriş; platform kaydı; yönetim özeti. */
describe('web sitesi girişi, platform kaydı ve yönetim özeti', () => {
  let db: Db;
  const sent: Array<{ email: string; code: string }> = [];
  let clock = new Date('2026-12-04T10:00:00Z');
  const WEB = 'https://www.poseidonastro.com';
  const fakeGoogle: IdTokenVerifier = async (token) => {
    if (token !== 'iyi-belge-'.padEnd(24, 'x')) throw new InvalidIdTokenError('sahte');
    return { provider: 'google', subject: 'g-1', email: 'gmail@example.com', emailVerified: true };
  };
  let app: ReturnType<typeof buildApp>;

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async (email, code) => void sent.push({ email, code }) },
        google: fakeGoogle,
        apple: async () => { throw new InvalidIdTokenError('kapalı'); },
        now: () => clock,
        webOrigins: [WEB],
        adminEmails: ['yonetici@example.com'],
      },
    });
    await app.ready();
  });
  after(async () => {
    setPremiumPromo(null);
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    sent.length = 0;
    _resetPlatformCache();
    clock = new Date(clock.getTime() + 60 * 60_000);
    await db.exec('delete from entitlements; delete from users; delete from email_login_codes; delete from email_login_events; delete from email_login_locks;');
  });

  const post = (url: string, payload: object, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url, payload, headers });
  async function login(email: string, headers: Record<string, string> = {}) {
    await post('/v1/auth/email/request', { email }, headers);
    const code = sent.at(-1)!.code;
    return post('/v1/auth/email/verify', { email, code }, headers);
  }
  const platforms = async (email: string) =>
    (await db.query<{ s: string | null; l: string | null }>('select signup_platform as s, last_platform as l from users where email = $1', [email])).rows[0];

  it('web: hesap yoksa yeni hesap açılmaz (403, uygulamayı indirin); hiçbir kullanıcı oluşmaz', async () => {
    const res = await login('yeni@example.com', { origin: WEB });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error, 'WEB_SIGNUP_DISABLED');
    assert.match(res.json().message, /App Store ya da Google Play/);
    const { rows } = await db.query<{ c: string }>('select count(*)::text as c from users');
    assert.equal(rows[0]!.c, '0');
  });

  it('web sitesi uygulaması: hesap yoksa kod GÖNDERİLMEZ (403, mağaza yönlendirmesi); hesap varsa kod gönderilir', async () => {
    const webApp = { origin: WEB, 'x-poseidon-platform': 'web' };
    const none = await post('/v1/auth/email/request', { email: 'kimse@example.com' }, webApp);
    assert.equal(none.statusCode, 403);
    assert.equal(none.json().error, 'WEB_SIGNUP_DISABLED');
    assert.equal(sent.length, 0);
    const { rows } = await db.query<{ c: string }>('select count(*)::text as c from email_login_codes');
    assert.equal(rows[0]!.c, '0');
    // Uygulamada açılmış hesap: kod gönderilir ve web'den giriş yapılır
    assert.equal((await login('uygulama@example.com', { 'x-poseidon-platform': 'ios' })).statusCode, 200);
    sent.length = 0;
    assert.equal((await post('/v1/auth/email/request', { email: 'Uygulama@Example.com' }, webApp)).statusCode, 202);
    assert.equal(sent.length, 1);
    assert.equal((await post('/v1/auth/email/verify', { email: 'uygulama@example.com', code: sent[0]!.code }, webApp)).statusCode, 200);
  });

  it('hesap silme sayfası (web kökeni, platform başlığı yok): hesabın varlığı kod istenirken söylenmez (202)', async () => {
    assert.equal((await post('/v1/auth/email/request', { email: 'kimse@example.com' }, { origin: WEB })).statusCode, 202);
    assert.equal(sent.length, 1);
  });

  it('web: uygulamada açılmış hesapla giriş yapılır; platform başlığıyla "ios" yazılsa da Origin web ise web sayılır', async () => {
    assert.equal((await login('uye@example.com', { 'x-poseidon-platform': 'android' })).statusCode, 200);
    assert.deepEqual(await platforms('uye@example.com'), { s: 'android', l: 'android' });
    const web = await login('uye@example.com', { origin: WEB, 'x-poseidon-platform': 'ios' });
    assert.equal(web.statusCode, 200);
    assert.deepEqual(await platforms('uye@example.com'), { s: 'android', l: 'web' }); // kayıt platformu değişmez
  });

  it('web: Google ve Apple ile giriş kapalı; başka kökenden (ör. sahte site) gelen istek web sayılmaz', async () => {
    assert.equal((await post('/v1/auth/google', { idToken: 'iyi-belge-'.padEnd(24, 'x') }, { origin: WEB })).statusCode, 403);
    assert.equal((await post('/v1/auth/apple', { idToken: 'x'.repeat(30), nonce: 'n'.repeat(20) }, { origin: WEB })).statusCode, 403);
    assert.equal((await post('/v1/auth/google', { idToken: 'iyi-belge-'.padEnd(24, 'x') }, { 'x-poseidon-platform': 'ios' })).statusCode, 200);
    assert.deepEqual(await platforms('gmail@example.com'), { s: 'ios', l: 'ios' });
  });

  it('eski uygulama (başlık yok): hesap açılır, platform bilinmiyor', async () => {
    assert.equal((await login('eski@example.com')).statusCode, 200);
    assert.deepEqual(await platforms('eski@example.com'), { s: null, l: null });
  });

  it('yönetim özeti: yalnız yönetici; toplu sayılar, kişi bilgisi yok', async () => {
    const admin = (await login('yonetici@example.com', { 'x-poseidon-platform': 'ios' })).json().token as string;
    const other = (await login('uye@example.com', { 'x-poseidon-platform': 'android' })).json().token as string;
    await login('eski@example.com');
    const uid = async (e: string) => (await db.query<{ id: string }>('select id::text as id from users where email = $1', [e])).rows[0]!.id;
    const day = 86_400_000;
    // Kayıt anı test saatine sabitlenir: veritabanı now() gerçek saattir; İstanbul'da gece yarısından sonra "bugün" kayıyordu (05.12.2026)
    await db.query('update users set created_at = $1', [clock]);
    // Google Play: aylık abone (ödenmiş, etkin); App Store: denemede; test satın alması sayılmaz
    await db.query(
      `insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at, is_test, is_trial, store_country, store_currency) values
        ($1, 'google_play', 'premium-aylik', 'r1', $3, $4, false, false, null, null),
        ($2, 'app_store', 'premium-yillik', 'r2', $3, $4, false, true, 'US', 'USD'),
        ($2, 'google_play', 'premium-aylik', 'r3', $3, $4, true, false, 'DE', 'EUR')`,
      [await uid('uye@example.com'), await uid('yonetici@example.com'), new Date(clock.getTime() - day), new Date(clock.getTime() + 30 * day)],
    );
    setPremiumPromo(new Date(clock.getTime() + 4 * day));

    const get = (token?: string) => app.inject({ method: 'GET', url: '/v1/yonetim/ozet', headers: token ? { authorization: `Bearer ${token}` } : {} });
    assert.equal((await get()).statusCode, 401);
    assert.equal((await get(other)).statusCode, 404);
    const me = (token: string) => app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: `Bearer ${token}` } });
    assert.equal((await me(admin)).json().yonetici, true);
    assert.equal((await me(other)).json().yonetici, undefined);
    const res = await get(admin);
    assert.equal(res.statusCode, 200);
    const o = res.json();
    assert.equal(o.kullanicilar.toplam, 3);
    assert.deepEqual(o.kullanicilar.kayitPlatformu, { ios: 1, android: 1, web: 0, bilinmiyor: 1 });
    assert.equal(o.kullanicilar.bugunYeni, 3);
    assert.deepEqual(o.premium.satinAlan, { toplam: 2, appStore: 1, googlePlay: 1 });
    assert.deepEqual(o.premium.odemeYapan, { toplam: 1, appStore: 0, googlePlay: 1 });
    assert.equal(o.premium.aktifAbone.toplam, 2);
    assert.equal(o.premium.aktifAbone.denemede, 1);
    assert.deepEqual(o.premium.aktifAbone.urun, { 'premium-aylik': 1, 'premium-yillik': 1 });
    assert.deepEqual(o.premium.aktifAbone.plan, [
      { urun: 'premium-aylik', fiyat: '169,99 TL / ay', appStore: 0, googlePlay: 1, denemede: 0 },
      { urun: 'premium-6aylik', fiyat: '799,99 TL / 6 ay', appStore: 0, googlePlay: 0, denemede: 0 },
      { urun: 'premium-yillik', fiyat: '1.199,99 TL / yıl', appStore: 1, googlePlay: 0, denemede: 1 },
    ]);
    // Ülke ve para birimi: test satın alması (DE/EUR) yok; eski kayıt bilinmiyor (null)
    assert.deepEqual(o.premium.ulkeParaBirimi, [
      { ulke: 'US', paraBirimi: 'USD', magaza: 'app_store', aktifAbone: 1, satinAlan: 1 },
      { ulke: null, paraBirimi: null, magaza: 'google_play', aktifAbone: 1, satinAlan: 1 },
    ]);
    assert.equal(o.kullanicilar.bugunAktif, 3);
    assert.equal(o.premium.hicSatinAlmayan, 1);
    assert.ok(o.premium.promosyonBitis);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.ok(!/@example\.com/.test(res.body), 'yanıtta e-posta yok');
  });
});
