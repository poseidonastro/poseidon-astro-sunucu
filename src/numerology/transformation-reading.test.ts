import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { coreNumbers, lifePath, parseDate, parseName, reduce } from './calc.ts';
import { loadNumerologyLibrary } from './content.ts';
import { FORBIDDEN, checkEntryText } from './transformation-content.ts';
import { buildContext, loadTransformationReadingLibrary, transformationOverview, YEAR_HEADINGS, yearReading } from './transformation-reading.ts';
import { transformationYears } from './transformation.ts';

/** Dönüşüm Yılları DY2: kural tabanlı yorum kapsam ve kalite testleri (talimat §20, §21, §24–§27, §34; K93, K94). */
const lib = loadNumerologyLibrary();
const t = loadTransformationReadingLibrary();
const PROFILES = ['1976-12-02', '1990-05-17', '1985-11-29', '2001-02-03', '1996-02-29', '1958-07-22', '2015-09-09'];
const NOW = 2026;

describe('Dönüşüm Yılları · içerik kütüphanesi', () => {
  it('9 sayı dosyası şemaya uyar; yasaklı ifade ve tekrar eden cümle yok', () => {
    for (let n = 1; n <= 9; n++) assert.deepEqual(checkEntryText(t.entries[n]!), [], `n${n}.json`);
  });
  it('sayılar arasında aynı cümle tekrar etmez (menüler arası kopya yasağı, §32)', () => {
    const seen = new Map<string, number>();
    for (let n = 1; n <= 9; n++) {
      for (const s of JSON.stringify({ ...t.entries[n], kaynak: undefined }).split(/(?<=[.!?])\s+/).filter((x) => x.split(' ').length >= 8)) {
        const k = s.toLocaleLowerCase('tr-TR');
        assert.ok(!seen.has(k) || seen.get(k) === n, `n${seen.get(k)} ve n${n} aynı cümle: ${s.slice(0, 80)}`);
        seen.set(k, n);
      }
    }
  });
});

describe('Dönüşüm Yılları · yıl yorumu', () => {
  it('her profilin her yılında 17 başlık dolu, yer tutucu kalmaz, yasaklı ifade yok, uzunluk hedefleri', () => {
    for (const iso of PROFILES) {
      const b = parseDate(iso);
      const ctx = buildContext(b, lib, t);
      for (const ty of transformationYears(b).years) {
        const r = yearReading(ctx, ty, NOW);
        assert.equal(r.sections.length, 17);
        assert.deepEqual(r.sections.map((s) => s.id), YEAR_HEADINGS.map(([id]) => id));
        for (const n of r.notes) { assert.ok(!/\{\w+\}/.test(n), n); for (const [re, why] of FORBIDDEN) assert.ok(!re.test(n), `${why} → ${n}`); }
        for (const s of r.sections) {
          assert.ok(s.paragraflar.length > 0 && s.paragraflar.every((p) => p.trim().length > 20), `${iso} ${ty.year} ${s.id} boş`);
          for (const p of s.paragraflar) {
            assert.ok(!/\{\w+\}/.test(p), `${iso} ${ty.year} ${s.id} yer tutucu: ${p.match(/\{\w+\}/)?.[0]}`);
            for (const [re, why] of FORBIDDEN) assert.ok(!re.test(p), `${iso} ${ty.year} ${s.id}: ${why} → ${p.match(re)?.[0]}`);
          }
        }
        // §21: ana analiz 1.000–1.500, yılın Genel Yorumu 500–750 kelime
        assert.ok(r.words.main >= 1000 && r.words.main <= 1500, `${iso} ${ty.year} ana analiz ${r.words.main} kelime`);
        assert.ok(r.words.general >= 500 && r.words.general <= 750, `${iso} ${ty.year} genel yorum ${r.words.general} kelime`);
      }
    }
  });

  it('yaşa uygunluk: çocukluk yıllarında evlilik, yatırım, iş değişikliği gibi yetişkin temaları geçmez; başlıklar yaşa göre', () => {
    const b = parseDate('2015-09-09');
    const ctx = buildContext(b, lib, t);
    const child = transformationYears(b).years.filter((y) => y.age <= 12);
    assert.ok(child.length > 0);
    for (const ty of child) {
      const r = yearReading(ctx, ty, NOW);
      const text = r.sections.filter((s) => !['yasam-yolu', 'kisisel-yil', 'dongu', 'genel-yorum'].includes(s.id)).flatMap((s) => s.paragraflar).join(' ');
      assert.ok(!/evlilik|evlen|yatırım|iş değiş|maaş|kariyer basamak/iu.test(text), `${ty.year}: ${text.match(/evlilik|evlen|yatırım|iş değiş|maaş|kariyer basamak/iu)?.[0]}`);
      assert.equal(r.sections.find((s) => s.id === 'kariyer')!.baslik, 'Öğrenme, Okul ve Merak');
    }
  });

  it('hesap değerleri metne doğru yansır: yaş, sayı, bileşik, yaşam yolu, kişisel yıl, zirve', () => {
    const b = parseDate('1976-12-02');
    const ctx = buildContext(b, lib, t);
    const y1986 = transformationYears(b).years[0]!;
    const r = yearReading(ctx, y1986, NOW);
    const all = [...r.notes, ...r.sections.flatMap((s) => s.paragraflar)].join(' ');
    assert.match(all, /1986 yılı, 10 yaşını doldurduğunuz/);
    assert.match(all, /rakam toplamı 24; tek basamağa indirgendiğinde 6/);
    assert.match(r.sections.find((s) => s.id === 'kisisel-yil')!.paragraflar.join(' '), new RegExp(`kişisel yıl sayınız ${r.personalYear}`));
    assert.match(r.sections.find((s) => s.id === 'dongu')!.paragraflar.join(' '), new RegExp(`${r.pinnacle.index}\\. zirve`));
    const lp = lifePath(b).value;
    assert.match(r.sections.find((s) => s.id === 'yasam-yolu')!.paragraflar.join(' '), new RegExp(`${lp > 9 ? reduce(lp, false) : lp}`));
    // Gelecek yıl: tahmin dili yok, zaman notu
    const fut = yearReading(ctx, transformationYears(b).years.find((y) => y.year > NOW)!, NOW);
    assert.match(fut.notes.join(' '), /ne olacağını söylemez/);
  });

  it('deterministik: aynı profil + aynı yıl → aynı metin', () => {
    const b = parseDate('1990-05-17');
    const ty = transformationYears(b).years[2]!;
    assert.deepEqual(yearReading(buildContext(b, lib, t), ty, NOW), yearReading(buildContext(b, lib, t), ty, NOW));
  });
});

