import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { chartRuler, elementsAndModalities } from '../../astrology/natal-details.ts';
import { dignityOf, natalEmphasis, PLANETS } from './emphasis.ts';

const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };

describe('Asalet tablosu (yönetim, yücelim, zarar, düşüş)', () => {
  it('geleneksel değerler', () => {
    assert.equal(dignityOf('sun', 'leo'), 'yonetim');
    assert.equal(dignityOf('sun', 'aries'), 'yucelim');
    assert.equal(dignityOf('sun', 'aquarius'), 'zarar');
    assert.equal(dignityOf('sun', 'libra'), 'dusus');
    assert.equal(dignityOf('moon', 'cancer'), 'yonetim');
    assert.equal(dignityOf('moon', 'taurus'), 'yucelim');
    assert.equal(dignityOf('moon', 'capricorn'), 'zarar');
    assert.equal(dignityOf('moon', 'scorpio'), 'dusus');
    assert.equal(dignityOf('mars', 'scorpio'), 'yonetim'); // geleneksel yönetici
    assert.equal(dignityOf('mars', 'capricorn'), 'yucelim');
    assert.equal(dignityOf('mars', 'libra'), 'zarar');
    assert.equal(dignityOf('venus', 'pisces'), 'yucelim');
    assert.equal(dignityOf('venus', 'virgo'), 'dusus');
    assert.equal(dignityOf('saturn', 'aquarius'), 'yonetim');
    assert.equal(dignityOf('saturn', 'libra'), 'yucelim');
    assert.equal(dignityOf('saturn', 'aries'), 'dusus');
    assert.equal(dignityOf('jupiter', 'pisces'), 'yonetim');
    assert.equal(dignityOf('jupiter', 'capricorn'), 'dusus');
    assert.equal(dignityOf('mercury', 'gemini'), 'yonetim');
    assert.equal(dignityOf('mercury', 'taurus'), null);
  });
});

describe('Doğum haritası önem sıralaması', () => {
  before(() => initEphemeris());

  it('17.05.1990 14:35 İstanbul: Yükselen Başak → harita yöneticisi Merkür; sıralama ve dengeler tutarlı', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST });
    assert.ok(r.ok);
    const e = natalEmphasis(r.chart);
    assert.equal(e.ascendant, 'virgo');
    assert.equal(e.chartRuler?.planet, 'mercury');
    assert.ok(e.placements.find((p) => p.planet === 'mercury')!.reasons.includes('harita yöneticisi'));
    assert.equal(e.placements.length, 10);
    for (let i = 1; i < e.placements.length; i++) assert.ok(e.placements[i - 1]!.score >= e.placements[i]!.score);
    assert.equal(e.placements.find((p) => p.planet === 'sun')!.sign, 'taurus');
    // Rapordaki ağırlıklarla aynı (dignities.ts WEIGHTS): Güneş, Ay, Yükselen 3 + Merkür, Venüs, Mars, Jüpiter, Satürn, MC 1 = 15
    assert.equal(Object.values(e.elements).reduce((a, b) => a + b, 0), 15);
    assert.equal(Object.values(e.modalities).reduce((a, b) => a + b, 0), 15);
    // Rapor ile yorum aynı sonucu verir: baskın element/nitelik, eksik elementler, harita yöneticisi
    const rep = elementsAndModalities(r.chart);
    const TR: Record<string, string> = { ates: 'ateş', toprak: 'toprak', hava: 'hava', su: 'su', oncu: 'öncü', sabit: 'sabit', degisken: 'değişken' };
    assert.equal(e.dominantElement, TR[rep.baskinElement]);
    assert.equal(e.dominantModality, TR[rep.baskinNitelik]);
    assert.deepEqual([...e.lackingElements].sort(), rep.eksikElementler.map((k) => TR[k]!).sort());
    assert.equal(e.chartRuler?.planet, chartRuler(r.chart)?.gezegen);
    assert.equal(natalEmphasis(r.chart, { rulerSystem: 'traditional' }).chartRuler?.planet, chartRuler(r.chart, 'traditional')?.gezegen);
    assert.ok(e.hemisphere && e.hemisphere.below + e.hemisphere.above === 10);
    assert.ok(e.aspects.length > 0);
    assert.ok(!e.aspects.some((a) => [a.a, a.b].sort().join() === 'ascendant,midheaven'));
    // Mars, Yükselen'in karşısında (orb ~0,4°) → Alçalan ile kavuşum vurgusu
    assert.ok(e.placements.find((p) => p.planet === 'mars')!.reasons.includes('Alçalan ile kavuşum'));
    for (let i = 1; i < e.aspects.length; i++) assert.ok(e.aspects[i - 1]!.score >= e.aspects[i]!.score);
  });

  it('doğum saati bilinmiyorsa: yükselen, harita yöneticisi, evler ve yarımküre yok', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: null, ...IST });
    assert.ok(r.ok);
    const e = natalEmphasis(r.chart);
    assert.equal(e.ascendant, null);
    assert.equal(e.chartRuler, null);
    assert.equal(e.hemisphere, null);
    assert.ok(e.placements.every((p) => p.house === null));
    assert.equal(Object.values(e.elements).reduce((a, b) => a + b, 0), 11); // saat yok: Yükselen (3) ve MC (1) sayılmaz, 15 − 4
    assert.equal(e.placements.length, PLANETS.length);
  });
});
