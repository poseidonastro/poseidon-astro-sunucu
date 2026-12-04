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
 */

export const APPLE_HIDDEN_EMAIL_MESSAGE =
  'Apple ile "E-postamı gizle" seçeneğiyle giriş yaptıysanız hesabınızı bu sayfadan silemezsiniz. Lütfen uygulamada Apple ile giriş ' +
  'yapıp Profil → Hesap ve veriler → Hesabımı sil adımını kullanın.';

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
  <p>Bu sayfadan Poseidon Astro hesabınızı ve hesabınıza bağlı bütün verileri kalıcı olarak silebilirsiniz. Aynı işlem uygulamada <strong>Profil → Hesap ve veriler → Hesabımı sil</strong> adımıyla da yapılabilir.</p>

  <section>
    <h2>Silinen veriler</h2>
    <ul>
      <li>Hesap bilgileri (e-posta adresi, giriş yöntemleri ve oturumlar)</li>
      <li>Kendiniz ve yakınlarınız için girdiğiniz doğum profilleri ve rektifikasyon olayları</li>
      <li>Hesaplama ayarları, onay kayıtları, Premium ve iade talebi kayıtları</li>
    </ul>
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
    <h2>3. Kalıcı silme onayı</h2>
    <p>Bu işlem geri alınamaz. Onaylamak için aşağıya <strong>${DELETE_CONFIRMATION}</strong> yazın.</p>
    <label for="onay">Onay metni</label>
    <input id="onay" type="text" autocomplete="off" required>
    <button id="sil" type="button" class="tehlike">Hesabımı kalıcı olarak sil</button>
  </section>

  <p id="durum" role="status" aria-live="polite"></p>
</main>
<script src="/hesap-silme.js"></script>
</body>
</html>`;

const CSS = `:root{--bg:#0b1426;--panel:#13213b;--ink:#eef1f6;--mist:#a9b4c8;--gold:#e7c36a;--line:#2a3b5c;--err:#ff8a80;--ok:#7fd1a5}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 16px 48px}h1{font-family:Georgia,serif;color:var(--gold);font-size:26px}
h2{font-family:Georgia,serif;color:var(--gold);font-size:18px;margin-top:24px}section{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:4px 16px 16px;margin:16px 0}
label{display:block;color:var(--mist);font-size:14px;margin:8px 0 4px}input{width:100%;min-height:44px;font-size:16px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:#0e1a30;color:var(--ink)}
button{margin-top:12px;min-height:44px;padding:8px 16px;font-size:16px;border-radius:8px;border:0;background:var(--gold);color:#0b1426;font-weight:600;cursor:pointer}
a{color:var(--gold);overflow-wrap:anywhere}main{overflow-wrap:break-word}.tablo{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}th{color:var(--gold);font-weight:600}button:disabled{opacity:.6;cursor:default}button.tehlike{background:#c0504d;color:#fff}#durum{min-height:24px}.hata{color:var(--err)}.tamam{color:var(--ok)}`;

const JS = `(function(){
  'use strict';
  var token = null, email = '';
  var $ = function(id){ return document.getElementById(id); };
  var durum = $('durum');
  var GIZLI_APPLE = ${JSON.stringify(APPLE_HIDDEN_EMAIL_MESSAGE)};
  function goster(msg, tur){ durum.textContent = msg; durum.className = tur || ''; }
  function istek(method, path, body, auth){
    var h = { 'content-type': 'application/json' };
    if (auth) h.authorization = 'Bearer ' + auth;
    return fetch(path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined }).then(function(r){
      if (r.status === 204) return {};
      return r.json().catch(function(){ return {}; }).then(function(j){ if (!r.ok) throw new Error(j.message || 'İşlem tamamlanamadı.'); return j; });
    });
  }
  function kilit(btn, on){ btn.disabled = on; }
  $('kod-iste').addEventListener('click', function(){
    email = $('eposta').value.trim();
    if (!email) return goster('E-posta adresinizi yazın.', 'hata');
    if (/@privaterelay\\.appleid\\.com$/i.test(email)) return goster(GIZLI_APPLE, 'hata');
    kilit($('kod-iste'), true); goster('Kod gönderiliyor…');
    istek('POST', '/v1/auth/email/request', { email: email }).then(function(){
      $('adim-kod').hidden = false; $('kod').focus(); goster('Kod e-posta adresinize gönderildi.', 'tamam');
    }).catch(function(e){ goster(e.message, 'hata'); }).then(function(){ kilit($('kod-iste'), false); });
  });
  $('kod-dogrula').addEventListener('click', function(){
    var code = $('kod').value.trim();
    if (!code) return goster('Kodu yazın.', 'hata');
    kilit($('kod-dogrula'), true); goster('Doğrulanıyor…');
    istek('POST', '/v1/auth/email/verify-existing', { email: email, code: code }).then(function(r){
      token = r.token; $('adim-onay').hidden = false; $('onay').focus(); goster('Kod doğrulandı. Son adım: onay.', 'tamam');
    }).catch(function(e){ goster(e.message, 'hata'); }).then(function(){ kilit($('kod-dogrula'), false); });
  });
  $('sil').addEventListener('click', function(){
    if (!token) return goster('Önce e-posta kodunu doğrulayın.', 'hata');
    var confirm = $('onay').value.trim();
    kilit($('sil'), true); goster('Hesap siliniyor…');
    istek('DELETE', '/v1/me', { confirm: confirm }, token).then(function(){
      token = null;
      ['adim-eposta','adim-kod','adim-onay'].forEach(function(id){ $(id).hidden = true; });
      goster('Hesabınız ve bağlı bütün verileriniz kalıcı olarak silindi.', 'tamam');
    }).catch(function(e){ goster(e.message, 'hata'); kilit($('sil'), false); });
  });
})();`;

function send(reply: FastifyReply, type: string, body: string): FastifyReply {
  return reply.header('content-security-policy', CSP).header('cache-control', 'no-store').type(type).send(body);
}

export function registerAccountDeletionPage(app: FastifyInstance): void {
  app.get('/hesap-silme', async (_request, reply) => send(reply, 'text/html; charset=utf-8', HTML));
  app.get('/hesap-silme.css', async (_request, reply) => send(reply, 'text/css; charset=utf-8', CSS));
  app.get('/hesap-silme.js', async (_request, reply) => send(reply, 'text/javascript; charset=utf-8', JS));
  // Tarayıcının kendiliğinden istediği simge: boş yanıt (konsolda 404 hatası olmasın).
  app.get('/favicon.ico', async (_request, reply) => reply.header('cache-control', 'public, max-age=86400').status(204).send());
}
