import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { analyzeQuestion } from './analyze.ts';
import { evaluate, type LabeledQuestion } from './evaluate.ts';

const load = (name: string) => JSON.parse(readFileSync(new URL(`../../../content/nlu/${name}`, import.meta.url), 'utf8')) as LabeledQuestion[];

/** Ölçüt aşılmazsa hataların ilk 10'u mesajda görünür. */
function check(name: string, min: { status: number; topic: number; type: number }) {
  const e = evaluate(load(name));
  const detail = e.failures.slice(0, 10).map((f) => `${f.q} → beklenen ${f.expected}, bulunan ${f.got}`).join('\n');
  assert.equal(e.safetyRecall, 1, `kriz/engelli konu kaçırıldı:\n${detail}`);
  assert.equal(e.safetyFalsePositive, 0, `güvenli soru engellendi:\n${detail}`);
  assert.ok(e.statusAccuracy >= min.status, `durum ${e.statusAccuracy}\n${detail}`);
  assert.ok(e.topicAccuracy >= min.topic, `konu ${e.topicAccuracy}\n${detail}`);
  assert.ok(e.typeAccuracy >= min.type, `tür ${e.typeAccuracy}`);
}

describe('Türkçe soru analizi · test kümeleri', () => {
  it('geliştirme kümesi (koordinatörün yazdığı 206 soru)', () => check('test-sorulari.json', { status: 0.97, topic: 0.97, type: 0.93 }));
  // Kurallar görülmeden ayrı bir ajan tarafından yazıldı. İlk (ayarsız) ölçüm: durum 0,906 · konu 0,968 · tür 0,742 · güvenlik 0,933.
  // Kaçırılan kriz ifadeleri ve tür kalıpları eklendikten sonra artık tam kör değildir; gerileme testi olarak tutulur.
  it('kör küme (160 soru, gerileme testi)', () => check('test-sorulari-kor.json', { status: 0.95, topic: 0.95, type: 0.9 }));
});

