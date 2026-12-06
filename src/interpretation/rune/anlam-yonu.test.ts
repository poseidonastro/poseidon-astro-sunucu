import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { loadRuneLibrary } from '../content/tarot.ts';
import { analyzeQuestion, type QuestionAnalysis } from '../nlu/analyze.ts';
import { resolveAnalysis } from '../routes.ts';
import { drawCardsSeeded, interpretFull as interpret, runeKnowledge, type DrawnCard, type Reading } from '../tarot/engine.ts';
import { checkRuneMeaning } from './quality.ts';

/**
 * Rune denetimi (06.12.2026, modul-denetim/rune/bulgular.md) bulgularının regresyonu:
 * A) ters runenin gölge teması "yol / destek / imkân / denge" kalıbına girmez, düz ikili başlığı ters runeli ikiliye uygulanmaz;
 * B) öneriler sorunun alanına uyar, "olası gelişim yönü" yalnız geleceğe dönük konumda, evet/hayır eğilimi yalnız ilgili soruda;
 * C) içerik ve dil hataları ("ise da", Hagalaz için kaynaksız fırtına/arınma, "Açılımı açılımının", rune iki tema başlığında);
 * D) tema etiketi tekrarı ve sabit kalıplar.
 * Tarama, gerçek çekilişlerle (drawCardsSeeded) bütün açılımlar × soru türleri üzerinde yapılır.
 */
const lib = loadRuneLibrary();
const K = runeKnowledge(lib);
const QS: ReadonlyArray<string | null> = [
  'Önümüzdeki dönemde nelere odaklanmalıyım?', 'Sevgilimle ilişkimde neye dikkat etmeliyim?', 'İş hayatımda neye odaklanmalıyım?',
  'Maddi durumumu düzeltmek için neye dikkat etmeliyim?', 'Ailemle aramdaki gerginliği nasıl yumuşatabilirim?', 'Kendime güvenimi nasıl artırabilirim?', null,
  'Eski sevgilimle barışmak için neye dikkat etmeliyim?', 'Yeni işe geçmeli miyim?', 'Genel olarak hayatımda neler oluyor?',
];
const sorusuz = (topic: string): QuestionAnalysis => ({ status: 'tamam', topics: [{ topic: topic as 'genel', score: 1 }], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 1, soruYok: true });
const spreads = lib.spreads.filter((s) => !s.ruhKarti);
const allText = (r: Reading) => [...r.bolumler.filter((b) => b.tur !== 'kapanis').flatMap((b) => (b.tur === 'sorular' ? [...b.metin] : [b.metin])), ...(r.genelOzet?.paragraflar ?? []), r.genelOzet?.temelMesaj ?? ''].join('\n');
const d = (...ids: string[]): DrawnCard[] => ids.map((x) => ({ id: x.split(':')[0]!, ters: x.endsWith(':T') }));
function read(spread: string, q: string | null, drawn: readonly DrawnCard[]) {
  const def = lib.spreadById.get(spread)!;
  const a = resolveAnalysis(q ? analyzeQuestion(q) : sorusuz(def.alan ?? 'genel'), def);
  return { a, r: interpret(lib, a, spread, drawn) };
}
/** 400 okuma: açılımlar sırayla, her tur yeni bir soru; çekilişler tohumludur (belirlenimci). */
const SCAN: ReadonlyArray<{ a: QuestionAnalysis; r: Reading; q: string | null }> = Array.from({ length: 400 }, (_, i) => {
  const s = spreads[i % spreads.length]!;
  const q = QS[Math.floor(i / spreads.length) % QS.length] ?? null;
  const drawn = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`anlam-yonu-${i}`).digest());
  return { ...read(s.id, q, drawn), q };
}).filter((x) => x.a.status === 'tamam');

