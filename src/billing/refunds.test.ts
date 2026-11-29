import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { currentPlan, grantManual } from './entitlements.ts';
import { openRefundRequests, resolveRefundRequest } from './refunds.ts';
import type { StoreSubscription } from './store-types.ts';
import { syncStoreSubscription } from './subscriptions.ts';

/** H-06: kullanılmayan süre iadesi talebi (m.25, 15 gün). */
describe('kullanılmayan süre iadesi (H-06)', () => {
  const NOW = new Date('2026-11-21T10:00:00Z');
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let user: { userId: string; publicId: string; token: string };
  let manualOnly: { userId: string; publicId: string; token: string };

  const req = (who: { token: string }, method: 'GET' | 'POST', payload?: object) =>
    app.inject({ method, url: '/v1/billing/refund-requests', ...(payload ? { payload } : {}), headers: { authorization: `Bearer ${who.token}` } });
  const me = async (who: { token: string }) =>
    (await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: `Bearer ${who.token}` } })).json();
  const storeSub = (over: Partial<StoreSubscription> = {}): StoreSubscription => ({
    source: 'google_play', storeRef: 'tok-iade-test-1', accountRef: user.publicId, product: 'premium-yillik', storeProductId: 'premium_yillik',
    startsAt: at(-65), expiresAt: at(300), revokedAt: null, supersedes: null, needsAck: false, test: false, trial: false, periodStart: null, ...over,
  });

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('x'); }, apple: async () => { throw new Error('x'); },
        now: () => NOW,
      },
    });
    await app.ready();
    const mk = async (email: string) => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
      return { userId: u.userId, publicId: u.publicId, token: await createSession(db, u.userId, NOW, 30) };
    };
    user = await mk('abone@x.co');
    manualOnly = await mk('elle@x.co');
    await grantManual(db, manualOnly.userId, 30, NOW);
    await syncStoreSubscription(db, 'google_play', 'tok-iade-test-1', async () => storeSub(), NOW);
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('yalnızca mağaza aboneliği olan kullanıcı iade isteyebilir (elle verilen hak için değil)', async () => {
    const r = (await req(manualOnly, 'GET')).json();
    assert.equal(r.eligible, null);
    assert.equal((await req(manualOnly, 'POST', { reason: 'kullanmiyorum', confirm: true })).statusCode, 422);
  });

  it('uygun abonelik ve kalan gün gösterilir; onay ve listeden gerekçe zorunlu', async () => {
    const r = (await req(user, 'GET')).json();
    assert.deepEqual(r.eligible, { source: 'google_play', product: 'premium-yillik', paidUntil: at(300).toISOString(), unusedDays: 300 });
    assert.equal(r.dueDays, 15);
    assert.equal((await req(user, 'POST', { reason: 'kullanmiyorum' })).statusCode, 400);
    assert.equal((await req(user, 'POST', { reason: 'saglik', confirm: true })).statusCode, 400);
  });

  it('talep alınır: son tarih 15 gün sonra; aynı abonelik için ikinci açık talep 409', async () => {
    const r = await req(user, 'POST', { reason: 'kullanmiyorum', confirm: true, not: 'serbest metin saklanmaz' });
    assert.equal(r.statusCode, 201);
    const t = r.json();
    assert.equal(t.status, 'alindi');
    assert.equal(t.unusedDays, 300);
    assert.equal(t.dueAt, at(15).toISOString());
    assert.equal(JSON.stringify(t).includes('serbest metin'), false);
    assert.equal((await req(user, 'POST', { reason: 'diger', confirm: true })).statusCode, 409);
    assert.equal((await me(user)).premium, true); // talep sonuçlanana kadar Premium sürer
  });

  it('destek kabul edince Premium hemen kapanır; mağazadan gelen sonraki "etkin" yanıt onu yeniden açamaz', async () => {
    const [t] = (await req(user, 'GET')).json().requests;
    assert.equal(await resolveRefundRequest(db, t.id, 'kabul', 'Play Console kısmi iade', NOW), true);
    assert.equal(await resolveRefundRequest(db, t.id, 'ret', 'ikinci kez', NOW), false); // zaten sonuçlandı
    assert.equal((await me(user)).premium, false);
    await syncStoreSubscription(db, 'google_play', 'tok-iade-test-1', async () => storeSub(), NOW);
    assert.equal((await me(user)).premium, false);
    assert.equal((await req(user, 'GET')).json().requests[0].status, 'kabul');
  });

  it('iade talepleri veri dışa aktarımında yer alır', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/me/export', headers: { authorization: `Bearer ${user.token}` } });
    const rows = r.json().refundRequests;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'kabul');
  });
});

