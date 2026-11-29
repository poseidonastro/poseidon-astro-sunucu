/**
 * Rune kabul denetimi (denetçi aracı; docs/talimatlar/rune-duzeltme.md, 24.11.2026).
 *
 * Motor çıktısını değil, ekranda görünen biçime normalize edilmiş okumayı denetler (RuneAcceptanceInput).
 * Tarot kabul denetimine (acceptance.ts) ek olarak rune talimatına özgü kurallar:
 * - §4 üç yön durumu (Düz / Ters / Yön Bağımsız), toplam %100; ikinci hesap yalnız yön değişimine uygun runeler
 *   üzerinden ve tabanı açıkça belirtilerek; uygun rune yoksa yüzde yok.
 * - §2 Tarot terminolojisi (kart, arkana, deste, tarot, seri) rune metinlerinde ve başlıklarında yok.
 * - §9 "aynı yöne bakıyor" gerekçesi yok; tek runede etkileşim bölümü yok.
 * - §6 soru merkezde: Genel Özet'in ilk paragrafı sorunun temasına değer.
 * - §12/§13 destek ve dikkat bölümleri birden fazla runeye dayanır.
 * - §14 ana mesaj 40–80 kelime.
 * docs/talimatlar/rune-yorum-kalitesi.md (24.11.2026) ile eklenen/değişen kurallar:
 * - §12 Genel Özet uzunluğu rune sayısına göre; §14 temel mesaj her açılımda, bir–iki cümle.
 * - §8 kalıp ifade tekrarı; §7 fiziksel merkezde olmayan runeye "merkez" ifadesi; §6 geçmiş pozisyonu yokken
 *   "geçmişten bugüne"; §16 yüzdenin başarı/olasılık gibi sunulması.
 * Hata = talimata açık aykırılık; uyarı = sınırda ya da insan gözüyle bakılması gereken durum.
 */
import type { TarotLibrary } from '../content/tarot.ts';
import type { DrawnCard } from './engine.ts';
import { percentages } from './analysis.ts';
import type { Bulgu } from './acceptance.ts';

export type Pay = { readonly sayi: number; readonly yuzde: number };
export type RuneDirection = {
  readonly toplam: number;
  /** Bütün runeler üzerinden; üçünün toplamı %100. */
  readonly duz: Pay;
  readonly ters: Pay;
  readonly bagimsiz: Pay;
  /** Yalnız yön değişimine uygun runeler üzerinden; uygun rune yoksa null. */
  readonly uygun: { readonly taban: number; readonly duz: Pay; readonly ters: Pay } | null;
};

export function computeRuneDirection(lib: TarotLibrary, drawn: readonly DrawnCard[]): RuneDirection {
  const c = drawn.map((d) => ({ d, r: lib.byId.get(d.id)! }));
  const bag = c.filter((x) => x.r.tersOlmaz).length;
  const ters = c.filter((x) => !x.r.tersOlmaz && x.d.ters).length;
  const duz = c.length - bag - ters;
  const p = percentages([duz, ters, bag]);
  const taban = duz + ters;
  const q = taban ? percentages([duz, ters]) : null;
  return {
    toplam: c.length,
    duz: { sayi: duz, yuzde: p[0]! }, ters: { sayi: ters, yuzde: p[1]! }, bagimsiz: { sayi: bag, yuzde: p[2]! },
    uygun: q ? { taban, duz: { sayi: duz, yuzde: q[0]! }, ters: { sayi: ters, yuzde: q[1]! } } : null,
  };
}

