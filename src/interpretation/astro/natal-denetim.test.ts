import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { moonPhase } from '../../astrology/advanced.ts';
import { dispositors } from '../../astrology/natal-details.ts';
import { computeNatal, type NatalChart } from '../../astrology/natal.ts';
import { moonDayRange } from '../../astrology/moon-range.ts';
import { moonCycle } from '../../astrology/progressed-moon-cycle.ts';
import { PHASE_TR, PHASES, phaseOf } from '../../astrology/progression-engine.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary, type AstroLibrary } from '../content/astro.ts';
import { natalEmphasis } from './emphasis.ts';
import { dispositorCycle, interpretNatal, toneClash } from './natal-reading.ts';
import { capFirst, transitingEn } from './transit-reading.ts';
import { runWithLocale } from '../../i18n/locale.ts';

/**
 * Doğum haritası modül denetimi (06.12.2026) düzeltmelerinin testleri. Bütün doğum verileri kurgusal ve belirlenimci üretilir.
 */
let lib: AstroLibrary;
before(() => { initEphemeris(); lib = loadAstroLibrary(); });

const CITIES = [[41.01, 28.95, 'Europe/Istanbul'], [39.92, 32.85, 'Europe/Istanbul'], [52.52, 13.4, 'Europe/Berlin'], [40.71, -74.0, 'America/New_York'], [35.68, 139.65, 'Asia/Tokyo']] as const;
const chart = (birthDate: string, birthTime: string | null, i = 0): NatalChart => {
  const [latitude, longitude, timeZone] = CITIES[i % CITIES.length]!;
  const r = computeNatal({ birthDate, birthTime, latitude, longitude, timeZone });
  assert.ok(r.ok);
  return r.chart;
};
/** Belirlenimci kurgusal profiller: 1950–2009 arası tarih, 00:00–23:59 saat. */
function* profiles(n: number, seed = 20261206) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const y = 1950 + Math.floor(rnd() * 60), m = 1 + Math.floor(rnd() * 12), d = 1 + Math.floor(rnd() * 28);
    const hh = Math.floor(rnd() * 24), mm = Math.floor(rnd() * 60);
    yield { date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, i };
  }
}
const text = (r: ReturnType<typeof interpretNatal>) => r.bolumler.map((s) => `${s.baslik ?? ''}\n${s.metin}`).join('\n\n');

