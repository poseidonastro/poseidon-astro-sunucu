import { readFileSync } from 'node:fs';

import type { FastifyRequest } from 'fastify';

import { DEV_LEGAL_CONTACT, type LegalContact } from '../privacy/legal-contact.ts';
import { TERMS_VERSION } from '../privacy/terms.ts';
import { versionLabel } from '../privacy/version-label.ts';
import { PRIVACY_POLICY_DATE, PRIVACY_POLICY_VERSION } from './privacy-policy-page.ts';
import { escapeHtml } from './terms-page.ts';

/**
 * İngilizce Kullanım Koşulları ve Gizlilik Politikası sayfaları (hukuki inceleme H20, 22.12.2026; yayın engeli hazırlığı).
 *
 * KAPALI: yalnız sunucu ortamında LEGAL_EN_PUBLISHED=true iken GET /kosullar?lang=en ve GET /gizlilik?lang=en İngilizce
 * metni döner. Bayrak kapalıyken (varsayılan) iki rota bugünkü Türkçe sayfayı aynen döner; sorgu dizgisi yok sayılır.
 * Bayrak avukat onayından sonra açılır; mobil uygulamadaki tek açma noktası mobile/src/legal/links.ts LEGAL_EN_PUBLISHED.
 *
 * Kaynak: backend/content/hukuk/en/*.md (çeviri taslakları). Yayımlanan kısım yalnız metin gövdesidir: dosyanın başındaki
 * "awaiting legal review" notu, "# ..." başlığı ve çevirmen notu (ilk "## " maddesinden önceki her şey) ile sondaki
 * "---" + "## Notes for legal review" bölümü sayfaya girmez. Koşullar metnindeki avukat imza bloğu, Türkçe sayfadaki gibi
 * atılır (kullanıcı kararı 02.12.2026). Gizlilik metnindeki adres yer tutucusu sunucu ortamındaki adresle doldurulur.
 *
 * Biçim: "## " madde, "### " alt başlık, boş satırla ayrılan paragraflar, "- " liste, "| ... |" tablo, **kalın**; bütün metin
 * HTML'e kaçışlanır, yalnız https:// adresleri bağlantıya çevrilir. Sayfada betik yoktur.
 */

export const EN_TERMS_SOURCE = new URL('../../content/hukuk/en/kullanim-kosullari-2026-12-22-v4.en.md', import.meta.url);
export const EN_PRIVACY_SOURCE = new URL('../../content/hukuk/en/gizlilik-politikasi.en.md', import.meta.url);

const TERMS_TITLE_EN = 'Terms of Use and Subscription Agreement';
const PRIVACY_TITLE_EN = 'Privacy Policy and KVKK Information Notice';
const NOTES_HEADING = '## Notes for legal review';
const ADDRESS_PLACEHOLDER = /\[address — [^\]]*\]/;

/** İstek İngilizce sayfa mı istiyor (?lang=en)? Yalnız bayrak açıkken çağrılır. */
export function wantsEnglish(request: FastifyRequest): boolean {
  const q = request.query as Record<string, unknown> | undefined;
  return q?.lang === 'en';
}

/**
 * Yayımlanacak gövde satırları: ilk "## " maddesinden "## Notes for legal review" bölümüne kadar; sondaki "---" ve boş
 * satırlar ile avukat imza bloğu ("Ad Soyad" + "Attorney") atılır. Gövdede iç not kalmışsa hata verir (yanlışlıkla yayım olmasın).
 */
