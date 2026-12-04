import type { FastifyInstance } from 'fastify';

import { DEV_LEGAL_CONTACT, LEGAL_EMAIL, LEGAL_NAME, type LegalContact } from '../privacy/legal-contact.ts';
import { PRE_CONTRACT_DATE, PRE_CONTRACT_VERSION, preContractSections } from '../privacy/pre-contract.ts';
import { sectionsHtml } from './legal-blocks.ts';
import { escapeHtml } from './terms-page.ts';
import { versionLabel } from '../privacy/version-label.ts';

/**
 * Mesafeli sözleşme ön bilgilendirme formu (GET /on-bilgilendirme): avukat onaylı metin (01.12.2026, privacy/pre-contract.ts).
 * Uygulamadaki satın alma ekranı ve satın alma sonrası e-posta bu sayfaya bağlantı verir. Sayfada betik yoktur.
 * Açık adres ve telefon sunucu ortamından gelir (LEGAL_CONTACT_*), HTML olarak kaçışlanır.
 */
const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const TITLE = 'Poseidon Astro Premium · Mesafeli Sözleşme Ön Bilgilendirme Formu';

export function preContractHtml(contact: LegalContact = DEV_LEGAL_CONTACT): string {
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>${TITLE}</h1>
  <p>Sürüm: ${escapeHtml(versionLabel(PRE_CONTRACT_VERSION))} · ${PRE_CONTRACT_DATE}</p>
${sectionsHtml(preContractSections(contact))}
</main>
</body>
</html>`;
}

/**
 * GET /on-bilgilendirme ve GET /v1/legal/seller (oturumsuz). İkincisi uygulamadaki ön bilgilendirme formunun 1. maddesi
 * içindir: uygulama paketine adres/telefon gömülmez, satın alma ekranı açılınca sunucudan okunur.
 */
export function registerPreContractPage(app: FastifyInstance, contact: LegalContact = DEV_LEGAL_CONTACT): void {
  const html = preContractHtml(contact);
  const seller = { name: LEGAL_NAME, address: contact.address, phone: contact.phone, email: LEGAL_EMAIL, version: PRE_CONTRACT_VERSION };
  app.get('/on-bilgilendirme', async (_request, reply) =>
    reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(html));
  app.get('/v1/legal/seller', async (_request, reply) => reply.header('cache-control', 'public, max-age=300').send(seller));
}
