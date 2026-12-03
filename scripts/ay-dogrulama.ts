/**
 * İlerletilmiş Ay olaylarının BAĞIMSIZ doğrulaması (talimat 03.12.2026 "nihai kalite" §11, §33–§35).
 *
 * Üretim kodunun hesap fonksiyonlarını KULLANMAZ: doğum saatinin UTC'ye çevrilmesi, Julian Day, progresyon (doğrudan JD
 * aritmetiği), ilerletilmiş eksenler (Swiss Ephemeris'in verdiği sağ açıklıkla RAMC), olay arama ve kök bulma burada ayrı
 * yazılmıştır. Yalnız aynı Swiss Ephemeris kütüphanesi ve aynı veri dosyaları kullanılır. Üretim sonuçları yalnız
 * karşılaştırma için en sonda çağrılır.
 *
 * Kişisel veri dosyada yoktur; doğum bilgisi komut satırından verilir:
 *   node scripts/ay-dogrulama.ts --dogum 1990-05-17T14:35 --tz Europe/Istanbul --lat 41.01 --lon 28.95 \
 *        --bas 2024-01-01 --bit 2030-12-31 [--secili 2026-12-03] [--json cikti.json]
 *
 * Değişken etkileri (her biri ayrı çalıştırılır, temel bağımsız hesapla karşılaştırılır):
 *   temel       : SEFLG_SWIEPH, UTC→UT1 (swe_utc_to_jd: artık saniye + ΔT), anahtar 365,242189, swe_calc_ut, görünür konum
 *   moshier     : SEFLG_MOSEPH (dosyasız yöntem)
 *   naif-jd     : UTC'yi UT kabul eden swe_julday (UT1−UTC ve artık saniyeler yok sayılır)
 *   et          : progresyon ET/TT ölçeğinde (swe_calc, JD_ET aritmetiği)
 *   anahtar-*   : 365,2422 / 365,2425 / 365,25 günlük anahtar
 *   ra-beta0    : ilerletilmiş RAMC için Güneş RA'sı enlem yok sayılarak (β = 0) boylamdan (03.12.2026'ya kadarki üretim uzlaşımı)
 *   gercek-konum: SEFLG_TRUEPOS (ışık zamanı ve sapınç yok)
 *   dogum+30sn  : doğum saati 30 saniye kaydırılmış (dakika yuvarlamasının etkisi)
 */
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

import sweph from 'sweph';

const C = sweph.constants;
const EPHE = fileURLToPath(new URL('../ephe', import.meta.url));
const { values: a } = parseArgs({ options: {
  dogum: { type: 'string' }, tz: { type: 'string' }, lat: { type: 'string' }, lon: { type: 'string' },
  bas: { type: 'string' }, bit: { type: 'string' }, secili: { type: 'string' }, json: { type: 'string' },
  jpl: { type: 'string' },
} });
// --jpl: isteğe bağlı JPL DE dosyası (ör. DE440). Yalnız doğrulama içindir; uygulamaya eklenmez.
sweph.set_ephe_path(a.jpl ? `${EPHE};${dirname(a.jpl)}` : EPHE);
if (a.jpl) sweph.set_jpl_file(basename(a.jpl));
if (!a.dogum || !a.tz || !a.lat || !a.lon || !a.bas || !a.bit) {
  console.error('Kullanım: --dogum YYYY-MM-DDTHH:MM --tz IANA --lat --lon --bas YYYY-MM-DD --bit YYYY-MM-DD');
  process.exit(2);
}
const LAT = Number(a.lat), LON = Number(a.lon);

// ---------- Yerel saat → UTC (IANA, tarihsel ofset; üretimdeki natal.ts'ten bağımsız) ----------
function offsetMs(utcMs: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - Math.floor(utcMs / 1000) * 1000;
}
function localToUtcMs(wall: string, tz: string): number {
  const [d, t] = wall.split('T') as [string, string];
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
  const [hh, mm] = t.split(':').map(Number) as [number, number];
  const w = Date.UTC(y, m - 1, dd, hh, mm);
  let u = w;
  for (let i = 0; i < 4; i++) u = w - offsetMs(u, tz);
  return u;
}

