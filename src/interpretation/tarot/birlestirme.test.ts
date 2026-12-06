import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadTarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { drawCardsSeeded, interpretFull as interpret } from './engine.ts';

/**
 * Birleştirme kuralları (rakip kıyası bulguları, 06.12.2026): her bölüm kendi kartını anlatır, notlar başka kartın
 * paragrafına yapışmaz, aynı kart iki temanın tek taşıyıcısı olarak anılmaz, öneri bölümünde kart atlanmaz.
 */
const lib = loadTarotLibrary();
const tarot = { ...lib, cards: lib.cards.filter((c) => c.arkana !== 'rune') };
const QS = ['Eski sevgilimle barışabilir miyiz?', 'İş değiştirmeli miyim?', 'Bu ay maddi durumum nasıl olacak?', 'Genel olarak hayatımda neler oluyor?', 'Aşk hayatımda neler oluyor?'];
const SPREADS: Array<readonly [string, number]> = [['uc', 3], ['bes-kart', 5], ['genel', 9]];

function* readings(n: number) {
  for (let s = 0; s < n; s++) {
    for (const [sp, k] of SPREADS) {
      const drawn = drawCardsSeeded(tarot, k, Buffer.from(`birlestirme-${s}-${sp}`));
      yield { sp, k, r: interpret(lib, analyzeQuestion(QS[s % QS.length]!), sp, drawn) };
    }
  }
}

describe('tarot birleştirme kuralları', () => {
  const all = [...readings(80)];

  it('kart bölümü başka bir çekilen kartın adını anmaz', () => {
    for (const { r } of all) {
      const names = r.kartlar.map((c) => c.ad).filter((x) => x.includes(' '));
      for (const b of r.bolumler) {
        if (b.tur !== 'kart') continue;
        const own = lib.byId.get(b.kart)!.ad;
        const others = names.filter((x) => x !== own && !own.includes(x) && b.metin.includes(x));
        assert.deepEqual(others, [], `${b.baslik}`);
      }
    }
  });

  it('destek ve dikkat paragraflarının ilk cümlesi kastedilen kartı adıyla anar', () => {
    for (const { r } of all) {
      const names = r.kartlar.map((c) => c.ad);
      for (const b of r.bolumler) {
        if (b.tur !== 'destek' && b.tur !== 'dikkat') continue;
        const first = b.metin.split(/(?<=[.!?])\s+/)[0]!;
        assert.ok(names.some((x) => first.includes(x)), b.metin.slice(0, 160));
      }
    }
  });

  it('baskın temalarda aynı tek kart iki temanın taşıyıcısı olarak anılmaz', () => {
    for (const { r } of all) {
      const tem = r.bolumler.filter((b) => b.tur === 'temalar').map((b) => b.metin as string);
      for (let a = 1; a < tem.length; a++) {
        const m = /\(([^)]*)\)\.?$/.exec(tem[a]!);
        if (!m || m[1]!.includes(' ve ')) continue;
        assert.ok(!tem.slice(0, a).some((t) => t.includes(m[1]!)), tem.join(' | '));
      }
    }
  });

  it('üç kartlık açılımda öneri bölümü her kartı anar (ters kart da)', () => {
    for (const { r, k } of all) {
      if (k !== 3) continue;
      const reh = r.bolumler.find((b) => b.tur === 'rehberlik')?.metin as string | undefined;
      if (!reh) continue;
      for (const c of r.kartlar) assert.ok(reh.includes(c.ad), `${c.ad} yok: ${reh.slice(0, 200)}`);
    }
  });

  it('ortak tema iki kartta da belirgin değilse "aynı temada buluşuyor" denmez', () => {
    const r = interpret(lib, analyzeQuestion('Genel olarak hayatımda neler oluyor?'), 'uc', [
      { id: 'kupalar-12', ters: false }, { id: 'savas-arabasi', ters: false }, { id: 'kupalar-05', ters: false },
    ]);
    const et = r.bolumler.filter((b) => b.tur === 'etkilesim').map((b) => b.metin as string).join(' ');
    assert.ok(!/Kupa Şövalyesi ile Savaş Arabası, ilerleme/u.test(et), et);
  });

  it('zorlayıcı yanı ağır basan kart "güvenebileceğiniz dayanak" diye sunulmaz (Asa Onlusu)', () => {
    for (const { r } of all) {
      for (const b of r.bolumler) {
        // Düz Asa Onlusu (ters gelişte yapıcı okuma destek bölümünde kalabilir)
        if (b.tur === 'destek') assert.ok(!/^Asa Onlusu \([^)]*\)(?! ters)/u.test(b.metin as string), b.metin as string);
      }
    }
  });
});
