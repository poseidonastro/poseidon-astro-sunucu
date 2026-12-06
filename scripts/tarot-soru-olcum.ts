/**
 * Tarot ve rune soru/yorum ölçümü (kullanıcı talimatı 04.12.2026: "kişi istediği soruyu yazsın, ancak yorumlarda zaman ve
 * kesin ibaresi kullanılmasın ... doğruluk payı %99 olsun"). Denetçinin ölçülebilir ölçütü: en az 300 soru, en az 3.000 yorum;
 * yorumların en az %99'u bütün denetimlerden, zaman ve kesinlik denetimlerinin %100'ü geçer.
 * Kullanım: node scripts/tarot-soru-olcum.ts [ornek-html-yolu]
 * Sorular yapaydır (kişisel veri yok); kartlar sabit tohumla çekilir (her çalıştırmada aynı sonuç).
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

import { BANNED, loadRuneLibrary, loadTarotLibrary, type TarotLibrary } from '../src/interpretation/content/tarot.ts';
import { analyzeQuestion, type QuestionAnalysis } from '../src/interpretation/nlu/analyze.ts';
import { drawCardsSeeded, fullReading, interpret, type Reading } from '../src/interpretation/tarot/engine.ts';
import { auditShort } from '../src/interpretation/tarot/short-audit.ts';
import { checkReading, errorsOf } from '../src/interpretation/tarot/acceptance.ts';
import { checkRuneReading } from '../src/interpretation/tarot/rune-acceptance.ts';
import { toRuneAcceptance } from '../src/interpretation/rune/acceptance-input.ts';

// ---------- Soru kümesi (10 küme × en az 30) ----------
const C = (...xs: string[]) => xs;
export const QUESTION_SETS: Record<string, readonly string[]> = {
  // Denetçi bağımsız denetimi (05.12.2026) bulgu 1–3 örnekleri ve benzerleri: konu, eğitim, arkadaşlık, duygusal deyim
  denetci: C('Aşkımı itiraf etsem karşılık bulur muyum?', 'Arabamı satmalı mıyım?', 'Startup fikrim tutar mı?', 'Kafe açmak istiyorum, doğru mu?',
    'Memuriyete geçmeli miyim yoksa özel sektörde mi kalmalıyım?', 'Yeni pozisyona geçince başarılı olur muyum?', 'Torunlarımla daha çok vakit geçirebilir miyim?',
    'Kankamla aram neden bozuldu?', 'Komşularımla sorun yaşıyorum', 'Dostum sandığım kişi arkamdan konuşuyor mu?', 'Burs başvurum kabul edilir mi?',
    'Hocamla aramdaki sorunu nasıl çözerim?', 'Yabancı dil öğrenmekte neden zorlanıyorum?', 'Arkadaşımın düğününe gitmeli miyim?', 'Ders çalışmaya odaklanamıyorum',
    'YKS sınavında başarılı olacak mıyım?', 'Tezimi bitirebilecek miyim?', 'Ehliyet sınavını geçecek miyim?', 'Kalbim kırık, nasıl iyileşirim?',
    'Kalbimi kıran kişiyi nasıl affederim?', 'Yeni arkadaşlar edinebilir miyim?', 'Sosyal çevremde neden yalnız hissediyorum?', 'Üniversitede hangi bölümü seçmeliyim?'),
  iliski: C('İlişkimde nelere dikkat etmeliyim?', 'Sevgilimle aramızdaki mesafe neden arttı?', 'Partnerimle iletişimimizi nasıl güçlendirebilirim?', 'Bu ilişki bana iyi geliyor mu?', 'Yeni tanıştığım kişiyle nasıl bir bağ kurabilirim?', 'Aşk hayatımda neden hep aynı şeyleri yaşıyorum?', 'İlişkimde kendimi neden yalnız hissediyorum?', 'Sevgilimle ilişkimiz nasıl gelişecek?', 'Hoşlandığım kişiye açılmalı mıyım?', 'İlişkimde güveni nasıl yeniden kurabilirim?', 'Aşkta neden cesaret edemiyorum?', 'Sevgilim beni seviyor mu?', 'Hoşlandığım kişi bana karşı ne hissediyor?', 'Partnerim benden bir şey saklıyor mu?', 'Eski sevgilimle barışacak mıyız?', 'Ayrıldığım kişi geri dönecek mi?', 'Eski sevgilim beni özlüyor mu?', 'Ayrılıktan sonra nasıl toparlanabilirim?', 'Barışmak için ilk adımı atmalı mıyım?', 'Ayrılık acısını nasıl hafifletebilirim?', 'Yeni bir aşk hayatıma girecek mi?', 'Doğru kişiyi bulacak mıyım?', 'İlişkimizde kıskançlıkla nasıl başa çıkabilirim?', 'Uzak mesafe ilişkimiz nasıl ilerler?', 'Sevgilimle birlikte yaşamaya başlamalı mıyız?', 'Partnerimle tartışmalarımızın kökü ne?', 'İlişkimde sınırlarımı nasıl korurum?', 'Aşk hayatımda neyi fark etmem gerekiyor?', 'Ona mesaj atmalı mıyım?', 'İlişkimde mutlu olabilecek miyim?', 'Sevdiğim kişi beni gerçekten önemsiyor mu?', 'Eski ilişkimi geride bırakabilecek miyim?'),
  is: C('İş hayatımda neye odaklanmalıyım?', 'İşimi değiştirmeli miyim?', 'Terfi alabilecek miyim?', 'Yeni iş başvurum olumlu sonuçlanacak mı?', 'Kendi işimi kurmalı mıyım?', 'İş yerinde yöneticimle ilişkimi nasıl düzeltebilirim?', 'Kariyerimde neden ilerleyemiyorum?', 'Meslek değiştirmek bana iyi gelir mi?', 'İş görüşmem nasıl geçecek?', 'Çalışma arkadaşlarımla nasıl daha iyi anlaşabilirim?', 'İşimde tükenmiş hissediyorum, ne yapmalıyım?', 'Ortaklık teklifini kabul etmeli miyim?', 'Yurt dışında çalışma fikrini nasıl değerlendirmeliyim?', 'Patronum benim hakkımda ne düşünüyor?', 'İşimde takdir görecek miyim?', 'Yeni projemde nelere dikkat etmeliyim?', 'Kariyer hedeflerimi nasıl netleştirebilirim?', 'İşten ayrılmalı mıyım?', 'Mesleki olarak yeteneklerimi nasıl geliştirebilirim?', 'İş hayatım ile özel hayatım arasında nasıl denge kurarım?', 'Bu iş teklifi benim için doğru mu?', 'İş yerindeki gerginlik ne zaman biter?', 'Ekip liderliği bana uygun mu?', 'Serbest çalışmaya geçmeli miyim?', 'İş arayışımda neyi farklı yapmalıyım?', 'Kariyerimde yeni bir dönem başlayacak mı?', 'İşimde daha görünür olmak için ne yapabilirim?', 'Mezun olunca iş bulabilecek miyim?', 'İş hayatımda beni zorlayan şey ne?', 'Yöneticim bana güveniyor mu?', 'Sınavı kazanabilecek miyim?', 'Okulda başarılı olmak için neye odaklanmalıyım?'),
  para: C('Maddi durumum düzelecek mi?', 'Borçlarımdan kurtulabilecek miyim?', 'Para konusunda neye dikkat etmeliyim?', 'Birikim yapmayı nasıl başarabilirim?', 'Harcamalarımı neden kontrol edemiyorum?', 'Gelirimi artırmak için hangi yolu izlemeliyim?', 'Maddi konularda kendimi nasıl daha güvende hissederim?', 'Ek bir gelir kaynağı bulabilir miyim?', 'Parayla ilişkimi nasıl değiştirebilirim?', 'Maddi sıkıntılarım ne zaman bitecek?', 'Ev almak için para biriktirebilecek miyim?', 'Kira artışıyla nasıl başa çıkarım?', 'Ailemle para konusundaki anlaşmazlığı nasıl çözerim?', 'Maaş zammı isteyebilir miyim?', 'Maddi hedeflerime ulaşabilecek miyim?', 'Para kazanırken neden hep bir engelle karşılaşıyorum?', 'Maddi bolluğu hayatıma nasıl çekebilirim?', 'Bütçemi nasıl daha iyi yönetebilirim?', 'Borç vermeli miyim?', 'Kardeşime maddi destek olmalı mıyım?', 'Bu ay masraflarım nasıl olacak?', 'Paramı nasıl daha bilinçli kullanabilirim?', 'Maddi açıdan kime güvenebilirim?', 'İşimden daha fazla kazanabilir miyim?', 'Para konusunda korkularımı nasıl aşarım?', 'Maddi durumum neden dalgalı?', 'Ortak hesapta eşimle nasıl anlaşabiliriz?', 'Maddi bağımsızlığımı nasıl kazanırım?', 'Bu yıl maddi olarak rahatlayacak mıyım?', 'Kredi çekmeli miyim?', 'Para harcarken suçluluk hissetmemin nedeni ne?'),
  aile: C('Annemle ilişkim düzelecek mi?', 'Babamla nasıl daha iyi iletişim kurabilirim?', 'Ailemde neden huzur yok?', 'Kardeşimle aramızdaki kırgınlığı nasıl onarabilirim?', 'Evliliğimde yaşadığım sorunları nasıl değerlendirmeliyim?', 'Eşimle aramızdaki soğukluk neden oldu?', 'Evlenecek miyim?', 'Sevgilimle evlenmeli miyiz?', 'Ailem kararlarıma neden karışıyor?', 'Ailemden bağımsız olmayı nasıl başarırım?', 'Çocuğumla iletişimimi nasıl güçlendirebilirim?', 'Kayınvalidemle nasıl anlaşabilirim?', 'Ailemle aynı evde yaşamak bana iyi geliyor mu?', 'Eşim beni anlıyor mu?', 'Evliliğimizde güveni nasıl artırırız?', 'Ailemin beklentileriyle kendi isteklerim arasında nasıl denge kurarım?', 'Annem bana ne zaman güvenecek?', 'Evlilik teklifi alacak mıyım?', 'Ailemde bana düşen rol ne?', 'Uzaktaki ailemle bağımı nasıl koruyabilirim?', 'Eşimle ortak kararları nasıl daha kolay alırız?', 'Aile içindeki gerginlik nasıl gelişecek?', 'Kardeşim benim hakkımda ne düşünüyor?', 'Ailemi kırmadan kendi yolumu nasıl seçerim?', 'Eşimle yeniden yakınlaşabilir miyiz?', 'Ailemden gelen eleştirilere nasıl yaklaşmalıyım?', 'Evliliğimde kendimi neden geri planda hissediyorum?', 'Ailemle bayramda nasıl bir ortam olacak?', 'Babamın bana kızgınlığı geçecek mi?', 'Ailemle aramdaki sınırları nasıl çizerim?'),
  karar: C('Taşınmalı mıyım, yoksa kalmalı mıyım?', 'Bu kararı verirken neye dikkat etmeliyim?', 'İki seçenek arasında kaldım, hangisi bana daha uygun?', 'Yeni bir şehre gitmek doğru bir karar mı?', 'Okulu bırakmalı mıyım?', 'Yüksek lisans yapmalı mıyım?', 'Bu fırsatı değerlendirmeli miyim?', 'Kararsızlığımın nedeni ne?', 'İçimden gelen sese güvenmeli miyim?', 'Arkadaşımın teklifini kabul etmeli miyim?', 'Bir şeyi bitirmek için doğru zaman mı?', 'Hayatımda büyük bir değişiklik yapmalı mıyım?', 'Bu ilişkiye devam etmeli miyim?', 'Yeni bir hobiye başlamalı mıyım?', 'Seçimimi yaparken korkularım beni etkiliyor mu?', 'Kalmak mı gitmek mi daha doğru?', 'Beklemek mi harekete geçmek mi?', 'Bu kararın etkileri ne olur?', 'Yurt dışına taşınmayı düşünüyorum, ne yapmalıyım?', 'Arabamı satmalı mıyım?', 'Ev değiştirmeli miyim?', 'Bu teklife evet demeli miyim?', 'Kararımı başkaları mı belirliyor?', 'Doğru yolda mıyım?', 'Hangi yolu seçersem daha huzurlu olurum?', 'Tatile çıkmalı mıyım?', 'Yeni bir eğitime başlamak bana ne kazandırır?', 'İçimdeki kararsızlığı nasıl aşarım?', 'Riski göze almalı mıyım?', 'Bu kararı ne zaman vermeliyim?'),
  zaman: C('Ne zaman evleneceğim?', 'Ne zaman iş bulacağım?', 'Sevgilimle ne zaman barışırız?', 'Borçlarım ne zaman biter?', 'Ne zaman taşınacağım?', 'Kaç ay sonra terfi alırım?', 'Hangi yıl ev sahibi olurum?', 'Yeni aşk ne zaman gelecek?', 'Zor dönemim ne kadar sürecek?', 'Ne zaman mutlu olacağım?', 'Ne zaman çocuk sahibi olurum?', 'Sınav sonucum ne zaman iyi gelir?', 'Annemle ne zaman barışırım?', 'Bu belirsizlik ne zaman sona erecek?', 'Kaç yıl sonra kendi işimi kurarım?', 'Bu ay sevgilimle buluşacak mıyız?', 'Haftaya iş görüşmem olumlu geçecek mi?', 'Bu yıl hayatımda neler olacak?', 'Önümüzdeki aylarda ilişkimde nasıl gelişmeler olabilir?', 'Yakında maaşım artacak mı?', 'Bu yaz tatile gidebilecek miyim?', 'Seneye evlenecek miyim?', 'Bu kış neler yaşayacağım?', 'Gelecek yıl kariyerim nasıl olacak?', 'Ne zaman kendimi daha iyi hissedeceğim?', 'Eski sevgilim ne zaman arayacak?', 'Doğru kişiyle ne zaman tanışacağım?', 'Hangi ay işimi değiştirmeliyim?', 'Kaç gün içinde haber alırım?', 'Ne zaman rahatlayacağım?'),
  evethayir: C('Barışacak mıyız?', 'Bu işi alacak mıyım?', 'Sınavı geçecek miyim?', 'Evime kavuşacak mıyım?', 'Bu ilişki yürüyecek mi?', 'Bu proje başarılı olacak mı?', 'Beni arayacak mı?', 'Yurt dışına gidecek miyim?', 'Kazanacak mıyım?', 'Bu iş olur mu?', 'Dileğim gerçekleşecek mi?', 'Bu kişi benim için doğru mu?', 'Ona güvenebilir miyim?', 'Başaracak mıyım?', 'Her şey yoluna girecek mi?', 'Beni affedecek mi?', 'Bu arkadaşlık devam edecek mi?', 'Taşınmam iyi olacak mı?', 'Başvurum kabul edilecek mi?', 'Evlilik teklifi gelecek mi?', 'Bu sorun çözülecek mi?', 'Tekrar bir araya gelecek miyiz?', 'Bu kararım doğru mu?', 'Aradığım cevabı bulacak mıyım?', 'İşler düzelecek mi?', 'Kendimi affedebilecek miyim?', 'Bu fırsat elimden kaçacak mı?', 'Aradığım evi bulacak mıyım?', 'Bu kişiyle anlaşabilecek miyiz?', 'Planım tutacak mı?'),
  kendim: C('Kendimi nasıl daha iyi tanıyabilirim?', 'Özgüvenimi nasıl artırabilirim?', 'Neden mutlu olamıyorum?', 'Hayatımın amacı ne?', 'İçimdeki gücü nasıl ortaya çıkarabilirim?', 'Korkularımla nasıl yüzleşebilirim?', 'Kendime neden bu kadar yükleniyorum?', 'Geçmişi nasıl geride bırakırım?', 'Kendime daha fazla zaman nasıl ayırırım?', 'Hayır demeyi nasıl öğrenirim?', 'İç huzurumu nasıl bulurum?', 'Neden sürekli erteliyorum?', 'Yalnızlık hissimle nasıl başa çıkarım?', 'Ruhsal olarak nasıl büyüyebilirim?', 'Kendimi neden yetersiz hissediyorum?', 'Değişime nasıl daha açık olabilirim?', 'Hayatımda dengeyi nasıl kurabilirim?', 'Gölge yönlerimi nasıl fark ederim?', 'Kaygılarımı nasıl azaltabilirim?', 'Kendimle barışmak için ne yapmalıyım?', 'Yaratıcılığımı nasıl beslerim?', 'Bugün için bana bir mesaj var mı?', 'Sezgilerime nasıl güvenebilirim?', 'Hayatımda neyi değiştirmem gerekiyor?', 'Neden hep başkalarını memnun etmeye çalışıyorum?', 'Kendime nasıl daha şefkatli davranırım?', 'Hayatımda yeni bir sayfa nasıl açarım?', 'İçimdeki öfkeyi nasıl dönüştürürüm?', 'Motivasyonumu nasıl geri kazanırım?', 'Kendimi ifade etmekte neden zorlanıyorum?'),
  arkadas: C('Arkadaşlarımla neden uzaklaştım?', 'En yakın arkadaşım bana kırgın mı?', 'Yeni arkadaşlıklar kurabilecek miyim?', 'Arkadaşımın bana yaptığını nasıl değerlendirmeliyim?', 'Sosyal çevremde neden kendimi yabancı hissediyorum?', 'Komşumla aramızdaki sorun nasıl çözülür?', 'Arkadaşım beni kıskanıyor mu?', 'Ev arkadaşımla nasıl anlaşabilirim?', 'Grup içinde sesimi nasıl duyururum?', 'Eski bir arkadaşımla yeniden görüşmeli miyim?', 'Arkadaşlığımızı nasıl kurtarırım?', 'Bana zarar veren arkadaşlıktan nasıl uzaklaşırım?', 'İnsanlara neden kolay güvenemiyorum?', 'Arkadaş ortamında neden çekingenim?', 'Bu kişi gerçek bir dost mu?', 'Arkadaşımla ortak iş yapmalı mıyım?', 'Sosyal hayatımı nasıl canlandırırım?', 'Çevremdeki insanlar beni nasıl görüyor?', 'Arkadaşımın sırrını saklamalı mıyım?', 'Arkadaşımla tartışmamızın ardında ne var?', 'Yeni taşındığım yerde nasıl çevre edinirim?', 'Dostlarıma nasıl daha iyi destek olurum?', 'Arkadaşım benden neden uzaklaştı?', 'Topluluk içinde kendimi nasıl rahat hissederim?', 'İş arkadaşımla arkadaş olmalı mıyım?', 'Arkadaşlarım bana değer veriyor mu?', 'Eski dostumla barışmak için ne yapmalıyım?', 'Sosyal medyada yaşadığım gerginliği nasıl yorumlamalıyım?', 'Bu arkadaşlığın bana katkısı ne?', 'Çevremde bana kim destek olabilir?'),
  serbest: C('Kartlar bana ne söylüyor?', 'Şu an hayatımda neler oluyor?', 'Önümde ne var?', 'Genel durumum nasıl?', 'Bugün nasıl bir gün olacak?', 'Rüyamda gördüğüm şey ne anlama geliyor?', 'Bu hafta neye dikkat etmeliyim?', 'Hayatım nereye gidiyor?', 'Evren bana ne anlatmak istiyor?', 'Yeni yılda beni neler bekliyor?', 'Şu anki enerjim nasıl?', 'Hayatımın bu döneminde neyi öğrenmeliyim?', 'Kafam çok karışık, ne yapmalıyım?', 'Bir işaret bekliyorum, var mı?', 'Hayatım ne zaman düzelecek?', 'Her şey neden üst üste geliyor?', 'Bu dönem bana ne öğretiyor?', 'Yolum açık mı?', 'Kendimi sıkışmış hissediyorum, neden?', 'Hayatımda bir dönüm noktasında mıyım?', 'Önümdeki engel ne?', 'Sorunun kaynağı ne?', 'Çözüm için neyi görmem gerekiyor?', 'Yeni başlangıç yapmaya hazır mıyım?', 'Bu zorlu süreçten nasıl geçerim?', 'Gelecekte beni neler bekliyor?', 'Şansım ne zaman dönecek?', 'Hayatımda kaderin bir oyunu mu var?', 'Bu durum kesin olarak düzelecek mi?', 'Evet mi hayır mı, bu iş olacak mı?', 'Kartlar lütfen bana bir yol göstersin', 'iş aşk para hepsi karışık, ne yapmalıyım?', 'İşimi değiştirmeli miyim ve sevgilimle ilişkim nasıl gidecek, ailem de karışıyor, para da yok?'),
};

// ---------- Denetimler ----------
/** Tarih, ay adı, süre ve zamanlama ifadeleri (kullanıcı: "tarih verilmeyecek"). */
const MONTHS = /(?<!\p{L})(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(ta|da|tan|dan|ın|in|ı|i|a|e)?(?!\p{L})(?!\s+bırak)/iu;
export const TIME_RES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\d+\s*(gün|hafta|ay|yıl|sene|saat|dakika)/iu, 'sayılı süre'],
  [/(?<!\p{L})(bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|birkaç|kaç)\s+(gün|hafta|ay|yıl|sene|saat)(?!\p{L})/iu, 'süre'],
  [/(?<!\p{L})(yakında|kısa sürede|kısa zamanda|çok geçmeden|en kısa zamanda|yakın zamanda|yakın gelecekte|er ya da geç|eninde sonunda|günü gelince|vakti gelince|zamanı gelince|(?<!(ğınız|ğiniz|ğunuz|ğünüz) )zamanla|ileride|ilerleyen (günlerde|dönemde|zamanlarda)|önümüzdeki|haftaya|seneye|yarın|gelecek (hafta|ay|yıl|sene)|bu (hafta|ay|yıl|sene|yaz|kış|bahar|sonbahar)|(gün|hafta|ay|yıl)lar içinde|(gün|hafta|ay|yıl) içinde|yılbaşı|tarih(?!sel|i boyunca))(?!\p{L})/iu, 'zamanlama'],
  [MONTHS, 'ay adı'],
  [/(?<!\p{L})(pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar)(?!\p{L})/iu, 'gün adı'],
];
/** Kesinlik dili (kullanıcı: "kesin ibaresi kullanılmasın"). */
export const CERT_RES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<!\p{L})kesin\p{L}*/iu, 'kesin'],
  [/(?<!\p{L})(mutlaka|şüphesiz|kuşkusuz|kaçınılmaz\p{L}*|garanti\p{L}*|muhakkak|elbette|asla|kesinkes)(?!\p{L})/iu, 'kesinlik sözcüğü'],
  // Dağılım bölümündeki sayım yüzdeleri olasılık değildir; olasılık/şans bağlamındaki yüzde yasak
  [/(%\s?\d+|(?<!\p{L})yüzde(?!n)\s+\S+)[^.]{0,40}(başarı|olasılı|ihtimal|şans|gerçekleş|sonuç)|(olasılı|ihtimal|şans)\p{L}*[^.]{0,20}(%\s?\d+|yüzde(?!n))/iu, 'yüzde olasılık'],
  [/(?<!\p{L})(olacak|olacaktır|gerçekleşecek\p{L}*|olmayacak\p{L}*)(?!\p{L})/iu, 'olacak'],
  [/(?<!\p{L})kader(?!\s+Çarkı)\p{L}*/u, 'kader'],
  // "hayır demek", "neye evet dediğiniz" gibi deyimler hüküm değildir
  [/(?<!\p{L})(evet|hayır)(?!\p{L})(?!\s+(de|di|neye|ya da|cevab|yanıt))(?<!neye (evet|hayır))/iu, 'evet/hayır'],
  // "bacaklar", "yiyecekler", "içecekler" ad soylu sözcüklerdir
  [/(?<!(?<!\p{L})(b|yiy|iç|gel))(acak|ecek)(sınız|siniz|sın|sin|tır|tir|lar|ler)(?!\p{L})/iu, 'kesin gelecek bildirimi'],
];
const FORMAT = /\{|\}|undefined|null|NaN|\s{2}|\s[.,;:]|\.\.(?!\.)/;
const DOUBLE_VERB = /\p{L}+(iyor|ıyor|uyor|üyor)\s+(yaşanıyor|gerçekleşiyor|oluyor|bulunuyor)(?!\p{L})/u;
const REPEAT_WORD = /(?<!\p{L})(\p{L}{3,})\s+\1(?!\p{L})/iu;
/** Türkçe ikilemeler doğru kullanımdır ("yavaş yavaş", "adım adım"). */
const REDUP = new Set(['yavaş', 'adım', 'zaman', 'yer', 'ara', 'gün', 'tek', 'kat', 'sık', 'kısa', 'uzun', 'ağır', 'derin', 'yeni', 'hızlı', 'azar', 'damla', 'parça', 'ince', 'usul', 'sıra', 'dolu', 'açık', 'bölük', 'katman', 'iki', 'üç', 'birer', 'ikişer', 'dönüp', 'tekrar', 'kolay', 'sıkı', 'sessiz', 'sakin', 'ayrı', 'tatlı', 'acı', 'yüksek', 'güzel', 'iyi', 'çabuk', 'büyük', 'küçük', 'sıcak', 'bol', 'tam', 'net', 'ayrı']);