// ---------- Zaman ölçekleri ----------
type Variant = { ad: string; flag: number; jd: 'utc' | 'naif'; et: boolean; Y: number; dogumKayma: number; raB0?: boolean };
const BASE: Variant = { ad: 'temel', flag: C.SEFLG_SWIEPH, jd: 'utc', et: false, Y: 365.242189, dogumKayma: 0 };

function msToJd(ms: number, v: Variant): { ut: number; et: number } {
  const d = new Date(ms);
  const sec = d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;
  if (v.jd === 'naif') {
    const ut = sweph.julday(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours() + d.getUTCMinutes() / 60 + sec / 3600, C.SE_GREG_CAL);
    return { ut, et: ut + sweph.deltat(ut) };
  }
  const r = sweph.utc_to_jd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), sec, C.SE_GREG_CAL);
  return { ut: r.data[1], et: r.data[0] };
}
function jdToMs(jd: number, v: Variant, isEt: boolean): number {
  if (v.jd === 'naif' && !isEt) {
    const r = sweph.revjul(jd, C.SE_GREG_CAL);
    const h = r.hour; const H = Math.floor(h); const M = Math.floor((h - H) * 60); const S = ((h - H) * 60 - M) * 60;
    return Date.UTC(r.year, r.month - 1, r.day, H, M) + S * 1000;
  }
  const r = isEt ? sweph.jdet_to_utc(jd, C.SE_GREG_CAL) : sweph.jdut1_to_utc(jd, C.SE_GREG_CAL);
  return Date.UTC(r.year, r.month - 1, r.day, r.hour, r.minute) + r.second * 1000;
}

const norm = (x: number) => ((x % 360) + 360) % 360;
const sd = (x: number) => ((((x % 360) + 540) % 360) - 180);

const PLANETS: Array<[string, number]> = [['sun', C.SE_SUN], ['moon', C.SE_MOON], ['mercury', C.SE_MERCURY], ['venus', C.SE_VENUS], ['mars', C.SE_MARS], ['jupiter', C.SE_JUPITER], ['saturn', C.SE_SATURN], ['uranus', C.SE_URANUS], ['neptune', C.SE_NEPTUNE], ['pluto', C.SE_PLUTO]];
const ASPECTS: Array<[string, number]> = [['conjunction', 0], ['sextile', 60], ['square', 90], ['trine', 120], ['opposition', 180]];
const PHASES = ['yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'dolunay', 'kuculen-siskin', 'son-dordun', 'balzamik'];
const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];

type Ev = { key: string; ms: number; hata: number };

