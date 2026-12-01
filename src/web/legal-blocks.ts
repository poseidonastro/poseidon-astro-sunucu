import { escapeHtml } from './terms-page.ts';

/**
 * Onaylı yasal metinlerin (gizlilik politikası, ön bilgilendirme formu) yapısal gösterimi. Metin bir kez yazılır; web sayfası
 * (HTML) ve e-posta (düz metin) aynı bloklardan üretilir. Satır içi tek biçim: **kalın**.
 */
export type LegalBlock =
  | { readonly p: string }
  | { readonly ul: readonly string[] }
  | { readonly ol: readonly string[] }
  /** Başlık satırı olan tablo. */
  | { readonly table: { readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] } }
  /** İlk sütunu başlık olan iki sütunlu tablo (ör. satıcı bilgileri). */
  | { readonly kv: readonly (readonly [string, string])[] };

export type LegalSection = { readonly heading: string; readonly blocks: readonly LegalBlock[] };

const linkify = (escaped: string) =>
  escaped.replace(/https:\/\/[^\s<>"']+?(?=[.,;:)]?(?:\s|$|<))/g, (url) => `<a href="${url}" rel="noopener noreferrer">${url}</a>`);

/** Satır içi metin: önce kaçış, sonra **kalın** ve bağlantılar. */
export const inlineHtml = (s: string) => linkify(escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'));
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1');

function blockHtml(b: LegalBlock): string {
  if ('p' in b) return `    <p>${inlineHtml(b.p)}</p>`;
  if ('ul' in b) return `    <ul>\n${b.ul.map((i) => `      <li>${inlineHtml(i)}</li>`).join('\n')}\n    </ul>`;
  if ('ol' in b) return `    <ol>\n${b.ol.map((i) => `      <li>${inlineHtml(i)}</li>`).join('\n')}\n    </ol>`;
  if ('kv' in b) {
    const rows = b.kv.map(([k, v]) => `      <tr><th>${inlineHtml(k)}</th><td>${inlineHtml(v)}</td></tr>`).join('\n');
    return `    <div class="tablo"><table>\n${rows}\n    </table></div>`;
  }
  const head = `      <tr>${b.table.head.map((h) => `<th>${inlineHtml(h)}</th>`).join('')}</tr>`;
  const rows = b.table.rows.map((r) => `      <tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join('')}</tr>`).join('\n');
  return `    <div class="tablo"><table>\n${head}\n${rows}\n    </table></div>`;
}

export function sectionsHtml(sections: readonly LegalSection[]): string {
  return sections
    .map((s) => `  <section>\n    <h2>${inlineHtml(s.heading)}</h2>\n${s.blocks.map(blockHtml).join('\n')}\n  </section>`)
    .join('\n');
}

function blockText(b: LegalBlock): string {
  if ('p' in b) return plain(b.p);
  if ('ul' in b) return b.ul.map((i) => `- ${plain(i)}`).join('\n');
  if ('ol' in b) return b.ol.map((i, n) => `${n + 1}. ${plain(i)}`).join('\n');
  if ('kv' in b) return b.kv.map(([k, v]) => `${plain(k)}: ${plain(v)}`).join('\n');
  const { head, rows } = b.table;
  return rows.map((r) => `- ${r.map((c, n) => `${plain(head[n] ?? '')}: ${plain(c)}`).join(' · ')}`).join('\n');
}

/** Düz metin (e-posta gövdesi için). Bölümler boş satırla ayrılır. */
export function sectionsText(sections: readonly LegalSection[]): string {
  return sections.map((s) => [plain(s.heading), ...s.blocks.map(blockText)].join('\n')).join('\n\n');
}