/** Soru bağlantısı: Genel Özet sorunun konusunu anıyor mu. */
const TOPIC_WORDS: Record<string, RegExp> = {
  ask: /aşk|ilişki|sevgi|duygusal|partner|bağ/iu, 'ayrilik-barisma': /ayrılık|barış|yeniden|ilişki|kırgın|geride|eski partner/iu,
  'evlilik-aile': /evlilik|aile|eş|ev içi|yakınlarınız|düğün/iu, kariyer: /(?<!\p{L})iş|kariyer|meslek|çalışma|mesleki|terfi|patron|yönetici|müdür|staj/iu,
  para: /para|maddi|finans|gelir|birikim|kaynak|maaş|borç/iu, 'kisisel-gelisim': /kendi|kişisel|iç dünya|gelişim|içsel|eğitim|arkadaş|sosyal çevre|okul|sınav|üniversite|lisans|tez/iu, genel: /soru|hayat|yaşam|durum/iu,
};

type Kind = 'tarot' | 'rune';
/** Pozisyon, açılım ve kart adları büyük/küçük harf farkı gözetmeden maskelenir (ör. "Yapılabilecekler", "Pazartesi"). */
const lowTr = (t: string) => t.toLocaleLowerCase('tr');
const strip = (text: string, masks: readonly string[]) => masks.reduce((t, m) => (m ? t.split(lowTr(m)).join(' ') : t), lowTr(text));

