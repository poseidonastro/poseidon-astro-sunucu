import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { bodyPosition, initEphemeris, ut1OffsetMs } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { computeNatal } from './natal.ts';
import { natalSolarAspects, progressions, ReturnRangeError, solarReturn, TROPICAL_YEAR_DAYS } from './returns.ts';

const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const LOC = { latitude: ISTANBUL.latitude, longitude: ISTANBUL.longitude };

function natal(time: string | null = '14:35') {
  const r = computeNatal({ birthDate: '1990-05-17', birthTime: time, ...ISTANBUL });
  assert.ok(r.ok);
  return r.chart;
}

describe('Solar return', () => {
  before(() => initEphemeris());

  it('dönüş anında Güneş doğumdaki boylamda (0,1″ içinde), doğum günü ±1 gün', () => {
    const n = natal();
    const sun = n.bodies.find((b) => b.key === 'sun')!.longitude;
    for (const year of [1991, 2000, 2026, 2050]) {
      const sr = solarReturn(n, year, LOC);
      const at = new Date(sr.returnAt);
      assert.ok(separation(bodyPosition(at, 'sun').longitude, sun) < 0.1 / 3600, `${year}`);
      assert.equal(at.getUTCFullYear(), year);
      assert.ok(Math.abs(at.getTime() - Date.UTC(year, 4, 17, 11, 35)) < 1.5 * 86_400_000);
      assert.ok(sr.chart.houses !== null);
    }
  });

  it('yaz saati: yaz ve kış doğumunda UTC doğru çevrilir; dönüşte Güneş doğum boylamında (Aşama 10 açık işi)', () => {
    const NY = { latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' };
    for (const [date, utcHour] of [['1985-07-04', 13], ['1985-01-04', 14]] as const) {
      const r = computeNatal({ birthDate: date, birthTime: '09:00', ...NY });
      assert.ok(r.ok);
      assert.equal(new Date(r.chart.utc).getUTCHours(), utcHour, `${date} (EDT −4 / EST −5)`);
      const sr = solarReturn(r.chart, 2026, { latitude: NY.latitude, longitude: NY.longitude });
      const sun = r.chart.bodies.find((b) => b.key === 'sun')!.longitude;
      assert.ok(separation(bodyPosition(new Date(sr.returnAt), 'sun').longitude, sun) < 0.1 / 3600, date);
    }
  });

  it('retro: SR haritasında geri hareket işareti dönüş anındaki gerçek hıza göre (düğümler hariç)', () => {
    const n = natal();
    let retro = 0;
    for (let year = 2026; year <= 2035; year++) {
      const sr = solarReturn(n, year, LOC);
      for (const b of sr.chart.bodies.filter((x) => ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(x.key))) {
        const speed = bodyPosition(new Date(sr.returnAt), b.key as 'mercury').speed;
        assert.equal(b.retrograde, speed < 0, `${year} ${b.key}`);
        if (b.retrograde) retro++;
      }
    }
    assert.ok(retro > 0, 'on yılda en az bir geri gezegen');
  });

  it('29 Şubat doğumunda artık olmayan yılda da dönüş bulunur', () => {
    const r = computeNatal({ birthDate: '1996-02-29', birthTime: '10:00', ...ISTANBUL });
    assert.ok(r.ok);
    const sr = solarReturn(r.chart, 2027, LOC);
    assert.match(sr.returnAt, /^2027-0(2-2[7-9]|3-0[12])/);
  });

  it('yıl yerel doğum gününe göre: yılbaşına yakın doğumlarda doğru yılın dönüşü (Aşama 2 bulgusu)', () => {
    // 1 Ocak 00:30 İstanbul = 31 Aralık 21:30 UTC; 31 Aralık 22:00 New York = 1 Ocak 03:00 UTC
    const local = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
    for (const [d, t, tz, want] of [['1990-01-01', '00:30', 'Europe/Istanbul', '2026-01-01'], ['1990-12-31', '22:00', 'America/New_York', '2026-12-31'], ['1990-06-15', '12:00', 'Europe/Istanbul', '2026-06-15']] as const) {
      const n = computeNatal({ birthDate: d, birthTime: t, timeZone: tz, latitude: 41, longitude: 29 });
      assert.ok(n.ok);
      const sr = solarReturn(n.chart, 2026, null);
      const got = local(sr.returnAt, tz);
      const diffDays = Math.abs(Date.parse(got) - Date.parse(want)) / 86_400_000;
      assert.ok(diffDays <= 1, `${d} ${t} ${tz}: ${got} (beklenen ${want} ±1 gün)`);
    }
    // Doğum yılının kendisi (yerel) reddedilir; bir sonraki yıl kabul edilir
    const n = computeNatal({ birthDate: '1990-12-31', birthTime: '22:00', timeZone: 'America/New_York', latitude: 41, longitude: -74 });
    assert.ok(n.ok);
    assert.throws(() => solarReturn(n.chart, 1990, null), ReturnRangeError);
    assert.ok(solarReturn(n.chart, 1991, null).returnAt.startsWith('1992-01-01'), 'New York 31 Aralık akşamı = UTC 1 Ocak');
  });

  it('saati bilinmeyen doğumda da yıl yerel doğum gününe göre: UTC+13/+14 ve −11 (bağımsız kontrol, 24.11.2026)', () => {
    // Saat bilinmiyorsa harita yerel 12:00'ye kurulur; +14'te bu, önceki günün 22:00 UTC'si. Ofset 0 sayılınca 1 Ocak
    // doğumunda yıl kayıyordu ("2026" → 1 Ocak 2027 dönüşü; doğum yılı reddedilmiyordu).
    const local = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
    for (const [d, tz, lat, lon, want] of [
      ['1995-01-01', 'Pacific/Kiritimati', 1.87, -157.4, '2026-01-01'],
      ['1995-01-01', 'Pacific/Auckland', -36.85, 174.76, '2026-01-01'],
      ['1995-12-31', 'Pacific/Niue', -19.05, -169.92, '2026-12-31'],
      ['1995-12-31', 'Europe/Istanbul', 41, 29, '2026-12-31'],
    ] as const) {
      const n = computeNatal({ birthDate: d, birthTime: null, timeZone: tz, latitude: lat, longitude: lon });
      assert.ok(n.ok);
      const got = local(solarReturn(n.chart, 2026, null).returnAt, tz);
      assert.ok(Math.abs(Date.parse(got) - Date.parse(want)) / 86_400_000 <= 1, `${d} ${tz}: ${got} (beklenen ${want} ±1 gün)`);
      assert.throws(() => solarReturn(n.chart, Number(d.slice(0, 4)), null), ReturnRangeError, `${tz}: doğum yılı reddedilir`);
    }
  });

  it('0° Koç çevresinde (ilkbahar noktası doğumu) boylam normalizasyonu; kutup dairesinde Placidus yerine Porphyry ve uyarı', () => {
    const n = computeNatal({ birthDate: '2000-03-20', birthTime: '09:35', timeZone: 'Europe/Istanbul', latitude: 41, longitude: 29 });
    assert.ok(n.ok);
    const sun = n.chart.bodies.find((b) => b.key === 'sun')!.longitude;
    assert.ok(sun < 0.5 || sun > 359.5, `Güneş 0° Koç yakınında: ${sun}`);
    for (const y of [2001, 2026, 2100]) {
      const sr = solarReturn(n.chart, y, { latitude: 69.65, longitude: 18.96 });
      const d = Math.abs(((sr.chart.bodies.find((b) => b.key === 'sun')!.longitude - sun + 540) % 360) - 180);
      assert.ok(d < 0.1 / 3600, `${y}: ${d * 3600}″`);
      assert.equal(sr.chart.houses?.used, 'porphyry');
      assert.match(sr.chart.warnings.join(' '), /Kutup dairesi/);
    }
  });

  it('konum yoksa evler yok; geçersiz yıl reddedilir', () => {
    assert.equal(solarReturn(natal(), 2026, null).chart.houses, null);
    assert.throws(() => solarReturn(natal(), 1990, LOC), ReturnRangeError);
    assert.throws(() => solarReturn(natal(), 2400, LOC), ReturnRangeError);
  });
});

describe('Natal–Solar çapraz açıları (Aşama 4)', () => {
  before(() => initEphemeris());
  it('bağımsız hesapla birebir: en kısa açısal mesafe, K16 orb tablosu (+2° ışıklar); kişi içi açı yok', () => {
    const n = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 });
    assert.ok(n.ok);
    const sr = solarReturn(n.chart, 2026, { latitude: 41.01384, longitude: 28.94966 });
    const got = natalSolarAspects(n.chart, sr.chart);
    const P = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
    const pts = (c: { bodies: ReadonlyArray<{ key: string; longitude: number }>; angles: { ascendant: { longitude: number }; midheaven: { longitude: number } } | null }) => [
      ...c.bodies.filter((b) => P.includes(b.key)).map((b) => [b.key, b.longitude] as const),
      ...(c.angles ? [['ascendant', c.angles.ascendant.longitude] as const, ['midheaven', c.angles.midheaven.longitude] as const] : []),
    ];
    const ANG: Array<[string, number, number]> = [['conjunction', 0, 8], ['opposition', 180, 8], ['trine', 120, 7], ['square', 90, 7], ['sextile', 60, 5]];
    const want = new Map<string, number>();
    for (const [s, ls] of pts(sr.chart)) for (const [q, lq] of pts(n.chart)) {
      const raw = (((ls - lq) % 360) + 360) % 360, d = Math.min(raw, 360 - raw);
      const lum = ['sun', 'moon'].includes(s) || ['sun', 'moon'].includes(q);
      for (const [t, ang, orb] of ANG) if (Math.abs(d - ang) <= orb + (lum ? 2 : 0)) want.set(`${s}|${q}|${t}`, Math.abs(d - ang));
    }
    assert.deepEqual(got.map((x) => `${x.solar}|${x.natal}|${x.type}`).sort(), [...want.keys()].sort());
    for (const x of got) assert.ok(Math.abs(x.orb - want.get(`${x.solar}|${x.natal}|${x.type}`)!) < 1e-9);
    // Güneş dönüşü: solar Güneş natal Güneş ile 0° kavuşumda
    const ss = got.find((x) => x.solar === 'sun' && x.natal === 'sun')!;
    assert.equal(ss.type, 'conjunction');
    assert.ok(ss.orb < 0.1 / 3600);
    for (let i = 1; i < got.length; i++) assert.ok(got[i - 1]!.orb <= got[i]!.orb, 'orb sırası');
  });
});

