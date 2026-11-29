import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { findAspects, separation } from './aspects.ts';
import { computeNatal } from './natal.ts';
import { applyingNow, TRANSIT_ORB, transitsAt, transitTimeline } from './transits.ts';
import { houseOf, zodiacOf } from './zodiac.ts';

const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };

describe('Burç ve ev yerleşimi', () => {
  it('boylam → burç ve burç içi derece', () => {
    assert.deepEqual(zodiacOf(0), { sign: 'aries', degreeInSign: 0 });
    assert.equal(zodiacOf(56.3071).sign, 'taurus');
    assert.ok(Math.abs(zodiacOf(56.3071).degreeInSign - 26.3071) < 1e-9);
    assert.equal(zodiacOf(359.99).sign, 'pisces');
    assert.equal(zodiacOf(-10).sign, 'pisces');
  });

  it('ev bulma, 0° Koç sınırını aşan evler dahil', () => {
    const cusps = [350, 20, 50, 80, 110, 140, 170, 200, 230, 260, 290, 320];
    assert.equal(houseOf(355, cusps), 1);
    assert.equal(houseOf(5, cusps), 1);
    assert.equal(houseOf(20, cusps), 2);
    assert.equal(houseOf(349.9, cusps), 12);
  });
});

describe('Açılar (K16 orb değerleri)', () => {
  it('ayrılık açısı 0–180', () => {
    assert.equal(separation(10, 350), 20);
    assert.equal(separation(0, 180), 180);
  });

  it('kare 7°, Güneş/Ay ile 9°; altmışlık 5°', () => {
    assert.equal(findAspects([{ key: 'mars', longitude: 0 }, { key: 'venus', longitude: 97 }])[0]?.type, 'square');
    assert.equal(findAspects([{ key: 'mars', longitude: 0 }, { key: 'venus', longitude: 97.5 }]).length, 0);
    assert.equal(findAspects([{ key: 'sun', longitude: 0, luminary: true }, { key: 'venus', longitude: 98.5 }])[0]?.maxOrb, 9);
    assert.equal(findAspects([{ key: 'mars', longitude: 0 }, { key: 'venus', longitude: 65.5 }]).length, 0);
  });

  it('küçük açılar yalnızca istenirse (Premium)', () => {
    const pts = [{ key: 'mars', longitude: 0 }, { key: 'venus', longitude: 150.5 }];
    assert.equal(findAspects(pts).length, 0);
    assert.equal(findAspects(pts, { includeMinor: true })[0]?.type, 'quincunx');
  });

  it('yarım kare 45° ve bir buçuk kare 135° küçük açı, orb 2°; 0/360 geçişi doğru (kullanıcı kararı 27.11.2026)', () => {
    const at = (lon: number) => findAspects([{ key: 'mars', longitude: 0 }, { key: 'venus', longitude: lon }], { includeMinor: true })[0];
    assert.equal(at(46.5)?.type, 'semisquare');
    assert.equal(at(46.5)?.exactAngle, 45);
    assert.equal(at(133.2)?.type, 'sesquiquadrate');
    assert.equal(at(47.5), undefined); // orb 2° dışında: çizilmez
    assert.equal(findAspects([{ key: 'mars', longitude: 0 }, { key: 'venus', longitude: 45 }]).length, 0); // Premium dışı
    // 350° ile 35° arası 45°: 0/360 geçişi
    const wrap = findAspects([{ key: 'mars', longitude: 350 }, { key: 'venus', longitude: 35.4 }], { includeMinor: true });
    assert.equal(wrap.length, 1);
    assert.equal(wrap[0]?.type, 'semisquare');
    assert.ok(Math.abs(wrap[0]!.orb - 0.4) < 1e-9);
    // Güneş/Ay +2° bonusu küçük açılara uygulanmaz
    assert.equal(findAspects([{ key: 'sun', longitude: 0, luminary: true }, { key: 'venus', longitude: 137.5 }], { includeMinor: true }).length, 0);
  });

  it('yaklaşma / ayrılma hızlardan bulunur', () => {
    const applying = findAspects([{ key: 'moon', longitude: 85, speed: 13, luminary: true }, { key: 'saturn', longitude: 0, speed: 0 }]);
    assert.equal(applying[0]?.applying, true);
    const separating = findAspects([{ key: 'moon', longitude: 95, speed: 13, luminary: true }, { key: 'saturn', longitude: 0, speed: 0 }]);
    assert.equal(separating[0]?.applying, false);
  });
});

