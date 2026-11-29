import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';

/**
 * Solar Return Aşama 3 — dönüş konumu (talimat §4, K51, 24.11.2026): doğum yeri / yaşadığı şehir / farklı şehir.
 * UTC an konumdan bağımsız; yerel saat konumun saat diliminde; ASC, MC ve evler konuma göre; farklı şehir saklanmaz;
 * Premium iki konum karşılaştırması.
 */
describe('Solar Return dönüş konumu', () => {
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

  const setup = async (email: string, premium: boolean, birthTime: string | null = '14:35') => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    if (premium) await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const p = (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: {
      subject: 'self', label: 'Örnek', birthDate: '17.05.1990', birthTime, birthTimeAccuracy: birthTime ? 'exact' : 'unknown',
      birthPlaceName: 'İstanbul, Türkiye', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul',
    } })).json();
    return { h, id: p.id as string, url: `/v1/profiles/${p.id}/solar-return?year=2026` };
  };
  const get = (url: string, h: Record<string, string>) => app.inject({ method: 'GET', url, headers: h });

  it('doğum yeri varsayılan; farklı şehirde UTC an aynı, saat dilimi ve eksenler/evler farklı; farklı şehir saklanmaz', async () => {
    const { h, id, url } = await setup('sr-k1@x.co', true);
    const d = (await get(url, h)).json();
    assert.equal(d.konum.tur, 'dogum');
    assert.equal(d.konum.saatDilimi, 'Europe/Istanbul');
    assert.equal(d.konum.yerAdi, 'İstanbul, Türkiye');
    assert.equal(d.konum.utc, d.returnAt);
    // Aşama 4: Premium'da çift çark için natal harita ve çapraz açılar
    assert.ok(d.natal.bodies.length > 10);
    assert.ok(d.natalSolarAcilar.some((x: { solar: string; natal: string; type: string }) => x.solar === 'sun' && x.natal === 'sun' && x.type === 'conjunction'));
    const ny = (await get(`${url}&konum=diger&latitude=40.71427&longitude=-74.00597&timeZone=America/New_York&yerAdi=New%20York`, h)).json();
    assert.equal(ny.returnAt, d.returnAt, 'UTC an konumdan bağımsız');
    assert.equal(ny.konum.saatDilimi, 'America/New_York');
    assert.equal(ny.konum.yerAdi, 'New York');
    assert.notEqual(ny.chart.angles.ascendant.longitude, d.chart.angles.ascendant.longitude);
    assert.notDeepEqual(ny.chart.houses.cusps, d.chart.houses.cusps);
    // Gezegen boylamları aynı
    assert.deepEqual(ny.chart.bodies.map((b: { longitude: number }) => b.longitude), d.chart.bodies.map((b: { longitude: number }) => b.longitude));
    // Farklı şehir profilde saklanmadı
    const prof = (await get(`/v1/profiles/${id}`, h)).json();
    assert.equal(prof.residence, null);
    assert.equal(prof.latitude, 41.01384);
    // Eski istemci: konum verilmeden enlem/boylam → farklı şehir
    const legacy = (await get(`${url}&latitude=40.71427&longitude=-74.00597`, h)).json();
    assert.equal(legacy.konum.tur, 'diger');
    assert.equal(legacy.chart.angles.ascendant.longitude, ny.chart.angles.ascendant.longitude);
  });

  it('yaşadığı şehir: kayıt yoksa 409; varsa onun konumu ve saat dilimi; hatalı girdiler 400', async () => {
    const { h, id, url } = await setup('sr-k2@x.co', true);
    const none = await get(`${url}&konum=ikamet`, h);
    assert.equal(none.statusCode, 409);
    assert.equal(none.json().error, 'RESIDENCE_MISSING');
    await app.inject({ method: 'PUT', url: `/v1/profiles/${id}/yasadigi-sehir`, headers: h, payload: { placeName: 'Berlin, Almanya', latitude: 52.52437, longitude: 13.41053, timeZone: 'Europe/Berlin' } });
    const r = (await get(`${url}&konum=ikamet`, h)).json();
    assert.equal(r.konum.tur, 'ikamet');
    assert.equal(r.konum.yerAdi, 'Berlin, Almanya');
    assert.equal(r.konum.saatDilimi, 'Europe/Berlin');
    const berlin = (await get(`${url}&konum=diger&latitude=52.52437&longitude=13.41053&timeZone=Europe/Berlin`, h)).json();
    assert.equal(r.chart.angles.ascendant.longitude, berlin.chart.angles.ascendant.longitude);
    for (const bad of ['&konum=diger', '&konum=diger&latitude=95&longitude=1', '&konum=diger&latitude=1&longitude=1&timeZone=Mars/Olympus', '&konum=uzay', '&konum=diger&latitude=1&longitude=1&yerAdi=a%00b']) {
      assert.equal((await get(`${url}${bad}`, h)).statusCode, 400, bad);
    }
  });

  it('doğum saati bilinmiyorsa hiçbir konumda evler ve eksenler hesaplanmaz; konum bilgisi yine döner', async () => {
    const { h, url } = await setup('sr-k3@x.co', true, null);
    const ny = (await get(`${url}&konum=diger&latitude=40.71&longitude=-74.0&timeZone=America/New_York`, h)).json();
    assert.equal(ny.chart.angles, null);
    assert.equal(ny.chart.houses, null);
    assert.equal(ny.konum.saatDilimi, 'America/New_York');
  });

  it('ücretsiz (K50-B): temel çark seçilen konuma göre, açılar ve Premium bölümler yok; karşılaştırma Premium', async () => {
    const { h, id, url } = await setup('sr-k4@x.co', false);
    const r = (await get(`${url}&konum=diger&latitude=40.71&longitude=-74.0&timeZone=America/New_York`, h)).json();
    assert.equal(r.konum.saatDilimi, 'America/New_York');
    assert.equal(r.chart.houses.cusps.length, 12, 'temel ev tablosu');
    assert.deepEqual(r.chart.aspects, [], 'açılar Premium');
    // Ücretsiz çark Premium hesapla aynı konumda aynı eksenleri verir (temel hesap doğruluğu Premium'a bağlı değil)
    const p = await setup('sr-k4p@x.co', true);
    const rp = (await get(`${p.url}&konum=diger&latitude=40.71&longitude=-74.0&timeZone=America/New_York`, p.h)).json();
    assert.equal(r.chart.angles.ascendant.longitude, rp.chart.angles.ascendant.longitude);
    assert.equal(r.returnAt, rp.returnAt);
    assert.equal(r.okuma, undefined);
    assert.equal(r.zamanCizelgesi, undefined);
    assert.equal(r.natalSolarAcilar, undefined, 'çapraz açılar ücretsizde yok');
    assert.equal(r.natal, undefined);
    const c = await get(`/v1/profiles/${id}/solar-return/karsilastirma?year=2026&konum2=diger&latitude2=40.71&longitude2=-74.0&timeZone2=America/New_York`, h);
    assert.equal(c.statusCode, 403);
  });

  it('Premium karşılaştırma: aynı UTC an, aynı boylamlar, farklı eksenler; ev değişen gezegenler listelenir', async () => {
    const { h, id } = await setup('sr-k5@x.co', true);
    const r = await get(`/v1/profiles/${id}/solar-return/karsilastirma?year=2026&konum2=diger&latitude2=-33.86785&longitude2=151.20732&timeZone2=Australia/Sydney&yerAdi2=Sydney`, h);
    assert.equal(r.statusCode, 200, r.body);
    const j = r.json();
    assert.equal(j.a.konum.tur, 'dogum');
    assert.equal(j.b.konum.yerAdi, 'Sydney');
    assert.equal(j.a.konum.utc, j.b.konum.utc);
    assert.notEqual(j.a.ascendant.longitude, j.b.ascendant.longitude);
    for (const g of j.a.gezegenler) assert.equal(g.longitude, j.b.gezegenler.find((x: { key: string }) => x.key === g.key).longitude);
    for (const f of j.farklar) {
      assert.equal(j.a.gezegenler.find((x: { key: string }) => x.key === f.key).house, f.evA);
      assert.equal(j.b.gezegenler.find((x: { key: string }) => x.key === f.key).house, f.evB);
      assert.notEqual(f.evA, f.evB);
    }
    assert.ok(j.farklar.length > 0, 'İstanbul ile Sydney arasında en az bir gezegen ev değiştirir');
    assert.match(j.not, /kesin olay tahmini değildir/);
  });
});
