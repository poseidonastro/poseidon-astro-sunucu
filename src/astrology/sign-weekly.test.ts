import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { bodyPosition, initEphemeris, type Body } from '../ephemeris/swiss.ts';
import { interpretTransits } from '../interpretation/astro/periodic-readings.ts';
import { crossCheck, duplicateSentences, certaintyIssues, type Claim } from '../interpretation/consistency.ts';
import { loadAstroLibrary } from '../interpretation/content/astro.ts';
import { explainEvent, loadDailyContent } from './daily-personal.ts';
import { dailyPacket } from './daily-engine.ts';
import { dailyReading, loadDailyYorum } from '../interpretation/astro/daily-reading.ts';
import { computeNatal } from './natal.ts';
import { capSentences, generalPersonalDiffers, loadSignContent, solarHouse, weekOf, weeklySignReading } from './sign-weekly.ts';
import { dailySky, localDayBounds } from './sky.ts';
import { transitsAt } from './transits.ts';
import { SIGNS, zodiacOf } from './zodiac.ts';

/** Burçlar haftalık genel yorum + modüller arası tutarlılık talimatının 8 kontrolü (22.11.2026). */
describe('Burçlar · haftalık genel yorum ve tutarlılık', () => {
  before(() => initEphemeris());
  const TZ = 'Europe/Istanbul';
  const c = loadSignContent();
  const daily = loadDailyContent();
  const astro = loadAstroLibrary();
  const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: TZ };
  const WEEKS = ['2026-11-18', '2024-04-08', '2025-03-14'];

  it('hafta Pazartesi–Pazar: Pazar aynı haftada, Pazartesi yeni hafta', () => {
    assert.deepEqual([weekOf('2026-11-22').start, weekOf('2026-11-22').end], ['2026-11-16', '2026-11-22']);
    assert.equal(weekOf('2026-11-23').start, '2026-11-23');
    assert.equal(weekOf('2024-02-29').start, '2024-02-26');
    assert.equal(solarHouse('aries', 'aries'), 1);
    assert.equal(solarHouse('aries', 'pisces'), 2);
    assert.equal(solarHouse('pisces', 'aries'), 12);
  });

  it('1 · aynı olay aynı hesap: haftalık olaylar Günlük gökyüzü olaylarının birleşimidir; evler bağımsız hesapla aynıdır', () => {
    for (const date of WEEKS) {
      const w = weekOf(date);
      const sky = w.days.flatMap((d) => dailySky(d, TZ).events).filter((e) => !(e.kind === 'ingress' && e.body === 'moon'));
      for (const sign of SIGNS) {
        const r = weeklySignReading(c, daily, sign, date, TZ);
        assert.equal(r.olaylar.length, sky.length, `${date} ${sign}`);
        assert.deepEqual(r.olaylar.map((o) => o.kaynak.at).sort(), sky.map((e) => e.at).sort());
        for (const o of r.olaylar) {
          const body = (o.kaynak.tur === 'evre' ? 'moon' : o.kaynak.gezegen) as Body;
          const s = zodiacOf(bodyPosition(new Date(Date.parse(o.kaynak.at!) + (o.kaynak.tur === 'gecis' ? 120_000 : 0)), body).longitude).sign;
          assert.equal(o.kaynak.burc, s, `${o.baslik}`);
          assert.equal(o.kaynak.ev, solarHouse(s, sign));
        }
        for (const k of r.konumlar) {
          const startSign = zodiacOf(bodyPosition(new Date(localDayBounds(w.start, TZ).start), k.kaynak.gezegen as Body).longitude).sign;
          assert.equal(k.kaynak.burc, startSign, `${k.kaynak.gezegen} hafta başı`);
          // Hafta içinde burç değişiyorsa aynı hafta olaylarında o gezegenin geçişi vardır ve metin bunu söyler
          const ingress = r.olaylar.some((o) => o.kaynak.tur === 'gecis' && o.kaynak.gezegen === k.kaynak.gezegen);
          assert.equal(k.kaynak.evSon !== undefined, ingress, `${k.kaynak.gezegen} geçiş`);
          if (k.kaynak.evSon) assert.ok(k.metin.includes(`hafta içinde ${k.kaynak.evSon}. eve geçiyor`), k.metin);
        }
      }
    }
  });

  it('2 · genel yorumlar arasında açıklanamayan çelişki yok: aynı açı 12 burçta aynı nitelikle yorumlanır', () => {
    for (const date of WEEKS) {
      const claims = SIGNS.flatMap((s) => weeklySignReading(c, daily, s, date, TZ).iddialar);
      assert.ok(claims.length > 0, date);
      assert.deepEqual(crossCheck(claims), []);
    }
  });

  it('3 · tarih aralıkları: haftalık iddia yalnızca kendi haftasıyla çakışan iddialarla karşılaştırılır', () => {
    const r = weeklySignReading(c, daily, 'leo', '2026-11-18', TZ);
    const g = r.iddialar[0]!;
    const opposite: Claim = { ...g, modul: 'test', kapsam: 'genel', nitelik: g.nitelik === 'uyumlu' ? 'zorlayici' : 'uyumlu' };
    assert.equal(crossCheck([g, opposite]).length, 1, 'aynı hafta: çelişki bulunur');
    const nextWeek = new Date(localDayBounds('2026-11-24', TZ).noon).toISOString();
    assert.deepEqual(crossCheck([g, { ...opposite, aralik: [nextWeek, nextWeek] }]), [], 'sonraki hafta karşılaştırılmaz');
  });

  it('4 · kopya yok: Burçlar, Günlük gökyüzü, Günlük kişisel ve Transit Analizi aynı cümleyi kullanmaz', () => {
    const date = '2026-11-18';
    const at = new Date(localDayBounds(date, TZ).noon);
    const chart = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...ISTANBUL });
    assert.ok(chart.ok);
    const p = dailyReading(dailyPacket(chart.chart, date, TZ), loadDailyYorum(), daily, { today: false });
    const burc = SIGNS.flatMap((s) => { const r = weeklySignReading(c, daily, s, date, TZ); return [r.giris, ...r.konumlar.map((k) => k.metin), ...r.olaylar.map((o) => o.metin), r.kapanis]; });
    const gokyuzu = weekOf(date).days.flatMap((d) => dailySky(d, TZ).events.map((e) => explainEvent(daily, e)));
    const kisisel = [...p.kisisel.baskin, ...p.kisisel.uzun, ...p.kisisel.kisa, ...p.ask.maddeler, ...p.kariyerPara.kariyer.maddeler, ...p.duygusal.maddeler].map((m) => m.metin);
    const transit = interpretTransits(astro, at.toISOString(), transitsAt(chart.chart, at)).bolumler.map((b) => b.metin);
    assert.deepEqual(duplicateSentences({ burclar: burc, gokyuzu, kisisel, transit }, 40), []);
  });

  it('5 · veri ile metin tutarlı: her madde kendi gezegenini ve ev numarasını anar; dil kuralı', () => {
    const NAMES: Record<string, string> = { sun: 'Güneş', moon: '', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton' };
    for (const sign of SIGNS) {
      const r = weeklySignReading(c, daily, sign, '2026-11-18', TZ);
      for (const it of [...r.konumlar, ...r.olaylar]) {
        assert.ok(it.metin.includes(`${it.kaynak.ev}. ev`), it.metin);
        if (it.kaynak.gezegen && NAMES[it.kaynak.gezegen]) assert.ok(it.metin.includes(NAMES[it.kaynak.gezegen]!), it.metin);
        if (it.kaynak.evB) assert.ok(it.metin.includes(`${it.kaynak.evB}. ev`), it.metin);
        assert.deepEqual(certaintyIssues(it.metin).filter((w) => w !== '"siz" yerine "sen" hitabı'), [], it.metin);
      }
    }
  });

  it('6 · farklı doğum haritaları çelişki sayılmaz; genel ↔ kişisel fark "açıklama gerekli" olur, çelişki olmaz', () => {
    const at = new Date(localDayBounds('2026-11-18', TZ).noon);
    const claimsOf = (id: string, date: string, time: string): Claim[] => {
      const ch = computeNatal({ birthDate: date, birthTime: time, ...ISTANBUL });
      assert.ok(ch.ok);
      return transitsAt(ch.chart, at).map((a) => ({ modul: 'transit', kapsam: 'kisisel' as const, harita: id, aralik: [at.toISOString(), at.toISOString()] as const, olay: { a: a.transiting, b: a.natal, aci: a.type }, nitelik: a.type === 'trine' || a.type === 'sextile' ? 'uyumlu' as const : a.type === 'conjunction' ? 'kavusum' as const : 'zorlayici' as const, metin: '' }));
    };
    const all = [...claimsOf('p1', '1990-05-17', '14:35'), ...claimsOf('p2', '1985-11-02', '06:10'), ...SIGNS.flatMap((s) => weeklySignReading(c, daily, s, '2026-11-18', TZ).iddialar)];
    assert.deepEqual(crossCheck(all).filter((f) => f.tur === 'celiski'), []);
  });

  it('8 · yetersiz veri: doğum saati bilinmiyorsa ev karşılaştırması yapılmaz, açıklama notu uydurulmaz', () => {
    const date = '2026-11-19';
    const at = new Date(localDayBounds(date, TZ).noon);
    const unknown = computeNatal({ birthDate: '1990-05-17', birthTime: null, ...ISTANBUL });
    assert.ok(unknown.ok);
    const houses = dailyPacket(unknown.chart, date, TZ).evler.map((e) => ({ transit: e.body as string, ev: e.house }));
    assert.deepEqual(houses, []);
    assert.equal(generalPersonalDiffers('taurus', at, houses), false);
  });

  it('§6 · açıklama notu yalnızca ilgili durumda: kişisel evler Güneş burcu evleriyle aynıysa not yok, farklıysa var', () => {
    // Gün doğumu civarı doğum + Tam Burç evleri: Yükselen burcu = Güneş burcu → kişisel evler Güneş burcu evleriyle aynı
    let same: ReturnType<typeof computeNatal> | null = null;
    for (let m = 4 * 60; m < 8 * 60 && !same; m += 5) {
      const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const r = computeNatal({ birthDate: '1990-05-17', birthTime: t, ...ISTANBUL }, { houseSystem: 'wholeSign' });
      if (r.ok && r.chart.angles && r.chart.angles.ascendant.sign === r.chart.bodies.find((b) => b.key === 'sun')!.sign) same = r;
    }
    assert.ok(same?.ok);
    const other = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...ISTANBUL });
    assert.ok(other.ok);
    // Haftanın her günü (Güneş'in 22 Kasım'da Yay'a geçtiği hafta dahil): karşılaştırma aynı anda yapılır, gün kayması not üretmez
    for (const date of weekOf('2026-11-19').days) {
      const at = new Date(localDayBounds(date, TZ).noon);
      const housesOf = (ch: Extract<ReturnType<typeof computeNatal>, { ok: true }>['chart']) => dailyPacket(ch, date, TZ).evler.map((e) => ({ transit: e.body as string, ev: e.house }));
      const sameHouses = housesOf(same.chart);
      assert.ok(sameHouses.length > 0, date);
      assert.equal(generalPersonalDiffers('taurus', at, sameHouses), false, date);
      assert.equal(generalPersonalDiffers('taurus', at, housesOf(other.chart)), true, date);
    }
  });
});

describe('Denetim #22: haftalık burç cümle başları', () => {
  it('cümle başı büyük harf; "6. evde" sıra sayısı cümle sonu sayılmaz; i → İ', () => {
    assert.equal(capSentences('pazartesi günü Ay 6. evde. günlük düzeniniz öne çıkar. iş temposu artar.'), 'Pazartesi günü Ay 6. evde. Günlük düzeniniz öne çıkar. İş temposu artar.');
  });
});
