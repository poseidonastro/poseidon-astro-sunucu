import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../../ephemeris/swiss.ts';
import { ELEMENT } from '../../astrology/dignities.ts';
import { computeNatal, type NatalChart } from '../../astrology/natal.ts';
import { SIGN_TR } from '../../astrology/sign-weekly.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { BANNED } from '../content/tarot.ts';
import { interpretElements, sectionWords, WORD_TARGET } from './element-reading.ts';

const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const STONE_NOTE = 'Doğal taşlara ilişkin açıklamalar geleneksel astrolojik ve ezoterik sembolizme dayanmaktadır. Doğal taşların fiziksel veya ruhsal sağlık üzerinde tedavi edici etkileri ya da astrolojik elementleri dengelediği bilimsel olarak kanıtlanmış değildir. Bu içerikler kültürel bilgilendirme, kişisel farkındalık ve eğlence amaçlıdır.';
const IDS = ['element-dengesi', 'baskin-element', 'eksik-elementler', 'nitelik-dengesi', 'polarite', 'etkilesim', 'potansiyeller', 'golge', 'fazla-dengeleme', 'eksik-destekleme', 'dogal-taslar', 'sentez'];
const SAMPLES = [['1990-05-17', '14:35'], ['2014-01-01', '03:40'], ['1985-11-30', '22:10'], ['2001-07-04', '06:05'], ['1972-08-23', '12:00'], ['1966-02-14', '08:20'], ['2008-10-09', '19:45']] as const;

