/**
 * Rune açılım içeriğini üretir (K36): node scripts/rune-acilimlar.cjs → content/rune/acilimlar.json
 * Kaynak: kullanıcının 22.11.2026 Rune talimatı (12 menü). Gelecek ve başkasının duygusu adları K23-A/K31-A gereği
 * yumuşatıldı (K36-2 önerisi). Pozisyon girişleri ortak kalıptan ({poz}); geçmiş/şimdi/olası gelişme metinleri runelerde.
 */
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

const P = {
  // Günlük
  'gunun-temasi': ['Günün teması', 'Bugün öne çıkan sembolik tema.'],
  'gunun-enerjisi': ['Günün enerjisi', 'Bugünün genel havası ve ritmi.'],
  'destekleyen-tema': ['Destekleyen tema', 'Bugün size destek olabilecek tema.'],
  'dikkat-edilecek': ['Dikkat edilecek konu', 'Üzerinde durmaya değer konu.'],
  'yapici-tutum': ['Yapıcı tutum', 'Bu konuyu ele alırken benimseyebileceğiniz tutum.'],
  sabah: ['Sabah', 'Güne başlarken akılda tutulabilecek tema.'],
  aksam: ['Akşam', 'Günü değerlendirirken düşünülebilecek tema.'],
  'gun-1': ['Pazartesi', 'Haftanın ilk gününün teması.'], 'gun-2': ['Salı', 'Salı gününün teması.'], 'gun-3': ['Çarşamba', 'Çarşamba gününün teması.'],
  'gun-4': ['Perşembe', 'Perşembe gününün teması.'], 'gun-5': ['Cuma', 'Cuma gününün teması.'], 'gun-6': ['Cumartesi', 'Cumartesi gününün teması.'], 'gun-7': ['Pazar', 'Haftanın son gününün teması.'],
  // Aşk ve ilişkiler
  'ask-mevcut': ['Aşk hayatınızın bugünü', 'Duygusal hayatınızın şu anki görünümü.'],
  'ask-ihtiyac': ['Duygusal ihtiyaç', 'İlişkide sizin için önemli olan ihtiyaç.'],
  'iliski-temel': ['İlişkinin temeli', 'İlişkiyi taşıyan temel dinamik.'],
  siz: ['Sizin yaklaşımınız', 'Bu konudaki tutumunuz ve katkınız.'],
  iletisim: ['Karşılıklı iletişim', 'İletişimi etkileyen unsurlar.'],
  'engel-firsat': ['Engeller ve fırsatlar', 'Olası zorluklar ve değerlendirilebilecek fırsatlar.'],
  'yapici-yaklasim': ['Yapıcı yaklaşım', 'Sizin için yapıcı olabilecek yaklaşım.'],
  'ayriligin-dinamigi': ['Ayrılığın temel dinamiği', 'Ayrılığa yol açan temel tema.'],
  'duygusal-yuk': ['Duygusal yük', 'Ayrılığın ardından taşınan duygular.'],
  ogrenilen: ['Öğrenilenler', 'Deneyimden çıkarılabilecek ders.'],
  'iyilesme-kaynagi': ['İyileşme kaynağı', 'Toparlanmanıza destek olabilecek kaynak.'],
  hazirlik: ['Hazırlık', 'Yeni bir başlangıca hazırlanırken öne çıkan tema.'],
  beklenti: ['Beklentiler', 'Taşıdığınız beklentiler ve bunların etkisi.'],
  'sizin-ifadeniz': ['Sizin ifadeniz', 'Duygularınızı nasıl ifade ettiğiniz.'],
  'gozlenen-tutum': ['Gözlemlediğiniz tutum', 'İlişkide sizin gözlemlediğiniz tutum; karşı tarafın gerçek duygusu değildir.'],
  'ortak-zemin': ['Ortak zemin', 'Bağı besleyen ortak noktalar.'],
  'iliski-dinamigi': ['İlişkinin dinamiği', 'İlişkide sizin gözlemlediğiniz genel akış.'],
  gorunen: ['Görünen tema', 'Yüzeyde görünen konu.'],
  'gozden-kacan': ['Gözden kaçan', 'Fark edilmeden işleyen dinamik.'],
  // Kariyer
  'is-mevcut': ['İş hayatınızın bugünü', 'İş hayatınızın şu anki görünümü.'],
  'guclu-yan': ['Güçlü yanınız', 'Dayanabileceğiniz beceri ya da özellik.'],
  oneri: ['Öneri', 'Benimseyebileceğiniz tutum.'],
  engel: ['Engel', 'Sizi zorlayan etki.'],
  'mevcut-is': ['Mevcut iş durumu', 'Şu anki işinizin teması.'],
  'degisim-kaynagi': ['Değişim isteğinin kaynağı', 'Değişim isteğini besleyen tema.'],
  'yeni-firsat': ['Yeni seçeneğin sundukları', 'Yeni seçeneğin taşıdığı fırsatlar.'],
  belirsizlik: ['Belirsizlikler ve riskler', 'Netleşmesi gereken konular.'],
  'karar-yaklasimi': ['Karar yaklaşımı', 'Karar verirken değerlendirilebilecek yaklaşım.'],
  'mevcut-konum': ['Mevcut konumunuz', 'İş yerindeki şu anki konumunuz.'],
  gelistirilecek: ['Geliştirilecek alan', 'Üzerinde çalışılabilecek beceri ya da tutum.'],
  cevre: ['Çevre', 'Yakın çevrenin ve koşulların etkisi.'],
  fikir: ['Fikir', 'Girişimin çıkış noktası.'],
  kaynaklar: ['Kaynaklar', 'Elinizdeki imkânlar.'],
  firsat: ['Fırsat', 'Değerlendirilebilecek fırsat.'],
  'ortaklik-dinamigi': ['Ortaklığın dinamiği', 'Ortaklıktaki iş birliği ve görev paylaşımı.'],
  zorluk: ['Zorlayan nokta', 'Üzerinde çalışılabilecek konu.'],
  // Para
  'para-mevcut': ['Maddi durumunuzun bugünü', 'Maddi konulardaki şu anki tema; finansal tavsiye değildir.'],
  aliskanlik: ['Alışkanlıklar', 'Para ile ilgili alışkanlıklarınız.'],
  'bolluk-kaynagi': ['Bolluk kaynağı', 'Bolluk duygusunu besleyen tema.'],
  'gorunen-sorun': ['Görünür sorun', 'Yüzeyde görünen sorun.'],
  'altta-yatan': ['Altta yatan dinamik', 'Sorunun altında yatan tema.'],
  'guclu-kaynak': ['Güçlü kaynaklarınız', 'Dayanabileceğiniz iç ve dış kaynaklar.'],
  alternatif: ['Alternatif yaklaşımlar', 'Denenebilecek farklı yaklaşımlar.'],
  'sonraki-adim': ['Yapıcı sonraki adım', 'Atılabilecek somut ve yapıcı adım.'],
  hedef: ['Hedef', 'Ulaşmak istediğiniz tema.'],
  'mevcut-durum': ['Mevcut durum', 'Konunun bugünkü görünümü.'],
  korku: ['Korku', 'Kararlarınızı etkileyen kaygı.'],
  beceri: ['Becerileriniz', 'Değerlendirilebilecek beceriler.'],
  // Evet / hayır
  'tek-soru': ['Sorunuzun teması', 'Sorunuzla ilişkilendirilebilecek sembolik tema.'],
  destekleyen: ['Destekleyen unsurlar', 'Kararı destekleyen temalar.'],
  zorlastiran: ['Zorlaştıran unsurlar', 'Kararı zorlaştıran temalar.'],
  degerlendirme: ['Değerlendirme', 'Göz önünde bulundurulabilecek yaklaşım.'],
  'olumlu-yon': ['Olumlu yönler', 'Seçeneğin destekleyici yanları.'],
  'olumsuz-yon': ['Zorlayıcı yönler', 'Seçeneğin zorlayıcı yanları.'],
  denge: ['Denge', 'İki yön arasında kurulabilecek denge.'],
  'simdi-hareket': ['Şimdi harekete geçmek', 'Hemen adım atmanın taşıdığı temalar.'],
  beklemek: ['Beklemek', 'Beklemenin taşıdığı temalar.'],
  // Zaman
  donum: ['Dönüm noktası', 'Yaşamınızdaki dönüm noktasının teması.'],
  'eski-tema': ['Geçmişin teması', 'Geçmişten gelen tema.'],
  'tasinan-yuk': ['Taşınan yük', 'Geçmişten bugüne taşınan duygu ya da alışkanlık.'],
  birakilacak: ['Geride bırakılabilecek', 'Bırakmanın iyi gelebileceği tema.'],
  baslangic: ['Başlangıç', 'Yolculuğun çıkış noktası.'],
  // Ruhsal
  'ic-ses': ['İç sesiniz', 'İçinizden gelen yönlendirme; psikolojik değerlendirme değildir.'],
  'mevcut-farkindalik': ['Mevcut farkındalık', 'Kendinizle ilgili şu an fark ettikleriniz.'],
  'gizli-guc': ['Fark edilmemiş güç', 'Henüz yeterince kullanılmayan güç.'],
  destek: ['Destek', 'Size destek olabilecek etki.'],
  golge: ['Gölge yön', 'Kabul edilmesi zor olabilen yön.'],
  kaynagi: ['Kaynağı', 'Bu temanın nereden beslendiği.'],
  donusum: ['Dönüşüm', 'Bu yönün dönüşebileceği yapıcı biçim.'],
  degerler: ['Değerleriniz', 'Sizin için önemli olan değerler.'],
  yetenek: ['Yetenekleriniz', 'Öne çıkan yetenekler.'],
  yonelim: ['Yönelim', 'Kendinizi çekilmiş hissettiğiniz yön.'],
  'yeni-tema': ['Yeni tema', 'Başlangıçta öne çıkan tema.'],
  // Yol ayrımı
  'mevcut-kosullar': ['Mevcut koşullar', 'Kararın içinde bulunduğu koşullar.'],
  'a-sundugu': ['Birinci seçeneğin sundukları', 'Birinci seçeneğin taşıdığı olanaklar.'],
  'a-zorluk': ['Birinci seçeneğin zorlukları', 'Birinci seçeneğin zorlayıcı yanları.'],
  'b-sundugu': ['İkinci seçeneğin sundukları', 'İkinci seçeneğin taşıdığı olanaklar.'],
  'b-zorluk': ['İkinci seçeneğin zorlukları', 'İkinci seçeneğin zorlayıcı yanları.'],
  'c-sundugu': ['Üçüncü seçeneğin sundukları', 'Üçüncü seçeneğin taşıdığı olanaklar.'],
  'c-zorluk': ['Üçüncü seçeneğin zorlukları', 'Üçüncü seçeneğin zorlayıcı yanları.'],
  'kalmak-sundugu': ['Kalmanın sundukları', 'Kalmanın taşıdığı olanaklar.'], 'kalmak-zorluk': ['Kalmanın zorlukları', 'Kalmanın zorlayıcı yanları.'],
  'gitmek-sundugu': ['Gitmenin sundukları', 'Gitmenin taşıdığı olanaklar.'], 'gitmek-zorluk': ['Gitmenin zorlukları', 'Gitmenin zorlayıcı yanları.'],
  'baslamak-sundugu': ['Başlamanın sundukları', 'Şimdi başlamanın taşıdığı olanaklar.'], 'baslamak-zorluk': ['Başlamanın zorlukları', 'Şimdi başlamanın zorlayıcı yanları.'],
  'beklemek-sundugu': ['Beklemenin sundukları', 'Beklemenin taşıdığı olanaklar.'], 'beklemek-zorluk': ['Beklemenin zorlukları', 'Beklemenin zorlayıcı yanları.'],
  'degisim-sundugu': ['Değişimin sundukları', 'Değişimin taşıdığı olanaklar.'], 'degisim-zorluk': ['Değişimin zorlukları', 'Değişimin zorlayıcı yanları.'],
  'koruma-sundugu': ['Mevcut durumu korumanın sundukları', 'Değişmeden kalmanın taşıdığı olanaklar.'],
  // Rune Haçı
  merkez: ['Merkezdeki konu', 'Açılımın odağındaki konu.'],
  'destek-etki': ['Destekleyen etkiler', 'Konuya destek olan etkiler.'],
  'gecmis-etki': ['Geçmişten gelen etki', 'Bugünü etkileyen geçmiş.'],
  'dis-kosullar': ['Zorluklar ve dış koşullar', 'Zorlayan unsurlar ve dış koşullar.'],
  'genel-oneri': ['Genel değerlendirme ve öneri', 'Açılımın bütüncül önerisi.'],
  // Dokuz rune
  'd-gecmis-tema': ['Geçmişin teması', 'Geçmişten gelen ana tema.'], 'd-ogrenilen': ['Geçmişten öğrenilenler', 'Deneyimden çıkarılan dersler.'],
  'd-birakilacak': ['Geride bırakılabilecekler', 'Bırakmanın iyi gelebileceği konular.'], 'd-guclu': ['Mevcut güçlü yönler', 'Bugün dayanabileceğiniz güçler.'],
  'd-mesele': ['Ana mesele', 'Açılımın merkezindeki konu.'], 'd-engel': ['Mevcut engeller', 'Bugün zorlayan etkiler.'],
  'd-firsat': ['Önümüzdeki fırsatlar', 'Değerlendirilebilecek fırsatlar; kesin bir sonuç değildir.'], 'd-gelistirilecek': ['Geliştirilecek yaklaşım', 'Benimsenebilecek yaklaşım.'],
  'd-butunluk': ['Bütüncül değerlendirme', 'Açılımın bütününden çıkan tema.'],
};

