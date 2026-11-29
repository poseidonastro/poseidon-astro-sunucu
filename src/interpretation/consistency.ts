import { BANNED } from './content/tarot.ts';

/**
 * Modüller arası yorum tutarlılığı (kullanıcı talimatı, 22.11.2026: "aynı veri → tutarlı hesaplama → açıklanabilir yorum").
 *
 * 1. Tek kaynak: bir açının niteliği (kavuşum / uyumlu / zorlayıcı) yalnızca burada tanımlanır; Doğum Haritası, Transit Analizi,
 *    Günlük Astroloji ve dönemsel yorumlar bunu kullanır. Böylece aynı açı bir modülde olumlu, diğerinde olumsuz okunamaz.
 * 2. İddia karşılaştırması: her yorum maddesi bir "iddia" olarak (modül, kapsam: genel/kişisel, tarih aralığı, olay, nitelik)
 *    tanımlanabilir; aynı olay ve çakışan tarih için farklı nitelik → aynı kapsamda çelişki, farklı kapsamda (genel ↔ kişisel)
 *    "açıklama gerekli" sayılır (farklı analiz düzeyi; yapay olarak aynılaştırılmaz). Farklı haritalar hiç karşılaştırılmaz.
 * 3. Dil: kesinlik, garanti ve kesin gelecek bildirimi her modülde aynı kuralla denetlenir.
 * 4. Tekrar: farklı modüllerin aynı cümleyi kullanması tespit edilir.
 * Tarot, rune ve numeroloji sembolik yöntemlerdir; astrolojik iddialarla karşılaştırılmaz, yalnızca dil kuralına tabidir.
 */

export type Valence = 'kavusum' | 'uyumlu' | 'zorlayici';

/** Açı niteliği (tek kaynak). Küçük açılar: yarım altmışlık ve beşte bir uyumlu; yarım kare, bir buçuk kare ve quincunx zorlayıcı sayılır. */
export function aspectValence(type: string): Valence {
  if (type === 'conjunction') return 'kavusum';
  if (type === 'trine' || type === 'sextile' || type === 'semisextile' || type === 'quintile') return 'uyumlu';
  return 'zorlayici';
}

export type Scope = 'genel' | 'kisisel';
export type Claim = {
  readonly modul: string;
  readonly kapsam: Scope;
  /** Kişisel iddialarda haritanın kimliği (farklı haritalar karşılaştırılmaz). */
  readonly harita?: string;
  /** ISO tarih aralığı [başlangıç, bitiş]. */
  readonly aralik: readonly [string, string];
  /** Olay: transit eden ya da gökyüzündeki gezegen, (varsa) natal nokta, açı türü. */
  readonly olay: { readonly a: string; readonly b?: string; readonly aci: string };
  readonly nitelik: Valence;
  readonly metin: string;
};
export type Finding = { readonly tur: 'celiski' | 'aciklama-gerekli'; readonly a: Claim; readonly b: Claim };

const overlap = (x: readonly [string, string], y: readonly [string, string]) => x[0] <= y[1] && y[0] <= x[1];
const eventKey = (c: Claim) => `${c.olay.a}|${c.olay.b ?? ''}|${c.olay.aci}`;

/** Aynı olay ve çakışan tarih için iddiaları karşılaştırır. */
export function crossCheck(claims: readonly Claim[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      const a = claims[i]!;
      const b = claims[j]!;
      if (eventKey(a) !== eventKey(b) || !overlap(a.aralik, b.aralik)) continue;
      if (a.kapsam === 'kisisel' && b.kapsam === 'kisisel' && a.harita !== b.harita) continue;
      if (a.nitelik === b.nitelik) continue;
      out.push({ tur: a.kapsam === b.kapsam ? 'celiski' : 'aciklama-gerekli', a, b });
    }
  }
  return out;
}

/** Kesinlik, garanti ve kesin gelecek dili (olumsuz kullanım, ör. "kesin tahmin değildir", hariç). */
export function certaintyIssues(text: string): string[] {
  return BANNED.filter((b, i) => b.re.test(text) && !(i === 0 && /değil|değildir|bildirmez|içermez|söyleyemez|bilemez/.test(text))).map((b) => b.why);
}

/** Farklı modüllerde birebir aynı cümleler (tekrar). */
export function duplicateSentences(byModule: Readonly<Record<string, readonly string[]>>, minLength = 40): Array<{ cumle: string; moduller: string[] }> {
  const seen = new Map<string, Set<string>>();
  for (const [mod, texts] of Object.entries(byModule)) {
    for (const t of texts) for (const s of t.split(/(?<=[.!?])\s+/)) {
      const k = s.trim();
      if (k.length < minLength) continue;
      seen.set(k, (seen.get(k) ?? new Set()).add(mod));
    }
  }
  return [...seen.entries()].filter(([, m]) => m.size > 1).map(([cumle, m]) => ({ cumle, moduller: [...m] }));
}
