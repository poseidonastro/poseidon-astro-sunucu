import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { BANNED, loadRuneLibrary, loadTarotLibrary, type TarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { drawCardsSeeded, interpretFull as interpret, type Reading } from './engine.ts';

/** Tarot yeniden yapılandırma §7–9, §12, §14–16, §25: açılım bölümleri (K73-B ile rune dahil). */
const QUESTIONS = ['İlişkimde nelere dikkat etmeliyim?', 'Kariyerimde hangi konulara odaklanmalıyım?', 'Maddi durumumu nasıl düzenleyebilirim?', 'Şu anki durumumu anlamak istiyorum.'];
const wc = (t: string) => t.split(/\s+/).filter(Boolean).length;
// Kaynak katmanı (K95): astroloji (Astrolojik ve Elementel Dinamikler), gelisim (Olası Gelişim Süreci), rehberlik (Kartların Size Rehberliği)
const ORDER = ['cerceve', 'dagilim', 'kart', 'egilim', 'pozisyon', 'karsit-ev', 'etkilesim', 'astroloji', 'baskin', 'temalar', 'destek', 'dikkat', 'gelisim', 'rehberlik', 'ana-mesaj', 'kultur', 'sorular', 'kapanis'];

function sweep(lib: TarotLibrary, label: string) {
  const out: Array<{ spread: string; n: number; r: Reading }> = [];
  for (const def of lib.spreads) for (let i = 0; i < QUESTIONS.length; i++) {
    const a = analyzeQuestion(QUESTIONS[i]!);
    if (a.status !== 'tamam') continue;
    out.push({ spread: def.id, n: def.pozisyonlar.length, r: interpret(lib, a, def.id, drawCardsSeeded(lib, def.pozisyonlar.length, createHash('sha256').update(`${label}|${def.id}|${i}`).digest())) });
  }
  return out;
}

describe('Açılım bölümleri', () => {
  for (const [label, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
    it(`${label}: sayfa sırası §25; görünürlük kuralları; eski başlık türleri yok`, () => {
      for (const { spread, n, r } of sweep(lib, label)) {
        const turs = r.bolumler.map((s) => s.tur);
        const idx = turs.map((t) => ORDER.indexOf(t));
        assert.ok(idx.every((x) => x >= 0), `${spread}: bilinmeyen tür ${turs.join(',')}`);
        assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${spread}: sıra ${turs.join(',')}`);
        const has = (t: string) => turs.includes(t as never);
        assert.equal(has('dagilim'), n >= 2, `${spread}: dağılım`);
        // Etkileşim yalnız anlamlı bir ilişki varsa (§8: zorlanmış ilişki üretilmez); tek kartta hiç yok
        if (n === 1) assert.ok(!has('etkilesim'), `${spread}: tek kartta etkileşim`);
        if (label === 'rune') {
          // Rune düzeltme §12–§13: üç ve üzeri runede destek ve dikkat bütün runelerden; §10 baskın runeler üç ve üzeri runede
          assert.equal(has('destek') && has('dikkat'), n >= 3, `${spread}: destek/dikkat`);
          if (n < 3) assert.ok(!has('baskin'), `${spread}: baskın runeler`);
        } else {
          if (n < 4) assert.ok(!has('destek') && !has('dikkat') || has('dikkat') && r.bolumler.filter((s) => s.tur === 'dikkat').length === 1, `${spread}: kısa açılımda ayrı destek/dikkat yok`);
          if (n < 5) assert.ok(!has('baskin'), `${spread}: baskın kartlar yalnız kapsamlı açılımda`);
        }
        assert.equal(has('karsit-ev'), spread === 'astrolojik', `${spread}: karşıt evler`);
        assert.ok(has('ana-mesaj'), `${spread}: ana mesaj`);
        const qs = (r.bolumler.find((s) => s.tur === 'sorular')!.metin as readonly string[]).length;
        assert.ok(n === 1 ? qs >= 1 && qs <= 2 : n <= 3 ? qs >= 2 && qs <= 3 : qs >= 3 && qs <= 5, `${spread}: ${qs} soru`);
      }
    });

    it(`${label}: bölüm cümleleri büyük harfle başlar, yasak ifade ve biçim hatası yok; çekilmeyen kart anılmaz`, () => {
      const all = lib.cards.map((c) => c.ad);
      for (const { spread, r } of sweep(lib, label)) {
        const drawn = new Set(r.kartlar.map((k) => k.ad));
        for (const s of r.bolumler) {
          if (s.tur === 'kart' || s.tur === 'cerceve' || s.tur === 'kapanis') continue;
          for (const t of Array.isArray(s.metin) ? s.metin : [s.metin as string]) {
            for (const sen of t.split(/(?<=(?<!\d)[.!?])\s+/)) assert.ok(/^[A-ZÇĞİÖŞÜÂ(]/u.test(sen), `${spread} ${s.tur}: küçük harfle başlıyor → ${sen}`);
            for (const b of BANNED) assert.ok(!b.re.test(t), `${spread} ${s.tur} ${b.why}: ${t}`);
            assert.ok(!/\{|\}|undefined|null|\s{2}|\s[.,;:]/.test(t), `${spread} ${s.tur}: biçim → ${t}`);
            // Çok sözcüklü kart adları (tek sözcüklü "Ay", "Güç" sıradan sözcüklerle karışır) ve rune adları
            for (const ad of all) if ((label === 'rune' || /\s/.test(ad)) && t.includes(ad)) assert.ok(drawn.has(ad), `${spread} ${s.tur}: çekilmeyen kart anıldı → ${ad}`);
          }
        }
      }
    });
  }

  it('§12: 12 ev açılımında altı eksenin her biri 45–80 kelime ve iki kartı da anar', () => {
    const lib = loadTarotLibrary();
    for (let i = 0; i < 6; i++) {
      const r = interpret(lib, analyzeQuestion(QUESTIONS[i % 3]!), 'astrolojik', drawCardsSeeded(lib, 12, Buffer.from(`ev-${i}`)));
      const xs = r.bolumler.filter((s) => s.tur === 'karsit-ev').map((s) => s.metin as string);
      assert.equal(xs.length, 6);
      xs.forEach((t, k) => {
        assert.ok(wc(t) >= 45 && wc(t) <= 80, `eksen ${k + 1}: ${wc(t)} kelime → ${t}`);
        assert.ok(t.includes(r.kartlar[k]!.ad) && t.includes(r.kartlar[k + 6]!.ad), `eksen ${k + 1}: kartlar`);
      });
    }
  });
});
