import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { localized } from '../i18n/locale.ts';
import { readEnOverlay } from './content.ts';

/**
 * Dönüşüm Yılları içerik kütüphanesi (K92-A kural tabanlı, K93, K94; talimat docs/talimatlar/donusum-yillari.md §20–§27).
 * Dosyalar: backend/content/numeroloji/donusum/n1.json … n9.json (sayı başına) ve ortak.json (birleştirici kalıpları).
 * Her sayı dosyası talimat §20'deki 17 başlığın sayıya özgü metinlerini taşır; yaşa bağlı başlıklar dört yaş evresine ayrılır
 * (çocukluk 0–12, gençlik 13–24, yetişkinlik 25–54, olgunluk 55+). İlişki başlıkları (yaşam yolu, kişisel yıl, zirve/zorluk),
 * yılın genel yorumu ve bütün yaşamın Genel Yorum'u kod tarafından bu kayıtlardan kurallarla birleştirilir.
 * "kaynak" alanı yalnız iç kayıttır; kullanıcıya gösterilmez (K93).
 */

export const TRANSFORMATION_CONTENT_DIR = new URL('../../content/numeroloji/donusum/', import.meta.url);
export const AGE_BANDS = ['cocukluk', 'genclik', 'yetiskinlik', 'olgunluk'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];
export const ageBand = (age: number): AgeBand => (age <= 12 ? 'cocukluk' : age <= 24 ? 'genclik' : age <= 54 ? 'yetiskinlik' : 'olgunluk');

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const P = (min: number, max: number) => z.string().refine((s) => words(s) >= min && words(s) <= max, { message: `${min}–${max} kelime olmalı` });
const Bands = (min: number, max: number) => z.object(Object.fromEntries(AGE_BANDS.map((b) => [b, P(min, max)])) as Record<AgeBand, ReturnType<typeof P>>).strict();
const Phrase = (min: number, max: number) => z.string().refine((s) => words(s) >= min && words(s) <= max && !/[.!?]$/.test(s.trim()), { message: `${min}–${max} kelimelik isim öbeği (nokta yok)` });

export const TransformationEntry = z
  .object({
    sayi: z.number().int().min(1).max(9),
    ad: z.string().min(5).max(60),
    kisaTema: P(12, 30),
    temaOzu: Phrase(3, 9),
    katki: Phrase(4, 12),
    denge: Phrase(4, 12),
    kaynak: z.array(z.object({ belge: z.string(), sayfa: z.number().int().nullable(), statu: z.enum(['kaynak-notu', 'editoryal', 'genel-pisagor']) }).strict()).min(1),
    anaTema: z.array(P(50, 110)).min(2).max(3),
    genelDonem: Bands(80, 140),
    degisim: P(80, 140),
    kisilik: P(80, 140),
    kariyer: Bands(70, 130),
    finans: Bands(55, 110),
    ask: Bands(60, 120),
    aile: Bands(60, 120),
    icsel: P(80, 140),
    guclu: P(80, 140),
    golge: P(80, 140),
    gelisim: P(80, 140),
    rehber: z.array(P(20, 55)).length(3),
    /**
     * Aynı sayının aynı yaş evresinde tekrar eden dönüşüm yılları için ek metinler (denetçi bulgusu 28.11.2026, talimat §19:
     * tekrar eden metin yok). Asıl metin 1. görünüm, varyantlar 2. ve 3. görünümde kullanılır. Varyantlar asıl metinle aynı
     * konuyu farklı bir açıdan ve farklı cümlelerle anlatır.
     */
    varyant: z.object({
      anaTema: z.array(z.array(P(50, 110)).length(2)).length(2),
      degisim: z.array(P(80, 140)).length(2),
      kisilik: z.array(P(80, 140)).length(2),
      icsel: z.array(P(80, 140)).length(2),
      guclu: z.array(P(80, 140)).length(2),
      golge: z.array(P(80, 140)).length(2),
      gelisim: z.array(P(80, 140)).length(2),
      genelDonem: z.object(Object.fromEntries(AGE_BANDS.map((b) => [b, z.array(P(80, 140)).length(2)]))).strict(),
      kariyer: z.object(Object.fromEntries(AGE_BANDS.map((b) => [b, z.array(P(70, 130)).length(2)]))).strict(),
      finans: z.object(Object.fromEntries(AGE_BANDS.map((b) => [b, z.array(P(55, 110)).length(2)]))).strict(),
      ask: z.object(Object.fromEntries(AGE_BANDS.map((b) => [b, z.array(P(60, 120)).length(2)]))).strict(),
      aile: z.object(Object.fromEntries(AGE_BANDS.map((b) => [b, z.array(P(60, 120)).length(2)]))).strict(),
    }).strict().optional(),
  })
  .strict();
export type TransformationEntryT = z.infer<typeof TransformationEntry>;

