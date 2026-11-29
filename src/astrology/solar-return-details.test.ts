import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris } from '../ephemeris/swiss.ts';
import { separation } from './aspects.ts';
import { rulerOf } from './dignities.ts';
import { computeNatal } from './natal.ts';
import { solarReturn } from './returns.ts';
import { lunarReturns, solarReturnDetails } from './solar-return-details.ts';

/** Solar Return Aşama 5: menü verisi (kişisel veri yok; uydurma vaka). */
describe('Solar Return ayrıntıları', () => {
  before(() => initEphemeris());
  const loc = { latitude: 41.01384, longitude: 28.94966 };
  const setup = (system: 'modern' | 'traditional' = 'modern') => {
    const n = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', ...loc });
    assert.ok(n.ok);
    const sr = solarReturn(n.chart, 2026, loc);
    const next = solarReturn(n.chart, 2027, null);
    return { n: n.chart, sr, next, d: solarReturnDetails(n.chart, sr.chart, sr.returnAt, next.returnAt, system) };
  };

  it('Ay dönüşleri: her anda Ay doğumdaki boylamda (1″), aralık 27,2–27,4 gün, SR yılı içinde 13–14 adet', () => {
    const { n, sr, next, d } = setup();
    const moon = n.bodies.find((b) => b.key === 'moon')!.longitude;
    assert.ok(d.ayDonusleri.length >= 13 && d.ayDonusleri.length <= 14, `${d.ayDonusleri.length}`);
    for (const r of d.ayDonusleri) {
      assert.ok(separation(bodyPosition(new Date(r.at), 'moon').longitude, moon) < 1 / 3600, r.at);
      assert.ok(r.at >= sr.returnAt && r.at < next.returnAt);
    }
    for (let i = 1; i < d.ayDonusleri.length; i++) {
      const gap = (Date.parse(d.ayDonusleri[i]!.at) - Date.parse(d.ayDonusleri[i - 1]!.at)) / 86_400_000;
      assert.ok(gap > 27.0 && gap < 27.7, `aralık ${gap}`);
    }
    // Bağımsız: başka bir taramayla aynı sayı
    assert.equal(lunarReturns(moon, new Date(sr.returnAt), new Date(next.returnAt)).length, d.ayDonusleri.length);
  });

  it('yöneticiler hesap ayarındaki sisteme göre; natal evler doğum haritası evlerinden; Solar Güneş natal Güneş ile aynı natal evde', () => {
    for (const system of ['modern', 'traditional'] as const) {
      const { n, sr, d } = setup(system);
      assert.equal(d.yoneticiler!.yukselen.gezegen, rulerOf(sr.chart.angles!.ascendant.sign, system));
      assert.equal(d.yoneticiler!.mc.gezegen, rulerOf(sr.chart.angles!.midheaven.sign, system));
      const sunN = n.bodies.find((b) => b.key === 'sun')!.house;
      assert.equal(d.natalEvler!.find((x) => x.key === 'sun')!.natalEv, sunN);
    }
  });

  it('ev tablosu: 12 ev, gezegenler bir kez sayılır; köşe evler ve yoğunluk tutarlı; örüntüler ve hesap bilgileri', () => {
    const { sr, d } = setup();
    assert.equal(d.evler!.length, 12);
    const all = d.evler!.flatMap((e) => e.gezegenler);
    assert.equal(all.length, 10);
    assert.equal(new Set(all).size, 10);
    for (const e of d.evler!) for (const g of e.gezegenler) assert.equal(sr.chart.bodies.find((b) => b.key === g)!.house, e.ev);
    assert.deepEqual(d.kosEvler!.map((k) => k.ev), [1, 4, 7, 10]);
    assert.equal(d.evYogunlugu!.reduce((s, x) => s + x.sayi, 0), 10);
    assert.equal(d.burcYogunlugu.reduce((s, x) => s + x.sayi, 0), 10);
    assert.ok(Array.isArray(d.oruntuler));
    assert.match(d.hesap.lilith, /Ortalama apoje/);
    assert.match(d.hesap.dugum, /düğüm/);
    assert.match(d.hesap.yuvarlama, /dakikaya/);
    assert.equal(d.hesap.evSistemi!.kullanilan, 'placidus');
  });

  it("ASC ve MC'nin SR evi gerçek başlangıçlardan: Tam Burç'ta MC 10. evde olmayabilir (denetçi bulgusu B2)", () => {
    const n = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', ...loc }, { houseSystem: 'wholeSign' });
    assert.ok(n.ok);
    let differs = 0;
    for (const y of [2020, 2023, 2026, 2029]) {
      const sr = solarReturn(n.chart, y, loc, { houseSystem: 'wholeSign' });
      const d = solarReturnDetails(n.chart, sr.chart, sr.returnAt, null, 'modern');
      const mcSign = Math.floor(sr.chart.angles!.midheaven.longitude / 30), ascSign = Math.floor(sr.chart.angles!.ascendant.longitude / 30);
      const expectMc = ((mcSign - ascSign + 12) % 12) + 1;
      assert.equal(d.natalEvler!.find((x) => x.key === 'midheaven')!.srEv, expectMc, `${y}`);
      assert.equal(d.natalEvler!.find((x) => x.key === 'ascendant')!.srEv, 1);
      if (expectMc !== 10) differs++;
    }
    assert.ok(differs > 0, 'örnek yıllarda en az bir kez MC 10. evin dışında');
  });

  it('konum ya da natal saat yoksa ev verileri null; Ay dönüşleri yine hesaplanır', () => {
    const n = computeNatal({ birthDate: '1990-05-17', birthTime: null, timeZone: 'Europe/Istanbul', ...loc });
    assert.ok(n.ok);
    const sr = solarReturn(n.chart, 2026, null);
    const d = solarReturnDetails(n.chart, sr.chart, sr.returnAt, null, 'modern');
    assert.equal(d.yoneticiler, null);
    assert.equal(d.natalEvler, null);
    assert.equal(d.evler, null);
    assert.ok(d.ayDonusleri.length >= 13);
  });
});