describe('Dönüşüm Yılları · genel görünüm ve Genel Yorum', () => {
  it('§27 başlıkları; tekrarlar ve bağlantılar; çekirdek sayıların tamamı Genel Yorum\'da geçer', () => {
    const b = parseDate('1976-12-02');
    const name = parseName('Ayşe Gül');
    const o = transformationOverview(buildContext(b, lib, t), NOW, name);
    assert.equal(o.previous, 2022);
    assert.equal(o.next, 2028);
    assert.equal(o.current, null);
    const ids = o.general.map((s) => s.id);
    for (const id of ['tema', 'tekrar', 'kariyer', 'finans', 'ask', 'aile', 'guclu', 'golge', 'gelecek', 'sonraki', 'rehber']) assert.ok(ids.includes(id), id);
    assert.ok(ids.some((id) => id.startsWith('evre-')));
    const text = o.general.flatMap((s) => s.paragraflar).join(' ');
    for (const k of coreNumbers(b, name)) assert.ok(text.includes(String(k.result.value)), `${k.label} ${k.result.value} Genel Yorum'da yok`);
    // Tekrarlanan 3 ve 6 birlikte yorumlanır (§24)
    assert.match(o.repeats.paragraflar.join(' '), /(3 ve 6|6 ve 3) sayıları dönüşüm yıllarınızda birlikte/);
    for (const p of [...text.split(/\n/), ...o.repeats.paragraflar, ...o.connections]) {
      assert.ok(!/\{\w+\}/.test(p), p.match(/\{\w+\}/)?.[0] ?? '');
      for (const [re, why] of FORBIDDEN) assert.ok(!re.test(p), `${why} → ${p.match(re)?.[0]}`);
    }
  });

  it('ad girilmezse isim sayıları için açıklama; usta/karmik göstergeler varsa ayrı bölüm', () => {
    const o = transformationOverview(buildContext(parseDate('1990-05-17'), lib, t), NOW, null);
    assert.match(o.general[0]!.paragraflar.join(' '), /Doğum adı girilmediği için/);
    // 17.05.1990 → yaşam yolu 14/5 karmik
    assert.ok(o.general.some((s) => s.id === 'usta-karmik' && /14\/5/.test(s.paragraflar.join(' '))));
  });
});

