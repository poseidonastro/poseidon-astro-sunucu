import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import sweph from 'sweph';

import { bodyPosition, houses, initEphemeris, julianDayUT } from '../ephemeris/swiss.ts';
import { BIG_CITIES, citiesByPlanet, cityReading, davisonFull, davisonNot, davisonSade, lunarFull, lunarSade, NEW_CHART_CONTENT } from '../interpretation/astro/new-charts.ts';
import { BANNED } from '../interpretation/content/tarot.ts';
import { CITY_MAP_KM, CITY_PLANETS, cityHits, distanceKm, lineBases, lineDistanceKm, lineLongitude, mapLines } from './city-map.ts';
import { computeDavison, placeMidpoint } from './davison.ts';
import { lunarPeriod, lunarReturn } from './lunar-return.ts';
import { computeNatal } from './natal.ts';

/** K-456: Ay dönüşü, Davison ve şehir haritası. Kurgusal doğum verileri. */
const YER = { latitude: 41.008238, longitude: 28.978359 }, TZ = 'Europe/Istanbul';
const chart = (birthDate: string, birthTime: string | null) => { const r = computeNatal({ birthDate, birthTime, timeZone: TZ, ...YER }); assert.ok(r.ok); return r.chart; };
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const fark = (a: number, b: number) => Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
const cumle = (t: string) => { assert.match(t, /^\p{Lu}/u, t); assert.match(t, /\.$/u, t); assert.doesNotMatch(t, /[{}]|undefined/u, t); for (const s of t.split(/(?<=\.)\s+/u)) assert.ok(s.split(/\s+/).length <= 32, s); };

