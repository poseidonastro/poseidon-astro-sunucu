import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { explainEvent, loadDailyContent } from '../../astrology/daily-personal.ts';
import { dailyPacket, skyPacket } from '../../astrology/daily-engine.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { checkDaily, sanitizeDaily } from './daily-check.ts';
import { dailyReading, loadDailyYorum, skyReading, type DailyReading } from './daily-reading.ts';

/**
 * Günlük Astroloji yorum katmanı ve doğruluk denetimi (günlük astroloji geliştirme talimatı §10–§23, §27). Profiller
 * sentetiktir; 10 profil × 10 tarih içinden 40'tan fazla profil-tarih birleşimi (§27: en az 30). Tarihler yalnız test
 * verisidir (§26): tutulmalar, yaz saati geçişleri, Dolunay, Yeni Ay, retro günleri ve sıradan günler.
 */
const PLACES = {
  ist: { latitude: 41.0082, longitude: 28.9784, timeZone: 'Europe/Istanbul' }, ber: { latitude: 52.52, longitude: 13.405, timeZone: 'Europe/Berlin' },
  nyc: { latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' }, tok: { latitude: 35.6762, longitude: 139.6503, timeZone: 'Asia/Tokyo' },
  syd: { latitude: -33.8688, longitude: 151.2093, timeZone: 'Australia/Sydney' }, ank: { latitude: 39.9334, longitude: 32.8597, timeZone: 'Europe/Istanbul' },
} as const;
const PROFILES: ReadonlyArray<[string, string | null, keyof typeof PLACES]> = [
  ['1990-05-17', '14:35', 'ist'], ['1985-07-08', '09:20', 'ank'], ['1979-11-02', '06:45', 'ber'], ['2000-03-20', '04:30', 'ist'], ['1972-01-01', '00:10', 'nyc'],
  ['1995-12-31', '23:50', 'tok'], ['1988-08-08', null, 'ist'], ['2003-06-21', '12:00', 'syd'], ['1964-10-15', '18:05', 'ist'], ['1978-04-02', '03:30', 'ist'],
];
const DATES = ['2026-11-24', '2026-02-17', '2026-03-03', '2026-03-29', '2026-10-25', '2026-12-09', '2027-01-03', '2026-06-15', '2026-08-12', '2027-03-20'];
const TZ = 'Europe/Istanbul';
const wc = (t: string) => t.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;

describe('Günlük Astroloji · yorum katmanı ve doğruluk denetimi', () => {
  before(() => initEphemeris());
  const c = loadDailyContent();
  const Y = loadDailyYorum();
  const runs: Array<{ key: string; p: ReturnType<typeof dailyPacket>; r: DailyReading; today: boolean }> = [];
  before(() => {
    const charts = PROFILES.map(([bd, bt, pl]) => { const r = computeNatal({ birthDate: bd, birthTime: bt, ...PLACES[pl] }); assert.ok(r.ok); return r.chart; });
    for (const [i, ch] of charts.entries()) for (const [k, date] of DATES.entries()) {
      if ((i + k) % 2) continue; // 50 birleşim
      const p = dailyPacket(ch, date, TZ, 'modern', skyPacket(date, TZ));
      runs.push({ key: `${PROFILES[i]![0]} ${PROFILES[i]![1]} ${date}`, p, r: dailyReading(p, Y, c, { today: k === 0 }), today: k === 0 });
    }
  });
  const allItems = (r: DailyReading) => [...r.kisisel.baskin, ...r.kisisel.uzun, ...r.kisisel.kisa, ...r.kisisel.evler, ...r.kisisel.lunasyon, ...r.ask.maddeler, ...r.ask.arkaPlan, ...r.ask.evler,
    ...r.kariyerPara.kariyer.maddeler, ...r.kariyerPara.kariyer.evler, ...r.kariyerPara.para.maddeler, ...r.kariyerPara.para.evler, ...r.duygusal.maddeler, ...r.duygusal.evler];

  it('her madde cümlesi büyük harfle başlar (K-RA-6)', () => {
    for (const { key, r } of runs) for (const m of allItems(r)) for (const c of m.metin.split(/(?<=[a-zçğıöşü)]\.)\s+/u)) assert.doesNotMatch(c, /^\p{Ll}/u, `${key}: ${c}`);
  });

  it('§23: en az 30 profil-tarih birleşiminde deterministik denetim bulgusuz (hesaplanmamış transit, ev, saat, orb, dil)', () => {
    assert.ok(runs.length >= 30, `${runs.length}`);
    const problems = runs.flatMap(({ key, p, r }) => checkDaily(p, r).map((x) => `${key} · ${x.kod} @ ${x.yer}: ${x.mesaj}`));
    assert.deepEqual(problems.slice(0, 10), []);
  });

  it('§23: denetim hatalı iddiayı yakalar ve sade açıklamayla değiştirir; düzeltilmiş yanıt yeniden denetimden geçer', () => {
    const { p, r } = runs.find((x) => x.r.kisisel.baskin.length)!;
    const tampered: DailyReading = { ...r, kisisel: { ...r.kisisel, baskin: [{ ...r.kisisel.baskin[0]!, metin: `${r.kisisel.baskin[0]!.metin} Transit Plüton, doğum haritanızdaki Venüs ile kavuşum yapıyor; saat 03:33 itibarıyla kesinleşiyor.` }, ...r.kisisel.baskin.slice(1)] } };
    const issues = checkDaily(p, tampered);
    const kinds = new Set(issues.map((i) => i.kod));
    assert.ok(kinds.has('hesaplanmamis-transit') || p.transitler.some((t) => t.id === 'pluto-conjunction-venus'), [...kinds].join(','));
    assert.ok(kinds.has('saat-hatasi') || [...new Set(p.transitler.flatMap((t) => t.kesinlesmeler))].length > 0, [...kinds].join(','));
    const fixed = sanitizeDaily(p, tampered, issues);
    assert.deepEqual(checkDaily(p, fixed), []);
  });

  it('her madde ve her Genel Özet cümlesi hesaplanmış göstergelere dayanır (izlenebilirlik, §18); yeni transit uydurulmaz', () => {
    for (const { key, p, r } of runs) {
      const ids = new Set(p.transitler.map((t) => t.id));
      for (const x of allItems(r)) assert.ok(x.kaynak.length > 0, `${key}: kaynaksız madde ${x.baslik}`);
      for (const card of [...r.etkiler.baskin, ...r.etkiler.uzun, ...r.etkiler.kisa]) assert.ok(ids.has(card.id), `${key}: ${card.id}`);
      if (!p.transitler.length) assert.ok(r.kisisel.bos, `${key}: transit yoksa boş durum açıklaması`);
    }
  });

  it('§15: önemli etkiler üç kategoride, A en çok üç; kategoride gösterge yoksa yapay kart üretilmez', () => {
    for (const { key, p, r } of runs) {
      assert.ok(r.etkiler.baskin.length <= 3, key);
      assert.equal(r.etkiler.baskin.length, p.transitler.filter((t) => t.kategori === 'A').length, key);
      assert.ok(r.etkiler.uzun.every((x) => x.vade === 'Uzun vadeli'), key);
      for (const x of [...r.etkiler.baskin, ...r.etkiler.uzun, ...r.etkiler.kisa]) assert.ok(x.orb && x.durum && x.neden && x.yorum, `${key}: kart alanları`);
    }
  });

  it('§16: zaman akışı beş dilim, kronolojik; kişisel olay yoksa açıkça yazılır; iyi/kötü saat dili yok', () => {
    for (const { key, r } of runs) {
      assert.deepEqual(r.zamanAkisi.bloklar.map((b) => b.id), ['gece-erken', 'sabah', 'ogle', 'aksam', 'gece-gec'], key);
      for (const b of r.zamanAkisi.bloklar) {
        assert.deepEqual([...b.olaylar].map((o) => o.saat), [...b.olaylar].map((o) => o.saat).sort(), `${key} ${b.id}`);
        if (!b.olaylar.some((o) => o.tur === 'kisisel')) assert.match(b.metin, /yeni bir kesinleşme ya da ev geçişi yok/u, `${key} ${b.id}`);
        assert.ok(!/uğurlu|şanslı saat|kötü saat|iyi saat|başarı saati/iu.test(b.metin), `${key} ${b.id}`);
      }
    }
  });

  it('§4: doğum saati bilinmiyorsa ev, aks ve yönetici iddiası yok; kullanıcıya sınırlama bildirilir', () => {
    for (const { key, p, r } of runs.filter((x) => !x.p.saatBiliniyor)) {
      assert.equal(p.evler.length, 0, key);
      for (const x of allItems(r)) assert.ok(!/\d+\. ev(?!lerinize)/u.test(x.metin), `${key}: ${x.metin.slice(0, 80)}`);
      assert.match(r.ask.giris, /Doğum saati bilinmediği için/u, key);
    }
  });

  it('§21: Genel Özet uzunlukları hedefe yakın (katı değil); standart: madde, puan, yüzde, alt başlık yok, rakam yalnız ev numarası; sayfayı kopyalamaz', () => {
    // Alt sınırlar düşük: az göstergeli günlerde metin yapay uzatılmaz (§21); hedefler 120–180 ve 200–300
    const range: Record<string, [number, number]> = { kisisel: [110, 320], ask: [45, 200], kariyerPara: [45, 200], duygusal: [70, 200] };
    for (const { key, p, r } of runs) {
      assert.ok(wc(r.ozet) >= 45 && wc(r.ozet) <= 95, `${key}: kısa özet ${wc(r.ozet)}`);
      const page = [r.ozet, ...allItems(r).flatMap((x) => [x.baslik, x.metin]), r.duygusal.ayAkisi.metin, r.ask.giris, r.ask.not, r.kariyerPara.not];
      for (const [m, [lo, hi]] of Object.entries(range)) {
        const s = r.genelOzet[m as keyof typeof r.genelOzet];
        if (!s) continue;
        // Doğum saati bilinmiyorsa ev göstergeleri yoktur: metin yapay uzatılmaz (§21), alt sınır düşer
        const issues = checkSummary(s.paragraflar, page, { min: p.saatBiliniyor ? lo : Math.min(lo, 50), max: hi, minParagraphs: 1, maxParagraphs: 6 }).filter((x) => x.kod !== 'dayanaksiz-terim');
        assert.deepEqual(issues, [], `${key} ${m}: ${s.paragraflar.join(' ')}`);
      }
    }
  });

  it('§19, §26: çekilişler arasında kalıp özet cümlesi yok; menüler aynı transit için aynı cümleyi kullanmaz', () => {
    const summaries = runs.flatMap(({ r }) => (r.genelOzet.kisisel ? [[...r.genelOzet.kisisel.paragraflar]] : []));
    for (const x of sharedSentences(summaries)) assert.ok(x.oran < 0.3, `kalıp cümle (${x.oran}): ${x.cumle}`);
    for (const { key, r } of runs) {
      const genel = new Set([...r.kisisel.baskin, ...r.kisisel.uzun, ...r.kisisel.kisa].flatMap((x) => x.metin.split(/(?<=[.!?])\s+/u)).filter((s) => s.split(' ').length >= 8));
      for (const x of [...r.ask.maddeler, ...r.kariyerPara.kariyer.maddeler, ...r.kariyerPara.para.maddeler, ...r.duygusal.maddeler]) {
        for (const s of x.metin.split(/(?<=[.!?])\s+/u)) assert.ok(!genel.has(s), `${key}: menüde kişisel yorumun cümlesi tekrarlandı: ${s}`);
      }
    }
  });

  it('§19 kalıp bütçesi (denetim G5): bir okumanın bütün metinlerinde (kartlar, destek / denge, zaman akışı dahil) aynı yedi sözcüklük ifade en çok altı kez; veri etiketleri (gezegen, nokta, ev alanı) sayılmaz, açı niteliği cümleleri sayılır', () => {
    const labels = [...Object.values(c.evTema), ...Object.values(Y.nokta), ...Object.values(Y.gezegen).flatMap((g) => Object.values(g)), ...Object.values(c.burcTema)]
      .map((x) => x.toLocaleLowerCase('tr')).sort((a, b) => b.length - a.length);
    const NAMES = /(Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton|Yükselen|Tepe|Alçalan|Dip|Koç|Boğa|İkizler|Yengeç|Aslan|Başak|Terazi|Akrep|Yay|Oğlak|Kova|Balık)\S*/gu;
    for (const { key, r } of runs) {
      const texts = [r.ozet, r.kisisel.tema, ...allItems(r).map((x) => x.metin), ...Object.values(r.genelOzet).flatMap((s) => s?.paragraflar ?? []),
        ...r.kisisel.destekleyici.map((x) => x.metin), ...r.kisisel.dengeGerektiren.map((x) => x.metin),
        // Kartın "neden" alanı motorun teknik gerekçe etiketleridir (ör. "Yavaş gezegen"); düzyazı olmadığı için sayılmaz
        ...[...r.etkiler.baskin, ...r.etkiler.uzun, ...r.etkiler.kisa].map((k) => k.yorum),
        ...r.zamanAkisi.arkaPlan.map((x) => x.metin), ...r.zamanAkisi.bloklar.map((b) => b.metin)];
      const cnt = new Map<string, number>();
      for (const t0 of texts) {
        let t = t0.replace(NAMES, ' ').toLocaleLowerCase('tr');
        for (const l of labels) t = t.split(l).join(' ◆ ');
        const w = t.replace(/[^\p{L}◆\s]/gu, ' ').split(/\s+/).filter((x) => x && x !== '◆');
        const seen = new Set<string>();
        for (let i = 0; i + 7 <= w.length; i++) { const g = w.slice(i, i + 7).join(' '); if (!seen.has(g)) { seen.add(g); cnt.set(g, (cnt.get(g) ?? 0) + 1); } }
      }
      const worst = [...cnt.entries()].filter(([, n]) => n > 6).sort((a, b) => b[1] - a[1]).slice(0, 3);
      assert.deepEqual(worst, [], key);
    }
  });

  it('seçilen gün bugün değilse metin "bugün" demez; aynı girdi aynı çıktı (deterministik)', () => {
    for (const { key, r, today } of runs) if (!today) assert.ok(!/\b[Bb]ugün(ün)?\b/u.test(JSON.stringify({ o: r.ozet, k: r.genelOzet })), key);
    const { p } = runs[0]!;
    assert.deepEqual(dailyReading(p, Y, c, { today: true }), runs[0]!.r);
  });

  it('§9: Genel Gökyüzü olay ayrıntısı (ad, saat, gezegenler, anlam) ve Genel Özet (rakamsız, 100–240 kelime, kronolojik)', () => {
    for (const date of DATES) {
      const s = skyPacket(date, TZ);
      const g = skyReading(s, (e) => explainEvent(c, e), c.burcTema, { today: false });
      for (const e of g.olaylar) assert.ok(e.ad && e.saat && e.gezegenler.length && e.anlam, `${date} ${e.ad}`);
      assert.deepEqual(g.olaylar.map((e) => e.at), [...g.olaylar].map((e) => e.at).sort(), date);
      if (!g.genelOzet) continue;
      const t = g.genelOzet.paragraflar.join(' ');
      assert.ok(wc(t) >= 100 && wc(t) <= 240, `${date}: ${wc(t)} kelime`);
      assert.ok(!/\d/.test(t), `${date}: rakam → ${t}`);
      assert.ok(!/%/.test(t), date);
    }
  });

  it('Genel Özet: geçiş ve duruş adlarına ikinci fiil eklenmez ("geçiyor yaşanıyor" yok; denetçi gezinti bulgusu 2)', () => {
    let gecis = 0;
    for (let d = 0; d < 90; d++) {
      const date = new Date(Date.UTC(2026, 10, 1) + d * 86_400_000).toISOString().slice(0, 10);
      const s = skyPacket(date, TZ);
      const g = skyReading(s, (e) => explainEvent(c, e), c.burcTema, { today: false });
      if (!g.genelOzet) continue;
      const t = g.genelOzet.paragraflar.join(' ');
      assert.doesNotMatch(t, /(yor|yor \(Retro\)) (yaşanıyor|gerçekleşiyor|kesinleşiyor)/u, `${date}: ${t}`);
      assert.doesNotMatch(t, /\(Retro\)/u, date);
      if (/burcuna (retro hareketle )?geçiyor/u.test(t)) gecis++;
    }
    assert.ok(gecis > 3, `örneklemde burç geçişi az: ${gecis}`);
  });
});
