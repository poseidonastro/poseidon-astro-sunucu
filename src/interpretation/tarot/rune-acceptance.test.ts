import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadRuneLibrary } from '../content/tarot.ts';
import { errorsOf } from './acceptance.ts';
import { checkRuneDirection, checkRuneReading, computeRuneDirection, questionStems, REFERENCE_RUNE, type RuneAcceptanceInput } from './rune-acceptance.ts';

/** Denetçi aracının kendi testleri (talimat: rune düzeltme; kurgusal çekilişler). */
const lib = loadRuneLibrary();
const w = (n: number, s = 'denge') => Array.from({ length: n }, (_, i) => `${s}${i % 9}`).join(' ') + '.';
const kod = (x: RuneAcceptanceInput) => new Set(checkRuneReading(lib, x).map((b) => b.kod));
const base = (o: Partial<RuneAcceptanceInput> = {}): RuneAcceptanceInput => ({
  acilim: 'kariyer-rune-haci', soru: 'Hayatımda dengeyi nasıl kurabilirim?',
  runeler: [
    { id: 'dagaz', ters: false, pozisyonAd: 'Merkezdeki konu', etiket: 'Yön Bağımsız' },
    { id: 'isa', ters: false, pozisyonAd: 'Destekleyen etkiler', etiket: 'Yön Bağımsız' },
    { id: 'fehu', ters: false, pozisyonAd: 'Geçmişten gelen etki', etiket: 'Düz' },
    { id: 'perthro', ters: true, pozisyonAd: 'Zorluklar ve dış koşullar', etiket: 'Ters' },
    { id: 'hagalaz', ters: false, pozisyonAd: 'Genel değerlendirme ve öneri', etiket: 'Yön Bağımsız' },
  ],
  runeYorumlari: ['dagaz', 'isa', 'fehu', 'perthro', 'hagalaz'].map((r, i) => ({ rune: r, baslik: `P${i} · ${r}`, metin: `Giriş ${r}. Cümle${i} ${w(100)}` })),
  bolumler: [
    { baslik: 'Runeler Arasındaki Etkileşim', metin: 'Dagaz ile Isa değişim öncesinde bilinçli bir duraklamayı anlatıyor.' },
    { baslik: 'Runeler Arasındaki Etkileşim', metin: 'Isa ile Hagalaz dış koşullar değişirken içsel sakinliği korumayı öneriyor.' },
    { baslik: 'Destekleyici Potansiyeller', metin: 'Dagaz yeni bakış açısı, Fehu kaynak bilinci sunuyor.' },
    { baslik: 'Dikkat Edilmesi Gereken Konular', metin: 'Isa ertelemeye, Hagalaz katılığa dönüşebilir.' },
    { baslik: 'Açılıma Özel Pozisyon Etkileşimleri', metin: 'a' }, { baslik: 'Açılıma Özel Pozisyon Etkileşimleri', metin: 'b' }, { baslik: 'Açılıma Özel Pozisyon Etkileşimleri', metin: 'c' },
    { baslik: 'Baskın Runeler ve Sembolik Temalar', metin: 'Dagaz merkezde olduğu için öne çıkıyor.' },
    { baslik: 'Açılımın Ana Mesajı', metin: w(55, 'mesaj') },
  ],
  sorular: ['Soru bir?', 'Soru iki?', 'Soru üç?'],
  genelOzet: [`Dengeyi kurmak için ${w(45)}`, w(45, 'iki'), w(45, 'üç'), w(45, 'dört'), w(45, 'beş'), w(45, 'altı')],
  temelMesaj: 'Açılımın temel mesajı: denge içsel istikrardır.',
  ...o,
});

