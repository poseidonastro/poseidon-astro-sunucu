import type { FastifyInstance } from 'fastify';

import { DEV_LEGAL_CONTACT, LEGAL_EMAIL, LEGAL_NAME, type LegalContact } from '../privacy/legal-contact.ts';
import { sectionsHtml, type LegalSection } from './legal-blocks.ts';
import { privacyPolicyHtmlEn, wantsEnglish } from './legal-en-pages.ts';
import { versionLabel } from '../privacy/version-label.ts';

/**
 * Gizlilik Politikası ve KVKK Aydınlatma Metni (GET /gizlilik; Google Play "gizlilik politikası adresi").
 *
 * AVUKAT ONAYLI METİN (01.12.2026): docs/hukuk/onay/gizlilik-politikasi-onay-taslagi-2026-12-01.html, 1–12. maddeler.
 * Sarı not kutusu, "Avukat kontrolü için…", değişiklik listesi ve "KARAR" iç metindir, yayımlanmaz. Avukatın imzaladığı son
 * hâldeki farklar işlenmiştir: §6 "Aktarımın dayanağı" sütunu, §5 destek e-postası satırının "Konum" hücresi, §9 yazılı
 * başvuru cümlesi. §1'deki posta adresi depoya yazılmaz; sunucu ortamından gelir (LEGAL_CONTACT_ADDRESS, legal-contact.ts).
 * Metin legal-texts.test.ts'te onaylı HTML ile kelimesi kelimesine karşılaştırılır. Sayfada betik yoktur.
 *
 * taslak-4 (02.12.2026, kullanıcı kararı "Takip: A"): onaylı metne yalnız iki satır eklendi — §2 "Kullanım kayıtları" ve §7
 * kullanım kayıtlarının saklama süresi (profil kullanım takibi; KVKK m.10 aydınlatma). Geri kalan metin taslak-3 ile aynıdır.
 *
 * taslak-5 (04.12.2026, avukat onayı): Destek Merkezi web formu için §2 "Destek yazışmaları" satırı "Destek talepleri (e-posta veya
 * web sitesindeki destek formu)" olarak genişletildi ve §7 saklama satırına "ve destek formuyla iletilen talepler" eklendi. Başka değişiklik yok.
 *
 * taslak-6 (06.12.2026, kullanıcı talimatı "Beni hatırla", docs/talimatlar/beni-hatirla.md §5): yalnız §7 "Oturumlar" satırı değişti —
 * oturum anahtarının cihazda saklandığı (zorunlu depolama) ve "Beni hatırla" seçilirse son kullanımdan itibaren en çok 180 gün geçerli
 * olduğu eklendi (config.ts SESSION_REMEMBER_DAYS ile aynı). Avukat incelemesi koordinatör/kullanıcı kararına bırakıldı.
 * Aynı gün kullanıcı kararı ("beni hatırla 3 ay bir sıfırlansın"): süre 90 gün, açılıştan itibaren mutlak sınır (SESSION_MAX_DAYS).
 *
 * taslak-7 (09.12.2026, "Arkadaşlarım"; kullanıcı bildirimi: avukat onayladı): §2'ye "Arkadaşlarım" satırı ve cihazda kalan verilere
 * ilişkin cümle, §5'e arkadaş satırı, §7'ye arkadaşlık/davet saklama satırı, §11'e arkadaşlık yaş cümlesi eklendi. Kaynak:
 * docs/ozellikler/arkadaslar/kvkk-taslak.md (§3, §4.2, §8, §10). Başka değişiklik yok.
 *
 * taslak-9 eki (28.12.2026, kullanıcı kararı "oturum sürekli açık kalsın"): §7 "Oturumlar" satırı — oturum çıkışa kadar açık.
 * taslak-9 (24.12.2026, gelir planı adım 1 "satın alma hunisi", denetçi şartı): yalnız §2 "Kullanım kayıtları" satırı genişledi —
 * Premium ekranının görüntülenmesi, satın alma adımları, ekranın açıldığı yer ve platform; amaçta "satın alma akışının iyileştirilmesi".
 * Fiyat ve mağaza işlem numarası kaydedilmez (migrations/0051). Hukuki dayanak (m.5/2-f) ve saklama süresi (12 ay) aynı.
 *
 * Sürüm, aydınlatma gösterim kaydına (POST /v1/me/aydinlatma, consents.privacy_notice) yazılır.
 */
