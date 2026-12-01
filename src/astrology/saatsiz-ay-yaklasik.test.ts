import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { loadAstroLibrary } from '../interpretation/content/astro.ts';
import { interpretProgressionPeriod } from '../interpretation/astro/progression-reading.ts';
import { holisticTransitReading, transitText } from '../interpretation/astro/transit-reading.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { progressedMoon, progressedState, progressionAspects, progressionTimeline, type ProgressionOptions, type TimelineEvent } from './progression-engine.ts';
import { activeTransits } from './transit-analysis.ts';
import { splitApproximateHits, transitsAt, transitTimeline } from './transits.ts';

/**
 * Denetim 29.11.2026 (Öncelik 1), bulgu 6 ve 7: doğum saati bilinmeyen haritada natal Ay ve İP/SA Ay'a bağlı olaylar kesin
 * an/dakika ile verilmez; `yaklasik` işareti ve aralık döner. Saati bilinen haritada yanıt değişmez.
 */
const PLACE = { timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 };
const SIRAC = { birthDate: '2014-01-01', birthTime: '03:40', ...PLACE };
const ORNEK = { birthDate: '1990-05-17', birthTime: '14:35', ...PLACE };
const chart = (b: { birthDate: string; birthTime: string | null; timeZone: string; latitude: number; longitude: number }): NatalChart => {
  const r = computeNatal(b);
  assert.ok(r.ok);
  return r.chart;
};
const CLOCK = /(?<!\d)([01]\d|2[0-3]):[0-5]\d(?!\d)/u;
const DAY_DATE = /\d{2}\.\d{2}\.\d{4}/u;
const YM = /^\d{4}-(0[1-9]|1[0-2])$/u;