describe('§4 üç kategorili yön dağılımı', () => {
  it('referans: düz %20, ters %20, yön bağımsız %60; uygun runeler (2) üzerinden %50/%50', () => {
    const d = computeRuneDirection(lib, REFERENCE_RUNE);
    assert.deepEqual([d.duz, d.ters, d.bagimsiz], [{ sayi: 1, yuzde: 20 }, { sayi: 1, yuzde: 20 }, { sayi: 3, yuzde: 60 }]);
    assert.deepEqual(d.uygun, { taban: 2, duz: { sayi: 1, yuzde: 50 }, ters: { sayi: 1, yuzde: 50 } });
    assert.deepEqual(checkRuneDirection(lib, REFERENCE_RUNE, d), []);
  });
  it('hepsi yön bağımsız: ikinci hesap yok; verilirse hata', () => {
    const all = [{ id: 'isa', ters: false }, { id: 'dagaz', ters: false }, { id: 'jera', ters: false }];
    const d = computeRuneDirection(lib, all);
    assert.equal(d.uygun, null);
    assert.equal(d.bagimsiz.yuzde, 100);
    assert.ok(checkRuneDirection(lib, all, { ...d, uygun: { taban: 0, duz: { sayi: 0, yuzde: 0 }, ters: { sayi: 0, yuzde: 0 } } }).some((b) => b.kod === 'rune-yon-uygun'));
  });
  it('eski iki kategorili gösterim (yalnız %50/%50) yakalanır', () => {
    const d = computeRuneDirection(lib, REFERENCE_RUNE);
    assert.ok(checkRuneDirection(lib, REFERENCE_RUNE, { ...d, duz: { sayi: 1, yuzde: 50 }, ters: { sayi: 1, yuzde: 50 }, bagimsiz: { sayi: 3, yuzde: 0 } }).length > 0);
    assert.ok(checkRuneDirection(lib, REFERENCE_RUNE, null).some((b) => b.kod === 'rune-yon-yok'));
  });
});

describe('okuma kuralları', () => {
  it('temiz örnek hatasız', () => assert.deepEqual(errorsOf(checkRuneReading(lib, base())), []));
  it('§2 tarot terimi yakalanır; "kariyer" yakalanmaz', () => {
    assert.ok(kod(base({ bolumler: [...base().bolumler, { baslik: 'Kartlar Arasındaki Etkileşim', metin: 'x' }] })).has('tarot-terimi'));
    assert.ok(kod(base({ bolumler: [...base().bolumler, { baslik: 'Baskın', metin: 'Hagal aetti serisinin ağırlığı.' }] })).has('tarot-terimi'));
    assert.ok(!kod(base({ bolumler: [...base().bolumler, { baslik: 'X', metin: 'Kariyerinizde kararlı adımlar.' }] })).has('tarot-terimi'));
  });
  it('§9 "aynı yöne bakıyor" ve tek runede etkileşim', () => {
    assert.ok(kod(base({ bolumler: [...base().bolumler, { baslik: 'Runeler Arasındaki Etkileşim', metin: 'Açılımda Dagaz ve Hagalaz aynı yöne bakıyor.' }] })).has('ayni-yone-bakiyor'));
    const one = base({ runeler: [base().runeler[0]!], runeYorumlari: [base().runeYorumlari[0]!] });
    assert.ok(kod(one).has('tek-rune-etkilesim'));
  });
  it('§4 yön bağımsız runede "Düz" etiketi ve "düz Isa" ifadesi hata', () => {
    const r = base().runeler.map((x) => (x.id === 'isa' ? { ...x, etiket: 'Düz' } : x));
    assert.ok(kod(base({ runeler: r })).has('yon-etiketi'));
    assert.ok(kod(base({ bolumler: [...base().bolumler, { baslik: 'X', metin: 'Düz Isa sabrı anlatıyor.' }] })).has('bagimsiz-yon-yukleme'));
  });
  it('§6 Genel Özet ilk paragrafı soruya değmezse hata', () => {
    const g = base().genelOzet!.slice(); g[0] = 'Kariyer sorunuz etrafında ' + w(45, 'iş');
    assert.ok(kod(base({ genelOzet: g })).has('ozet-soruya-yanit'));
    assert.deepEqual(questionStems('Hayatımda dengeyi nasıl kurabilirim?'), ['denge']);
  });
  it('§13 dikkat tek runeye dayanırsa; §14 ana mesaj kısa; §16 4 paragraf ve temel mesaj eksik', () => {
    const b = base().bolumler.map((x) => (x.baslik.startsWith('Dikkat') ? { ...x, metin: 'Isa ile gelen duraklama teması.' } : x.baslik.includes('Ana Mesaj') ? { ...x, metin: w(20) } : x));
    const k = kod(base({ bolumler: b, genelOzet: base().genelOzet!.slice(0, 4), temelMesaj: null }));
    for (const c of ['dikkat-tek-rune', 'ana-mesaj-kisa', 'ozet-paragraf', 'temel-mesaj-yok']) assert.ok(k.has(c), c);
  });
});

