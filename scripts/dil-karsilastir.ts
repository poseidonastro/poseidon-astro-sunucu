/**
 * Türkçe ve İngilizce çıktıyı karşılaştırır (dil-altin.ts klasörleri): yapı, sayı ve makine değerleri aynı olmalı; metinlerde
 * derece/tarih gibi sayılar korunmalı; İngilizcede Türkçe harf ya da kesinlik sözcüğü kalmamalı.
 * Kullanım: node scripts/dil-karsilastir.ts <tr klasörü> <en klasörü> [dosya deseni] [--kalan]
 *   --kalan: henüz çevrilmemiş (iki dilde aynı ya da Türkçe harfli) metinleri dosya ve alan bazında sayar.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const kalan = args.includes('--kalan');
const [trDir, enDir, pattern = '.'] = args.filter((a) => !a.startsWith('--'));
const re = new RegExp(pattern);
const TR = /[çğışöüÇĞİŞÖÜ]/;
const CERTAIN = /\b(will|definitely|certainly|guaranteed?|always|never|destined|fated|inevitabl[ey]|bound to|sure to|going to|meant to be|promises|must)\b/i;
/** Kullanıcının ya da yer adının geldiği alanlar: Türkçe harf serbest. */
const NAME_FIELDS = /(^|\.)(label|etiket|ad1|ad2|yerAdi|placeName)$/;
const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => x.replace(',', '.')).sort().join(' ');
const issues = new Map<string, string[]>();
const add = (kind: string, where: string) => issues.set(kind, [...(issues.get(kind) ?? []), where]);
const left = new Map<string, number>();
let texts = 0, translated = 0;
const walk = (f: string, path: string, a: unknown, b: unknown): void => {
  if (typeof a === 'string' && typeof b === 'string') {
    const text = /\s/.test(a.trim()) || TR.test(a);
    if (!text) { if (a !== b && !/^[A-ZÇĞİÖŞÜ\p{Sc}°]/u.test(a) && !/^[a-z]+$/.test(b)) add('değer', `${f} ${path}: ${a} ≠ ${b}`); return; }
    texts++;
    if (TR.test(b) && !NAME_FIELDS.test(path)) { const k = path.replace(/\[\d+\]/g, '[]'); left.set(k, (left.get(k) ?? 0) + 1); if (a !== b) add('karışık dil', `${f} ${path}: ${b.slice(0, 160)}`); return; }
    if (a !== b) translated++;
    if (CERTAIN.test(b)) add('kesinlik', `${f} ${path}: ${b.match(new RegExp(`.{0,60}${CERTAIN.source}.{0,40}`, 'i'))?.[0]}`);
    if (numbers(a) !== numbers(b)) add('sayı', `${f} ${path}: [${numbers(a)}] ≠ [${numbers(b)}] ${b.slice(0, 120)}`);
    if (/\{|\}|undefined|\bthe the\b|\b(a) [aeiou]\w+|\ban [bcdfgjklmnpqrstvwxyz]\w+| {2}|\.\.(?!\.)|\s[,.;]/i.test(b)) add('biçim', `${f} ${path}: ${b.match(/.{0,50}(\{|\}|undefined|\bthe the\b|\ba [aeiou]\w+|\ban [bcdfgjklmnpqrstvwxyz]\w+| {2}|\.\.(?!\.)|\s[,.;]).{0,40}/i)?.[0]}`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) { add('yapı', `${f} ${path}: ${a.length} ≠ ${b.length} öge`); return; }
    a.forEach((x, i) => walk(f, `${path}[${i}]`, x, b[i])); return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a) || !(k in b)) add('yapı', `${f} ${path}.${k}: bir dilde yok`); else walk(f, path ? `${path}.${k}` : k, (a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]);
    }
    return;
  }
  if (!Object.is(a, b)) add('değer', `${f} ${path}: ${String(a)} ≠ ${String(b)}`);
};
const parse = (d: string, f: string) => { const [st, ...rest] = readFileSync(join(d, f), 'utf8').split('\n'); return { st, body: JSON.parse(rest.join('\n')) as unknown }; };
for (const f of readdirSync(trDir!).filter((x) => re.test(x))) {
  const a = parse(trDir!, f), b = parse(enDir!, f);
  if (a.st !== b.st) add('durum', `${f}: ${a.st} ≠ ${b.st}`);
  walk(f, '', a.body, b.body);
}
for (const [k, v] of issues) console.log(`\n## ${k}: ${v.length}\n${v.slice(0, 25).join('\n')}`);
if (kalan) console.log(`\n## çevrilmemiş alanlar\n${[...left].sort((x, y) => y[1] - x[1]).slice(0, 80).map(([k, n]) => `${n}\t${k}`).join('\n')}`);
console.log(`\nMetin ${texts}, çevrilmiş ${translated}, Türkçe kalan ${[...left.values()].reduce((x, y) => x + y, 0)}`);
