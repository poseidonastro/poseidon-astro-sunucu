import type { FastifyInstance } from 'fastify';

import { PRE_CONTRACT_DRAFT_NOTE, PRE_CONTRACT_VERSION, preContractSections, type PreContractSection } from '../privacy/pre-contract.ts';
import { escapeHtml } from './terms-page.ts';

/**
 * Mesafeli sözleşme ön bilgilendirme formu (GET /on-bilgilendirme). TASLAK — avukat onayı bekliyor (privacy/pre-contract.ts).
 * Uygulamadaki satın alma ekranı ve satın alma sonrası e-posta bu sayfaya bağlantı verir. Sayfada betik yoktur.
 */
const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const TITLE = 'Mesafeli Sözleşme Ön Bilgilendirme Formu';

const linkify = (escaped: string) =>
  escaped.replace(/https:\/\/[^\s<>"']+?(?=[.,;:)]?(?:\s|$))/g, (url) => `<a href="${url}" rel="noopener noreferrer">${url}</a>`);

export function preContractHtml(sections: readonly PreContractSection[] = preContractSections()): string {
  const body = sections
    .map((s) => `  <section>\n    <h2>${escapeHtml(s.heading)}</h2>\n${s.paragraphs.map((p) => `    <p>${linkify(escapeHtml(p))}</p>`).join('\n')}\n  </section>`)
    .join('\n');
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
  <p>Sürüm: ${escapeHtml(PRE_CONTRACT_VERSION)} · <strong>${escapeHtml(PRE_CONTRACT_DRAFT_NOTE)}</strong></p>
${body}
</main>
</body>
</html>`;
}

export function registerPreContractPage(app: FastifyInstance): void {
  const html = preContractHtml();
  app.get('/on-bilgilendirme', async (_request, reply) =>
    reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(html));
}