describe('Dönüşüm Yılları · genel görünüm uzunlukları (§21)', () => {
  it('tekrarlar 500–800 (en az iki tekrarlanan sayı varsa; tek sayıda yapay uzatma yok), bağlantılar 400–600, Genel Yorum 1.000–1.500', () => {
    for (const nm of [null, 'Ayşe Gül']) {
      for (const iso of [...PROFILES, '1944-01-31', '1999-12-31', '1929-11-29']) {
        const o = transformationOverview(buildContext(parseDate(iso), lib, t), NOW, nm ? parseName(nm) : null);
        const rep = o.repeats.numbers.filter((x) => x.count > 1).length;
        if (rep >= 2) assert.ok(o.words.repeats >= 500 && o.words.repeats <= 800, `${iso} tekrar ${o.words.repeats}`);
        else assert.ok(o.words.repeats >= 250 && o.words.repeats <= 800, `${iso} tekrar ${o.words.repeats}`);
        assert.ok(o.words.connections >= 400 && o.words.connections <= 600, `${iso} bağlantı ${o.words.connections}`);
        assert.ok(o.words.general >= 1000 && o.words.general <= 1500, `${iso} genel ${o.words.general}`);
        for (const p of [...o.repeats.paragraflar, ...o.connections, ...o.general.flatMap((s) => s.paragraflar)]) {
          assert.ok(!/\{\w+\}/.test(p), `${iso} yer tutucu ${p.match(/\{\w+\}/)?.[0] ?? ''}`);
          for (const [re, why] of FORBIDDEN) assert.ok(!re.test(p), `${iso} ${why} → ${p.match(re)?.[0] ?? ''}`);
        }
      }
    }
  });
});

