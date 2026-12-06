import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { BANNED, loadRuneLibrary, loadTarotLibrary, type TarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { drawCardsSeeded, interpretFull as interpret, runeKnowledge } from './engine.ts';
import { runeCardRange } from '../rune/reading.ts';
import { loadMethodology } from './methodology.ts';

/** Tarot yeniden yapılandırma §4–6: kart derinlik içeriği ve kart yorumu uzunlukları (K73-B ile rune dahil). */
const M = loadMethodology();
const wc = (t: string) => t.split(/\s+/).filter(Boolean).length;
const QUESTIONS = ['İlişkimde nelere dikkat etmeliyim?', 'Kariyerimde hangi konulara odaklanmalıyım?', 'Maddi durumumu nasıl düzenleyebilirim?', 'Şu anki durumumu anlamak istiyorum.'];

function cardSections(lib: TarotLibrary, label: string) {
  const out: Array<{ spread: string; n: number; ters: boolean; kart: string; metin: string }> = [];
  for (const def of lib.spreads) for (let i = 0; i < QUESTIONS.length; i++) {
    const a = analyzeQuestion(QUESTIONS[i]!);
    if (a.status !== 'tamam') continue;
    const r = interpret(lib, a, def.id, drawCardsSeeded(lib, def.pozisyonlar.length, createHash('sha256').update(`${label}|${def.id}|${i}`).digest()));
    for (const s of r.bolumler) if (s.tur === 'kart') out.push({ spread: def.id, n: def.pozisyonlar.length, ters: s.ters, kart: s.kart, metin: s.metin });
  }
  return out;
}

describe('Kart derinlik içeriği ve kart yorumu uzunlukları', () => {
  for (const [label, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
    it(`${label}: her kartın derinlik kaydı var; dil denetimi temiz`, () => {
      assert.ok(lib.depth, 'derinlik.json yüklenmedi');
      for (const c of lib.cards) {
        const d = lib.depth.get(c.id)! as import('../content/tarot.ts').CardDepth;
        for (const t of [d.arketip, d.duz.potansiyel, d.duz.golge, d.ters?.potansiyel, d.ters?.dikkat].filter((x): x is string => !!x)) {
          for (const b of BANNED) assert.ok(!b.re.test(t), `${c.id} ${b.why}: ${t}`);
        }
      }
    });

    it(`${label}: kart yorumları §5 hedef aralığına çoğunlukla giriyor, üst sınırı aşmıyor; ters kartta hem yapıcı imkân hem dikkat noktası var`, () => {
      const xs = cardSections(lib, label);
      let inRange = 0;
      for (const x of xs) {
        const [lo, hi] = label === 'rune' ? runeCardRange(x.n) : M.kartUzunlugu.find((k) => x.n <= k.enCok)!.aralik;
        const n = wc(x.metin);
        // Üst sınır: zorunlu ters öğeleri (potansiyel + dikkat) nedeniyle %10 pay
        // Tarot kaynak katmanı (K95) kart yorumuna kitaptan sembol/konu/astroloji ekler; ek pay kart sayısına göre (source-layer.ts).
        const extra = label === 'tarot' ? (x.n === 1 ? 330 : x.n <= 3 ? 240 : x.n <= 6 ? 230 : 120) : 0;
        assert.ok(n <= Math.ceil(hi * 1.1) + extra, `${x.spread} ${x.kart}: ${n} kelime (üst ${hi} + kaynak ${extra})`);
        // Hedef aralık: §5 kart aralığı + kaynak katmanı payı (üst sınır denetimiyle aynı pay; Tarot bilgi tabanı talimatı §8 toplam uzunluğu ayrıca ölçülür).
        if (n >= lo && n <= hi + extra) inRange++;
        if (x.ters) {
          const d = lib.depth!.get(x.kart)!.ters!;
          // Pozisyon cümlesi "ters" dediyse baştaki "Ters" sözcüğü atılır (D3-2): cümlenin gövdesi aranır
          // Sondaki fiil de art arda aynı yüklem olmasın diye çeşitlenebilir (§20): orta gövde aranır
          const body = (t: string) => t.slice(Math.floor(t.length / 3), Math.floor(t.length * 0.75));
          // Rune (rune düzeltme §7): uzun açılımda potansiyel ve gölge kısa biçimde (sözlükteki guc ve risk) verilebilir
          const s = label === 'rune' ? runeKnowledge(lib).sozluk.get(x.kart)!.ters! : null;
          const long = x.metin.includes(body(d.potansiyel)) && x.metin.includes(body(d.dikkat));
          const short = !!s && x.metin.includes(s.guc) && x.metin.includes(s.risk.replace(/m([ae])k$/u, 'm$1'));
          assert.ok(long || short, `${x.spread} ${x.kart}: ters kartta potansiyel ve dikkat birlikte olmalı`);
          assert.ok(!/ters (geldi|duruyor)[^.]*\.\s+Ters /iu.test(x.metin), `${x.spread} ${x.kart}: "ters" art arda tekrar`);
        }
      }
      // İçerik yetmediğinde aralığın altında kalmak kabul (kelime doldurulmaz); ama hedefin %20'sinden fazla altında kalan yorum yok (denetçinin kabul aracı %25'i hata sayar)
      for (const x of xs) {
        const [lo] = label === 'rune' ? runeCardRange(x.n) : M.kartUzunlugu.find((k) => x.n <= k.enCok)!.aralik;
        assert.ok(wc(x.metin) >= Math.floor(lo * 0.8), `${x.spread} ${x.kart}: ${wc(x.metin)} kelime (alt ${lo})`);
      }
      const ratio = inRange / xs.length;
      assert.ok(ratio >= (label === 'tarot' ? 0.8 : 0.5), `${label}: hedef aralıkta ${Math.round(ratio * 100)}% (${inRange}/${xs.length})`);
    });
  }
});
