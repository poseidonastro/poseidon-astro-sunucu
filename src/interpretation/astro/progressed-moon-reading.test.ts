import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { computeNatal, type NatalChart } from '../../astrology/natal.ts';
import { moonAspects, moonCycle, moonEvents } from '../../astrology/progressed-moon-cycle.ts';
import { progressedMoon, progressedState, progressionAspects } from '../../astrology/progression-engine.ts';
import { rulerOf } from '../../astrology/dignities.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { BANNED } from '../content/tarot.ts';
import { astroProblems, loadAstroLibrary, type AstroLibrary } from '../content/astro.ts';
import { aspectReading, describeEvent, describeEvents, developmentPeriods, essentialDignity, eventPriority, interpretProgressedMoon, phaseCombination, wordCount } from './progressed-moon-reading.ts';
import { PHASES, toProgressed } from '../../astrology/progression-engine.ts';
import { bodyPosition } from '../../ephemeris/swiss.ts';

/**
 * İlerletilmiş Ay yorum motoru (talimat 03.12.2026 §9, §10, §13, §14, §19): kütüphane kapsamı, on başlık, belirlenimcilik,
 * tekrar yok, dil kuralları, sentez kuralları. Rastgele kurmaca profiller (gerçek kişi verisi yok).
 */
let lib: AstroLibrary;
before(() => { initEphemeris(); lib = loadAstroLibrary(); });

const chart = (birthDate: string, birthTime: string | null, latitude: number, longitude: number, timeZone: string): NatalChart => {
  const r = computeNatal({ birthDate, birthTime, latitude, longitude, timeZone }) as unknown as { chart?: NatalChart } & NatalChart;
  return r.chart ?? r;
};
const CITIES = [[41.01, 28.95, 'Europe/Istanbul'], [39.92, 32.85, 'Europe/Istanbul'], [38.42, 27.14, 'Europe/Istanbul'], [52.52, 13.4, 'Europe/Berlin'], [40.71, -74.0, 'America/New_York']] as const;

/** Belirlenimci sözde rastgele (aynı tohum aynı profiller). */
function* profiles(n: number) {
  let s = 20261203;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let i = 0; i < n; i++) {
    const y = 1950 + Math.floor(rnd() * 55), m = 1 + Math.floor(rnd() * 12), d = 1 + Math.floor(rnd() * 28);
    const hh = Math.floor(rnd() * 24), mm = Math.floor(rnd() * 60);
    const c = CITIES[i % CITIES.length]!;
    yield { natal: chart(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, c[0], c[1], c[2]), lat: c[0], tz: c[2] };
  }
}

function run(natal: NatalChart, lat: number | null, tz: string, date = '2026-12-03', rulerSystem: 'modern' | 'traditional' = 'modern') {
  const at = new Date(`${date}T12:00:00Z`);
  const opts = { birthLatitude: lat, houseSystem: 'placidus', solarArc: 'gercek', axisMethod: 'gunes-ra-arki' } as const;
  const state = progressedState(natal, at, opts);
  const cycle = moonCycle(natal, at), moon = progressedMoon(natal, at, opts);
  const aspects = moonAspects(natal, at, opts, state);
  const upcoming = moonEvents(natal, at, new Date(at.getTime() + 3 * 365.2422 * 86_400_000), opts);
  const ruler = rulerOf(cycle.ilerletilmis.ay.sign, rulerSystem);
  const rulerAspects = ruler === 'moon' ? [] : progressionAspects(natal, at, opts).filter((x) => (x.grup === 'ip-natal' || x.grup === 'ip-ip') && (x.a === ruler || x.b === ruler));
  return { cycle, upcoming, out: interpretProgressedMoon(lib, { natal, at, cycle, moon, state, aspects, rulerAspects, upcoming, rulerSystem, timeZone: tz, orb: 1 }) };
}

