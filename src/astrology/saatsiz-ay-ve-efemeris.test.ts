import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { bodyPosition, initEphemeris } from '../ephemeris/swiss.ts';
import { natalEmphasis } from '../interpretation/astro/emphasis.ts';
import { validateProfile } from '../profiles/validation.ts';
import { lillyDignity } from './dignities.ts';
import { EPHEMERIS_END, EPHEMERIS_START, queryOutOfRange } from './ephemeris-range.ts';
import { formations, natalFormations } from './formations.ts';
import { dayIngress, moonDayRange } from './moon-range.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { elementsAndModalities, planetStrengths } from './natal-details.ts';
import { zodiacOf } from './zodiac.ts';

/**
 * Denetim 29.11.2026: bulgu 17 (saatsiz haritada Ay'a dayalı formasyon, öz asalet ve element puanı kesin gösteriliyordu) ve
 * bulgu 19 (efemeris aralığı dışındaki tarihler 500 dönüyordu; 01.01.1800 doğumlu profil hesaplanamıyordu).
 */
const PLACE = { timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 };
const chart = (birthDate: string, birthTime: string | null): NatalChart => {
  const r = computeNatal({ birthDate, birthTime, ...PLACE });
  assert.ok(r.ok);
  return r.chart;
};
/** 1990'da Ay'ın gün içinde burç değiştirdiği ve değiştirmediği ilk günler (öğle haritasıyla aranır). */
function findDays(): { degisen: string; sabit: string } {
  let degisen = '', sabit = '';
  for (let d = Date.parse('1990-01-01T00:00:00Z'); (!degisen || !sabit) && d < Date.parse('1991-01-01T00:00:00Z'); d += 86_400_000) {
    const iso = new Date(d).toISOString().slice(0, 10);
    const r = moonDayRange(chart(iso, null))!;
    if (r.burcDegisiyor && !degisen) degisen = iso;
    if (!r.burcDegisiyor && !sabit) sabit = iso;
  }
  return { degisen, sabit };
}

