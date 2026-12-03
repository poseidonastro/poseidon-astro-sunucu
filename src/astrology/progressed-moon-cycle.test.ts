import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { localStamp, moonAspects, moonCycle, moonEvents, phaseAngle, phaseBoundaries, progressedLights } from './progressed-moon-cycle.ts';
import { PHASES, phaseOf, progressedMoon, progressedState, type ProgressionOptions } from './progression-engine.ts';

/**
 * İlerletilmiş Ay Döngüleri hesap katmanı (talimat 03.12.2026 §2, §6, §7, §8, §11, §18). Mevcut motor değişmedi; burada yeni katmanın
 * motorla tutarlılığı, sınır değerleri ve tarih/saat dilimi gösterimi sınanır. Örnek profiller kurmacadır (gerçek kişi verisi yok).
 */
const PROFILES: ReadonlyArray<{ ad: string; birthDate: string; birthTime: string; latitude: number; longitude: number; timeZone: string }> = [
  { ad: 'İstanbul 1990', birthDate: '1990-05-17', birthTime: '14:35', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' },
  { ad: 'Ankara 1979', birthDate: '1979-03-08', birthTime: '23:50', latitude: 39.92077, longitude: 32.85411, timeZone: 'Europe/Istanbul' },
  { ad: 'İzmir 2001', birthDate: '2001-11-02', birthTime: '00:15', latitude: 38.42373, longitude: 27.14283, timeZone: 'Europe/Istanbul' },
  { ad: 'Berlin 1965', birthDate: '1965-08-21', birthTime: '07:05', latitude: 52.52, longitude: 13.405, timeZone: 'Europe/Berlin' },
  { ad: 'New York 1984', birthDate: '1984-01-30', birthTime: '18:40', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' },
  { ad: 'Sidney 1995', birthDate: '1995-12-24', birthTime: '04:20', latitude: -33.8688, longitude: 151.2093, timeZone: 'Australia/Sydney' },
];
const chart = (p: (typeof PROFILES)[number]): NatalChart => {
  const r = computeNatal(p) as unknown as { chart?: NatalChart } & NatalChart;
  return r.chart ?? r;
};
const optsOf = (p: (typeof PROFILES)[number]): ProgressionOptions => ({ birthLatitude: p.latitude, houseSystem: 'placidus', solarArc: 'gercek', axisMethod: 'gunes-ra-arki' });
const DATES = ['2026-12-03', '2010-06-15', '2045-02-01'];
const at = (d: string) => new Date(`${d}T12:00:00Z`);

describe('İlerletilmiş Ay döngüsü: faz sınıflandırması', () => {
  it('sekiz faz ve tam sınır değerleri (alt sınır dahil), 359° → 0° geçişi', () => {
    const expected = ['yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'dolunay', 'kuculen-siskin', 'son-dordun', 'balzamik'];
    for (let i = 0; i < 8; i++) {
      assert.equal(phaseOf(i * 45), expected[i], `${i * 45}° → ${expected[i]}`);
      assert.equal(phaseOf(i * 45 + 44.999), expected[i]);
      assert.equal(phaseOf(i * 45 - 0.001 + (i === 0 ? 360 : 0)), expected[(i + 7) % 8]);
    }
    assert.equal(phaseOf(359.999), 'balzamik');
    assert.equal(phaseOf(360), 'yeni-ay');
    assert.equal(phaseOf(-0.5), 'balzamik');
  });
  it('faz açısı = (Ay − Güneş + 360) mod 360, yönlü', () => {
    assert.equal(phaseAngle(5, 355), 10);
    assert.equal(phaseAngle(355, 5), 350);
    assert.equal(phaseAngle(100, 100), 0);
    assert.equal(phaseAngle(10, 190), 180);
  });
});

describe('İlerletilmiş Ay döngüsü: gerçek tarihler', () => {
  before(() => initEphemeris());

  for (const p of PROFILES) {
    it(`${p.ad}: mevcut faz motorla aynı; sekiz faz kesintisiz; sınırlar gerçek açıda; süreler sabit değil`, () => {
      const natal = chart(p);
      for (const d of DATES) {
        const t = at(d);
        if (t.getTime() < Date.parse(natal.utc)) continue;
        const c = moonCycle(natal, t);
        const m = progressedMoon(natal, t, optsOf(p));
        // Mevcut motorla aynı İP Ay, aynı faz açısı ve faz (hesaplar korunmuş)
        assert.ok(Math.abs(c.ilerletilmis.ay.boylam - m.boylam) < 1e-9, 'İP Ay boylamı motorla aynı');
        assert.ok(Math.abs(c.ilerletilmis.fazAcisi - m.uzanim) < 1e-9, 'faz açısı motorla aynı');
        assert.equal(c.ilerletilmis.faz, m.faz);
        assert.equal(c.mevcut.faz, m.faz);
        // Sekiz faz sırayla ve kesintisiz; mevcut faz seçili tarihi kapsar
        assert.deepEqual(c.dongu.map((x) => x.faz), [...PHASES]);
        for (let i = 1; i < 8; i++) assert.equal(c.dongu[i]!.bas, c.dongu[i - 1]!.bitis);
        assert.equal(c.dongu.filter((x) => x.durum === 'mevcut').length, 1);
        assert.ok(Date.parse(c.mevcut.bas) <= t.getTime() && t.getTime() < Date.parse(c.mevcut.bitis));
        assert.equal(c.sonrakiDonguBaslangic, c.dongu[7]!.bitis);
        // Her sınırda faz açısı hedef değerde (≤ 0,001°): sabit süre değil, gerçek konum
        for (let i = 0; i < 8; i++) {
          const l = progressedLights(natal, Date.parse(c.dongu[i]!.bas));
          const el = phaseAngle(l.moon, l.sun);
          assert.ok(Math.min(Math.abs(el - i * 45), 360 - Math.abs(el - i * 45)) < 1e-3, `sınır ${i * 45}°: ${el}`);
        }
        const days = c.dongu.map((x) => (Date.parse(x.bitis) - Date.parse(x.bas)) / 86_400_000);
        assert.ok(Math.max(...days) - Math.min(...days) > 30, 'faz süreleri gerçek hareketle değişir');
        // Zamansal ilerleme gerçek başlangıç/bitişten; açısal ilerleme ayrı
        const expectT = ((t.getTime() - Date.parse(c.mevcut.bas)) / (Date.parse(c.mevcut.bitis) - Date.parse(c.mevcut.bas))) * 100;
        assert.ok(Math.abs(c.mevcut.zamansalIlerleme - expectT) < 1e-9);
        assert.ok(Math.abs(c.acisalIlerleme - ((c.ilerletilmis.fazAcisi % 45) / 45) * 100) < 1e-9);
        assert.ok(Math.abs(c.mevcut.gecenGun + c.mevcut.kalanGun - c.mevcut.toplamGun) < 1e-6);
        // Motorun "sonraki temel faz"ı bir ana fazsa (0/90/180/270) döngüdeki başlangıçla aynı an (±2 dk)
        if (m.sonrakiAnaFaz) {
          const span = c.dongu.find((x) => x.faz === m.sonrakiAnaFaz!.faz && Date.parse(x.bas) > t.getTime());
          const other = Date.parse(c.sonrakiDonguBaslangic);
          const target = span ? Date.parse(span.bas) : m.sonrakiAnaFaz.faz === 'yeni-ay' ? other : null;
          if (target !== null) assert.ok(Math.abs(target - Date.parse(m.sonrakiAnaFaz.tarih)) < 120_000, 'sonraki ana faz motorla aynı');
        }
        // Natal faz doğum anındaki Güneş ve Ay'dan bağımsız hesap
        const nSun = natal.bodies.find((b) => b.key === 'sun')!.longitude, nMoon = natal.bodies.find((b) => b.key === 'moon')!.longitude;
        assert.equal(c.natal.faz, phaseOf(phaseAngle(nMoon, nSun)));
      }
    });
  }

  it('faz sınırı taraması: aralıktaki her 45° katı bir kez, kronolojik', () => {
    const natal = chart(PROFILES[0]!);
    const b = phaseBoundaries(natal, Date.parse('2000-01-01T00:00:00Z'), Date.parse('2060-01-01T00:00:00Z'));
    for (let i = 1; i < b.length; i++) {
      assert.ok(b[i]!.t > b[i - 1]!.t);
      assert.equal(b[i]!.aci, (b[i - 1]!.aci + 45) % 360, 'fazlar atlanmadan sırayla');
    }
    assert.ok(b.length >= 14 && b.length <= 18, `60 yılda ~16 faz: ${b.length}`);
  });

  it('Ay olayları kronolojik; burç geçişi motorun sonraki burç geçişiyle aynı; faz olayları sekiz fazı kapsar', () => {
    const p = PROFILES[1]!, natal = chart(p), t = at('2026-12-03');
    const ev = moonEvents(natal, t, new Date(t.getTime() + 10 * 365.2422 * 86_400_000), optsOf(p));
    for (let i = 1; i < ev.length; i++) assert.ok(ev[i]!.tarih >= ev[i - 1]!.tarih);
    const m = progressedMoon(natal, t, optsOf(p));
    const firstSign = ev.find((e) => e.tur === 'burc');
    assert.ok(firstSign && m.sonrakiBurcGecisi);
    assert.ok(Math.abs(Date.parse(firstSign.tarih) - Date.parse(m.sonrakiBurcGecisi.tarih)) < 120_000);
    assert.equal(firstSign.burc, m.sonrakiBurcGecisi.burc);
    const phases = new Set(ev.filter((e) => e.tur === 'faz').map((e) => e.faz));
    assert.ok(phases.size >= 2);
    assert.ok(ev.some((e) => e.tur === 'natal-ev') && ev.some((e) => e.tur === 'ip-ev'));
  });

  it("Ay'ın açıları: orb ≤ 1°, gerçek uzaklık konumlardan, yaklaşan/ayrılan gerçek hareketle tutarlı, majör önce", () => {
    let checked = 0;
    for (const p of PROFILES) {
      const natal = chart(p);
      for (const d of ['2026-12-03', '2031-04-10', '2038-09-01']) {
        const t = at(d), opts = optsOf(p);
        const st = progressedState(natal, t, opts);
        const asp = moonAspects(natal, t, opts, st);
        let seenMinor = false;
        for (const a of asp) {
          assert.ok(a.orb <= 1 + 1e-9);
          assert.ok(Math.abs(Math.abs(a.uzaklik - a.angle) - a.orb) < 1e-6, 'orb = |uzaklık − açı|');
          assert.notEqual(a.type, 'quintile');
          if (a.grubu === 'minör') seenMinor = true; else assert.equal(seenMinor, false, 'majörler önce');
          if (a.hedefHarita === 'natal' && a.applying !== null) {
            // 1 gün sonra (İP Ay ~0,04°) orb küçülüyorsa yaklaşan; tam açıya çok yakınsa (orb < 0,05°) işaret testi anlamsız
            if (a.orb < 0.05) continue;
            const later = progressedLights(natal, t.getTime() + 86_400_000).moon;
            const tl = natal.bodies.find((b) => b.key === a.hedef)?.longitude ?? (a.hedef === 'ascendant' ? natal.angles!.ascendant.longitude : natal.angles!.midheaven.longitude);
            const orbLater = Math.abs(separation(later, tl) - a.angle);
            assert.equal(orbLater < a.orb, a.applying, `${p.ad} ${d} ${a.hedef} ${a.type}`);
            checked++;
          }
        }
      }
    }
    assert.ok(checked > 0, 'en az bir natal açı denetlendi');
  });
});

describe('Gösterim saati (yalnız sunum katmanı)', () => {
  it('gece yarısına yakın olay: UTC tarihi ile Türkiye tarihi farklı', () => {
    const s = localStamp('2029-11-28T23:24:38Z', 'Europe/Istanbul');
    assert.deepEqual([s.tarih, s.saat, s.ofset, s.etiket], ['2029-11-29', '02:24', 'UTC+3', 'Türkiye saati (UTC+3)']);
  });
  it('tarihsel yaz saati: o anın gerçek ofseti (IANA)', () => {
    assert.equal(localStamp('2010-07-01T12:00:00Z', 'Europe/Istanbul').ofset, 'UTC+3');
    assert.equal(localStamp('2010-01-15T12:00:00Z', 'Europe/Istanbul').ofset, 'UTC+2');
    assert.equal(localStamp('2026-07-01T12:00:00Z', 'Europe/Berlin').saat, '14:00');
    assert.equal(localStamp('2026-01-15T12:00:00Z', 'Europe/Berlin').saat, '13:00');
    assert.equal(localStamp('2026-01-15T03:00:00Z', 'America/New_York').tarih, '2026-01-14');
  });
});
