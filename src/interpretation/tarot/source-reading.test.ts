import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { loadSourceKb, SOURCE_KB_DIR } from './source-kb.ts';
import { checkSourceReading, type SourceReadingCardT } from './source-reading.ts';

/** Kaynak yorum dosyaları (yorum-*.json): Türkçe ve İngilizce katman bilgi tabanına göre temiz, İngilizce kimlikler Türkçeyle birebir. */
const EN_DIR = new URL('../../../content/en/tarot/kaynak/', import.meta.url);
const SERIES_SIGNS: Record<string, string[]> = { asalar: ['Koç', 'Aslan', 'Yay'], tilsimlar: ['Boğa', 'Başak', 'Oğlak'], kupalar: ['Yengeç', 'Akrep', 'Balık'], kiliclar: ['İkizler', 'Terazi', 'Kova'] };
const files = readdirSync(SOURCE_KB_DIR).filter((n) => /^yorum-.*\.json$/.test(n)).sort();
const read = (dir: URL, f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as SourceReadingCardT[];

describe('kaynak yorum katmanı (Türkçe ve İngilizce)', () => {
  const kb = loadSourceKb();
  for (const [dil, dir] of [['tr', SOURCE_KB_DIR], ['en', EN_DIR]] as const) {
    it(`${dil}: yasaklı ifade, kaynaksız gezegen/burç ya da alan yok`, () => {
      const issues = files.flatMap((f) => read(dir, f).flatMap((r) => {
        const c = kb.cards.get(r.id);
        return checkSourceReading(r, c, c?.seri ? SERIES_SIGNS[c.seri] : [], dil === 'en');
      }));
      assert.deepEqual(issues, []);
    });
  }
  it('en: her dosyada kimlikler Türkçeyle birebir ve aynı sırada; boş (null) alanlar aynı', () => {
    for (const f of files) {
      const tr = read(SOURCE_KB_DIR, f), en = read(EN_DIR, f);
      assert.deepEqual(en.map((r) => r.id), tr.map((r) => r.id), f);
      const nulls = (xs: SourceReadingCardT[]) => xs.map((r) => Object.entries({ ...r, alan: undefined, ...r.alan }).filter(([, v]) => v === null).map(([k]) => k).join(','));
      assert.deepEqual(nulls(en), nulls(tr), f);
    }
  });
});
