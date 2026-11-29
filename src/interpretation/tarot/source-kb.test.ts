import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { loadTarotLibrary } from '../content/tarot.ts';
import { FIELDS, loadSourceKb, SOURCE_KB_DIR } from './source-kb.ts';
import { loadSourceTemplates } from './source-layer.ts';

/** Tarot kaynak bilgi tabanı (talimat §3, §6, §15, §19; K95). */
const kb = loadSourceKb();
const lib = loadTarotLibrary();

describe('Tarot kaynak bilgi tabanı', () => {
  it('78 kartın tamamı var ve uygulama kimlikleriyle birebir eşleşir', () => {
    assert.equal(kb.cards.size, 78);
    assert.deepEqual([...kb.cards.keys()].sort(), lib.cards.map((c) => c.id).sort());
    for (const c of lib.cards) {
      const s = kb.cards.get(c.id)!;
      assert.equal(s.arkana, c.arkana, c.id);
      if (c.arkana === 'buyuk') assert.equal(s.numara, c.numara, `${c.id} numara`);
      else assert.equal(s.seri, c.takim, `${c.id} seri`);
    }
  });
  it('her alan sayfa ve durum taşır; "kaynakta" alanların sayfası 1–110 arası; ters anlam kaynakta yok', () => {
    for (const c of kb.cards.values()) {
      for (const f of FIELDS) {
        const v = c.alanlar[f];
        if (v.durum === 'kaynakta') assert.ok(v.sayfa.length && v.sayfa.every((p) => p >= 1 && p <= 110), `${c.id}.${f}`);
      }
      assert.equal(c.alanlar.ters.durum, 'yok', `${c.id}: kitap ters anlam vermez`);
    }
  });
  it('kişisel veri yok: bilgi tabanında gün.ay.yıl biçiminde doğum tarihi geçmez', () => {
    for (const f of ['kartlar.json', 'kurallar.json']) {
      const raw = readFileSync(new URL(f, SOURCE_KB_DIR), 'utf8');
      assert.ok(!/\b\d{1,2}[./]\d{1,2}[./](19|20)\d{2}\b/.test(raw), `${f}: tarih`);
    }
  });
  it('seri tablosu (element, burçlar, mevsim, zaman) kalıplarda talimat §6 ile aynı', () => {
    const T = loadSourceTemplates().seri;
    assert.deepEqual([T.asalar.element, T.asalar.burclar, T.asalar.mevsim, T.asalar.zaman], ['Ateş', 'Koç, Aslan ve Yay', 'ilkbahar', 'haftalar']);
    assert.deepEqual([T.tilsimlar.element, T.tilsimlar.burclar, T.tilsimlar.mevsim, T.tilsimlar.zaman], ['Toprak', 'Boğa, Başak ve Oğlak', 'kış', 'yıllar']);
    assert.deepEqual([T.kupalar.element, T.kupalar.burclar, T.kupalar.mevsim, T.kupalar.zaman], ['Su', 'Yengeç, Akrep ve Balık', 'yaz', 'günler']);
    assert.deepEqual([T.kiliclar.element, T.kiliclar.burclar, T.kiliclar.mevsim, T.kiliclar.zaman], ['Hava', 'İkizler, Terazi ve Kova', 'sonbahar', 'aylar']);
    // Kitabın kendi seri tablosu kaydıyla da tutarlı (kurallar.json · seri-tablosu)
    const raw = JSON.stringify(kb.rules);
    for (const w of ['Koç', 'Aslan', 'Yay', 'Boğa', 'Başak', 'Oğlak', 'haftalar', 'yıllar']) assert.ok(raw.includes(w), w);
  });
});
