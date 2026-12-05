/**
 * Y99-A geliştirme ölçümü: content/nlu/y99-gelistirme.json'daki etiketli sorularda konu doğruluğu.
 * Beklenen bütün konular (çok konulu soruda ikisi de) bulunmalı; egitim/arkadaslik = kisisel-gelisim + konuEtiketi.
 * Kullanım: node scripts/y99-olcum.ts [dosya.json] [-v]
 */
import { readFileSync } from 'node:fs';

import { analyzeQuestion, type QuestionAnalysis } from '../src/interpretation/nlu/analyze.ts';

type Item = { q: string; t: string[]; o?: boolean };

export function labelsOf(a: QuestionAnalysis): string[] {
  const out: string[] = [];
  for (const { topic } of a.topics) {
    if (topic === 'kisisel-gelisim' && a.konuEtiketleri?.length) out.push(...a.konuEtiketleri, 'kisisel-gelisim');
    else out.push(topic);
  }
  return out;
}

if (import.meta.main) {
  const file = process.argv.slice(2).find((x) => !x.startsWith('-'));
  const raw = JSON.parse(readFileSync(file ?? new URL('../content/nlu/y99-gelistirme.json', import.meta.url), 'utf8')) as Item[] | { sorular: Item[] };
  const items = Array.isArray(raw) ? raw : raw.sorular;
  const verbose = process.argv.includes('-v');
  let ok = 0, oge = 0, ogeWant = 0;
  const bad: string[] = [];
  for (const it of items) {
    const a = analyzeQuestion(it.q);
    const got = a.status === 'tamam' ? labelsOf(a) : [`${a.status}:${a.blocked ?? a.clarify ?? ''}`];
    const hit = it.t.every((t) => got.includes(t));
    if (hit) ok++; else bad.push(`${it.q}  beklenen=${it.t.join('+')}  bulunan=${got.join('+') || '-'}`);
    if (it.o) { ogeWant++; if (a.anaOge) oge++; else bad.push(`  (ana öğe yok) ${it.q}`); }
    if (verbose && a.anaOge) console.log(`  öğe: ${it.q} → ${a.anaOge.np}`);
  }
  console.log(`Konu: ${ok}/${items.length} (%${((100 * ok) / items.length).toFixed(1)}) · ana öğe: ${oge}/${ogeWant}`);
  for (const b of bad) console.log(`- ${b}`);
}
