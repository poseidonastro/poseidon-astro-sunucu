import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { _resetLive } from '../admin/live.ts';
import { _resetPlatformCache } from '../auth/platform.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { FUNNEL_EVENTS, funnelReport, parseFunnelBody, PREMIUM_SOURCES } from './funnel.ts';
import { usageRecorder } from './usage.ts';

/** Satın alma hunisi ölçümü (24.12.2026, migration 0051). Tüm adresler sahte (example.com). */
describe('satın alma hunisi: olay doğrulama', () => {
  it('beş huni olayı ve kaynak izin listesi kabul edilir', () => {
    for (const olay of FUNNEL_EVENTS) assert.deepEqual(parseFunnelBody({ olay, kaynak: 'numeroloji' }), { olay, kaynak: 'numeroloji' });
    for (const kaynak of PREMIUM_SOURCES) assert.equal(parseFunnelBody({ olay: 'premium_goruntulendi', kaynak })?.kaynak, kaynak);
    assert.deepEqual(parseFunnelBody({ olay: 'satin_alma_iptal' }), { olay: 'satin_alma_iptal', kaynak: null });
  });
  it('premium_goruntulendi kaynaksız, bilinmeyen olay/kaynak ve fazladan alan reddedilir', () => {
    assert.equal(parseFunnelBody({ olay: 'premium_goruntulendi' }), null);
    assert.equal(parseFunnelBody({ olay: 'profil_olustur' }), null); // yalnız huni olayları uygulamadan gelebilir
    assert.equal(parseFunnelBody({ olay: 'modul_kullanimi', kaynak: 'numeroloji' }), null);
    assert.equal(parseFunnelBody({ olay: 'premium_goruntulendi', kaynak: 'serbest metin' }), null);
    assert.equal(parseFunnelBody({ olay: 'premium_goruntulendi', kaynak: 'gunluk', eposta: 'a@example.com' }), null); // kişisel veri alanı yok
    assert.equal(parseFunnelBody(null), null);
    assert.equal(parseFunnelBody('premium_goruntulendi'), null);
  });
});

