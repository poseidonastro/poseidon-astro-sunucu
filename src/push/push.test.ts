import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { notifyUser } from '../rectification/admin.ts';
import { addEvent, createDraft, submit, updateDraft } from '../rectification/applications.ts';
import { deliverPush, MAX_ATTEMPTS, PUSH_TEXT } from '../rectification/notifier.ts';
import { getSettings, grantFromPurchase } from '../rectification/purchases.ts';
import { createExpoPushSender, MAX_TOKENS_PER_USER, type PushMessage, type PushTicket } from './expo.ts';

/** K70: mobil anlık bildirim (Expo Push). Uydurma veriler; gerçek gönderim yok (sahte gönderici). */
const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
const NOW = new Date('2026-11-24T10:00:00Z');
const tok = (s: string) => `ExponentPushToken[${s.padEnd(22, 'x')}]`;

describe('K70 push bildirimleri', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let aId = '', a = '', b = '', appId = '';
  const sent: PushMessage[][] = [];
  let reply: (m: readonly PushMessage[]) => PushTicket[] = (m) => m.map(() => ({ status: 'ok' }));
  let failNext = 0;
  const sender = { async send(m: readonly PushMessage[]) { if (failNext > 0) { failNext--; throw new Error('Expo Push HTTP 503'); } sent.push([...m]); return reply(m); } };

  const req = (method: 'GET' | 'PUT' | 'DELETE', url: string, token: string, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false,
      auth: { db, secret: SECRET, sessionTtlDays: 30, emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); }, apple: async () => { throw new Error('kullanılmıyor'); }, now: () => NOW },
    });
    await app.ready();
    const x = await findOrCreateUser(db, { provider: 'email', subject: 'push-a@x.co', email: 'push-a@x.co', emailVerified: true });
    const y = await findOrCreateUser(db, { provider: 'email', subject: 'push-b@x.co', email: 'push-b@x.co', emailVerified: true });
    aId = x.userId;
    a = await createSession(db, x.userId, NOW, 30);
    b = await createSession(db, y.userId, NOW, 30);
    const g = await grantFromPurchase(db, x, { source: 'google_play', transactionId: 'p-tok', productId: 'rectification_standard', accountRef: x.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
    const prof = (await db.query<{ id: string }>(
      `insert into birth_profiles (user_id, label, birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude, longitude, time_zone, subject)
       values ($1, 'Örnek Kişi', '1990-05-17', '14:35', 'approximate', 'İstanbul, Türkiye', 41.01384, 28.94966, 'Europe/Istanbul', 'self') returning public_id::text as id`, [x.userId])).rows[0]!.id;
    const d = await createDraft(db, x.userId, (g as { rightId: string }).rightId, NOW);
    await updateDraft(db, x.userId, d.id, { profileId: prof, knowledge: 'yaklasik', timeDetails: { time: '14:30', toleranceMinutes: 30 } });
    for (const [type, date] of [['mezuniyet', '2012-06-15'], ['ilk_is', '2012-09-03'], ['evlilik', '2016-06-18'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05']] as const) {
      await addEvent(db, x.userId, d.id, { type, date, reliability: 'kesin', importance: 8 }, '2026-11-24');
    }
    await submit(db, x.userId, d.id, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    appId = (await db.query<{ id: string }>('select id::text from rectification_applications where public_id = $1', [d.id])).rows[0]!.id;
  });
  after(async () => { await app.close(); await db.close(); });

  const tokensOf = async (userId: string) => (await db.query<{ token: string }>('select token from push_tokens where user_id = $1 order by id', [userId])).rows.map((r) => r.token);

  it('jeton kaydı: biçim denetimi, tekrar kayıt yinelenmez, başka hesaba geçer, yalnız kendi jetonu silinir, en fazla 10 cihaz', async () => {
    assert.equal((await req('PUT', '/v1/me/push-token', a, { token: 'gecersiz', platform: 'android' })).statusCode, 400);
    assert.equal((await req('PUT', '/v1/me/push-token', a, { token: tok('a1'), platform: 'web' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'PUT', url: '/v1/me/push-token', payload: { token: tok('a1'), platform: 'ios' } })).statusCode, 401);
    assert.equal((await req('PUT', '/v1/me/push-token', a, { token: tok('a1'), platform: 'android' })).statusCode, 204);
    assert.equal((await req('PUT', '/v1/me/push-token', a, { token: tok('a1'), platform: 'android' })).statusCode, 204);
    assert.deepEqual(await tokensOf(aId), [tok('a1')]);
    // Aynı telefonda B hesabıyla giriş: jeton B'ye geçer, A artık bu cihaza bildirim almaz
    assert.equal((await req('PUT', '/v1/me/push-token', b, { token: tok('a1'), platform: 'android' })).statusCode, 204);
    assert.deepEqual(await tokensOf(aId), []);
    // A, B'nin jetonunu silemez
    assert.equal((await req('DELETE', '/v1/me/push-token', a, { token: tok('a1') })).statusCode, 204);
    assert.equal((await db.query('select 1 from push_tokens where token = $1', [tok('a1')])).rows.length, 1);
    assert.equal((await req('DELETE', '/v1/me/push-token', b, { token: tok('a1') })).statusCode, 204);
    assert.equal((await db.query('select 1 from push_tokens where token = $1', [tok('a1')])).rows.length, 0);
    for (let i = 0; i < MAX_TOKENS_PER_USER + 2; i++) await req('PUT', '/v1/me/push-token', a, { token: tok(`c${i}`), platform: 'ios' });
    assert.equal((await tokensOf(aId)).length, MAX_TOKENS_PER_USER);
    await db.query('delete from push_tokens where user_id = $1', [aId]);
  });

  it('cihaz yoksa push satırı "skipped / cihaz yok" ile kapanır (hata sayılmaz), yeniden denenmez; gönderici kapalıyken satır bekler', async () => {
    await notifyUser(db, appId, aId, 'rapor_hazir', 'push', 'rapor:p0:push');
    assert.deepEqual(await deliverPush(db, null, NOW), { sent: 0, failed: 0, skipped: 0 });
    assert.equal((await db.query<{ s: string }>("select delivery_status as s from rectification_notifications where dedupe_key = 'rapor:p0:push'")).rows[0]!.s, 'pending');
    assert.deepEqual(await deliverPush(db, sender, NOW), { sent: 0, failed: 0, skipped: 1 });
    const row = (await db.query<{ s: string; e: string }>("select delivery_status as s, last_error as e from rectification_notifications where dedupe_key = 'rapor:p0:push'")).rows[0]!;
    assert.deepEqual([row.s, row.e], ['skipped', 'cihaz yok']);
    assert.equal(sent.length, 0);
  });

  it('gönderim: tüm cihazlara, kişisel veri içermeyen metin; geçersiz jeton silinir; mükerrer yok', async () => {
    await req('PUT', '/v1/me/push-token', a, { token: tok('d1'), platform: 'android' });
    await req('PUT', '/v1/me/push-token', a, { token: tok('d2'), platform: 'ios' });
    reply = (m) => m.map((x) => (x.to === tok('d2') ? { status: 'error', message: 'kayıtlı değil', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' }));
    await notifyUser(db, appId, aId, 'rapor_hazir', 'push', 'rapor:p1:push');
    assert.equal(await notifyUser(db, appId, aId, 'rapor_hazir', 'push', 'rapor:p1:push'), false, 'aynı anahtarla ikinci kayıt yok');
    assert.deepEqual(await deliverPush(db, sender, NOW), { sent: 1, failed: 0, skipped: 0 });
    const batch = sent.at(-1)!;
    assert.deepEqual(batch.map((m) => m.to).sort(), [tok('d1'), tok('d2')]);
    assert.equal(batch[0]!.title, PUSH_TEXT.rapor_hazir!.title);
    assert.equal(batch[0]!.data?.kind, 'rektifikasyon');
    assert.doesNotMatch(JSON.stringify(batch), /1990|Örnek Kişi|İstanbul|14:3|PA-REK|push-a@x\.co/);
    assert.deepEqual(await tokensOf(aId), [tok('d1')], 'DeviceNotRegistered jetonu silindi');
    assert.deepEqual(await deliverPush(db, sender, NOW), { sent: 0, failed: 0, skipped: 0 });
    reply = (m) => m.map(() => ({ status: 'ok' }));
  });

  it('sağlayıcı hatası: en fazla 5 kez yeniden denenir, sonra başarısız', async () => {
    await notifyUser(db, appId, aId, 'ek_bilgi', 'push', 'mesaj:p2:push');
    failNext = MAX_ATTEMPTS;
    for (let i = 0; i < MAX_ATTEMPTS; i++) assert.deepEqual(await deliverPush(db, sender, NOW), { sent: 0, failed: 1, skipped: 0 });
    const row = (await db.query<{ s: string; n: number; e: string }>("select delivery_status as s, attempts as n, last_error as e from rectification_notifications where dedupe_key = 'mesaj:p2:push'")).rows[0]!;
    assert.deepEqual([row.s, row.n, row.e], ['failed', MAX_ATTEMPTS, 'Expo Push HTTP 503']);
  });

  it('KVKK: veri indirmede cihazlar jetonun yalnız sonuyla; hesap silinince jetonlar da gider', async () => {
    const ex = (await req('GET', '/v1/me/export', a)).json() as { pushDevices: Array<{ platform: string; tokenEnd: string }> };
    assert.deepEqual(ex.pushDevices.map((d) => [d.platform, d.tokenEnd]), [['android', tok('d1').slice(-7)]]);
    assert.doesNotMatch(JSON.stringify(ex.pushDevices), /ExponentPushToken/);
    await db.query('delete from users where id = $1', [aId]);
    assert.equal((await db.query('select 1 from push_tokens')).rows.length, 0);
  });

  it('Expo gönderici: doğru uç, erişim anahtarı başlıkta, yanıt sayısı uyuşmazsa hata', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ data: [{ status: 'ok' }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const s = createExpoPushSender('expo-erisim-anahtari-ornek-0123456789', fake);
    assert.deepEqual(await s.send([{ to: tok('e1'), title: 'Başlık', body: 'Metin' }]), [{ status: 'ok' }]);
    assert.equal(calls[0]!.url, 'https://exp.host/--/api/v2/push/send');
    assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, 'Bearer expo-erisim-anahtari-ornek-0123456789');
    await assert.rejects(s.send([{ to: tok('e1'), title: 'a', body: 'b' }, { to: tok('e2'), title: 'a', body: 'b' }]), /beklenmedik/);
    assert.deepEqual(await s.send([]), []);
  });
});

describe('K70/B2 push yapılandırması', () => {
  it('PUSH_ENABLED=true iken EXPO_ACCESS_TOKEN zorunlu; varsayılan kapalı', async () => {
    const { loadConfig } = await import('../config.ts');
    assert.throws(() => loadConfig({ PUSH_ENABLED: 'true' }), /EXPO_ACCESS_TOKEN gerekli/);
    assert.equal(loadConfig({ PUSH_ENABLED: 'true', EXPO_ACCESS_TOKEN: 'x'.repeat(30) }).PUSH_ENABLED, true);
    assert.equal(loadConfig({}).PUSH_ENABLED, false);
  });
});
