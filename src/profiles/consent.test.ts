import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb, markRelatedPending } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { purgeExpired } from '../privacy/maintenance.ts';
import { CONSENT_LINK_DAYS, CONSENT_PENDING_DAYS, RELATED_CONSENT_VERSION } from './consent.ts';

let now = new Date(Date.UTC(2026, 11, 1, 10, 0));
const DAY = 86_400_000;
const PLACE = { birthPlaceName: 'İstanbul, Türkiye', latitude: 41.01, longitude: 28.97, timeZone: 'Europe/Istanbul' };
const MOM = { subject: 'other', declarationVersion: 'taslak-3', label: 'Annem <b>', birthDate: '03.02.1965', birthTime: '08:10', birthTimeAccuracy: 'exact', ...PLACE };

describe('K121 · yakın profili için profil sahibinin açık rızası (avukat görüşü 01.12.2026 m.3)', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let h: { authorization: string };
  let h2: { authorization: string };
  let u: string;
  /** Ücretsiz plan 5 profil sınırına takılmamak için hesabın profillerini temizler. */
  const clearProfiles = () => db.query('delete from birth_profiles where user_id = $1', [u]);

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth: {
      db, now: () => now, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
      emailSender: { sendLoginCode: async () => {} },
      google: async () => { throw new Error('kullanılmıyor'); }, apple: async () => { throw new Error('kullanılmıyor'); },
    } });
    await app.ready();
    u = (await findOrCreateUser(db, { provider: 'email', subject: 'k121@x.co', email: 'k121@x.co', emailVerified: true })).userId;
    h = { authorization: `Bearer ${await createSession(db, u, now, 30)}` };
    const u2 = (await findOrCreateUser(db, { provider: 'email', subject: 'k121b@x.co', email: 'k121b@x.co', emailVerified: true })).userId;
    h2 = { authorization: `Bearer ${await createSession(db, u2, now, 30)}` };
  });
  after(async () => { await app.close(); await db.close(); });

  const create = async (body: object = MOM) => (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: body })).json() as { id: string; riza: { durum: string; silinmeTarihi: string | null } };
  /** 28.12 öncesi kayıt: oluşturulur ve doğrudan veritabanında "onay bekliyor"a çekilir. */
  const pending = async (body: object = MOM) => { const p = await create(body); await markRelatedPending(db, p.id, now); return p; };
  const link = async (id: string, headers = h) => app.inject({ method: 'POST', url: `/v1/profiles/${id}/onay-baglantisi`, headers });
  const pathOf = (url: string) => new URL(url).pathname;
  const form = (path: string, body: string) => app.inject({ method: 'POST', url: path, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: body });

  it('28.12.2026: yakın profili onay beklemeden aktif oluşturulur, analizlerde ve sinastride kullanılır; onay bağlantısı verilmez', async () => {
    const p = await create();
    assert.equal(p.riza.durum, 'gerekmez');
    assert.equal(p.riza.silinmeTarihi, null);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}/chart`, headers: h })).statusCode, 200);
    // Numeroloji ücretsiz planda Premium ister; burada yalnız onay engeli olmadığı sınanır
    assert.notEqual((await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}/numerology/life-path`, headers: h })).json().error, 'PROFILE_CONSENT_PENDING');
    const self = await create({ ...MOM, subject: 'self', declarationVersion: null, label: 'Ben', birthDate: '17.05.1990' });
    assert.equal(self.riza.durum, 'gerekmez');
    const syn = await app.inject({ method: 'GET', url: `/v1/synastry?a=${self.id}&b=${p.id}`, headers: h });
    assert.equal(syn.statusCode, 200, syn.body);
    const l = await link(p.id);
    assert.equal(l.statusCode, 409);
    assert.equal(l.json().error, 'CONSENT_NOT_PENDING');
    // Hiçbir onay istenmez: hesap sahibinin beyanı da zorunlu değil (eski istemcinin gönderdiği beyan yukarıda saklandı)
    const noDecl = await app.inject({ method: 'POST', url: '/v1/profiles', headers: h2, payload: { ...MOM, declarationVersion: null } });
    assert.equal(noDecl.statusCode, 201, noDecl.body);
    assert.equal(noDecl.json().thirdPartyDeclaration, null);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/profiles/${noDecl.json().id}/chart`, headers: h2 })).statusCode, 200);
  });

  it('eski kayıt: 28.12 öncesinden onay bekleyen profil analizde kullanılmaz (geçiş, migration 0054 ile kapanır)', async () => {
    const p = await create();
    await markRelatedPending(db, p.id, now);
    const r = await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}/chart`, headers: h });
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'PROFILE_CONSENT_PENDING');
  });

  it('eski kayıt · onay bağlantısı: sahibi alır; sayfa bilgileri ve aydınlatmayı gösterir (HTML kaçışlı); rıza kutusu zorunlu; onayla profil kullanılır', async () => {
    const p = await pending();
    assert.equal((await link(p.id, h2)).statusCode, 404, 'başkasının profili');
    const l = await link(p.id);
    assert.equal(l.statusCode, 200);
    assert.match(l.json().url, /^https:\/\/www\.poseidonastro\.com\/onay\/[A-Za-z0-9_-]{43}$/);
    assert.equal(l.json().gecerlilikGun, CONSENT_LINK_DAYS);
    const path = pathOf(l.json().url);
    const page = await app.inject({ method: 'GET', url: path });
    assert.equal(page.statusCode, 200);
    assert.match(page.headers['content-security-policy'] as string, /form-action 'self'/);
    assert.equal(page.headers['referrer-policy'], 'no-referrer');
    assert.match(page.body, /Annem &lt;b&gt;/);
    assert.doesNotMatch(page.body, /Annem <b>/);
    assert.match(page.body, /03\.02\.1965/);
    assert.match(page.body, /08:10 \(kesin\)/);
    assert.match(page.body, /KVKK m\.5\/1/);
    assert.match(page.body, /href="\/gizlilik"/);
    const noBox = await form(path, 'karar=onay');
    assert.equal(noBox.statusCode, 422);
    assert.match(noBox.body, /açık rıza kutusunu işaretleyin/);
    const ok = await form(path, 'karar=onay&riza=evet');
    assert.equal(ok.statusCode, 200);
    assert.match(ok.body, /açık rızanız kaydedildi/);
    const after = (await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}`, headers: h })).json();
    assert.equal(after.riza.durum, 'onaylandi');
    assert.equal(after.riza.onayTarihi, now.toISOString());
    const row = (await db.query<{ consent_version: string }>('select consent_version from birth_profiles where public_id = $1', [p.id])).rows[0]!;
    assert.equal(row.consent_version, RELATED_CONSENT_VERSION);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}/chart`, headers: h })).statusCode, 200);
    // Bağlantı tek kullanımlık; onaylı profilde yeni bağlantı yok
    assert.equal((await app.inject({ method: 'GET', url: path })).statusCode, 404);
    assert.equal((await link(p.id)).statusCode, 409);
  });

  it('eski kayıt · ret: profil aktif sistemlerden hemen kaldırılır (avukat cevabı m.4 metni)', async () => {
    const p = await pending();
    const path = pathOf((await link(p.id)).json().url);
    const r = await form(path, 'karar=ret');
    assert.equal(r.statusCode, 200);
    assert.match(r.body, /Sizin için girilen doğum bilgileri aktif sistemlerden kaldırıldı. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir./);
    assert.doesNotMatch(r.body, /kalıcı olarak/);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}`, headers: h })).statusCode, 404);
  });

  it('eski kayıt · yeni bağlantı eskisini geçersiz kılar; süresi dolan bağlantı çalışmaz; geçersiz anahtar 404', async () => {
    const p = await pending();
    const first = pathOf((await link(p.id)).json().url);
    const second = pathOf((await link(p.id)).json().url);
    assert.equal((await app.inject({ method: 'GET', url: first })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: second })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/onay/kisa' })).statusCode, 404);
    const saved = now;
    now = new Date(saved.getTime() + CONSENT_LINK_DAYS * DAY + 1000);
    try {
      assert.equal((await app.inject({ method: 'GET', url: second })).statusCode, 404);
      assert.equal((await form(second, 'karar=onay&riza=evet')).statusCode, 404);
    } finally { now = saved; }
  });

  it('güncelleme yeniden onay istemez: yalnız ad değişince eski onay korunur, doğum bilgisi değişince profil aktif kalır', async () => {
    await clearProfiles();
    const p = await pending();
    await form(pathOf((await link(p.id)).json().url), 'karar=onay&riza=evet');
    const put = (body: object) => app.inject({ method: 'PUT', url: `/v1/profiles/${p.id}`, headers: h, payload: body });
    assert.equal((await put({ ...MOM, label: 'Anneciğim' })).json().riza.durum, 'onaylandi');
    assert.equal((await put({ ...MOM, label: 'Anneciğim', birthTime: '09:10' })).json().riza.durum, 'gerekmez');
    assert.equal((await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}/chart`, headers: h })).statusCode, 200);
    // Eski bekleyen profil güncellenince de aktifleşir ve bağlantısı geçersizleşir
    const q = (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h2, payload: MOM })).json() as { id: string };
    await markRelatedPending(db, q.id, now);
    const old = pathOf((await link(q.id, h2)).json().url);
    const r = await app.inject({ method: 'PUT', url: `/v1/profiles/${q.id}`, headers: h2, payload: { ...MOM, label: 'Teyzem' } });
    assert.equal(r.json().riza.durum, 'gerekmez');
    assert.equal((await app.inject({ method: 'GET', url: old })).statusCode, 404);
  });

  it('bakım: onaysız eklenen yakın profili 14 gün sonra da silinmez', async () => {
    await clearProfiles();
    const p = await create({ ...MOM, label: 'Onaysız' });
    const saved = now;
    now = new Date(saved.getTime() + CONSENT_PENDING_DAYS * DAY + 1000);
    try {
      await purgeExpired(db, now); // yalnız 28.12 öncesinden kalan "bekliyor" kayıtları siler (0054 sonrası yok)
      const got = await app.inject({ method: 'GET', url: `/v1/profiles/${p.id}`, headers: h });
      assert.equal(got.statusCode, 200);
      assert.equal(got.json().riza.durum, 'gerekmez');
    } finally { now = saved; }
  });

});
