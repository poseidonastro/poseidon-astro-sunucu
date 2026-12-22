import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { DELETE_CONFIRMATION } from '../privacy/routes.ts';
import { APPLE_HIDDEN_EMAIL_MESSAGE } from './account-deletion-page.ts';

/** F4-02: Google Play hesap silme web sayfası. Uygulamadaki silmeyle aynı uç noktalar; Google ile açılmış hesap da e-postayla bulunur. */
describe('Hesap silme web sayfası', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const sent: Array<{ email: string; code: string }> = [];
  const NOW = new Date('2026-11-22T10:00:00Z');

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async (email: string, code: string) => { sent.push({ email, code }); } },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('sayfa, stil ve betik oturumsuz açılır; sayfaya özel içerik güvenliği politikası; satır içi betik yok', async () => {
    const page = await app.inject({ method: 'GET', url: '/hesap-silme' });
    assert.equal(page.statusCode, 200);
    assert.match(page.headers['content-type'] as string, /^text\/html/);
    const csp = page.headers['content-security-policy'] as string;
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.match(page.body, />Hesabımı sil</);
    assert.doesNotMatch(page.body, /kalıcı olarak/);
    assert.match(page.body, new RegExp(DELETE_CONFIRMATION));
    assert.match(page.body, /aboneliği ayrıca iptal edin/);
    assert.doesNotMatch(page.body, /<script>(?!<\/script>)/, 'satır içi betik yok');
    for (const [url, type] of [['/hesap-silme.js', /javascript/], ['/hesap-silme.css', /text\/css/]] as const) {
      const r = await app.inject({ method: 'GET', url });
      assert.equal(r.statusCode, 200, url);
      assert.match(r.headers['content-type'] as string, type);
    }
  });

  it('gizlilik politikası sayfası oturumsuz açılır; betik yok, katı içerik güvenliği; silme sayfasına ve iletişim adresine bağlanır', async () => {
    const page = await app.inject({ method: 'GET', url: '/gizlilik' });
    assert.equal(page.statusCode, 200);
    assert.match(page.headers['content-type'] as string, /^text\/html/);
    const csp = page.headers['content-security-policy'] as string;
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /script-src/);
    assert.doesNotMatch(page.body, /<script/);
    assert.match(page.body, /href="https:\/\/www\.poseidonastro\.com\/hesap-silme"/);
    assert.match(page.body, /destek@poseidonastro\.com/);
    assert.match(page.body, /Türkiye \(İstanbul\)/);
    assert.match(page.body, /Sürüm: 8 · 22.12.2026/);
  });

  it('akış: Google ile açılmış hesap e-posta koduyla bulunur, onay metniyle kalıcı silinir; onay metni yanlışsa silinmez', async () => {
    const user = await findOrCreateUser(db, { provider: 'google', subject: 'g-123', email: 'ayse@example.com', emailVerified: true });
    const profile = await db.query<{ n: number }>('select count(*)::int as n from users where id = $1', [user.userId]);
    assert.equal(profile.rows[0]!.n, 1);

    assert.equal((await app.inject({ method: 'POST', url: '/v1/auth/email/request', payload: { email: 'Ayse@Example.com' } })).statusCode, 202);
    const code = sent.at(-1)!.code;
    const verify = await app.inject({ method: 'POST', url: '/v1/auth/email/verify-existing', payload: { email: 'ayse@example.com', code } });
    assert.equal(verify.statusCode, 200);
    const { token, user: u } = verify.json();
    assert.equal(u.id, user.publicId, 'aynı hesap (yeni hesap açılmadı)');
    assert.equal((await db.query("select 1 from auth_identities where provider = 'email'")).rows.length, 0, 'yeni giriş kimliği bağlanmadı');

    const auth = { authorization: `Bearer ${token}` };
    assert.equal((await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth, payload: { confirm: 'sil' } })).statusCode, 400);
    assert.equal((await db.query('select 1 from users where id = $1', [user.userId])).rows.length, 1);
    assert.equal((await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth, payload: { confirm: DELETE_CONFIRMATION } })).statusCode, 204);
    assert.equal((await db.query('select 1 from users where id = $1', [user.userId])).rows.length, 0);
    assert.equal((await db.query("select 1 from auth_identities where provider = 'google' and provider_subject = 'g-123'")).rows.length, 0);
  });

  const requestAndVerifyExisting = async (email: string) => {
    assert.equal((await app.inject({ method: 'POST', url: '/v1/auth/email/request', payload: { email } })).statusCode, 202);
    const code = sent.at(-1)!.code;
    return app.inject({ method: 'POST', url: '/v1/auth/email/verify-existing', payload: { email, code } });
  };
  const userCount = async () => (await db.query<{ n: number }>('select count(*)::int as n from users')).rows[0]!.n;

  it('bulgu 3: bağlı hesap yoksa (ör. Apple gizli adresli hesabın sahibi gerçek adresini yazdı) yeni hesap AÇILMAZ, açıklayıcı 404', async () => {
    await findOrCreateUser(db, { provider: 'apple', subject: 'a-gizli', email: 'x1y2@privaterelay.appleid.com', emailVerified: true });
    const before = await userCount();
    const res = await requestAndVerifyExisting('gercek-adres@example.com');
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error, 'ACCOUNT_NOT_FOUND');
    assert.match(res.json().message, /bağlı bir hesap bulunamadı/);
    assert.match(res.json().message, /E-postamı gizle/);
    assert.equal(res.json().token, undefined, 'oturum verilmez');
    assert.equal(await userCount(), before, 'yeni hesap açılmadı');
  });

  it('bulgu 3: Gmail dışı adresli Google hesabı (users.email boş) kimlik e-postasıyla bulunur; yeni hesap açılmaz', async () => {
    const g = await findOrCreateUser(db, { provider: 'google', subject: 'g-is', email: 'calisan@sirket.example', emailVerified: false });
    const before = await userCount();
    const res = await requestAndVerifyExisting('calisan@sirket.example');
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().user.id, g.publicId);
    assert.equal(await userCount(), before);
  });

  it('bulgu 3: adres birden çok hesapta geçiyorsa silme oturumu verilmez (409), uygulamaya yönlendirilir', async () => {
    await findOrCreateUser(db, { provider: 'google', subject: 'g-cift', email: 'cift@sirket.example', emailVerified: false });
    await findOrCreateUser(db, { provider: 'apple', subject: 'a-cift', email: 'cift@sirket.example', emailVerified: false });
    const res = await requestAndVerifyExisting('cift@sirket.example');
    assert.equal(res.statusCode, 409);
    assert.equal(res.json().error, 'ACCOUNT_AMBIGUOUS');
    assert.match(res.json().message, /Hesabımı sil/);
  });

  it('bulgu 3: sayfa betiği yalnız mevcut hesap uç noktasını kullanır ve Apple gizli adresini uygulamaya yönlendirir', async () => {
    const js = (await app.inject({ method: 'GET', url: '/hesap-silme.js' })).body;
    assert.match(js, /\/v1\/auth\/email\/verify-existing/);
    assert.doesNotMatch(js, /\/v1\/auth\/email\/verify'/);
    assert.match(js, /privaterelay/);
    assert.ok(js.includes(JSON.stringify(APPLE_HIDDEN_EMAIL_MESSAGE)));
    const page = (await app.inject({ method: 'GET', url: '/hesap-silme' })).body;
    assert.match(page, /yeni hesap açmaz/);
  });
});
