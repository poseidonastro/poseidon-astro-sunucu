import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { bodyEquatorial, greenwichSiderealDegrees, initEphemeris, type Body } from '../ephemeris/swiss.ts';
import { ANGLE_TYPES, arcKm, buildLines, distanceToLineKm, horizonEnds, linePoints, longitudeAt, unitVector, wrap180, type AstroLine } from './astrocartography-core.ts';
import { CITY_PLANETS, lineBases } from './city-map.ts';
import { computeNatal } from './natal.ts';

/** Astrokartografi sayısal doğrulaması. Doğumlar kurgusaldır; jpl: NASA JPL Horizons görünen RA/dec ve Greenwich yıldız zamanı. */
type Profil = { id: string; birthDate: string; birthTime: string; timeZone: string; latitude: number; longitude: number };
type Jpl = { id: string; utc: string; gast: number; cisim: Record<string, { ra: number; dec: number }> };
const oku = <T>(f: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')) as T;
const PROFIL = oku<Profil[]>('astrokartografi-profil.json'), JPL = oku<Jpl[]>('astrokartografi-jpl.json');
const RAD = Math.PI / 180;
const fark = (a: number, b: number) => Math.abs(wrap180(a - b));
const utcOf = (p: Profil) => { const r = computeNatal(p); assert.ok(r.ok); return new Date(r.chart.utc); };
const linesOf = (p: Profil): AstroLine[] => buildLines(lineBases(utcOf(p)));

describe('astrokartografi: 40 hat', () => {
  before(() => initEphemeris());

  it('yedi profilde 10 gezegen × 4 açı = 40 hat, kimlikler benzersiz', () => {
    for (const p of PROFIL) {
      const l = linesOf(p);
      assert.equal(l.length, 40); assert.equal(new Set(l.map((x) => x.id)).size, 40);
      for (const g of CITY_PLANETS) assert.deepEqual(l.filter((x) => x.planetId === g).map((x) => x.id), ANGLE_TYPES.map((a) => `${g}:${a}`));
    }
  });

  it('gök konumu ve yıldız zamanı NASA JPL Horizons ile: RA/dec 1″, yıldız zamanı 1″ içinde; UTC aynı', () => {
    assert.equal(JPL.length, PROFIL.length);
    for (const j of JPL) {
      const utc = utcOf(PROFIL.find((p) => p.id === j.id)!);
      assert.equal(utc.toISOString(), j.utc);
      assert.ok(fark(greenwichSiderealDegrees(utc), j.gast) * 3600 < 1, j.id);
      for (const g of CITY_PLANETS) {
        const b = bodyEquatorial(utc, g as Body);
        assert.ok(fark(b.ra, j.cisim[g]!.ra) * 3600 < 1 && Math.abs(b.dec - j.cisim[g]!.dec) * 3600 < 1, `${j.id} ${g}`);
      }
    }
  });

  /** JPL verisiyle yerel saat açısı ve yükseklik: hat hesabından bağımsız küresel formül. */
  const gokte = (j: Jpl, g: string, lat: number, lon: number) => {
    const { ra, dec } = j.cisim[g]!, H = wrap180(j.gast + lon - ra);
    return { H, yukseklik: Math.asin(Math.sin(lat * RAD) * Math.sin(dec * RAD) + Math.cos(lat * RAD) * Math.cos(dec * RAD) * Math.cos(H * RAD)) / RAD };
  };

  it('MC üst, IC alt meridyen geçişi; aralarında 180° (JPL konumuyla)', () => {
    for (const j of JPL) {
      const l = linesOf(PROFIL.find((p) => p.id === j.id)!);
      for (const g of CITY_PLANETS) {
        const mc = longitudeAt(l.find((x) => x.id === `${g}:mc`)!, 0)!, ic = longitudeAt(l.find((x) => x.id === `${g}:ic`)!, 0)!;
        assert.ok(Math.abs(fark(mc, ic) - 180) < 1e-9, `${j.id} ${g}`);
        assert.ok(Math.abs(gokte(j, g, 0, mc).H) < 0.001, `${j.id} ${g} MC`);
        assert.ok(Math.abs(Math.abs(gokte(j, g, 0, ic).H) - 180) < 0.001, `${j.id} ${g} IC`);
      }
    }
  });

  it('ASC doğuş, DSC batış: yükseklik 0, biraz sonra yükselir / alçalır; iki hat farklı (JPL konumuyla)', () => {
    let n = 0;
    for (const j of JPL) {
      const l = linesOf(PROFIL.find((p) => p.id === j.id)!);
      for (const g of CITY_PLANETS) for (const lat of [-60, -33, 0, 41, 60]) {
        const asc = longitudeAt(l.find((x) => x.id === `${g}:asc`)!, lat), dsc = longitudeAt(l.find((x) => x.id === `${g}:dsc`)!, lat);
        assert.equal(asc === null, dsc === null);
        if (asc === null || dsc === null) continue;
        const a = gokte(j, g, lat, asc), d = gokte(j, g, lat, dsc);
        assert.ok(Math.abs(a.yukseklik) < 0.001 && Math.abs(d.yukseklik) < 0.001, `${j.id} ${g} ${lat}`);
        assert.ok(a.H < 0 && a.H > -180, 'doğuş: saat açısı eksi'); assert.ok(d.H > 0 && d.H < 180, 'batış: saat açısı artı');
        assert.ok(gokte({ ...j, gast: j.gast + 1 }, g, lat, asc).yukseklik > 0); assert.ok(gokte({ ...j, gast: j.gast + 1 }, g, lat, dsc).yukseklik < 0);
        assert.ok(fark(asc, dsc) > 1); n++;
      }
    }
    assert.ok(n > 300, String(n));
  });

  it('uzaklık: kaba kuvvetle 0,15 km içinde; kutup, 180° geçişi ve birleşim uçları dahil', () => {
    const ek = buildLines([{ gezegen: 'a', dec: 0.0001, mc: 20 }, { gezegen: 'b', dec: 28.5, mc: -179.9 }, { gezegen: 'c', dec: -28.5, mc: 179.9 }]);
    const yer = [[41, 29], [-33.9, 151.2], [78.2, 15.6], [-54.8, -68.3], [0, 180], [-18.1, 178.4], [21.3, -157.9], [83.5, 10], [-77.8, 166.7]] as const;
    for (const l of [...linesOf(PROFIL[0]!), ...ek]) {
      const dik = l.angleType === 'mc' || l.angleType === 'ic', sinir = 90 - Math.abs(l.dec);
      const nokta = Array.from({ length: 9001 }, (_, i) => {
        const t = -90 + i / 50, lat = dik ? t : sinir * Math.sin(t * RAD);
        const h = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat * RAD) * Math.tan(l.dec * RAD)))) / RAD;
        return unitVector(lat, dik ? l.mc + (l.angleType === 'ic' ? 180 : 0) : l.mc + (l.angleType === 'asc' ? -h : h));
      });
      for (const [a, o] of yer) {
        const p = unitVector(a, o); let m = Infinity;
        for (const q of nokta) m = Math.min(m, arcKm(p, q));
        const d = distanceToLineKm(l, a, o);
        // Kaba kuvvet ancak biraz büyük çıkabilir (adım 0,02°)
        assert.ok(m - d > -1e-6 && m - d < 0.15, `${l.id} ${a},${o}: ${d} / ${m}`);
      }
    }
  });

  it('çizim: ASC ve DSC aynı iki uçta birleşir, çizgide boylam sıçraması yok, her nokta hattın üstünde', () => {
    for (const p of PROFIL) for (const l of linesOf(p)) {
      const n = linePoints(l);
      for (const [o, a] of n) assert.ok(distanceToLineKm(l, a, o) < 0.01, l.id);
      for (let i = 1; i < n.length; i++) assert.ok(Math.abs(n[i]![0] - n[i - 1]![0]) < 60, `${l.id} ${i}`);
    }
    for (const b of lineBases(utcOf(PROFIL[0]!))) {
      const [asc, dsc] = buildLines([b]);
      for (const [a, o] of horizonEnds(asc!)) for (const l of [asc!, dsc!]) assert.ok(distanceToLineKm(l, a, o) < 1e-3, l.id);
    }
  });

  it('profil değişince hatlar değişir: her profil çifti farklı, dört dakika yaklaşık 1° kaydırır', () => {
    const hepsi = PROFIL.map(linesOf);
    for (let i = 0; i < hepsi.length; i++) for (let k = i + 1; k < hepsi.length; k++) assert.ok(hepsi[i]!.filter((l, n) => fark(l.mc, hepsi[k]![n]!.mc) > 0.5).length >= 36, `${i}-${k}`);
    const a = linesOf({ ...PROFIL[0]!, birthTime: '14:35' }), b = linesOf({ ...PROFIL[0]!, birthTime: '14:39' });
    for (let i = 0; i < 40; i++) assert.ok(Math.abs(fark(a[i]!.mc, b[i]!.mc) - 1) < 0.06, a[i]!.id);
  });
});