describe('rune-yorum-kalitesi.md (24.11.2026)', () => {
  const one = (o: Partial<RuneAcceptanceInput> = {}) => base({
    runeler: [{ id: 'fehu', ters: false, pozisyonAd: 'Rehber rune', etiket: 'Düz' }],
    runeYorumlari: [{ rune: 'fehu', baslik: 'Fehu', metin: `Fehu bolluğu anlatır. Dengeyi ${w(150)}` }],
    bolumler: [], genelOzet: [`Dengeyi ararken ${w(40)}`, w(40, 'iki'), w(40, 'üç')], temelMesaj: 'Emeğinizi bilinçle yönlendirin.', ...o,
  });
  it('§12 uzunluk: tek rune 100–150, beş rune 250–350; paragraf sayısı yalnız uyarı', () => {
    assert.deepEqual(errorsOf(checkRuneReading(lib, one())), []);
    assert.ok(kod(one({ genelOzet: [w(20), w(20, 'iki'), w(15, 'üç')] })).has('ozet-kelime'));
    const p4 = checkRuneReading(lib, base({ genelOzet: [`Dengeyi ${w(70)}`, w(70, 'iki'), w(70, 'üç'), w(70, 'dört')] }));
    assert.equal(p4.find((b) => b.kod === 'ozet-paragraf')?.seviye, 'uyari');
    assert.ok(!p4.some((b) => b.kod === 'ozet-kelime'));
  });
  it('§14 temel mesaj tek runede de zorunlu ve en çok iki cümle', () => {
    assert.ok(kod(one({ temelMesaj: null })).has('temel-mesaj-yok'));
    assert.ok(kod(one({ temelMesaj: 'Bir. İki. Üç.' })).has('temel-mesaj-cumle'));
    assert.ok(!kod(one({ temelMesaj: 'Açılımın temel mesajı: Birinci cümle. İkinci cümle.' })).has('temel-mesaj-cumle'));
  });
  it('§8 kalıp ifade: 2 kez uyarı, 3 kez hata', () => {
    const b2 = [...base().bolumler, { baslik: 'X', metin: 'Fehu bu temayı taşıyor. Isa da bu temayı taşıyor.' }];
    assert.ok(kod(base({ bolumler: b2 })).has('kalip-ifade-sinir'));
    const b3 = [...b2, { baslik: 'Y', metin: 'Dagaz bu temayı taşıyor.' }];
    assert.ok(kod(base({ bolumler: b3 })).has('kalip-ifade'));
  });
  it('§16 yüzde olasılık gibi sunulursa hata; düz dağılım cümlesi serbest', () => {
    assert.ok(kod(base({ bolumler: [...base().bolumler, { baslik: 'X', metin: 'Düz runeler %60 olduğu için başarı şansınız yüksek.' }] })).has('yuzde-olasilik'));
    assert.ok(!kod(base({ bolumler: [...base().bolumler, { baslik: 'X', metin: 'Runelerin %60 kadarı yön bağımsız geldi.' }] })).has('yuzde-olasilik'));
  });
  it('§6 geçmiş pozisyonu yokken "geçmişten bugüne" hata; varken serbest', () => {
    const r = base().runeler.map((x) => (x.id === 'fehu' ? { ...x, pozisyonAd: 'Fırsat' } : x));
    const b = [...base().bolumler, { baslik: 'X', metin: 'Açılım geçmişten bugüne uzanan bir yol çiziyor.' }];
    assert.ok(kod(base({ runeler: r, bolumler: b })).has('gecmis-pozisyon-yok'));
    assert.ok(!kod(base({ bolumler: b })).has('gecmis-pozisyon-yok'));
  });
  it('§7 merkezde olmayan runeye merkez ifadesi uyarı; "tematik merkez" serbest', () => {
    const b = [...base().bolumler, { baslik: 'X', metin: 'Hagalaz açılımın merkezinde duruyor.' }];
    assert.ok(kod(base({ bolumler: b })).has('merkez-ifadesi'));
    const t = [...base().bolumler, { baslik: 'X', metin: 'Hagalaz açılımın tematik merkezlerinden biri, merkezinde değil.' }];
    assert.ok(!kod(base({ bolumler: t })).has('merkez-ifadesi'));
  });
  it('yanlış pozitifler (koordinatör bildirimi): "Merkezdeki konu" pozisyon adı ve özne olmayan rune sayılmaz', () => {
    const b = [...base().bolumler, { baslik: 'Açılıma Özel Pozisyon Etkileşimleri', metin: 'Merkezdeki konu ile destekleyen etkiler: Destekleyen etkiler pozisyonundaki Isa, Dagaz ile birlikte okunuyor.' }];
    assert.ok(!kod(base({ bolumler: b })).has('merkez-ifadesi'));
    const c = [...base().bolumler, { baslik: 'X', metin: 'Hagalaz bu dönemde, Dagaz ise açılımın merkezinde duruyor.' }];
    assert.ok(!kod(base({ bolumler: c })).has('merkez-ifadesi'), 'özne Dagaz (merkez pozisyonu) olduğu için muaf');
    // Pozisyon adında "merkez" yok ama yerleşimde fiziksel merkezde (3×3 "Ana mesele"): muaf
    const r = base().runeler.map((x) => (x.id === 'hagalaz' ? { ...x, pozisyonAd: 'Ana mesele', fizikselMerkez: true } : x));
    assert.ok(!kod(base({ runeler: r, bolumler: [...base().bolumler, { baslik: 'X', metin: 'Hagalaz açılımın merkezinde yer alıyor.' }] })).has('merkez-ifadesi'));
  });
  it('yanlış pozitif: "Thurisaz runesinin ters gel…" yön bağımsız Isa sayılmaz', () => {
    const b = [...base().bolumler, { baslik: 'X', metin: 'Thurisaz runesinin ters gelmesi sınır koymayı düşündürüyor.' }];
    assert.ok(!kod(base({ bolumler: b })).has('bagimsiz-yon-yukleme'));
    assert.ok(kod(base({ bolumler: [...base().bolumler, { baslik: 'X', metin: 'Isa ters geldiğinde durgunluk artar.' }] })).has('bagimsiz-yon-yukleme'));
  });
});

describe('§22 dil', () => {
  it('"çalışma yerine" yakalanır, "çalışmak yerine" yakalanmaz', () => {
    assert.ok(kod(base({ temelMesaj: 'Denge, her şeyi kontrol etmeye çalışma yerine uyum sağlamaktır.' })).has('dil-ma-yerine'));
    assert.ok(!kod(base({ temelMesaj: 'Denge, her şeyi kontrol etmeye çalışmak yerine uyum sağlamaktır.' })).has('dil-ma-yerine'));
  });
});
