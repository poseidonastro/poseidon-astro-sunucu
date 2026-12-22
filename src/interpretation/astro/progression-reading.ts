import { localStamp } from '../../astrology/progressed-moon-cycle.ts';
import { rulerOf, type RulerSystem } from '../../astrology/dignities.ts';
import type { NatalChart } from '../../astrology/natal.ts';
import type { ProgAspect, ProgBody, ProgMoon, ProgressedState, TimelineEvent, YaklasikAralik } from '../../astrology/progression-engine.ts';
import { PHASE_TR as PHASE_NAMES } from '../../astrology/progression-engine.ts';
import { EN_ASPECT_ALL, EN_MONTHS, EN_SIGN, fillEn, housesEn, listEn } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';

/**
 * İlerletilmiş Haritalar yorum motoru (Aşama 7, talimat §12, 24.11.2026).
 * Girdiler: gezegen, burç, natal ev, İP ev, natal yöneticilikler, natal açılar, İP/SA açıları, orb, yaklaşma, dönemsel
 * değişimler (zaman çizelgesi). Sekiz bölüm: Dönemin Ana Teması, İçsel Gelişim, Duygusal Süreç, İlişkiler ve Değerler,
 * Kariyer ve Sorumluluklar, İletişim ve Öğrenme, Enerji ve Motivasyon, Dönemin Önemli Değişimleri.
 * Kurallar: tek başına burç metni yok (metin gezegen + burç niteliği + ev + yöneticilik + açılardan kurulur); aynı veri aynı
 * sonucu verir (rastgelelik yok, sıralar belirlenmiş); olay tahmini yok; her açı cümlesi yöntemi (İP ya da SA) yazar.
 */
export const PROG_READING_VERSION = 'ip-yorum-1';

export type ProgSectionId = 'ana-tema' | 'icsel' | 'duygusal' | 'iliskiler' | 'kariyer' | 'iletisim' | 'enerji' | 'degisimler';
export type ProgSection = { readonly id: ProgSectionId; readonly baslik: string; readonly metinler: readonly string[]; readonly yontemler: readonly string[] };
export type ProgReading = {
  readonly surum: { readonly motor: string; readonly icerik: string };
  readonly bolumler: readonly ProgSection[];
  /** İP gezegen tablosundaki ayrıntı kartı için nokta yorumu (konum, ev, yöneticilik, natal açı, hareket, burç değişimi). */
  readonly noktalar: Readonly<Record<string, string>>;
  readonly yontem: string;
  readonly kapanis: string;
};

type Input = {
  readonly state: Pick<ProgressedState, 'tarih' | 'noktalar' | 'eksenler'>;
  readonly ay: ProgMoon;
  readonly acilar: readonly ProgAspect[];
  readonly olaylar: readonly TimelineEvent[];
  /** Seçilen yöntemin SA noktaları (natal evleri; SA → natal açılarının evi için). */
  readonly sa?: { readonly noktalar: ReadonlyArray<{ readonly key: string; readonly natalEv: number | null }> };
  /** Tarihlerin gösterileceği saat dilimi (IANA); verilmezse UTC günü. */
  readonly timeZone?: string;
};

