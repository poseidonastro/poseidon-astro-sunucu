import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';

/** İlerletilmiş Ay Döngüleri uç noktası (talimat 03.12.2026): Premium sınırı, yanıt yapısı, yerel saat, aralıklar, önbellek, hatalar. */
describe('İlerletilmiş Ay Döngüleri uç noktası', () => {
  let app: ReturnType<typeof buildApp>;
  let db: Db;
  const NOW = new Date('2026-12-03T10:00:00Z');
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

  const setup = async (email: string, premium: boolean, birthTime: string | null = '14:35') => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    if (premium) await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const p = (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: {
      subject: 'self', label: 'Örnek', birthDate: '17.05.1990', birthTime, birthTimeAccuracy: birthTime ? 'exact' : 'unknown',
      birthPlaceName: 'İstanbul, Türkiye', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul',
    } })).json();
    return { h, url: `/v1/profiles/${p.id}/progressions/ay` };
  };
  const get = (url: string, h: Record<string, string>) => app.inject({ method: 'GET', url, headers: h });

  it('Premium: karşılaştırma, faz tarihleri, döngü, analiz, açılar, olaylar; tarihler yerel saatle; ana uçla aynı İP Ay', async () => {
    const { h, url } = await setup('ay-p@x.co', true);
    const r = await get(`${url}?date=2026-12-03`, h);
    assert.equal(r.statusCode, 200, r.body);
    const j = r.json();
    assert.deepEqual(j.kilitli, []);
    assert.equal(j.saatDilimi, 'Europe/Istanbul');
    assert.equal(j.natal.faz.length > 0, true);
    assert.equal(j.dongu.length, 8);
    assert.equal(j.dongu.filter((x: { durum: string }) => x.durum === 'mevcut').length, 1);
    assert.match(j.mevcutFaz.bas.etiket, /Türkiye saati \(UTC\+3\)/);
    assert.ok(j.mevcutFaz.zamansalIlerleme >= 0 && j.mevcutFaz.zamansalIlerleme <= 100);
    assert.equal(j.analiz.bolumler.length, 10);
    assert.ok(j.acilar.orb === 1 && Array.isArray(j.acilar.liste));
    if (!j.acilar.liste.length) assert.match(j.acilar.bosMetin, /1° orb/);
    assert.equal(j.olaylar.aralikYil, 3);
    assert.match(j.yontem.ev, /sağ açıklık/, 'İP ev yöntemi kaynak koddan: Güneş RA arkı');
    // Ana İlerletilmiş Haritalar ucuyla aynı İP Ay (hesap korunmuş)
    const main = (await get(`/v1/profiles/${url.split('/')[3]}/progressions?date=2026-12-03`, h)).json();
    assert.ok(Math.abs(main.ilerletim.ay.boylam - j.ilerletilmis.ay.boylam) < 1e-9);
    assert.equal(main.ilerletim.ay.faz, j.ilerletilmis.faz);
    // K-AY2: ana uç da gösterim saat dilimini verir (istemci zaman çizelgesi, rapor ve PDF tarihlerini buna göre gösterir)
    assert.equal(main.ilerletim.saatDilimi, 'Europe/Istanbul');
  });

  it('aralık 1/3/5/10 yıl: uzun aralık daha çok olay içerir; geçersiz aralık 400; doğumdan önce 422', async () => {
    const { h, url } = await setup('ay-r@x.co', true);
    const counts: number[] = [];
    for (const y of ['1', '3', '5', '10']) {
      const r = await get(`${url}?date=2026-12-03&aralik=${y}`, h);
      assert.equal(r.statusCode, 200);
      const l = r.json().olaylar.liste as Array<{ tarih: string }>;
      for (let i = 1; i < l.length; i++) assert.ok(l[i]!.tarih >= l[i - 1]!.tarih, 'kronolojik');
      counts.push(l.length);
    }
    assert.ok(counts[0]! <= counts[1]! && counts[1]! <= counts[2]! && counts[2]! <= counts[3]!);
    assert.equal((await get(`${url}?aralik=7`, h)).statusCode, 400);
    assert.equal((await get(`${url}?date=1980-01-01`, h)).statusCode, 422);
  });

  it('önbellek: aynı istek aynı yanıt; tarih değişince yeniden hesap', async () => {
    const { h, url } = await setup('ay-c@x.co', true);
    const a = (await get(`${url}?date=2027-03-01&aralik=10`, h)).json();
    const b = (await get(`${url}?date=2027-03-01&aralik=10`, h)).json();
    assert.deepEqual(a, b);
    const c = (await get(`${url}?date=2030-03-01&aralik=10`, h)).json();
    assert.notEqual(c.ilerletilmis.ay.boylam, a.ilerletilmis.ay.boylam);
  });

  it('ücretsiz: çember, İP Ay/Güneş, faz ve hesaplama bilgileri; ayrıntılar kilitli ve gönderilmez', async () => {
    const { h, url } = await setup('ay-f@x.co', false);
    const j = (await get(`${url}?date=2026-12-03`, h)).json();
    assert.deepEqual(j.kilitli, ['karsilastirma', 'faz-tarihleri', 'dongu', 'analiz', 'acilar', 'olaylar']);
    assert.ok(j.ilerletilmis.faz && j.fazlar.length === 8 && j.yontem.gezegen);
    for (const k of ['natal', 'mevcutFaz', 'dongu', 'analiz', 'acilar', 'olaylar']) assert.equal(j[k], undefined, `${k} gönderilmemeli`);
  });

  it('doğum saati bilinmiyor: yanıt yaklaşık olarak işaretlenir, ev bilgisi yok', async () => {
    const { h, url } = await setup('ay-u@x.co', true, null);
    const j = (await get(`${url}?date=2026-12-03`, h)).json();
    assert.equal(j.yaklasik, true);
    assert.equal(j.ilerletilmis.ay.natalEv, null);
  });
});
