import { readFileSync } from 'node:fs';

import type { TarotLibrary } from '../content/tarot.ts';
import type { Reading } from '../tarot/engine.ts';
import type { RuneAcceptanceInput } from '../tarot/rune-acceptance.ts';

/**
 * Rune okumasını ekranda görünen biçime çevirir (denetçinin kabul aracı checkRuneReading girdisi). Başlıklar mobil rune
 * görünümündeki ve PDF'teki başlıklarla aynıdır (rune düzeltme §2, §21); yön etiketi Düz / Ters / Yön Bağımsız (§4).
 */
export const RUNE_HEADINGS: Readonly<Record<string, string>> = {
  cerceve: 'Açılımın Çerçevesi', dagilim: 'Açılımın Sembol ve Aett Dağılımı', pozisyon: 'Açılıma Özel Pozisyon Etkileşimleri',
  etkilesim: 'Runeler Arasındaki Etkileşim', baskin: 'Baskın Runeler ve Sembolik Temalar', temalar: 'Açılımın Baskın Temaları',
  destek: 'Destekleyici Potansiyeller', dikkat: 'Dikkat Edilmesi Gereken Konular', 'ana-mesaj': 'Açılımın Ana Mesajı',
  kultur: 'Kültürel Not', egilim: 'Sembolik Eğilim', kapanis: 'Bilgilendirme',
};

export const runeDirectionLabel = (lib: TarotLibrary, id: string, ters: boolean) => (lib.byId.get(id)?.tersOlmaz ? 'Yön Bağımsız' : ters ? 'Ters' : 'Düz');

/**
 * Denetçinin bağımsız fiziksel merkez hesabı (rune-yorum-kalitesi §7): motordan değil, doğrudan içerikteki yerleşimden
 * (content/rune/acilimlar.json "duzen"). Yerleşimin sınır kutusunun tam ortasındaki hücre; yoksa -1.
 */
let LAYOUTS: Map<string, ReadonlyArray<readonly [number, number]>> | null = null;
function physicalCenter(acilim: string, n: number): number {
  LAYOUTS ??= new Map((JSON.parse(readFileSync(new URL('../../../content/rune/acilimlar.json', import.meta.url), 'utf8')) as { acilimlar: Array<{ id: string; duzen?: Array<[number, number]> }> })
    .acilimlar.filter((a) => a.duzen).map((a) => [a.id, a.duzen!]));
  const d = LAYOUTS.get(acilim);
  if (!d || d.length !== n) return -1;
  const xs = d.map((p) => p[0]), ys = d.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return d.findIndex((p) => p[0] === cx && p[1] === cy);
}

export function toRuneAcceptance(lib: TarotLibrary, r: Reading, soru: string | null): RuneAcceptanceInput {
  const pc = physicalCenter(r.acilim, r.kartlar.length);
  return {
    acilim: r.acilim, soru,
    runeler: r.kartlar.map((k, i) => ({ id: k.id, ters: k.ters, pozisyonAd: k.pozisyonAd, etiket: runeDirectionLabel(lib, k.id, k.ters), fizikselMerkez: i === pc })),
    runeYorumlari: r.bolumler.flatMap((b) => (b.tur === 'kart' ? [{ rune: b.kart, baslik: b.baslik, metin: b.metin }] : [])),
    bolumler: r.bolumler.flatMap((b) => (b.tur === 'kart' || b.tur === 'sorular' ? [] : [{ baslik: RUNE_HEADINGS[b.tur] ?? b.tur, metin: b.metin }])),
    sorular: r.bolumler.flatMap((b) => (b.tur === 'sorular' ? [...b.metin] : [])),
    genelOzet: r.genelOzet?.paragraflar ?? null,
    temelMesaj: r.genelOzet?.temelMesaj ?? null,
    yon: r.analiz.runeYon ?? null,
  };
}
