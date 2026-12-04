import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { InvalidIdTokenError } from '../auth/oidc.ts';
import { setPremiumPromo } from '../billing/entitlements.ts';
import type { StoreSubscription } from '../billing/store-types.ts';
import { subscriptionStatus } from '../billing/subscription-status.ts';
import { syncStoreSubscription } from '../billing/subscriptions.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { SUBSCRIPTION_TEXTS } from './content.ts';
import { SUPPORT_HTML } from '../web/support-page.ts';

/**
 * Abonelik yönetimi revizyonu (04.12.2026): doğrulanmış abonelik bilgisi (§3–§4), yasal başvuru kategorileri ve süreleri (§8–§9),
 * başvurunun Premium'u kapatmaması (§12), ortak metinler (§16) ve web sayfası (§13).
 */
describe('abonelik yönetimi ve yasal başvuru', () => {
  let db: Db;
  const codes: Array<{ email: string; code: string }> = [];
  let clock = new Date('2026-12-04T10:00:00Z');
  const DAY = 24 * 60 * 60_000;
  const at = (days: number) => new Date(clock.getTime() + days * DAY);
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
        emailSender: { sendLoginCode: async (email, code) => void codes.push({ email, code }), sendNotice: async () => undefined },
        google: async () => { throw new InvalidIdTokenError('kapalı'); },
        apple: async () => { throw new InvalidIdTokenError('kapalı'); },
        now: () => clock,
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
    codes.length = 0;
    setPremiumPromo(null);
    clock = new Date(clock.getTime() + 2 * 60 * 60_000);
    await db.exec('delete from support_tickets; delete from entitlements; delete from superseded_store_refs; delete from users; delete from email_login_codes; delete from email_login_events; delete from email_login_locks;');
  });

  const auth = (t: string) => ({ authorization: `Bearer ${t}` });
  async function login(email: string) {
    await app.inject({ method: 'POST', url: '/v1/auth/email/request', payload: { email } });
    const code = codes.at(-1)!.code;
    const token = (await app.inject({ method: 'POST', url: '/v1/auth/email/verify', payload: { email, code } })).json().token as string;
    const { rows } = await db.query<{ id: string; public_id: string }>('select id, public_id from users where lower(email) = $1', [email]);
    return { token, userId: String(rows[0]!.id), publicId: String(rows[0]!.public_id) };
  }
  const status = async (token: string) => (await app.inject({ method: 'GET', url: '/v1/billing/abonelik', headers: auth(token) })).json();
  const me = async (token: string) => (await app.inject({ method: 'GET', url: '/v1/me', headers: auth(token) })).json();
  let refSeq = 1000;
  async function store(u: { userId: string; publicId: string }, over: Partial<StoreSubscription>) {
    const ref = String(refSeq++);
    const sub: StoreSubscription = {
      source: 'app_store', storeRef: ref, accountRef: u.publicId, product: 'premium-yillik', storeProductId: 'premium_yillik',
      startsAt: at(-10), expiresAt: at(355), revokedAt: null, supersedes: null, needsAck: false, test: false, trial: false, periodStart: null,
      autoRenew: true, ...over,
    };
    const r = await syncStoreSubscription(db, sub.source, sub.source === 'app_store' ? ref : sub.storeRef, async () => ({ ...sub, storeRef: sub.source === 'app_store' ? ref : sub.storeRef }), clock, u);
    assert.ok(r?.ok);
  }
  const apply = (token: string | null, kategori: string, over: Record<string, unknown> = {}) =>
    app.inject({
      method: 'POST', url: '/v1/destek/talepler', headers: token ? auth(token) : {},
      payload: { kategori, platform: 'ios', surum: '0.1.4', konu: 'Başvuru', mesaj: 'Aboneliğimle ilgili yasal başvurumu iletiyorum, lütfen inceleyin.', acilis: clock.getTime() - 60_000, ...(token ? {} : { eposta: 'misafir@example.com' }), ...over },
    });

  it('giriş yapmamış kullanıcıya abonelik bilgisi verilmez (401)', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/billing/abonelik' })).statusCode, 401);
  });

  it('ücretsiz kullanıcı: platform bilinmez (abonelik null, kaynak null)', async () => {
    const u = await login('ucretsiz@example.com');
    assert.deepEqual(await status(u.token), { uyelik: 'ucretsiz', kaynak: null, premiumUntil: null, suresiz: false, abonelik: null });
  });

  it('App Store etkin abonelik: paket, başlangıç, yenileme, otomatik yenileme açık, platform App Store, durum aktif', async () => {
    const u = await login('apple@example.com');
    await store(u, {});
    const s = await status(u.token);
    assert.equal(s.uyelik, 'premium');
    assert.equal(s.kaynak, 'magaza');
    assert.deepEqual(s.abonelik, {
      platform: 'app_store', paket: 'premium-yillik', baslangic: at(-10).toISOString(), bitis: at(355).toISOString(),
      otomatikYenileme: true, durum: 'aktif', test: false,
    });
  });

  it('Google Play: otomatik yenileme kapalı → "yenileme-kapali"; değer veritabanına yazılır ve güncellenir', async () => {
    const u = await login('google@example.com');
    await store(u, { source: 'google_play', storeRef: 'tok-google-0001', product: 'premium-aylik', storeProductId: 'premium_aylik', expiresAt: at(20), autoRenew: false });
    const s = await status(u.token);
    assert.equal(s.abonelik.platform, 'google_play');
    assert.equal(s.abonelik.otomatikYenileme, false);
    assert.equal(s.abonelik.durum, 'yenileme-kapali');
    const { rows } = await db.query<{ auto_renew: boolean }>('select auto_renew from entitlements where store_ref = $1', ['tok-google-0001']);
    assert.equal(rows[0]!.auto_renew, false);
  });

  it('bilinmeyen otomatik yenileme null kalır (tahmin edilmez); deneme dönemi "deneme"', async () => {
    const u = await login('deneme@example.com');
    await store(u, { autoRenew: null, trial: true, expiresAt: at(5) });
    const s = await status(u.token);
    assert.equal(s.abonelik.otomatikYenileme, null);
    assert.equal(s.abonelik.durum, 'deneme');
  });

  it('süresi dolmuş abonelik: üyelik ücretsiz, abonelik bilgisi "sona-erdi" olarak görünür; mağaza iadesi "iptal-iade"', async () => {
    const a = await login('bitti@example.com');
    await store(a, { startsAt: at(-60), expiresAt: at(-30) });
    const s = await status(a.token);
    assert.equal(s.uyelik, 'ucretsiz');
    assert.equal(s.abonelik.durum, 'sona-erdi');
    const b = await login('iade@example.com');
    await store(b, { revokedAt: at(-1) });
    assert.equal((await status(b.token)).abonelik.durum, 'iptal-iade');
  });

  it('elle verilen ve tanıtım Premium: kaynak manuel/promosyon, abonelik null (mağaza yönlendirmesi yok)', async () => {
    const u = await login('manuel@example.com');
    await db.query(`insert into entitlements (user_id, source, product, starts_at, expires_at) values ($1, 'manuel', 'premium-manuel', $2, $3)`, [u.userId, at(-1), at(30)]);
    const s = await status(u.token);
    assert.equal(s.kaynak, 'manuel');
    assert.equal(s.abonelik, null);
    const p = await login('promo@example.com');
    setPremiumPromo(at(4));
    const ps = await status(p.token);
    assert.equal(ps.uyelik, 'premium');
    assert.equal(ps.kaynak, 'promosyon');
    assert.equal(ps.abonelik, null);
  });

  it('platform cihazdan değil kayıttan: Google Play aboneliği iOS cihazdan sorulsa da google_play döner', async () => {
    const u = await login('capraz@example.com');
    await store(u, { source: 'google_play', storeRef: 'tok-capraz-0001', product: 'premium-6aylik', storeProductId: 'premium_6aylik' });
    const res = await app.inject({ method: 'GET', url: '/v1/billing/abonelik', headers: { ...auth(u.token), 'x-poseidon-platform': 'ios' } });
    assert.equal(res.json().abonelik.platform, 'google_play');
    assert.equal(res.json().abonelik.paket, 'premium-6aylik');
  });

  it('§12: yasal başvuru (fesih, iade, cayma) Premium\'u kapatmaz; hak kaydı değişmez', async () => {
    const u = await login('premium@example.com');
    await store(u, {});
    const before = await db.query('select id, expires_at, revoked_at, support_revoked from entitlements where user_id = $1', [u.userId]);
    for (const k of ['fesih', 'kalan-sure-iade', 'cayma', 'magaza-iade', 'ayipli-hizmet']) { // günlük sınır 5
      const r = await apply(u.token, k, { konu: `Başvuru ${k}` });
      assert.equal(r.statusCode, 201, k);
    }
    assert.equal((await me(u.token)).premium, true);
    const after = await db.query('select id, expires_at, revoked_at, support_revoked from entitlements where user_id = $1', [u.userId]);
    assert.deepEqual(after.rows, before.rows);
    assert.equal((await status(u.token)).abonelik.durum, 'aktif');
    // Eski iade talebi kanalı da açılmamıştır (yalnız destek kaydı)
    const rr = await db.query('select 1 from refund_requests');
    assert.equal(rr.rows.length, 0);
  });

  it('§8: Premium şartı yok (ücretsiz ve misafir başvurabilir); yasal süre fesih 7, kalan süre iadesi 15, cayma 14 gün; diğerlerinde süre yok', async () => {
    const free = await login('ucretsiz2@example.com');
    assert.equal((await apply(free.token, 'cayma')).statusCode, 201);
    assert.equal((await apply(null, 'fesih')).statusCode, 201);
    assert.equal((await apply(free.token, 'kalan-sure-iade', { konu: 'İade' })).statusCode, 201);
    const { rows } = await db.query<{ category: string; legal_due_at: Date | null; created_at: Date; store_source: string | null }>(
      'select category, legal_due_at, created_at, store_source from support_tickets order by id',
    );
    const due = (c: string) => rows.find((r) => r.category === c)!;
    // cayma 14 gün: Mesafeli Sözleşmeler Yön. m.13/1 (mevzuattan, belge değil)
    assert.equal(new Date(due('cayma').legal_due_at!).getTime() - new Date(due('cayma').created_at).getTime(), 14 * DAY);
    assert.equal(new Date(due('fesih').legal_due_at!).getTime() - new Date(due('fesih').created_at).getTime(), 7 * DAY);
    assert.equal(new Date(due('kalan-sure-iade').legal_due_at!).getTime() - new Date(due('kalan-sure-iade').created_at).getTime(), 15 * DAY);
  });

  it('§9 yönetim: yasal işaret, satın alma platformu ve paket (başvuru anı), süre uyarıları; kapatınca uyarı kalkar, kapanış tarihi görünür', async () => {
    const u = await login('yasal@example.com');
    await store(u, { source: 'google_play', storeRef: 'tok-yasal-0001', product: 'premium-aylik', storeProductId: 'premium_aylik' });
    const no = (await apply(u.token, 'fesih')).json().talepNo as string;
    await apply(u.token, 'teknik', { konu: 'Teknik' });
    const admin = await login('yonetici@example.com');
    let list = (await app.inject({ method: 'GET', url: '/v1/yonetim/destek', headers: auth(admin.token) })).json().talepler;
    assert.equal(list[0].talepNo, no, 'süresi olan açık yasal başvuru önce');
    assert.equal(list[0].yasal, true);
    assert.equal(list[0].satinAlma, 'google_play');
    assert.equal(list[0].paket, 'premium-aylik');
    assert.equal(list[0].sureDurumu, 'var');
    assert.equal(list[1].yasal, false);
    assert.equal(list[1].yasalSure, null);
    clock = at(6);
    list = (await app.inject({ method: 'GET', url: '/v1/yonetim/destek', headers: auth(admin.token) })).json().talepler;
    assert.equal(list[0].sureDurumu, 'yaklasiyor');
    clock = at(2);
    list = (await app.inject({ method: 'GET', url: '/v1/yonetim/destek', headers: auth(admin.token) })).json().talepler;
    assert.equal(list[0].sureDurumu, 'gecti');
    const closed = (await app.inject({ method: 'POST', url: `/v1/yonetim/destek/${no}/durum`, headers: auth(admin.token), payload: { durum: 'tamamlandi' } })).json();
    assert.equal(closed.sureDurumu, 'var');
    assert.equal(closed.kapanis, clock.toISOString());
    assert.ok(closed.yasalSure, 'süre kaydı kapanışta silinmez');
  });

  it('subscriptionStatus: başka hesaba taşınmış (superseded) kayıt dikkate alınmaz', async () => {
    const u = await login('tasindi@example.com');
    await store(u, {});
    await db.query('update entitlements set superseded = true, revoked_at = $2 where user_id = $1', [u.userId, clock]);
    const s = await subscriptionStatus(db, u.userId, clock);
    assert.equal(s.abonelik, null);
  });

  it('§16 ortak metinler: web ve uygulama kopyası aynı; talimattaki cümleler sayfada', () => {
    const mobile = readFileSync(new URL('../../../mobile/src/legal/abonelik-metinleri.ts', import.meta.url), 'utf8');
    for (const t of Object.values(SUBSCRIPTION_TEXTS)) {
      assert.ok(mobile.includes(t.replace(/'/g, "\\'")), `uygulama kopyasında yok: ${t.slice(0, 40)}`);
    }
    assert.ok(SUPPORT_HTML.includes(SUBSCRIPTION_TEXTS.iade));
    assert.ok(SUPPORT_HTML.includes(SUBSCRIPTION_TEXTS.yasal));
    assert.ok(SUPPORT_HTML.includes(SUBSCRIPTION_TEXTS.silmeUyarisi));
    assert.match(SUPPORT_HTML, /id="yasal-basvuru"/);
    assert.match(SUPPORT_HTML, /https:\/\/support\.google\.com\/googleplay\/workflow\/9813244/);
    assert.match(SUPPORT_HTML, /<optgroup label="Yasal başvurular \(tüketici hakları\)">/);
    for (const k of ['cayma', 'fesih', 'kalan-sure-iade', 'ayipli-hizmet', 'tuketici-diger', 'magaza-iade', 'abonelik-odeme']) assert.match(SUPPORT_HTML, new RegExp(`<option value="${k}">`));
    // Eski kategoriler yeni talepte seçilemez
    assert.doesNotMatch(SUPPORT_HTML, /<option value="odeme-iade">/);
    assert.doesNotMatch(SUPPORT_HTML, /Kalan süre iadesi iste/);
  });
});
