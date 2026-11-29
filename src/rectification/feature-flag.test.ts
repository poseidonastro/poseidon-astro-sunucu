import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import type { OneTimePurchase, StoreClients } from '../billing/store-types.ts';
import { loadConfig } from '../config.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { createDraft } from './applications.ts';
import { grantAdmin, stepAt, totpCode } from './admin-auth.ts';
import { getSettings, grantFromPurchase } from './purchases.ts';
import { createRectStorage } from './storage.ts';

/**
 * Revizyon §5 (29.11.2026): rektifikasyon modülü RECTIFICATION_ENABLED bayrağıyla kapalı. Doğrudan API erişimiyle yeni başvuru,
 * satın alma, olay ya da gönderim yapılamaz; kullanıcının mevcut kayıtları okunabilir. Uydurma veriler.
 */
const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
const ENV = { AUTH_SECRET: SECRET };

describe('rektifikasyon bayrağı: yapılandırma', () => {
  it('varsayılan kapalı; yalnız "true" ya da "1" açar', () => {
    assert.equal(loadConfig(ENV).RECTIFICATION_ENABLED, false);
    assert.equal(loadConfig({ ...ENV, RECTIFICATION_ENABLED: 'false' }).RECTIFICATION_ENABLED, false);
    assert.equal(loadConfig({ ...ENV, RECTIFICATION_ENABLED: 'evet' }).RECTIFICATION_ENABLED, false);
    assert.equal(loadConfig({ ...ENV, RECTIFICATION_ENABLED: 'true' }).RECTIFICATION_ENABLED, true);
    assert.equal(loadConfig({ ...ENV, RECTIFICATION_ENABLED: '1' }).RECTIFICATION_ENABLED, true);
  });

  it('GET /v1/config oturumsuz; bayrağı istemciye bildirir', async () => {
    const off = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false });
    const on = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, rectificationEnabled: true });
    try {
      const r = await off.inject({ method: 'GET', url: '/v1/config' });
      assert.equal(r.statusCode, 200);
      assert.deepEqual(r.json().ozellikler, { rektifikasyon: false });
      assert.deepEqual((await on.inject({ method: 'GET', url: '/v1/config' })).json().ozellikler, { rektifikasyon: true });
    } finally { await off.close(); await on.close(); }
  });
});