const CARD_POS = { gecmis: ['Geçmiş', 'Geçmişten taşınan tema.', 0.8], simdi: ['Şimdi', 'Şu anki koşullar.'], 'olasi-gelisme': ['Olası gelişme', 'Mevcut koşulların işaret ettiği olasılık; kesin bir sonuç değildir.', 1.1] };

const CATS = [
  ['gunluk', 'Günlük Rune', 'Günlük farkındalık', 'Güne ve haftaya kısa sembolik bakışlar.'],
  ['ask', 'Aşk ve İlişkiler', 'İlişkilere sizin bakışınızdan', 'Duygusal ilişkileri ve kişilerarası dinamikleri sembolik olarak ele alır. Runeler başka birinin düşüncesini bilemez.'],
  ['kariyer', 'Kariyer ve İş', 'İş hayatı ve kararlar', 'İş hayatınızı, değişim ve gelişim konularını ele alır.'],
  ['para', 'Para ve Bolluk', 'Maddi konulara sembolik bakış', 'Para ile ilişkinizi ve maddi hedeflerinizi ele alır. Yatırım, kredi ya da finansal tavsiye değildir.'],
  ['evet-hayir', 'Evet / Hayır', 'Kararınızı netleştirin', 'Kesin bir evet ya da hayır vermez; kararınızı düşünmeniz için sembolik temalar sunar.'],
  ['zaman', 'Geçmiş • Şimdi • Olası Gelişme', 'Zaman çizgisinde bakış', 'Geçmişten gelen temaları, bugünü ve mevcut koşulların işaret ettiği olasılıkları ele alır.'],
  ['ruhsal', 'Ruhsal Yolculuk', 'Kendinizi tanıma', 'İç dünyanızı ve kişisel gelişiminizi ele alır. Psikolojik tanı ya da tedavi yerine geçmez.'],
  ['engeller', 'Engeller ve Çözümler', 'Sorunlara yapıcı bakış', 'Zorlukların kaynağını ve yapıcı adımları ele alır.'],
  ['yol-ayrimi', 'Yol Ayrımı', 'Seçenekleri karşılaştırın', 'Seçenekleri yan yana koyar; kararı sizin yerinize vermez.'],
  ['rune-haci', 'Rune Haçı', 'Beş runelik haç düzeni', 'Merkezdeki konuyu dört yönden ele alan, uygulamaya özgü beş runelik düzen.'],
  ['dokuz', 'Dokuz Rune Açılımı', 'Kapsamlı üç sıra', 'Geçmiş, bugün ve olasılıkları üç sıra hâlinde dokuz runeyle okur.'],
];