describe('Doğum haritası denetimi 06.12.2026: düzeltmeler', () => {
  it('1 · Doğum Ay fazı tek model: natal yorum, harita ayrıntısı ve İlerletilmiş Ay modülü aynı fazı ve aynı adı verir (80 harita)', () => {
    const at = new Date('2026-12-06T12:00:00Z');
    const seen = new Set<string>();
    for (const p of profiles(80)) {
      const c = chart(p.date, p.time, p.i);
      const f = moonPhase(c, new Date(c.utc));
      const cyc = moonCycle(c, at).natal.faz;
      assert.equal(f.evre, cyc, `${p.date} ${p.time}: harita ayrıntısı ${f.evre}, İlerletilmiş Ay ${cyc}`);
      assert.equal(f.ad, lib.ilerletilmisAy!.fazAd[cyc], 'tek ad sözlüğü');
      const sec = interpretNatal(lib, c, 'ayrintili').bolumler.find((s) => s.baslik?.startsWith('Doğum Ay fazı'))!;
      assert.equal(sec.baslik, `Doğum Ay fazı · ${f.ad}`);
      assert.ok(sec.metin.includes(`${f.ad} evre`), `başlık ile metin aynı adı kullanır: ${sec.baslik} / ${sec.metin.slice(0, 60)}`);
      seen.add(f.evre);
    }
    assert.ok(seen.size >= 6, 'örneklem farklı fazları kapsar');
    // Sınırlar: 0°'dan başlayan 45° dilimler (alt sınır dahil)
    assert.deepEqual([0, 44.99, 45, 134.99, 135, 179.99, 180, 225, 315, 359.99].map(phaseOf), ['yeni-ay', 'yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'buyuyen-siskin', 'dolunay', 'kuculen-siskin', 'balzamik', 'balzamik']);
    assert.deepEqual(PHASES.map((k) => PHASE_TR[k]), Object.values(lib.ilerletilmisAy!.fazAd));
  });

  it('2 · Eşitlikte "baskın" denmez: element ve nitelik eşitliğinde eşit ağırlık dili (kısa, ayrıntılı, Genel Özet)', () => {
    let elTie = 0, moTie = 0;
    for (const p of profiles(400, 7)) {
      const c = chart(p.date, p.time, p.i);
      const e = natalEmphasis(c);
      const maxEl = Math.max(...Object.values(e.elements)), maxMo = Math.max(...Object.values(e.modalities));
      assert.deepEqual(e.dominantElements, (Object.keys(e.elements) as Array<keyof typeof e.elements>).filter((k) => e.elements[k] === maxEl));
      assert.deepEqual(e.dominantModalities, (Object.keys(e.modalities) as Array<keyof typeof e.modalities>).filter((k) => e.modalities[k] === maxMo));
      assert.equal(e.dominantElement, e.dominantElements[0]);
      if (e.dominantElements.length > 1) {
        elTie++;
        for (const d of ['kisa', 'ayrintili'] as const) {
          const t = text(interpretNatal(lib, c, d));
          assert.doesNotMatch(t, /elementi ağır basıyor|Baskın \S+ elementi|elementinin öne çıkması/, `${p.date}: element eşitliği ${e.dominantElements}`);
          for (const el of e.dominantElements) assert.match(t, new RegExp(el));
        }
      }
      if (e.dominantModalities.length > 1) {
        moTie++;
        const t = text(interpretNatal(lib, c, 'ayrintili'));
        assert.doesNotMatch(t, /(Öncü|Sabit|Değişken) burçların ağırlığı|öne çıkan (öncü|sabit|değişken) nitelik|(öncü|sabit|değişken) nitelik ağırlığı/, `${p.date}: nitelik eşitliği ${e.dominantModalities}`);
        assert.match(t, /eşit ağırlıkta|aynı ağırlığı|dengeli/);
      }
    }
    assert.ok(elTie > 0 && moTie > 0, `örneklemde eşitlik bulundu (element ${elTie}, nitelik ${moTie})`);
  });

  it('3 · Dispozitör: birden çok gezegen kendi burcundaysa ayrı son dispozitörler; "döngü/halka" yalnız gerçek döngüde', () => {
    // Birim: A→B→C→A gerçek döngü; kendi burcunda gezegen ya da karşılıklı ağırlama döngü sayılmaz
    assert.deepEqual(dispositorCycle([{ gezegen: 'mars', yonetici: 'venus' }, { gezegen: 'venus', yonetici: 'mercury' }, { gezegen: 'mercury', yonetici: 'mars' }]), ['mercury', 'venus', 'mars']);
    assert.equal(dispositorCycle([{ gezegen: 'jupiter', yonetici: 'jupiter' }, { gezegen: 'pluto', yonetici: 'pluto' }, { gezegen: 'sun', yonetici: 'jupiter' }]), null);
    assert.equal(dispositorCycle([{ gezegen: 'venus', yonetici: 'mars' }, { gezegen: 'mars', yonetici: 'venus' }]), null);
    let multi = 0;
    for (const p of profiles(300, 11)) {
      const c = chart(p.date, p.time, p.i);
      const d = dispositors(c, 'modern');
      const sec = interpretNatal(lib, c, 'ayrintili').bolumler.find((s) => s.baslik === 'Dispozitör zinciri');
      const loop = /döngü|halka/.test(sec?.metin ?? '');
      if (loop) assert.ok(dispositorCycle(d.tablo), `${p.date}: döngü metni yalnız gerçek döngüde`);
      if (!d.sonDispozitor && !d.karsilikliAgirlama.length && d.kendiBurcunda.length > 1) {
        multi++;
        assert.ok(sec && !loop, `${p.date}: ${d.kendiBurcunda} ayrı son dispozitör`);
        assert.match(sec.metin, /kendi (yönettikleri burçlarda|burçlarında)/);
      }
    }
    assert.ok(multi > 0, 'örneklemde birden çok son dispozitör bulundu');
  });

  it('4 · Saatsiz harita: "Ay\'ın burcu gün içinde değişmiş olabilir" yalnız Ay o gün gerçekten burç değiştiriyorsa', () => {
    const found = { degisir: 0, sabit: 0 };
    for (const p of profiles(60, 3)) {
      const c = chart(p.date, null, p.i);
      const r = moonDayRange(c)!;
      for (const d of ['kisa', 'ayrintili'] as const) {
        const t = text(interpretNatal(lib, c, d));
        if (r.burcDegisiyor) assert.match(t, /Ay'ın burcu da gün içinde değişmiş olabilir/);
        else {
          assert.doesNotMatch(t, /değişmiş olabilir/, `${p.date}: Ay gün boyu ${r.burclar[0]}`);
          assert.match(t, /aynı burçta kaldığı/);
        }
      }
      found[r.burcDegisiyor ? 'degisir' : 'sabit']++;
    }
    assert.ok(found.degisir > 0 && found.sabit > 0);
  });

  it('4 · Asalet bir kez: "yöneticisi olduğu" diyen burç metninden sonra asalet notu eklenmez', () => {
    const ozet = lib.summary.asalet;
    const notes = Object.values(ozet).flat().map((t) => t.split('{gezegen}')[1]!.slice(0, 25));
    for (const p of profiles(150, 5)) {
      const c = chart(p.date, p.time, p.i);
      for (const s of interpretNatal(lib, c, 'ayrintili').bolumler) {
        if (/yöneticisi olduğu|yönettiği burçta|yüceldiği/.test(s.metin.split('. ')[0]!)) {
          assert.ok(!notes.some((n) => s.metin.includes(n)), `${p.date} ${s.baslik}: asalet iki kez`);
        }
      }
    }
  });

  it('4 · Ton köprüsü: yalnız açıkça ters tonlu burç–ev çiftinde', () => {
    assert.equal(toneClash('Ciddi, ölçülü ve sonuç odaklı bir iletişim tarzı.', 'Hızlı düşünme, konuşkanlık ve öğrenme isteği.'), true);
    assert.equal(toneClash('Duyguları belli bir mesafeden gözlemleme eğilimi.', 'Sahip olduklarınıza bağlanma ve rahatlık arayışı.'), true);
    assert.equal(toneClash('Coşkulu bir ifade.', 'Coşku ve paylaşım.'), false);
    assert.equal(toneClash('Ölçülü bir dil.', 'Sessiz bir iç çalışma.'), false);
  });

  it('5 · Tekrar: kapanış cümlesi kişiden kişiye değişir; yığılma cümleleri aynı paragrafta aynen tekrar etmez; ev konusu ≥ 2 kez anlatıldıysa ev yöneticisi/Chiron kısa bağlantı kullanır', () => {
    const closings = new Set<string>();
    const X = lib.natalEk!;
    const longHouse = new Set<string>([...Object.values(X.iliskiYoneticiEv), ...Object.values(X.meslekYoneticiEv), ...Object.values(X.kironEv)]);
    for (const p of profiles(40, 13)) {
      const c = chart(p.date, p.time, p.i);
      const r = interpretNatal(lib, c, 'ayrintili');
      closings.add(r.bolumler.at(-1)!.metin);
      for (const s of r.bolumler) {
        const sentences = s.metin.split(/(?<=\.)\s+/);
        assert.equal(new Set(sentences).size, sentences.length, `${p.date} ${s.baslik}: aynı cümle bir paragrafta iki kez`);
      }
      // Ev yöneticisi / Chiron bölümlerinde uzun ev metni, o ev yorumda en çok bir kez anlatılmışsa
      const seen = new Map<number, number>();
      const planetHouse = lib.planetHouse as Record<string, Record<string, string>>;
      for (const s of r.bolumler) {
        const m = /· (\d+)\. ev$/.exec(s.baslik ?? '');
        if (!m) continue;
        const h = Number(m[1]);
        const isK97 = /^(7\. ev yöneticisi|10\. ev yöneticisi|Chiron)/.test(s.baslik ?? '');
        if (isK97 && longHouse.has(s.metin)) assert.ok((seen.get(h) ?? 0) < 2, `${p.date} ${s.baslik}: ${h}. ev zaten ${seen.get(h)} kez anlatıldı`);
        const planetTexts = Object.values(planetHouse).filter((t) => s.metin.includes(t[String(h)]!)).length;
        seen.set(h, (seen.get(h) ?? 0) + (isK97 ? 1 : planetTexts));
      }
    }
    assert.ok(closings.size >= 4, `kapanış çeşitliliği: ${closings.size}`);
  });

  it('4 · Transit: yaşam alanı cümlesi Türkçe kurallı büyük harfle başlar; İngilizcede "the transiting Sun"', () => {
    runWithLocale('en', () => {
      assert.equal(transitingEn('sun', true), 'The transiting Sun');
      assert.equal(transitingEn('moon'), 'the transiting Moon');
      assert.equal(transitingEn('mars', true), 'Transiting Mars');
    });
    assert.equal(capFirst('iletişim ve günlük çevre alanında'), 'İletişim ve günlük çevre alanında');
    assert.equal(capFirst('ışık'), 'Işık');
    assert.equal(capFirst('Transit Mars'), 'Transit Mars');
  });
});
