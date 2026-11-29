/**
 * Rune kabul taraması (rune düzeltme §23): bütün rune açılımları × soru senaryoları × sabit tohumlu çekilişler.
 * Denetçinin kurallarını (tarot/rune-acceptance.ts) ve biçim denetimlerini çalıştırır; özet ve ilk bulguları yazar.
 * Kullanım: node --experimental-strip-types scripts/rune-sweep.ts [tekrar=4]
 */
import { createHash } from 'node:crypto';

import { BANNED, loadRuneLibrary } from '../src/interpretation/content/tarot.ts';
import { analyzeQuestion, type QuestionAnalysis } from '../src/interpretation/nlu/analyze.ts';
import { drawCardsSeeded, interpret, type DrawnCard, type Reading } from '../src/interpretation/tarot/engine.ts';
import { checkRuneDirection, checkRuneReading } from '../src/interpretation/tarot/rune-acceptance.ts';
import { toRuneAcceptance } from '../src/interpretation/rune/acceptance-input.ts';

const QUESTIONS: ReadonlyArray<string | { konu: 'ask' | 'kariyer' | 'genel' | 'kisisel-gelisim' }> = [
  'Hayatımda dengeyi nasıl kurabilirim?', 'Kariyerimde hangi konulara odaklanmalıyım?', 'İlişkimde nelere dikkat etmeliyim?',
  'Kendimi geliştirmek için neye odaklanmalıyım?', 'Maddi konularda nasıl bir yol izlemeliyim?', 'İş ve özel hayatım arasında nasıl denge kurabilirim?',
  { konu: 'genel' }, { konu: 'ask' },
];
const topic = (konu: string): QuestionAnalysis => ({ status: 'tamam', topics: [{ topic: konu as 'genel', score: 1 }], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 1, soruYok: true });
const FORMAT = /\{|\}|undefined|null|NaN|\s{2}|\s[.,;:]|\.\./;

if (import.meta.main) {
  const reps = Number(process.argv[2] ?? 4);
  const lib = loadRuneLibrary();
  const BAG = lib.cards.filter((c) => c.tersOlmaz).map((c) => c.id);
  const counts = new Map<string, number>();
  const samples = new Map<string, string>();
  let total = 0, slowest = 0;
  const t0 = performance.now();
  for (const s of lib.spreads) for (const q of QUESTIONS) {
    const a0 = typeof q === 'string' ? analyzeQuestion(q) : topic(q.konu);
    // Uygulamadaki gibi: konu bulunamayan soru açılımın alanıyla yorumlanır (K36); başka açıklama durumları yorum üretmez
    if (a0.status !== 'tamam' && a0.clarify !== 'konu-yok') throw new Error(`Tarama sorusu yorumlanamaz: ${JSON.stringify(q)} (${a0.clarify})`);
    const a = a0.status === 'tamam' ? a0 : { ...a0, status: 'tamam' as const, clarify: null, topics: [{ topic: (s.alan ?? 'genel') as 'genel', score: 1 }] };
    const draws: DrawnCard[][] = [];
    for (let k = 0; k < reps; k++) draws.push(drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`${s.id}|${JSON.stringify(q)}|${k}`).digest()));
    // Tamamı yön bağımsız (§23)
    if (s.pozisyonlar.length <= BAG.length) draws.push(BAG.slice(0, s.pozisyonlar.length).map((id) => ({ id, ters: false })));
    for (const d of draws) {
      const t = performance.now();
      let r: Reading;
      try { r = interpret(lib, a, s.id, d); } catch (e) { const k = `istisna: ${(e as Error).message.slice(0, 80)}`; counts.set(k, (counts.get(k) ?? 0) + 1); samples.set(k, `${s.id} ${JSON.stringify(d)}`); continue; }
      slowest = Math.max(slowest, performance.now() - t);
      total++;
      const soru = typeof q === 'string' ? q : null;
      const found = [...checkRuneReading(lib, toRuneAcceptance(lib, r, soru)), ...checkRuneDirection(lib, d, r.analiz.runeYon)];
      const texts = [...r.bolumler.flatMap((b) => (b.tur === 'sorular' ? [...b.metin] : [b.metin])), ...(r.genelOzet?.paragraflar ?? []), r.genelOzet?.temelMesaj ?? ''];
      for (const tx of texts) {
        if (FORMAT.test(tx)) found.push({ kod: 'bicim', seviye: 'hata', mesaj: tx.slice(0, 160) });
        for (const [i, b] of BANNED.entries()) if (i > 0 && b.re.test(tx)) found.push({ kod: `yasak:${b.why}`, seviye: 'hata', mesaj: tx.slice(0, 160) });
      }
      // Aynı cümle iki bölümde (kopya; §16, §22)
      const seen = new Map<string, string>();
      for (const [k, tx] of texts.entries()) for (const sn of tx.split(/(?<=[.!?])\s+/)) {
        if (sn.split(' ').length < 7) continue;
        const prev = seen.get(sn);
        if (prev !== undefined && prev !== String(k)) found.push({ kod: 'kopya-cumle', seviye: 'uyari', mesaj: sn.slice(0, 140) });
        seen.set(sn, String(k));
      }
      for (const f of found) {
        const key = `${f.seviye} ${f.kod}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (!samples.has(key)) samples.set(key, `${s.id} | ${soru ?? 'konu'} | ${f.mesaj}`);
      }
    }
  }
  console.log(`okuma: ${total}, süre: ${Math.round(performance.now() - t0)} ms, en yavaş: ${slowest.toFixed(1)} ms`);
  for (const [k, c] of [...counts.entries()].sort((x, y) => y[1] - x[1])) console.log(`${String(c).padStart(5)}  ${k}\n        ${samples.get(k)}`);
}