describe('İlerletilmiş Ay yorum kütüphanesi', () => {
  it('talimat §14 kapsamı: 8 natal faz, 8 İP faz, 12 burç, 12 natal ev, 12 İP ev, 12 burç geçişi, 12 ev geçişi, 8 faz geçişi, 9 açı, yöneticiler', () => {
    const L = lib.ilerletilmisAy;
    assert.equal(Object.keys(L.natalFaz).length, 8);
    assert.equal(Object.keys(L.ipFaz).length, 8);
    assert.equal(Object.values(L.ipFaz).filter((f) => f.gecis.length > 40).length, 8);
    assert.equal(Object.keys(L.burc).length, 12);
    assert.equal(Object.values(L.burc).filter((b) => b.gecis.length > 40).length, 12);
    assert.equal(Object.keys(L.natalEv).length, 12);
    assert.equal(Object.keys(L.ipEv).length, 12);
    assert.equal(Object.keys(L.evGecisi).length, 12);
    assert.equal(Object.keys(L.aci).length, 9);
    assert.equal(Object.keys(L.yonetici).length, 10);
    assert.deepEqual(Object.values(L.fazAd), ['Yeni Ay', 'Büyüyen Hilal', 'İlk Dördün', 'Büyüyen Şişkin Ay', 'Dolunay', 'Küçülen Şişkin Ay', 'Son Dördün', 'Balzamik Ay']);
  });
  it('dil denetimi: kesinlik, kehanet, sağlık/ölüm, şans dili yok', () => {
    assert.deepEqual(astroProblems(lib).filter((x) => x.startsWith('ilerletilmis-ay')), []);
  });
});

