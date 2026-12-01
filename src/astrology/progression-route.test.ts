import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';

/**
 * İlerletilmiş Haritalar uç noktası (Aşama 2 bağlantısı, 24.11.2026): motor yanıta bağlandı; İP ve SA ayrı; K53-A ücretsiz kapsam;
 * eski alanlarla tutarlılık; hatalı aralıklar 422.
 */
describe('İlerletilmiş Haritalar uç noktası', () => {
  let app: ReturnType<typeof buildApp>;
  let db: Db;
  const NOW = new Date('2026-11-24T10:00:00Z');
  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => { await app.close(); await db.close(); });

  const setup = async (email: string, premium: boolean) => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    if (premium) await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const p = (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: {
      subject: 'self', label: 'Örnek', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact',
      birthPlaceName: 'İstanbul, Türkiye', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul',
    } })).json();
    return { h, url: `/v1/profiles/${p.id}/progressions` };
  };
  const get = (url: string, h: Record<string, string>) => app.inject({ method: 'GET', url, headers: h });

  it('Premium: İP noktaları ve eksenleri, iki solar ark ayrı, açı grupları, Ay, zaman çizelgesi; eski alanlarla aynı İP Güneş', async () => {
    const { h, url } = await setup('ip-p@x.co', true);
    const r = await get(`${url}?date=2026-11-24`, h);
    assert.equal(r.statusCode, 200, r.body);
    const j = r.json();
    const ip = j.ilerletim;
    assert.equal(ip.surum, 'ilerletim-1');
    const sun = ip.noktalar.find((x: { key: string }) => x.key === 'sun');
    assert.ok(Math.abs(sun.longitude - j.bodies.find((b: { key: string }) => b.key === 'sun').longitude) < 1e-9, 'eski ve yeni İP Güneş aynı');
    assert.ok(Math.abs(ip.solarArk.gercek.ark - j.solarArc) < 1e-9, 'gerçek ark eski alanla aynı');
    assert.notEqual(ip.solarArk.gercek.ark, ip.solarArk.naibod.ark);
    assert.match(ip.yontem.solarArk, /Gerçek solar ark/);
    assert.equal(ip.eksenler.yontem, 'gunes-ra-arki');
    // İP eksenleri ile SA eksenleri ayrı veri (talimat §20 kural 4)
    const saMc = ip.solarArk.gercek.noktalar.find((x: { key: string }) => x.key === 'midheaven');
    if (saMc) assert.notEqual(saMc.longitude, ip.eksenler.midheaven);
    assert.ok(Array.isArray(ip.acilar) && ip.acilar.every((a: { orb: number }) => a.orb <= 1 + 1e-9));
    assert.ok(new Set(ip.acilar.map((a: { grup: string }) => a.grup)).size >= 1);
    assert.ok(ip.ay.sonrakiAnaFaz !== undefined);
    const ev = ip.zamanCizelgesi.olaylar as Array<{ tarih: string }>;
    for (let i = 1; i < ev.length; i++) assert.ok(ev[i - 1]!.tarih <= ev[i]!.tarih, 'kronolojik');
    for (const e of ev) assert.ok(e.tarih >= ip.zamanCizelgesi.baslangic && e.tarih <= ip.zamanCizelgesi.bitis);
    // Yöntem seçimi
    const nb = (await get(`${url}?date=2026-11-24&ark=naibod&eksen=naibod-ra`, h)).json().ilerletim;
    assert.equal(nb.eksenler.yontem, 'naibod-ra');
    assert.match(nb.yontem.solarArk, /Naibod/);
    assert.notEqual(nb.eksenler.midheaven, ip.eksenler.midheaven);
  });

  it('ücretsiz (K53-A): çember ve temel bilgiler açık; açılar, Ay geçişleri, zaman çizelgesi kilitli', async () => {
    const { h, url } = await setup('ip-f@x.co', false);
    const j = (await get(`${url}?date=2026-11-24`, h)).json();
    assert.ok(j.ilerletim.noktalar.length >= 10);
    assert.ok(j.ilerletim.eksenler);
    assert.ok(j.ilerletim.solarArk.naibod.noktalar.length > 0);
    assert.equal(j.ilerletim.acilar, undefined);
    assert.equal(j.ilerletim.zamanCizelgesi, undefined);
    assert.equal(j.ilerletim.ay.sonrakiAnaFaz, undefined);
    assert.ok(j.kilitli.includes('zaman-cizelgesi'));
    assert.ok(!j.kilitli.includes('gezegenler'), 'K53-A: İP noktaları açık; eski etiket kaldırıldı (B3)');
  });

  it('doğumu bir yıldan yeni profil: varsayılan zaman çizelgesi doğumdan başlar, 200 (denetçi bulgusu B1)', async () => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'ip-yeni@x.co', email: 'ip-yeni@x.co', emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const p = (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: { subject: 'other', declarationVersion: 'taslak-3', label: 'Bebek', birthDate: '24.08.2026', birthTime: '10:00', birthTimeAccuracy: 'exact', latitude: 41.01, longitude: 28.95, timeZone: 'Europe/Istanbul' } })).json();
    await approveRelatedProfiles(db);
    const r = await get(`/v1/profiles/${p.id}/progressions?date=2026-11-24`, h);
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(Date.parse(r.json().ilerletim.zamanCizelgesi.baslangic) >= Date.parse('2026-08-24T07:00:00Z'));
    assert.equal((await get(`/v1/profiles/${p.id}/progressions?date=2026-11-24&baslangic=2026-01-01`, h)).statusCode, 422, 'açıkça verilen başlangıç doğumdan önce');
  });

  it('hatalı girdiler: doğumdan önce 422, aralık ters ya da 20 yıldan uzun 422, bilinmeyen yöntem 400', async () => {
    const { h, url } = await setup('ip-e@x.co', true);
    assert.equal((await get(`${url}?date=1980-01-01`, h)).statusCode, 422);
    assert.equal((await get(`${url}?date=2026-11-24&baslangic=2030-01-01&bitis=2029-01-01`, h)).statusCode, 422);
    assert.equal((await get(`${url}?date=2026-11-24&baslangic=2000-01-01&bitis=2030-01-01`, h)).statusCode, 422);
    assert.equal((await get(`${url}?date=2026-11-24&baslangic=1985-01-01&bitis=1995-01-01`, h)).statusCode, 422);
    assert.equal((await get(`${url}?ark=kadersel`, h)).statusCode, 400);
    // Doğum gününde başlayan aralık kabul edilir ve doğum anına kırpılır; bir gün öncesi reddedilir (İP Aşama 6 B1)
    const onBirthday = await get(`${url}?date=1991-01-01&baslangic=1990-05-17&bitis=1991-05-17`, h);
    assert.equal(onBirthday.statusCode, 200);
    assert.equal(onBirthday.json().ilerletim.zamanCizelgesi.baslangic, '1990-05-17T11:35:00.000Z');
    assert.equal((await get(`${url}?date=1991-01-01&baslangic=1990-05-16&bitis=1991-05-17`, h)).statusCode, 422);
  });

  it('Aşama 7: Premium yanıtta sekiz bölümlü okuma; özel aralık yorumu değiştirmez; ücretsizde okuma yok', async () => {
    const { h, url } = await setup('ip-y@x.co', true);
    const a = (await get(`${url}?date=2026-11-24`, h)).json();
    assert.equal(a.ilerletim.okuma.bolumler.length, 8);
    assert.ok(a.ilerletim.okuma.noktalar.sun);
    const b = (await get(`${url}?date=2026-11-24&baslangic=2000-01-01&bitis=2010-01-01`, h)).json();
    assert.deepEqual(b.ilerletim.okuma, a.ilerletim.okuma);
    const f = await setup('ip-yf@x.co', false);
    assert.equal((await get(`${f.url}?date=2026-11-24`, f.h)).json().ilerletim.okuma, undefined);
  });
});
