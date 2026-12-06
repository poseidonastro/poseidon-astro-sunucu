import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { bodyPosition, initEphemeris, type Body } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { activeTransits, lifeAreas, passPosition, transitPass, transitPlanets, type TransitPass } from './transit-analysis.ts';
import { TRANSIT_ORB, transitTimeline } from './transits.ts';

/**
 * Transit analizi motoru. Gezegen konumlarının kendisi Talimat 2/8'de JPL Horizons ile bağımsız doğrulandı (Swiss Ephemeris);
 * burada motorun üzerine kurduğu hesaplar doğrulanır: tam anlarda açı gerçekten tam mı, orb sınırları 1°'de mi, Açı Takvimi ile
 * aynı anlar mı, natal veri tarihle değişmiyor mu.
 */
const ANGLE: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180 };
const SIRAC = { birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 };
const AT = new Date('2026-11-23T02:00:00Z');
const ARCMIN = 1 / 60;

describe('Transit analizi motoru', () => {
  let natal: NatalChart;
  before(() => {
    initEphemeris();
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    natal = r.chart;
  });
  const lonOf = (key: string) => (key === 'ascendant' ? natal.angles!.ascendant.longitude : key === 'midheaven' ? natal.angles!.midheaven.longitude : natal.bodies.find((b) => b.key === key)!.longitude);

  it('her aktif transit orb içinde; tam anlarda açı gerçekten tam (≤ 1′); giriş ve çıkış 1° sınırında', () => {
    const a = activeTransits(natal, AT, { withMoon: true, withPass: true, ruler: 'pluto' });
    assert.ok(a.length >= 3);
    for (const t of a) {
      const p = bodyPosition(AT, t.transiting);
      assert.ok(Math.abs(Math.abs(separation(p.longitude, lonOf(t.natal)) - ANGLE[t.type]!) - t.orb) < 1e-9, t.id);
      assert.ok(t.orb <= TRANSIT_ORB, t.id);
      assert.equal(t.retrograde, p.speed < 0, `${t.id} retro = hız < 0`);
      const g = t.gecis!;
      assert.ok(g.kesinler.length >= 1, `${t.id}: en az bir tam an`);
      for (const k of g.kesinler) {
        const sep = separation(bodyPosition(new Date(k.at), t.transiting).longitude, lonOf(t.natal));
        assert.ok(Math.abs(sep - ANGLE[t.type]!) < ARCMIN, `${t.id} ${k.at}: ${Math.abs(sep - ANGLE[t.type]!) * 60}′`);
      }
      for (const edge of [g.giris, g.cikis]) {
        if (!edge) continue;
        const sep = separation(bodyPosition(new Date(edge), t.transiting).longitude, lonOf(t.natal));
        assert.ok(Math.abs(Math.abs(sep - ANGLE[t.type]!) - TRANSIT_ORB) < ARCMIN, `${t.id} sınır ${edge}`);
      }
      if (g.giris && g.cikis) assert.ok(g.giris < AT.toISOString() && AT.toISOString() < g.cikis, `${t.id}: an geçiş içinde`);
    }
  });

  it('geri hareketle tekrarlayan tam anlar tek geçişte: Satürn → natal Uranüs kavuşumu üç kez (ortası geri)', () => {
    const a = activeTransits(natal, AT, { withMoon: false, withPass: true, ruler: 'pluto' });
    const su = a.find((t) => t.id === 'saturn-uranus-conjunction')!;
    assert.ok(su, 'Satürn–Uranüs kavuşumu aktif');
    assert.deepEqual(su.gecis!.kesinler.map((k) => [k.at.slice(0, 10), k.retrograde]), [['2026-04-26', false], ['2026-11-11', true], ['2027-01-08', false]]);
    assert.ok(su.onem.gerekce.some((g) => /3 kez/.test(g)));
  });

  it('Açı Takvimi ile aynı tam anlar (aynı açı tanımı, ≤ 2 dk)', () => {
    const hits = transitTimeline(natal, new Date('2026-04-01T00:00:00Z'), new Date('2027-03-31T00:00:00Z'));
    const p = transitPass('saturn' as Body, lonOf('uranus'), 0, AT);
    for (const k of p.kesinler) {
      const h = hits.find((x) => x.transiting === 'saturn' && x.natal === 'uranus' && x.type === 'conjunction' && Math.abs(Date.parse(x.exactAt) - Date.parse(k.at)) < 120_000);
      assert.ok(h, `takvimde ${k.at}`);
    }
  });

  it('tarih değişince natal veri sabit, transit veri güncel; Ay transitleri isteğe bağlı ve natal Ay hedefinden ayrı', () => {
    const t1 = transitPlanets(natal, AT, false);
    const t2 = transitPlanets(natal, new Date(AT.getTime() + 30 * 86_400_000), false);
    assert.notDeepEqual(t1.map((p) => p.longitude), t2.map((p) => p.longitude));
    // natal ev başlangıçları ve natal gezegenler hesaplanan nesnede değişmez (motor natal'ı salt okur)
    const before = JSON.stringify(natal);
    activeTransits(natal, new Date('2030-01-01T00:00:00Z'), { withMoon: true, withPass: true, ruler: null });
    assert.equal(JSON.stringify(natal), before);
    assert.ok(!transitPlanets(natal, AT, false).some((p) => p.key === 'moon'));
    assert.ok(transitPlanets(natal, AT, true).some((p) => p.key === 'moon'));
    const noMoon = activeTransits(natal, AT, { withMoon: false, withPass: false, ruler: null });
    assert.ok(!noMoon.some((t) => t.transiting === 'moon'));
    // natal Ay'a gelen transitler (hedef = moon) transit Ay ayarından bağımsızdır
    for (const day of [0, 3, 7, 11, 19]) {
      const at = new Date(AT.getTime() + day * 86_400_000);
      const off = activeTransits(natal, at, { withMoon: false, withPass: false, ruler: null }).filter((t) => t.natal === 'moon');
      const on = activeTransits(natal, at, { withMoon: true, withPass: false, ruler: null }).filter((t) => t.natal === 'moon' && t.transiting !== 'moon');
      assert.deepEqual(on.map((t) => t.id), off.map((t) => t.id));
    }
  });

  it('transit gezegenin natal evi seçili ev sistemiyle; yaşam alanları yalnızca gerçek bağlantılı evler', () => {
    for (const hs of ['placidus', 'wholeSign'] as const) {
      const r = computeNatal(SIRAC, { houseSystem: hs });
      assert.ok(r.ok);
      const cusps = r.chart.houses!.cusps.map((c) => c.longitude);
      for (const p of transitPlanets(r.chart, AT, true)) {
        const i = p.natalEv! - 1;
        const start = cusps[i]!, end = cusps[(i + 1) % 12]!;
        const span = (end - start + 360) % 360, off = (p.longitude - start + 360) % 360;
        assert.ok(off < span, `${hs} ${p.key} ${p.natalEv}. ev`);
      }
      const a = activeTransits(r.chart, AT, { withMoon: false, withPass: false, ruler: null });
      const areas = lifeAreas(a);
      const linked = new Set(a.flatMap((t) => [t.transitEv, t.hedefEv]).filter(Boolean));
      assert.deepEqual(areas.map((x) => x.ev).sort((p, q) => p - q), [...linked].sort((p, q) => (p as number) - (q as number)));
    }
    // Saat bilinmiyorsa ev yok → yaşam alanı üretilmez
    const r = computeNatal({ ...SIRAC, birthTime: null });
    assert.ok(r.ok);
    assert.deepEqual(lifeAreas(activeTransits(r.chart, AT, { withMoon: false, withPass: false, ruler: null })), []);
  });

  it('önem: puana göre sıralı; düzey ve gerekçe var', () => {
    const a = activeTransits(natal, AT, { withMoon: true, withPass: true, ruler: 'pluto' });
    for (let i = 1; i < a.length; i++) assert.ok(a[i - 1]!.onem.puan >= a[i]!.onem.puan);
    for (const t of a) assert.ok(['yuksek', 'orta', 'dusuk'].includes(t.onem.duzey));
  });
});