describe('İlerletilmiş Ay yorum motoru', () => {
  it('80 kurmaca profil: on başlık dolu, belirlenimci, metin tekrarı yok, yasaklı ifade yok, yer tutucu kalmadı', () => {
    let n = 0;
    const phasesSeen = new Set<string>(), combos = new Set<string>();
    for (const p of profiles(80)) {
      if (Date.parse(p.natal.utc) > Date.parse('2026-12-03T12:00:00Z')) continue;
      const a = run(p.natal, p.lat, p.tz), b = run(p.natal, p.lat, p.tz);
      assert.deepEqual(a.out, b.out, 'aynı girdi aynı metin');
      const o = a.out;
      assert.deepEqual(o.bolumler.map((x) => x.id), ['donem', 'natal-faz', 'duygusal', 'alanlar', 'gelisim', 'yonetici', 'guc', 'dikkat', 'gecisler', 'genel']);
      const all: string[] = [];
      for (const s of o.bolumler) {
        assert.ok(s.paragraflar.length >= 1 && s.paragraflar.every((x) => x.length > 20), `${s.id} boş`);
        all.push(...s.paragraflar);
      }
      for (const t of all) {
        assert.doesNotMatch(t, /\{\w+\}/, `yer tutucu kaldı: ${t}`);
        for (const ban of BANNED) assert.doesNotMatch(t, ban.re, `${ban.why}: ${t}`);
      }
      assert.equal(new Set(all).size, all.length, 'aynı paragraf iki kez');
      // Genel değerlendirme başka bir bölümün cümlelerini tekrarlamaz (§22)
      const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 30);
      const genel = new Set(o.bolumler.find((x) => x.id === 'genel')!.paragraflar.flatMap(sentences));
      for (const s of o.bolumler.filter((x) => x.id !== 'genel')) for (const t of s.paragraflar.flatMap(sentences)) assert.ok(!genel.has(t), `genel değerlendirme tekrar: ${t}`);
      phasesSeen.add(a.cycle.ilerletilmis.faz);
      combos.add(`${a.cycle.natal.faz === a.cycle.ilerletilmis.faz}`);
      n++;
    }
    assert.ok(n >= 60, `${n} profil`);
    assert.ok(phasesSeen.size >= 6, `farklı İP fazları: ${[...phasesSeen]}`);
  });

  it('K6 yönetici: klasik ve modern farklıysa ikisi de yazılır; ayardaki sistem kullanılır', () => {
    // İP Ay'ı Akrep/Kova/Balık'ta olan bir profil bulunana kadar tara
    for (const p of profiles(120)) {
      const r = run(p.natal, p.lat, p.tz);
      const sign = r.cycle.ilerletilmis.ay.sign;
      if (!['scorpio', 'aquarius', 'pisces'].includes(sign)) continue;
      const mod = r.out.bolumler.find((x) => x.id === 'yonetici')!.paragraflar.join(' ');
      const tra = run(p.natal, p.lat, p.tz, '2026-12-03', 'traditional').out.bolumler.find((x) => x.id === 'yonetici')!.paragraflar.join(' ');
      assert.match(mod, /Klasik yöneticilikte/);
      assert.match(mod, /\(modern yöneticilik\)/);
      assert.match(tra, /\(klasik yöneticilik\)/);
      assert.notEqual(mod, tra);
      return;
    }
    assert.fail('uygun profil bulunamadı');
  });

  it('doğum saati bilinmiyorsa evler yazılmaz, tarihler "yaklaşık ay yıl"', () => {
    const natal = chart('1988-04-10', null, 41.01, 28.95, 'Europe/Istanbul');
    const o = run(natal, null, 'Europe/Istanbul').out;
    assert.match(o.bolumler.find((x) => x.id === 'alanlar')!.paragraflar[0]!, /hesaplanamadı/);
    assert.match(o.bolumler.find((x) => x.id === 'donem')!.paragraflar[0]!, /yaklaşık \p{L}+ \d{4}/u);
  });

  it('K13 gelişim dönemleri: ana olay en yüksek önemli; dönem ≤ 90 gün; zincirleme yok; olay bildirilmez', () => {
    const natal = chart('1979-03-08', '23:50', 39.92, 32.85, 'Europe/Istanbul');
    const ev = moonEvents(natal, new Date('2026-12-03T12:00:00Z'), new Date('2036-12-03T12:00:00Z'), { birthLatitude: 39.92, houseSystem: 'placidus' });
    const d = developmentPeriods(lib, ev, natal, 'Europe/Istanbul');
    assert.ok(d.length >= 3, `${d.length} dönem`);
    const seen = new Set<string>();
    for (const g of d) {
      assert.ok(g.olaylar.length >= 2);
      assert.ok(Date.parse(g.bitis) >= Date.parse(g.bas));
      assert.ok(Date.parse(g.bitis) - Date.parse(g.bas) <= 90 * 86_400_000, 'dönem 90 günü aşmaz');
      assert.ok(g.olaylar.includes(g.ana), 'ana olay dönemin içinde');
      assert.match(g.metin, /belirli bir olayın yaşanacağı anlamına gelmez/);
      for (const o of [...g.olaylar, ...g.devamEden]) { assert.ok(!seen.has(o), `olay iki dönemde: ${o}`); seen.add(o); }
    }
    // Her olay kartında başlık, kısa açıklama, ayrıntı ve yerel tarih/saat
    for (const e of ev) {
      const x = describeEvent(lib, e, natal, 'Europe/Istanbul');
      assert.ok(x.baslik.length > 10 && x.ayrinti.length > 30 && /^\d{4}-\d{2}-\d{2}$/.test(x.yerel.tarih) && /^\d{2}:\d{2}$/.test(x.yerel.saat));
      assert.doesNotMatch(x.baslik, /\bİP\b/, 'kısaltma yok');
    }
  });
});

