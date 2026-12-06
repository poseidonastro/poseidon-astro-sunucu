import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

/**
 * Numeroloji içerik kütüphanesi (backend/content/numeroloji/). Sunucu açılırken zod ile doğrulanır; içerik sürümü
 * dosyaların SHA-256 özetidir. Sabit yorumlar buradan gelir; ekranlar metin yazmaz.
 */

export const NUMEROLOGY_CONTENT_DIR = new URL('../../content/numeroloji/', import.meta.url);

const Text = z.string().min(20).max(400);
const NumberEntry = z
  .object({
    ad: z.string().min(3).max(60),
    anahtar: z.array(z.string().min(2)).min(3).max(5),
    genel: Text,
    guclu: z.array(z.string().min(3)).min(3).max(6),
    gelisim: z.array(z.string().min(3)).min(2).max(5),
    iliski: Text,
    is: Text,
    soru: z.string().endsWith('?'),
    ruh: z.string().min(10),
    kisilik: z.string().min(10),
    donem: z.string().min(5),
    /** Genel Özet için kısa öbekler: ilişkilerde ve iş yaşamında öne çıkan temalar (iliski ve is metinlerinin özü). */
    iliskiTema: z.string().min(5).max(60),
    isTema: z.string().min(5).max(60),
    /** Denetim 06.12.2026-2 (bulgu 2): 18 yaş altı profillerde "İş yaşamında" yerine gösterilen okul/oyun metni ve Genel Özet öbeği. */
    isCocuk: Text,
    isTemaCocuk: z.string().min(5).max(60),
  })
  .strict();
const NUMBERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '11', '22', '33'] as const;
const RELATION_TYPES = ['romantik', 'evlilik', 'arkadaslik', 'aile', 'is'] as const;
export type RelationType = (typeof RELATION_TYPES)[number];
export { RELATION_TYPES };

const NumbersFile = z
  .object({
    aciklama: z.string(),
    sayilar: z.object(Object.fromEntries(NUMBERS.map((n) => [n, NumberEntry])) as Record<(typeof NUMBERS)[number], typeof NumberEntry>).strict(),
    zorluk: z.object(Object.fromEntries(['0', '1', '2', '3', '4', '5', '6', '7', '8'].map((n) => [n, Text]))).strict(),
    karmik: z.object(Object.fromEntries(['13', '14', '16', '19'].map((n) => [n, z.object({ ad: z.string(), metin: Text }).strict()]))).strict(),
    iliskiTurleri: z.object(Object.fromEntries(RELATION_TYPES.map((t) => [t, z.object({ ad: z.string(), metin: Text }).strict()]))).strict(),
  })
  .strict();
const GuideFile = z
  .object({
    aciklama: z.string(),
    bolumler: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]+$/), baslik: z.string().min(3), paragraflar: z.array(z.string().min(20).max(700)).min(1) }).strict()).min(5),
  })
  .strict();

export type NumberContent = z.infer<typeof NumberEntry>;
export type NumerologyLibrary = {
  readonly numbers: Readonly<Record<string, NumberContent>>;
  readonly challenges: Readonly<Record<string, string>>;
  readonly karmic: Readonly<Record<string, { ad: string; metin: string }>>;
  readonly relationTypes: Readonly<Record<RelationType, { ad: string; metin: string }>>;
  readonly guide: z.infer<typeof GuideFile>['bolumler'];
  readonly version: string;
};

export function loadNumerologyLibrary(dir: URL = NUMEROLOGY_CONTENT_DIR): NumerologyLibrary {
  const hash = createHash('sha256');
  const read = (f: string) => {
    const raw = readFileSync(new URL(f, dir), 'utf8');
    hash.update(raw);
    return JSON.parse(raw) as unknown;
  };
  const n = NumbersFile.parse(read('sayilar.json'));
  const g = GuideFile.parse(read('rehber.json'));
  return {
    numbers: n.sayilar, challenges: n.zorluk, karmic: n.karmik, relationTypes: n.iliskiTurleri as Record<RelationType, { ad: string; metin: string }>, guide: g.bolumler,
    version: hash.digest('hex').slice(0, 12),
  };
}

/** Bir kütüphanedeki bütün metinler (dil denetimi için). */
export function allTexts(lib: NumerologyLibrary): string[] {
  const out: string[] = [];
  for (const e of Object.values(lib.numbers)) out.push(e.ad, e.genel, ...e.guclu, ...e.gelisim, e.iliski, e.is, e.isCocuk, e.soru, e.ruh, e.kisilik, e.donem);
  out.push(...Object.values(lib.challenges));
  for (const k of Object.values(lib.karmic)) out.push(k.ad, k.metin);
  for (const r of Object.values(lib.relationTypes)) out.push(r.ad, r.metin);
  for (const b of lib.guide) out.push(b.baslik, ...b.paragraflar);
  return out;
}