describe('Transit analizi uç noktası', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const NOW = new Date('2026-11-23T02:00:00Z');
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
    const created = await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: { subject: 'other', declarationVersion: 'taslak-3', label: 'Siraç', birthDate: '01.01.2014', birthTime: '03:40', birthTimeAccuracy: 'exact', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' } });
    await approveRelatedProfiles(db);
    return { h, url: `/v1/profiles/${created.json().id}/transits/analiz` };
  };

  it('ücretsiz: şu an, kısa yorum ve yaşam alanları; başka tarih 403; geçiş ve bütüncül yorum yok', async () => {
    const { h, url } = await setup('ta-free@x.co', false);
    const r = await app.inject({ method: 'GET', url, headers: h });
    assert.equal(r.statusCode, 200, r.body);
    const j = r.json();
    assert.equal(j.at, NOW.toISOString());
    assert.ok(j.acilar.length > 0);
    assert.ok(j.acilar.every((a: { gecis?: unknown }) => a.gecis === undefined));
    assert.equal(j.butuncul, undefined);
    assert.deepEqual(j.yaklasan, []);
    assert.ok(j.kisaYorum.bolumler.length > 0);
    assert.deepEqual(j.kilitli, ['baskaTarih', 'gecis', 'butuncul', 'takvim']);
    const other = await app.inject({ method: 'GET', url: `${url}?at=2027-01-01T00:00:00.000Z`, headers: h });
    assert.equal(other.statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  });

  it('Premium: başka tarih, geçişler, yaklaşan tam anlar, bütüncül yorum; Ay seçeneği; natal sabit', async () => {
    const { h, url } = await setup('ta-prem@x.co', true);
    const j = (await app.inject({ method: 'GET', url: `${url}?at=2026-11-23T02:00:00.000Z&ay=1`, headers: h })).json();
    assert.equal(j.ayDahil, true);
    assert.ok(j.gezegenler.some((p: { key: string }) => p.key === 'moon'));
    assert.ok(j.acilar.every((a: { gecis?: { kesinler: unknown[] } }) => a.gecis && a.gecis.kesinler.length >= 1));
    assert.ok(j.yaklasan.length >= 1 && j.yaklasan.every((y: { at: string }) => y.at >= j.at));
    assert.ok(j.butuncul.some((s: { tur: string }) => s.tur === 'genel'));
    assert.deepEqual(j.onemliler, j.acilar.slice(0, 3).map((a: { id: string }) => a.id));
    for (const a of j.acilar) assert.ok(a.yorum.metin.length > 20 && a.yorum.anlam.aci.length > 20, a.id);
    const later = (await app.inject({ method: 'GET', url: `${url}?at=2027-03-01T12:00:00.000Z`, headers: h })).json();
    assert.deepEqual(later.natal, j.natal);
    assert.notDeepEqual(later.gezegenler.map((p: { longitude: number }) => p.longitude), j.gezegenler.filter((p: { key: string }) => p.key !== 'moon').map((p: { longitude: number }) => p.longitude));
    assert.equal((await app.inject({ method: 'GET', url: `${url}?ay=2`, headers: h })).statusCode, 400);
  });

  it('K44 yaşadığı şehir: girilmemişse transit evleri yok (doğum yeri kullanılmaz); PUT doğrulama, sahiplik, DELETE', async () => {
    const { h, url } = await setup('ta-res@x.co', true);
    const base = url.replace('/transits/analiz', '');
    const j0 = (await app.inject({ method: 'GET', url, headers: h })).json();
    assert.equal(j0.transitHarita.yer, null);
    assert.equal(j0.transitHarita.cusps, null);
    assert.equal(j0.transitHarita.ascendant, null);
    assert.equal(j0.transitHarita.ekNoktalar.length, 3); // ek noktalar konumdan bağımsız
    const put = (body: unknown, headers = h) => app.inject({ method: 'PUT', url: `${base}/yasadigi-sehir`, headers, payload: body as object });
    assert.equal((await put({ placeName: 'Ankara', latitude: 95, longitude: 32.85, timeZone: 'Europe/Istanbul' })).statusCode, 422);
    assert.equal((await put({ placeName: 'Ankara', latitude: 39.92, longitude: 32.85, timeZone: 'Mars/Olympus' })).statusCode, 422);
    assert.equal((await put({ placeName: 'Ankara', latitude: 39.92, longitude: 32.85 })).statusCode, 422);
    assert.equal((await put({ placeName: 'An\u0000kara', latitude: 39.92, longitude: 32.85, timeZone: 'Europe/Istanbul' })).statusCode, 422);
    assert.equal((await put({ placeName: '   ', latitude: 39.92, longitude: 32.85, timeZone: 'Europe/Istanbul' })).statusCode, 422);
    const other = await setup('ta-res2@x.co', false);
    assert.equal((await put({ placeName: 'Ankara', latitude: 39.92, longitude: 32.85, timeZone: 'Europe/Istanbul' }, other.h)).statusCode, 404);
    const ok = await put({ placeName: 'Ankara', latitude: 39.92, longitude: 32.85, timeZone: 'Europe/Istanbul' });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.deepEqual(ok.json().residence, { placeName: 'Ankara', latitude: 39.92, longitude: 32.85, timeZone: 'Europe/Istanbul' });
    const j1 = (await app.inject({ method: 'GET', url, headers: h })).json();
    assert.equal(j1.transitHarita.yer, 'yasadigi-sehir');
    assert.equal(j1.transitHarita.yerAdi, 'Ankara');
    // Saatler yaşadığı şehrin saat diliminde (şehir yokken doğum yerinin)
    assert.equal(j0.saatDilimi, 'Europe/Istanbul');
    assert.equal(j1.transitHarita.cusps.length, 12);
    const list = (await app.inject({ method: 'GET', url: '/v1/profiles', headers: h })).json();
    assert.equal(list.profiles[0].residence.placeName, 'Ankara');
    await put({ placeName: 'Berlin', latitude: 52.52, longitude: 13.405, timeZone: 'Europe/Berlin' });
    assert.equal((await app.inject({ method: 'GET', url, headers: h })).json().saatDilimi, 'Europe/Berlin');
    const del = await app.inject({ method: 'DELETE', url: `${base}/yasadigi-sehir`, headers: h });
    assert.equal(del.json().residence, null);
    assert.equal((await app.inject({ method: 'GET', url, headers: h })).json().transitHarita.cusps, null);
  });

  it('transit haritası: ASC/MC bağımsız formülle (Meeus GMST + eğiklik), 12 ev başlangıcı, ek noktalar; yaşadığı şehirde (Ankara)', async () => {
    const { h, url } = await setup('ta-sky@x.co', true);
    const LAT = 39.92077, LON = 32.85411;
    await app.inject({ method: 'PUT', url: url.replace('/transits/analiz', '/yasadigi-sehir'), headers: h, payload: { placeName: 'Ankara', latitude: LAT, longitude: LON, timeZone: 'Europe/Istanbul' } });
    for (const iso of ['2026-11-23T02:00:00.000Z', '2027-03-01T12:00:00.000Z', '2026-06-21T18:30:00.000Z']) {
      const j = (await app.inject({ method: 'GET', url: `${url}?at=${iso}`, headers: h })).json();
      const th = j.transitHarita;
      assert.equal(th.yer, 'yasadigi-sehir');
      assert.equal(th.cusps.length, 12);
      // Bağımsız hesap (Meeus, Astronomical Algorithms 12.4 ve 22.2): RAMC = GMST + doğu boylamı
      const jd = Date.parse(iso) / 86_400_000 + 2440587.5;
      const T = (jd - 2451545) / 36525;
      const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - (T * T * T) / 38710000;
      const ramc = (((gmst + LON) % 360) + 360) % 360;
      const eps = (23.439291 - 0.0130042 * T) * Math.PI / 180;
      const r = ramc * Math.PI / 180, lat = LAT * Math.PI / 180;
      const norm = (x: number) => ((x % 360) + 360) % 360;
      const mc = norm(Math.atan2(Math.sin(r), Math.cos(r) * Math.cos(eps)) * 180 / Math.PI);
      const asc = norm(Math.atan2(Math.cos(r), -(Math.sin(r) * Math.cos(eps) + Math.tan(lat) * Math.sin(eps))) * 180 / Math.PI);
      assert.ok(separation(th.midheaven.longitude, mc) < 0.02, `${iso} MC ${th.midheaven.longitude} ~ ${mc}`);
      assert.ok(separation(th.ascendant.longitude, asc) < 0.02, `${iso} ASC ${th.ascendant.longitude} ~ ${asc}`);
      // Placidus (varsayılan): 1. ve 10. ev başlangıcı ASC ve MC
      assert.ok(separation(th.cusps[0], th.ascendant.longitude) < 1e-6 && separation(th.cusps[9], th.midheaven.longitude) < 1e-6);
      assert.deepEqual(th.ekNoktalar.map((p: { key: string }) => p.key).sort(), ['chiron', 'lilith', 'northNode']);
      for (const p of th.ekNoktalar) assert.ok(p.natalEv >= 1 && p.natalEv <= 12, p.key);
    }
  });
});

