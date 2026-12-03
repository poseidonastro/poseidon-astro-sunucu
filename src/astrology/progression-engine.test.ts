import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris, ut1OffsetMs } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import {
  ageYears, NAIBOD_RATE, phaseOf, progressedAxes, progressedMoon, progressedState, progressionAspects, progressionTimeline,
  solarArcState, solarArcValue, toProgressed, toReal,
} from './progression-engine.ts';
import { TROPICAL_YEAR_DAYS } from './returns.ts';

/**
 * İlerletilmiş Haritalar hesap motoru testleri (Aşama 2). Kişisel veri yok: Siraç ve diğerleri uydurma örnek doğumlardır.
 * Bağımsız referanslar JPL Horizons (NASA) yermerkezli görünür ekliptik boylamlarıdır:
 * - docs/denetim/asama-2-kaynak/raw/{sun,moon}.txt (Talimat 2/8, 10 dk adım), satırlar aşağıda sabit olarak;
 * - Merkür 2014-02-04…10 saatlik tablo (24.11.2026 sorgusu): boylam tepe noktası 22:00 UT satırında; üç noktalı ikinci
 *   dereceden tepe 2014-02-06 21:43 UT (±5 dk).
 */
const JPL = {
  sun0140: 280.5503186, moon0140: 274.856801, // 2014-01-01 01:40 UT (Siraç doğumu)
  sun1340: 281.0601616, moon1340: 282.5091284, // 2014-01-01 13:40 UT
  mercuryStation: Date.UTC(2014, 1, 6, 21, 43),
};
const ARC = 1 / 3600;
const ISTANBUL = { latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' };
const OPTS = { birthLatitude: ISTANBUL.latitude } as const;
const dd = (a: number, b: number) => separation(a, b);

function chart(birthDate: string, birthTime: string | null, extra: Partial<{ latitude: number; longitude: number; timeZone: string }> = {}): NatalChart {
  const r = computeNatal({ birthDate, birthTime, ...ISTANBUL, ...extra });
  assert.ok(r.ok);
  return r.chart;
}

describe('İlerletilmiş Haritalar motoru', () => {
  before(() => initEphemeris());
  const sirac = () => chart('2014-01-01', '03:40');

  it('A · doğum anında ilerletilmiş noktalar natal konumlarla aynı; solar ark 0; İP eksenleri natal eksenler', () => {
    const n = sirac();
    const s = progressedState(n, new Date(n.utc), OPTS);
    for (const key of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'chiron']) {
      const a = s.noktalar.find((p) => p.key === key)!.longitude, b = n.bodies.find((x) => x.key === key)!.longitude;
      assert.ok(dd(a, b) < 0.01 * ARC, key);
    }
    assert.ok(solarArcValue(n, Date.parse(n.utc), 'gercek') < 1e-9);
    assert.ok(Math.abs(s.yas) < 1e-12);
    for (const m of ['gunes-ra-arki', 'naibod-ra'] as const) {
      const ax = progressedAxes(n, Date.parse(n.utc), { ...OPTS, axisMethod: m })!;
      assert.ok(dd(ax.midheaven, n.angles!.midheaven.longitude) < 1 * ARC, `${m} MC`);
      assert.ok(dd(ax.ascendant, n.angles!.ascendant.longitude) < 1 * ARC, `${m} ASC`);
    }
  });

  it('B · gün = yıl dönüşümü ve JPL: 12 saatlik ilerletme (≈ 182,6 gün) sonra İP Güneş ve Ay', () => {
    const n = sirac();
    const prog = Date.UTC(2014, 0, 1, 13, 40);
    const real = toReal(n, prog);
    // Oran UT1'de: (gerçek − doğum) = (ilerletilmiş − doğum) × 365,242189, iki fark da UT1 ölçeğinde
    // (UTC farkı aradaki artık saniyeler ve UT1−UTC değişimi kadar ayrışır)
    const ut1 = (ms: number) => ms + ut1OffsetMs(ms);
    const b = ut1(Date.parse(n.utc));
    assert.ok(Math.abs(ut1(real) - (b + (ut1(prog) - b) * TROPICAL_YEAR_DAYS)) < 2);
    assert.ok(Math.abs(real - (Date.parse(n.utc) + 0.5 * TROPICAL_YEAR_DAYS * 86_400_000)) < 2_000); // ≈ yarım yıl
    assert.ok(Math.abs(toProgressed(n, real) - prog) < 1);
    assert.ok(Math.abs(ageYears(n, real) - 0.5) < 1e-7); // gösterim yaşı UTC ms ile; UT1 eşlemesinden en çok birkaç sn ayrışır
    const s = progressedState(n, new Date(real), OPTS);
    assert.ok(dd(s.noktalar.find((p) => p.key === 'sun')!.longitude, JPL.sun1340) < 0.2 * ARC, 'İP Güneş');
    assert.ok(dd(s.noktalar.find((p) => p.key === 'moon')!.longitude, JPL.moon1340) < 0.2 * ARC, 'İP Ay');
    // Ay fazı: İP Ay − İP Güneş (JPL'den 1,449°): Yeni Ay fazı
    const m = progressedMoon(n, new Date(real), OPTS);
    assert.ok(Math.abs(m.uzanim - (JPL.moon1340 - JPL.sun1340)) < 1 * ARC);
    assert.equal(m.faz, 'yeni-ay');
  });

  it('artık saniye: doğum ile ilerletilmiş an arasına giren artık saniye olay saatini kaydırmaz (UT1 aritmetiği)', () => {
    // Kurgusal doğum: 1998-12-31 artık saniyesinden 21 gün önce; 2023 başında ilerletilmiş an 1999'a düşer
    const n = { utc: '1998-12-10T12:00:00.000Z' } as NatalChart;
    const b = Date.parse(n.utc), real = Date.UTC(2023, 0, 1);
    const prog = toProgressed(n, real);
    const naive = b + (real - b) / TROPICAL_YEAR_DAYS; // eski Unix ms aritmetiği
    assert.ok(new Date(prog).getUTCFullYear() === 1999);
    // UTC'de ilerletilmiş an ~1 sn erken (artık saniye) olmalı; eski hesap bunu kaçırıyordu
    assert.ok(Math.abs(prog - naive + 1000) < 60, `fark ${prog - naive} ms`);
    // Eski hesap gerçek ölçekte ~6 dakikalık kaymaya karşılık gelir
    assert.ok(Math.abs((toReal(n, naive) - real) / 1000 - 365) < 25);
    // Gidiş-dönüş
    assert.ok(Math.abs(toReal(n, prog) - real) < 400);
  });

  it('C · solar ark: gerçek (JPL İP Güneş − natal Güneş) ve Naibod (0,98564733°/yıl) ayrı; yönlendirilmiş noktalar natal + ark', () => {
    const n = sirac();
    const real = toReal(n, Date.UTC(2014, 0, 1, 13, 40));
    const g = solarArcState(n, new Date(real), 'gercek');
    assert.ok(Math.abs(g.ark - (JPL.sun1340 - JPL.sun0140)) < 0.3 * ARC, `gerçek ark ${g.ark}`);
    const nb = solarArcState(n, new Date(real), 'naibod');
    assert.ok(Math.abs(nb.ark - NAIBOD_RATE * 0.5) < 1e-9); // gerçek tarih milisaniyeye yuvarlanır
    assert.notEqual(g.aciklama, nb.aciklama);
    for (const p of g.noktalar) assert.ok(dd(p.longitude, p.natalBoylam + g.ark) < 1e-9, p.key);
    // 30 yaşında iki yöntem farklı sonuç verir (Güneş'in hızı yıl içinde değişir); ikisi de ~30°
    const r30 = Date.parse(n.utc) + 30 * TROPICAL_YEAR_DAYS * 86_400_000;
    const a = solarArcValue(n, r30, 'gercek'), b = solarArcValue(n, r30, 'naibod');
    assert.ok(Math.abs(a - b) > 0.01 && Math.abs(a - 30) < 2 && Math.abs(b - 29.57) < 0.01, `${a} ${b}`);
  });

  it('kritik kural · solar ark eksenleri ile İP eksenleri ayrı veri ve ayrı yöntem adıyla', () => {
    const n = sirac();
    const r = new Date(Date.parse(n.utc) + 30 * TROPICAL_YEAR_DAYS * 86_400_000);
    const ip = progressedState(n, r, OPTS).eksenler!;
    const sa = solarArcState(n, r, 'gercek');
    const saMc = sa.noktalar.find((p) => p.key === 'midheaven')!.longitude;
    assert.match(ip.aciklama, /sağ açıklık/);
    assert.ok(dd(ip.midheaven, saMc) > 1 * ARC, 'İP MC (RA arkı) boylamda solar ark MC ile aynı değildir');
    // Naibod RA ile Güneş RA arkı da farklı yöntemdir
    const nr = progressedAxes(n, toProgressed(n, r.getTime()), { ...OPTS, axisMethod: 'naibod-ra' })!;
    assert.ok(dd(nr.midheaven, ip.midheaven) > 1 * ARC);
  });

  it('D · İP Merkür istasyonu: zaman çizelgesindeki tarih JPL durağanlık anının gerçek tarihe dönüşümüyle (±3 gün)', () => {
    const n = chart('2014-01-20', '12:00', { timeZone: 'UTC' });
    const expected = toReal(n, JPL.mercuryStation);
    const from = new Date(expected - 400 * 86_400_000), to = new Date(expected + 400 * 86_400_000);
    const st = progressionTimeline(n, from, to, OPTS).filter((e) => e.tur === 'istasyon' && e.nokta === 'mercury');
    assert.equal(st.length, 1, JSON.stringify(st));
    assert.equal(st[0]!.yon, 'geri');
    assert.ok(Math.abs(Date.parse(st[0]!.tarih) - expected) < 3 * 86_400_000, `${st[0]!.tarih} ~ ${new Date(expected).toISOString()}`);
    // O anda İP Merkür hızı ~0 ve "istasyonda" işaretli
    const s = progressedState(n, new Date(st[0]!.tarih), OPTS);
    assert.ok(s.noktalar.find((p) => p.key === 'mercury')!.istasyonda);
  });

  it('E/F · açılar: orb ≤ 1°, gruplar ayrı; her kesinleşme anında açı tam (≤ 1″); yaklaşma kesinleşmeyle tutarlı', () => {
    const n = sirac();
    const at = new Date(Date.parse(n.utc) + 12.3 * TROPICAL_YEAR_DAYS * 86_400_000);
    const list = progressionAspects(n, at, { ...OPTS, solarArc: 'gercek' }, 5);
    assert.ok(list.length > 0);
    for (const g of ['ip-natal', 'sa-natal'] as const) assert.ok(list.some((x) => x.grup === g), g);
    const lonOf = (grup: string, side: 'a' | 'b', key: string, t: number) => {
      if (side === 'b' && grup !== 'ip-ip') {
        return key === 'ascendant' ? n.angles!.ascendant.longitude : key === 'midheaven' ? n.angles!.midheaven.longitude : n.bodies.find((x) => x.key === key)!.longitude;
      }
      if (grup === 'sa-natal') {
        const base = key === 'ascendant' ? n.angles!.ascendant.longitude : key === 'midheaven' ? n.angles!.midheaven.longitude : n.bodies.find((x) => x.key === key)!.longitude;
        return base + solarArcValue(n, t, 'gercek');
      }
      if (key === 'ascendant' || key === 'midheaven') return progressedAxes(n, toProgressed(n, t), OPTS)![key];
      return bodyPosition(new Date(toProgressed(n, t)), key === 'northNode' ? 'trueNode' : (key as 'sun')).longitude;
    };
    for (const x of list) {
      assert.ok(x.orb <= 1 + 1e-9, `${x.a}-${x.b}`);
      for (const iso of x.kesinlesme) {
        const t = Date.parse(iso);
        const err = Math.abs(separation(lonOf(x.grup, 'a', x.a, t), lonOf(x.grup, 'b', x.b, t)) - x.angle);
        assert.ok(err < 1 * ARC, `${x.grup} ${x.a}-${x.b} ${x.type} ${iso}: ${err * 3600}″`);
      }
      // Tek kesinleşmeli açıda yaklaşan ise tam an ileride, ayrılan ise geride
      if (x.applying !== null && x.kesinlesme.length === 1) {
        const future = Date.parse(x.kesinlesme[0]!) > at.getTime();
        assert.equal(x.applying, future, `${x.grup} ${x.a}-${x.b} ${x.type}`);
      }
    }
  });

  it('eksen içeren açılarda da yön var: en yakın kesinleşme ileride → yaklaşan, geride → ayrılan (İP Aşama 4 kontrolü)', () => {
    const n = chart('1990-05-17', '14:35');
    let axisCount = 0;
    for (const age of [20, 30, 36.5]) {
      const at = new Date(Date.parse(n.utc) + age * TROPICAL_YEAR_DAYS * 86_400_000);
      for (const x of progressionAspects(n, at, OPTS)) {
        if (!['ascendant', 'midheaven'].includes(x.a) && !['ascendant', 'midheaven'].includes(x.b)) continue;
        axisCount++;
        if (!x.kesinlesme.length) continue;
        const nearest = x.kesinlesme.map(Date.parse).reduce((p, q) => (Math.abs(q - at.getTime()) < Math.abs(p - at.getTime()) ? q : p));
        if (Math.abs(nearest - at.getTime()) <= 60_000) continue;
        assert.equal(x.applying, nearest > at.getTime(), `${x.grup} ${x.a}-${x.b} ${x.type}`);
      }
    }
    assert.ok(axisCount > 0, 'örnekte eksen açısı olmalı');
  });

  it('tanım gereği açılar sayılmaz: İP Güneş/ASC/MC kendi natal noktasıyla; gerçek arkta SA Güneş (= İP Güneş) (İP Aşama 7 kontrolü)', () => {
    const baby = chart('2026-05-24', '10:00');
    const at = new Date('2026-11-24T12:00:00Z');
    const list = progressionAspects(baby, at, OPTS, 1);
    // Bebeklikte hiçbir İP noktası kendi natal noktasıyla "kavuşum" göstergesi vermez (henüz orb dışına çıkmadı)
    for (const k of ['sun', 'moon', 'mercury', 'venus', 'mars', 'ascendant', 'midheaven']) assert.ok(!list.some((x) => x.grup === 'ip-natal' && x.a === k && x.b === k), k);
    assert.ok(!progressionTimeline(baby, new Date(baby.utc), new Date('2027-06-01T00:00:00Z'), OPTS).some((e) => e.tur === 'aci' && e.grup === 'ip-natal' && e.a === e.b), 'doğumdaki tanım gereği kavuşum olay sayılmaz');
    // İP→İP'de doğum konumundan ayrılmamış yavaş gezegenle açı, İP→Natal'daki açının tekrarı sayılır
    const slow = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
    assert.ok(!list.some((x) => x.grup === 'ip-ip' && (slow.includes(x.a) || slow.includes(x.b))), 'bebekte İP–İP yavaş gezegen açısı tekrar değil');
    // Gerçek dönüş kalır: İP Ay ~27 yılda kendi natal noktasına döner (İP Ay dönüşü)
    const n90 = chart('1990-05-17', '14:35');
    const ret = progressionTimeline(n90, new Date('2010-01-01T00:00:00Z'), new Date('2025-01-01T00:00:00Z'), OPTS).filter((e) => e.tur === 'aci' && e.grup === 'ip-natal' && e.a === 'moon' && e.b === 'moon' && e.aci === 'conjunction');
    assert.equal(ret.length, 1, 'İP Ay dönüşü bir kez');
    assert.ok(!list.some((x) => x.grup === 'sa-natal' && x.a === 'sun'), 'gerçek arkta SA Güneş yok');
    // Naibod'da SA Güneş İP Güneş'ten farklıdır: çiftleri hesaplanır (açı varsa listede olabilir); zaman çizelgesi de aynı kurala uyar
    const tl = progressionTimeline(sirac(), new Date('2030-01-01T00:00:00Z'), new Date('2033-01-01T00:00:00Z'), OPTS);
    assert.ok(!tl.some((e) => e.tur === 'aci' && e.grup === 'sa-natal' && e.a === 'sun'));
    assert.ok(!tl.some((e) => e.tur === 'aci' && e.grup === 'ip-natal' && e.a === e.b && ['sun', 'ascendant', 'midheaven'].includes(e.a!)));
  });

  it('İP ev geçişleri: geçiş anında nokta İP ev çizgisinde (≤ 1″), öncesi ve sonrası farklı İP evi; Ay alanları ve zaman çizelgesi tutarlı', () => {
    const n = chart('1990-05-17', '14:35');
    const at = new Date('2026-11-24T12:00:00Z');
    const m = progressedMoon(n, at, OPTS);
    assert.ok(m.sonrakiIpEvGecisi && m.oncekiIpEvGecisi, 'İP Ay için önceki ve sonraki İP ev geçişi');
    assert.ok(Date.parse(m.oncekiIpEvGecisi) < at.getTime() && Date.parse(m.sonrakiIpEvGecisi.tarih) > at.getTime());
    assert.equal(m.sonrakiIpEvGecisi.ev, (m.ipEv! % 12) + 1, 'sonraki İP evi bir sonraki ev (İP Ay ileri gider)');
    const ipAt = (key: string, t: number) => {
      const ax = progressedAxes(n, toProgressed(n, t), OPTS)!;
      const lon = bodyPosition(new Date(toProgressed(n, t)), key as 'moon').longitude;
      let h = 12;
      for (let i = 0; i < 12; i++) { const a = ax.cusps[i]!, b = ax.cusps[(i + 1) % 12]!; if (((lon - a + 360) % 360) < ((b - a + 360) % 360)) { h = i + 1; break; } }
      return { h, lon, cusps: ax.cusps };
    };
    const tl = progressionTimeline(n, new Date('2020-01-01T00:00:00Z'), new Date('2032-01-01T00:00:00Z'), OPTS);
    const ipEv = tl.filter((e) => e.tur === 'ev-gecisi' && e.sistem === 'ip');
    assert.ok(ipEv.length > 0, 'İP ev geçişi olayları var');
    assert.ok(tl.filter((e) => e.tur === 'ev-gecisi').every((e) => e.sistem === 'natal' || e.sistem === 'ip'), 'her ev geçişinde sistem alanı var');
    for (const e of ipEv) {
      const t = Date.parse(e.tarih);
      const before = ipAt(e.nokta!, t - 120_000), after = ipAt(e.nokta!, t + 120_000), now = ipAt(e.nokta!, t);
      assert.notEqual(before.h, after.h, `${e.nokta} ${e.tarih}`);
      assert.equal(after.h, e.ev, `${e.nokta} ${e.tarih}: yeni ev`);
      const boundary = e.yon === 'ileri' ? now.cusps[e.ev! - 1]! : now.cusps[e.ev! % 12]!;
      assert.ok(separation(now.lon, boundary) < 1 * ARC, `${e.nokta} ${e.tarih}: ev çizgisinden ${separation(now.lon, boundary) * 3600}″`);
    }
    // Ay'ın sonraki İP ev geçişi zaman çizelgesinde de aynı anda
    assert.ok(ipEv.some((e) => e.nokta === 'moon' && Math.abs(Date.parse(e.tarih) - Date.parse(m.sonrakiIpEvGecisi!.tarih)) < 120_000), 'Ay alanı ile çizelge aynı');
    // Saat bilinmiyorsa İP evi ve İP ev geçişi yok
    const nt = chart('1990-05-17', null);
    const mt = progressedMoon(nt, at, OPTS);
    assert.equal(mt.oncekiIpEvGecisi, null); assert.equal(mt.sonrakiIpEvGecisi, null);
    assert.ok(!progressionTimeline(nt, at, new Date('2030-01-01T00:00:00Z'), OPTS).some((e) => e.sistem === 'ip'));
  });

  it('İlerletilmiş Ay: faz sınıfları; burç ve natal ev geçişleri sınırda; sonraki ana faz anında uzanım tam', () => {
    assert.equal(phaseOf(0), 'yeni-ay'); assert.equal(phaseOf(44.99), 'yeni-ay'); assert.equal(phaseOf(45), 'hilal');
    assert.equal(phaseOf(180), 'dolunay'); assert.equal(phaseOf(359.9), 'balzamik');
    const n = sirac();
    const at = new Date(Date.parse(n.utc) + 20 * TROPICAL_YEAR_DAYS * 86_400_000);
    const m = progressedMoon(n, at, OPTS);
    const moonAt = (iso: string) => bodyPosition(new Date(toProgressed(n, Date.parse(iso))), 'moon').longitude;
    assert.ok(m.sonrakiBurcGecisi && m.oncekiBurcGecisi);
    assert.ok(Math.abs(((moonAt(m.sonrakiBurcGecisi.tarih) + 1e-9) % 30) - 0) < 1 * ARC || Math.abs((moonAt(m.sonrakiBurcGecisi.tarih) % 30) - 30) < 1 * ARC);
    assert.ok(Date.parse(m.oncekiBurcGecisi) < at.getTime() && Date.parse(m.sonrakiBurcGecisi.tarih) > at.getTime());
    assert.ok(m.sonrakiNatalEvGecisi && m.natalEv !== null);
    const cusp = n.houses!.cusps[m.sonrakiNatalEvGecisi.ev - 1]!.longitude;
    assert.ok(separation(moonAt(m.sonrakiNatalEvGecisi.tarih), cusp) < 1 * ARC);
    assert.ok(m.sonrakiAnaFaz);
    const t = Date.parse(m.sonrakiAnaFaz.tarih);
    const el = (((bodyPosition(new Date(toProgressed(n, t)), 'moon').longitude - bodyPosition(new Date(toProgressed(n, t)), 'sun').longitude) % 360) + 360) % 360;
    assert.ok(Math.min(el % 90, 90 - (el % 90)) < 1 * ARC, `uzanım ${el}`);
  });

  it('zaman çizelgesi kronolojik ve tekrarlı hesapta aynı; yalnız aralık içindeki olaylar', () => {
    const n = sirac();
    const from = new Date('2031-01-01T00:00:00Z'), to = new Date('2034-01-01T00:00:00Z');
    const a = progressionTimeline(n, from, to, OPTS), b = progressionTimeline(n, from, to, OPTS);
    assert.deepEqual(a, b);
    assert.ok(a.length > 0);
    for (let i = 1; i < a.length; i++) assert.ok(a[i - 1]!.tarih <= a[i]!.tarih);
    for (const e of a) assert.ok(e.tarih >= from.toISOString() && e.tarih <= to.toISOString(), e.tarih);
    assert.ok(a.some((e) => e.tur === 'burc-gecisi' && e.nokta === 'moon'), 'üç yılda İP Ay en az bir burç değiştirir');
  });

  it('kenar durumlar: saat bilinmiyor, konum yok, kutup dairesi, 29 Şubat, doğumdan önce', () => {
    const at = new Date('2040-06-01T00:00:00Z');
    const nt = chart('1990-05-17', null);
    const s1 = progressedState(nt, at, OPTS);
    assert.equal(s1.eksenler, null);
    assert.ok(s1.noktalar.every((p) => p.natalEv === null && p.ipEv === null));
    assert.ok(s1.uyarilar.some((w) => /saati bilinmediği/.test(w)));
    assert.ok(!progressionAspects(nt, at, OPTS, 1).some((x) => x.a === 'ascendant' || x.b === 'ascendant'));
    const n = chart('1990-05-17', '14:35');
    assert.equal(progressedState(n, at, { birthLatitude: null }).eksenler, null);
    const polar = chart('1990-05-17', '14:35', { latitude: 69.65, longitude: 18.96, timeZone: 'Europe/Oslo' });
    const sp = progressedState(polar, at, { birthLatitude: 69.65 });
    assert.ok(sp.eksenler && sp.eksenler.uyari !== null && sp.eksenler.evSistemi === 'porphyry');
    const leap = chart('1996-02-29', '10:00');
    const sl = progressedState(leap, new Date('2027-03-01T00:00:00Z'), OPTS);
    assert.ok(sl.yas > 31 && sl.yas < 31.01);
    assert.throws(() => progressedState(n, new Date('1980-01-01T00:00:00Z'), OPTS), RangeError);
  });
});