function run(v: Variant, fromMs: number, toMs: number): { events: Ev[]; donusumHatasi: number; donenBayrak: number } {
  const birthMs = localToUtcMs(a.dogum!, a.tz!) + v.dogumKayma;
  const B = msToJd(birthMs, v);
  const JB = v.et ? B.et : B.ut;
  let flagOut = -1;
  const calc = (jd: number, body: number, extra = 0) => {
    const r = v.et ? sweph.calc(jd, body, v.flag | extra) : sweph.calc_ut(jd, body, v.flag | extra);
    if (r.flag < 0) throw new Error(r.error);
    flagOut = r.flag;
    return r.data;
  };
  // Aynı ilerletilmiş JD'deki konumlar bir kez hesaplanır (tarama ve ikiye bölme aynı noktaları paylaşır)
  const memo = new Map<string, number>();
  const lon = (jd: number, body: number) => { const k = `${jd}|${body}`; let x = memo.get(k); if (x === undefined) { x = calc(jd, body)[0]!; if (memo.size > 2e6) memo.clear(); memo.set(k, x); } return x; };
  // Natal noktalar ve evler (doğum anı)
  const natal: Record<string, number> = {};
  for (const [k, b] of PLANETS) natal[k] = lon(JB, b);
  const hN = sweph.houses_ex2(B.ut, 0, LAT, LON, 'P');
  natal.ascendant = hN.data.points[0]!; natal.midheaven = hN.data.points[1]!;
  const armcN = hN.data.points[2]!;
  const cuspsN = hN.data.houses.slice(0, 12);
  // Doğum anındaki Güneş sağ açıklığı (Swiss Ephemeris ekvatoral; üretimdeki atan2 formülünden bağımsız)
  const eps = (jd: number) => (v.et ? sweph.calc(jd, C.SE_ECL_NUT, v.flag) : sweph.calc_ut(jd, C.SE_ECL_NUT, v.flag)).data[0]!;
  // raB0: Güneş enlemi yok sayılarak boylamdan RA (β = 0; üretimdeki uzlaşım). Etkisi ayrı ölçülür.
  const raSun = (jd: number) => {
    if (!v.raB0) return calc(jd, C.SE_SUN, C.SEFLG_EQUATORIAL)[0]!;
    const l = lon(jd, C.SE_SUN) * Math.PI / 180, e = eps(jd) * Math.PI / 180;
    return norm(Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l)) * 180 / Math.PI);
  };
  const raSunN = raSun(JB);
  const hmemo = new Map<number, { cusps: number[]; asc: number; mc: number }>();
  const progHouses = (jd: number) => { let h = hmemo.get(jd); if (!h) { h = progHousesRaw(jd); if (hmemo.size > 1e6) hmemo.clear(); hmemo.set(jd, h); } return h; };
  const progHousesRaw = (jd: number) => {
    const armc = norm(armcN + raSun(jd) - raSunN);
    const h = sweph.houses_armc(armc, LAT, eps(jd), 'P');
    return { cusps: h.data.houses.slice(0, 12), asc: h.data.points[0]!, mc: h.data.points[1]! };
  };
  // Progresyon: JD aritmetiği (ilerletilmiş JD p)
  const toP = (realMs: number) => { const j = msToJd(realMs, v); return JB + ((v.et ? j.et : j.ut) - JB) / v.Y; };
  const toRealMs = (p: number) => jdToMs(JB + (p - JB) * v.Y, v, v.et);
  // Ters dönüşüm tutarlılığı: gerçek → p → gerçek
  const probe = (fromMs + toMs) / 2;
  const donusumHatasi = Math.abs(toRealMs(toP(probe)) - probe);

  const moon = (p: number) => lon(p, C.SE_MOON);
  const fns: Array<[string, (p: number) => number]> = [];
  for (let k = 0; k < 8; k++) fns.push([`faz:${PHASES[k]}`, (p) => sd(moon(p) - lon(p, C.SE_SUN) - k * 45)]);
  for (let k = 0; k < 12; k++) fns.push([`burc:${SIGNS[k]}`, (p) => sd(moon(p) - k * 30)]);
  for (let i = 0; i < 12; i++) fns.push([`natal-ev:${i + 1}`, (p) => sd(moon(p) - cuspsN[i]!)]);
  for (let i = 0; i < 12; i++) fns.push([`ip-ev:${i + 1}`, (p) => sd(moon(p) - progHouses(p).cusps[i]!)]);
  for (const [t, ang] of ASPECTS) {
    const arms = ang === 0 || ang === 180 ? [ang] : [ang, -ang];
    for (const arm of arms) {
      for (const k of [...PLANETS.map(([x]) => x), 'ascendant', 'midheaven']) {
        if (k !== 'moon') fns.push([`aci:natal:${k}:${t}`, (p) => sd(moon(p) - natal[k]! - arm)]);
        if (k === 'moon') continue;
        const body = PLANETS.find(([x]) => x === k)?.[1];
        fns.push([`aci:ilerletilmis:${k}:${t}`, body !== undefined
          ? (p) => sd(moon(p) - lon(p, body) - arm)
          : (p) => { const h = progHouses(p); return sd(moon(p) - (k === 'ascendant' ? h.asc : h.mc) - arm); }]);
      }
    }
  }
  const p0 = toP(fromMs), p1 = toP(toMs), step = 0.01; // ilerletilmiş gün (~3,65 gerçek gün; Ay ~0,13°)
  const events: Ev[] = [];
  for (const [key, f] of fns) {
    let pp = p0, fp = f(p0);
    for (let p = p0 + step; p <= p1 + step; p += step) {
      const q = Math.min(p, p1), fq = f(q);
      if (Math.sign(fq) !== Math.sign(fp) && Math.abs(fq - fp) < 90) {
        // İkiye bölme: ilerletilmiş JD'de 1e-9 gün (gerçek ölçekte ~32 ms). JD ~2,4 milyon olduğu için double çözünürlüğü
        // ~4,7e-10 gündür (gerçek ölçekte ~15 ms); daha sıkı tolerans sayısal olarak anlamsızdır. En çok 80 adım.
        let lo = pp, hi = q, flo = fp;
        for (let it = 0; it < 80 && hi - lo > 1e-9; it++) { const m = (lo + hi) / 2; const fm = f(m); if (Math.sign(fm) === Math.sign(flo)) { lo = m; flo = fm; } else hi = m; }
        const r = (lo + hi) / 2;
        events.push({ key, ms: toRealMs(r), hata: Math.abs(f(r)) * 3600 });
      }
      pp = q; fp = fq;
      if (q === p1) break;
    }
  }
  return { events: events.sort((x, y) => x.ms - y.ms), donusumHatasi, donenBayrak: flagOut };
}

