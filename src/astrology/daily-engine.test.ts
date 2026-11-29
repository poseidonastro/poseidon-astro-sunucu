import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris } from '../ephemeris/swiss.ts';
import { MAJOR_ASPECTS } from './aspects.ts';
import { dailyPacket, skyPacket } from './daily-engine.ts';
import { computeNatal } from './natal.ts';
import { backgroundOrb, DAILY_ORB_POLICY } from './orb-policy.ts';

/**
 * Günlük Astroloji gösterge paketi (günlük astroloji geliştirme talimatı §4–§8, §16, §17, §27). Test profilleri
 * sentetiktir (kişisel veri yok); referans tarih 24.11.2026 yalnız test verisi olarak kullanılır, kodda sabit değildir (§26).
 */
describe('Günlük Astroloji · gösterge paketi', () => {
  before(() => initEphemeris());
  const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
  const chart = (birthDate: string, birthTime: string | null, place = IST) => {
    const r = computeNatal({ birthDate, birthTime, ...place });
    assert.ok(r.ok);
    return r.chart;
  };
  const local = (isoUtc: string, tz = 'Europe/Istanbul') => Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainTime().toString().slice(0, 5);
  const sep = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

  it('24.11.2026 gökyüzü: Ay 14:09 Boğa → İkizler, Dolunay 17:53 (İkizler 2°20′), Güneş–Neptün üçgeni 03:07, Boşlukta Ay 13:09–14:09', () => {
    const s = skyPacket('2026-11-24', 'Europe/Istanbul');
    assert.deepEqual(s.ayBurcAraliklari.map((x) => x.sign), ['taurus', 'gemini']);
    assert.equal(local(s.ayBurcAraliklari[0]!.to), '14:09');
    const full = s.events.find((e) => e.kind === 'moonPhase' && e.phase === 'full')!;
    assert.equal(local(full.at), '17:53');
    const trine = s.events.find((e) => e.kind === 'aspect' && e.a === 'sun' && e.b === 'neptune' && e.type === 'trine')!;
    assert.equal(local(trine.at), '03:07');
    assert.equal(s.bosAy.length, 1);
    assert.equal(local(s.bosAy[0]!.start), '13:09');
    assert.equal(local(s.bosAy[0]!.end), '14:09');
    assert.deepEqual(s.bosAy[0]!.lastAspect, { body: 'mars', angle: 90 });
    // Aydınlanma: Swiss Ephemeris pheno; %100'e yuvarlansa da kesin Dolunay anından ayrı
    assert.ok(s.aydinlanma.evreAni! > 0.99 && s.aydinlanma.evreAni! < 1);
    assert.equal(s.tutulmalar.length, 0);
  });

  it('denetim G1 (§5, §22): aynı olay her yerde aynı saniyede; Boşlukta Ay başlangıcı son Ay açısıyla ±1 sn içinde', () => {
    const TYPE: Record<number, string> = { 0: 'conjunction', 60: 'sextile', 90: 'square', 120: 'trine', 180: 'opposition' };
    for (const date of ['2026-11-24', '2026-11-25', '2026-12-02', '2027-01-10', '2027-03-05']) {
      const s = skyPacket(date, 'Europe/Istanbul');
      for (const v of s.bosAy) {
        if (!v.lastAspect || v.lastAspect.body === 'sun') continue; // Ay–Güneş açıları ana evre olarak listelenir
        const startMs = Date.parse(v.start);
        if (startMs < Date.parse(s.dayStartUtc)) continue; // önceki günde başlayan dönem
        const a = s.ayAcilari.find((x) => x.body === v.lastAspect!.body && x.type === TYPE[v.lastAspect!.angle]);
        assert.ok(a, `${date}: son açı listede`);
        assert.ok(Math.abs(Date.parse(a.at) - startMs) <= 1000, `${date}: ${a.at} ↔ ${v.start}`);
      }
      // Ay burç geçişi: aralık sınırı, olay ve Boşlukta Ay bitişi aynı an
      for (const e of s.events.filter((x) => x.kind === 'ingress' && x.body === 'moon')) {
        assert.ok(s.ayBurcAraliklari.some((x) => x.from === e.at), date);
        const v = s.bosAy.find((x) => Math.abs(Date.parse(x.end) - Date.parse(e.at)) < 60_000);
        if (v) assert.ok(Math.abs(Date.parse(v.end) - Date.parse(e.at)) <= 1000, `${date}: ${v.end} ↔ ${e.at}`);
      }
    }
  });

  it('tutulmalar: 17.02.2026 halkalı Güneş tutulması, 03.03.2026 tam Ay tutulması; kişisel lunasyon türü tutulma', () => {
    const a = skyPacket('2026-02-17', 'Europe/Istanbul');
    assert.deepEqual(a.tutulmalar.map((x) => [x.kind, x.type]), [['solar', 'annular']]);
    const b = skyPacket('2026-03-03', 'Europe/Istanbul');
    assert.deepEqual(b.tutulmalar.map((x) => [x.kind, x.type]), [['lunar', 'total']]);
    const p = dailyPacket(chart('1985-07-08', '09:20'), '2026-03-03', 'Europe/Istanbul', 'modern', b);
    assert.equal(p.lunasyonlar[0]!.tur, 'ay-tutulmasi');
    assert.ok(p.lunasyonlar[0]!.kisisel!.aks, 'ev aksı hesaplandı');
  });

  it('yaz saati: Berlin 29.03.2026 23 saat, 25.10.2026 25 saat; zaman dilimleri günü boşluksuz kaplar', () => {
    const berlin = { latitude: 52.52, longitude: 13.405, timeZone: 'Europe/Berlin' };
    for (const [date, hours] of [['2026-03-29', 23], ['2026-10-25', 25]] as const) {
      const p = dailyPacket(chart('1979-11-02', '06:45', berlin), date, 'Europe/Berlin');
      assert.equal((Date.parse(p.gun.end) - Date.parse(p.gun.start)) / 3_600_000, hours, date);
      assert.equal(p.zamanAkisi[0]!.from, p.gun.start);
      assert.equal(p.zamanAkisi.at(-1)!.to, p.gun.end);
      for (let i = 1; i < p.zamanAkisi.length; i++) assert.equal(p.zamanAkisi[i]!.from, p.zamanAkisi[i - 1]!.to);
    }
  });

  it('transitler: orb politikası, kesinleşme anında fark < 1″, durum gerçek açı farkının değişimine göre (bağımsız örnekleme)', () => {
    const natal = chart('1990-05-17', '14:35');
    for (const date of ['2026-11-24', '2027-01-03', '2026-06-15']) {
      const p = dailyPacket(natal, date, 'Europe/Istanbul');
      assert.ok(p.transitler.length > 0, date);
      for (const t of p.transitler) {
        assert.ok(t.orbEnKucuk <= backgroundOrb(t.transiting) + 1e-9, t.id);
        // Hassas: 1° içinde ve en az 30 dakika ya da gün içinde kesinleşen (denetim G4)
        assert.equal(t.kapsam, t.orbEnKucuk <= DAILY_ORB_POLICY.hassas && (t.hassasDakika >= 30 || t.kesinlesmeler.length > 0) ? 'hassas' : 'arka-plan', t.id);
        const target = t.natal === 'descendant' ? natal.angles!.ascendant.longitude + 180 : t.natal === 'imumCoeli' ? natal.angles!.midheaven.longitude + 180
          : t.natal === 'ascendant' ? natal.angles!.ascendant.longitude : t.natal === 'midheaven' ? natal.angles!.midheaven.longitude : natal.bodies.find((b) => b.key === t.natal)!.longitude;
        const angle = MAJOR_ASPECTS[t.type as keyof typeof MAJOR_ASPECTS].angle;
        const orbAt = (ms: number) => Math.abs(sep(bodyPosition(new Date(ms), t.transiting).longitude, target) - angle);
        for (const k of t.kesinlesmeler) {
          const ms = Date.parse(k);
          assert.ok(ms >= Date.parse(p.gun.start) && ms < Date.parse(p.gun.end), `${t.id} gün içinde`);
          assert.ok(orbAt(ms) < 1 / 3600, `${t.id} kesinleşme anında orb ${orbAt(ms)}`);
        }
        if (!t.kesinlesmeler.length) {
          const noon = Date.parse(p.gun.ogle);
          const trend = orbAt(noon + 3_600_000) - orbAt(noon);
          assert.equal(t.durum, trend < 0 ? 'yaklasan' : 'uzaklasan', t.id);
        }
      }
    }
  });

  it('retro tekrarları: uzun vadeli geçişte bütün kesinleşmeler ve aşama; 0°/360° sınırında kavuşum', () => {
    const natal = chart('1990-05-17', '14:35');
    const p = dailyPacket(natal, '2026-11-24', 'Europe/Istanbul');
    const j = p.transitler.find((t) => t.id === 'jupiter-square-sun')!;
    assert.equal(j.gecis!.kesinler.length, 3);
    assert.equal(j.gecis!.asama, 'kesinlesmeler-arasi');
    assert.equal(j.kategori, 'A');
    // Doğum Güneş'i ~359,9° (20 Mart sabahı); 2026 güneş dönüşünde transit Güneş 0°'ı geçerken kavuşum kesinleşir
    const eq = chart('2000-03-20', '04:30');
    const sun = eq.bodies.find((b) => b.key === 'sun')!.longitude;
    assert.ok(sun > 359 || sun < 1, `natal Güneş ${sun}`);
    const days = ['2026-03-19', '2026-03-20', '2026-03-21'].map((d) => dailyPacket(eq, d, 'Europe/Istanbul').transitler.find((t) => t.id === 'sun-conjunction-sun'));
    assert.equal(days.filter((t) => t?.kesinlesmeler.length).length, 1, 'kavuşum bir kez kesinleşir');
  });

  it('doğum saati bilinmiyor: ev, Yükselen, Tepe Noktası, ev yöneticisi ve ev geçişi yok; lunasyonda ev aksı yok', () => {
    const p = dailyPacket(chart('1990-05-17', null), '2026-11-24', 'Europe/Istanbul');
    assert.equal(p.saatBiliniyor, false);
    assert.ok(p.transitler.every((t) => !['ascendant', 'midheaven', 'descendant', 'imumCoeli'].includes(t.natal) && t.transitEv === null && t.hedefEv === null && !t.transitYonettigi.length));
    assert.deepEqual(p.evGecisleri, []);
    assert.deepEqual(p.ay.evAraliklari, []);
    assert.equal(p.lunasyonlar[0]!.kisisel!.aks, null);
    // Denetim G2: doğum Ay'ı ±6,5° belirsiz — kesinleşme saati yok, öncelik D
    for (const t of p.transitler.filter((x) => x.natal === 'moon')) { assert.equal(t.yaklasik, true); assert.deepEqual(t.kesinlesmeler, []); assert.equal(t.kategori, 'D'); }
  });

  it('kategoriler: A en çok 3; uzun vadeli (Jüpiter–Plüton) A değilse B; Ay yalnız kişisel noktaya kesinleşirse A', () => {
    for (const date of ['2026-11-24', '2026-12-09', '2027-02-14']) {
      const p = dailyPacket(chart('1990-05-17', '14:35'), date, 'Europe/Istanbul');
      assert.ok(p.transitler.filter((t) => t.kategori === 'A').length <= 3);
      for (const t of p.transitler) {
        if (t.kategori !== 'A' && t.vade === 'uzun') assert.equal(t.kategori, 'B', t.id);
        if (t.kategori === 'A' && t.transiting === 'moon') assert.ok(t.kesinlesmeler.length > 0, t.id);
      }
    }
  });
});
