import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadRuneLibrary, loadTarotLibrary } from '../content/tarot.ts';
import {
  checkDistribution, checkReading, checkRuneDistribution, computeDistribution, computeRuneDistribution, errorsOf, REFERENCE_ASTRO,
  runeScenarioDraws, scenarioDraws, summaryTarget, type AcceptanceInput,
} from './acceptance.ts';

/** Denetçi aracının kendi testleri (talimat: tarot yeniden yapılandırma; kurgusal çekilişler). */
const lib = loadTarotLibrary();
const runes = loadRuneLibrary();
const words = (n: number, w = 'anlam') => Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(' ');

describe('§7/§29 dağılım hesabı', () => {
  it('referans 12 ev açılımı: 4 Büyük (%33,33), 8 Küçük (%66,67), 7 düz (%58,33), 5 ters (%41,67); Hava 3, Toprak 3, Ateş 1, Su 1', () => {
    const d = computeDistribution(lib, REFERENCE_ASTRO);
    assert.deepEqual([d.toplam, d.buyuk, d.kucuk, d.buyukYuzde, d.kucukYuzde], [12, 4, 8, 33.33, 66.67]);
    assert.deepEqual([d.duz, d.ters, d.duzYuzde, d.tersYuzde], [7, 5, 58.33, 41.67]);
    assert.deepEqual(d.element, { ates: { sayi: 1, yuzde: 12.5 }, su: { sayi: 1, yuzde: 12.5 }, hava: { sayi: 3, yuzde: 37.5 }, toprak: { sayi: 3, yuzde: 37.5 } });
    assert.deepEqual(checkDistribution(lib, REFERENCE_ASTRO, d), []);
  });

  it('yalnız Büyük Arkana: element dağılımı yok (sıfıra bölme yok); yanlış gösterim yakalanır', () => {
    const only = scenarioDraws(lib, 5)['yalniz-buyuk']!;
    const d = computeDistribution(lib, only);
    assert.equal(d.element, null);
    const bad = { ...d, element: { ates: { sayi: 0, yuzde: NaN }, su: { sayi: 0, yuzde: NaN }, hava: { sayi: 0, yuzde: NaN }, toprak: { sayi: 0, yuzde: NaN } } };
    assert.ok(checkDistribution(lib, only, bad).some((b) => b.kod === 'element-kucuk-yok'));
    const wrong = { ...computeDistribution(lib, REFERENCE_ASTRO), buyuk: 5 };
    assert.ok(checkDistribution(lib, REFERENCE_ASTRO, wrong).some((b) => b.kod === 'dagilim-sayi'));
  });

  it('senaryo çekilişleri: her senaryoda kartlar benzersiz ve sayısı doğru (10 ve 12 kart)', () => {
    for (const n of [1, 3, 5, 6, 7, 10, 12]) for (const [k, d] of Object.entries(scenarioDraws(lib, n))) {
      assert.equal(new Set(d.map((x) => x.id)).size, d.length, `${n} ${k}`);
      assert.ok(d.length === n || (k === 'saray-kartlari' && n > 16) || k === 'yalniz-buyuk' || d.length === n, `${n} ${k}: ${d.length}`);
    }
  });

  it('rune: aett dağılımı bütün runeler üzerinden; düz/ters yalnız ters gelebilenlerde; ters gelmeyen rune ters çekilemez', () => {
    const s = runeScenarioDraws(runes, 3);
    const d = computeRuneDistribution(runes, s['ayni-aett']!);
    assert.equal(d.aett.freyr.sayi, 3);
    assert.equal(d.aett.freyr.yuzde, 100);
    const sym = computeRuneDistribution(runes, s['ters-gelmeyen']!);
    assert.equal(sym.yon, null);
    assert.equal(sym.tersOlmaz, s['ters-gelmeyen']!.length);
    const badDraw = [{ id: s['ters-gelmeyen']![0]!.id, ters: true }, s['karisik']![0]!];
    assert.ok(checkRuneDistribution(runes, badDraw, null).some((b) => b.kod === 'rune-ters-olmaz'));
    assert.deepEqual(checkRuneDistribution(runes, s['karisik']!, computeRuneDistribution(runes, s['karisik']!)), []);
  });
});