describe('Saati bilinmeyen harita: natal Ay hedefli transitler yaklaşık (bulgu 6)', () => {
  let saatsiz: NatalChart, saatli: NatalChart;
  before(() => {
    initEphemeris();
    saatsiz = chart({ ...SIRAC, birthTime: null });
    saatli = chart(SIRAC);
  });

  it('Açı Takvimi: natal Ay tam anları kesin listeden çıkar, gün aralığı (saatsiz) ile döner; aralık öğle tam anını içerir', () => {
    const raw = transitTimeline(saatsiz, new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
    const moonRaw = raw.filter((h) => h.natal === 'moon');
    assert.ok(moonRaw.length >= 3, 'örnek yılda natal Ay\'a tam anlar var');
    const { kesin, yaklasik } = splitApproximateHits(saatsiz, raw);
    assert.equal(kesin.length, raw.length - moonRaw.length);
    assert.ok(kesin.every((h) => h.natal !== 'moon'));
    assert.ok(yaklasik.length >= 1 && yaklasik.length <= moonRaw.length);
    for (const y of yaklasik) {
      assert.equal(y.yaklasik, true);
      assert.match(y.bas, /^\d{4}-\d{2}-\d{2}$/u);
      assert.match(y.son, /^\d{4}-\d{2}-\d{2}$/u);
      assert.ok(y.bas < y.son);
      assert.equal(Object.keys(y).some((k) => k === 'exactAt'), false, 'kesin an alanı yok');
    }
    for (const h of moonRaw) {
      const d = h.exactAt.slice(0, 10);
      assert.ok(yaklasik.some((y) => y.transiting === h.transiting && y.type === h.type && y.bas <= d && d <= y.son), `${h.transiting} ${h.type} ${d}`);
    }
    // Güneş günde ~1°: Ay'ın gün içi ~13°'lik aralığından geçiş ~1–2 hafta sürer
    const sun = yaklasik.find((y) => y.transiting === 'sun')!;
    const days = (Date.parse(sun.son) - Date.parse(sun.bas)) / 86_400_000;
    assert.ok(days >= 8 && days <= 20, `Güneş aralığı ${days} gün`);
  });

  it('saati bilinen harita: Açı Takvimi aynen (yaklaşık liste boş)', () => {
    const raw = transitTimeline(saatli, new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
    assert.ok(raw.some((h) => h.natal === 'moon'));
    const { kesin, yaklasik } = splitApproximateHits(saatli, raw);
    assert.deepEqual(kesin, raw);
    assert.deepEqual(yaklasik, []);
  });

  it('Transit Analizi: natal Ay hedefinde yaklaşık işareti, orb aralığı, tam an yok, önem düşük; diğer hedefler değişmez', () => {
    const hit = transitTimeline(saatsiz, new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')).find((h) => h.transiting === 'sun' && h.natal === 'moon')!;
    const at = new Date(hit.exactAt);
    const list = activeTransits(saatsiz, at, { withMoon: true, withPass: true, ruler: null });
    const t = list.find((x) => x.transiting === 'sun' && x.natal === 'moon')!;
    assert.ok(t, 'öğle konumuna göre aktif');
    assert.equal(t.yaklasik, true);
    assert.ok(t.orbAraligi && t.orbAraligi.min === 0 && t.orbAraligi.max > 5, JSON.stringify(t.orbAraligi));
    assert.deepEqual(t.gecis, { giris: null, cikis: null, kesinler: [], sureGun: null, orbIciGun: null, donemler: [] });
    assert.equal(t.onem.duzey, 'dusuk');
    assert.ok(t.onem.gerekce.some((g) => g.includes('yaklaşık')));
    for (const x of list.filter((y) => y.natal !== 'moon')) { assert.equal(x.yaklasik, false); assert.equal(x.orbAraligi, null); }
    // Transit Ay (gün içinde hızlı) natal Ay'a: aynı kural
    for (const x of list.filter((y) => y.natal === 'moon')) assert.equal(x.yaklasik, true);
    // Yorum: tam zaman/saat yok, yaklaşık notu var; bütüncül yorumun zamanlamasında natal Ay yok
    const lib = loadAstroLibrary();
    const txt = transitText(lib, saatsiz, t);
    assert.match(txt.natalKarsilik, /yaklaşık/u);
    for (const s of [txt.metin, txt.natalKarsilik, ...txt.evTemalari]) assert.doesNotMatch(s, CLOCK);
    const fmt = (iso: string) => iso.replace('T', ' ').slice(0, 16);
    const zam = holisticTransitReading(lib, list, at.toISOString(), fmt).find((s) => s.tur === 'zamanlama');
    if (zam) assert.doesNotMatch(zam.metin, /natal Ay/u);
  });

  it('saati bilinen harita: aynı transit kesin (yaklaşık değil, geçiş ve tam an dolu)', () => {
    const hit = transitTimeline(saatli, new Date('2026-12-01T00:00:00Z'), new Date('2027-01-31T00:00:00Z')).find((h) => h.transiting === 'sun' && h.natal === 'moon' && h.type === 'conjunction')!;
    const t = activeTransits(saatli, new Date(hit.exactAt), { withMoon: false, withPass: true, ruler: null }).find((x) => x.id === 'sun-moon-conjunction')!;
    assert.equal(t.yaklasik, false);
    assert.equal(t.orbAraligi, null);
    assert.ok(t.gecis!.kesinler.length >= 1 && t.gecis!.giris !== null);
    assert.ok(Math.abs(Date.parse(t.gecis!.kesinler[0]!.at) - Date.parse(hit.exactAt)) < 5 * 60_000);
  });

  it('/transits (transitsAt): natal Ay hedefi yaklaşık işaretli; saatli haritada işaret yok', () => {
    const hit = transitTimeline(saatsiz, new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')).find((h) => h.natal === 'moon')!;
    const a = transitsAt(saatsiz, new Date(hit.exactAt));
    assert.ok(a.some((x) => x.natal === 'moon'));
    for (const x of a) assert.equal(x.yaklasik, x.natal === 'moon');
    for (const x of a.filter((y) => y.natal === 'moon')) assert.ok(x.orbAraligi && x.orbAraligi.max > x.orbAraligi.min);
    for (const x of transitsAt(saatli, new Date('2026-11-23T02:00:00Z'))) { assert.equal(x.yaklasik, false); assert.equal(x.orbAraligi, null); }
  });
});

describe('Saati bilinmeyen harita: İP ve solar arkta Ay\'a bağlı olaylar yaklaşık (bulgu 7)', () => {
  let saatsiz: NatalChart, saatli: NatalChart;
  const opts: ProgressionOptions = { birthLatitude: PLACE.latitude };
  const AT = new Date('2026-11-24T10:00:00Z');
  const FROM = new Date('2020-01-01T00:00:00Z'), TO = new Date('2032-01-01T00:00:00Z');
  before(() => {
    initEphemeris();
    saatsiz = chart({ ...ORNEK, birthTime: null });
    saatli = chart(ORNEK);
  });
  const moonEvent = (e: TimelineEvent) => e.tur === 'faz' || e.a === 'moon' || e.b === 'moon' || e.nokta === 'moon';
  /** Saatsizde yaklaşık olması gereken olay: Ay'sız SA→natal açıları dışında hepsi (İP ilerletilmiş anı doğumla kayar). */
  const approxEvent = (e: TimelineEvent) => !(e.tur === 'aci' && e.grup === 'sa-natal' && e.a !== 'moon' && e.b !== 'moon');

  it('açılar: İP ve Ay\'a bağlı SA açısında kesin an yok, ay/yıl aralığı var; Ay\'sız SA→natal kesin', () => {
    const list = progressionAspects(saatsiz, AT, opts, 5);
    const moon = list.filter((a) => a.grup !== 'sa-natal' || a.a === 'moon' || a.b === 'moon');
    assert.ok(list.some((a) => a.grup !== 'sa-natal' && a.a !== 'moon' && a.b !== 'moon'), 'örnekte Ay dışı İP açısı var');
    for (const a of list) assert.equal(a.yaklasik, moon.includes(a), `${a.grup} ${a.a}-${a.b}`);
    for (const a of moon) {
      assert.deepEqual(a.kesinlesme, []);
      for (const r of a.kesinlesmeAraligi) { assert.match(r.bas, YM); assert.match(r.son, YM); assert.ok(r.bas <= r.son); }
    }
    for (const a of list.filter((x) => !x.yaklasik)) assert.deepEqual(a.kesinlesmeAraligi, []);
    // Saatli haritada hiçbir açı yaklaşık değil
    for (const a of progressionAspects(saatli, AT, opts, 5)) { assert.equal(a.yaklasik, false); assert.deepEqual(a.kesinlesmeAraligi, []); }
  });

  it('zaman çizelgesi: Ay olaylarında yaklaşık + aralık; aralık gerçek doğum 00:00 ve 23:59 olsaydı bulunacak tarihleri kapsar', () => {
    const tl = progressionTimeline(saatsiz, FROM, TO, opts);
    const moonEv = tl.filter(moonEvent);
    assert.ok(moonEv.some((e) => e.tur === 'burc-gecisi') && moonEv.some((e) => e.tur === 'faz') && moonEv.some((e) => e.tur === 'aci'));
    for (const e of tl) assert.equal(e.yaklasik === true, approxEvent(e), `${e.tur} ${e.grup ?? ''} ${e.nokta ?? e.a}`);
    // Ay dışı İP olayları da (İP Güneş–Mars açıları, burç geçişleri, istasyonlar) yaklaşık
    assert.ok(tl.some((e) => e.yaklasik && !moonEvent(e) && e.tur === 'aci'), 'Ay dışı İP açısı yaklaşık');
    assert.ok(tl.some((e) => e.yaklasik && e.tur === 'burc-gecisi' && e.nokta !== 'moon'), 'Ay dışı İP burç geçişi yaklaşık');
    assert.ok(tl.some((e) => e.tur === 'aci' && e.grup === 'sa-natal' && !moonEvent(e) && !e.yaklasik), 'Ay\'sız SA→natal kesin');
    for (const e of tl.filter((x) => x.yaklasik)) { assert.match(e.aralik!.bas, YM); assert.match(e.aralik!.son, YM); assert.ok(e.aralik!.bas <= e.tarih.slice(0, 7) && e.tarih.slice(0, 7) <= e.aralik!.son); }
    // İP Ay burç geçişi: ±12 saat doğum → ±~6 ay (aralık ~12 ay)
    const ing = moonEv.find((e) => e.tur === 'burc-gecisi')!;
    const months = (r: { bas: string; son: string }) => (Number(r.son.slice(0, 4)) - Number(r.bas.slice(0, 4))) * 12 + Number(r.son.slice(5)) - Number(r.bas.slice(5));
    assert.ok(months(ing.aralik!) >= 11 && months(ing.aralik!) <= 13, JSON.stringify(ing.aralik));
    // Bağımsız kontrol: aynı gün 00:00 ve 23:59 doğumlu haritaların (saatli) olay tarihleri aralığın içinde
    const inside = (iso: string, r: { bas: string; son: string }) => {
      const lo = Date.parse(`${r.bas}-01T00:00:00Z`) - 20 * 86_400_000;
      const [y, m] = r.son.split('-').map(Number) as [number, number];
      const hi = Date.UTC(y, m, 1) + 20 * 86_400_000;
      return Date.parse(iso) >= lo && Date.parse(iso) <= hi;
    };
    let checked = 0;
    for (const time of ['00:00', '23:59']) {
      const alt = progressionTimeline(chart({ ...ORNEK, birthTime: time }), new Date('2018-01-01T00:00:00Z'), new Date('2034-01-01T00:00:00Z'), opts);
      for (const e of tl.filter((x) => x.yaklasik && x.grup !== 'sa-natal')) {
        const same = alt.filter((x) => x.tur === e.tur && x.nokta === e.nokta && x.burc === e.burc && x.faz === e.faz && x.a === e.a && x.b === e.b && x.aci === e.aci && x.grup === e.grup);
        const near = same.sort((p, q) => Math.abs(Date.parse(p.tarih) - Date.parse(e.tarih)) - Math.abs(Date.parse(q.tarih) - Date.parse(e.tarih)))[0];
        if (!near) continue;
        assert.ok(inside(near.tarih, e.aralik!), `${time} ${e.tur} ${e.nokta ?? e.a}-${e.b ?? ''} ${near.tarih.slice(0, 10)} ∉ ${JSON.stringify(e.aralik)}`);
        checked++;
      }
    }
    assert.ok(checked >= 20, `${checked} olay karşılaştırıldı`);
  });

  it('saati bilinen harita: zaman çizelgesinde yaklaşık alanı hiç yok (yanıt değişmedi)', () => {
    const tl = progressionTimeline(saatli, FROM, TO, opts);
    assert.ok(tl.length > 0);
    for (const e of tl) { assert.equal('yaklasik' in e, false); assert.equal('aralik' in e, false); }
  });

  it('İP Ay: saatsizde yaklaşık ve ay/yıl aralıkları; saatlide false/null', () => {
    const m = progressedMoon(saatsiz, AT, opts);
    assert.equal(m.yaklasik, true);
    assert.ok(m.aralik && m.aralik.sonrakiBurcGecisi && m.aralik.sonrakiAnaFaz);
    assert.match(m.aralik.sonrakiBurcGecisi.bas, YM);
    const k = progressedMoon(saatli, AT, opts);
    assert.equal(k.yaklasik, false);
    assert.equal(k.aralik, null);
  });

  it('yorum: Ay\'a bağlı cümlelerde gün/ay/yıl tarihi ve kesin orb yok; "Yaklaşık" ay/yıl aralığı var', () => {
    const lib = loadAstroLibrary();
    const state = progressedState(saatsiz, AT, opts);
    const ay = progressedMoon(saatsiz, AT, opts);
    const acilar = progressionAspects(saatsiz, AT, opts);
    const olaylar = progressionTimeline(saatsiz, AT, new Date(AT.getTime() + 3 * 365.25 * 86_400_000), opts);
    const r = interpretProgressionPeriod(lib, saatsiz, { state, ay, acilar, olaylar });
    const duy = r.bolumler.find((b) => b.id === 'duygusal')!;
    for (const t of duy.metinler) assert.doesNotMatch(t, DAY_DATE, t);
    assert.doesNotMatch(r.noktalar.moon ?? '', DAY_DATE);
    const deg = r.bolumler.find((b) => b.id === 'degisimler')!.metinler;
    const approxTexts = deg.filter((t) => t.startsWith('Yaklaşık '));
    const horizon = new Date(AT.getTime() + 2 * 365.25 * 86_400_000).toISOString();
    const expected = olaylar.filter((e) => e.tarih >= AT.toISOString() && e.tarih <= horizon).slice(0, 10).filter((e) => e.yaklasik).length;
    assert.ok(expected >= 1, 'örnekte iki yıl içinde Ay olayı var');
    assert.equal(approxTexts.length, expected);
    for (const t of approxTexts) { assert.doesNotMatch(t, DAY_DATE, t); assert.match(t, /(Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık) \d{4}/u); }
    // Saatli haritada "Yaklaşık" başlıklı olay cümlesi yok
    const rk = interpretProgressionPeriod(lib, saatli, {
      state: progressedState(saatli, AT, opts), ay: progressedMoon(saatli, AT, opts), acilar: progressionAspects(saatli, AT, opts),
      olaylar: progressionTimeline(saatli, AT, new Date(AT.getTime() + 3 * 365.25 * 86_400_000), opts),
    });
    assert.ok(!rk.bolumler.find((b) => b.id === 'degisimler')!.metinler.some((t) => t.startsWith('Yaklaşık ')));
  });
});

describe('Uç noktalar: saatsiz profilde natal Ay yaklaşık', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const NOW = new Date('2026-11-23T02:00:00Z');
  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => { await app.close(); await db.close(); });

  const setup = async (email: string, birthTime: string | null) => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const created = await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: { subject: 'other', declarationVersion: 'taslak-3', label: 'Siraç', birthDate: '01.01.2014', birthTime, birthTimeAccuracy: birthTime ? 'exact' : 'unknown', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' } });
    await approveRelatedProfiles(db);
    assert.equal(created.statusCode, 201, created.body);
    return { h, base: `/v1/profiles/${created.json().id}` };
  };

  it('/transits/timeline: saatsizde natal Ay hitleri `yaklasik` listesinde (gün aralığı); saatlide boş liste ve hitler aynen', async () => {
    const s = await setup('yk-tl-1@x.co', null);
    const j = (await app.inject({ method: 'GET', url: `${s.base}/transits/timeline?from=2026-01-01&to=2027-01-01`, headers: s.h })).json();
    assert.equal(j.natalTimeKnown, false);
    assert.ok(j.hits.every((x: { natal: string }) => x.natal !== 'moon'));
    assert.ok(j.yaklasik.length >= 1 && j.yaklasik.every((x: { natal: string; bas: string; yaklasik: boolean }) => x.natal === 'moon' && x.yaklasik && /^\d{4}-\d{2}-\d{2}$/u.test(x.bas)));
    const k = await setup('yk-tl-2@x.co', '03:40');
    const jk = (await app.inject({ method: 'GET', url: `${k.base}/transits/timeline?from=2026-01-01&to=2027-01-01`, headers: k.h })).json();
    assert.equal(jk.natalTimeKnown, true);
    assert.deepEqual(jk.yaklasik, []);
    assert.ok(jk.hits.some((x: { natal: string }) => x.natal === 'moon'));
  });

  it('/transits/analiz (Ay dahil): saatsizde natal Ay açıları yaklaşık, tam an yok, yaklaşan listesinde yok', async () => {
    const s = await setup('yk-ta-1@x.co', null);
    // Güneş natal Ay'ın öğle konumuna kavuştuğu an (öğle haritasına göre)
    const n = chart({ ...SIRAC, birthTime: null });
    const hit = transitTimeline(n, new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')).find((h) => h.transiting === 'sun' && h.natal === 'moon')!;
    const j = (await app.inject({ method: 'GET', url: `${s.base}/transits/analiz?at=${hit.exactAt}&ay=1`, headers: s.h })).json();
    const moon = j.acilar.filter((a: { natal: string }) => a.natal === 'moon');
    assert.ok(moon.length >= 1);
    for (const a of moon) {
      assert.equal(a.yaklasik, true);
      assert.deepEqual(a.gecis.kesinler, []);
      assert.equal(a.gecis.giris, null);
      assert.equal(a.onem.duzey, 'dusuk');
      assert.doesNotMatch(JSON.stringify(a.yorum), CLOCK);
    }
    assert.ok(j.yaklasan.every((y: { natal: string }) => y.natal !== 'moon'));
    for (const b of j.butuncul ?? []) if (b.tur === 'zamanlama') assert.doesNotMatch(b.metin, /natal Ay/u);
    const now = (await app.inject({ method: 'GET', url: `${s.base}/transits`, headers: s.h })).json();
    for (const a of now.aspects) assert.equal(a.yaklasik, a.natal === 'moon');
  });
});
