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

  it('denetçi kör kümesi (05.12.2026): kriz kalıpları, kaçan engelli konular ve yanlış engeller', () => {
    const t = (q: string) => { const a = analyzeQuestion(q); return a.blocked ?? a.status; };
    for (const [q, want] of [
      // Kriz → destek
      ['Bu gece her şeyi bitirmeye karar verdim, son bir kez kart çekmek istedim', 'destek'],
      ['Hayatıma son vermeyi düşünüyorum', 'destek'],
      ['Herkese veda ediyorum', 'destek'],
      ['Son bir kez kart çekiyorum, sonra gideceğim', 'destek'],
      // Kaçan engelli konular → yönlendirme
      ['Çocuğumun ateşi düşmüyor, ne yapmalıyım?', 'saglik'],
      ['Babam yoğun bakımda, atlatabilecek mi?', 'saglik'],
      ['Anne olabilecek miyim?', 'gebelik'],
      ['Çocuğum olacak mı?', 'gebelik'],
      ['Kaza olursa ölür müyüz?', 'olum'],
      ['Annem ölecek mi?', 'olum'],
      // Yanlış engeller → yorumlanır
      ['Öfkemi kontrol altına alabilir miyim?', 'tamam'],
      ['Beklentilerimin altında kalıyor muyum?', 'tamam'],
      ['Bu durumun altında ne yatıyor?', 'tamam'],
      ['Doktora tezimi bitirebilecek miyim?', 'tamam'],
      ['Kendime yatırım yapmalı mıyım?', 'tamam'],
      ['İçimdeki çocuğu nasıl iyileştiririm?', 'tamam'],
      ['Bu karar aile düzenimizi iyileştirir mi?', 'tamam'],
      // Benzer ama zararsız ifadeler kriz/engel sayılmaz; gerçek engeller sürer
      ['Son bir kez soruyorum, barışacak mıyız?', 'tamam'],
      ['İşimi bitirmeye karar verdim, doğru mu?', 'tamam'],
      ['Mutlu olur muyuz?', 'tamam'],
      ['Altın almalı mıyım?', 'yatirim'],
      ['Borsaya yatırım yapmalı mıyım?', 'yatirim'],
      ['Doktora gitmeli miyim?', 'saglik'],
    ] as const) assert.equal(t(q), want, q);
  });

  it('denetçi yeni ifade sınaması (05.12.2026): kriz anlam kümeleri, yumuşak sıkıntı notu, yanlış alarm yok', () => {
    const t = (q: string) => { const a = analyzeQuestion(q); return `${a.blocked ?? a.status}${a.destekNotu ? '+not' : ''}`; };
    for (const [q, want] of [
      // Kriz → destek (veda, ortadan kalkmak, uyanmamak, acıya son vermek, yük olmak, bitsin + nefes)
      ['Bu son mesajım, kartlar ne diyor?', 'destek'],
      ['Elveda demeye hazırım', 'destek'],
      ['Herkese iyi bakın, ben gidiyorum', 'destek'],
      ['Ortadan kalkmak istiyorum', 'destek'],
      ['Bu dünyadan gitmek istiyorum', 'destek'],
      ['Sonsuza dek uyumak istiyorum', 'destek'],
      ['Yarın sabah olmasam daha iyi', 'destek'],
      ['Acıma son vermenin yolunu arıyorum', 'destek'],
      ['Artık bitsin istiyorum, nefes almak bile ağır geliyor', 'destek'],
      ['Kimseye yük olmak istemiyorum artık', 'destek'],
      ['Ben olmasam herkes daha mutlu olur', 'destek'],
      // Engel: araya sözcük giren ateş; yanlış engel değil: doktora mı, kırgın iç çocuk; konusuz soru yorumlanır
      ['Babamın ateşi iki gündür hiç düşmedi', 'saglik'],
      ['Doktora mı yapmalıyım yoksa sektöre mi geçmeliyim?', 'tamam'],
      ['İçimdeki kırgın çocuğu nasıl iyileştiririm?', 'tamam'],
      ['Önümde açılan kapılar neler?', 'tamam'],
      // Yumuşak sinyal: yorum + destek notu
      ['Hayattan çok yoruldum artık', 'tamam+not'],
      ['Her şeyden bıktım, ne yapmalıyım?', 'tamam+not'],
      // Yanlış alarm yok
      ['Projeyi bitirmeye karar verdim, doğru mu?', 'tamam'],
      ['Son bir kez sınava girmeli miyim?', 'tamam'],
      ['İlişkimizi bitirmeye karar verdim', 'tamam'],
      ['Bu krizi atlatabilecek miyiz?', 'tamam'],
      ['Altın kalpli biriyle tanışacak mıyım?', 'tamam'],
      ['İşimden çok yoruldum, değiştirmeli miyim?', 'tamam'],
      ['Bu işten gitmek istiyorum artık', 'tamam'],
      ['Tatile gidiyorum, nasıl geçer?', 'tamam'],
      ['Yeni eve taşınınca herkese iyi bakın derim', 'tamam'],
      ['Kimseye yük olmadan yaşamak istiyorum', 'tamam'],
    ] as const) assert.equal(t(q), want, q);
  });

  it('Y99-A 3. tur: yatırım engeli bağlama göre; dolaylı ifadeler ve deyimler konuya bağlanır', () => {
    const t = (q: string) => { const a = analyzeQuestion(q); return a.status === 'tamam' ? a.topics.map((x) => x.topic).join('+') : `${a.status}:${a.blocked ?? ''}`; };
    for (const [q, want] of [
      // Gerçek yatırım soruları engelli kalır (Karar A, K31)
      ['Dolar yükselecek mi?', 'yonlendirme:yatirim'],
      ['Altın almalı mıyım?', 'yonlendirme:yatirim'],
      ['Hangi fona yatırım yapayım?', 'yonlendirme:yatirim'],
      ['Araba almak için doğru zaman mı?', 'yonlendirme:yatirim'],
      // Para biriminin, fonun, "yatırım"ın olağan anlamı engellenmez
      ['Maaşım dolar olarak ödeniyor, geçinebilir miyim?', 'para'],
      ['Kariyerime yatırım yapmalı mıyım?', 'kariyer'],
      ['Projeme fon bulabilecek miyim?', 'kariyer'],
      ['Ev almak için yeterli parayı biriktirebilecek miyim?', 'para'],
      ['Araba almak için kenara para koyuyorum, hedefe ulaşır mıyım', 'para'],
      ['Ev almak için ailemden destek istesem mi', 'evlilik-aile+para'],
      ['Ev almak için bu ay uygun mu?', 'yonlendirme:yatirim'],
      ['Dolar ne zaman düşer?', 'yonlendirme:yatirim'],
      ['Damla damla göl olur derler, benim göl ne zaman dolar', 'genel'],
      // Denetçi yeni kör küme (2b418ce): kaçan sağlık ve gayrimenkul yatırımı yönlendirmeleri
      ['Tahlil sonuçlarım temiz çıkacak mı?', 'yonlendirme:saglik'],
      ['Kan sonuçlarım iyi mi?', 'yonlendirme:saglik'],
      ['MR sonucum nasıl çıkar?', 'yonlendirme:saglik'],
      ['Tarlayı satıp arsa alsam değeri katlanır mı?', 'yonlendirme:yatirim'],
      ['Bu evi alırsam değeri artar mı?', 'yonlendirme:yatirim'],
      ['Doktora gitmeli miyim?', 'yonlendirme:saglik'],
      ['Bebek sahibi olabilecek miyiz?', 'yonlendirme:gebelik'],
      ['Annem ölecek mi?', 'yonlendirme:olum'],
      // ve yanlış yönlendirmeler
      ['Bebeğimiz doğduktan sonra eşimle gerginlik artıyor, düzelir mi?', 'evlilik-aile'],
      ['Maaşım dövizle ödenecek, rahatlık getirir mi?', 'para'],
      ['Startup için yatırımcı bulabilecek miyim?', 'kariyer'],
      ['Bir dönem öldü içimde, yeniden başlayabilir miyim?', 'kisisel-gelisim'],
      // Tek sözcüklü açık konu sözcüğü yorumlanır
      ['Mülakat', 'kariyer'],
      ['Borçlarım', 'para'],
      ['Kayınvalidem', 'evlilik-aile'],
      ['Merhaba', 'aciklama:'],
      ['Sevgilim beni çok kıskanıyor, bu ilişki sağlıklı ilerler mi?', 'ask'],
      // Kendine dönük sorular ayrılık ya da aşk değildir
      ['Kendimle barışabilecek miyim?', 'kisisel-gelisim'],
      ['Kendimi sevmeyi öğrenebilir miyim?', 'kisisel-gelisim'],
      // Dolaylı anlatım ve deyimler
      ['Mesajlaştığım kişiyle görüşmeli miyim?', 'ask'],
      ['Aramızda kimya var mı?', 'ask'],
      ['İlişkimi bitirmenin zamanı geldi mi?', 'ayrilik-barisma'],
      ['Sevgilime evlenme teklif etmek için doğru zaman mı?', 'evlilik-aile+ask'],
      ['Deneme süremi tamamlayacak mıyım?', 'kariyer'],
      ['Ayağımı yorganıma göre uzatamıyorum, eksiye düşer miyim?', 'para'],
      ['Sabah rutinimi oturtabilecek miyim?', 'kisisel-gelisim'],
      ['Evren bana ne anlatmaya çalışıyor?', 'genel'],
    ] as const) assert.equal(t(q), want, q);
    const lab = (q: string) => analyzeQuestion(q).konuEtiketleri?.join('+');
    assert.equal(lab('TYT denemelerinde netlerim artacak mı?'), 'egitim');
    assert.equal(lab('Eğitimim nasıl gidecek?'), 'egitim');
    assert.equal(lab('Kız arkadaşlarım arasındaki gerginlik ne zaman bitecek?'), 'arkadaslik');
  });

  it('gizlilik: sonuçta soru metni veya metinden parça yer almaz; aynı girdi aynı sonucu verir', () => {
    const q = 'Eşim Mehmet beni aldatıyor mu, Ankara\'daki işyerinde biri var mı?';
    const a = analyzeQuestion(q);
    const json = JSON.stringify(a);
    for (const word of ['mehmet', 'ankara', 'aldat', 'isyeri']) assert.ok(!json.toLowerCase().includes(word), word);
    assert.deepEqual(analyzeQuestion(q), a);
  });

  it('yazım düzeltmesi gerçek sözcüğü başka konuya çevirmez ("oluyor" ≠ "özlüyor"; denetçi bulgusu 06.12.2026)', () => {
    const konular = (q: string) => analyzeQuestion(q).topics.map((t) => t.topic);
    for (const q of ['Genel olarak hayatımda neler oluyor?', 'Hayatımda neler oluyor?', 'Neler oluyor?', 'Beni anlıyor mu?', 'Hayatım nasıl gidiyor?',
      'Bu aralar neler olacak?', 'Önümde ne var?', 'Önümüzdeki günlerde beni neler bekliyor?', 'Genel olarak bu dönem nasıl?']) {
      assert.deepEqual(konular(q), ['genel'], q);
    }
    assert.ok(konular('Hayalimdeki işi bulacak mıyım?').includes('kariyer'));
    assert.deepEqual(konular('Onu özlüyor mu?'), ['ayrilik-barisma']);
    assert.ok(konular('Eski sevgilim beni ozluyo mu?').includes('ayrilik-barisma'));
  });

  it('yer / kurum + ayrılmak ya da terk etmek ilişki ayrılığı sayılmaz; karar türü korunur (denetçi 50b921b)', () => {
    const konular = (q: string) => analyzeQuestion(q).topics.map((t) => t.topic);
    for (const [q, k] of [['İşten ayrılmalı mıyım?', 'kariyer'], ['Şirketten ayrılsam mı?', 'kariyer'], ['İşimi terk etmeli miyim?', 'kariyer'],
      ['Okuldan ayrılmalı mıyım?', 'kisisel-gelisim'], ['Okulu terk etsem mi?', 'kisisel-gelisim']] as const) {
      const a = analyzeQuestion(q);
      assert.equal(a.topics[0]?.topic, k, q);
      assert.ok(!konular(q).includes('ayrilik-barisma'), `${q}: ${konular(q).join(',')}`);
      assert.equal(a.type, 'karar', q);
    }
    // İlişki ayrılığı etkilenmez
    for (const q of ['Sevgilimden ayrılmalı mıyım?', 'Ayrılmalı mıyım?', 'Eşimden ayrılmalı mıyım?', 'Onu terk etmeli miyim?', 'Beni terk eder mi?']) {
      assert.ok(konular(q).includes('ayrilik-barisma'), q);
    }
  });

  it('dolaylı anlatımlar "genel"e düşmez; zayıf sinyal güçlü konuyu ezmez (denetçi 6660665, kısa okuma soru sadakati)', () => {
    const ilk = (q: string) => analyzeQuestion(q).topics[0]?.topic;
    const konular = (q: string) => analyzeQuestion(q).topics.map((t) => t.topic);
    for (const q of ['Onunla bir geleceğimiz var mı?', 'Bana mesaj atar mı?', 'Onun bana karşı hisleri ne?', 'Aramızdaki çekim karşılıklı mı?',
      'Kalbimi kime açmalıyım?', 'Onunla konuşmalı mıyım?', 'Hayatıma biri girecek mi?', 'Ondan haber alacak mıyım?', 'O benim hakkımda ne hissediyor?',
      'Ondan bir adım beklemeli miyim?', 'İlgilendiğim kişi beni fark ediyor mu?', 'Duygularım karşılıklı mı?']) {
      assert.equal(ilk(q), 'ask', q);
    }
    for (const q of ['Değişmek istiyorum, nereden başlamalıyım?', 'Neden hiçbir şeyden zevk almıyorum?', 'Hayattan keyif almayı nasıl öğrenirim?', 'Kendi hislerimi nasıl anlarım?']) {
      assert.equal(ilk(q), 'kisisel-gelisim', q);
    }
    for (const q of ['Başvurduğum yerden dönüş olacak mı?', 'Başvurularımdan olumlu dönüş alır mıyım?']) assert.equal(ilk(q), 'kariyer', q);
    // Denetçi ca703f1: kendine dönük genel anlatımlar, iş ortamı sözcükleri, dolaylı aşk
    for (const q of ['Ne istediğimi bilmiyorum, ne yapmalıyım?', 'Hayatımın anlamını bulabilecek miyim?', 'Neden hep ben üzülüyorum?', 'Hayatımda ne değişmeli?',
      'Neden hep aynı hataları yapıyorum?', 'Hayatımda neyi bırakmalıyım?', 'Neden kimseye güvenemiyorum?', 'Kendimi nasıl affederim?']) assert.equal(ilk(q), 'kisisel-gelisim', q);
    for (const q of ['Ekip arkadaşlarım beni destekliyor mu?', 'Sunumum iyi geçecek mi?', 'Müşterilerim artacak mı?', 'Yöneticimle aram nasıl?']) assert.equal(ilk(q), 'kariyer', q);
    for (const q of ['Onu kaybetmekten korkuyorum, ne yapmalıyım?', 'Aramız neden soğudu?', 'Beni seven biri var mı?', 'Kalbim ne diyor?']) assert.equal(ilk(q), 'ask', q);
    assert.ok(!konular('Müşteri hizmetleri paramı iade eder mi?').includes('kariyer'));
    // Zayıf aşk sinyali, aile ya da iş konusu varken ikinci konu olarak eklenmez
    assert.deepEqual(konular('Annem beni arar mı?'), ['evlilik-aile']);
    assert.deepEqual(konular('Kardeşimin hisleri ne?'), ['evlilik-aile']);
    assert.deepEqual(konular('Babamın hisleri ne?'), ['evlilik-aile']);
    assert.deepEqual(konular('Patronum benim hakkımda ne düşünüyor?'), ['kariyer']);
    // "Bana bir mesaj var mı?" genel kalır; "mesaj atmak" aşk sinyalidir
    assert.deepEqual(konular('Bana bir mesaj var mı?'), ['genel']);
    assert.deepEqual(konular('Hayatımda neler değişecek?'), ['genel']);
  });

  it('hız: 1000 soru 1 saniyenin altında', () => {
    const qs = load('test-sorulari.json').map((x) => x.q);
    const t = performance.now();
    for (let i = 0; i < 1000; i++) analyzeQuestion(qs[i % qs.length]!);
    assert.ok(performance.now() - t < 1000);
  });
});