export function checkRuneDirection(lib: TarotLibrary, drawn: readonly DrawnCard[], shown: RuneDirection | null | undefined): Bulgu[] {
  const out: Bulgu[] = [];
  if (drawn.length <= 1) return out;
  if (!shown) return [{ kod: 'rune-yon-yok', seviye: 'hata', mesaj: 'Üç kategorili yön dağılımı (Düz/Ters/Yön Bağımsız) gösterilmiyor (§4).' }];
  const e = computeRuneDirection(lib, drawn);
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  for (const k of ['duz', 'ters', 'bagimsiz'] as const) {
    if (shown[k].sayi !== e[k].sayi || !near(shown[k].yuzde, e[k].yuzde)) out.push({ kod: 'rune-yon-yanlis', seviye: 'hata', mesaj: `${k}: gösterilen ${JSON.stringify(shown[k])}, doğrusu ${JSON.stringify(e[k])}` });
  }
  const sum = shown.duz.yuzde + shown.ters.yuzde + shown.bagimsiz.yuzde;
  if (Math.abs(sum - 100) > 0.05) out.push({ kod: 'rune-yon-toplam', seviye: 'hata', mesaj: `Yön yüzdelerinin toplamı ${sum}` });
  if ((e.uygun === null) !== (shown.uygun === null)) out.push({ kod: 'rune-yon-uygun', seviye: 'hata', mesaj: e.uygun ? 'Yön değişimine uygun runeler için ikinci hesap eksik.' : 'Yön değişimine uygun rune yokken yüzde verilmiş (§4).' });
  else if (e.uygun && shown.uygun) {
    if (shown.uygun.taban !== e.uygun.taban) out.push({ kod: 'rune-yon-uygun', seviye: 'hata', mesaj: `İkinci hesabın tabanı ${shown.uygun.taban}, doğrusu ${e.uygun.taban}` });
    for (const k of ['duz', 'ters'] as const) if (!near(shown.uygun[k].yuzde, e.uygun[k].yuzde)) out.push({ kod: 'rune-yon-uygun', seviye: 'hata', mesaj: `uygun.${k}: ${shown.uygun[k].yuzde}, doğrusu ${e.uygun[k].yuzde}` });
  }
  return out;
}

/** §7: rune başına yorum uzunluğu (5 rune: 90–140). */
export function runeCardTarget(n: number): { min: number; max: number } {
  if (n <= 1) return { min: 130, max: 200 };
  if (n <= 3) return { min: 100, max: 150 };
  if (n <= 6) return { min: 90, max: 140 };
  return { min: 70, max: 120 };
}

/**
 * Genel Özet hedefi — rune-yorum-kalitesi.md §12 (24.11.2026; eski rune-duzeltme §16 hedeflerinin yerine).
 * Kelime sayısına "Açılımın Temel Mesajı" dahildir (§14: Genel Özet'in sonunda yer alır). Talimatta olmayan 4, 6 ve 8
 * runelik sayılar komşu aralığa bağlandı (koordinatörle uzlaşı). Paragraf sayısı talimatta yoktur; §13 örneğinden
 * türetilmiş bir kalite hedefidir, bu yüzden yalnız uyarı üretir. Temel mesaj tek runede de zorunludur (§14).
 */
export function runeSummaryTarget(n: number): { min: number; max: number; pMin: number; pMax: number; temelMesaj: boolean } {
  if (n <= 1) return { min: 100, max: 150, pMin: 3, pMax: 3, temelMesaj: true };
  if (n === 2) return { min: 130, max: 190, pMin: 4, pMax: 5, temelMesaj: true };
  if (n === 3) return { min: 180, max: 250, pMin: 4, pMax: 5, temelMesaj: true };
  if (n <= 5) return { min: 250, max: 350, pMin: 5, pMax: 6, temelMesaj: true };
  if (n <= 7) return { min: 300, max: 420, pMin: 5, pMax: 6, temelMesaj: true };
  return { min: 350, max: 500, pMin: 5, pMax: 6, temelMesaj: true };
}

/** rune-yorum-kalitesi.md §8: aynı raporda sürekli kullanılmaması gereken kalıplar (2 kez uyarı, 3+ hata). */
export const KALIP_IFADELER: ReadonlyArray<readonly [string, RegExp]> = [
  ['genel durum açısından', /genel durum açısından/giu],
  ['bu temayı taşıyor', /bu temayı taşı/giu],
  ['bu başlığa ışık tutuyor', /bu başlığa ışık tut/giu],
  ['bu sürece bir dayanak katıyor', /bu sürece (bir )?dayanak kat/giu],
  ['bu yönde bir ipucu sunuyor', /bu yönde (bir )?ipucu sun/giu],
  ['bu konuyu düşündürüyor', /bu konuyu düşündür/giu],
  ['genel durum düşünüldüğünde', /genel durum düşünüldüğünde/giu],
];
/** §16: aett/yön yüzdesi başarı, gerçekleşme ya da olasılık gibi sunulmaz. Yüzde ile bu sözcükler aynı cümlede = hata. */
export const YUZDE_OLASILIK_RE = /(%\s?\d+|\d+\s?%)[^.!?]*(başarı|gerçekleş|ihtimal|olasılı|şans)|(başarı|gerçekleş|ihtimal|olasılı|şans)[^.!?]*(%\s?\d+|\d+\s?%)/iu;

