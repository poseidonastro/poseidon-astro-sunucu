/**
 * Destek Merkezi içerikleri (talimat 04.12.2026 §5–§6). Her cevap uygulamanın gerçek davranışına göre yazıldı; kaynaklar
 * satır sonlarındaki yorumlarda. Yeni özellik ya da hak vaadi yoktur. Metin içi biçim: **kalın** ve [metin](adres).
 * Hukuki belgelerin metni burada tekrarlanmaz; ilgili maddeye bağlantı verilir.
 */
export type Faq = { readonly id: string; readonly q: string; readonly a: readonly string[]; readonly keys?: string };
export type FaqGroup = { readonly id: string; readonly title: string; readonly icon: IconName; readonly items: readonly Faq[] };
export type IconName = 'user' | 'crown' | 'orbit' | 'tool' | 'shield' | 'chat' | 'support' | 'mail' | 'doc' | 'trash' | 'download' | 'store' | 'search' | 'home' | 'arrow' | 'copy';

export const SUPPORT_EMAIL = 'destek@poseidonastro.com';
/**
 * Abonelik yönetimi revizyonu (04.12.2026 §4, §6, §7, §16): uygulama ile aynı metinler. Kopyası mobile/src/legal/abonelik-metinleri.ts;
 * support.test.ts ikisinin aynı olduğunu denetler. Talimattaki sözcüklerle aynıdır; değiştirilmez.
 */
export const SUBSCRIPTION_TEXTS = {
  silmeUyarisi:
    'Uygulamayı silmek veya Poseidon Astro hesabınızı kapatmak, uygulama mağazası üzerinden başlatılmış aboneliğinizi tek başına iptal etmeyebilir. Aboneliğinizi satın aldığınız platform üzerinden yönetebilirsiniz.',
  iade:
    'App Store veya Google Play üzerinden gerçekleştirdiğiniz satın alma işlemlerine ilişkin standart iade taleplerinizi ilgili uygulama mağazasının resmi iade sistemi üzerinden oluşturabilirsiniz. İade talepleri, ilgili uygulama mağazasının koşulları ve yürürlükteki tüketici mevzuatı kapsamında değerlendirilir.',
  yasal:
    'Cayma, yasal fesih, kullanılmayan abonelik süresine ilişkin iade, ayıplı hizmet ve diğer tüketici haklarınız kapsamındaki başvurularınızı destek ekibimize iletebilirsiniz. Mağaza üzerinden yapılan iade başvuruları, yürürlükteki mevzuattan doğan tüketici haklarınızı ortadan kaldırmaz.',
  belgeKoprusu:
    'Ön Bilgilendirme Formu 5.3 ve 7. maddelerde anılan fesih ve iade başvuruları bu bölümden yapılır. Bu başvuruların yapılabilmesi için ilgili uygulama mağazasına önceden başvurulmuş veya mağaza tarafından iade talebinin reddedilmiş olması gerekmez.',
} as const;
export const APPLE_REFUND_URL = 'https://reportaproblem.apple.com/';
export const GOOGLE_REFUND_URL = 'https://support.google.com/googleplay/workflow/9813244';

export const APP_STORE_URL = 'https://apps.apple.com/tr/app/id6841538522'; // eas.json ascAppId; mağaza sayfası 200 (04.12.2026)

export const CATEGORY_CARDS: ReadonlyArray<{ readonly id: string; readonly title: string; readonly text: string; readonly icon: IconName }> = [
  { id: 'hesap', title: 'Hesap ve Profil', text: 'Giriş işlemleri, giriş kodu, kayıtlı kişiler ve profil yönetimi.', icon: 'user' },
  { id: 'premium', title: 'Premium ve Abonelik', text: 'Premium avantajları, satın alma, abonelik yönetimi, iptal ve iade işlemleri.', icon: 'crown' },
  { id: 'astroloji', title: 'Astroloji Modülleri', text: 'Doğum haritası, transit, sinastri, solar return, progresyon ve diğer modüller hakkında yardım.', icon: 'orbit' },
  { id: 'teknik', title: 'Teknik Destek', text: 'Web sitesi, iOS ve Android uygulamalarında karşılaşılan teknik sorunlar.', icon: 'tool' },
  { id: 'gizlilik', title: 'Gizlilik ve KVKK', text: 'Kişisel veriler, veri kopyası, kullanıcı hakları ve hesap silme işlemleri.', icon: 'shield' },
  { id: 'oneri', title: 'Öneri ve Geri Bildirim', text: 'Kullanıcı önerileri, yeni özellik talepleri ve uygulama deneyimine ilişkin geri bildirimler.', icon: 'chat' },
];

