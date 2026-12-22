import type { FastifyInstance, FastifyReply } from 'fastify';

import { DELETE_CONFIRMATION } from '../privacy/routes.ts';

/**
 * Hesap silme web sayfası (F4-02; Google Play "hesap silme bağlantısı" şartı: uygulamayı yüklemeden erişilebilir).
 * Akış: e-posta → giriş kodu (/v1/auth/email/request) → /v1/auth/email/verify-existing (YALNIZ mevcut hesap; giriş kimlikleri
 * üzerinden e-posta, Google veya Apple hesabıyla eşleşir; bulunamazsa yeni hesap AÇILMAZ — denetim 29.11.2026, bulgu 3) →
 * onay metni → DELETE /v1/me. Uygulama içindeki silme ile aynı uç noktayı kullanır; ayrı bir silme yolu yoktur.
 * Apple "e-postamı gizle" (gizli aktarma adresi) kullanıcıları uygulama içinden silmeye yönlendirilir.
 * Güvenlik: sayfaya özel içerik güvenliği politikası (yalnızca kendi betiği ve stili, yalnızca aynı kökene istek);
 * oturum belirteci yalnızca sayfa belleğinde tutulur, saklanmaz.
 *
 * Avukat cevabı (22.12.2026) m.4: "kalıcı olarak silinir" ifadesi kaldırıldı; yerine avukatın kalıbı (aktif sistemlerden
 * kaldırılır; yedeklerdeki kopyalar Gizlilik Politikası'ndaki sürede silinir). m.13: İngilizce sayfa (?lang=en) yalnız
 * LEGAL_EN_PUBLISHED açıkken sunulur; kapalıyken (varsayılan) Türkçe sayfa döner. İngilizce metinler TASLAKTIR — hukuki
 * inceleme bekliyor (sayfada gösterilmez).
 */

/** Avukat cevabı m.4.2 cümleleri (aynen). */
export const DELETION_ACTIVE_SYSTEMS_TR = "Silme işlemi gerçekleştirildiğinde ilgili bilgiler aktif sistemlerden kaldırılır. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir.";
export const DELETION_ACTIVE_SYSTEMS_EN = 'When deletion takes place, the data are removed from our active systems. Any copies that may remain in backup systems are deleted within the retention and destruction periods stated in the Privacy Policy.';

export const APPLE_HIDDEN_EMAIL_MESSAGE =
  'Apple ile "E-postamı gizle" seçeneğiyle giriş yaptıysanız hesabınızı bu sayfadan silemezsiniz. Lütfen uygulamada Apple ile giriş ' +
  'yapıp Profil → Hesap ve veriler → Hesabımı sil adımını kullanın.';