describe('satın alma hunisi: uç nokta ve yönetim raporu', () => {
  let db: Db;
  const NOW = new Date('2026-12-24T12:00:00Z');
  const DAY = 86_400_000;
  let clock = NOW;
  const ALLOWED = '203.0.113.7';
  let app: ReturnType<typeof buildApp>;
  let off: ReturnType<typeof buildApp>;
  const auth = (enabled: boolean) => ({
    db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
    emailSender: { sendLoginCode: async () => {} },
    google: async () => { throw new Error('kullanılmıyor'); },
    apple: async () => { throw new Error('kullanılmıyor'); },
    now: () => clock,
    usage: usageRecorder(enabled, () => clock),
    adminEmails: ['yonetici@example.com'],
    adminIps: [ALLOWED],
  });
  const user = async (email: string) => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    return { id: u.userId, tok: await createSession(db, u.userId, clock, 30) };
  };
  const post = (a: typeof app, token: string | null, payload: unknown, headers: Record<string, string> = {}) =>
    a.inject({ method: 'POST', url: '/v1/me/olay', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, payload: payload as object });
  const rows = async () => (await db.query<{ event: string; module: string | null; platform: string | null; subject: string | null }>(
    'select event, module, platform, subject from usage_events order by id')).rows;

  before(async () => {
    db = await createTestDb();
    app = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth: auth(true) });
    off = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth: auth(false) });
    await app.ready();
    await off.ready();
  });
  after(async () => { await app.close(); await off.close(); await db.close(); });
  beforeEach(async () => {
    clock = NOW;
    _resetPlatformCache();
    _resetLive();
    await db.exec('delete from admin_audit_log; delete from usage_events; delete from entitlements; delete from users;');
  });

  it('olay kaynak ve sunucunun belirlediği platformla yazılır; kişisel veri yazılmaz', async () => {
    const u = await user('a@example.com');
    assert.equal((await post(app, u.tok, { olay: 'premium_goruntulendi', kaynak: 'numeroloji' }, { 'x-poseidon-platform': 'ios' })).statusCode, 204);
    assert.equal((await post(app, u.tok, { olay: 'satin_alma_basladi', kaynak: 'numeroloji' }, { 'x-poseidon-platform': 'android' })).statusCode, 204);
    assert.equal((await post(app, u.tok, { olay: 'satin_alma_iptal' })).statusCode, 204);
    assert.deepEqual(await rows(), [
      { event: 'premium_goruntulendi', module: 'numeroloji', platform: 'ios', subject: null },
      { event: 'satin_alma_basladi', module: 'numeroloji', platform: 'android', subject: null },
      { event: 'satin_alma_iptal', module: null, platform: null, subject: null },
    ]);
  });

  it('oturumsuz istek 401, geçersiz gövde 400; ikisi de kayıt yazmaz', async () => {
    const u = await user('a@example.com');
    assert.equal((await post(app, null, { olay: 'premium_goruntulendi', kaynak: 'gunluk' })).statusCode, 401);
    assert.equal((await post(app, u.tok, { olay: 'premium_goruntulendi' })).statusCode, 400);
    assert.equal((await post(app, u.tok, { olay: 'premium_goruntulendi', kaynak: 'bilinmeyen' })).statusCode, 400);
    assert.equal((await post(app, u.tok, { olay: 'pdf_olustur' })).statusCode, 400);
    assert.equal((await rows()).length, 0);
  });

  it('takip kapalıyken 204 döner ve hiçbir şey yazılmaz', async () => {
    const u = await user('a@example.com');
    assert.equal((await post(off, u.tok, { olay: 'premium_goruntulendi', kaynak: 'gunluk' })).statusCode, 204);
    assert.equal((await rows()).length, 0);
  });

  it('veritabanı kısıtı: Premium görüntülemede kaynak zorunlu, profil olayında kaynak yasak, platform listesi sabit', async () => {
    const u = await user('a@example.com');
    const ins = (event: string, module: string | null, platform: string | null = null) =>
      db.query('insert into usage_events (user_id, event, module, platform) values ($1, $2, $3, $4)', [u.id, event, module, platform]);
    await assert.rejects(ins('premium_goruntulendi', null));
    await assert.rejects(ins('profil_olustur', 'gunluk'));
    await assert.rejects(ins('satin_alma_tamam', null, 'windows'));
    await assert.rejects(ins('bilinmeyen_olay', null));
    await ins('satin_alma_tamam', null, 'web');
    await ins('modul_kullanimi', 'transit');
  });

  it('huni raporu: 7/30 gün kayıt → görüntüleyen → deneme → satın alma; kaynak dağılımı; tekrarlı görüntüleme tek kişi', async () => {
    const a = await user('a@example.com');
    const b = await user('b@example.com');
    const c = await user('c@example.com');
    await db.query('update users set created_at = $1 where id = $2', [new Date(NOW.getTime() - 2 * DAY), a.id]);
    await db.query('update users set created_at = $1 where id = $2', [new Date(NOW.getTime() - 20 * DAY), b.id]);
    await db.query('update users set created_at = $1 where id = $2', [new Date(NOW.getTime() - 60 * DAY), c.id]);
    const at = (days: number) => { clock = new Date(NOW.getTime() - days * DAY); };
    at(1);
    await post(app, a.tok, { olay: 'premium_goruntulendi', kaynak: 'numeroloji' });
    await post(app, a.tok, { olay: 'premium_goruntulendi', kaynak: 'numeroloji' });
    await post(app, a.tok, { olay: 'satin_alma_basladi', kaynak: 'numeroloji' });
    await post(app, a.tok, { olay: 'satin_alma_tamam', kaynak: 'numeroloji' });
    await post(app, a.tok, { olay: 'deneme_basladi', kaynak: 'numeroloji' });
    at(10);
    await post(app, b.tok, { olay: 'premium_goruntulendi', kaynak: 'web_ust' });
    await post(app, b.tok, { olay: 'satin_alma_basladi', kaynak: 'web_ust' });
    await post(app, b.tok, { olay: 'satin_alma_iptal', kaynak: 'web_ust' });
    at(40); // 30 günün dışında
    await post(app, c.tok, { olay: 'premium_goruntulendi', kaynak: 'gunluk' });
    clock = NOW;
    // Sunucu tarafı karşılaştırma: mağazadan açılan deneme hakkı (test satın alması sayılmaz)
    const ent = (uid: string, ref: string, isTest: boolean) => db.query(
      `insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at, is_trial, is_test, created_at)
       values ($1, 'app_store', 'premium-yillik', $2, $3, $4, true, $5, $3)`,
      [uid, ref, new Date(NOW.getTime() - DAY), new Date(NOW.getTime() + 6 * DAY), isTest]);
    await ent(a.id, 'tx-1', false);
    await ent(b.id, 'tx-2', true);

    const r = await funnelReport(db, NOW);
    assert.deepEqual(r.pencereler[0], {
      gun: 7, kayit: 1, premiumGoruntuleyen: 1, premiumGoruntulenme: 2, satinAlmaBaslatan: 1, satinAlmaIptal: 0,
      denemeBaslatan: 1, satinAlmaTamamlayan: 1, denemeMagazaKaydi: 1,
    });
    assert.deepEqual(r.pencereler[1], {
      gun: 30, kayit: 2, premiumGoruntuleyen: 2, premiumGoruntulenme: 3, satinAlmaBaslatan: 2, satinAlmaIptal: 1,
      denemeBaslatan: 1, satinAlmaTamamlayan: 1, denemeMagazaKaydi: 1,
    });
    assert.deepEqual(r.kaynaklar, [
      { kaynak: 'numeroloji', son7Gun: { kisi: 1, gosterim: 2 }, son30Gun: { kisi: 1, gosterim: 2 } },
      { kaynak: 'web_ust', son7Gun: { kisi: 0, gosterim: 0 }, son30Gun: { kisi: 1, gosterim: 1 } },
    ]);
    // Yanıtta kişisel veri yok
    assert.doesNotMatch(JSON.stringify(r), /example\.com|tx-1/);
  });

  it('yönetim uç noktası: yönetici değilse 404, izinsiz IP 403, izinli IP 200 ve günlüğe yazılır', async () => {
    const admin = await user('yonetici@example.com');
    const other = await user('uye@example.com');
    const get = (tok: string, ip: string) => app.inject({ method: 'GET', url: '/v1/yonetim/huni', remoteAddress: ip, headers: { authorization: `Bearer ${tok}` } });
    assert.equal((await app.inject({ method: 'GET', url: '/v1/yonetim/huni', remoteAddress: ALLOWED })).statusCode, 401);
    assert.equal((await get(other.tok, ALLOWED)).statusCode, 404);
    assert.equal((await get(admin.tok, '192.0.2.1')).statusCode, 403);
    const ok = await get(admin.tok, ALLOWED);
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers['cache-control'], 'no-store');
    assert.equal(ok.json().pencereler.length, 2);
    const log = (await db.query<{ action: string }>('select action from admin_audit_log')).rows;
    assert.deepEqual(log.map((x) => x.action), ['huni']);
  });
});