const HAC = [[1, 1], [1, 0], [0, 1], [2, 1], [1, 2]];
const GRID9 = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]];
const D9 = ['d-gecmis-tema', 'd-ogrenilen', 'd-birakilacak', 'd-guclu', 'd-mesele', 'd-engel', 'd-firsat', 'd-gelistirilecek', 'd-butunluk'];

// [id, ad, kategori, premium, kisa, pozisyonlar, ekstra]
const S = [
  ['gunun-runu', "Günün Rune'u", 'gunluk', false, 'Bugünün sembolik teması', ['gunun-temasi'], { gunluk: true }],
  ['gunun-enerjisi', 'Günün Enerjisi', 'gunluk', false, 'Bugünün genel havası', ['gunun-enerjisi'], { gunluk: true }],
  ['bugunun-firsati', 'Bugünün Fırsatı', 'gunluk', true, 'Destekleyen tema ve dikkat', ['destekleyen-tema', 'dikkat-edilecek']],
  ['bugunun-uyarisi', 'Bugünün Uyarısı', 'gunluk', true, 'Dikkat ve yapıcı tutum', ['dikkat-edilecek', 'yapici-tutum']],
  ['sabah-aksam', 'Sabah ve Akşam Rehberi', 'gunluk', true, 'Günün başı ve sonu', ['sabah', 'aksam']],
  ['haftanin-mesaji', 'Haftanın Rune Mesajı', 'gunluk', true, 'Her gün için bir tema', ['gun-1', 'gun-2', 'gun-3', 'gun-4', 'gun-5', 'gun-6', 'gun-7']],
  ['ask-hayatim', 'Aşk Hayatım', 'ask', false, 'Duygusal hayatınıza üç runeyle bakış', ['ask-mevcut', 'ask-ihtiyac', 'oneri'], { alan: 'ask' }],
  ['iliski-durumu', 'İlişkimizin Durumu', 'ask', true, 'İlişkinin bugünkü dinamikleri', ['iliski-temel', 'siz', 'iletisim', 'engel-firsat', 'yapici-yaklasim'], { alan: 'ask' }],
  ['ayrilik-sonrasi', 'Ayrılık Sonrası', 'ask', true, 'Ayrılığın ardından toparlanma', ['ayriligin-dinamigi', 'duygusal-yuk', 'ogrenilen', 'iyilesme-kaynagi', 'yapici-yaklasim'], { alan: 'ayrilik-barisma' }],
  ['barisma-uzerine', 'Barışma Üzerine', 'ask', true, 'Barışma konusunda engeller ve fırsatlar', ['ayriligin-dinamigi', 'siz', 'iletisim', 'engel-firsat', 'yapici-yaklasim'], { alan: 'ayrilik-barisma' }],
  ['yeni-ask', 'Yeni Aşk', 'ask', true, 'Yeni bir ilişkiye hazırlık', ['hazirlik', 'beklenti', 'oneri'], { alan: 'ask' }],
  ['karsilikli-iletisim', 'Karşılıklı İletişim', 'ask', true, 'İletişimi güçlendirmek', ['sizin-ifadeniz', 'gozlenen-tutum', 'iletisim', 'ortak-zemin', 'yapici-yaklasim'], { alan: 'ask' }],
  ['iliskinin-yonu', 'İlişkinin Yönü', 'ask', true, 'İlişkide öne çıkan yön', ['gecmis', 'simdi', 'iliski-dinamigi', 'dikkat-edilecek', 'olasi-gelisme'], { alan: 'ask' }],
  ['gizli-dinamikler', 'Gizli Kalan Dinamikler', 'ask', true, 'Gözden kaçan temalar', ['gorunen', 'gozden-kacan', 'siz', 'iletisim', 'yapici-yaklasim'], { alan: 'ask' }],
  ['is-hayatim', 'İş Hayatım', 'kariyer', false, 'İş hayatınıza üç runeyle bakış', ['is-mevcut', 'guclu-yan', 'oneri'], { alan: 'kariyer' }],
  ['kariyer-yeni-donem', 'Kariyerimde Yeni Dönem', 'kariyer', true, 'Yeni bir döneme geçiş', ['gecmis', 'simdi', 'guclu-yan', 'engel', 'olasi-gelisme'], { alan: 'kariyer' }],
  ['is-degisikligi', 'İş Değişikliği', 'kariyer', true, 'Değişimi tartmak', ['mevcut-is', 'degisim-kaynagi', 'yeni-firsat', 'belirsizlik', 'karar-yaklasimi'], { alan: 'kariyer' }],
  ['terfi', 'Terfi ve Yükselme', 'kariyer', true, 'Gelişim ve yükselme', ['mevcut-konum', 'guclu-yan', 'gelistirilecek', 'cevre', 'yapici-yaklasim'], { alan: 'kariyer' }],
  ['is-gorusmesi', 'İş Görüşmesi', 'kariyer', true, 'Görüşmeye hazırlık', ['hazirlik', 'guclu-yan', 'dikkat-edilecek'], { alan: 'kariyer' }],
  ['yeni-is', 'Yeni İş Kurmak', 'kariyer', true, 'Girişime hazırlık', ['fikir', 'kaynaklar', 'engel', 'firsat', 'karar-yaklasimi'], { alan: 'kariyer' }],
  ['is-ortakligi', 'İş Ortaklığı', 'kariyer', true, 'Ortaklık dinamikleri', ['siz', 'ortaklik-dinamigi', 'ortak-zemin', 'zorluk', 'yapici-yaklasim'], { alan: 'kariyer' }],
  ['maddi-durum', 'Maddi Durumum', 'para', true, 'Para konusundaki tema', ['para-mevcut', 'aliskanlik', 'oneri'], { alan: 'para' }],
  ['bolluk', 'Bolluk ve Bereket', 'para', true, 'Bolluk duygusu', ['bolluk-kaynagi', 'engel', 'oneri'], { alan: 'para' }],
  ['finansal-engeller', 'Finansal Engeller', 'para', true, 'Maddi engellerin kaynağı', ['gorunen-sorun', 'altta-yatan', 'guclu-kaynak', 'alternatif', 'sonraki-adim'], { alan: 'para' }],
  ['maddi-hedefler', 'Maddi Hedeflerim', 'para', true, 'Hedeflere yaklaşmak', ['hedef', 'mevcut-durum', 'guclu-yan', 'engel', 'sonraki-adim'], { alan: 'para' }],
  ['para-iliskim', 'Para ile İlişkim', 'para', true, 'Alışkanlıklar ve kaygılar', ['aliskanlik', 'korku', 'oneri'], { alan: 'para' }],
  ['gelir-firsatlari', 'Yeni Gelir Fırsatları', 'para', true, 'Değerlendirilebilecek imkânlar', ['mevcut-durum', 'beceri', 'firsat', 'dikkat-edilecek', 'sonraki-adim'], { alan: 'para' }],
  ['tek', 'Tek Soruluk Rune', 'evet-hayir', false, 'Sorunuza tek runeyle sembolik bakış', ['tek-soru'], { evetHayir: true }],
  ['karar-netlestir', 'Kararımı Netleştir', 'evet-hayir', true, 'Destekleyen ve zorlaştıran unsurlar', ['destekleyen', 'zorlastiran', 'degerlendirme']],
  ['olumlu-olumsuz', 'Olumlu ve Zorlayıcı Yönler', 'evet-hayir', true, 'İki yönü tartmak', ['olumlu-yon', 'olumsuz-yon', 'denge']],
  ['simdi-sonra', 'Şimdi mi, Sonra mı?', 'evet-hayir', true, 'Harekete geçmek ya da beklemek', ['simdi-hareket', 'beklemek', 'degerlendirme']],
  ['karar-etkileri', 'Kararımın Etkileri', 'evet-hayir', true, 'Kararın olası etkilerini düşünmek', ['mevcut-durum', 'destekleyen', 'zorlastiran', 'gozden-kacan', 'degerlendirme']],
  ['uc', 'Üç Zaman Açılımı', 'zaman', false, 'Geçmiş, şimdi ve olası gelişme', ['gecmis', 'simdi', 'olasi-gelisme']],
  ['donum-noktasi', 'Yaşamımın Dönüm Noktası', 'zaman', true, 'Bir dönüm noktasına bakış', ['gecmis', 'donum', 'simdi', 'guclu-kaynak', 'olasi-gelisme']],
  ['gecmisin-etkileri', 'Geçmişin Etkileri', 'zaman', true, 'Geçmişten bugüne taşınanlar', ['eski-tema', 'ogrenilen', 'tasinan-yuk', 'birakilacak', 'simdi']],
  ['onumdeki-olasiliklar', 'Önümdeki Olasılıklar', 'zaman', true, 'Mevcut koşulların işaret ettikleri', ['simdi', 'firsat', 'dikkat-edilecek', 'guclu-kaynak', 'olasi-gelisme']],
  ['degisim-yolculugu', 'Değişim Yolculuğu', 'zaman', true, 'Yedi runeyle değişim', ['baslangic', 'gecmis', 'simdi', 'engel', 'guclu-kaynak', 'sonraki-adim', 'olasi-gelisme']],
  ['icsel-rehber', 'İçsel Rehberim', 'ruhsal', true, 'İç sesinizi dinlemek', ['ic-ses', 'guclu-kaynak', 'oneri'], { alan: 'kisisel-gelisim' }],
  ['ruhsal-farkindalik', 'Ruhsal Farkındalık', 'ruhsal', true, 'Kendinizi fark etmek', ['mevcut-farkindalik', 'gozden-kacan', 'guclu-kaynak', 'engel', 'sonraki-adim'], { alan: 'kisisel-gelisim' }],
  ['icimdeki-guc', 'İçimdeki Güç', 'ruhsal', true, 'Güçlü yanlarınızı keşfetmek', ['guclu-yan', 'gizli-guc', 'engel', 'destek', 'sonraki-adim'], { alan: 'kisisel-gelisim' }],
  ['golge-yonler', 'Gölge Yönlerim', 'ruhsal', true, 'Kabul edilmesi zor yönler', ['gorunen', 'golge', 'kaynagi', 'donusum', 'sonraki-adim'], { alan: 'kisisel-gelisim' }],
  ['kisisel-donusum', 'Kişisel Dönüşüm', 'ruhsal', true, 'Yedi runeyle dönüşüm', ['baslangic', 'birakilacak', 'simdi', 'engel', 'guclu-kaynak', 'sonraki-adim', 'olasi-gelisme'], { alan: 'kisisel-gelisim' }],
  ['yasam-amaci', 'Yaşam Amacım Üzerine', 'ruhsal', true, 'Değerler ve yönelim', ['degerler', 'yetenek', 'engel', 'yonelim', 'sonraki-adim'], { alan: 'kisisel-gelisim' }],
  ['karsimdaki-engel', 'Karşımdaki Engel', 'engeller', true, 'Engeli tanımak', ['engel', 'altta-yatan', 'sonraki-adim']],
  ['sorunun-kaynagi', 'Sorunun Kaynağı', 'engeller', true, 'Görünen ile altta yatan', ['gorunen-sorun', 'altta-yatan', 'guclu-kaynak', 'alternatif', 'sonraki-adim']],
  ['cozum-arayisi', 'Çözüm Arayışı', 'engeller', true, 'Yapıcı adımlar', ['gorunen-sorun', 'altta-yatan', 'guclu-kaynak', 'alternatif', 'sonraki-adim']],
  ['korkular', 'Korkularımı Anlamak', 'engeller', true, 'Kaygıların kaynağı', ['korku', 'kaynagi', 'guclu-kaynak', 'alternatif', 'sonraki-adim'], { alan: 'kisisel-gelisim' }],
  ['yeni-baslangic', 'Yeni Bir Başlangıç', 'engeller', true, 'Bırakmak ve başlamak', ['birakilacak', 'yeni-tema', 'sonraki-adim']],
  ['zorlu-surec', 'Zorlu Süreçten Geçiş', 'engeller', true, 'Yedi runeyle zor bir dönem', ['gecmis', 'gorunen-sorun', 'altta-yatan', 'guclu-kaynak', 'destek', 'alternatif', 'sonraki-adim']],
  ['iki-secenek', 'İki Seçenek Arasında', 'yol-ayrimi', true, 'İki seçeneği karşılaştırmak', ['mevcut-kosullar', 'a-sundugu', 'a-zorluk', 'b-sundugu', 'b-zorluk']],
  ['kalmak-gitmek', 'Kalmak mı, Gitmek mi?', 'yol-ayrimi', true, 'Kalmak ve gitmek', ['mevcut-kosullar', 'kalmak-sundugu', 'kalmak-zorluk', 'gitmek-sundugu', 'gitmek-zorluk']],
  ['baslamak-beklemek', 'Başlamak mı, Beklemek mi?', 'yol-ayrimi', true, 'Başlamak ve beklemek', ['mevcut-kosullar', 'baslamak-sundugu', 'baslamak-zorluk', 'beklemek-sundugu', 'beklemek-zorluk']],
  ['degisim-karari', 'Değişim Kararı', 'yol-ayrimi', true, 'Değişmek ya da korumak', ['mevcut-kosullar', 'degisim-sundugu', 'degisim-zorluk', 'koruma-sundugu', 'degerlendirme']],
  ['uc-alternatif', 'Üç Alternatif', 'yol-ayrimi', true, 'Üç seçeneği karşılaştırmak', ['mevcut-kosullar', 'a-sundugu', 'a-zorluk', 'b-sundugu', 'b-zorluk', 'c-sundugu', 'c-zorluk']],
  ['klasik-rune-haci', 'Klasik Rune Haçı', 'rune-haci', true, 'Merkezdeki konuya dört yönden bakış', ['merkez', 'destek-etki', 'gecmis-etki', 'dis-kosullar', 'genel-oneri'], { duzen: HAC }],
  ['ask-rune-haci', 'Aşk Rune Haçı', 'rune-haci', true, 'İlişkiye dört yönden bakış', ['merkez', 'destek-etki', 'gecmis-etki', 'dis-kosullar', 'genel-oneri'], { duzen: HAC, alan: 'ask' }],
  ['kariyer-rune-haci', 'Kariyer Rune Haçı', 'rune-haci', true, 'Kariyere dört yönden bakış', ['merkez', 'destek-etki', 'gecmis-etki', 'dis-kosullar', 'genel-oneri'], { duzen: HAC, alan: 'kariyer' }],
  ['yasam-dengesi', 'Yaşam Dengesi', 'rune-haci', true, 'Hayatınızdaki dengeye bakış', ['merkez', 'destek-etki', 'gecmis-etki', 'dis-kosullar', 'genel-oneri'], { duzen: HAC, alan: 'kisisel-gelisim' }],
  ['dokuz-yasam-haritasi', 'Dokuz Rune Yaşam Haritası', 'dokuz', true, 'Hayatınıza kapsamlı bakış', D9, { duzen: GRID9 }],
  ['askin-dokuz-yuzu', 'Aşkın Dokuz Yüzü', 'dokuz', true, 'Aşk hayatınıza kapsamlı bakış', D9, { duzen: GRID9, alan: 'ask' }],
  ['kariyer-yolculugu', 'Kariyer Yolculuğu', 'dokuz', true, 'Kariyerinize kapsamlı bakış', D9, { duzen: GRID9, alan: 'kariyer' }],
  ['buyuk-degisim', 'Büyük Değişim', 'dokuz', true, 'Büyük bir değişime kapsamlı bakış', D9, { duzen: GRID9 }],
  ['kapsamli-yasam', 'Kapsamlı Yaşam Açılımı', 'dokuz', true, 'Bütün yönleriyle hayatınız', D9, { duzen: GRID9 }],
];

