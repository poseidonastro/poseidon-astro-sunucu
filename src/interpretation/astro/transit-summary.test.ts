import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { activeTransits, lifeAreas, type ActiveTransit } from '../../astrology/transit-analysis.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { interpretTransits } from './periodic-readings.ts';
import { holisticTransitReading, lifeAreaText, transitText } from './transit-reading.ts';
import { transitSummaries } from './transit-summary.ts';

/** Genel Özet · Transit Analizi (talimat: Tüm modüllerde Genel Özet standardı). Kurgusal profiller. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const CASES = [
  ['1990-05-17', '14:35', '2026-11-24T10:00:00Z'], ['1984-02-21', '22:50', '2026-06-10T09:00:00Z'], ['1975-11-03', '06:10', '2027-03-01T12:00:00Z'],
  ['2001-08-29', '19:45', '2026-09-05T15:00:00Z'], ['1962-01-12', null, '2026-01-15T08:00:00Z'],
  ['1996-07-08', '09:20', '2026-04-20T06:00:00Z'], ['1958-12-02', '17:30', '2027-08-11T18:00:00Z'], ['2010-03-14', '04:45', '2026-12-31T21:00:00Z'],
] as const;
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };

describe('Genel Özet · Transit Analizi', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());

  const build = (d: string, t: string | null, iso: string, premium: boolean) => {
    const r = computeNatal({ birthDate: d, birthTime: t, ...IST });
    assert.ok(r.ok);
    const at = new Date(iso);
    const tr = activeTransits(r.chart, at, { withMoon: false, withPass: premium, ruler: null });
    const areas = lifeAreas(tr).map((a) => ({ ...a, metin: lifeAreaText(lib, a.ev, tr.filter((x) => a.transitler.includes(x.id)), iso.slice(0, 10)) }));
    const upcoming = tr.flatMap((x) => (x.gecis?.kesinler ?? []).filter((k) => k.at >= iso).map((k) => ({ id: x.id, transiting: x.transiting, natal: x.natal, type: x.type, at: k.at })))
      .sort((a, b) => a.at.localeCompare(b.at));
    const yorum = new Map(tr.map((x) => [x.id, transitText(lib, r.chart, x)]));
    const kisa = interpretTransits(lib, iso, tr.map((x) => ({ transiting: x.transiting, natal: x.natal, type: x.type, orb: x.orb, applying: x.applying, retrograde: x.retrograde })));
    const butuncul = premium ? holisticTransitReading(lib, tr, iso, (s) => s) : null;
    const s = transitSummaries(lib, { at: iso, transits: tr, top: tr.slice(0, 3).map((x) => x.id), areas, upcoming, premium });
    // Ekranda görünen metinler (kart başlığı, açı adı, ev bilgisi, yorum): özetin kaynağı
    const card = (x: ActiveTransit) => { const y = yorum.get(x.id)!; return [y.baslik, `${ASPECT_TR[x.type]}`, `${x.transitEv ?? ''}. ev ${x.hedefEv ?? ''}. ev`, y.metin]; };
    const sources = {
      genelBakis: [...tr.slice(0, 3).flatMap(card), ...areas.map((a) => `${a.ev}. ev · ${a.baslik}`), ...kisa.bolumler.flatMap((b) => [b.baslik ?? '', b.metin]), ...(premium ? upcoming.slice(0, 3).map((u) => `${u.transiting} ${ASPECT_TR[u.type]} ${u.natal}`) : [])],
      aktif: tr.flatMap(card),
      alanlar: areas.flatMap((a) => [`${a.ev}. ev · ${a.baslik}`, a.metin, ...a.transitler.flatMap((id) => card(tr.find((x) => x.id === id)!))]),
      detayli: butuncul ? butuncul.flatMap((b) => [b.baslik, b.metin]) : kisa.bolumler.flatMap((b) => [b.baslik ?? '', b.metin]),
    };
    return { tr, s, sources, yorum, card };
  };
  // Türkçe gezegen adlarıyla kaynak (yaklaşan tam açı satırı uygulamada Türkçe adla yazılır)
  const TR: Record<string, string> = { sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton', ascendant: 'Yükselen', midheaven: 'Tepe Noktası' };
  const trName = (xs: string[]) => xs.map((x) => x.replace(/\b(sun|moon|mercury|venus|mars|jupiter|saturn|uranus|neptune|pluto|ascendant|midheaven)\b/g, (k) => TR[k]!));

  it('her menünün özeti kendi sayfasındaki veriye dayanır; rakam, puan, kesinlik, kopya yok; anahtar ifade bir kez', () => {
    const all: Record<string, string[][]> = { genelBakis: [], aktif: [], alanlar: [], detayli: [] };
    // İçerik sınırlı menülerde alt sınır düşük (kelime doldurulmaz); üst sınır her yerde 180
    const MIN: Record<string, number> = { genelBakis: 100, aktif: 70, alanlar: 60, detayli: 80 };
    for (const [d, t, iso] of CASES) {
      const { s, sources, tr } = build(d, t, iso, true);
      // Az transitli günlerde içerik sınırlı: kelime doldurulmaz
      const scale = tr.length >= 3 ? 1 : 0.6;
      for (const k of ['genelBakis', 'aktif', 'alanlar', 'detayli'] as const) {
        const g = s[k];
        if (!g) { assert.equal(k, 'alanlar'); assert.equal(t, null); continue; }
        assert.deepEqual(checkSummary(g.paragraflar, trName(sources[k]), { min: Math.round(MIN[k]! * scale) }), [], `${d} ${k}: ${g.paragraflar.join(' ')}`);
        for (const ph of Object.values(lib.transit.anahtar)) assert.ok(g.paragraflar.join(' ').split(ph).length <= 2, `${d} ${k}: "${ph}" tekrarlandı`);
        assert.ok(!/sıfır/.test(g.paragraflar.join(' ')), `${d} ${k}: sıfır`);
        all[k]!.push([...g.paragraflar]);
      }
    }
    for (const k of Object.keys(all)) for (const x of sharedSentences(all[k]!)) assert.ok(x.oran < 0.5, `${k} kalıp cümle (${x.oran}): ${x.cumle}`);
  });

  it('transit detay sayfası: her aktif transit için, kendi kartındaki bilgilerden', () => {
    for (const [d, t, iso] of CASES) {
      const { tr, s, yorum, card } = build(d, t, iso, true);
      assert.deepEqual(Object.keys(s.detay).sort(), tr.map((x) => x.id).sort());
      for (const x of tr) {
        const y = yorum.get(x.id)!;
        const src = [...card(x), y.anlam.transit, y.anlam.hedef, y.anlam.aci, y.natalKarsilik, ...y.evTemalari];
        assert.deepEqual(checkSummary(s.detay[x.id]!.paragraflar, src, { min: 60 }), [], `${d} ${x.id}`);
      }
    }
  });

  it('denetçi T1–T3: çelişki yok — "tamamı geride" ile yeniden tamlaşma, "en belirgin" ile düşük düzey, "çoğu" yalnız çoğunlukta', () => {
    const ANK = { latitude: 39.91987, longitude: 32.85427, timeZone: 'Europe/Istanbul' };
    const PERSONAL = new Set(['sun', 'moon', 'mercury', 'venus', 'mars']);
    const OUTER = new Set(['uranus', 'neptune', 'pluto']);
    const cases: Array<[string, string, string]> = [['1987-06-21', '08:15', '2026-11-24T10:00:00Z'], ['1993-12-02', '16:40', '2026-11-24T10:00:00Z']];
    for (let y = 1950; y < 2010; y += 3) cases.push([`${y}-${String(1 + (y % 12)).padStart(2, '0')}-${String(1 + (y % 27)).padStart(2, '0')}`, '13:20', y % 2 ? '2026-11-24T10:00:00Z' : '2027-04-02T06:00:00Z']);
    for (const [d, t, iso] of cases) {
      for (const premium of [true, false]) {
        const r = computeNatal({ birthDate: d, birthTime: t, ...ANK });
        assert.ok(r.ok);
        const tr = activeTransits(r.chart, new Date(iso), { withMoon: false, withPass: premium, ruler: null });
        const upcoming = tr.flatMap((x) => (x.gecis?.kesinler ?? []).filter((k) => k.at >= iso).map((k) => ({ transiting: x.transiting, natal: x.natal, type: x.type, at: k.at }))).sort((a, b) => a.at.localeCompare(b.at));
        const s = transitSummaries(lib, { at: iso, transits: tr, top: tr.slice(0, 3).map((x) => x.id), areas: lifeAreas(tr), upcoming, premium });
        const where = `${d} ${iso} ${premium ? 'Premium' : 'ücretsiz'}`;
        for (const g of [s.genelBakis, s.aktif, s.detayli]) {
          const text = g.paragraflar.join(' ');
          // T1: yaklaşan / yeniden tamlaşan tam açı varken "tamamı geride" denmez
          if (/tamamı tam anını geride/.test(text)) assert.ok(!tr.some((x) => x.applying || (x.gecis?.kesinler ?? []).some((k) => k.at >= iso)), `${where}: ${text}`);
          // T2: düzeyi düşük ilk transit "en belirgin" ya da "önem sıralamasının başında … yer alıyor ve" diye anılmaz
          if (tr[0]?.onem.duzey === 'dusuk') assert.ok(!/En belirgin etki|Önem sıralamasının başında transit/.test(text), `${where}: ${text}`);
          // T3: "çoğu" / "önemli bir kısmı" / "ağırlığı" yalnız grup yarıdan fazlaysa
          if (/Transitlerin çoğu|kişisel gezegen transitlerinin ağırlığı/.test(text)) assert.ok(tr.filter((x) => PERSONAL.has(x.transiting)).length * 2 > tr.length, `${where}: ${text}`);
          if (/dış gezegenlerden geliyor|transitlerinin ağırlığı dikkat çekiyor/.test(text)) assert.ok(tr.filter((x) => OUTER.has(x.transiting)).length * 2 > tr.length, `${where}: ${text}`);
        }
        for (const x of tr) {
          const text = s.detay[x.id]!.paragraflar.join(' ');
          if (/tam anını geride bıraktığı/.test(text)) assert.ok(!(x.gecis?.kesinler ?? []).some((k) => k.at >= iso), `${where} ${x.id}: ${text}`);
        }
      }
    }
  });

  it('Premium sızıntısı yok: ücretsizde yaklaşan tam açı anılmaz; Detaylı Yorum özeti kısa yorumdan', () => {
    for (const [d, t, iso] of CASES) {
      const { s } = build(d, t, iso, false);
      const text = [s.genelBakis, s.detayli].flatMap((g) => g.paragraflar).join(' ');
      assert.ok(!/tam açı/.test(text), `${d}: ${text}`);
      assert.deepEqual(s.detayli, s.genelBakis);
    }
  });

  it('Yaşam Alanları ve Detaylı Yorum aynı "en yoğun alanı" söyler (natal hedef ev iki kat ağırlık; cihaz denemesi 26.11.2026)', () => {
    const evAlani = lib.synastry['ev-alani'] as Record<string, string>;
    let checked = 0;
    for (const [d, t, iso] of CASES) {
      if (!t) continue;
      const { s, tr } = build(d, t, iso, true);
      const areas = lifeAreas(tr);
      if (!areas.length || !s.alanlar) continue;
      // Bağımsız sıralama: hedef ev 2, transit ev 1 puan
      const score = (a: (typeof areas)[number]) => a.transitler.reduce((n, id) => { const x = tr.find((y) => y.id === id)!; return n + (x.hedefEv === a.ev ? 2 : 0) + (x.transitEv === a.ev ? 1 : 0); }, 0);
      const top = [...areas].sort((x, y) => score(y) - score(x) || y.transitler.length - x.transitler.length || x.ev - y.ev)[0]!;
      const alanText = s.alanlar.paragraflar[0]!;
      const detText = s.detayli.paragraflar.join(' ');
      assert.ok(alanText.includes(`${top.ev}. ev`), `${d} alanlar: ${alanText}`);
      if (/en yoğun hissedildiği yer|dokunduğu/.test(detText)) assert.ok(detText.includes(`${evAlani[String(top.ev)]} alan`), `${d} detayli: ${detText}`);
      checked++;
    }
    assert.ok(checked >= 5, String(checked));
  });
});
