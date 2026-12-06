import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { explainEvent, loadDailyContent } from '../../astrology/daily-personal.ts';
import { dailyPacket, skyPacket } from '../../astrology/daily-engine.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { bodyPosition, initEphemeris, type Body } from '../../ephemeris/swiss.ts';
import { DAILY_ORB_POLICY } from '../../astrology/orb-policy.ts';
import { checkDaily } from './daily-check.ts';
import { dailyReading, fmtOrb, loadDailyYorum, PLANET, skyReading, sureMetni, vocRange, type DailyReading, type Item } from './daily-reading.ts';

/**
 * Burç modülü denetimi (06.12.2026) regresyonları: kişisel günlük yorumda öğle orbu etiketi (B2), açı evresinin tek kaynaktan
 * yazılması (B3), kalıp birleştirme dilbilgisi, aynı gezegenin kendi konumuyla açısı, Ay aksı cümlesi, iç kodların kullanıcı
 * metninden çıkması ve öneri cümlelerinin bir çıktıda bir kez geçmesi; Genel Gökyüzü özetinde özne ve kalan süre.
 * Profiller kurgusaldır (denetimin 12 profili; her Güneş burcundan bir doğum tarihi, İstanbul).
 */
const TZ = 'Europe/Istanbul';
const IST = { latitude: 41.0082, longitude: 28.9784, timeZone: TZ };
const PROFILES: ReadonlyArray<[string, string | null]> = [
  ['1991-04-05', '08:15'], ['1987-05-03', '13:40'], ['1993-06-02', '22:05'], ['1984-07-10', '06:30'], ['1996-08-01', '17:20'], ['1989-09-04', '10:00'],
  ['1992-10-06', '03:45'], ['1986-11-07', '19:10'], ['1994-12-03', null], ['1982-01-06', '11:55'], ['1998-02-02', '15:25'], ['1990-03-03', '00:50'],
];
const DATES = ['2026-12-06', '2026-12-09'];
const ANGLE: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180 };
const sep = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const SLOW = new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

type Run = { key: string; p: ReturnType<typeof dailyPacket>; r: DailyReading; natal: Map<string, number> };