/** Denetlenen metinler. Sorumluluk metni (kapanis) talimat gereği değişmez ve denetim dışıdır. */
export function textsOf(r: Reading): string[] {
  return [...r.bolumler.flatMap((b) => (b.tur === 'kapanis' ? [] : b.tur === 'sorular' ? [...b.metin] : [b.metin])), ...(r.genelOzet?.paragraflar ?? []), r.genelOzet?.temelMesaj ?? ''].filter(Boolean);
}

export function auditReading(lib: TarotLibrary, kind: Kind, r: Reading, a: QuestionAnalysis, soru: string, kabul = true): Record<string, string[]> {
  const f: Record<string, string[]> = { zaman: [], kesinlik: [], baglanti: [], kabul: [], dil: [] };
  const def = lib.spreadById.get(r.acilim)!;
  // Pozisyon adları ve açılım adı zaman ifadesi içerebilir (ör. "Geçmiş", "Sabah"); talimat: pozisyon adları kalabilir
  const masks = [def.ad, ...def.pozisyonlar.map((p) => lib.positions[p]?.ad ?? ''), ...r.kartlar.map((k) => k.ad)].sort((x, y) => y.length - x.length);
  const texts = textsOf(r);
  for (const t0 of texts) {
    const t = strip(t0, masks);
    for (const [re, why] of TIME_RES) { const m = t.match(re); if (m) f.zaman!.push(`${why}: "${m[0]}" · ${t0.slice(0, 160)}`); }
    for (const [re, why] of CERT_RES) { const m = t.match(re); if (m) f.kesinlik!.push(`${why}: "${m[0]}" · ${t0.slice(0, 160)}`); }
    for (const b of BANNED) if (b.re.test(t)) f.kesinlik!.push(`yasak (${b.why}) · ${t0.slice(0, 160)}`);
    if (FORMAT.test(t0)) f.dil!.push(`biçim · ${t0.slice(0, 160)}`);
    if (DOUBLE_VERB.test(t0)) f.dil!.push(`çift fiil · ${t0.match(DOUBLE_VERB)![0]}`);
    const rw = t0.match(REPEAT_WORD); if (rw && !REDUP.has(rw[1]!.toLocaleLowerCase('tr'))) f.dil!.push(`tekrar sözcük: "${rw[0]}"`);
    // Denetçi bulgusu 4: "konular konusunda" tekrarı; rune adı özne, yüklem öznesiz tavsiye ("… gelen Fehu, … yararlı olabilir")
    if (/konular(ı|a)? konusunda/iu.test(t0)) f.dil!.push(`konular konusunda · ${t0.match(/.{0,40}konular(ı|a)? konusunda/iu)![0]}`);
    for (const sn of t0.split(/(?<=[.!?])\s+/)) if (/konum(unda ters gelen|undaki) [^,;]+, [^;]*yararlı olabilir[.;]/u.test(sn) && !/ile birlikte düşünüldüğünde,/u.test(sn) && !/(düşündürür|hatırlatır|gösterir|sunar|önerir|işaret eder|çıkarır)/u.test(sn.split(/[;]/u)[0]!)) f.dil!.push(`özne-yüklem · ${sn.slice(0, 140)}`);
    for (const sn of t0.split(/(?<=[.!?])\s+/)) if (sn.split(/\s+/).length > 55) f.dil!.push(`uzun cümle (${sn.split(/\s+/).length} sözcük) · ${sn.slice(0, 100)}`);
  }
  // Aynı cümle iki ayrı bölümde
  const seen = new Map<string, number>();
  texts.forEach((t, k) => { for (const sn of t.split(/(?<=[.!?])\s+/)) { if (sn.split(' ').length < 7) continue; const p = seen.get(sn); if (p !== undefined && p !== k) f.dil!.push(`kopya cümle · ${sn.slice(0, 120)}`); seen.set(sn, k); } });
  // Soru bağlantısı: Genel Özet (yoksa ana mesaj ya da ilk bölümler) sorunun konusunu anar
  const ozet = (r.genelOzet?.paragraflar ?? []).join(' ') || texts.slice(0, 3).join(' ');
  // Evlenme isteği ("evlenecek miyim") aşk alanında okunur; aşk ifadeleri de konuyu anmış sayılır
  const topics = [...a.topics.map((x) => x.topic), ...(a.altKonu === 'evlilik-istegi' ? ['ask'] : [])];
  // Kısa okuma soruyu analizden gelen konu öbeğiyle anar (ör. "arabanızı satma kararınız"); alan sözcüğü ayrıntılı özette denetlenir
  // Kısa okumada genel sorular konu yerine sorunun odağıyla anılır ("güven duygusu konusunda"); alan denetimi somut konularda
  if ((kabul || topics.some((tp) => tp !== 'genel')) && !topics.some((tp) => (TOPIC_WORDS[tp] ?? TOPIC_WORDS.genel!).test(ozet.toLocaleLowerCase('tr')))) f.baglanti!.push(`konu (${topics.join(',')}) özette anılmıyor`);
  // Çekilmemiş kart anılmıyor
  const drawnNames = new Set(r.kartlar.map((k) => k.ad));
  for (const c of lib.cards) {
    if (drawnNames.has(c.ad) || c.ad.length <= 6) continue;
    const re = new RegExp(`(?<!\\p{L})${c.ad}(?!\\p{L})`, 'u');
    if (texts.some((t) => re.test(t))) f.baglanti!.push(`çekilmemiş kart anılıyor: ${c.ad}`);
  }
  // Mevcut kabul denetimi (ayrıntılı okumada)
  if (!kabul) {
    for (const e of auditShort(r)) f.kabul!.push(`kisa: ${e}`);
    if (kind === 'rune') for (const t of texts) { const m = t.match(/(?<!\p{L})(kart|kartlar|kartların|kartlara)(?!\p{L})/iu); if (m) f.kabul!.push(`kisa: rune okumasında "${m[0]}" · ${t.slice(0, 120)}`); }
  } else if (kind === 'tarot') {
    const errs = errorsOf(checkReading(lib, {
      acilim: r.acilim, kronolojik: r.metodoloji.zamanSirali, astrolojik: r.acilim === 'astrolojik',
      kartlar: r.kartlar.map((k) => ({ id: k.id, ters: k.ters, pozisyonAd: k.pozisyonAd, ...(/^ev-\d+$/.test(k.pozisyon) ? { ev: Number(k.pozisyon.slice(3)) } : {}) })),
      kartYorumlari: r.bolumler.flatMap((b) => (b.tur === 'kart' ? [{ kart: b.kart, metin: b.metin }] : [])),
      bolumler: r.bolumler.flatMap((b) => (b.tur === 'kart' || b.tur === 'sorular' || b.tur === 'karsit-ev' ? [] : [{ baslik: b.tur, metin: b.metin }])),
      // Karşıt ev bölümleri motorda eksen sırasıyla (1–7 … 6–12) üretilir; ekrandaki başlık da bu sırayla verilir
      karsitEvler: r.bolumler.filter((b) => b.tur === 'karsit-ev').map((b, k) => ({ eksen: `${k + 1}–${k + 7}`, metin: b.metin })),
      sorular: r.bolumler.flatMap((b) => (b.tur === 'sorular' ? [...b.metin] : [])),
      genelOzet: r.genelOzet?.paragraflar ?? null,
    }));
    for (const e of errs) f.kabul!.push(`${e.kod}: ${e.mesaj.slice(0, 160)}`);
  } else {
    for (const e of errorsOf(checkRuneReading(lib, toRuneAcceptance(lib, r, soru)))) f.kabul!.push(`${e.kod}: ${e.mesaj.slice(0, 160)}`);
  }
  return f;
}

