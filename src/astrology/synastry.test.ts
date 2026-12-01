import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { computeNatal } from './natal.ts';
import { computeSynastry } from './synastry.ts';

const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };

function chart(date: string, time: string | null) {
  const r = computeNatal({ birthDate: date, birthTime: time, ...ISTANBUL });
  assert.ok(r.ok);
  return r.chart;
}

describe('Sinastri hesabı', () => {
  before(() => initEphemeris());

  it('harita kendisiyle: her gezegen karşılığıyla 0° kavuşum; kişi içi açı yok', () => {
    const c = chart('1990-05-17', '14:35');
    const s = computeSynastry(c, c);
    const sunSun = s.aspects.find((x) => x.fromA === 'sun' && x.fromB === 'sun');
    assert.equal(sunSun?.type, 'conjunction');
    assert.equal(sunSun?.orb, 0);
    for (const x of s.aspects) {
      assert.ok(x.a.slice(0, 2) !== x.b.slice(0, 2), `${x.a} ${x.b}`);
      assert.equal(x.applying, null);
    }
  });

  it('ev yerleşimi: A kendi evlerine bindirildiğinde doğum haritasındaki evlerle aynı', () => {
    const c = chart('1990-05-17', '14:35');
    const s = computeSynastry(c, c);
    for (const o of s.aInBHouses!) assert.equal(o.house, c.bodies.find((b) => b.key === o.body)!.house);
  });

  it('saati bilinmeyen kişide evler ve ASC/MC katılmaz, uyarı döner', () => {
    const a = chart('1990-05-17', '14:35');
    const b = chart('1992-03-03', null);
    const s = computeSynastry(a, b);
    assert.equal(s.aInBHouses, null);
    assert.ok(s.bInAHouses !== null);
    assert.ok(s.aspects.every((x) => x.fromB !== 'ascendant' && x.fromB !== 'midheaven'));
    assert.match(s.warnings.join(' '), /saati bilinmeyen/);
  });
});

describe('GET /v1/synastry', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const NOW = new Date('2026-11-21T10:00:00Z');

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => {
          throw new Error('kullanılmıyor');
        },
        apple: async () => {
          throw new Error('kullanılmıyor');
        },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('iki kendi profili için sonuç; başkasının profili 404; aynı profil 422; geçersiz kimlik 400', async () => {
    const a = await findOrCreateUser(db, { provider: 'email', subject: 'a@x.co', email: 'a@x.co', emailVerified: true });
    const b = await findOrCreateUser(db, { provider: 'email', subject: 'b@x.co', email: 'b@x.co', emailVerified: true });
    const alice = await createSession(db, a.userId, NOW, 30);
    await grantManual(db, a.userId, 366, NOW); // tam erişim testleri Premium hesapla (K24-A); ücretsiz davranış billing/gating.test.ts
    const bob = await createSession(db, b.userId, NOW, 30);
    const post = (token: string, body: object) =>
      app.inject({ method: 'POST', url: '/v1/profiles', payload: body, headers: { authorization: `Bearer ${token}` } });
    const get = (url: string, token: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });

    const me = (await post(alice, { subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', ...ISTANBUL })).json().id;
    const partner = (await post(alice, { subject: 'other', declarationVersion: 'v1', label: 'Eşim', birthDate: '03.03.1992' })).json().id;
    await approveRelatedProfiles(db);
    const bobs = (await post(bob, { subject: 'self', label: 'Bob', birthDate: '01.01.1980' })).json().id;

    const ok = await get(`/v1/synastry?a=${me}&b=${partner}`, alice);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.ok(ok.json().aspects.length > 0);
    assert.equal(ok.json().aInBHouses, null);
    assert.equal((await get(`/v1/synastry?a=${me}&b=${bobs}`, alice)).statusCode, 404);
    assert.equal((await get(`/v1/synastry?a=${me}&b=${me}`, alice)).statusCode, 422);
    assert.equal((await get(`/v1/synastry?a=${me}&b=yok`, alice)).statusCode, 400);
  });
});
