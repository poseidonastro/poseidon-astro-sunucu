import type { FastifyInstance } from 'fastify';

import { FAQ_GROUPS_EN } from '../support/content-en.ts';
import { registerSupportCenter, supportHtml } from '../support/page.ts';
import { APPLICATION_EN } from '../profiles/consent.ts';
import { escapeHtml } from './terms-page.ts';

/**
 * Destek sayfası (GET /destek; App Store "Destek URL'si"). 04.12.2026'dan beri Destek Merkezi (support/page.ts):
 * SSS, arama, destek talebi, abonelik yönetimi, hesap ve veri işlemleri, yasal bağlantılar.
 *
 * Avukat cevabı m.13 (22.12.2026): İngilizce destek sayfası (/destek?lang=en) yalnız LEGAL_EN_PUBLISHED açıkken sunulur;
 * kapalıyken (varsayılan) Türkçe Destek Merkezi döner. İngilizce sayfa betiksizdir: Türkçe SSS'nin tam çevirisi (aynı gruplar
 * ve sorular; support/content-en.ts), iletişim, abonelik ve iade kanalları (mağazanın reddi ön koşul değildir), yasal başvurular,
 * hesap silme, yakın profili başvuruları ve İngilizce yasal belgelerin bağlantıları. Destek talebi formu Türkçe Destek
 * Merkezi'ndedir (betik gerektirir); İngilizce sayfa ona bağlantı verir.
 * EN: hukuki inceleme bekliyor (bu dosyadaki İngilizce metinler taslaktır; not sayfada gösterilmez).
 */
export const SUPPORT_HTML = supportHtml(2026);

const p = (t: string) => `    <p>${escapeHtml(t)}</p>`;

/** SSS bağlantıları Türkçe yollarla yazılır; İngilizcesi yayımlanan belgeler İngilizce sayfayı açar. */
const EN_HREF: Readonly<Record<string, string>> = { '/gizlilik': '/gizlilik?lang=en', '/kosullar': '/kosullar?lang=en', '/hesap-silme': '/hesap-silme?lang=en' };
export const enHref = (href: string): string => EN_HREF[href] ?? href;

/** Satır içi biçim (Türkçe Destek Merkezi ile aynı): kaçış, **kalın**, [metin](adres). */
function inlineEn(s: string): string {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, href: string) => {
      const url = enHref(href);
      return /^https:\/\//.test(url) ? `<a href="${url}" rel="noopener noreferrer">${text}</a>` : `<a href="${url}">${text}</a>`;
    });
}

const FAQ_EN = FAQ_GROUPS_EN.map((g) => [
  `  <section id="sss-${g.id}">`,
  `    <h2>${escapeHtml(g.title)}</h2>`,
  ...g.items.flatMap((f) => [`    <h3 id="${f.id}">${escapeHtml(f.q)}</h3>`, ...f.a.map((t) => `    <p>${inlineEn(t)}</p>`)]),
  '  </section>',
].join('\n')).join('\n');

export const SUPPORT_HTML_EN = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poseidon Astro · Support and Contact</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · Support and Contact</h1>
  <p>For any question about the app, your account, Premium, or your rights, write to <a href="mailto:destek@poseidonastro.com">destek@poseidonastro.com</a>.</p>
  <h2>Frequently Asked Questions</h2>
${FAQ_EN}
  <section id="talep">
    <h2>Support requests</h2>
${p('You can create and track a support request with the form in the support center: https://www.poseidonastro.com/destek#talep (the form is in Turkish). If you prefer, write to destek@poseidonastro.com. For your security, do not share your password, payment card details, or unnecessary personal information.')}
  </section>
  <section id="abonelik">
    <h2>Subscription management</h2>
${p('Paid subscriptions are purchased only through the Apple App Store or Google Play. You can turn off automatic renewal in the subscription settings of the store where you made the purchase; the “Manage My Subscription” button in the app takes you there. Turning off automatic renewal does not by itself create an automatic right to a refund for the current period; your statutory rights are reserved.')}
  </section>
  <section id="iade-islemleri">
    <h2>Refunds</h2>
${p('You can submit standard refund requests through the official store channels: App Store: https://reportaproblem.apple.com/ · Google Play: https://support.google.com/googleplay/workflow/9813244')}
  </section>
  <section id="yasal-basvuru">
    <h2>Legal requests and support</h2>
${p('You may also send requests concerning statutory withdrawal, termination, refunds for unused subscription time, defective service, and your other consumer rights to destek@poseidonastro.com or through the “Legal Requests and Support” section of the Subscription Management screen in the app.')}
${p('You do not need to have applied to the relevant app store first, and the store does not need to have rejected a refund request, before you make these requests.')}
${p('Any amounts that must be refunded will be refunded within the periods required by applicable law. The consumer’s rights under mandatory law are reserved.')}
  </section>
  <section id="hesap-veri">
    <h2>Account and data</h2>
${p('In the app, under Profile → Account and data, you can download a copy of your data and delete your account. If the app is not installed, use the account deletion page: https://www.poseidonastro.com/hesap-silme?lang=en')}
  </section>
  <section>
    <h2>If someone added your birth details</h2>
${APPLICATION_EN.map(p).join('\n')}
  </section>
  <section>
    <h2>My Friends</h2>
${p('You can remove a friendship at any time on the My Friends screen. To report unwanted invitations, abuse, harassment, or privacy violations, use the block and report features in the app.')}
  </section>
  <section id="yasal">
    <h2>Legal documents</h2>
    <ul>
      <li><a href="/kosullar?lang=en">Terms of Use and Subscription Agreement</a></li>
      <li><a href="/gizlilik?lang=en">Privacy Policy and KVKK Information Notice</a></li>
      <li><a href="/on-bilgilendirme">Preliminary Information Form</a> (in Turkish; the app shows it in English before purchase)</li>
    </ul>
  </section>
</main>
</body>
</html>`;

export function registerSupportPage(app: FastifyInstance, enPublished = false): void {
  registerSupportCenter(app, undefined, enPublished ? SUPPORT_HTML_EN : undefined);
}