/** Denetim 2026-11-29 #15 (iade kilidi yalnız iade edilen döneme) ve #16 (deneme ve Sandbox/test iadeye uygun değil). */
describe('iade kilidi ve uygunluk (denetim #15, #16)', () => {
  const NOW = new Date('2026-11-21T10:00:00Z');
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  type Who = { userId: string; publicId: string; token: string };
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let n = 0;

  const req = (who: Who, method: 'GET' | 'POST', payload?: object) =>
    app.inject({ method, url: '/v1/billing/refund-requests', ...(payload ? { payload } : {}), headers: { authorization: `Bearer ${who.token}` } });
  const mk = async (): Promise<Who> => {
    const email = `kilit-${++n}@x.co`;
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    return { userId: u.userId, publicId: u.publicId, token: await createSession(db, u.userId, NOW, 30) };
  };
  const sub = (who: Who, storeRef: string, over: Partial<StoreSubscription> = {}): StoreSubscription => ({
    source: 'google_play', storeRef, accountRef: who.publicId, product: 'premium-aylik', storeProductId: 'premium_aylik',
    startsAt: at(-10), expiresAt: at(20), revokedAt: null, supersedes: null, needsAck: false, test: false, trial: false, periodStart: null, ...over,
  });
  const sync = (s: StoreSubscription, when = NOW) => syncStoreSubscription(db, s.source, s.storeRef, async () => s, when);
  const premiumAt = async (who: Who, when: Date) => (await currentPlan(db, who.userId, when)).premium;
  /** Kullanıcı uygulamadan talep açar, destek kabul eder. */
  const refund = async (who: Who) => {
    const r = await req(who, 'POST', { reason: 'kullanmiyorum', confirm: true });
    assert.equal(r.statusCode, 201);
    assert.equal(await resolveRefundRequest(db, r.json().id, 'kabul', 'kısmi iade', NOW), true);
  };

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('x'); }, apple: async () => { throw new Error('x'); },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('#15 Google: iade edilen dönem yeniden açılmaz; aynı abonelikte iade sonrası yenilenen dönem hakkı kilit bitişinden açar', async () => {
    const u = await mk();
    await sync(sub(u, 'tok-kilit-g-001'));
    await refund(u);
    assert.equal(await premiumAt(u, NOW), false);
    // Mağaza aynı (iade edilen) dönemi "etkin" bildirir: kapalı kalır
    await sync(sub(u, 'tok-kilit-g-001'));
    assert.equal(await premiumAt(u, NOW), false);
    assert.equal(await premiumAt(u, at(19)), false);
    // Kullanıcı yeniden ödedi: yenileme iade edilen dönemin bitişinden (at(20)) sonra, at(50)'ye kadar
    await sync(sub(u, 'tok-kilit-g-001', { expiresAt: at(50) }));
    assert.equal(await premiumAt(u, NOW), false); // iade edilen dönemin kalanı geri gelmez
    assert.equal(await premiumAt(u, at(19)), false);
    assert.equal(await premiumAt(u, at(21)), true);
    const { rows } = await db.query<{ starts_at: Date }>(`select starts_at from entitlements where store_ref = 'tok-kilit-g-001'`);
    assert.deepEqual(new Date(rows[0]!.starts_at), at(20));
    // Aynı yanıt yeniden gelince değişmez
    await sync(sub(u, 'tok-kilit-g-001', { expiresAt: at(50) }), at(21));
    assert.equal(await premiumAt(u, at(21)), true);
  });

  it('#15 Apple: iadeden sonra başlayan yeni işlem (yükseltme) hakkı hemen açar; iadeden önceki işlem açmaz', async () => {
    const u = await mk();
    const a = (over: Partial<StoreSubscription>) => sub(u, '2000000777', { source: 'app_store', periodStart: at(-10), ...over });
    await sync(a({}));
    await refund(u);
    // İadeden önceki işlem (periodStart < kabul anı), bitiş iade edilen dönem içinde: kapalı
    await sync(a({ expiresAt: at(20) }), at(1));
    assert.equal(await premiumAt(u, at(1)), false);
    // İadeden sonra ödenen yeni işlem: at(2)'den at(367)'ye
    await sync(a({ product: 'premium-yillik', storeProductId: 'premium_yillik', periodStart: at(2), expiresAt: at(367) }), at(2));
    assert.equal(await premiumAt(u, at(1)), false);
    assert.equal(await premiumAt(u, at(2)), true);
    assert.equal(await premiumAt(u, at(100)), true);
  });

  it('#15 iade sonrası açılan dönem yeniden iade edilirse o dönem de kilitlenir; sonraki ödenmiş dönem yine açar', async () => {
    const u = await mk();
    await sync(sub(u, 'tok-kilit-g-002'));
    await refund(u);
    const reopened = await sync(sub(u, 'tok-kilit-g-002', { expiresAt: at(50) }), at(21));
    assert.equal(reopened?.ok && reopened.entitled, true);
    const { rows } = await db.query<{ id: string }>(
      `insert into refund_requests (user_id, entitlement_id, reason, paid_until, unused_days, created_at, due_at)
       select user_id, id, 'diger', expires_at, 29, $1, $1 from entitlements where store_ref = 'tok-kilit-g-002' returning public_id::text as id`,
      [at(21)],
    );
    assert.equal(await resolveRefundRequest(db, rows[0]!.id, 'kabul', 'ikinci iade', at(21)), true);
    await sync(sub(u, 'tok-kilit-g-002', { expiresAt: at(50) }), at(22));
    assert.equal(await premiumAt(u, at(22)), false);
    await sync(sub(u, 'tok-kilit-g-002', { expiresAt: at(80) }), at(22));
    assert.equal(await premiumAt(u, at(49)), false);
    assert.equal(await premiumAt(u, at(51)), true);
  });

  it('#16 ücretsiz deneme dönemi iadeye uygun değil ve işaretli', async () => {
    const u = await mk();
    await sync(sub(u, 'tok-deneme-0001', { trial: true, expiresAt: at(5) }));
    const r = (await req(u, 'GET')).json();
    assert.equal(r.eligible, null);
    assert.deepEqual(r.excluded, { source: 'google_play', product: 'premium-aylik', paidUntil: at(5).toISOString(), reason: 'deneme' });
    assert.equal((await req(u, 'POST', { reason: 'kullanmiyorum', confirm: true })).statusCode, 422);
    // Deneme ödenmiş döneme dönüşünce uygun olur
    await sync(sub(u, 'tok-deneme-0001', { trial: false, expiresAt: at(35) }));
    const p = (await req(u, 'GET')).json();
    assert.equal(p.excluded, null);
    assert.equal(p.eligible.unusedDays, 35);
  });

  it('#16 Sandbox/test aboneliği iadeye uygun değil ve işaretli; aynı kullanıcının ödenmiş aboneliği uygun kalır', async () => {
    const u = await mk();
    await sync(sub(u, '2000000888', { source: 'app_store', test: true, expiresAt: at(25) }));
    const r = (await req(u, 'GET')).json();
    assert.equal(r.eligible, null);
    assert.equal(r.excluded.reason, 'test');
    assert.equal(r.excluded.source, 'app_store');
    assert.equal((await req(u, 'POST', { reason: 'kullanmiyorum', confirm: true })).statusCode, 422);
    await sync(sub(u, 'tok-odenmis-0001', { expiresAt: at(10) }));
    const p = (await req(u, 'GET')).json();
    assert.equal(p.excluded, null);
    assert.equal(p.eligible.source, 'google_play');
    assert.equal(p.eligible.unusedDays, 10);
  });

  it('#16 deneme/test aboneliğine ait (düzeltme öncesi açılmış) talep kullanıcı listesinde ve destek listesinde işaretli', async () => {
    const u = await mk();
    await sync(sub(u, '2000000999', { source: 'app_store', test: true }));
    await sync(sub(u, 'tok-deneme-0002', { trial: true }));
    await db.query(
      `insert into refund_requests (user_id, entitlement_id, reason, paid_until, unused_days, created_at, due_at)
       select user_id, id, 'diger', expires_at, 20, $1, $1 from entitlements where store_ref in ('2000000999', 'tok-deneme-0002') order by id`,
      [NOW],
    );
    const list = (await req(u, 'GET')).json().requests as { test: boolean; trial: boolean }[];
    assert.deepEqual(list.map((x) => [x.test, x.trial]).sort(), [[false, true], [true, false]]);
    const open = (await openRefundRequests(db, NOW)).filter((x) => x.email === `kilit-${n}@x.co`);
    assert.deepEqual(open.map((x) => [x.is_test, x.is_trial]).sort(), [[false, true], [true, false]]);
  });
});
