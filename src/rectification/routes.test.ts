import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { StoreVerificationError, type OneTimePurchase, type StoreClients } from '../billing/store-types.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';

/** Profesyonel Rektifikasyon uç noktaları (talimat §55.1, §55.4): ödeme, kilit, erişim güvenliği. Uydurma veriler. */
describe('rektifikasyon uç noktaları', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const users: Record<string, { userId: string; publicId: string; h: Record<string, string> }> = {};
  const googleTokens = new Map<string, OneTimePurchase>();
  const consumed: string[] = [];
  const refunded: string[] = [];
  const stores: StoreClients = {
    apple: null,
    google: {
      packageName: 'com.poseidonastro.app',
      async current() { throw new Error('kullanılmıyor'); },
      async acknowledge() {},
      async verifyPush() { return false; },
      async oneTime(_productId, token) {
        const p = googleTokens.get(token);
        if (!p) throw new StoreVerificationError('yok', 'NOT_FOUND');
        return p;
      },
      async consume(_p, token) { consumed.push(token); },
      async refund(orderId) { refunded.push(orderId); },
    },
  };
  const purchase = (token: string, over: Partial<OneTimePurchase> = {}): OneTimePurchase => ({
    source: 'google_play', transactionId: token, productId: 'rectification_standard', accountRef: null, purchasedAt: NOW,
    state: 'purchased', revoked: false, consumed: false, test: true, ...over,
  });
  const call = (who: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers: users[who]!.h, ...(payload ? { payload } : {}) });

  before(async () => {
    db = await createTestDb();
    for (const name of ['a', 'b', 'p']) {
      const u = await findOrCreateUser(db, { provider: 'email', subject: `rek-r-${name}@x.co`, email: `rek-r-${name}@x.co`, emailVerified: true });
      const token = await createSession(db, u.userId, NOW, 30);
      users[name] = { userId: u.userId, publicId: u.publicId, h: { authorization: `Bearer ${token}` } };
    }
    await grantManual(db, users.p!.userId, 30, NOW);
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('x'); }, apple: async () => { throw new Error('x'); },
        now: () => NOW,
      },
      stores,
      rectificationEnabled: true, // revizyon §5: bayrak açıkken eski davranış
    } as Parameters<typeof buildApp>[0]);
  });
  after(async () => { await app.close(); });

  it('oturumsuz 401; teklif standart 1.500 TL, Premium 750 TL (sunucuda)', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/rectification/offer' })).statusCode, 401);
    const a = (await call('a', 'GET', '/v1/rectification/offer')).json();
    assert.equal(a.priceKurus, 150000); assert.equal(a.productId, 'rectification_standard'); assert.equal(a.openRight, null);
    const p = (await call('p', 'GET', '/v1/rectification/offer')).json();
    assert.equal(p.priceKurus, 75000); assert.equal(p.productId, 'rectification_premium');
  });

  it('ödeme yapılmadan başvuru açılamaz; bekleyen ödeme kilidi açmaz; doğrulanınca hak tanımlanır ve Google ürünü tüketilir', async () => {
    assert.equal((await call('a', 'POST', '/v1/rectification/applications', { rightId: '019a0000-0000-7000-8000-000000000000' })).statusCode, 404);
    googleTokens.set('tok-pending-0001', purchase('tok-pending-0001', { state: 'pending', accountRef: users.a!.publicId }));
    const pend = await call('a', 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_standard', purchaseToken: 'tok-pending-0001' });
    assert.equal(pend.statusCode, 202);
    assert.equal((await call('a', 'GET', '/v1/rectification/rights')).json().rights.length, 0);
    googleTokens.set('tok-ok-00000001', purchase('tok-ok-00000001', { accountRef: users.a!.publicId }));
    const ok = await call('a', 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_standard', purchaseToken: 'tok-ok-00000001' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().message, 'Ödemeniz Başarıyla Tamamlandı');
    assert.deepEqual(consumed, ['tok-ok-00000001']);
    // Aynı ödeme ikinci hak oluşturmaz
    const again = await call('a', 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_standard', purchaseToken: 'tok-ok-00000001' });
    assert.equal(again.json().status, 'already');
    assert.equal((await call('a', 'GET', '/v1/rectification/rights')).json().rights.length, 1);
    assert.ok((await call('a', 'GET', '/v1/rectification/offer')).json().openRight);
  });

  it('sahte Premium yok: Premium olmayan hesap 750 TL ürünüyle hak alamaz; başka hesabın ödemesi reddedilir; geçersiz belirteç 422', async () => {
    googleTokens.set('tok-prem-000001', purchase('tok-prem-000001', { productId: 'rectification_premium', accountRef: users.b!.publicId, orderId: 'GPA.0001' }));
    const rej = await call('b', 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_premium', purchaseToken: 'tok-prem-000001' });
    assert.equal(rej.statusCode, 409);
    // K2: Google'da reddedilen ödeme hemen iade edilir; uygulama işlemi bitirir
    assert.deepEqual(refunded, ['GPA.0001']);
    assert.equal(rej.json().finish, true);
    assert.match(rej.json().message, /iade edildi/);
    googleTokens.set('tok-other-00001', purchase('tok-other-00001', { accountRef: users.a!.publicId }));
    assert.equal((await call('b', 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_standard', purchaseToken: 'tok-other-00001' })).json().error, 'PURCHASE_OTHER_ACCOUNT');
    assert.equal((await call('b', 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_standard', purchaseToken: 'tok-yok-0000001' })).statusCode, 422);
    assert.equal((await call('b', 'POST', '/v1/rectification/purchases/verify', { platform: 'ios', transactionId: '123' })).statusCode, 503);
  });

  it('başvuru erişimi: A kendi başvurusunu görür; B kimliği bilse de göremez ve değiştiremez; liste yalnız kendi başvuruları', async () => {
    const rightId = (await call('a', 'GET', '/v1/rectification/rights')).json().rights[0].id;
    const created = await call('a', 'POST', '/v1/rectification/applications', { rightId });
    assert.equal(created.statusCode, 201);
    const { id, reference } = created.json();
    assert.match(reference, /^PA-REK-2026-\d{6}$/);
    const mine = await call('a', 'GET', `/v1/rectification/applications/${id}`);
    assert.equal(mine.statusCode, 200);
    assert.equal(mine.json().reference, reference);
    assert.equal(mine.json().sufficiency.level, 'yetersiz');
    assert.equal((await call('b', 'GET', `/v1/rectification/applications/${id}`)).statusCode, 404);
    assert.equal((await call('b', 'PATCH', `/v1/rectification/applications/${id}`, { knowledge: 'bilinmiyor' })).statusCode, 404);
    assert.equal((await call('b', 'POST', `/v1/rectification/applications/${id}/submit`, { consents: [] })).statusCode, 404);
    assert.equal((await call('b', 'GET', '/v1/rectification/applications')).json().applications.length, 0);
    assert.equal((await call('a', 'GET', '/v1/rectification/applications')).json().applications.length, 1);
    // B, A'nın hakkıyla başvuru açamaz
    assert.equal((await call('b', 'POST', '/v1/rectification/applications', { rightId })).statusCode, 404);
  });

  it('katalog: hassas türler ayar kapalıyken listelenmez', async () => {
    const c = (await call('a', 'GET', '/v1/rectification/catalog')).json();
    assert.ok(c.types.length > 40);
    assert.ok(!c.types.some((t: { key: string }) => t.key === 'anne_kaybi' || t.key === 'ameliyat'));
    assert.deepEqual(c.categories, ['iliski', 'aile', 'saglik', 'kariyer', 'egitim', 'yerlesim', 'maddi', 'hukuki']);
  });
});