// ---------- Çalıştırma ----------
const fromMs = Date.parse(`${a.bas}T00:00:00Z`), toMs = Date.parse(`${a.bit}T00:00:00Z`);
const VARIANTS: Variant[] = [
  BASE,
  { ...BASE, ad: 'moshier', flag: C.SEFLG_MOSEPH },
  { ...BASE, ad: 'naif-jd', jd: 'naif' },
  { ...BASE, ad: 'et', et: true },
  { ...BASE, ad: 'anahtar-365.2422', Y: 365.2422 },
  { ...BASE, ad: 'anahtar-365.2425', Y: 365.2425 },
  { ...BASE, ad: 'anahtar-365.25', Y: 365.25 },
  { ...BASE, ad: 'ra-beta0', raB0: true },
  { ...BASE, ad: 'gercek-konum', flag: C.SEFLG_SWIEPH | C.SEFLG_TRUEPOS },
  { ...BASE, ad: 'dogum+30sn', dogumKayma: 30_000 },
  ...(a.jpl ? [{ ...BASE, ad: `jpl-${basename(a.jpl)}`, flag: C.SEFLG_JPLEPH }] : []),
];
const results = VARIANTS.map((v) => ({ v, r: run(v, fromMs, toMs) }));
const base = results[0]!.r.events;
const match = (list: Ev[], e: Ev) => list.filter((x) => x.key === e.key).sort((x, y) => Math.abs(x.ms - e.ms) - Math.abs(y.ms - e.ms))[0];
const stats = (d: number[]) => {
  const s = [...d].map(Math.abs).sort((x, y) => x - y);
  return { n: s.length, ort: s.reduce((x, y) => x + y, 0) / (s.length || 1), medyan: s[Math.floor(s.length / 2)] ?? 0, maks: s[s.length - 1] ?? 0 };
};
const fmt = (s: number) => `${s >= 0 ? '+' : '−'}${Math.abs(s).toFixed(1)} sn`;
console.log(`Bağımsız temel: ${base.length} olay · SE ${sweph.version()} · dönen bayrak ${results[0]!.r.donenBayrak} (SWIEPH=${C.SEFLG_SWIEPH}) · dönüşüm gidiş-dönüş hatası ${results[0]!.r.donusumHatasi.toFixed(3)} ms · kök artığı en çok ${Math.max(...base.map((e) => e.hata)).toExponential(2)}″`);
const varOut: Record<string, ReturnType<typeof stats>> = {};
for (const { v, r } of results.slice(1)) {
  const d = base.map((e) => { const m = match(r.events, e); return m && Math.abs(m.ms - e.ms) < 30 * 86_400_000 ? (m.ms - e.ms) / 1000 : NaN; }).filter(Number.isFinite);
  varOut[v.ad] = stats(d);
  console.log(`${v.ad.padEnd(18)} dönen bayrak ${String(r.donenBayrak).padStart(6)} · fark (sn) ort ${varOut[v.ad]!.ort.toFixed(1)} · medyan ${varOut[v.ad]!.medyan.toFixed(1)} · maks ${varOut[v.ad]!.maks.toFixed(1)} (${d.length} olay)`);
}

