import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { checkSummary, sharedSentences } from '../interpretation/summary-checks.ts';
import { birthdayNumber, digitMatrix, expression, lifeCycles, lifePath, parseName, personality, personalDay, personalMonth, personalYear, soulUrge, universalDay, type CivilDate } from './calc.ts';
import { loadNumerologyLibrary } from './content.ts';
import { challengeText, entry, meaning, numberText, personalityText, pinnacleText, relationshipText, resultView, soulText, themeText, yearText } from './reading.ts';
import { numerologySummaries } from './summary.ts';

/** Genel Özet · Numeroloji Merkezi (talimat: Tüm modüllerde Genel Özet standardı). Kurgusal tarih ve adlar. */
const lib = loadNumerologyLibrary();
const S = numerologySummaries(lib);
const BIRTHS: CivilDate[] = [
  { year: 1990, month: 5, day: 17 }, { year: 1984, month: 2, day: 21 }, { year: 1975, month: 11, day: 3 }, { year: 2001, month: 8, day: 29 },
  { year: 1996, month: 7, day: 8 }, { year: 1962, month: 1, day: 12 }, { year: 1988, month: 11, day: 29 }, { year: 1979, month: 9, day: 9 },
  { year: 1993, month: 3, day: 4 }, { year: 2004, month: 12, day: 25 }, { year: 1970, month: 6, day: 16 }, { year: 1999, month: 10, day: 19 },
];
const NAMES = ['Deniz Yılmaz', 'Ayşe Nur Kaya', 'Mehmet Can Demir', 'Elif Şahin', 'Burak Öztürk', 'Zeynep Arslan', 'Can Aydın', 'Selin Çelik', 'Ece Doğan', 'Kerem Yıldız', 'Irmak Koç', 'Umut Kurt'];
const TODAY: CivilDate = { year: 2026, month: 11, day: 24 };
const meaningText = (m: ReturnType<typeof meaning>) => [m.baslik, m.genel, ...m.guclu, ...m.gelisim, m.iliski, m.is, m.soru];
const viewText = (r: ReturnType<typeof resultView>) => [String(r.deger), ...(r.karmik ? [r.karmik.ad, r.karmik.metin] : [])];
const words = (ps: readonly string[]) => ps.join(' ').split(/\s+/).length;

