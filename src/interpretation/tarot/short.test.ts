import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadRuneLibrary, loadTarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { drawCardsSeeded, fullReading, interpret } from './engine.ts';
import { auditShort } from './short-audit.ts';
import { rolesOf, shortTopic } from './short.ts';

/**
 * Kısa okuma (kullanıcı kararı 06.12.2026): önce cevap, kart başına 2–3 cümle, bütünleştirici paragraf, 1–2 öneri, tek satır çekince;
 * ayrıntılı okuma `ayrinti` alanında eksiksiz korunur.
 */
const QS = ['Eski sevgilimle barışabilir miyiz?', 'İş değiştirmeli miyim?', 'Bu ay maddi durumum nasıl olacak?', 'Kendime güvenimi nasıl artırabilirim?',
  'Ailemle aramdaki gerginlik düzelir mi?', 'Sevgilim beni seviyor mu?', 'Ne zaman iş bulacağım?', 'Genel olarak hayatımda neler oluyor?'];

describe('kısa okuma', () => {
  it('kısa cevapta iki alan birlikteyse alt odak eklenmez (denetçi 06.12.2026)', () => {
    assert.equal(shortTopic('iş hayatınız ile iç dünyanız ve kişisel gelişiminiz, özellikle de hedefleriniz ve yönünüz'), 'iş hayatınız ile iç dünyanız ve kişisel gelişiminiz');
    assert.equal(shortTopic('iş hayatınız, özellikle de değişim isteğiniz'), 'iş hayatınız, özellikle de değişim isteğiniz');
    assert.equal(shortTopic('aşk hayatınız'), 'aşk hayatınız');
  });

  for (const [ad, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
    it(`${ad}: bütün açılımlarda yapı ve uzunluk kuralları`, () => {
      for (const s of lib.spreads) {
        for (let k = 0; k < 3; k++) {
          const q = QS[(k + s.id.length) % QS.length]!;
          const r = interpret(lib, analyzeQuestion(q), s.id, drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`kisa-${s.id}-${k}`)));
          assert.deepEqual(auditShort(r), [], `${s.id} · ${q}`);
          // Eski uygulama Genel Özet'i göstermez; ayrıntı eksiksiz
          assert.equal(r.genelOzet, undefined);
          const full = fullReading(r);
          assert.ok(full.bolumler.length > r.bolumler.length, s.id);
          assert.ok(full.genelOzet, s.id);
          if (ad === 'rune') for (const b of r.bolumler) if (b.tur !== 'kapanis' && b.tur !== 'sorular') assert.ok(!/(?<!\p{L})kart(lar|ların)?(?!\p{L})/iu.test(b.metin), b.metin);
        }
      }
    });
  }

  it('ters kart kısa cevapta olumlu sunulmaz (22 Büyük Arkana ve 24 rune, tek kart; denetçi 5f388a2)', () => {
    const POS = /olumlu|destekleyici|umut verici|kolaylaştırabilir|beslemek|güçlendirebilir|destekleyebilir/u;
    for (const lib of [loadTarotLibrary(), loadRuneLibrary()]) {
      const cards = lib.cards.filter((c) => (c.arkana === 'buyuk' || c.arkana === 'rune') && !c.tersOlmaz);
      // Yön bağımsız runeler (9) ters gelmez; ters gelebilen 15 rune denetlenir
      assert.ok(cards.length >= (lib.cards[0]!.arkana === 'rune' ? 15 : 22), String(cards.length));
      for (const c of cards) for (const q of ['İlişkim nasıl gidecek?', 'Hayatımda neler oluyor?', 'İş değiştirmeli miyim?']) {
        const r = interpret(lib, analyzeQuestion(q), 'tek', [{ id: c.id, ters: true }]);
        const cevap = r.bolumler.find((b) => b.tur === 'cevap')!.metin as string;
        assert.ok(!POS.test(cevap), `${c.ad} (ters) · ${q}: ${cevap}`);
      }
    }
  });

  it('ağır temalı kart ve rune düz gelse de kısa cevapta destek ya da harekete geçme eğilimi göstermez (denetçi 9187b5d)', () => {
    const POS = /olumlu|destekleyici|umut verici|destekler görünüyor|harekete geçmekten yana|lehine|zeminin hazır/u;
    const HEAVY = ['kule', 'olum', 'seytan', 'kiliclar-03', 'kiliclar-09', 'kiliclar-10', 'hagalaz', 'thurisaz', 'nauthiz', 'isa'];
    const QS3 = ['İş değiştirmeli miyim?', 'Bu konuda adım atmalı mıyım?', 'Eski sevgilimle barışabilir miyiz?', 'Hayatımda neler oluyor?'];
    let n = 0;
    for (const lib of [loadTarotLibrary(), loadRuneLibrary()]) {
      for (const c of lib.cards.filter((x) => HEAVY.includes(x.id))) for (const q of QS3) {
        const r = interpret(lib, analyzeQuestion(q), 'tek', [{ id: c.id, ters: false }]);
        const cevap = r.bolumler.find((b) => b.tur === 'cevap')!.metin as string;
        assert.ok(!POS.test(cevap), `${c.ad} · ${q}: ${cevap}`);
        n++;
      }
    }
    assert.equal(n, HEAVY.length * QS3.length);
  });

  it('özgünlük: sorunun nesnesi kart paragrafında anılır; 2–8 kartta tek cümlelik kart paragrafı yok; sabit konum kalıbı yok', () => {
    const lib = loadTarotLibrary();
    const QO: ReadonlyArray<readonly [string, RegExp]> = [['Patronumla aram nasıl olacak?', /Patronunuzla ilişkinizde/u], ['Spora başlamalı mıyım?', /Spor hedefinizde/u],
      ['Okulumda başarılı olacak mıyım?', /Okul hayatınızda/u], ['Sınavı kazanacak mıyım?', /Sınav sürecinizde/u], ['Arabamı satmalı mıyım?', /Arabanızı satma düşünceniz konusunda/u]];
    for (const s of lib.spreads.filter((x) => x.pozisyonlar.length <= 8 && x.id !== 'astrolojik')) {
      for (let k = 0; k < 6; k++) {
        const [q, re] = QO[k % QO.length]!;
        const r = interpret(lib, analyzeQuestion(q), s.id, drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`ozgun-${s.id}-${k}`)));
        const kart = r.bolumler.filter((b) => b.tur === 'kart').map((b) => b.metin as string);
        assert.ok(kart.some((t) => re.test(t)), `${s.id} · ${q}: nesne anılmadı\n${kart.join('\n')}`);
        for (const t of kart) {
          assert.ok(t.split(/(?<=(?<!\d)[.!?…])\s+/u).filter(Boolean).length >= 2, `${s.id} · ${q}: tek cümle: ${t}`);
          assert.ok(!/(Engel|Öneri|Gizli etki|Düşünce|Duygu|Eylem|Durum) konumunda/u.test(t), `${s.id}: sabit konum kalıbı: ${t}`);
        }
      }
    }
  });

  it('kart çifti metni yalnız çiftteki kartlardan birinin paragrafında (denetçi 9b1d560: kart sadakati)', () => {
    const lib = loadTarotLibrary();
    let n = 0;
    for (const s of lib.spreads.filter((x) => x.pozisyonlar.length >= 3 && x.pozisyonlar.length <= 8 && x.id !== 'astrolojik')) {
      for (let k = 0; k < 400; k++) {
        const drawn = drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`cift-${s.id}-${k}`));
        const ids = new Set(drawn.map((d) => d.id));
        const hits = lib.pairs.filter((p) => ids.has(p.a) && ids.has(p.b));
        if (!hits.length) continue;
        const r = interpret(lib, analyzeQuestion(QS[k % QS.length]!), s.id, drawn);
        for (const b of r.bolumler.filter((x) => x.tur === 'kart')) for (const p of hits) {
          if (!(b.metin as string).includes(p.metin)) continue;
          n++;
          assert.ok(b.kart === p.a || b.kart === p.b, `${s.id}: ${b.kart} paragrafında ${p.a}+${p.b} çifti`);
        }
      }
    }
    assert.ok(n > 0, 'çift metni hiç görülmedi');
  });

  it('yakına ait öğe: "torununuzun okulu"; "okul hayatınız ile eğitim hayatınız" ve üçlü "ile" zinciri yok (denetçi 9b1d560)', () => {
    const lib = loadTarotLibrary();
    for (const [q, re] of [['Torunumu özel okula mı verelim, devlet okuluna mı?', /torununuzun okulu/iu], ['Kızımın sınavı iyi geçecek mi?', /kızınızın sınavı/iu],
      ['Okulumda başarılı olacak mıyım?', /okulunuz/iu]] as const) {
      const r = interpret(lib, analyzeQuestion(q), 'uc', drawCardsSeeded(lib, 3, Buffer.from(q)));
      const all = r.bolumler.map((b) => b.metin as string).join('\n');
      assert.match(r.bolumler[0]!.metin as string, re, q);
      assert.ok(!/okul hayatınız (ile|ve) eğitim hayatınız/u.test(all), all);
      // Konu öbeği en çok iki öğe: ilk cümlede ikiden fazla "hayatınız/durumunuz" öbeği yok
      const first = (r.bolumler[0]!.metin as string).split(/(?<=[.!?])\s/u)[0]!;
      assert.ok((first.match(/hayatınız|durumunuz|ilişkiniz/gu) ?? []).length <= 1, first);
      if (q.startsWith('Torun') || q.startsWith('Kızım')) assert.ok(!/(Okul|okul|Eğitim|eğitim) hayatınız/u.test(all), all);
    }
  });

  it('kısa konu öbeği alana göre: ana öğe kendi alanını kapsar, kapsamadığı ilk NLU alanı eklenir; aynı alan iki kez yok (denetçi e1fe8b8)', () => {
    const lib = loadTarotLibrary();
    for (const [q, re] of [
      ['Patronum maaşıma zam yapar mı?', /patronunuzla ilişkiniz ve maddi durumunuz/iu],
      ['Tezimi bitirip iş bulabilir miyim?', /tezinizi bitirme hedefiniz ve iş hayatınız/iu],
      ['Yüksek lisans yapmak kariyerime katkı sağlar mı?', /yüksek lisans planınız ve iş hayatınız/iu],
      ['Okulda arkadaş edinebilecek miyim?', /okul hayatınız ile arkadaşlıklarınız/iu],
      // Soyut ya da nesne öğesi alanını kapsamaz; alan hep anılır (denetçi 87c2b2b madde c)
      ['Arabamı satmalı mıyım?', /arabanızı satma düşünceniz ve maddi durumunuz/iu],
      // Kapsamayan nesne öğesi alan sayılmaz: öğe + iki NLU alanı (denetçi 66d95d9 a)
      ['Kedi sahiplenmek ayrılık acımı hafifletir mi?', /kedi sahiplenme düşünceniz, yaşadığınız ayrılık .+ ile iç dünyanız/iu],
      ['Ayrıldıktan sonra evi bırakmalı mıyım?', /evi bırakma düşünceniz, yaşadığınız ayrılık .+ ile maddi durumunuz/iu],
      // Kişi öbeği kendi alanını kapsar; ikinci NLU alanı eklenir (denetçi 66d95d9 c)
      ['Eşim işimi değiştirmeme karşı çıkıyor, ne yapmalıyım?', /eşinizle ilişkiniz ve iş hayatınız/iu],
    ] as const) {
      const r = interpret(lib, analyzeQuestion(q), 'uc', drawCardsSeeded(lib, 3, Buffer.from(q)));
      const t = r.bolumler[0]!.metin as string;
      assert.match(t, re, q);
      assert.ok(!/(okul|sınav|üniversite)\p{L}* \p{L}+ (ve|ile) eğitim hayatınız/iu.test(t), t);
    }
  });

  // Tek seferde düzeltme talimatı (06.12.2026) kabul testleri
  const KARA = /destek veren bir dönem|destekleyici bir dönem|iki yönlü bir dönem|gündelik hayatınızda fark etmek|eğilime nasıl yön|Sorunuza dönersek|birbirini dengeleyen|yanını fark etmektir|tek yönlü bir cevap yerine|ikisi de Büyük Arkana|aynı takımdan|hazırlık lehine/iu;
  it('kara liste: kalıp ifadeler hiçbir kısa okumada geçmez; tarotta Ana Tema yalnız 3+ kartta tek bağlama cümlesi', () => {
    for (const lib of [loadTarotLibrary(), loadRuneLibrary()]) for (const s of lib.spreads) for (let k = 0; k < 4; k++) {
      const q = QS[(k + s.id.length) % QS.length]!;
      const r = interpret(lib, analyzeQuestion(q), s.id, drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`kara-${s.id}-${k}`)));
      for (const b of r.bolumler) if (b.tur !== 'kapanis') assert.ok(!KARA.test(b.metin as string), `${s.id} · ${q}: ${b.metin}`);
      if (lib.cards[0]!.arkana !== 'rune') {
        const am = r.bolumler.filter((b) => b.tur === 'ana-mesaj');
        assert.equal(am.length, s.pozisyonlar.length >= 3 ? 1 : 0, s.id);
        // Bağlama cümlesi: tek cümle, kart adı yok, Rehberlik'ten önce (son tur madde 5)
        for (const b of am) {
          assert.equal((b.metin as string).split(/(?<=[.!?])\s+/u).length, 1, b.metin as string);
          for (const c of r.kartlar) assert.ok(!(b.metin as string).includes(c.ad), `${c.ad}: ${b.metin}`);
          assert.ok(r.bolumler.indexOf(b) < r.bolumler.findIndex((x) => x.tur === 'rehberlik'), s.id);
        }
      }
    }
  });

  it('genel soruda (alanı olmayan açılım) okuma ilişki ya da aşk çerçevesine kaymaz', () => {
    const lib = loadTarotLibrary();
    const RE = /bu ilişki|ilişkinizde|partneriniz|sevgiliniz|romantik|aşk hayatınız|flört|mutlu aile/iu;
    for (const s of lib.spreads.filter((x) => !(x as { alan?: string }).alan && x.id !== 'iliski' && x.id !== 'astrolojik')) for (let k = 0; k < 8; k++) {
      const q = ['Genel olarak hayatımda neler oluyor?', 'Önümüzdeki dönem bana ne getirecek?'][k % 2]!;
      const r = interpret(lib, analyzeQuestion(q), s.id, drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`genel-${s.id}-${k}`)));
      for (const b of r.bolumler) if (b.tur === 'cevap' || b.tur === 'kart') assert.ok(!RE.test(b.metin as string), `${s.id}: ${b.metin}`);
    }
  });

  it('karar sorusunda kısa cevabın ilk cümlesi açık eğilim söyler (adım atmaktan / beklemekten yana)', () => {
    const lib = loadTarotLibrary();
    for (const s of lib.spreads.filter((x) => x.pozisyonlar.length > 1 && x.id !== 'astrolojik')) for (let k = 0; k < 6; k++) {
      const q = ['İş değiştirmeli miyim?', 'Adım atmalı mıyım?', 'Taşınmalı mıyım?'][k % 3]!;
      const r = interpret(lib, analyzeQuestion(q), s.id, drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`karar-${s.id}-${k}`)));
      const first = (r.bolumler.find((b) => b.tur === 'cevap')!.metin as string).split(/(?<=[.!?])\s/u)[0]!;
      assert.match(first, /(adım atmaktan|beklemekten)( yana|, önce)/u, `${s.id} · ${q}`);
    }
  });

  it('roller: ters gelişi iyileşme okunan kart engel rolüne seçilmez; karar açılımı iki seçenek yoksa seçenek adı taşımaz; 9+ kartta kart paragrafı en çok 2 cümle', () => {
    const c = (ad: string, ton: number, x: object = {}) => ({ ad, ters: true, key: ad, ton, gelecek: false, ...x });
    assert.equal(rolesOf([c('Güneş', 0.8), c('Kılıç Sekizlisi', 0.2, { olumluTers: true }), c('Ay', 0.5)]).neg, null);
    assert.equal(rolesOf([c('Güneş', 0.8), c('Kılıç Sekizlisi', 0.2, { olumluTers: true }), c('Ay', -0.5)]).neg!.ad, 'Ay');
    const lib = loadTarotLibrary();
    const r = interpret(lib, analyzeQuestion('Bu ay masraflarım nasıl olacak?'), 'karar', drawCardsSeeded(lib, 5, Buffer.from('karar-notr')));
    assert.ok(!r.bolumler.some((b) => /seçenek/iu.test(`${(b as { baslik?: string }).baslik ?? ''} ${b.metin}`)), 'seçenek dili');
    assert.ok(!r.kartlar.some((k) => /seçenek/iu.test(k.pozisyonAd)));
    const r2 = interpret(lib, analyzeQuestion('Bu işte kalmak mı, yeni teklifi kabul etmek mi?'), 'karar', drawCardsSeeded(lib, 5, Buffer.from('karar-iki')));
    assert.ok(r2.kartlar.some((k) => /seçenek/iu.test(k.pozisyonAd)));
    for (const s of lib.spreads.filter((x) => x.pozisyonlar.length >= 9)) for (let k = 0; k < 3; k++) {
      const rr = interpret(lib, analyzeQuestion(QS[k]!), s.id, drawCardsSeeded(lib, s.pozisyonlar.length, Buffer.from(`uzun-${s.id}-${k}`)));
      for (const b of rr.bolumler.filter((x) => x.tur === 'kart')) assert.ok((b.metin as string).split(/(?<=(?<!\d)[.!?…])\s+/u).filter(Boolean).length <= 2, `${s.id}: ${b.metin}`);
    }
  });

  it('ağır kart destek rolüne seçilmez; hepsi ağırsa en yüksek tonlu kalır (denetçi b239d04)', () => {
    const c = (ad: string, ton: number, agir = false) => ({ ad, ters: false, key: ad, ton, gelecek: false, ...(agir ? { agir: true } : {}) });
    assert.equal(rolesOf([c('Kule', 0.1, true), c('Güç', -0.5), c('Ay', -0.6)]).pos.ad, 'Güç');
    assert.equal(rolesOf([c('Kule', -0.3, true), c('Ölüm', -0.4, true)]).pos.ad, 'Kule');
    // Uçtan uca: ağır kart cevapta "dayanak / yardım / kaynak" rolünde anılmaz
    const lib = loadTarotLibrary();
    const heavy = lib.cards.filter((x) => ['kule', 'olum', 'seytan', 'kiliclar-03', 'kiliclar-09', 'kiliclar-10'].includes(x.id)).map((x) => x.ad);
    let n = 0;
    for (let k = 0; k < 600; k++) {
      const d = drawCardsSeeded(lib, 3, Buffer.from(`agir-destek-${k}`));
      if (!d.some((x) => heavy.includes(lib.cards.find((y) => y.id === x.id)!.ad))) continue;
      n++;
      const t = interpret(lib, analyzeQuestion(QS[k % QS.length]!), 'uc', d).bolumler.find((b) => b.tur === 'cevap')!.metin as string;
      for (const h of heavy) assert.ok(!new RegExp(`${h} ile gelen [^.;]*?(dayanak|yardım edebil|tutunabileceğiniz|güç verebilecek|kaynak)`, 'u').test(t), t);
    }
    assert.ok(n > 20, String(n));
  });

  it('cevap ilk paragrafta: zamanlama ve başkasının düşüncesi yeniden çerçevelenir, soru metni kopyalanmaz', () => {
    const lib = loadTarotLibrary();
    const read = (q: string) => interpret(lib, analyzeQuestion(q), 'uc', drawCardsSeeded(lib, 3, Buffer.from(q)));
    const z = read('Ne zaman iş bulacağım?').bolumler[0]!;
    assert.equal(z.tur, 'cevap');
    assert.match(z.metin as string, /zamanlama (göstermez|bildirmez)/u);
    const m = read('Sevgilim beni seviyor mu?').bolumler[0]!;
    assert.match(m.metin as string, /bilemez|okunamaz/u);
    for (const q of QS) assert.ok(!(read(q).bolumler[0]!.metin as string).includes(q.replace(/\?$/, '')), q);
  });
  // Son tur (kullanıcı kararı A, 06.12.2026) kabul testleri
  // "harekete geçmekten alıkoyan koşulları gözlemlemek" eylem çağrısı değil, gözlem önerisidir (guide-tone.ts ile aynı istisna)
  const EYLEM = /ilk adım|adım atın|harekete geç(?!mekten alıkoy|me fırsatı)|kontrollü risk|risk al|ilerleyin|atılın|başlatın/iu;
  const KAL = /(?<!\p{L})kalın(?!\p{L})|düzen\p{L}* güvenin|devam edin|bekleyin|olduğunuz yerde/iu;
  const advice = (r: ReturnType<typeof interpret>) => (r.bolumler.find((b) => b.tur === 'rehberlik')?.metin as string ?? '')
    .replace(/(Kendinize şunu sorabilirsiniz|Üzerine düşünmek için bir soru|Bu okumadan yanınıza alabileceğiniz soru):.*$/u, '');
  it('son tur 1: karar eğilimi ile rehberlik çelişmez (beklemekten yana → eylem çağrısı yok; adım atmaktan yana → kalma önerisi yok)', () => {
    const lib = loadTarotLibrary();
    let bekle = 0, adim = 0;
    for (const q of ['İş değiştirmeli miyim?', 'Bu konuda adım atmalı mıyım?', 'Taşınmalı mıyım?', 'Okulu bırakmalı mıyım?']) for (const sp of ['tek', 'uc', 'bes-kart']) for (let k = 0; k < 12; k++) {
      const n = lib.spreads.find((x) => x.id === sp)!.pozisyonlar.length;
      const r = interpret(lib, analyzeQuestion(q), sp, drawCardsSeeded(lib, n, Buffer.from(`egilim-${sp}-${k}-${q}`)));
      const cevap = r.bolumler.find((b) => b.tur === 'cevap')!.metin as string;
      if (/beklemekten/u.test(cevap)) { bekle++; assert.ok(!EYLEM.test(advice(r)), `${q}: ${cevap} || ${advice(r)}`); }
      if (/adım atmaktan yana/u.test(cevap)) { adim++; assert.ok(!KAL.test(advice(r)), `${q}: ${cevap} || ${advice(r)}`); }
    }
    assert.ok(bekle > 20 && adim > 5, `${bekle}/${adim}`);
  });

  it('son tur 2: kapanış sorusu konuya bağlı; aynı okumada aynı "X ile gelen Y" öbeği art arda yinelenmez', () => {
    const lib = loadTarotLibrary();
    const id = [{ id: 'kupalar-05', ters: false }, { id: 'kiliclar-01', ters: false }, { id: 'kupalar-08', ters: false }];
    const soru = (q: string) => /: ([^:]*\?)$/u.exec(interpret(lib, analyzeQuestion(q), 'uc', id).bolumler.find((b) => b.tur === 'rehberlik')!.metin as string)?.[1];
    const qs = ['Bu ay maddi durumum nasıl olacak?', 'Eski sevgilimle barışabilir miyiz?', 'İş değiştirmeli miyim?', 'Genel olarak hayatımda neler oluyor?'].map(soru);
    assert.equal(new Set(qs).size, qs.length, qs.join(' | '));
    // Tek kart, olumlu eğilim: kısa cevabın iki cümlesi aynı kart + anahtar öbeğini taşımaz
    for (const c of lib.cards) {
      const r = interpret(lib, analyzeQuestion('Eski sevgilimle barışabilir miyiz?'), 'tek', [{ id: c.id, ters: false }]);
      const ss = (r.bolumler.find((b) => b.tur === 'cevap')!.metin as string).split(/(?<=[.!?])\s+/u);
      const m = new RegExp(`${c.ad} ile gelen [^,;.]+`, 'u').exec(ss[0]!);
      if (m) for (const sn of ss.slice(1)) assert.ok(!sn.includes(m[0]), `${ss.join(' ')}`);
    }
  });

  it('son tur 3: ters kartta olumsuz anahtarla ihtiyaç öbeği yok; olumlu-ters kart engel rolünde değil; soru nesnesine uymayan alan metni yok; düz Asa/Kupa Kralı ters anlam taşımaz', () => {
    const lib = loadTarotLibrary();
    const sc = (ad: string, ton: number, olumluTers?: true) => ({ ad, ters: true, key: ad, ton, gelecek: false, ...(olumluTers ? { olumluTers } : {}) });
    assert.equal(rolesOf([sc('a', 0.6), sc('b', -0.3, true)]).neg, null);
    for (const id of ['kiliclar-08', 'kupalar-04', 'kiliclar-05']) for (const q of ['İş değiştirmeli miyim?', 'Eski sevgilimle barışabilir miyiz?']) {
      const r = interpret(lib, analyzeQuestion(q), 'uc', [{ id: 'asalar-06', ters: false }, { id, ters: true }, { id: 'kupalar-03', ters: false }]);
      const ad = lib.byId.get(id)!.ad;
      const cevap = r.bolumler.find((b) => b.tur === 'cevap')!.metin as string;
      assert.ok(!new RegExp(`ters ${ad} ile gelen [^.;]*(engel|zorluk|uyarı)|(engel|zorluk|uyarı)[^.;]*ters ${ad}`, 'u').test(cevap), cevap);
    }
    const OBJ: Array<[string, RegExp]> = [['Spora düzenli başlayabilecek miyim?', /aile|miras|evlilik/iu], ['Kardeşimle küslüğümüz biter mi?', /evlilik|düğün|nişan/iu],
      ['Yeni tanıştığım kişiyle aramız nasıl olacak?', /miras|ailelerin onay|nişan/iu], ['Torunumun okulu nasıl geçecek?', /(?<!\p{L})işin(?!\p{L})|iş hayat|konumun sarsıl/iu]];
    for (const [q, bad] of OBJ) for (const sp of ['tek', 'uc', 'bes-kart']) for (let k = 0; k < 15; k++) {
      const n = lib.spreads.find((x) => x.id === sp)!.pozisyonlar.length;
      const r = interpret(lib, analyzeQuestion(q), sp, drawCardsSeeded(lib, n, Buffer.from(`nesne-${sp}-${k}-${q}`)));
      for (const b of r.bolumler) if (b.tur !== 'kapanis' && typeof b.metin === 'string') assert.ok(!bad.test(b.metin), `${q}: ${b.metin}`);
      for (const m of r.bolumler.map((b) => String(b.metin)).join(' ').matchAll(/(\p{L}+) ihtiyacı/gu)) assert.ok(!/ilgisizlik|çatışma|kaygı|kırgınlık/u.test(m[1]!), m[0]);
    }
    for (const id of ['asalar-14', 'kupalar-14']) {
      const c = lib.byId.get(id)!;
      for (const t of Object.values(c.anlam.duz)) assert.ok(!/atalet|ağır kal|oyala|ikili oyun|sadakat konusunda soru/iu.test(t), `${c.ad}: ${t}`);
    }
  });

  it('son tur 4: konusuz karar sorusunda "hayatınızın şu anki akışı" yerine "Bu kararda"', () => {
    const lib = loadTarotLibrary();
    for (const c of lib.cards.slice(0, 40)) for (const ters of [false, true]) {
      const r = interpret(lib, analyzeQuestion('Bu konuda adım atmalı mıyım?'), 'tek', [{ id: c.id, ters }]);
      const cevap = r.bolumler.find((b) => b.tur === 'cevap')!.metin as string;
      assert.ok(!/hayatınızın şu anki akışı/u.test(cevap) && /[Bb]u kararda/u.test(cevap), cevap);
    }
  });
});
