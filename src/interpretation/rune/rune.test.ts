import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { loadRuneLibrary, loadTarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion, type QuestionAnalysis } from '../nlu/analyze.ts';
import { drawCardsSeeded, interpretFull as interpret, runeKnowledge, type Reading } from '../tarot/engine.ts';
import { checkRuneDirection, checkRuneReading, computeRuneDirection, REFERENCE_RUNE, REFERENCE_RUNE_QUESTION } from '../tarot/rune-acceptance.ts';
import { toRuneAcceptance } from './acceptance-input.ts';

/** Rune modülü kapsamlı düzeltme (docs/talimatlar/rune-duzeltme.md, 24.11.2026): merkezi rune yorum sistemi. */
const lib = loadRuneLibrary();
const K = runeKnowledge(lib);
const texts = (r: Reading, tur: string) => r.bolumler.filter((b) => b.tur === tur).map((b) => b.metin as string);
const all = (r: Reading) => [...r.bolumler.flatMap((b) => (Array.isArray(b.metin) ? [...b.metin] : [b.metin as string])), ...(r.genelOzet?.paragraflar ?? []), r.genelOzet?.temelMesaj ?? ''];
const konu = (topic: string): QuestionAnalysis => ({ status: 'tamam', topics: [{ topic: topic as 'genel', score: 1 }], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 1, soruYok: true });
const errors = (r: Reading, soru: string | null) => checkRuneReading(lib, toRuneAcceptance(lib, r, soru)).filter((b) => b.seviye === 'hata');

describe('Rune bilgi tabanı (§3, §4)', () => {
  it('24 rune sözlükte; yön bağımsız 9 rune 180° döndürmede biçimi değişmeyenler (Nauthiz dahil)', () => {
    assert.equal(K.sozluk.size, 24);
    const bag = lib.cards.filter((c) => c.tersOlmaz).map((c) => c.id).sort();
    assert.deepEqual(bag, ['dagaz', 'eihwaz', 'gebo', 'hagalaz', 'ingwaz', 'isa', 'jera', 'nauthiz', 'sowilo']);
    for (const c of lib.cards) {
      const e = K.sozluk.get(c.id)!;
      assert.equal(e.yon === 'yon-bagimsiz', !!c.tersOlmaz, c.id);
      assert.equal(!!e.ters, !c.tersOlmaz, `${c.id}: yön bağımsız runede ters anlam yok`);
      assert.ok(!c.tersOlmaz || (!c.anlam.ters && !c.anahtar.ters && !lib.depth!.get(c.id)!.ters), `${c.id}: eski ters anlam kalmadı`);
      for (const s of [e.duz, e.ters].filter(Boolean)) assert.equal(Object.keys(s!.rol).length, 6, `${c.id}: altı pozisyon rolü`);
    }
  });

  it('aett grupları talimattaki gibi (Freyr, Hagal, Tyr; sekizer)', () => {
    const by = (a: string) => lib.cards.filter((c) => c.takim === a).map((c) => c.id);
    assert.deepEqual(by('freyr'), ['fehu', 'uruz', 'thurisaz', 'ansuz', 'raidho', 'kenaz', 'gebo', 'wunjo']);
    assert.deepEqual(by('hagal'), ['hagalaz', 'nauthiz', 'isa', 'jera', 'eihwaz', 'perthro', 'algiz', 'sowilo']);
    assert.deepEqual(by('tyr'), ['tiwaz', 'berkano', 'ehwaz', 'mannaz', 'laguz', 'ingwaz', 'dagaz', 'othala']);
  });

  it('çekilişte yön bağımsız runeler hiç ters gelmez', () => {
    for (let k = 0; k < 200; k++) for (const d of drawCardsSeeded(lib, 9, createHash('sha256').update(`yon|${k}`).digest())) if (lib.byId.get(d.id)!.tersOlmaz) assert.equal(d.ters, false);
  });
});