export const PRIVACY_POLICY_VERSION = 'taslak-9';
/** Sürümün yürürlük tarihi (sayfada sürümle birlikte gösterilir; §12). taslak-5'e kadar avukat onay tarihi; taslak-6 kullanıcı talimatı tarihi. */
export const PRIVACY_POLICY_DATE = '24.12.2026';

// taslak-7 eklemeleri (legal-texts.test.ts aynı sabitlerle onaylı metne uygular).
export const ARK_VERI = 'Arkadaşlarım (isteğe bağlı)';
// taslak-8 (22.12.2026, avukat cevabı m.7–8): Poseidon Astro kullanıcı kodu, isteğe bağlı görünen ad ve iki ayrı açık rıza kaydı.
export const ARK_ORNEK = 'Davet kodunun geri çevrilemez özeti ve geçerlilik zamanı; arkadaşlık kaydı (iki hesabın iç kimliği, başlangıç zamanı); her tarafın hesap doğrulama bilgilerinin paylaşımı ve astrolojik bilgilerin paylaşımı için ayrı ayrı verdiği açık rıza kayıtları (rıza metninin sürümü ve zamanı); isteğe bağlı görünen adınız ve Poseidon Astro kullanıcı kodunuz; arkadaşınıza verdiğiniz isteğe bağlı takma ad';
export const ARK_AMAC = 'Kendi seçtiğiniz bir kullanıcıyla harita bilgilerinin karşılıklı paylaşılması ve sinastri karşılaştırması';
export const CIHAZDA_KALAN = "Gökyüzü Günlüğüm notlarınız yalnız cihazınızda saklanır, sunucumuza gönderilmez. Bildirimler cihazınızda zamanlanır; ana ekran widget'ı yalnız genel gökyüzü bilgisini gösterir.";
export const ARK_ALICI = "Arkadaşlarım'da arkadaşınız (yalnız davetinizi kabul ettiğinde veya siz onun davetini kabul ettiğinizde)";
export const ARK_AKTARILAN = 'Arkadaşlık bağlantısının kurulabilmesi için davet eden ve daveti kabul eden kullanıcıya, karşılıklı doğrulama amacıyla diğer kullanıcının isteğe bağlı olarak belirlediği görünen adı ve Poseidon Astro kullanıcı kodu gösterilebilir. "Kendim" profilinizden hesaplanan Büyük Üçlü burçları; iki harita arasındaki açıların türü ve yakınlığı (sıkı, orta ya da geniş), ev yerleşimleri ve sembolik yorumlar. Doğum tarihiniz, saatiniz, yeriniz, gezegenlerinizin derece ve konumları, profil adınız ve e-posta adresiniz paylaşılmaz. Paylaşılan burç, açı ve ev bilgilerinden, astroloji bilen biri doğum tarihinizi ve yaklaşık doğum saatinizi tahmin edebilir.';
export const ARK_AKTARIM_AMAC = 'Sizin açık rızanızla karşılıklı harita paylaşımı; arkadaşlığı kaldırdığınızda erişim hemen biter';
export const ARK_SAKLAMA_VERI = 'Arkadaşlık ve rıza kayıtları, davet kodları';
export const ARK_SAKLAMA_SURE = 'Arkadaşlık sürdükçe; taraflardan biri arkadaşlığı kaldırdığında, "Kendim" profilini sildiğinde veya hesabını sildiğinde hemen silinir. Davet kodu 48 saat geçerlidir; kullanılan veya süresi dolan davet kayıtları 7 gün içinde silinir.';
export const ARK_YAS = 'Arkadaşlarım özelliği yalnız iki taraf da 18 yaşını doldurmuşken kullanılabilir.';

const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const TITLE = 'Poseidon Astro · Gizlilik Politikası ve KVKK Aydınlatma Metni';