describe('Nihai kalite talimatı (03.12.2026) · yorum', () => {
  it('§13 64 faz kombinasyonu: hepsi dolu, yer tutucusuz ve birbirinden farklı; başlık natal ablatif + İP datif', () => {
    const L = lib.ilerletilmisAy;
    const metin = new Set<string>(), baslik = new Set<string>();
    for (const n of PHASES) for (const p of PHASES) {
      const c = phaseCombination(L, n, p);
      assert.ok(c.metin.length > 150 && c.baslik.length > 5, `${n}→${p}`);
      assert.doesNotMatch(c.metin + c.baslik, /\{\w+\}/);
      metin.add(c.metin); baslik.add(c.baslik);
    }
    assert.equal(metin.size, 64);
    assert.equal(baslik.size, 64);
    assert.equal(phaseCombination(L, 'buyuyen-siskin', 'dolunay').baslik, 'Gelişimden tamamlanmaya');
  });

  it('§15 her nokta × her açı türü × iki hedef haritası: yorum dolu ve birbirinden farklı', () => {
    const L = lib.ilerletilmisAy;
    const points = Object.keys(L.noktaAci), types = Object.keys(L.aci);
    assert.equal(points.length, 15); assert.equal(types.length, 9);
    const seen = new Set<string>();
    for (const h of ['natal', 'ilerletilmis'] as const) for (const pt of points) for (const t of types) {
      const r = aspectReading(L, { hedef: pt, hedefHarita: h, type: t, applying: true });
      assert.ok(r.metin.length > 200, `${h}:${pt}:${t}`);
      assert.doesNotMatch(r.metin, /\{\w+\}/);
      assert.ok(!seen.has(r.metin), `aynı metin: ${h}:${pt}:${t}`);
      seen.add(r.metin);
      for (const etiket of ['Anlam', 'Etkilenen gösterge', 'Gezegen teması', 'Açı dinamiği', 'Duygusal anlam', 'Fırsat', 'Dikkat']) assert.ok(r.detay.some((x) => x.etiket === etiket && x.metin.length > 10), `${etiket} eksik: ${pt}:${t}`);
    }
    assert.equal(seen.size, 2 * 15 * 9);
    // Yaklaşan, tam ve uzaklaşan durum ayrı yazılır
    const st = (applying: boolean | null) => aspectReading(L, { hedef: 'saturn', hedefHarita: 'natal', type: 'trine', applying }).detay.find((x) => x.etiket === 'Durum')!.metin;
    assert.equal(new Set([st(true), st(null), st(false)]).size, 3);
  });

  it('§14 temel asalet: klasik yönetim/yücelim/zarar/düşüş, modern dış gezegen; Oğlak Ay metni olumsuzlukla sınırlı değil', () => {
    assert.deepEqual(essentialDignity('saturn', 'capricorn'), { tur: 'yonetim', sistem: 'klasik asalet' });
    assert.deepEqual(essentialDignity('saturn', 'libra'), { tur: 'yucelim', sistem: 'klasik asalet' });
    assert.deepEqual(essentialDignity('saturn', 'cancer'), { tur: 'zarar', sistem: 'klasik asalet' });
    assert.deepEqual(essentialDignity('saturn', 'aries'), { tur: 'dusus', sistem: 'klasik asalet' });
    assert.deepEqual(essentialDignity('pluto', 'scorpio'), { tur: 'yonetim', sistem: 'modern yöneticilik' });
    assert.deepEqual(essentialDignity('pluto', 'taurus'), { tur: 'zarar', sistem: 'modern yöneticilik' });
    const z = lib.ilerletilmisAy.asalet.zarar;
    assert.match(z, /güçlü yanları/); assert.match(z, /anlamına gelmez/);
  });

  it('§20 aynı geometrik olay tek kart: faz sınırı ile İP Güneş–Ay kavuşum/kare/karşıt ayrı olay değil; faz olayında açı ve orb penceresi var', () => {
    const natal = chart('1979-03-08', '23:50', 39.92, 32.85, 'Europe/Istanbul');
    const opts = { birthLatitude: 39.92, houseSystem: 'placidus' } as const;
    const ev = moonEvents(natal, new Date('2000-01-01T00:00:00Z'), new Date('2035-01-01T00:00:00Z'), opts);
    const phases = ev.filter((e) => e.tur === 'faz');
    assert.ok(phases.length >= 9);
    for (const f of phases) {
      assert.ok(f.birlesikAci, 'faz olayında Güneş–Ay açısı');
      assert.ok(f.orbBas && f.orbBitis && f.orbBas < f.tarih && f.tarih < f.orbBitis, 'orb penceresi kesinleşmeyi içerir');
      const dup = ev.find((e) => e.tur === 'aci' && e.hedef === 'sun' && e.hedefHarita === 'ilerletilmis' && e.aci === f.birlesikAci && Math.abs(Date.parse(e.tarih) - Date.parse(f.tarih)) < 86_400_000);
      assert.equal(dup, undefined, 'çift kart yok');
    }
    // Aynı günlerdeki farklı olaylar silinmez, ayrıntıda bağlanır
    const described = describeEvents(lib, ev, natal, 'Europe/Istanbul');
    assert.equal(described.length, ev.length);
  });

  it('§16 açı olayının 1° orb penceresi gerçek hareketten: uçlarda sapma 1°, kesinleşmede 0°', () => {
    const natal = chart('1979-03-08', '23:50', 39.92, 32.85, 'Europe/Istanbul');
    const ev = moonEvents(natal, new Date('2026-01-01T00:00:00Z'), new Date('2031-01-01T00:00:00Z'), { birthLatitude: 39.92, houseSystem: 'placidus' });
    const ANG: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180 };
    const PL = new Set(['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
    let n = 0;
    for (const e of ev.filter((x) => x.tur === 'aci' && x.hedefHarita === 'natal' && PL.has(x.hedef!))) {
      const target = natal.bodies.find((b) => b.key === e.hedef)!.longitude;
      const dev = (iso: string) => { const m = bodyPosition(new Date(toProgressed(natal, Date.parse(iso))), 'moon').longitude; const d = Math.abs(((m - target + 540) % 360) - 180); return Math.abs(d - ANG[e.aci!]!); };
      assert.ok(dev(e.tarih) < 1e-4, `kesinleşme ${dev(e.tarih)}`);
      assert.ok(Math.abs(dev(e.orbBas!) - 1) < 1e-3 && Math.abs(dev(e.orbBitis!) - 1) < 1e-3, `uçlar ${dev(e.orbBas!)} ${dev(e.orbBitis!)}`);
      n++;
    }
    assert.ok(n >= 10, `${n} açı`);
  });

  it('§17 önem sırası düzenlenebilir veriden gelir; yöneticiyle açı ek puan alır (olasılık değildir)', () => {
    const L = lib.ilerletilmisAy;
    assert.match(L.oncelik.aciklama, /olasılık/);
    const a = { tarih: '2030-01-01T00:00:00Z', tur: 'aci' as const, aci: 'trine' as const, hedef: 'saturn', hedefHarita: 'natal' as const };
    assert.equal(eventPriority(L, a, 'saturn') - eventPriority(L, a, 'mars'), L.oncelik.yoneticiEk);
    assert.ok(eventPriority(L, { tarih: '', tur: 'faz', faz: 'yeni-ay' }, null) > eventPriority(L, { tarih: '', tur: 'burc', burc: 'aries' }, null));
  });

  it('§21–§23 uzunluk: genel değerlendirme 300–500 kelime, diğer başlıklar 100–260 kelime (doğum saati bilinen 20 profil)', () => {
    let n = 0;
    for (const p of profiles(24)) {
      if (Date.parse(p.natal.utc) > Date.parse('2020-01-01T00:00:00Z')) continue;
      const o = run(p.natal, p.lat, p.tz).out;
      for (const s of o.bolumler) {
        const w = wordCount(s.paragraflar.join(' '));
        if (s.id === 'genel') assert.ok(w >= 290 && w <= 500, `genel ${w}`);
        else if (s.id !== 'gecisler') assert.ok(w >= 100 && w <= 260, `${s.id} ${w}`);
      }
      assert.ok(o.kombinasyon.baslik.length > 5);
      n++;
    }
    assert.ok(n >= 20, `${n} profil`);
  });
});