describe('checkReading: talimat ihlalleri yakalanır', () => {
  const base = (over: Partial<AcceptanceInput> = {}): AcceptanceInput => {
    const kartlar = [{ id: 'ay', ters: false, pozisyonAd: 'Durum' }, { id: 'kiliclar-08', ters: true, pozisyonAd: 'Engel' }, { id: 'asalar-14', ters: false, pozisyonAd: 'Öneri' }];
    return {
      acilim: 'durum-engel-oneri', kronolojik: false, kartlar,
      kartYorumlari: kartlar.map((k) => ({ kart: k.id, metin: `${words(100, k.id.slice(0, 3))}.` })),
      bolumler: [{ baslik: 'Açılımın Baskın Temaları', metin: 'Ay ve Asa Kralı belirsizlik ile yönlendirme arasında bir denge kurmayı düşündürüyor.' }],
      sorular: ['Hangi konuda harekete geçmeniz daha anlamlı olabilir?', 'Hissettiklerinizle bildikleriniz arasında nasıl bir fark var?'],
      genelOzet: [`${words(90, 'genel')}.`, `${words(90, 'ozet')}.`],
      ...over,
    };
  };

  it('uygun kurgusal çıktı: hata yok', () => {
    assert.deepEqual(errorsOf(checkReading(lib, base())), []);
  });

  it('çekilmemiş kart, yön karışıklığı, eski başlık, yasak kalıp, zaman kurgusu', () => {
    const kod = (x: AcceptanceInput) => new Set(checkReading(lib, x).filter((b) => b.seviye === 'hata').map((b) => b.kod));
    assert.ok(kod(base({ bolumler: [{ baslik: 'Kartlar Arasındaki Etkileşim', metin: 'Kupa Ası ile Asa Kralı birlikte okunuyor.' }] })).has('cekilmemis-kart'));
    assert.ok(kod(base({ bolumler: [{ baslik: 'Kartlar Arasındaki Etkileşim', metin: 'Düz Kılıç Sekizlisi zihinsel sınırları anlatıyor.' }] })).has('yon-karisik'));
    assert.ok(kod(base({ bolumler: [{ baslik: 'Gerilim', metin: 'Ay ile Asa Kralı.' }] })).has('eski-baslik'));
    assert.ok(kod(base({ genelOzet: [`Yolun başında Ay, sonunda Asa Kralı duruyor. ${words(90)}.`, `${words(90)}.`] })).has('yasak-kalip'));
    assert.ok(kod(base({ genelOzet: [`Okuma belirsizlik temasıyla başlıyor ve kararlılık ile tamamlanıyor. ${words(90)}.`, `${words(90)}.`] })).has('zaman-kurgusu'));
    // Kronolojik açılımda başlangıç-bitiş anlatımı serbest (yasak kalıplar hariç)
    assert.ok(!kod(base({ kronolojik: true, genelOzet: [`Okuma belirsizlik temasıyla başlıyor ve kararlılık ile tamamlanıyor. ${words(90)}.`, `${words(90)}.`] })).has('zaman-kurgusu'));
  });

  it('ters kart olumsuzlaması, saray kartı kişi eşlemesi, oran-olasılık, kesinlik dili', () => {
    const kod = (metin: string) => new Set(checkReading(lib, base({ bolumler: [{ baslik: 'Açılımın Ana Mesajı', metin }] })).map((b) => b.kod));
    assert.ok(kod('Ters kartların çok olması olumsuz bir tabloya işaret ediyor.').has('ters-olumsuz'));
    assert.ok(kod('Asa Kralı hayatınızdaki bir erkeği temsil ediyor olabilir.').has('saray-kisi'));
    assert.ok(kod('Düz kartların %58 olması başarı olasılığını gösteriyor.').has('oran-olasilik'));
    assert.ok(kod('Bu ilişki kesinlikle sona erecek.').has('kesinlik'));
  });

  it('Genel Özet zorunlu ve kart sayısına göre uzunluk; 12 kartta 350–450 kelime ve 5–6 paragraf', () => {
    assert.ok(checkReading(lib, base({ genelOzet: null })).some((b) => b.kod === 'genel-ozet-yok'));
    assert.deepEqual(summaryTarget(12), { min: 350, max: 450, pMin: 5, pMax: 6 });
    const short = checkReading(lib, base({ genelOzet: [`${words(40)}.`, `${words(40)}.`] }));
    assert.ok(short.some((b) => b.kod === 'ozet-kisa' && b.seviye === 'hata'));
  });

  it('soru sayısı ve biçimi; kart yorumu uzunluğu', () => {
    const r = checkReading(lib, base({ sorular: ['Tek soru'], kartYorumlari: [{ kart: 'ay', metin: words(20) }, { kart: 'kiliclar-08', metin: words(100) }, { kart: 'asalar-14', metin: words(100) }] }));
    const k = new Set(r.map((b) => b.kod));
    for (const c of ['soru-sayisi', 'soru-bicim', 'kart-yorumu-uzunluk']) assert.ok(k.has(c), c);
  });

  it('12 ev: altı karşıt eksen zorunlu, her eksen iki kartı anar; astrolojik olmayan açılımda eksen bölümü yok', () => {
    const kartlar = REFERENCE_ASTRO.map((d, i) => ({ id: d.id, ters: d.ters, pozisyonAd: `${i + 1}. ev`, ev: i + 1 }));
    const x = base({
      acilim: 'astrolojik', astrolojik: true, kartlar,
      kartYorumlari: kartlar.map((k) => ({ kart: k.id, metin: `${words(80)}.` })),
      karsitEvler: [{ eksen: '1–7', metin: `Ay ve Başrahibe ${words(50)}.` }],
      sorular: ['Bir?', 'İki?', 'Üç?'],
      genelOzet: Array.from({ length: 5 }, () => `${words(80)}.`),
    });
    const k = new Set(errorsOf(checkReading(lib, x)).map((b) => b.kod));
    assert.ok(k.has('eksen-eksik'));
    assert.ok(!k.has('eksen-kart'));
    assert.ok(checkReading(lib, base({ karsitEvler: [{ eksen: '1–7', metin: 'x' }] })).some((b) => b.kod === 'eksen-yersiz'));
  });

  it('bölümler arası tekrar uyarısı', () => {
    const same = 'kendi duygularınızı anlamlandırmak ve sezgilerinizi somut gerçeklerle dengelemek bu dönemde önem kazanabilir';
    const r = checkReading(lib, base({ bolumler: [{ baslik: 'Açılımın Ana Mesajı', metin: same }], genelOzet: [`${same} ${words(80)}.`, `${words(90)}.`] }));
    assert.ok(r.some((b) => b.kod === 'bolum-tekrari'));
  });
});

