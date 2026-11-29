import type { Reading } from '../tarot/engine.ts';
import type { RuneKnowledge } from './knowledge.ts';
import { runeSummaryRange, wc } from './reading.ts';

/**
 * Rune yorum bütünlüğü denetimi (rune yorum kalitesi §15, §18): üretilen okumayı bölümler arası çelişki, kapsam ve tekrar
 * açısından karşılaştırır. Denetçinin kabul aracını (tarot/rune-acceptance.ts) tamamlar; testlerde ve taramada çalışır.
 * Motor kurala dayalı ve belirlenimci olduğundan (K72-A) denetim, bütün açılımlar × soru senaryoları × çekilişler üzerinde
 * testle yapılır; çalışma anında ek maliyet yoktur.
 */
export type RuneQualityIssue = { readonly kod: string; readonly mesaj: string };

const DESTEK_RE = /aynı yönde çalışıyor|birbirini güçlendiren|birbirinin yapıcı yanını/u;
const sentences = (t: string) => t.split(/(?<=[.!?])\s+/u);

export function checkRuneQuality(K: RuneKnowledge, r: Reading): RuneQualityIssue[] {
  const out: RuneQualityIssue[] = [];
  const add = (kod: string, mesaj: string) => out.push({ kod, mesaj });
  const n = r.kartlar.length;
  const role = (k: Reading['kartlar'][number]) => K.roller.pozisyonlar[k.pozisyon];
  const sec = (t: string) => r.bolumler.filter((b) => b.tur === t).map((b) => b.metin as string);
  const has = (t: string, ad: string) => new RegExp(`(^|[^\\p{L}])${ad}([^\\p{L}]|$)`, 'u').test(t);

  // §5 hiçbir rune etkileşim değerlendirmesinin dışında kalmaz (3+ rune)
  const etk = sec('etkilesim');
  if (n >= 3) for (const k of r.kartlar) if (!etk.some((t) => has(t, k.ad))) add('etkilesim-kapsam', `${k.ad} hiçbir etkileşimde yok`);

  // §15 zorlayan pozisyondaki rune, etkileşimde koşulsuz "birbirini destekliyor" diye sunulmaz
  for (const t of etk) {
    if (!DESTEK_RE.test(t)) continue;
    const head = t.split(':')[0]!;
    for (const k of r.kartlar) if (role(k) === 'zorluk' && has(head, k.ad)) add('destek-celiski', `${k.ad} zorlayan pozisyonda ama koşulsuz destek: ${t.slice(0, 120)}`);
  }

  // §12 Genel Özet uzunluğu (temel mesaj dahil), §14 temel mesaj her açılımda, bir–iki cümle, ana mesajı tekrar etmez
  const g = r.genelOzet;
  if (!g) add('ozet-yok', 'Genel Özet yok');
  else {
    const T = runeSummaryRange(n);
    const w = wc(g.paragraflar.join(' ')) + (g.temelMesaj ? wc(g.temelMesaj) : 0);
    // §12 aralıkları kalite hedefidir (katı sınır değil): alt sınırda %5 pay, üst sınır aşılmaz
    if (w < Math.floor(T.min * 0.95) || w > T.max) add('ozet-uzunluk', `${w} kelime (hedef ${T.min}–${T.max})`);
    if (!g.temelMesaj) add('temel-mesaj-yok', 'Açılımın Temel Mesajı yok');
    else {
      if (sentences(g.temelMesaj).length > 2) add('temel-mesaj-cumle', g.temelMesaj);
      const am = sec('ana-mesaj')[0];
      if (am && am.includes(g.temelMesaj.slice(0, 40))) add('temel-ana-kopya', g.temelMesaj);
      if (g.paragraflar.some((p) => p.includes(g.temelMesaj!.slice(0, 40)))) add('temel-ozet-kopya', g.temelMesaj);
    }
    // §9, §11 öneri öbekleri ana mesaj, Genel Özet ve temel mesajda birer kez
    const summaryText = [...sec('ana-mesaj'), ...g.paragraflar, g.temelMesaj ?? ''].join(' ');
    for (const d of Object.values(K.soru.boyutlar)) {
      const c = summaryText.split(d.oneri).length - 1;
      if (c > 1) add('oneri-tekrar', `"${d.oneri}" ${c} kez`);
    }
    // §6 geçmiş pozisyonu yokken geçmişten bugüne anlatımı
    if (!r.kartlar.some((k) => role(k) === 'gecmis')) {
      for (const t of [...g.paragraflar, ...sec('pozisyon')]) if (/geçmişten (bugüne|günümüze)|geçmişten gelen etki/iu.test(t)) add('gecmis-yok', t.slice(0, 120));
    }
  }

  // §10 farkındalık soruları birbirini tekrar etmez
  const qs = r.bolumler.filter((b) => b.tur === 'sorular').flatMap((b) => [...(b.metin as readonly string[])]);
  if (new Set(qs).size !== qs.length) add('soru-tekrar', qs.join(' | '));

  // §8 aynı cümle (7+ sözcük) iki farklı bölümde geçmez
  const seen = new Map<string, number>();
  const texts = [...r.bolumler.flatMap((b) => (b.tur === 'sorular' ? [...(b.metin as readonly string[])] : [b.metin as string])), ...(g?.paragraflar ?? []), g?.temelMesaj ?? ''];
  texts.forEach((t, k) => {
    for (const s of sentences(t)) {
      if (s.split(/\s+/u).length < 7) continue;
      const p = seen.get(s);
      if (p !== undefined && p !== k) add('kopya-cumle', s.slice(0, 120));
      seen.set(s, k);
    }
  });
  return out;
}