describe('Genel Özet · Numeroloji', () => {
  it('menü özetleri sayfaya dayanır; madde, puan, kalıp cümle yok; tek yorumlu sayfada özet yok', () => {
    const all: Record<string, string[][]> = {};
    // Matris ve Özel Tarih sayfalarında yorum sayısı az (içerik sınırlı; kelime doldurulmaz)
    const MINS: Record<string, number> = { matris: 60, tarih: 55, ozel: 40 };
    const check = (menu: string, g: { paragraflar: readonly string[] } | null, src: string[], min = MINS[menu] ?? 70) => {
      if (!g) return;
      assert.deepEqual(checkSummary(g.paragraflar, src, { min, allowDigits: true }), [], `${menu}: ${g.paragraflar.join(' ')}`);
      // Denetçi G2: art arda iki cümle aynı fiille bitmez
      for (const p of g.paragraflar) {
        const ends = p.split(/(?<=[.!?])\s+/).map((x) => { const w = x.replace(/[.!?]$/, '').split(/\s+/); return /^(ediyor|oluyor|yapıyor|getiriyor)$/.test(w.at(-1)!) ? w.slice(-2).join(' ') : w.at(-1); });
        ends.forEach((e, j) => { assert.ok(j === 0 || e !== ends[j - 1], `${menu}: "${e}" art arda → ${p}`); });
      }
      (all[menu] ??= []).push([...g.paragraflar]);
    };
    BIRTHS.forEach((b, i) => {
      const lp = lifePath(b);
      check('yasamYolu', S.yasamYolu(lp.value, lp.master, resultView(lib, lp).karmik?.ad ?? null), [...meaningText(meaning(lib, lp.value, 'Yaşam yolu')), ...viewText(resultView(lib, lp))]);

      const nm = parseName(NAMES[i]!), cur = parseName(NAMES[(i + 3) % NAMES.length]!);
      const ex = expression(nm), so = soulUrge(nm), pe = personality(nm), gx = expression(cur);
      const nameSrc = [...meaningText(meaning(lib, ex.value, 'İfade sayısı')), soulText(lib, so.value), personalityText(lib, pe.value), `Güncel ad ${gx.value}`, ...meaningText(meaning(lib, gx.value, 'İfade sayısı'))];
      check('isim', S.isim({ ifade: ex.value, ruh: so.value, kisilik: pe.value, guncel: gx.value }), nameSrc);
      check('ruh', S.ruh({ ruh: so.value, kisilik: pe.value, ifade: ex.value }), [soulText(lib, so.value), personalityText(lib, pe.value), `İfade sayısı ${ex.value}`]);

      const d = { year: TODAY.year + (i % 3), month: 1 + i, day: 3 + i };
      const py = personalYear(b, d.year), pm = personalMonth(b, d.year, d.month), pd = personalDay(b, d), nx = personalYear(b, d.year + 1);
      check('donem', S.donem({ yil: d.year, py: py.value, pm: pm.value, pd: pd.value, next: nx.value }), [yearText(lib, d.year, py.value), themeText(lib, pm.value), themeText(lib, pd.value), `${d.year + 1} ${nx.value}`, String(pm.value), String(pd.value)]);

      const b2 = BIRTHS[(i + 5) % BIRTHS.length]!, l2 = lifePath(b2);
      const rel = relationshipText(lib, lp.value, l2.value, (['romantik', 'evlilik', 'arkadaslik', 'aile', 'is'] as const)[i % 5]!);
      check('iliski', S.iliski({ e1: 'Ben', e2: 'Partner', a: lp.value, b: l2.value, tur: rel.tur.ad }), ['Ben', 'Partner', String(lp.value), String(l2.value), rel.tur.ad, rel.genel, rel.tur_metni, ...rel.ortakGucluTemalar, ...rel.farkliliklarVeGelisim]);

      const c = lifeCycles(b);
      const cSrc = c.periods.flatMap((x) => [`${x.index}. dönem ${x.fromYear}–${x.toYear ?? ''}`, pinnacleText(lib, x.index, x.pinnacle.value), String(x.challenge.value), challengeText(lib, x.challenge.value)]);
      check('donguler', S.donguler({ yil: TODAY.year, donemler: c.periods.map((x) => ({ no: x.index, yilBaslangic: x.fromYear, yilBitis: x.toYear, zirve: x.pinnacle.value, zorluk: x.challenge.value })) }), cSrc);

      const m = digitMatrix(b);
      check('matris', S.matris({ sayilar: m.counts, eksik: m.missing, seed: `${b.year}` }), [...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => numberText(lib, n)), ...m.digits.map(String)]);

      const u = universalDay(d);
      // Özel Tarih sayfasında yalnız iki yorum var (evrensel ve kişisel gün): içerik sınırlı, kelime doldurulmaz
      check('tarih', S.tarih({ tarih: `${d.day}.${d.month}.${d.year}`, u: u.value, pd: pd.value }), [`${d.day}.${d.month}.${d.year}`, themeText(lib, pd.value), numberText(lib, u.value), String(pd.value)], 55);

      const bd = birthdayNumber(b);
      const srcs = [{ ad: 'Yaşam yolu', r: lp }, { ad: 'Doğum günü', r: bd }];
      const usta = srcs.filter((s) => s.r.master).map((s) => ({ kaynak: s.ad, sayi: s.r.value }));
      const karmik = srcs.filter((s) => s.r.karmic !== null).map((s) => ({ kaynak: s.ad, sayi: s.r.karmic!, ad: lib.karmic[String(s.r.karmic)]!.ad }));
      const oz = S.ozel({ usta, karmik });
      if (usta.length + karmik.length < 2) assert.equal(oz, null);
      check('ozel', oz, [...srcs.map((s) => s.ad), ...usta.flatMap((x) => [String(x.sayi), entry(lib, x.sayi).genel]), ...karmik.flatMap((k) => [String(k.sayi), k.ad, lib.karmic[String(k.sayi)]!.metin])], 40);
    });
    for (const [menu, xs] of Object.entries(all)) {
      for (const x of sharedSentences(xs)) assert.ok(x.oran < 0.5, `${menu} kalıp cümle (${x.oran}): ${x.cumle}`);
      const avg = xs.reduce((n, p) => n + words(p), 0) / xs.length;
      const FLOOR: Record<string, number> = { tarih: 60, ozel: 50, matris: 70 };
      assert.ok(avg >= (FLOOR[menu] ?? 80), `${menu}: ortalama ${avg.toFixed(0)} kelime`);
    }
    for (const m of ['yasamYolu', 'isim', 'ruh', 'donem', 'iliski', 'donguler', 'matris', 'tarih']) assert.ok((all[m]?.length ?? 0) >= 10, m);
  });
  it('denetim 06.12.2026: karmik etiket düzyazıda (orta nokta ve hesap dili yok), yanlış bağlaç ve sabit "de" eki yok', () => {
    for (const [n, k] of [[4, '13'], [5, '14'], [7, '16'], [1, '19']] as const) {
      for (let v = 0; v < 6; v++) {
        const g = S.yasamYolu(n, false, lib.karmic[k]!.ad)!;
        const t = g.paragraflar.join(' ');
        assert.match(t, new RegExp(k + '/' + n + ' karmik borç sayı'));
        assert.doesNotMatch(t, / · |İndirgeme|[Zz]incir/u);
      }
    }
    for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) for (const tur of ['Aile ilişkileri', 'Romantik ilişki', 'İş ortaklığı']) {
      assert.doesNotMatch(S.iliski({ e1: 'A', e2: 'B', a, b, tur })!.paragraflar.join(' '), /Buna karşılık/);
    }
    const oz = S.ozel({ usta: [{ kaynak: 'Yaşam yolu', sayi: 11 }], karmik: [{ kaynak: 'Yaşam yolu ve doğum günü', sayi: 13, ad: lib.karmic['13']!.ad }] })!;
    assert.match(oz.paragraflar.join(' '), /Yaşam yolu ve doğum günü sayınız(da görülen|daki) 13\/4 karmik borç sayısı/);
    assert.doesNotMatch(oz.paragraflar.join(' '), / · /);
    // Değişkenden sonra sabit "de/da" eki yazılmaz (ünlü uyumu değişkene göre değişir)
    const raw = readFileSync(new URL('../../content/numeroloji/genel-ozet.json', import.meta.url), 'utf8');
    assert.doesNotMatch(raw, /\} (de|da) /u);
  });
});
