import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { localized } from '../../i18n/locale.ts';
import { BANNED } from './tarot.ts';

/**
 * Kompozit harita yorum metinleri (content/astro/kompozit.json; astroloji ek kaynağı 09). İlişki türünden bağımsız nötr dil
 * (romantik, arkadaşlık, aile, iş): metin "ilişkiniz", "birlikteliğiniz", "ortak alanınız" der; "sevgiliniz", "eşiniz" demez.
 * Kompozit, iki kişinin etkileşimi (sinastri) değil ilişkinin kendi sembolik haritasıdır; sonuç garanti edilmez.
 */
export const COMPOSITE_FILE = new URL('../../../content/astro/kompozit.json', import.meta.url);
/** İngilizce sürüm: üst düzey anahtarları Türkçenin yerine geçer (astro.ts yükleyicisiyle aynı yöntem). */
export const COMPOSITE_EN_FILE = new URL('../../../content/en/astro/kompozit.json', import.meta.url);
const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'] as const;
const H12 = Array.from({ length: 12 }, (_, i) => String(i + 1));
export const COMPOSITE_PLANETS = ['mercury', 'venus', 'mars', 'saturn'] as const;
const INNER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const;
const OUTER = ['uranus', 'neptune', 'pluto'] as const;
/** Yorumlanan kompozit açı çiftleri: iç ve sosyal gezegenler kendi aralarında; Güneş, Ay, Venüs, Mars dış gezegenlerle. */
export const COMPOSITE_PAIRS: readonly string[] = [
  ...INNER.flatMap((p, i) => INNER.slice(i + 1).map((q) => `${p}-${q}`)),
  ...(['sun', 'moon', 'venus', 'mars'] as const).flatMap((p) => OUTER.map((q) => `${p}-${q}`)),
];

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const W = (min: number, max: number) => z.string().refine((s) => words(s) >= min && words(s) <= max, { message: `${min}–${max} kelime olmalı` });
const keyed = <V extends z.ZodType>(keys: readonly string[], v: V) => z.object(Object.fromEntries(keys.map((k) => [k, v])) as Record<string, V>).strict();
const Valence = z.object({ kavusum: W(45, 95), uyumlu: W(45, 95), zorlayici: W(45, 95) }).strict();

export const CompositeFile = z.object({
  aciklama: z.string(),
  cerceve: z.array(W(40, 90)).min(2),
  saatYok: W(30, 80),
  gunesBurc: keyed(SIGNS, W(60, 110)),
  gunesEv: keyed(H12, W(60, 110)),
  ayBurc: keyed(SIGNS, W(55, 105)),
  ayEv: keyed(H12, W(55, 105)),
  yukselen: keyed(SIGNS, W(55, 105)),
  mc: keyed(SIGNS, W(55, 105)),
  /** Ev kartları (vurgulu evler: en az iki gezegen ya da köşe evlerinde gezegen). */
  evler: keyed(H12, W(70, 120)),
  gezegenEv: keyed(COMPOSITE_PLANETS, keyed(H12, W(40, 85))),
  gezegenBurc: keyed(COMPOSITE_PLANETS, keyed(SIGNS, W(40, 85))),
  acilar: keyed(COMPOSITE_PAIRS, Valence),
  kapanis: z.array(W(35, 90)).min(2),
}).strict();
export type CompositeTexts = z.infer<typeof CompositeFile>;

/** Kompozite özgü ek yasaklar (BANNED'a ek): ilişki türü varsayan ifadeler, sonuç garantisi, kaynak atfı. */
const EXTRA: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<!\p{L})(sevgilin|eşiniz|eşinizle|kocan|karın|nişanl|evlen|boşan|ayrılık kaçınılmaz|ayrılacak)/iu, 'ilişki türü varsayımı / sonuç öngörüsü'],
  [/(?<!\p{L})(kader|kaçınılmaz|ruh eşi|ikiz alev)/iu, 'kader dili'],
  // Kelime sınırlı: "öneri", "yazarak" masum; "Öner", "yazar", "kitap…" atıf.
  [/(?<!\p{L})(döşer\p{L}*|öner|yazar|yazarın|kitap\p{L}*|kaynakta)(?!\p{L})/iu, 'kaynak atfı'],
  [/(?<!\p{L})(sen|senin|sana|seni)(?!\p{L})/iu, '"siz" yerine "sen"'],
];

