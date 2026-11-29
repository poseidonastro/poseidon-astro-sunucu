/**
 * Tarot çıktı parmak izi: bütün tarot açılımları × sabit sorular × sabit tohumlu çekilişler. Ortak bileşen değişikliklerinin
 * (rune düzeltme) tarotu değiştirmediğini göstermek için iki çalıştırmanın çıktısı karşılaştırılır.
 * Kullanım: node --experimental-strip-types scripts/tarot-fingerprint.ts > çıktı.json
 */
import { createHash } from 'node:crypto';

import { loadTarotLibrary } from '../src/interpretation/content/tarot.ts';
import { analyzeQuestion } from '../src/interpretation/nlu/analyze.ts';
import { drawCardsSeeded, interpret } from '../src/interpretation/tarot/engine.ts';

const lib = loadTarotLibrary();
const QS = ['Kariyerimde hangi konulara odaklanmalıyım?', 'İlişkimde nelere dikkat etmeliyim?', 'Hayatımda dengeyi nasıl kurabilirim?', 'Maddi konularda nasıl bir yol izlemeliyim?', 'Kendimi nasıl geliştirebilirim?'];
const out: Record<string, string> = {};
let all = createHash('sha256');
const AN = QS.map((q) => analyzeQuestion(q));
const nlu = createHash('sha256').update(JSON.stringify(AN)).digest('hex').slice(0, 16);
for (const s of lib.spreads) for (const [qi, q] of QS.entries()) for (let k = 0; k < 6; k++) {
  if (AN[qi]!.status !== 'tamam') continue;
  const drawn = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`${s.id}|${qi}|${k}`).digest());
  const r = JSON.stringify(interpret(lib, AN[qi]!, s.id, drawn));
  const h = createHash('sha256').update(r).digest('hex').slice(0, 16);
  out[`${s.id}|${qi}|${k}`] = h; all.update(r);
}
console.log(JSON.stringify({ toplam: Object.keys(out).length, durum: AN.map((a, i) => `${QS[i]}: ${a.status}`), hepsi: all.digest('hex'), okumalar: out }, null, 1));