describe('element ve nitelikler yorumu (talimat 02.12.2026)', () => {
  let L: ReturnType<typeof loadAstroLibrary>['elementNitelik'];
  const chart = (d: string, t: string | null, hs?: 'placidus' | 'wholeSign'): NatalChart => {
    const r = computeNatal({ birthDate: d, birthTime: t, ...IST }, hs ? { houseSystem: hs } : undefined);
    assert.ok(r.ok);
    return r.chart;
  };
  before(() => {
    initEphemeris();
    L = loadAstroLibrary().elementNitelik;
  });

  it('12 bölüm, talimattaki sırayla; başlıklar ve dinamik ekler', () => {
    const r = interpretElements(L, chart('1990-05-17', '14:35'));
    assert.deepEqual(r.bolumler.map((s) => s.id), IDS);
    assert.deepEqual(r.bolumler.map((s) => s.no), IDS.map((_, i) => i + 1));
    const top = r.denge.ozet.baskinElementler.map((k) => L.element[k].ad).join(', ');
    assert.equal(r.bolumler[1]!.baslik, `Baskın Element Analizi (${top})`);
  });

  it('metindeki sayılar merkezi hesapla aynı; yerleşimler gerçek haritadan (uydurma konum yok)', () => {
    for (const [d, t] of SAMPLES) {
      const c = chart(d, t);
      const r = interpretElements(L, c);
      const s1 = r.bolumler[0]!.paragraflar[0]!;
      for (const k of ['ates', 'toprak', 'hava', 'su'] as const) {
        const e = r.denge.elementler[k];
        if (e.puan > 0) assert.ok(s1.includes(`${L.element[k].ad} ${e.puan} puan (%${e.yuzde.toFixed(1).replace('.', ',')})`), `${d}: ${k} ${s1}`);
      }
      // 06: her satırdaki "X Y burcunda" haritadaki burçla aynı
      const names: Record<string, string> = { Güneş: 'sun', Ay: 'moon', Merkür: 'mercury', Venüs: 'venus', Mars: 'mars', Jüpiter: 'jupiter', Satürn: 'saturn' };
      for (const p of r.bolumler[5]!.paragraflar) {
        const m = /^(Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn) (\S+) burcunda/.exec(p);
        if (!m) continue;
        const b = c.bodies.find((x) => x.key === names[m[1]!])!;
        assert.equal(SIGN_TR[b.sign], m[2], p);
      }
      // Polarite: aktif = ateş + hava
      assert.equal(r.denge.polarite.aktif.puan, r.denge.elementler.ates.puan + r.denge.elementler.hava.puan);
    }
  });

  it('kelime hedefleri (§10) kesin ve tekrar yok: 200 rastgele harita (5 konum, Güney yarımküre ve yüksek enlem dahil, her 5.si saatsiz, iki yöneticilik)', () => {
    assert.deepEqual(Object.keys(WORD_TARGET), IDS);
    const LOC = [[41.01, 28.98, 'Europe/Istanbul'], [39.93, 32.86, 'Europe/Istanbul'], [51.51, -0.13, 'Europe/London'], [-33.87, 151.21, 'Australia/Sydney'], [64.15, -21.94, 'Atlantic/Reykjavik']] as const;
    let seed = 20261202;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const out: string[] = [];
    let threeLow = 0;
    let noTimeOneLow = 0;
    for (let i = 0; i < 200; i++) {
      const day = new Date(Date.UTC(1930, 0, 1) + Math.floor(rnd() * 100 * 365.25) * 86400000).toISOString().slice(0, 10);
      const time = i % 5 === 4 ? null : `${String(Math.floor(rnd() * 24)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`;
      const [lat, lon, tz] = LOC[i % 5]!;
      const c = computeNatal({ birthDate: day, birthTime: time, latitude: lat, longitude: lon, timeZone: tz });
      assert.ok(c.ok);
      const r = interpretElements(L, c.chart, { rulerSystem: i % 2 ? 'traditional' : 'modern' });
      if (r.denge.ozet.dusukElementler.length >= 3) threeLow++;
      if (!time && r.denge.ozet.dusukElementler.length === 1) noTimeOneLow++;
      let total = 0;
      const seen = new Map<string, string>();
      for (const s of r.bolumler) {
        const w = sectionWords(s);
        total += w;
        const [lo, hi] = WORD_TARGET[s.id]!;
        if (w < lo || w > hi) out.push(`${day} ${time ?? 'saatsiz'} ${tz} ${s.id}: ${w} (${lo}–${hi})`);
        // Tekrar yok: aynı okumada 40 karakterden uzun paragraf iki kez geçmez.
        for (const p of s.paragraflar) if (p.length > 40) { if (seen.has(p)) out.push(`${day} tekrar ${seen.get(p)}/${s.id}: ${p.slice(0, 50)}`); else seen.set(p, s.id); }
      }
      if (total < 1950 || total > 2900) out.push(`${day} ${time ?? 'saatsiz'} toplam ${total}`);
    }
    assert.deepEqual(out, []);
    // Sınır durumları örneklemde bulunur (denetçi bulgusu 02.12.2026).
    assert.ok(threeLow > 0, 'üç düşük elementli harita yok');
    assert.ok(noTimeOneLow > 0, 'saatsiz ve tek düşük elementli harita yok');
  });

  it('yasaklı ifade yok (kesinlik, kader, sağlık, şans dili)', () => {
    for (const [d, t] of [...SAMPLES, ['1995-03-10', null] as const]) {
      const r = interpretElements(L, chart(d, t));
      const texts = r.bolumler.flatMap((s) => [...s.paragraflar, ...(s.maddeler ?? [])]);
      for (const tx of texts) for (const b of BANNED) assert.ok(!b.re.test(tx), `${b.why}: ${tx}`);
    }
  });

  it('polarite bölümü cinsiyetle ilgisi olmadığını açıkça yazar; taş bölümü yasal notu aynen taşır', () => {
    const r = interpretElements(L, chart('2014-01-01', '03:40'));
    assert.ok(r.bolumler[4]!.paragraflar.some((p) => p.includes('biyolojik cinsiyet') && p.includes('ilgisi yoktur')));
    assert.equal(r.tasNotu, STONE_NOTE);
    assert.equal(r.bolumler[10]!.not, STONE_NOTE);
  });

  it('taş önerisi: düşük/temsil edilmeyen element önce; Hava 0 ise 5 Hava taşı (talimat örneği)', () => {
    let found = false;
    for (let i = 0; i < 400 && !found; i++) {
      const day = new Date(Date.UTC(1960, 0, 1) + i * 37 * 86400000).toISOString().slice(0, 10);
      const c = chart(day, '12:00');
      const r = interpretElements(L, c);
      const z = r.denge.ozet.temsilEdilmeyenElementler;
      if (z.length === 1 && z[0] === 'hava' && r.denge.ozet.dusukElementler.length === 1) {
        found = true;
        assert.deepEqual(r.taslar.map((s) => s.id), ['mavi-dantel-akik', 'florit', 'sodalit', 'seffaf-kuvars', 'ametist']);
        assert.ok(r.taslar.every((s) => s.element === 'hava' && s.gerekce.includes('puanlamada temsil edilmiyor')));
      }
    }
    assert.ok(found, 'Hava 0 olan bir örnek bulunamadı');
  });

  it('taşlar her zaman öneri gerekçesiyle gelir ve en çok 5 tanedir; önerilen taşın elementi haritadaki düşük ya da tamamlayıcı elementtir', () => {
    for (const [d, t] of SAMPLES) {
      const r = interpretElements(L, chart(d, t));
      assert.ok(r.taslar.length >= 1 && r.taslar.length <= 5);
      const low = new Set(r.denge.ozet.dusukElementler);
      if (low.size) assert.ok(r.taslar.some((s) => low.has(s.element)));
      for (const s of r.taslar) {
        assert.ok(s.gerekce.length > 20);
        // Baskın elementin taşı önerilmez (üç ve daha çok elementin eşit baskın olduğu dengeli haritalar hariç).
        assert.ok(r.denge.ozet.baskinElementler.length > 2 || !r.denge.ozet.baskinElementler.includes(s.element), s.id);
      }
    }
  });

  it('fazla sınıfı yalnız eşikle: hiçbir element %40 değilse "fazla yok" metni', () => {
    for (const [d, t] of SAMPLES) {
      const r = interpretElements(L, chart(d, t));
      const s9 = r.bolumler[8]!.paragraflar.join(' ');
      if (r.denge.ozet.fazlaElementler.length === 0) assert.match(s9, /fazla temsil edilen element yok/);
      else assert.match(s9, /fazla temsil ediliyor \(eşik: %40,0\)/);
    }
  });

  it('profil değişince yorum değişir; aynı girdi aynı çıktı (deterministik)', () => {
    const a = interpretElements(L, chart('1990-05-17', '14:35'));
    const a2 = interpretElements(L, chart('1990-05-17', '14:35'));
    const b = interpretElements(L, chart('1985-11-30', '22:10'));
    assert.deepEqual(a, a2);
    assert.notDeepEqual(a.bolumler[0]!.paragraflar, b.bolumler[0]!.paragraflar);
    assert.notDeepEqual(a.bolumler[11]!.paragraflar, b.bolumler[11]!.paragraflar);
  });

  it('yöneticilik sistemi sentezde dikkate alınır; ev sistemi puanları değiştirmez', () => {
    // Akrep yükselen: modern Plüton, geleneksel Mars.
    let c: NatalChart | null = null;
    for (const h of ['00:00', '02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00']) {
      const x = chart('1990-05-17', h);
      if (x.angles?.ascendant.sign === 'scorpio') c = x;
    }
    assert.ok(c);
    const m = interpretElements(L, c, { rulerSystem: 'modern' }).bolumler[11]!.paragraflar.join(' ');
    const t = interpretElements(L, c, { rulerSystem: 'traditional' }).bolumler[11]!.paragraflar.join(' ');
    assert.match(m, /Modern yöneticiliğe göre harita yöneticiniz Plüton/);
    assert.match(t, /Geleneksel yöneticiliğe göre harita yöneticiniz Mars/);
    const p = interpretElements(L, chart('1990-05-17', '14:35', 'placidus'));
    const w = interpretElements(L, chart('1990-05-17', '14:35', 'wholeSign'));
    assert.deepEqual(p.denge.elementler, w.denge.elementler);
  });

  it('doğum saati bilinmiyor: ev ve Yükselen anılmaz, bilgi notu var, hata vermez', () => {
    const r = interpretElements(L, chart('1995-03-10', null));
    const all = r.bolumler.flatMap((s) => s.paragraflar).join(' ');
    assert.ok(!/\d+\. evde|\d+\. ev\)/.test(all), all);
    assert.match(all, /Doğum saati bilinmediği için/);
    assert.equal(r.bolumler.length, 12);
  });

  it('düşük elementin telafi göstergeleri gerçek haritadan (dış gezegen burcu ya da doğal ev)', () => {
    for (const [d, t] of SAMPLES) {
      const c = chart(d, t);
      const r = interpretElements(L, c);
      for (const k of r.denge.ozet.dusukElementler) {
        for (const x of r.denge.telafi[k].disGostergeler) assert.equal(ELEMENT[x.sign], k);
      }
    }
  });
});
