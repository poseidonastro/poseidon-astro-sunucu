import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadNumerologyLibrary } from './content.ts';
import { relationshipText } from './reading.ts';
import {
  birthdayNumber, coreNumbers, digitMatrix, expression, lifeCycles, lifePath, nineYearCycle, NumerologyInputError, parseDate, parseName,
  personalDay, personalMonth, personalYear, personality, reduceChain, soulUrge, universalDay,
} from './calc.ts';

const D = parseDate;
const deniz = parseName('Deniz Yılmaz');
const birth = D('1990-08-15');

describe('Numeroloji hesaplama servisi · zorunlu testler (K32 dokümanı)', () => {
  it('Test 1 · Yaşam yolu 15.08.1990 → 6 (gün 6, ay 8, yıl 19 → 10 → 1; 15 → 6)', () => {
    const r = lifePath(birth);
    assert.equal(r.value, 6);
    assert.deepEqual(r.steps.map((s) => s.expr), ['1 + 5 = 6', '0 + 8 = 8', '1 + 9 + 9 + 0 = 19', '1 + 9 = 10', '1 + 0 = 1', '6 + 8 + 1 = 15', '1 + 5 = 6']);
  });
  it('Test 2 · İfade "Deniz Yılmaz": DENIZ 31 + YILMAZ 32 = 63 → 9', () => {
    const r = expression(deniz);
    assert.equal(deniz.normalized, 'DENIZ YILMAZ');
    assert.equal(deniz.original, 'Deniz Yılmaz');
    assert.deepEqual(r.steps.map((s) => s.value), [31, 32, 63, 9]);
    assert.equal(r.value, 9);
  });
  it('Test 3 · Ruh arzusu: E + I + I + A = 24 → 6', () => {
    const r = soulUrge(deniz);
    assert.deepEqual(r.chain, [24, 6]);
    assert.equal(r.value, 6);
  });
  it('Test 4 · Kişilik: D N Z Y L M Z = 39 → 12 → 3 (Y sessiz)', () => {
    const r = personality(deniz);
    assert.deepEqual(r.chain, [39, 12, 3]);
    assert.equal(r.value, 3);
  });
  it('Test 5 · Kişisel yıl 2026 → 6', () => assert.equal(personalYear(birth, 2026).value, 6));
  it('Test 6 · Kişisel ay Kasım 2026 → 8 (6 + 11 = 17 → 8)', () => {
    const r = personalMonth(birth, 2026, 11);
    assert.equal(r.steps[0]!.expr, '6 + 11 = 17');
    assert.equal(r.value, 8);
  });
  it('Test 7 · Kişisel gün 22.11.2026 → 3 (8 + 22 = 30 → 3)', () => assert.equal(personalDay(birth, D('2026-11-22')).value, 3));
  it('Test 8 · İkinci kişi 12.03.1995 → yaşam yolu 3', () => assert.equal(lifePath(D('1995-03-12')).value, 3));
  it('Test 9 · Zirveler 15.08.1990 → 5, 7, 3, 9; yaşlar 0–30, 31–39, 40–48, 49+', () => {
    const c = lifeCycles(birth);
    assert.deepEqual(c.periods.map((p) => p.pinnacle.value), [5, 7, 3, 9]);
    assert.deepEqual(c.periods.map((p) => [p.fromAge, p.toAge]), [[0, 30], [31, 39], [40, 48], [49, null]]);
    assert.equal(c.periods[0]!.toYear, 2020);
  });
  it('Test 10 · Zorluklar 15.08.1990 → 2, 5, 3, 7', () => assert.deepEqual(lifeCycles(birth).periods.map((p) => p.challenge.value), [2, 5, 3, 7]));
  it('Test 11 · Evrensel gün 22.11.2026 → 16 → 7', () => {
    const r = universalDay(D('2026-11-22'));
    assert.deepEqual(r.chain, [16, 7]);
  });
  it('Test 12 · Rakam matrisi 15.08.1990: 1×2, 5×1, 8×1, 9×2; sıfırlar alınmaz', () => {
    const m = digitMatrix(birth);
    assert.deepEqual(m.counts, { 1: 2, 2: 0, 3: 0, 4: 0, 5: 1, 6: 0, 7: 0, 8: 1, 9: 2 });
    assert.deepEqual(m.grid.map((r) => r.map((c) => c.display)), [['11', null, null], [null, '5', null], [null, '8', '99']]);
    assert.deepEqual(m.repeated, [1, 9]);
    assert.deepEqual(m.missing, [2, 3, 4, 6, 7]);
  });
});

