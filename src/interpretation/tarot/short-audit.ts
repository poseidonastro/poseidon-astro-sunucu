import type { Reading } from './engine.ts';
import { sentenceCount } from './short.ts';

/**
 * Kısa okuma yapısı (kullanıcı kararı 06.12.2026): kısa cevapla açılır (2–3 cümle), kart başına 1–3 cümle, bütünleştirici paragraf
 * (2–4 cümle; rune ana mesajı öneriyle 5), en fazla 2 öneri cümlesi, çekinceyle biter; ana metin kart sayısına göre üst sınırda.
 */
export function auditShort(r: Reading): string[] {
  const out: string[] = [];
  const b = r.bolumler;
  const n = r.kartlar.length;
  const tarot = b.some((x) => x.tur === 'rehberlik');
  const first = b.find((x) => x.tur !== 'cerceve' && x.tur !== 'ruh');
  if (first?.tur !== 'cevap') out.push(`ilk bölüm cevap değil: ${first?.tur}`);
  else { const k = sentenceCount(first.metin); if (k < 2 || k > 3) out.push(`kısa cevap ${k} cümle · ${first.metin.slice(0, 120)}`); }
  for (const x of b) {
    if (x.tur === 'kart') { const k = sentenceCount(x.metin); if (k < 1 || k > 3) out.push(`kart ${k} cümle · ${x.baslik}`); }
    // Tarotta (rehberlik bölümü olan okuma) ana-mesaj yalnız 3+ kartta tek cümlelik bağlama cümlesidir (son tur madde 5); rune 2–5 cümle
    if (x.tur === 'ana-mesaj') {
      const k = sentenceCount(x.metin);
      if (tarot ? n < 3 || k !== 1 : k < (n > 1 ? 2 : 1) || k > 5) out.push(`bütünleştirici ${k} cümle`);
    }
    // Öz-yansıtma sorusu (soru işaretiyle biten tek cümle) öneri sayısına girmez
    if (x.tur === 'rehberlik') { const k = sentenceCount(x.metin.replace(/[^.!?]*\?$/u, '').trim()); if (k > 2) out.push(`öneri ${k} cümle`); }
  }
  // Tarot kısa okumasında uzun Ana Tema paragrafı yok (tek seferde düzeltme madde 1); 3+ kartta tek cümlelik bağlama cümlesi var (son tur madde 5)
  if (!b.some((x) => x.tur === 'rehberlik' || x.tur === 'ana-mesaj')) out.push('öneri yok');
  if (tarot && n >= 3 && !b.some((x) => x.tur === 'ana-mesaj')) out.push('bağlama cümlesi yok');
  if (b.at(-1)?.tur !== 'kapanis') out.push('son bölüm çekince değil');
  const len = b.filter((x) => x.tur !== 'sorular').reduce((t, x) => t + (x.metin as string).length + 1, 0);
  // Tek runede yasal kültürel not ana metinde kalır (avukat görüşü m.11)
  const cap = n === 1 ? (b.some((x) => x.tur === 'kultur') ? 1300 : 1100) : n <= 3 ? 2600 : n <= 5 ? 3700 : 5200;
  if (len > cap) out.push(`ana metin ${len} karakter (üst sınır ${cap})`);
  return out;
}

