import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal } from '../../astrology/natal.ts';
import { progressedMoon, progressedState, progressionAspects, progressionTimeline, solarArcState } from '../../astrology/progression-engine.ts';
import { progressions } from '../../astrology/returns.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { interpretProgressions } from './periodic-readings.ts';
import { interpretProgressionPeriod } from './progression-reading.ts';
import { progressionSummaries } from './progression-summary.ts';

/** Genel Özet · İlerletilmiş Haritalar (talimat: Tüm modüllerde Genel Özet standardı). Kurgusal profiller. */
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const CASES: ReadonlyArray<[string, string, string]> = [
  ['1990-05-17', '14:35', '2026-11-24T10:00:00Z'], ['1984-02-21', '22:50', '2027-03-01T10:00:00Z'], ['1975-11-03', '06:10', '2025-06-15T10:00:00Z'],
  ['2001-08-29', '19:45', '2026-01-10T10:00:00Z'], ['1996-07-08', '09:20', '2028-09-01T10:00:00Z'], ['1962-01-12', '03:05', '2026-05-05T10:00:00Z'],
];
const SIGN_TR: Record<string, string> = { aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık' };
const SIGNS = Object.keys(SIGN_TR);

describe('Genel Özet · İlerletilmiş Haritalar', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());

  const build = (bd: string, bt: string, iso: string) => {
    const r = computeNatal({ birthDate: bd, birthTime: bt, ...IST });
    assert.ok(r.ok);
    const natal = r.chart;
    const at = new Date(iso);
    const opts = { birthLatitude: IST.latitude, houseSystem: 'placidus' as const, solarArc: 'gercek' as const };
    const prog = progressions(natal, at, IST.latitude, {});
    const state = progressedState(natal, at, opts);
    const moon = progressedMoon(natal, at, opts);
    const acilar = progressionAspects(natal, at, opts);
    const olaylar = progressionTimeline(natal, at, new Date(at.getTime() + 3 * 365.25 * 86_400_000), opts);
    const okuma = interpretProgressionPeriod(lib, natal, { state, ay: moon, acilar, olaylar, sa: solarArcState(natal, at, 'gercek') });
    const yorum = interpretProgressions(lib, prog);
    const s = progressionSummaries(lib, { prog, ay: moon, acilar, olaylar, tarih: state.tarih });
    const sign = (lon: number) => SIGN_TR[SIGNS[Math.floor((((lon % 360) + 360) % 360) / 30)]!]!;
    const sources = {
      kisaYorum: [...yorum.bolumler.flatMap((b) => [b.baslik ?? '', b.metin]), ...(prog.angles ? [`Yükselen (solar ark) ${sign(prog.angles.ascendant)}`, `Tepe Noktası (solar ark) ${sign(prog.angles.midheaven)}`] : [])],
      rapor: [...okuma.bolumler.flatMap((b) => [b.baslik, ...b.metinler]), okuma.yontem],
    };
    return { s, sources };
  };

  it('kısa yorum ve rapor özetleri kendi sayfalarına dayanır; tarih, rakam ve kalıp cümle yok; rapor ortalaması ≥ 100 kelime', () => {
    const all: Record<string, string[][]> = { kisaYorum: [], rapor: [] };
    for (const [bd, bt, iso] of CASES) {
      const { s, sources } = build(bd, bt, iso);
      for (const k of ['kisaYorum', 'rapor'] as const) {
        const g = s[k]!;
        assert.deepEqual(checkSummary(g.paragraflar, sources[k], { min: k === 'rapor' ? 90 : 70 }), [], `${bd} ${k}: ${g.paragraflar.join(' ')}`);
        all[k]!.push([...g.paragraflar]);
      }
    }
    for (const [k, xs] of Object.entries(all)) {
      for (const x of sharedSentences(xs)) assert.ok(x.oran < 0.5, `${k} kalıp cümle (${x.oran}): ${x.cumle}`);
      const avg = xs.reduce((n, ps) => n + ps.join(' ').split(/\s+/).length, 0) / xs.length;
      // Kısa yorum sayfasında yalnız iki burç metni ve en çok üç açı var: içerik sınırlı (kelime doldurulmaz)
      assert.ok(avg >= (k === 'rapor' ? 100 : 85), `${k}: ortalama ${avg.toFixed(0)} kelime`);
    }
  });

  it('denetçi P1/P2: burç ve gezegen teması bir kez; rapor özeti temaları anlam düzeyinde bağlar (en az iki gezegen teması)', () => {
    const PH = [...Object.values(lib.genelOzet.burc), ...Object.values(lib.genelOzet.gezegen)];
    const ex: Array<[string, string, string]> = [['1987-06-21', '08:15', '2026-11-24T10:00:00Z'], ...CASES];
    for (const [bd, bt, iso] of ex) {
      const { s } = build(bd, bt, iso);
      for (const k of ['kisaYorum', 'rapor'] as const) {
        const text = s[k]!.paragraflar.join(' ');
        for (const ph of PH) assert.ok(text.split(ph).length <= 2, `${bd} ${k}: "${ph}" tekrarlandı`);
      }
      const rapor = s.rapor!.paragraflar.join(' ');
      assert.ok(Object.values(lib.genelOzet.gezegen).filter((ph) => rapor.includes(ph)).length >= 2, `${bd}: rapor özeti tema içermiyor → ${rapor}`);
      assert.ok(!/arasındaki (karesi|üçgeni|kavuşumu|karşıtlığı|altmışlığı)/.test(rapor + s.kisaYorum!.paragraflar.join(' ')), bd);
    }
  });

  it('kısa yorum ile rapor özeti arasında 8 ya da daha fazla ardışık ortak kelime yok; "Dönemin Ana Teması" tekrar edilmez', () => {
    const norm = (t: string) => t.toLocaleLowerCase('tr').replace(/[’'"“”«».,;:!?…()\-–—]/g, ' ').split(/\s+/).filter(Boolean);
    const run = (a: string[], b: string[]) => {
      let best = 0;
      const prev = new Array<number>(b.length + 1).fill(0);
      for (let i = 1; i <= a.length; i++) { let diag = 0; for (let j = 1; j <= b.length; j++) { const tmp = prev[j]!; prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0; best = Math.max(best, prev[j]!); diag = tmp; } }
      return best;
    };
    for (const [bd, bt, iso] of CASES) {
      const { s, sources } = build(bd, bt, iso);
      assert.ok(run(norm(s.kisaYorum!.paragraflar.join(' ')), norm(s.rapor!.paragraflar.join(' '))) < 8, bd);
      // Ana tema bölümündeki gösterge listesi (orb'lu) özette yeniden sayılmaz
      assert.ok(!/orb|°/.test(s.rapor!.paragraflar.join(' ')), bd);
      void sources;
    }
  });
});