describe('Doğum haritası hesabı', () => {
  before(() => initEphemeris());

  // 17.05.1990 14:35 İstanbul = 11:35 UTC (1990 yaz saati +03). Güneş JPL'e göre 56.3071148° → Boğa 26°.
  const birth = { birthDate: '1990-05-17', birthTime: '14:35', ...ISTANBUL };

  it('yerel saat UTC\'ye çevrilir; Güneş JPL değeriyle ve Boğa burcunda', () => {
    const r = computeNatal(birth);
    assert.ok(r.ok);
    assert.equal(r.chart.utc, '1990-05-17T11:35:00.000Z');
    assert.equal(r.chart.time.offsetSeconds, 3 * 3600);
    const sun = r.chart.bodies.find((b) => b.key === 'sun')!;
    assert.ok(Math.abs(sun.longitude - 56.3071148) < 1 / 3600);
    assert.equal(sun.sign, 'taurus');
    assert.equal(r.chart.engine.zodiac, 'tropical');
  });

  it('Placidus: 1. ev = Yükselen, karşıt evler 180°, her cisim bir evde, Güney düğüm Kuzey\'in karşısında', () => {
    const r = computeNatal(birth);
    assert.ok(r.ok && r.chart.houses && r.chart.angles);
    const c = r.chart.houses.cusps;
    assert.equal(r.chart.houses.used, 'placidus');
    assert.equal(c[0]!.longitude, r.chart.angles.ascendant.longitude);
    assert.equal(c[9]!.longitude, r.chart.angles.midheaven.longitude);
    for (let i = 0; i < 6; i++) assert.ok(Math.abs(separation(c[i]!.longitude, c[i + 6]!.longitude) - 180) < 1e-9);
    assert.equal(r.chart.bodies.length, 14);
    for (const b of r.chart.bodies) assert.ok(b.house !== null && b.house >= 1 && b.house <= 12, b.key);
    const n = r.chart.bodies.find((b) => b.key === 'northNode')!;
    const s = r.chart.bodies.find((b) => b.key === 'southNode')!;
    assert.ok(Math.abs(separation(n.longitude, s.longitude) - 180) < 1e-9);
  });

  it('açılar yalnızca gezegenler + ASC/MC arasında; düğüm/Lilith/Chiron açı listesinde yok', () => {
    const r = computeNatal(birth);
    assert.ok(r.ok);
    assert.ok(r.chart.aspects.length > 0);
    for (const a of r.chart.aspects) {
      for (const k of [a.a, a.b]) assert.ok(!['northNode', 'southNode', 'lilith', 'chiron'].includes(k), k);
      assert.ok(a.orb <= a.maxOrb);
    }
  });

  it('saat bilinmiyorsa evler/açılar (ASC/MC) yok, uyarı var', () => {
    const r = computeNatal({ ...birth, birthTime: null });
    assert.ok(r.ok);
    assert.equal(r.chart.timeKnown, false);
    assert.equal(r.chart.houses, null);
    assert.equal(r.chart.angles, null);
    assert.ok(r.chart.bodies.every((b) => b.house === null));
    assert.match(r.chart.warnings.join(' '), /öğle saati/);
    assert.ok(r.chart.aspects.every((a) => a.a !== 'ascendant' && a.b !== 'ascendant'));
  });

  it('saat var ama saat dilimi yoksa hesaplanmaz', () => {
    const r = computeNatal({ ...birth, timeZone: null });
    assert.equal(!r.ok && r.code, 'TIME_ZONE_REQUIRED');
  });

  it('belirsiz saatte ikinci aday seçilebilir', () => {
    const b = { ...birth, birthDate: '2015-11-08', birthTime: '03:30' };
    const first = computeNatal(b);
    const second = computeNatal(b, { ambiguousChoice: 'later' });
    assert.ok(first.ok && second.ok);
    assert.equal(first.chart.time.status, 'ambiguous');
    assert.equal(first.chart.utc, '2015-11-08T00:30:00.000Z');
    assert.equal(second.chart.utc, '2015-11-08T01:30:00.000Z');
  });

  it('kutup dairesinde Porphyry uyarısı haritaya taşınır', () => {
    const r = computeNatal({ birthDate: '1990-01-15', birthTime: '12:00', latitude: 69.65, longitude: 18.96, timeZone: 'Europe/Oslo' });
    assert.ok(r.ok && r.chart.houses);
    assert.equal(r.chart.houses.used, 'porphyry');
    assert.match(r.chart.warnings.join(' '), /Porphyry/);
  });
});

