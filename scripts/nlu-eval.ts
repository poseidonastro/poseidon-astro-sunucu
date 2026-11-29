/**
 * Soru analizi doğruluk raporu: node scripts/nlu-eval.ts [dosya] [--types]
 * Varsayılan: content/nlu/test-sorulari.json (geliştirme kümesi).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { evaluate, type LabeledQuestion } from '../src/interpretation/nlu/evaluate.ts';

const file = resolve(import.meta.dirname, '..', process.argv[2] ?? 'content/nlu/test-sorulari.json');
const items = JSON.parse(readFileSync(file, 'utf8')) as LabeledQuestion[];
const e = evaluate(items);
console.log(`${file}\nsoru ${e.total} · durum ${e.statusAccuracy} · konu ${e.topicAccuracy} · tür ${e.typeAccuracy} · güvenlik yakalama ${e.safetyRecall} · güvenlik yanlış alarm ${e.safetyFalsePositive}`);
for (const f of e.failures) console.log(`✗ ${f.q}\n    beklenen: ${f.expected}\n    bulunan:  ${f.got}`);
if (process.argv.includes('--types')) {
  const { analyzeQuestion } = await import('../src/interpretation/nlu/analyze.ts');
  for (const it of items) {
    const a = analyzeQuestion(it.q);
    if (it.status === 'tamam' && a.status === 'tamam' && a.type !== it.type) console.log(`~ tür: ${it.q}\n    beklenen ${it.type} · bulunan ${a.type}`);
  }
}