describe('§20 anlatım uyarıları', () => {
  it('art arda aynı başlangıç ve aynı yüklem uyarı verir', () => {
    const kartlar = [{ id: 'ay', ters: false, pozisyonAd: 'Durum' }];
    const metin = 'Ters gelişi bu enerjinin içe yöneldiğini düşündürür. Ters konumda kart bir ara dönemi simgeler. Bu dönem yeni bir başlangıcı simgeler.';
    const r = checkReading(lib, { acilim: 'tek', kronolojik: false, kartlar, kartYorumlari: [{ kart: 'ay', metin }], bolumler: [], sorular: ['Bir?'], genelOzet: null });
    const k = new Set(r.map((b) => b.kod));
    assert.ok(k.has('cumle-basi-tekrari'));
    assert.ok(k.has('yuklem-tekrari'));
  });
});

describe('olumsuzlanmış açıklamalar ihlal sayılmaz', () => {
  it('"bu oran olumsuzluk ya da gerçekleşme ihtimali değil" uyarı ya da hata vermez; olumlu iddia hata verir', () => {
    const kartlar = [{ id: 'ay', ters: true, pozisyonAd: 'Durum' }, { id: 'kiliclar-08', ters: true, pozisyonAd: 'Engel' }];
    const run = (metin: string) => new Set(checkReading(lib, { acilim: 'x', kronolojik: false, kartlar, kartYorumlari: [], bolumler: [{ baslik: 'Açılımın Sembol ve Element Dağılımı', metin }], sorular: [], genelOzet: null }).map((b) => b.kod));
    const ok = run('Ters gelen kartların oranı %100; bu oran olumsuzluk ya da gerçekleşme ihtimali değil, temaların içe dönük yaşandığına dair bir ipucudur.');
    assert.ok(!ok.has('ters-olumsuz') && !ok.has('oran-olasilik'));
    const bad = run('Ters gelen kartların oranı %100; bu olumsuz bir tabloya ve düşük başarı olasılığına işaret ediyor.');
    assert.ok(bad.has('ters-olumsuz') && bad.has('oran-olasilik'));
  });
});
