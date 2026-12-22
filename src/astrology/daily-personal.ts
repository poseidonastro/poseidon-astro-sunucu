import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { localized } from '../i18n/locale.ts';
import { aspectValence } from '../interpretation/consistency.ts';
import type { SkyEvent } from './sky.ts';

/**
 * Günlük Astroloji içeriği (content/astro/gunluk.json): gökyüzü olaylarının genel açıklamaları, ev ve burç temaları,
 * genel ↔ kişisel tutarlılık notu. Kişisel Haritama Etkisi yorumu 25.11.2026'dan beri gösterge paketinden üretilir
 * (astrology/daily-engine.ts + interpretation/astro/daily-reading.ts); öğle 12:00'ye bağlı eski kişisel yorum kaldırıldı.
 * Burçlar haftalık yorumu da olay açıklamalarını buradan alır.
 */

const Variants = z.record(z.string(), z.string());
const DailyFile = z.object({
  aciklama: z.string(),
  gezegenTema: z.record(z.string(), z.string()),
  burcTema: z.record(z.string(), z.string()),
  olay: z.object({ gecis: z.string(), gecisGeri: z.string(), geri: z.string(), duz: z.string(), evre: Variants, aci: Variants }),
  evTema: z.record(z.string(), z.string()),
  kisisel: z.object({ ozetVar: z.string(), ozetYok: z.string(), ev: z.string(), sonucVar: z.string(), sonucYok: z.string(), bos: z.string() }),
  menu: z.object({ ask: Variants, kariyer: Variants, para: Variants, duygu: Variants, etki: Variants }),
  tutarlilik: z.object({ genelKisisel: z.string() }),
  /** Ayrıntılı yorum katmanları (kullanıcı isteği: nokta atışlı, daha uzun yorumlar; scripts/gunluk-detay.cjs). */
  detay: z.object({
    gezegen: z.record(z.string(), Variants), hedef: Variants, sinif: z.record(z.string(), Variants), oneri: z.record(z.string(), Variants),
    ayBurc: Variants, ayEv: Variants,
  }),
});
export type DailyContent = z.infer<typeof DailyFile>;
/**
 * İki dilli içerik: content/en/astro/gunluk.json'un üst düzey anahtarları Türkçenin yerine geçer (eksik anahtar Türkçe kalır;
 * kullanılmayan eski `menu`, `detay` anahtarları çevrilmedi). Okuma anındaki istek diline göre tablo seçilir (localized).
 */
export const loadDailyContent = (): DailyContent => {
  const tr = DailyFile.parse(JSON.parse(readFileSync(new URL('../../content/astro/gunluk.json', import.meta.url), 'utf8')));
  const enUrl = new URL('../../content/en/astro/gunluk.json', import.meta.url);
  if (!existsSync(enUrl)) return tr;
  return localized(tr, DailyFile.parse({ ...tr, ...(JSON.parse(readFileSync(enUrl, 'utf8')) as object) }));
};

// Açı niteliği tek kaynaktan (modüller arası tutarlılık).
const classOf = aspectValence;
const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => { if (v[k] === undefined) throw new Error(`Kalıpta eksik: ${k}`); return v[k]!; });
/**
 * Derece·dakika (denetim bulgusu H2, 23.11.2026): 60′ bir sonraki dereceye aktarılır (önceden "0°60′", "14°60′" çıkıyordu);
 * 30°'den küçük değer (burç içi derece) en fazla "29°59′" gösterilir — mobil formatDegree ile aynı kural.
 */
export const fmtOrb = (o: number) => {
  let total = Math.round(o * 60);
  if (o < 30 && total >= 30 * 60) total = 30 * 60 - 1;
  const d = Math.floor(total / 60);
  return `${d}°${String(total - d * 60).padStart(2, '0')}′`;
};

// ---------- Genel gökyüzü olay açıklamaları ----------

export function explainEvent(c: DailyContent, e: SkyEvent): string {
  switch (e.kind) {
    case 'moonPhase': return c.olay.evre[e.phase]!;
    case 'ingress': return fill(e.retrograde ? c.olay.gecisGeri : c.olay.gecis, { gtema: c.gezegenTema[e.body]!, btema: c.burcTema[e.sign]! });
    case 'station': return fill(e.direction === 'retrograde' ? c.olay.geri : c.olay.duz, { gtema: c.gezegenTema[e.body]! });
    case 'aspect': return fill(c.olay.aci[classOf(e.type)]!, { at: c.gezegenTema[e.a]!, bt: c.gezegenTema[e.b]! });
  }
}
