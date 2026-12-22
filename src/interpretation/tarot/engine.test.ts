import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BANNED, loadRuneLibrary, loadTarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { drawCards, interpretFull as interpret, readingText, ReadingInputError, type DrawnCard } from './engine.ts';
import { loadMethodology } from './methodology.ts';

const EV = loadMethodology().evler;

const lib = loadTarotLibrary();
const runeLib = loadRuneLibrary();
const q = (s: string) => analyzeQuestion(s);
const D = (id: string, ters = false): DrawnCard => ({ id, ters });

/** Çerçeve ve kapanış cümleleri "kesin tahmin değildir" gibi olumsuz kullanım içerdiğinden kesinlik kuralından muaftır. */
function lint(reading: ReturnType<typeof interpret>) {
  const problems: string[] = [];
  for (const s of reading.bolumler) {
    const texts = s.tur === 'sorular' ? s.metin : [s.metin];
    for (const t of texts) {
      for (const [i, b] of BANNED.entries()) {
        if (i === 0 && (s.tur === 'cerceve' || s.tur === 'kapanis')) continue;
        if (b.re.test(t)) problems.push(`${s.tur}: ${b.why} → ${t}`);
      }
      if (/\{|\}|undefined|null|\s{2}|\s[.,;:]/.test(t)) problems.push(`${s.tur}: biçim hatası → ${t}`);
    }
  }
  return problems;
}