describe('Numeroloji hesaplama servisi · ek durumlar', () => {
  it('usta sayılar korunur: 29.11.1980 → gün 2+9=11, ay 11, yıl 18 → 9; 11 + 11 + 9 = 31 → 4; 04.05.1991 → 4 + 5 + 11 = 20 değil, yıl 20 → 2: 4 + 5 + 2 = 11', () => {
    const r = lifePath(D('1980-11-29'));
    assert.deepEqual(r.steps.map((s) => s.expr), ['2 + 9 = 11', '11', '1 + 9 + 8 + 0 = 18', '1 + 8 = 9', '11 + 11 + 9 = 31', '3 + 1 = 4']);
    assert.equal(r.value, 4);
    const m = lifePath(D('1991-05-04'));
    assert.equal(m.value, 11);
    assert.equal(m.master, true);
    assert.deepEqual(reduceChain(38, true), [38, 11]);
    assert.deepEqual(reduceChain(38, false), [38, 11, 2]);
  });
  it('karmik borç yalnızca tanımlı aşamalarda: yaşam yolu toplamı 13, ifade zinciri 49 → 13 → 4, doğum günü 16', () => {
    // 01.03.1990 → 1 + 3 + 1 = 5 (karmik değil); 04.08.1990 → 4 + 8 + 1 = 13 → 4 (karmik 13)
    assert.equal(lifePath(D('1990-03-01')).karmic, null);
    assert.equal(lifePath(D('1990-08-04')).karmic, 13);
    assert.equal(birthdayNumber(D('1990-08-16')).karmic, 16);
    assert.equal(birthdayNumber(D('1990-08-15')).karmic, null);
    // Kişisel yıl ve zirvelerde 13/14/16/19 ara toplamı karmik sayılmaz
    assert.equal(personalYear(D('1990-04-08'), 2027).karmic, null);
    for (const p of lifeCycles(D('1985-09-07')).periods) assert.equal(p.pinnacle.karmic, null);
    // İsim: zincirde 13 varsa işaretlenir
    const n = parseName('Ali Veli Can');
    const e = expression(n);
    if (e.chain.includes(13)) assert.equal(e.karmic, 13);
    else assert.equal(e.karmic, e.chain.find((x) => [13, 14, 16, 19].includes(x)) ?? null);
  });
  it('artık yıl: 29.02.2000 geçerli, 29.02.1900 ve 29.02.2023 geçersiz; 31.04 ve 00 gün geçersiz', () => {
    assert.equal(lifePath(D('2000-02-29')).value, reduceChain(11 + 2 + 2, true).at(-1));
    for (const bad of ['1900-02-29', '2023-02-29', '2024-04-31', '2024-01-00', '2024-13-01', '24-01-01', '']) {
      assert.throws(() => D(bad), NumerologyInputError, bad);
    }
  });
  it('Türkçe karakterler: Çağrı Öztürk = CAGRI OZTURK; İ/ı ayrımı; şapkalı harf; kesme işareti yok sayılır', () => {
    assert.equal(parseName('Çağrı Öztürk').normalized, 'CAGRI OZTURK');
    assert.equal(parseName('ışıl İnci').normalized, 'ISIL INCI');
    assert.equal(parseName("Hâle O'Neil").normalized, 'HALE ONEIL');
    assert.equal(expression(parseName('çağrı')).value, expression(parseName('CAGRI')).value);
    // Küçük "i" Türkçe büyük harfle İ olur (toUpperCase I verirdi; ikisi de I değerine iner)
    assert.equal(parseName('i').normalized, 'I');
  });
  it('boş ve geçersiz isimler reddedilir', () => {
    for (const bad of ['', '   ', "'-.", 'Ali 2']) assert.throws(() => parseName(bad), NumerologyInputError, bad);
    assert.throws(() => parseName('a'.repeat(81)), NumerologyInputError);
    assert.throws(() => soulUrge(parseName('Brr')), NumerologyInputError);
  });
  it('9 yıllık döngü 2026–2034: 6, 7, 8, 9, 1, 2, 3, 4, 5', () => {
    assert.deepEqual(nineYearCycle(birth, 2026).map((x) => x.number), [6, 7, 8, 9, 1, 2, 3, 4, 5]);
  });
  it('iki profil: Deniz (6) ve 12.03.1995 (3); çekirdek sayılar listesi', () => {
    assert.deepEqual([lifePath(birth).value, lifePath(D('1995-03-12')).value], [6, 3]);
    assert.deepEqual(coreNumbers(birth, deniz).map((c) => [c.key, c.result.value]), [['yasam-yolu', 6], ['dogum-gunu', 6], ['ifade', 9], ['ruh-arzusu', 6], ['kisilik', 3]]);
    assert.deepEqual(coreNumbers(birth, null).map((c) => c.key), ['yasam-yolu', 'dogum-gunu']);
  });
  it('ilişki yorumu: 11 ile 2 farklı sayılar olarak anlatılır; aynı sayı dalı yalnızca birebir eşitlikte', () => {
    const lib = loadNumerologyLibrary();
    for (const [a, b] of [[11, 2], [2, 11]] as const) {
      const r = relationshipText(lib, a, b, 'romantik');
      assert.match(r.genel, new RegExp(`${a} sayısı .* ile, ${b} sayısı`));
      assert.doesNotMatch(r.genel, /İki kişinin de/);
    }
    assert.match(relationshipText(lib, 6, 6, 'is').genel, /^İki kişinin de 6 sayısını/);
  });
  it('deterministik: aynı girdi → aynı sonuç ve adımlar', () => {
    assert.deepEqual(lifeCycles(birth), lifeCycles(birth));
    assert.deepEqual(expression(parseName('Deniz Yılmaz')), expression(parseName('  deniz   YILMAZ ')));
  });
});