export const APPLE_HIDDEN_EMAIL_MESSAGE_EN =
  'If you signed in with Apple using the “Hide My Email” option, you can’t delete your account on this page. Please sign in with Apple ' +
  'in the app and use Profile → Account and data → Delete my account.';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const HTML = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Poseidon Astro · Hesap silme</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · Hesap silme</h1>
  <p>Bu sayfadan Poseidon Astro hesabınızı ve hesabınıza bağlı bütün verileri silebilirsiniz. Aynı işlem uygulamada <strong>Profil → Hesap ve veriler → Hesabımı sil</strong> adımıyla da yapılabilir.</p>

  <section>
    <h2>Silinen veriler</h2>
    <ul>
      <li>Hesap bilgileri (e-posta adresi, giriş yöntemleri ve oturumlar)</li>
      <li>Kendiniz ve yakınlarınız için girdiğiniz doğum profilleri ve rektifikasyon olayları</li>
      <li>Hesaplama ayarları, onay kayıtları, Premium ve iade talebi kayıtları</li>
    </ul>
    <p>${DELETION_ACTIVE_SYSTEMS_TR}</p>
    <h2>Saklanan asgari kayıt</h2>
    <p>Yasal yükümlülükler için yalnızca silme işleminin yapıldığını gösteren asgari bir kayıt ve onay geçmişinin özeti 3 yıl saklanır. Bu kayıt e-posta adresinizi açık hâliyle içermez.</p>
    <h2>Abonelik</h2>
    <p>Hesabı silmek mağaza aboneliğini kendiliğinden iptal etmez. Premium aboneliğiniz varsa yenilenmemesi için Google Play veya App Store hesap ayarlarınızdan aboneliği ayrıca iptal edin.</p>
  </section>

  <section id="adim-eposta">
    <h2>1. E-posta adresiniz</h2>
    <p>Hesabınızda kullandığınız e-posta adresini yazın (Google veya Apple ile giriş yaptıysanız o hesabın e-posta adresi). Bu adrese tek kullanımlık bir kod gönderilir. Bu sayfa yeni hesap açmaz; adresle bağlı bir hesap yoksa size bildirilir.</p>
    <p>Apple ile <strong>E-postamı gizle</strong> seçeneğiyle giriş yaptıysanız hesabınızı uygulamada <strong>Profil → Hesap ve veriler → Hesabımı sil</strong> adımıyla silin.</p>
    <label for="eposta">E-posta</label>
    <input id="eposta" type="email" autocomplete="email" inputmode="email" required>
    <button id="kod-iste" type="button">Kod gönder</button>
  </section>

  <section id="adim-kod" hidden>
    <h2>2. Doğrulama kodu</h2>
    <p>E-postanıza gelen kodu yazın.</p>
    <label for="kod">Kod</label>
    <input id="kod" type="text" inputmode="numeric" autocomplete="one-time-code" required>
    <button id="kod-dogrula" type="button">Doğrula</button>
  </section>

  <section id="adim-onay" hidden>
    <h2>3. Silme onayı</h2>
    <p>Bu işlem geri alınamaz. Onaylamak için aşağıya <strong>${DELETE_CONFIRMATION}</strong> yazın.</p>
    <label for="onay">Onay metni</label>
    <input id="onay" type="text" autocomplete="off" required>
    <button id="sil" type="button" class="tehlike">Hesabımı sil</button>
  </section>

  <p id="durum" role="status" aria-live="polite"></p>
</main>
<script src="/hesap-silme.js"></script>
</body>
</html>`;

const HTML_EN = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Poseidon Astro · Account deletion</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · Account deletion</h1>
  <p>On this page you can delete your Poseidon Astro account and all data linked to your account. You can also do this in the app under <strong>Profile → Account and data → Delete my account</strong>.</p>

  <section>
    <h2>Data that are deleted</h2>
    <ul>
      <li>Account information (email address, sign-in methods, and sessions)</li>
      <li>The birth profiles you entered for yourself and for people close to you, and rectification events</li>
      <li>Calculation settings, consent records, and Premium and refund request records</li>
    </ul>
    <p>${DELETION_ACTIVE_SYSTEMS_EN}</p>
    <h2>Minimal record that is kept</h2>
    <p>To meet legal obligations, only a minimal record showing that the deletion took place and a summary of the consent history are kept for 3 years. This record does not contain your email address in readable form.</p>
    <h2>Subscription</h2>
    <p>Deleting your account does not automatically cancel your store subscription. If you have a Premium subscription, cancel it separately in your Google Play or App Store account settings so that it does not renew.</p>
  </section>

  <section id="adim-eposta">
    <h2>1. Your email address</h2>
    <p>Enter the email address you use for your account (if you signed in with Google or Apple, the email address of that account). A one-time code is sent to this address. This page does not create a new account; if no account is linked to the address, you will be told.</p>
    <p>If you signed in with Apple using <strong>Hide My Email</strong>, delete your account in the app under <strong>Profile → Account and data → Delete my account</strong>.</p>
    <label for="eposta">Email</label>
    <input id="eposta" type="email" autocomplete="email" inputmode="email" required>
    <button id="kod-iste" type="button">Send code</button>
  </section>

  <section id="adim-kod" hidden>
    <h2>2. Verification code</h2>
    <p>Enter the code sent to your email.</p>
    <label for="kod">Code</label>
    <input id="kod" type="text" inputmode="numeric" autocomplete="one-time-code" required>
    <button id="kod-dogrula" type="button">Verify</button>
  </section>

  <section id="adim-onay" hidden>
    <h2>3. Confirm deletion</h2>
    <p>This cannot be undone. To confirm, type <strong>${DELETE_CONFIRMATION}</strong> below (the confirmation text is in Turkish and means “delete my account”).</p>
    <label for="onay">Confirmation text</label>
    <input id="onay" type="text" autocomplete="off" required>
    <button id="sil" type="button" class="tehlike">Delete my account</button>
  </section>

  <p id="durum" role="status" aria-live="polite"></p>
</main>
<script src="/hesap-silme.en.js"></script>
</body>
</html>`;

