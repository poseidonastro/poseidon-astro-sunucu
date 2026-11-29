import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { synastryModel } from '../../astrology/synastry-model.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { interpretSynastryModel, type Relation, type SynastryReading } from './synastry-reading.ts';

/** Genel Özet · Sinastri (talimat: Tüm modüllerde Genel Özet standardı). Kurgusal kişiler ve doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const PAIRS: ReadonlyArray<[string, string | null, string, string | null, Relation | null, string, string]> = [
  ['1990-05-17', '14:35', '1988-09-02', '07:50', 'romantik', 'Deniz', 'Ece'],
  ['1984-02-21', '22:50', '1965-02-03', '08:10', 'aile', 'Ayşe', 'Annem'],
  ['1975-11-03', '06:10', '1979-04-22', null, 'is', 'Kerem', 'Selin'],
  ['2001-08-29', '19:45', '2000-01-30', '12:15', null, 'Arda', 'Mina'],
  ['1996-07-08', '09:20', '1993-12-02', '16:40', 'arkadaslik', 'Can', 'Ilgın'],
  ['1991-04-11', '10:20', '1989-11-27', '21:35', 'romantik', 'Ozan', 'Lale'],
];
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt açı', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };

describe('Genel Özet · Sinastri', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());
  const read = ([da, ta, db, tb, rel, la, lb]: (typeof PAIRS)[number]): SynastryReading => {
    const a = computeNatal({ birthDate: da, birthTime: ta, ...IST });
    const b = computeNatal({ birthDate: db, birthTime: tb, ...IST });
    assert.ok(a.ok && b.ok);
    return interpretSynastryModel(lib, synastryModel(a.chart, b.chart), { a: a.chart, b: b.chart }, { a: la, b: lb }, rel);
  };
  const PHRASES = [...Object.values(lib.genelOzet.gezegen), ...Object.values(lib.genelOzet['sinastri-nokta'])];

  it('her menü en altta Genel Özet ile biter; eski sentez başlığı yok; özet menünün kendi bölümlerine dayanır', () => {
    const all: Record<string, string[][]> = {};
    for (const pair of PAIRS) {
      const r = read(pair);
      for (const [id, m] of Object.entries(r.menuler)) {
        const last = m.bolumler.at(-1)!;
        assert.equal(last.tur, 'genel-ozet', `${pair[5]} ${id}`);
        assert.equal(last.baslik, 'Genel Özet');
        assert.ok(!m.bolumler.some((s) => /sentez/i.test(s.baslik ?? '')), `${id}: eski sentez başlığı`);
        const ps = last.paragraflar!;
        const src = m.bolumler.filter((s) => s.tur !== 'genel-ozet').flatMap((s) => [s.baslik ?? '', s.metin]);
        const min = m.gostergeler.length >= 3 ? 65 : 45; // tekrarsızlık (S1) ve kelime doldurmama birlikte: alt sınır düşük
        assert.deepEqual(checkSummary(ps, src, { min }), [], `${pair[5]}–${pair[6]} ${id}: ${ps.join(' ')}`);
        const text = ps.join(' ');
        for (const ph of PHRASES) assert.ok(text.split(ph).length <= 2, `${id}: "${ph}" tekrarlandı`);
        (all[id] ??= []).push([...ps]);
      }
    }
    for (const [id, xs] of Object.entries(all)) for (const x of sharedSentences(xs)) assert.ok(x.oran < 0.5, `${id} kalıp cümle (${x.oran}): ${x.cumle}`);
    // Taban düşük olabilir ama metinler kısalmasın: menü başına ortalama en az 100 kelime (denetçi önerisi)
    for (const [id, xs] of Object.entries(all)) {
      const avg = xs.reduce((n, ps) => n + ps.join(' ').split(/\s+/).length, 0) / xs.length;
      assert.ok(avg >= 100, `${id}: ortalama ${avg.toFixed(0)} kelime`);
    }
  });

  it('Gezegen Açıları ve Ev Yerleşimleri özetleri: kendi sayfalarındaki satırlardan; orb değeri ve rakam yok', () => {
    for (const pair of PAIRS) {
      const r = read(pair);
      const a = computeNatal({ birthDate: pair[0], birthTime: pair[1], ...IST });
      const b = computeNatal({ birthDate: pair[2], birthTime: pair[3], ...IST });
      assert.ok(a.ok && b.ok);
      const model = synastryModel(a.chart, b.chart);
      const aspectRows = model.acilar.flatMap((x) => [`${pair[5]} ${x.a.nokta} ${ASPECT_TR[x.type]} ${pair[6]} ${x.b.nokta}`, r.acilar[x.id]!.baslik, r.acilar[x.id]!.metin]);
      assert.deepEqual(checkSummary(r.ozetler.acilar.paragraflar, aspectRows, { min: 75 }), [], `${pair[5]} açılar: ${r.ozetler.acilar.paragraflar.join(' ')}`);
      if (r.ozetler.evler) {
        const houseRows = [...(r.evler.aInB ?? []), ...(r.evler.bInA ?? [])].map((o) => o.metin).concat(r.evler.birlesik.flatMap((s) => [s.baslik ?? '', s.metin]));
        assert.deepEqual(checkSummary(r.ozetler.evler.paragraflar, houseRows, { min: 45 }), [], `${pair[5]} evler: ${r.ozetler.evler.paragraflar.join(' ')}`);
      } else assert.ok(!r.evler.aInB && !r.evler.bInA);
    }
  });

  it('denetçi S1: aynı çiftin farklı sayfa özetleri arasında 8 ya da daha fazla ardışık ortak kelime yok', () => {
    const norm = (t: string) => t.toLocaleLowerCase('tr').replace(/[’'"“”«».,;:!?…()\-–—]/g, ' ').split(/\s+/).filter(Boolean);
    const run = (a: string[], b: string[]) => {
      let best = 0;
      const prev = new Array<number>(b.length + 1).fill(0);
      for (let i = 1; i <= a.length; i++) {
        let diag = 0;
        for (let j = 1; j <= b.length; j++) { const tmp = prev[j]!; prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0; best = Math.max(best, prev[j]!); diag = tmp; }
      }
      return best;
    };
    // Kişi adları ve ad/iyelik ekleri veri, kalıp değil: aynı açı iki sayfada anılınca ortak olmaları doğal; karşılaştırmadan çıkarılır
    const SUFFIX = new Set(['in', 'ın', 'un', 'ün', 'nin', 'nın', 'nun', 'nün', 'i', 'ı', 'u', 'ü', 'yi', 'yı', 'yu', 'yü', 'si', 'sı', 'su', 'sü', 'ni', 'nı', 'nu', 'nü']);
    for (const pair of PAIRS) {
      const r = read(pair);
      const names = new Set([pair[5], pair[6]].flatMap((n) => n.toLocaleLowerCase('tr').split(/\s+/)));
      const strip = (ws: string[]) => ws.filter((x) => !names.has(x) && !SUFFIX.has(x));
      const pages: Array<[string, string]> = [...Object.entries(r.menuler).map(([id, m]) => [id, m.bolumler.at(-1)!.paragraflar!.join(' ')] as [string, string]), ['acilar', r.ozetler.acilar.paragraflar.join(' ')], ...(r.ozetler.evler ? [['evler', r.ozetler.evler.paragraflar.join(' ')] as [string, string]] : [])];
      for (let i = 0; i < pages.length; i++) for (let j = i + 1; j < pages.length; j++) {
        const n = run(strip(norm(pages[i]![1])), strip(norm(pages[j]![1])));
        assert.ok(n < 8, `${pair[5]}: ${pages[i]![0]} ↔ ${pages[j]![0]} ${n} ortak kelime`);
      }
    }
  });

  it('"anılan/aynı tema" diyen cümleden önce kastedilen nokta teması yazılmıştır; romantik olmayan ilişkide romantik dil yok', () => {
    const PT: Record<string, string> = {
      Güneş: 'sun', Ay: 'moon', Merkür: 'mercury', Venüs: 'venus', Mars: 'mars', Jüpiter: 'jupiter', Satürn: 'saturn', Uranüs: 'uranus', Neptün: 'neptune', Plüton: 'pluto',
    };
    for (const pair of PAIRS) {
      const r = read(pair);
      for (const [id, m] of Object.entries(r.menuler)) {
        const text = m.bolumler.at(-1)!.paragraflar!.join(' ');
        for (const sent of text.split(/(?<=[.])\s+/)) {
          if (!/^(Anılan temalar|Aynı temalar|Bu temalar)|anılan temaları|bu temaları|aynı temalarda/.test(sent)) continue;
          const before = text.slice(0, text.indexOf(sent));
          const names = [...sent.matchAll(/(Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton)'/g)].map((x) => PT[x[1]!]!);
          // En az biri önceden anılmış olmalı ("-tek" kalıbı yeni olanın temasını kendisi yazar; "-yalin" ikisi de anılmışken)
          assert.ok(names.some((p) => before.includes((lib.genelOzet.gezegen as Record<string, string>)[p]!)), `${pair[5]} ${id}: ${sent}`);
        }
        if (pair[4] && !['romantik', 'evlilik'].includes(pair[4])) assert.ok(!/romant|çekim|(^|[^\p{L}])aşk/iu.test(text), `${pair[5]} ${id}: ${text}`);
        assert.ok(!/kader|geçmiş yaşam/i.test(text), text);
      }
    }
  });
  it('denetçi G1: Karşılıklı Ev Yerleşimleri özetinde ev alanı bir kez, aynı ev numarası en çok iki kez', () => {
    const EV = Object.values(lib.synastry['ev-alani'] as Record<string, string>);
    for (const pair of [...PAIRS, ['1987-06-21', '08:15', '1989-11-27', '21:35', 'romantik', 'Ben', 'Ece'] as (typeof PAIRS)[number]]) {
      const t = read(pair).ozetler.evler?.paragraflar.join(' ');
      if (!t) continue;
      for (const ph of EV) assert.ok(t.split(ph).length <= 2, `${pair[5]}: "${ph}" → ${t}`);
      for (const m of new Set(t.match(/\d+\. ev/g) ?? [])) assert.ok(t.split(m).length <= 3, `${pair[5]}: "${m}" → ${t}`);
    }
  });
});
