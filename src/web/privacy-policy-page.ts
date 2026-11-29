import type { FastifyInstance } from 'fastify';

/**
 * Gizlilik politikası web sayfası (Google Play "gizlilik politikası adresi" şartı; F4-02).
 * TASLAK (27.11.2026, kullanıcı onayıyla kapalı test için yayımlandı): avukatın hazırlayacağı nihai metin (H-11) gelince
 * bu sayfa değişir ve sürüm tarihi güncellenir. İçerik, F4-02 veri güvenliği tablosundaki koddan çıkarılmış bilgilere dayanır
 * (docs/magaza/magaza-hazirlik-f402.html). Sayfada betik yoktur; stil hesap silme sayfasınınkiyle aynıdır.
 */

export const PRIVACY_POLICY_VERSION = 'taslak-1 · 27.11.2026';

const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const HTML = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poseidon Astro · Gizlilik politikası</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · Gizlilik politikası</h1>
  <p>Sürüm: ${PRIVACY_POLICY_VERSION}. Bu metin taslaktır; uygulamanın kapalı test döneminde geçerlidir ve hukuki inceleme sonrasında güncellenecektir. Değişiklikler bu sayfada yayımlanır.</p>

  <section>
    <h2>Kapsam ve iletişim</h2>
    <p>Bu politika, Poseidon Astro mobil uygulaması ve sunucusunda işlenen kişisel verileri açıklar. Sorularınız ve 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) kapsamındaki başvurularınız için: <strong>destek@poseidonastro.com</strong>.</p>
  </section>

  <section>
    <h2>Topladığımız veriler ve amaçları</h2>
    <ul>
      <li><strong>E-posta adresi ve giriş bilgileri</strong> (e-posta kodu, Google veya Apple ile giriş): hesabınızı oluşturmak ve oturum açmak.</li>
      <li><strong>Doğum bilgileri</strong> (tarih, saat, doğum yeri) ve isteğe bağlı <strong>yaşadığınız şehir</strong>: kendiniz ve eklediğiniz yakınlarınız için astrolojik hesaplamalar. Şehir, listeden sizin seçtiğiniz yerdir; cihazınızın konumu kullanılmaz.</li>
      <li><strong>Rektifikasyon olay tarihleri</strong> (olay türü ve tarihi): doğum saati tahmini.</li>
      <li><strong>Premium abonelik ve satın alma kayıtları</strong>: Premium hakkınızı açmak, yenileme ve iade taleplerini yürütmek. Ödeme bilgileriniz Google Play veya App Store'da kalır; biz kart bilgisi görmeyiz.</li>
      <li><strong>Onay kayıtları</strong> (hangi metni ne zaman onayladığınız): yasal yükümlülüklerimiz.</li>
      <li><strong>Bildirim jetonu</strong> (bildirimlere izin verirseniz): uygulama bildirimleri göndermek.</li>
      <li><strong>IP adresi</strong>: kötüye kullanımı önlemek için istek sınırlamasında kısa süreli kullanılır; sunucu günlükleri boyutla sınırlıdır ve eskileri silinir.</li>
    </ul>
    <p>Tarot ve rune sorularınız yalnızca o anki yorum için işlenir; saklanmaz. Uygulamada reklam, reklam kimliği, analiz veya izleme aracı yoktur. Verileriniz satılmaz ve reklam amacıyla paylaşılmaz.</p>
  </section>

  <section>
    <h2>Hizmet sağlayıcılar ve yurt dışı aktarım</h2>
    <ul>
      <li><strong>Sunucu barındırma:</strong> Hetzner Online GmbH, veriler Almanya'daki veri merkezinde tutulur.</li>
      <li><strong>E-posta gönderimi:</strong> Resend (ABD); giriş kodu e-postası ve Premium satın alma doğrulandığında kabul ettiğiniz sözleşme metinlerinin kopyası için e-posta adresiniz.</li>
      <li><strong>Bildirim gönderimi:</strong> Expo (ABD) ve cihazınızın bildirim hizmeti (Google veya Apple); bildirim jetonu ve bildirim metni.</li>
      <li><strong>Giriş ve ödeme:</strong> Google ve Apple; kendi hesaplarınızla giriş ve mağaza satın almalarının doğrulanması.</li>
    </ul>
    <!-- Revizyon §6: aktarım güvenceleri doğrulanmadan uyumluluk iddia edilmez (veri envanteri bulgu 1). Metin avukat onayı bekliyor. -->
    <p>Yurt dışına aktarımın KVKK'nın 9. maddesi kapsamındaki dayanağı ve güvenceleri hukuki değerlendirme aşamasındadır; bu bölüm kesinleşmiş metin değildir.</p>
  </section>

  <section>
    <h2>Güvenlik ve saklama süresi</h2>
    <p>Uygulama ile sunucu arasındaki bütün bağlantılar şifrelidir (HTTPS). Verileriniz hesabınız açık olduğu sürece saklanır. Hesabınızı sildiğinizde bütün verileriniz kalıcı olarak silinir; yalnızca silme işleminin yapıldığını gösteren asgari bir kayıt ve onay geçmişinin özeti yasal yükümlülükler için 3 yıl saklanır (e-posta adresinizi açık hâliyle içermez).</p>
  </section>

  <section>
    <h2>Haklarınız</h2>
    <p>KVKK'nın 11. maddesi kapsamında verilerinizin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltme, silme ve itiraz haklarına sahipsiniz. Uygulamada <strong>Profil → Hesap ve veriler</strong> bölümünden verilerinizin bir kopyasını indirebilir ve hesabınızı silebilirsiniz. Uygulama yüklü değilse hesabınızı <a href="/hesap-silme" style="color:var(--gold)">hesap silme sayfasından</a> silebilirsiniz. Diğer talepleriniz için destek@poseidonastro.com adresine yazabilirsiniz.</p>
  </section>

  <section>
    <h2>Yaş sınırı</h2>
    <p>Poseidon Astro 18 yaş ve üzeri kullanıcılar için tasarlanmıştır; çocuklara yönelik değildir.</p>
  </section>

  <section>
    <h2>Yorumlar hakkında</h2>
    <p>Astrolojik, numerolojik ve sembolik yorumlar kişisel farkındalık içindir; bilimsel bir sonuç, kesin tahmin ya da garanti içermez ve sağlık, hukuk veya finans konularında uzman görüşünün yerini tutmaz.</p>
  </section>
</main>
</body>
</html>`;

export function registerPrivacyPolicyPage(app: FastifyInstance): void {
  app.get('/gizlilik', async (_request, reply) =>
    reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(HTML));
}