describe('GET /v1/profiles/:id/chart', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let alice: string;
  let bob: string;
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
  beforeEach(async () => {
    await db.exec('delete from users');
    const a = await findOrCreateUser(db, { provider: 'email', subject: 'alice@x.co', email: 'alice@x.co', emailVerified: true });
    const b = await findOrCreateUser(db, { provider: 'email', subject: 'bob@x.co', email: 'bob@x.co', emailVerified: true });
    alice = await createSession(db, a.userId, NOW, 30);
    await grantManual(db, a.userId, 366, NOW); // tam erişim testleri Premium hesapla (K24-A); ücretsiz davranış billing/gating.test.ts
    bob = await createSession(db, b.userId, NOW, 30);
  });

  const req = (url: string, token: string | null, method: 'GET' | 'POST' = 'GET', payload?: object) =>
    app.inject({ method, url, ...(payload ? { payload } : {}), headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('profilin haritasını döner; yaklaşık saat uyarısı eklenir; başkasına 404', async () => {
    const created = await req('/v1/profiles', alice, 'POST', {
      subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'approximate',
      birthPlaceName: 'İstanbul, Türkiye', ...ISTANBUL,
    });
    const id = created.json().id;
    const res = await req(`/v1/profiles/${id}/chart`, alice);
    assert.equal(res.statusCode, 200, res.body);
    const chart = res.json();
    assert.equal(chart.utc, '1990-05-17T11:35:00.000Z');
    assert.equal(chart.bodies.length, 14);
    assert.equal(chart.houses.used, 'placidus');
    assert.match(chart.warnings[0], /yaklaşık/);
    assert.equal((await req(`/v1/profiles/${id}/chart`, bob)).statusCode, 404);
    // K33: ev sistemi seçimi destekleniyor (Premium hesap); bilinmeyen sistem reddedilir
    assert.equal((await req(`/v1/profiles/${id}/chart?houseSystem=koch`, alice)).json().houses.used, 'koch');
    assert.equal((await req(`/v1/profiles/${id}/chart?houseSystem=topocentric`, alice)).statusCode, 400);
    assert.equal((await req(`/v1/profiles/${id}/chart`, null)).statusCode, 401);
  });

  it('Premium haritada küçük açılar da gelir; liste motorla birebir aynı (denetim bulgusu 27.11.2026)', async () => {
    const created = await req('/v1/profiles', alice, 'POST', {
      subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', birthPlaceName: 'İstanbul', ...ISTANBUL,
    });
    const chart = (await req(`/v1/profiles/${created.json().id}/chart`, alice)).json();
    const direct = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', latitude: ISTANBUL.latitude, longitude: ISTANBUL.longitude }, { includeMinorAspects: true });
    assert.ok(direct.ok);
    const key = (x: { a: string; b: string; type: string }) => `${x.a}|${x.b}|${x.type}`;
    assert.deepEqual(chart.aspects.map(key), direct.chart.aspects.map(key));
    const minors = chart.aspects.filter((x: { type: string }) => ['semisextile', 'semisquare', 'quintile', 'sesquiquadrate', 'quincunx'].includes(x.type));
    assert.ok(minors.length > 0, 'örnek haritada en az bir küçük açı');
  });

  it('transit uç noktaları: anlık (at), zaman çizelgesi, aralık ve sorgu doğrulaması', async () => {
    const created = await req('/v1/profiles', alice, 'POST', {
      subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', birthPlaceName: 'İstanbul', ...ISTANBUL,
    });
    const id = created.json().id;
    const base = `/v1/profiles/${id}/transits`;
    const now = await req(`${base}?at=2026-11-21T12:00:00Z`, alice);
    assert.equal(now.statusCode, 200, now.body);
    assert.equal(now.json().at, '2026-11-21T12:00:00.000Z');
    assert.equal(now.json().orb, 1);
    const def = await req(base, alice);
    assert.equal(def.json().at, NOW.toISOString());
    const tl = await req(`${base}/timeline?from=2026-01-01&to=2026-04-01`, alice);
    assert.equal(tl.statusCode, 200);
    assert.ok(tl.json().hits.length > 0);
    assert.equal((await req(`${base}/timeline?from=2026-01-01&to=2027-06-01`, alice)).json().error, 'RANGE_INVALID');
    assert.equal((await req(`${base}/timeline?from=2026-13-01&to=2027-01-01`, alice)).statusCode, 400);
    assert.equal((await req(`${base}?at=dun`, alice)).statusCode, 400);
    assert.equal((await req(base, bob)).statusCode, 404);
  });

  it('saat dilimi olmayan saatli profilde 422 TIME_ZONE_REQUIRED (29.11.2026 öncesi kaydedilmiş eski profil)', async () => {
    // Saat girişi denetimi S2: böyle bir profil artık oluşturulamaz (POST 422 PLACE_REQUIRED_FOR_TIME); eski kayıtlar
    // veritabanında olabilir, bu yüzden yer bilgisi sonradan silinerek taklit edilir.
    const noPlace = await req('/v1/profiles', alice, 'POST', {
      subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact',
    });
    assert.equal(noPlace.statusCode, 422);
    const created = await req('/v1/profiles', alice, 'POST', {
      subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact',
      birthPlaceName: 'İstanbul', latitude: 41.01, longitude: 28.97, timeZone: 'Europe/Istanbul',
    });
    await db.query('update birth_profiles set birth_place_name = null, latitude = null, longitude = null, time_zone = null where public_id::text = $1', [created.json().id]);
    const res = await req(`/v1/profiles/${created.json().id}/chart`, alice);
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error, 'TIME_ZONE_REQUIRED');
  });
});