const QUESTIONS = {
  gunluk: ['Bugün hangi konulara dikkat etmeliyim?', 'Bugün kendimde hangi özelliği geliştirebilirim?', 'Bugünün bana sunduğu fırsatlar neler olabilir?'],
  ask: ['İlişkimde hangi dinamikler öne çıkıyor?', 'Ayrılığın ardından hangi duygusal konularla yüzleşiyorum?', 'Barışma konusunda hangi engeller ve fırsatlar bulunabilir?', 'Yeni bir ilişkiye hazırlanırken nelere dikkat etmeliyim?', 'Bu ilişkide karşılıklı iletişimi nasıl güçlendirebilirim?'],
  kariyer: ['Kariyerimde hangi güçlü yönlerim öne çıkıyor?', 'İş değişikliği konusunda hangi unsurları değerlendirmeliyim?', 'Mesleki gelişimimi engelleyen alışkanlıklarım hangileri?', 'Yeni bir iş girişimine hazırlanırken nelere dikkat etmeliyim?'],
  para: ['Para konusundaki alışkanlıklarım bana ne anlatıyor?', 'Maddi hedeflerime yaklaşırken nelere odaklanmalıyım?', 'Finansal kararlarımı etkileyen korkularım nelerdir?'],
  'evet-hayir': ['Bu adımı atarken hangi koşulları göz önünde bulundurmalıyım?', 'Bu kararın destekleyici ve zorlayıcı yanları neler?', 'Beklemek veya harekete geçmek konusunda neleri değerlendirebilirim?'],
  zaman: ['Hayatımdaki bu dönemi nasıl değerlendirmeliyim?', 'Geçmişten taşıdığım hangi temalar bugünümü etkiliyor?'],
  ruhsal: ['Kendimi daha iyi anlamak için hangi yönüme bakmalıyım?', 'Hangi alışkanlıklar gelişimimi sınırlandırıyor?', 'Güçlü özelliklerimi nasıl daha iyi kullanabilirim?'],
  engeller: ['Karşımdaki engeli nasıl ele alabilirim?', 'Bu sorunun kaynağını anlamak için neye bakmalıyım?'],
  'yol-ayrimi': ['İki seçenek arasında karar verirken neleri tartmalıyım?', 'Bu işte kalmak mı, yeni teklifi kabul etmek mi bana daha uygun?'],
  'rune-haci': ['Bu konuyu farklı yönleriyle nasıl değerlendirebilirim?', 'Hayatımda dengeyi nasıl kurabilirim?'],
  dokuz: ['Hayatımdaki bu dönemi nasıl değerlendirmeliyim?', 'Büyük bir değişime hazırlanırken nelere dikkat etmeliyim?'],
};

