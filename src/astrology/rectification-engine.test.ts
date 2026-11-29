import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris, julianDayUT } from '../ephemeris/swiss.ts';
import { computeNatal } from './natal.ts';
import { DEFAULT_RECT_CONFIG, validateRectConfig, type RectConfig } from './rectification-config.ts';
import { EVENT_CATALOG, EVENT_CATEGORIES, EVENT_TYPES_V2, LEGACY_TYPE_MAP } from './rectification-catalog.ts';
import { runRectification, sunReturnNear, type RectEventInput, type RectInput } from './rectification-engine.ts';
import { solarArcAt, solarReturn, TROPICAL_YEAR_DAYS } from './returns.ts';
import { transitTimeline } from './transits.ts';

/**
 * Rektifikasyon motoru rek-2 (talimat §19–§26, §53). Bütün profiller kurgusaldır; gerçek kişi verisi kullanılmaz (§54).
 * Sentetik olaylar başka modüllerle (transits.ts ve returns.ts) üretilir: motorun bilinen saati geri bulabildiğini sınar,
 * gerçek yaşam olaylarının astrolojik geçerliliğini kanıtlamaz.
 */

const DAY = 86_400_000;
const ISTANBUL = { latitude: 41.01, longitude: 28.95, timeZone: 'Europe/Istanbul' };
const SETTINGS = { houseSystem: 'placidus', nodeType: 'true', rulerSystem: 'modern', solarArc: 'gercek', axisMethod: 'gunes-ra-arki' } as const;
const FAST: RectConfig = { ...DEFAULT_RECT_CONFIG, validation: { ...DEFAULT_RECT_CONFIG.validation, permutations: 20, decoysPerEvent: 5 } };

function synthetic(date: string, time: string, loc: typeof ISTANBUL, n: number): RectEventInput[] {
  const r = computeNatal({ birthDate: date, birthTime: time, ...loc });
  assert.ok(r.ok);
  const c = r.chart;
  const birth = new Date(c.utc);
  const ev: Array<{ type: string; date: string }> = [];
  for (let y = birth.getUTCFullYear() + 6; y <= 2025; y += 3) {
    const hit = transitTimeline(c, new Date(`${y}-01-01T00:00:00Z`), new Date(`${y + 1}-01-01T00:00:00Z`)).find(
      (h) => ['saturn', 'uranus', 'pluto'].includes(h.transiting) && ['ascendant', 'midheaven'].includes(h.natal) && ['conjunction', 'opposition', 'square'].includes(h.type),
    );
    if (hit) ev.push({ type: hit.natal === 'midheaven' ? 'terfi' : 'evlilik', date: hit.exactAt.slice(0, 10) });
  }
  const sunN = c.bodies.find((b) => b.key === 'sun')!.longitude;
  const arcAt = (ms: number) => solarArcAt(sunN, bodyPosition(new Date(birth.getTime() + ((ms - birth.getTime()) / DAY / TROPICAL_YEAR_DAYS) * DAY), 'sun').longitude);
  for (const [ang, lon] of [['midheaven', c.angles!.midheaven.longitude], ['ascendant', c.angles!.ascendant.longitude]] as const) {
    for (const b of c.bodies.filter((x) => ['sun', 'moon', 'venus', 'mars', 'saturn', 'jupiter'].includes(x.key))) {
      const need = (((b.longitude - lon) % 360) + 360) % 360;
      if (need < 8 || need > 60) continue;
      let lo = birth.getTime();
      let hi = lo + 70 * 365.25 * DAY;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (arcAt(mid) < need) lo = mid;
        else hi = mid;
      }
      const d = new Date(lo);
      if (d.getUTCFullYear() <= 2025) ev.push({ type: ang === 'midheaven' ? 'is_degisikligi' : 'ev_degistirme', date: d.toISOString().slice(0, 10) });
    }
  }
  return ev.slice(0, n).map((e, i) => ({ id: `e${i}`, reliability: 'kesin', importance: 8, ...e }));
}

const fixedEvents = (n: number): RectEventInput[] =>
  Array.from({ length: n }, (_, i) => ({ id: `f${i}`, type: i % 2 ? 'terfi' : 'sehir_degistirme', date: `${1995 + i * 2}-0${(i % 9) + 1}-1${i % 9}`, reliability: 'kesin', importance: 7 }));

