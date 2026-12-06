import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { BANNED, loadRuneLibrary, loadTarotLibrary, type TarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { FORBIDDEN_PHRASES } from './acceptance.ts';
import { drawCardsSeeded, interpretFull as interpret, readingText, type Reading } from './engine.ts';
import { summaryTarget } from './summary.ts';
import { runeSummaryRange } from '../rune/reading.ts';

/**
 * Rune Genel Özet hedefi (rune yorum kalitesi §12, §14): uzunluk temel mesaj dahil; temel mesaj her açılımda (tek rune dahil).
 * Paragraf: tek rune 3, 2–3 rune 4–5, 4+ rune 5–6 (§13 örneğinden kalite hedefi).
 */
const runeTarget = (n: number) => {
  const r = runeSummaryRange(n);
  return { min: r.min, max: r.max, pMin: n <= 1 ? 3 : n <= 3 ? 4 : 5, pMax: n <= 1 ? 3 : n <= 3 ? 5 : 6, temel: r.temel };
};

/** Genel Özet · Tarot ve Rune (tarot yeniden yapılandırma §17–18; K73-B rune dahil). İstisnasız bütün açılımlar. */
const QUESTIONS = [
  'İlişkimde nelere dikkat etmeliyim?', 'Kariyerimde hangi konulara odaklanmalıyım?', 'Maddi durumumu nasıl düzenleyebilirim?',
  'Kendimi geliştirmek için neye bakmalıyım?', 'Şu anki durumumu anlamak istiyorum.',
];

/** Sayfada özetin üstünde gösterilen metinler: kart başlıkları ve bütün bölümler. */
const sources = (r: Reading) => [...r.kartlar.flatMap((k) => [k.ad, k.pozisyonAd]), ...r.bolumler.flatMap((s) => (s.tur === 'kart' ? [s.baslik, s.metin] : s.tur === 'sorular' ? [...s.metin] : [s.metin]))];
const words = (s: string) => s.toLocaleLowerCase('tr').replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
/** Zaman sırası olmayan açılımda başlangıç/bitiş kurgusu (§11, §17). */
const TIMELINE = /(başlangıç kartı|sonuç kartı|ilk adımda|son adımda|ile başlıyor|ile bitiyor|ile tamamlanıyor|varılan nokta|geçmişten bugüne|mevcut gidiş sürerse|koşullar aynı kalırsa)/iu;

function sweep(lib: TarotLibrary, label: string, perQuestion = 1) {
  const out: Array<{ spread: string; n: number; r: Reading }> = [];
  for (const def of lib.spreads) {
    for (let i = 0; i < QUESTIONS.length; i++) {
      const a = analyzeQuestion(QUESTIONS[i]!);
      if (a.status !== 'tamam') continue;
      for (let k = 0; k < perQuestion; k++) {
        const drawn = drawCardsSeeded(lib, def.pozisyonlar.length, createHash('sha256').update(`${label}|${def.id}|${i}|${k}`).digest());
        out.push({ spread: def.id, n: drawn.length, r: interpret(lib, a, def.id, drawn) });
      }
    }
  }
  return out;
}

describe('Genel Özet · Tarot ve Rune', () => {
  for (const [label, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
    it(`${label}: her açılımda özet (tek kart dahil); §17 uzunluk ve paragraf; sayfaya dayanır, kopya ve kalıp yok`, () => {
      // Tek sözcüklü Türkçe kart adları ("Güç", "Ay") sıradan sözcüklerle karışır; çok sözcüklü adlar ve rune adları denetlenir
      const names = lib.cards.map((c) => c.ad).filter((x) => label === 'rune' || /\s/.test(x));
      const all: string[][] = [];
      for (const { spread, n, r } of sweep(lib, label, 2)) {
        const g = r.genelOzet;
        assert.ok(g, `${spread}: Genel Özet yok`);
        const t = label === 'rune' ? runeTarget(n) : summaryTarget(n);
        const text = g.paragraflar.join(' ');
        if (label === 'rune') assert.equal(!!g.temelMesaj, runeTarget(n).temel, `${spread}: temel mesaj`);
        assert.deepEqual(
          // Rune hedefi temel mesajı da sayar (kalite §12); paragraf denetimi temel mesajın payı düşülerek yapılır
          checkSummary(g.paragraflar, sources(r), { min: Math.floor(t.min * 0.95) - (g.temelMesaj ? words(g.temelMesaj).length : 0), max: t.max - (g.temelMesaj ? words(g.temelMesaj).length : 0), minParagraphs: t.pMin, maxParagraphs: t.pMax, extraTerms: names }),
          [], `${spread} (${n}): ${text}`,
        );
        for (const b of BANNED) assert.ok(!b.re.test(text), `${spread} ${b.why}: ${text}`);
        for (const f of FORBIDDEN_PHRASES) assert.ok(!f.re.test(text), `${spread} ${f.why}: ${text}`);
        assert.ok(!/sayfadaki düşünme sorularını|ortak ekseninde/iu.test(text), text);
        assert.ok(!/\{|\}|undefined|null|\s{2}|\s[.,;:]/.test(text), text);
        if (!r.metodoloji.zamanSirali) assert.ok(!TIMELINE.test(text), `${spread}: zaman kurgusu → ${text.match(TIMELINE)?.[0]}`);
        assert.ok(!readingText(r).includes(text));
        // Sorunun konusu özette geçer
        assert.match(text, /sorunuz|bu konuda|aşk hayatınızda|kariyerinizde|maddi konularda|kişisel gelişiminizde|konusunda/i, text);
        // §20: art arda iki cümle aynı sözcükle başlamaz ya da (olabilir/edebilir/ediyor dışında) aynı sözcükle bitmez
        const ss = g.paragraflar.flatMap((p) => p.split(/(?<=(?<!\d)[.!?…])\s+/)).filter((s) => words(s).length >= 4);
        for (let i = 1; i < ss.length; i++) {
          assert.notEqual(words(ss[i]!)[0], words(ss[i - 1]!)[0], `${spread}: aynı başlangıç → ${ss[i - 1]} | ${ss[i]}`);
          const l = words(ss[i]!).at(-1)!;
          if (!/^(olabilir|edebilir|ediyor)$/.test(l)) assert.notEqual(l, words(ss[i - 1]!).at(-1), `${spread}: aynı yüklem → ${ss[i - 1]} | ${ss[i]}`);
        }
        // Çekilmeyen kart özette anılmaz
        const drawn = new Set(r.kartlar.map((k) => k.ad));
        for (const ad of names) if (text.includes(ad)) assert.ok(drawn.has(ad), `${spread}: çekilmeyen kart → ${ad}`);
        if (label === 'rune') assert.ok(!/(^|[^\p{L}])kart(lar|ın|ların|la|lık|tan|lardan)?([^\p{L}]|$)/iu.test(text), `${spread}: runede "kart" → ${text}`);
        all.push([...g.paragraflar]);
      }
      // Aynı cümle okumaların yarısından fazlasında görünmez (kalıp hissi)
      for (const x of sharedSentences(all)) assert.ok(x.oran < 0.5, `${label} kalıp cümle (${x.oran}): ${x.cumle}`);
    });
  }

  it('G-3/G-4: açılım başına 20 çekilişte ortak cümle oranı < 0,3; alan ifadesi özet başına en çok iki kez', () => {
    const ALAN = /(aşk hayatınızda|kariyerinizde|maddi konularda|kişisel gelişiminizde|bu konuda|ayrılık ve barışma konusunda|evlilik ve aile konusunda)/giu;
    for (const [label, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
      for (const def of lib.spreads) {
        const qi = def.alan ? 0 : 1;
        const a = analyzeQuestion(QUESTIONS[qi]!);
        const all: string[][] = [];
        for (let k = 0; k < 20; k++) {
          const r = interpret(lib, a, def.id, drawCardsSeeded(lib, def.pozisyonlar.length, createHash('sha256').update(`g3|${label}|${def.id}|${k}`).digest()));
          const text = r.genelOzet!.paragraflar.join(' ');
          assert.ok((text.match(ALAN) ?? []).length <= 2, `${def.id}: alan ifadesi ${(text.match(ALAN) ?? []).length} kez → ${text}`);
          all.push([...r.genelOzet!.paragraflar]);
        }
        for (const x of sharedSentences(all)) assert.ok(x.oran < 0.3, `${label} ${def.id} kalıp cümle (${x.oran}): ${x.cumle}`);
      }
    }
  });

  it('zaman sıralı açılımda zaman pozisyonları anılır; olası gelişme sonuç gibi değil eğilim olarak', () => {
    const lib = loadTarotLibrary();
    for (let i = 0; i < 6; i++) {
      const r = interpret(lib, analyzeQuestion(QUESTIONS[i % 3]!), 'uc', drawCardsSeeded(lib, 3, Buffer.from(`uc-${i}`)));
      const text = r.genelOzet!.paragraflar.join(' ');
      assert.ok(r.metodoloji.zamanSirali);
      assert.match(text, /Geçmiş/, text);
      assert.match(text, /eğilim/, text);
    }
  });

  it('astrolojik açılımda ev konumları sözcükle ("onuncu ev (Kariyer)"); rakam yok', () => {
    const lib = loadTarotLibrary();
    const r = interpret(lib, analyzeQuestion('Hayatımın genel akışına bakmak istiyorum.'), 'astrolojik', drawCardsSeeded(lib, 12, Buffer.from('astro-ev')));
    const text = r.genelOzet!.paragraflar.join(' ');
    assert.ok(!/·/.test(text), text);
    assert.ok(!/\d/.test(text), text);
    assert.match(text, /[a-zçğıöşü]+ ev \(/u, text);
  });

  it('tek kartta iki paragraf, 90–140 kelime; ters kart olumsuz sayılmaz', () => {
    for (const lib of [loadTarotLibrary(), loadRuneLibrary()]) {
      const reversible = lib.cards.filter((c) => !c.tersOlmaz).slice(0, 6);
      for (const c of reversible) for (const ters of [false, true]) {
        const r = interpret(lib, analyzeQuestion(QUESTIONS[1]!), 'tek', [{ id: c.id, ters }]);
        const g = r.genelOzet!;
        const rune = lib.cards[0]!.arkana === 'rune';
        // Rune (rune yorum kalitesi §12, §14): tek runede üç paragraf + temel mesaj, toplam 100–150 kelime; tarot §17: iki paragraf, 90–140
        if (rune) assert.equal(g.paragraflar.length, 3); else assert.equal(g.paragraflar.length, 2);
        const wc = words(g.paragraflar.join(' ')).length + (rune ? words(g.temelMesaj ?? '').length : 0);
        assert.ok(rune ? wc >= 100 && wc <= 150 : wc >= 90 && wc <= 140, `${c.ad}${ters ? ' ters' : ''}: ${wc} kelime`);
        if (rune) assert.ok(g.temelMesaj, `${c.ad}: temel mesaj`);
        if (ters) assert.ok(!/(kötü|olumsuz) (bir )?(işaret|anlam)/u.test(g.paragraflar.join(' ')), g.paragraflar.join(' '));
      }
    }
  });
});