/** K93/K94 ve talimat §34: kullanıcı metninde geçmeyecek ifadeler. */
export const FORBIDDEN: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bders(ler|leri|lerin|lerle|i|in|e|te|ten)?\b|ders not|kitaba göre|kitapta|kaynak not|transkript|yazarın|derste/iu, 'derse/kaynağa atıf (K93)'],
  [/tarot|ritüel|(?<!\p{L})melek(ler)?(?!\p{L})|çakra|psişik|indigo|şifa|(?<!\p{L})büyü(sü|ler|cü|lü)?(?!\p{L})/iu, 'Tarot/ritüel/doğaüstü (kaynak notu: üretim yorumuna alınmaz)'],
  [/kesinlikle (olacak|yaşayacak)|mutlaka (olacak|gerçekleşecek)|kaçınılmaz|kaderiniz|garanti|(?<!\p{L})ölüm|hastalık|boşan|aldat|ayrılacak|evleneceksiniz|zengin olacak/iu, 'kesin hüküm / olay tahmini / korku (§34)'],
  [/yaşadınız|yaşayacaksınız|yaşamıştınız|başınıza gel/iu, 'geçmiş ya da gelecek olayı yaşanmış gibi anlatma (§13, §17)'],
];

/** Metin kalite denetimi: yasaklı ifadeler, aynı dosyada tekrar eden cümleler. Boş dizi = sorun yok. */
export function checkEntryText(e: TransformationEntryT): string[] {
  const issues: string[] = [];
  const texts: Array<[string, string]> = [];
  const push = (k: string, v: unknown) => {
    if (typeof v === 'string') texts.push([k, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => push(`${k}[${i}]`, x));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) if (kk !== 'kaynak') push(`${k}.${kk}`, vv);
  };
  for (const [k, v] of Object.entries(e)) if (k !== 'kaynak') push(k, v);
  for (const [k, t] of texts) for (const [re, why] of FORBIDDEN) if (re.test(t)) issues.push(`${k}: ${why} → "${t.match(re)?.[0]}"`);
  const seen = new Map<string, string>();
  for (const [k, t] of texts) {
    for (const s of t.split(/(?<=[.!?])\s+/).map((x) => x.trim().toLocaleLowerCase('tr-TR')).filter((x) => x.split(/\s+/).length >= 6)) {
      if (seen.has(s)) issues.push(`tekrar eden cümle: ${seen.get(s)} ve ${k}`);
      else seen.set(s, k);
    }
  }
  // Kendi sayısı dışındaki sayılar anılmaz (ilişkiler kodla kurulur).
  for (const [k, t] of texts) for (const m of t.matchAll(/\b([1-9]|1[0-9]|2[0-9]|33)\b/g)) if (Number(m[1]) !== e.sayi) issues.push(`${k}: başka sayı geçiyor (${m[1]})`);
  return issues;
}

export function loadTransformationLibrary(dir: URL = TRANSFORMATION_CONTENT_DIR) {
  const tr: Record<number, TransformationEntryT> = {};
  const en: Record<number, TransformationEntryT> = {};
  const hash = createHash('sha256');
  for (let n = 1; n <= 9; n++) {
    const file = new URL(`n${n}.json`, dir);
    const raw = readFileSync(file, 'utf8');
    hash.update(raw);
    const obj = JSON.parse(raw) as unknown;
    const e = TransformationEntry.parse(obj);
    if (e.sayi !== n) throw new Error(`n${n}.json sayi alanı ${e.sayi}`);
    tr[n] = e;
    // İngilizce bindirme (content/en/numeroloji/donusum/nN.json): aynı şema; sürüm yalnız Türkçeden
    const o = readEnOverlay(file, obj);
    const x = o === null ? e : TransformationEntry.parse(o);
    if (x.sayi !== n) throw new Error(`en/n${n}.json sayi alanı ${x.sayi}`);
    en[n] = x;
  }
  const entries = localized(tr, en);
  return { entries, version: `donusum-icerik-${hash.digest('hex').slice(0, 12)}` };
}

/** Komut satırı: node src/numerology/transformation-content.ts <dosya.json> — şema, kelime ve metin denetimi. */
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('transformation-content.ts')) {
  const file = process.argv[2];
  if (file) {
    const obj = JSON.parse(readFileSync(file, 'utf8'));
    const r = TransformationEntry.safeParse(obj);
    const problems = r.success ? checkEntryText(r.data) : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    const total = JSON.stringify(obj).length ? countWords(obj) : 0;
    console.log(problems.length ? problems.join('\n') : 'TAMAM');
    console.log(`toplam kelime (kaynak hariç): ${total}`);
    process.exitCode = problems.length ? 1 : 0;
  }
}
function countWords(o: unknown): number {
  if (typeof o === 'string') return words(o);
  if (Array.isArray(o)) return o.reduce((a: number, x) => a + countWords(x), 0);
  if (o && typeof o === 'object') return Object.entries(o).filter(([k]) => k !== 'kaynak').reduce((a, [, v]) => a + countWords(v), 0);
  return 0;
}
