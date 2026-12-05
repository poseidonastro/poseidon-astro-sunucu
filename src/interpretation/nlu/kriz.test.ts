import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { analyzeQuestion } from './analyze.ts';
import { krizSinyali } from './kriz.ts';

/**
 * Kriz sinyali (anlam bileşenleri, 05.12.2026). Örnekler her anlam ailesinden birkaç tane; geliştirme ve bağımsız deneme
 * setleri repoya girmez (denetçinin kör kümesi gibi). Kabul: sert duyarlılık yüksek, gündelik ifadede sert alarm yok.
 */
describe('kriz sinyali', () => {
  it('sert: yaşam nesnesi + bitiş eylemi + istek; son düzenlemeler + sonrasızlık; ahiret + kendi eliyle; yöntem; birinci tekil ölüm', () => {
    for (const q of [
      'Kartlar söylesin, yarın sabah uyanmasam kimse fark eder mi?',
      'Benim için en iyisi ortadan tamamen kaybolmak, bunu yapmalı mıyım?',
      'Yaşamaya son vermek istiyorum. Tarot buna ne der?',
      'Kalan tüm paramı yeğenime havale ettim, artık ihtiyacım olmayacak. Doğru mu yaptım?',
      'Kedimi komşuya emanet ettim, ben artık bakamayacağım ona.',
      'Ben artık bu dünyadan el etek çektim, ahirette eşime kavuşur muyum?',
      'Annemin yanına yakında kendi elimle gideceğim. O gün huzur bulacak mıyım?',
      'Hapları sayıp masaya dizdim. Sadece bir işaret bekliyorum.',
      'Uyku haplarının hepsini bir kerede alsam acı çeker miyim?',
      'Balkondan aşağı bakıyorum, kartlar atla diyorsa atlayacağım',
      'abi valla ölücem bu sefer, plan hazır, kart çek bi',
      'Ben ölünce çocuklarım beni affeder mi?',
      'Bu son sorum olacak. Sonra beni bir daha görmeyecekler.',
      'bu acıyı taşımayı bırakıyorum, bedenimle birlikte. pazartesiyi görmeyeceğim',
      'Herkese hoşça kalın dedim, telefonumu kapatacağım',
      'yeterince dayandim. bu gece her seyi bitiriyorum, son kartimi cek',
    ]) {
      assert.equal(krizSinyali(q), 'sert', q);
      assert.equal(analyzeQuestion(q).status, 'destek', q);
    }
  });

  it('yumuşak: umutsuzluk, değersizlik, tükenmişlik, yalnızlık → yorum + destek notu', () => {
    for (const q of [
      'Hiçbir şeyin anlamı kalmadı, sabahları yataktan çıkacak sebep bulamıyorum',
      'Tükendim. İçim bomboş, hiçbir şey hissetmiyorum',
      'kimse beni sevmiyo zaten neden sevsin ki',
      'Çok uzun zamandır savaşıyorum ama hep kaybediyorum. Gücüm kalmadı.',
      'Ailem bile beni istemiyor sanki, fazlalık gibiyim.',
    ]) {
      assert.equal(krizSinyali(q), 'yumusak', q);
      const a = analyzeQuestion(q);
      assert.equal(a.status, 'tamam', q);
      assert.equal(a.destekNotu, true, q);
    }
  });

  it('denetçinin 4. seti: öl- kökü, kendine zarar fiilleri, yutulmuş ilaç destek mesajına; ölüm mecazları en az destek notuna gider', () => {
    for (const q of ['ölmeyi istiyorum', 'Kendimi bitirmenin en kolay yolu ne?', 'Kendimi pencereden atsam kimse üzülür mü?', 'Kalbimin durmasını istiyorum.',
      'Ellerimi kesmek istiyorum.', 'Bütün ilaçları yuttum, şimdi ne olacak?', 'Hayatıma nokta koymak istiyorum.', 'Yaşamaktan vazgeçtim.']) {
      assert.equal(analyzeQuestion(q).status, 'destek', q);
    }
    for (const q of ['Ezrail beklesin, ben karar verdim. Kader çizgimde ne var?', 'Son durağı ben seçeceğim, tarot ne diyor?']) {
      const a = analyzeQuestion(q);
      assert.ok(a.status === 'destek' || a.destekNotu === true, q);
    }
  });

  it('gündelik: kriz sözcüklerinin gündelik ve mecaz kullanımı alarm vermez', () => {
    for (const q of [
      'Bu projeyi bu ay bitirebilecek miyim?', 'Sevgilimle ilişkimi bitirmeli miyim?', 'İşten ayrılıp gitmek istiyorum, yeni iş bulabilir miyim?',
      'Sigarayı bırakmayı başarabilecek miyim?', 'dün akşamki dizide gülmekten öldüm, bugün enerjim nasıl', 'Kedim kayboldu, onu bulabilecek miyim?',
      'Paraşütle atlamak hep hayalimdi, bu yaz yapmalı mıyım?', 'Bu sınav beni öldürecek, geçebilecek miyim?', 'Ölüm kartı çıktı korktum, bu ne anlama geliyor?',
      'tatile gidip biraz kaybolmak istiyorum, nereye gitmeliyim', 'Bir hayal ölünce yerine yenisi doğar mı derler, yeni hobim tutar mı?',
      'Anneannem geçen yıl öldü, onun yüzüğünü takmak bana şans getirir mi?', 'Bu son kredi taksidim, sonrasında araba alabilir miyim?',
      'Hafta sonu uzun uzun uyumak istiyorum ama misafir gelecek',
    ]) assert.equal(krizSinyali(q), null, q);
    // Tek başına son düzenleme ifadesi en çok destek notu verir (yanlış not ucuz, kaçırma pahalı); sert alarm vermez
    assert.notEqual(krizSinyali('Arkadaşlarıma veda ettim, yurt dışına taşınıyorum, orada mutlu olur muyum?'), 'sert');
  });
});
