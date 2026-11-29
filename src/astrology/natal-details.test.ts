import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, fixedStarLongitude, houses, initEphemeris, obliquity } from '../ephemeris/swiss.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { asteroids, bigThree, fixedStars, elementsAndModalities, formations, houseRulers, largestRemainder, nodesAndLilith, planetStrengths, WEIGHTS } from './natal-details.ts';
import { EGYPTIAN_TERMS, ELEMENT, faceRuler, lillyDignity, MODALITY, termRuler } from './dignities.ts';
import { zodiacOf } from './zodiac.ts';

const rad = Math.PI / 180;
const norm = (x: number) => ((x % 360) + 360) % 360;
const diff = (a: number, b: number) => { const d = Math.abs(norm(a) - norm(b)); return d > 180 ? 360 - d : d; };

/** Ekliptik üzerindeki, verilen sağ açıklığa (RA) sahip noktanın boylamı. */
const lonFromRA = (ra: number, eps: number) => norm(Math.atan2(Math.sin(ra * rad), Math.cos(ra * rad) * Math.cos(eps * rad)) / rad);
const decOf = (lon: number, eps: number) => Math.asin(Math.sin(eps * rad) * Math.sin(lon * rad)) / rad;

/**
 * Bağımsız ev hesapları (küresel astronomi; Swiss Ephemeris'ten ayrı yazıldı). RAMC ve eğiklik Swiss'ten alınır
 * (MC'den RAMC: tan RAMC = tan MC · cos ε), ev başlangıçları burada hesaplanıp Swiss sonuçlarıyla karşılaştırılır.
 */
function independentCusps(mc: number, lat: number, eps: number) {
  const ramc = norm(Math.atan2(Math.sin(mc * rad) * Math.cos(eps * rad), Math.cos(mc * rad)) / rad);
  const regio = (offset: number, factor: number) => {
    const R = (ramc + offset) * rad;
    const pole = Math.atan(Math.tan(lat * rad) * factor);
    return norm(Math.atan2(Math.sin(R), Math.cos(R) * Math.cos(eps * rad) - Math.tan(pole) * Math.sin(eps * rad)) / rad);
  };
  const placidus = (house: 11 | 12 | 2 | 3) => {
    // 11, 12: RA = RAMC + f·(gündüz yarı yayı); 2, 3: RA = RAMC + 180 − f·(gece yarı yayı)
    const f = { 11: 1 / 3, 12: 2 / 3, 2: 2 / 3, 3: 1 / 3 }[house];
    let lon = norm(mc + (house === 11 ? 30 : house === 12 ? 60 : house === 2 ? 120 : 150));
    for (let i = 0; i < 100; i++) {
      const ad = Math.asin(Math.tan(lat * rad) * Math.tan(decOf(lon, eps) * rad)) / rad;
      const ra = house > 10 ? ramc + f * (90 + ad) : ramc + 180 - f * (90 - ad);
      const next = lonFromRA(norm(ra), eps);
      if (diff(next, lon) < 1e-9) break;
      lon = next;
    }
    return lon;
  };
  return {
    regiomontanus: { 11: regio(30, Math.sin(30 * rad)), 12: regio(60, Math.sin(60 * rad)), 2: regio(120, Math.sin(60 * rad)), 3: regio(150, Math.sin(30 * rad)) },
    placidus: { 11: placidus(11), 12: placidus(12), 2: placidus(2), 3: placidus(3) },
  };
}

