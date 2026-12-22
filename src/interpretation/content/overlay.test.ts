import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';

import { runWithLocale, shapeDiff } from '../../i18n/locale.ts';
import { CONTENT_ROOT, EN_ROOT } from './overlay.ts';
import { loadRuneLibrary, loadTarotLibrary } from './tarot.ts';

/**
 * İngilizce içerik katmanı (content/en/tarot, content/en/rune): her İngilizce dosyanın Türkçe karşılığı var; şekil (anahtar, dizi
 * uzunluğu, {değişken} kümesi) aynı; kütüphaneler İngilizce istekte aynı zod şemasıyla yüklenir ve sürüm Türkçeyle aynıdır.
 * Dosya başındaki geliştirici notu (aciklama) İngilizcede olmayabilir. Kısmi katman (kaynak/kartlar.json: yalnız kimlik, kitap adı ve anahtar listesi; kullanıcıya gösterilmez) şekil denetimine girmez.
 */
const PARTIAL = new Set(['tarot/kaynak/kartlar.json']);
const walk = (u: URL, rel = ''): string[] => readdirSync(u).flatMap((n) => {
  const c = new URL(n, u);
  return statSync(c).isDirectory() ? walk(new URL(`${n}/`, u), `${rel}${n}/`) : n.endsWith('.json') ? [`${rel}${n}`] : [];
});

describe('İngilizce içerik katmanı', () => {
  const files = ['tarot/', 'rune/'].flatMap((d) => walk(new URL(d, EN_ROOT), d));
  it('İngilizce dosyalar bulunur', () => assert.ok(files.length > 10));
  for (const rel of files) {
    it(`${rel}: Türkçe karşılığı var ve şekli aynı`, () => {
      const tr = JSON.parse(readFileSync(new URL(rel, CONTENT_ROOT), 'utf8'));
      const en = JSON.parse(readFileSync(new URL(rel, EN_ROOT), 'utf8'));
      if (PARTIAL.has(rel)) return;
      // Dosya başındaki geliştirici notu (aciklama) kullanıcıya gösterilmez; İngilizcede bulunmayabilir (Türkçeden gelir)
      assert.deepEqual(shapeDiff(tr, en).filter((d) => d !== 'aciklama: İngilizcede yok').slice(0, 20), []);
    });
  }
  it('tarot ve rune kütüphaneleri İngilizce istekte şemaya uygun yüklenir; sürüm Türkçeden', () => {
    for (const load of [loadTarotLibrary, loadRuneLibrary]) {
      const tr = runWithLocale('tr', () => { const l = load(); return { v: l.version, ad: l.spreads[0]!.ad }; });
      const en = runWithLocale('en', () => { const l = load(); return { v: l.version, ad: l.spreads[0]!.ad }; });
      assert.equal(en.v, tr.v);
      assert.notEqual(en.ad, tr.ad);
    }
  });
});
