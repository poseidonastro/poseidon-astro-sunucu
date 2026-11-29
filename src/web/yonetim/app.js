/* POSEIDON ASTRO · Rektifikasyon Yönetimi (talimat §27, §35–§41, §50). Bağımlılıksız; bütün metin textContent ile yazılır (innerHTML yok).
 * Kimlik: e-posta kodu → normal oturum → TOTP → yönetici oturumu. Yönetici anahtarı yalnız bu sekmede (sessionStorage), normal oturum bellekte. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var state = { admin: null, role: null, user: null, email: null };
  try { state.admin = sessionStorage.getItem('yonetim.admin'); } catch (e) { /* özel pencere */ }

  var STATUS = {
    submitted: 'Başvurunuz alındı', calculating: 'Teknik hesaplamalar yapılıyor', calculation_failed: 'Teknik kontrol gerekiyor', pre_review: 'Ön değerlendirme yapılıyor',
    additional_info_required: 'Ek bilgi bekleniyor', expert_review: 'Uzman değerlendirmesi', report_preparing: 'Raporunuz hazırlanıyor', report_draft: 'Rapor son kontrolde',
    published: 'Raporunuz hazır', cancelled: 'Başvuru iptal edildi', draft: 'Başvuru taslağı'
  };
  var STATUS_TONE = { calculation_failed: 'err', additional_info_required: 'warn', published: 'ok', cancelled: 'err', report_draft: 'gold' };
  var RESULT = { aday_saat: 'Aday saat önerildi', aday_aralik: 'Aday aralık önerildi', coklu_aday: 'Birden fazla güçlü aday', ek_veri: 'Ek veri gerekiyor', ayrim_yok: 'Mevcut verilerle ayrım yapılamadı' };
  var DOC = { teknik_pdf: 'Teknik başvuru dosyası', veri_json: 'Hesap verileri (JSON)', disa_aktarim: 'Dışa aktarım paketi', sonuc_pdf: 'Sonuç PDF\'i' };
  var KN = { kayitli: 'Kayıtlı doğum saati', yaklasik: 'Yaklaşık doğum saati', aralik: 'Bilinen saat aralığı', bilinmiyor: 'Doğum saati bilinmiyor' };
  var REL = { belge: 'Belgeye dayalı', kesin: 'Kesin hatırlanan', yaklasik: 'Yaklaşık hatırlanan' };
  var SIGN = { aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık' };
  var CAT = { iliski: 'İlişki', aile: 'Aile', saglik: 'Sağlık', kariyer: 'Kariyer', egitim: 'Eğitim', yerlesim: 'Yerleşim', maddi: 'Maddi', hukuki: 'Hukuki' };
  var REPSTATUS = { draft: 'Taslak', published: 'Yayında', unpublished: 'Yayından kaldırıldı', superseded: 'Yerini yeni sürüme bıraktı' };
  var COUNTERS = [['yeni', 'Yeni başvurular', 'submitted'], ['teknikHesapBekleyen', 'Teknik hesap bekleyen', 'calculating'], ['hesapHatasi', 'Teknik kontrol gerekiyor', 'calculation_failed'],
    ['onDegerlendirme', 'Ön değerlendirmede', 'pre_review'], ['ekBilgiBekleyen', 'Ek bilgi bekleyen', 'additional_info_required'], ['uzmanDegerlendirmesi', 'Uzman değerlendirmesinde', 'expert_review'],
    ['raporHazirlanan', 'Rapor hazırlanan', 'report_preparing'], ['yayinlanan', 'Yayınlanan', 'published'], ['iptal', 'İptal edilen', 'cancelled'], ['toplam', 'Toplam', '']];

  // ---------- yardımcılar ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v; // CSSOM: CSP style-src 'self' satır içi style özniteliğini engeller, cssText'i engellemez
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function show() { clear(app); for (var i = 0; i < arguments.length; i++) add(app, arguments[i]); }
  function toast(msg, err) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, err ? 6000 : 3000);
  }
  function dt(s) { if (!s) return '—'; var d = new Date(s); return isNaN(d) ? String(s) : d.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }); }
  function day(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '—'; }
  function tl(k) { return k == null ? '—' : (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' TL'; }
  function size(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; }
  function num(x, d) { return x == null ? '—' : Number(x).toFixed(d == null ? 1 : d).replace('.', ','); }
  function badge(status) { return h('span', { class: 'badge ' + (STATUS_TONE[status] || ''), text: STATUS[status] || status }); }
  function table(headers, rows, onRow) {
    return h('div', { class: 'scroll' }, h('table', null,
      h('thead', null, h('tr', null, headers.map(function (x) { return h('th', { text: x }); }))),
      h('tbody', null, rows.length ? rows.map(function (r, i) {
        return h('tr', onRow ? { class: 'click', tabindex: '0', onclick: function () { onRow(i); }, onkeydown: function (e) { if (e.key === 'Enter') onRow(i); } } : null,
          r.map(function (c) { return h('td', null, c); }));
      }) : h('tr', null, h('td', { colspan: String(headers.length), class: 'muted', text: 'Kayıt yok.' })))));
  }
  function kv(pairs) { return h('dl', { class: 'kv' }, pairs.map(function (p) { return [h('dt', { text: p[0] }), h('dd', null, p[1] == null || p[1] === '' ? '—' : p[1])]; })); }
  function field(label, input) { return h('div', null, h('label', { text: label }), input); }
  function btn(text, onclick, cls) { return h('button', { type: 'button', class: 'btn ' + (cls || ''), onclick: onclick, text: text }); }

  function api(method, path, body, opts) {
    opts = opts || {};
    var headers = {};
    var token = opts.user ? state.user : state.admin;
    if (token) headers.authorization = 'Bearer ' + token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    return fetch(path, { method: method, headers: headers, body: body !== undefined ? JSON.stringify(body) : undefined, cache: 'no-store' }).then(function (r) {
      if (r.status === 204) return null;
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && !opts.user && path.indexOf('/v1/admin/') === 0) { logout(true); throw new Error('Yönetici oturumunun süresi doldu; yeniden giriş yapın.'); }
        if (!r.ok) throw new Error(j.message || ('İşlem yapılamadı (HTTP ' + r.status + ').'));
        return j;
      });
    });
  }
  function fail(e) { toast(e.message || String(e), true); }
  function logout(silent) {
    if (state.admin && !silent) api('POST', '/v1/admin/logout').catch(function () {});
    state.admin = null; state.user = null;
    try { sessionStorage.removeItem('yonetim.admin'); } catch (e) { /* yok */ }
    document.getElementById('nav').hidden = true;
    if (!silent) location.hash = '#/';
    render();
  }
  document.getElementById('cikis').addEventListener('click', function () { logout(false); });

  // ---------- giriş (§49: çok faktörlü) ----------
  function loginView() {
    document.getElementById('nav').hidden = true;
    var email = h('input', { type: 'email', autocomplete: 'username', required: true });
    var code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6' });
    var totp = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6' });
    var step = 1;
    var box = h('div', { class: 'card login' });
    function draw() {
      clear(box);
      add(box, h('h1', { text: 'Yönetici girişi' }));
      if (step === 1) add(box, [h('p', { class: 'note', text: 'Uygulamadaki e-posta adresinizle giriş yapın; ardından doğrulayıcı uygulamadaki 6 haneli kod istenir.' }), field('E-posta', email),
        h('p', null, btn('Giriş kodu gönder', function () {
          api('POST', '/v1/auth/email/request', { email: email.value.trim() }, { user: true }).then(function () { state.email = email.value.trim(); step = 2; draw(); code.focus(); }).catch(fail);
        }))]);
      if (step === 2) add(box, [h('p', { class: 'note', text: state.email + ' adresine gönderilen 6 haneli kodu girin.' }), field('E-posta kodu', code),
        h('p', null, btn('Doğrula', function () {
          api('POST', '/v1/auth/email/verify', { email: state.email, code: code.value.trim() }, { user: true }).then(function (j) { state.user = j.token; step = 3; draw(); totp.focus(); }).catch(fail);
        }))]);
      if (step === 3) add(box, [h('p', { class: 'note', text: 'Doğrulayıcı uygulamadaki (POSEIDON ASTRO Yönetim) 6 haneli kodu girin.' }), field('Doğrulama kodu (TOTP)', totp),
        h('p', null, btn('Yönetici oturumu aç', function () {
          api('POST', '/v1/admin/login', { code: totp.value.trim() }, { user: true }).then(function (j) {
            state.admin = j.token; state.role = j.role;
            try { sessionStorage.setItem('yonetim.admin', j.token); } catch (e) { /* yok */ }
            // Normal oturum yalnız TOTP adımı içindi: kapatılır
            api('POST', '/v1/auth/logout', undefined, { user: true }).catch(function () {}); state.user = null;
            render();
          }).catch(fail);
        }))]);
    }
    draw();
    show(box);
  }

  // ---------- ana ekran (§35.1, §35.2) ----------
  function homeView(params) {
    var status = params.status || '';
    var q = h('input', { type: 'text', placeholder: 'Başvuru numarası, e-posta ya da profil adı', value: params.q || '' });
    var listBox = h('div', null, h('p', { class: 'muted', text: 'Yükleniyor…' }));
    var stats = h('div', { class: 'grid' });
    var warn = h('div');
    show(h('h1', { text: 'Rektifikasyon Yönetimi' }), warn, stats, h('div', { class: 'card' },
      h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:220px' }, q), btn('Ara', go), status ? btn('Filtreyi kaldır', function () { location.hash = '#/'; }, 'sec') : null),
      h('h2', { style: 'margin-top:12px', text: status ? 'Başvurular · ' + (STATUS[status] || status) : 'Başvurular' }), listBox));
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    function go() { location.hash = '#/?' + new URLSearchParams(Object.assign(status ? { status: status } : {}, q.value.trim() ? { q: q.value.trim() } : {})).toString(); }
    api('GET', '/v1/admin/rectification/summary').then(function (s) {
      COUNTERS.forEach(function (c) {
        add(stats, h('button', { type: 'button', class: 'stat' + (status && status === c[2] ? ' on' : ''), onclick: function () { location.hash = c[2] ? '#/?status=' + c[2] : '#/'; } },
          h('b', { text: String(s.counters[c[0]] || 0) }), h('span', { text: c[1] })));
      });
      if (!s.settings.acceptingApplications) add(warn, h('div', { class: 'warnbox', text: 'Yeni başvuru kabulü kapalı (Ayarlar). Mağaza ürünleri açık olsa bile kullanıcıya "başvuru alınmıyor" gösterilir.' }));
    }).catch(fail);
    var qs = new URLSearchParams(); if (status) qs.set('status', status); if (params.q) qs.set('q', params.q); qs.set('limit', '200');
    api('GET', '/v1/admin/rectification/applications?' + qs.toString()).then(function (j) {
      clear(listBox);
      add(listBox, table(['Başvuru No', 'Kullanıcı / profil', 'Ödeme', 'Başvuru tarihi', 'Olay', 'Durum', 'Son güncelleme', 'Rapor'],
        j.applications.map(function (a) {
          return [h('b', { text: a.reference }), [a.email || '—', h('br'), h('span', { class: 'muted', text: a.profileLabel || '' })],
            [a.payment.verification === 'verified' ? h('span', { class: 'badge ok', text: 'Doğrulandı' }) : h('span', { class: 'badge warn', text: a.payment.verification }),
              a.payment.test ? h('span', { class: 'badge', text: 'test' }) : null, a.payment.refund !== 'none' ? h('span', { class: 'badge err', text: 'iade: ' + a.payment.refund }) : null],
            dt(a.submittedAt), String(a.eventCount), badge(a.status), dt(a.updatedAt),
            a.report ? (REPSTATUS[a.report.status] || a.report.status) + ' · ' + a.report.version : '—'];
        }), function (i) { location.hash = '#/basvuru/' + j.applications[i].id; }));
    }).catch(fail);
  }

  // ---------- ayrıntı (§27, §35.3, §37–§41) ----------
  function detailView(id) {
    show(h('p', { class: 'muted', text: 'Yükleniyor…' }));
    api('GET', '/v1/admin/rectification/applications/' + id).then(function (d) { drawDetail(id, d); }).catch(fail);
  }
  function reload(id) { return api('GET', '/v1/admin/rectification/applications/' + id).then(function (d) { drawDetail(id, d); }); }

  function openDoc(id, docId) {
    // Yeni pencere senkron açılır (açılır pencere engeli), bağlantı sonra atanır; bağlantı 60 sn, tek kullanımlık
    var w = window.open('about:blank', '_blank');
    api('POST', '/v1/admin/rectification/applications/' + id + '/documents/' + docId + '/link').then(function (j) {
      if (w) { w.opener = null; w.location.href = j.url; } else location.href = j.url;
    }).catch(function (e) { if (w) w.close(); fail(e); });
  }

  function drawDetail(id, d) {
    var birth = d.birth || {};
    var td = d.timeDetails || {};
    var tdText = [td.time ? 'saat ' + td.time : null, td.toleranceMinutes ? '±' + td.toleranceMinutes + ' dk' : null, td.from && td.to ? td.from + '–' + td.to : null, td.source ? 'kaynak: ' + td.source : null].filter(Boolean).join(' · ');
    var latestReport = d.reports[0] || null;
    var actions = h('div', { class: 'row' });
    var sel = h('select', null, h('option', { value: '', text: 'Durum seçin…' }), d.allowedStatuses.map(function (s) { return h('option', { value: s, text: STATUS[s] || s }); }));
    if (d.allowedStatuses.length) add(actions, [h('div', { style: 'min-width:220px' }, sel), btn('Durumu güncelle', function () {
      if (!sel.value) return;
      if (sel.value === 'cancelled' && !confirm('Başvuru iptal edilecek. Mağaza iadesi ayrıca yapılır (Google Play Console / App Store). Devam edilsin mi?')) return;
      api('POST', '/v1/admin/rectification/applications/' + id + '/status', { status: sel.value }).then(function () { toast('Durum güncellendi.'); return reload(id); }).catch(fail);
    }, 'sec')]);
    add(actions, [
      btn('Ön analizi yeniden çalıştır', function () { api('POST', '/v1/admin/rectification/applications/' + id + '/recalculate').then(function () { toast('Hesap kuyruğa alındı.'); setTimeout(function () { reload(id).catch(fail); }, 1500); }).catch(fail); }, 'sec'),
      btn('Teknik dosyaları yeniden üret', function () { api('POST', '/v1/admin/rectification/applications/' + id + '/regenerate-documents').then(function () { toast('Teknik dosyalar üretildi.'); return reload(id); }).catch(fail); }, 'sec'),
      btn('Dışa aktarım paketi', function () { api('POST', '/v1/admin/rectification/applications/' + id + '/export').then(function () { toast('Paket üretildi.'); return reload(id); }).catch(fail); }, 'sec'),
      btn('Yönetici e-postasını yeniden gönder', function () { api('POST', '/v1/admin/rectification/applications/' + id + '/resend-admin-email').then(function () { toast('Bildirim yeniden kuyruğa alındı.'); return reload(id); }).catch(fail); }, 'sec'),
    ]);

    show(
      h('p', null, h('a', { href: '#/', text: '‹ Başvurular' })),
      h('h1', null, d.reference + ' ', badge(d.status)),
      h('div', { class: 'cols' },
        h('div', { class: 'card' }, h('h2', { text: 'Başvuru' }), kv([
          ['Kullanıcı', d.email], ['Profil', birth.label], ['Başvuru tarihi', dt(d.submittedAt)], ['Revizyon', String(d.revision)],
          ['Doğum tarihi', day(birth.birth_date)], ['Doğum yeri', birth.birth_place_name], ['Koordinat / saat dilimi', birth.latitude != null ? birth.latitude + ', ' + birth.longitude + ' · ' + birth.time_zone : null],
          ['Doğum saati bilgisi', (KN[d.knowledge] || d.knowledge || '—') + (tdText ? ' · ' + tdText : '')], ['Tarama aralığı', d.searchFrom && d.searchTo ? d.searchFrom + '–' + d.searchTo : null],
        ])),
        h('div', { class: 'card' }, h('h2', { text: 'Ödeme ve hak' }), kv([
          ['Mağaza', d.store === 'app_store' ? 'App Store' : d.store === 'google_play' ? 'Google Play' : d.store], ['Ürün', d.productId], ['Tutar', tl(d.amountKurus)],
          ['Satın almada Premium', d.premiumAtPurchase ? 'Evet' : 'Hayır'], ['Doğrulama', d.verification + (d.test ? ' (test)' : '')], ['İade', d.refund], ['Hak durumu', d.rightStatus], ['Satın alma', dt(d.purchasedAt)],
        ]))),
      h('div', { class: 'card' }, h('h2', { text: 'İşlemler' }), actions,
        h('p', { class: 'note', text: 'Durum değişiklikleri tarih ve saatle saklanır ve denetim kaydına yazılır. Yönetici notları kullanıcıya gösterilmez.' })),
      documentsCard(id, d),
      calculationCard(d),
      eventsCard(d),
      messagesCard(id, d),
      uploadCard(id, d, latestReport),
      reportCard(id, d),
      h('div', { class: 'cols' },
        h('div', { class: 'card' }, h('h2', { text: 'Durum geçmişi' }), h('ul', { class: 'timeline' }, d.statusHistory.map(function (x) {
          return h('li', null, h('b', { text: STATUS[x.to] || x.to }), ' · ', dt(x.at), x.byAdmin ? h('span', { class: 'muted', text: ' · yönetici' }) : null);
        }))),
        h('div', { class: 'card' }, h('h2', { text: 'Bildirimler' }), table(['Tür', 'Kanal', 'Durum', 'Deneme', 'Hata', 'Tarih'], d.notifications.map(function (n) {
          return [n.type, n.channel, h('span', { class: 'badge ' + (n.status === 'sent' ? 'ok' : n.status === 'failed' ? 'err' : n.status === 'skipped' ? '' : 'warn'), text: n.status }), String(n.attempts), n.lastError || '', dt(n.sentAt || n.createdAt)];
        })))),
      h('details', { class: 'card' }, h('summary', { text: 'Denetim kaydı (son 50)' }), table(['Tarih', 'İşlem', 'Sonuç', 'Ayrıntı'], d.auditLog.map(function (x) {
        return [dt(x.at), x.action, x.result, x.detail ? JSON.stringify(x.detail) : ''];
      })))
    );
  }

  function documentsCard(id, d) {
    var docs = d.documents.filter(function (x) { return x.type !== 'sonuc_pdf'; });
    return h('div', { class: 'card' }, h('h2', { text: 'Teknik dosyalar' }),
      table(['Belge', 'Dosya adı', 'Boyut', 'Sürüm', 'Tarih', ''], docs.map(function (x) {
        return [DOC[x.type] || x.type, x.fileName, size(x.size), x.version || '—', dt(x.createdAt), btn(x.type === 'teknik_pdf' ? 'Aç / PDF olarak kaydet' : 'İndir', function () { openDoc(id, x.id); }, 'sec')];
      })),
      h('p', { class: 'note', text: 'Teknik başvuru dosyası yazdırılabilir A4 HTML olarak açılır; tarayıcının Yazdır → "PDF olarak kaydet" seçeneğiyle PDF\'e çevrilir. Dosyalar yalnız bu panelden, kısa süreli bağlantıyla açılır.' }));
  }

  function curve(points, cands) {
    var NS = 'http://www.w3.org/2000/svg';
    var W = 680, H = 170, L = 34, B = 20;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('width', '100%'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Uyum eğrisi');
    if (!points || !points.length) return svg;
    var max = Math.max.apply(null, points.map(function (p) { return p.fit; }).concat([1]));
    function x(i) { return L + (i / Math.max(1, points.length - 1)) * (W - L - 6); }
    function y(f) { return H - B - (f / max) * (H - B - 8); }
    function el(t, a, txt) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (txt) e.textContent = txt; svg.appendChild(e); return e; }
    el('line', { x1: L, y1: H - B, x2: W, y2: H - B, stroke: '#14283F' }); el('line', { x1: L, y1: 4, x2: L, y2: H - B, stroke: '#14283F' });
    el('path', { d: points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.fit).toFixed(1); }).join(''), fill: 'none', stroke: '#1F5FA0', 'stroke-width': '1.4' });
    (cands || []).forEach(function (c) {
      var i = points.findIndex(function (p) { return p.utc >= c.utc; });
      if (i >= 0) { el('line', { x1: x(i), y1: 4, x2: x(i), y2: H - B, stroke: '#C9A24A', 'stroke-dasharray': '3,3' }); el('text', { x: x(i) + 2, y: 14, 'font-size': '10', fill: '#8A5A12' }, String(c.rank)); }
    });
    el('text', { x: L, y: H - 4, 'font-size': '10' }, points[0].local.slice(11, 16)); el('text', { x: W - 4, y: H - 4, 'font-size': '10', 'text-anchor': 'end' }, points[points.length - 1].local.slice(11, 16));
    return svg;
  }

  function calculationCard(d) {
    var run = d.calculations[0];
    var box = h('div', { class: 'card' }, h('h2', { text: 'Teknik ön analiz (yönetici incelemesi)' }));
    if (!run) { add(box, h('p', { class: 'muted', text: 'Henüz teknik hesap yok.' })); return box; }
    add(box, kv([['Durum', run.status + (run.status === 'running' ? ' · %' + run.progress + (run.stage ? ' · ' + run.stage : '') : '')], ['Revizyon', String(run.revision)], ['Başlangıç / bitiş', dt(run.startedAt) + ' / ' + dt(run.completedAt)], ['Algoritma', run.algorithmVersion]]));
    if (run.error) add(box, h('div', { class: 'errbox', text: 'Hata: ' + run.error }));
    var r = run.result;
    if (!r || !r.ok) return box;
    add(box, h('div', { class: 'warnbox', text: 'Bu ekran yönetici içindir. Aday saatler kesin doğum saati değildir; kullanıcıya yalnız yayınlanan rapor gösterilir. Kör test sonuçları gelene kadar başarı oranı gösterilmez (K66).' }));
    var charts = {}; (r.candidateCharts || []).forEach(function (c) { charts[c.rank] = c; });
    function pos(p) { return p ? (SIGN[p.sign] || p.sign) + ' ' + Math.floor(p.degreeInSign) + '°' + String(Math.floor((p.degreeInSign % 1) * 60)).padStart(2, '0') + '′' : '—'; }
    add(box, [h('h3', { text: 'Uyum eğrisi' }), curve(r.scanResults && r.scanResults.curve, r.candidateTimes),
      h('h3', { text: 'Aday saatler' }),
      table(['Sıra', 'Yerel saat', 'UTC', 'ASC', 'MC', 'Uyum', 'Anlamlılık', 'Uyumlu / zayıf / eşleşmeyen'], (r.candidateTimes || []).slice(0, 10).map(function (c) {
        var ch = charts[c.rank];
        return [String(c.rank), c.localDate + ' ' + c.localTime + ' (' + c.utcOffset + ')', c.utc, pos(ch && ch.ascendant), pos(ch && ch.midheaven), num(c.fit), num(c.significance, 0), c.matched.uyumlu + ' / ' + c.matched.zayif + ' / ' + c.matched.eslesmeyen];
      }))]);
    if (r.recordedChart) add(box, h('p', null, 'Bildirilen saat ', h('b', { text: r.recordedChart.localTime }), ': uyum ' + num(r.recordedChart.fit) + ', genel taramada yüzdelik ' + num(r.recordedChart.coarsePercentile, 0) + ', ' + (r.recordedChart.rankAmongCandidates ? 'adaylar arasında ' + r.recordedChart.rankAmongCandidates + '. sırada' : 'bütün adayların altında') + '.'));
    var evs = {}; d.events.forEach(function (e) { evs[e.id] = e; });
    var m1 = (r.eventMatches || []).filter(function (m) { return m.rank === 1; });
    add(box, h('details', null, h('summary', { text: 'Olay bazlı göstergeler (1. aday) · eşleşmeyen olaylar dahil' }),
      table(['Olay', 'Tarih', 'Durum', 'Teknik', 'Hareketli → hedef', 'Açı', 'Orb', 'Ağırlıklı'], m1.flatMap(function (m) {
        var e = evs[m.eventId] || {};
        var cs = m.contacts && m.contacts.length ? m.contacts : [null];
        return cs.map(function (c) { return [e.typeLabel || e.type || m.eventId, day(e.date), m.status, c ? c.technique : '—', c ? c.mover + ' → ' + c.target : '—', c && c.aspect ? c.aspect : '—', c && c.orb != null ? num(c.orb, 2) : '—', c ? num(c.weighted, 3) : '—']; });
      }))));
    if (r.limitations && r.limitations.length) add(box, h('details', null, h('summary', { text: 'Sınırlılıklar' }), h('ul', null, r.limitations.map(function (l) { return h('li', { text: l }); }))));
    return box;
  }

  function eventsCard(d) {
    return h('div', { class: 'card' }, h('h2', { text: 'Yaşam olayları (' + d.events.length + ')' }),
      table(['Tarih', 'Kategori', 'Olay', 'Güvenilirlik', 'Belirsizlik', 'Önem', 'Grup', 'Açıklama'], d.events.map(function (e) {
        return [day(e.date) + (e.time ? ' ' + e.time : ''), CAT[e.category] || e.category, e.typeLabel || e.type, REL[e.reliability] || e.reliability, e.uncertaintyDays ? '±' + e.uncertaintyDays + ' gün' : '—', String(e.importance), e.group || '—', e.description || ''];
      })));
  }

  function messagesCard(id, d) {
    var body = h('textarea', { maxlength: '1000', placeholder: 'Örn. Rektifikasyon çalışmanızın ayrıntılandırılması için kesin tarihini bildiğiniz üç önemli yaşam olayı daha eklemenizi rica ederiz.' });
    var kind = h('select', null, h('option', { value: 'info', text: 'Ek bilgi talebi (kullanıcı görür; durum "Ek bilgi bekleniyor")' }), h('option', { value: 'user', text: 'Kullanıcıya mesaj' }), h('option', { value: 'note', text: 'Yönetici notu (kullanıcı görmez)' }));
    return h('div', { class: 'card' }, h('h2', { text: 'Mesajlar ve notlar' }),
      d.messages.length ? d.messages.map(function (m) {
        var cls = m.visibility === 'yonetici_notu' ? 'msg note' : m.direction === 'kullanici' ? 'msg user' : 'msg';
        var who = m.visibility === 'yonetici_notu' ? 'Yönetici notu (kullanıcı görmez)' : m.direction === 'kullanici' ? 'Kullanıcı' : 'Yönetici → kullanıcı';
        return h('div', { class: cls }, h('small', { text: who + ' · ' + dt(m.createdAt) }), m.body);
      }) : h('p', { class: 'muted', text: 'Mesaj yok.' }),
      field('Tür', kind), field('Metin', body),
      h('p', null, btn('Gönder', function () {
        var v = body.value.trim(); if (!v) return;
        api('POST', '/v1/admin/rectification/applications/' + id + '/messages', { body: v, visibility: kind.value === 'note' ? 'yonetici_notu' : 'kullanici', requestInfo: kind.value === 'info' })
          .then(function () { toast('Kaydedildi.'); return reload(id); }).catch(fail);
      })));
  }

  // §38 Sonuç Raporunu Yükle
  function uploadCard(id, d, latest) {
    var file = null;
    var input = h('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
    var info = h('div');
    var bar = h('div'); var prog = h('div', { class: 'progress', hidden: true }, bar);
    var preview = h('div');
    var upBtn = btn('Yükle', upload); upBtn.disabled = true;
    var drop = h('div', { class: 'drop' }, h('div', { class: 'icon', text: 'PDF' }), h('h3', { text: 'PDF Dosyası Seçin' }), h('p', { class: 'muted', text: 'Hazırladığınız rektifikasyon raporunu yükleyin.' }),
      btn('Dosya Seç', function () { input.click(); }, 'sec'), h('p', { class: 'note', text: 'Sürükleyip bırakabilirsiniz. En fazla 25 MB; yalnız PDF.' }));
    ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]); });
    input.addEventListener('change', function () { if (input.files[0]) pick(input.files[0]); });
    var objUrl = null;
    function pick(f) {
      if (!/\.pdf$/i.test(f.name) || (f.type && f.type !== 'application/pdf')) { toast('Yalnız PDF dosyası seçilebilir.', true); return; }
      if (f.size > 25 * 1048576) { toast('Dosya 25 MB\'tan büyük.', true); return; }
      file = f; upBtn.disabled = false;
      clear(info); add(info, h('p', null, h('b', { text: f.name }), ' · ' + size(f.size) + ' ', btn('Kaldır', function () { file = null; upBtn.disabled = true; clear(info); clear(preview); input.value = ''; }, 'danger')));
      clear(preview); if (objUrl) URL.revokeObjectURL(objUrl); objUrl = URL.createObjectURL(new Blob([f], { type: 'application/pdf' })); // tür zorlanır: '.pdf' adlı HTML dosyası panel kökeninde HTML olarak açılmaz (denetçi P2)
      add(preview, h('iframe', { class: 'preview', src: objUrl, title: 'PDF önizleme' }));
    }
    function upload() {
      if (!file) return;
      upBtn.disabled = true; prog.hidden = false; bar.style.width = '0';
      var x = new XMLHttpRequest();
      x.open('POST', '/v1/admin/rectification/applications/' + id + '/result-pdf?fileName=' + encodeURIComponent(file.name));
      x.setRequestHeader('authorization', 'Bearer ' + state.admin);
      x.setRequestHeader('content-type', 'application/pdf');
      x.upload.onprogress = function (e) { if (e.lengthComputable) bar.style.width = Math.round((e.loaded / e.total) * 100) + '%'; };
      x.onload = function () {
        var j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* yok */ }
        if (x.status === 201) { toast('PDF yüklendi: ' + j.fileName); reload(id).catch(fail); }
        else { upBtn.disabled = false; toast(j.message || 'Yükleme başarısız (HTTP ' + x.status + ').', true); }
      };
      x.onerror = function () { upBtn.disabled = false; toast('Bağlantı hatası; yükleme tamamlanmadı.', true); };
      x.send(file);
    }
    var pdfs = d.documents.filter(function (x) { return x.type === 'sonuc_pdf'; });
    return h('div', { class: 'card' }, h('h2', { text: 'Sonuç Raporunu Yükle' }),
      kv([['Başvuru numarası', d.reference], ['Kullanıcı', d.email], ['Profil', (d.birth || {}).label], ['Mevcut durum', STATUS[d.status] || d.status], ['Ödeme', d.verification + (d.test ? ' (test)' : '')], ['Rapor sürümü', latest ? latest.version + ' · ' + (REPSTATUS[latest.status] || latest.status) : 'Henüz yok']]),
      h('div', { style: 'margin-top:12px' }, drop), input, info, prog, h('p', null, upBtn), preview,
      pdfs.length ? [h('h3', { text: 'Yüklenen sonuç PDF\'leri' }), table(['Dosya', 'Boyut', 'SHA-256', 'Tarih', ''], pdfs.map(function (x) {
        return [x.fileName, size(x.size), x.sha256.slice(0, 16) + '…', dt(x.createdAt), btn('Aç', function () { openDoc(id, x.id); }, 'sec')];
      }))] : null);
  }

  // §39–§41 rapor özeti, yayın seçenekleri, sürümler
  function reportCard(id, d) {
    var pdfs = d.documents.filter(function (x) { return x.type === 'sonuc_pdf'; });
    var editing = null;
    var f = {
      documentId: h('select', null, pdfs.map(function (x) { return h('option', { value: x.id, text: x.fileName + ' · ' + dt(x.createdAt) }); })),
      version: h('input', { type: 'text', placeholder: '1.0' }),
      resultType: h('select', null, Object.keys(RESULT).map(function (k) { return h('option', { value: k, text: RESULT[k] }); })),
      recommendedTime: h('input', { type: 'time' }), rangeFrom: h('input', { type: 'time' }), rangeTo: h('input', { type: 'time' }),
      alternativeTimes: h('input', { type: 'text', placeholder: 'örn. 14:18, 14:42' }),
      compatibilityScore: h('input', { type: 'number', min: '0', max: '100', step: '0.1' }), matchedEvents: h('input', { type: 'number', min: '0' }), totalEvents: h('input', { type: 'number', min: '0', value: String(d.events.length) }),
      stability: h('select', null, h('option', { value: '', text: '—' }), h('option', { value: 'yuksek', text: 'Yüksek' }), h('option', { value: 'orta', text: 'Orta' }), h('option', { value: 'dusuk', text: 'Düşük' })),
      summary: h('textarea', { maxlength: '1200' }), changeNote: h('input', { type: 'text', maxlength: '300', placeholder: 'Sürüm değişikliği açıklaması (ör. 1.1 açıklama düzeltmesi)' }),
    };
    var allowDownload = h('input', { type: 'checkbox', checked: true }), notifyApp = h('input', { type: 'checkbox', checked: true }), notifyEmail = h('input', { type: 'checkbox' });
    var used = d.reports.map(function (r) { return r.version; });
    var next = '1.0'; if (used.length) { var top = used.map(Number).sort(function (a, b) { return b - a; })[0]; next = (Math.floor(top * 10 + 1) / 10).toFixed(1); }
    f.version.value = next;
    function sync() {
      var t = f.resultType.value;
      f.recommendedTime.disabled = !(t === 'aday_saat' || t === 'coklu_aday');
      f.rangeFrom.disabled = f.rangeTo.disabled = !(t === 'aday_aralik' || t === 'aday_saat');
      f.alternativeTimes.disabled = t === 'ek_veri' || t === 'ayrim_yok';
      if (f.recommendedTime.disabled) f.recommendedTime.value = '';
    }
    f.resultType.addEventListener('change', sync); sync();
    function payload() {
      var nOrNull = function (el) { return el.value === '' || el.disabled ? null : Number(el.value); };
      var tOrNull = function (el) { return el.value === '' || el.disabled ? null : el.value.slice(0, 5); };
      return {
        documentId: f.documentId.value, version: f.version.value.trim(), resultType: f.resultType.value,
        recommendedTime: tOrNull(f.recommendedTime), rangeFrom: tOrNull(f.rangeFrom), rangeTo: tOrNull(f.rangeTo),
        alternativeTimes: f.alternativeTimes.disabled ? [] : f.alternativeTimes.value.split(/[,\s]+/).filter(Boolean),
        compatibilityScore: nOrNull(f.compatibilityScore), matchedEvents: nOrNull(f.matchedEvents), totalEvents: nOrNull(f.totalEvents),
        stability: f.stability.value || null, summary: f.summary.value.trim() || null, changeNote: f.changeNote.value.trim() || null, allowDownload: allowDownload.checked,
      };
    }
    function save() {
      if (!pdfs.length) return Promise.reject(new Error('Önce sonuç PDF\'ini yükleyin.'));
      var p = payload();
      return (editing ? api('PUT', '/v1/admin/rectification/applications/' + id + '/reports/' + editing, p) : api('POST', '/v1/admin/rectification/applications/' + id + '/reports', p))
        .then(function (j) { editing = j.id; return j.id; });
    }
    function finalCheck(reportId, p) {
      var doc = pdfs.filter(function (x) { return x.id === p.documentId; })[0] || {};
      var conf = h('input', { type: 'text', placeholder: d.reference, autocomplete: 'off' });
      var bg = h('div', { class: 'modal-bg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Yayın son kontrolü' });
      var ok = btn('Raporu Yayınla', function () {
        api('POST', '/v1/admin/rectification/applications/' + id + '/reports/' + reportId + '/publish', { confirmReference: conf.value.trim(), notifyApp: notifyApp.checked, notifyEmail: notifyEmail.checked })
          .then(function () { document.body.removeChild(bg); toast('Rapor yayınlandı.'); return reload(id); }).catch(fail);
      }, 'gold');
      add(bg, h('div', { class: 'modal' }, h('h2', { text: 'Yayın öncesi son kontrol' }), kv([
        ['Başvuru numarası', d.reference], ['Raporun gideceği kullanıcı', d.email], ['İlgili profil', (d.birth || {}).label], ['PDF dosyası', doc.fileName], ['Rapor sürümü', p.version],
        ['Sonuç', RESULT[p.resultType] + (p.recommendedTime ? ' · ' + p.recommendedTime : '') + (p.rangeFrom && p.rangeTo ? ' · ' + p.rangeFrom + '–' + p.rangeTo : '') + (p.alternativeTimes.length ? ' · alternatifler ' + p.alternativeTimes.join(', ') : '')],
        ['Bildirim', [notifyApp.checked ? 'uygulama içi' : null, notifyEmail.checked ? 'e-posta' : null].filter(Boolean).join(', ') || 'yok'], ['PDF indirme', p.allowDownload ? 'açık' : 'kapalı (yalnız görüntüleme)'],
      ]), d.reports.some(function (r) { return r.status === 'published'; }) ? h('div', { class: 'warnbox', text: 'Yayındaki önceki sürüm "yerini yeni sürüme bıraktı" olarak işaretlenecek; kullanıcı yalnız yeni sürümü görecek.' }) : null,
        field('Onay için başvuru numarasını yazın', conf), h('div', { class: 'row', style: 'margin-top:12px' }, ok, btn('Vazgeç', function () { document.body.removeChild(bg); }, 'sec'))));
      document.body.appendChild(bg); conf.focus();
    }
    var form = h('div', null,
      pdfs.length ? null : h('div', { class: 'warnbox', text: 'Rapor özeti için önce sonuç PDF\'ini yükleyin.' }),
      h('div', { class: 'f2' }, field('Sonuç PDF\'i', f.documentId), field('Rapor sürümü (ör. 1.0, 1.1, 2.0)', f.version), field('Sonuç türü', f.resultType), field('Önerilen aday saat', f.recommendedTime),
        field('Aday aralık başı', f.rangeFrom), field('Aday aralık sonu', f.rangeTo), field('Alternatif adaylar', f.alternativeTimes), field('Uyum puanı (0–100)', f.compatibilityScore),
        field('Uyumlu olay sayısı', f.matchedEvents), field('Toplam olay sayısı', f.totalEvents), field('Sonuç kararlılığı', f.stability), field('Değişiklik açıklaması', f.changeNote)),
      field('Genel Özet (kullanıcıya görünür)', f.summary),
      h('p', { class: 'note', text: 'Sonuç yoksa (ek veri gerekiyor / ayrım yapılamadı) saat ya da puan girilmez; kullanıcı ekranında "aday saati profile uygula" düğmesi yalnız aday saat sonucunda etkin olur. Özet, yüklenen PDF ile tutarlı olmalıdır.' }),
      h('h3', { text: 'Yayın seçenekleri' }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, disabled: true }), 'Kullanıcı hesabında görüntülensin (yayınlanınca)'),
      h('label', { class: 'check' }, allowDownload, 'PDF indir düğmesi aktif olsun'),
      h('p', { class: 'note', text: 'Kapalıyken yalnız indirme düğmesi gizlenir; uygulama içi görüntüleme için dosya yine kullanıcının cihazına gönderilir.' }),
      h('label', { class: 'check' }, notifyApp, 'Kullanıcıya bildirim gönder (uygulama içi; mobil anlık bildirim altyapısı kurulunca o da gönderilir)'),
      h('label', { class: 'check' }, notifyEmail, 'E-posta ile haber ver'),
      h('div', { class: 'row', style: 'margin-top:12px' },
        btn('Taslak Olarak Kaydet', function () { save().then(function () { toast('Taslak kaydedildi (kullanıcıya görünmez).'); return reload(id); }).catch(fail); }, 'sec'),
        btn('Raporu Yayınla', function () { var p = payload(); save().then(function (rid) { finalCheck(rid, p); }).catch(fail); }, 'gold')));
    function edit(r) {
      editing = r.id; f.documentId.value = r.documentId; f.version.value = r.version; f.resultType.value = r.resultType; sync();
      f.recommendedTime.value = r.recommendedTime || ''; f.rangeFrom.value = r.rangeFrom || ''; f.rangeTo.value = r.rangeTo || ''; f.alternativeTimes.value = (r.alternativeTimes || []).join(', ');
      f.compatibilityScore.value = r.compatibilityScore == null ? '' : r.compatibilityScore; f.matchedEvents.value = r.matchedEvents == null ? '' : r.matchedEvents; f.totalEvents.value = r.totalEvents == null ? '' : r.totalEvents;
      f.stability.value = r.stability || ''; f.summary.value = r.summary || ''; f.changeNote.value = r.changeNote || ''; allowDownload.checked = r.allowDownload;
      form.scrollIntoView({ behavior: 'smooth' }); toast(r.version + ' taslağı düzenleniyor.');
    }
    return h('div', { class: 'card' }, h('h2', { text: 'Rapor özeti ve yayın' }), form,
      h('h3', { text: 'Rapor sürümleri' }),
      table(['Sürüm', 'Sonuç', 'Durum', 'Oluşturma', 'Yayın', 'Okundu', ''], d.reports.map(function (r) {
        return [r.version, RESULT[r.resultType] + (r.recommendedTime ? ' · ' + r.recommendedTime : ''), REPSTATUS[r.status] || r.status, dt(r.createdAt), dt(r.publishedAt), r.readAt ? dt(r.readAt) : '—',
          h('div', { class: 'row' },
            r.status === 'draft' ? btn('Düzenle', function () { edit(r); }, 'sec') : null,
            r.status === 'draft' ? btn('Yayınla', function () { finalCheck(r.id, { documentId: r.documentId, version: r.version, resultType: r.resultType, recommendedTime: r.recommendedTime, rangeFrom: r.rangeFrom, rangeTo: r.rangeTo, alternativeTimes: r.alternativeTimes || [], allowDownload: r.allowDownload }); }, 'gold') : null,
            r.status === 'published' ? btn('Yayından kaldır', function () {
              if (!confirm(r.version + ' sürümü yayından kaldırılacak; kullanıcı raporu göremeyecek. Devam edilsin mi?')) return;
              api('POST', '/v1/admin/rectification/applications/' + id + '/reports/' + r.id + '/unpublish').then(function () { toast('Yayından kaldırıldı.'); return reload(id); }).catch(fail);
            }, 'danger') : null,
            btn('PDF', function () { openDoc(id, r.documentId); }, 'sec'))];
      })));
  }

  // ---------- ayarlar (§11, §50, K58–K60) ----------
  function settingsView() {
    show(h('p', { class: 'muted', text: 'Yükleniyor…' }));
    api('GET', '/v1/admin/rectification/settings').then(function (s) {
      var owner = state.role === 'yonetici';
      var std = h('input', { type: 'number', min: '1', step: '0.01', value: String(s.standardPriceKurus / 100), disabled: !owner });
      var prem = h('input', { type: 'number', min: '1', step: '0.01', value: String(s.premiumPriceKurus / 100), disabled: !owner });
      var accepting = h('input', { type: 'checkbox', checked: s.acceptingApplications });
      var cap = h('input', { type: 'number', min: '0', value: String(s.weeklyCapacity) });
      var days = h('input', { type: 'number', min: '1', max: '90', value: String(s.deliveryDays) });
      var exp = h('input', { type: 'checkbox', checked: s.externalExportEnabled, disabled: !owner });
      var sens = h('input', { type: 'checkbox', checked: s.sensitiveCategoriesEnabled, disabled: !owner });
      var att = h('input', { type: 'checkbox', checked: s.adminEmailAttachmentsEnabled, disabled: !owner });
      var cfg = h('textarea', { style: 'min-height:160px;font-family:monospace;font-size:12.5px', disabled: !owner, value: s.engineConfig ? JSON.stringify(s.engineConfig, null, 2) : '' });
      function saveAll() {
        var p = { acceptingApplications: accepting.checked, weeklyCapacity: Number(cap.value), deliveryDays: Number(days.value) };
        if (owner) {
          var sk = Math.round(Number(std.value) * 100), pk = Math.round(Number(prem.value) * 100);
          if (sk !== s.standardPriceKurus) p.standardPriceKurus = sk;
          if (pk !== s.premiumPriceKurus) p.premiumPriceKurus = pk;
          if (exp.checked !== s.externalExportEnabled) p.externalExportEnabled = exp.checked;
          if (sens.checked !== s.sensitiveCategoriesEnabled) p.sensitiveCategoriesEnabled = sens.checked;
          if (att.checked !== s.adminEmailAttachmentsEnabled) p.adminEmailAttachmentsEnabled = att.checked;
          var raw = cfg.value.trim();
          var cur = s.engineConfig ? JSON.stringify(s.engineConfig, null, 2) : '';
          if (raw !== cur) { try { p.engineConfig = raw ? JSON.parse(raw) : null; } catch (e) { toast('Motor yapılandırması geçerli JSON değil.', true); return; } }
          if ((p.standardPriceKurus || p.premiumPriceKurus) && !confirm('Sunucudaki fiyat değişir; mağaza ürün fiyatları (Google Play Console, App Store Connect) kendiliğinden değişmez. Mağaza fiyatını da güncellediniz mi?')) return;
        }
        api('PATCH', '/v1/admin/rectification/settings', p).then(function () { toast('Ayarlar kaydedildi.'); settingsView(); }).catch(fail);
      }
      show(h('h1', { text: 'Hizmet ayarları' }),
        owner ? null : h('div', { class: 'warnbox', text: 'Fiyat, hukuki koşula bağlı anahtarlar ve motor yapılandırması yalnız hizmet sahibi rolüyle değiştirilir.' }),
        h('div', { class: 'card' }, h('h2', { text: 'Fiyat' }), h('div', { class: 'f2' }, field('Standart hizmet bedeli (TL)', std), field('Premium üyelere özel bedel (TL)', prem)),
          h('div', { class: 'warnbox', text: 'Uygulamada gösterilen ve tahsil edilen fiyat mağaza ürününden gelir. Burada değiştirdiğiniz fiyatı Google Play Console ve App Store Connect\'te de aynı yapın; aksi hâlde kullanıcı farklı fiyat görebilir.' })),
        h('div', { class: 'card' }, h('h2', { text: 'Başvuru kabulü ve teslimat' }),
          h('label', { class: 'check' }, accepting, 'Yeni başvuru kabul ediliyor'),
          h('div', { class: 'f2' }, field('Haftalık kapasite (0 = sınırsız)', cap), field('Teslim süresi (gün, 1–90)', days)),
          h('p', { class: 'note', text: 'Teslim süresi gerçek kapasiteye göre belirlenir ve kullanıcıya bu şekilde gösterilir. Kapasite dolunca yeni başvuru kabulü kapatılabilir.' })),
        h('div', { class: 'card' }, h('h2', { text: 'Hukuki koşula bağlı özellikler' }),
          h('label', { class: 'check' }, exp, 'Harici değerlendirme dışa aktarımı (K58: yurt dışı aktarım ve açık rıza metinleri tamamlanınca)'),
          h('label', { class: 'check' }, sens, 'Hassas olay kategorileri (K59: sağlık vb. özel nitelikli veri için hukuki dayanak tamamlanınca)'),
          h('label', { class: 'check' }, att, 'Yönetici e-postasına teknik dosya eki (varsayılan kapalı; dosyalar panelden indirilir)')),
        h('div', { class: 'card' }, h('h2', { text: 'Motor yapılandırması' }), h('p', { class: 'note', text: 'Boş bırakılırsa varsayılan yapılandırma kullanılır. Etkin sürüm: ' + (s.engineConfigVersion || 'varsayılan') + '. Kaydetmeden önce sunucuda doğrulanır.' }), cfg),
        h('p', null, btn('Ayarları kaydet', saveAll)), h('p', { class: 'note', text: 'Son güncelleme: ' + dt(s.updatedAt) + '. Her değişiklik denetim kaydına yazılır.' }));
    }).catch(fail);
  }

  // ---------- yönlendirme ----------
  function render() {
    if (!state.admin) { loginView(); return; }
    api('GET', '/v1/admin/me').then(function (me) {
      state.role = me.role;
      document.getElementById('nav').hidden = false;
      var hash = location.hash.replace(/^#/, '') || '/';
      var m = hash.match(/^\/basvuru\/([0-9a-f-]{36})$/);
      if (m) detailView(m[1]);
      else if (hash === '/ayarlar') settingsView();
      else { var qi = hash.indexOf('?'); var params = {}; if (qi >= 0) new URLSearchParams(hash.slice(qi + 1)).forEach(function (v, k) { params[k] = v; }); homeView(params); }
    }).catch(function () { loginView(); });
  }
  window.addEventListener('hashchange', render);
  render();
})();