export function privacyPolicySections(contact: LegalContact): LegalSection[] {
  return [
    {
      heading: '1. Veri sorumlusu',
      blocks: [
        { p: `Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") m.10 uyarınca veri sorumlusu sıfatıyla **${LEGAL_NAME}** tarafından hazırlanmıştır. Adres: ${contact.address} · E-posta: ${LEGAL_EMAIL}. Veri sorumlusu, Kişisel Verileri Koruma Kurulu kararıyla belirlenen muafiyet kapsamında Veri Sorumluları Siciline (VERBİS) kayıt yükümlülüğünden muaftır.` },
      ],
    },
    {
      heading: '2. Hangi verileri, hangi amaçla ve hangi hukuki sebeple işliyoruz',
      blocks: [
        {
          table: {
            head: ['Veri', 'Örnek', 'Amaç', 'Hukuki sebep'],
            rows: [
              ['Kimlik ve iletişim', 'E-posta adresi; Apple veya Google ile girişte hesap kimliği; isteğe bağlı görünen ad', 'Hesap açma, giriş, hizmete ilişkin bildirimler', 'KVKK m.5/2-c'],
              ['İşlem güvenliği', 'Giriş kodunun ve oturum belirtecinin geri çevrilemez özeti, giriş denemesi sayaçları, IP adresi, istek yolu', 'Hesap güvenliği, kötüye kullanımın önlenmesi', 'm.5/2-ç, m.5/2-f'],
              ['Kendi doğum bilgileriniz', 'Ad/etiket, doğum tarihi; isteğe bağlı doğum saati ve yeri, saat dilimi; isteğe bağlı yaşadığınız şehir', 'Astrolojik, numerolojik hesaplama ve yorum', 'm.5/2-c'],
              ['Yakınlarınızın doğum bilgileri', 'Takma ad/etiket, doğum tarihi; isteğe bağlı saat ve yer; sizin "bilgilendirme ve yetki beyanınız"; profil sahibinin açık rızası, rıza metninin sürümü ve tarihi', 'Sizin istediğiniz hesaplamalar', 'Profil sahibinin açık rızası (m.5/1)'],
              ['Abonelik ve işlem', 'Mağaza işlem kimliği/belirteci, plan, dönem, deneme bilgisi, mağaza ülkesi, para birimi ve ödenen tutar, iptal/iade durumu; iade talebi ve listeden seçilen gerekçe', 'Premium hakkının yürütülmesi, yenileme, iade ve fesih talepleri', 'm.5/2-c, m.5/2-ç'],
              ['Onay ve gösterim kayıtları', 'Kabul ettiğiniz metnin sürümü ve zamanı; satın alma öncesi onaylar; bu aydınlatma metninin hangi sürümünün ne zaman ve uygulamanın hangi ekranında gösterildiği', 'İspat, hukuki yükümlülük', 'm.5/2-ç, m.5/2-e'],
              ['Destek talepleri (e-posta veya web sitesindeki destek formu)', 'E-posta adresi, talep kategorisi, kullanılan platform ve uygulama sürümü, konu ve mesaj; giriş yapılmışsa talebin hesapla ilişkisi', 'Destek, KVKK ve tüketici başvuruları', 'm.5/2-c, m.5/2-ç'],
              ['Tarot ve rune soru metni', 'Yazdığınız soru', 'O anki yorum', 'Saklanmaz; yalnız istek sırasında işlenir'],
              ['Kullanım kayıtları', 'Profil oluşturma, silme ve doğum bilgisi değişikliği, PDF rapor oluşturma ve analiz modüllerinin kullanımına ilişkin işlem türü, sayısı ve zamanı; Premium ekranının görüntülenmesi ve satın alma adımları (başlatma, vazgeçme, tamamlama, deneme), ekranın açıldığı yer ve platform (profil adı, doğum bilgileri, yorum içeriği, fiyat veya mağaza işlem numarası kaydedilmez)', 'Abonelik kapsamının olağan dışı kullanımının tespiti, hizmetin ve satın alma akışının iyileştirilmesi', 'm.5/2-f'],
              [ARK_VERI, ARK_ORNEK, ARK_AMAC, 'Açık rıza (m.5/1)'],
            ],
          },
        },
        { p: '**Toplama yöntemi:** Uygulama ve web sayfası üzerinden, sizin girdiğiniz bilgilerle; giriş ve ödeme bilgileri Apple, Google ve uygulama mağazaları üzerinden elektronik olarak.' },
        { p: '**İşlemediklerimiz:** Cihaz konumunuz (yer listeden seçilir), rehber, fotoğraflar, reklam kimliği. Uygulamada reklam ya da izleme (analiz) aracı yoktur. Kart bilgileriniz uygulamaya ve sunucumuza gelmez. ' + CIHAZDA_KALAN },
      ],
    },
    {
      heading: '3. Yorumlar ve otomatik işlem',
      blocks: [
        { p: 'Uygulamadaki yorumlar önceden hazırlanmış metinlerden kurallarla oluşturulur. Verileriniz bir yapay zekâ hizmetine gönderilmez; hakkınızda hukuki sonuç doğuran otomatik bir karar verilmez.' },
      ],
    },
    {
      heading: '4. Yakınlarınızın bilgileri',
      blocks: [
        { p: `Başka bir kişi için profil oluşturduğunuzda, o kişiyi bilgilendirdiğinize ve bilgilerini paylaşmak için gerekli yetkiye veya izne sahip olduğunuza dair beyanınız kaydedilir. Bu beyan, ilgili kişinin açık rızası yerine geçmez. Profil, **profil sahibinin açık rızası** alınana kadar "onay bekliyor" durumundadır ve hiçbir hesaplamada kullanılmaz: uygulama size bir onay bağlantısı verir, bağlantıyı profil sahibine siz iletirsiniz (onun iletişim bilgisi bizden istenmez). Profil sahibi bağlantıda girilen bilgileri ve bu konudaki aydınlatmayı görür, açık rıza verir ya da reddeder. Reddederse bilgiler hemen silinir; bağlantı 7 gün geçerlidir ve profil 14 gün içinde onaylanmazsa kendiliğinden silinir. Doğum bilgileri değiştirilirse yeniden onay istenir. Tam ad gerekmez; takma ad veya etiket kullanabilirsiniz; doğum saati ve yeri isteğe bağlıdır. Bu bilgiler yalnız sizin hesabınızda görünür, paylaşılmaz ve reklam için kullanılmaz. Profil sahibi rızasını dilediği zaman destek@poseidonastro.com adresine yazarak geri alabilir ve KVKK m.11 haklarını aynı adresten kullanabilir; rıza geri alınınca profil silinir. Profil silindiğinde doğum bilgileri aktif sistemlerden kaldırılır. Yedekleme ve yasal saklama süreçleri Gizlilik Politikası'nda belirtilen esaslara göre yürütülür.` },
      ],
    },
    {
      heading: '5. Verilerin aktarıldığı taraflar',
      blocks: [
        {
          table: {
            head: ['Alıcı', 'Konum', 'Aktarılan veri', 'Amaç'],
            rows: [
              ['Sunucu Datacenter İnternet Hizmetleri San. Tic. Ltd. Şti. (sunucu.com.tr)', 'Türkiye (İstanbul)', 'Sunucu ve veritabanındaki bütün veriler, sunucu günlükleri, yedekler; giriş kodu ve bildirim e-postaları bu sunucudan gönderilir', 'Barındırma ve e-posta gönderimi (veri işleyen; KVKK m.12 veri işleme sözleşmesi)'],
              ['Apple ve Google (giriş)', 'ABD', 'Giriş sırasında doğrudan sizinle; sunucu kimlik belgesini doğrular; Apple hesabıyla girişte hesap silinince yetki iptali', 'Kimlik doğrulama'],
              ['Apple App Store ve Google Play (ödeme)', 'ABD', 'Mağaza işlem kimliği/belirteci; satın almayı hesabınıza bağlayan rastgele kullanıcı kimliği', 'Satın alma doğrulama, yenileme, iade'],
              ["Google Cloud (Google Play abonelik bildirimleri)", 'ABD', "Google Play'in gönderdiği abonelik durum bildirimi (işlem belirteci, abonelik durumu); ad, e-posta veya doğum bilgisi içermez", 'İptal, iade ve yenilemenin anında işlenmesi'],
              // Avukatın imzaladığı son hâl: Konum hücresi "sunucu.com.tr".
              ['Destek e-postası hizmeti (sunucu.com.tr kurumsal e-posta)', 'sunucu.com.tr', 'Destek adresine yazdığınız e-postalar', 'Destek ve başvurular (veri işleyen; KVKK m.12 veri işleme sözleşmesi)'],
              [ARK_ALICI, 'Uygulama içinde', ARK_AKTARILAN, ARK_AKTARIM_AMAC],
              ['Yetkili kamu kurum ve kuruluşları', 'Türkiye', 'Kanunen istenen veriler', 'Hukuki yükümlülük'],
            ],
          },
        },
        { p: 'Verileriniz satılmaz, reklam veya pazarlama amacıyla paylaşılmaz.' },
      ],
    },
    {
      heading: '6. Yurt dışına aktarım',
      blocks: [
        { p: "Sunucu, veritabanı ve yedekler Türkiye'de (İstanbul) tutulur; e-postalar da Türkiye'deki sunucudan gönderilir. Yalnız aşağıdaki işlemlerde sınırlı veri Amerika Birleşik Devletleri'ndeki Apple ve Google'a gider:" },
        {
          table: {
            head: ['Sağlayıcı', 'Ne zaman', 'Giden veri', 'Aktarımın dayanağı'],
            // "Aktarımın dayanağı" sütunu avukatın imzaladığı son hâldedir.
            rows: [
              ['Apple, Google (giriş)', 'Yalnız "Apple ile giriş" veya "Google ile giriş" seçerseniz', "Girişi siz doğrudan Apple/Google hesabınızla yaparsınız. Sunucumuz kimlik belgesini Apple/Google'ın yayımladığı açık anahtarlarla kendisi doğrular; Apple ile girişte yalnız tek kullanımlık giriş kodu, hesabınızı silerken de yetki iptali Apple'a iletilir.", 'KVKK m.9/6-b'],
              ['Apple App Store, Google Play (ödeme)', 'Yalnız Premium satın alırsanız', 'Mağaza işlem kimliği; satın almayı hesabınıza bağlayan rastgele kimlik (ad, e-posta, doğum bilgisi gitmez)', 'KVKK m.9/6-b'],
              ['Google Cloud (abonelik bildirimi)', 'Google Play aboneliği değiştiğinde', "Google'ın bize gönderdiği abonelik durumu (işlem kimliği, iptal/yenileme); kişisel bilgi içermez", 'Bizim tarafımızdan veri aktarılmıyor. Bildirimi Google bize gönderiyor ve bildirim kişisel bilgi içermiyor.'],
            ],
          },
        },
        { p: 'Aktarım hakkında bilgi almak için destek@poseidonastro.com adresine yazabilirsiniz.' },
      ],
    },
    {
      heading: '7. Saklama süreleri',
      blocks: [
        {
          table: {
            head: ['Veri', 'Süre'],
            rows: [
              ['Hesap, giriş yöntemleri, doğum profilleri, ayarlar, onay ve gösterim kayıtları, abonelik ve iade kayıtları', "Hesabınız açık olduğu sürece; profili siz silince profil, hesabı silince hepsi silinir. Silme işlemi gerçekleştirildiğinde ilgili bilgiler aktif sistemlerden kaldırılır. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir. Hesabınızda 2 yıl boyunca hiçbir işlem yapılmazsa kayıtlı e-posta adresinize bildirim gönderilir ve hesabınız silinir."],
              ['E-posta giriş kodu', '10 dakika geçerli, ardından günlük temizlikte silinir'],
              ['Giriş denemesi sayaçları', '24 saat'],
              ['Oturumlar', 'Oturum anahtarı cihazınızda (uygulamada cihazın güvenli deposunda, web sitesinde tarayıcıda) saklanır. Oturum, siz çıkış yapana veya hesabınızı silene kadar açık kalır; bu sürede yeniden kod istenmez. Web sitesinde "Beni hatırla" seçilmezse anahtar tarayıcı sekmesi kapanınca silinir. Oturum kaydı çıkıştan 30 gün sonra silinir'],
              ['Kullanım kayıtları', '12 ay; hesabınız silindiğinde derhal silinir'],
              [ARK_SAKLAMA_VERI, ARK_SAKLAMA_SURE],
              ['Sunucu günlükleri (IP, istek yolu)', "Her hizmet için 50 MB'lık sınır dolunca en eski kayıtlar silinir (süre trafiğe bağlıdır)"],
              ['Hesap silme ispat kaydı (silinen hesabın rastgele kimliği, e-posta adresinin geri çevrilemez özeti, onay geçmişi)', '3 yıl, sonra otomatik silinir'],
              ['Yedekler', 'Şifreli veritabanı yedekleri 14 gün; barındırma sağlayıcısının günlük disk yedekleri 7 gün. Süresi dolan yedekler fiilen silinir; silinen veriler en geç bu süre sonunda yedeklerden de çıkar.'],
              ['Destek e-postaları ve destek formuyla iletilen talepler', 'Talebin sonuçlanmasından itibaren 2 yıl (hukuki uyuşmazlık ve kanuni saklama zorunluluğu hâlleri hariç)'],
              ['Satış raporları ve ödeme dekontları', '5 yıl. Bu kayıtlar Apple, Google ve banka tarafında tutulur; hesabınız silindiğinde doğum profilleriniz ve diğer kişisel verileriniz silinir.'],
              ['İmha', 'Saklama süresi dolan ya da işleme şartı ortadan kalkan veriler en geç 3 ay içinde silinir, yok edilir veya anonim hâle getirilir.'],
            ],
          },
        },
      ],
    },
    {
      heading: '8. PDF raporları',
      blocks: [
        { p: 'Harita ve analiz PDF raporları cihazınızda oluşturulur, sunucumuzda saklanmaz. Paylaştığınız PDF, paylaşmak için seçtiğiniz uygulamanın koşullarına tabidir.' },
      ],
    },
    {
      heading: '9. Haklarınız (KVKK m.11) ve başvuru',
      blocks: [
        { p: 'KVKK m.11 kapsamında; kişisel verilerinizin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, işlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme, yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, KVKK m.7 çerçevesinde silinmesini veya yok edilmesini isteme, bu işlemlerin aktarıldığı üçüncü kişilere bildirilmesini isteme, münhasıran otomatik sistemlerle analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğramanız hâlinde zararın giderilmesini talep etme haklarına sahipsiniz.' },
        // Avukatın imzaladığı son hâl: yazılı başvuru "yazılı olarak destek@poseidonastro.com".
        { p: 'Uygulamada **Profil → Hesap ve veriler** bölümünden verilerinizin bir kopyasını indirebilir ve hesabınızı silebilirsiniz. Uygulama yüklü değilse https://www.poseidonastro.com/hesap-silme sayfasını kullanabilirsiniz. Diğer başvurular: hesabınızda kayıtlı e-posta adresinizden destek@poseidonastro.com adresine (kimliğinizin doğrulanabilmesi için başvurular yalnız kayıtlı e-posta adresinden kabul edilir) veya yazılı olarak destek@poseidonastro.com. Başvurular en kısa sürede ve en geç 30 gün içinde ücretsiz olarak sonuçlandırılır.' },
      ],
    },
    {
      heading: '10. Güvenlik',
      blocks: [
        { p: 'Bağlantılar HTTPS ile şifrelenir; veritabanı dış ağa kapalıdır; giriş kodu ve oturum belirteçlerinin yalnız özetleri saklanır; Apple belirteci şifreli tutulur; yedekler şifrelenir; yönetici erişimi ek doğrulama ve IP kısıtıyla sınırlıdır.' },
      ],
    },
    {
      heading: '11. Yaş sınırı',
      blocks: [
        { p: 'Poseidon Astro 18 yaşını doldurmuş kişiler içindir. Kendi profilinize 18 yaşından küçük bir doğum tarihi kaydedilemez. Bir yakınınız için profil oluştururken 4. madde uygulanır. ' + ARK_YAS },
      ],
    },
    {
      heading: '12. Değişiklikler',
      blocks: [
        { p: 'Bu metin değiştiğinde yeni sürüm bu sayfada tarih ve sürüm numarasıyla yayımlanır; önemli değişiklikler uygulama içinde duyurulur.' },
      ],
    },
  ];
}

