import { z } from 'zod';

import { isEn } from '../../i18n/locale.ts';
import { parseEn, readContent } from '../content/overlay.ts';
import type { TarotLibrary } from '../content/tarot.ts';
import { ODAKLAR } from '../nlu/lexicon.ts';

/**
 * Rune bilgi tabanı (rune düzeltme §3, §6–§11, §19): kurala dayalı merkezi yorum sisteminin verisi. Tek kaynak düzeni:
 * - kartlar/runler-*.json: ad, glif işareti, aett, semboller, kültürel not (rune şiirleri), alan anlamları, anahtar nitelikler;
 *   tersOlmaz (yön bağımsız) bayrağı da buradadır ve çekiliş bunu kullanır.
 * - derinlik.json: arketip, potansiyel, gölge, farkındalık önerisi (düz ve ters).
 * - sozluk/*.json (bu modül): yön durumu ve glif gerekçesi, tarihsel bilgi ve belirsizlikleri, modern anlam, tema, etkileşim
 *   etiketleri, soru boyutları, destek ve gölge kısa ifadeleri, denge metni, altı pozisyon rolü cümlesi.
 * - roller.json: pozisyon → rol ve rol çifti ilişkileri; etkilesim.json: runeler arası etkileşim kuralları ve tema grupları;
 *   soru-modeli.json: soru odağı / konu → yaşam boyutları.
 * Bir alan yalnız bir dosyada yaşar; yükleyici sözlüğün yön bilgisini kart verisiyle karşılaştırır (çelişki → hata).
 */
const DIR = new URL('../../../content/rune/', import.meta.url);
const ROLES = ['gecmis', 'merkez', 'destek', 'zorluk', 'oneri', 'sonuc'] as const;
export type Role = (typeof ROLES)[number];
const TUR = ['destek', 'tamamlayici', 'karsit', 'dengeleyici', 'golge', 'donusum', 'belirsizlik'] as const;
export type EtkilesimTur = (typeof TUR)[number];

/** Şemalar; İngilizcede Türkçe ek denetimleri (emir kipi -ın/-in, öneri -mek/-mak) yerine küçük harfle başlama aranır. */
const schemas = (en: boolean) => {
  const Side = z.object({
    tema: z.string().min(3),
    /** Temanın eş anlamlı ikinci adı: okuma içinde aynı etiketin art arda tekrarını önler (rune denetimi 06.12.2026, bulgu D). */
    temaAlt: z.string().min(3),
    etiket: z.array(z.string()).min(1).max(3),
    boyut: z.array(z.string()).min(1).max(4),
    guc: z.string().min(5),
    risk: z.string().min(5),
    /** Önerinin emir kipi (kalite §14 temel mesaj): "gücünüze bilinçli bir yön verin". */
    emir: en ? z.string().min(5).regex(/^[a-z]/u) : z.string().min(5).regex(/[ıiuü]n$/u),
    denge: z.string().min(40),
    rol: z.object(Object.fromEntries(ROLES.map((r) => [r, z.string().min(30)])) as Record<Role, z.ZodString>).strict(),
  }).strict();
  const Entry = z.object({
    yon: z.enum(['duz-ters', 'yon-bagimsiz']),
    glif: z.string().min(20),
    tarih: z.string().min(30),
    modern: z.string().min(20),
    duz: Side,
    ters: Side.optional(),
  }).strict();
  const SozlukFile = z.record(z.string(), Entry);

  const Roller = z.object({
    aciklama: z.string(),
    roller: z.array(z.enum(ROLES)),
    pozisyonlar: z.record(z.string(), z.enum(ROLES)),
    iliskiler: z.array(z.object({ a: z.enum(ROLES), b: z.enum(ROLES), tur: z.string(), metin: z.array(z.string().min(30)).min(1) }).strict()),
    buyukHarfKalir: z.array(z.string()),
  }).strict();

  const Etkilesim = z.object({
    aciklama: z.string(),
    etiketAd: z.record(z.string(), z.string()),
    turAgirlik: z.record(z.enum(TUR), z.number()),
    kurallar: z.array(z.object({ a: z.string(), b: z.string(), tur: z.enum(TUR), ifade: z.string().min(8), w: z.number().optional() }).strict()),
    metin: z.object({ ...Object.fromEntries(TUR.map((t) => [t, z.array(z.string().min(20)).min(1)])), oneri: z.array(z.string()).min(1), soru: z.array(z.string()).min(1), kosullu: z.array(z.string().min(20)).min(1), kosulluTers: z.array(z.string().min(20)).min(1) } as Record<string, z.ZodArray<z.ZodString>>).strict(),
    temaGruplari: z.array(z.object({ id: z.string(), ad: z.string(), etiketler: z.array(z.string()).min(1) }).strict()),
  }).strict();

  /** destek / dikkat (kalite §9): potansiyelin bu boyutta nasıl kullanılabileceği ve süreci zorlaştırabilecek tutum. */
  const Boyut = z.object({ ad: z.string(), soru: z.string().endsWith('?'), oneri: en ? z.string().regex(/^[a-z]/u) : z.string().regex(/m[ae]k$/u), destek: z.string().min(40).endsWith('.'), dikkat: z.string().min(40).endsWith('.') }).strict();
  const Frame = z.object({ ad: z.string(), bas: z.string(), boyutlar: z.array(z.string()).min(2), mesajAd: z.string() });
  const SoruModeli = z.object({
    aciklama: z.string(),
    boyutlar: z.record(z.string(), Boyut),
    odaklar: z.record(z.enum(ODAKLAR), Frame.extend({ metin: z.string().nullable() }).strict()),
    /** disla: bu alandaki sorularda runelerin boyutlarından çıkarılan (konu dışı) boyutlar (rune denetimi 06.12.2026, bulgu B). */
    alanlar: z.record(z.string(), Frame.extend({ disla: z.array(z.string()).optional() }).strict()),
    cerceve: z.object({ uyumsuz: z.array(z.string()).min(1), sorusuz: z.array(z.string()).min(1) }).strict(),
  }).strict();
  return { Side, Entry, SozlukFile, Roller, Etkilesim, Boyut, Frame, SoruModeli };
};
const TR_SCHEMAS = schemas(false);
export type RuneSide = z.infer<typeof TR_SCHEMAS.Side>;
export type RuneEntry = z.infer<typeof TR_SCHEMAS.Entry>;