const minutesOf = (hhmmss: string) => Number(hhmmss.slice(0, 2)) * 60 + Number(hhmmss.slice(3, 5)) + Number(hhmmss.slice(6, 8)) / 60;

describe('Rektifikasyon motoru rek-2', () => {
  before(() => initEphemeris());

  it('katalog: 8 kategori veritabanıyla aynı; her tür geçerli; sağlık türleri hassas; eski türlerin karşılığı var', () => {
    assert.deepEqual([...EVENT_CATEGORIES], ['iliski', 'aile', 'saglik', 'kariyer', 'egitim', 'yerlesim', 'maddi', 'hukuki']);
    for (const t of EVENT_TYPES_V2) {
      const e = EVENT_CATALOG[t];
      assert.ok(e.defaultImportance >= 1 && e.defaultImportance <= 10, t);
      assert.ok(e.angles.length <= 2 && e.houses.length <= 3 && e.planets.length <= 2, `${t}: yapay yüksek puan sınırı`);
      assert.ok(e.houses.every((h) => h >= 1 && h <= 12));
      if (e.category === 'saglik') assert.equal(e.sensitive, true, t);
    }
    for (const v of Object.values(LEGACY_TYPE_MAP)) assert.ok(EVENT_TYPES_V2.includes(v));
  });

  it('yapılandırma: varsayılan geçerli; bilinmeyen alan, adım sırası ve kapalı bütün teknikler reddedilir', () => {
    assert.ok(validateRectConfig(DEFAULT_RECT_CONFIG).ok);
    const extra = validateRectConfig({ ...DEFAULT_RECT_CONFIG, fazla: 1 });
    assert.ok(!extra.ok && extra.errors.some((e) => e.startsWith('fazla')));
    const steps = validateRectConfig({ ...DEFAULT_RECT_CONFIG, scan: { ...DEFAULT_RECT_CONFIG.scan, fineSeconds: 120, coarseSeconds: 60 } });
    assert.ok(!steps.ok);
    const off = validateRectConfig({ ...DEFAULT_RECT_CONFIG, enabled: { solarArc: false, secondary: false, transit: false, primaryDirections: true, solarReturn: false, profection: false } });
    assert.ok(!off.ok, 'yalnız primer direksiyon etkinse hiçbir teknik uygulanmaz');
    const r = runRectification({ birth: { date: '1975-07-09', ...ISTANBUL }, timeKnowledge: { kind: 'bilinmiyor' }, events: fixedEvents(5), settings: SETTINGS }, { ...DEFAULT_RECT_CONFIG, minEvents: 2 } as RectConfig);
    assert.equal(!r.ok && r.code, 'INVALID_CONFIG');
  });

  it('girdi: bağlantılı olaylar tek sayılır; tür, tarih ve önem doğrulanır', () => {
    const base: RectInput = { birth: { date: '1975-07-09', ...ISTANBUL }, timeKnowledge: { kind: 'bilinmiyor' }, events: fixedEvents(5), settings: SETTINGS };
    const linked = runRectification({ ...base, events: base.events.map((e, i) => (i < 2 ? { ...e, linkGroup: 'g1' } : e)) }, FAST);
    assert.equal(!linked.ok && linked.code, 'NOT_ENOUGH_EVENTS');
    const bad = runRectification({ ...base, events: [...base.events.slice(1), { id: 'x', type: 'yok', date: '1970-01-01', reliability: 'kesin', importance: 11 }] }, FAST);
    assert.ok(!bad.ok && bad.code === 'INVALID_INPUT');
    assert.equal(bad.details!.length, 3);
    const win = runRectification({ ...base, timeKnowledge: { kind: 'aralik', from: '05:00', to: '05:00' } }, FAST);
    assert.equal(!win.ok && win.code, 'INVALID_WINDOW');
  });

  it('bilinen saati (06:13) hassas taramayla dakika düzeyinde ilk sırada bulur; puan 100\'e çekilmez; deterministik', () => {
    const events = synthetic('1975-07-09', '06:13', ISTANBUL, 8);
    assert.equal(events.length, 8);
    const input: RectInput = { birth: { date: '1975-07-09', ...ISTANBUL }, timeKnowledge: { kind: 'bilinmiyor' }, events, settings: SETTINGS };
    const r = runRectification(input);
    assert.ok(r.ok);
    const top = r.candidateTimes[0]!;
    assert.ok(Math.abs(minutesOf(top.localTime) - (6 * 60 + 13)) <= 1, `ilk aday ${top.localTime}`);
    assert.ok(top.fit > 0 && top.fit < 100, `uyum ${top.fit}`);
    assert.ok(top.significance >= 0 && top.significance <= 100);
    assert.equal(r.candidateTimes.length, 5);
    for (let i = 1; i < r.candidateTimes.length; i++) assert.ok(r.candidateTimes[i - 1]!.fit >= r.candidateTimes[i]!.fit);
    // 00:00:00–23:59:59: 5 dakikalık 288 nokta + gün sonu.
    assert.equal(r.scanResults.stages[0]!.count, 289);
    assert.equal(r.scanResults.curve.length, 289);
    // Teknik ağırlıkları: primer direksiyon uygulanmadı, kalan ağırlıklar 1'e normalize.
    assert.equal(r.techniqueWeights.notApplied[0]!.technique, 'primaryDirections');
    const sum = Object.values(r.techniqueWeights.applied).reduce((s, x) => s + x!, 0);
    assert.ok(Math.abs(sum - 1) < 1e-3);
    // Olay eşleşmeleri: her aday için her olay var; eşleşmeyenler gizlenmez.
    assert.equal(r.eventMatches.filter((m) => m.rank === 1).length, 8);
    assert.match(r.limitations.join(' '), /olasılık anlamına gelmez/);
    assert.match(r.validationResults.note, /kanıtlamaz/);
    // Deterministik: aynı girdi ve seed aynı sonuç.
    assert.deepEqual(runRectification(input), r);
  });

  it('kademeli tarama ızgara dışındaki saati kaçırmaz (22:47, 5 dk ızgarada yok)', () => {
    const loc = { latitude: 38.419, longitude: 27.128, timeZone: 'Europe/Istanbul' };
    const events = synthetic('1984-02-21', '22:47', loc, 9);
    const r = runRectification({ birth: { date: '1984-02-21', ...loc }, timeKnowledge: { kind: 'aralik', from: '20:00', to: '23:59' }, events, settings: SETTINGS }, FAST);
    assert.ok(r.ok);
    assert.ok(Math.abs(minutesOf(r.candidateTimes[0]!.localTime) - (22 * 60 + 47)) <= 1, r.candidateTimes[0]!.localTime);
    assert.ok(!r.scanResults.curve.some((c) => c.local.slice(11, 16) === '22:47'));
  });

  it('saatler geri alındığında (İstanbul 28.09.1985) iki kez yaşanan saatin ikisi de taranır', () => {
    const r = runRectification({ birth: { date: '1985-09-28', ...ISTANBUL }, timeKnowledge: { kind: 'aralik', from: '00:00', to: '03:00' }, events: fixedEvents(5), settings: SETTINGS }, FAST);
    assert.ok(r.ok);
    // 00:00 (+03) ile 03:00 (+02) arası 4 saat: 49 nokta.
    assert.equal(r.scanResults.curve.length, 49);
    const at0130 = r.scanResults.curve.filter((c) => c.local.slice(11, 16) === '01:30');
    assert.equal(at0130.length, 2);
    assert.deepEqual(at0130.map((c) => c.local.slice(19)), ['+03:00', '+02:00']);
    assert.notEqual(at0130[0]!.utc, at0130[1]!.utc);
    for (const c of r.candidateTimes) {
      const inDouble = c.localTime >= '01:00:00' && c.localTime < '02:00:00';
      assert.equal(c.dstNote !== null, inDouble, `${c.localTime} ${c.utcOffset}`);
    }
  });

  it('saatler ileri alındığında (30.03.1986, 01:00–02:00 yaşanmadı) o saat taranmaz; gece yarısını aşan aralıkta tarih ertesi gün', () => {
    const spring = runRectification({ birth: { date: '1986-03-30', ...ISTANBUL }, timeKnowledge: { kind: 'aralik', from: '00:00', to: '04:00' }, events: fixedEvents(5), settings: SETTINGS }, FAST);
    assert.ok(spring.ok);
    assert.equal(spring.scanResults.curve.length, 37); // 3 saat
    assert.ok(!spring.scanResults.curve.some((c) => c.local.slice(11, 13) === '01'));
    const fromGap = runRectification({ birth: { date: '1986-03-30', ...ISTANBUL }, timeKnowledge: { kind: 'aralik', from: '01:30', to: '04:00' }, events: fixedEvents(5), settings: SETTINGS }, FAST);
    assert.ok(fromGap.ok);
    assert.equal(fromGap.scanResults.curve[0]!.local.slice(11, 25), '02:30:00+03:00', 'yaşanmamış başlangıç ileri kaydırılır');
    const night = runRectification({ birth: { date: '1975-07-09', ...ISTANBUL }, timeKnowledge: { kind: 'aralik', from: '23:00', to: '01:00' }, events: fixedEvents(5), settings: SETTINGS }, FAST);
    assert.ok(night.ok);
    assert.equal(night.searchInterval.crossesMidnight, true);
    assert.equal(night.scanResults.curve.length, 25);
    assert.equal(night.scanResults.curve.at(-1)!.local.slice(0, 10), '1975-07-10');
    assert.match(night.limitations.join(' '), /gece yarısını aşıyor/);
  });

  it('doğrulama ayrımı: 10+ bağımsız olayda %20 olay ayrılır ve aday seçiminde kullanılmaz', () => {
    const events = synthetic('1975-07-09', '06:13', ISTANBUL, 11);
    assert.equal(events.length, 11);
    const r = runRectification({ birth: { date: '1975-07-09', ...ISTANBUL }, timeKnowledge: { kind: 'yaklasik', time: '06:00', toleranceMinutes: 60 }, events, settings: SETTINGS }, FAST);
    assert.ok(r.ok);
    assert.equal(r.validationResults.holdoutEvents, 2);
    assert.equal(r.validationResults.usedEvents, 9);
    assert.equal(r.validationResults.leaveOneOut.length, 9);
    const top = r.eventMatches.filter((m) => m.rank === 1);
    assert.equal(top.filter((m) => m.holdout).length, 2);
    const m = r.candidateTimes[0]!.matched;
    assert.equal(m.uyumlu + m.zayif + m.eslesmeyen, 9);
    assert.ok(['aday-var', 'birden-fazla-guclu-aday', 'ayrim-yapilamadi', 'ek-olay-gerekli'].includes(r.validationResults.outcome));
  });

  it('kayıtlı saat haritası (recordedChart) ve temas sınırı (contactsPerTechnique)', () => {
    const events = synthetic('1975-07-09', '06:13', ISTANBUL, 8);
    const base = { birth: { date: '1975-07-09', ...ISTANBUL }, events, settings: SETTINGS } as const;
    const r = runRectification({ ...base, timeKnowledge: { kind: 'kayitli', time: '06:13', toleranceMinutes: 30 } }, FAST);
    assert.ok(r.ok);
    const rc = r.recordedChart!;
    assert.equal(rc.localTime, '06:13:00');
    assert.ok(rc.fit > 0 && rc.fit <= 100 && rc.coarsePercentile >= 0 && rc.coarsePercentile <= 100);
    // Kayıtlı saat ilk adayla aynı dakikadaysa sırası 1 olmalı; harita ve olaylar adaylarla aynı biçimde.
    if (r.candidateTimes[0]!.localTime.slice(0, 5) === '06:13') assert.equal(rc.rankAmongCandidates, 1);
    assert.equal(rc.chart.cusps.length, 12);
    assert.equal(rc.eventMatches.length, events.length);
    assert.equal(rc.techniqueScores.length, 6);
    const unknown = runRectification({ ...base, timeKnowledge: { kind: 'bilinmiyor' } }, { ...FAST, scan: { ...FAST.scan, clusters: 1 } });
    assert.ok(unknown.ok);
    assert.equal(unknown.recordedChart, null);
    // Temas sınırı yalnız çıktıyı etkiler, puanı değil.
    const one = runRectification({ ...base, timeKnowledge: { kind: 'kayitli', time: '06:13', toleranceMinutes: 30 } }, { ...FAST, contactsPerTechnique: 1 });
    assert.ok(one.ok);
    for (const m of one.eventMatches) {
      const per = new Map<string, number>();
      for (const c of m.contacts) per.set(c.technique, (per.get(c.technique) ?? 0) + 1);
      for (const n of per.values()) assert.ok(n <= 1);
    }
    assert.deepEqual(one.candidateTimes.map((c) => c.fit), r.candidateTimes.map((c) => c.fit));
    assert.ok(r.eventMatches.some((m) => m.contacts.filter((c) => c.technique === 'solarArc').length > 1), 'varsayılan 3 ile birden çok temas');
  });

  it('adaylar tekil ve ayrık; güven aralığı adayı içerir ve sıfır genişlikte değildir (koordinatör bulgusu, 24.11.2026)', () => {
    // Kurgusal profil: hassas taramada iki yakın küme aynı noktaya yakınsıyordu (aynı UTC iki kez, sıfır genişlikli aralık).
    const events: RectEventInput[] = [['mezuniyet', '2012-06-15'], ['ilk_is', '2012-09-03'], ['evlilik', '2016-06-18'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05'], ['cocuk_dogumu', '2021-08-14']]
      .map(([type, date], i) => ({ id: `d${i}`, type: type!, date: date!, reliability: 'kesin', importance: 8 }));
    const r = runRectification({ birth: { date: '1990-05-17', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 }, timeKnowledge: { kind: 'yaklasik', time: '14:30', toleranceMinutes: 60 }, events, settings: SETTINGS }, FAST);
    assert.ok(r.ok);
    const ms = r.candidateTimes.map((c) => Date.parse(c.utc));
    assert.equal(new Set(ms).size, ms.length, 'aynı an iki kez aday olmamalı');
    for (let i = 0; i < ms.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.abs(ms[i]! - ms[j]!) >= 10 * 60_000);
    assert.equal(r.scanResults.clusters.length, r.candidateTimes.length);
    for (const c of r.candidateTimes) {
      const from = Date.parse(c.interval.fromLocal);
      const to = Date.parse(c.interval.toLocal);
      assert.ok(from <= Date.parse(c.utc) && Date.parse(c.utc) <= to, `${c.localTime} aralıkta`);
      assert.ok(to > from, `${c.localTime}: aralık sıfır genişlikte`);
      assert.ok(c.clusterIndex >= 0 && c.clusterIndex < r.scanResults.clusters.length);
    }
  });

  it('§53: aday haritasının ASC/MC değeri bağımsız formülle (Meeus yıldız zamanı + eğiklik) ≤ 0,01°; SR anı returns.ts ile ≤ 2 sn', () => {
    const r = runRectification({ birth: { date: '1975-07-09', ...ISTANBUL }, timeKnowledge: { kind: 'kayitli', time: '06:13', toleranceMinutes: 5 }, events: fixedEvents(5), settings: SETTINGS }, FAST);
    assert.ok(r.ok);
    for (const ct of r.candidateTimes) {
      const ch: (typeof r.candidateCharts)[number] = r.candidateCharts.find((x) => x.rank === ct.rank)!;
      const jd = julianDayUT(new Date(ct.utc));
      const T = (jd - 2451545) / 36525;
      const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - (T * T * T) / 38710000;
      const ramc = (((gmst + ISTANBUL.longitude) % 360) + 360) % 360;
      const eps = (23.439291111 - 0.0130042 * T) * (Math.PI / 180);
      const R = Math.PI / 180;
      const phi = ISTANBUL.latitude * R;
      const mc = (((Math.atan2(Math.sin(ramc * R), Math.cos(ramc * R) * Math.cos(eps)) / R) % 360) + 360) % 360;
      const asc = (((Math.atan2(Math.cos(ramc * R), -(Math.sin(eps) * Math.tan(phi) + Math.cos(eps) * Math.sin(ramc * R))) / R) % 360) + 360) % 360;
      const d = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
      assert.ok(d(ch.midheaven.longitude, mc) < 0.01, `MC ${ch.midheaven.longitude} / ${mc}`);
      assert.ok(d(ch.ascendant.longitude, asc) < 0.01, `ASC ${ch.ascendant.longitude} / ${asc}`);
      assert.ok(Math.abs(minutesOf(ct.localTime) - (6 * 60 + 13)) <= 5 + 1e-9, 'aday tolerans içinde');
    }
    const natal = computeNatal({ birthDate: '1975-07-09', birthTime: '06:13', ...ISTANBUL });
    assert.ok(natal.ok);
    const sun = natal.chart.bodies.find((x) => x.key === 'sun')!.longitude;
    const ref = solarReturn(natal.chart, 2001, null);
    const mine = sunReturnNear(Date.parse('2001-07-09T00:00:00Z'), sun);
    assert.ok(Math.abs(mine.ms - Date.parse(ref.returnAt)) <= 2000, `${new Date(mine.ms).toISOString()} / ${ref.returnAt}`);
  });
});
