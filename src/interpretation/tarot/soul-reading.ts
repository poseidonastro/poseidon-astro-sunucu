import { existsSync } from 'node:fs';
import { isEn } from '../../i18n/locale.ts';
import { listEn } from '../../i18n/en.ts';

import { bilingual, parseEn, readContent } from '../content/overlay.ts';

import { z } from 'zod';

import type { Card, TarotLibrary } from '../content/tarot.ts';
import { SOURCE_KB_DIR } from './source-kb.ts';
import { personalityCard, soulCard, type PersonalityCardResult, type SoulCardResult } from './soul-card.ts';

/**
 * Ruh Kartı açılımı (Tarot bilgi tabanı talimatı §12–§13; kaynak kurallar: ruh-karti-acilimi, ruh-karti-hesaplama,
 * kisilik-karti-hesaplama). Ruh kartı doğum tarihinden hesaplanır ve açılımın merkezine düz konur; diğer konumlar için yalnız
 * Büyük Arkana kartları çekilir. "Ruh ve Kişilik Kartınız" bölümü ruh-kisilik.json metinlerinden kurulur (yalnız kaynakta olan
 * bilgilerden; doğum tarihi yanıtta tekrarlanmaz).
 */

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const Text = (min: number, max: number) => z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  dayanak: z.array(z.string()).min(1),
  metin: z.string().refine((s) => words(s) >= min && words(s) <= max, { message: `${min}–${max} kelime olmalı` }),
}).strict();
const SoulTexts = z.object({
  ruh: z.record(z.string().regex(/^([2-9]|10)$/), Text(60, 150)),
  kisilik: z.record(z.string().regex(/^([0-9]|1[0-9]|2[01])$/), Text(40, 120)),
}).strict().superRefine((f, ctx) => {
  for (let n = 2; n <= 10; n++) if (!f.ruh[String(n)]) ctx.addIssue({ code: 'custom', message: `ruh ${n} eksik` });
  for (let n = 0; n <= 21; n++) if (!f.kisilik[String(n)]) ctx.addIssue({ code: 'custom', message: `kişilik ${n} eksik` });
});
export type SoulTextsT = z.infer<typeof SoulTexts>;

/** ruh-kisilik.json yoksa null (bölüm eklenmez; açılım yine çalışır). */
export function loadSoulTexts(dir: URL = SOURCE_KB_DIR): SoulTextsT | null {
  const u = new URL('ruh-kisilik.json', dir);
  return existsSync(u) ? bilingual([u], (en) => { const c = readContent(u, en); return parseEn(u, en, () => SoulTexts.parse(c.json)); }) : null;
}

const major = (lib: TarotLibrary, n: number): Card => {
  const c = lib.cards.find((x) => x.arkana === 'buyuk' && x.numara === n);
  if (!c) throw new Error(`Büyük Arkana ${n} bulunamadı`);
  return c;
};

export type SoulInfo = {
  readonly ruh: SoulCardResult & { readonly card: Card };
  readonly kisilik: PersonalityCardResult & { readonly card: Card; readonly alt: readonly Card[] };
};

/** Doğum tarihinden ruh ve kişilik kartı (kart nesneleriyle). */
export function soulInfo(lib: TarotLibrary, birth: { readonly day: number; readonly month: number; readonly year: number }): SoulInfo {
  const r = soulCard(birth.day, birth.month, birth.year);
  const k = personalityCard(birth.day);
  return { ruh: { ...r, card: major(lib, r.kart) }, kisilik: { ...k, card: major(lib, k.kart), alt: k.altKartlar.map((n) => major(lib, n)) } };
}

/** Bölüm paragrafları: ruh kartı; kişilik kartı (ve altta çalışan kartlar; ikisi aynıysa birleşik not). Metin dosyası yoksa null.
 * Metnin ilk cümlesi kartın adını zaten anıyorsa "Ruh kartınız X." ön eki konmaz (aynı bilgi iki kez yazılmaz). */
export function soulSection(texts: SoulTextsT | null, info: SoulInfo): readonly string[] | null {
  if (!texts) return null;
  const r = texts.ruh[String(info.ruh.kart)]!.metin;
  const k = texts.kisilik[String(info.kisilik.kart)]!.metin;
  const first = (t: string) => t.split(/(?<=[.!?])\s+/)[0]!;
  const en = isEn();
  const ruh = first(r).includes(info.ruh.card.ad) ? r : en ? `Your soul card is ${info.ruh.card.ad}. ${r}` : `Ruh kartınız ${info.ruh.card.ad}. ${r}`;
  const kis = [first(k).includes(info.kisilik.card.ad) ? k : en ? `Your personality card is ${info.kisilik.card.ad}. ${k}` : `Kişilik kartınız ${info.kisilik.card.ad}. ${k}`];
  const missing = info.kisilik.alt.filter((c) => !k.includes(c.ad));
  if (en) {
    if (missing.length) kis.push(`The themes of ${listEn(missing.map((c) => c.ad))} also accompany this personality card.`);
    if (info.ruh.card.id === info.kisilik.card.id) kis.push('Having the same soul and personality card suggests that this theme stands out both on your inner path and in the personality you show the world.');
    return [ruh, kis.join(' ')];
  }
  if (missing.length) kis.push(`${missing.map((c) => c.ad).join(' ve ')} ${missing.length > 1 ? 'kartlarının' : 'kartının'} temaları da bu kişilik kartına eşlik eder.`);
  if (info.ruh.card.id === info.kisilik.card.id) kis.push('Ruh ve kişilik kartınızın aynı olması, bu temanın hem iç yolunuzda hem de dışarıya yansıyan kişiliğinizde belirgin olduğunu düşündürür.');
  return [ruh, kis.join(' ')];
}

/** Ruh kartı açılımında çekilecek havuz: Büyük Arkana, ruh kartı hariç. */
export const soulDrawPool = (lib: TarotLibrary, soulId: string): TarotLibrary => {
  const cards = lib.cards.filter((c) => c.arkana === 'buyuk' && c.id !== soulId);
  return { ...lib, cards };
};
