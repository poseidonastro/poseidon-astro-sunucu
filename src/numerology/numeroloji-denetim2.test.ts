import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

import { expression, lifePath, parseDate, parseName, personalYear, type CivilDate } from './calc.ts';
import { loadNumerologyLibrary, RELATION_TYPES } from './content.ts';
import { meaning, relationshipText } from './reading.ts';
import { numerologySummaries } from './summary.ts';
import { buildContext, loadTransformationReadingLibrary, transformationOverview, yearReading } from './transformation-reading.ts';
import { checkVedicTexts, loadVedicLibrary } from './vedic-content.ts';
import { forAge, VEDIC_ADULT_ONLY, vedicReading, vedicRelation } from './vedic-reading.ts';
import { psychicNumber } from './vedic.ts';

/**
 * Numeroloji denetimi 06.12.2026-2: kullanıcıya giden metinler, kurgusal profillerle kütüphane fonksiyonlarından üretilip taranır.
 * 1 "kaynak"/"ders" sözcüğü yok (K93) · 2 18 yaş altında yetişkin teması yok · 3 dönüşüm yılı genel yorumunda iki dal birden yok
 * · 4 Vedik ilişki metninde öngörü, etiketleme ve iş bağlamı yok · 5 yan yana yinelenen sözcük yok · 6 usta yaşam yolu
 * indirgenmiş yazılmaz · 7 eşitlikte sıklık iki kez verilmez.
 */
const lib = loadNumerologyLibrary();
const t = loadTransformationReadingLibrary();
const V = loadVedicLibrary();
const S = numerologySummaries(lib);
const TODAY: CivilDate = { year: 2026, month: 12, day: 6 };
const ageOn = (b: CivilDate, d: CivilDate) => d.year - b.year - (d.month < b.month || (d.month === b.month && d.day < b.day) ? 1 : 0);
// Kurgusal profiller (denetimdeki P1–P10 ile aynı tarihler; adlar uydurma)
const PROFILES: Array<[string, string | null]> = [
  ['1982-05-22', 'Çağla Nur Değirmenci'], ['1975-02-18', 'Şule Ay Ünsal'], ['1976-08-18', 'Gökçe Su Ünsal'], ['1986-03-13', 'Doğan Öğütçü'],
  ['1972-08-14', 'İlkay Göktürk'], ['1961-10-16', 'Ümit Su Öğütçü'], ['1969-11-19', 'Gökçe Deniz Ünsal'], ['1990-01-04', 'Ali Can'],
  ['1996-02-29', null], ['2016-01-17', 'Işıl Öykü Ilıcalı'], ['2012-07-07', 'Ece Naz Yüceer'],
];

const strings = (v: unknown): string[] => {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === 'object') return Object.values(v).flatMap(strings);
  return [];
};

/** Bir profilin numeroloji menülerinde kullanıcıya giden metinlerin tamamı (rehber dahil). */
function outputs(iso: string, name: string | null): string[] {
  const b = parseDate(iso);
  const age = ageOn(b, TODAY);
  const lp = lifePath(b);
  const n = name ? parseName(name) : null;
  const ctx = buildContext(b, lib, t);
  const other = parseDate('1975-02-18');
  return strings([
    meaning(lib, lp.value, 'Yaşam yolu', age), S.yasamYolu(lp.value, lp.master, null, age < 18),
    n ? meaning(lib, expression(n).value, 'İfade sayısı', age) : null,
    transformationOverview(ctx, TODAY.year, n), ctx.years.map((y) => yearReading(ctx, y, TODAY.year)),
    vedicReading(V, b, TODAY, age),
    RELATION_TYPES.map((tur) => [
      relationshipText(lib, lp.value, lifePath(other).value, tur),
      vedicRelation(V, psychicNumber(b).sayi, psychicNumber(other).sayi, { id: tur, ad: lib.relationTypes[tur].ad }, Math.min(age, ageOn(other, TODAY))),
    ]),
    lib.guide,
  ]);
}
const ALL = PROFILES.map(([iso, name]) => [iso, outputs(iso, name)] as const);

