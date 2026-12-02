import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual, revokeManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { purgeExpired } from '../privacy/maintenance.ts';
import { overview, parseRange, usageReport } from './report.ts';
import { classify, cycles, isComprehensive, usageRecorder, type Threshold } from './usage.ts';

/**
 * Profil kullanım takibi (talimat 02.12.2026 §11 senaryoları). Takip yalnız ölçer: profil sınırları, Premium ve PDF hakları,
 * profil/hesap silme aynen çalışır; başarısız istek sayılmaz; uygulamada istatistik uç noktası yoktur.
 */

const T0 = new Date(Date.UTC(2026, 11, 2, 9, 0));
const HOUR = 3_600_000;
const LIMITS = { free: 5, premium: 20 };
const P = (i: number, subject: 'self' | 'other' = 'other') => ({
  subject, ...(subject === 'other' ? { declarationVersion: 'v1' } : {}), label: `Profil ${i}`, birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact',
  birthPlaceName: 'İstanbul, Türkiye', latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul',
});

describe('profil kullanım takibi', () => {
  let db: Db;
  let clock = T0;
  let app: ReturnType<typeof buildApp>;
  let off: ReturnType<typeof buildApp>;
  let premiumTok = '';
  let freeTok = '';
  let premiumId = '';
  let freeId = '';
  const deps = (enabled: boolean) => ({
    db: null as unknown as Db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
    emailSender: { sendLoginCode: async () => {} },
    google: async () => { throw new Error('kullanılmıyor'); },
    apple: async () => { throw new Error('kullanılmıyor'); },
    now: () => clock,
    usage: usageRecorder(enabled, () => clock),
  });
  const req = (a: typeof app, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string, payload?: object) =>
    a.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  const events = async (userId: string, event?: string) =>
    (await db.query<{ n: number }>(`select count(*)::int as n from usage_events where user_id = $1 ${event ? 'and event = $2' : ''}`, event ? [userId, event] : [userId])).rows[0]!.n;
  const report = async (uid: string, range = '30g') => (await usageReport(db, clock, parseRange(range, clock), LIMITS)).find((u) => u.hesapId === uid);
  const publicId = async (userId: string) => (await db.query<{ p: string }>('select public_id::text as p from users where id = $1', [userId])).rows[0]!.p;

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth: { ...deps(true), db } });
    off = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth: { ...deps(false), db } });
    await app.ready();
    await off.ready();
  });
  after(async () => {
    await app.close();
    await off.close();
    await db.close();
  });
  beforeEach(async () => {
    clock = T0;
    await db.exec('delete from users');
    const p = await findOrCreateUser(db, { provider: 'email', subject: 'p@x.co', email: 'p@x.co', emailVerified: true });
    const f = await findOrCreateUser(db, { provider: 'email', subject: 'f@x.co', email: 'f@x.co', emailVerified: true });
    premiumId = p.userId;
    freeId = f.userId;
    await grantManual(db, premiumId, 366, T0);
    premiumTok = await createSession(db, premiumId, T0, 30);
    freeTok = await createSession(db, freeId, T0, 30);
  });

  const createMany = async (tok: string, n: number, from = 0) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const r = await req(app, 'POST', '/v1/profiles', tok, P(from + i));
      assert.equal(r.statusCode, 201, r.body);
      ids.push(r.json().id);
    }
    return ids;
  };
  const deleteAll = async (tok: string, ids: readonly string[]) => {
    for (const id of ids) assert.equal((await req(app, 'DELETE', `/v1/profiles/${id}`, tok)).statusCode, 204);
  };

  it('1 + 12: ücretsiz kullanıcı 5 profil oluşturur; 6. istek 409 ve sayılmaz; geçersiz istek sayılmaz', async () => {
    await createMany(freeTok, 5);
    assert.equal((await req(app, 'POST', '/v1/profiles', freeTok, P(9))).statusCode, 409); // sınır aynen
    assert.equal((await req(app, 'POST', '/v1/profiles', freeTok, { label: '' })).statusCode, 422);
    assert.equal((await req(app, 'DELETE', '/v1/profiles/00000000-0000-4000-8000-000000000000', freeTok)).statusCode, 404);
    assert.equal(await events(freeId, 'profil_olustur'), 5);
    assert.equal(await events(freeId), 5);
  });

  it('2: Premium kullanıcının ilk gün 20 profil oluşturması tek başına bildirim üretmez (yeşil, gerekçede not)', async () => {
    await db.query('update users set created_at = $2 where id = $1', [premiumId, T0]);
    await createMany(premiumTok, 20);
    const r = await report(await publicId(premiumId));
    assert.equal(r?.olusturulan['24s'], 20);
    assert.equal(r?.aktifProfil, 20);
    assert.equal(r?.seviye, 'yesil');
    assert.ok(r?.gerekce.some((g) => g.includes('ilk hafta profil kurulumu')));
  });

  it('3 + 4: 20 sil + 20 oluştur döngüsü görünür; ay içinde tekrarlanınca döngü göstergesi; aktif sayı hiç 20yi aşmaz', async () => {
    await db.query('update users set created_at = $2 where id = $1', [premiumId, new Date(T0.getTime() - 60 * 24 * HOUR)]);
    let ids = await createMany(premiumTok, 20);
    for (let round = 1; round <= 2; round++) {
      clock = new Date(T0.getTime() + round * 5 * 24 * HOUR);
      await deleteAll(premiumTok, ids);
      ids = await createMany(premiumTok, 20, round * 100);
    }
    const r = await report(await publicId(premiumId));
    assert.equal(r?.aktifProfil, 20);
    assert.equal(r?.silinen['30g'], 40);
    assert.equal(r?.donguler30g, 2);
    assert.equal(r?.seviye, 'kirmizi'); // oluşturma + silme + döngü aileleri birlikte
    assert.ok(r?.gerekce.some((g) => g.startsWith('30 günde 2 veya daha fazla oluşturma–silme döngüsü')));
    // 21. profil yine 409: takip sınırı değiştirmez
    assert.equal((await req(app, 'POST', '/v1/profiles', premiumTok, P(999))).statusCode, 409);
  });

  it('5: yanlış doğum saatini düzeltmek kapsamlı değişiklik değildir', async () => {
    const [id] = await createMany(premiumTok, 1);
    const r1 = await req(app, 'PUT', `/v1/profiles/${id}`, premiumTok, { ...P(0), birthTime: '15:05' });
    assert.equal(r1.statusCode, 200, r1.body);
    const ev = (await db.query<{ date_changed: boolean; time_changed: boolean; place_changed: boolean }>("select date_changed, time_changed, place_changed from usage_events where event = 'profil_guncelle'")).rows;
    assert.deepEqual(ev, [{ date_changed: false, time_changed: true, place_changed: false }]);
    assert.equal(isComprehensive(ev[0]!), false);
    const r = await report(await publicId(premiumId));
    assert.equal(r?.kapsamliDegisiklik.aralik, 0);
    assert.equal(r?.seviye, 'yesil');
  });

  it('6: sürekli farklı doğum bilgisi girilmesi kapsamlı değişiklik göstergesi üretir; "Kendim" profili ayrıca belirtilir', async () => {
    await db.query('update users set created_at = $2 where id = $1', [premiumId, new Date(T0.getTime() - 60 * 24 * HOUR)]);
    const self = (await req(app, 'POST', '/v1/profiles', premiumTok, P(0, 'self'))).json().id;
    for (let i = 1; i <= 10; i++) {
      const r = await req(app, 'PUT', `/v1/profiles/${self}`, premiumTok, { ...P(0, 'self'), birthDate: `${String(i).padStart(2, '0')}.03.1985` });
      assert.equal(r.statusCode, 200, r.body);
    }
    const r = await report(await publicId(premiumId));
    assert.equal(r?.kapsamliDegisiklik.kendim, 10);
    assert.equal(r?.seviye, 'sari'); // talimat §5 "Orta" → sarı (0040)
    assert.ok(r?.gerekce.some((g) => g.includes('"Kendim" profilinde')));
    // Doğum bilgileri olay kaydına kopyalanmaz (yalnız bayrak)
    const cols = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'usage_events'")).rows.map((x) => x.column_name);
    for (const banned of ['birth_date', 'birth_time', 'latitude', 'label', 'ip', 'device']) assert.ok(!cols.includes(banned), banned);
  });

  it('7 + 8: çok sayıda PDF oluşturma sayılır; PDF indirme sunucuda görünmez (null)', async () => {
    await db.query('update users set created_at = $2 where id = $1', [premiumId, new Date(T0.getTime() - 60 * 24 * HOUR)]);
    const id = (await req(app, 'POST', '/v1/profiles', premiumTok, P(0, 'self'))).json().id; // yakın profili onay bekler (K121), kendi profili hesaplanır
    for (let i = 0; i < 20; i++) assert.equal((await req(app, 'GET', `/v1/profiles/${id}/chart/yorum?derinlik=ayrintili&amac=pdf`, premiumTok)).statusCode, 200);
    assert.equal((await req(app, 'GET', `/v1/profiles/${id}/chart/yorum?derinlik=ayrintili`, premiumTok)).statusCode, 200); // ekran yorumu PDF sayılmaz
    const r = await report(await publicId(premiumId));
    assert.equal(r?.pdfOlusturulan, 20);
    assert.equal(r?.pdfIndirilen, null);
    assert.ok(r?.gerekce.some((g) => g.startsWith('24 saatte 20 veya daha fazla PDF')));
  });

  it('modül kullanımı günde bir sayılır; ücretsiz hesabın kilitli (403) isteği sayılmaz', async () => {
    const id = (await req(app, 'POST', '/v1/profiles', premiumTok, P(0, 'self'))).json().id;
    for (let i = 0; i < 3; i++) assert.equal((await req(app, 'GET', `/v1/profiles/${id}/chart/ayrintilar`, premiumTok)).statusCode, 200);
    assert.equal(await events(premiumId, 'modul_kullanimi'), 1);
    clock = new Date(T0.getTime() + 24 * HOUR);
    await req(app, 'GET', `/v1/profiles/${id}/chart/ayrintilar`, premiumTok);
    assert.equal(await events(premiumId, 'modul_kullanimi'), 2);
    const fid = (await req(app, 'POST', '/v1/profiles', freeTok, P(0, 'self'))).json().id;
    assert.equal((await req(app, 'GET', `/v1/profiles/${fid}/chart/yorum?derinlik=ayrintili`, freeTok)).statusCode, 403);
    assert.equal(await events(freeId, 'modul_kullanimi'), 0);
    const o = await overview(db, parseRange('7g', clock));
    assert.ok(o.moduller.some((m) => m.modul === 'harita-merkezi' && m.kullanimGunu === 2));
  });

  it('9 + 10: abonelik geçişi ve bitişi hakları değiştirmez; sayaçlar sıfırlanmaz', async () => {
    const ids = await createMany(premiumTok, 8);
    await revokeManual(db, premiumId, T0); // Premium bitti
    assert.equal((await req(app, 'POST', '/v1/profiles', premiumTok, P(50))).statusCode, 409); // ücretsiz sınır (5) aşıldı: ekleme yok
    assert.equal((await req(app, 'GET', '/v1/profiles', premiumTok)).statusCode, 200); // profiller silinmez
    await grantManual(db, premiumId, 30, T0); // yeniden Premium (aylık/6 aylık/yıllık aynı hak)
    assert.equal((await req(app, 'POST', '/v1/profiles', premiumTok, P(51))).statusCode, 201);
    await deleteAll(premiumTok, ids.slice(0, 2));
    assert.equal(await events(premiumId, 'profil_olustur'), 9);
    assert.equal(await events(premiumId, 'profil_sil'), 2); // silinen profil sayacı sıfırlamaz
  });

  it('11: hesap silinince kullanım kayıtları da silinir; 12 aydan eski kayıtlar bakımda silinir', async () => {
    await createMany(freeTok, 2);
    await db.query("insert into usage_events (user_id, event, created_at) values ($1, 'profil_olustur', $2)", [premiumId, new Date(T0.getTime() - 400 * 24 * HOUR)]);
    const res = await purgeExpired(db, T0);
    assert.equal(res.usageEvents, 1);
    const del = await req(app, 'DELETE', '/v1/me', freeTok, { confirm: 'HESABIMI SİL' });
    assert.ok([200, 204].includes(del.statusCode), del.body);
    assert.equal(await events(freeId), 0);
  });

  it('13: uygulamada istatistik uç noktası yok; başka kullanıcının kaydı görünmez; dışa aktarımda yalnız kendi olayları', async () => {
    await createMany(freeTok, 1);
    await createMany(premiumTok, 2);
    for (const url of ['/v1/kullanim', '/v1/admin/kullanim', '/v1/usage', '/v1/me/kullanim']) assert.equal((await req(app, 'GET', url, premiumTok)).statusCode, 404, url);
    const ex = (await req(app, 'GET', '/v1/me/export', freeTok)).json();
    assert.equal(ex.usageEvents.length, 1);
    assert.equal(ex.usageEvents[0].olay, 'profil_olustur');
  });

  it('14: eşik değişikliği uygulama sürümü gerektirmeden bir sonraki raporda geçerli', async () => {
    await db.query('update users set created_at = $2 where id = $1', [freeId, new Date(T0.getTime() - 60 * 24 * HOUR)]);
    await createMany(freeTok, 3);
    assert.equal((await report(await publicId(freeId)))?.seviye, 'yesil');
    await db.query("update usage_thresholds set threshold = 3 where key = 'olustur_24s'");
    const r = await report(await publicId(freeId));
    assert.equal(r?.seviye, 'sari');
    await db.query("update usage_thresholds set threshold = 10 where key = 'olustur_24s'");
  });

  it('takip kapalıyken hiçbir şey yazılmaz; işlemler aynen çalışır', async () => {
    const r = await req(off, 'POST', '/v1/profiles', freeTok, P(1));
    assert.equal(r.statusCode, 201);
    assert.equal((await req(off, 'DELETE', `/v1/profiles/${r.json().id}`, freeTok)).statusCode, 204);
    assert.equal(await events(freeId), 0);
  });

  it('sınıflandırma: aynı aile tek gösterge; kırmızı en az iki aile ve bir turuncu ister', () => {
    const th: Threshold[] = [
      { key: 'a', metric: 'profil_olustur', window_hours: 24, threshold: 10, level: 'sari', description: 'a' },
      { key: 'b', metric: 'profil_olustur', window_hours: 168, threshold: 20, level: 'turuncu', description: 'b' },
      { key: 'c', metric: 'profil_sil', window_hours: 168, threshold: 10, level: 'turuncu', description: 'c' },
      { key: 'd', metric: 'pdf_olustur', window_hours: 24, threshold: 20, level: 'turuncu', description: 'd' },
    ];
    const ctx = { accountAgeDays: 30, capacity: 20, deleted7d: 0, created7d: 25, selfComprehensive30d: 0 };
    const zero = { profil_olustur: {}, profil_sil: {}, pdf_olustur: {}, kapsamli_degisiklik: {}, dongu: {} };
    assert.equal(classify({ ...zero, profil_olustur: { 24: 12, 168: 25 } }, th, ctx).level, 'turuncu'); // tek aile
    assert.equal(classify({ ...zero, profil_olustur: { 24: 12 } }, th, ctx).level, 'sari');
    assert.equal(classify({ ...zero, profil_olustur: { 24: 12, 168: 25 }, pdf_olustur: { 24: 21 } }, th, ctx).level, 'kirmizi');
    assert.equal(classify(zero, th, ctx).level, 'yesil');
    assert.equal(cycles(40, 40, 20), 2);
    assert.equal(cycles(40, 19, 20), 0);
  });
});