describe('Bulgu 17: saatsiz haritada Ay aralığı, element puanı, öz asalet, formasyonlar', () => {
  let days: { degisen: string; sabit: string };
  before(() => { initEphemeris(); days = findDays(); });

  it('Ay aralığı yerel 00:00 ile 23:59 arası (bağımsız: aynı günün 00:00 ve 23:59 saatli haritalarındaki Ay)', () => {
    const r = moonDayRange(chart(days.degisen, null))!;
    const a = chart(days.degisen, '00:00').bodies.find((b) => b.key === 'moon')!.longitude;
    const z = chart(days.degisen, '23:59').bodies.find((b) => b.key === 'moon')!.longitude;
    assert.ok(Math.abs(r.bas - a) < 1e-6 && Math.abs(r.son - z) < 1e-6, `${r.bas}/${a} ${r.son}/${z}`);
    assert.ok(r.derece > 11 && r.derece < 16);
    assert.equal(r.burclar.length, 2);
    assert.deepEqual(r.burclar, [zodiacOf(a).sign, zodiacOf(z).sign]);
    assert.equal(moonDayRange(chart(days.degisen, '12:00')), null, 'saatli haritada aralık yok');
  });

  it('dayIngress: Ay ve Güneş gün içinde burç değiştiriyor mu; saatli haritada null', () => {
    assert.equal(dayIngress(chart(days.degisen, null))!.moon, true);
    assert.equal(dayIngress(chart(days.sabit, null))!.moon, false);
    // 2000: Güneş 20 Mart'ta Koç'a geçti, 10 Mart'ta burç değiştirmedi
    assert.equal(dayIngress(chart('2000-03-20', null))!.sun, true);
    assert.equal(dayIngress(chart('2000-03-10', null))!.sun, false);
    assert.equal(dayIngress(chart(days.degisen, '12:00')), null);
  });

  it('element/nitelik: Ay burç değiştiriyorsa puanlamaya katılmaz (toplam 8), değiştirmiyorsa katılır (11); yorum vurgusu aynı kural', () => {
    const e = elementsAndModalities(chart(days.degisen, null));
    assert.equal(e.ayDahil, false);
    assert.equal(e.toplamPuan, 8);
    assert.ok(e.ayNotu && e.ayOlasiBurclar?.length === 2);
    for (const v of [...Object.values(e.elementler), ...Object.values(e.nitelikler)]) assert.ok(!v.katilanlar.includes('moon'));
    const s = elementsAndModalities(chart(days.sabit, null));
    assert.equal(s.ayDahil, true);
    assert.equal(s.toplamPuan, 11);
    assert.equal(s.ayNotu, null);
    // Yorum motoru (natalEmphasis) raporla aynı ağırlıklar: toplam puan eşit
    const sum = (x: Record<string, number>) => Object.values(x).reduce((p, q) => p + q, 0);
    assert.equal(sum(natalEmphasis(chart(days.degisen, null)).elements), 8);
    assert.equal(sum(natalEmphasis(chart(days.sabit, null)).elements), 11);
    assert.equal(natalEmphasis(chart(days.degisen, null)).placements.find((x) => x.planet === 'moon')!.dignity, null);
  });

  it('saatli haritada element puanı ve Ay asaleti değişmedi', () => {
    const c = chart(days.degisen, '12:00');
    const e = elementsAndModalities(c);
    assert.equal(e.ayDahil, true);
    assert.equal(e.ayOlasiBurclar, null);
    assert.equal(e.toplamPuan, 15);
    const m = planetStrengths(c).find((x) => x.gezegen === 'moon')!;
    assert.equal(m.puanlanir, true);
    assert.equal('yaklasik' in m, false);
    assert.equal(m.ozPuan, lillyDignity('moon', c.bodies.find((b) => b.key === 'moon')!.longitude, null).toplam);
    assert.deepEqual(natalFormations(c), formations(c));
  });

  it('öz asalet: Ay gün içinde farklı puanlar alabiliyorsa puan verilmez, olası aralık ve her konumda geçerli temel asaletler', () => {
    const c = chart(days.degisen, null);
    const m = planetStrengths(c).find((x) => x.gezegen === 'moon')! as ReturnType<typeof planetStrengths>[number] & { yaklasik?: true; ozPuanAraligi?: { min: number; max: number } };
    assert.equal(m.yaklasik, true);
    assert.equal(m.puanlanir, false);
    assert.equal(m.lilly, null);
    const r = moonDayRange(c)!;
    const totals = [0, 0.25, 0.5, 0.75, 1].map((k) => lillyDignity('moon', (r.bas + r.derece * k) % 360, null).toplam);
    assert.ok(m.ozPuanAraligi!.min <= Math.min(...totals) && m.ozPuanAraligi!.max >= Math.max(...totals));
    // Diğer gezegenler etkilenmez
    for (const g of planetStrengths(c).filter((x) => x.gezegen !== 'moon')) assert.equal('yaklasik' in g, false);
  });

  it('formasyonlar: Ay içeren kalıp yalnız gün boyu geçerliyse ve yaklaşık işaretli; Ay\'sızlar aynen', () => {
    // 1990 boyunca saatsiz günler: Ay'lı formasyonların her biri gün içi örnek konumların hepsinde var
    let moonKept = 0, moonDropped = 0;
    for (let d = Date.parse('1990-01-01T00:00:00Z'); d < Date.parse('1990-07-01T00:00:00Z'); d += 3 * 86_400_000) {
      const c = chart(new Date(d).toISOString().slice(0, 10), null);
      const base = formations(c), nf = natalFormations(c);
      const noMoon = (xs: typeof base) => xs.filter((f) => !f.gezegenler.includes('moon'));
      assert.deepEqual(noMoon(nf), noMoon(base));
      const r = moonDayRange(c)!;
      for (const f of nf.filter((x) => x.gezegenler.includes('moon'))) {
        assert.equal(f.yaklasik, true);
        for (const k of [0, 0.5, 1]) {
          const lon = (r.bas + r.derece * k) % 360;
          const alt = formations({ bodies: c.bodies.map((b) => (b.key === 'moon' ? { ...b, longitude: lon, ...zodiacOf(lon) } : b)) });
          assert.ok(alt.some((g) => g.tur === f.tur && [...g.gezegenler].sort().join() === [...f.gezegenler].sort().join()), `${f.tur} ${k}`);
        }
        moonKept++;
      }
      moonDropped += base.filter((x) => x.gezegenler.includes('moon')).length - nf.filter((x) => x.gezegenler.includes('moon')).length;
    }
    assert.ok(moonDropped > 0, 'gün içinde bozulan Ay formasyonları çıkarıldı');
    assert.ok(moonKept + moonDropped > 0);
  });
});

