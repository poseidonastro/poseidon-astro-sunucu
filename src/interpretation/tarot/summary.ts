import { parseEn, readContent } from '../content/overlay.ts';

import { z } from 'zod';

import { isEn, L, localized } from '../../i18n/locale.ts';
import { summaryWriter, wordCount, type GenelOzet } from '../astro/genel-ozet.ts';
import type { Area, Card } from '../content/tarot.ts';
import { ELEMENT_AD, ELEMENT_AD_EN, RUTBE_AD, RUTBE_AD_EN_PL, SAYI_AD, SAYI_AD_EN_PL, SUIT_ELEMENT, type Analysis } from './analysis.ts';
import { listEnT, numWordEn, polishEn, up1En } from './en-text.ts';
import { ETIKET_KONU, ETIKET_SORU } from './sections.ts';

/**
 * Genel Özet · Tarot ve Rune (tarot yeniden yapılandırma §17–18; K72-A kural tabanlı, K73-B rune dahil). İstisnasız her
 * açılımda üretilir; uzunluk ve paragraf sayısı kart sayısına göredir (summaryTarget).
 *
 * Paragraf yapısı (§17): 1) ana konu ve baskın temalar, 2) soruyla en güçlü bağı kuran kartlar ve pozisyonlar (zaman sıralı
 * açılımda zaman pozisyonları üzerinden; değilse başlangıç/bitiş kurgusu yok), 3) kombinasyonlar, tekrarlar, element/aett ve
 * destekleyici potansiyel, 4) karşıtlıklar ve dikkat noktaları, 5) yapıcı değerlendirme, 6) ana mesaj. Kısa açılımlarda
 * paragraflar birleştirilir. Kart ve bölüm cümleleri kopyalanmaz: özet yalnız anahtar sözcükleri, tema adlarını ve
 * pozisyon adlarını kullanır. Okuma içinde aynı kalıp çeşidi tekrar seçilmez; art arda iki cümle aynı sözcükle başlamaz
 * ya da bitmez (§20).
 */
const SummaryFile = z.object({ aciklama: z.string(), kaliplar: z.record(z.string().regex(/^[a-z0-9-]+$/), z.array(z.string().min(20)).min(1)) }).strict();
export type TarotSummaryTemplates = Readonly<Record<string, readonly string[]>>;

/** Tarot ve rune ortak kalıpları (content/tarot/genel-ozet.json). */
export const loadTarotSummaryTemplates = (file = new URL('../../../content/tarot/genel-ozet.json', import.meta.url), en = false): TarotSummaryTemplates => {
  const c = readContent(file, en);
  return parseEn(file, en, () => SummaryFile.parse(c.json)).kaliplar;
};

/** §17: kart sayısına göre Genel Özet hedefleri (kelime ve paragraf). */
export function summaryTarget(n: number): { min: number; max: number; pMin: number; pMax: number } {
  if (n <= 1) return { min: 90, max: 140, pMin: 2, pMax: 2 };
  if (n <= 3) return { min: 140, max: 220, pMin: 2, pMax: 3 };
  if (n <= 5) return { min: 200, max: 280, pMin: 3, pMax: 4 };
  if (n <= 7) return { min: 250, max: 350, pMin: 4, pMax: 5 };
  if (n <= 10) return { min: 300, max: 400, pMin: 4, pMax: 5 };
  return { min: 350, max: 450, pMin: 5, pMax: 6 };
}