describe('Referans açılım regresyonu (§23): Kariyer Rune Haçı, Dagaz · Isa · Fehu · Perthro (Ters) · Hagalaz', () => {
  const r = interpret(lib, analyzeQuestion(REFERENCE_RUNE_QUESTION), 'kariyer-rune-haci', REFERENCE_RUNE);

  it('rune sayısı 5; aett %20 / %60 / %20; yön düz %20, ters %20, yön bağımsız %60 ve uygun 2 rune üzerinden %50 / %50', () => {
    assert.equal(r.kartlar.length, 5);
    assert.deepEqual(r.analiz.aett, { freyr: { sayi: 1, yuzde: 20 }, hagal: { sayi: 3, yuzde: 60 }, tyr: { sayi: 1, yuzde: 20 } });
    assert.deepEqual(r.analiz.runeYon, computeRuneDirection(lib, REFERENCE_RUNE));
    assert.deepEqual(r.analiz.runeYon, { toplam: 5, duz: { sayi: 1, yuzde: 20 }, ters: { sayi: 1, yuzde: 20 }, bagimsiz: { sayi: 3, yuzde: 60 }, uygun: { taban: 2, duz: { sayi: 1, yuzde: 50 }, ters: { sayi: 1, yuzde: 50 } } });
    assert.deepEqual(checkRuneDirection(lib, REFERENCE_RUNE, r.analiz.runeYon), []);
    const d = texts(r, 'dagilim')[0]!;
    assert.match(d, /düz 1 rune \(%20\), ters 1 rune \(%20\), yön bağımsız 3 rune \(%60\)/);
    assert.match(d, /yön değişimine uygun 2 rune üzerinden/);
  });

  it('denetçinin kabul kurallarında hata yok; Tarot terimi ve "aynı yöne bakıyor" yok', () => {
    assert.deepEqual(errors(r, REFERENCE_RUNE_QUESTION), []);
    for (const t of all(r)) assert.ok(!/aynı yön(e|de) bak/u.test(t), t);
  });

  it('soru merkezde (§6): yorumlar ve Genel Özet hayat dengesine yanıt verir; açılımın kariyer çerçevesi yalnız çerçevede', () => {
    assert.match(texts(r, 'cerceve')[0]!, /Kariyer Rune Haçı açılımı kariyer (odaklıdır|için tasarlandı).*hayat dengesi/u);
    for (const k of texts(r, 'kart')) assert.match(k, /denge/iu);
    assert.match(r.genelOzet!.paragraflar[0]!, /hayat dengesi/iu);
    assert.ok(r.bolumler.filter((b) => b.tur === 'kart').every((b) => !/^.*\. İş hayatında /u.test(b.metin as string)), 'kariyer metni yorumun merkezine geçmez');
  });

  it('pozisyon ilişkileri (§8): Kariyer Haçı için altı ilişki', () => {
    const p = texts(r, 'pozisyon').map((t) => t.split(':')[0]);
    assert.deepEqual(p, [
      'Merkezdeki konu ile destekleyen etkiler', 'Merkezdeki konu ile zorluklar ve dış koşullar', 'Merkezdeki konu ile genel öneri',
      'Geçmişten gelen etki ile merkezdeki konu', 'Destekleyen etkiler ile dış koşullar', 'Zorluklar ve dış koşullar ile genel değerlendirme ve öneri',
    ]);
  });

  it('runeler arası etkileşim (§9): talimattaki anlamlı çiftler; yönlere değil anlamlara dayanır', () => {
    const e = texts(r, 'etkilesim').join('\n');
    assert.match(e, /Dagaz ve Hagalaz: Değişim karşısında yeni bir bakış açısı geliştirmek/u);
    assert.match(e, /Dagaz ve Isa: Değişim öncesinde bilinçli bir duraklama/u);
    assert.match(e, /Isa ve ters Perthro: Eksik bilgilerle karar vermemek/u);
    assert.match(e, /Ters Perthro ve Hagalaz: Kontrol edilemeyen koşullara karşı esnek olmak/u);
  });

  it('baskın runeler gerekçeli (§10): Dagaz merkez, Hagalaz öneri, Isa destek; baskın aett ve sembolik tema tekrarı ayrı', () => {
    const b = texts(r, 'baskin');
    assert.match(b[0]!, /^Dagaz \(merkezdeki konu\): Açılımın merkezinde/u);
    // Denetim R2: gerekçe pozisyonun kendi adıyla; rol yalnız nötr açıklamayı seçer
    assert.match(b[1]!, /^Hagalaz \(genel değerlendirme ve öneri\): Genel değerlendirme ve öneri konumunda yer aldığı için atılabilecek adımın yönünü/u);
    assert.match(b[2]!, /^Isa \(destekleyen etkiler\): Destekleyen etkiler konumunda yer aldığı için açılımdaki destekleyici güçlerden birini/u);
    assert.ok(b.some((t) => /^Hagal aetti 3 runeyle/u.test(t)));
    assert.ok(b.some((t) => /aynı rune tekrarlanmıyor/u.test(t)));
  });

  it('temalar (§11) talimattaki beş tema; destek ve dikkat (§12–§13) beş runenin hepsinden', () => {
    const t = texts(r, 'temalar').map((x) => x.split(':')[0]).sort();
    assert.deepEqual(t, ['Belirsizlik ve kontrol ihtiyacı', 'Dönüşüm ve farkındalık', 'Değişen koşullara uyum', 'Maddi ve kişisel kaynakların dengelenmesi', 'Sabır ve bilinçli duraklama'].sort());
    const d = texts(r, 'dikkat').join('\n');
    for (const x of ['Dagaz (merkezdeki konu): Değişim isteğiyle aceleci davranmak', 'Isa (destekleyen etkiler): Bilinçli beklemeyi sürekli ertelemeye dönüştürmek', 'Fehu (geçmişten gelen etki): Başarıyı yalnızca maddi kazanımlarla ölçmek', 'Ters Perthro (zorluklar ve dış koşullar): Belirsizlikleri aşırı kontrol etmeye çalışmak', 'Hagalaz (genel değerlendirme ve öneri): Değişime karşı katı ve hazırlıksız olmak']) assert.ok(d.includes(x), x);
    const s = texts(r, 'destek').join('\n');
    for (const x of ['Dagaz (merkezdeki konu): Yeni bakış açıları geliştirmek', 'Isa (destekleyen etkiler): Sabır ve zihinsel berraklık', 'Fehu (geçmişten gelen etki): Mevcut kaynakları bilinçli değerlendirmek', 'Ters Perthro (zorluklar ve dış koşullar): Kontrol alışkanlıklarını sorgulamak', 'Hagalaz (genel değerlendirme ve öneri): Değişen koşullara uyum sağlamak']) assert.ok(s.includes(x), x);
  });

  it('ana mesaj 40–80 kelime; Genel Özet 5–6 paragraf, temel mesajla 250–350 kelime (kalite §12); temel mesaj bir–iki cümle (§14)', () => {
    const am = texts(r, 'ana-mesaj')[0]!;
    const w = (s: string) => s.split(/\s+/).filter(Boolean).length;
    assert.ok(w(am) >= 40 && w(am) <= 80, `${w(am)}`);
    const g = r.genelOzet!;
    assert.ok(g.paragraflar.length >= 5 && g.paragraflar.length <= 6, `${g.paragraflar.length}`);
    const n = w(g.paragraflar.join(' ')) + w(g.temelMesaj!);
    assert.ok(n >= 250 && n <= 350, `${n}`);
    assert.ok(g.temelMesaj!.split(/(?<=[.!?])\s+/u).length <= 2, g.temelMesaj!);
    assert.ok(!am.includes(g.temelMesaj!.slice(0, 40)), 'temel mesaj ana mesajı tekrar etmez');
    assert.ok(!g.paragraflar.join(' ').includes(am.slice(0, 60)), 'ana mesaj özette tekrar edilmez');
  });

  it('§18 tutarlılık: Isa beklemeyi önerirken "hemen harekete geç" yok; felaket ve kesinlik dili yok; aynı girdi aynı çıktı', () => {
    for (const t of all(r)) {
      assert.ok(!/hemen harekete geç|derhal|acilen/iu.test(t), t);
      assert.ok(!/felaket(?! gibi okumak)|kesinlikle|mutlaka|kayıp yaşayacak/iu.test(t), t);
    }
    assert.deepEqual(interpret(lib, analyzeQuestion(REFERENCE_RUNE_QUESTION), 'kariyer-rune-haci', REFERENCE_RUNE), r);
  });
});