describe('İkincil progresyon', () => {
  before(() => initEphemeris());

  it('bir gün = bir yıl: 36,5 yaş → doğumdan 36,5 gün sonrası', () => {
    const n = natal();
    const p = progressions(n, new Date('2026-11-21T12:00:00Z'));
    const expected = (Date.parse('2026-11-21T12:00:00Z') - Date.parse(n.utc)) / 86_400_000 / TROPICAL_YEAR_DAYS;
    assert.ok(Math.abs(p.ageYears - expected) < 1e-12);
    // İlerletilmiş an UT1 ölçeğinde hesaplanır (artık saniye düzeltmesi): UT1 farkı = UT1 yaşı (gün)
    const ut1 = (ms: number) => ms + ut1OffsetMs(ms);
    const ut1Age = (ut1(Date.parse('2026-11-21T12:00:00Z')) - ut1(Date.parse(n.utc))) / TROPICAL_YEAR_DAYS;
    assert.ok(Math.abs(ut1(Date.parse(p.progressedUtc)) - (ut1(Date.parse(n.utc)) + ut1Age)) < 2);
    assert.equal(p.bodies.find((b) => b.key === 'sun')!.sign, 'cancer'); // Güneş 21 Haziran'da Yengeç'e geçer
  });

  it('açılar: yalnızca ilerletilmiş Güneş–Mars hareketli taraf, orb ≤ 1°', () => {
    const p = progressions(natal(), new Date('2026-11-21T12:00:00Z'));
    for (const a of p.aspectsToNatal) {
      assert.ok(['sun', 'moon', 'mercury', 'venus', 'mars'].includes(a.progressed), a.progressed);
      assert.ok(a.orb <= 1);
    }
  });

  it('solar ark eksenleri (K97 denetimi): Yükselen ve MC doğumdaki konuma ark eklenerek (saf solar ark)', () => {
    const n = natal();
    const p = progressions(n, new Date('2026-11-21T12:00:00Z'), 41.0);
    assert.ok(p.angles);
    const near = (x: number, y: number) => Math.abs(separation(x, y)) < 1e-9;
    assert.ok(near(p.angles.ascendant, n.angles!.ascendant.longitude + p.solarArc), 'Yükselen = doğum Yükseleni + ark');
    assert.ok(near(p.angles.midheaven, n.angles!.midheaven.longitude + p.solarArc), 'MC = doğum MC + ark');
  });

  it('doğumdan önceki tarih reddedilir; saat bilinmiyorsa uyarı', () => {
    assert.throws(() => progressions(natal(), new Date('1980-01-01')), ReturnRangeError);
    assert.match(progressions(natal(null), new Date('2020-01-01')).warnings.join(' '), /yaklaşık/);
  });
});

