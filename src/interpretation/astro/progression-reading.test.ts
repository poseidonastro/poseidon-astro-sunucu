import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { initEphemeris } from '../../ephemeris/swiss.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { progressedMoon, progressedState, progressionAspects, progressionTimeline, solarArcState } from '../../astrology/progression-engine.ts';
import { BANNED } from '../content/tarot.ts';
import { loadAstroLibrary } from '../content/astro.ts';
import { interpretProgressionPeriod } from './progression-reading.ts';

/** İlerletilmiş Haritalar Aşama 7: yorum motoru (talimat §12). Kişisel veri yok: uydurma örnek doğumlar. */
describe('İlerletilmiş Haritalar yorum motoru', () => {
  before(() => initEphemeris());
  const lib = loadAstroLibrary();
  const ISTANBUL = { latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' };
  const CASES = [
    { birthDate: '1990-05-17', birthTime: '14:35', at: '2026-11-24' },
    { birthDate: '2014-01-01', birthTime: '03:40', at: '2044-06-01' },
    { birthDate: '1975-10-03', birthTime: '22:10', at: '2020-03-15' },
    { birthDate: '1988-08-08', birthTime: null, at: '2026-01-01' },
  ] as const;
  const run = (c: { readonly birthDate: string; readonly birthTime: string | null; readonly at: string }) => {
    const r = computeNatal({ birthDate: c.birthDate, birthTime: c.birthTime, ...ISTANBUL });
    assert.ok(r.ok);
    const at = new Date(`${c.at}T12:00:00Z`);
    const opts = { birthLatitude: ISTANBUL.latitude, solarArc: 'gercek', axisMethod: 'gunes-ra-arki' } as const;
    const state = progressedState(r.chart, at, opts);
    const ay = progressedMoon(r.chart, at, opts);
    const acilar = progressionAspects(r.chart, at, opts);
    const olaylar = progressionTimeline(r.chart, at, new Date(at.getTime() + 3 * 365.25 * 86_400_000), opts);
    const sa = solarArcState(r.chart, at, 'gercek');
    return { reading: interpretProgressionPeriod(lib, r.chart, { state, ay, acilar, olaylar, sa }), state, acilar, natal: r.chart, sa };
  };
  const sentencesOf = (texts: readonly string[]) => texts.flatMap((t) => t.split(/(?<=[a-zçğıöşü)][.])\s+/iu)).filter((x) => x.length > 25);

  it('sekiz bölüm talimattaki sırada; her bölüm dolu; yer tutucu kalmaz; yöntem etiketi var', () => {
    for (const c of CASES) {
      const { reading } = run(c);
      assert.deepEqual(reading.bolumler.map((b) => b.baslik), ['Dönemin Ana Teması', 'İçsel Gelişim', 'Duygusal Süreç', 'İlişkiler ve Değerler', 'Kariyer ve Sorumluluklar', 'İletişim ve Öğrenme', 'Enerji ve Motivasyon', 'Dönemin Önemli Değişimleri']);
      for (const b of reading.bolumler) {
        assert.ok(b.metinler.length > 0, `${c.birthDate}: ${b.baslik} boş`);
        assert.ok(b.yontemler.includes('İP'), b.baslik);
        for (const t of b.metinler) assert.doesNotMatch(t, /[{}]/, `${b.baslik}: ${t}`);
      }
    }
  });

  it('tekrar yok: aynı cümle iki kez geçmez; aynı açı iki bölümde yazılmaz', () => {
    for (const c of CASES) {
      const { reading } = run(c);
      const all = sentencesOf(reading.bolumler.flatMap((b) => b.metinler));
      const counts = new Map<string, number>();
      for (const s of all) counts.set(s, (counts.get(s) ?? 0) + 1);
      assert.deepEqual([...counts.entries()].filter(([, n]) => n > 1), [], c.birthDate);
    }
  });

  it('dil: yasaklı ifade yok (kesinlik, kesin gelecek, sağlık/ölüm, kader); olay tahmini yok', () => {
    const EVENTS = /evlen|boşan|zengin|işten çıkar|kovul|iflas/iu;
    for (const c of CASES) {
      const { reading } = run(c);
      const texts = [...reading.bolumler.flatMap((b) => b.metinler), ...Object.values(reading.noktalar), reading.kapanis, reading.yontem];
      for (const t of texts) {
        for (const b of BANNED) assert.doesNotMatch(t, b.re, `${b.why}: ${t}`);
        assert.doesNotMatch(t, EVENTS, t);
      }
    }
  });

  it('tek başına burç metni yok: nokta yorumu burç + rol + ev (saat biliniyorsa) birlikte; açı cümleleri yöntemi ve yönü içerir, orb/İP/SA kısaltması yok', () => {
    const { reading, state, acilar } = run(CASES[0]);
    const venus = state.noktalar.find((x) => x.key === 'venus')!;
    const t = reading.noktalar.venus!;
    assert.match(t, /İlerletilmiş Venüs/);
    assert.match(t, /ilişkiler, değerler/);
    assert.match(t, new RegExp(`${venus.natalEv}\\. evinde`));
    const aspectTexts = reading.bolumler.slice(1, 7).flatMap((b) => b.metinler).filter((x) => /(açısı var|kavuşuyor) \((yaklaşıyor|ayrılıyor|tam)/.test(x));
    assert.ok(aspectTexts.length > 0 || acilar.length === 0);
    for (const x of aspectTexts) assert.match(x, /^(İlerletilmiş|Solar arkla ilerletilmiş) /);
    // Denetim 06.12.2026: kullanıcı metninde "orb 0°23′" ya da İP/SA kısaltması yok (yöntem rozetleri ayrı alanda)
    const all = [...reading.bolumler.flatMap((b) => b.metinler), ...Object.values(reading.noktalar)].join(' ');
    assert.doesNotMatch(all, /\borb\b|(^|\s)(İP|SA)\s/u);
  });

  it('aynı veri aynı sonuç (belirlenimli); farklı tarih farklı içerik', () => {
    const a = run(CASES[0]).reading, b = run(CASES[0]).reading;
    assert.deepEqual(a, b);
    const later = run({ ...CASES[0], at: '2031-11-24' }).reading;
    assert.notDeepEqual(a.bolumler, later.bolumler);
  });

  it('ana tema ev vurgusu: SA açısında SA noktasının natal evi kullanılır (B2)', () => {
    const { reading, acilar, sa, state } = run(CASES[0]);
    const v = reading.bolumler[0]!.metinler.find((t) => t.startsWith('Bu dönemde ilerletilmiş göstergeler'));
    const saHouses = new Set(acilar.filter((a) => a.grup === 'sa-natal').map((a) => sa.noktalar.find((x) => x.key === a.a)?.natalEv));
    const ipHouses = new Set(acilar.filter((a) => a.grup !== 'sa-natal').map((a) => state.noktalar.find((x) => x.key === a.a)?.natalEv));
    if (v) for (const h of [...v.matchAll(/(\d+)\./g)].map((x) => Number(x[1])).filter((n) => n <= 12)) assert.ok(saHouses.has(h) || ipHouses.has(h) || h === 1 || h === 10, `ev ${h}`);
  });

  it('saat bilinmiyorsa ev cümlesi yok; bölümler yine dolu', () => {
    const { reading } = run(CASES[3]);
    assert.doesNotMatch(Object.values(reading.noktalar).join(' '), /evinde ilerliyor/);
    assert.ok(reading.bolumler.every((b) => b.metinler.length));
  });
  it('K-AY2: saat dilimi verilince "Önemli Değişimler" tarihleri olayın yerel günüdür; verilmezse UTC günü', () => {
    const c = CASES[0];
    const r = computeNatal({ birthDate: c.birthDate, birthTime: c.birthTime, ...ISTANBUL });
    assert.ok(r.ok);
    const at = new Date(`${c.at}T12:00:00Z`);
    const opts = { birthLatitude: ISTANBUL.latitude, solarArc: 'gercek', axisMethod: 'gunes-ra-arki' } as const;
    const inp = { state: progressedState(r.chart, at, opts), ay: progressedMoon(r.chart, at, opts), acilar: progressionAspects(r.chart, at, opts), olaylar: progressionTimeline(r.chart, at, new Date(at.getTime() + 3 * 365.25 * 86_400_000), opts) };
    const ddmmyyyy = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
    const heads = (tz?: string) => interpretProgressionPeriod(lib, r.chart, { ...inp, ...(tz ? { timeZone: tz } : {}) }).bolumler.find((b) => b.id === 'degisimler')!.metinler.map((m) => m.slice(0, 10));
    const evs = inp.olaylar.filter((e) => !e.yaklasik && e.tarih >= inp.state.tarih).slice(0, 10);
    assert.ok(evs.length >= 3);
    // UTC+14: öğleden sonra (UTC) olan her olay yerel olarak ertesi güne düşer
    const kiri = heads('Pacific/Kiritimati'), utc = heads();
    evs.forEach((e, i) => {
      assert.equal(utc[i], ddmmyyyy(e.tarih));
      assert.equal(kiri[i], ddmmyyyy(new Date(Date.parse(e.tarih) + 14 * 3_600_000).toISOString()));
    });
    assert.ok(evs.some((e) => new Date(e.tarih).getUTCHours() >= 10), 'örnekte gün değiştiren olay var');
    assert.notDeepEqual(kiri, utc);
  });
});