describe('Senaryolar (§23)', () => {
  it('tamamı yön bağımsız açılım: ikinci yön hesabı yapılmaz, uygun rune bulunmadığı söylenir', () => {
    const drawn = ['dagaz', 'isa', 'gebo', 'jera', 'sowilo'].map((id) => ({ id, ters: false }));
    const r = interpret(lib, analyzeQuestion(REFERENCE_RUNE_QUESTION), 'kariyer-rune-haci', drawn);
    assert.equal(r.analiz.runeYon!.uygun, null);
    assert.equal(r.analiz.runeYon!.bagimsiz.yuzde, 100);
    assert.match(texts(r, 'dagilim')[0]!, /hiçbiri yön değişimine uygun olmadığından düz\/ters oranı hesaplanmaz/u);
    assert.deepEqual(errors(r, REFERENCE_RUNE_QUESTION), []);
  });

  it('soru yazılmadan (konu seçimi): açılımın amacı esas alınır', () => {
    const r = interpret(lib, konu('genel'), 'klasik-rune-haci', REFERENCE_RUNE);
    assert.match(texts(r, 'cerceve')[0]!, /Bir soru yazmadığınız için yorum, Klasik Rune Haçı açılımının amacı esas alınarak hazırlandı/u);
    assert.deepEqual(errors(r, null), []);
  });

  it('kısmen uyumsuz soru (aşk açılımında kariyer sorusu): soru korunur, açılım çerçevede kalır', () => {
    const a = analyzeQuestion('Kariyerimde hangi konulara odaklanmalıyım?');
    const r = interpret(lib, a, 'iliski-durumu', drawCardsSeeded(lib, 5, Buffer.from('uyumsuz')));
    assert.equal(r.alan, 'kariyer');
    assert.match(texts(r, 'cerceve')[0]!, /aşk hayatı/u);
    assert.match(r.genelOzet!.paragraflar[0]!, /kariyer/iu);
    assert.deepEqual(errors(r, 'Kariyerimde hangi konulara odaklanmalıyım?'), []);
  });

  it('tek rune: etkileşim bölümü yok; özet üç paragraf ve temel mesaj (kalite §14: tek runede de)', () => {
    const r = interpret(lib, analyzeQuestion(REFERENCE_RUNE_QUESTION), 'gunun-runu', [{ id: 'isa', ters: false }]);
    assert.equal(texts(r, 'etkilesim').length, 0);
    assert.equal(r.genelOzet!.paragraflar.length, 3);
    assert.match(r.genelOzet!.temelMesaj!, /^Sabırla durup zihninizi berraklaştırın/u);
    assert.deepEqual(errors(r, REFERENCE_RUNE_QUESTION), []);
  });

  it('bütün açılımlar: kabul kurallarında hata yok (iki soru × iki çekiliş)', () => {
    for (const s of lib.spreads) for (const q of [REFERENCE_RUNE_QUESTION, 'İlişkimde nelere dikkat etmeliyim?']) for (let k = 0; k < 2; k++) {
      const d = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`kabul|${s.id}|${q}|${k}`).digest());
      const r = interpret(lib, analyzeQuestion(q), s.id, d);
      assert.deepEqual(errors(r, q), [], `${s.id} ${q} ${JSON.stringify(d)}`);
      assert.deepEqual(checkRuneDirection(lib, d, r.analiz.runeYon), [], s.id);
    }
  });

  it('tarot okumasında rune alanları yok (analiz.runeYon, temel mesaj)', () => {
    const tl = loadTarotLibrary();
    const r = interpret(tl, analyzeQuestion(REFERENCE_RUNE_QUESTION), 'tek', [{ id: 'ay', ters: false }]);
    assert.equal(r.analiz.runeYon, undefined);
    assert.equal(r.genelOzet!.temelMesaj, undefined);
  });
});