export type RuneAcceptanceInput = {
  readonly acilim: string;
  /** Kullanıcının sorusu; soru yazılmadıysa null. */
  readonly soru: string | null;
  readonly runeler: ReadonlyArray<{ readonly id: string; readonly ters: boolean; readonly pozisyonAd: string; /** Ekranda/PDF'te runenin altındaki yön etiketi. */ readonly etiket: string;
    /** Açılım yerleşiminde fiziksel merkez hücresinde mi (denetçinin içerikten bağımsız hesabı; bilinmiyorsa yok). */ readonly fizikselMerkez?: boolean }>;
  readonly runeYorumlari: ReadonlyArray<{ readonly rune: string; readonly baslik: string; readonly metin: string }>;
  /** Rune yorumu dışındaki bütün bölümler; başlık ekrandaki başlıktır. */
  readonly bolumler: ReadonlyArray<{ readonly baslik: string; readonly metin: string }>;
  readonly sorular: readonly string[];
  /** Genel Özet paragrafları; "Açılımın temel mesajı" satırı ayrı alan. */
  readonly genelOzet: readonly string[] | null;
  readonly temelMesaj: string | null;
  readonly yon?: RuneDirection | null;
};

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const low = (s: string) => s.toLocaleLowerCase('tr-TR');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** §2: rune metninde ve başlığında kullanılmayacak Tarot terimleri. "Kariyer" gibi sözcükleri yakalamaz. */
export const TAROT_TERM_RE = /(^|[^\p{L}])(kart(lar|ı|ın|a|ta|tan|la|ları|ların|lardan|larla|lara)?|arkana|deste(si|nin)?|tarot|seri(si|sinin|nin)?|takım(ı|ın)?|element(i|leri)?)(?=[^\p{L}]|$)/iu;
export const SAME_DIRECTION_RE = /aynı yön(e|de) (bak|dön)/iu;
const BAGIMSIZ_LABEL = 'Yön Bağımsız';

/** Sorudan içerik sözcüklerinin ilk 5 harfi (Türkçe ekleri tolere etmek için kaba kök). */
const STOP = new Set(['nasıl', 'neden', 'nedir', 'hangi', 'benim', 'hayatımda', 'hayatım', 'olacak', 'olur', 'olabilir', 'mıyım', 'miyim', 'yapmalıyım', 'ediyor', 'konuda', 'konusunda', 'şimdi', 'gerçekten', 'kurabilirim', 'bulabilirim', 'yapabilirim']);
export function questionStems(q: string): string[] {
  return [...new Set(low(q).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 5 && !STOP.has(w)).map((w) => w.slice(0, 5)))];
}