describe('Bulgu 19: efemeris aralığı', () => {
  before(() => initEphemeris());

  it('efemeris sınırı ölçümle: EPHEMERIS_START\'ta bütün cisimler hesaplanır, 1 gün önce hesaplanamaz', () => {
    const bodies = ['sun', 'moon', 'pluto', 'chiron', 'ceres', 'trueNode', 'lilith'] as const;
    for (const b of bodies) bodyPosition(new Date(EPHEMERIS_START), b);
    for (const b of bodies) bodyPosition(new Date(EPHEMERIS_END), b);
    // Aralık dışı denemeler en sonda: Swiss Ephemeris başarısız denemeden sonra sınır yakınında farklı sonuç verebiliyor
    assert.throws(() => bodyPosition(new Date(EPHEMERIS_START - 86_400_000), 'sun'));
    assert.throws(() => bodyPosition(new Date(EPHEMERIS_END + 3 * 86_400_000), 'chiron'));
  });

  it('profil doğrulaması: doğum anı UTC\'de efemeris başlangıcından önceyse 422 kodu TOO_EARLY; sınırın hemen sonrası kabul', () => {
    const base = { subject: 'self', label: 'X', birthTimeAccuracy: 'exact', latitude: 41, longitude: 29, timeZone: 'Europe/Istanbul' };
    const now = new Date('2026-11-29T00:00:00Z');
    // 01.01.1800 03:00 İstanbul (LMT +1:56) = 31.12.1799 UTC
    const early = validateProfile({ ...base, birthDate: '01.01.1800', birthTime: '03:00' }, now, 'Europe/Istanbul');
    assert.equal(early.ok, false);
    assert.ok(!early.ok && early.errors.some((e) => e.field === 'birthDate' && e.code === 'TOO_EARLY'));
    // Saat bilinmiyorsa yerel 00:00 esas alınır
    const unk = validateProfile({ ...base, birthDate: '01.01.1800', birthTime: null, birthTimeAccuracy: 'unknown' }, now, 'Europe/Istanbul');
    assert.equal(unk.ok, false);
    assert.equal(validateProfile({ ...base, birthDate: '01.01.1800', birthTime: '12:00' }, now, 'Europe/Istanbul').ok, true);
    assert.equal(validateProfile({ ...base, birthDate: '02.01.1800', birthTime: null, birthTimeAccuracy: 'unknown' }, now, 'Europe/Istanbul').ok, true);
    // Batı saat diliminde 01.01.1800 03:00 yerel = 07:56 UTC (kabul); 00:00 yerel = 04:56 UTC (ret)
    assert.equal(validateProfile({ ...base, birthDate: '01.01.1800', birthTime: '03:00', timeZone: 'America/New_York', latitude: 40.7, longitude: -74 }, now, 'Europe/Istanbul').ok, true);
    assert.equal(validateProfile({ ...base, birthDate: '01.01.1800', birthTime: '00:00', timeZone: 'America/New_York', latitude: 40.7, longitude: -74 }, now, 'Europe/Istanbul').ok, false);
  });

  it('sorgu aralığı: tarih, zaman damgası ve yıl', () => {
    assert.equal(queryOutOfRange({ at: '1799-12-31T23:00:00Z' }), true);
    assert.equal(queryOutOfRange({ at: '1800-01-02T00:00:00+00:00' }), false);
    assert.equal(queryOutOfRange({ date: '2400-01-01' }), true);
    assert.equal(queryOutOfRange({ date: '2399-12-31' }), true);
    assert.equal(queryOutOfRange({ date: '2399-12-30' }), false);
    assert.equal(queryOutOfRange({ from: '2026-01-01', to: '2027-01-01' }), false);
    assert.equal(queryOutOfRange({ bitis: '2500-01-01' }), true);
    assert.equal(queryOutOfRange({ year: '1799' }), true);
    assert.equal(queryOutOfRange({ year: '2026' }), false);
    assert.equal(queryOutOfRange({ date: 'bozuk' }), false, 'biçim hatası şemaya bırakılır');
  });
});