describe('rektifikasyon bayrağı kapalı: uç noktalar', () => {
  const NOW = new Date('2026-11-29T10:00:00Z');
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const u: Record<string, { userId: string; publicId: string; h: Record<string, string> }> = {};
  let rightId = '';
  let draftId = '';
  let adminH: Record<string, string> = {};
  const enqueued: string[] = [];
  let storeCalls = 0;
  const stores: StoreClients = {
    apple: null,
    google: {
      packageName: 'com.poseidonastro.app',
      async current() { throw new Error('kullanılmıyor'); },
      async acknowledge() {},
      async verifyPush() { return false; },
      async oneTime(): Promise<OneTimePurchase> { storeCalls++; throw new Error('bayrak kapalıyken mağazaya gidilmemeli'); },
      async consume() { storeCalls++; },
      async refund() { storeCalls++; },
    },
  };
  const as = (h: Record<string, string>, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) =>
    app.inject({ method, url, headers: h, ...(payload ? { payload } : {}) });
  const disabled = (r: { statusCode: number; json(): { error?: string; message?: string } }, what: string) => {
    assert.equal(r.statusCode, 403, what);
    assert.equal(r.json().error, 'FEATURE_DISABLED', what);
    assert.equal(r.json().message, 'Rektifikasyon hizmeti şu anda sunulmuyor.', what);
  };

  before(async () => {
    db = await createTestDb();
    for (const name of ['a', 'owner']) {
      const x = await findOrCreateUser(db, { provider: 'email', subject: `rek-ff-${name}@x.co`, email: `rek-ff-${name}@x.co`, emailVerified: true });
      u[name] = { userId: x.userId, publicId: x.publicId, h: { authorization: `Bearer ${await createSession(db, x.userId, NOW, 30)}` } };
    }
    // Bayrak açıkken oluşmuş eski kayıt: hak + taslak başvuru (veritabanı katmanında; kayıtlar silinmez)
    const x = u.a!;
    const g = await grantFromPurchase(db, x, { source: 'google_play', transactionId: 'tok-ff-0000001', productId: 'rectification_standard', accountRef: x.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: true, test: true }, NOW, await getSettings(db));
    rightId = (g as { rightId: string }).rightId;
    draftId = (await createDraft(db, x.userId, rightId, NOW)).id;
    const storage = createRectStorage(await mkdtemp(join(tmpdir(), 'rek-ff-')));
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: { db, secret: SECRET, sessionTtlDays: 30, emailSender: { sendLoginCode: async () => {} }, google: async () => { throw new Error('x'); }, apple: async () => { throw new Error('x'); }, now: () => NOW },
      stores,
      rectQueue: { enqueue: (id) => { enqueued.push(id); } },
      rectAdmin: { storage, maxUploadBytes: 1024 * 1024, queue: { enqueue: (id) => { enqueued.push(id); } } },
      // rectificationEnabled verilmedi: varsayılan kapalı
    });
    const secret = (await grantAdmin(db, SECRET, 'rek-ff-owner@x.co', 'yonetici')).secret;
    const login = await as(u.owner!.h, 'POST', '/v1/admin/login', { code: totpCode(secret, stepAt(NOW)) });
    assert.equal(login.statusCode, 200, 'yönetici girişi bayraktan bağımsız');
    adminH = { authorization: `Bearer ${login.json().token}` };
  });
  after(async () => { await app?.close(); });

  it('oturumsuz istek yine 401 (bayrak kimlik denetimini atlatmaz)', async () => {
    assert.equal((await app.inject({ method: 'POST', url: '/v1/rectification/applications', payload: { rightId } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/rectification/offer' })).statusCode, 401);
  });

  it('doğrudan API ile yeni başvuru, satın alma, teklif, katalog, olay, gönderim ve mesaj reddedilir; kayıt oluşmaz', async () => {
    const before = (await db.query<{ n: number }>('select count(*)::int as n from rectification_applications')).rows[0]!.n;
    disabled(await as(u.a!.h, 'GET', '/v1/rectification/offer'), 'teklif');
    disabled(await as(u.a!.h, 'POST', '/v1/rectification/purchases/verify', { platform: 'android', productId: 'rectification_standard', purchaseToken: 'tok-ff-yeni-0001' }), 'satın alma doğrulama');
    disabled(await as(u.a!.h, 'GET', '/v1/rectification/catalog'), 'katalog');
    disabled(await as(u.a!.h, 'POST', '/v1/rectification/applications', { rightId }), 'yeni başvuru');
    disabled(await as(u.a!.h, 'PATCH', `/v1/rectification/applications/${draftId}`, { knowledge: 'bilinmiyor' }), 'taslak düzenleme');
    disabled(await as(u.a!.h, 'POST', `/v1/rectification/applications/${draftId}/events`, { type: 'evlilik', date: '2016-06-18', reliability: 'kesin', importance: 8 }), 'olay ekleme');
    disabled(await as(u.a!.h, 'PUT', `/v1/rectification/applications/${draftId}/events/019a0000-0000-7000-8000-000000000000`, { type: 'evlilik', date: '2016-06-18', reliability: 'kesin', importance: 8 }), 'olay düzenleme');
    disabled(await as(u.a!.h, 'DELETE', `/v1/rectification/applications/${draftId}/events/019a0000-0000-7000-8000-000000000000`), 'olay silme');
    disabled(await as(u.a!.h, 'POST', `/v1/rectification/applications/${draftId}/submit`, { consents: ['hizmet_kosullari'] }), 'gönderim');
    disabled(await as(u.a!.h, 'POST', `/v1/rectification/applications/${draftId}/messages`, { body: 'cevap' }), 'ek bilgi cevabı');
    const after = (await db.query<{ n: number }>('select count(*)::int as n from rectification_applications')).rows[0]!.n;
    assert.equal(after, before, 'yeni başvuru kaydı oluşmadı');
    assert.equal(storeCalls, 0, 'mağaza doğrulamasına gidilmedi');
    assert.deepEqual(enqueued, [], 'hesap kuyruğuna iş verilmedi');
    const st = (await db.query<{ status: string }>('select status from rectification_applications where public_id = $1', [draftId])).rows[0]!.status;
    assert.equal(st, 'draft', 'taslak gönderilmedi');
  });

  it('mevcut kayıtlar okunur: haklar, başvurular, ayrıntı, raporlar, bildirimler (veri erişim hakkı)', async () => {
    const rights = await as(u.a!.h, 'GET', '/v1/rectification/rights');
    assert.equal(rights.statusCode, 200);
    assert.equal(rights.json().rights.length, 1);
    const list = await as(u.a!.h, 'GET', '/v1/rectification/applications');
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().applications.length, 1);
    const d = await as(u.a!.h, 'GET', `/v1/rectification/applications/${draftId}`);
    assert.equal(d.statusCode, 200);
    assert.equal(d.json().status, 'draft');
    assert.equal((await as(u.a!.h, 'GET', '/v1/rectification/reports')).statusCode, 200);
    assert.equal((await as(u.a!.h, 'GET', '/v1/rectification/notifications')).statusCode, 200);
  });

  it('yönetici: okuma ve durum değişikliği açık; yeni iş ya da bildirim üreten işlemler 403', async () => {
    // Bayrak kapanmadan önce gönderilmiş başvuru (yönetici taslakları görmez)
    await db.query("update rectification_applications set status = 'submitted', submitted_at = $2 where public_id = $1", [draftId, NOW]);
    assert.equal((await as(adminH, 'GET', '/v1/admin/rectification/summary')).statusCode, 200);
    assert.equal((await as(adminH, 'GET', '/v1/admin/rectification/applications')).statusCode, 200);
    assert.equal((await as(adminH, 'GET', `/v1/admin/rectification/applications/${draftId}`)).statusCode, 200);
    assert.equal((await as(adminH, 'GET', '/v1/admin/rectification/settings')).statusCode, 200);
    const rid = '019a0000-0000-7000-8000-000000000000';
    for (const [m, url, body] of [
      ['POST', `/v1/admin/rectification/applications/${draftId}/recalculate`, undefined],
      ['POST', `/v1/admin/rectification/applications/${draftId}/regenerate-documents`, undefined],
      ['POST', `/v1/admin/rectification/applications/${draftId}/export`, undefined],
      ['POST', `/v1/admin/rectification/applications/${draftId}/resend-admin-email`, undefined],
      ['POST', `/v1/admin/rectification/applications/${draftId}/messages`, { body: 'x', visibility: 'kullanici' }],
      ['POST', `/v1/admin/rectification/applications/${draftId}/result-pdf`, undefined],
      ['POST', `/v1/admin/rectification/applications/${draftId}/reports`, { documentId: rid, version: '1.0', resultType: 'aday_saat' }],
      ['PUT', `/v1/admin/rectification/applications/${draftId}/reports/${rid}`, { documentId: rid, version: '1.0', resultType: 'aday_saat' }],
      ['POST', `/v1/admin/rectification/applications/${draftId}/reports/${rid}/publish`, { confirmReference: 'x' }],
    ] as const) disabled(await as(adminH, m, url, body), `${m} ${url}`);
    assert.deepEqual(enqueued, []);
    // Durum değişikliği (yarım kalan başvuruyu iptal) açık kalır
    const c = await as(adminH, 'POST', `/v1/admin/rectification/applications/${draftId}/status`, { status: 'cancelled' });
    assert.equal(c.statusCode, 200);
    // İptal yalnız uygulama içi kayıt üretir; e-posta/push satırı oluşmaz
    const n = await db.query<{ channel: string }>("select channel from rectification_notifications n join rectification_applications a on a.id = n.application_id where a.public_id = $1", [draftId]);
    assert.deepEqual(n.rows.map((r) => r.channel), ['uygulama']);
  });
});
