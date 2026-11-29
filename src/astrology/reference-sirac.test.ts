import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { fixedStarPosition, initEphemeris } from '../ephemeris/swiss.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { asteroids, elementsAndModalities, fixedStars, formations, nodesAndLilith, planetStrengths } from './natal-details.ts';

/**
 * TALİMAT 2/8 · Referans doğum haritası denetimi (23.11.2026).
 * Profil: 01.01.2014 03:40, İstanbul (GeoNames 41.01384 K, 28.94966 D), Europe/Istanbul; Placidus, tropikal, gerçek düğüm.
 *
 * BÖLÜM A — BAĞIMSIZ REFERANS (motorun kendi çıktısı DEĞİL):
 * - Gezegenler, Chiron, asteroitler: NASA JPL Horizons, yermerkezli, ObsEcLon/ObsEcLat (gerçek tarih ekliptiği, görünür) ve
 *   görünür deklinasyon (RA/DEC). Gizlilik için geniş tablo istendi (2013-12-31 00:00 – 2014-01-02 00:00 UT, 10 dk); 01:40 UT satırı.
 * - Evler ve eksenler: Meeus (Astronomical Algorithms, böl. 12 GMST, böl. 22 kısa nütasyon serisi) ile RAMC; Placidus yarı yay
 *   yinelemesi bu test dosyasından bağımsız bir betikle hesaplandı. ΔT = 67,3 s.
 * - Gerçek düğüm: JPL Horizons Ay oskülasyon elemanları (J2000 ekliptiği) → tarih ekliptiğine Meeus 21.5 dönüşümü + nütasyon.
 * - Ortalama düğüm: Meeus 47.7 + nütasyon. Lilith: ELP 2000-82B ortalama perije + 180°, ekliptiğe izdüşüm (i = 5,1454°) + nütasyon
 *   (Swiss Ephemeris'in ortalama apoje tanımı; izdüşümsüz değer ~2,7′ farklıdır).
 * - Fomalhaut: Hipparcos J2000 (α 22h57m39,0465s, δ −29°37′20,05″, özhareket) + Meeus 21.2 presesyon + nütasyon; aberasyon YOK → 30″ tolerans.
 * - Asalet, element ve formasyon beklenenleri: projenin yazılı kurallarından (dignities.ts, K41-2/K41-6) elle türetildi.
 *
 * Kaynak betik ve ham JPL tabloları: docs/denetim/asama-2-kaynak/ (denetim.ts, raw/*.txt).
 *
 * BÖLÜM B — KAYIT (regresyon): motorun bugünkü görüntülenen çıktıları. Doğruluk kanıtı değildir; değişiklik olursa bilinçli
 * olarak güncellenmelidir.
 */

const BIRTH = { birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 } as const;
const ARCSEC = 1 / 3600;
const diff = (a: number, b: number) => { const d = (((a - b) % 360) + 360) % 360; return d > 180 ? d - 360 : d; };

/** JPL Horizons, 2014-01-01 01:40 UT: [ekliptik boylam, görünür deklinasyon, hız işareti (±1)]. */
const JPL: Record<string, readonly [number, number, 1 | -1]> = {
  sun: [280.5503186, -23.015862664, 1],
  moon: [274.856801, -19.003489455, 1],
  mercury: [282.1949115, -24.729679892, 1],
  venus: [296.8701438, -18.203276517, -1],
  mars: [191.6748694, -2.615289469, 1],
  jupiter: [106.1079695, 22.586546133, -1],
  saturn: [230.364065, -15.742885885, 1],
  uranus: [8.6776505, 2.810154278, 1],
  neptune: [333.2284247, -10.946404626, 1],
  pluto: [281.2590709, -20.22502952, 1],
  chiron: [339.9751857, -3.256680569, 1],
};
const JPL_ASTEROIDS: Record<string, number> = { ceres: 202.0304251, pallas: 163.6048222, juno: 329.8981777, vesta: 198.2350823 };
/** Bağımsız Meeus + Placidus ev başlangıçları (1–12). */
const CUSPS = [230.6887, 260.8631, 296.1152, 332.6259, 4.4424, 29.9161, 50.6887, 80.8631, 116.1152, 152.6259, 184.4424, 209.9161];