const CSS = `:root{--bg:#0b1426;--panel:#13213b;--ink:#eef1f6;--mist:#a9b4c8;--gold:#e7c36a;--line:#2a3b5c;--err:#ff8a80;--ok:#7fd1a5}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 16px 48px}h1{font-family:Georgia,serif;color:var(--gold);font-size:26px}
h2{font-family:Georgia,serif;color:var(--gold);font-size:18px;margin-top:24px}section{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:4px 16px 16px;margin:16px 0}
label{display:block;color:var(--mist);font-size:14px;margin:8px 0 4px}input{width:100%;min-height:44px;font-size:16px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:#0e1a30;color:var(--ink)}
button{margin-top:12px;min-height:44px;padding:8px 16px;font-size:16px;border-radius:8px;border:0;background:var(--gold);color:#0b1426;font-weight:600;cursor:pointer}
a{color:var(--gold);overflow-wrap:anywhere}main{overflow-wrap:break-word}.tablo{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}th{color:var(--gold);font-weight:600}button:disabled{opacity:.6;cursor:default}button.tehlike{background:#c0504d;color:#fff}#durum{min-height:24px}.hata{color:var(--err)}.tamam{color:var(--ok)}`;

type JsText = { failed: string; enterEmail: string; sending: string; sent: string; enterCode: string; verifying: string; verified: string; verifyFirst: string; deleting: string; done: string; hidden: string };

const jsFor = (t: JsText) => `(function(){
  'use strict';
  var token = null, email = '';
  var $ = function(id){ return document.getElementById(id); };
  var durum = $('durum');
  var GIZLI_APPLE = ${JSON.stringify(t.hidden)};
  function goster(msg, tur){ durum.textContent = msg; durum.className = tur || ''; }
  function istek(method, path, body, auth){
    var h = { 'content-type': 'application/json' };
    if (auth) h.authorization = 'Bearer ' + auth;
    return fetch(path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined }).then(function(r){
      if (r.status === 204) return {};
      return r.json().catch(function(){ return {}; }).then(function(j){ if (!r.ok) throw new Error(j.message || ${JSON.stringify(t.failed)}); return j; });
    });
  }
  function kilit(btn, on){ btn.disabled = on; }
  $('kod-iste').addEventListener('click', function(){
    email = $('eposta').value.trim();
    if (!email) return goster(${JSON.stringify(t.enterEmail)}, 'hata');
    if (/@privaterelay\\.appleid\\.com$/i.test(email)) return goster(GIZLI_APPLE, 'hata');
    kilit($('kod-iste'), true); goster(${JSON.stringify(t.sending)});
    istek('POST', '/v1/auth/email/request', { email: email }).then(function(){
      $('adim-kod').hidden = false; $('kod').focus(); goster(${JSON.stringify(t.sent)}, 'tamam');
    }).catch(function(e){ goster(e.message, 'hata'); }).then(function(){ kilit($('kod-iste'), false); });
  });
  $('kod-dogrula').addEventListener('click', function(){
    var code = $('kod').value.trim();
    if (!code) return goster(${JSON.stringify(t.enterCode)}, 'hata');
    kilit($('kod-dogrula'), true); goster(${JSON.stringify(t.verifying)});
    istek('POST', '/v1/auth/email/verify-existing', { email: email, code: code }).then(function(r){
      token = r.token; $('adim-onay').hidden = false; $('onay').focus(); goster(${JSON.stringify(t.verified)}, 'tamam');
    }).catch(function(e){ goster(e.message, 'hata'); }).then(function(){ kilit($('kod-dogrula'), false); });
  });
  $('sil').addEventListener('click', function(){
    if (!token) return goster(${JSON.stringify(t.verifyFirst)}, 'hata');
    var confirm = $('onay').value.trim();
    kilit($('sil'), true); goster(${JSON.stringify(t.deleting)});
    istek('DELETE', '/v1/me', { confirm: confirm }, token).then(function(){
      token = null;
      ['adim-eposta','adim-kod','adim-onay'].forEach(function(id){ $(id).hidden = true; });
      goster(${JSON.stringify(t.done)}, 'tamam');
    }).catch(function(e){ goster(e.message, 'hata'); kilit($('sil'), false); });
  });
})();`;