const ALAN_SORU: Record<Area, string> = localized<Record<Area, string>>({
  genel: 'Sorunuz', ask: 'Aşk sorunuz', 'ayrilik-barisma': 'Ayrılık ve barışma sorunuz', 'evlilik-aile': 'Evlilik ve aile sorunuz',
  kariyer: 'Kariyer sorunuz', para: 'Para sorunuz', 'kisisel-gelisim': 'Kişisel gelişim sorunuz',
}, {
  genel: 'Your question', ask: 'Your question about love', 'ayrilik-barisma': 'Your question about separation and reconciliation', 'evlilik-aile': 'Your question about marriage and family',
  kariyer: 'Your career question', para: 'Your question about money', 'kisisel-gelisim': 'Your question about personal growth',
});
const ALAN_KONU: Record<Area, readonly [string, string]> = localized<Record<Area, readonly [string, string]>>({
  genel: ['bu konuda', 'Bu konuda'], ask: ['aşk hayatınızda', 'Aşk hayatınızda'], 'ayrilik-barisma': ['ayrılık ve barışma konusunda', 'Ayrılık ve barışma konusunda'],
  'evlilik-aile': ['evlilik ve aile konusunda', 'Evlilik ve aile konusunda'], kariyer: ['kariyerinizde', 'Kariyerinizde'],
  para: ['maddi konularda', 'Maddi konularda'], 'kisisel-gelisim': ['kişisel gelişiminizde', 'Kişisel gelişiminizde'],
}, {
  genel: ['in this matter', 'In this matter'], ask: ['in your love life', 'In your love life'], 'ayrilik-barisma': ['when it comes to separation and reconciliation', 'When it comes to separation and reconciliation'],
  'evlilik-aile': ['in marriage and family matters', 'In marriage and family matters'], kariyer: ['in your career', 'In your career'],
  para: ['in money matters', 'In money matters'], 'kisisel-gelisim': ['in your personal growth', 'In your personal growth'],
});
const YAZI = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on', 'on bir', 'on iki'];
/** Destekleyici potansiyel olarak anılabilecek (yapıcı) temalar: destek cümlesi yalnız bu temalı düz kartları anar. */
const SUPPORT = new Set(['baslangic', 'inisiyatif', 'irade', 'sezgi', 'netlik', 'bereket', 'yaraticilik', 'sefkat', 'duzen', 'ogrenme', 'birlik', 'secim', 'karar',
  'ilerleme', 'ic-guc', 'dis-dunya', 'denge', 'sorumluluk', 'bakis-acisi', 'uyum', 'ozgurluk', 'umut', 'canlilik', 'uyanis', 'tamamlanma', 'kendini-ifade', 'ozgunluk', 'teslimiyet', 'otorite']);
const AETT_AD: Readonly<Record<string, string>> = localized<Record<string, string>>(
  { freyr: 'Freyr aetti', hagal: 'Hagal aetti', tyr: 'Tyr aetti' },
  { freyr: 'Freyr’s aett', hagal: 'Hagal’s aett', tyr: 'Tyr’s aett' },
);
/** İngilizce liste birleştirme ("A and B", "A, B, and C"); Türkçe yol kendi " ve " birleştirmesini korur. */
const joinEn = listEnT;

export type SummaryCard = {
  readonly card: Card;
  readonly ters: boolean;
  /** Özette kullanılan konum adı (12 ev açılımında "onuncu ev (Kariyer)"). */
  readonly poz: string;
  readonly agirlik: number;
  /** Soru alanıyla ilgi (12 ev açılımında aşk → 5. ve 7. ev gibi; öteki açılımlarda pozisyonun alanı). Büyük olan önce anılır. */
  readonly ilgi: number;
  /** Çekilen yöndeki en güçlü tema (ad) ve kimliği. */
  readonly tema: string | null;
  readonly temaId: string | null;
  /** Çekilen yöndeki anahtar sözcükler. */
  readonly anahtar: readonly string[];
  /** Düz kartta gölge eğilimi (ters anahtar sözcüğü); ters gelemeyen kartta null. */
  readonly golge: string | null;
};