describe('Solar return ve progresyon uç noktaları', () => {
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

  it('solar return (doğum yeri / verilen konum) ve progresyon döner; hatalı sorgular reddedilir', async () => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'sr@x.co', email: 'sr@x.co', emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    await grantManual(db, u.userId, 366, NOW); // tam erişim testleri Premium hesapla (K24-A); ücretsiz davranış billing/gating.test.ts
    const get = (url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
    const created = await app.inject({
      method: 'POST', url: '/v1/profiles', headers: { authorization: `Bearer ${token}` },
      payload: { subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', ...ISTANBUL },
    });
    const base = `/v1/profiles/${created.json().id}`;

    const sr = await get(`${base}/solar-return?year=2027`);
    assert.equal(sr.statusCode, 200, sr.body);
    assert.deepEqual(sr.json().location, LOC);
    assert.ok(sr.json().chart.houses);
    const moved = await get(`${base}/solar-return?year=2027&latitude=52.52&longitude=13.405`);
    assert.deepEqual(moved.json().location, { latitude: 52.52, longitude: 13.405 });
    assert.equal(moved.json().returnAt, sr.json().returnAt); // an aynı, yalnızca evler değişir
    assert.equal((await get(`${base}/solar-return?year=2027&latitude=52.52`)).statusCode, 400);
    assert.equal((await get(`${base}/solar-return?year=1989`)).statusCode, 422);

    const pr = await get(`${base}/progressions?date=2026-11-21`);
    assert.equal(pr.statusCode, 200, pr.body);
    assert.equal(pr.json().bodies.length, 14);
    const prDefault = await get(`${base}/progressions`);
    assert.equal(prDefault.json().at, NOW.toISOString());
    assert.equal((await get(`${base}/progressions?date=1980-01-01`)).statusCode, 422);
  });
});

// Denetim bulgusu B5-1/B5-2 (23.11.2026): dönüş ve progresyon haritası K39-A hesap ayarlarını (ev sistemi, düğüm) uygular.
describe('Solar return ve progresyon: hesap ayarları (K39-A)', () => {
  before(() => initEphemeris());
  const natalWith = (houseSystem: 'wholeSign' | 'placidus', nodeType: 'true' | 'mean') => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...ISTANBUL }, { houseSystem, nodeType });
    assert.ok(r.ok);
    return r.chart;
  };
  const node = (bodies: ReadonlyArray<{ key: string; longitude: number }>) => bodies.find((b) => b.key === 'northNode')!.longitude;

  it('doğum haritası Tam Burç + ortalama düğüm → solar return de Tam Burç + ortalama düğüm', () => {
    const n = natalWith('wholeSign', 'mean');
    const sr = solarReturn(n, 2026, LOC);
    assert.equal(sr.chart.houses?.used, 'wholeSign');
    // Tam Burç: ev başlangıçları burç başında
    for (const c of sr.chart.houses!.cusps) assert.ok(Math.abs(c.longitude % 30) < 1e-9 || Math.abs((c.longitude % 30) - 30) < 1e-9);
    const mean = node(sr.chart.bodies);
    const tru = node(solarReturn(natalWith('wholeSign', 'true'), 2026, LOC).chart.bodies);
    assert.notEqual(mean.toFixed(4), tru.toFixed(4), 'ortalama ve gerçek düğüm farklı');
  });

  it('açık ayar verilirse o kullanılır (rota hesaptaki ayarı geçirir)', () => {
    const sr = solarReturn(natalWith('placidus', 'true'), 2026, LOC, { houseSystem: 'wholeSign', nodeType: 'mean' });
    assert.equal(sr.chart.houses?.used, 'wholeSign');
  });

  it('progresyon düğüm türünü uygular', () => {
    const at = new Date('2026-01-01T12:00:00Z');
    const mean = node(progressions(natalWith('placidus', 'mean'), at).bodies);
    const tru = node(progressions(natalWith('placidus', 'true'), at).bodies);
    assert.notEqual(mean.toFixed(4), tru.toFixed(4));
  });
});
