/* Poseidon Astro Destek Merkezi (04.12.2026): arama, talep formu, taleplerim ve takip.
   Sunucudan gelen bütün metinler textContent ile yazılır (HTML olarak yorumlanmaz). Üçüncü taraf kod yoktur. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var STATUS = { alindi: 'Alındı', inceleniyor: 'İnceleniyor', yanitlandi: 'Yanıtlandı', tamamlandi: 'Tamamlandı' };
  var CATEGORY = { hesap: 'Hesap ve profil işlemleri', premium: 'Premium ve abonelik', 'odeme-iade': 'Ödeme ve iade', hesaplama: 'Astrolojik hesaplama sorunu',
    rektifikasyon: 'Rektifikasyon', teknik: 'Teknik sorun', gizlilik: 'Gizlilik ve KVKK', oneri: 'Öneri ve geri bildirim', diger: 'Diğer',
    'abonelik-odeme': 'Abonelik ve ödeme sorunları', 'magaza-iade': 'Mağaza tarafından yönlendirilen iade talepleri', cayma: 'Cayma hakkı başvurusu',
    fesih: 'Yasal fesih başvurusu', 'kalan-sure-iade': 'Kullanılmayan abonelik süresine ilişkin iade', 'ayipli-hizmet': 'Ayıplı hizmet bildirimi',
    'tuketici-diger': 'Diğer tüketici hakları' };
  var PLATFORM = { web: 'Web sitesi', ios: 'iOS', android: 'Android' };
  var openedAt = Date.now();

  // Web sitesindeki oturum (telefon uygulamasının web sürümüyle aynı anahtar): sekmeye özel sessionStorage, "Beni hatırla"
  // seçildiyse localStorage (mobile/src/auth/token-store.ts)
  var token = null;
  // İki depo ayrı okunur: biri hata atarsa (gizli pencere, engelli depolama) diğeri yine denenir (denetçi e821c92)
  try { token = window.sessionStorage.getItem('poseidon.session'); } catch (e) { token = null; }
  if (!token) { try { token = window.localStorage.getItem('poseidon.session'); } catch (e) { token = null; } }

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function fmt(iso) { try { return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' }); } catch (e) { return iso; } }
  function api(method, url, body, auth) {
    var h = { 'accept': 'application/json', 'x-poseidon-platform': 'web' };
    if (body) h['content-type'] = 'application/json';
    if (auth && token) h.authorization = 'Bearer ' + token;
    return fetch(url, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined, credentials: 'omit', cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function show(box, ok, nodes) {
    box.className = 'status ' + (ok ? 'ok' : 'bad');
    box.textContent = '';
    (Array.isArray(nodes) ? nodes : [nodes]).forEach(function (n) { box.appendChild(typeof n === 'string' ? document.createTextNode(n) : n); });
  }
  var NET_ERR = 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.';

  // ---- Arama: Türkçe karakterler ve büyük/küçük harf farkı gözetilmez ----
  function norm(s) {
    return (s || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, function (c) { return { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' }[c]; })
      .replace(/i̇/g, 'i').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  var index = [];
  $$('details.qa').forEach(function (d) {
    var q = $('summary', d).textContent;
    index.push({ title: q, group: 'SSS · ' + d.getAttribute('data-group'), href: '#' + d.id, hay: norm(q + ' ' + d.getAttribute('data-keys')), body: norm($('.ans', d).textContent), qa: d });
  });
  $$('.cat').forEach(function (a) {
    index.push({ title: a.getAttribute('data-title'), group: 'Destek kategorisi', href: a.getAttribute('href'), hay: norm(a.getAttribute('data-title') + ' ' + a.getAttribute('data-text')), body: '' });
  });
  $$('#yardim-konulari li').forEach(function (li) {
    index.push({ title: li.getAttribute('data-title'), group: li.getAttribute('data-group'), href: li.getAttribute('data-href'), hay: norm(li.getAttribute('data-title') + ' ' + li.getAttribute('data-text')), body: '' });
  });
  function search(qs) {
    var words = norm(qs).split(' ').filter(function (w) { return w.length > 1; });
    if (!words.length) return null;
    return index.map(function (it) {
      var score = 0;
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (it.hay.indexOf(w) >= 0) score += 3; else if (it.body.indexOf(w) >= 0) score += 1; else return null;
      }
      return { it: it, score: score };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score; }).slice(0, 8);
  }
  var input = $('#ara'), out = $('#sonuclar'), timer = null;
  function openTarget(href) {
    if (!href || href.charAt(0) !== '#') return;
    var t = document.getElementById(href.slice(1));
    if (t && t.tagName === 'DETAILS') { t.open = true; t.classList.add('hit'); setTimeout(function () { t.classList.remove('hit'); }, 2500); }
  }
  function render() {
    var res = search(input.value);
    out.textContent = '';
    if (!res) return;
    if (!res.length) {
      var none = el('div', 'none');
      none.appendChild(el('span', null, 'Aradığınız konuya ilişkin bir sonuç bulunamadı. Destek ekibimizle iletişime geçebilirsiniz.'));
      var b = el('a', 'btn btn-gold btn-sm', 'Destek Talebi Oluştur'); b.href = '#talep';
      none.appendChild(b); out.appendChild(none); return;
    }
    out.appendChild(el('p', 'count', res.length + ' sonuç bulundu'));
    var ul = el('ul');
    res.forEach(function (r) {
      var li = el('li'), a = el('a');
      a.href = r.it.href; a.appendChild(el('small', null, r.it.group)); a.appendChild(document.createTextNode(r.it.title));
      a.addEventListener('click', function () { openTarget(r.it.href); });
      li.appendChild(a); ul.appendChild(li);
    });
    out.appendChild(ul);
  }
  if (input) input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(render, 120); });

  // Adres #soru-kimligi ile gelinirse soru açılır
  function onHash() {
    var h = location.hash;
    if (h.indexOf('#takip=') === 0) return;
    openTarget(h);
    if (h === '#taleplerim') selectTab('takip');
  }
  window.addEventListener('hashchange', onHash);

  // ---- Sekmeler ----
  var tabs = { yeni: $('#sek-yeni'), takip: $('#sek-takip') };
  function selectTab(k) {
    Object.keys(tabs).forEach(function (n) {
      var on = n === k;
      tabs[n].setAttribute('aria-selected', on ? 'true' : 'false');
      tabs[n].tabIndex = on ? 0 : -1;
      $('#pan-' + n).hidden = !on;
    });
  }
  Object.keys(tabs).forEach(function (k) {
    tabs[k].addEventListener('click', function () { selectTab(k); });
    tabs[k].addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var n = k === 'yeni' ? 'takip' : 'yeni'; selectTab(n); tabs[n].focus(); e.preventDefault(); }
    });
  });
  // Kategori önseçimi: kategori kartları ve "Yasal Başvuru Oluştur" düğmesi (kullanıcı formda değiştirebilir)
  $$('a[data-kategori]').forEach(function (a) {
    a.addEventListener('click', function () { selectTab('yeni'); var s = $('#f-kategori'); if (s) s.value = a.getAttribute('data-kategori'); });
  });

  // ---- E-posta kopyala ----
  var copyBtn = $('#eposta-kopyala');
  if (copyBtn && navigator.clipboard) {
    copyBtn.hidden = false;
    copyBtn.addEventListener('click', function () {
      navigator.clipboard.writeText(copyBtn.getAttribute('data-copy')).then(function () { $('#kopya-durum').textContent = 'E-posta adresi kopyalandı.'; },
        function () { $('#kopya-durum').textContent = 'Kopyalanamadı; adresi seçerek kopyalayabilirsiniz.'; });
    });
  }

  // ---- Talep formu ----
  var form = $('#talep-formu');
  var plat = $('#f-platform');
  if (plat && !plat.value) { var ua = navigator.userAgent || ''; plat.value = /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : 'web'; }
  function fieldError(input, msg) {
    var id = input.id + '-hata', old = document.getElementById(id);
    if (old) old.remove();
    input.removeAttribute('aria-invalid');
    var desc = (input.getAttribute('aria-describedby') || '').split(' ').filter(function (x) { return x && x !== id; });
    if (msg) {
      input.setAttribute('aria-invalid', 'true');
      var e = el('span', 'err', msg); e.id = id; input.parentNode.appendChild(e); desc.push(id);
    }
    if (desc.length) input.setAttribute('aria-describedby', desc.join(' ')); else input.removeAttribute('aria-describedby');
    return !msg;
  }
  function validate() {
    var ok = true, first = null;
    function chk(inp, msg) { var r = fieldError(inp, msg); if (!r && !first) first = inp; ok = ok && r; }
    var em = $('#f-eposta');
    chk(em, em.readOnly ? null : (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em.value.trim()) ? null : 'Geçerli bir e-posta adresi yazın.'));
    chk($('#f-kategori'), $('#f-kategori').value ? null : 'Bir kategori seçin.');
    chk($('#f-platform'), $('#f-platform').value ? null : 'Platformu seçin.');
    var sv = $('#f-surum').value.trim();
    chk($('#f-surum'), !sv || /^[0-9A-Za-z.() -]{1,20}$/.test(sv) ? null : 'Sürümü rakam ve nokta ile yazın (ör. 0.1.3).');
    chk($('#f-konu'), $('#f-konu').value.trim().length >= 3 ? null : 'Konu en az 3 karakter olmalı.');
    chk($('#f-mesaj'), $('#f-mesaj').value.trim().length >= 20 ? null : 'Mesajınız en az 20 karakter olmalı.');
    if (first) first.focus();
    return ok;
  }
  var sending = false;
  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending || !validate()) return;
    sending = true;
    var btn = $('#f-gonder'), box = $('#f-durum');
    btn.disabled = true; btn.textContent = 'Gönderiliyor…';
    var body = { kategori: $('#f-kategori').value, platform: $('#f-platform').value, konu: $('#f-konu').value, mesaj: $('#f-mesaj').value, web: $('#f-web').value, acilis: openedAt };
    var sv = $('#f-surum').value.trim(); if (sv) body.surum = sv;
    if (!$('#f-eposta').readOnly) body.eposta = $('#f-eposta').value.trim();
    api('POST', '/v1/destek/talepler', body, true).then(function (r) {
      if (r.status === 201 && r.body.talepNo) {
        var parts = [el('strong', null, r.body.mesaj), el('br'), document.createTextNode('Talep numaranız: '), el('code', null, r.body.talepNo)];
        if (r.body.takipAdresi) {
          parts.push(el('br'), document.createTextNode('Takip bağlantınız e-posta adresinize gönderildi. Bağlantı size özeldir; ayrıca buradan da kaydedebilirsiniz: '));
          var a = el('a', null, 'Talebimi görüntüle'); a.href = r.body.takipAdresi; parts.push(a);
        } else {
          parts.push(el('br'), document.createTextNode('Talebinizi "Taleplerim ve takip" sekmesinde görebilirsiniz.'));
          loadMine();
        }
        show(box, true, parts);
        form.reset(); if (token && myEmail) { $('#f-eposta').value = myEmail; }
        plat.value = body.platform;
        openedAt = Date.now();
      } else {
        show(box, false, (r.body && r.body.message) || 'Talebiniz gönderilemedi. Lütfen tekrar deneyin.');
      }
      box.focus();
    }, function () { show(box, false, NET_ERR); box.focus(); }).then(function () {
      sending = false; btn.disabled = false; btn.textContent = 'Destek Talebini Gönder';
    });
  });

  // ---- Talep gösterimi (taleplerim ve takip) ----
  function ticketNode(t, replyCtx) {
    var box = el('article', 'tk');
    var head = el('div', 'tk-head');
    var left = el('div');
    left.appendChild(el('strong', null, t.konu));
    left.appendChild(el('div', 'meta', t.talepNo + ' · ' + (CATEGORY[t.kategori] || '') + ' · ' + (PLATFORM[t.platform] || '') + ' · ' + fmt(t.olusturma)));
    head.appendChild(left);
    head.appendChild(el('span', 'badge ' + t.durum, STATUS[t.durum] || t.durum));
    box.appendChild(head);
    var msgs = el('div', 'msgs');
    (t.mesajlar || []).forEach(function (m) {
      var d = el('div', 'msg ' + m.yazar);
      d.appendChild(el('small', null, (m.yazar === 'destek' ? 'Poseidon Astro Destek' : 'Siz') + ' · ' + fmt(m.tarih)));
      d.appendChild(document.createTextNode(m.metin));
      msgs.appendChild(d);
    });
    box.appendChild(msgs);
    if (t.durum !== 'tamamlandi') {
      var f = el('form'); f.noValidate = true;
      var fid = 'yanit-' + t.talepNo;
      var lab = el('label', null, 'Yanıt yazın'); lab.htmlFor = fid;
      var ta = el('textarea'); ta.id = fid; ta.maxLength = 4000;
      var wrap = el('div', 'field'); wrap.appendChild(lab); wrap.appendChild(ta);
      var b = el('button', 'btn btn-line btn-sm', 'Yanıtı gönder'); b.type = 'submit';
      var st = el('div', 'status'); st.setAttribute('role', 'status');
      f.appendChild(wrap); f.appendChild(b); f.appendChild(st);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        if (ta.value.trim().length < 2) { show(st, false, 'Lütfen mesajınızı yazın.'); return; }
        b.disabled = true;
        var body = { talepNo: t.talepNo, mesaj: ta.value };
        if (replyCtx.key) body.anahtar = replyCtx.key;
        api('POST', '/v1/destek/yanit', body, !replyCtx.key).then(function (r) {
          b.disabled = false;
          if (r.status === 201) { replyCtx.reload(); } else show(st, false, (r.body && r.body.message) || 'Gönderilemedi.');
        }, function () { b.disabled = false; show(st, false, NET_ERR); });
      });
      box.appendChild(f);
    } else {
      box.appendChild(el('p', 'meta', 'Bu talep tamamlandı. Yeni bir konu için yeni talep oluşturabilirsiniz.'));
    }
    return box;
  }

  var myEmail = null;
  function loadMine() {
    if (!token) return;
    api('GET', '/v1/destek/taleplerim', null, true).then(function (r) {
      if (r.status !== 200) return;
      myEmail = r.body.eposta;
      var em = $('#f-eposta');
      if (myEmail && em) { em.value = myEmail; em.readOnly = true; }
      // Aboneliğin mağazası biliniyorsa önce o mağazanın bağlantıları
      if (r.body.aboneMagaza) {
        var g = $('.store-group[data-magaza="' + r.body.aboneMagaza + '"]');
        if (g) { g.parentNode.insertBefore(g, g.parentNode.firstChild); $$('.lnk', g).forEach(function (l) { l.classList.add('prio'); }); }
      }
      var list = $('#taleplerim-liste');
      list.textContent = '';
      $('#taleplerim').hidden = false;
      if (!r.body.talepler.length) list.appendChild(el('p', 'meta', 'Henüz destek talebiniz yok.'));
      r.body.talepler.forEach(function (t) { list.appendChild(ticketNode(t, { reload: loadMine })); });
    }, function () { /* oturum yok sayılır */ });
  }

  function track(no, key) {
    var box = $('#t-durum'), outEl = $('#takip-sonuc');
    api('POST', '/v1/destek/takip', { talepNo: no, anahtar: key }).then(function (r) {
      outEl.textContent = '';
      if (r.status === 200) { box.className = 'status'; outEl.appendChild(ticketNode(r.body, { key: key, reload: function () { track(no, key); } })); }
      else show(box, false, (r.body && r.body.message) || 'Talep bulunamadı.');
    }, function () { show(box, false, NET_ERR); });
  }
  var tf = $('#takip-formu');
  if (tf) tf.addEventListener('submit', function (e) {
    e.preventDefault();
    var no = $('#t-no').value.trim().toLocaleUpperCase('tr-TR').replace(/İ/g, 'I'), key = $('#t-anahtar').value.trim();
    if (!/^PA-\d{4}-\d{6,}$/.test(no) || !/^[A-Za-z0-9_-]{24}$/.test(key)) { show($('#t-durum'), false, 'Talep numarasını (PA-2026-000001 biçiminde) ve 24 karakterlik takip anahtarını kontrol edin.'); return; }
    track(no, key);
  });

  // E-postadaki takip bağlantısı: /destek#takip=PA-2026-000001.ANAHTAR (anahtar adres çubuğundan hemen silinir)
  var m = /^#takip=(PA-\d{4}-\d{6,})\.([A-Za-z0-9_-]{24})$/.exec(location.hash);
  if (m) {
    selectTab('takip');
    $('#t-no').value = m[1];
    try { history.replaceState(null, '', location.pathname + '#talep'); } catch (e) { /* yok sayılır */ }
    track(m[1], m[2]);
    var sec = document.getElementById('talep'); if (sec) sec.scrollIntoView();
  } else {
    onHash();
  }
  loadMine();
})();