describe('Transit analizi — bağımsız kontrol düzeltmeleri (H1, H2, not 1)', () => {
  before(() => initEphemeris());
  it('H1: MC hedefinin evi seçili ev sistemine göre (Tam Burç: Siraç MC Başak → 11. ev; Placidus: 10. ev)', () => {
    for (const [hs, ev] of [['wholeSign', 11], ['placidus', 10]] as const) {
      const r = computeNatal(SIRAC, { houseSystem: hs });
      assert.ok(r.ok);
      const all = [new Date('2026-11-23T02:00:00Z'), new Date('2026-08-01T00:00:00Z'), new Date('2027-02-01T00:00:00Z')]
        .flatMap((at) => activeTransits(r.chart, at, { withMoon: true, withPass: false, ruler: null }));
      const mc = all.filter((t) => t.natal === 'midheaven');
      assert.ok(mc.length > 0, `${hs}: MC hedefli transit bulundu`);
      for (const t of mc) assert.equal(t.hedefEv, ev, `${hs} ${t.id}`);
    }
  });

  it('H2: tam açıya 1 saatten az kala da "yaklaşan" (Güneş → natal Ay kavuşumu: −20 dk, −5 dk yaklaşan; +5 dk ayrılan)', () => {
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const hit = transitTimeline(r.chart, new Date('2026-12-01T00:00:00Z'), new Date('2027-01-31T00:00:00Z')).find((h) => h.transiting === 'sun' && h.natal === 'moon' && h.type === 'conjunction')!;
    assert.ok(hit, 'Güneş–Ay kavuşumu takvimde');
    const at = (min: number) => activeTransits(r.chart, new Date(Date.parse(hit.exactAt) + min * 60_000), { withMoon: false, withPass: false, ruler: null }).find((t) => t.id === 'sun-moon-conjunction')!;
    assert.equal(at(-60).applying, true);
    assert.equal(at(-20).applying, true);
    assert.equal(at(-5).applying, true);
    assert.equal(at(5).applying, false);
    // Geri hareketli gezegende de doğru: Satürn → Uranüs, 11.11.2026 geri tam açıdan önce yaklaşan, sonra ayrılan
    const su = (iso: string) => activeTransits(r.chart, new Date(iso), { withMoon: false, withPass: false, ruler: null }).find((t) => t.id === 'saturn-uranus-conjunction')!;
    assert.equal(su('2026-11-05T00:00:00Z').applying, true);
    assert.equal(su('2026-11-18T00:00:00Z').applying, false);
  });

  it('not 1: orb içi süre ayrı; geri harekette ara çıkış ve yeniden giriş dönemleri (Satürn → Uranüs: iki dönem, ≈108 gün)', () => {
    const r = computeNatal(SIRAC);
    assert.ok(r.ok);
    const p = transitPass('saturn' as Body, r.chart.bodies.find((b) => b.key === 'uranus')!.longitude, 0, AT);
    assert.equal(p.donemler.length, 2);
    assert.deepEqual(p.donemler.map((d) => [d.giris.slice(0, 10), d.cikis.slice(0, 10)]), [['2026-04-18', '2026-05-05'], ['2026-10-26', '2027-01-24']]);
    assert.ok(p.orbIciGun! > 100 && p.orbIciGun! < 115, `${p.orbIciGun}`);
    assert.ok(p.sureGun! > 270);
  });
});