export type SummaryInput = {
  readonly rune: boolean;
  readonly alan: Area;
  readonly konu2: Area | null;
  readonly kartlar: readonly SummaryCard[];
  /** Ağırlıklı puana göre temalar (ad) ve hangi kartlarda göründükleri. */
  readonly ranked: ReadonlyArray<{ readonly id: string; readonly ad: string; readonly kartlar: readonly number[] }>;
  /** Zaman pozisyonlarının kart sıraları (zaman sırasıyla); ikiden azsa açılım zaman sıralı değildir. */
  readonly zaman: readonly number[];
  /** Son zaman pozisyonu olası gelişme ise true ("mevcut gidiş sürerse" yalnız o zaman). */
  readonly sonGelisme: boolean;
  readonly gerilim: { readonly a: number; readonly b: number; readonly temaA: string; readonly temaB: string } | null;
  /** Anlamlı kart çiftleri (kart sıraları). */
  readonly ciftler: ReadonlyArray<readonly [number, number]>;
  readonly analiz: Analysis;
  /** Tekrar anlamları (bolumler.json sayiAnlam, rutbeAnlam) ve element/aett alanları. */
  readonly sozluk: {
    readonly sayiAnlam: Readonly<Record<string, string>>; readonly rutbeAnlam: Readonly<Record<string, string>>;
    readonly elementAlan: Readonly<Record<string, string>>; readonly aettAlan: Readonly<Record<string, string>>;
  };
  /** Dikkat isteyen tema kimlikleri. */
  readonly zorlayici: ReadonlySet<string>;
  readonly seed: readonly string[];
  /** Soruya bağlanan açılış cümlesi (question-link.ts); varsa özetin ilk cümlesidir ve bilgi taşımayan çerçeve cümlesi yazılmaz. */
  readonly soruBaglanti?: readonly string[] | null;
  /** Eğitim / arkadaşlık sorusu (kişisel gelişim alanında): alan ifadeleri bu adla. */
  readonly etiket?: 'egitim' | 'arkadaslik' | null;
  /** Sorunun ana öğesi (Y99-A; sözlük kökünden kurulur, soru metni değil): kapanışta da anılır. */
  readonly oge?: string | null;
};

const UP: Readonly<Record<string, string>> = { i: 'İ', ı: 'I', ç: 'Ç', ğ: 'Ğ', ö: 'Ö', ş: 'Ş', ü: 'Ü' };
/** Türkçe güvenli büyük harf (i → İ; toUpperCase kullanılmaz). */
const capFirst = (s: string) => {
  if (isEn()) return up1En(s);
  const c = s.charAt(0);
  const up = UP[c] ?? (c >= 'a' && c <= 'z' ? String.fromCharCode(c.charCodeAt(0) - 32) : c);
  return up + s.slice(1);
};
/** Cümlenin ilk ve son sözcüğü (küçük harf; noktalama ve kesme işareti sözcük sınırıdır, denetim aracındaki gibi). */
const LETTER = /\p{L}/u;
const isL = (ch: string | undefined) => !!ch && LETTER.test(ch);
const firstW = (s: string) => {
  let i = 0;
  while (i < s.length && !isL(s[i])) i++;
  let j = i;
  while (j < s.length && isL(s[j])) j++;
  return isEn() ? s.slice(i, j).toLowerCase() : s.slice(i, j).toLocaleLowerCase('tr');
};
const lastW = (s: string) => {
  let j = s.length - 1;
  while (j >= 0 && !isL(s[j])) j--;
  let i = j;
  while (i >= 0 && isL(s[i])) i--;
  return isEn() ? s.slice(i + 1, j + 1).toLowerCase() : s.slice(i + 1, j + 1).toLocaleLowerCase('tr');
};