describe('Dönüşüm Yılları · tekrar eden metin yok (talimat §19; denetçi bulgusu 28.11.2026)', () => {
  const MAIN = new Set(['ana-tema', 'genel-donem', 'degisim', 'kisilik', 'kariyer', 'finans', 'ask', 'aile', 'icsel', 'guclu', 'golge', 'gelisim']);
  const sentences = (ps: readonly string[]) => new Set(ps.flatMap((p) => p.split(/(?<=[.!?])\s+/)).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 6));
  const overlap = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.max(1, Math.min(a.size, b.size)); };
  const PROF = [...PROFILES, '1944-01-31', '1999-12-31', '1929-11-29', '1960-03-03', '1972-06-15', '1981-10-10'];

  it('aynı sayı + aynı yaş evresindeki iki yıl: ana başlıklarda ortak cümle < %40, bütün metinde < %55 (4. görünüm dahil)', () => {
    let pairs = 0, fourth = 0;
    for (const iso of PROF) {
      const b = parseDate(iso);
      const ctx = buildContext(b, lib, t);
      const rs = transformationYears(b).years.map((ty) => yearReading(ctx, ty, NOW));
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i]!, c = rs[j]!;
        if (a.number !== c.number || a.band !== c.band) continue;
        pairs++;
        const occA = rs.slice(0, i).filter((x) => x.number === a.number && x.band === a.band).length;
        const occC = rs.slice(0, j).filter((x) => x.number === c.number && x.band === c.band).length;
        if (occA === 0 && occC === 3) fourth++;
        const mainA = sentences(a.sections.filter((x) => MAIN.has(x.id)).flatMap((x) => x.paragraflar));
        const mainC = sentences(c.sections.filter((x) => MAIN.has(x.id)).flatMap((x) => x.paragraflar));
        const allA = sentences([...a.notes, ...a.sections.flatMap((x) => x.paragraflar)]);
        const allC = sentences([...c.notes, ...c.sections.flatMap((x) => x.paragraflar)]);
        assert.ok(overlap(mainA, mainC) < 0.4, `${iso} ${a.year}/${c.year} (sayı ${a.number}, ${a.band}, görünüm ${occA + 1}/${occC + 1}) ana başlık ortak oranı ${overlap(mainA, mainC).toFixed(2)}`);
        assert.ok(overlap(allA, allC) < 0.55, `${iso} ${a.year}/${c.year} bütün metin ortak oranı ${overlap(allA, allC).toFixed(2)}`);
        // Kişisel Yıl bölümü yıla özgü cümle içerir (birebir aynı değil)
        const kyA = a.sections.find((x) => x.id === 'kisisel-yil')!.paragraflar.join(' '), kyC = c.sections.find((x) => x.id === 'kisisel-yil')!.paragraflar.join(' ');
        assert.notEqual(kyA, kyC);
      }
    }
    assert.ok(pairs > 20, `karşılaştırılan çift sayısı ${pairs}`);
    assert.ok(fourth > 0, 'en az bir profilde 4. görünüm çifti denetlendi');
  });

  it('denetim #21: genel görünümde Genel Yorum, Tekrarlanan Sayılar ve Bağlantılar paragraflarını yinelemez', () => {
    for (const iso of PROF) for (const nm of [null, 'Ayşe Gül']) {
      const o = transformationOverview(buildContext(parseDate(iso), lib, t), NOW, nm ? parseName(nm) : null);
      const other = sentences([...o.repeats.paragraflar, ...o.connections]);
      for (const x of sentences(o.general.flatMap((s) => s.paragraflar))) assert.ok(!other.has(x), `${iso}: Genel Yorum'da yinelenen cümle: ${x.slice(0, 90)}`);
    }
  });

  it('denetim #21: cümle içine yerleşen alanlar küçük harfle başlar, denge tek biçimde; iç içe "arasında" ve küçük harfli cümle başı yok', () => {
    for (let n = 1; n <= 9; n++) {
      const e = t.entries[n]!;
      for (const k of ['temaOzu', 'katki', 'denge'] as const) assert.match(e[k], /^[a-zçğıöşü]/u, `n${n}.${k}: ${e[k]}`);
      assert.doesNotMatch(e.denge, /arasında|(?<!\p{L})ölçü|(?<!\p{L})denge(?!\p{L})/u, `n${n}.denge tek biçim (eğilim listesi): ${e.denge}`);
    }
    for (const iso of PROF) {
      const b = parseDate(iso);
      const ctx = buildContext(b, lib, t);
      const o = transformationOverview(ctx, NOW, null);
      const texts = [...transformationYears(b).years.flatMap((ty) => yearReading(ctx, ty, NOW).sections.flatMap((s) => s.paragraflar)), ...o.repeats.paragraflar, ...o.connections, ...o.general.flatMap((s) => s.paragraflar)];
      // "3. zirve" gibi sıra sayısındaki nokta cümle sonu değildir
      for (const p of texts) for (const s of p.split(/(?<=\D[.!?])\s+/)) {
        assert.doesNotMatch(s, /arasında[^.;]*arasında/u, `${iso}: iç içe "arasında": ${s.slice(0, 120)}`);
        assert.doesNotMatch(s, /^[a-zçğıöşü]/u, `${iso}: küçük harfle başlayan cümle: ${s.slice(0, 90)}`);
      }
    }
  });

  it('bir okuma içinde aynı cümle iki kez geçmez', () => {
    for (const iso of PROF) {
      const b = parseDate(iso);
      const ctx = buildContext(b, lib, t);
      for (const ty of transformationYears(b).years) {
        const r = yearReading(ctx, ty, NOW);
        const seen = new Set<string>();
        for (const x of [...r.notes, ...r.sections.flatMap((s) => s.paragraflar)].flatMap((p) => p.split(/(?<=[.!?])\s+/)).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 6)) {
          assert.ok(!seen.has(x), `${iso} ${ty.year}: tekrar eden cümle: ${x.slice(0, 90)}`);
          seen.add(x);
        }
      }
    }
  });
});