describe('passPosition: evre anı içeren orb içi döneme göre (burç denetimi 2, 06.12.2026)', () => {
  // Jüpiter benzeri geçiş: ilk dönemde kesinleşme yok, orb Ocak–Haziran arasında dışarıda, kesinleşme ikinci dönemde
  const pass: TransitPass = {
    giris: '2026-11-03T19:00:00.000Z', cikis: '2027-07-24T12:00:00.000Z', sureGun: 263, orbIciGun: 105,
    kesinler: [{ at: '2027-07-11T00:00:00.000Z', retrograde: false }],
    donemler: [{ giris: '2026-11-03T19:00:00.000Z', cikis: '2027-01-21T06:00:00.000Z' }, { giris: '2027-06-28T08:00:00.000Z', cikis: '2027-07-24T12:00:00.000Z' }],
  };
  it('sonraki dönemdeki kesinleşme bu dönemde "ileride" sayılmaz; sonraki dönem ayrıca verilir', () => {
    const p = passPosition(pass, Date.parse('2026-12-06T09:00:00Z'));
    assert.equal(p.donem?.giris, pass.donemler[0]!.giris);
    assert.deepEqual([p.gecmis.length, p.ileride.length, p.onceki.length, p.sonraki.length], [0, 0, 0, 1]);
    assert.equal(p.sonrakiDonem?.giris, pass.donemler[1]!.giris);
  });
  it('kesinleşmenin kendi döneminde "ileride"; dönem bilgisi yoksa bütün kesinleşmeler sayılır', () => {
    const p = passPosition(pass, Date.parse('2027-07-01T09:00:00Z'));
    assert.deepEqual([p.gecmis.length, p.ileride.length, p.sonraki.length], [0, 1, 0]);
    const q = passPosition({ ...pass, donemler: [] }, Date.parse('2026-12-06T09:00:00Z'));
    assert.equal(q.donem, null);
    assert.equal(q.ileride.length, 1);
  });
});
