import type { FastifyInstance, FastifyReply } from 'fastify';

/**
 * Destek ve tanıtım sayfası (GET /destek ve www kök adresi /; 01.12.2026). App Store "Destek URL'si" zorunludur ve
 * iletişim bilgisi içermelidir. Sayfada betik yoktur; yalnız ortak stil (/hesap-silme.css) kullanılır.
 * Kaynak terimleri (ders/kaynak) ve gerçek kişi verisi yoktur.
 */
const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.poseidonastro.app';

export const SUPPORT_HTML = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poseidon Astro · Destek</title>
<meta name="description" content="Poseidon Astro: doğum haritası, günlük astroloji, tarot, rune ve numeroloji. Destek ve iletişim.">
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro</h1>
  <p>Poseidon Astro, gökyüzünü hassas astronomik hesaplarla ve sade bir Türkçeyle anlatan bir astroloji uygulamasıdır:
  doğum haritası, günlük astroloji, transit, sinastri, solar return, ilerletilmiş harita, tarot, rune, numeroloji ve burçlar.</p>
  <p><a href="${PLAY_URL}" rel="noopener noreferrer">Google Play'de Poseidon Astro</a> · App Store sürümü yakında.</p>

  <h2>Destek</h2>
  <p>Sorularınız, öneri ve sorun bildirimleriniz için: <strong>destek@poseidonastro.com</strong>. İletinizde kullandığınız
  cihazı (Android veya iPhone) ve uygulama sürümünü yazarsanız daha hızlı yardımcı olabiliriz.</p>

  <h2>Abonelik</h2>
  <p>Premium aboneliğinizi Google Play veya App Store hesabınızın abonelikler bölümünden yönetebilir ve iptal edebilirsiniz
  (uygulamada: Premium &gt; Abonelik yönetimi ve iade). Uygulamayı silmek aboneliği tek başına iptal etmez.
  Fesih ve iade başvurusu için destek e-postasını veya mağazanın iade sayfasını kullanabilirsiniz.</p>

  <h2>Hesap ve veriler</h2>
  <p>Hesabınızı ve bütün verilerinizi uygulama içinden (Profil &gt; Hesap ve veriler) ya da
  <a href="/hesap-silme">hesap silme sayfasından</a> kalıcı olarak silebilirsiniz.</p>

  <p><a href="/gizlilik">Gizlilik Politikası ve KVKK Aydınlatma Metni</a> · <a href="/kosullar">Kullanım Koşulları</a> ·
  <a href="/on-bilgilendirme">Ön Bilgilendirme Formu</a> · <a href="/kaynak-kodu">Kaynak kodu</a></p>
  <p>Astrolojik, numerolojik ve sembolik yorumlar kişisel farkındalık içindir; kesin tahmin veya garanti içermez.</p>
</main>
</body>
</html>`;

export function registerSupportPage(app: FastifyInstance): void {
  const send = async (_request: unknown, reply: FastifyReply) =>
    reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(SUPPORT_HTML);
  app.get('/destek', send);
}