describe('Bulgu 19: uç noktalar 500 yerine 422; sınırdaki doğum hesaplanır', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const NOW = new Date('2026-11-29T09:00:00Z');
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

  const setup = async (email: string, birthDate: string, birthTime: string | null) => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const r = await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: { subject: 'self', label: 'Eski', birthDate, birthTime, birthTimeAccuracy: birthTime ? 'exact' : 'unknown', ...PLACE } });
    return { h, r };
  };

  it('01.01.1800 03:00 İstanbul profili 422 (TOO_EARLY, Türkçe); 01.01.1800 12:00 profili bütün uçlarda 500 vermez', async () => {
    const bad = await setup('ef-1@x.co', '01.01.1800', '03:00');
    assert.equal(bad.r.statusCode, 422, bad.r.body);
    assert.match(bad.r.body, /TOO_EARLY/u);
    assert.match(bad.r.body, /1800/u);
    const ok = await setup('ef-2@x.co', '01.01.1800', '12:00');
    assert.equal(ok.r.statusCode, 201, ok.r.body);
    const base = `/v1/profiles/${ok.r.json().id}`;
    const urls = [
      '/chart', '/chart/yorum', '/chart/ayrintilar', '/transits', '/transits/analiz?ay=1&at=1800-02-01T00:00:00Z',
      '/transits/timeline?from=1800-01-02&to=1800-12-31', '/solar-return?year=1800', '/solar-return?year=1801',
      '/progressions?date=1800-06-01', '/progressions?date=1800-01-02', '/gunluk?date=1800-01-05',
    ];
    for (const u of urls) {
      const r = await app.inject({ method: 'GET', url: base + u, headers: ok.h });
      assert.ok(r.statusCode < 500, `${u} → ${r.statusCode} ${r.body.slice(0, 200)}`);
      if (r.statusCode === 422) assert.match(r.json().message, /aralığın dışında|olamaz|olmalı|geçersiz/u, u);
    }
    // Ana harita kesin hesaplanır
    assert.equal((await app.inject({ method: 'GET', url: `${base}/chart`, headers: ok.h })).statusCode, 200);
  });

  it('aralık dışı sorgular 422 EPHEMERIS_RANGE (at, date, from/to, year); aralık içi aynen 200', async () => {
    const { h, r } = await setup('ef-3@x.co', '17.05.1990', '14:35');
    const base = `/v1/profiles/${r.json().id}`;
    for (const u of ['/transits?at=1700-01-01T00:00:00Z', '/transits/analiz?at=2450-01-01T00:00:00Z', '/transits/timeline?from=2399-12-01&to=2400-06-01', '/solar-return?year=1799', '/solar-return?year=2400', '/progressions?date=2450-01-01']) {
      const res = await app.inject({ method: 'GET', url: base + u, headers: h });
      assert.equal(res.statusCode, 422, `${u}: ${res.body}`);
      assert.equal(res.json().error, 'EPHEMERIS_RANGE', u);
      assert.match(res.json().message, /02\.01\.1800 ile 30\.12\.2399/u);
    }
    // Tarama penceresi aralığı aşarsa (2399 sonu, Plüton geçişi ±800 gün): 500 değil 422
    const edge = await app.inject({ method: 'GET', url: `${base}/transits/analiz?at=2399-12-30T00:00:00Z`, headers: h });
    assert.ok(edge.statusCode === 200 || edge.statusCode === 422, `${edge.statusCode} ${edge.body.slice(0, 200)}`);
    // Başka modülün uçları etkilenmez (yalnız astroloji rotaları sarılı)
    const prof = await app.inject({ method: 'GET', url: '/v1/profiles?date=1700-01-01', headers: h });
    assert.notEqual(prof.json().error, 'EPHEMERIS_RANGE');
    assert.equal((await app.inject({ method: 'GET', url: `${base}/transits?at=2026-11-29T00:00:00Z`, headers: h })).statusCode, 200);
  });
});