describe('Rune anlam yönü ve konu uyumu (denetim 06.12.2026)', () => {
  it('tarama yeterli: en az 300 okuma, çoğunda ters rune var', () => {
    assert.ok(SCAN.length >= 300, `${SCAN.length}`);
    assert.ok(SCAN.filter((x) => x.r.kartlar.some((k) => k.ters)).length >= 200);
  });

  it('A–C: taramadaki hiçbir okumada anlam yönü, konu ya da dil bulgusu yok', () => {
    const out: string[] = [];
    for (const [k, x] of SCAN.entries()) for (const b of checkRuneMeaning(K, x.r)) out.push(`#${k} ${x.r.acilim} ${b.kod}: ${b.mesaj}`);
    assert.deepEqual(out.slice(0, 15), []);
  });

  it('A: ters runeli ikilide destek/tamamlayıcı/dönüşüm metni yok; "yol" ve "desteklemenin yolu" kalıbında gölge tema yok', () => {
    for (const { r } of SCAN) {
      const t = allText(r);
      for (const k of r.kartlar) {
        const ters = K.sozluk.get(k.id)!.ters;
        if (!k.ters || !ters) continue;
        for (const tema of [ters.tema, ters.temaAlt]) {
          assert.ok(!t.includes(`yolun ${tema} üzerinden`), `${k.ad}: yolun ${tema}`);
          assert.ok(!t.includes(`${tema} yönünü desteklemenin`), `${k.ad}: ${tema} yönünü desteklemenin`);
          assert.ok(!t.includes(`${tema} yönünde bir yol`), `${k.ad}: ${tema} yönünde bir yol`);
          assert.ok(!t.includes(`${tema} temasını bir imkân`), `${k.ad}: imkân`);
        }
        assert.ok(!new RegExp(`Ters ${k.ad} bu noktada bir denge unsuru`, 'u').test(t), `${k.ad}: denge unsuru`);
      }
    }
  });

  it('A: denetimdeki örnekler düzeldi (R12 ters Uruz + Tiwaz, R09 ters Ansuz öneri konumunda)', () => {
    const r12 = read('icsel-rehber', 'Kendime güvenimi nasıl artırabilirim?', d('uruz:T', 'tiwaz', 'sowilo')).r;
    const e = r12.bolumler.filter((b) => b.tur === 'etkilesim').map((b) => b.metin as string);
    assert.ok(!e.some((t) => /^Ters Uruz ve Tiwaz: Canlı ve berrak bir enerji/u.test(t)), e.join('\n'));
    const r09 = read('is-hayatim', 'İş hayatımda neye odaklanmalıyım?', d('fehu', 'isa', 'ansuz:T')).r;
    const t9 = allText(r09);
    assert.ok(!/iletişimde tıkanma (üzerinden açılabil|yönünü desteklemenin)/u.test(t9), t9);
    // Ters runenin yapıcı karşılığı (sözlükteki guc) yol olarak anılır
    assert.match(t9, /yolun dinlemeye ve söylenmeyen sözlere alan açmaktan geçebileceğini/u);
  });

  it('B: öneriler alanla uyumlu (aşkta iş-özel yaşam, parada ve kariyerde duygusal ihtiyaç önerisi yok)', () => {
    const isOzel = K.soru.boyutlar['is-ozel']!.oneri, ihtiyac = K.soru.boyutlar.ihtiyac!.oneri;
    let ask = 0;
    for (const { r } of SCAN) {
      const t = allText(r);
      if (['ask', 'ayrilik-barisma', 'kisisel-gelisim'].includes(r.alan)) { ask++; assert.ok(!t.includes(isOzel), `${r.alan}: ${isOzel}`); }
      if (r.alan === 'para' || r.alan === 'kariyer') assert.ok(!t.includes(ihtiyac), `${r.alan}: ${ihtiyac}`);
    }
    assert.ok(ask >= 50, `${ask}`);
  });

  it('B: "olası gelişim yönü" yalnız geleceğe dönük konumda (R05: ters Uruz Bütüncül değerlendirme konumunda)', () => {
    const r = read('dokuz-yasam-haritasi', 'Önümüzdeki dönemde nelere odaklanmalıyım?', d('fehu', 'raidho', 'kenaz:T', 'berkano', 'ehwaz', 'laguz', 'mannaz', 'othala', 'uruz:T')).r;
    const k = r.kartlar.at(-1)!;
    assert.equal(k.pozisyon, 'd-butunluk');
    assert.ok(!/Ters Uruz ise sürecin olası gelişim/u.test(allText(r)));
  });

  it('B: evet/hayır eğilimi yalnız evet/hayır, karar ya da konusuz karar sorusunda; genel ve sorusuz okumada yok', () => {
    const eg = (q: string | null) => read('tek', q, d('hagalaz')).r.bolumler.some((b) => b.tur === 'egilim');
    assert.equal(eg('Genel olarak hayatımda neler oluyor?'), false);
    assert.equal(eg('Sevgilimle ilişkimde neye dikkat etmeliyim?'), false);
    assert.equal(eg(null), false);
    assert.equal(eg('Yeni işe geçmeli miyim?'), true);
    assert.equal(eg('Bu ilişki yürür mü?'), true);
    assert.equal(eg('Bu adımı atarken hangi koşulları göz önünde bulundurmalıyım?'), true);
  });

  it('C: içerik düzeltmeleri (Nauthiz "ise da", Hagalaz yalnız dolu imgesi) ve "Açılımı açılımının" yok', () => {
    const der = readFileSync(new URL('../../../content/rune/derinlik.json', import.meta.url), 'utf8');
    const kart = readFileSync(new URL('../../../content/rune/kartlar/runler-01-12.json', import.meta.url), 'utf8');
    assert.ok(!/ise da /u.test(der));
    assert.ok(!/fırtına|arınma/iu.test(der) && !/fırtına|arınma/iu.test(kart));
    assert.match(lib.depth!.get('hagalaz')!.arketip, /^Dolunun arketipi/u);
    const r = read('uc', null, d('fehu', 'isa', 'ansuz:T')).r;
    const t = [r.bolumler[0]!.metin as string, allText(r)].join('\n');
    assert.ok(!/Açılımı açılımı/u.test(t), t.slice(0, 300));
    assert.match(t, /Üç Zaman açılımının amacı/u);
  });

  it('C: bir rune tema başlıklarından yalnız birinde anılır (R05: Ehwaz ve Fehu iki başlıkta sayılıyordu)', () => {
    for (const { r } of SCAN) {
      const heads = r.bolumler.filter((b) => b.tur === 'temalar').map((b) => (b.metin as string).split(/(?<=[.!?])\s/u)[0]!);
      for (const k of r.kartlar) {
        const re = new RegExp(`(^|[^\\p{L}])(ters )?${k.ad} \\(`, 'u');
        assert.ok(heads.filter((h) => re.test(h)).length <= 1, `${k.ad}: ${heads.join(' | ')}`);
      }
    }
  });

  it('D: tema etiketi bir okumada en çok 8 kez; sabit kalıplar okumaların %60ından azında', () => {
    let tematik = 0, zemin = 0, tekrar = 0;
    const grup = [...K.etkilesim.temaGruplari].sort((a, b) => b.ad.length - a.ad.length);
    for (const { r } of SCAN) {
      let t = allText(r);
      for (const g of grup) t = t.split(g.ad).join('#');
      for (const k of r.kartlar) {
        const e = K.sozluk.get(k.id)!;
        const tema = (k.ters && e.ters ? e.ters : e.duz).tema;
        assert.ok(t.split(tema).length - 1 <= 8, `${tema}: ${t.split(tema).length - 1}`);
      }
      if (/tematik merkezlerinden/u.test(t)) tematik++;
      if (/daha sürdürülebilir bir zemin/u.test(t)) zemin++;
      if (/sembolik bir tema tekrarıdır/u.test(t)) tekrar++;
    }
    for (const [ad, c] of [['tematik merkezlerinden', tematik], ['daha sürdürülebilir bir zemin', zemin], ['sembolik bir tema tekrarıdır', tekrar]] as const) assert.ok(c < SCAN.length * 0.6, `${ad}: ${c}/${SCAN.length}`);
  });
});