export function tarotSummary(T: TarotSummaryTemplates, o: SummaryInput): GenelOzet {
  const n = o.kartlar.length;
  const target = summaryTarget(n);
  const w = summaryWriter(['tarot-rune', ...o.seed]);
  const alan: Area = o.alan === 'genel' && o.konu2 ? o.konu2 : o.alan;
  const et = o.etiket && alan === 'kisisel-gelisim' ? o.etiket : null;
  const en = isEn();
  const nEn = o.rune ? 'rune' : 'card', NEn = o.rune ? 'Rune' : 'Card', nsEn = o.rune ? 'runes' : 'cards';
  const base: Record<string, string> = en ? {
    nesne: nEn, NesneBuyuk: NEn, nesneyle: nEn, nesnelik: nEn, nesnelerin: nsEn, nesnelerden: nsEn, nesnenin: nEn, NesneninBuyuk: NEn,
    alanSoru: et ? ETIKET_SORU[et] : ALAN_SORU[alan], alanKonu: (et ? ETIKET_KONU[et] : ALAN_KONU[alan])[0], alanKonuBas: (et ? ETIKET_KONU[et] : ALAN_KONU[alan])[1],
  } : {
    nesne: o.rune ? 'rune' : 'kart', NesneBuyuk: o.rune ? 'Rune' : 'Kart', nesneyle: o.rune ? 'runeyle' : 'kartla', nesnelik: o.rune ? 'runelik' : 'kartlık',
    nesnelerin: o.rune ? 'runelerin' : 'kartların', nesnelerden: o.rune ? 'runelerden' : 'kartlardan', nesnenin: o.rune ? 'runenin' : 'kartın',
    NesneninBuyuk: o.rune ? 'Runenin' : 'Kartın',
    alanSoru: et ? ETIKET_SORU[et] : ALAN_SORU[alan], alanKonu: (et ? ETIKET_KONU[et] : ALAN_KONU[alan])[0], alanKonuBas: (et ? ETIKET_KONU[et] : ALAN_KONU[alan])[1],
  };

  // Okuma içi varyant kaydı ve §20 komşuluk kuralı: art arda iki cümle aynı sözcükle başlamaz ya da bitmez
  const used = new Map<string, Set<number>>();
  let prev: string | null = null;
  const clashOf = (p: string | null | undefined, s: string | null | undefined) => {
    if (!p || !s) return false;
    const a = p.split(/(?<=[.!?])\s+/).at(-1)!, b = s.split(/(?<=[.!?])\s+/)[0]!;
    const l = lastW(b);
    // Sık ve nötr cümle sonları (Türkçe fiil ekleri; İngilizcede işlev sözcükleri) komşuluk kuralından muaf
    return firstW(a) === firstW(b) || (l === lastW(a) && !(en ? /^(now|here|you|it|this|too|well|time|way)$/ : /^(olabilir|edebilir|ediyor)$/).test(l ?? ''));
  };
  const clash = (s: string) => clashOf(prev, s);
  /** Her cümlenin öteki çeşitleri (son onarım geçişi için: cümle düşünce ya da eklenince yeni komşuluklar oluşur). */
  const alts = new Map<string, readonly string[]>();
  // Alan ifadesi ("kariyerinizde") özet başına en çok iki kez; sonrası nötr karşılıklarla (denetçi G-4)
  const ALAN_ALT = en
    ? (alan === 'genel' ? [['in this process', 'In this process'], ['right now', 'Right now']] : [['in this area', 'In this area'], ['in this process', 'In this process']])
    : alan === 'genel' ? [['bu süreçte', 'Bu süreçte'], ['şu dönemde', 'Şu dönemde']] : [['bu alanda', 'Bu alanda'], ['bu süreçte', 'Bu süreçte']];
  const alanRe = new RegExp((et ? ETIKET_KONU[et] : ALAN_KONU[alan])[0], 'giu');
  let alanUses = 0;
  const say = (key: string, vars: Record<string, string>): string => {
    const v = T[key];
    const dyn = alanUses >= 2 ? { alanKonu: ALAN_ALT[alanUses % 2]![0]!, alanKonuBas: ALAN_ALT[alanUses % 2]![1]! } : {};
    if (!v) throw new Error(`Genel Özet kalıbı yok: ${key}`);
    const u = used.get(key) ?? new Set<number>();
    if (u.size >= v.length) u.clear();
    const start = v.indexOf(w.pick(v));
    const order = v.map((_, i) => (start + i) % v.length);
    const fresh = order.filter((i) => !u.has(i));
    const cands = [...fresh, ...order.filter((i) => u.has(i))].map((i) => [i, capFirst(w.fill(v[i]!, { ...base, ...dyn, ...vars }))] as const);
    const [ix, text] = cands.find(([, t]) => !clash(t)) ?? cands[0]!;
    u.add(ix); used.set(key, u);
    alts.set(text, cands.map(([, t]) => t));
    alanUses += (text.match(alanRe) ?? []).length + (alanUses >= 2 && /\{alanKonu(Bas)?\}/.test(v[ix]!) ? 1 : 0);
    prev = text;
    return text;
  };

  /** §20 onarım: art arda iki cümle aynı sözcükle başlıyor ya da bitiyorsa ikinci cümlenin uygun bir çeşidi seçilir. */
  const finish = (ps: string[][]): GenelOzet => {
    const flat = ps.flatMap((p, pi) => p.map((_, si) => [pi, si] as const));
    const at = (k: number) => (k >= 0 && k < flat.length ? ps[flat[k]![0]]![flat[k]![1]]! : null);
    for (let k = 1; k < flat.length; k++) {
      const cur = at(k)!;
      if (!clashOf(at(k - 1), cur)) continue;
      const alt = (alts.get(cur) ?? []).find((t) => t !== cur && !clashOf(at(k - 1), t) && !clashOf(t, at(k + 1)));
      if (alt) { ps[flat[k]![0]]![flat[k]![1]] = alt; continue; }
      const before = at(k - 1)!;
      const altPrev = (alts.get(before) ?? []).find((t) => t !== before && !clashOf(at(k - 2), t) && !clashOf(t, cur));
      if (altPrev) ps[flat[k - 1]![0]]![flat[k - 1]![1]] = altPrev;
    }
    // Soru bağlantısı ilk cümle; özet hedef uzunluğu (§17) aşılırsa ilk paragrafın sonundaki ek tema cümlesi düşer
    if (o.soruBaglanti?.length) {
      const next = ps[0]?.[0] ?? null;
      ps[0] = [o.soruBaglanti.find((t) => !clashOf(t, next)) ?? o.soruBaglanti[0]!, ...(ps[0] ?? [])];
      // Kısaltma: bağlantı ve paragraf başları korunur; zaman sırası/eğilim cümlesi (zaman sıralı açılım) düşmez
      const count = () => ps.flat().join(' ').split(/\s+/).length;
      while (count() > target.max) {
        const cands = ps.flatMap((p, pi) => p.map((t, si) => [pi, si, t] as const))
          .filter(([pi, si, t]) => si > (pi === 0 ? 1 : 0) && ps[pi]!.length > 2 && !(en ? /tendency|\bPast\b/u : /eğilim|Geçmiş/u).test(t)
            && !clashOf(ps[pi]![si - 1], ps[pi]![si + 1]));
        const c = cands.filter(([pi]) => pi === 0).at(-1) ?? cands.at(-1);
        if (!c) break;
        ps[c[0]]!.splice(c[1], 1);
      }
    }
    // İngilizce: küçük arkana adlarına "the" ve cümle başı büyük harf (polishEn tekrar uygulanırsa sonuç değişmez)
    return { paragraflar: ps.map((p) => (en ? polishEn(p.join(' ')) : p.join(' '))) };
  };

  const K = o.kartlar;
  const ad = (i: number) => K[i]!.card.ad;
  const nit = (i: number, k = 0) => K[i]!.anahtar[k % K[i]!.anahtar.length]!;
  const themes = o.ranked.map((t) => t.ad);
  const tema1 = themes[0] ?? K[0]!.tema ?? L('denge', 'balance');
  const temaX = o.ranked.find((t) => t.ad !== tema1 && !o.zorlayici.has(t.id))?.ad ?? themes.find((t) => t !== tema1) ?? K.find((c) => c.tema && c.tema !== tema1)?.tema ?? L('iç denge', 'inner balance');
  // Karttan ya da temadan bilgi taşımayan genel cümle özet başına en çok bir tane (denetçi G-3; §6 kalıplaşmış metin yok)
  const generic0 = w.pick(n === 1 ? ['cerceve', 'kapanis', 'yok', 'yok'] : ['cerceve', 'yapici', 'kapanis', 'yok', 'yok']);
  // Soru bağlantısı varken ayrıca "semboller sonuç bildirmez" türü çerçeve cümlesi yazılmaz (aynı işlevi görür)
  const generic = o.soruBaglanti && generic0 === 'cerceve' ? 'yok' : generic0;

  if (n === 1) {
    const c = K[0]!;
    const p1 = [
      say('giris-tek', { kart: ad(0), tema1 }),
      themes[1] ? say('tema2-tek', { tema2: themes[1] }) : null,
      say(c.ters ? 'tek-nitelik-ters' : 'tek-nitelik', { nit1: nit(0, 0), nit2: nit(0, 1) }),
      c.anahtar.length > 2 ? say('tek-nitelik-2', { nit3: nit(0, 2) }) : null,
      generic === 'cerceve' ? say('cerceve', {}) : null,
    ];
    const p2 = [
      c.ters ? say('tek-ters', { kart: ad(0) }) : c.golge ? say('tek-denge', { golge: c.golge }) : say('yapici-tema', { temaX }),
      say('kapanis-tek', { kart: ad(0), tema1 }),
      generic === 'kapanis' ? say('kapanis-2', {}) : say('kapanis-tema', { tema1, kart: ad(0), nit: nit(0, 2) }),
      o.oge ? say('kapanis-oge', { oge: o.oge }) : null,
    ];
    return finish([p1, p2].map((p) => p.filter((x): x is string => !!x)));
  }

  const named = new Set<number>();
  // Ağırlık sırası: pozisyon ağırlığı, sonra kart sırası
  // Soruyla ilgi, sonra pozisyon ağırlığı, sonra kart sırası (denetçi G-1: 12 ev açılımında evler sırayla sayılmaz)
  const byWeight = K.map((_, i) => i).sort((a, b) => K[b]!.ilgi - K[a]!.ilgi || K[b]!.agirlik - K[a]!.agirlik || a - b);

  // 1 · Ana konu ve baskın temalar
  const p1: string[] = [say('giris', { tema1 })];
  const tema2S = themes[1] && themes[2] && n >= 3 ? say('tema2', { tema2: themes[1], tema3: themes[2] }) : themes[1] ? say('tema2-tek', { tema2: themes[1] }) : null;
  if (tema2S) p1.push(tema2S);
  if (generic === 'cerceve') p1.push(say('cerceve', {}));

  // 2 · Soruyla en güçlü bağı kuran kartlar (zaman sıralı açılımda zaman pozisyonları üzerinden)
  const p2: string[] = [];
  const keyCount = n <= 3 ? 2 : n <= 5 ? 3 : n <= 7 ? 4 : 5;
  if (o.zaman.length >= 2) {
    const a = o.zaman[0]!, b = o.zaman[1]!;
    p2.push(say('anahtar-zaman', { kartA: ad(a), pozA: K[a]!.poz, nitA: nit(a), kartB: ad(b), pozB: K[b]!.poz, nitB: nit(b) }));
    named.add(a); named.add(b);
    const c = o.zaman.at(-1)!;
    if (o.sonGelisme && !named.has(c)) { p2.push(say('anahtar-sonra', { kartC: ad(c), pozC: K[c]!.poz, nitC: nit(c) })); named.add(c); }
  }
  for (const i of byWeight) {
    if (named.size >= keyCount || p2.length >= keyCount - 1) break;
    if (named.has(i)) continue;
    p2.push(say(K[i]!.ters ? 'anahtar-ters' : p2.length ? 'anahtar' : 'anahtar-ilk', { kart: ad(i), poz: K[i]!.poz, nit: nit(i) }));
    named.add(i);
  }

  // 3 · Kombinasyonlar, tekrarlar, element/aett, destekleyici potansiyel
  const p3: string[] = [];
  const extra: string[] = [];
  for (const [k, t] of o.ranked.filter((x) => x.kartlar.length >= 2).slice(0, n >= 6 ? 2 : 1).entries()) {
    const s = say(o.zorlayici.has(t.id) ? 'kombinasyon-zor' : 'kombinasyon', { kartA: ad(t.kartlar[0]!), kartB: ad(t.kartlar[1]!), tema: t.ad });
    p3.push(s); if (k) extra.push(s);
  }
  const A = o.analiz;
  const st = A.sayiTekrar[0], rt = A.sarayTekrar[0];
  let tekrarS: string | null = null;
  if (st) tekrarS = say('tekrar', { tekrar: en ? `${numWordEn(st.kartlar.length)} ${SAYI_AD_EN_PL[st.sayi]}` : `${YAZI[st.kartlar.length]} ${SAYI_AD[st.sayi]} kart`, anlam: o.sozluk.sayiAnlam[String(st.sayi)]! });
  else if (rt) tekrarS = say('tekrar', { tekrar: en ? `${numWordEn(rt.kartlar.length)} ${RUTBE_AD_EN_PL[rt.rutbe]}` : `${YAZI[rt.kartlar.length]} ${RUTBE_AD[rt.rutbe]} kartı`, anlam: o.sozluk.rutbeAnlam[String(rt.rutbe)]! });
  if (tekrarS) p3.push(tekrarS);
  const dominant = (d: Readonly<Record<string, { readonly sayi: number }>> | null) => {
    if (!d) return null;
    const es = Object.entries(d).sort((x, y) => y[1].sayi - x[1].sayi);
    return es[0] && es[0][1].sayi >= 2 && es[0][1].sayi > (es[1]?.[1].sayi ?? 0) ? es[0][0] : null;
  };
  const grup = (f: (c: SummaryCard) => boolean) => (en ? joinEn(K.filter(f).slice(0, 2).map((c) => c.card.ad)) : K.filter(f).slice(0, 2).map((c) => c.card.ad).join(' ve '));
  const el = dominant(A.element), ae = dominant(A.aett);
  let elS: string | null = null;
  if (el) elS = say('element', { grupKartlar: grup((c) => SUIT_ELEMENT[c.card.takim ?? ''] === el), element: (en ? ELEMENT_AD_EN : ELEMENT_AD)[el as keyof typeof ELEMENT_AD], elementAlan: o.sozluk.elementAlan[el]! });
  if (ae) elS = say('aett', { grupKartlar: grup((c) => c.card.takim === ae), aett: AETT_AD[ae]!, aettAlan: o.sozluk.aettAlan[ae]! });
  if (elS) p3.push(elS);
  const supportive = byWeight.filter((i) => !K[i]!.ters && !!K[i]!.temaId && SUPPORT.has(K[i]!.temaId!));
  const destekIx = [...supportive.filter((i) => !named.has(i)), ...supportive.filter((i) => named.has(i))];
  for (const [k, i] of destekIx.slice(0, n >= 6 ? 2 : 1).entries()) {
    const s = say('destek', { kart: ad(i), nit: nit(i, named.has(i) ? 1 : 0) });
    p3.push(s); if (k) extra.push(s);
  }

  // 4 · Karşıtlıklar ve dikkat noktaları
  const p4: string[] = [];
  const g = o.gerilim;
  if (g) { p4.push(say('gerilim', { kartA: ad(g.a), kartB: ad(g.b), temaA: g.temaA, temaB: g.temaB })); p4.push(say('gerilim-yorum', { temaA: g.temaA, temaB: g.temaB })); }
  const yon = A.yon;
  let tersS: string | null = null;
  if (yon && yon.ters.sayi >= 2 && yon.ters.yuzde >= 40) {
    const tk = K.map((c, i) => (c.ters ? ad(i) : null)).filter((x): x is string => !!x);
    tersS = say('ters-agirlik', { tersKartlar: en ? joinEn(tk) : tk.reduce((acc, x, k, arr) => (k === 0 ? x : k === arr.length - 1 ? `${acc} ve ${x}` : `${acc}, ${x}`), '') }); p4.push(tersS);
  }
  const seenHard = new Set<string>();
  const hard = K.map((c, i) => ({ i, c })).filter(({ i, c }) => !!c.temaId && o.zorlayici.has(c.temaId) && !!c.tema && (!g || (i !== g.a && i !== g.b)))
    .filter(({ c }) => !seenHard.has(c.temaId!) && !!seenHard.add(c.temaId!));
  for (const [k, { i, c }] of hard.slice(0, n >= 6 ? 2 : 1).entries()) {
    const s = say('dikkat', { kart: ad(i), tema: c.tema! });
    p4.push(s); if (k) extra.push(s);
  }

  // 5 · Yapıcı bütünsel değerlendirme
  const yk = destekIx[0];
  const yapici1 = yk === undefined ? say('yapici-genel', { tema1 }) : say('yapici', { tema1, kart: ad(yk), nit: nit(yk, 2) });
  const yapici2 = generic === 'yapici' ? say('yapici-2', {}) : say('yapici-tema', { temaX });
  const p5: string[] = [yapici1, yapici2];

  // 6 · Ana mesaj
  const kk = destekIx[1] ?? destekIx[0] ?? byWeight[0]!;
  const kapanis2 = generic === 'kapanis' ? say('kapanis-2', {}) : say('kapanis-tema', { tema1, kart: ad(kk), nit: nit(kk) });
  const p6: string[] = [say('kapanis', { tema1, temaX }), kapanis2, ...(o.oge ? [say('kapanis-oge', { oge: o.oge })] : [])];

  // Uzunluk: hedefin üstündeyse isteğe bağlı cümleler düşer (önce ek kombinasyon/destek/dikkat, sonra ikinci yapıcı cümle…)
  const groups = [p1, p2, p3, p4, p5, p6];
  const optional = [...extra, yapici2, tekrarS, elS, tema2S, tersS, kapanis2, ...p2.slice(2).reverse()];
  for (const x of optional) {
    if (wordCount(groups.flat()) <= target.max - 8) break;
    if (!x) continue;
    for (const gr of groups) { const at = gr.indexOf(x); if (at >= 0 && gr.length > 1) gr.splice(at, 1); }
  }

  // Alt sınır: hedefin altındaysa henüz anılmayan kartlar anahtar sözcükleriyle ikinci paragrafa eklenir
  for (const i of byWeight) {
    if (wordCount(groups.flat()) >= target.min + 6) break;
    if (named.has(i)) continue;
    prev = p2.at(-1) ?? null;
    p2.push(say(K[i]!.ters ? 'anahtar-ters' : 'anahtar', { kart: ad(i), poz: K[i]!.poz, nit: nit(i) }));
    named.add(i);
  }

  // Hâlâ kısaysa (iki kartlı açılımda bütün kartlar anılmış olabilir) genel bir yapıcı cümle eklenir
  if (wordCount(groups.flat()) < target.min + 6 && yk !== undefined) { prev = p5.at(-1) ?? null; p5.push(say('yapici-genel', { tema1 })); }
  // Son çare: anılan kartların ikinci anahtar sözcüğü (yine kart bilgisi; genel dolgu cümlesi yok)
  for (const i of byWeight) {
    if (wordCount(groups.flat()) >= target.min + 6) break;
    prev = p3.at(-1) ?? p2.at(-1) ?? null;
    (p3.length ? p3 : p2).push(say('anahtar-ek', { kart: ad(i), nit: nit(i, 1) }));
  }

  // Paragraf sayısı: boş paragraflar çıkar; fazlası birleşir (yapıcı + ana mesaj, sonra 3 + 4, sonra 1 + 2)
  let ps = groups.filter((gr) => gr.length);
  const merge = (a: number) => { if (a + 1 < ps.length) ps = [...ps.slice(0, a), [...ps[a]!, ...ps[a + 1]!], ...ps.slice(a + 2)]; };
  if (ps.length > target.pMax) merge(ps.length - 2);
  if (ps.length > target.pMax) merge(2);
  if (ps.length > target.pMax) merge(0);
  while (ps.length > target.pMax) merge(ps.length - 2);
  return finish(ps);
}