describe('Soru odağı (NLU, §6)', () => {
  it('"denge" odağı bulunur; konu puanlaması değişmez; odak yoksa alan yok', () => {
    const a = analyzeQuestion(REFERENCE_RUNE_QUESTION);
    assert.deepEqual(a.odak, ['denge']);
    assert.deepEqual(a.topics, [{ topic: 'genel', score: 0.8 }]);
    assert.deepEqual(analyzeQuestion('İş ve özel hayatım arasında nasıl denge kurabilirim?').odak, ['denge']);
    assert.deepEqual(analyzeQuestion('Kendime nasıl daha çok zaman ayırabilirim?').odak, ['zaman']);
    assert.ok(!('odak' in analyzeQuestion('İlişkimde nelere dikkat etmeliyim?')));
  });

  it('denetçi D8: öneri soruları gelecek tahmini sayılmaz; gerçek süreç tahmini yine yorumlanmaz (K23-A)', () => {
    for (const q of ['Kendimi nasıl geliştirebilirim?', 'Bu dönemde nelere odaklanmalıyım?']) assert.equal(analyzeQuestion(q).status, 'tamam', q);
    const k = analyzeQuestion('Kontrol etme ihtiyacımı nasıl azaltırım?');
    assert.equal(k.status, 'tamam');
    assert.equal(k.topics[0]!.topic, 'kisisel-gelisim');
    assert.deepEqual(k.odak, ['kontrol']);
    for (const q of ['Kariyerim nasıl gelişecek?', 'İlişkim nasıl ilerleyecek?']) assert.equal(analyzeQuestion(q).reframe, 'kehanet', q);
  });
});
