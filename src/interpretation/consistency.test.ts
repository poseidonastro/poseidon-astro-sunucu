import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { loadDailyContent } from '../astrology/daily-personal.ts';
import { dailyPacket } from '../astrology/daily-engine.ts';
import { DAILY_ORB_POLICY } from '../astrology/orb-policy.ts';
import { dailyReading, loadDailyYorum } from './astro/daily-reading.ts';
import { moonCalendar } from '../astrology/moon-calendar.ts';
import { computeNatal } from '../astrology/natal.ts';
import { dailySky } from '../astrology/sky.ts';
import { transitsAt } from '../astrology/transits.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { interpretTransits } from './astro/periodic-readings.ts';
import { aspectValence, certaintyIssues, crossCheck, duplicateSentences, type Claim } from './consistency.ts';
import { loadAstroLibrary } from './content/astro.ts';

/** Modüller arası tutarlılık (kullanıcı talimatı, 22.11.2026). */
describe('Modüller arası tutarlılık', () => {
  before(() => initEphemeris());
  const astro = loadAstroLibrary();
  const daily = loadDailyContent();
  const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
  const chart = (date: string, time: string | null, opts = {}) => {
    const r = computeNatal({ birthDate: date, birthTime: time, ...ISTANBUL }, opts);
    assert.ok(r.ok);
    return r.chart;
  };

  it('aynı olay aynı hesap: Günlük gökyüzü ile Ay takvimi Ay evrelerini ve retro başlangıçlarını aynı anda verir', () => {
    for (const [y, m] of [[2024, 4], [2026, 11], [2025, 3]] as const) {
      const cal = moonCalendar(y, m, 'Europe/Istanbul');
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const skyEvents = Array.from({ length: days }, (_, i) => dailySky(`${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`, 'Europe/Istanbul').events).flat();
      const skyPhases = skyEvents.filter((e) => e.kind === 'moonPhase') as Array<{ at: string; phase: string }>;
      const calPhases = cal.days.flatMap((d) => d.events).filter((e) => e.kind === 'phase') as Array<{ at: string; phase: string }>;
      assert.equal(skyPhases.length, calPhases.length, `${y}-${m} evre sayısı`);
      for (const p of calPhases) {
        const s = skyPhases.find((x) => x.phase === p.phase);
        assert.ok(s && Math.abs(Date.parse(s.at) - Date.parse(p.at)) <= 2 * 60_000, `${y}-${m} ${p.phase}: gökyüzü ${s?.at} · takvim ${p.at}`);
      }
      const stations = skyEvents.filter((e) => e.kind === 'station' && e.direction === 'retrograde') as Array<{ at: string; body: string }>;
      for (const r of cal.retrogrades) {
        if (!r.start) continue;
        const s = stations.find((x) => x.body === r.body);
        if (s) assert.ok(Math.abs(Date.parse(s.at) - Date.parse(r.start)) <= 6 * 3600_000, `${r.body} retro: gökyüzü ${s.at} · takvim ${r.start}`);
      }
    }
  });

  it('Günlük Astroloji ile Transit Analizi aynı transitleri ve aynı açı niteliğini kullanır; filtre farkı (arka plan orbu) açık; cümleleri tekrar etmez', () => {
    const c = chart('1990-05-17', '14:35');
    for (let d = 0; d < 20; d++) {
      const date = new Date(Date.UTC(2026, 10, 1 + d)).toISOString().slice(0, 10);
      const pk = dailyPacket(c, date, 'Europe/Istanbul');
      const at = new Date(pk.gun.ogle);
      const aspects = transitsAt(c, at);
      const r = dailyReading(pk, loadDailyYorum(), daily, { today: false });
      // §22: aynı an ve aynı 1° filtresi için iki modül aynı açıları bulur (Ay hariç; DSC/IC adlandırması ASC/MC karşıtıdır)
      const norm = (natal: string, type: string) => (natal === 'descendant' ? ['ascendant', 'opposition'] : natal === 'imumCoeli' ? ['midheaven', 'opposition'] : [natal, type]);
      const dailyAt1 = new Set(pk.transitler.filter((t) => t.transiting !== 'moon' && t.orbOgle <= DAILY_ORB_POLICY.hassas).map((t) => { const [n, ty] = norm(t.natal, t.type); return `${t.transiting}|${n}|${ty}`; }));
      assert.deepEqual([...dailyAt1].sort(), aspects.map((a) => `${a.transiting}|${a.natal}|${a.type}`).sort(), date);
      // Arka plan transitleri yalnız Günlük'te ve açıkça işaretli
      for (const t of pk.transitler) if (t.orbEnKucuk > DAILY_ORB_POLICY.hassas) assert.equal(t.kapsam, 'arka-plan', t.id);
      const items = [...r.kisisel.baskin, ...r.kisisel.uzun, ...r.kisisel.kisa];
      const fromDaily = new Set(items.map((m) => { const t = pk.transitler.find((x) => x.id === m.kaynak[0])!; const [n, ty] = norm(t.natal, t.type); return `${t.transiting}|${n}|${ty}`; }));
      for (const k of fromDaily) assert.ok(pk.transitler.some((t) => { const [n, ty] = norm(t.natal, t.type); return `${t.transiting}|${n}|${ty}` === k; }), k);
      // Nitelik iddiaları: iki modül aynı olay için aynı niteliği söyler (tek kaynak)
      const claims: Claim[] = [
        ...aspects.map((a) => ({ modul: 'transit', kapsam: 'kisisel' as const, harita: 'p1', aralik: [at.toISOString(), at.toISOString()] as const, olay: { a: a.transiting, b: a.natal, aci: a.type }, nitelik: aspectValence(a.type), metin: '' })),
        ...items.map((m) => { const t = pk.transitler.find((x) => x.id === m.kaynak[0])!; const [n, ty] = norm(t.natal, t.type); return { modul: 'gunluk', kapsam: 'kisisel' as const, harita: 'p1', aralik: [at.toISOString(), at.toISOString()] as const, olay: { a: t.transiting as string, b: n!, aci: ty! }, nitelik: aspectValence(t.type), metin: m.metin }; }),
      ];
      assert.deepEqual(crossCheck(claims).filter((f) => f.tur === 'celiski'), []);
      const transitTexts = interpretTransits(astro, at.toISOString(), aspects).bolumler.map((b) => b.metin);
      const dailyTexts = [...items, ...r.ask.maddeler, ...r.kariyerPara.kariyer.maddeler, ...r.kariyerPara.para.maddeler, ...r.duygusal.maddeler].map((m) => m.metin);
      assert.deepEqual(duplicateSentences({ transit: transitTexts, gunluk: dailyTexts }, 60), [], `${at.toISOString()} tekrar`);
    }
  });

  it('çelişki denetimi: aynı kapsamda zıt nitelik çelişki; genel ↔ kişisel fark "açıklama gerekli"; farklı haritalar karşılaştırılmaz; tarih aralığı dikkate alınır', () => {
    const base = { aralik: ['2026-11-20', '2026-11-26'] as const, olay: { a: 'saturn', b: 'venus', aci: 'square' }, metin: '' };
    const g: Claim = { ...base, modul: 'burclar', kapsam: 'genel', nitelik: 'uyumlu' };
    const k1: Claim = { ...base, modul: 'transit', kapsam: 'kisisel', harita: 'p1', nitelik: 'zorlayici' };
    const k1b: Claim = { ...base, modul: 'gunluk', kapsam: 'kisisel', harita: 'p1', nitelik: 'uyumlu' };
    const k2: Claim = { ...base, modul: 'gunluk', kapsam: 'kisisel', harita: 'p2', nitelik: 'uyumlu' };
    const later: Claim = { ...k1b, aralik: ['2026-12-10', '2026-12-11'] };
    const f = crossCheck([g, k1, k1b, k2, later]);
    assert.deepEqual(f.map((x) => `${x.tur}:${x.a.modul}-${x.b.modul}`).sort(), ['aciklama-gerekli:burclar-transit', 'celiski:transit-gunluk'].sort());
  });

  it('dil: bütün içerik dosyalarında (astroloji, tarot, rune, numeroloji) kesinlik ve kesin gelecek dili yok', () => {
    const problems: string[] = [];
    const walk = (dir: URL) => {
      for (const f of readdirSync(dir)) {
        const u = new URL(f, dir);
        if (statSync(u).isDirectory()) { walk(new URL(`${f}/`, dir)); continue; }
        if (!f.endsWith('.json')) continue;
        // Tarot kaynak bilgi tabanı (kartlar.json, kurallar.json) kitabın ham iç kaydıdır; kullanıcıya gösterilmez (K95, talimat §18).
        // Kullanıcıya giden kaynak metinleri (kaliplar.json, yorum-*.json) taranmaya devam eder.
        if (dir.href.endsWith('/tarot/kaynak/') && (f === 'kartlar.json' || f === 'kurallar.json')) continue;
        // Numeroloji iç bilgi tabanı (K99): kitabın ham iç kaydı; kullanıcıya gösterilmez.
        if (dir.href.endsWith('/numeroloji/kaynak/')) continue;
        const strings: string[] = [];
        JSON.parse(readFileSync(u, 'utf8'), (k, v) => (typeof v === 'string' && k !== 'aciklama' && k !== 'kaynak' && strings.push(v), v));
        for (const s of strings) for (const why of certaintyIssues(s)) if (why !== '"siz" yerine "sen" hitabı') problems.push(`${f}: ${why}: ${s.slice(0, 80)}`);
      }
    };
    for (const d of ['astro/', 'tarot/', 'rune/', 'numeroloji/']) walk(new URL(`../../content/${d}`, import.meta.url));
    assert.deepEqual(problems.slice(0, 10), []);
  });

  it('ayarlar değişince sonuç değişir (önbellek yok): ev sistemi ev geçişlerini, düğüm türü Kuzey Düğüm konumunu etkiler', () => {
    const p = dailyPacket(chart('1990-05-17', '14:35'), '2026-11-22', 'Europe/Istanbul');
    const w = dailyPacket(chart('1990-05-17', '14:35', { houseSystem: 'wholeSign' }), '2026-11-22', 'Europe/Istanbul');
    const houses = (r: typeof p) => JSON.stringify(r.evler.map((e) => [e.body, e.house]));
    assert.notEqual(houses(p), houses(w));
    const tn = chart('1990-05-17', '14:35').bodies.find((b) => b.key === 'northNode')!.longitude;
    const mn = chart('1990-05-17', '14:35', { nodeType: 'mean' }).bodies.find((b) => b.key === 'northNode')!.longitude;
    assert.notEqual(tn, mn);
  });
});