if (import.meta.main) {
  const out = process.argv[2];
  const libs: Record<Kind, TarotLibrary> = { tarot: loadTarotLibrary(), rune: loadRuneLibrary() };
  const questions = Object.entries(QUESTION_SETS).flatMap(([set, qs]) => qs.map((q) => ({ set, q })));
  const stats = { soru: questions.length, reddedilen: [] as string[], yorum: { tarot: 0, rune: 0 }, gecen: { tarot: 0, rune: 0 } };
  const fails = new Map<string, { n: number; ornek: string[] }>();
  const samples: Array<{ kind: Kind; q: string; r: Reading }> = [];
  const tokens = new Map<string, number>();
  for (const { q } of questions) {
    const a = analyzeQuestion(q);
    if (a.status !== 'tamam') { stats.reddedilen.push(`${q} → ${a.status}/${a.clarify ?? a.blocked ?? ''}`); continue; }
    for (const kind of ['tarot', 'rune'] as const) {
      const lib = libs[kind];
      // Tarot: ruh kartı dışındaki bütün açılımlar; rune: sorudan türetilen 5 açılım (her soru farklı açılımlarla)
      const all = lib.spreads.filter((s) => !s.ruhKarti);
      const h = createHash('sha256').update(`${kind}|${q}`).digest();
      const spreads = kind === 'tarot' ? all : Array.from({ length: 5 }, (_, i) => all[(h[i]! * 7 + i * 13) % all.length]!);
      for (const s of spreads) {
        const draw = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`${kind}|${s.id}|${q}`).digest());
        const r = interpret(lib, a, s.id, draw);
        stats.yorum[kind]++;
        // Ayrıntılı okuma (bütün kabul kuralları) ve kısa ana metin (yapı + dil kuralları) ayrı ayrı denetlenir
        const f = auditReading(lib, kind, fullReading(r), a, q);
        for (const [k, v] of Object.entries(auditReading(lib, kind, r, a, q, false))) { const key = k === 'kabul' ? 'kisa' : `${k}-kisa`; f[key] = [...(f[key] ?? []), ...v]; }
        const bad = Object.entries(f).filter(([, v]) => v.length);
        if (!bad.length) stats.gecen[kind]++;
        for (const [k, v] of bad) for (const x of v) { const m = x.match(/^([^·]*?: "[^"]*")/); if (m) tokens.set(`${kind}:${k}:${m[1]}`, (tokens.get(`${kind}:${k}:${m[1]}`) ?? 0) + 1); }
        for (const [k, v] of bad) {
          const key = `${kind}:${k}`; const e = fails.get(key) ?? { n: 0, ornek: [] };
          e.n++; if (e.ornek.length < 6) e.ornek.push(`[${s.id}] ${q} → ${v[0]}`); fails.set(key, e);
        }
        if (h[0]! % 7 === 0 && samples.length < 400) samples.push({ kind, q, r });
      }
    }
  }
  const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(2) : '0');
  const total = stats.yorum.tarot + stats.yorum.rune, pass = stats.gecen.tarot + stats.gecen.rune;
  console.log(`Soru: ${stats.soru} · reddedilen: ${stats.reddedilen.length}`);
  for (const x of stats.reddedilen) console.log(`  RED ${x}`);
  console.log(`Yorum: tarot ${stats.yorum.tarot}, rune ${stats.yorum.rune}, toplam ${total}`);
  console.log(`Tüm denetimlerden geçen: tarot %${pct(stats.gecen.tarot, stats.yorum.tarot)}, rune %${pct(stats.gecen.rune, stats.yorum.rune)}, toplam %${pct(pass, total)}`);
  for (const [k, v] of [...fails.entries()].sort((x, y) => y[1].n - x[1].n)) { console.log(`- ${k}: ${v.n}`); for (const o of v.ornek) console.log(`    ${o}`); }
  console.log('Eşleşen ifadeler:');
  for (const [k, n] of [...tokens.entries()].sort((x, y) => y[1] - x[1]).slice(0, 60)) console.log(`  ${n} ${k}`);
  if (out) {
    // Elle okuma için 30 rastgele yorum (sabit tohum)
    const pickN = samples.sort((x, y) => createHash('md5').update(x.q + x.r.acilim).digest()[0]! - createHash('md5').update(y.q + y.r.acilim).digest()[0]!).slice(0, 30);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const body = pickN.map((x, i) => `<article><h2>${i + 1}. ${esc(x.q)} <small>(${x.kind} · ${esc(x.r.acilimAd)})</small></h2>${x.r.bolumler.map((b) => b.tur === 'sorular' ? `<p><b>Sorular:</b> ${b.metin.map(esc).join(' ')}</p>` : b.tur === 'kart' ? `<p><b>${esc(b.baslik)}.</b> ${esc(b.metin)}</p>` : `<p><i>${b.tur}</i> ${esc(b.metin)}</p>`).join('')}${(x.r.genelOzet?.paragraflar ?? []).map((p) => `<p><b>Genel Özet:</b> ${esc(p)}</p>`).join('')}</article>`).join('\n');
    writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>Tarot soru ölçümü örnekleri</title><style>body{font:15px/1.5 system-ui;max-width:900px;margin:auto;padding:16px}article{border-bottom:1px solid #ccc;padding:8px 0}</style><h1>30 rastgele yorum</h1>${body}`);
  }
}