const TITLES = localized<Record<ProgSectionId, string>>({
  'ana-tema': 'Dönemin Ana Teması', icsel: 'İçsel Gelişim', duygusal: 'Duygusal Süreç', iliskiler: 'İlişkiler ve Değerler',
  kariyer: 'Kariyer ve Sorumluluklar', iletisim: 'İletişim ve Öğrenme', enerji: 'Enerji ve Motivasyon', degisimler: 'Dönemin Önemli Değişimleri',
}, {
  'ana-tema': 'Main Theme of the Period', icsel: 'Inner Growth', duygusal: 'Emotional Life', iliskiler: 'Relationships and Values',
  kariyer: 'Career and Responsibilities', iletisim: 'Communication and Learning', enerji: 'Energy and Motivation', degisimler: 'Key Changes of the Period',
});
const SIGN_TR = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
const ASPECT_TR = localized<Record<string, string>>({ conjunction: 'kavuşum', sextile: 'altmışlık', square: 'kare', trine: 'üçgen', opposition: 'karşıt', semisquare: 'yarım kare', sesquiquadrate: 'bir buçuk kare', quincunx: 'yüz elli derece' }, EN_ASPECT_ALL);
const PHASE_TR: Readonly<Record<string, string>> = PHASE_NAMES; // tek sözlük (progression-engine)
/** Önem ağırlığı (ana tema sıralaması): ışıklar ve eksenler önde. */
const W: Record<string, number> = { sun: 5, moon: 5, ascendant: 4.5, midheaven: 4.5, venus: 3.5, mars: 3.5, mercury: 3, jupiter: 2, saturn: 2.5, uranus: 1.5, neptune: 1.5, pluto: 1.5, chiron: 1, northNode: 1, southNode: 0.5 };
const fmtOrb = (d: number) => { let g = Math.floor(d); let m = Math.round((d - g) * 60); if (m === 60) { g += 1; m = 0; } return `${g}°${String(m).padStart(2, '0')}′`; };
/** Yerel gün (K-AY2, 03.12.2026): saat dilimi verilirse olayın o dilimdeki tarihi; yoksa UTC günü (eski davranış). */
const dayIn = (tz: string | undefined) => (iso: string) => { const t = tz ? localStamp(iso, tz).tarih : iso.slice(0, 10); if (isEn()) return `${Number(t.slice(8, 10))} ${EN_MONTHS[Number(t.slice(5, 7)) - 1]} ${t.slice(0, 4)}`; return `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`; };
const DAY = 86_400_000;
const MONTH_TR = localized<readonly string[]>(['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], EN_MONTHS);
const monthTr = (ym: string) => `${MONTH_TR[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** Saat bilinmiyorsa Ay'a bağlı olayın ay/yıl aralığı (denetim bulgu 7): "Mart 2027 – Eylül 2027"; gün ve saat yazılmaz. */
export const rangeTr = (r: YaklasikAralik) => (r.bas === r.son ? monthTr(r.bas) : `${monthTr(r.bas)} – ${monthTr(r.son)}`);

export function interpretProgressionPeriod(lib: AstroLibrary, natal: NatalChart, inp: Input, rulerSystem: RulerSystem = 'modern'): ProgReading {
  const day = dayIn(inp.timeZone);
  const T = lib.progressionText;
  const K = T.kalip;
  const EV = lib.solarReturnText.ev as Record<string, string>;
  const G = T.gezegen as Record<string, { ad: string; rol: string }>;
  const NIT = T.burcNitelik as Record<string, string>;
  const fill = (tpl: string, v: Record<string, string>) => {
    const get = (k: string) => {
      if (v[k] === undefined) throw new Error(`İlerletilmiş yorum kalıbında değer yok: ${k}`);
      return v[k]!;
    };
    return isEn() ? fillEn(tpl, get) : tpl.replace(/\{(\w+)\}/g, (_, k: string) => get(k));
  };
  const names = (xs: readonly string[]) => (isEn() ? listEn(xs) : xs.join(', '));
  const ad = (k: string) => G[k]?.ad ?? k;
  const rol = (k: string) => G[k]?.rol ?? k;
  const IP = 'İP'; // yöntem rozeti makine anahtarıdır (istemci adını kendisi yazar); çevrilmez
  const now = inp.state.tarih;
  const pt = (k: string): ProgBody | undefined => inp.state.noktalar.find((x) => x.key === k);

  // Natal yöneticilikler: gezegenin yönettiği natal ev başlangıçları (hesap ayarındaki sisteme göre)
  const ruled = (k: string): number[] => (natal.houses ? natal.houses.cusps.filter((c) => rulerOf(c.sign, rulerSystem) === k).map((c) => c.house) : []);
  // En dar natal ana açı (doğum potansiyeli)
  const natalAspect = (k: string) => natal.aspects.filter((a) => (a.a === k || a.b === k) && ['conjunction', 'sextile', 'square', 'trine', 'opposition'].includes(a.type))
    .slice().sort((p, q) => p.orb - q.orb || p.a.localeCompare(q.a))[0];
  const approach = (a: ProgAspect) => {
    if (a.applying === true) {
      const next = a.kesinlesme.find((t) => t >= now);
      // Cümle ortasına girer: baş harf büyütülmez (fillEn yerine düz doldurma)
      return next ? K.yaklasma.yaklasan.replace('{tarih}', day(next)) : K.yaklasma.yaklasanTarihsiz;
    }
    return a.applying === false ? K.yaklasma.ayrilan : K.yaklasma.tam;
  };
  // Kullanıcı metninde kısaltma yok (denetim 06.12.2026: "İP/SA" ve "orb 0°23′" düz metne karışıyordu); yöntem rozetleri (yontemler) ayrı alanda
  const method = (a: { readonly grup?: string }) => (a.grup === 'sa-natal' ? L('Solar arkla ilerletilmiş', 'solar arc') : L('İlerletilmiş', 'progressed'));
  const aspectSentence = (a: ProgAspect) => {
    const cls = aspectValence(a.type);
    // Saat bilinmiyorsa Ay'a bağlı açının orbu ve kesinleşmesi yaklaşık: derece ve tarih yazılmaz (approach tarihsiz döner)
    const v = { yontem: method(a), gezegen: ad(a.a), nokta: ad(a.b), aci: ASPECT_TR[a.type] ?? a.type, orb: a.yaklasik ? L('yaklaşık', 'approximate') : fmtOrb(a.orb), yaklasma: approach(a), rol: rol(a.a), hedefRol: rol(a.b) };
    return fill((a.grup === 'ip-ip' ? K.ipAci : K.aci)[cls], v);
  };
  // Açılar: önce orb (dar önce), eşitlikte ağırlık ve ad sırası (belirlenmiş sıra)
  const sorted = inp.acilar.slice().sort((p, q) => p.orb - q.orb || (W[q.a] ?? 0) + (W[q.b] ?? 0) - (W[p.a] ?? 0) - (W[p.b] ?? 0) || `${p.grup}${p.a}${p.b}`.localeCompare(`${q.grup}${q.a}${q.b}`));
  const used = new Set<ProgAspect>();
  const take = (pred: (a: ProgAspect) => boolean, n = 3) => {
    const out = sorted.filter((a) => !used.has(a) && pred(a)).slice(0, n);
    out.forEach((a) => used.add(a));
    return out;
  };
  const touches = (a: ProgAspect, keys: readonly string[]) => keys.includes(a.a) || keys.includes(a.b);

  // Nokta yorumu (ayrıntı kartı ve bölümlerin ilk paragrafı)
  const signChange = (k: string) => inp.olaylar.find((e) => e.tur === 'burc-gecisi' && e.nokta === k && e.tarih >= now && Date.parse(e.tarih) - Date.parse(now) <= 3 * 365.25 * DAY);
  const pointText = (k: string): string | null => {
    const b = pt(k);
    if (!b) return null;
    const parts = [fill(K.konum, { gezegen: ad(k), burc: SIGN_TR[b.sign]!, rol: rol(k), nitelik: NIT[b.sign]! })];
    if (b.natalEv) parts.push(fill(K.natalEv, { gezegen: ad(k), ev: String(b.natalEv), alan: EV[String(b.natalEv)]! }));
    if (b.ipEv && b.ipEv !== b.natalEv) parts.push(fill(K.ipEv, { gezegen: ad(k), ev: String(b.ipEv), alan: EV[String(b.ipEv)]! }));
    const r = ruled(k);
    if (r.length) parts.push(fill(K.yonetici, { gezegen: ad(k), evler: isEn() ? housesEn(r) : r.join('. ve '), alanlar: r.map((e) => EV[String(e)]!).join('; ') }));
    const na = natalAspect(k);
    if (na) parts.push(fill(K.natalAci, { gezegen: ad(k), diger: ad(na.a === k ? na.b : na.a), aci: ASPECT_TR[na.type] ?? na.type }));
    if (k !== 'northNode' && k !== 'southNode') {
      if (b.istasyonda) parts.push(fill(K.istasyon, { gezegen: ad(k) }));
      else if (b.retrograde) parts.push(fill(K.geri, { gezegen: ad(k) }));
    }
    const sc = signChange(k);
    if (sc?.burc && sc.yaklasik && sc.aralik) {
      parts.push(L(`Doğum saati bilinmediği için tarih yaklaşık: ilerletilmiş ${ad(k)} ${rangeTr(sc.aralik)} döneminde ${SIGN_TR[sc.burc]!} burcuna geçiyor; tema zamanla ${NIT[sc.burc]!} yönüne kayabilir.`,
        `Because the birth time is unknown, the date is approximate (${rangeTr(sc.aralik)}): your progressed ${ad(k)} enters ${SIGN_TR[sc.burc]!}; over time, the theme may shift toward ${NIT[sc.burc]!}.`));
    } else if (sc?.burc) parts.push(fill(K.burcDegisimi, { tarih: day(sc.tarih), gezegen: ad(k), burc: SIGN_TR[sc.burc]!, nitelik: NIT[sc.burc]! }));
    return parts.join(' ');
  };
  const noktalar: Record<string, string> = {};
  for (const b of inp.state.noktalar) { const t = pointText(b.key); if (t) noktalar[b.key] = t; }

  // İP noktalarının natal evleri (alan bölümleri için)
  const inHouses = (houses: readonly number[]) => {
    const byHouse = houses.map((h) => ({ h, gs: inp.state.noktalar.filter((x) => x.natalEv === h && !['northNode', 'southNode', 'chiron'].includes(x.key)).map((x) => ad(x.key)) })).filter((x) => x.gs.length);
    return byHouse.map((x) => fill(K.alanEv, { gezegenler: names(x.gs), ev: String(x.h), alan: EV[String(x.h)]! }));
  };
  const section = (id: ProgSectionId, texts: Array<string | null | undefined>, yontemler: string[]): ProgSection => {
    const t = texts.filter((x): x is string => !!x);
    return { id, baslik: TITLES[id], metinler: t, yontemler: [...new Set(yontemler)] };
  };
  const methodsOf = (asp: readonly ProgAspect[]) => asp.map((a) => (a.grup === 'sa-natal' ? 'SA' : IP));
  // Açı yoksa bölümün ana noktasıyla kişisel bir cümle (aynı cümle iki bölümde tekrar etmez)
  const sentences = (asp: readonly ProgAspect[], key: string) => (asp.length ? asp.map(aspectSentence) : [fill(K.bos, { gezegen: L(`İlerletilmiş ${ad(key)}`, `your progressed ${ad(key)}`) })]);

  // Bölümler (aynı açı iki bölümde yazılmaz: take() kullanılanı işaretler; sıra talimattaki öncelik)
  const icAsp = take((a) => touches(a, ['sun']));
  const duyAsp = take((a) => touches(a, ['moon']));
  const iliAsp = take((a) => touches(a, ['venus']));
  const karAsp = take((a) => touches(a, ['midheaven', 'saturn']));
  const iletAsp = take((a) => touches(a, ['mercury']));
  const enAsp = take((a) => touches(a, ['mars']));
  const icsel = section('icsel', [noktalar.sun, ...sentences(icAsp, 'sun')], [IP, ...methodsOf(icAsp)]);
  const duygusal = section('duygusal', [noktalar.moon, (K.faz as Record<string, string>)[inp.ay.faz], ...sentences(duyAsp, 'moon')], [IP, ...methodsOf(duyAsp)]);
  const iliskiler = section('iliskiler', [noktalar.venus, ...inHouses([7, 2]), ...sentences(iliAsp, 'venus')], [IP, ...methodsOf(iliAsp)]);
  const kariyer = section('kariyer', [...inHouses([10, 6]), ...sentences(karAsp, 'midheaven')], [IP, ...methodsOf(karAsp)]);
  const iletisim = section('iletisim', [noktalar.mercury, ...inHouses([3, 9]), ...sentences(iletAsp, 'mercury')], [IP, ...methodsOf(iletAsp)]);
  const enerji = section('enerji', [noktalar.mars, ...sentences(enAsp, 'mars')], [IP, ...methodsOf(enAsp)]);

  // Önemli değişimler: seçili tarihten iki yıl içindeki olaylar (zaman çizelgesinden; kronolojik, en çok 10)
  const horizon = new Date(Date.parse(now) + 2 * 365.25 * DAY).toISOString();
  const evs = inp.olaylar.filter((e) => e.tarih >= now && e.tarih <= horizon).slice(0, 10);
  const D = K.degisim;
  const evText = (e: TimelineEvent): string => {
    const head = e.yaklasik && e.aralik ? `${L('Yaklaşık', 'Around')} ${rangeTr(e.aralik)} · ` : `${day(e.tarih)} · `;
    switch (e.tur) {
      case 'aci': return head + fill(e.grup === 'ip-ip' ? D.ipAci : D.aci, { yontem: method(e), gezegen: ad(e.a!), nokta: ad(e.b!), aci: ASPECT_TR[e.aci!] ?? e.aci! });
      case 'burc-gecisi': return head + fill(D.burc, { gezegen: ad(e.nokta!), burc: SIGN_TR[e.burc!]!, rol: rol(e.nokta!), nitelik: NIT[e.burc!]! });
      case 'ev-gecisi': return head + fill(e.sistem === 'ip' ? D.ipEv : D.ev, { gezegen: ad(e.nokta!), ev: String(e.ev), alan: EV[String(e.ev)]! });
      case 'faz': return head + fill(D.faz, { faz: PHASE_TR[e.faz!] ?? e.faz! });
      case 'istasyon': return head + fill(e.yon === 'geri' ? D.istasyonGeri : D.istasyonIleri, { gezegen: ad(e.nokta!) });
    }
  };
  const degisimler = section('degisimler', evs.length ? evs.map(evText) : [D.yok], [IP, ...(evs.some((e) => e.grup === 'sa-natal') ? ['SA'] : [])]);

  // Ana tema: ağırlık × (1 − orb) ile en güçlü üç açı; ayrıca açılarda en çok dokunulan natal evler
  const scored = inp.acilar.map((a) => ({ a, s: ((W[a.a] ?? 1) + (W[a.b] ?? 1)) * (1 - Math.min(a.orb, 1) * 0.5) }))
    .sort((p, q) => q.s - p.s || p.a.orb - q.a.orb || `${p.a.grup}${p.a.a}${p.a.b}`.localeCompare(`${q.a.grup}${q.a.a}${q.a.b}`));
  const top = scored.slice(0, 3).map(({ a }) => L(`${method(a)} ${ad(a.a)} ile ${a.grup === 'ip-ip' ? 'ilerletilmiş' : 'doğumdaki'} ${ad(a.b)} arasında ${ASPECT_TR[a.type] ?? a.type}`,
    `the ${ASPECT_TR[a.type] ?? a.type} between your ${method(a)} ${ad(a.a)} and your ${a.grup === 'ip-ip' ? 'progressed' : 'natal'} ${ad(a.b)}`));
  const houseCount = new Map<number, number>();
  // Açının natal evi: SA açısında SA noktasının, İP açısında İP noktasının natal evi; eksenlerde (evi olmayan nokta) natal hedefin evi
  // (denetçi bulgusu B2, Aşama 7)
  const natalHouseOfTarget = (k: string) => (k === 'ascendant' ? 1 : k === 'midheaven' ? 10 : natal.bodies.find((x) => x.key === k)?.house ?? null);
  const houseOfAspect = (a: ProgAspect) => (a.grup === 'sa-natal' ? inp.sa?.noktalar.find((x) => x.key === a.a)?.natalEv : pt(a.a)?.natalEv)
    ?? (a.grup === 'ip-ip' ? null : natalHouseOfTarget(a.b));
  for (const { a } of scored.slice(0, 6)) {
    const h = houseOfAspect(a);
    if (h) houseCount.set(h, (houseCount.get(h) ?? 0) + 1);
  }
  const topHouses = [...houseCount.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0]).slice(0, 2).map(([h]) => h);
  const ana = section('ana-tema', [
    top.length ? fill(K.anaTema, { gostergeler: top.join('; ') }) : K.anaTemaBos,
    topHouses.length ? fill(K.alanVurgu, { evler: isEn() ? housesEn(topHouses) : topHouses.map((h) => `${h}.`).join(' ve '), alanlar: topHouses.map((h) => EV[String(h)]!).join('; ') }) : null,
  ], [IP, ...(scored.slice(0, 3).some(({ a }) => a.grup === 'sa-natal') ? ['SA'] : [])]);

  return {
    surum: { motor: PROG_READING_VERSION, icerik: lib.version },
    bolumler: [ana, icsel, duygusal, iliskiler, kariyer, iletisim, enerji, degisimler],
    noktalar, yontem: K.yontem, kapanis: K.kapanis,
  };
}