export function compositeProblems(obj: unknown): string[] {
  const texts: Array<[string, string]> = [];
  const walk = (k: string, v: unknown) => {
    if (typeof v === 'string') texts.push([k, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${k}[${i}]`, x));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) if (kk !== 'aciklama') walk(k ? `${k}.${kk}` : kk, vv);
  };
  walk('', obj);
  const out: string[] = [];
  for (const [k, t] of texts) {
    for (const b of BANNED) if (b.re.test(t)) out.push(`${k}: ${b.why} → "${t.match(b.re)?.[0]}"`);
    for (const [re, why] of EXTRA) if (re.test(t)) out.push(`${k}: ${why} → "${t.match(re)?.[0]}"`);
    if (!/[.!?]$/.test(t.trim())) out.push(`${k}: nokta ile bitmiyor`);
    for (const s of t.split(/(?<=(?<!\d)[.!?])\s+/)) if (s && !/^[\p{Lu}"'(«0-9]/u.test(s)) out.push(`${k}: küçük harfle başlayan cümle → "${s.slice(0, 40)}"`);
  }
  const seen = new Map<string, string>();
  for (const [k, t] of texts) for (const s of t.split(/(?<=(?<!\d)[.!?])\s+/).map((x) => x.trim().toLocaleLowerCase('tr-TR')).filter((x) => x.split(/\s+/).length >= 6)) {
    if (seen.has(s)) out.push(`tekrar eden cümle: ${seen.get(s)} ve ${k}`);
    else seen.set(s, k);
  }
  return out;
}

export function loadCompositeTexts(file: URL = COMPOSITE_FILE): { readonly t: CompositeTexts; readonly version: string } | null {
  if (!existsSync(file)) return null;
  const raw = readFileSync(file, 'utf8');
  const tr = CompositeFile.parse(JSON.parse(raw));
  // Sürüm Türkçe içerikten: tohumlu seçim (çerçeve, kapanış) iki dilde aynı kalır.
  const version = createHash('sha256').update(raw.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
  if (file.href !== COMPOSITE_FILE.href || !existsSync(COMPOSITE_EN_FILE)) return { t: tr, version };
  const en = CompositeFile.parse({ ...(JSON.parse(raw) as object), ...(JSON.parse(readFileSync(COMPOSITE_EN_FILE, 'utf8')) as object) });
  return { t: localized(tr, en), version };
}

/**
 * Komut satırı (yazarlar için): node src/interpretation/content/composite-content.ts <parça.json>
 * Parça: tam dosyanın herhangi bir alt kümesi (ör. { "gunesBurc": {...}, "gunesEv": {...} }); her alan kendi şemasıyla denetlenir.
 */
if (process.argv[1]?.endsWith('composite-content.ts') && process.argv[2]) {
  const raw = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Record<string, unknown>;
  const shape = CompositeFile.shape as Record<string, z.ZodType>;
  const errs: string[] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (!shape[k]) { errs.push(`bilinmeyen alan: ${k}`); continue; }
    if (k === 'acilar') {
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        if (!COMPOSITE_PAIRS.includes(pk)) errs.push(`acilar: bilinmeyen çift ${pk}`);
        const r = Valence.safeParse(pv);
        if (!r.success) errs.push(...r.error.issues.map((i) => `acilar.${pk}.${i.path.join('.')}: ${i.message}`));
      }
      continue;
    }
    const r = shape[k]!.safeParse(v);
    if (!r.success) errs.push(...r.error.issues.map((i) => `${k}.${i.path.join('.')}: ${i.message}`));
  }
  errs.push(...compositeProblems(raw));
  const total = Object.values(raw).flatMap(function f(v: unknown): string[] { return typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(f) : []; }).reduce((n, s) => n + words(s), 0);
  console.log(errs.length ? errs.join('\n') : `TAMAM (${total} kelime)`);
  process.exitCode = errs.length ? 1 : 0;
}
