import type { NatalChart } from '../../astrology/natal.ts';
import { ELEMENT, rulerOf, type RulerSystem } from '../../astrology/dignities.ts';
import { BALANCE_METHOD, ELEMENT_KEYS, elementBalance, MODALITY_KEYS, NATURAL_HOUSES, type ElementBalance, type ElementKey, type ModalityKey } from '../../astrology/element-balance.ts';
import { moonDayRange } from '../../astrology/moon-range.ts';
import { SIGN_TR } from '../../astrology/sign-weekly.ts';
import type { Sign } from '../../astrology/zodiac.ts';
import { EN_SIGN, fillEn, houseEn, listEn, ordinal, withThe } from '../../i18n/en.ts';
import { isEn, L as dil, localized } from '../../i18n/locale.ts';
import type { ElementNitelikLibrary } from '../content/astro.ts';
import { dignityOf, type Planet } from './emphasis.ts';

/**
 * Element ve Nitelikler — Kişisel Astrolojik Analiz (talimat 02.12.2026 §8, 12 bölüm). Kurala dayalı, deterministik:
 * yapay zekâ ya da dış servis yok. Bütün sayılar elementBalance (merkezi hesap) çıktısından; metinler element-nitelik.json'dan.
 * Haritada olmayan konum ya da açı üretilmez: her cümle gerçek yerleşime, puana ya da açıya dayanır.
 */

export const ELEMENT_READING_VERSION = 'element-yorum-v1';

export type StoneCard = {
  readonly id: string;
  readonly ad: string;
  readonly uluslararasi: string;
  readonly element: ElementKey;
  readonly anlam: string;
  readonly kullanim: string;
  readonly gerekce: string;
};
export type ElementSection = {
  readonly no: number;
  readonly id: string;
  readonly baslik: string;
  readonly paragraflar: readonly string[];
  readonly maddeler?: readonly string[];
  readonly taslar?: readonly StoneCard[];
  readonly not?: string;
};
export type ElementReading = {
  readonly surum: string;
  readonly denge: ElementBalance;
  readonly bolumler: readonly ElementSection[];
  readonly taslar: readonly StoneCard[];
  readonly tasNotu: string;
};

/** Talimat §10 kelime hedefleri [en az, en çok]; yorum motoru bu aralığa uyar (kısa bölüme haritaya dayalı ek paragraf, uzun bölümden isteğe bağlı paragraf). */
export const WORD_TARGET: Readonly<Record<string, readonly [number, number]>> = {
  'element-dengesi': [150, 200], 'baskin-element': [150, 250], 'eksik-elementler': [150, 250], 'nitelik-dengesi': [150, 200], polarite: [100, 150], etkilesim: [200, 300],
  potansiyeller: [150, 200], golge: [150, 200], 'fazla-dengeleme': [150, 250], 'eksik-destekleme': [150, 250], 'dogal-taslar': [150, 250], sentez: [300, 400],
};
const countWords = (xs: readonly string[]) => xs.join(' ').split(/\s+/).filter(Boolean).length;