const pozisyonlar = {};
for (const [id, [ad, aciklama, agirlik]] of Object.entries(CARD_POS)) pozisyonlar[id] = { ad, aciklama, ...(agirlik ? { agirlik } : {}) };
for (const [id, [ad, aciklama]] of Object.entries(P)) pozisyonlar[id] = { ad, aciklama };

const used = new Set();
const acilimlar = S.map(([id, ad, kategori, premium, kisa, poz, ex = {}]) => {
  for (const p of poz) { if (!pozisyonlar[p]) throw new Error(`${id}: tanımsız pozisyon ${p}`); used.add(p); }
  const n = poz.length;
  return {
    id, ad, kategori, premium, kisa,
    aciklama: `${kisa}. ${n === 1 ? 'Tek rune' : `${n} rune`} ile; her rune bir pozisyonda okunur ve semboller birlikte değerlendirilir.`,
    ...(ex.alan ? { alan: ex.alan } : {}),
    ...(ex.gunluk ? { gunluk: true } : {}),
    ...(ex.evetHayir ? { evetHayir: true } : {}),
    ...(ex.duzen ? { duzen: ex.duzen } : {}),
    sorular: QUESTIONS[kategori],
    pozisyonlar: poz,
  };
});
for (const id of Object.keys(pozisyonlar)) if (!used.has(id)) throw new Error(`kullanılmayan pozisyon ${id}`);