describe('K-456 haritaları', () => {
  before(() => initEphemeris());

  it('içerik: yasaklı dil, teknik terim, "sen" ve "taşının/gidin" yok', () => {
    for (const t of Object.values(NEW_CHART_CONTENT).flatMap(({ aciklama: _a, ...c }) => strings(c))) {
      for (const b of BANNED) assert.doesNotMatch(t, b.re, `${b.why}: ${t}`);
      assert.doesNotMatch(t, /(?<!\p{L})(sen|sana|seni|senin|kendine|taşının|gidin|yerleşin|transit|natal|orb|retro|kavuşum|üçgen|kesin|mutlaka)(?!\p{L})/iu, t);
    }
  });

  it('Ay dönüşü: Ay doğum boylamında; dönem 27–28 gün; gezinme kesintisiz; yıl boyunca her gün geçerli dönem', () => {
    const c = chart('1990-05-17', '14:35'), ay = c.bodies.find((b) => b.key === 'moon')!.longitude;
    let p = lunarPeriod(ay, '2026-12-15', TZ);
    for (let i = 0; i < 14; i++) {
      assert.ok(fark(bodyPosition(new Date(p.returnAt), 'moon').longitude, ay) < 0.001);
      const gun = (Date.parse(p.nextAt) - Date.parse(p.returnAt)) / 86_400_000;
      assert.ok(gun > 26.9 && gun < 27.8, String(gun));
      const n = lunarPeriod(ay, p.sonraki, TZ);
      assert.ok(Math.abs(Date.parse(n.returnAt) - Date.parse(p.nextAt)) < 2000, 'sonraki dönem');
      assert.equal(lunarPeriod(ay, n.onceki, TZ).baslangic, p.baslangic, 'önceki dönem');
      p = n;
    }
    for (let d = Temporal.PlainDate.from('2026-01-01'); d.year === 2026; d = d.add({ days: 1 })) {
      const r = lunarPeriod(ay, d.toString(), TZ);
      assert.ok(r.baslangic <= d.toString() && d.toString() < r.sonraki, d.toString());
    }
  });

  it('Ay dönüşü yorumu: 30 dönemde cümleler tam, en çok üçer madde', () => {
    for (const c of [chart('1990-05-17', '14:35'), chart('1988-09-02', '07:50')]) for (let i = 0; i < 15; i++) {
      const r = lunarReturn(c, Temporal.PlainDate.from('2026-12-15').add({ days: i * 28 }).toString(), TZ, YER);
      const s = lunarSade(r.chart), f = lunarFull(r.chart);
      for (const t of [s.sonuc, s.ornek, ...f.gezegenler.map((x) => x.metin), ...f.duygular.map((x) => x.metin)]) cumle(t);
      assert.ok(f.gezegenler.length <= 3 && f.duygular.length <= 3);
      assert.ok(f.gezegenler.every((g) => [1, 4, 7, 10].includes(g.ev)));
    }
  });

  it('Davison: an iki doğumun tam ortası, yer kısa yayın ortası, sıra değişince aynı; saat yoksa ev ve Ay yorumu yok', () => {
    const a = chart('1990-05-17', '14:35'), b = chart('1988-09-02', '07:50'), y2 = { latitude: 35, longitude: 139 };
    const h = computeDavison(a, b, YER, y2), t = computeDavison(b, a, y2, YER);
    assert.equal(Date.parse(h.utc) * 2, Date.parse(a.utc) + Date.parse(b.utc));
    assert.ok(fark(h.bodies[0]!.longitude, bodyPosition(new Date(h.utc), 'sun').longitude) < 1e-9);
    for (const k of ['ascendant', 'midheaven'] as const) assert.ok(fark(h.angles![k].longitude, t.angles![k].longitude) < 1e-9);
    const m = placeMidpoint({ latitude: 10, longitude: 170 }, { latitude: 20, longitude: -170 });
    assert.equal(m.latitude, 15); assert.equal(Math.abs(m.longitude), 180);
    assert.ok(Math.abs(placeMidpoint({ latitude: 0, longitude: -10 }, { latitude: 0, longitude: 30 }).longitude - 10) < 1e-9);
    const f = davisonFull(h);
    assert.equal(f.bolumler.length, 3); assert.equal(davisonNot(h), null);
    for (const x of [davisonSade(h).sonuc, davisonSade(h).ornek, ...f.bolumler.map((q) => q.metin), ...f.acilar.map((q) => q.metin)]) cumle(x);
    // Yavaş gezegen çifti yok, dört kutu birbirinden farklı (K-RA-6 madde 5 ve 8)
    const hizli = new Set(['sun', 'moon', 'mercury', 'venus', 'mars']);
    for (const t2 of ['1960-01-05', '1975-07-19', '1984-11-30', '1992-03-03', '1999-12-12', '2003-06-21']) for (const s2 of ['03:20', '18:45']) {
      const xs = davisonFull(computeDavison(a, chart(t2, s2), YER, YER)).acilar;
      for (const x of xs) { assert.ok(hizli.has(x.a), `${x.a}-${x.b}`); cumle(x.metin); }
      assert.equal(new Set(xs.map((x) => x.metin.split('; ')[1])).size, xs.length);
    }
    const s = computeDavison(a, chart('1988-09-02', null), YER, YER), sf = davisonFull(s);
    assert.equal(s.houses, null); assert.equal(sf.bolumler.length, 0); assert.ok(davisonNot(s));
    assert.ok(sf.acilar.every((x) => x.a !== 'moon' && x.b !== 'moon'));
  });

  it('şehir çizgileri: Güneş çizgisinde MC/ASC Güneş\'in boylamı; bütün gezegenler doğuş/batış çizgisinde ufukta (bağımsız hesap)', () => {
    const utc = new Date(chart('1990-05-17', '14:35').utc), bases = lineBases(utc), gunes = bases[0]!, boylam = bodyPosition(utc, 'sun').longitude;
    for (const lat of [-50, -20, 0, 35, 52]) {
      assert.ok(fark(houses(utc, lat, gunes.mc).midheaven, boylam) < 0.02, `MC ${lat}`);
      assert.ok(fark(houses(utc, lat, lineLongitude(gunes, 'asc', lat)!).ascendant, boylam) < 0.02, `ASC ${lat}`);
      for (const b of bases) for (const k of ['asc', 'dsc', 'mc'] as const) {
        const lon = lineLongitude(b, k, lat)!, p = bodyPosition(utc, b.gezegen);
        const az = sweph.azalt(julianDayUT(utc), sweph.constants.SE_ECL2HOR, [lon, lat, 0], 0, 0, [p.longitude, p.latitude, p.distanceAu]);
        // azimut güneyden batıya ölçülür: doğuş 180°–360°, batış 0°–180°; MC'de 0° ya da 180°
        if (k === 'mc') assert.ok(Math.min(fark(az[0]!, 0), fark(az[0]!, 180)) < 0.2, `${b.gezegen} MC ${az[0]}`);
        else { assert.ok(Math.abs(az[1]!) < 0.05, `${b.gezegen} ${k} ${lat}: ${az[1]}`); assert.equal(az[0]! > 180, k === 'asc'); }
      }
    }
  });

  it('şehir uzaklığı: bilinen mesafe, çizgi üzerinde sıfır, eşik 800 km, gezegen bir kez', () => {
    assert.ok(Math.abs(distanceKm(YER, { latitude: 39.92, longitude: 32.85 }) - 350) < 10);
    const bases = lineBases(new Date(chart('1988-09-02', '07:50').utc));
    for (const b of bases) for (const k of ['asc', 'dsc', 'mc', 'ic'] as const) assert.ok(lineDistanceKm(b, k, { latitude: 30, longitude: lineLongitude(b, k, 30)! }) < 12);
    const doğuda = { latitude: 0, longitude: bases[0]!.mc + 5 };
    assert.ok(Math.abs(lineDistanceKm(bases[0]!, 'mc', doğuda) - 556) < 3);
    for (const s of BIG_CITIES) {
      const h = cityHits(bases, { latitude: s.enlem, longitude: s.boylam });
      assert.ok(h.every((x) => x.km <= CITY_MAP_KM)); assert.equal(new Set(h.map((x) => x.gezegen)).size, h.length);
      const r = cityReading(bases, { latitude: s.enlem, longitude: s.boylam });
      cumle(r.sade.sonuc); cumle(r.sade.ornek); assert.ok(r.etkiler.length <= 3);
    }
    const g = citiesByPlanet(bases);
    assert.deepEqual(g.map((x) => x.gezegen), [...CITY_PLANETS]); assert.ok(g.some((x) => x.sehirler.length > 0)); assert.ok(g.every((x) => x.sehirler.length <= 3));
    for (const l of mapLines(bases)) assert.ok([...l.asc, ...l.dsc].every(([x, y]) => Math.abs(x!) <= 180 && Math.abs(y!) <= 77));
  });
});