export const FAQ_GROUPS: readonly FaqGroup[] = [
  {
    id: 'hesap', title: 'Hesap ve Profil', icon: 'user',
    items: [
      { id: 'hesap-olusturma', q: 'Nasıl hesap oluşturabilirim?', keys: 'kayıt üye ol giriş apple google', a: [
        // auth/routes.ts:104-258, social.ts:41; web'de yeni hesap açılmaz (routes.ts:109-114)
        'Hesap, Poseidon Astro **iOS ya da Android uygulamasında** açılır. Giriş ekranında e-posta adresinizi yazar, adresinize gönderilen 6 haneli kodu girersiniz; iPhone\'da Apple ile, Android\'de Google ile de giriş yapabilirsiniz.',
        'Web sitesinde yeni hesap açılmaz. Uygulamada açtığınız hesabın e-posta adresiyle web sitesine giriş yapabilirsiniz.',
      ] },
      { id: 'sifremi-unuttum', q: 'Şifremi unuttum, ne yapmalıyım?', keys: 'parola şifre kod gelmedi', a: [
        // email-codes.ts:4-24
        'Poseidon Astro **şifre kullanmaz**; bu nedenle şifre yenileme de gerekmez. Her girişte e-posta adresinize 10 dakika geçerli, tek kullanımlık 6 haneli bir kod gönderilir. Kodun süresi dolduysa ya da e-postayı bulamıyorsanız yeni kod isteyin (gereksiz/spam klasörünü de kontrol edin).',
        'Hesabınızı Apple ya da Google ile açtıysanız aynı yöntemle giriş yapın. Güvenlik için kısa sürede çok sayıda kod istenirse ya da birçok kez yanlış kod girilirse e-posta ile giriş bir süre kapanır; süre dolunca yeniden deneyebilirsiniz.',
      ] },
      { id: 'ayni-hesap', q: 'Web sitesi ve mobil uygulamada aynı hesabı kullanabilir miyim?', keys: 'web site senkron eşitleme', a: [
        // users.ts; web oturumu: "Beni hatırla" seçiliyse localStorage, değilse sessionStorage (mobile/src/auth/token-store.ts); süre sessions.ts, routes.ts openSession
        'Evet. Web sitesi ve uygulamalar aynı hesabı ve aynı kayıtlı kişileri kullanır. Web sitesine, hesabınızın e-posta adresine gelen kodla giriş yaparsınız. Giriş ekranında **Beni hatırla** seçilmezse web\'deki oturum tarayıcı sekmesini kapatınca sona erer; seçilirse oturum siz çıkış yapana kadar açık kalır ve yeniden kod istenmez. Uygulamada oturum her zaman çıkış yapana kadar açık kalır. Ortak kullanılan bilgisayarlarda bu kutuyu işaretlemeyin.',
        'Oturumunuzu bütün cihazlarda kapatmak için **Profil › Hesap ve veriler › Tüm cihazlardan çıkış** adımını kullanabilirsiniz.',
        'Apple ile girişte "E-postamı gizle" seçeneğini kullandıysanız hesabınız Apple\'ın oluşturduğu aktarma adresine bağlıdır; web sitesinde de bu adresi kullanmanız gerekir.',
      ] },
      { id: 'ucretsiz-kisi', q: 'Ücretsiz hesapta kaç kişi ekleyebilirim?', keys: 'profil sınırı limit', a: [
        // profiles/capacity.ts:9-17, Kullanım Koşulları §4
        'Ücretsiz hesapta **kendi profiliniz dahil 5 profil** kaydedebilirsiniz. Sildiğiniz profiller sınırdan düşer; bir profilin bilgilerini düzenlemek yeni hak kullanmaz.',
      ] },
      { id: 'premium-kisi', q: 'Premium hesapta kaç kişi ekleyebilirim?', keys: 'profil sınırı limit 20', a: [
        // capacity.ts:9-17, routes.ts:279-308
        'Premium\'da **kendi profiliniz dahil 20 profil** kaydedebilirsiniz; sınır üç planda da aynıdır.',
        'Premium sona ererse hiçbir profil silinmez. 5\'i aşan profiller pasif olur: görüntüleyebilir, düzenleyebilir ve silebilirsiniz ama bunlarla yeni analiz yapılamaz. Hangi 5 profilin etkin kalacağını "Aktif profillerimi seç" adımıyla siz belirlersiniz.',
      ] },
      { id: 'kisi-duzenle', q: 'Kayıtlı kişilerimi nasıl düzenleyebilirim?', keys: 'doğum bilgisi değiştir güncelle', a: [
        // profil/[id].tsx:120-127, routes.ts:211-255
        '**Profil** bölümünde kişiyi açıp **Doğum bilgilerini düzenle** adımını kullanın. Düzenleme ücretsizdir ve yeni profil hakkı kullanmaz.',
        'Bir yakınınızın doğum tarihi, saati ya da yeri değişirse o kişiden yeniden onay istenir; yalnız adın değişmesi onay gerektirmez.',
      ] },
      { id: 'kisi-sil', q: 'Kayıtlı kişilerimi nasıl silebilirim?', keys: 'profil sil kaldır', a: [
        "Profil bölümünde kişiyi açın, **Profili sil** ve ardından **Evet, profili sil** adımlarını seçin. Silinen profil geri getirilemez ve profil sınırınızdan düşer. Profil silindiğinde doğum bilgileri aktif sistemlerden kaldırılır. Yedekleme ve yasal saklama süreçleri Gizlilik Politikası'nda belirtilen esaslara göre yürütülür.",
      ] },
      { id: 'yakin-onay', q: 'Yakınım için eklediğim profil neden "onay bekliyor"?', keys: 'açık rıza onay bağlantısı yakın', a: [
        // profiles/consent.ts:8-20, Gizlilik §4
        'Başka bir kişinin doğum bilgileri, o kişinin açık rızası alınana kadar hiçbir hesaplamada kullanılmaz. Uygulamadaki **Onay bağlantısını gönder** adımıyla aldığınız bağlantıyı kişiye siz iletirsiniz; bağlantı 7 gün geçerlidir.',
        'Kişi reddederse bilgiler hemen silinir; 14 gün içinde onaylanmayan profil kendiliğinden silinir. Ayrıntılar [Gizlilik Politikası](/gizlilik) 4. maddededir.',
      ] },
    ],
  },
  {
    id: 'premium', title: 'Premium ve Abonelik', icon: 'crown',
    items: [
      { id: 'premium-avantaj', q: 'Premium üyeliğin avantajları nelerdir?', keys: 'özellik ayrıcalık', a: [
        // mobile/src/legal/premium-terms.ts:105-115, pre-contract.ts:56-66
        'Premium ile şunlar açılır: doğum haritasında açı tablosu, gelişmiş menüler, ev sistemi seçimi ve ayrıntılı yorum; transitlerde diğer tarihler ve 30/90 günlük takvim; sinastrinin tam sürümü, kompozit ve Davison haritaları; Solar Return; İlerletilmiş Haritaların, Ay Dönüşünün ve Astrokartografinin tam sürümü; günlük astrolojide Duygusal Dünyam, önemli etkiler, zaman akışı ve diğer günler; tarotta tüm açılımlar; rune\'da tüm açılımlar; numerolojinin tamamı; PDF raporları ve 20 profil.',
      ] },
      { id: 'ucretsiz-premium-fark', q: 'Ücretsiz ve Premium üyelik arasındaki farklar nelerdir?', keys: 'ücretsiz bedava fark karşılaştırma', a: [
        // premium-terms.ts:117 ALWAYS_FREE
        '**Ücretsiz:** burçlar, günlük gökyüzü, bugünün kişisel yorumu, aşk ve kariyer yorumları, doğum haritasında temel yerleşimler ve kısa yorum, tarotta 1 ve 3 kartlık açılımlar, Günün Rune\'u ve Günün Enerjisi, 5 profil.',
        '**Premium:** ücretsiz özelliklere ek olarak bir önceki sorudaki bütün içerikler, PDF raporları ve 20 profil.',
      ] },
      { id: 'premium-satin-al', q: 'Premium üyeliği nasıl satın alabilirim?', keys: 'satın al fiyat ücret plan aylık yıllık deneme', a: [
        // pre-contract.ts:80-98, store.web.ts
        'Premium, uygulamadaki **Premium** ekranından satın alınır; ödeme App Store ya da Google Play hesabınızla yapılır. Planlar: aylık, 6 aylık ve yıllık. Güncel fiyat satın alma ekranında gösterilir. İlk kez abone olanlar için aylık planda 3 günlük, 6 aylık ve yıllık planlarda 7 günlük ücretsiz deneme sunulur; uygunluğu mağaza belirler.',
        'Web sitesinden satın alma yapılmaz. Ayrıntılar [Ön Bilgilendirme Formu](/on-bilgilendirme) 3 ve 4. maddelerdedir.',
      ] },
      { id: 'abonelik-iptal', q: 'Aboneliğimi nasıl iptal edebilirim?', keys: 'iptal sonlandır durdur', a: [
        // pre-contract.ts:97-110, abonelik.tsx:62-67
        'Abonelik, satın aldığınız mağazadan iptal edilir. **iPhone:** Ayarlar › Apple hesabınız › Abonelikler. **Android:** Google Play › Profil › Ödemeler ve abonelikler › Abonelikler. Uygulamadaki **Aboneliğimi yönet** düğmesi de sizi bu sayfaya götürür.',
        'Ücretsiz denemenin ücretli döneme geçmesini istemiyorsanız iPhone\'da denemenin bitiminden en az 24 saat önce iptal edin. Aşağıdaki [Premium Abonelik Yönetimi](#abonelik) bölümünde resmi mağaza bağlantıları bulunur.',
      ] },
      { id: 'otomatik-yenileme', q: 'Aboneliğim otomatik olarak yenilenir mi?', keys: 'yenileme otomatik ödeme', a: [
        // pre-contract §5.1
        'Evet. Abonelik, iptal edilmedikçe her dönemin sonunda mağaza tarafından otomatik olarak yenilenir. İptal ettiğinizde Premium, ödenmiş dönemin sonuna kadar devam eder. Koşullar [Ön Bilgilendirme Formu](/on-bilgilendirme) 5. maddededir.',
      ] },
      { id: 'geri-yukle', q: 'Satın aldığım üyeliği nasıl geri yükleyebilirim?', keys: 'geri yükle restore yeni telefon', a: [
        // premium.tsx:251, abonelik.tsx:71-77
        'Uygulamada **Premium** ya da **Abonelik yönetimi** ekranındaki **Satın almaları geri yükle** düğmesini kullanın. Cihazda, satın alma yaptığınız App Store ya da Google Play hesabının açık olması gerekir. Geri yükleme yalnız telefon uygulamasında yapılır.',
      ] },
      { id: 'iade', q: 'İade talebinde nasıl bulunabilirim?', keys: 'iade para geri cayma fesih', a: [
        // abonelik.tsx (İade İşlemleri, Yasal Başvuru ve Destek), basvuru.tsx, pre-contract §5-7
        // Abonelik yönetimi revizyonu 04.12.2026 §6–§8
        'App Store veya Google Play üzerinden yaptığınız satın almalar için standart iade talebini mağazanın resmi iade sisteminden oluşturabilirsiniz: App Store için [reportaproblem.apple.com](https://reportaproblem.apple.com), Google Play için [Google Play iade sayfası](https://support.google.com/googleplay/workflow/9813244).',
        'Cayma, yasal fesih, kullanılmayan abonelik süresine ilişkin iade, ayıplı hizmet ve diğer tüketici haklarınız için [Yasal Başvuru ve Destek](#yasal-basvuru) bölümünden ya da uygulamadaki **Abonelik Yönetimi → Yasal Başvuru ve Destek** ekranından başvurabilirsiniz. Mağazanın iadeyi reddetmiş olması gerekmez; Premium şartı aranmaz ve başvuru Premium üyeliğinizi kapatmaz. Koşullar: [Kullanım Koşulları](/kosullar) 8–9. maddeler ve [Ön Bilgilendirme Formu](/on-bilgilendirme) 5–7. maddeler.',
      ] },
      { id: 'uygulama-silme-abonelik', q: 'Uygulamayı silersem aboneliğim iptal olur mu?', keys: 'uygulama sil kaldır abonelik', a: [
        // pre-contract §5.4, abonelik.tsx:67
        '**Hayır.** Uygulamayı silmek, oturumu kapatmak ya da hesabınızı silmek mağaza üzerinden başlatılmış aboneliği iptal etmez. Ücretlendirmenin durması için aboneliği satın aldığınız mağazadan iptal edin.',
      ] },
      { id: 'premium-web', q: 'Premium üyeliğimi web sitesinde kullanabilir miyim?', keys: 'web site premium geçerli', a: [
        // entitlements.ts:21-31, store.web.ts
        'Evet. Premium hesabınıza tanımlıdır; aynı hesapla web sitesine giriş yaptığınızda Premium özellikleri web\'de de açıktır. Satın alma ve geri yükleme ise yalnız telefon uygulamasında yapılır.',
      ] },
    ],
  },
  {
    id: 'astroloji', title: 'Astroloji ve Hesaplamalar', icon: 'orbit',
    items: [
      { id: 'dogum-haritasi', q: 'Doğum haritası nedir?', keys: 'natal harita', a: [
        'Doğum haritası, doğduğunuz an ve yerde gökyüzünün görünümüdür: gezegenlerin burçlardaki ve evlerdeki konumları ile aralarındaki açılar. Uygulamada temel yerleşimler ve kısa yorum ücretsizdir; açı tablosu, ev sistemi seçimi ve ayrıntılı yorum Premium\'dadır.',
      ] },
      { id: 'saat-bilinmiyor', q: 'Doğum saatimi bilmiyorsam ne yapmalıyım?', keys: 'doğum saati bilinmiyor yaklaşık', a: [
        // natal.ts:94-101, validation.ts:8
        'Profilde doğum saatinin doğruluğunu **bilinmiyor** olarak seçin. Hesaplama yerel öğle saatine göre yapılır ve Ay\'ın konumu yaklaşık olur; yükselen burç, MC ve evler hesaplanmaz, ekranda uyarı gösterilir. Saati kabaca biliyorsanız **yaklaşık** seçeneğini kullanabilirsiniz.',
      ] },
      { id: 'yukselen', q: 'Yükselen burç nasıl hesaplanır?', keys: 'yükselen ascendant asc', a: [
        // swiss.ts:171-176, local-time.ts
        'Yükselen burç, doğum anının saat dilimine göre evrensel saate çevrilmesi ve doğum yerinin enlem-boylamı kullanılarak ev hesabından bulunur. Tarihsel yaz saati uygulamaları dikkate alınır. Doğum saatindeki birkaç dakikalık fark yükseleni değiştirebileceğinden doğru saat önemlidir.',
      ] },
      { id: 'transit', q: 'Transit analizi nedir?', keys: 'transit güncel gezegen', a: [
        'Transit analizi, bugün ya da seçtiğiniz tarihte gökyüzündeki gezegenlerin doğum haritanızla yaptığı açıları inceler. Profilinize yaşadığınız şehri eklediyseniz ev konumları o şehre göre hesaplanır. Diğer tarihler ve 30/90 günlük takvim Premium\'dadır.',
      ] },
      { id: 'sinastri', q: 'Sinastri analizi nedir?', keys: 'ilişki uyum karşılaştırma kompozit davison', a: [
        'Sinastri, iki kişinin doğum haritalarının karşılaştırılmasıdır ve ilişkideki etkileşim temalarını gösterir. Tam sürüm ve kompozit harita Premium\'dadır; Davison haritasının kısa sonucu ücretsizdir. Karşı taraf için kaydettiğiniz profilin, o kişinin onayıyla etkinleşmiş olması gerekir.',
      ] },
      { id: 'solar-return', q: 'Solar Return nedir?', keys: 'güneş dönüşü yıllık', a: [
        'Solar Return, Güneş\'in her yıl doğum anınızdaki konumuna döndüğü an için çıkarılan haritadır ve o yılın öne çıkan temalarını yorumlar. Premium\'dadır.',
      ] },
      { id: 'progresyon', q: 'Progresyon haritası nedir?', keys: 'ilerletilmiş harita progresyon', a: [
        'Progresyon (İlerletilmiş Haritalar), doğum haritasının zaman içinde sembolik olarak ilerletilmesiyle iç gelişim ve olgunlaşma temalarını inceler. Tam sürüm Premium\'dadır.',
      ] },
      { id: 'rektifikasyon', q: 'Rektifikasyon nedir?', keys: 'rektifikasyon doğum saati düzeltme', a: [
        // K124 (01.12.2026), migration 0038
        'Rektifikasyon, doğum saatinin yaşam olaylarından yola çıkarak düzeltilmesi için kullanılan bir astroloji yöntemidir. **Poseidon Astro\'da rektifikasyon hizmeti sunulmamaktadır.**',
      ] },
      { id: 'rektifikasyon-basvuru', q: 'Rektifikasyon başvurusu nasıl yapılır?', keys: 'rektifikasyon başvuru', a: [
        'Poseidon Astro şu anda rektifikasyon başvurusu almamaktadır. Doğum saatinizi bilmiyorsanız yukarıdaki "Doğum saatimi bilmiyorsam ne yapmalıyım?" sorusuna bakabilirsiniz.',
      ] },
      { id: 'gezegen-konum', q: 'Gezegen konumları nasıl hesaplanmaktadır?', keys: 'efemeris swiss ephemeris hassasiyet', a: [
        // swiss.ts:60,141; kaynak-kodu sayfası
        'Gezegen konumları sunucumuzda, astronomik hesaplarda yaygın kullanılan **Swiss Ephemeris** kütüphanesiyle (© Astrodienst AG) hesaplanır. Doğum yerinin saat dilimi ve tarihsel yaz saati uygulamaları zaman dilimi veritabanından alınır.',
      ] },
      { id: 'yontemler', q: 'Astrolojik hesaplamalarda hangi yöntemler kullanılmaktadır?', keys: 'ev sistemi placidus koch tropikal yöntem', a: [
        // swiss.ts:77-81, calc-settings.ts:14-28
        'Tropikal zodyak kullanılır. Varsayılan ev sistemi **Placidus**\'tur; Premium\'da Koch, Eşit Ev, Tam Burç (Whole Sign), Porphyry, Regiomontanus ve Campanus da seçilebilir. Kutup bölgelerinde Placidus ya da Koch hesaplanamazsa Porphyry kullanılır.',
        'Ay düğümü için gerçek ya da ortalama düğüm, yöneticiler için modern ya da geleneksel sistem seçilebilir (varsayılanlar: gerçek düğüm, modern yöneticiler).',
      ] },
      { id: 'pdf', q: 'PDF astroloji raporlarını nasıl indirebilirim?', keys: 'pdf rapor indir yazdır', a: [
        // print-html.ts:11-39, Gizlilik §8
        'PDF raporları doğum haritası, Solar Return, İlerletilmiş Haritalar, tarot ve rune ekranlarında bulunur ve Premium\'dadır. Telefonda A4 PDF oluşturulur ve kaydetme, paylaşma ya da yazdırma menüsü açılır. Web sitesinde tarayıcının yazdırma penceresi açılır; burada "PDF olarak kaydet" seçeneğini kullanın.',
        'Raporlar cihazınızda oluşturulur, sunucuda saklanmaz.',
      ] },
      { id: 'tarot-rune-numeroloji', q: 'Tarot, rune ve numeroloji modülleri nasıl kullanılır?', keys: 'tarot rune numeroloji kart açılım', a: [
        'Tarotta açılımı seçip kartlarınızı çekersiniz; 1 ve 3 kartlık açılımlar ücretsiz, diğerleri Premium\'dadır. Rune\'da Günün Rune\'u ve Günün Enerjisi ücretsiz, diğer açılımlar Premium\'dadır. Numeroloji (Vedik numeroloji dahil) Premium\'dadır ve profil bilgilerinizle hesaplanır.',
        'Bu yorumlar sembolik ve kişisel farkındalık amaçlıdır; kesin tahmin ya da garanti içermez.',
      ] },
    ],
  },
  {
    id: 'teknik', title: 'Teknik Destek', icon: 'tool',
    items: [
      { id: 'internetsiz', q: 'Poseidon Astro internet bağlantısı olmadan çalışır mı?', keys: 'çevrimdışı offline internet', a: [
        // pre-contract §2, client.ts:54
        'Hayır. Hesaplamalar sunucuda yapıldığı için internet bağlantısı gerekir. "Sunucuya ulaşılamadı" uyarısını görürseniz bağlantınızı kontrol edip yeniden deneyin.',
      ] },
      { id: 'giris-yapamiyorum', q: 'Uygulamaya giriş yapamıyorum, ne yapmalıyım?', keys: 'giriş kod gelmiyor kilit', a: [
        // email-codes.ts, routes.ts web
        'Kodu gereksiz/spam klasöründe arayın; kod 10 dakika geçerlidir ve en son istenen kod kullanılmalıdır. 15 dakika içinde en çok 3 kod istenebilir; çok sayıda yanlış denemede giriş güvenlik için 1 saat (tekrarında 24 saat) kapanır.',
        'Web sitesinde yalnız uygulamada açılmış bir hesapla giriş yapılabilir. Sorun sürerse kullandığınız platformu belirterek destek talebi oluşturun.',
      ] },
      { id: 'harita-gorunmuyor', q: 'Haritam görüntülenmiyor, ne yapmalıyım?', keys: 'harita açılmıyor boş ekran', a: [
        'İnternet bağlantınızı kontrol edin ve uygulamanın güncel sürümünü kullandığınızdan emin olun. Yakınınız için eklediğiniz profil "onay bekliyor" durumundaysa ya da Premium bittiği için pasifse o profille analiz yapılamaz.',
        'Sorun sürerse destek talebinde platformu, uygulama sürümünü ve sorunun görüldüğü ekranı belirtin.',
      ] },
      { id: 'hesaplama-hatasi', q: 'Hesaplama sırasında hata alıyorum, ne yapmalıyım?', keys: 'hata hesaplama yaz saati', a: [
        // local-time.ts: belirsiz/var olmayan yerel saat uyarısı
        'Doğum tarihi, saati ve yerinin doğru girildiğini kontrol edin; doğum yerini listeden seçin. Doğum saati yaz saati geçişine denk geliyorsa (o saat iki kez yaşanmış ya da hiç yaşanmamış olabilir) uygulama bunu ayrıca belirtir. Hata sürerse ekrandaki mesajı aynen yazarak destek talebi oluşturun.',
      ] },
      { id: 'dogum-bilgisi-guncelle', q: 'Doğum bilgilerimi nasıl güncelleyebilirim?', keys: 'doğum bilgisi düzelt güncelle', a: [
        // routes.ts:211-255
        'Profil bölümünde kendi profilinizi açıp **Doğum bilgilerini düzenle** adımını kullanın. Kendi profiliniz için onay gerekmez; düzenleme ücretsizdir ve yeni profil hakkı kullanmaz.',
      ] },
      { id: 'talepte-bilgi', q: 'Teknik destek talebinde hangi bilgileri paylaşmalıyım?', keys: 'destek talebi bilgi sürüm cihaz', a: [
        'Kullandığınız platformu (web, iOS, Android), uygulama sürümünü (Profil › Hakkında ekranında görünür), cihaz modelini, sorunun hangi ekranda ve ne yaptığınızda oluştuğunu ve varsa hata mesajını yazın.',
        'Şifre, ödeme kartı ya da kimlik bilgisi paylaşmayın; sorunun çözümü için gerekmedikçe doğum bilgilerinizi yazmayın.',
      ] },
      { id: 'talep-takip', q: 'Destek talebimi nasıl takip ederim?', keys: 'talep numarası takip PA', a: [
        'Talebiniz alındığında size bir talep numarası (ör. PA-2026-000001) verilir. Giriş yapmışsanız taleplerinizi bu sayfadaki **Taleplerim** bölümünde görürsünüz. Giriş yapmadan oluşturduğunuz talebi, e-postanıza gönderilen kişisel takip bağlantısıyla görüntüleyebilirsiniz; talep numarası tek başına içeriği göstermez.',
      ] },
    ],
  },
  {
    id: 'gizlilik', title: 'Gizlilik ve Kullanıcı Hakları', icon: 'shield',
    items: [
      { id: 'veri-koruma', q: 'Kişisel verilerim nasıl korunmaktadır?', keys: 'güvenlik veri koruma şifreleme', a: [
        // Gizlilik §2, §10; sessions.ts (yalnız özet saklanır)
        'Uygulama ile sunucu arasındaki bütün bağlantılar şifrelidir. Oturum anahtarlarının yalnız özetleri saklanır. Uygulamada ve web sitesinde reklam ya da izleme (analiz) aracı yoktur.',
        'Hangi verilerin hangi amaçla ve ne kadar süre işlendiği [Gizlilik Politikası ve KVKK Aydınlatma Metni](/gizlilik)\'nde açıklanmıştır.',
      ] },
      { id: 'veri-kopyasi', q: 'Kişisel verilerimin bir kopyasını nasıl talep edebilirim?', keys: 'veri indir kopya dışa aktar', a: [
        // privacy/routes.ts:91-148, hesap.tsx:84-88
        'Uygulamada ya da web sitesinde giriş yaptıktan sonra **Profil › Hesap ve veriler › Verilerimi indir** adımıyla verilerinizin kopyasını hemen indirebilirsiniz.',
        'Diğer başvurular için hesabınızda kayıtlı e-posta adresinizden destek@poseidonastro.com adresine yazabilirsiniz.',
      ] },
      { id: 'hesap-sil', q: 'Hesabımı nasıl silebilirim?', keys: 'hesap silme kapat', a: [
        // hesap.tsx:91-112, account-deletion-page.ts
        'Uygulamada **Profil › Hesap ve veriler › Hesabımı sil** adımını kullanın. Uygulama yüklü değilse [hesap silme sayfasından](/hesap-silme) e-posta koduyla doğrulama yaparak hesabınızı silebilirsiniz.',
        'Hesap silindiğinde verileriniz silinir; yedeklerdeki kopyalar ve yasal olarak saklanması gereken kayıtlar Gizlilik Politikası 7. maddedeki süreler sonunda silinir.',
      ] },
      { id: 'kvkk-basvuru', q: 'KVKK kapsamında nasıl başvuru yapabilirim?', keys: 'kvkk başvuru hak madde 11', a: [
        // Gizlilik §9
        'Veri kopyası ve hesap silme işlemlerini uygulamadan ya da hesap silme sayfasından yapabilirsiniz. Diğer başvurularınızı, kimliğinizin doğrulanabilmesi için hesabınızda kayıtlı e-posta adresinizden destek@poseidonastro.com adresine gönderebilirsiniz. Başvurular en geç 30 gün içinde ücretsiz sonuçlandırılır.',
        'Ayrıntılar [Gizlilik Politikası](/gizlilik) 9. maddededir.',
      ] },
      { id: 'hesap-sil-abonelik', q: 'Hesap silme işlemi aboneliğimi de iptal eder mi?', keys: 'hesap silme abonelik iptal', a: [
        // hesap.tsx:96-99, account-deletion-page.ts:44-45
        '**Hayır.** Hesabı silmek mağaza aboneliğini kendiliğinden iptal etmez ve ücretlendirme mağazada sürer. Hesabınızı silmeden önce aboneliğinizi satın aldığınız mağazadan iptal edin. Abonelik yeni bir hesaba aktarılamaz.',
      ] },
    ],
  },
];

