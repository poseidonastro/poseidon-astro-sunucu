import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

/**
 * Genel Özet kalıplarında doğal Türkçe (denetçi D1, bütün modüller): tema öbeğinin ardından yalnız hafif bir ad (tema, konu,
 * alan, başlık, taraf, ihtiyaç) tamlama kurar; "… sıcaklığı", "… desteğiyle" gibi ağır tamlamalar yok. Bir cümlede (";" ile
 * ayrılan yan cümlede) en çok bir tema tamlaması. Transitteki {destek}/{gerilim} açı adıdır (tema öbeği değil).
 */
const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const LIGHT = /^(tema|konu|alan|başlı|taraf|ihtiya)/;
const FREE = /^(ile|ve|arasında|gibi|öne|üzerinde|üzerinden|bu|aynı|olarak|belirliyor|eğilimi|eğilimini|eğilimiyle)?$/;

function scan(label: string, fams: Record<string, Record<string, readonly string[]>>, theme: (fam: string, v: string) => boolean): string[] {
  const bad: string[] = [];
  for (const [fam, ks] of Object.entries(fams)) {
    for (const [k, vs] of Object.entries(ks)) for (const t of vs) {
      for (const s of t.split(/(?<=[.;])\s+/)) {
        let compounds = 0;
        for (const m of s.matchAll(/\{(\w+)\}([.,;:)]?)\s*([^\s{]*)/g)) {
          if (!theme(fam, m[1]!) || m[2]) continue;
          const w = m[3]!.replace(/[.,;:]$/, '');
          if (LIGHT.test(w)) compounds++;
          else if (!FREE.test(w)) bad.push(`${label}.${fam}.${k}: "{${m[1]}} ${w}" → ${t}`);
        }
        if (compounds > 1) bad.push(`${label}.${fam}.${k}: bir cümlede ${compounds} tema tamlaması → ${s}`);
      }
    }
  }
  return bad;
}

describe('Genel Özet kalıpları · doğal Türkçe (D1)', () => {
  it('astroloji, tarot/rune ve numeroloji kalıplarında ağır tema tamlaması yok', () => {
    const astro = read('../../content/astro/genel-ozet.json') as Record<string, unknown>;
    const fams = Object.fromEntries(['natal', 'transit', 'sinastri', 'sr', 'prog', 'gunluk', 'gokyuzu', 'haftalik'].map((f) => [f, astro[f] as Record<string, readonly string[]>]));
    const astroTheme = (fam: string, v: string) => /^(tema\w*|\w*Tema|anahtar|hedef)$/.test(v) || (fam !== 'transit' && /^(destek|gerilim)$/.test(v));
    const tarot = { kaliplar: read('../../content/tarot/genel-ozet.json').kaliplar };
    const num = { kaliplar: read('../../content/numeroloji/genel-ozet.json').kaliplar };
    const bad = [
      ...scan('astro', fams, astroTheme),
      ...scan('tarot', tarot, (_f, v) => /^(tema\w*|ortak|baskin)$/.test(v)),
      ...scan('numeroloji', num, (_f, v) => /^(tema\w*|iliski|is)$/.test(v)),
    ];
    assert.deepEqual(bad, []);
  });
});
