/** Rune okuma önizlemesi (geliştirme aracı): node --experimental-strip-types scripts/rune-preview.ts <açılım> "<soru>" id[:T] … */
import { loadRuneLibrary } from '../src/interpretation/content/tarot.ts';
import { analyzeQuestion } from '../src/interpretation/nlu/analyze.ts';
import { interpretFull as interpret } from '../src/interpretation/tarot/engine.ts';
import { wc } from '../src/interpretation/rune/reading.ts';

const [spread = 'kariyer-rune-haci', q = 'Hayatımda dengeyi nasıl kurabilirim?', ...ids] = process.argv.slice(2);
const drawn = (ids.length ? ids : ['dagaz', 'isa', 'fehu', 'perthro:T', 'hagalaz']).map((x) => ({ id: x.split(':')[0]!, ters: x.endsWith(':T') }));
const lib = loadRuneLibrary();
const r = interpret(lib, analyzeQuestion(q), spread, drawn);
for (const b of r.bolumler) {
  if (b.tur === 'sorular') { console.log('\n## sorular'); for (const x of b.metin) console.log(' -', x); continue; }
  console.log(`\n## ${b.tur}${'baslik' in b ? ` · ${b.baslik}` : ''} [${wc(b.metin)}]\n${b.metin}`);
}
const g = r.genelOzet!;
console.log(`\n## GENEL ÖZET [${wc(g.paragraflar.join(' ')) + (g.temelMesaj ? wc(g.temelMesaj) : 0)} kelime, ${g.paragraflar.length} paragraf]`);
for (const p of g.paragraflar) console.log(`\n${p}`);
if (g.temelMesaj) console.log(`\nAçılımın temel mesajı: ${g.temelMesaj}`);
console.log('\nanaliz.runeYon', JSON.stringify(r.analiz.runeYon));