/** Türkçede doğal ikilemeler ("zaman zaman", "adım adım") yinelenen sözcük sayılmaz. */
const REDUPLICATION = new Set(['uzun', 'zaman', 'sık', 'tekrar', 'adım', 'ayrı', 'kolay', 'yavaş', 'teker', 'birer', 'yer', 'gün', 'ara', 'kat', 'çeşit', 'parça', 'yan', 'iç', 'tek', 'ikişer', 'azar', 'yeni']);
function duplicateWords(s: string): string[] {
  return [...s.matchAll(/(?<!\p{L})(\p{L}+)\s+(?=(\p{L}+)(?!\p{L}))/gu)]
    .filter((m) => m[1]!.toLocaleLowerCase('tr-TR') === m[2]!.toLocaleLowerCase('tr-TR') && !REDUPLICATION.has(m[1]!.toLocaleLowerCase('tr-TR')))
    .map((m) => `${m[1]} ${m[2]}`);
}

describe('Numeroloji denetimi 06.12.2026-2 · üretilen metinler', () => {
  it('bulgu 1: hiçbir metinde "kaynak" ya da "ders" sözcüğü yok', () => {
    for (const [iso, xs] of ALL) for (const s of xs) assert.doesNotMatch(s, /kayna[kğ]|(?<!\p{L})ders/iu, `${iso}: ${s.slice(0, 120)}`);
  });

  it('bulgu 5: yan yana yinelenen sözcük yok ("eğilimi eğilimi"); denetim kendini sınar', () => {
    assert.deepEqual(duplicateWords('kalıcı olanı arama eğilimi eğilimi yeni bir alan'), ['eğilimi eğilimi']);
    assert.deepEqual(duplicateWords('Zaman zaman, adım adım ve tekrar tekrar.'), []);
    for (const [iso, xs] of ALL) for (const s of xs) assert.deepEqual(duplicateWords(s), [], `${iso}: ${s.slice(0, 160)}`);
  });

  it('bulgu 3: dönüşüm yılı genel yorumunda kişisel yıl ve zirve dalı hesaplanan değere göre seçilir; iki dal birden yazılmaz', () => {
    const B = t.common.yilGenelBag as Record<string, string>;
    let ayni = 0, farkli = 0, zAyni = 0;
    for (const [iso] of PROFILES) {
      const b = parseDate(iso);
      const ctx = buildContext(b, lib, t);
      for (const ty of ctx.years) {
        const r = yearReading(ctx, ty, TODAY.year);
        const g = r.sections.find((s) => s.id === 'genel-yorum')!.paragraflar.join(' ');
        assert.doesNotMatch(g, /aynı yön\p{L}* (göster|bak)\p{L}*[^.]*farklı yön|farklı yön\p{L}* (göster|bak)\p{L}*dığında ise/u, `${iso} ${ty.year}`);
        const py = personalYear(b, ty.year).value;
        assert.ok(g.includes(py === ty.number ? B.kisiselAyni! : B.kisiselFarkli!), `${iso} ${ty.year}: kişisel yıl dalı`);
        if (py === ty.number) ayni++; else farkli++;
        if (r.pinnacle.value === ty.number) { zAyni++; assert.match(g, new RegExp(`zirve sayınız da ${ty.number} olduğu için`)); }
        else assert.match(g, new RegExp(`zirve sayınız ${r.pinnacle.value}, yılın sayısı ise ${ty.number} olduğu için`));
      }
    }
    assert.ok(ayni > 0 && farkli > 0 && zAyni > 0, 'örnekler iki dalı da kapsar');
  });

  it('bulgu 6: usta yaşam yolu (11) dönüşüm yılı metninde indirgenmiş (2) yazılmaz', () => {
    const b = parseDate('1982-05-22');
    assert.equal(lifePath(b).value, 11);
    const ctx = buildContext(b, lib, t);
    for (const ty of ctx.years) {
      const all = yearReading(ctx, ty, TODAY.year).sections.flatMap((s) => s.paragraflar).join(' ');
      assert.doesNotMatch(all, /Yaşam yolu sayınız 2(?!\d)/, `${ty.year}`);
      assert.match(all, /Yaşam yolu sayınız 11 ile bu yılın sayısı/);
    }
  });

  it('bulgu 7: eşit sıklıkta iki sayı için sıklık "her biri N kez" ile bir kez verilir; farklı sıklıkta parantez kalır', () => {
    const p1 = transformationOverview(buildContext(parseDate('1982-05-22'), lib, t), TODAY.year, null).repeats.paragraflar.join('\n');
    assert.match(p1, /4 ve 8 sayıları dönüşüm yıllarınızda eşit sıklıkta, her biri 4 kez görülür/);
    assert.match(p1, /4 ve 8 sayıları dönüşüm yıllarınızda birlikte öne çıkar\./);
    assert.doesNotMatch(p1, /\((\d+) ve \1 kez\)/);
    const p5 = transformationOverview(buildContext(parseDate('1972-08-14'), lib, t), TODAY.year, null).repeats.paragraflar.join('\n');
    assert.match(p5, /birlikte öne çıkar \(11 ve 10 kez\)/);
  });

  it('bulgu 2: 18 yaş altında iş yaşamı, duygusal ilişki ve büyük taahhüt metni yok; yetişkinde iş yaşamı metni sürer', () => {
    for (const iso of ['2016-01-17', '2012-07-07']) {
      const b = parseDate(iso);
      const age = ageOn(b, TODAY);
      assert.ok(age < 18);
      for (const n of [lifePath(b).value, 1, 5, 8, 9, 11, 22, 33]) {
        const m = meaning(lib, n, 'Yaşam yolu', age);
        assert.equal(m.isBaslik, 'Okulda ve oyunda');
        assert.match(m.is, /^Okulda ve oyunda /);
        assert.doesNotMatch(strings(S.yasamYolu(n, n > 9, null, true)).join(' '), /[iİ]ş yaşamı/u);
      }
      for (const s of strings(vedicReading(V, b, TODAY, age))) {
        assert.doesNotMatch(s, VEDIC_ADULT_ONLY, s);
        assert.doesNotMatch(s, /duygusal ilişki|taahhüt|[iİ]ş yaşamı|[iİ]ş hayatı|[iİ]ş fırsat|terfi|ticaret/iu, s);
      }
    }
    // Bütün doğum günleri için (çocuk): Vedik metinlerde yetişkin teması kalmaz, metin boşalmaz
    for (let day = 1; day <= 31; day++) {
      const b = { year: 2015, month: 3, day };
      for (const s of strings(vedicReading(V, b, TODAY, ageOn(b, TODAY)))) {
        assert.doesNotMatch(s, /duygusal ilişki|taahhüt|[iİ]ş yaşamı|[iİ]ş fırsat/iu, `${day}: ${s}`);
      }
    }
    const adult = meaning(lib, 8, 'Yaşam yolu', 44);
    assert.equal(adult.isBaslik, 'İş yaşamında');
    assert.match(adult.is, /^İş yaşamında /);
    assert.match(strings(S.yasamYolu(8, false, null, false)).join(' '), /[iİ]ş yaşamı/u);
    // "İ" büyük harfli cümle de süzülür (Unicode i bayrağı İ/i katlamaz)
    assert.equal(forAge('İş yaşamında yönetme eğilimi belirgindir. Merak ve oyun öne çıkar.', 10), 'Merak ve oyun öne çıkar.');
    assert.equal(forAge('Duygusal ilişkilerde sabır. Büyük taahhütleri ertelemek. Oyun.', 10), 'Oyun.');
  });

  it('bulgu 4: Vedik ilişki metinleri (9 × 9) her türde gösterilir: öngörü, etiketleme ve yalnız iş bağlamı yok; desen kendini sınar', () => {
    for (const [x, y] of [['1', '2'], ['5', '7'], ['4', '9']] as const) assert.deepEqual(checkVedicTexts({ sayilar: { [x]: { iliskiler: { [y]: V.sayilar[x]!.iliskiler[y]! } } } }), []);
    const bad = (s: string) => checkVedicTexts({ sayilar: { '1': { iliskiler: { '2': s } } } }).length > 0;
    for (const s of ['Zamanla aranızda kayıtsızlık doğabilir.', 'İkiniz de çalışkansınız.', 'Toplum yararına çalışmalarda verimli olabilir.',
      'Ortak işlerde fayda size akar.', 'Bu bağ uzun vadede zorlanabilir.', 'Siz disiplinlisiniz.', 'İyi bir ekip olursunuz.']) assert.ok(bad(s), s);
    for (const s of ['Ortak uğraşlarda dengeyi gözetmek iyi gelebilir.', 'Güneş ile Jüpiter dost sayılır.', 'Zor zamanlarda sabır öne çıkar.']) assert.ok(!bad(s), s);
    for (const [iso, xs] of ALL) for (const s of xs) assert.doesNotMatch(s, /kayıtsızlık doğabilir|İkiniz de çalışkan|Toplum yararına çalışmalarda/u, iso);
  });
});

