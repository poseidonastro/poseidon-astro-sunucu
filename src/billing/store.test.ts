import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { Status } from '@apple/app-store-server-library';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { appleSubscription } from './apple.ts';
import { createPushVerifier, googleSubscription } from './google.ts';
import { StoreVerificationError, type StoreClients, type StoreSubscription } from './store-types.ts';

const NOW = new Date('2026-11-21T10:00:00Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

describe('mağaza verisinin çevrilmesi (K26-A)', () => {
  const tx = {
    originalTransactionId: '2000000111',
    transactionId: '2000000222',
    productId: 'premium_yillik',
    originalPurchaseDate: at(-3).getTime(),
    expiresDate: at(4).getTime(),
    appAccountToken: '0193A1B2-0000-7000-8000-000000000001',
  };

  it('Apple: etkin abonelik; hesap bağı küçük harfe çevrilir; ürün eşlenir; Sandbox test sayılır', () => {
    const s = appleSubscription(tx, Status.ACTIVE, null);
    assert.equal(s.storeRef, '2000000111');
    assert.equal(s.product, 'premium-yillik');
    assert.equal(s.accountRef, '0193a1b2-0000-7000-8000-000000000001');
    assert.deepEqual(s.expiresAt, at(4));
    assert.equal(s.revokedAt, null);
    assert.equal(s.test, false);
    assert.equal(appleSubscription({ ...tx, environment: 'Sandbox' }, Status.ACTIVE, null).test, true);
  });

  it('Apple: ödeme sorunu ek süresinde hak ek süre sonuna kadar sürer', () => {
    const s = appleSubscription({ ...tx, expiresDate: at(-1).getTime() }, Status.BILLING_GRACE_PERIOD, { gracePeriodExpiresDate: at(5).getTime() });
    assert.deepEqual(s.expiresAt, at(5));
  });

  it('Apple: iade edilen işlem geri alınır; bilinmeyen ürün ve abonelik dışı işlem reddedilir', () => {
    const s = appleSubscription({ ...tx, revocationDate: at(-1).getTime() }, Status.REVOKED, null);
    assert.deepEqual(s.revokedAt, at(-1));
    assert.throws(() => appleSubscription({ ...tx, productId: 'baska' }, Status.ACTIVE, null), StoreVerificationError);
    const { expiresDate: _omit, ...noExpiry } = tx;
    assert.throws(() => appleSubscription(noExpiry, Status.ACTIVE, null), StoreVerificationError);
  });

  const v2 = {
    startTime: at(-30).toISOString(),
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
    externalAccountIdentifiers: { obfuscatedExternalAccountId: '0193A1B2-0000-7000-8000-000000000001' },
    lineItems: [
      { productId: 'premium_aylik', expiryTime: at(1).toISOString() },
      { productId: 'premium_aylik', expiryTime: at(-29).toISOString() },
    ],
  };

  it('Google: en geç biten kalem esas alınır; iptal edilmiş (yenilemesi kapalı) abonelikte hak süre sonuna kadar sürer', () => {
    const s = googleSubscription(v2, 'tok-1234567890', NOW);
    assert.deepEqual(s.expiresAt, at(1));
    assert.equal(s.product, 'premium-aylik');
    assert.equal(s.storeProductId, 'premium_aylik');
    assert.equal(s.accountRef, '0193a1b2-0000-7000-8000-000000000001');
    assert.equal(s.revokedAt, null);
    assert.equal(s.needsAck, false);
    assert.equal(googleSubscription({ ...v2, subscriptionState: 'SUBSCRIPTION_STATE_CANCELED' }, 'tok-1234567890', NOW).revokedAt, null);
  });

  it('Google: 6 aylık ürün (premium_6aylik) tanınır; süre mağazanın bitiş zamanından okunur', () => {
    const six = { ...v2, lineItems: [{ productId: 'premium_6aylik', expiryTime: at(182).toISOString() }] };
    const s = googleSubscription(six, 'tok-1234567890', NOW);
    assert.equal(s.product, 'premium-6aylik');
    assert.equal(s.storeProductId, 'premium_6aylik');
    assert.deepEqual(s.expiresAt, at(182));
    assert.throws(() => googleSubscription({ ...v2, lineItems: [{ productId: 'premium_3aylik', expiryTime: at(90).toISOString() }] }, 'tok-1234567890', NOW), StoreVerificationError);
  });

  it('Google: askıda / süresi dolmuş abonelikte hak yok; yükseltmede eski belirteç bildirilir; onay ve test bilgisi', () => {
    assert.deepEqual(googleSubscription({ ...v2, subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD' }, 'tok-1234567890', NOW).revokedAt, NOW);
    assert.deepEqual(googleSubscription({ ...v2, subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' }, 'tok-1234567890', NOW).revokedAt, NOW);
    assert.equal(googleSubscription({ ...v2, linkedPurchaseToken: 'eski-1234567890' }, 'tok-1234567890', NOW).supersedes, 'eski-1234567890');
    assert.equal(googleSubscription({ ...v2, acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING' }, 'tok-1234567890', NOW).needsAck, true);
    // Hakkı olmayan satın alma onaylanmaz
    assert.equal(googleSubscription({ ...v2, acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING', subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD' }, 'tok-1234567890', NOW).needsAck, false);
    assert.equal(googleSubscription({ ...v2, testPurchase: {} }, 'tok-1234567890', NOW).test, true);
  });

  it('deneme dönemi işaretlenir (denetim #16); Apple dönem başlangıcı son işlemden okunur, Google vermez (#15)', () => {
    assert.equal(appleSubscription(tx, Status.ACTIVE, null).trial, false);
    assert.equal(appleSubscription({ ...tx, offerType: 1, offerDiscountType: 'FREE_TRIAL' }, Status.ACTIVE, null).trial, true);
    assert.equal(appleSubscription({ ...tx, offerType: 1, offerDiscountType: 'PAY_AS_YOU_GO' }, Status.ACTIVE, null).trial, false);
    assert.equal(appleSubscription(tx, Status.ACTIVE, null).periodStart, null);
    assert.deepEqual(appleSubscription({ ...tx, purchaseDate: at(-1).getTime() }, Status.ACTIVE, null).periodStart, at(-1));
    assert.equal(googleSubscription(v2, 'tok-1234567890', NOW).trial, false);
    const trial = { ...v2, lineItems: [{ productId: 'premium_aylik', expiryTime: at(7).toISOString(), offerPhase: { freeTrial: {} } }] };
    assert.equal(googleSubscription(trial, 'tok-1234567890', NOW).trial, true);
    assert.equal(googleSubscription(trial, 'tok-1234567890', NOW).periodStart, null);
  });

  it('Google: bekleyen ödeme hak vermez ve "bekliyor" olarak ayrılır (Codex incelemesi)', () => {
    const { startTime: _s, ...pending } = v2;
    assert.throws(
      () => googleSubscription({ ...pending, subscriptionState: 'SUBSCRIPTION_STATE_PENDING' }, 'tok-1234567890', NOW),
      (e: unknown) => e instanceof StoreVerificationError && e.kind === 'PENDING',
    );
    assert.throws(
      () => googleSubscription({ ...pending, subscriptionState: 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED' }, 'tok-1234567890', NOW),
      (e: unknown) => e instanceof StoreVerificationError && e.kind === 'INVALID',
    );
  });

  it('yurt dışı: Apple storefront (alpha-3) alpha-2 olur, para birimi ve fiyat (milibirim → mikro) okunur; yoksa bilinmiyor', () => {
    const us = appleSubscription({ ...tx, storefront: 'USA', storefrontId: '143441', currency: 'USD', price: 4990 }, Status.ACTIVE, null);
    assert.deepEqual([us.country, us.currency, us.priceMicros], ['US', 'USD', 4_990_000]);
    const tr = appleSubscription({ ...tx, storefront: 'TUR', currency: 'TRY', price: 169990 }, Status.ACTIVE, null);
    assert.deepEqual([tr.country, tr.currency, tr.priceMicros], ['TR', 'TRY', 169_990_000]);
    const de = appleSubscription({ ...tx, storefront: 'DEU', currency: 'EUR', price: 0, offerType: 1, offerDiscountType: 'FREE_TRIAL' }, Status.ACTIVE, null);
    assert.deepEqual([de.country, de.currency, de.priceMicros], ['DE', 'EUR', 0]); // deneme işleminde fiyat 0
    const none = appleSubscription(tx, Status.ACTIVE, null);
    assert.deepEqual([none.country, none.currency, none.priceMicros], [null, null, null]);
    // Biçim dışı değer yazılmaz (tahmin yok); tabloda olmayan geçerli alpha-3 olduğu gibi kalır
    const bad = appleSubscription({ ...tx, storefront: 'TÜR', currency: 'US', price: -1 }, Status.ACTIVE, null);
    assert.deepEqual([bad.country, bad.currency, bad.priceMicros], [null, null, null]);
    assert.equal(appleSubscription({ ...tx, storefront: 'QQQ' }, Status.ACTIVE, null).country, 'QQQ');
  });

  it('yurt dışı: Google regionCode ülke, recurringPrice para birimi olur; fiyat yazılmaz; ön ödemeli planda para birimi bilinmiyor', () => {
    const recurring = { ...v2, regionCode: 'DE', lineItems: [{ productId: 'premium_aylik', expiryTime: at(1).toISOString(), autoRenewingPlan: { autoRenewEnabled: true, recurringPrice: { currencyCode: 'EUR', units: '4', nanos: 990000000 } } }] };
    const s = googleSubscription(recurring, 'tok-1234567890', NOW);
    assert.deepEqual([s.country, s.currency, s.priceMicros], ['DE', 'EUR', null]);
    const prepaid = googleSubscription({ ...v2, regionCode: 'tr' }, 'tok-1234567890', NOW);
    assert.deepEqual([prepaid.country, prepaid.currency, prepaid.priceMicros], ['TR', null, null]);
    const none = googleSubscription(v2, 'tok-1234567890', NOW);
    assert.deepEqual([none.country, none.currency], [null, null]);
  });
});

describe('Google bildirim (Pub/Sub push) kimlik doğrulaması', () => {
  let keys: JWTVerifyGetKey;
  let sign: (claims: Record<string, unknown>, aud?: string) => Promise<string>;
  const SA = 'rtdn@poseidon.iam.gserviceaccount.com';
  const AUD = 'https://api.example.com/v1/billing/google/rtdn';

  before(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] });
    sign = (claims, aud = AUD) =>
      new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer('https://accounts.google.com')
        .setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(privateKey);
  });

  it('yalnızca doğru kitle ve doğru hizmet hesabı kabul edilir', async () => {
    const verify = createPushVerifier({ pushAudience: AUD, pushServiceAccount: SA, pushKeys: keys });
    assert.equal(await verify(`Bearer ${await sign({ email: SA, email_verified: true })}`), true);
    assert.equal(await verify(`Bearer ${await sign({ email: 'baska@x.iam.gserviceaccount.com', email_verified: true })}`), false);
    assert.equal(await verify(`Bearer ${await sign({ email: SA, email_verified: true }, 'https://baska')}`), false);
    assert.equal(await verify(undefined), false);
    assert.equal(await verify('Bearer bozuk'), false);
  });
});

describe('satın alma uç noktaları (K26-A)', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let alice: { userId: string; publicId: string; token: string };
  let bob: { userId: string; publicId: string; token: string };
  // Sahte mağaza: GÜNCEL durum (kimlik → abonelik). Bildirimler yalnızca "değişti" sinyalidir; durum buradan okunur.
  const appleState = new Map<string, StoreSubscription | Error>();
  const appleTx = new Map<string, string>(); // transactionId → originalTransactionId
  const appleNotifications = new Map<string, string | null>(); // imzalı yük → originalTransactionId
  const googleState = new Map<string, StoreSubscription | Error>();
  const acked: string[] = [];
  let ackFails = false;

  const read = (m: Map<string, StoreSubscription | Error>, k: string) => {
    const v = m.get(k);
    if (!v) throw new StoreVerificationError('yok', 'NOT_FOUND');
    if (v instanceof Error) throw v;
    return v;
  };
  const stores: StoreClients = {
    apple: {
      async resolveRef(id) {
        const ref = appleTx.get(id);
        if (!ref) throw new StoreVerificationError('yok', 'NOT_FOUND');
        return { ref, sandbox: false };
      },
      async current(ref) { return read(appleState, ref); },
      async refFromNotification(payload) {
        if (!appleNotifications.has(payload)) throw new StoreVerificationError('imza geçersiz');
        const ref = appleNotifications.get(payload)!;
        return ref === null ? null : { ref, sandbox: false };
      },
    },
    google: {
      packageName: 'com.poseidonastro.app',
      async current(token) { return read(googleState, token); },
      async acknowledge(sub) {
        if (ackFails) throw new StoreVerificationError('ağ', 'UNAVAILABLE');
        acked.push(sub.storeRef);
      },
      async verifyPush(header) { return header === 'Bearer gecerli'; },
    },
  };

  const sub = (over: Partial<StoreSubscription>): StoreSubscription => ({
    source: 'app_store', storeRef: '1000', accountRef: alice.publicId, product: 'premium-yillik', storeProductId: 'premium_yillik',
    startsAt: at(-1), expiresAt: at(6), revokedAt: null, supersedes: null, needsAck: false, test: false, trial: false, periodStart: null, ...over,
  });
  const g = (over: Partial<StoreSubscription>) =>
    sub({ source: 'google_play', accountRef: bob.publicId, product: 'premium-aylik', storeProductId: 'premium_aylik', ...over });
  const verify = (who: { token: string }, payload: object) =>
    app.inject({ method: 'POST', url: '/v1/billing/verify', payload, headers: { authorization: `Bearer ${who.token}` } });
  const me = async (who: { token: string }) =>
    (await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: `Bearer ${who.token}` } })).json();
  const appleNotify = (payload: string) =>
    app.inject({ method: 'POST', url: '/v1/billing/apple/notifications', payload: { signedPayload: payload.padEnd(24, '.') } });
  const rtdn = (data: object, auth = 'Bearer gecerli') =>
    app.inject({
      method: 'POST', url: '/v1/billing/google/rtdn', headers: { authorization: auth },
      payload: { message: { data: Buffer.from(JSON.stringify({ packageName: 'com.poseidonastro.app', ...data })).toString('base64') } },
    });
  const subNote = (token: string) => rtdn({ subscriptionNotification: { purchaseToken: token } });

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      stores,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });
    await app.ready();
    const mk = async (email: string) => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
      return { userId: u.userId, publicId: u.publicId, token: await createSession(db, u.userId, NOW, 30) };
    };
    alice = await mk('alice@x.co');
    bob = await mk('bob@x.co');
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('iOS satın alması doğrulanır ve hesaba bağlanır; yanıt "teslim edildi" der', async () => {
    appleTx.set('5001', '1000');
    appleState.set('1000', sub({ storeRef: '1000' }));
    const r = await verify(alice, { platform: 'ios', transactionId: '5001' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().status, 'delivered');
    assert.deepEqual(r.json().plan, { premium: true, premiumUntil: at(6).toISOString() });
  });

  it('başka hesaba bağlı abonelik 409 OTHER_ACCOUNT (bitirilebilir); hesap bağı olmayan 409 UNBOUND (bitirilmez)', async () => {
    const r = await verify(bob, { platform: 'ios', transactionId: '5001' });
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().error, 'PURCHASE_OTHER_ACCOUNT');
    appleTx.set('5002', '2000');
    appleState.set('2000', sub({ storeRef: '2000', accountRef: alice.publicId }));
    assert.equal((await verify(bob, { platform: 'ios', transactionId: '5002' })).json().error, 'PURCHASE_OTHER_ACCOUNT');
    appleTx.set('5003', '3000');
    appleState.set('3000', sub({ storeRef: '3000', accountRef: null }));
    assert.equal((await verify(bob, { platform: 'ios', transactionId: '5003' })).json().error, 'PURCHASE_UNBOUND');
    assert.equal((await me(bob)).premium, false);
  });

  it('süresi dolmuş satın alma kaydedilir ama "hak yok" döner (uygulama "Premium açıldı" demez)', async () => {
    appleTx.set('5005', '5000');
    appleState.set('5000', sub({ storeRef: '5000', accountRef: alice.publicId, startsAt: at(-40), expiresAt: at(-5) }));
    const r = await verify(alice, { platform: 'ios', transactionId: '5005' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().status, 'not_entitled');
  });

  it('geçersiz gövde 400, bulunamayan işlem 422, mağazaya ulaşılamazsa 503, oturumsuz 401', async () => {
    assert.equal((await verify(alice, { platform: 'ios', transactionId: 'abc' })).statusCode, 400);
    assert.equal((await verify(alice, { platform: 'windows', transactionId: '1' })).statusCode, 400);
    assert.equal((await verify(alice, { platform: 'ios', transactionId: '9999' })).statusCode, 422);
    appleTx.set('5004', '4000');
    appleState.set('4000', new StoreVerificationError('ağ', 'UNAVAILABLE'));
    assert.equal((await verify(alice, { platform: 'ios', transactionId: '5004' })).statusCode, 503);
    assert.equal((await app.inject({ method: 'POST', url: '/v1/billing/verify', payload: { platform: 'ios', transactionId: '1' } })).statusCode, 401);
  });

  it('Apple bildirimi durumu mağazadan yeniden okur: yenileme uzatır, iade kapatır, gecikmiş eski bildirim iadeyi geri açamaz', async () => {
    appleNotifications.set('yenileme'.padEnd(24, '.'), '1000');
    appleState.set('1000', sub({ storeRef: '1000', expiresAt: at(371) }));
    assert.equal((await appleNotify('yenileme')).statusCode, 200);
    assert.equal((await me(alice)).premiumUntil, at(371).toISOString());

    appleNotifications.set('iade'.padEnd(24, '.'), '1000');
    appleState.set('1000', sub({ storeRef: '1000', expiresAt: at(371), revokedAt: NOW }));
    await appleNotify('iade');
    // (Alice'in başka bir aboneliği de var — 2000 —; bu yüzden plan yerine ilgili kayıt denetlenir.)
    const revoked1000 = async () =>
      (await db.query<{ r: boolean }>(`select revoked_at is not null as r from entitlements where store_ref = '1000'`)).rows[0]!.r;
    assert.equal(await revoked1000(), true);
    assert.notEqual((await me(alice)).premiumUntil, at(371).toISOString());

    // Codex bulgusu: daha önce imzalanmış "yenileme" bildirimi gecikmeli tekrar gelir; mağazanın güncel durumu iade → kapalı kalır
    assert.equal((await appleNotify('yenileme')).statusCode, 200);
    assert.equal(await revoked1000(), true);
  });

  it('Apple bildirimi: imzasız 400; bilinmeyen hesaba aitse kayıt açılmaz ama 200; mağazaya ulaşılamazsa 503 (Apple yeniden gönderir)', async () => {
    assert.equal((await appleNotify('sahte')).statusCode, 400);
    appleNotifications.set('yabanci'.padEnd(24, '.'), '7000');
    appleState.set('7000', sub({ storeRef: '7000', accountRef: '0193a1b2-0000-7000-8000-00000000dead' }));
    assert.equal((await appleNotify('yabanci')).statusCode, 200);
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from entitlements where store_ref = '7000'`);
    assert.equal(rows[0]!.n, 0);
    appleNotifications.set('gecici'.padEnd(24, '.'), '4000');
    assert.equal((await appleNotify('gecici')).statusCode, 503);
  });

  it('Android: bekleyen ödeme 202 (kayıt yok); tamamlanınca doğrulanır ve sunucu Google\'a onaylar', async () => {
    googleState.set('tok-aylik-0000', new StoreVerificationError('ödeme bekliyor', 'PENDING'));
    const pending = await verify(bob, { platform: 'android', purchaseToken: 'tok-aylik-0000' });
    assert.equal(pending.statusCode, 202);
    assert.equal(pending.json().status, 'pending');
    assert.equal((await me(bob)).premium, false);

    // Ödeme tamamlandı; uygulama kapalı olsa da RTDN hakkı açar ve satın almayı onaylar (3 gün sınırı)
    googleState.set('tok-aylik-0000', g({ storeRef: 'tok-aylik-0000', expiresAt: at(30), needsAck: true }));
    assert.equal((await subNote('tok-aylik-0000')).statusCode, 200);
    assert.equal((await me(bob)).premium, true);
    assert.deepEqual(acked, ['tok-aylik-0000']);
  });

  it('RTDN: yetkisiz 401; başka paket yok sayılır; onay başarısızsa 503 (yeniden denenir); Google erişilemezse 503', async () => {
    assert.equal((await subNote('tok-aylik-0000').then(() => rtdn({ subscriptionNotification: { purchaseToken: 'tok-aylik-0000' } }, 'Bearer sahte'))).statusCode, 401);
    const other = await app.inject({
      method: 'POST', url: '/v1/billing/google/rtdn', headers: { authorization: 'Bearer gecerli' },
      payload: { message: { data: Buffer.from(JSON.stringify({ packageName: 'com.baska', subscriptionNotification: { purchaseToken: 'tok-aylik-0000' } })).toString('base64') } },
    });
    assert.equal(other.statusCode, 200);
    googleState.set('tok-ack-000000', g({ storeRef: 'tok-ack-000000', expiresAt: at(30), needsAck: true }));
    ackFails = true;
    assert.equal((await subNote('tok-ack-000000')).statusCode, 503);
    ackFails = false;
    googleState.set('tok-hata-00000', new StoreVerificationError('ağ', 'UNAVAILABLE'));
    assert.equal((await subNote('tok-hata-00000')).statusCode, 503);
    assert.equal((await rtdn({ testNotification: { version: '1.0' } })).statusCode, 200);
  });

  it('Android yükseltme: eski satın alma kalıcı kapanır, sonradan gelen "etkin" yanıtı onu yeniden açamaz', async () => {
    googleState.set('tok-yillik-000', g({ storeRef: 'tok-yillik-000', product: 'premium-yillik', storeProductId: 'premium_yillik', expiresAt: at(365), supersedes: 'tok-aylik-0000' }));
    assert.equal((await verify(bob, { platform: 'android', purchaseToken: 'tok-yillik-000' })).statusCode, 200);
    // Eski belirteç için gecikmiş, hâlâ "etkin" görünen yanıt
    await subNote('tok-aylik-0000');
    const { rows } = await db.query<{ store_ref: string; revoked: boolean; superseded: boolean }>(
      `select store_ref, revoked_at is not null as revoked, superseded from entitlements where store_ref in ('tok-aylik-0000', 'tok-yillik-000') order by store_ref`,
    );
    assert.deepEqual(rows, [
      { store_ref: 'tok-aylik-0000', revoked: true, superseded: true },
      { store_ref: 'tok-yillik-000', revoked: false, superseded: false },
    ]);
  });

  it('Android yükseltme zinciri sahibine aittir: yeni satın almadaki hesap bağı başka hesabı gösterirse çelişki (bitirilmez)', async () => {
    googleState.set('tok-capraz-000', g({ storeRef: 'tok-capraz-000', accountRef: alice.publicId, supersedes: 'tok-yillik-000' }));
    assert.equal((await verify(alice, { platform: 'android', purchaseToken: 'tok-capraz-000' })).json().error, 'PURCHASE_UNBOUND');
    // Hiçbir kullanıcıyla eşleşmeyen hesap bağı da kabul edilmez (Codex 2. inceleme)
    googleState.set('tok-capraz-111', g({ storeRef: 'tok-capraz-111', accountRef: '0193a1b2-0000-7000-8000-00000000beef', supersedes: 'tok-yillik-000' }));
    await subNote('tok-capraz-111');
    assert.equal((await db.query<{ n: number }>(`select count(*)::int as n from entitlements where store_ref = 'tok-capraz-111'`)).rows[0]!.n, 0);
    await subNote('tok-capraz-000');
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from entitlements where store_ref = 'tok-capraz-000'`);
    assert.equal(rows[0]!.n, 0);
  });

  it('Android iade: satın alma artık sorgulanamıyorsa imzalı iade bildirimiyle hak kapanır', async () => {
    googleState.set('tok-iade-00000', g({ storeRef: 'tok-iade-00000', accountRef: alice.publicId, expiresAt: at(20) }));
    await verify(alice, { platform: 'android', purchaseToken: 'tok-iade-00000' });
    googleState.delete('tok-iade-00000');
    assert.equal((await rtdn({ voidedPurchaseNotification: { purchaseToken: 'tok-iade-00000' } })).statusCode, 200);
    const { rows } = await db.query<{ revoked: boolean }>(`select revoked_at is not null as revoked from entitlements where store_ref = 'tok-iade-00000'`);
    assert.equal(rows[0]!.revoked, true);
  });

  it('Android yükseltme: yeni satın alma eskisinden ÖNCE gelirse eski belirteç sonradan etkin olarak eklenemez', async () => {
    googleState.set('tok-yeni-00000', g({ storeRef: 'tok-yeni-00000', accountRef: alice.publicId, supersedes: 'tok-eski-00000', expiresAt: at(365) }));
    assert.equal((await verify(alice, { platform: 'android', purchaseToken: 'tok-yeni-00000' })).statusCode, 200);
    googleState.set('tok-eski-00000', g({ storeRef: 'tok-eski-00000', accountRef: alice.publicId, expiresAt: at(20) }));
    await subNote('tok-eski-00000');
    const { rows } = await db.query<{ revoked: boolean; superseded: boolean }>(
      `select revoked_at is not null as revoked, superseded from entitlements where store_ref = 'tok-eski-00000'`,
    );
    assert.deepEqual(rows, [{ revoked: true, superseded: true }]);
  });

  it('başka hesaba ait yeni satın alma, yanlış oturumdan doğrulansa da asıl sahibine işlenir (sonra bitirilebilir)', async () => {
    appleTx.set('5009', '9000');
    appleState.set('9000', sub({ storeRef: '9000', accountRef: bob.publicId, expiresAt: at(400) }));
    const r = await verify(alice, { platform: 'ios', transactionId: '5009' });
    assert.equal(r.json().error, 'PURCHASE_OTHER_ACCOUNT');
    assert.equal((await me(bob)).premiumUntil, at(400).toISOString());
  });

  it('mağaza yapılandırılmamışsa 503', async () => {
    const bare = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false,
      auth: { db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30, emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('x'); }, apple: async () => { throw new Error('x'); }, now: () => NOW },
    });
    await bare.ready();
    const r = await bare.inject({ method: 'POST', url: '/v1/billing/verify', payload: { platform: 'ios', transactionId: '1' }, headers: { authorization: `Bearer ${alice.token}` } });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'STORE_NOT_CONFIGURED');
    await bare.close();
  });

  it('Android 6 aylık abonelik (premium_6aylik) doğrulanır ve hak tablosuna yazılır', async () => {
    googleState.set('tok-6aylik-000', g({ storeRef: 'tok-6aylik-000', product: 'premium-6aylik', storeProductId: 'premium_6aylik', expiresAt: at(182) }));
    assert.equal((await verify(bob, { platform: 'android', purchaseToken: 'tok-6aylik-000' })).statusCode, 200);
    const { rows } = await db.query<{ product: string }>(`select product from entitlements where store_ref = 'tok-6aylik-000'`);
    assert.deepEqual(rows, [{ product: 'premium-6aylik' }]);
  });
});