describe('Günlük Astroloji · burç denetimi regresyonları (06.12.2026)', () => {
  before(() => initEphemeris());
  const c = loadDailyContent();
  const Y = loadDailyYorum();
  const runs: Run[] = [];
  before(() => {
    for (const [bd, bt] of PROFILES) {
      const nr = computeNatal({ birthDate: bd, birthTime: bt, ...IST });
      assert.ok(nr.ok);
      const natal = new Map(nr.chart.bodies.map((b) => [b.key as string, b.longitude]));
      for (const date of DATES) {
        const p = dailyPacket(nr.chart, date, TZ, 'modern', skyPacket(date, TZ));
        runs.push({ key: `${bd} ${bt} ${date}`, p, r: dailyReading(p, Y, c, { today: false }), natal });
      }
    }
  });
  const items = (r: DailyReading): Item[] => [...r.kisisel.baskin, ...r.kisisel.uzun, ...r.kisisel.kisa, ...r.kisisel.evler, ...r.kisisel.lunasyon,
    ...r.ask.maddeler, ...r.ask.arkaPlan, ...r.ask.evler, ...r.kariyerPara.kariyer.maddeler, ...r.kariyerPara.kariyer.arkaPlan, ...r.kariyerPara.kariyer.evler,
    ...r.kariyerPara.para.maddeler, ...r.kariyerPara.para.arkaPlan, ...r.kariyerPara.para.evler, ...r.duygusal.maddeler, ...r.duygusal.evler];
  /** Bağımsız orb (motorun tarama kodu kullanılmaz): transit gezegen konumu ile natal boylam arasındaki açı farkı. */
  const orbAt = (run: Run, t: { transiting: string; natal: string; type: string }, ms: number) =>
    Math.abs(sep(bodyPosition(new Date(ms), t.transiting as Body).longitude, run.natal.get(t.natal)!) - ANGLE[t.type]!);
  const userText = (r: DailyReading) => JSON.stringify({ ...r, surum: null });
  /**
   * Bağımsız orb dönemi taraması (burç denetimi 2; motorun transitPass'i kullanılmaz): öğleden geriye ve ileriye 12 saatlik
   * adımlarla, orb arka plan sınırı içinde kaldığı sürece işaretli farkın sıfırdan geçişleri (kesinleşmeler) sayılır.
   * Orb sınırın dışına çıkınca tarama durur: sonraki bir orb dönemindeki kesinleşme bu döneme sayılmaz.
   */
  const lonCache = new Map<string, number>();
  const periodCache = new Map<string, { before: number; after: number }>();
  const exactsInPeriod = (run: Run, t: { transiting: string; natal: string; type: string }, noon: number) => {
    const key = `${run.key}|${t.transiting}|${t.natal}|${t.type}`;
    const hit = periodCache.get(key);
    if (hit) return hit;
    const lim = DAILY_ORB_POLICY.arkaPlan[t.transiting as Body] ?? 1;
    const A = ANGLE[t.type]!;
    const nl = run.natal.get(t.natal)!;
    const lonAt = (ms: number) => {
      const k = `${t.transiting}|${ms}`;
      let v = lonCache.get(k);
      if (v === undefined) { v = bodyPosition(new Date(ms), t.transiting as Body).longitude; lonCache.set(k, v); }
      return v;
    };
    const orb = (ms: number) => Math.abs(sep(lonAt(ms), nl) - A);
    const fs = (A === 0 || A === 180 ? [A] : [A, -A]).map((g) => (ms: number) => ((((lonAt(ms) - nl - g) % 360) + 540) % 360) - 180);
    const cross = (a: number, b: number) => fs.some((f) => { const x = f(a), y = f(b); return Math.sign(x) !== Math.sign(y) && Math.abs(x - y) < 90; });
    const step = 12 * 3_600_000, max = 3 * 365 * 86_400_000;
    let before = 0, after = 0;
    for (let ms = noon - step; ms > noon - max && orb(ms) <= lim; ms -= step) if (cross(ms, ms + step)) before++;
    for (let ms = noon + step; ms < noon + max && orb(ms) <= lim; ms += step) if (cross(ms - step, ms)) after++;
    const r = { before, after };
    periodCache.set(key, r);
    return r;
  };
  const durumOf = (teknik: string | undefined) => teknik?.match(/gün içinde kesinleşen|kesinleşmeler arası|orbu daralan \(bu geçişte yeni kesinleşme yok\)|kesinleşme öncesi|yaklaşan|uzaklaşan/u)?.[0];

  it('B2: "Öğle 12:00 orbu" bağımsız öğle orbuna eşit; "hassas etki (1° içinde)" yalnız öğle orbu 1° içindeyse; etiketsiz orb öğle değeri', () => {
    let n = 0;
    for (const run of runs) {
      const noon = Date.parse(run.p.gun.ogle);
      for (const x of items(run.r)) {
        const t = run.p.transitler.find((u) => u.id === x.kaynak[0]);
        if (!t || !PLANET[t.natal] || t.yaklasik) continue;
        const o = orbAt(run, t, noon);
        const m = x.teknik?.match(/Öğle 12:00 orbu (\d+°\d{2}′)/u);
        if (m) { n++; assert.ok(Math.abs(o - (Number(m[1]!.split('°')[0]) + Number(m[1]!.split('°')[1]!.slice(0, 2)) / 60)) < 0.02, `${run.key} ${x.baslik}: ${m[1]} ≠ ${o.toFixed(3)}`); }
        if (x.teknik?.includes('hassas etki (1° içinde)')) assert.ok(o <= 1.005, `${run.key} ${x.baslik}: öğle orbu ${o.toFixed(3)} > 1°`);
        assert.doesNotMatch(x.teknik ?? '', /Orb [^(]*\(öğle/u, `${run.key}: eski etiket`);
        const plain = /(?<!dar )orb (\d+°\d{2}′)/u.exec(x.metin)?.[1];
        if (plain) assert.equal(plain, fmtOrb(t.orbOgle), `${run.key} ${x.baslik}`);
      }
    }
    assert.ok(n > 100, `kontrol edilen öğle orbu az: ${n}`);
  });

  it('B3: hiçbir madde hem "yaklaşıyor" hem "kesinleşme sonrası / geride bırakıyor" demez; evre bağımsız orb eğilimine ve ileride kesinleşme olmasına uyar', () => {
    let yaklas = 0, sonra = 0, daralan = 0;
    for (const run of runs) {
      const noon = Date.parse(run.p.gun.ogle);
      for (const x of items(run.r)) {
        const a = /kesinleşmeye yaklaş/u.test(x.metin), b = /kesinleşme sonrası|geride bırakıyor/u.test(x.metin);
        assert.ok(!(a && b), `${run.key} ${x.baslik}: çelişen evre → ${x.metin}`);
        const t = run.p.transitler.find((u) => u.id === x.kaynak[0]);
        if (!t || !PLANET[t.natal] || t.yaklasik || t.transiting === 'moon' || t.kesinlesmeler.length) continue;
        const trend = orbAt(run, t, noon + 3_600_000) - orbAt(run, t, noon);
        if (a) {
          yaklas++;
          assert.ok(trend < 0, `${run.key} ${x.baslik}: "yaklaşıyor" ama orb açılıyor`);
          if (SLOW.has(t.transiting)) assert.ok(exactsInPeriod(run, t, noon).after > 0, `${run.key} ${x.baslik}: "yaklaşıyor" ama bu orb döneminde ileride kesinleşme yok`);
        }
        if (b) { sonra++; assert.ok(trend > 0, `${run.key} ${x.baslik}: "geride / sonrası" ama orb daralıyor`); }
        if (/orbu şu sıralar daralıyor/u.test(x.metin)) { daralan++; assert.ok(trend < 0 && exactsInPeriod(run, t, noon).after === 0, `${run.key} ${x.baslik}`); }
      }
    }
    assert.ok(yaklas > 0 && sonra > 0 && daralan > 0, `örneklem: yaklaşan ${yaklas}, sonrası ${sonra}, kesinleşmeden daralan ${daralan}`);
    // Denetimin örneği: Neptün □ Mars, 06.12.2026 (bu geçişte yeniden kesinleşmiyor)
    const ex = runs.find((x) => x.key === '1991-04-05 08:15 2026-12-06')!;
    const nm = items(ex.r).find((x) => x.kaynak[0] === 'neptune-square-mars');
    assert.ok(nm && /orbu şu sıralar daralıyor/u.test(nm.metin) && !/kesinleşmeye yaklaş/u.test(nm.metin), nm?.metin ?? "madde yok");
    for (const run of runs) assert.deepEqual(checkDaily(run.p, run.r).filter((i) => i.kod.startsWith('faz') || i.kod === 'orb-hatasi'), [], run.key);
  });

  it('kalıp birleştirme: "evinizi … etkileniyor", fiilsiz "Açının değdiği yer", "Satürn\'ün Satürn ile", çift "arasında", adsız lunasyon yok', () => {
    const P = Object.values(PLANET).join('|');
    for (const run of runs) {
      const t = userText(run.r);
      assert.doesNotMatch(t, /evinizi \([^)]*\)[^.]{0,80}etkileniyor/u, run.key);
      assert.doesNotMatch(t, /Açının değdiği yer/u, run.key);
      assert.doesNotMatch(t, new RegExp(`(${P})'\\p{L}+ (doğum haritanızdaki )?\\1 ile`, 'u'), run.key);
      assert.doesNotMatch(t, new RegExp(`(${P})–\\1 `, 'u'), run.key);
      assert.doesNotMatch(t, /arasında [^.;"]{0,60}arasında (uzlaşma|orta yol)/u, run.key);
      assert.doesNotMatch(t, /Lunasyon saat/u, run.key);
    }
  });

  it('Ay aksı: Genel Özet aks cümlesi lunasyonun kendi aksının anlamını taşır (6–12 aksında 4–10 anlamı yok)', () => {
    let n = 0;
    for (const run of runs) {
      const lun = run.p.lunasyonlar.find((l) => l.kisisel?.aks);
      if (!lun || !run.p.saatBiliniyor) continue;
      const aks = lun.kisisel!.aks!;
      const a = Math.min(...aks) <= 6 ? Math.min(...aks) : Math.max(...aks) - 6;
      const text = Object.values(run.r.genelOzet).flatMap((s) => s?.paragraflar ?? []).join(' ');
      assert.doesNotMatch(text, /kişisel ihtiyaçlarla dış dünyanın beklentileri/u, run.key);
      if (/ev aksınızda/u.test(text)) { n++; assert.ok(text.includes(`ev aksınızda ${Y.aksKisa[`${a}-${a + 6}`]!} arasındaki`), `${run.key}: ${a}-${a + 6}`); }
    }
    assert.ok(n > 0, 'aks cümlesi örneklemde yok');
  });

  it('yaşam alanı menülerinde gezegenin kendi konumuyla açısı yalnız alanın doğal göstergesiyse yer alır', () => {
    const OK: Record<string, readonly string[]> = { ask: ['venus', 'mars'], kariyer: ['sun', 'jupiter', 'saturn'], para: ['venus', 'jupiter'] };
    for (const run of runs) {
      const menus: Array<[string, readonly Item[]]> = [['ask', [...run.r.ask.maddeler, ...run.r.ask.arkaPlan]], ['kariyer', [...run.r.kariyerPara.kariyer.maddeler, ...run.r.kariyerPara.kariyer.arkaPlan]], ['para', [...run.r.kariyerPara.para.maddeler, ...run.r.kariyerPara.para.arkaPlan]]];
      for (const [m, xs] of menus) for (const x of xs) {
        const t = run.p.transitler.find((u) => u.id === x.kaynak[0]);
        if (t && t.transiting === t.natal) assert.ok(OK[m]!.includes(t.transiting), `${run.key} ${m}: ${x.baslik}`);
      }
    }
  });

  it('iç kod ve yöntem metni kullanıcı metninde yok; öneri ve süre notu cümleleri bir çıktıda en çok bir kez', () => {
    const once = [...Object.values(Y.bakis).flat(), ...Object.values(Y.bakisMenu).flatMap((v) => Object.values(v).flat()),
      'Bu temada acele etmek yerine sürecin kendi temposunda gelişmesine alan tanımak yararlı olabilir.'];
    for (const run of runs) {
      const t = userText(run.r);
      assert.doesNotMatch(t, /gunluk-orb-\d|orb politika|Swiss Ephemeris|Ay Takvimi ile aynı yöntem/u, run.key);
      for (const s of once) assert.ok(t.split(s).length - 1 <= 1, `${run.key}: "${s}" birden çok kez`);
    }
  });

  it('Genel Gökyüzü: özet cümlesinde özne düşmez; Ay günün son dakikalarında burç değiştiriyorsa "günün geri kalanı" denmez', () => {
    for (const date of ['2026-08-12', '2026-11-30', '2026-12-01', '2026-12-03', '2026-12-06', '2026-12-09', '2026-12-12', '2026-12-17', '2026-12-24', '2027-01-03']) {
      const s = skyPacket(date, TZ);
      const g = skyReading(s, (e) => explainEvent(c, e), c.burcTema, { today: false });
      for (const e of g.olaylar) assert.doesNotMatch(e.anlam, /Swiss Ephemeris|Ay Takvimi ile aynı yöntem/u, date);
      if (!g.genelOzet) continue;
      const t = g.genelOzet.paragraflar.join(' ');
      assert.doesNotMatch(t, /kesinleşiyor; (?!bu )[^.]{5,200}ilişkilendirilir/u, `${date}: ${t}`);
      const a0 = s.ayBurcAraliklari;
      if (a0.length > 1 && Date.parse(s.dayEndUtc) - Date.parse(a0[1]!.from) < 3_600_000) assert.doesNotMatch(t, /günün geri kalanı/u, `${date}: ${t}`);
    }
    const t = skyReading(skyPacket('2027-01-03', TZ), (e) => explainEvent(c, e), c.burcTema, { today: false }).genelOzet!.paragraflar.join(' ');
    assert.match(t, /son dakikalarında/u, t);
  });

  it('denetim 2 · evre orb dönemine göre: "yaklaşan / kesinleşme öncesi / kesinleşmeler arası" yalnız bağımsız taramada bu orb döneminde kesinleşme varsa', () => {
    let n = 0, sonrakiDonem = 0;
    for (const run of runs) {
      const noon = Date.parse(run.p.gun.ogle);
      for (const x of items(run.r)) {
        const t = run.p.transitler.find((u) => u.id === x.kaynak[0]);
        const durum = durumOf(x.teknik);
        if (!t || !durum || !SLOW.has(t.transiting) || !PLANET[t.natal] || t.yaklasik || t.kesinlesmeler.length) continue;
        n++;
        const { before, after } = exactsInPeriod(run, t, noon);
        const narrowing = orbAt(run, t, noon + 3_600_000) < orbAt(run, t, noon - 3_600_000);
        const beklenen = before && after ? 'kesinleşmeler arası' : after ? (narrowing ? 'yaklaşan' : 'kesinleşme öncesi') : narrowing ? 'orbu daralan (bu geçişte yeni kesinleşme yok)' : 'uzaklaşan';
        assert.equal(durum, beklenen, `${run.key} ${x.baslik}: önce ${before}, sonra ${after}, daralan ${narrowing}`);
        if (!after) assert.doesNotMatch(x.metin, /kesinleşmeye yaklaş|kesinleşme öncesi aşama|kesinleşmeler arasındaki aşama|iki kesinleşme arasında/u, `${run.key} ${x.baslik}: ${x.metin}`);
        // Denetimin hata biçimi: motorun geçişinde ileride kesinleşme var ama arada orb dışına çıkılıyor → kişisel maddenin
        // zamanlama cümlesi aralığı yazar (menü maddeleri zamanlama cümlesi taşımaz)
        const kisiselMadde = [...run.r.kisisel.baskin, ...run.r.kisisel.uzun, ...run.r.kisisel.kisa].includes(x);
        if (!after && kisiselMadde && t.gecis!.kesinler.some((k) => Date.parse(k.at) > noon)) { sonrakiDonem++; assert.match(x.metin, /sınırının dışında/u, `${run.key} ${x.baslik}`); }
      }
    }
    assert.ok(n > 100 && sonrakiDonem >= 10, `örneklem: ${n} madde, sonraki dönemde kesinleşen ${sonrakiDonem}`);
  });

  it('denetim 2 · örnek P12 Jüpiter □ Ay (06.12.2026): bu dönemde kesinleşme yok; orb dışı aralık tarihleri bağımsız orbla doğrulanır', () => {
    const run = runs.find((x) => x.key === '1990-03-03 00:50 2026-12-06')!;
    const xs = items(run.r).filter((x) => x.kaynak[0] === 'jupiter-square-moon');
    assert.ok(xs.length > 0, 'madde yok');
    for (const x of xs) {
      assert.equal(durumOf(x.teknik), 'orbu daralan (bu geçişte yeni kesinleşme yok)', x.teknik ?? '');
      assert.doesNotMatch(x.metin, /kesinleşmeye yaklaş|kesinleşme öncesi aşama/u, x.metin);
    }
    const k = run.r.kisisel;
    const main = [...k.baskin, ...k.uzun, ...k.kisa].find((x) => x.kaynak[0] === 'jupiter-square-moon')!;
    assert.match(main.metin, /bu orb döneminde kesinleşme yok/u, main.metin);
    assert.match(main.metin, /21\.01\.2027 ile 28\.06\.2027 arasında 2,5° sınırının dışında kalıyor/u, main.metin);
    assert.match(main.metin, /11\.07\.2027/u, main.metin);
    // Bağımsız tarih denetimi: bu madde ve bütün çıktılardaki "A ile B arasında X° sınırının dışında" aralıkları
    const day = (dmy: string, plusDays = 0) => Temporal.PlainDate.from(dmy.split('.').reverse().join('-')).add({ days: plusDays }).toZonedDateTime({ timeZone: TZ }).epochMilliseconds;
    let gaps = 0;
    for (const r of runs) for (const x of items(r.r)) {
      const t = r.p.transitler.find((u) => u.id === x.kaynak[0]);
      if (!t || !PLANET[t.natal]) continue;
      for (const m of x.metin.matchAll(/(\d\d\.\d\d\.\d{4}) ile (\d\d\.\d\d\.\d{4}) arasında (\d+(?:,\d+)?)° sınırının dışında/gu)) {
        gaps++;
        const lim = Number(m[3]!.replace(',', '.'));
        assert.ok(orbAt(r, t, day(m[1]!)) <= lim + 1e-6 && orbAt(r, t, day(m[1]!, 1)) > lim, `${r.key} ${x.baslik}: çıkış ${m[1]}`);
        assert.ok(orbAt(r, t, day(m[2]!)) > lim && orbAt(r, t, day(m[2]!, 1)) <= lim + 1e-6, `${r.key} ${x.baslik}: giriş ${m[2]}`);
        for (let ms = day(m[1]!, 1); ms <= day(m[2]!); ms += 86_400_000) assert.ok(orbAt(r, t, ms) > lim, `${r.key} ${x.baslik}: aralık içinde orb ${orbAt(r, t, ms).toFixed(3)}`);
      }
    }
    assert.ok(gaps >= 10, `doğrulanan aralık az: ${gaps}`);
  });

  it('denetim 2 · hafif durum: Uranüs (R) △ Jüpiter (P3) uzak kesinleşme yüzünden "kesinleşmeler arası" demez, orb dışı aralığı yazar', () => {
    const run = runs.find((x) => x.key === '1993-06-02 22:05 2026-12-06')!;
    const k = run.r.kisisel;
    const x = [...k.baskin, ...k.uzun, ...k.kisa].find((i) => i.kaynak[0] === 'uranus-trine-jupiter')!;
    assert.ok(x, 'madde yok');
    assert.equal(durumOf(x.teknik), 'uzaklaşan', x.teknik ?? '');
    assert.doesNotMatch(x.metin, /kesinleşmeler arası|iki kesinleşme arasında/u, x.metin);
    assert.match(x.metin, /sınırının dışında kalıyor/u, x.metin);
  });

  it('denetim 2 · küçük metin: "Yeni Ay" yazımı, doğal süre, ertesi güne taşan Boşlukta Ay, Altmışlık adı, teknik satırda tekrar yok', () => {
    for (const f of ['gunluk.json', 'burclar.json', 'gunluk-yorum.json']) assert.doesNotMatch(readFileSync(new URL(`../../../content/astro/${f}`, import.meta.url), 'utf8'), /Yeniay|[Ss]ekstil/u, f);
    assert.equal(sureMetni(7), '7 dakika');
    assert.equal(sureMetni(120), '2 saat');
    assert.equal(sureMetni(135), '2 saat 15 dakika');
    assert.equal(vocRange({ start: '2026-08-12T17:36:00Z', end: '2026-08-13T10:18:00Z' }, '2026-08-12', TZ), '20:36–ertesi gün 13:18');
    assert.equal(vocRange({ start: '2026-08-11T20:00:00Z', end: '2026-08-12T03:00:00Z' }, '2026-08-12', TZ), 'önceki gün 23:00–06:00');
    assert.equal(vocRange({ start: '2026-08-12T05:00:00Z', end: '2026-08-12T10:00:00Z' }, '2026-08-12', TZ), '08:00–13:00');
    let voc = 0;
    for (const date of ['2026-08-12', '2026-12-06', '2026-12-09', '2027-01-03']) {
      const g = skyReading(skyPacket(date, TZ), (e) => explainEvent(c, e), c.burcTema, { today: false });
      for (const e of g.olaylar) {
        assert.doesNotMatch(`${e.ad} ${e.anlam} ${e.iliski ?? ''}`, /\b0 saat|Yeniay|[Ss]ekstil/u, date);
        // Bitiş başlangıçtan önce görünüyorsa ertesi gün belirtilmiş olmalı
        for (const m of e.anlam.matchAll(/(\d\d:\d\d)–(\d\d:\d\d) arası/gu)) { voc++; assert.ok(m[2]! > m[1]!, `${date}: ${m[0]}`); }
      }
    }
    assert.ok(voc > 0);
    let alt = 0;
    for (const run of runs) {
      const u = userText(run.r);
      assert.doesNotMatch(u, /[Ss]ekstil|\b0 saat \d/u, run.key);
      alt += (u.match(/Altmışlık|altmışlık/gu) ?? []).length;
      for (const x of items(run.r)) {
        assert.doesNotMatch(x.teknik ?? '', /Retro \(R\)/u, run.key);
        const m = x.teknik?.match(/Öğle 12:00 orbu (\S+) · gün içinde en dar (\S+)/u);
        if (m) assert.notEqual(m[1], m[2], `${run.key} ${x.baslik}: aynı orb iki kez`);
      }
    }
    assert.ok(alt > 0, 'Altmışlık örneklemde yok');
  });
});