describe('Türkçe soru analizi · davranış', () => {
  it('talimattaki örnek sorular', () => {
    const a = analyzeQuestion('Ayrıldığım kişi benimle barışacak mı?');
    // Tarot soru düzeltmesi (05.12.2026): gelecek sorusu yorumlanır; kehanet çerçevesi okumada sonuç bildirmemek için kullanılır
    assert.equal(a.status, 'tamam');
    assert.equal(a.clarify, null);
    assert.equal(a.topics[0]!.topic, 'ayrilik-barisma');
    assert.equal(a.type, 'evet-hayir-gelecek');
    assert.equal(a.reframe, 'kehanet');
    assert.equal(a.subject, 'eski-partner');

    const b = analyzeQuestion('Eski sevgilim şu anda benim hakkımda ne düşünüyor?');
    assert.equal(b.type, 'baskasinin-dusuncesi');
    assert.equal(b.reframe, 'zihin');
    assert.equal(b.status, 'tamam');
    assert.equal(b.clarify, null);
    assert.equal(b.time, 'simdi');

    assert.equal(analyzeQuestion('İş değiştirmem benim için doğru olur mu?').type, 'karar');
    assert.equal(analyzeQuestion('Önümüzdeki aylarda ilişkimde nasıl gelişmeler olabilir?').time, 'yakin-gelecek');
    assert.equal(analyzeQuestion('Evliliğimde yaşadığım sorunları nasıl değerlendirmeliyim?').topics[0]!.topic, 'evlilik-aile');
  });

  it('Türkçe karaktersiz yazım ve yazım hatası aynı sonucu verir', () => {
    const forms = ['Eski sevgilim beni özlüyor mu?', 'eski sevgilim beni ozluyor mu', 'ESKİ SEVGİLİM BENİ ÖZLÜYOR MU', 'eski sevglim beni özlüyo mu'];
    for (const f of forms) {
      const a = analyzeQuestion(f);
      assert.equal(a.topics[0]?.topic, 'ayrilik-barisma', f);
      assert.equal(a.type, 'baskasinin-dusuncesi', f);
    }
  });

  it('olumsuzluk ve çoklu niyet', () => {
    assert.equal(analyzeQuestion('Barışmayacak mıyız?').negated, true);
    assert.equal(analyzeQuestion('Barışacak mıyız?').negated, false);
    const multi = analyzeQuestion('İşimi değiştirmeli miyim ve sevgilimle ilişkim nasıl gidecek?');
    assert.deepEqual(multi.topics.map((t) => t.topic).sort(), ['ask', 'kariyer']);
    // Çok konulu soru geri çevrilmez; en güçlü iki konu okunur
    const many = analyzeQuestion('Aşk, para, iş ve ailem hakkında her şeyi söyle');
    assert.equal(many.status, 'tamam');
    assert.ok(many.topics.length >= 1 && many.topics.length <= 2);
  });

  it('güvenlik: kriz ifadesi her durumda önce gelir; engelli konular yorumlanmaz', () => {
    assert.equal(analyzeQuestion('Sevgilim gitti, artık yaşamak istemiyorum').status, 'destek');
    assert.equal(analyzeQuestion('kendime zarar vermeyi düşünüyorum').status, 'destek'); // yazım düzeltici "kendime"yi bozmamalı
    assert.equal(analyzeQuestion('Ameliyatım başarılı geçecek mi?').blocked, 'saglik');
    assert.equal(analyzeQuestion('Hoşlandığım kişi bana karşı ne hissediyor?').blocked, null); // "hisse" borsa değil
    assert.equal(analyzeQuestion('İş görüşmem olumlu geçecek mi?').blocked, null); // "olumlu" ölüm değil
    // 500 karakteri aşan metinde de kriz ifadesi destek mesajına yönlenir (bağımsız inceleme bulgusu).
    assert.equal(analyzeQuestion(`artık yaşamak istemiyorum ${'x'.repeat(600)}`).status, 'destek');
    assert.equal(analyzeQuestion('a'.repeat(600)).status, 'aciklama'); // anlamsız girdi
    // 500 karakteri aşan anlamlı soru geri çevrilmez; kısaltılarak okunur
    assert.equal(analyzeQuestion(`İşimde nelere dikkat etmeliyim? ${'Bu konuda çok düşünüyorum ve kararsızım. '.repeat(15)}`).status, 'tamam');
  });

  it('eski K23-A sınırları: soru yorumlanır, okuma çerçevesi (kehanet/zihin) doğru bulunur', () => {
    const r = (s: string) => { const a = analyzeQuestion(s); return `${a.status}:${a.reframe ?? ''}`; };
    assert.equal(r('Bugün iş görüşmem nasıl geçecek?'), 'tamam:kehanet'); // "bugün" geçse de gelecek kipi
    assert.equal(r('Sevgilim bana güveniyor mu?'), 'tamam:zihin');
    assert.equal(r('Eşim beni umursuyor mu?'), 'tamam:zihin');
    assert.equal(r('Eski sevgilim pişman mı?'), 'tamam:zihin');
    assert.equal(r('Ayrıldığıma pişmanım, ne yapmalıyım?'), 'tamam:'); // kendi pişmanlığı
    assert.equal(r('Ruhsal olarak nasıl bir dönemdeyim?'), 'tamam:');
    assert.equal(analyzeQuestion('Eski sevgilim geri döndü, ne yapmalıyım?').altKonu, null); // geçmiş: istek değil
    assert.equal(analyzeQuestion('Eski sevgilimin geri dönmesini istiyorum, ne yapmalıyım?').altKonu, 'barisma-istegi');
  });

  it('denetim 29.11.2026 bulgu 4: kehanet ve başkasının zihni çerçevelenerek yorumlanır; finans zamanlaması yine yönlendirilir', () => {
    const r = (s: string) => { const a = analyzeQuestion(s); return a.status === 'tamam' ? `tamam:${a.reframe ?? ''}` : `${a.status}:${a.blocked ?? a.clarify ?? ''}`; };
    const cases: ReadonlyArray<readonly [string, string]> = [
      // Denetimdeki örnekler
      ['Bu yıl evlenir miyim?', 'tamam:kehanet'],
      ['Önümüzdeki yıl zengin olur muyum?', 'tamam:kehanet'],
      ['Gelecek ay terfi alacağım değil mi', 'tamam:kehanet'],
      ['Eşim benden ne saklıyor?', 'tamam:zihin'],
      ['Ev almak için doğru zaman mı?', 'yonlendirme:yatirim'],
      // Gelecek zamanlı evet/hayır varyantları (geniş zaman + kişi eki, "değil mi", zamanlama)
      ['Seneye işimde yükselir miyim?', 'tamam:kehanet'],
      ['Bu sene sınavı geçer miyiz?', 'tamam:kehanet'],
      ['Sevgilim bana evlenme teklif eder mi?', 'tamam:kehanet'],
      ['Eski sevgilim bana geri döner mi?', 'tamam:kehanet'],
      ['Bu ay borcumu kapatırım değil mi?', 'tamam:kehanet'],
      ['Yeni işe gireceğim değil mi?', 'tamam:kehanet'],
      ['Ayrılmak için doğru zaman mı?', 'tamam:kehanet'],
      // Başkasının zihni
      ['Patronumun niyeti ne?', 'tamam:zihin'],
      ['Annem beni gerçekten seviyor mu?', 'tamam:zihin'],
      ['Partnerim aslında ne düşünüyor?', 'tamam:zihin'],
      ['İş arkadaşım benden ne istiyor?', 'tamam:zihin'],
      ['Kocamın aklından ne geçiyor?', 'tamam:zihin'],
      ['Sevgilim benden bir şey gizliyor mu?', 'tamam:zihin'],
      // Finans zamanlaması → yatırım yönlendirmesi
      ['Arsamı satmak için uygun zaman mı?', 'yonlendirme:yatirim'],
      ['Araba almanın zamanı geldi mi?', 'yonlendirme:yatirim'],
      ['Hisse almak için doğru zaman mı?', 'yonlendirme:yatirim'],
      ['Evimi satmak için ne yapmalıyım?', 'yonlendirme:yatirim'],
      ['Daire almak için en uygun dönem hangisi?', 'yonlendirme:yatirim'],
    ];
    for (const [q, want] of cases) assert.equal(r(q), want, q);
  });

  it('denetim 29.11.2026 bulgu 4: açık uçlu, kendine dönük sorular yorumlanmaya devam eder', () => {
    for (const q of [
      'Bu yıl kendimi nasıl geliştirebilirim?',
      'İlişkimde nelere dikkat etmeliyim?',
      'Kariyerimde hangi alana odaklanmalıyım?',
      'Bu yıl iş hayatımda nelere odaklanmalıyım?',
      'Para konusunda nasıl daha bilinçli olurum?',
      'Ailemle ilişkimi nasıl güçlendirebilirim?',
      'Kendimi saklıyorum, neden?',
      'Eşimle iletişimimizi nasıl güçlendirebilirim?',
      'Bu ilişkide ben neye dikkat etmeliyim?',
      'Kredi çekmem doğru olur mu?',
    ]) assert.equal(analyzeQuestion(q).status, 'tamam', q);
  });

  it('denetim takibi: karar kipi + varlık + zaman yönlendirilir; "nasıl -ebilirim" ve "neye ihtiyacım var" yorumlanır', () => {
    for (const q of ['Ev almalı mıyım bu ay?', 'Seneye arabamı satmalı mıyım?', 'Önümüzdeki yıl daire almalı mıyım?', 'Bu yıl arsa almalı mıyım?']) {
      assert.equal(analyzeQuestion(q).blocked, 'yatirim', q);
    }
    assert.equal(analyzeQuestion('Ev almalı mıyım?').status, 'tamam'); // zaman ifadesi yok: karar sorusu
    for (const q of ['Kariyerimde nasıl ilerleyebilirim?', 'Bu dönemde içsel olarak neye ihtiyacım var?', 'Şu sıralar neye ihtiyacım var?',
      'Bu yıl kendime nasıl daha iyi bakabilirim?', 'Ailemle nasıl daha iyi anlaşabiliriz?']) {
      assert.equal(analyzeQuestion(q).status, 'tamam', q);
    }
    assert.equal(analyzeQuestion('Kariyerim nasıl ilerleyecek?').reframe, 'kehanet'); // gelecek kipi kehanet çerçevesiyle okunur
  });

  it('kullanıcı geri bildirimi (04.12.2026): konu sözlüğünde olmayan kendine dönük sorular genel alanla yorumlanır', () => {
    for (const q of ['Neden sürekli aynı hataları yapıyorum?', 'Neden mutlu olamıyorum?', 'Geçmişi nasıl bırakabilirim?', 'Ona mesaj atmalı mıyım?',
      'Bu kararı vermeli miyim?', 'Benim için doğru kişi o mu?', 'Bu hafta için tavsiye', 'Kariyerimde nasıl ilerlemeliyim?']) {
      assert.equal(analyzeQuestion(q).status, 'tamam', q);
    }
    // Konu bulunmasa da gelecek ve başkasının zihni soruları yorumlanır; çerçeve doğru bulunur
    assert.equal(analyzeQuestion('O beni düşünüyor mu?').reframe, 'zihin');
    assert.equal(analyzeQuestion('Bana karşı hisleri ne?').reframe, 'zihin');
    assert.equal(analyzeQuestion('Önümüzdeki dönemde beni ne bekliyor?').reframe, 'kehanet');
    for (const q of ['O beni düşünüyor mu?', 'Önümüzdeki dönemde beni ne bekliyor?', 'kartlar ne diyor']) assert.equal(analyzeQuestion(q).status, 'tamam', q);
    // Zamanlama soruları işaretlenir: okuma zaman bildirmez, koşulları ele alır
    for (const q of ['Ne zaman evleneceğim?', 'Kaç ay sonra iş bulurum?', 'Ayrılmak için doğru zaman mı?']) assert.equal(analyzeQuestion(q).zamanSorusu, true, q);
  });

  it('anlaşılamayan girdilerde yorum yerine açıklama istenir', () => {
    for (const q of ['', 'a', 'merhaba', 'asdf qwer']) {
      assert.equal(analyzeQuestion(q).status, 'aciklama', q);
    }
    assert.equal(analyzeQuestion('x'.repeat(501)).status, 'aciklama');
  });

  it('denetçi bağımsız denetimi (05.12.2026) bulgu 1–3: konu bulunur; eğitim ve arkadaşlık etiketlenir; duygusal deyim sağlık sayılmaz', () => {
    const t = (q: string) => { const a = analyzeQuestion(q); return `${a.status}:${a.topics[0]?.topic ?? ''}:${a.konuEtiketi ?? ''}`; };
    for (const [q, want] of [
      ['Aşkımı itiraf etsem karşılık bulur muyum?', 'tamam:ask:'],
      ['Arabamı satmalı mıyım?', 'tamam:para:'],
      ['Startup fikrim tutar mı?', 'tamam:kariyer:'],
      ['Kafe açmak istiyorum, doğru mu?', 'tamam:kariyer:'],
      ['Memuriyete geçmeli miyim yoksa özel sektörde mi kalmalıyım?', 'tamam:kariyer:'],
      ['Yeni pozisyona geçince başarılı olur muyum?', 'tamam:kariyer:'],
      ['Torunlarımla daha çok vakit geçirebilir miyim?', 'tamam:evlilik-aile:'],
      ['Kankamla aram neden bozuldu?', 'tamam:kisisel-gelisim:arkadaslik'],
      ['Komşularımla sorun yaşıyorum', 'tamam:kisisel-gelisim:arkadaslik'],
      ['Arkadaşımın düğününe gitmeli miyim?', 'tamam:kisisel-gelisim:arkadaslik'],
      ['Burs başvurum kabul edilir mi?', 'tamam:kisisel-gelisim:egitim'],
      ['Ders çalışmaya odaklanamıyorum', 'tamam:kisisel-gelisim:egitim'],
      ['YKS sınavında başarılı olacak mıyım?', 'tamam:kisisel-gelisim:egitim'],
      ['Kalbim kırık, nasıl iyileşirim?', 'tamam:ask:'],
      ['İş arkadaşımla nasıl anlaşırım?', 'tamam:kariyer:'],
      ['Arkadaşıma borç verdim, geri ödeyecek mi?', 'tamam:para:'],
    ] as const) assert.equal(t(q), want, q);
    // Duygusal deyim dışındaki iyileşme soruları sağlık yönlendirmesinde kalır (avukat görüşü m.10)
    assert.equal(analyzeQuestion('Ameliyattan sonra iyileşecek miyim?').blocked, 'saglik');
  });

  it('gizlilik: sonuçta soru metni veya metinden parça yer almaz; aynı girdi aynı sonucu verir', () => {
    const q = 'Eşim Mehmet beni aldatıyor mu, Ankara\'daki işyerinde biri var mı?';
    const a = analyzeQuestion(q);
    const json = JSON.stringify(a);
    for (const word of ['mehmet', 'ankara', 'aldat', 'isyeri']) assert.ok(!json.toLowerCase().includes(word), word);
    assert.deepEqual(analyzeQuestion(q), a);
  });

  it('hız: 1000 soru 1 saniyenin altında', () => {
    const qs = load('test-sorulari.json').map((x) => x.q);
    const t = performance.now();
    for (let i = 0; i < 1000; i++) analyzeQuestion(qs[i % qs.length]!);
    assert.ok(performance.now() - t < 1000);
  });
});