describe('Dönüşüm Yılları · denetim 06.12.2026 (birleştirme ve dil)', () => {
  it('eşit sıklıkta sayılar keyfi düşürülmez; "en sık iki sayı" cümleleri eşitlikte yazılmaz (P4: 1, 2, 4, 7, 8 dörder kez)', () => {
    const o = transformationOverview(buildContext({ year: 1986, month: 3, day: 13 }, lib, t), NOW, null);
    const top = o.repeats.numbers.filter((x) => x.count === o.repeats.numbers[0]!.count).map((x) => x.number);
    assert.ok(top.length >= 3, 'örnek profilde en sık sayılar eşit');
    const ps = o.repeats.paragraflar.join('\n');
    assert.match(ps, new RegExp(`${top.slice(0, -1).join(', ')} ve ${top.at(-1)} sayıları dönüşüm yıllarınızda eşit sıklıkta`));
    assert.doesNotMatch(ps, /En sık görülen dönüşüm sayınız|birlikte öne çıkar \(\d+ ve \d+ kez\)|en sık görülen iki sayıdan/);
    const ozet = o.general.find((s) => s.id === 'tekrar')!.paragraflar[0]!;
    for (const n of top) assert.ok(new RegExp(String.raw`(?<!\d)${n} \(\d+ kez\)`).test(ozet), `genel özette ${n} anılır`);
  });

  it('aynı karmik sayı iki çekirdek sayıda: bir kez yazılır, kaynaklar birlikte anılır', () => {
    const o = transformationOverview(buildContext({ year: 1986, month: 3, day: 13 }, lib, t), NOW, parseName('Doğan Öğütçü'));
    const k = o.general.find((s) => s.id === 'usta-karmik')!.paragraflar.join(' ');
    assert.match(k, /Yaşam yolu ve doğum günü 13\/4/);
    assert.equal(k.match(/13\/4/g)!.length, 1);
  });

  it('yıl sayısı zirve sayısıyla aynıysa tema kendine eklenmez; zirve tek sözlükle anılır; "mücadele" değil "zorluk"', () => {
    const birth = { year: 2016, month: 1, day: 17 };
    const ctx = buildContext(birth, lib, t);
    const ty = transformationYears(birth).years.find((y) => y.year === 2034)!;
    const r = yearReading(ctx, ty, NOW);
    assert.equal(r.number, r.pinnacle.value, 'örnek: yıl sayısı = zirve sayısı (9)');
    const d = r.sections.find((s) => s.id === 'dongu')!;
    assert.equal(d.baslik, 'Zirve ve Zorluk Döngüleriyle İlişkisi');
    const p = d.paragraflar.join(' ');
    assert.match(p, /bu yılın sayısı da zirve sayınız gibi 9 olduğu için/);
    assert.doesNotMatch(p, /temaları, zirvenin .* temalarıyla/);
    for (const b of PROFILES) {
      const c = buildContext(parseDate(b), lib, t);
      const o = transformationOverview(c, NOW, null);
      const all = JSON.stringify(o) + JSON.stringify(c.years.map((y) => yearReading(c, y, NOW)));
      assert.doesNotMatch(all, /mücadele sayı|Mücadele Döngü|mücadele dönem|; mücadele \d/, b);
      // Bir sayının adı (sayilar.json) ve dönüşüm tema öbeği aynı cümlede yan yana verilmez ("6 (Denge ve sorumluluk) … kalp ile akıl")
      assert.doesNotMatch(all, /Zirve sayınız \d+ \(|yaşam yolu sayınız \d+ \(|\d+ sayısı \([A-ZÇĞİÖŞÜ]/u, b);
    }
  });

  it('hesap ve yöntem dili yorumda yok; yıl ile "de" eki sabit yazılmaz', () => {
    for (const b of PROFILES) {
      const c = buildContext(parseDate(b), lib, t);
      const all = JSON.stringify(transformationOverview(c, NOW, null)) + JSON.stringify(c.years.map((y) => yearReading(c, y, NOW)));
      assert.doesNotMatch(all, /aritmetiğ|yıl rakamlarını toplayarak|İndirgeme zinciri/u, b);
      assert.doesNotMatch(all, /\d{4} (de|da) \d/u, b);
    }
    // Ardışık iki dönüşüm yılı aynı sayıyı taşıyorsa geçiş notu yılın ekini doğru kurar
    for (let y = 1940; y < 2020; y++) {
      const birth = { year: y, month: 6, day: 15 };
      const ys = transformationYears(birth).years;
      const i = ys.findIndex((x, j) => j > 0 && x.number === ys[j - 1]!.number);
      if (i < 0) continue;
      const note = yearReading(buildContext(birth, lib, t), ys[i]!, NOW).notes[2]!;
      assert.match(note, new RegExp(`${ys[i]!.number} sayısı bir önceki dönüşüm yılınızda, ${ys[i - 1]!.year} yılında da görüldüğü için`));
      return;
    }
    assert.fail('ardışık aynı sayılı örnek bulunamadı');
  });
});