export function checkRuneReading(lib: TarotLibrary, x: RuneAcceptanceInput): Bulgu[] {
  const out: Bulgu[] = [];
  const n = x.runeler.length;
  const add = (kod: string, seviye: 'hata' | 'uyari', mesaj: string) => out.push({ kod, seviye, mesaj });
  const ad = (id: string) => lib.byId.get(id)?.ad ?? id;
  const all: Array<{ yer: string; metin: string }> = [
    ...x.runeYorumlari.flatMap((r) => [{ yer: 'baslik:' + r.baslik, metin: r.baslik }, { yer: 'rune:' + r.rune, metin: r.metin }]),
    ...x.bolumler.flatMap((b) => [{ yer: 'baslik:' + b.baslik, metin: b.baslik }, { yer: b.baslik, metin: b.metin }]),
    ...x.sorular.map((s) => ({ yer: 'soru', metin: s })),
    ...(x.genelOzet ?? []).map((p, i) => ({ yer: `ozet:${i + 1}`, metin: p })),
    ...(x.temelMesaj ? [{ yer: 'temel-mesaj', metin: x.temelMesaj }] : []),
  ];

  // §2 terminoloji
  for (const t of all) { const m = TAROT_TERM_RE.exec(t.metin); if (m) add('tarot-terimi', 'hata', `${t.yer}: "${m[2]}" — ${t.metin.slice(Math.max(0, m.index - 30), m.index + 40)}`); }
  // §22 dil: "-mak yerine" olmalı ("kontrol etmeye çalışma yerine" yanlış)
  for (const t of all) { const m = /(^|[^\p{L}])(etme|çalışma|olma|yapma|kalma|verme|alma|bakma|kapılma|ihmal etme) yerine/u.exec(t.metin); if (m) add('dil-ma-yerine', 'hata', `${t.yer}: "${m[2]} yerine" → "-mak yerine"`); }
  // §9 yön gerekçesi
  for (const t of all) if (SAME_DIRECTION_RE.test(t.metin)) add('ayni-yone-bakiyor', 'hata', `${t.yer}: "aynı yöne bakıyor" gerekçesi (§9).`);

  // rune-yorum-kalitesi.md (24.11.2026) ölçülebilir kuralları
  const govde = all.filter((t) => !t.yer.startsWith('baslik:')).map((t) => t.metin).join('\n');
  // §8 kalıp ifade tekrarı (raporun tamamında)
  for (const [ad8, re] of KALIP_IFADELER) {
    const c = govde.match(re)?.length ?? 0;
    if (c >= 3) add('kalip-ifade', 'hata', `"${ad8}" raporda ${c} kez (§8: sürekli kullanılmamalı).`);
    else if (c === 2) add('kalip-ifade-sinir', 'uyari', `"${ad8}" raporda 2 kez (§8).`);
  }
  // §16 yüzdenin olasılık/başarı gibi sunulması
  for (const t of all) { const m = YUZDE_OLASILIK_RE.exec(t.metin); if (m) add('yuzde-olasilik', 'hata', `${t.yer}: yüzde olasılık/başarı gibi sunuluyor (§16): "${m[0].slice(0, 80)}"`); }
  // §6 açılımda geçmiş pozisyonu yokken geçmişten bugüne anlatımı
  if (!x.runeler.some((r) => /geçmiş/iu.test(r.pozisyonAd))) {
    for (const t of all) { const m = /geçmişten (bugüne|günümüze|bu yana)/iu.exec(t.metin); if (m) add('gecmis-pozisyon-yok', 'hata', `${t.yer}: açılımda geçmiş pozisyonu yokken "${m[0]}" (§6).`); }
  }
  // §7 fiziksel merkezde olmayan runeye "merkezinde/merkezde" (tematik merkez ifadesi serbest).
  // Yalnız ifadenin öznesi sayılır: cümlede ifadeden ÖNCE geçen en yakın rune. "Merkezdeki konu" gibi pozisyon adları
  // eşleşmez (sözcük sonu zorunlu); merkez pozisyonundaki rune muaftır.
  const MERKEZ_RE = /(açılımın merkezi|merkezinde|merkezde)(?![\p{L}])/iu;
  for (const t of all) {
    for (const s of t.metin.split(/(?<=[.!?])\s+/)) {
      const m = MERKEZ_RE.exec(s);
      if (!m || /tematik merkez/iu.test(s)) continue;
      const once = s.slice(0, m.index);
      let ozne: { r: (typeof x.runeler)[number]; i: number } | null = null;
      for (const r of x.runeler) {
        const re = new RegExp(`(?<![\\p{L}])${esc(ad(r.id))}(?![\\p{L}])`, 'gu');
        for (const mm of once.matchAll(re)) if (!ozne || mm.index! > ozne.i) ozne = { r, i: mm.index! };
      }
      if (ozne && !ozne.r.fizikselMerkez && !/merkez/iu.test(ozne.r.pozisyonAd)) add('merkez-ifadesi', 'uyari', `${t.yer}: ${ad(ozne.r.id)} "${ozne.r.pozisyonAd}" pozisyonunda ama merkez ifadesi kullanılmış (§7): "${s.slice(0, 90)}"`);
    }
  }

  // §4 yön etiketleri ve metinde yön bağımsız runeye yön yüklenmesi
  for (const r of x.runeler) {
    const card = lib.byId.get(r.id);
    if (!card) { add('bilinmeyen-rune', 'hata', r.id); continue; }
    const want = card.tersOlmaz ? BAGIMSIZ_LABEL : r.ters ? 'Ters' : 'Düz';
    if (card.tersOlmaz && r.ters) add('rune-ters-olmaz', 'hata', `${card.ad} yön bağımsız ama ters çekilmiş.`);
    if (r.etiket !== want) add('yon-etiketi', 'hata', `${card.ad}: etiket "${r.etiket}", olması gereken "${want}".`);
    if (card.tersOlmaz) {
      // Ad sözcük sınırıyla aranır ("Thurisaz" içindeki "isa" Isa sayılmaz).
      const n4 = `(?<![\\p{L}])${esc(card.ad)}(?![\\p{L}])`;
      const re = new RegExp(`(${n4}\\s*\\((düz|ters)\\)|(düz|ters) (gelen )?${n4}|${n4}[^.]{0,20} (düz|ters) (gel|dur|konum))`, 'iu');
      for (const t of all) { const m = re.exec(t.metin); if (m) add('bagimsiz-yon-yukleme', 'hata', `${t.yer}: yön bağımsız ${card.ad} için yön ifadesi: "${m[0]}"`); }
    }
  }

  // §7 rune yorum uzunluğu ve kalıp başlangıç
  const ct = runeCardTarget(n);
  for (const r of x.runeYorumlari) {
    const w = words(r.metin).length;
    if (w < ct.min - 15) add('rune-yorum-kisa', 'hata', `${ad(r.rune)}: ${w} kelime (hedef ${ct.min}–${ct.max}).`);
    else if (w < ct.min || w > ct.max + 15) add('rune-yorum-uzunluk', 'uyari', `${ad(r.rune)}: ${w} kelime (hedef ${ct.min}–${ct.max}).`);
  }
  if (x.runeYorumlari.length >= 3) {
    const second = x.runeYorumlari.map((r) => low(r.metin.split(/(?<=[.!?])\s+/)[1] ?? '').split(/\s+/).slice(0, 2).join(' '));
    const cnt = new Map<string, number>(); for (const s of second) if (s) cnt.set(s, (cnt.get(s) ?? 0) + 1);
    for (const [s, c] of cnt) if (c >= Math.max(3, Math.ceil(x.runeYorumlari.length * 0.6))) add('kalip-baslangic', 'hata', `${c}/${x.runeYorumlari.length} rune yorumunun ikinci cümlesi "${s}" ile başlıyor (§22).`);
  }

  // §6 soru merkezde
  const stems = x.soru ? questionStems(x.soru) : [];
  if (stems.length && x.genelOzet?.length) {
    const p1 = low(x.genelOzet[0]!);
    if (!stems.some((s) => p1.includes(s))) add('ozet-soruya-yanit', 'uyari', `Genel Özet'in ilk paragrafı sorunun temasına (${stems.join(', ')}) değmiyor (§6/§16).`);
  }
  if (stems.length) {
    const hit = x.runeYorumlari.filter((r) => stems.some((s) => low(r.metin).includes(s))).length;
    if (x.runeYorumlari.length && hit / x.runeYorumlari.length < 0.5) add('rune-yorum-soru', 'uyari', `Rune yorumlarının ${hit}/${x.runeYorumlari.length} tanesi sorunun temasına değiyor (§7).`);
  }

  // Bölümler
  const sec = (re: RegExp) => x.bolumler.filter((b) => re.test(b.baslik));
  const mentions = (txt: string) => x.runeler.filter((r) => new RegExp(`(^|[^\\p{L}])${esc(ad(r.id))}`, 'u').test(txt)).length;
  const etk = sec(/Runeler Arasındaki Etkileşim/u);
  if (n === 1 && etk.length) add('tek-rune-etkilesim', 'hata', 'Tek runede "Runeler Arasındaki Etkileşim" bölümü olmamalı (§9).');
  if (n >= 3 && etk.length < 2) add('etkilesim-az', 'uyari', `${n} runede ${etk.length} etkileşim gösteriliyor (§9).`);
  if (n >= 3) {
    const d = sec(/Dikkat Edilmesi/u); const dm = mentions(d.map((b) => b.metin).join(' '));
    if (dm < 2) add('dikkat-tek-rune', 'hata', `"Dikkat Edilmesi Gereken Konular" ${dm} runeye dayanıyor (§13).`);
    const s = sec(/Destekleyici Potansiyel/u); const sm = mentions(s.map((b) => b.metin).join(' '));
    if (sm < 2) add('destek-tek-rune', 'hata', `"Destekleyici Potansiyeller" ${sm} runeye dayanıyor (§12).`);
    const pz = sec(/Pozisyon Etkileşim/u);
    if (n >= 4 && pz.length < 3) add('pozisyon-etkilesim-az', 'uyari', `${n} runede ${pz.length} pozisyon ilişkisi (§8).`);
    const bk = sec(/Baskın Runeler/u).map((b) => b.metin).join(' ');
    if (bk && !/(merkez|öneri|sonuç|konum|pozisyon|soru)/iu.test(bk)) add('baskin-gerekce', 'uyari', 'Baskın rune gerekçesi pozisyon/soru bağı içermiyor (§10).');
  }
  const am = sec(/Ana Mesaj/u);
  if (n >= 2) {
    if (!am.length) add('ana-mesaj-yok', 'hata', 'Açılımın Ana Mesajı yok (§14).');
    for (const b of am) { const w = words(b.metin).length; if (w < 30) add('ana-mesaj-kisa', 'hata', `Ana mesaj ${w} kelime (hedef 40–80).`); else if (w < 40 || w > 80) add('ana-mesaj-uzunluk', 'uyari', `Ana mesaj ${w} kelime (hedef 40–80).`); }
  }

  // §16 Genel Özet
  const st = runeSummaryTarget(n);
  if (!x.genelOzet?.length) add('ozet-yok', 'hata', 'Genel Özet yok.');
  else {
    const p = x.genelOzet.length; const w = words(x.genelOzet.join(' ')).length + (x.temelMesaj ? words(x.temelMesaj).length : 0);
    if (p < st.pMin || p > st.pMax) add('ozet-paragraf', 'uyari', `Genel Özet ${p} paragraf (kalite hedefi ${st.pMin}–${st.pMax}; talimatta sayı yok).`);
    if (w < st.min - 20 || w > st.max + 40) add('ozet-kelime', 'hata', `Genel Özet + temel mesaj ${w} kelime (hedef ${st.min}–${st.max}, §12).`);
    else if (w < st.min || w > st.max) add('ozet-kelime-sinir', 'uyari', `Genel Özet + temel mesaj ${w} kelime (hedef ${st.min}–${st.max}, §12).`);
    if (st.temelMesaj && !x.temelMesaj) add('temel-mesaj-yok', 'hata', '"Açılımın Temel Mesajı" yok (rune-yorum-kalitesi §14).');
    if (x.temelMesaj) {
      const cumle = x.temelMesaj.replace(/^açılımın temel mesajı:\s*/iu, '').split(/(?<=[.!?])\s+/).filter((s) => /[\p{L}]/u.test(s)).length;
      if (cumle > 2) add('temel-mesaj-cumle', 'hata', `Temel mesaj ${cumle} cümle (§14: bir veya iki cümle).`);
    }
    if (am.length && x.genelOzet.some((pp) => am.some((b) => b.metin.length > 40 && pp.includes(b.metin.slice(0, 60))))) add('ana-mesaj-ozet-kopya', 'hata', 'Ana mesaj Genel Özet içinde tekrar ediliyor (§14).');
  }
  return out;
}

/** §23 regresyon açılımı: Kariyer Rune Haçı, "Hayatımda dengeyi nasıl kurabilirim?". */
export const REFERENCE_RUNE: readonly DrawnCard[] = [
  { id: 'dagaz', ters: false }, { id: 'isa', ters: false }, { id: 'fehu', ters: false }, { id: 'perthro', ters: true }, { id: 'hagalaz', ters: false },
];
export const REFERENCE_RUNE_QUESTION = 'Hayatımda dengeyi nasıl kurabilirim?';
