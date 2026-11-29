import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

/**
 * Tarot kaynak bilgi tabanı (Tarot bilgi tabanı talimatı §3–§6, §18; K95). Kaynak: uygulama sahibinin 110 sayfalık Tarot
 * eğitim kitabı. Kitabın kendisi depoda ve uygulama paketinde yoktur; bu dosyalar kitabın kart başına yapılandırılmış,
 * özetlenmiş kayıtlarıdır ve yalnız sunucuda kullanılır (mobil pakete girmez). Her alan sayfa numarası ve doğrulanma
 * durumu taşır: "kaynakta" (kitapta açıkça var), "yok" (kitapta yok — yorum motoru bu alanı kitap bilgisi gibi kullanmaz),
 * "belirsiz" (kitap bir şey söylüyor ama net değil — kullanılmaz, kaynak raporunda).
 *
 * Dosyalar: backend/content/tarot/kaynak/kartlar.json (78 kart) ve kurallar.json (seri tablosu, nitelikler, açılımlar,
 * saraylı uyumları, etik ve yöntem notları).
 */

export const SOURCE_KB_DIR = new URL('../../../content/tarot/kaynak/', import.meta.url);
export const STATUS = ['kaynakta', 'yok', 'belirsiz'] as const;

const Value = z.object({
  deger: z.union([z.string(), z.array(z.unknown()), z.record(z.string(), z.unknown()), z.null()]),
  sayfa: z.array(z.number().int().min(1).max(110)),
  durum: z.enum(STATUS),
}).strict().superRefine((v, ctx) => {
  if (v.durum === 'yok' && v.deger !== null) ctx.addIssue({ code: 'custom', message: '"yok" durumunda değer boş olmalı' });
  if (v.durum === 'kaynakta' && (v.deger === null || v.sayfa.length === 0)) ctx.addIssue({ code: 'custom', message: '"kaynakta" durumunda değer ve sayfa gerekli' });
});
export type SourceValue = z.infer<typeof Value>;

export const FIELDS = [
  'temelAnlam', 'anahtar', 'sembolizm', 'gezegen', 'burc', 'element', 'nitelik', 'renk', 'figurler', 'numeroloji', 'mitoloji',
  'cakra', 'destekleyici', 'golge', 'ask', 'kariyer', 'maddi', 'gelisim', 'ruhsal', 'karakter', 'tavsiye', 'uyari', 'zaman',
  'kombinasyonlar', 'konum', 'ters',
] as const;
export type SourceField = (typeof FIELDS)[number];

export const SourceCard = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  kitapAdi: z.string().min(2),
  alternatifAdlar: z.array(z.string()),
  orijinalAd: z.string().nullable(),
  numara: z.number().int().nullable(),
  arkana: z.enum(['buyuk', 'kucuk']),
  seri: z.enum(['kupalar', 'asalar', 'tilsimlar', 'kiliclar']).nullable(),
  sayfalar: z.array(z.number().int().min(1).max(110)).min(1),
  alanlar: z.object(Object.fromEntries(FIELDS.map((f) => [f, Value])) as Record<SourceField, typeof Value>).strict(),
  /** Kaynaktaki beden/sağlık eşleştirmeleri: yalnız kayıt; yorumda kullanılmaz (talimat §14). */
  saglikSembolik: Value,
  notlar: z.array(z.string()),
}).strict();
export type SourceCardT = z.infer<typeof SourceCard>;

export type SourceKb = {
  readonly cards: ReadonlyMap<string, SourceCardT>;
  readonly rules: Record<string, unknown>;
  readonly version: string;
};

/** Yalnız "kaynakta" durumundaki değer döner; diğerleri null (motor kitapta olmayanı kitap bilgisi gibi kullanmaz). */
export function sourced(card: SourceCardT | undefined, field: SourceField): SourceValue['deger'] {
  const v = card?.alanlar[field];
  return v && v.durum === 'kaynakta' ? v.deger : null;
}

export function loadSourceKb(dir: URL = SOURCE_KB_DIR): SourceKb {
  const rawCards = readFileSync(new URL('kartlar.json', dir), 'utf8');
  const rawRules = readFileSync(new URL('kurallar.json', dir), 'utf8');
  const cards = z.array(SourceCard).parse(JSON.parse(rawCards));
  const map = new Map<string, SourceCardT>();
  for (const c of cards) {
    if (map.has(c.id)) throw new Error(`Kaynak bilgi tabanında yinelenen kart: ${c.id}`);
    map.set(c.id, c);
  }
  const version = `kaynak-${createHash('sha256').update(rawCards).update(rawRules).digest('hex').slice(0, 12)}`;
  return { cards: map, rules: JSON.parse(rawRules) as Record<string, unknown>, version };
}