const WEIGHTED = ['sun', 'moon', 'ascendant', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'midheaven'] as const;
const CLASSICAL: readonly Planet[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
/** Fazla temsil edilen elementi tamamlayan elementler (talimat §8/09). */
const COMPLEMENT: Readonly<Record<ElementKey, readonly ElementKey[]>> = { ates: ['toprak', 'su'], toprak: ['hava', 'ates'], hava: ['toprak'], su: ['toprak', 'hava'] };
/** Aynı polaritedeki sembolik ortak: Ateş–Hava, Toprak–Su. */
const PARTNER: Readonly<Record<ElementKey, ElementKey>> = { ates: 'hava', hava: 'ates', toprak: 'su', su: 'toprak' };
const POLARITY_OF: Readonly<Record<ElementKey, 'aktif' | 'alici'>> = { ates: 'aktif', hava: 'aktif', toprak: 'alici', su: 'alici' };

/** Cümle parçası doldurma (büyük harf yok): Türkçede `fill` ile aynı; İngilizcede başka bir cümlenin içine giren parçalar için. */
const frag = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
const fill = (t: string, v: Record<string, string | number>) => (isEn() ? fillEn(t, (k) => (k in v ? String(v[k]) : `{${k}}`)) : frag(t, v));
const pc = (x: number) => (isEn() ? x.toFixed(1) : x.toFixed(1).replace('.', ','));
/** Yüzde gösterimi: "%12,5" / "12.5%". */
const pct = (x: number) => (isEn() ? `${pc(x)}%` : `%${pc(x)}`);
/** Puan: Türkçede sayı (kalıp "puan" sözcüğünü taşır), İngilizcede "1 point" / "3 points" (kalıpta sözcük yok). */
const pts = (n: number): string | number => (isEn() ? `${n} point${n === 1 ? '' : 's'}` : n);
const join = (xs: readonly string[]) => (isEn() ? listEn(xs) : xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}`);
const cap = (s: string) => (s ? (isEn() ? s[0]!.toUpperCase() : s[0]!.toLocaleUpperCase('tr-TR')) + s.slice(1) : s);
const lower = (s: string) => (isEn() ? s.toLowerCase() : s.toLocaleLowerCase('tr-TR'));
const SIGN = localized<Record<Sign, string>>(SIGN_TR, EN_SIGN);

export function interpretElements(L: ElementNitelikLibrary, chart: NatalChart, opts: { readonly rulerSystem?: RulerSystem } = {}): ElementReading {
  const B = elementBalance(chart);
  const K = L.kalip;
  const E = L.element;
  const N = L.nitelik;
  const sys = opts.rulerSystem ?? 'modern';
  const elAd = (k: ElementKey) => E[k].ad;
  const moAd = (k: ModalityKey) => N[k].ad;
  const g = (key: string) => L.gosterge[key] ?? { ad: key, rol: '' };
  const kisa = (key: string) => g(key).ad.replace(/ \(MC\)$/, '');
  /** Gösterge adı cümle içinde: İngilizcede "the Sun", "the Ascendant", "Mars". */
  const nm = (key: string) => (isEn() ? withThe(g(key).ad) : g(key).ad);
  /** "Güneş Aslan burcunda" / "the Sun in Leo". */
  const inSign = (key: string, s: Sign) => (isEn() ? `${nm(key)} in ${SIGN[s]}` : `${g(key).ad} ${SIGN_TR[s]} burcunda`);
  const signOf = (key: string): Sign | null =>
    key === 'ascendant' ? chart.angles?.ascendant.sign ?? null : key === 'midheaven' ? chart.angles?.midheaven.sign ?? null : chart.bodies.find((b) => b.key === key)?.sign ?? null;
  const houseOf = (key: string): number | null => (chart.timeKnown && chart.houses ? chart.bodies.find((b) => b.key === key)?.house ?? null : null);
  const evEk = (key: string) => { const h = houseOf(key); return h ? (isEn() ? `, ${houseEn(h)}` : `, ${h}. ev`) : ''; };
  const moonUnsure = !!moonDayRange(chart)?.burcDegisiyor;
  const included = WEIGHTED.filter((k) => signOf(k) !== null && !(k === 'moon' && moonUnsure));

  const elOrder = [...ELEMENT_KEYS].sort((a, b) => B.elementler[b].puan - B.elementler[a].puan || ELEMENT_KEYS.indexOf(a) - ELEMENT_KEYS.indexOf(b));
  const moOrder = [...MODALITY_KEYS].sort((a, b) => B.nitelikler[b].puan - B.nitelikler[a].puan || MODALITY_KEYS.indexOf(a) - MODALITY_KEYS.indexOf(b));
  const elLine = (k: ElementKey) => (isEn()
    ? (B.elementler[k].puan === 0 ? `${elAd(k)} with no points` : `${elAd(k)} with ${pts(B.elementler[k].puan)} (${pct(B.elementler[k].yuzde)})`)
    : B.elementler[k].puan === 0 ? `${elAd(k)} puan almıyor` : `${elAd(k)} ${B.elementler[k].puan} puan (%${pc(B.elementler[k].yuzde)})`);
  const top = B.ozet.baskinElementler;
  const lows = B.ozet.dusukElementler.length ? B.ozet.dusukElementler : B.ozet.enDusukElementler.filter((k) => !top.includes(k));
  const indicatorList = (k: ElementKey) => B.elementler[k].gostergeler.map((x) => (isEn() ? `${inSign(x.key, x.sign)} (${pts(x.puan)})` : `${g(x.key).ad} ${SIGN_TR[x.sign]} burcunda (${x.puan} puan)`));
  // Cümle parçası (frag): İngilizcede başka bir cümlenin ortasına girer, büyük harfle başlamamalı.
  const durumOf = (k: ElementKey) => (B.elementler[k].puan === 0 ? K.destekDurumYok! : B.elementler[k].seviye === 'dusuk' ? frag(K.destekDurumDusuk!, { yuzde: pc(B.elementler[k].yuzde) }) : frag(K.destekDurumEnDusuk!, { yuzde: pc(B.elementler[k].yuzde) }));
  const telafiList = (k: ElementKey) => [
    ...B.telafi[k].disGostergeler.map((x) => inSign(x.key, x.sign)),
    ...B.telafi[k].evYerlesimleri.filter((x) => !B.telafi[k].disGostergeler.some((d) => d.key === x.key)).map((x) => (isEn() ? `${nm(x.key)} in your ${houseEn(x.house)} (one of the natural houses of ${elAd(k)})` : `${g(x.key).ad} ${x.house}. evde (${elAd(k)} elementinin doğal evi)`)),
  ];
  const dignities = CLASSICAL.flatMap((p) => {
    if (p === 'moon' && moonUnsure) return [];
    const s = signOf(p);
    const d = s ? dignityOf(p, s) : null;
    return s && d ? [{ p, s, d }] : [];
  });

  const sections: ElementSection[] = [];
  /**
   * Bölüm ekler ve §10 aralığına oturtur: önce uzunsa `opt` (çıkarılabilir) paragraflar sırayla çıkarılır; kısaysa `ext`
   * (haritaya dayalı ek) paragraflar sırayla eklenir. `before`: ekler sondan kaç paragraf önce girer (kapanış/taş satırları sonda kalır).
   */
  const add = (id: string, baslik: string, paragraflar: string[], extra: Partial<ElementSection> = {}, fit: { opt?: readonly string[]; ext?: readonly string[]; before?: number } = {}) => {
    const ps = paragraflar.filter(Boolean);
    const [lo, hi] = WORD_TARGET[id]!;
    const count = () => countWords([...ps, ...(extra.maddeler ?? [])]);
    const opt = (fit.opt ?? []).filter(Boolean);
    while (count() > hi && opt.length) {
      const i = ps.lastIndexOf(opt.shift()!);
      if (i >= 0) ps.splice(i, 1);
    }
    // Tekrar yok (§10): önceki bölümlerde geçen paragraf ek olarak yeniden kullanılmaz.
    const ext = (fit.ext ?? []).filter((x) => x && !ps.includes(x) && !sections.some((sec) => sec.paragraflar.includes(x)));
    while (count() < lo && ext.length) ps.splice(ps.length - (fit.before ?? 0), 0, ext.shift()!);
    sections.push({ no: sections.length + 1, id, baslik, paragraflar: ps, ...extra });
  };

  // 01 Element Dengesi ve Temel Mizaç
  {
    const ps = [fill(K.dagilim!, { toplam: B.toplamPuan, siralama: elOrder.map(elLine).join('; ') })];
    if (top.length >= 3) ps.push(`${fill(K.mizacGirisCoklu!, { baskin: join(top.map(elAd)) })} ${K.mizacCoklu!}`);
    else if (top.length === 2) ps.push(`${fill(K.mizacGirisCoklu!, { baskin: join(top.map(elAd)) })} ${E[top[0]!].motivasyon} ${E[top[1]!].motivasyon}`);
    else ps.push(`${fill(K.mizacGiris!, { baskin: elAd(top[0]!) })} ${E[top[0]!].mizac} ${E[top[0]!].motivasyon}`);
    const second = elOrder.find((k) => !top.includes(k) && B.elementler[k].puan > 0);
    const pairKey = top.length === 2 ? [top[0]!, top[1]!] : top.length === 1 && second ? [top[0]!, second] : null;
    if (pairKey) {
      const key = ELEMENT_KEYS.filter((k) => pairKey.includes(k)).join('-') as keyof typeof L.cift;
      ps.push(L.cift[key]);
    }
    const big = (['sun', 'moon', 'ascendant'] as const).filter((k) => included.includes(k));
    const bigList = big.map((k) => `${inSign(k, signOf(k)!)} (${E[ELEMENT[signOf(k)!]].ad})`);
    ps.push(fill(K.uclu!, { liste: isEn() ? listEn(bigList) : bigList.join(', ') }));
    const els = big.map((k) => ELEMENT[signOf(k)!]);
    const counts = new Map<ElementKey, number>();
    for (const e of els) counts.set(e, (counts.get(e) ?? 0) + 1);
    const maxEl = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (big.length === 3) ps.push(maxEl![1] === 3 ? K.ucluAyni! : maxEl![1] === 2 ? fill(K.ucluIki!, { element: elAd(maxEl![0]) }) : K.ucluFarkli!);
    const mt0 = B.ozet.baskinNitelikler[0]!;
    ps.push(fill(K.mizacNitelik!, { nitelik: lower(moAd(mt0)), tema: N[mt0].tema }));
    const low0 = B.ozet.dusukElementler.find((k) => !top.includes(k));
    if (low0) ps.push(fill(K.mizacDusuk!, { element: elAd(low0) }));
    if (!chart.timeKnown) ps.push(K.ucluSaatYok!);
    const vals = ELEMENT_KEYS.map((k) => B.elementler[k].puan);
    const fark = Math.max(...vals) - Math.min(...vals);
    const dengeText = fill(fark >= 6 ? K.dengeYogun! : K.dengeDengeli!, { fark: pts(fark) });
    const mizacN = ps.find((x) => x.startsWith(fill(K.mizacNitelik!, { nitelik: '§', tema: '§' }).split('§')[0]!)) ?? '';
    add('element-dengesi', dil('Element Dengesi ve Temel Mizaç', 'Element Balance and Core Temperament'), ps, {}, {
      opt: [low0 ? fill(K.mizacDusuk!, { element: elAd(low0) }) : '', mizacN],
      ext: [dengeText, top.length === 1 && second ? E[second].motivasyon : ''],
    });
  }

  // 02 Baskın Element Analizi
  {
    const ps: string[] = [];
    if (top.length > 1) ps.push(fill(K.baskinEsit!, { elementler: join(top.map(elAd)) }));
    for (const k of top) {
      const c = B.elementler[k];
      ps.push(fill(K.baskinKaynak!, { element: elAd(k), liste: join(indicatorList(k)) }));
      ps.push(fill(c.seviye === 'fazla' ? K.baskinFazla! : K.baskinDengeli!, { element: elAd(k), yuzde: pc(c.yuzde) }));
      ps.push(top.length > 1 ? E[k].yapici.split('. ')[0]!.replace(/\.?$/, '.') : E[k].yapici);
      ps.push(E[k].asiri);
      const evler = [...new Set(c.gostergeler.map((x) => houseOf(x.key)).filter((h): h is number => h !== null))].sort((a, b) => a - b);
      if (evler.length && top.length === 1) ps.push(fill(K.baskinEv!, { evler: evler.map((h) => `${isEn() ? houseEn(h) : `${h}. ev`}: ${L.evTema[String(h) as keyof typeof L.evTema]}`).join('; '), element: elAd(k) }));
      if (top.length === 1) ps.push(E[k].iliski);
      for (const d of dignities.filter((x) => ELEMENT[x.s] === k && (x.d === 'yonetim' || x.d === 'yucelim'))) {
        ps.push(fill(K.asaletVurgu!, { gezegen: g(d.p).ad, burc: SIGN[d.s], asalet: L.asalet[d.d], element: elAd(k) }));
      }
      if (top.length === 1) {
        const partner = PARTNER[k];
        const pp = B.elementler[partner].puan;
        ps.push(fill(K.tamamlayici!, { element: elAd(k), ortak: elAd(partner), ortakPuan: pts(pp), durum: pp >= 2 ? K.tamamlayiciVar! : K.tamamlayiciYok! }));
      }
    }
    const t0 = top[0]!;
    const evPrefix = dil('Bu göstergelerin bulunduğu evler', 'The house placement information');
    const asaletOf = (x: string) => (isEn() ? x.includes('this placement') && x.includes('further strengthens') : x.includes('bu yerleşim') && x.includes('temasını ayrıca güçlendirir'));
    add('baskin-element', `${dil('Baskın Element Analizi', 'Dominant Element Analysis')} (${top.map(elAd).join(', ')})`, ps, {}, {
      opt: [E[t0].iliski, ...ps.filter((x) => x.startsWith(fill(K.tamamlayici!, { element: elAd(t0), ortak: '§' }).split('§')[0]!)), ...top.slice(1).map((k) => E[k].asiri).reverse(), ...ps.filter((x) => x.startsWith(evPrefix)), ...ps.filter(asaletOf).reverse()],
      ext: [E[t0].baskinGunluk, E[t0].ozu, top[1] ? E[top[1]].baskinGunluk : ''],
    });
  }

  // 03 Eksik ve Zayıf Elementler
  {
    const ps: string[] = [];
    const weak = B.ozet.dusukElementler;
    if (weak.length === 0) {
      const minEls = B.ozet.enDusukElementler.filter((k) => !top.includes(k));
      const m = minEls[0] ?? elOrder[elOrder.length - 1]!;
      ps.push(fill(K.dusukYok!, { elementler: join((minEls.length ? minEls : [m]).map(elAd)), puan: pts(B.elementler[m].puan) }));
      ps.push(E[m].ozu, E[m].iliski);
      const t = telafiList(m);
      ps.push(t.length ? fill(K.telafiVar!, { element: elAd(m), liste: join(t) }) : fill(K.telafiYok!, { element: elAd(m) }));
    } else {
      for (const [i, k] of weak.entries()) {
        // Üç ve daha çok düşük elementte yalnız ilki tanımıyla verilir (bölüm §10 aralığında kalsın).
        ps.push(weak.length >= 3 && i > 0 ? fill(K.eksikKisa!, { element: cap(elAd(k)), durum: durumOf(k) }) : isEn() ? `${E[k].ozu} ${elAd(k)} ${durumOf(k)}.` : `${E[k].ozu} ${cap(elAd(k))} elementi haritanızda ${durumOf(k)}.`);
        ps.push(E[k].dusuk);
        if (weak.length <= 2) ps.push(E[k].gunluk);
        if (weak.length === 1) ps.push(E[k].iliski);
        const t = telafiList(k);
        ps.push(t.length ? fill(K.telafiVar!, { element: elAd(k), liste: join(t) }) : fill(K.telafiYok!, { element: elAd(k) }));
      }
      ps.push(K.eksikKapsam!);
    }
    ps.push(K.destekYonlendirme!);
    const w0 = weak[0] ?? (B.ozet.enDusukElementler.find((k) => !top.includes(k)) ?? elOrder[elOrder.length - 1]!);
    const eksikBaslik = dil('Eksik ve Zayıf Elementler', 'Missing and Underrepresented Elements');
    add('eksik-elementler', weak.length ? `${eksikBaslik} (${weak.map(elAd).join(', ')})` : eksikBaslik, ps, {}, {
      opt: [K.destekYonlendirme!, ...weak.map((k) => E[k].iliski), ...weak.slice(1).map((k) => E[k].gunluk).reverse(), ...weak.slice(1).flatMap((k) => { const t = telafiList(k); return t.length ? [fill(K.telafiVar!, { element: elAd(k), liste: join(t) })] : [fill(K.telafiYok!, { element: elAd(k) })]; }).reverse(), ...weak.slice(2).map((k) => E[k].dusuk)],
      ext: [E[w0].eksikFarkindalik, E[w0].gunluk, weak.length ? '' : K.eksikKapsam!, weak[1] ? E[weak[1]].eksikFarkindalik : ''],
      before: 1,
    });
  }

  // 04 Nitelik Dengesi ve Davranış Dinamikleri
  {
    const mt = B.ozet.baskinNitelikler;
    const ps = [fill(K.nitelikDagilim!, { siralama: moOrder.map((k) => (isEn() ? `${moAd(k)} with ${pts(B.nitelikler[k].puan)} (${pct(B.nitelikler[k].yuzde)})` : `${moAd(k)} ${B.nitelikler[k].puan} puan (%${pc(B.nitelikler[k].yuzde)})`)).join('; ') })];
    if (mt.length > 1) ps.push(fill(K.nitelikEsit!, { nitelikler: join(mt.map(moAd)) }));
    for (const k of mt) ps.push(`${N[k].ozu} ${N[k].baskin}`);
    for (const k of moOrder.filter((x) => !mt.includes(x) && !B.ozet.enDusukNitelikler.includes(x))) ps.push(fill(K.nitelikOrta!, { nitelik: moAd(k), puan: pts(B.nitelikler[k].puan), yuzde: pc(B.nitelikler[k].yuzde), tema: N[k].tema }));
    ps.push(N[mt[0]!].davranis);
    const lowM = B.ozet.enDusukNitelikler.filter((k) => !mt.includes(k));
    for (const k of lowM.slice(0, 1)) {
      ps.push(`${fill(K.nitelikDusuk!, { nitelik: moAd(k), puan: pts(B.nitelikler[k].puan) })} ${N[k].ozu} ${N[k].dusuk}`);
    }
    ps.push(N[mt[0]!].karar);
    const orta = ps.filter((x) => (isEn() ? /is moderately represented/ : /orta düzeyde temsil ediliyor/).test(x));
    add('nitelik-dengesi', dil('Nitelik Dengesi ve Davranış Dinamikleri', 'Modality Balance and Behavioral Dynamics'), ps, {}, {
      opt: [N[mt[0]!].davranis, ...orta, ...mt.slice(1).map((k) => `${N[k].ozu} ${N[k].baskin}`)],
      ext: [fill(K.nitelikEsneklik!, { metin: N[mt[0]!].esneklik }), lowM[0] ? N[lowM[0]].karar : ''],
    });
  }

  // 05 Eril ve Dişil Enerji Dengesi
  {
    const P = L.polarite;
    const pol = B.polarite;
    const ps = [fill(K.polariteSayi!, { aktifPuan: pts(pol.aktif.puan), aktifYuzde: pc(pol.aktif.yuzde), aliciPuan: pts(pol.alici.puan), aliciYuzde: pc(pol.alici.yuzde) }), P.not, `${P.aktif} ${P.alici}`];
    ps.push(pol.baskin === 'esit' ? P.esit : Math.abs(pol.aktif.puan - pol.alici.puan) <= 2 ? P.yakin : pol.baskin === 'aktif' ? P.aktifBaskin : P.aliciBaskin);
    ps.push(P.birlikte);
    add('polarite', dil('Eril ve Dişil Enerji Dengesi (Polarite)', 'Masculine and Feminine Energy Balance (Polarity)'), ps);
  }

  // 06 Element ve Nitelik Etkileşimi
  {
    const ps = [K.etkilesimGiris!];
    const seen = new Set<Sign>();
    const combos = new Map<string, number>();
    for (const k of included) {
      const s = signOf(k)!;
      const b = L.burc[s];
      combos.set(b.kombinasyon, (combos.get(b.kombinasyon) ?? 0) + 1);
      // İngilizce tekrar satırında "(MC)" kısaltması düşer: "the Midheaven (MC) (mutable earth)" çift parantezi olmasın.
      const v = { gosterge: isEn() && seen.has(s) ? kisa(k) : g(k).ad, burc: SIGN[s], kombinasyon: b.kombinasyon, ev: evEk(k), rol: isEn() ? g(k).rol : cap(g(k).rol), ifade: b.ifade };
      ps.push(fill(seen.has(s) ? K.etkilesimTekrar! : K.etkilesimSatir!, v));
      seen.add(s);
    }
    const best = [...combos.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) ps.push(fill(K.etkilesimOrtak!, { kombinasyon: best[0], sayi: best[1] }));
    ps.push(K.etkilesimNot!);
    add('etkilesim', dil('Element ve Nitelik Etkileşimi', 'Element and Modality Interplay'), ps, {}, {
      opt: [K.etkilesimNot!, ...ps.filter((x) => x.startsWith(dil('En sık görülen kombinasyon', 'The most common combination')))],
      ext: [chart.timeKnown ? '' : K.etkilesimSaatsiz!, L.polariteNitelik[`${B.polarite.baskin}-${B.ozet.baskinNitelikler[0]!}` as keyof typeof L.polariteNitelik]],
    });
  }

  // 07 Doğal Potansiyeller ve Güçlü Yönler
  {
    const strong = elOrder.filter((k) => B.elementler[k].puan > 0).slice(0, 2);
    const ps = [K.potansiyelGiris!, ...strong.map((k) => E[k].potansiyel), N[B.ozet.baskinNitelikler[0]!].potansiyel];
    for (const k of B.ozet.baskinNitelikler.slice(1)) ps.push(N[k].potansiyel);
    // Somut taşıyıcı: baskın elementteki en ağır kişisel gösterge (Güneş/Ay önce), yoksa harita yöneticisi.
    const carrier = B.elementler[top[0]!].gostergeler.find((x) => x.key !== 'ascendant' && x.key !== 'midheaven');
    ps.push(E[strong[0]!].guc);
    const dg = dignities.find((x) => x.d === 'yonetim' || x.d === 'yucelim');
    if (dg) ps.push(fill(K.potansiyelAsalet!, { gezegen: g(dg.p).ad, burc: SIGN[dg.s], asalet: L.asalet[dg.d], rol: g(dg.p).rol }));
    ps.push(B.polarite.baskin === 'aktif' ? L.polarite.aktifGuc : B.polarite.baskin === 'alici' ? L.polarite.aliciGuc : L.polarite.esitGuc);
    if (carrier) {
      const ch = houseOf(carrier.key);
      const chTema = ch ? L.evTema[String(ch) as keyof typeof L.evTema] : '';
      ps.push(fill(K.potansiyelGosterge!, { gezegen: g(carrier.key).ad, burc: SIGN[carrier.sign], ev: ch ? (isEn() ? `, in your ${houseEn(ch)} (${chTema})` : `, ${ch}. evde (${chTema})`) : '', rol: g(carrier.key).rol }));
    }
    ps.push(K.potansiyelKapanis!);
    add('potansiyeller', dil('Doğal Potansiyeller ve Güçlü Yönler', 'Natural Potentials and Strengths'), ps, {}, {
      opt: [B.polarite.baskin === 'aktif' ? L.polarite.aktifGuc : B.polarite.baskin === 'alici' ? L.polarite.aliciGuc : L.polarite.esitGuc, ...B.ozet.baskinNitelikler.slice(1).map((k) => N[k].potansiyel)],
      ext: [E[strong[0]!].potansiyelAlan, strong[1] ? E[strong[1]].potansiyelAlan : '', strong[1] ? E[strong[1]].guc : ''],
      before: 1,
    });
  }

  // 08 Gölge Yönler ve Dengeleme Alanları
  {
    const ps = [K.golgeGiris!, E[top[0]!].golge, N[B.ozet.baskinNitelikler[0]!].golge];
    const weak = lows.filter((k) => !top.includes(k))[0];
    if (weak) ps.push(E[weak].dusukGolge);
    const hard = chart.aspects
      .filter((a) => (a.type === 'square' || a.type === 'opposition') && (WEIGHTED as readonly string[]).includes(a.a) && (WEIGHTED as readonly string[]).includes(a.b) && !(a.a === 'ascendant' && a.b === 'midheaven') && !(a.b === 'ascendant' && a.a === 'midheaven'))
      .filter((a) => !(moonUnsure && (a.a === 'moon' || a.b === 'moon')))
      .sort((x, y) => x.orb / x.maxOrb - y.orb / y.maxOrb)[0];
    if (hard) ps.push(fill(K.golgeAci!, { a: kisa(hard.a), b: kisa(hard.b), aciAd: hard.type === 'square' ? dil('kare açı', 'square') : dil('karşıt açı', 'opposition'), aciAnlam: L.aci[hard.type as 'square' | 'opposition'] }));
    ps.push(E[top[0]!].farkliYaklasim);
    const mtop = B.ozet.baskinNitelikler[0]!;
    const karsit = B.ozet.enDusukNitelikler.find((x) => x !== mtop) ?? MODALITY_KEYS.find((x) => x !== mtop)!;
    ps.push(fill(K.golgeNitelikOneri!, { nitelik: moAd(mtop), karsit: lower(moAd(karsit)), karsitTema: N[karsit].tema }));
    ps.push(K.golgeKapanis!);
    add('golge', dil('Gölge Yönler ve Dengeleme Alanları', 'Shadow Sides and Areas for Balance'), ps, {}, {
      opt: [E[top[0]!].farkliYaklasim],
      ext: [K.golgeFarkindalik!, weak ? E[weak].farkliYaklasim : '', B.ozet.baskinNitelikler[1] ? N[B.ozet.baskinNitelikler[1]].golge : ''],
      before: 1,
    });
  }

  // 09 Fazla Temsil Edilen Elementleri Dengeleme
  {
    const esik = isEn() ? pc(BALANCE_METHOD.fazlaKat * 25).replace(/\.0$/, '') : pc(BALANCE_METHOD.fazlaKat * 25);
    const ps: string[] = [];
    const items: string[] = [];
    const over = B.ozet.fazlaElementler;
    if (over.length) {
      for (const k of over) {
        ps.push(fill(K.fazlaGiris!, { element: elAd(k), yuzde: pc(B.elementler[k].yuzde), esik }));
        ps.push(E[k].fazlaGunluk, E[k].dengeAciklama);
        items.push(...E[k].dengeOneri.map((x) => (over.length > 1 ? `${elAd(k)}: ${x}` : x)));
      }
      const comps = [...new Set(over.flatMap((k) => COMPLEMENT[k]))];
      ps.push(fill(K.fazlaTamamlayici!, { liste: isEn() ? listEn(comps.map((c) => `${elAd(c)} with ${pts(B.elementler[c].puan)}`)) : comps.map((c) => `${elAd(c)} ${B.elementler[c].puan} puan`).join(', ') }));
      ps.push(K.fazlaYontem!);
    } else {
      const k = top[0]!;
      ps.push(fill(K.fazlaYok!, { esik, elementler: join(top.map(elAd)), yuzde: pct(B.elementler[k].yuzde) }));
      ps.push(K.fazlaYokAciklama!);
      items.push(...E[k].dengeOneri.slice(0, 4));
      ps.push(K.fazlaYontem!);
    }
    const over2 = B.ozet.fazlaElementler;
    add('fazla-dengeleme', dil('Fazla Temsil Edilen Elementleri Dengeleme', 'Balancing Overrepresented Elements'), ps, { maddeler: items }, {
      opt: [...ps.filter((x) => x.startsWith(dil('Tamamlayıcı elementlerin', 'Here is the complementary element breakdown'))), ...over2.slice(1).map((k) => E[k].fazlaGunluk), K.fazlaYontem!],
      ext: over2.length ? [K.dengeRitim!] : [E[top[0]!].renkCesitlendirme, K.dengeRitim!, top[1] ? E[top[1]].renkCesitlendirme : ''],
      before: 1,
    });
  }

  // 10 Eksik Elementleri Destekleme
  {
    const targets = B.ozet.dusukElementler.length ? B.ozet.dusukElementler : B.ozet.enDusukElementler.filter((k) => !top.includes(k)).slice(0, 1);
    const ps: string[] = [];
    const items: string[] = [];
    for (const k of targets) {
      ps.push(fill(K.destekGiris!, { element: elAd(k), durum: durumOf(k) }));
      items.push(...E[k].destekOneri.map((x) => (targets.length > 1 ? `${elAd(k)}: ${x}` : x)));
    }
    if (targets[0]) {
      const t0 = targets[0];
      ps.push(E[t0].destekNeden, E[t0].destekAciklama);
      const kapi = telafiList(t0);
      if (kapi.length) ps.push(fill(K.destekKapi!, { liste: join(kapi.slice(0, 3)) }));
      ps.push(K.destekNasil!);
    }
    add('eksik-destekleme', dil('Eksik Elementleri Destekleme', 'Supporting Missing Elements'), ps, { maddeler: items }, {
      opt: [...ps.filter((x) => (isEn() ? x.startsWith('In your chart, ') && x.includes('natural doorway') : x.startsWith('Haritanızdaki ') && x.includes('giriş kapısı')))],
      ext: targets[0] ? [E[targets[0]].destekGunluk, K.destekGozlem!, targets[1] ? E[targets[1]].destekNeden : '', targets[1] ? E[targets[1]].destekGunluk : ''] : [],
      before: 1,
    });
  }

  // 11 Doğal Taşlar — dinamik öneri: düşük/temsil edilmeyen elementler önce; yoksa fazla elementin tamamlayıcıları; o da yoksa en düşük element.
  const stones: StoneCard[] = [];
  {
    const pick = (k: ElementKey, n: number, gerekce: string) => {
      for (const s of L.taslar[k].slice(0, n)) if (!stones.some((x) => x.id === s.id)) stones.push({ ...s, element: k, gerekce });
    };
    const weak = [...B.ozet.dusukElementler].sort((a, b) => B.elementler[a].puan - B.elementler[b].puan);
    if (weak.length) {
      // En çok 5 taş: tek element 5; iki element 3 + 2; üç element 2 + 2 + 1 (en düşük puanlı önce).
      const per = weak.length === 1 ? [5] : weak.length === 2 ? [3, 2] : [2, 2, 1];
      weak.slice(0, 3).forEach((k, i) => pick(k, per[i]!, fill(K.tasGerekceDusuk!, { element: elAd(k), durum: durumOf(k), tema: E[k].tema })));
    }
    if (stones.length < 5) for (const f of B.ozet.fazlaElementler) {
      for (const c of COMPLEMENT[f]) if (!weak.includes(c) && stones.length < 5) pick(c, Math.min(2, 5 - stones.length), fill(K.tasGerekceFazla!, { fazla: elAd(f), element: elAd(c), tema: E[c].tema }));
    }
    if (!stones.length) {
      const m = B.ozet.enDusukElementler.find((k) => !top.includes(k)) ?? elOrder[elOrder.length - 1]!;
      pick(m, 3, fill(K.tasGerekceEnDusuk!, { element: elAd(m), tema: E[m].tema }));
    }
    const ps = [K.tasGiris!];
    const groups = [...new Set(stones.map((s) => s.gerekce))];
    ps.push(...groups.map((gr) => fill(K.tasGerekceSatir!, { gerekce: gr })));
    ps.push(K.tasKullanim!);
    ps.push(...stones.map((s) => fill(K.tasSatir!, { ad: s.ad, anlam: s.anlam, kullanim: s.kullanim })));
    const tasEls = [...new Set(stones.map((x) => x.element))];
    add('dogal-taslar', dil('Elementlerle İlişkilendirilen Doğal Taşlar', 'Natural Stones Associated with the Elements'), ps, { taslar: stones, not: L.tasNotu }, {
      opt: [K.tasKullanim!],
      ext: [E[tasEls[0]!].tasTema, K.tasSecim!, K.tasGelenek!, tasEls[1] ? E[tasEls[1]].tasTema : ''],
      before: stones.length,
    });
  }

  // 12 Genel Astrolojik Sentez
  {
    const ps: string[] = [];
    const pol = B.polarite.baskin;
    const giris = fill(K.sentezGiris!, {
      element: join(top.map(elAd)),
      nitelik: join(B.ozet.baskinNitelikler.map((k) => lower(moAd(k)))),
      polarite: pol === 'esit' ? dil('aktif ile alıcının dengede olduğu', 'balanced') : pol === 'aktif' ? dil('aktif', 'active') : dil('alıcı', 'receptive'),
    });
    ps.push(isEn()
      ? giris.replace(' and balanced polarity in the lead', ` and ${K.sentezPolariteEsit!}`)
      : giris.replace(' ve aktif ile alıcının dengede olduğu polaritenin baskın olduğu', ` ve ${K.sentezPolariteEsit!}`));
    const place = (k: 'sun' | 'moon') => {
      const s = signOf(k)!;
      const h = houseOf(k);
      return isEn() ? `in ${SIGN[s]}${h ? ` in your ${houseEn(h)}` : ''} (${L.burc[s].kombinasyon})` : `${SIGN_TR[s]} burcunda${h ? ` ${h}. evde` : ''} (${L.burc[s].kombinasyon})`;
    };
    const asc = chart.angles?.ascendant.sign;
    ps.push(fill(K.sentezUclu!, {
      gunes: place('sun'),
      ay: moonUnsure ? dil('gün içinde burç değiştirdiği için belirsiz', 'in one of two possible signs because it changes signs on the day you were born') : place('moon'),
      yukselen: asc ? (isEn() ? `; your rising sign is ${SIGN[asc]} (${L.burc[asc].kombinasyon})` : `, Yükselen ${SIGN_TR[asc]} (${L.burc[asc].kombinasyon})`) : '',
    }));
    if (!moonUnsure) {
      const ps1 = POLARITY_OF[ELEMENT[signOf('sun')!]];
      const ps2 = POLARITY_OF[ELEMENT[signOf('moon')!]];
      ps.push(ps1 === ps2 ? K.sentezUcluUyum! : K.sentezUcluZit!);
    }
    if (asc) {
      const r = rulerOf(asc, sys);
      const rs = signOf(r)!;
      const re = ELEMENT[rs];
      const iliski = top.includes(re) ? K.sentezYoneticiBaskin! : B.ozet.dusukElementler.includes(re) ? K.sentezYoneticiDusuk! : K.sentezYoneticiDiger!;
      const rh = houseOf(r);
      ps.push(fill(K.sentezYonetici!, { sistem: sys === 'traditional' ? dil('Geleneksel', 'traditional') : dil('Modern', 'modern'), gezegen: g(r).ad, burc: SIGN[rs], ev: rh ? (isEn() ? ` in your ${houseEn(rh)}` : ` ${rh}. evde`) : '', kombinasyon: L.burc[rs].kombinasyon, iliski }));
    }
    const mtS = B.ozet.baskinNitelikler[0]!;
    ps.push(fill(K.sentezNitelik!, { nitelik: join(B.ozet.baskinNitelikler.map((k) => lower(moAd(k)))), tema: isEn() ? join(B.ozet.baskinNitelikler.map((k) => N[k].tema)) : N[mtS].tema }));
    const mc = chart.angles?.midheaven.sign;
    if (mc) ps.push(fill(K.sentezMc!, { burc: SIGN[mc], kombinasyon: L.burc[mc].kombinasyon, ifade: L.burc[mc].ifade }));
    if (dignities.length) ps.push(fill(K.sentezAsalet!, { liste: dignities.slice(0, 3).map((d) => `${inSign(d.p, d.s)} ${L.asalet[d.d]}`).join('; ') }));
    const majors = chart.aspects
      .filter((a) => a.type in L.aci && (WEIGHTED as readonly string[]).includes(a.a) && (WEIGHTED as readonly string[]).includes(a.b))
      .filter((a) => !((a.a === 'ascendant' || a.a === 'midheaven') && (a.b === 'ascendant' || a.b === 'midheaven')))
      .filter((a) => !(moonUnsure && (a.a === 'moon' || a.b === 'moon')))
      .sort((x, y) => x.orb / x.maxOrb - y.orb / y.maxOrb)
      .slice(0, 2);
    if (majors.length) ps.push(fill(K.sentezAcilar!, { liste: majors.map((a) => `${kisa(a.a)}–${kisa(a.b)} (${L.aci[a.type as keyof typeof L.aci]})`).join('; ') }));
    const lack = B.ozet.dusukElementler.find((k) => telafiList(k).length > 0);
    if (lack) ps.push(fill(K.sentezTelafi!, { element: elAd(lack), liste: join(telafiList(lack).slice(0, 3)) }));
    // Görünürde çelişen göstergeler: Güneş ya da Ay düşük temsil edilen bir elementte; Yükselen baskın polaritenin karşıt yönünde.
    const weakSet = new Set(B.ozet.dusukElementler);
    const moonEl = !moonUnsure ? ELEMENT[signOf('moon')!] : null;
    const sunEl = ELEMENT[signOf('sun')!];
    if (moonEl && weakSet.has(moonEl)) ps.push(fill(K.sentezCeliskiAy!, { burc: SIGN[signOf('moon')!], element: elAd(moonEl), durum: durumOf(moonEl) }));
    else if (weakSet.has(sunEl)) ps.push(fill(K.sentezCeliskiGunes!, { burc: SIGN[signOf('sun')!], element: elAd(sunEl), durum: durumOf(sunEl) }));
    else if (asc && pol !== 'esit' && POLARITY_OF[ELEMENT[asc]] !== pol) ps.push(fill(K.sentezCeliskiYukselen!, { burc: SIGN[asc], element: elAd(ELEMENT[asc]) }));
    const weakest = B.ozet.dusukElementler[0] ?? B.ozet.enDusukElementler.find((k) => !top.includes(k));
    if (weakest && top.length === 1 && !top.includes(weakest)) {
      const key = ELEMENT_KEYS.filter((k) => k === top[0] || k === weakest).join('-') as keyof typeof L.cift;
      ps.push(fill(K.sentezKopru!, { baskin: elAd(top[0]!), dusuk: elAd(weakest), cift: L.cift[key] }));
    }
    if (!chart.timeKnown) ps.push(K.saatYok!);
    ps.push(K.sentezKapanis!);
    const nn = chart.bodies.find((b) => b.key === 'northNode');
    const nnEl = nn ? ELEMENT[nn.sign] : null;
    const evSayi = chart.timeKnown && chart.houses
      ? chart.bodies.filter((b) => ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(b.key) && b.house !== null && NATURAL_HOUSES[top[0]!].includes(b.house)).length
      : 0;
    add('sentez', dil('Genel Astrolojik Sentez', 'Overall Astrological Synthesis'), ps, {}, {
      opt: [...ps.filter((x) => x.startsWith(dil('Temel asaletler açısından', 'In terms of essential dignity'))), ...ps.filter((x) => x.startsWith(dil('Puanlamada az görünen', 'Although it looks low in the scoring'))), ...ps.filter((x) => x.startsWith(dil('Tepe Noktası ', 'Your Midheaven is in')))],
      ext: [
        L.polariteNitelik[`${pol}-${B.ozet.baskinNitelikler[0]!}` as keyof typeof L.polariteNitelik],
        nn && nnEl ? fill(K.sentezDugum!, { burc: SIGN[nn.sign], element: elAd(nnEl), tema: E[nnEl].tema }) : '',
        evSayi >= 2 ? fill(K.sentezEv!, { sayi: evSayi, element: elAd(top[0]!), evler: isEn() ? listEn(NATURAL_HOUSES[top[0]!].map(ordinal)) : NATURAL_HOUSES[top[0]!].join(', ') }) : '',
        K.sentezPratik!,
        chart.timeKnown ? '' : K.sentezSaatsiz!,
        moonUnsure && B.ayNotu ? B.ayNotu : '',
        moonUnsure ? K.sentezAyBelirsiz! : '',
        K.sentezYon!,
        (() => {
          if (moonUnsure) return '';
          const e1 = ELEMENT[signOf('sun')!], e2 = ELEMENT[signOf('moon')!];
          const metin = e1 === e2 ? E[e1].mizac : L.cift[ELEMENT_KEYS.filter((k) => k === e1 || k === e2).join('-') as keyof typeof L.cift];
          return fill(K.sentezGunesAy!, { metin });
        })(),
      ],
      before: 1,
    });
  }

  return { surum: ELEMENT_READING_VERSION, denge: B, bolumler: sections, taslar: stones, tasNotu: L.tasNotu };
}

/** Bölüm kelime sayısı (testler ve önizleme için; maddeler dahil). */
export const sectionWords = (s: ElementSection) => [...s.paragraflar, ...(s.maddeler ?? [])].join(' ').split(/\s+/).filter(Boolean).length;