export function publishedEnLines(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.startsWith('## '));
  if (start < 0) throw new Error('İngilizce yasal metinde madde başlığı yok');
  const notes = lines.indexOf(NOTES_HEADING);
  const body = lines.slice(start, notes < 0 ? lines.length : notes);
  const trim = () => { while (body.length && (body[body.length - 1]!.trim() === '' || body[body.length - 1]!.trim() === '---')) body.pop(); };
  trim();
  const last = body.length - 1;
  if (last >= 1 && body[last]!.trim() === 'Attorney' && body[last - 1]!.trim() !== '' && !body[last - 1]!.startsWith('#')
    && (last < 2 || body[last - 2]!.trim() === '')) {
    body.length = last - 1;
    trim();
  }
  for (const l of body) {
    if (l.startsWith('>') || /awaiting legal review|Notes for legal review|\[Translator/i.test(l)) {
      throw new Error(`İngilizce yasal metnin gövdesinde iç not var: ${l.slice(0, 80)}`);
    }
  }
  return body;
}

function linkify(escaped: string): string {
  return escaped.replace(/https:\/\/[^\s<>"']+?(?=[.,;:)]?(?:\s|$|<))/g, (url) => `<a href="${url}" rel="noopener noreferrer">${url}</a>`);
}

/** Satır içi: kaçışla, **kalın**, https:// bağlantısı. */
function inline(s: string): string {
  return linkify(escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'));
}

const tableCells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isSeparator = (line: string) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(line.trim());

/** Gövde satırlarını HTML bölümlerine çevirir. */
export function enLegalToHtml(lines: readonly string[]): string {
  const out: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let table: string[][] = [];
  let open = false;
  const flush = () => {
    if (para.length) out.push(`    <p>${para.map(inline).join('<br>\n')}</p>`);
    if (list.length) out.push(`    <ul>\n${list.map((li) => `      <li>${inline(li)}</li>`).join('\n')}\n    </ul>`);
    if (table.length) {
      const [head, ...rows] = table;
      out.push('    <table>',
        `      <thead><tr>${head!.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`,
        '      <tbody>',
        ...rows.map((r) => `        <tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`),
        '      </tbody>',
        '    </table>');
    }
    para = [];
    list = [];
    table = [];
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.startsWith('## ')) {
      flush();
      if (open) out.push('  </section>');
      out.push('  <section>', `    <h2>${inline(line.slice(3))}</h2>`);
      open = true;
    } else if (line.startsWith('### ')) {
      flush();
      out.push(`    <h3>${inline(line.slice(4))}</h3>`);
    } else if (line === '') {
      flush();
    } else if (line.startsWith('|')) {
      if (para.length || list.length) flush();
      if (!isSeparator(line)) table.push(tableCells(line));
    } else if (line.startsWith('- ')) {
      if (para.length || table.length) flush();
      list.push(line.slice(2));
    } else {
      if (list.length || table.length) flush();
      para.push(line);
    }
  }
  flush();
  if (open) out.push('  </section>');
  return out.join('\n');
}

function page(title: string, version: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poseidon Astro · ${title}</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · ${title}</h1>
  <p>Version: ${escapeHtml(version)}</p>
${body}
</main>
</body>
</html>`;
}

export function termsPageHtmlEn(markdown: string = readFileSync(EN_TERMS_SOURCE, 'utf8')): string {
  return page(TERMS_TITLE_EN, versionLabel(TERMS_VERSION), enLegalToHtml(publishedEnLines(markdown)));
}

export function privacyPolicyHtmlEn(contact: LegalContact = DEV_LEGAL_CONTACT, markdown: string = readFileSync(EN_PRIVACY_SOURCE, 'utf8')): string {
  const lines = publishedEnLines(markdown);
  const i = lines.findIndex((l) => ADDRESS_PLACEHOLDER.test(l));
  if (i < 0) throw new Error('İngilizce gizlilik metninde adres yer tutucusu yok');
  lines[i] = lines[i]!.replace(ADDRESS_PLACEHOLDER, () => contact.address);
  if (lines.some((l) => l.includes('`'))) throw new Error('İngilizce gizlilik metninde doldurulmamış yer tutucu var');
  return page(PRIVACY_TITLE_EN, `${versionLabel(PRIVACY_POLICY_VERSION)} · ${PRIVACY_POLICY_DATE}`, enLegalToHtml(lines));
}
