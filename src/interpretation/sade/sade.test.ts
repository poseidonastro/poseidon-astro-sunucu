import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { dailyPacket } from '../../astrology/daily-engine.ts';
import { loadDailyContent } from '../../astrology/daily-personal.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { synastryModel } from '../../astrology/synastry-model.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { dailyReading, loadDailyYorum } from '../astro/daily-reading.ts';
import { sentenceTr } from '../astro/genel-ozet.ts';
import { interpretSynastryModel } from '../astro/synastry-reading.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { BANNED } from '../content/tarot.ts';
import { SADE_CONTENT, sadeEv, sadeNatal, sadeNatalChart, sadeSinastri, sadeSinastriPaylasim, sadeTransit, type Sade } from './sade.ts';

/** Sade sonuç: astroloji bilmeyen okur için. Kurgusal doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const TEKNIK = /(?<!\p{L})(transit|natal|orb|retro|kavuşum|karşıt|kare|üçgen|altmışlık|sekstil|yükselen|ev yöneticisi|açı|derece|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton|Güneş|MC|ASC)(?!\p{L})/iu;
const SEN = /(?<!\p{L})(sen|sana|seni|senin|kendine|kendini)(?!\p{L})/iu;
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const check = (s: Sade | null) => {
  assert.ok(s);
  for (const t of [s.sonuc, s.ornek]) {
    assert.match(t, /^[\p{Lu}“]/u, t);
    assert.match(t, /[.!?”]$/u, t);
    assert.doesNotMatch(t, /[0-9{}]/u, t);
    for (const c of t.split(/(?<=[.!?])\s+/u)) assert.ok(c.split(/\s+/).length <= 40, c);
    assert.ok(t.split(/\s+/).length <= 55, t);
  }
};

describe('Sade sonuç', () => {
  before(() => initEphemeris());

  it('içerik: teknik terim, rakam, kesinlik/korku dili ve "sen" hitabı yok', () => {
    const { aciklama: _a, ...rest } = SADE_CONTENT;
    for (const t of strings(rest)) {
      assert.doesNotMatch(t, TEKNIK, t);
      assert.doesNotMatch(t, /[0-9]/u, t);
      for (const b of BANNED) assert.doesNotMatch(t, b.re, `${b.why}: ${t}`);
      // Tırnak içindeki örnek sözler karşıdakine söylenir; hitap kuralı yalnız bizim cümlemizde
      assert.doesNotMatch(t.replace(/“[^”]*”/gu, ''), SEN, t);
    }
  });

  it('her transit × nokta × açı, her ev ve her menü dengesi tam cümle verir', () => {
    for (const tr of Object.keys(SADE_CONTENT.etken)) for (const n of [...Object.keys(SADE_CONTENT.nokta), 'descendant', 'imumCoeli']) for (const type of ['conjunction', 'trine', 'sextile', 'square', 'opposition']) {
      check(sadeTransit('Bugün', { transiting: tr, natal: n, type }, '2026-12-15'));
      for (const m of ['ask', 'kariyerPara', 'duygusal'] as const) check(sadeTransit('Bugün', { transiting: tr, natal: n, type }, 'x', { menu: m, karsi: { transiting: tr === 'mars' ? 'venus' : 'mars', natal: 'sun', type: type === 'square' ? 'trine' : 'square' } }));
      check(sadeTransit('Bu dönemde', { transiting: tr, natal: n, type }, '2026-12-15', { donem: true, ev: 7 }));
    }
    for (let h = 1; h <= 12; h++) check(sadeEv('Haftanın genelinde', h, 'x'));
    for (const m of ['genel', 'ask', 'duygusal', 'iletisim', 'evlilik', 'karmik']) for (const b of ['destek', 'zor', 'dengeli', 'yok'] as const) for (const r of [true, false]) check(sadeSinastri(m, b, { a: 'Deniz', b: 'Ece' }, r));
    for (const s of Object.keys(SADE_CONTENT.burc)) { check(sadeNatal({ sun: s, moon: s, ascendant: s })); check(sadeNatal({ sun: s, moon: null, ascendant: null })); }
    check(sadeTransit('Bugün', null, 'x', { menu: 'ask' }));
    assert.equal(sadeTransit('Bugün', null, 'x'), null);
  });

  it('aynı gösterge: günlük, menü ve transit sayfası aynı öneriyi ve aynı örneği vermez, tonu aynıdır', () => {
    for (const tr of Object.keys(SADE_CONTENT.etken)) for (const n of Object.keys(SADE_CONTENT.nokta)) for (const type of ['conjunction', 'trine', 'square']) {
      const h = { transiting: tr, natal: n, type };
      for (const g of ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']) {
        const xs = [sadeTransit('Z', h, g), sadeTransit('Z', h, g, { donem: true }), ...(['ask', 'kariyerPara', 'duygusal'] as const).map((menu) => sadeTransit('Z', h, g, { menu }))];
        assert.equal(new Set(xs.map((x) => x!.ornek)).size, xs.length, `${tr} ${n} ${type} ${g}`);
        const etken = [SADE_CONTENT.etken, ...Object.values(SADE_CONTENT.menuEtken)].flatMap((e) => strings(e[tr]));
        assert.equal(new Set(etken).size, etken.length, tr);
      }
      const kalip = (s: string) => SADE_CONTENT.sonuc[type === 'trine' ? 'uyumlu' : type === 'square' ? 'zorlayici' : 'kavusum'].findIndex((k) => k.split(/\{\w+\}/u).filter((p) => p.trim().length > 3).every((p) => s.includes(p)));
      assert.equal(kalip(sadeTransit('Z', h, '2026-12-15')!.sonuc), kalip(sadeTransit('Z', h, '2026-12-20', { donem: true })!.sonuc));
    }
  });

  it('ters nitelikte gösterge varsa ikinci cümle onu da söyler', () => {
    const uy = { transiting: 'venus', natal: 'moon', type: 'trine' }, zor = { transiting: 'saturn', natal: 'sun', type: 'square' };
    assert.match(sadeTransit('Bugün', uy, 'x', { menu: 'ask', karsi: zor })!.sonuc, /\. Yine de /u);
    assert.match(sadeTransit('Bugün', zor, 'x', { menu: 'ask', karsi: uy })!.sonuc, /\. Öte yandan /u);
    // Aynı gün üç menü aynı kalıpla başlamaz
    const bas = (['ask', 'kariyerPara', 'duygusal'] as const).map((menu) => SADE_CONTENT.menuSonuc.zorlayici.findIndex((k) => sadeTransit('Bugün', zor, '2026-12-15|' + menu, { menu })!.sonuc.includes(k.split('{konu}')[1]!.split('{')[0]!)));
    assert.equal(new Set(bas).size, 3);
    assert.doesNotMatch(sadeTransit('Bugün', uy, 'x', { menu: 'ask', karsi: uy })!.sonuc, /Yine de|Öte yandan/u);
  });

  it('sinastri: kısa sonuç göstergenin iki ucunu, genel sonuç kolay ve zor alanı adıyla söyler', () => {
    const n = { a: 'Deniz', b: 'Ece' };
    assert.match(sadeSinastri('ask', 'destek', n, true, { destek: { a: 'venus', b: 'moon' } })!.sonuc, /Deniz'in sevgi gösterme biçimi ile Ece'nin duygusal ihtiyaçları birbirini destekleyebilir/u);
    // Paylaşım cümlesi adsızdır ve tek başına okunur
    for (const m of ['genel', 'ask', 'duygusal', 'iletisim', 'evlilik', 'karmik']) for (const b of ['destek', 'zor', 'dengeli', 'yok'] as const) for (const r of [true, false]) {
      const p = sadeSinastriPaylasim(m, b, r, { iyiAlan: 'duygusal', zorAlan: 'karmik' })!;
      assert.match(p, /^\p{Lu}[^{}]+\.$/u, p); assert.doesNotMatch(p, / ile .* için/u, p);
    }
    assert.equal(sadeSinastriPaylasim('genel', 'dengeli', true, { iyiAlan: 'duygusal', zorAlan: 'karmik' }), 'Duyguları paylaşmak daha kolay olabilir; birlikte değişip öğrenmek ise daha çok sabır isteyebilir.');
    const g = sadeSinastri('genel', 'dengeli', n, true, { iyiAlan: 'ask', zorAlan: 'iletisim' })!.sonuc;
    assert.ok(g.includes(SADE_CONTENT.sinastri.konu.ask!) && g.includes(SADE_CONTENT.sinastri.konu.iletisim!), g);
  });

  it('saat bilinmiyorsa Ay ve Yükselen cümlesi yok', () => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: null, ...IST });
    assert.ok(r.ok);
    assert.doesNotMatch(sadeNatalChart(r.chart)!.sonuc, /;|ilk kez/u);
  });

  it('günlük yorum: her menüde sade sonuç var ve menüde gösterilen göstergenin tonunu taşır', () => {
    const c = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST });
    assert.ok(c.ok);
    const Y = loadDailyYorum(), base = loadDailyContent();
    for (let d = 1; d <= 20; d++) {
      const r = dailyReading(dailyPacket(c.chart, `2026-12-${String(d).padStart(2, '0')}`, 'Europe/Istanbul', 'modern'), Y, base, { today: d === 15 });
      for (const k of ['ask', 'kariyerPara', 'duygusal'] as const) check(r.sade[k]);
      if (r.sade.kisisel) check(r.sade.kisisel);
      const gun = Date.UTC(2026, 11, d);
      for (const t of strings(r)) {
        assert.doesNotMatch(t, /temaları temas|bu eşiğin adı/u, t);
        // Geçmişteki tek tarih geçmiş zamanla yazılır
        for (const m of t.matchAll(/(?<!, | ve )(\d\d)\.(\d\d)\.(\d{4}) tarihinde (kesinleşiyor|tam açıya ulaşıyor|en dar noktasına geliyor)/gu)) assert.ok(Date.UTC(+m[3]!, +m[2]! - 1, +m[1]!) >= gun, t);
      }
    }
  });

  it('sinastri: "karşıt açı açısı" yok, her özet paragrafı büyük harfle başlar', () => {
    assert.equal(sentenceTr('karşıt açı açısıyla bağlanan X'), 'Karşıt açıyla bağlanan X');
    assert.equal(sentenceTr('istanbul'), 'İstanbul');
    const lib = loadAstroLibrary();
    const ch = (d: string, t: string) => { const r = computeNatal({ birthDate: d, birthTime: t, ...IST }); assert.ok(r.ok); return r.chart; };
    for (const [d1, d2] of [['1990-05-17', '1988-09-02'], ['1984-02-21', '1965-02-03'], ['2001-08-29', '2000-01-30'], ['1996-07-08', '1993-12-02'], ['1991-04-11', '1989-11-27']] as const) {
      const a = ch(d1, '10:20'), b = ch(d2, '21:35');
      const r = interpretSynastryModel(lib, synastryModel(a, b), { a, b }, { a: 'deniz', b: 'Ece' }, 'romantik');
      for (const t of strings(r)) { assert.doesNotMatch(t, /açı açısı/u, t); assert.doesNotMatch(t, /^[^.:;]*(kavuşuyor|buluşuyor)\.$/u, t); }
      for (const m of Object.values(r.menuler)) {
        check(m.sade!);
        for (const p of m.bolumler.at(-1)!.paragraflar ?? []) for (const s of p.split(/(?<=[a-zçğıöşü]\.)\s+/u)) assert.match(s, /^\P{Ll}/u, s);
      }
    }
  });
});
