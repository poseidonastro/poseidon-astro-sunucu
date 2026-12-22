import { readFileSync } from 'node:fs';

import type { FastifyInstance, FastifyReply } from 'fastify';

import { escapeHtml } from '../web/terms-page.ts';
import { APP_STORE_URL, APPLE_REFUND_URL, CATEGORY_CARDS, FAQ_GROUPS, GOOGLE_REFUND_URL, HELP_TOPICS, SUBSCRIPTION_TEXTS, SUPPORT_EMAIL, type IconName } from './content.ts';
import { CATEGORIES, GENERAL_CATEGORIES, LEGAL_CATEGORIES, PLATFORMS } from './tickets.ts';

/**
 * Poseidon Astro Destek Merkezi sayfası (GET /destek; talimat 04.12.2026). App Store "Destek URL'si" de bu adrestir.
 * Sunucuda üretilen HTML: arama motorları ve betiği kapalı tarayıcılar bütün yardım içeriğini görür. Betik (destek.js) yalnız
 * aramayı, talep formunu ve talep takibini çalıştırır; satır içi betik ya da stil yoktur (sıkı CSP).
 * Sol menü ve renkler web sitesinin kabuğuyla aynıdır (WebShell.tsx NAV_GROUPS); bağlantılar sitenin sayfalarına gider.
 */
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "font-src 'self'", "connect-src 'self'",
  "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
].join('; ');

const ICON_PATHS: Record<IconName, string> = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z"/>',
  orbit: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-30 12 12)"/><circle cx="19.5" cy="7.5" r="1.2"/>',
  tool: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  chat: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 10h8M8 13h5"/>',
  support: '<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/><path d="M19 19c0 1.5-1.5 2.5-4 2.5h-2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  store: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};
const icon = (n: IconName) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON_PATHS[n]}</svg>`;

/** **kalın** ve [metin](adres) biçimi; önce kaçış yapılır. Dış bağlantılar yeni sekmede değil, rel ile açılır. */
function rich(s: string): string {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t: string, href: string) =>
      `<a href="${href}"${href.startsWith('http') ? ' rel="noopener noreferrer"' : ''}>${t}</a>`)
    .replace(/destek@poseidonastro\.com(?![^<]*<\/a>)/g, `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`);
}
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

/** Web sitesi sol menüsü (WebShell.tsx NAV_GROUPS ile aynı sıra ve adlar). */
const NAV: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
  ['ASTROLOJİ ANALİZLERİ', [['Ana Sayfa', '/'], ['Doğum Haritası', '/modul/dogum-haritasi'], ['Transit', '/modul/transit-analizi'], ['Sinastri', '/modul/sinastri'], ['Solar Return', '/modul/solar-return'], ['Progresyon', '/modul/progresyon']]],
  ['KADİM SEMBOLLER', [['Tarot', '/modul/tarot'], ['Numeroloji', '/modul/numeroloji'], ['Rune', '/modul/rune']]],
  ['GÜNCEL ASTROLOJİ', [['Burçlar', '/modul/burclar'], ['Günlük Astroloji', '/modul/gunluk'], ['Ay Takvimi', '/modul/ay-takvimi'], ['Gezegen Saatleri', '/modul/gezegen-saatleri']]],
  ['BİLGİ VE EĞİTİM', [['Astroloji Sözlüğü', '/modul/sozluk']]],
];

const LOGO = '<a class="side-logo" href="/" aria-label="Poseidon Astro ana sayfa"><img src="/destek/logo.png" alt="" width="38" height="40"><span lang="en">POSEIDON<br>ASTRO</span></a>';

function sidebar(): string {
  const groups = NAV.map(([title, items], i) =>
    `<h2 id="nav-${i}">${title}</h2>\n${items.map(([label, href]) => `<a href="${href}">${label}</a>`).join('\n')}`).join('\n');
  return `<aside class="side" aria-label="Site menüsü">
  ${LOGO}
  <nav class="side-nav" aria-label="Modüller">
${groups}
  </nav>
  <a class="side-support" href="/destek" aria-current="page">Destek ve İletişim</a>