const out = {
  aciklama: 'Rune açılımları (K36; kullanıcının 22.11.2026 talimatı, 12 menü). Üretici: backend/scripts/rune-acilimlar.cjs (elle düzenlemeyin). Gelecek ve başkasının duygusu adları K23-A/K31-A gereği yumuşatıldı. Ters rune yorumu modern bir yorum yaklaşımıdır, tarihsel kural değildir.',
  kategoriler: CATS.map(([id, ad, kisa, aciklama]) => ({ id, ad, kisa, aciklama })),
  // Ters giriş otomatik olumsuz çerçeve kurmaz (tarot yeniden yapılandırma §6); okuma içi tekrar olmasın diye dört varyant
  genelGiris: {
    duz: ['{poz} pozisyonunda {kart} yer alıyor.', '{poz} pozisyonuna {kart} geldi.', '{poz} pozisyonunda {kart} duruyor.', '{poz} pozisyonunda {kart} öne çıkıyor.'],
    ters: ['{poz} pozisyonunda {kart} ters geldi; modern yorum yaklaşımında bu, temanın içe dönük, bekleyen ya da yeniden değerlendirilen bir yanına işaret edebilir.', '{poz} pozisyonuna {kart} ters geldi; modern yorumda bu, temanın şu sıralar farklı bir biçimde yaşandığını düşünmeye davet eder.', '{poz} pozisyonunda {kart} ters duruyor; bu konumda tema daha sessiz ya da gecikmeli bir yoldan ilerliyor olabilir.', '{poz} pozisyonundaki {kart} ters; bu, konunun şimdilik iç dünyada işlendiğini düşündürebilir.', '{poz} pozisyonunda {kart} ters yer alıyor; bu, ilgili temanın acele etmeden olgunlaşmaya ihtiyaç duyduğunu akla getirir.', '{poz} pozisyonuna ters gelen {kart}, temanın şu sıralar dışa vurulmaktan çok sessizce işlendiğini düşündürür.', '{poz} pozisyonunda {kart} ters; burada temanın zamanlamasına ve iç sesinize kulak vermek anlam kazanabilir.', '{poz} pozisyonundaki ters {kart}, konunun yeniden ele alınmayı beklediği bir evreye işaret edebilir.'],
  },
  egilim: {
    aciklama: 'Tek Soruluk Rune için sembolik eğilim (K36-3 önerisi). Bir cevap ya da olasılık değildir. Ters gelen destekleyen rune koşullara bağlı sayılır.',
    destekleyen: ['fehu', 'uruz', 'ansuz', 'raidho', 'kenaz', 'gebo', 'wunjo', 'jera', 'algiz', 'sowilo', 'tiwaz', 'berkano', 'ehwaz', 'mannaz', 'laguz', 'ingwaz', 'dagaz', 'othala'],
    kosullu: ['perthro', 'eihwaz'],
    temkinli: ['thurisaz', 'hagalaz', 'nauthiz', 'isa'],
  },
  acilimlar,
  pozisyonlar,
};
const file = join(__dirname, '..', 'content', 'rune', 'acilimlar.json');
writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.log(`${acilimlar.length} açılım, ${Object.keys(pozisyonlar).length} pozisyon → ${file}`);
