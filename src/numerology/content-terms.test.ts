import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

/**
 * K93 (kullanıcı kuralı, 28.11.2026): kullanıcıya görünen hiçbir numeroloji metninde derse ya da kaynağa atıf yapan terim
 * geçmez ("ders", "ders notu", "kitaba göre", "kaynak notu", "transkript", "yazarın" …). "Karmik dersler" kavramı da
 * kullanıcı kararıyla "karmik gelişim alanları" olarak anılır. "Eğitim" meslek alanı anlamında serbesttir.
 * Taranan: içerik kütüphanesi (backend/content/numeroloji) ve mobil numeroloji bileşenleri (yalnız metin sabitleri).
 */
const BANNED = /\bders(ler|leri|lerin|lerle|i|in|e|te|ten)?\b|ders not|kitaba göre|kitapta|kaynak not|kaynağımız|transkript|yazarın|eğitimde anlatıl|derste/iu;

const root = resolve(import.meta.dirname, '../../..');
function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(n) ? [p] : [];
  });
}
/** JSON içindeki bütün metin değerleri. */
function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === 'object') return Object.values(v).flatMap(strings);
  return [];
}
/** TS/TSX içindeki tırnaklı metinler (yorum satırları hariç; yorumlar iç belgedir). */
function literals(src: string): string[] {
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  return [...noComments.matchAll(/'([^'\n]*)'|`([^`]*)`|"([^"\n]*)"|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? '');
}

describe('Numeroloji metinleri · K93 yasaklı terimler', () => {
  it('içerik kütüphanesinde derse/kaynağa atıf yok', () => {
    const bad: string[] = [];
    // İç bilgi tabanı (content/numeroloji/kaynak/, K99): kullanıcıya gösterilmez; kullanıcı metinleri ondan türetilir ve burada taranır.
    for (const f of files(join(root, 'backend/content/numeroloji'), /\.json$/).filter((f) => !/[\\/]numeroloji[\\/]kaynak[\\/]/.test(f))) {
      for (const s of strings(JSON.parse(readFileSync(f, 'utf8')))) if (BANNED.test(s)) bad.push(`${f.split(/[\\/]/).at(-1)}: ${s.slice(0, 120)}`);
    }
    assert.deepEqual(bad, []);
  });
  it('mobil numeroloji ekranlarında derse/kaynağa atıf yok', () => {
    const bad: string[] = [];
    for (const f of files(join(root, 'mobile/src/components/numerology'), /\.tsx?$/)) {
      if (/\.test\./.test(f)) continue;
      for (const s of literals(readFileSync(f, 'utf8'))) if (BANNED.test(s)) bad.push(`${f.split(/[\\/]/).at(-1)}: ${s.slice(0, 120)}`);
    }
    assert.deepEqual(bad, []);
  });
  it('desen gerçekten yakalar (kendi kendini sınama)', () => {
    for (const s of ['Bu bir ders gibi', 'Ders notlarına göre', 'kitaba göre', 'Karmik dersler', 'derste anlatıldığı']) assert.ok(BANNED.test(s), s);
    for (const s of ['eğitim ve bakım verme', 'adres', 'tersine', 'derslik']) assert.ok(!BANNED.test(s), s);
  });
});