/** Bulgu 1: içerik kütüphanesi ve mobil numeroloji ekranlarında kullanıcıya görünen "kaynak" sözcüğü yok (iç alanlar hariç). */
describe('Numeroloji denetimi 06.12.2026-2 · "kaynak" sözcüğü (K93)', () => {
  const root = resolve(import.meta.dirname, '../../..');
  const files = (dir: string, ext: RegExp): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(n) ? [p] : [];
  });
  /** İç alanlar kullanıcıya gösterilmez: kaynak (belge kaydı), dayanak (bilgi tabanı alanları), aciklama (dosya notu). */
  const userStrings = (v: unknown): string[] => {
    if (typeof v === 'string') return [v];
    if (Array.isArray(v)) return v.flatMap(userStrings);
    if (v && typeof v === 'object') return Object.entries(v).filter(([k]) => !['kaynak', 'dayanak', 'aciklama'].includes(k)).flatMap(([, x]) => userStrings(x));
    return [];
  };
  const KAYNAK = /kayna[kğ]/iu;
  it('içerik kütüphanesi (iç bilgi tabanı kaynak/ klasörü hariç)', () => {
    const bad: string[] = [];
    for (const f of files(join(root, 'backend/content/numeroloji'), /\.json$/).filter((f) => !/[\\/]numeroloji[\\/]kaynak[\\/]/.test(f))) {
      // {kaynak} gibi yer tutucular kod değişkenidir (değeri "Yaşam yolu" vb.); metin değildir
      for (const s of userStrings(JSON.parse(readFileSync(f, 'utf8'))).map((x) => x.replace(/\{\w+\}/g, ''))) if (KAYNAK.test(s)) bad.push(`${f.split(/[\\/]/).at(-1)}: ${s.slice(0, 120)}`);
    }
    assert.deepEqual(bad, []);
  });
  it('mobil numeroloji ekranlarındaki sabit metinler', () => {
    const bad: string[] = [];
    for (const f of files(join(root, 'mobile/src/components/numerology'), /\.tsx?$/)) {
      if (/\.test\./.test(f)) continue;
      const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
        // Kod tanımlayıcıları (u.kaynak, { kaynak: … }) ekrana yazılmaz; yalnız sabit metinler taranır
        .replace(/\.kaynak(?!\p{L})|(?<!\p{L})kaynak\s*(?=:)/gu, '');
      for (const m of src.matchAll(/'([^'\n]*)'|`([^`]*)`|"([^"\n]*)"|>([^<>{}\n]+)</g)) {
        const s = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
        if (KAYNAK.test(s)) bad.push(`${f.split(/[\\/]/).at(-1)}: ${s.slice(0, 120)}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});