// ---------- Üretim kodu ile karşılaştırma (yalnız burada çağrılır) ----------
const { initEphemeris } = await import('../src/ephemeris/swiss.ts');
const { computeNatal } = await import('../src/astrology/natal.ts');
const { moonEvents, moonCycle } = await import('../src/astrology/progressed-moon-cycle.ts');
initEphemeris();
const [d, t] = a.dogum.split('T') as [string, string];
const nat = computeNatal({ birthDate: d, birthTime: t, latitude: LAT, longitude: LON, timeZone: a.tz }) as unknown as { ok: boolean; chart: Parameters<typeof moonEvents>[0] };
const natal = nat.chart;
const opts = { birthLatitude: LAT, houseSystem: 'placidus', solarArc: 'gercek', axisMethod: 'gunes-ra-arki' } as const;
const prodEv = moonEvents(natal, new Date(fromMs), new Date(toMs), opts).map((e) => ({
  key: e.tur === 'faz' ? `faz:${e.faz}` : e.tur === 'burc' ? `burc:${e.burc}` : e.tur === 'aci' ? `aci:${e.hedefHarita}:${e.hedef}:${e.aci}` : `${e.tur}:${e.ev}`,
  ms: Date.parse(e.tarih),
}));
if (a.secili) {
  const cyc = moonCycle(natal, new Date(`${a.secili}T12:00:00Z`));
  for (const s of cyc.dongu) prodEv.push({ key: `faz:${s.faz}`, ms: Date.parse(s.bas) });
}
const rows = prodEv.map((e) => {
  const m = match(base, { ...e, hata: 0 });
  const mo = match(results[1]!.r.events, { ...e, hata: 0 });
  return { olay: e.key, uretimUtc: new Date(e.ms).toISOString(), bagimsizUtc: m ? new Date(m.ms).toISOString() : null, farkSn: m ? (e.ms - m.ms) / 1000 : null, moshierFarkSn: m && mo ? (mo.ms - m.ms) / 1000 : null };
}).filter((r) => r.farkSn !== null && Math.abs(r.farkSn) < 30 * 86_400);
const uniq = [...new Map(rows.map((r) => [`${r.olay}|${r.uretimUtc.slice(0, 16)}`, r])).values()];
const st = stats(uniq.map((r) => r.farkSn!));
console.log(`\nÜretim − bağımsız: ${uniq.length} olay · ortalama ${st.ort.toFixed(2)} sn · medyan ${st.medyan.toFixed(2)} sn · maksimum ${st.maks.toFixed(2)} sn`);
for (const r of uniq) console.log(`${r.olay.padEnd(34)} ${fmt(r.farkSn!)}   (Moshier etkisi ${r.moshierFarkSn === null ? '—' : fmt(r.moshierFarkSn)})`);
// Aynı karşılaştırma, Güneş enlemi yok sayılan (β = 0) bağımsız varyanta karşı: kalan farkın bu uzlaşımdan gelip gelmediği
const b0 = results.find((x) => x.v.ad === 'ra-beta0')!.r.events;
const farkB0 = uniq.map((r) => { const m = match(b0, { key: r.olay, ms: Date.parse(r.uretimUtc), hata: 0 }); return m ? (Date.parse(r.uretimUtc) - m.ms) / 1000 : NaN; }).filter(Number.isFinite);
const stB0 = stats(farkB0);
console.log(`Üretim − bağımsız (β = 0 uzlaşımı): ${farkB0.length} olay · ortalama ${stB0.ort.toFixed(2)} sn · medyan ${stB0.medyan.toFixed(2)} sn · maksimum ${stB0.maks.toFixed(2)} sn`);
const jplRes = results.find((x) => x.v.flag === C.SEFLG_JPLEPH);
let stJpl: ReturnType<typeof stats> | null = null;
if (jplRes) {
  const jb = (jplRes.r.donenBayrak & C.SEFLG_JPLEPH) !== 0;
  const farkJ = uniq.map((r) => { const m = match(jplRes.r.events, { key: r.olay, ms: Date.parse(r.uretimUtc), hata: 0 }); return m ? (Date.parse(r.uretimUtc) - m.ms) / 1000 : NaN; }).filter(Number.isFinite);
  stJpl = stats(farkJ);
  console.log(`Üretim − bağımsız JPL (${jplRes.v.ad}, JPL bayrağı döndü: ${jb ? 'evet' : 'HAYIR'}): ${farkJ.length} olay · ortalama ${stJpl.ort.toFixed(2)} sn · medyan ${stJpl.medyan.toFixed(2)} sn · maksimum ${stJpl.maks.toFixed(2)} sn`);
}
if (a.json) writeFileSync(a.json, JSON.stringify({ surum: sweph.version(), varyantlar: varOut, uretim: { ...st, satirlar: uniq }, uretimBeta0: stB0, uretimJpl: stJpl }, null, 2));