describe('Tarot yorum motoru', () => {
  it('aynı girdi → aynı yorum; farklı kart → farklı yorum', () => {
    const a = q('Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim?');
    const cards = [D('asilan-adam'), D('olum'), D('buyucu')];
    assert.deepEqual(interpret(lib, a, 'uc', cards), interpret(lib, a, 'uc', cards));
    assert.notDeepEqual(readingText(interpret(lib, a, 'uc', cards)), readingText(interpret(lib, a, 'uc', [D('asilan-adam'), D('olum', true), D('buyucu')])));
  });

  it('yumuşak sıkıntı sinyali: tarot ve rune çerçevesi destek bilgisiyle başlar; sinyal yoksa eklenmez', () => {
    const first = (l: typeof lib, s: string, id: string) => interpret(l, q(s), 'tek', [D(id)]).bolumler[0]!;
    for (const [l, id] of [[lib, 'yildiz'], [runeLib, runeLib.cards[0]!.id]] as const) {
      const f = first(l, 'Hayattan çok yoruldum artık, ne yapmalıyım?', id);
      assert.equal(f.tur, 'cerceve');
      assert.ok((f.metin as string).startsWith('Zor bir dönemden geçiyor olabilirsiniz'), f.metin as string);
      assert.match(f.metin as string, /112/);
      assert.ok(!(first(l, 'İşimde neye odaklanmalıyım?', id).metin as string).includes('112'));
    }
  });

  it('tarot soru düzeltmesi (05.12.2026): gelecek, zamanlama ve başkasının zihni soruları yorumlanır; çerçeve sonuç/zaman/zihin bildirmez', () => {
    const cerceve = (s: string) => interpret(lib, q(s), 'tek', [D('yildiz')]).bolumler.find((b) => b.tur === 'cerceve')!.metin as string;
    for (const s of ['Eski sevgilim geri dönecek mi?', 'Bu yıl evlenecek miyim?', 'Önümüzdeki ay benim için nasıl geçecek?']) {
      const a = q(s);
      assert.equal(a.status, 'tamam', s);
      assert.equal(a.reframe, 'kehanet', s);
      assert.match(cerceve(s), /geleceği bildirmez|sonuç bildirmez|olup olmayacağını bildirmez|bir şeyin olup olmayacağını/u, s);
    }
    for (const s of ['Para sıkıntım ne zaman bitecek?', 'Kaç ay sonra terfi alırım?']) {
      assert.equal(q(s).zamanSorusu, true, s);
      assert.match(cerceve(s), /[Zz]amanlama/u, s);
    }
    for (const s of ['Eski sevgilim şu anda ne düşünüyor?', 'Sevgilim beni aldatıyor mu?', 'Hoşlandığım kişi bana karşı ne hissediyor?']) {
      assert.equal(q(s).reframe, 'zihin', s);
      assert.match(cerceve(s), /bilemez|söyleyemez|bilmez/u, s);
    }
    // Kendine dönük sorular yorumlanır.
    for (const s of ['Ruhsal olarak nasıl bir dönemdeyim?', 'Sevgilime duygularımı açmalı mıyım?', 'İş yerindeki birine ilgi duyuyorum, açılmalı mıyım?']) {
      assert.equal(q(s).status, 'tamam', s);
    }
    const frame = (s: string) => interpret(lib, q(s), 'tek', [D('yildiz')]).bolumler[0]!;
    assert.match(frame('İşimden istifa etmeli miyim?').metin as string, /karar/i);
  });

  it('baskın temalar ve kartlar arasındaki etkileşim: Deli (başlangıç) ↔ Ölüm (kapanış)', () => {
    const r = interpret(lib, q('Kariyerimde bu dönemi nasıl değerlendirmeliyim?'), 'uc', [D('deli'), D('kule'), D('olum')]);
    const temalar = r.bolumler.filter((s) => s.tur === 'temalar').map((s) => s.metin).join(' ');
    assert.match(temalar, /bir dönemin kapanması/); // Kule + Ölüm
    const gerilim = r.bolumler.filter((s) => s.tur === 'etkilesim').map((s) => s.metin).join(' ');
    assert.match(gerilim, /Deli/);
    assert.match(gerilim, /yeni başlangıç/);
    assert.match(gerilim, /bir dönemin kapanması/);
    assert.equal(r.alan, 'kariyer');
  });

  it('barışma isteği ile ayrılık/kapanış temalı kart arasındaki gerilim söylenir', () => {
    const r = interpret(lib, q('Ayrıldığım kişiyle barışmak istiyorum, ne yapmalıyım?'), 'uc', [D('ermis'), D('olum'), D('buyucu')]);
    assert.ok(r.bolumler.some((s) => s.tur === 'dikkat' && /Sorunuz/.test(s.metin as string)));
  });

  it('ters kartlar: pozisyon girişi ters kalıptan gelir; dağılım ters sayısını doğru hesaplar', () => {
    const r = interpret(lib, q('Hayatımdaki bu dönemi nasıl değerlendirmeliyim?'), 'uc', [D('gunes', true), D('yildiz', true), D('dunya')]);
    const kart = r.bolumler.find((s) => s.tur === 'kart')!;
    assert.match(kart.metin, /^(Geçmiş konumunda Güneş ters geldi\.|Güneş Geçmiş konumunda ters duruyor\.) /);
    assert.equal(r.analiz.yon?.ters.sayi, 2);
    assert.ok(r.bolumler.some((s) => s.tur === 'dagilim'));
    assert.equal(r.kartlar[0]!.ters, true);
  });

  it('ikinci konu ayrı bir cümleyle ele alınır', () => {
    const r = interpret(lib, q('İşimi değiştirmeli miyim ve sevgilimle ilişkimde neye dikkat etmeliyim?'), 'uc', [D('savas-arabasi'), D('adalet'), D('asiklar')]);
    assert.ok(r.bolumler.some((s) => s.tur === 'temalar' && /konusuna da değiniyor|açısından da okunabilir/.test(s.metin as string)));
  });

  it('dil denetimi: 22 kartın tüm çiftleri ve iki yönüyle üretilen yorumlarda yasaklı ifade ve biçim hatası yok', () => {
    const questions = ['Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim?', 'Sevgilimle ilişkimde neye dikkat etmeliyim?', 'İşimden istifa etmeli miyim?', 'Maddi durumumu nasıl toparlayabilirim?', 'Kendimi nasıl daha iyi tanıyabilirim?', 'Evliliğimdeki sorunları nasıl ele almalıyım?', 'Ruhsal olarak nasıl bir dönemdeyim?'];
    const problems: string[] = [];
    let n = 0;
    for (const [qi, question] of questions.entries()) {
      const a = q(question);
      for (let i = 0; i < lib.cards.length; i++) {
        const c = lib.cards;
        const trio = [D(c[i]!.id, (i + qi) % 2 === 0), D(c[(i + 7) % 22]!.id, i % 3 === 0), D(c[(i + 13) % 22]!.id, (i + qi) % 4 === 0)];
        problems.push(...lint(interpret(lib, a, 'uc', trio)));
        problems.push(...lint(interpret(lib, a, 'tek', [D(c[i]!.id, qi % 2 === 1)])));
        n += 2;
      }
    }
    assert.deepEqual(problems.slice(0, 10), []);
    assert.ok(n >= 300);
  });

  it('K29: bütün açılımlar ve iki yönle üretilen yorumlarda yasaklı ifade ve biçim hatası yok; pozisyon başlıkları açılımla aynı', () => {
    const questions = ['Sevgilimle ilişkimde neye dikkat etmeliyim?', 'İşimden istifa etmeli miyim?', 'Maddi durumumu nasıl toparlayabilirim?', 'Hayatımdaki bu dönemi nasıl değerlendirmeliyim?'];
    const problems: string[] = [];
    for (const [L, s] of [...lib.spreads.map((x) => [lib, x] as const), ...runeLib.spreads.map((x) => [runeLib, x] as const)]) {
      const n = s.pozisyonlar.length;
      for (const [qi, question] of questions.entries()) {
        for (let k = 0; k < 20; k++) {
          const drawn = Array.from({ length: n }, (_, i) => { const c = L.cards[(k * 5 + i * 7 + qi) % L.cards.length]!; return D(c.id, !c.tersOlmaz && (i + k + qi) % 2 === 0); });
          if (new Set(drawn.map((d) => d.id)).size !== n) continue;
          const r = interpret(L, q(question), s.id, drawn);
          problems.push(...lint(r).map((p) => `${s.id}: ${p}`));
          const heads = r.bolumler.filter((b) => b.tur === 'kart').map((b) => (b as { baslik: string }).baslik);
          assert.equal(heads.length, n);
          // 12 ev açılımında kart bölümü kapsamlı ev başlığını taşır (§11); kart üstündeki kısa konum adı ayrıca korunur
          // Karar açılımı soruda iki seçenek yokken nötr etken adlarıyla anılır (tek seferde düzeltme madde 5)
          const NOTR: Record<string, string> = { 'secenek-a': 'Birinci etken', 'secenek-b': 'İkinci etken', 'secenek-a-gelisme': 'Birinci etkenin gidişi', 'secenek-b-gelisme': 'İkinci etkenin gidişi' };
          const notr = s.id === 'karar' && !q(question).ikiSecenek;
          const evTitle = (p: string) => (EV[p] ? `${p.slice(3)}. Ev · ${EV[p]!.baslik}` : (notr && NOTR[p]) || L.positions[p]!.ad);
          if (n > 1) heads.forEach((h, i) => assert.ok(h.startsWith(`${evTitle(s.pozisyonlar[i]!)} · `), h));
        }
      }
    }
    assert.deepEqual(problems.slice(0, 10), []);
  });

  it('K29: pozisyonun kendi alanı (astrolojik açılımda 10. ev → kariyer metni)', () => {
    const s = lib.spreadById.get('astrolojik')!;
    const drawn = lib.cards.slice(0, 12).map((c) => D(c.id));
    const r = interpret(lib, q('Sevgilimle ilişkimde neye dikkat etmeliyim?'), 'astrolojik', drawn);
    const i10 = s.pozisyonlar.indexOf('ev-10');
    const card = lib.byId.get(drawn[i10]!.id)!;
    const sec = r.bolumler.filter((b) => b.tur === 'kart')[i10]!;
    assert.ok(sec.metin.includes(card.anlam.duz.kariyer), sec.metin);
    assert.throws(() => interpret(lib, q('Sevgilimle ilişkimde neye dikkat etmeliyim?'), 'yok-boyle', [D('deli')]), ReadingInputError);
  });

  it('talimattaki örnek: Kılıç İkilisi, Kupa Sekizlisi, Büyücü → çift kuralları ve barışma gerilimi', () => {
    const r = interpret(lib, q('Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim?'), 'uc', [D('kiliclar-02'), D('kupalar-08'), D('buyucu')]);
    const text = readingText(r).join(' ');
    assert.match(text, /Büyücü ile Kupa Sekizlisi birlikte/);
    assert.match(text, /Kılıç İkilisi ile Kupa Sekizlisi birlikte|Kılıç İkilisi ile Büyücü/);
    assert.deepEqual(lint(r), []);
  });

  it('seri: aynı seriden iki kart analizde görünür (kısa açılımda ayrı bölüm açılmaz, §9)', () => {
    const r = interpret(lib, q('Maddi durumumu nasıl toparlayabilirim?'), 'uc', [D('tilsimlar-03'), D('ay'), D('tilsimlar-09')]);
    assert.equal(r.analiz.seri?.ad, 'Tılsımlar');
    assert.ok(!r.bolumler.some((s) => s.tur === 'baskin'));
  });

  it('evlenme isteği aşk metinleriyle, mevcut evlilik aile metinleriyle yorumlanır', () => {
    assert.equal(q('Bu yıl evlenecek miyim?').altKonu, 'evlilik-istegi');
    assert.equal(q('Sevgilimle evlenmeli miyiz?').altKonu, 'evlilik-istegi');
    assert.equal(q('Eşimle evliliğimiz nasıl gidecek?').altKonu, null);
    assert.equal(q('Annemle ilişkim düzelecek mi?').altKonu, null);
    assert.equal(interpret(lib, q('Sevgilimle evlenmeli miyiz?'), 'tek', [D('yildiz')]).alan, 'ask');
    assert.equal(interpret(lib, q('Evliliğimdeki sorunları nasıl ele almalıyım?'), 'tek', [D('yildiz')]).alan, 'evlilik-aile');
  });

  it('barışma isteği yalnızca soruda açıkça varsa varsayılır', () => {
    for (const s of ['Eski sevgilimle barışacak mıyız?', 'Eski sevgilim geri döner mi?', 'Ayrıldığım kişiyle yeniden bir şansımız olur mu?']) {
      assert.equal(q(s).altKonu, 'barisma-istegi', s);
    }
    for (const s of ['Eski sevgilim benim hakkımda ne düşünüyor?', 'Ayrılmalı mıyım?', 'Eski sevgilimi nasıl unuturum?']) {
      assert.notEqual(q(s).altKonu, 'barisma-istegi', s);
    }
    const r = interpret(lib, q('Eski sevgilimi nasıl unuturum?'), 'uc', [D('kupalar-08'), D('ay'), D('kiliclar-02')]);
    const text = readingText(r).join(" ");
    assert.ok(!r.bolumler.some((s) => s.tur === 'dikkat' && /Sorunuz/.test(s.metin as string)));
    assert.doesNotMatch(text, /[Bb]arışma sorusu|yakınlaşmaya dönük|bir araya gelmeyi işaret/);
  });

  it('fiil çeşitlendirme: art arda iki cümle aynı "düşündürür" ile bitmez; "ve … ve" tekrarı yok', () => {
    const a = q('Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim?');
    let repeats = 0;
    for (let i = 0; i < 300; i++) {
      const text = readingText(interpret(lib, a, 'uc', drawCards(lib, 3))).join(' ');
      const endings = text.match(/[^.?]+[.?]/g)!.map((s) => (/(düşündürür|düşündürebilir)\.$/.exec(s.trim()) ?? [''])[0]);
      for (let k = 1; k < endings.length; k++) if (endings[k] && endings[k] === endings[k - 1]) repeats++;
      assert.ok(!/ ve [^.;:]* ve [^.;:]* temalarında/.test(text), text);
    }
    assert.equal(repeats, 0);
  });

  it('gizlilik: yorumda soru metni yer almaz', () => {
    const r = interpret(lib, q('Eşim Mehmet ile Ankara\'ya taşınmalı mıyız?'), 'uc', [D('deli'), D('ay'), D('gunes')]);
    const all = JSON.stringify(r).toLocaleLowerCase('tr-TR');
    for (const w of ['mehmet', 'ankara']) assert.ok(!all.includes(w));
  });

  it('hatalı girdiler reddedilir', () => {
    assert.throws(() => interpret(lib, q('Ameliyatım iyi geçecek mi?'), 'tek', [D('deli')]), ReadingInputError);
    assert.throws(() => interpret(lib, q('Barışmak istiyorum, ne yapmalıyım?'), 'uc', [D('deli'), D('deli'), D('ay')]), ReadingInputError);
    assert.throws(() => interpret(lib, q('Barışmak istiyorum, ne yapmalıyım?'), 'uc', [D('deli')]), ReadingInputError);
    assert.throws(() => interpret(lib, q('Barışmak istiyorum, ne yapmalıyım?'), 'tek', [D('yok-boyle-kart')]), ReadingInputError);
  });

  it('kart çekme: farklı kartlar, yalnızca destedeki kimlikler', () => {
    for (let i = 0; i < 200; i++) {
      const d = drawCards(lib, 3);
      assert.equal(new Set(d.map((x) => x.id)).size, 3);
      for (const x of d) assert.ok(lib.byId.has(x.id));
    }
  });

  // Kaynak katmanı (K95) yorum metnini uzattı (sembol, astroloji, gelişim, rehberlik). Ölçüm (28.11.2026): bu test tek başına
  // ≈ 0,85–0,89 sn (katmansız ≈ 0,5 sn); aynı süreçte önceki toplu testlerden (bütün kart çiftleri, bütün açılımlar) sonra ≈ 1,55 sn
  // (V8 çok biçimlilik ve bellek; önbellek sınırlı, sızıntı yok). 22.12.2026: makine %40 yüklüyken tek başına 2,3–2,7 sn ölçüldü (denetçi);
  // sınır 4 sn'ye çıkarıldı: yorum başına 4 ms'nin altı API için yeterli, gerçek bir yavaşlama (ör. 10 kat) yine yakalanır.
  it('hız: 1000 yorum 4 saniyenin altında', () => {
    const a = q('Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim?');
    // Paralel test yükünde tek ölçüm sapabilir (denetçi: kararsız test); en iyi 3 ölçümden biri sınırın altında olmalı
    let best = Infinity;
    for (let run = 0; run < 3 && best >= 4000; run++) {
      const t = performance.now();
      for (let i = 0; i < 1000; i++) interpret(lib, a, 'uc', drawCards(lib, 3));
      best = Math.min(best, performance.now() - t);
    }
    assert.ok(best < 4000, `${Math.round(best)} ms`);
  });
});
