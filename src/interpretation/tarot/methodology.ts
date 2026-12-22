import { bilingual, parseEn, readContent } from '../content/overlay.ts';

import { z } from 'zod';

import type { TarotLibrary } from '../content/tarot.ts';

/**
 * Açılım metodolojileri (tarot yeniden yapılandırma §3, §10–12; K73-B). İçerik: content/tarot/metodoloji.json.
 * - tur: açılımın yorumlama türü (tek, zaman, konum, karar, ilişki, kelt, ev12 …).
 * - zaman: yalnız gerçekten zaman bildiren pozisyonlar, zaman sırasıyla. İkiden azsa açılım zaman sıralı değildir ve
 *   başlangıç/bitiş kurgusu kurulmaz (§17). Astrolojik 12 ev açılımı kronolojik değildir.
 * - etkilesimler: açılıma özel anlamlı pozisyon çiftleri (§25 madde 8); yalnız açılımda bulunan pozisyonlar.
 * - 12 ev: kapsamlı ev başlıkları (§11) ve altı karşıt eksen (§12).
 * Rune açılımları kategori metodolojisini alır; zaman pozisyonları ve çiftler pozisyon kimliklerinden bulunur.
 */
const Pair = z.object({ a: z.string(), b: z.string(), konu: z.string().min(5) }).strict();
const Spread = z.object({ tur: z.string(), amac: z.string().min(20), zaman: z.array(z.string()), etkilesimler: z.array(Pair) }).strict();
const File = z.object({
  aciklama: z.string(),
  astrolojiSistemi: z.string().min(40),
  evler: z.record(z.string().regex(/^ev-\d{1,2}$/), z.object({ baslik: z.string().min(5), konu: z.string().min(10) }).strict()),
  eksenler: z.array(Pair).length(6),
  tarot: z.record(z.string(), Spread),
  rune: z.object({
    kategoriler: z.record(z.string(), z.object({ tur: z.string(), amac: z.string().min(20) }).strict()),
    zamanSirasi: z.array(z.string()),
    ciftler: z.array(Pair),
  }).strict(),
  /** §6: ters okuma türlerinin yapıcı cümleleri (iki varyant). */
  tersOkuma: z.record(z.string(), z.array(z.string().min(30)).min(2)),
  /** §5: kart başına hedef yorum uzunluğu (kart sayısına göre, kelime). */
  kartUzunlugu: z.array(z.object({ enCok: z.number().int(), aralik: z.tuple([z.number().int(), z.number().int()]) }).strict()).min(1),
}).strict();
export type MethodologyFile = z.infer<typeof File>;

export type Methodology = {
  readonly tur: string;
  readonly amac: string;
  /** Zaman bildiren pozisyonlar (zaman sırasıyla, açılımda bulunanlar). */
  readonly zaman: readonly string[];
  /** En az iki zaman pozisyonu varsa true; yoksa başlangıç/bitiş kurgusu yasak. */
  readonly zamanSirali: boolean;
  readonly etkilesimler: ReadonlyArray<{ readonly a: string; readonly b: string; readonly konu: string; readonly ia: number; readonly ib: number }>;
  /** Yalnız 12 ev açılımı: pozisyon → kapsamlı başlık ve konu; karşıt eksenler. */
  readonly evler: Readonly<Record<string, { readonly baslik: string; readonly konu: string }>> | null;
  readonly eksenler: ReadonlyArray<{ readonly a: string; readonly b: string; readonly konu: string; readonly ia: number; readonly ib: number }> | null;
};

/** İki dilli: content/en/tarot/metodoloji.json varsa isteğin diline göre okunur (makine değerleri Türkçeden). */
export function loadMethodology(file = new URL('../../../content/tarot/metodoloji.json', import.meta.url)): MethodologyFile {
  return bilingual([file], (en) => { const c = readContent(file, en); return parseEn(file, en, () => File.parse(c.json)); });
}

/** Kütüphanedeki her açılımın metodolojisi tanımlı mı ve anılan pozisyonlar açılımda var mı (yükleme denetimi). */
export function validateMethodology(m: MethodologyFile, lib: TarotLibrary, kind: 'tarot' | 'rune'): string[] {
  const issues: string[] = [];
  for (const s of lib.spreads) {
    const has = (p: string) => s.pozisyonlar.includes(p);
    if (kind === 'tarot') {
      const d = m.tarot[s.id];
      if (!d) { issues.push(`${s.id}: metodoloji yok`); continue; }
      for (const p of d.zaman) if (!has(p)) issues.push(`${s.id}: zaman pozisyonu açılımda yok: ${p}`);
      for (const e of d.etkilesimler) if (!has(e.a) || !has(e.b)) issues.push(`${s.id}: etkileşim pozisyonu açılımda yok: ${e.a}–${e.b}`);
      if (d.tur === 'ev12') for (const p of s.pozisyonlar) if (!m.evler[p]) issues.push(`${s.id}: ev başlığı yok: ${p}`);
    } else if (!s.kategori || !m.rune.kategoriler[s.kategori]) issues.push(`${s.id}: kategori metodolojisi yok (${s.kategori ?? '-'})`);
  }
  return issues;
}

export function methodologyOf(m: MethodologyFile, lib: TarotLibrary, kind: 'tarot' | 'rune', spreadId: string): Methodology {
  const s = lib.spreadById.get(spreadId);
  if (!s) throw new Error(`Bilinmeyen açılım: ${spreadId}`);
  const at = (p: string) => s.pozisyonlar.indexOf(p);
  const withIx = <T extends { a: string; b: string }>(xs: readonly T[]) => xs.filter((x) => at(x.a) >= 0 && at(x.b) >= 0).map((x) => ({ ...x, ia: at(x.a), ib: at(x.b) }));
  if (kind === 'tarot') {
    const d = m.tarot[spreadId]!;
    const ev12 = d.tur === 'ev12';
    return {
      tur: d.tur, amac: d.amac, zaman: d.zaman, zamanSirali: d.zaman.length >= 2, etkilesimler: withIx(d.etkilesimler),
      evler: ev12 ? Object.fromEntries(s.pozisyonlar.map((p) => [p, m.evler[p]!])) : null,
      eksenler: ev12 ? withIx(m.eksenler) : null,
    };
  }
  const k = m.rune.kategoriler[s.kategori ?? '']!;
  const zaman = m.rune.zamanSirasi.filter((p) => at(p) >= 0);
  return { tur: k.tur, amac: k.amac, zaman, zamanSirali: zaman.length >= 2, etkilesimler: withIx(m.rune.ciftler), evler: null, eksenler: null };
}