describe('TALİMAT 2/8 · referans harita (01.01.2014 03:40 İstanbul)', () => {
  let c: NatalChart;
  before(() => {
    initEphemeris();
    const r = computeNatal(BIRTH);
    assert.ok(r.ok);
    c = r.chart;
  });

  describe('A · bağımsız referans', () => {
    it('saat dilimi: 2014 Ocak Türkiye UTC+2 (EET; kalıcı UTC+3 Eylül 2016 sonrası) → 01:40 UT', () => {
      assert.equal(c.utc, '2014-01-01T01:40:00.000Z');
      assert.equal(c.time.offsetSeconds, 7200);
      assert.equal(c.time.status, 'exact');
    });

    it('gezegenler + Chiron: boylam ≤ 1″, deklinasyon ≤ 1″, retro durumu JPL hız işaretiyle aynı (tolerans: SE ile JPL DE arası fark ~0,1″ ölçüldü)', () => {
      for (const [k, [lon, dec, dir]] of Object.entries(JPL)) {
        const b = c.bodies.find((x) => x.key === k)!;
        assert.ok(Math.abs(diff(b.longitude, lon)) <= ARCSEC, `${k} boylam ${diff(b.longitude, lon) * 3600}″`);
        assert.ok(Math.abs(b.declination - dec) <= ARCSEC, `${k} deklinasyon`);
        assert.equal(b.retrograde, dir < 0, `${k} retro`);
      }
    });

    it('asteroitler: boylam ≤ 2″ (Pallas 0,6″ ölçüldü)', () => {
      const list = asteroids(c, new Date(c.utc));
      for (const [k, lon] of Object.entries(JPL_ASTEROIDS)) {
        const a = list.find((x) => x.key === k);
        assert.ok(a, `${k} listede yok`);
        assert.ok(Math.abs(diff(a.boylam, lon)) <= 2 * ARCSEC, k);
      }
    });

    it('Placidus ev başlangıçları ve ASC/DSC/MC/IC: ≤ 5″ (kısa nütasyon serisi ve ΔT belirsizliği; ölçülen en büyük fark 1,6″)', () => {
      assert.equal(c.houses!.cusps.length, 12);
      assert.equal(c.houses!.used, 'placidus');
      c.houses!.cusps.forEach((cu, i) => assert.ok(Math.abs(diff(cu.longitude, CUSPS[i]!)) <= 5 * ARCSEC, `ev ${i + 1}`));
      assert.ok(Math.abs(diff(c.angles!.ascendant.longitude, CUSPS[0]!)) <= 5 * ARCSEC);
      assert.ok(Math.abs(diff(c.angles!.midheaven.longitude, CUSPS[9]!)) <= 5 * ARCSEC);
      // DSC = ASC + 180 = 7. ev; IC = MC + 180 = 4. ev (Placidus'ta)
      assert.ok(Math.abs(diff(c.angles!.ascendant.longitude + 180, CUSPS[6]!)) <= 5 * ARCSEC);
      assert.ok(Math.abs(diff(c.angles!.midheaven.longitude + 180, CUSPS[3]!)) <= 5 * ARCSEC);
      // Gezegenlerin evleri bağımsız ev başlangıçlarıyla da aynı
      const houseOf = (lon: number) => { for (let i = 0; i < 12; i++) { const s = CUSPS[i]!, e = CUSPS[(i + 1) % 12]!; if (((lon - s + 360) % 360) < ((e - s + 360) % 360)) return i + 1; } return 12; };
      for (const [k, [lon]] of Object.entries(JPL)) assert.equal(c.bodies.find((x) => x.key === k)!.house, houseOf(lon), k);
    });

    it('açı örnekleri JPL konumlarından: orb ve uygulayan/ayrılan (gezegenlerde göreli hız; ASC sabit nokta — K41)', () => {
      const find = (a: string, b: string) => c.aspects.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))!;
      const cases: Array<[string, string, string, number, boolean]> = [
        ['saturn', 'ascendant', 'conjunction', 0.325, true], // Satürn (direkt) ASC'ye yaklaşıyor
        ['mars', 'pluto', 'square', 0.416, false],
        ['mercury', 'mars', 'square', 0.520, false],
        ['sun', 'pluto', 'conjunction', 0.709, true],
        ['sun', 'mars', 'square', 1.125, true],
      ];
      for (const [a, b, type, orb, applying] of cases) {
        const x = find(a, b);
        assert.equal(x.type, type, `${a}-${b}`);
        assert.ok(Math.abs(x.orb - orb) < 0.002, `${a}-${b} orb ${x.orb}`);
        assert.equal(x.applying, applying, `${a}-${b} uygulayan`);
      }
      // Güneş/Ay içeren çiftlerde K16 +2°: Güneş–Plüton izni 10°, Güneş–Mars karesi 9°
      assert.equal(find('sun', 'pluto').maxOrb, 10);
      assert.equal(find('sun', 'mars').maxOrb, 9);
    });

    it('düğümler ve Lilith: gerçek düğüm (JPL oskülasyon) ≤ 5″, ortalama düğüm (Meeus) ≤ 5″, Lilith (ortalama apoje, ekliptiğe izdüşüm) ≤ 5″; Güney tam karşıt', () => {
      const n = nodesAndLilith(c, new Date(c.utc));
      assert.ok(Math.abs(diff(n.gercek.kuzey.boylam, 215.5381)) <= 5 * ARCSEC);
      assert.ok(Math.abs(diff(n.ortalama.kuzey.boylam, 214.2647)) <= 5 * ARCSEC);
      assert.ok(Math.abs(diff(n.lilith.boylam, 112.9814)) <= 5 * ARCSEC);
      assert.ok(Math.abs(diff(n.gercek.guney.boylam, n.gercek.kuzey.boylam + 180)) < 1e-9);
      assert.ok(Math.abs(diff(n.ortalama.guney.boylam, n.ortalama.kuzey.boylam + 180)) < 1e-9);
      assert.equal(c.bodies.find((b) => b.key === 'northNode')!.longitude, n.gercek.kuzey.boylam); // harita ayarı: gerçek
    });

    it('Fomalhaut: boylam/enlem ≤ 30″ (bağımsız hesapta aberasyon yok); Neptün ile boylam farkı ~0,83°, gök küresi uzaklığı ~20,5°', () => {
      const f = fixedStarPosition(new Date(c.utc), 'Fomalhaut');
      assert.ok(Math.abs(diff(f.longitude, 334.0604)) <= 30 * ARCSEC);
      assert.ok(Math.abs(f.latitude - -21.1374) <= 30 * ARCSEC);
      const nep = JPL.neptune![0];
      assert.ok(Math.abs(Math.abs(diff(f.longitude, nep)) - 0.832) < 0.01);
      // Motorun kaydı: boylam yöntemiyle kavuşum, gerçek gök küresi uzaklığı ~20,48° (bağımsız hesap 20,482°), enlemle uyumsuz
      const k = fixedStars(c, new Date(c.utc)).find((s) => s.ad === 'Fomalhaut')!.kavusumlar.find((x) => x.nokta === 'neptune')!;
      assert.equal(k.yontem, 'boylam');
      assert.ok(k.orb <= 1);
      assert.ok(Math.abs(k.aciMesafe - 20.482) < 0.02, `${k.aciMesafe}`);
      assert.equal(k.enlemleUyumlu, false);
    });

    it('Lilly asaleti (gece haritası; Mısır termleri, Kaldeli dekanlar, Lilly üçlüleri — K41-2): kurallardan elle türetilen puanlar', () => {
      const g = Object.fromEntries(planetStrengths(c).map((x) => [x.gezegen, x]));
      const expected: Record<string, [number, string[]]> = {
        sun: [-5, ['peregrine']], // Oğlak 10°33′: term Jüpiter, dekan Mars, toprak gece üçlüsü Ay
        moon: [-2, ['uclu', 'zarar']], // Oğlak: toprak gece üçlüsü Ay +3, Yengeç karşısı −5
        mercury: [-5, ['peregrine']], // Oğlak 12°12′: term Jüpiter, dekan Mars
        venus: [-5, ['peregrine']], // Oğlak 26°52′: term Mars, dekan Güneş; Venüs toprak GÜNDÜZ üçlüsü (gece değil)
        mars: [-10, ['zarar', 'peregrine']], // Terazi 11°40′: Koç karşısı −5; term Merkür, dekan Satürn, hava gece üçlüsü Merkür
        jupiter: [4, ['yucelim']], // Yengeç 16°06′: yücelim; term Merkür, dekan Merkür, su üçlüsü Mars
        saturn: [-5, ['peregrine']], // Akrep 20°22′: term Jüpiter, dekan Venüs
      };
      for (const [k, [score, kinds]] of Object.entries(expected)) {
        assert.equal(g[k]!.ozPuan, score, k);
        assert.deepEqual(g[k]!.lilly!.bilesenler.map((x) => x.tur), kinds, k);
      }
      for (const k of ['uranus', 'neptune', 'pluto']) assert.equal(g[k]!.puanlanir, false, k);
      assert.equal(g.sun!.mezhep, 'night');
    });

    it('element/nitelik: ağırlıklar elle toplandı (15 puan: Güneş, Ay, ASC 3; Merkür, Venüs, Mars, Jüpiter, Satürn, MC 1; dış gezegenler 0)', () => {
      // Elle: Güneş, Ay, Merkür, Venüs Oğlak (toprak, öncü) 3+3+1+1; Mars Terazi (hava, öncü) 1; Jüpiter Yengeç (su, öncü) 1;
      // Satürn Akrep (su, sabit) 1; ASC Akrep (su, sabit) 3; MC Başak 2°38′ (toprak, değişken; MC yukarıda bağımsız olarak ≤ 5″) 1.
      const e = elementsAndModalities(c);
      assert.equal(e.toplamPuan, 15);
      assert.deepEqual(Object.fromEntries(Object.entries(e.elementler).map(([k, v]) => [k, v.puan])), { ates: 0, toprak: 9, hava: 1, su: 5 });
      assert.deepEqual(Object.fromEntries(Object.entries(e.nitelikler).map(([k, v]) => [k, v.puan])), { oncu: 10, sabit: 4, degisken: 1 });
      assert.equal(c.angles!.midheaven.sign, 'virgo');
    });

    it('formasyonlar: iki ayrı T-kare (eksenler Merkür–Jüpiter ve Mars–Uranüs); Jüpiter–Uranüs 97,43° (orb 7,43° > 7°) kare olmadığı için büyük haç yok', () => {
      const ts = formations(c).filter((f) => f.tur === 't-kare');
      assert.equal(ts.length, 2);
      const axes = ts.map((t) => [...t.eksenler![0]!].sort().join('-')).sort();
      assert.deepEqual(axes, ['jupiter-mercury', 'mars-uranus']);
      assert.ok(!formations(c).some((f) => f.tur === 'buyuk-hac'));
      assert.ok(!c.aspects.some((x) => [x.a, x.b].sort().join() === 'jupiter,uranus' && x.type === 'square'));
    });
  });

  describe('B · KAYIT (regresyon; bugünkü çıktı — doğruluk kanıtı değil)', () => {
    it('kayıt: konum, ev, hareket ve formasyon özetleri', () => {
      // Ekrandaki biçim (mobile/src/astro/labels.ts formatDegree): dakika yuvarlanır.
      const fmt = (x: number) => { let d = Math.floor(x); let m = Math.round((x - d) * 60); if (m === 60) { d += 1; m = 0; } return `${d}°${String(m).padStart(2, '0')}′`; };
      const pos = (k: string) => { const b = c.bodies.find((x) => x.key === k)!; return `${b.sign} ${fmt(b.degreeInSign)} ev${b.house} ${b.motion}`; };
      assert.deepEqual(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'chiron'].map(pos), [
        'capricorn 10°33′ ev2 direkt', 'capricorn 4°51′ ev2 direkt', 'capricorn 12°12′ ev2 direkt', 'capricorn 26°52′ ev3 retro',
        'libra 11°40′ ev11 direkt', 'cancer 16°06′ ev8 retro', 'scorpio 20°22′ ev12 direkt', 'aries 8°41′ ev5 direkt',
        'pisces 3°14′ ev4 direkt', 'capricorn 11°16′ ev2 direkt', 'pisces 9°59′ ev4 direkt',
      ]);
      const f = formations(c);
      assert.deepEqual(f.map((x) => x.tur), ['stelyum-burc', 'stelyum-ev', 't-kare', 't-kare']);
      assert.deepEqual(f.filter((x) => x.tur === 't-kare').map((x) => [x.odak, x.kombinasyon]), [['mars', 3], ['sun', 4]]);
      assert.deepEqual(Object.values(elementsAndModalities(c).elementler).map((v) => v.yuzde), [0, 60, 7, 33]);
    });
  });
});
