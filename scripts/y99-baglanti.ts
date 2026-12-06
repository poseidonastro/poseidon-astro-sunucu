/**
 * Y99-A bağlantı ölçümü (denetçinin kabul kuralının yerel kopyası): geliştirme kümesindeki her soru, bütün tarot ve rune
 * açılımlarında yorumlanır; Genel Özet beklenen her konuyu (çok konulu soruda ikisini de) ya da ana öğeyi anmalıdır.
 * "hayatınızın şu anki akışı" yalnız konusuz sorularda kabul edilir. Kullanım: node scripts/y99-baglanti.ts [-v]
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { loadRuneLibrary, loadTarotLibrary } from '../src/interpretation/content/tarot.ts';
import { analyzeQuestion } from '../src/interpretation/nlu/analyze.ts';
import { drawCardsSeeded, interpretFull as interpret } from '../src/interpretation/tarot/engine.ts';

// v2 sözlüğü (denetçi 66d95d9 kararı): alanı adıyla taşıyan öğeler ve yakın adları alanı anmış sayılır
const KONU: Record<string, RegExp> = {
  ask: /aşk|ilişki|sevgi|partner|duygusal bağ/iu, kariyer: /iş hayat|kariyer|mesle|iş ortam|iş yer|çalışma|terfi|patron|yönetici|müdür|staj/iu, para: /maddi|para|birikim|kazanç|maaş|borç/iu,
  'evlilik-aile': /aile|evlilik|eşiniz|düğün|kızınız|oğlunuz|çocuğunuz|torun|kardeşiniz/iu, 'ayrilik-barisma': /ayrılık|barışma|yakınlaşma/iu, 'kisisel-gelisim': /kişisel gelişim|iç dünya/iu,
  egitim: /eğitim|okul|sınav|üniversite|tez|lisans/iu, arkadaslik: /arkadaş|sosyal çevre/iu, genel: /./u,
};
type Item = { q: string; t: string[] };
const items = (JSON.parse(readFileSync(new URL('../content/nlu/y99-gelistirme.json', import.meta.url), 'utf8')) as { sorular: Item[] }).sorular;
const verbose = process.argv.includes('-v');
const res: Record<string, { n: number; ok: number; q: Set<string> }> = {};
for (const [kind, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
  const r = (res[kind] = { n: 0, ok: 0, q: new Set<string>() });
  for (const it of items) {
    const a = analyzeQuestion(it.q);
    if (a.status !== 'tamam') continue;
    for (const s of lib.spreads.filter((x) => !x.ruhKarti)) {
      const draw = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`${kind}|${s.id}|${it.q}`).digest());
      const y = interpret(lib, a, s.id, draw);
      const oz = y.genelOzet.paragraflar.join(' ');
      r.n++;
      const oge = a.anaOge && oz.includes(a.anaOge.np);
      const konular = it.t.filter((t) => t !== 'genel');
      const hit = konular.length === 0 ? true : oge || konular.every((t) => KONU[t]!.test(oz));
      if (hit) r.ok++;
      else { r.q.add(it.q); if (verbose) console.log(`  ${kind}/${s.id} ${it.q} [${it.t.join('+')}] → ${oz.split(/(?<=[.!?])\s+/u).slice(0, 2).join(' ').slice(0, 220)}`); }
    }
  }
}
for (const [k, r] of Object.entries(res)) console.log(`${k}: yorum ${r.ok}/${r.n} (%${((100 * r.ok) / r.n).toFixed(1)}) · hatalı soru ${r.q.size}`);
