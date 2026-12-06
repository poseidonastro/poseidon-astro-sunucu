import type { Reading } from '../tarot/engine.ts';
import type { RuneKnowledge } from './knowledge.ts';
import { GELISIM_POZ, runeSummaryRange, wc } from './reading.ts';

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
  out.push(...checkRuneMeaning(K, r));
  return out;
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/**
 * Gölge temanın yapıcı kalıba girdiği yerler (rune denetimi 06.12.2026, bulgu A). {T} ters runenin gölge teması. Her kalıp,
 * temayı yol, destek, imkân, kaynak, denge ya da öneri olarak sunan bir yer tutucunun üretebileceği biçimdir.
 */
const GOLGE_YAPICI: readonly string[] = [
  'yolun {T} üzerinden', '{T} yönünü desteklemenin', '{T} yönünde bir yol', '{T} temasını bir imkân', 'getirdiği {T}\\.',
  '{T} temasıyla bu tabloyu zenginleştiriyor', 'denge unsuru olarak öne çıkıyor; {T},', '{T} temasını önce küçük seçimlerde denemek',
  '{T} temasının hangi durumlarda size iyi geldiğini', '{T} yoluyla desteklenebileceğini', '{T} ile bir dayanak sunuyor',
  '{T} temasıyla [^.]*dengeleyebilecek bir kaynak', '{T} ile bu etkiyi yumuşatabilecek', '{T} yönünde bir çıkış yolu', '{T} anlayışını uygulamaya',
  'önerilen {T} anlayışını', '{T} önerisini', 've {T} anlayışıyla', '{T} anlayışıyla ele alınabileceğini', '{T} olasılığını besleyen',
  '{T} temasını destekleyebilir', '{T} temasıyla aynı yönde', '{T} temalarını birbirine bağlamak', 'ile {T} temalarını birbirine bağlamak',
  '{T} temasını somutlaştırabilir', '{T} temasını gündelik kararlarınıza', '{T} bu runenin aşırıya kaçan yanını',
  '{T} \\([^)]*\\) aynı yönde', '{T} anlayışını [^.]* temasına uygulamak',
];
const DUZ_IKILI_RE = /aynı yönde çalışıyor|birbirinin yapıcı yanını|birbirini güçlendiren|birbirini tamamlıyor|birlikte daha bütünlüklü|dönüşüm teması oluşturuyor|yapıcı bir yeniden yapılanmaya/u;

/**
 * Anlam yönü ve konu uyumu denetimi (rune denetimi 06.12.2026, bulgular A–C): ters runenin gölge teması yapıcı kalıpta, düz
 * ikili başlığı ve metni ters runeli ikilide, alan dışı öneri, yanlış konumda "olası gelişim", dil hataları ve aynı runenin
 * birden çok tema başlığında anılması. Hepsi metin üzerinden ölçülür; motorun iç durumuna bakmaz.
 */
export function checkRuneMeaning(K: RuneKnowledge, r: Reading): RuneQualityIssue[] {
  const out: RuneQualityIssue[] = [];
  const add = (kod: string, mesaj: string) => out.push({ kod, mesaj });
  const texts = [...r.bolumler.filter((b) => b.tur !== 'kapanis').flatMap((b) => (b.tur === 'sorular' ? [...(b.metin as readonly string[])] : [b.metin as string])),
    ...(r.genelOzet?.paragraflar ?? []), r.genelOzet?.temelMesaj ?? ''];
  const all = texts.join('\n');
  const ters = r.kartlar.filter((k) => k.ters && K.sozluk.get(k.id)?.ters);
  const nm = (k: Reading['kartlar'][number]) => `${k.ters && K.sozluk.get(k.id)?.ters ? 'ters ' : ''}${k.ad}`;
  // A1: gölge tema yapıcı kalıpta
  for (const k of ters) {
    const T = esc(K.sozluk.get(k.id)!.ters!.tema);
    for (const src of GOLGE_YAPICI) {
      const m = new RegExp(src.replaceAll('{T}', T), 'iu').exec(all);
      if (m) add('golge-yapici', `${k.ad} (ters): "${m[0].slice(0, 100)}"`);
    }
  }
  // A2: ters runeli ikiliye düz ikili başlığı ya da metni; ters rune denge unsuru ya da dengeleyen
  const upIfade = new Set(K.etkilesim.kurallar.filter((x) => x.tur === 'destek' || x.tur === 'tamamlayici' || x.tur === 'donusum').map((x) => x.ifade.toLocaleLowerCase('tr')));
  for (const t of r.bolumler.filter((b) => b.tur === 'etkilesim').map((b) => b.metin as string)) {
    const [head, ...rest] = t.split(': ');
    if (!/(^|\s)[Tt]ers /u.test(head!)) continue;
    const title = rest.join(': ').split('.')[0]!.toLocaleLowerCase('tr');
    if (upIfade.has(title)) add('ters-duz-baslik', t.slice(0, 120));
    if (DUZ_IKILI_RE.test(rest.join(': '))) add('ters-duz-metin', t.slice(0, 160));
  }
  for (const s of all.split(/(?<=[.!?])\s+|\n/u)) {
    if (DUZ_IKILI_RE.test(s) && ters.some((k) => new RegExp(`(^|[^\\p{L}])[Tt]ers ${k.ad}(?![\\p{L}])`, 'u').test(s))) add('ters-duz-metin', s.slice(0, 160));
    if (/^(Öte yandan |Bunun yanında |Aynı zamanda )?[Tt]ers \p{L}+ bu noktada bir denge unsuru/u.test(s)) add('ters-denge', s.slice(0, 120));
    for (const k of ters) if (new RegExp(`ters ${k.ad} ile gelen [^,]+, [^.]* temasına bir denge ağırlığı`, 'iu').test(s)) add('ters-denge', s.slice(0, 120));
  }
  // B1: alan dışı öneri (alanın dışladığı boyutların öneri öbekleri)
  for (const b of K.soru.alanlar[r.alan]?.disla ?? []) {
    const d = K.soru.boyutlar[b];
    if (d && all.includes(d.oneri)) add('konu-disi-oneri', `${r.alan}: "${d.oneri}"`);
  }
  // B2: "olası gelişim yönü" yalnız geleceğe dönük sonuç pozisyonunda
  for (const k of r.kartlar) if (new RegExp(`${nm(k)} ise sürecin olası gelişim`, 'iu').test(all) && !GELISIM_POZ.has(k.pozisyon)) add('gelisim-konum', `${k.pozisyonAd}: ${nm(k)}`);
  // C: dil ve içerik
  for (const [kod, re] of [['ise-da', /(^|\s)ise da(\s|$)/u], ['gundelik-tekrar', /[Gg]ündelik hayatta [^.]*gündelik hayatınıza/u], ['acilim-tekrar', /Açılımı açılımı/iu],
    ['hagalaz-kaynaksiz', /fırtına|arınma/iu]] as const) { const m = re.exec(all); if (m) add(kod, m[0].slice(0, 100)); }
  // C: bir rune tema başlıklarından yalnız birinde anılır
  const seen = new Map<string, number>();
  for (const t of r.bolumler.filter((b) => b.tur === 'temalar').map((b) => (b.metin as string).split(/(?<=[.!?])\s/u)[0]!)) {
    for (const k of r.kartlar) if (new RegExp(`(^|[^\\p{L}])${nm(k)} \\(`, 'u').test(t)) seen.set(k.id, (seen.get(k.id) ?? 0) + 1);
  }
  for (const [id, c] of seen) if (c > 1) add('tema-cift-sayim', `${id}: ${c} tema başlığında`);
  return out;
}
