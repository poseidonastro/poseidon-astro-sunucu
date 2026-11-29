import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { natalSolarAspects, solarReturn } from '../../astrology/returns.ts';
import { solarReturnDetails } from '../../astrology/solar-return-details.ts';
import { solarReturnTimeline } from '../../astrology/solar-return-timeline.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { interpretSolarReturn } from './periodic-readings.ts';
import { interpretSolarReturnYear } from './solar-return-reading.ts';
import { srSummaries, type SrSummaries } from './sr-summary.ts';

/** Genel Özet · Solar Return (talimat: Tüm modüllerde Genel Özet standardı). Kurgusal doğum verileri. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const CASES: ReadonlyArray<[string, string, number]> = [
  ['1990-05-17', '14:35', 2026], ['1984-02-21', '22:50', 2027], ['1975-11-03', '06:10', 2025], ['2001-08-29', '19:45', 2026], ['1996-07-08', '09:20', 2028], ['1962-01-12', '03:05', 2026],
];
const SIGN_TR: Record<string, string> = { aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık' };
const NAME: Record<string, string> = { sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton', ascendant: 'Yükselen', midheaven: 'MC' };
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };

describe('Genel Özet · Solar Return', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());

  const build = (bd: string, bt: string, year: number) => {
    const r = computeNatal({ birthDate: bd, birthTime: bt, ...IST });
    assert.ok(r.ok);
    const natal = r.chart;
    const sr = solarReturn(natal, year, { latitude: IST.latitude, longitude: IST.longitude }, { houseSystem: 'placidus' });
    const next = solarReturn(natal, year + 1, null, { houseSystem: 'placidus' }).returnAt;
    const ay = solarReturnDetails(natal, sr.chart, sr.returnAt, next, 'modern');
    const cross = natalSolarAspects(natal, sr.chart);
    const z = solarReturnTimeline(natal, sr.chart, sr.returnAt, next, ay.ayDonusleri.map((x) => x.at));
    const okuma = interpretSolarReturnYear(lib, year, natal, sr.chart, ay, cross, z)!;
    const s = srSummaries(lib, { year, chart: sr.chart, premium: true, okuma, ayrinti: ay, cross, zaman: z });
    const free = srSummaries(lib, { year, chart: sr.chart, premium: false });
    const yorum = interpretSolarReturn(lib, year, sr.chart);
    // Her sayfanın ekranda gösterdiği metin ve veri (SolarReturnMenus.tsx ile aynı içerik)
    const c = sr.chart;
    const pos = (k: string) => { const b = c.bodies.find((x) => x.key === k); return b ? `${NAME[k]} ${SIGN_TR[b.sign]} ${b.house ?? ''}. ev` : ''; };
    const indic = (menu: string) => okuma.gostergeler.filter((x) => x.menu === menu).flatMap((x) => [x.baslik, x.metin, x.baglam, x.natalIliski ?? '', x.tema.map((e) => `${e}. ev`).join(' ')]);
    const frame = [`Yükselen ${SIGN_TR[c.angles!.ascendant.sign]}`, `MC ${SIGN_TR[c.angles!.midheaven.sign]}`, `${NAME[ay.yoneticiler!.yukselen.gezegen]} ${ay.yoneticiler!.yukselen.ev}. ev`, `${NAME[ay.yoneticiler!.mc.gezegen]} ${ay.yoneticiler!.mc.ev}. ev`, pos('sun'), pos('moon')];
    const aspects = c.aspects.map((a) => `${NAME[a.a] ?? a.a} ${NAME[a.b] ?? a.b} ${ASPECT_TR[a.type]}`);
    const sources: Record<string, string[]> = {
      genelBakis: [...frame, okuma.anaTema, ...okuma.belirgin.flatMap((id) => { const x = okuma.gostergeler.find((g) => g.id === id)!; return [x.baslik, x.metin]; }), ...okuma.temalar.map((t) => `${t.ev}. ev ${t.alan}`), ...aspects.slice(0, 40)],
      gostergeler: [...indic('gostergeler'), ...frame, ...c.bodies.map((b) => pos(b.key)), ...(ay.kosEvler ?? []).map((k) => `${k.ev}. ev ${k.gezegenler.map((g) => NAME[g]).join(' ')}`), ...(ay.evYogunlugu ?? []).map((x) => `${x.ev}. ev`)],
      alanlar: okuma.alanlar.flatMap((a) => [a.ad, ...a.bolumler.map((b) => b.metin), ...a.evler.map((e) => `${e}. ev ${(ay.evler ?? []).find((h) => h.ev === e)?.gezegenler.map((g) => NAME[g]).join(' ')}`)]),
      karsilastirma: [...indic('karsilastirma'), ...(ay.natalEvler ?? []).map((x) => `${NAME[x.key] ?? x.key} SR ${x.srEv}. ev natal ${x.natalEv}. ev`), ...cross.map((x) => `${NAME[x.solar]} ${NAME[x.natal]} ${ASPECT_TR[x.type]}`)],
      acilar: [...indic('acilar'), ...aspects, ...(ay.oruntuler ?? []).map((p) => p.gezegenler.map((g) => NAME[g]).join(' '))],
      zaman: z.donemler.flatMap((p) => [...p.srTransitleri, ...p.natalTransitleri].map((h) => `${NAME[h.transiting]} ${NAME[h.natal] ?? h.natal} ${ASPECT_TR[h.type]} ${h.hedefEv ?? ''}. ev`)).concat(okuma.donemTemalari.map((x) => x.tema)),
      free: [...yorum.bolumler.flatMap((b) => [b.baslik ?? '', b.metin]), `Yükselen ${SIGN_TR[c.angles!.ascendant.sign]}`],
    };
    return { s, free, sources };
  };
  const pages = (s: SrSummaries) => (Object.entries(s) as Array<[string, { paragraflar: readonly string[] } | null | undefined]>).filter((e): e is [string, { paragraflar: readonly string[] }] => !!e[1]);

  it('her menü kendi sayfasındaki veriye dayanır; rakam ve yıl yok; alan ifadesi bir kez; kalıp cümle yok; ortalama ≥ 100 kelime', () => {
    const all: Record<string, string[][]> = {};
    const areaPhrases = Object.values(lib.synastry['ev-alani'] as Record<string, string>);
    for (const [bd, bt, y] of CASES) {
      const { s, sources } = build(bd, bt, y);
      for (const [k, g] of pages(s)) {
        assert.deepEqual(checkSummary(g.paragraflar, sources[k]!, { min: 80 }), [], `${bd} ${k}: ${g.paragraflar.join(' ')}`);
        const text = g.paragraflar.join(' ');
        for (const ph of areaPhrases) assert.ok(text.split(ph).length <= 2, `${bd} ${k}: "${ph}" tekrarlandı`);
        (all[k] ??= []).push([...g.paragraflar]);
      }
    }
    for (const [k, xs] of Object.entries(all)) {
      for (const x of sharedSentences(xs)) assert.ok(x.oran < 0.5, `${k} kalıp cümle (${x.oran}): ${x.cumle}`);
      const avg = xs.reduce((n, ps) => n + ps.join(' ').split(/\s+/).length, 0) / xs.length;
      assert.ok(avg >= 100, `${k}: ortalama ${avg.toFixed(0)} kelime`);
    }
  });

  it('aynı yılın sayfa özetleri arasında 8 ya da daha fazla ardışık ortak kelime yok', () => {
    const norm = (t: string) => t.toLocaleLowerCase('tr').replace(/[’'"“”«».,;:!?…()\-–—]/g, ' ').split(/\s+/).filter(Boolean);
    const run = (a: string[], b: string[]) => {
      let best = 0;
      const prev = new Array<number>(b.length + 1).fill(0);
      for (let i = 1; i <= a.length; i++) { let diag = 0; for (let j = 1; j <= b.length; j++) { const tmp = prev[j]!; prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0; best = Math.max(best, prev[j]!); diag = tmp; } }
      return best;
    };
    for (const [bd, bt, y] of CASES) {
      const ps = pages(build(bd, bt, y).s).map(([k, g]) => [k, norm(g.paragraflar.join(' '))] as const);
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) assert.ok(run(ps[i]![1], ps[j]![1]) < 8, `${bd}: ${ps[i]![0]} ↔ ${ps[j]![0]}`);
    }
  });

  it('denetçi SR1: "ana temayı destekliyor" yalnız belirgin göstergelerin evleri ana temanın eviyle kesişirse', () => {
    const ANK = { latitude: 39.91987, longitude: 32.85427 };
    for (const [bd, bt, y] of [['1987-06-21', '08:15', 2026], ...CASES] as Array<[string, string, number]>) {
      const r = computeNatal({ birthDate: bd, birthTime: bt, ...IST, ...(bd === '1987-06-21' ? ANK : {}) });
      assert.ok(r.ok);
      const sr = solarReturn(r.chart, y, bd === '1987-06-21' ? ANK : { latitude: IST.latitude, longitude: IST.longitude }, { houseSystem: 'placidus' });
      const next = solarReturn(r.chart, y + 1, null, { houseSystem: 'placidus' }).returnAt;
      const ay = solarReturnDetails(r.chart, sr.chart, sr.returnAt, next, 'modern');
      const cross = natalSolarAspects(r.chart, sr.chart);
      const z = solarReturnTimeline(r.chart, sr.chart, sr.returnAt, next, ay.ayDonusleri.map((x) => x.at));
      const okuma = interpretSolarReturnYear(lib, y, r.chart, sr.chart, ay, cross, z)!;
      const s = srSummaries(lib, { year: y, chart: sr.chart, premium: true, okuma, ayrinti: ay, cross, zaman: z });
      const sent = s.genelBakis!.paragraflar.join(' ').split(/(?<=[.])\s+/).find((x) => /belirgin göstergeler|Öne çıkan göstergelerde/i.test(x));
      if (!sent) continue;
      const kesisim = okuma.belirgin.some((id) => okuma.gostergeler.find((g) => g.id === id)!.tema.includes(okuma.temalar[0]!.ev));
      if (!kesisim) assert.ok(!/destekliyor|besliyor|pekiştiriyor/.test(sent), `${bd}: ${sent}`);
    }
  });

  it('ücretsiz: yalnız kısa yıllık yorumdan; Premium menü özetleri ve Premium veri yok', () => {
    for (const [bd, bt, y] of CASES) {
      const { free, sources } = build(bd, bt, y);
      assert.deepEqual(Object.keys(free), ['genelBakis']);
      assert.deepEqual(checkSummary(free.genelBakis!.paragraflar, sources.free!, { min: 50 }), [], `${bd}: ${free.genelBakis!.paragraflar.join(' ')}`);
      assert.ok(!/gösterge|yönetici|açı|dönem|stelyum|natal/i.test(free.genelBakis!.paragraflar.join(' ')), free.genelBakis!.paragraflar.join(' '));
    }
  });
});