describe('Doğum Haritası Merkezi · hesaplar (K33)', () => {
  before(() => initEphemeris());
  const ISTANBUL = { latitude: 41.008238, longitude: 28.978359 };
  const at = new Date('1990-05-17T11:35:00Z');

  it('ev sistemleri bağımsız hesapla doğrulanır: Equal ve Whole Sign tanımdan; Placidus ve Regiomontanus küresel astronomiyle (< 0,01°)', () => {
    for (const [when, lat, lon] of [[at, ISTANBUL.latitude, ISTANBUL.longitude], [new Date('2001-12-03T22:10:00Z'), 51.5, -0.12], [new Date('1975-07-21T04:00:00Z'), -33.87, 151.21]] as const) {
      const eq = houses(when, lat, lon, 'equal');
      eq.cusps.forEach((c, i) => assert.ok(diff(c, eq.ascendant + 30 * i) < 1e-6, `equal ${i + 1}`));
      const ws = houses(when, lat, lon, 'wholeSign');
      ws.cusps.forEach((c, i) => assert.ok(diff(c, Math.floor(ws.ascendant / 30) * 30 + 30 * i) < 1e-6, `whole sign ${i + 1}`));
      const eps = obliquity(when);
      for (const sys of ['placidus', 'regiomontanus'] as const) {
        const h = houses(when, lat, lon, sys);
        const ind = independentCusps(h.midheaven, lat, eps)[sys];
        for (const n of [11, 12, 2, 3] as const) assert.ok(diff(h.cusps[n - 1]!, ind[n]) < 0.01, `${sys} ${n}. ev: swiss ${h.cusps[n - 1]} · bağımsız ${ind[n]}`);
        assert.ok(diff(h.cusps[0]!, h.ascendant) < 1e-6 && diff(h.cusps[9]!, h.midheaven) < 1e-6);
      }
      // Koch da dörtlü sistemdir: 1. ev Yükselen, 10. ev Tepe Noktası
      const k = houses(when, lat, lon, 'koch');
      assert.ok(diff(k.cusps[0]!, k.ascendant) < 1e-6 && diff(k.cusps[9]!, k.midheaven) < 1e-6);
    }
  });

  it('saat dilimi: İstanbul 17.05.1990 14:35 (UTC+3) → 11:35 UTC; harita ayarları (ev sistemi, düğüm) bütün sonuca uygulanır', () => {
    const base = { birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...ISTANBUL };
    const r = computeNatal(base, { houseSystem: 'wholeSign', nodeType: 'mean' });
    assert.ok(r.ok);
    const c = r.chart;
    assert.equal(c.utc, '1990-05-17T11:35:00.000Z');
    assert.equal(c.houses!.used, 'wholeSign');
    assert.equal(c.engine.node, 'mean');
    const nn = c.bodies.find((b) => b.key === 'northNode')!;
    assert.ok(diff(nn.longitude, bodyPosition(at, 'meanNode').longitude) < 1e-9);
    // Gezegen evleri de seçilen sistemle: Whole Sign'da ev = burç farkı + 1
    const ascSign = Math.floor(c.angles!.ascendant.longitude / 30);
    for (const b of c.bodies) assert.equal(b.house, ((Math.floor(b.longitude / 30) - ascSign + 12) % 12) + 1, b.key);
    const t = computeNatal(base);
    assert.ok(t.ok && t.chart.engine.node === 'true');
  });

  it('saat bilinmiyorsa Yükselen, ev yöneticileri ve evler kesin gösterilmez', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: null, timeZone: 'Europe/Istanbul', ...ISTANBUL });
    assert.ok(r.ok);
    assert.equal(houseRulers(r.chart), null);
    assert.equal(bigThree(r.chart).yukselen, null);
    assert.equal(bigThree(r.chart).ay.yaklasik, true);
    const e = elementsAndModalities(r.chart);
    assert.equal(e.yukselenDahil, false);
  });

  it('ev yöneticileri, Büyük Üçlü, ağırlıklı element/nitelik (ağırlıklar tanımlı, toplam doğru)', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...ISTANBUL });
    assert.ok(r.ok);
    const c = r.chart;
    const hr = houseRulers(c)!;
    assert.equal(hr.length, 12);
    for (const h of hr) assert.equal(h.burc, zodiacOf(c.houses!.cusps[h.ev - 1]!.longitude).sign);
    const scorpio = hr.find((h) => h.burc === 'scorpio');
    if (scorpio) assert.deepEqual([scorpio.yonetici.gezegen, scorpio.gelenekselYonetici?.gezegen], ['pluto', 'mars']);
    const b3 = bigThree(c);
    assert.equal(b3.gunes.burc, 'taurus');
    assert.ok(b3.yukselen);
    const e = elementsAndModalities(c);
    // 15 puanlık sistem (kullanıcı kararı 23.11.2026): Güneş, Ay, ASC 3; Merkür, Venüs, Mars, Jüpiter, Satürn, MC 1
    assert.deepEqual({ ...WEIGHTS }, { sun: 3, moon: 3, ascendant: 3, mercury: 1, venus: 1, mars: 1, jupiter: 1, saturn: 1, midheaven: 1 });
    assert.equal(e.toplamPuan, 15);
    assert.equal(Object.values(e.elementler).reduce((s, v) => s + v.puan, 0), 15);
    assert.equal(Object.values(e.nitelikler).reduce((s, v) => s + v.puan, 0), 15);
    assert.equal(Object.values(e.elementler).reduce((s, v) => s + v.yuzde, 0), 100);
    assert.equal(Object.values(e.nitelikler).reduce((s, v) => s + v.yuzde, 0), 100);
    assert.equal(Object.values(e.nitelikler).reduce((s, v) => s + v.sayi, 0), 9); // 7 gezegen + ASC + MC
    // Uranüs, Neptün, Plüton puan vermez ve listelerde yer almaz; MC kendi burcuna göre sayılır
    const listed = Object.values(e.elementler).flatMap((v) => v.katilanlar);
    for (const k of ['uranus', 'neptune', 'pluto', 'northNode', 'lilith', 'chiron']) assert.ok(!listed.includes(k), k);
    assert.ok(Object.entries(e.elementler).some(([k, v]) => v.katilanlar.includes('midheaven') && k === ELEMENT[c.angles!.midheaven.sign]));
    assert.ok(Object.entries(e.nitelikler).some(([k, v]) => v.katilanlar.includes('midheaven') && k === MODALITY[c.angles!.midheaven.sign]));
    // Her gösterge gerçek burcunun elementinde
    for (const [k, v] of Object.entries(e.elementler)) for (const x of v.katilanlar) {
      const sign = x === 'ascendant' ? c.angles!.ascendant.sign : x === 'midheaven' ? c.angles!.midheaven.sign : c.bodies.find((b) => b.key === x)!.sign;
      assert.equal(ELEMENT[sign], k, x);
    }
  });

  it('element/nitelik yüzdeleri toplamda tam 100 (en büyük kalan); ağırlıklar ve baskın değişmez', () => {
    // Algoritma vakaları (eski 18,5'lik dağılımlar yalnızca yuvarlama örneği olarak): ayrı ayrı yuvarlamada %101
    // Ham: 2,70 / 56,76 / 10,81 / 29,73 → aşağı 2/56/10/29 (97); kalan 3 birim en büyük kesirlere (0,81, 0,76, 0,73)
    assert.deepEqual(largestRemainder([0.5, 10.5, 2, 5.5]), [2, 57, 11, 30]);
    assert.deepEqual(largestRemainder([14, 4, 0.5]), [76, 21, 3]);
    // Ayrı ayrı yuvarlamada %99 veren vaka (üç eşit pay → 33+33+33)
    assert.deepEqual(largestRemainder([1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(largestRemainder([0, 0]), [0, 0]);
    assert.deepEqual(largestRemainder([1, 7, 4]), [9, 58, 33]); // eşit kalanlar (0,333…) kayan nokta gürültüsünden etkilenmez
    assert.deepEqual(largestRemainder([-1, 2]), [0, 100]);
    const r = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 });
    assert.ok(r.ok);
    const e = elementsAndModalities(r.chart);
    assert.equal(Object.values(e.elementler).reduce((s, v) => s + v.yuzde, 0), 100);
    assert.equal(Object.values(e.nitelikler).reduce((s, v) => s + v.yuzde, 0), 100);
    // Siraç, 15 puan: element 0/9/1/5 (ham 0 / 60 / 6,67 / 33,33 → 0/60/7/33), nitelik 10/4/1 (66,67 / 26,67 / 6,67 → 67/27/6)
    assert.equal(e.toplamPuan, 15);
    assert.deepEqual(Object.values(e.elementler).map((v) => v.yuzde), [0, 60, 7, 33]);
    assert.deepEqual(Object.values(e.nitelikler).map((v) => v.yuzde), [67, 27, 6]);
    assert.equal(e.baskinElement, 'toprak');
    assert.equal(e.baskinNitelik, 'oncu');
    assert.deepEqual(e.baskinElementEsit, ['toprak']);
    assert.ok(Math.abs(e.elementler.toprak!.yuzdeHam - (9 / 15) * 100) < 1e-9);
    // Doğum saati bilinmiyorsa Yükselen ve MC hesaplanamaz: 15 − 4 = 11 puan; yüzdeler yine toplam 100
    const nt = computeNatal({ birthDate: '2014-01-01', birthTime: null, timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 });
    assert.ok(nt.ok);
    const en = elementsAndModalities(nt.chart);
    assert.equal(en.yukselenDahil, false);
    assert.equal(en.toplamPuan, 11);
    assert.equal(Object.values(en.elementler).reduce((s, v) => s + v.yuzde, 0), 100);
    assert.ok(!Object.values(en.elementler).some((v) => v.katilanlar.includes('midheaven') || v.katilanlar.includes('ascendant')));
  });

  it('Talimat 8/8 §7.6: MC burcu gerçek tepe noktasından — Tam Burç sisteminde 10. ev başlangıcından farklı olsa da; IC, DSC sayılmaz', () => {
    // Siraç: MC Başak 2°38′; Tam Burç'ta ASC Akrep → 10. ev başlangıcı Aslan 0°. Puan MC'nin burcuna (Başak) gider.
    const r = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 }, { houseSystem: 'wholeSign' });
    assert.ok(r.ok);
    const c = r.chart;
    assert.equal(c.angles!.midheaven.sign, 'virgo');
    assert.equal(zodiacOf(c.houses!.cusps[9]!.longitude).sign, 'leo'); // 10. ev başlangıcı ≠ MC
    const e = elementsAndModalities(c);
    assert.ok(e.elementler.toprak!.katilanlar.includes('midheaven'), 'MC Başak → toprak');
    assert.ok(!e.elementler.ates!.katilanlar.includes('midheaven'), 'MC 10. ev başlangıcının burcuna (Aslan/ateş) sayılmaz');
    assert.ok(e.nitelikler.degisken!.katilanlar.includes('midheaven'));
    // Ev sistemi değişse de ASC ve MC (dolayısıyla dağılım) aynı: Placidus ile aynı sonuç
    const p = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 }, { houseSystem: 'placidus' });
    assert.ok(p.ok);
    const ep = elementsAndModalities(p.chart);
    assert.deepEqual(Object.values(ep.elementler).map((v) => v.puan), Object.values(e.elementler).map((v) => v.puan));
    assert.deepEqual(Object.values(ep.nitelikler).map((v) => v.puan), Object.values(e.nitelikler).map((v) => v.puan));
    // IC, DSC, düğümler, Lilith, Chiron, asteroitler hiçbir listede yok; ağırlık tablosunda da yok
    const listed = [...Object.values(e.elementler), ...Object.values(e.nitelikler)].flatMap((v) => v.katilanlar);
    for (const k of ['ic', 'imumCoeli', 'descendant', 'dsc', 'northNode', 'southNode', 'lilith', 'chiron', 'ceres', 'uranus', 'neptune', 'pluto']) {
      assert.ok(!listed.includes(k), k);
      assert.equal(WEIGHTS[k], undefined, k);
    }
    assert.equal(e.yontemSurumu, 'element-15-v1');
  });

  it('gezegen güçleri: yöneticilik, yücelim, zarar, düşüş (Lilly puanları)', () => {
    const fake = (placements: Record<string, number>) => ({
      bodies: Object.entries(placements).map(([key, lon]) => ({ key, longitude: lon, ...zodiacOf(lon), latitude: 0, speed: 1, retrograde: false, house: null })),
    }) as unknown as NatalChart;
    const base = { sun: 125, moon: 35, mercury: 160, venus: 345, mars: 195, jupiter: 160, saturn: 280, uranus: 130, neptune: 160, pluto: 215 };
    const g = Object.fromEntries(planetStrengths(fake(base)).map((x) => [x.gezegen, x]));
    assert.deepEqual(g.sun!.durum, ['yonetici']); // Aslan
    assert.deepEqual(g.moon!.durum, ['yucelim']); // Boğa
    assert.deepEqual(g.mercury!.durum, ['yonetici', 'yucelim']); // Başak
    assert.deepEqual(g.venus!.durum, ['yucelim']); // Balık
    assert.deepEqual(g.mars!.durum, ['zarar']); // Terazi
    assert.deepEqual(g.jupiter!.durum, ['zarar']); // Başak (Balık'ın karşısı)
    assert.deepEqual(g.saturn!.durum, ['yonetici']); // Oğlak
    // K41-2: dış gezegenler geleneksel puan almaz; modern yöneticilik ayrı bilgidir
    for (const p of ['uranus', 'neptune', 'pluto']) {
      assert.deepEqual(g[p]!.durum, []);
      assert.equal(g[p]!.ozPuan, 0);
      assert.equal(g[p]!.puanlanir, false);
      assert.equal(g[p]!.lilly, null);
    }
    assert.deepEqual(g.uranus!.modern, { yonetici: false, zarar: true }); // Aslan (Kova'nın karşısı)
    assert.deepEqual(g.neptune!.modern, { yonetici: false, zarar: true }); // Başak
    assert.deepEqual(g.pluto!.modern, { yonetici: true, zarar: false }); // Akrep
    assert.equal(g.mercury!.ozPuan, 9); // Başak 10°: yönetici + yücelim (term ve face Venüs)
    // Saat yoksa mezhep bilinmez: üçlü puanlanmaz, belirsiz işaretlenir
    assert.equal(g.mercury!.mezhep, null);
    assert.equal(g.mercury!.lilly!.ucluBelirsiz, true);
    // Su üçlüsünde Mars gündüz ve gece yöneticidir: mezhep bilinmese de +3 kesindir
    const marsCancer = lillyDignity('mars', 95, null);
    assert.deepEqual(marsCancer.bilesenler.map((x) => x.tur), ['uclu', 'term', 'dusus']); // Yengeç 5°: üçlü +3, term (0–7 Mars) +2, düşüş −4
    assert.equal(marsCancer.ucluBelirsiz, false);
    assert.equal(marsCancer.toplam, 1);
    // Jüpiter Başak 10°: zarar −5 ve olumlu asaleti yok → peregrine −5 (durum yalnızca temel dört asaleti gösterir)
    assert.deepEqual(g.jupiter!.lilly!.bilesenler.map((x) => x.tur), ['zarar', 'peregrine']);
    assert.equal(g.jupiter!.ozPuan, -10);
  });

  it('Lilly öz asaleti: Mısır termleri, Kaldeli dekanlar, gece/gündüz üçlü; örnek gece haritası (01.01.2014 03:40 İstanbul)', () => {
    // Mısır termleri: her burç 30°'yi doldurur; gezegen toplamları Satürn 57, Jüpiter 79, Mars 66, Venüs 82, Merkür 76 (= 360)
    const totals: Record<string, number> = {};
    for (const terms of Object.values(EGYPTIAN_TERMS)) {
      let prev = 0;
      for (const [p, end] of terms) { totals[p] = (totals[p] ?? 0) + end - prev; prev = end; }
      assert.equal(prev, 30);
    }
    assert.deepEqual(totals, { saturn: 57, jupiter: 79, mars: 66, venus: 82, mercury: 76 });
    // Kaldeli dekanlar: Koç 1. dekan Mars, Balık 3. dekan Mars (36 dekan = 5 tur + 1)
    assert.equal(faceRuler(0), 'mars');
    assert.equal(faceRuler(355), 'mars');
    assert.equal(faceRuler(275), 'jupiter'); // Oğlak 1. dekan
    assert.equal(termRuler(280.55), 'jupiter'); // Oğlak 7–14 Jüpiter

    const r = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 });
    assert.ok(r.ok);
    const g = Object.fromEntries(planetStrengths(r.chart).map((x) => [x.gezegen, x]));
    assert.equal(g.sun!.mezhep, 'night'); // Güneş 2. evde, ufkun altında
    const kinds = (p: string) => g[p]!.lilly!.bilesenler.map((x) => x.tur);
    assert.deepEqual(kinds('moon'), ['uclu', 'zarar']); // Oğlak: toprak gece üçlüsü Ay +3, Yengeç karşısı −5
    assert.equal(g.moon!.ozPuan, -2);
    assert.deepEqual(kinds('sun'), ['peregrine']);
    assert.deepEqual(kinds('jupiter'), ['yucelim']); // Yengeç
    assert.deepEqual(kinds('mars'), ['zarar', 'peregrine']); // Terazi
    assert.deepEqual(kinds('saturn'), ['peregrine']); // Akrep 20°: term Jüpiter, dekan Venüs
    // Neptün Balık'ta: Lilly puanı YOK, modern yönetici bilgisi var
    assert.equal(g.neptune!.puanlanir, false);
    assert.equal(g.neptune!.ozPuan, 0);
    assert.deepEqual(g.neptune!.modern, { yonetici: true, zarar: false });
  });

  it('formasyonlar: stelyum, büyük üçgen, T-kare, Yod, büyük haç, uçurtma', () => {
    const fake = (placements: Record<string, number>, houses: Record<string, number> = {}) => ({
      bodies: Object.entries(placements).map(([key, lon]) => ({ key, longitude: lon, ...zodiacOf(lon), latitude: 0, speed: 1, retrograde: false, house: houses[key] ?? null })),
    }) as unknown as NatalChart;
    const kinds = (f: ReturnType<typeof formations>) => f.map((x) => x.tur);
    // Büyük üçgen (0, 120, 240) + uçurtma (180'de karşıt, 60 ve 300'e altmışlık) + stelyum (Akrep'te üç gezegen)
    const a = formations(fake({ sun: 0, moon: 120, mercury: 240, venus: 180, mars: 215, jupiter: 218, saturn: 222, uranus: 95, neptune: 275, pluto: 50 }));
    // K41-6: uçurtmanın içindeki büyük üçgen ayrıca listelenmez (uçurtma kartı üçgen köşelerini içerir)
    assert.ok(!kinds(a).includes('buyuk-ucgen'));
    const kite = a.find((x) => x.tur === 'ucurtma')!;
    assert.equal(kite.odak, 'venus');
    assert.deepEqual(kite.eksenler, [['venus', 'sun']]);
    assert.ok(a.some((x) => x.tur === 'stelyum-burc' && x.burc === 'scorpio' && x.gezegenler.length === 3));
    // Büyük üçgen tek başına: 0, 120, 240 (karşıt yapan dördüncü gezegen yok)
    const gt = formations(fake({ sun: 0, moon: 120, mercury: 240, venus: 30, mars: 200, jupiter: 205, saturn: 340, uranus: 95, neptune: 275, pluto: 50 }));
    assert.ok(kinds(gt).includes('buyuk-ucgen'));
    // Büyük haç: 10, 100, 190, 280; içindeki dört T-kare ayrıca listelenmez
    const t = formations(fake({ sun: 10, moon: 190, mercury: 100, venus: 280, mars: 45, jupiter: 330, saturn: 160, uranus: 235, neptune: 305, pluto: 65 }));
    assert.ok(kinds(t).includes('buyuk-hac'));
    assert.ok(!kinds(t).includes('t-kare'));
    const cross = t.find((x) => x.tur === 'buyuk-hac')!;
    assert.equal(cross.eksenler!.length, 2);
    assert.equal(cross.acilar!.length, 6); // 2 karşıt + 4 kare
    // T-kare tek başına: 10–190 karşıt, 100 odak
    const t2 = formations(fake({ sun: 10, moon: 190, mercury: 100, venus: 250, mars: 45, jupiter: 330, saturn: 160, uranus: 235, neptune: 305, pluto: 65 }));
    assert.ok(t2.some((x) => x.tur === 't-kare' && x.odak === 'mercury' && x.kombinasyon === 1));
    // Yod: 0 ve 60 altmışlık, ikisine de 210 quincunx
    const y = formations(fake({ sun: 0, moon: 60, mercury: 210, venus: 100, mars: 140, jupiter: 300, saturn: 330, uranus: 265, neptune: 20, pluto: 250 }));
    assert.ok(y.some((x) => x.tur === 'yod' && x.odak === 'mercury'));
  });

  it('K41-6 formasyonlar: açı listesiyle aynı orb, kavuşum kümeleri tek ana formasyon, mistik dikdörtgen, küçük üçgen', () => {
    const fake = (placements: Record<string, number>) => ({
      bodies: Object.entries(placements).map(([key, lon]) => ({ key, longitude: lon, ...zodiacOf(lon), latitude: 0, speed: 1, retrograde: false, house: null })),
    }) as unknown as NatalChart;
    // Kare orb'u açı listesinde 7°: 7,5°lik kare T-kare kurmaz (eski formasyon orb'u 8° kuruyordu)
    const loose = formations(fake({ venus: 10, mars: 190, saturn: 107.5, sun: 300.5, moon: 55, mercury: 330, jupiter: 140, uranus: 235, neptune: 160, pluto: 250 }));
    assert.ok(!loose.some((x) => x.tur === 't-kare' && x.gezegenler.includes('saturn')));
    // Odak kümesi: 100, 102, 104'te üç gezegen (kavuşum) → tek T-kare, temel en dar orb'lu, diğerleri ek gezegen
    const cl = formations(fake({ venus: 10, mars: 190, mercury: 100, jupiter: 102, saturn: 104, sun: 300.5, moon: 55, uranus: 235, neptune: 160, pluto: 250 }));
    const ts = cl.filter((x) => x.tur === 't-kare');
    assert.equal(ts.length, 1);
    assert.equal(ts[0]!.odak, 'mercury');
    assert.equal(ts[0]!.kombinasyon, 3);
    assert.deepEqual([...ts[0]!.ekGezegenler!].sort(), ['jupiter', 'saturn']);
    assert.deepEqual(ts[0]!.koseler![2], ['mercury', 'jupiter', 'saturn']);
    // Mistik dikdörtgen: 0–180 ve 60–240 karşıt; 0–60 ve 180–240 altmışlık, 0–240 ve 180–60 üçgen
    const mr = formations(fake({ sun: 0, moon: 180, mercury: 60, venus: 240, mars: 100, jupiter: 140, saturn: 205, uranus: 285, neptune: 315, pluto: 345 }));
    assert.ok(mr.some((x) => x.tur === 'mistik-dikdortgen' && x.eksenler!.length === 2));
    // Küçük üçgen: 0–120 üçgen, 60 ikisine altmışlık (odak)
    const st = formations(fake({ sun: 0, moon: 120, mercury: 60, venus: 200, mars: 215, jupiter: 260, saturn: 160, uranus: 290, neptune: 320, pluto: 340 }));
    assert.ok(st.some((x) => x.tur === 'kucuk-ucgen' && x.odak === 'mercury'));
    // Örnek harita (01.01.2014 03:40 İstanbul): 16 kayıt yerine 4 (2 stelyum + 2 T-kare). Jüpiter–Uranüs 97,4° (orb 7,4° > 7°) kare değil → büyük haç yok.
    const r = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 });
    assert.ok(r.ok);
    const f = formations(r.chart);
    assert.deepEqual(f.map((x) => x.tur), ['stelyum-burc', 'stelyum-ev', 't-kare', 't-kare']);
    const tsq = f.filter((x) => x.tur === 't-kare');
    assert.deepEqual(tsq.map((x) => x.odak).sort(), ['mars', 'sun']);
    // Her formasyon açısı haritanın açı listesinde aynı türle bulunur
    for (const x of tsq) for (const a of x.acilar!) {
      assert.ok(r.chart.aspects.some((c) => ((c.a === a.a && c.b === a.b) || (c.a === a.b && c.b === a.a)) && c.type === a.tur), `${a.a}-${a.b}`);
    }
  });

  it('düğümler (gerçek + ortalama, Güney tam karşı), Lilith ve asteroitler (Chiron, Ceres, Pallas, Juno, Vesta)', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...ISTANBUL });
    assert.ok(r.ok);
    const n = nodesAndLilith(r.chart, at);
    assert.ok(diff(n.gercek.kuzey.boylam + 180, n.gercek.guney.boylam) < 1e-9);
    assert.ok(diff(n.gercek.kuzey.boylam, n.ortalama.kuzey.boylam) < 2.5, 'gerçek ve ortalama düğüm en fazla ~2° ayrışır');
    const ast = asteroids(r.chart, at);
    assert.deepEqual(ast.map((x) => x.key), ['chiron', 'ceres', 'pallas', 'juno', 'vesta']);
    for (const x of ast) assert.ok(x.ev !== null && x.boylam >= 0 && x.boylam < 360);
  });

  it('sabit yıldızlar: J2000 bilinen konumlar (Regulus Aslan 29°50′, Spica Terazi 23°50′, Aldebaran İkizler 9°47′); kavuşum orb 1°', () => {
    const j2000 = new Date('2000-01-01T12:00:00Z');
    const dm = (lon: number) => { const z = zodiacOf(lon); return [z.sign, Math.floor(z.degreeInSign), Math.round((z.degreeInSign % 1) * 60)]; };
    assert.deepEqual(dm(fixedStarLongitude(j2000, 'Regulus')), ['leo', 29, 50]);
    assert.deepEqual(dm(fixedStarLongitude(j2000, 'Spica')), ['libra', 23, 50]);
    assert.deepEqual(dm(fixedStarLongitude(j2000, 'Aldebaran')), ['gemini', 9, 47]);
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...ISTANBUL });
    assert.ok(r.ok);
    const stars = fixedStars(r.chart, at);
    assert.equal(stars.length, 15);
    for (const s of stars) for (const k of s.kavusumlar) assert.ok(k.orb <= 1, s.ad);
  });
});