</aside>`;
}

function faqHtml(): string {
  return FAQ_GROUPS.map((g) => `
    <div class="faq-group" id="sss-${g.id}">
      <h3>${icon(g.icon)}${escapeHtml(g.title)}</h3>
${g.items.map((f) => `      <details class="qa" id="${f.id}" data-group="${escapeHtml(g.title)}" data-keys="${escapeHtml(f.keys ?? '')}">
        <summary>${escapeHtml(f.q)}</summary>
        <div class="ans">${f.a.map((p) => `<p>${rich(p)}</p>`).join('')}</div>
      </details>`).join('\n')}
    </div>`).join('\n');
}

function faqJsonLd(): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_GROUPS.flatMap((g) => g.items).map((f) => ({
      '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.map(plain).join(' ') },
    })),
  };
  // JSON içinde "</" kapanış etiketi oluşmasın
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

const ext = (href: string, title: string, sub: string, ic: IconName, attrs = '') =>
  `<a class="lnk" href="${href}" rel="noopener noreferrer"${attrs}>${icon(ic)}<span>${title}<small>${sub}</small></span><span class="ext" aria-hidden="true">↗</span></a>`;
const int = (href: string, title: string, sub: string, ic: IconName) =>
  `<a class="lnk" href="${href}">${icon(ic)}<span>${title}<small>${sub}</small></span></a>`;

export function supportHtml(year: number): string {
  const topics = HELP_TOPICS.map((t) => `<li data-title="${escapeHtml(t.title)}" data-text="${escapeHtml(t.text)}" data-href="${escapeHtml(t.href)}" data-group="${escapeHtml(t.group)}"></li>`).join('');
  const cards = CATEGORY_CARDS.map((c) => `
      <a class="cat" href="#sss-${c.id === 'oneri' ? 'talep' : c.id}"${c.id === 'oneri' ? ' data-kategori="oneri"' : ''} data-title="${escapeHtml(c.title)}" data-text="${escapeHtml(c.text)}">
        <span class="cat-ic">${icon(c.icon)}</span>
        <h3>${escapeHtml(c.title)}</h3>
        <p>${escapeHtml(c.text)}</p>
        <span class="go">${c.id === 'oneri' ? 'Görüşünüzü iletin' : 'Yardım konularını gör'} →</span>
      </a>`).join('').replace('href="#sss-talep"', 'href="#talep"');
  const opt = (k: keyof typeof CATEGORIES) => `<option value="${k}">${escapeHtml(CATEGORIES[k])}</option>`;
  const catOptions = `<optgroup label="Genel destek">${GENERAL_CATEGORIES.map(opt).join('')}</optgroup>`
    + `<optgroup label="Yasal başvurular (tüketici hakları)">${LEGAL_CATEGORIES.map(opt).join('')}</optgroup>`;
  const platOptions = (Object.keys(PLATFORMS) as Array<keyof typeof PLATFORMS>).map((k) => `<option value="${k}">${PLATFORMS[k]}</option>`).join('');

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Destek ve İletişim | Poseidon Astro</title>
<meta name="description" content="Poseidon Astro destek merkezine ulaşın. Hesap işlemleri, Premium üyelik, astrolojik analizler, teknik destek ve kullanıcı hakları hakkında bilgi alın.">
<link rel="canonical" href="https://www.poseidonastro.com/destek">
<meta property="og:title" content="Destek ve İletişim | Poseidon Astro">
<meta property="og:description" content="Poseidon Astro destek merkezi: sıkça sorulan sorular, destek talebi, abonelik yönetimi ve kullanıcı hakları.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://www.poseidonastro.com/destek">
<meta name="theme-color" content="#06121F">
<link rel="preload" href="/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/destek/destek.css">
<script type="application/ld+json">${faqJsonLd()}</script>
<script src="/destek/destek.js" defer></script>
</head>
<body>
<a class="skip" href="#icerik">İçeriğe geç</a>
<div class="shell">
${sidebar()}
<div class="main">
  <header class="topbar">
    ${LOGO}
    <a class="btn btn-line btn-sm" href="/">${icon('home')}Ana Sayfa</a>
  </header>
  <div class="crumbs">
    <nav aria-label="Konum"><ol><li><a href="/">Ana Sayfa</a></li><li aria-current="page">Destek ve İletişim</li></ol></nav>
    <a class="btn btn-line btn-sm" href="/">${icon('home')}Ana sayfaya dön</a>
  </div>
  <main id="icerik" class="wrap">

    <!-- 1. Karşılama -->
    <section class="hero" aria-labelledby="h-karsilama">
      <span class="hero-ic">${icon('support')}</span>
      <div>
        <h1><span lang="en">POSEIDON ASTRO</span> DESTEK MERKEZİ</h1>
        <h2 id="h-karsilama">Size Nasıl Yardımcı Olabiliriz?</h2>
        <p>Poseidon Astro deneyiminizle ilgili sorularınız, teknik destek talepleriniz ve önerileriniz için yanınızdayız.</p>
      </div>
    </section>

    <!-- 2. Arama -->
    <div class="search" role="search">
      <label for="ara">Yardım konusu arayın</label>
      <div class="search-box">${icon('search')}<input id="ara" type="search" placeholder="Yardıma ihtiyaç duyduğunuz konuyu arayın..." autocomplete="off" aria-controls="sonuclar" aria-describedby="ara-ipucu"></div>
      <p id="ara-ipucu" class="sr-only">Yazdıkça sonuçlar aşağıda listelenir.</p>
      <div id="sonuclar" class="results" aria-live="polite"></div>
      <ul id="yardim-konulari" hidden>${topics}</ul>
    </div>

    <!-- 3. Kategoriler -->
    <section class="blk" id="kategoriler" aria-labelledby="h-kategoriler">
      <div class="blk-head"><h2 id="h-kategoriler">Destek Kategorileri</h2></div>
      <div class="cats">${cards}
      </div>
    </section>

    <!-- 4. SSS -->
    <section class="blk" id="sss" aria-labelledby="h-sss">
      <div class="blk-head"><h2 id="h-sss">Sıkça Sorulan Sorular</h2></div>
${faqHtml()}
    </section>

    <!-- 5. Destek talebi -->
    <section class="blk" id="talep" aria-labelledby="h-talep">
      <div class="blk-head"><h2 id="h-talep">Destek Talebi Oluştur</h2></div>
      <p class="lead">Aradığınız cevabı bulamadıysanız destek ekibimize buradan yazabilirsiniz. Talebiniz kaydedilir ve size bir talep numarası verilir.</p>
      <div class="tabs" role="tablist" aria-label="Destek talebi">
        <button type="button" role="tab" id="sek-yeni" aria-controls="pan-yeni" aria-selected="true">Yeni talep</button>
        <button type="button" role="tab" id="sek-takip" aria-controls="pan-takip" aria-selected="false" tabindex="-1">Taleplerim ve takip</button>
      </div>
      <div class="ticket-grid">
        <div>
          <div id="pan-yeni" role="tabpanel" aria-labelledby="sek-yeni" class="card">
            <noscript><p class="note">Formu kullanmak için tarayıcınızda JavaScript açık olmalıdır. Dilerseniz <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> adresine yazabilirsiniz.</p></noscript>
            <form id="talep-formu" novalidate>
              <div class="hp" aria-hidden="true"><label for="f-web">Bu alanı boş bırakın</label><input id="f-web" name="web" type="text" tabindex="-1" autocomplete="off"></div>
              <div class="field">
                <label for="f-eposta">E-posta adresi</label>
                <input id="f-eposta" name="eposta" type="email" autocomplete="email" required maxlength="254" aria-describedby="f-eposta-ipucu">
                <span id="f-eposta-ipucu" class="hint">Yanıtımızı bu adrese göndeririz. Giriş yaptıysanız hesabınızın adresi kullanılır.</span>
              </div>
              <div class="row">
                <div class="field">
                  <label for="f-kategori">Destek kategorisi</label>
                  <select id="f-kategori" name="kategori" required><option value="">Seçin</option>${catOptions}</select>
                </div>
                <div class="field">
                  <label for="f-platform">Kullandığınız platform</label>
                  <select id="f-platform" name="platform" required><option value="">Seçin</option>${platOptions}</select>
                </div>
              </div>
              <div class="row">
                <div class="field">
                  <label for="f-surum">Uygulama sürümü (varsa)</label>
                  <input id="f-surum" name="surum" type="text" maxlength="20" inputmode="decimal" placeholder="ör. 0.1.3" aria-describedby="f-surum-ipucu">
                  <span id="f-surum-ipucu" class="hint">Uygulamada Profil › Hakkında ekranında görünür.</span>
                </div>
                <div class="field">
                  <label for="f-konu">Konu başlığı</label>
                  <input id="f-konu" name="konu" type="text" required minlength="3" maxlength="120">
                </div>
              </div>
              <div class="field">
                <label for="f-mesaj">Mesajınız</label>
                <textarea id="f-mesaj" name="mesaj" required minlength="20" maxlength="4000" aria-describedby="f-mesaj-ipucu"></textarea>
                <span id="f-mesaj-ipucu" class="hint">En az 20 karakter. Sorunu, hangi ekranda ve ne yaptığınızda oluştuğunu yazın.</span>
              </div>
              <p class="warn">Güvenliğiniz için lütfen şifrenizi, ödeme kartı bilgilerinizi veya gereksiz kişisel bilgilerinizi paylaşmayınız.</p>
              <div class="form-foot">
                <small>Talebinizdeki bilgiler yalnız destek amacıyla işlenir: <a href="/gizlilik">KVKK Aydınlatma Metni</a>.</small>
                <button class="btn btn-gold" type="submit" id="f-gonder">Destek Talebini Gönder</button>
              </div>
              <div id="f-durum" class="status" role="status" aria-live="polite" tabindex="-1"></div>
            </form>
          </div>
          <div id="pan-takip" role="tabpanel" aria-labelledby="sek-takip" class="card" hidden>
            <div id="taleplerim" hidden>
              <h3 class="side-card-title">Taleplerim</h3>
              <div id="taleplerim-liste" class="tlist"></div>
            </div>
            <form id="takip-formu" novalidate>
              <p class="meta">Giriş yapmadan oluşturduğunuz talebi, talep alındığında e-postanıza gönderilen takip bağlantısıyla açabilirsiniz. Bağlantıdaki talep numarası ve takip anahtarını buraya da yazabilirsiniz.</p>
              <div class="row">
                <div class="field"><label for="t-no">Talep numarası</label><input id="t-no" type="text" placeholder="PA-2026-000001" autocomplete="off" maxlength="20"></div>
                <div class="field"><label for="t-anahtar">Takip anahtarı</label><input id="t-anahtar" type="text" autocomplete="off" maxlength="24" spellcheck="false"></div>
              </div>
              <button class="btn btn-line" type="submit">Talebimi göster</button>
              <div id="t-durum" class="status" role="status" aria-live="polite"></div>
            </form>
            <div id="takip-sonuc"></div>
          </div>
        </div>
        <aside class="card side-card" aria-labelledby="h-eposta">
          <h3 id="h-eposta">E-posta ile destek</h3>
          <p>Dilerseniz doğrudan destek adresimize de yazabilirsiniz.</p>
          <div class="mail">${icon('mail')}<a href="mailto:${SUPPORT_EMAIL}" id="eposta-adresi">${SUPPORT_EMAIL}</a>
            <button type="button" class="btn btn-line btn-sm" id="eposta-kopyala" data-copy="${SUPPORT_EMAIL}" hidden>${icon('copy')}Kopyala</button></div>
          <p class="meta" id="kopya-durum" role="status" aria-live="polite"></p>
          <p>KVKK kapsamındaki başvurularınızı, kimliğinizin doğrulanabilmesi için hesabınızda kayıtlı e-posta adresinizden gönderin.</p>
        </aside>
      </div>
    </section>

    <!-- 6. Abonelik (abonelik yönetimi revizyonu 04.12.2026 §13: genel sayfada kişisel abonelik bilgisi gösterilmez) -->
    <section class="blk" id="abonelik" aria-labelledby="h-abonelik">
      <div class="blk-head"><h2 id="h-abonelik">Premium Abonelik Yönetimi</h2></div>
      <p class="lead">Premium aboneliğinizi satın aldığınız platform üzerinden yönetebilir, iade işlemleri ve yasal başvurularınız için aşağıdaki yolları kullanabilirsiniz.</p>
      <div class="card">
        <h3 class="card-h">Aboneliğimi Yönet</h3>
        <div id="magaza-gruplari">
          <div class="store-group" data-magaza="app_store">
            <h3>APP STORE (iPhone, iPad)</h3>
            <div class="links">${ext('https://apps.apple.com/account/subscriptions', 'App Store Abonelik Yönetimi', 'Apple aboneliklerinizi görüntüleyin veya iptal edin', 'store')}</div>
          </div>
          <div class="store-group" data-magaza="google_play">
            <h3>GOOGLE PLAY (Android)</h3>
            <div class="links">${ext('https://play.google.com/store/account/subscriptions', 'Google Play Abonelik Yönetimi', 'Google Play aboneliklerinizi görüntüleyin veya iptal edin', 'store')}</div>
          </div>
        </div>
        <div class="links">${int('/abonelik', 'Abonelik Bilgilerim', 'Giriş yaptıysanız üyelik türü, paket, yenileme tarihi ve platform', 'user')}</div>
        <p class="note">${escapeHtml(SUBSCRIPTION_TEXTS.silmeUyarisi)}</p>
      </div>

      <div class="card" id="iade-islemleri">
        <h3 class="card-h">İade İşlemleri</h3>
        <p>${escapeHtml(SUBSCRIPTION_TEXTS.iade)}</p>
        <div class="links">
          ${ext(APPLE_REFUND_URL, 'App Store İade Talebi', 'Apple’ın resmi sorun bildirme ve iade sayfası', 'doc')}
          ${ext(GOOGLE_REFUND_URL, 'Google Play İade Talebi', 'Google’ın resmi iade talebi sayfası', 'doc')}
        </div>
      </div>

      <div class="card" id="yasal-basvuru">
        <h3 class="card-h">Yasal Başvuru ve Destek</h3>
        <p>${escapeHtml(SUBSCRIPTION_TEXTS.yasal)}</p>
        <p class="meta">${escapeHtml(SUBSCRIPTION_TEXTS.belgeKoprusu)} Premium şartı aranmaz; başvuru Premium üyeliğinizi kapatmaz.</p>
        <p class="actions"><a class="btn btn-line" href="#talep" data-kategori="tuketici-diger" data-yasal="1">Yasal Başvuru Oluştur</a>
          <a class="mail-link" href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>
        <p class="meta">Premium yalnız App Store ve Google Play üzerinden satın alınır; web sitesinde satış yapılmaz. İptal, cayma, fesih ve iade koşulları: <a href="/kosullar">Kullanım Koşulları</a> 8–9. maddeler ve <a href="/on-bilgilendirme">Ön Bilgilendirme Formu</a> 5–7. maddeler.</p>
      </div>
    </section>

    <!-- 7. Hesap ve kişisel veriler -->
    <section class="blk" id="hesap-veri" aria-labelledby="h-hesap">
      <div class="blk-head"><h2 id="h-hesap">Hesap ve Kişisel Veriler</h2></div>
      <p class="lead">Hesap silme, kişisel veri talepleri ve abonelik iptali birbirinden ayrı işlemlerdir.</p>
      <div class="links">
        ${int('/profil', 'Profilimi Yönet', 'Profillerinizi ve doğum bilgilerinizi düzenleyin (giriş gerekir)', 'user')}
        ${int('/hesap', 'Kişisel Verilerimin Kopyasını Talep Et', 'Profil › Hesap ve veriler › Verilerimi indir (giriş gerekir)', 'download')}
        ${int('/gizlilik', 'KVKK Başvurusu Yap', `Haklarınız ve başvuru yöntemi: Gizlilik Politikası 9. madde · ${SUPPORT_EMAIL}`, 'shield')}
        ${int('/hesap-silme', 'Hesabımı Sil', 'Uygulama yüklü olmasa da e-posta koduyla doğrulayarak silebilirsiniz', 'trash')}
      </div>
      <p class="note">Hesabınızı silmeden önce: hesabı silmek mağaza aboneliğini kendiliğinden iptal etmez ve ücretlendirme mağazada sürer. Önce aboneliğinizi satın aldığınız mağazadan iptal edin. Yedeklerdeki kopyalar ve yasal olarak saklanması gereken kayıtlar <a href="/gizlilik">Gizlilik Politikası</a> 7. maddedeki süreler sonunda silinir.</p>
    </section>

    <!-- 8. Yasal -->
    <section class="blk" id="yasal" aria-labelledby="h-yasal">
      <div class="blk-head"><h2 id="h-yasal">Yasal Bilgilendirmeler ve Kullanıcı Hakları</h2></div>
      <div class="legal">
        ${int('/gizlilik', 'Gizlilik Politikası ve KVKK Aydınlatma Metni', 'Tek belge', 'shield')}
        ${int('/kosullar', 'Kullanım Koşulları', 'Kullanım Koşulları ve Abonelik Sözleşmesi', 'doc')}
        ${int('/on-bilgilendirme', 'Ön Bilgilendirme Formu', 'Mesafeli sözleşme ön bilgilendirmesi', 'doc')}
        ${int('/kosullar', 'Mesafeli Satış ve Abonelik Koşulları', 'Kullanım Koşulları 6–8. maddeler', 'doc')}
        ${int('/on-bilgilendirme', 'İptal, Cayma ve İade Koşulları', 'Ön Bilgilendirme Formu 5–7. maddeler · Kullanım Koşulları 9. madde', 'doc')}
        ${int('/gizlilik', 'Kişisel Veri Başvuru Yöntemleri', 'Gizlilik Politikası 9. madde', 'shield')}
        ${int('/hesap-silme', 'Hesap ve Veri Silme', 'Hesap silme sayfası', 'trash')}
        ${int('/on-bilgilendirme', 'Satıcı ve Hizmet Sağlayıcı Bilgileri', 'Ön Bilgilendirme Formu 1. madde', 'user')}
      </div>
      <p class="meta">Çerezler: Web sitesi ve uygulama çerez, reklam ya da izleme (analiz) aracı kullanmaz; bu nedenle ayrı bir çerez politikası bulunmamaktadır. Giriş yaptığınızda yalnız hizmetin çalışması için zorunlu olan oturum anahtarı cihazınızda saklanır; web sitesinde &quot;Beni hatırla&quot; seçilmezse tarayıcı sekmesi kapanınca silinir, seçilirse en çok 90 gün saklanır; sonra yeniden kod istenir.</p>
      <h3 class="sub-h" id="acik-kaynak">Açık Kaynak Lisansları ve Yasal Atıflar</h3>
      <p class="meta">Gezegen konumları Swiss Ephemeris (© Astrodienst AG) ile hesaplanır. Kütüphane GNU AGPL-3.0 lisansıyla kullanıldığından sunucu kaynak kodu lisans gereği herkese açıktır: <a href="/kaynak-kodu">Kaynak kodu bildirimi</a>. Sitede kullanılan Cinzel, Cormorant Garamond ve Inter yazı tipleri SIL Open Font License 1.1 ile lisanslıdır.</p>
    </section>

    <!-- 9. Hakkında -->
    <section class="blk" id="hakkinda" aria-labelledby="h-hakkinda">
      <div class="card about">
        <img src="/destek/logo.png" alt="Poseidon Astro logosu" width="84" height="88">
        <div>
          <h2 id="h-hakkinda" class="about-h">Poseidon Astro Hakkında</h2>
          <p>Gökyüzünün bilgeliğini modern teknolojiyle buluşturan Poseidon Astro, hassas astronomik hesaplamalarla astrolojik analizler sunan kapsamlı bir astroloji platformudur.</p>
          <p>Doğum haritası, transit, sinastri, solar return, progresyon, tarot, numeroloji, rune, burç yorumları ve günlük astroloji gibi farklı alanları tek bir platformda bir araya getirir.</p>
          <p>Amacımız, astrolojiyi anlaşılır, erişilebilir ve nitelikli bir deneyime dönüştürerek kendinizi ve gökyüzünün sembolik dilini daha yakından keşfetmenize yardımcı olmaktır.</p>
          <p class="motto">Gökyüzünü keşfet, kendini tanı.</p>
          <p class="meta">Astrolojik, numerolojik ve sembolik yorumlar kişisel farkındalık içindir; kesin tahmin veya garanti içermez.</p>
        </div>
      </div>
    </section>

    <!-- 10. Uygulamalar -->
    <section class="blk" id="uygulamalar" aria-labelledby="h-uygulama">
      <div class="card apps">
        <div>
          <h2 id="h-uygulama">Poseidon Astro Her An Yanınızda</h2>
          <p>Gökyüzünü keşfetmeye mobil cihazınızdan devam edin.</p>
        </div>
        <div class="badges">
          <a href="${APP_STORE_URL}" rel="noopener noreferrer"><img src="/destek/app-store-rozet.svg" alt="App Store'dan indirin" width="144" height="48"></a>
          <span class="soon">${icon('store')}Google Play – Çok Yakında</span>
        </div>
      </div>
    </section>
  </main>

  <!-- 11. Alt bilgi -->
  <footer class="foot">
    <div class="wrap">
      <div>
        <p class="brand" lang="en">POSEIDON ASTRO</p>
        <p>Gökyüzünü keşfet, kendini tanı.</p>
        <p><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>
      </div>
      <div>
        <h2>Yasal</h2>
        <ul><li><a href="/gizlilik">Gizlilik Politikası ve KVKK Aydınlatma Metni</a></li><li><a href="/kosullar">Kullanım Koşulları</a></li><li><a href="/on-bilgilendirme">Ön Bilgilendirme Formu</a></li><li><a href="/hesap-silme">Hesap ve Veri Silme</a></li><li><a href="#acik-kaynak">Açık Kaynak Lisansları</a></li></ul>
      </div>
      <div>
        <h2>Destek</h2>
        <ul><li><a href="#sss">Sıkça Sorulan Sorular</a></li><li><a href="#talep">Destek Talebi Oluştur</a></li><li><a href="#abonelik">Abonelik Yönetimi</a></li><li><a href="/">Ana Sayfa</a></li></ul>
      </div>
    </div>
    <p class="copy">© ${year} Poseidon Astro. Tüm hakları saklıdır.</p>
  </footer>
</div>
</div>
</body>
</html>`;
}