/** Aramada SSS dışında bulunacak kısa yardım konuları (modül kullanımı, sayfa bölümleri). */
export const HELP_TOPICS: ReadonlyArray<{ readonly title: string; readonly text: string; readonly href: string; readonly group: string }> = [
  { title: 'Günlük astroloji', text: 'Günlük gökyüzü, bugünün kişisel yorumu ve bu haftanın kısa sonucu ücretsiz; haftanın tamamı, aylık yorum, Duygusal Dünyam, önemli etkiler ve diğer günler Premium.', href: '/modul/gunluk', group: 'Astroloji modülleri' },
  { title: 'Yıl yorumu', text: 'Takvim yılının doğum haritanıza göre yorumu (kasım ve aralıkta gelecek yıl). Kısa sonuç, paylaşım ve gökyüzü tarihleri ücretsiz; aşk, kariyer ve duygular, ay ay yorum ve başka yıllar Premium.', href: '/modul/yil', group: 'Astroloji modülleri' },
  { title: 'Ay Dönüşü', text: 'Ay\'ın doğumdaki yerine döndüğü günden başlayan yaklaşık dört haftalık dönem. Doğum saati gerekir. İçinde bulunduğunuz dönemin kısa sonucu ücretsiz, kalanı Premium.', href: '/modul/ay-donusu', group: 'Astroloji modülleri' },
  { title: 'Astrokartografi', text: 'Gezegen hatlarınızı gerçek dünya haritasında gösterir: hangi şehirde hangi konu öne çıkabilir? Doğum saati gerekir. Güneş, Ay, Venüs ve Jüpiter hatları ile şehir arama ücretsiz; bütün hatlar, ayrıntılı analiz, karşılaştırma, öneriler, relokasyon haritası ve PDF Premium.', href: '/modul/sehir-haritasi', group: 'Astroloji modülleri' },
  { title: 'Astroloji dersleri', text: 'Keşfet sekmesindeki Astrolojiyi Öğrenin bölümünde hiç bilmeyenler için on kısa ders var; tamamı ücretsizdir.', href: '/modul/dersler', group: 'Astroloji modülleri' },
  { title: 'Burç yorumları', text: 'Burçlar bölümü herkese ücretsizdir.', href: '/modul/burclar', group: 'Astroloji modülleri' },
  { title: 'Ay takvimi ve gezegen saatleri', text: 'Ay evreleri ve gezegen saatleri Güncel Astroloji bölümündedir.', href: '/modul/ay-takvimi', group: 'Astroloji modülleri' },
  { title: 'Astroloji sözlüğü', text: 'Astroloji terimlerinin açıklamaları.', href: '/modul/sozluk', group: 'Astroloji modülleri' },
  { title: 'Premium abonelik yönetimi', text: 'App Store ve Google Play abonelik yönetimi, iptal ve iade bağlantıları.', href: '#abonelik', group: 'Premium ve abonelik' },
  { title: 'İade işlemleri', text: 'App Store ve Google Play iade talebi, mağaza iadesi, para iadesi.', href: '#iade-islemleri', group: 'Premium ve abonelik' },
  { title: 'Yasal başvuru ve destek', text: 'Cayma hakkı, yasal fesih, kullanılmayan abonelik süresi iadesi, ayıplı hizmet, tüketici hakları başvurusu.', href: '#yasal-basvuru', group: 'Premium ve abonelik' },
  { title: 'Hesap ve kişisel veriler', text: 'Profil yönetimi, veri kopyası, KVKK başvurusu ve hesap silme.', href: '#hesap-veri', group: 'Hesap işlemleri' },
  { title: 'Yasal bilgilendirmeler', text: 'Gizlilik politikası, KVKK aydınlatma metni, kullanım koşulları, ön bilgilendirme formu.', href: '#yasal', group: 'Gizlilik ve kişisel veri' },
  { title: 'Destek talebi oluştur', text: 'Teknik sorun, ödeme, hesap ve öneriler için destek ekibine yazın.', href: '#talep', group: 'Teknik destek' },
];