export function privacyPolicyHtml(contact: LegalContact = DEV_LEGAL_CONTACT): string {
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>${TITLE}</h1>
  <p>Sürüm: ${versionLabel(PRIVACY_POLICY_VERSION)} · ${PRIVACY_POLICY_DATE}</p>
${sectionsHtml(privacyPolicySections(contact))}
</main>
</body>
</html>`;
}

/**
 * enPublished (H20, LEGAL_EN_PUBLISHED; varsayılan false): true ise GET /gizlilik?lang=en İngilizce metni döner
 * (legal-en-pages.ts). false iken rota bugünkü gibi yalnız Türkçe sayfayı döner.
 */
export function registerPrivacyPolicyPage(app: FastifyInstance, contact: LegalContact = DEV_LEGAL_CONTACT, enPublished = false): void {
  const html = privacyPolicyHtml(contact);
  if (!enPublished) {
    app.get('/gizlilik', async (_request, reply) =>
      reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(html));
    return;
  }
  const htmlEn = privacyPolicyHtmlEn(contact);
  app.get('/gizlilik', async (request, reply) => {
    const en = wantsEnglish(request);
    return reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').header('content-language', en ? 'en' : 'tr')
      .type('text/html; charset=utf-8').send(en ? htmlEn : html);
  });
}