export type RuneKnowledge = {
  readonly sozluk: ReadonlyMap<string, RuneEntry>;
  readonly roller: z.infer<typeof TR_SCHEMAS.Roller>;
  readonly etkilesim: z.infer<typeof TR_SCHEMAS.Etkilesim>;
  readonly soru: z.infer<typeof TR_SCHEMAS.SoruModeli>;
};

/**
 * Bilgi tabanını yükler ve kütüphaneyle karşılaştırır (her rune, her pozisyon, etiket ve boyut tanımlı mı; yön çelişkisi yok mu).
 * İngilizce sürüm: isteğin dili İngilizceyse content/en/rune/<aynı yol> katmanı anahtar anahtar uygulanır (dosya yoksa Türkçe);
 * çağıran (tarot/engine.ts runeKnowledge) sonucu dil başına önbelleğe alır.
 */
export function loadRuneKnowledge(lib: TarotLibrary, en: boolean = isEn()): RuneKnowledge {
  const { SozlukFile, Roller, Etkilesim, SoruModeli } = en ? schemas(true) : TR_SCHEMAS;
  const load = <T>(name: string, schema: { parse: (x: unknown) => T }): T => {
    const u = new URL(name, DIR);
    const c = readContent(u, en);
    return parseEn(u, en, () => schema.parse(c.json));
  };
  const sozluk = new Map<string, RuneEntry>();
  for (const f of ['freyr', 'hagal', 'tyr']) for (const [id, e] of Object.entries(load(`sozluk/${f}.json`, SozlukFile))) sozluk.set(id, e);
  const roller = load('roller.json', Roller);
  const etkilesim = load('etkilesim.json', Etkilesim);
  const soru = load('soru-modeli.json', SoruModeli);
  const issues: string[] = [];
  const tags = new Set(Object.keys(etkilesim.etiketAd));
  const grouped = new Set(etkilesim.temaGruplari.flatMap((g) => g.etiketler));
  for (const t of tags) if (!grouped.has(t)) issues.push(`etiket tema grubunda yok: ${t}`);
  for (const r of etkilesim.kurallar) for (const t of [r.a, r.b]) if (!tags.has(t)) issues.push(`kuralda bilinmeyen etiket: ${t}`);
  const dims = new Set(Object.keys(soru.boyutlar));
  for (const fr of [...Object.values(soru.odaklar), ...Object.values(soru.alanlar)]) for (const b of fr.boyutlar) if (!dims.has(b)) issues.push(`bilinmeyen boyut: ${b}`);
  for (const fr of Object.values(soru.alanlar)) for (const b of fr.disla ?? []) if (!dims.has(b)) issues.push(`bilinmeyen dışlanan boyut: ${b}`);
  for (const c of lib.cards) {
    const e = sozluk.get(c.id);
    if (!e) { issues.push(`sözlükte yok: ${c.id}`); continue; }
    if ((e.yon === 'yon-bagimsiz') !== !!c.tersOlmaz) issues.push(`${c.id}: yön çelişkisi (sözlük ${e.yon}, kart tersOlmaz=${!!c.tersOlmaz})`);
    if ((e.yon === 'duz-ters') !== !!e.ters) issues.push(`${c.id}: ters tarafı ${e.ters ? 'olmamalı' : 'eksik'}`);
    for (const s of [e.duz, e.ters].filter((x): x is RuneSide => !!x)) {
      for (const t of s.etiket) if (!tags.has(t)) issues.push(`${c.id}: bilinmeyen etiket ${t}`);
      for (const b of s.boyut) if (!dims.has(b)) issues.push(`${c.id}: bilinmeyen boyut ${b}`);
    }
  }
  for (const id of sozluk.keys()) if (!lib.byId.has(id)) issues.push(`sözlükte fazladan rune: ${id}`);
  for (const p of Object.keys(lib.positions)) if (!roller.pozisyonlar[p]) issues.push(`pozisyon rolü yok: ${p}`);
  if (issues.length) throw new Error(`Rune bilgi tabanı: ${issues.join('; ')}`);
  return { sozluk, roller, etkilesim, soru };
}