const ASSET_DIR = new URL('./assets/', import.meta.url);
const asset = (name: string) => readFileSync(new URL(name, ASSET_DIR));
const ASSETS: Record<string, { readonly type: string; readonly body: Buffer }> = {
  'destek.css': { type: 'text/css; charset=utf-8', body: asset('destek.css') },
  'destek.js': { type: 'text/javascript; charset=utf-8', body: asset('destek.js') },
  'logo.png': { type: 'image/png', body: asset('logo.png') },
  'app-store-rozet.svg': { type: 'image/svg+xml', body: asset('app-store-rozet.svg') },
};

/** Yıl İstanbul saatine göre; sayfa önbellekte en çok 5 dakika kalır. */
const istanbulYear = (now: Date) => Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Istanbul', year: 'numeric' }).format(now));

/** enHtml (avukat cevabı m.13; yalnız LEGAL_EN_PUBLISHED açıkken verilir): /destek?lang=en İngilizce destek sayfasını döner. */
export function registerSupportCenter(app: FastifyInstance, now: () => Date = () => new Date(), enHtml?: string): void {
  const sendPage = async (request: { query?: unknown }, reply: FastifyReply) => {
    const q = request.query as Record<string, unknown> | undefined;
    if (enHtml && q?.lang === 'en') {
      return reply.header('content-security-policy', "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
        .header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(enHtml);
    }
    return reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(supportHtml(istanbulYear(now())));
  };
  app.get('/destek', sendPage);
  app.get('/destek/', sendPage);
  app.get('/destek/:dosya', async (request, reply) => {
    const a = ASSETS[(request.params as { dosya: string }).dosya];
    if (!a) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Bulunamadı.' });
    // SVG rozet de aynı sıkı CSP ile (içinde betik çalışmaz)
    return reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'").header('cache-control', 'public, max-age=3600')
      .header('x-content-type-options', 'nosniff').type(a.type).send(a.body);
  });
}
