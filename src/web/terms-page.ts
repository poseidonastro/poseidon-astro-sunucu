import { readFileSync } from 'node:fs';

import type { FastifyInstance } from 'fastify';

import { TERMS_VERSION } from '../privacy/terms.ts';
import { termsPageHtmlEn, wantsEnglish } from './legal-en-pages.ts';
import { versionLabel } from '../privacy/version-label.ts';

/**
 * Kullanım Koşulları ve Abonelik Sözleşmesi web sayfası (GET /kosullar; avukat imzalı metin 29.11.2026, v4: 22.12.2026 avukat cevabı m.2,
 * v5: 26.12.2026 aylık plan deneme süresi 3 gün).
 * Metin, docs/hukuk/kullanim-kosullari-2026-12-26-v5.md dosyasının imaja giren birebir kopyasından (content/hukuk/) açılışta
 * okunur; iki dosyanın aynı olduğu testle korunur. Metin yalnız avukat onayıyla değişir; değişince yeni dosya, yeni
 * TERMS_VERSION ve kullanıcılardan yeniden onay gerekir. Sayfada betik yoktur; stil hesap silme sayfasınınkiyle aynıdır.
 *
 * Dosyanın başındaki "# ..." başlığı ve "> ..." notları yayımlanan metnin parçası değildir (aktarım notu); sayfa ilk
 * "## " maddesinden başlar. Biçim: "## " madde başlığı, boş satırla ayrılan paragraflar (paragraf içi satır sonu korunur),
 * "- " ile başlayan satırlar liste. Bütün metin HTML'e kaçışlanarak yazılır; yalnız https:// adresleri bağlantıya çevrilir.
 */

export const TERMS_SOURCE = new URL('../../content/hukuk/kullanim-kosullari-2026-12-26-v5.md', import.meta.url);

const TITLE = 'Kullanım Koşulları ve Abonelik Sözleşmesi';

const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Kaçışlanmış metindeki https:// adreslerini bağlantı yapar (sondaki nokta/virgül adrese dahil edilmez). */
function linkify(escaped: string): string {
  return escaped.replace(/https:\/\/[^\s<>"']+?(?=[.,;:)]?(?:\s|$))/g, (url) => `<a href="${url}" rel="noopener noreferrer">${url}</a>`);
}

const inline = (s: string) => linkify(escapeHtml(s));

/**
 * Yayımlanan sözleşme satırları: ilk "## " maddesinden başlar; sondaki avukat imza bloğu ("Ad Soyad" + "Avukat") atılır.
 * Kullanıcı kararı (02.12.2026): metni hazırlayan avukatın adı sözleşmenin amacı için gerekli olmayan kişisel veridir;
 * sayfada ve sözleşme kopyası e-postasında yayımlanmaz. İmzalı kaynak dosya (kayıt) değişmez.
 */
export function publishedTermsLines(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.startsWith('## '));
  if (start < 0) throw new Error('Kullanım koşulları metninde madde başlığı yok');
  const body = lines.slice(start);
  while (body.length && body[body.length - 1]!.trim() === '') body.pop();
  const last = body.length - 1;
  if (last >= 1 && body[last]!.trim() === 'Avukat' && body[last - 1]!.trim() !== '' && !body[last - 1]!.startsWith('## ')
    && (last < 2 || body[last - 2]!.trim() === '')) {
    body.length = last - 1;
    while (body.length && body[body.length - 1]!.trim() === '') body.pop();
  }
  return body;
}

/** Sözleşme metnini (md alt kümesi) HTML bölümlerine çevirir. Bilinmeyen biçimler düz paragraf olarak kaçışlanır. */
export function termsToHtml(markdown: string): string {
  const out: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let open = false;
  const flush = () => {
    if (para.length) out.push(`    <p>${para.map(inline).join('<br>\n')}</p>`);
    if (list.length) out.push(`    <ul>\n${list.map((li) => `      <li>${inline(li)}</li>`).join('\n')}\n    </ul>`);
    para = [];
    list = [];
  };
  for (const raw of publishedTermsLines(markdown)) {
    const line = raw.trimEnd();
    if (line.startsWith('## ')) {
      flush();
      if (open) out.push('  </section>');
      out.push('  <section>', `    <h2>${inline(line.slice(3))}</h2>`);
      open = true;
    } else if (line === '') {
      flush();
    } else if (line.startsWith('- ')) {
      if (para.length) flush();
      list.push(line.slice(2));
    } else {
      if (list.length) flush();
      para.push(line);
    }
  }
  flush();
  if (open) out.push('  </section>');
  return out.join('\n');
}

export function termsPageHtml(markdown: string): string {
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poseidon Astro · ${TITLE}</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · ${TITLE}</h1>
  <p>Sürüm: ${escapeHtml(versionLabel(TERMS_VERSION))}</p>
${termsToHtml(markdown)}
</main>
</body>
</html>`;
}

/**
 * enPublished (H20, LEGAL_EN_PUBLISHED; varsayılan false): true ise GET /kosullar?lang=en İngilizce metni döner
 * (legal-en-pages.ts). false iken rota bugünkü gibi yalnız Türkçe sayfayı döner.
 */
export function registerTermsPage(app: FastifyInstance, enPublished = false): void {
  const html = termsPageHtml(readFileSync(TERMS_SOURCE, 'utf8'));
  if (!enPublished) {
    app.get('/kosullar', async (_request, reply) =>
      reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(html));
    return;
  }
  const htmlEn = termsPageHtmlEn();
  app.get('/kosullar', async (request, reply) => {
    const en = wantsEnglish(request);
    return reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').header('content-language', en ? 'en' : 'tr')
      .type('text/html; charset=utf-8').send(en ? htmlEn : html);
  });
}