const JS = jsFor({
  failed: 'İşlem tamamlanamadı.', enterEmail: 'E-posta adresinizi yazın.', sending: 'Kod gönderiliyor…', sent: 'Kod e-posta adresinize gönderildi.',
  enterCode: 'Kodu yazın.', verifying: 'Doğrulanıyor…', verified: 'Kod doğrulandı. Son adım: onay.', verifyFirst: 'Önce e-posta kodunu doğrulayın.',
  deleting: 'Hesap siliniyor…',
  done: "Hesabınız ve bağlı bütün verileriniz aktif sistemlerden kaldırıldı. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir.",
  hidden: APPLE_HIDDEN_EMAIL_MESSAGE,
});
const JS_EN = jsFor({
  failed: 'The request could not be completed.', enterEmail: 'Enter your email address.', sending: 'Sending the code…', sent: 'The code has been sent to your email address.',
  enterCode: 'Enter the code.', verifying: 'Verifying…', verified: 'Code verified. Last step: confirmation.', verifyFirst: 'Verify the email code first.',
  deleting: 'Deleting your account…',
  done: 'Your account and all data linked to it have been removed from our active systems. Any copies that may remain in backup systems are deleted within the retention and destruction periods stated in the Privacy Policy.',
  hidden: APPLE_HIDDEN_EMAIL_MESSAGE_EN,
});

function send(reply: FastifyReply, type: string, body: string): FastifyReply {
  return reply.header('content-security-policy', CSP).header('cache-control', 'no-store').type(type).send(body);
}

/**
 * enPublished (LEGAL_EN_PUBLISHED; varsayılan false): true ise /hesap-silme?lang=en İngilizce sayfayı döner. İngilizce betik
 * (/hesap-silme.en.js) da yalnız bu durumda kaydedilir; bayrak kapalıyken rota yoktur (404).
 */
export function registerAccountDeletionPage(app: FastifyInstance, enPublished = false): void {
  app.get('/hesap-silme', async (request, reply) => {
    const q = request.query as Record<string, unknown> | undefined;
    return send(reply, 'text/html; charset=utf-8', enPublished && q?.lang === 'en' ? HTML_EN : HTML);
  });
  if (enPublished) app.get('/hesap-silme.en.js', async (_request, reply) => send(reply, 'text/javascript; charset=utf-8', JS_EN));
  app.get('/hesap-silme.css', async (_request, reply) => send(reply, 'text/css; charset=utf-8', CSS));
  app.get('/hesap-silme.js', async (_request, reply) => send(reply, 'text/javascript; charset=utf-8', JS));
  // Tarayıcının kendiliğinden istediği simge: boş yanıt (konsolda 404 hatası olmasın).
  app.get('/favicon.ico', async (_request, reply) => reply.header('cache-control', 'public, max-age=86400').status(204).send());
}