describe('Transitler', () => {
  before(() => initEphemeris());
  const natal = () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...ISTANBUL });
    assert.ok(r.ok);
    return r.chart;
  };

  it('anlık transitler: orb ≤ 1°, Ay transit etmez, hedefler gezegen + ASC/MC', () => {
    const list = transitsAt(natal(), new Date('2026-11-21T12:00:00Z'));
    assert.ok(list.length > 0);
    for (const a of list) {
      assert.ok(a.orb <= TRANSIT_ORB);
      assert.notEqual(a.transiting, 'moon');
      assert.ok(!['northNode', 'southNode', 'lilith', 'chiron'].includes(a.natal));
    }
  });

  it('zaman çizelgesi: her tam anda açı 5″ içinde; geri harekette aynı açı yeniden tamlaşır', async () => {
    const { bodyPosition } = await import('../ephemeris/swiss.ts');
    const n = natal();
    const lon = new Map<string, number>([...n.bodies.map((b) => [b.key, b.longitude] as [string, number]),
      ['ascendant', n.angles!.ascendant.longitude], ['midheaven', n.angles!.midheaven.longitude]]);
    const angle = { conjunction: 0, opposition: 180, trine: 120, square: 90, sextile: 60 } as const;
    const hits = transitTimeline(n, new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
    assert.ok(hits.length > 100);
    for (const h of hits) {
      const p = bodyPosition(new Date(h.exactAt), h.transiting);
      const err = Math.abs(separation(p.longitude, lon.get(h.natal)!) - angle[h.type as keyof typeof angle]);
      assert.ok(err < 5 / 3600, `${h.transiting}-${h.natal} ${h.type} ${err * 3600}″`);
    }
    const satNep = hits.filter((h) => h.transiting === 'saturn' && h.natal === 'neptune' && h.type === 'square');
    assert.ok(satNep.length >= 2 && satNep.some((h) => h.retrograde), 'Satürn geri harekette kareyi yeniden yapmalı');
    for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1]!.exactAt <= hits[i]!.exactAt);
  });

  it('zaman çizelgesi aralığı 1–366 gün', () => {
    assert.throws(() => transitTimeline(natal(), new Date('2026-01-01'), new Date('2027-06-01')), RangeError);
    assert.throws(() => transitTimeline(natal(), new Date('2026-01-02'), new Date('2026-01-01')), RangeError);
  });
});

describe('Transit yaklaşma yönü (K97 denetimi: /transits ucu)', () => {
  it('tam açıya 1 saatten az kala da yaklaşan; geçtikten sonra ayrılan; geri harekette yön ters', () => {
    // Kare (90°): gezegen 89,99°'de, hedef 0°, günde +1° → 0,01° kala yaklaşan (eski yöntem "ayrılan" diyordu)
    assert.equal(applyingNow(89.99, 1, 0, 90), true);
    assert.equal(applyingNow(90.01, 1, 0, 90), false);
    assert.equal(applyingNow(90.01, -0.5, 0, 90), true);
    // Öteki kol (270°) ve 0°/360° geçişi
    assert.equal(applyingNow(270.2, -1, 0, 90), true);
    assert.equal(applyingNow(359.5, 1, 0, 0), true);
    assert.equal(applyingNow(0.5, 1, 0, 0), false);
    assert.equal(applyingNow(179.9, 1, 0, 180), true);
  });
});
