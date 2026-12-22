import { ELEMENT, EXALTATION, isClassical, MODALITY, MODERN_RULER, opposite, rulerOf, TRADITIONAL_RULER, type RulerSystem } from '../../astrology/dignities.ts';
import type { NatalChart } from '../../astrology/natal.ts';
import { localStamp, type MoonAspect, type MoonCycle, type MoonEventRaw, type LocalStamp } from '../../astrology/progressed-moon-cycle.ts';
import type { ProgAspect } from '../../astrology/progression-engine.ts';
import { PHASES, type Phase, type ProgMoon, type ProgressedState } from '../../astrology/progression-engine.ts';
import { TROPICAL_YEAR_DAYS } from '../../astrology/returns.ts';
import type { Sign } from '../../astrology/zodiac.ts';
import { EN_MONTHS, EN_SIGN, fillEn, houseEn, listEn } from '../../i18n/en.ts';
import { isEn, L as dil, localized } from '../../i18n/locale.ts';
import type { AstroLibrary } from '../content/astro.ts';

/**
 * İlerletilmiş Ay Döngüleri yorum motoru (talimat 03.12.2026 §9–§14). Harici yapay zekâ ya da ücretli servis kullanmaz; aynı
 * girdiler her zaman aynı metni verir. Metinler content/astro/ilerletilmis-ay.json'dadır; burada yalnız seçim ve birleştirme var.
 *
 * Sentez kuralları (rapor ve testlerde belgelenir):
 * K1 Faz yönü: Yeni Ay–Dolunay arası (faz açısı < 180°) "büyüyen", 180°–360° "küçülen" yarı. Natal ve İP fazın yarıları
 *    karşılaştırılır (aynı faz / ikisi büyüyen / ikisi küçülen / farklı yarılar).
 * K2 Faz–burç uyumu: dışa dönük evreler (Yeni Ay, Büyüyen Hilal, İlk Dördün, Büyüyen Şişkin, Dolunay) ateş ve hava burçlarıyla,
 *    içe dönük evreler (Küçülen Şişkin, Son Dördün, Balzamik) toprak ve su burçlarıyla aynı yöne işaret eder; aksi hâlde iki
 *    ihtiyaç arasındaki gerilim dengeli biçimde yazılır (zorla olumluya bağlanmaz).
 * K3 Güneş–Ay ritmi: İP Güneş ve İP Ay burçlarının elementleri aynı ya da tamamlayıcıysa (ateş–hava, toprak–su) "aynı ritim".
 * K4 Ev sentezi: natal ev (yaşam alanı) ile İP ev (gelişim alanı) aynıysa tek alan iki katmanda vurgulanır; farklıysa ikisi
 *    "kaynak → gelişim" ilişkisiyle bağlanır.
 * K5 Faz içi aşama: zamansal ilerleme < %33 erken, < %67 orta, değilse geç; geç aşamada sonraki faz anılır.
 * K6 Yönetici: Ay burcunun yöneticisi ayardaki sisteme göre (klasik/modern); iki sistem farklıysa ikisi de yazılır. Yöneticinin
 *    İP haritadaki burcu ve evi kullanılır. Ay ile yöneticisi arasında açı varsa ayrıca belirtilir.
 * K7 Açılar: uyumlu açılar (üçgen, sekstil, yarım sekstil) "Güçlü Yönler"de, gerilimli açılar (kare, karşıt, yarım kare,
 *    sesquiquadrate, quincunx) "Dikkat Edilmesi Gerekenler"de; kavuşum hedef gezegenin temasıyla ana analizde.
 * K8 Gelişim dönemi: faz, burç, natal ev ve İP ev geçişlerinden ardışık olanlar arasında en çok 12 ay varsa aynı kümeye girer;
 *    iki ya da daha çok geçiş içeren küme "Yaklaşan Önemli Gelişim Dönemi" olarak ortak temalarıyla yazılır, olay bildirilmez.
 * K9 Tekrar yok: bir metin parçası (faz, burç, ev metni) yalnız bir başlıkta tam olarak geçer; diğer başlıklar kısa adlarını kullanır.
 *
 * Nihai kalite talimatı (03.12.2026) ile eklenen kurallar:
 * K10 Faz kombinasyonu: d = (İP faz sırası − natal faz sırası) mod 8; 8 ilişki kalıbı × 8 natal faz = 64 ayrı metin (fazIliski).
 *     Kart başlığı natal fazın ablatifi + İP fazın datifi ("Gelişimden tamamlanmaya"); aynı fazda "… temasında derinleşme".
 * K11 Dispozitör: Ay burcunun yöneticisi (ayardaki sistem) İP haritadaki burcuyla temel asalete göre (klasik: yönetim, yücelim,
 *     zarar, düşüş; modern dış gezegenlerde yalnız yönetim/zarar) okunur; natal ve İP evi, İP açıları, Ay ile ilişkisi yazılır.
 * K12 Açı yorumu: nokta × açı sınıfı (kavuşum / uyumlu / gerilimli) cümlesi + açı türüne özel dinamik (9 tür) + hedef bağlamı
 *     (natal ya da ilerletilmiş) + durum (yaklaşan / tam / uzaklaşan) + küçük açı notu + gerçek 1° orb penceresi.
 * K13 Gelişim dönemi: önem sırası (oncelik, düzenlenebilir; olasılık değildir) en yüksek ve eşiği geçen olay ana olaydır; aynı
 *     dönemde yalnız ana olaya 90 gün içinde olan ve toplam süreyi 90 günü aşırmayan olaylar yer alır (zincirleme yok). Sonraki
 *     365 gündeki gruplanmamış olaylar "Dönemin Devam Eden Temaları"dır. Ay burcunun yöneticisiyle açı varsa birlikte yorumlanır.
 * K14 Aynı geometrik olay: faz sınırı ile İP Güneş–Ay açısı tek olaydır (moonEvents); aynı günlerdeki diğer olaylar ayrı kalır,
 *     ayrıntıda birbirine bağlanır.
 */

const DAY = 86_400_000;
const MONTHS = localized<readonly string[]>(['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], EN_MONTHS);
const SIGN_TR = localized<Record<Sign, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
const OUTWARD = new Set<Phase>(['yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'dolunay']);
const SOFT = new Set(['trine', 'sextile', 'semisextile']);
const HARD = new Set(['square', 'opposition', 'semisquare', 'sesquiquadrate', 'quincunx']);
const COMPLEMENT: Record<string, string> = { ates: 'hava', hava: 'ates', toprak: 'su', su: 'toprak' };

/** Yaklaşık tarih İngilizcede "around May 2027" olur; önündeki "on" düşer. */
const onAround = (t: string) => t.replace(/\b([Oo])n around\b/g, (_, o: string) => (o === 'O' ? 'Around' : 'around'));
const fill = (t: string, v: Record<string, string | number>) => isEn() ? onAround(fillEn(t, (k) => (k in v ? String(v[k]) : `{${k}}`))) : t.replace(/\{(\w+)\}/g, (_, k: string) => (k in v ? String(v[k]) : `{${k}}`));
const deg = (x: number) => { const d = Math.floor(x); const m = Math.round((x - d) * 60); return m === 60 ? `${d + 1}°00′` : `${d}°${String(m).padStart(2, '0')}′`; };

/**
 * Orb penceresi cümlesi (H3, 22.12.2026): pencere cümlesinde yalnız pencerenin içindeki kesinleşme tarihleri verilir;
 * pencere dışındaki kesinleşmeler (ör. yıllar sonraki dönüş) ayrı cümleyle yazılır. Önceden hepsi virgülle aynı cümleye ekleniyordu.
 */
function windowText(L: Lib, bas: string, bitis: string, exact: readonly string[], D: (iso: string) => string, at: Date): string {
  const t0 = Date.parse(bas), t1 = Date.parse(bitis), now = at.getTime();
  const inside = exact.filter((x) => { const t = Date.parse(x); return t >= t0 && t <= t1; });
  const inWin = inside.length ? inside : exact.slice(0, 1);
  const out = exact.filter((x) => !inWin.includes(x));
  const parts = [fill(L.aciBaglam.pencere, { bas: D(bas), bitis: D(bitis), tarih: joinTr(inWin.map(D)) })];
  const past = out.filter((x) => Date.parse(x) < now), later = out.filter((x) => Date.parse(x) > t1 && Date.parse(x) >= now), other = out.filter((x) => !past.includes(x) && !later.includes(x));
  const tarihi = (xs: readonly string[]) => `${joinTr(xs.map(D))} ${xs.length > 1 ? 'tarihlerinde' : 'tarihinde'}`;
  if (past.length) parts.push(dil(`Açı daha önce ${tarihi(past)} de kesinleşmişti.`, `It was also exact on ${joinTr(past.map(D))}.`));
  if (other.length) parts.push(dil(`Açı ${tarihi(other)} de kesinleşir.`, `It also becomes exact on ${joinTr(other.map(D))}.`));
  if (later.length) parts.push(dil(`Açı ${tarihi(later)} yeniden kesinleşir.`, `It becomes exact again on ${joinTr(later.map(D))}.`));
  return parts.join(' ');
}

/** Kullanıcıya gösterilen tarih: yerel saat dilimine göre "29 Kasım 2029"; doğum saati bilinmiyorsa "yaklaşık Kasım 2029". */
export function dateText(iso: string, tz: string, approx: boolean): string {
  const s = localStamp(iso, tz);
  const [y, m, d] = s.tarih.split('-').map(Number) as [number, number, number];
  return approx ? `${dil('yaklaşık', 'around')} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]} ${y}`;
}

export type MoonSection = { readonly id: string; readonly baslik: string; readonly paragraflar: readonly string[] };
export type MoonEvent = MoonEventRaw & {
  readonly yerel: LocalStamp;
  /** Olay anındaki yaş (yıl). */
  readonly yas: number;
  readonly baslik: string; readonly kisa: string; readonly ayrinti: string;
  /** Ayrıntının başlıklı parçaları (anlam, gösterge, tema, açı dinamiği, duygusal anlam, fırsat, dikkat, kesinleşme, orb penceresi). */
  readonly detay: readonly EventDetail[];
  /** Olay türünün simgesi için sınıf ve gelişim dönemlerindeki önem (önem sırası; olasılık değildir). */
  readonly onem: number;
  readonly yaklasik: boolean;
};
export type EventDetail = { readonly etiket: string; readonly metin: string };
export type DevelopmentPeriod = {
  readonly bas: string; readonly bitis: string; readonly basMetin: string; readonly bitisMetin: string;
  /** Ana olayın kısa adı ve tarihi. */
  readonly ana: string;
  readonly olaylar: readonly string[];
  /** Dönemin Devam Eden Temaları: ana dönemden sonraki 365 gün içindeki, başka döneme girmeyen göstergeler. */
  readonly devamEden: readonly string[];
  readonly metin: string;
};
export type MoonAspectIn = MoonAspect & { readonly orbBas?: string | null; readonly orbBitis?: string | null };

export type MoonReadingInput = {
  readonly natal: NatalChart;
  readonly at: Date;
  readonly cycle: MoonCycle;
  readonly moon: ProgMoon;
  readonly state: ProgressedState;
  readonly aspects: readonly MoonAspectIn[];
  /** Ay burcunun yöneticisinin İP açıları (dispozitör analizi, K11). */
  readonly rulerAspects?: readonly ProgAspect[];
  /** Yorum için seçili tarihten sonraki olaylar (3 yıl). */
  readonly upcoming: readonly MoonEventRaw[];
  readonly rulerSystem: RulerSystem;
  readonly timeZone: string;
  readonly orb: number;
};

type Lib = AstroLibrary['ilerletilmisAy'];
type PointKey = keyof Lib['noktaAci'];
type AspKey = keyof Lib['aci'];
const hk = (n: number) => String(n) as keyof Lib['natalEv'];
const aspClass = (t: string): 'kavusum' | 'uyumlu' | 'gergin' => (t === 'conjunction' ? 'kavusum' : SOFT.has(t) ? 'uyumlu' : 'gergin');
const lower = (x: string) => (isEn() ? x.toLowerCase().replace(' (150°)', '') : x.toLocaleLowerCase('tr'));
const capFirst = (x: string) => x.replace(/^./, (c) => c.toLocaleUpperCase(dil('tr', 'en')));
/** "a, b ve c" */
const joinTr = (xs: readonly string[]) => isEn() ? listEn(xs) : (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}`);
/** Kısa listelerde "and" zinciri oluşmasın diye İngilizcede "or". */
const joinPair = (xs: readonly string[]) => (isEn() ? xs.join(' or ') : joinTr(xs));
const years = (a: string, b: string) => ((Date.parse(b) - Date.parse(a)) / DAY / 365.2422).toFixed(1).replace('.', dil(',', '.'));
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
export { words as wordCount };

/** K10: natal ve İP faz arasındaki mesafe (0–7) ve kombinasyon başlığı. */
export function phaseCombination(L: Lib, natal: Phase, ip: Phase): { readonly mesafe: number; readonly baslik: string; readonly metin: string } {
  const d = (PHASES.indexOf(ip) - PHASES.indexOf(natal) + 8) % 8;
  const A = L.fazAnahtar;
  const baslik = d === 0 ? capFirst(fill(L.kartBaslik.ayni, { ad: A[ip].ad })) : fill(L.kartBaslik.farkli, { natal: A[natal].ablatif, ip: A[ip].datif });
  const key = String(d) as keyof Lib['fazIliski'];
  const metin = fill(L.fazIliski[key], { natal: L.fazAd[natal], ip: L.fazAd[ip], natalEgilim: A[natal].natalEgilim, ipIstek: A[ip].ipIstek });
  return { mesafe: d, baslik, metin };
}

/** K11: bir gezegenin burçtaki temel asaleti; klasik (yönetim, yücelim, zarar, düşüş) ya da modern dış gezegen (yönetim, zarar). */
export function essentialDignity(planet: string, sign: Sign): { readonly tur: 'yonetim' | 'yucelim' | 'zarar' | 'dusus' | 'notr'; readonly sistem: 'klasik asalet' | 'modern yöneticilik' } {
  if (isClassical(planet)) {
    if (TRADITIONAL_RULER[sign] === planet) return { tur: 'yonetim', sistem: 'klasik asalet' };
    if (EXALTATION[planet] === sign) return { tur: 'yucelim', sistem: 'klasik asalet' };
    if (TRADITIONAL_RULER[opposite(sign)] === planet) return { tur: 'zarar', sistem: 'klasik asalet' };
    if (EXALTATION[planet] === opposite(sign)) return { tur: 'dusus', sistem: 'klasik asalet' };
    return { tur: 'notr', sistem: 'klasik asalet' };
  }
  if (MODERN_RULER[sign] === planet) return { tur: 'yonetim', sistem: 'modern yöneticilik' };
  if (MODERN_RULER[opposite(sign)] === planet) return { tur: 'zarar', sistem: 'modern yöneticilik' };
  return { tur: 'notr', sistem: 'modern yöneticilik' };
}

const pointName = (L: Lib, k: string) => L.gezegen[k as keyof Lib['gezegen']]?.ad ?? k;
const chartWord = (h: 'natal' | 'ilerletilmis' | undefined) => (h === 'natal' ? 'natal' : dil('ilerletilmiş', 'progressed'));
/** Asalet sisteminin ekrandaki adı (essentialDignity makine anahtarı döndürür). */
const dignitySystem = (s: 'klasik asalet' | 'modern yöneticilik') => dil(s, s === 'klasik asalet' ? 'traditional dignity' : 'modern rulership');
/** İngilizce açı öbeği: "square to your natal Mars", "conjunction with your progressed Venus". */
const aspectToEn = (L: Lib, a: { readonly type: string; readonly hedef: string; readonly hedefHarita?: 'natal' | 'ilerletilmis' | undefined }) =>
  `${lower(L.aci[a.type as AspKey]?.ad ?? a.type)} ${a.type === 'conjunction' ? 'with' : 'to'} your ${chartWord(a.hedefHarita)} ${pointName(L, a.hedef)}`;

/** K12: açı yorumu (nokta × açı türü × hedef haritası × durum). Ayrıntı listesi ve birleşik metin. */
export function aspectReading(L: Lib, a: { hedef: string; hedefHarita: 'natal' | 'ilerletilmis'; type: string; applying?: boolean | null; minor?: boolean }, extra: { pencere?: string | null } = {}): { readonly metin: string; readonly detay: EventDetail[] } {
  const n = L.noktaAci[a.hedef as PointKey];
  const g = L.gezegen[a.hedef as keyof Lib['gezegen']];
  const cls = aspClass(a.type);
  const ctx = fill(a.hedefHarita === 'natal' ? L.aciBaglam.natal : L.aciBaglam.ilerletilmis, { gezegen: g?.ad ?? a.hedef, tema: g?.tema ?? '' });
  const durum = a.applying === true ? L.aciBaglam.yaklasan : a.applying === false ? L.aciBaglam.uzaklasan : a.applying === null ? L.aciBaglam.tam : '';
  const detay: EventDetail[] = [
    { etiket: dil('Anlam', 'Meaning'), metin: n ? n[cls] : '' },
    { etiket: dil('Etkilenen gösterge', 'Indicator involved'), metin: ctx },
    { etiket: dil('Gezegen teması', 'Planetary theme'), metin: dil(`${capFirst(g?.tema ?? a.hedef)} temaları öne çıkar.`, `The focus is on ${g?.tema ?? a.hedef}.`) },
    { etiket: dil('Açı dinamiği', 'Aspect dynamics'), metin: L.aciDinamik[a.type as AspKey] + (a.minor ? ` ${L.aciBaglam.minor}` : '') },
    { etiket: dil('Duygusal anlam', 'Emotional meaning'), metin: n?.duygu ?? '' },
    { etiket: dil('Fırsat', 'Opportunity'), metin: n?.firsat ?? '' },
    { etiket: dil('Dikkat', 'Point to watch'), metin: n?.dikkat ?? '' },
  ].filter((x) => x.metin);
  if (durum) detay.push({ etiket: dil('Durum', 'Status'), metin: durum });
  if (extra.pencere) detay.push({ etiket: dil('Orb penceresi', 'Orb window'), metin: extra.pencere });
  return { metin: detay.map((x) => x.metin).join(' '), detay };
}

/** Olay başlığı, kısa açıklama ve ayrıntılı yorum (olay kartı ve takvim için). */
export function describeEvent(lib: AstroLibrary, ev: MoonEventRaw, natal: NatalChart, tz: string): MoonEvent {
  const L = lib.ilerletilmisAy;
  const approx = !natal.timeKnown;
  const yas = (Date.parse(ev.tarih) - Date.parse(natal.utc)) / DAY / TROPICAL_YEAR_DAYS;
  const yerel = localStamp(ev.tarih, tz);
  const base = { ...ev, yerel, yas, yaklasik: approx, onem: eventPriority(L, ev, null) };
  const kes: EventDetail = { etiket: dil('Kesinleşme', 'Exact'), metin: approx ? `${dateText(ev.tarih, tz, true)} ${dil('(doğum saati bilinmediği için yaklaşık)', '(approximate, because the birth time is unknown)')}` : `${dateText(ev.tarih, tz, false)}, ${yerel.saat} · ${yerel.etiket}` };
  const window = (): EventDetail | null => {
    if (approx || ev.orbBas === undefined) return null;
    if (ev.orbBas && ev.orbBitis) return { etiket: dil('Orb penceresi', 'Orb window'), metin: fill(L.aciBaglam.pencere, { bas: dateText(ev.orbBas, tz, false), bitis: dateText(ev.orbBitis, tz, false), tarih: dateText(ev.tarih, tz, false) }) };
    return { etiket: dil('Orb penceresi', 'Orb window'), metin: fill(L.aciBaglam.pencereAcik, { tarih: dateText(ev.tarih, tz, false) }) };
  };
  const done = (baslik: string, kisa: string, detay: EventDetail[]): MoonEvent => {
    const w = window();
    const all = [...detay, kes, ...(w ? [w] : [])].filter((x) => x.metin);
    return { ...base, baslik, kisa, detay: all, ayrinti: all.filter((x) => x !== kes).map((x) => x.metin).join(' ') };
  };
  switch (ev.tur) {
    case 'faz': {
      const f = L.ipFaz[ev.faz!], A = L.fazAnahtar[ev.faz!];
      const d: EventDetail[] = [
        { etiket: dil('Anlam', 'Meaning'), metin: `${f.gecis} ${f.ozet}` },
        { etiket: dil('Gelişim teması', 'Growth theme'), metin: fill(L.kalip.fazIstek!, { ipIstek: A.ipIstek, tema: lower(f.tema) }) },
        { etiket: dil('Güçlü yönler', 'Strengths'), metin: `${capFirst(f.guc)}.` },
        { etiket: dil('Dikkat', 'Point to watch'), metin: `${capFirst(f.golge)}.` },
      ];
      if (ev.birlesikAci) {
        const deg0 = PHASES.indexOf(ev.faz!) * 45;
        d.push({ etiket: dil('Güneş–Ay açısı', 'Sun–Moon aspect'), metin: fill(L.kalip.fazAciBirlesik!, { aciAd: lower(L.aci[ev.birlesikAci as AspKey].ad), derece: `${deg0}°` }) + ` ${L.aciDinamik[ev.birlesikAci as AspKey]}` });
      }
      return done(dil(`İlerletilmiş Ay ${L.fazAd[ev.faz!]} evresine giriyor`, `Your progressed Moon enters the ${L.fazAd[ev.faz!]} phase`), f.tema, d);
    }
    case 'burc': {
      const b = L.burc[ev.burc!];
      return done(dil(`İlerletilmiş Ay ${SIGN_TR[ev.burc!]} burcuna geçiyor${ev.yon === 'geri' ? ' (geri hareketle)' : ''}`, `Your progressed Moon enters ${SIGN_TR[ev.burc!]}${ev.yon === 'geri' ? ' (in retrograde motion)' : ''}`), `${dil('Duygusal ihtiyaç', 'Emotional need')}: ${b.ihtiyac}`, [
        { etiket: dil('Anlam', 'Meaning'), metin: b.gecis },
        { etiket: dil('Güçlü yönler', 'Strengths'), metin: `${capFirst(b.guc)}.` },
        { etiket: dil('Dikkat', 'Point to watch'), metin: `${capFirst(b.golge)}.` },
      ]);
    }
    case 'natal-ev': {
      const h = L.natalEv[hk(ev.ev!)];
      return done(dil(`İlerletilmiş Ay doğum haritanızın ${ev.ev}. evine geçiyor`, `Your progressed Moon enters the ${houseEn(ev.ev!)} of your birth chart`), h.alan, [
        { etiket: dil('Anlam', 'Meaning'), metin: L.evGecisi[hk(ev.ev!)] },
        { etiket: dil('Yaşam alanı', 'Area of life'), metin: capFirst(h.metin.replace(/^(?:İlerletilmiş Ay doğum haritanızın \d+\. evinde|Your progressed Moon is in the \d+\w+ house of your birth chart): /, '')) },
        { etiket: dil('Fırsat', 'Opportunity'), metin: `${capFirst(h.firsat)}.` },
        { etiket: dil('Dikkat', 'Point to watch'), metin: `${capFirst(h.zorluk)}.` },
      ]);
    }
    case 'ip-ev': {
      const k = hk(ev.ev!);
      return done(dil(`İlerletilmiş Ay, ilerletilmiş haritanın ${ev.ev}. evine geçiyor`, `Your progressed Moon enters the ${houseEn(ev.ev!)} of the progressed chart`), L.natalEv[k].alan, [
        { etiket: dil('Anlam', 'Meaning'), metin: L.evGecisi[k] },
        { etiket: dil('Gelişim alanı', 'Area of growth'), metin: L.ipEv[k] },
      ]);
    }
    case 'aci': {
      const a = L.aci[ev.aci as AspKey];
      const r = aspectReading(L, { hedef: ev.hedef!, hedefHarita: ev.hedefHarita!, type: ev.aci!, minor: !['conjunction', 'sextile', 'square', 'trine', 'opposition'].includes(ev.aci!) });
      return done(dil(`İlerletilmiş Ay – ${chartWord(ev.hedefHarita)} ${pointName(L, ev.hedef!)}: ${a?.ad ?? ev.aci} kesinleşiyor`, `Progressed Moon – ${chartWord(ev.hedefHarita)} ${pointName(L, ev.hedef!)}: the ${lower(a?.ad ?? ev.aci!)} becomes exact`), L.gezegen[ev.hedef as keyof Lib['gezegen']]?.tema ?? '', r.detay);
    }
  }
}

/** K14: olay listesi; aynı günlerde (≤ 2 gün) kesinleşen farklı olaylar birbirine bağlanır (silinmez). */
export function describeEvents(lib: AstroLibrary, events: readonly MoonEventRaw[], natal: NatalChart, tz: string): MoonEvent[] {
  const L = lib.ilerletilmisAy;
  const out = events.map((e) => describeEvent(lib, e, natal, tz));
  return out.map((e, i) => {
    const near = out.filter((x, j) => j !== i && Math.abs(Date.parse(x.tarih) - Date.parse(e.tarih)) <= 2 * DAY);
    if (!near.length) return e;
    const line: EventDetail = { etiket: dil('Bağlantılı göstergeler', 'Related indicators'), metin: fill(L.kalip.ayniGun!, { liste: near.map((x) => isEn() ? eventLabel(L, x) : lower(x.baslik.replace(/^İlerletilmiş Ay[,]? /, ''))).join('; ') }) };
    return { ...e, detay: [...e.detay, line], ayrinti: `${e.ayrinti} ${line.metin}` };
  });
}

/** K13: olayın gelişim dönemlerindeki önem sırası (oncelik). Ay burcunun yöneticisiyle açıya ek puan. Olasılık değildir. */
export function eventPriority(L: Lib, e: MoonEventRaw, rulerAtEvent: string | null): number {
  const O = L.oncelik;
  if (e.tur === 'faz') return O.faz[e.faz!];
  if (e.tur === 'burc') return O.burc;
  if (e.tur === 'natal-ev') return O['natal-ev'];
  if (e.tur === 'ip-ev') return O['ip-ev'];
  return (O.aci[e.aci!] ?? 0) + (O.hedef[e.hedef!] ?? 0) + (rulerAtEvent && e.hedef === rulerAtEvent ? O.yoneticiEk : 0);
}

const eventLabelEn = (L: Lib, e: MoonEventRaw) => e.tur === 'faz' ? `the progressed ${L.fazAd[e.faz!]} phase`
  : e.tur === 'burc' ? `the Moon’s entry into ${SIGN_TR[e.burc!]}`
  : e.tur === 'natal-ev' ? `the Moon’s entry into the ${houseEn(e.ev!)} of your birth chart`
  : e.tur === 'ip-ev' ? `the Moon’s entry into the ${houseEn(e.ev!)} of the progressed chart`
  : `the ${aspectToEn(L, { type: e.aci!, hedef: e.hedef!, hedefHarita: e.hedefHarita })}`;
const eventLabel = (L: Lib, e: MoonEventRaw) => isEn() ? eventLabelEn(L, e) : e.tur === 'faz' ? `İlerletilmiş ${L.fazAd[e.faz!]} evresi`
  : e.tur === 'burc' ? `Ay'ın ${SIGN_TR[e.burc!]} burcuna geçişi`
  : e.tur === 'natal-ev' ? `doğum haritanızın ${e.ev}. evine geçiş`
  : e.tur === 'ip-ev' ? `ilerletilmiş haritanın ${e.ev}. evine geçiş`
  : `${chartWord(e.hedefHarita)} ${pointName(L, e.hedef!)} ile ${lower(L.aci[e.aci as AspKey]?.ad ?? e.aci!)}`;
const eventTheme = (L: Lib, e: MoonEventRaw) => e.tur === 'faz' ? lower(L.ipFaz[e.faz!].tema)
  : e.tur === 'burc' ? L.burc[e.burc!].ihtiyac
  : e.tur === 'aci' ? (L.gezegen[e.hedef as keyof Lib['gezegen']]?.tema ?? e.hedef!)
  : L.evKisa[hk(e.ev!)];
const eventMeaning = (L: Lib, e: MoonEventRaw) => e.tur === 'faz' ? L.ipFaz[e.faz!].ozet
  : e.tur === 'burc' ? L.burc[e.burc!].gecis
  : e.tur === 'aci' ? (L.noktaAci[e.hedef as PointKey]?.[aspClass(e.aci!)] ?? '')
  : L.evGecisi[hk(e.ev!)];

/**
 * K13: gelişim dönemleri. Önem sırasına göre en yüksek ve eşiği (anaEsik) geçen kullanılmamış olay ana olaydır; ona ≤ 90 gün
 * uzaklıktaki kullanılmamış olaylar, toplam süre 90 günü aşmayacak biçimde en yakından başlayarak eklenir (zincirleme yok).
 * En az iki olay içeren gruplar dönemdir. Grubun bitişinden sonraki 365 gün içindeki gruplanmamış olaylar devam eden temalardır.
 */
export function developmentPeriods(lib: AstroLibrary, events: readonly MoonEventRaw[], natal: NatalChart, tz: string, moonSignNow?: Sign, rulerSystem: RulerSystem = 'modern'): DevelopmentPeriod[] {
  const L = lib.ilerletilmisAy, O = L.oncelik;
  const approx = !natal.timeKnown;
  const D = (iso: string) => dateText(iso, tz, approx);
  const W = O.pencereGun * DAY;
  const sorted = [...events].sort((x, y) => x.tarih.localeCompare(y.tarih));
  const signAt = (t: number): Sign | null => {
    let s: Sign | null = moonSignNow ?? null;
    for (const e of sorted) { if (Date.parse(e.tarih) > t) break; if (e.tur === 'burc') s = e.burc!; }
    return s;
  };
  const items = sorted.map((e) => {
    const t = Date.parse(e.tarih);
    const sg = signAt(t);
    const ruler = sg ? rulerOf(sg, rulerSystem) : null;
    return { e, t, sign: sg, ruler, score: eventPriority(L, e, ruler) };
  });
  const used = new Set<number>();
  const groups: Array<{ anchor: number; members: number[]; lo: number; hi: number }> = [];
  const order = items.map((_, i) => i).sort((i, j) => items[j]!.score - items[i]!.score || items[i]!.t - items[j]!.t);
  for (const ai of order) {
    const a = items[ai]!;
    if (used.has(ai) || a.score < O.anaEsik) continue;
    const cand = items.map((_, i) => i).filter((i) => i !== ai && !used.has(i) && Math.abs(items[i]!.t - a.t) <= W)
      .sort((i, j) => Math.abs(items[i]!.t - a.t) - Math.abs(items[j]!.t - a.t));
    const members = [ai]; let lo = a.t, hi = a.t;
    for (const c of cand) {
      const nlo = Math.min(lo, items[c]!.t), nhi = Math.max(hi, items[c]!.t);
      if (nhi - nlo <= W) { members.push(c); lo = nlo; hi = nhi; }
    }
    if (members.length < 2) continue;
    for (const m of members) used.add(m);
    groups.push({ anchor: ai, members: members.sort((x, y) => items[x]!.t - items[y]!.t), lo, hi });
  }
  groups.sort((x, y) => x.lo - y.lo);
  const devamUsed = new Set<number>();
  return groups.map((g, gi) => {
    const a = items[g.anchor]!;
    const next = groups[gi + 1]?.lo ?? Infinity;
    const label = (i: number) => `${D(items[i]!.e.tarih)} · ${eventLabel(L, items[i]!.e)}`;
    const others = g.members.filter((m) => m !== g.anchor);
    const after = others.filter((m) => items[m]!.t > a.t && items[m]!.e.tur !== 'aci' && items[m]!.e.tur !== 'faz');
    const withA = others.filter((m) => !after.includes(m));
    const parts = [fill(L.donem.ana, { tarih: D(a.e.tarih), olay: eventLabel(L, a.e), anlam: eventMeaning(L, a.e) })];
    if (withA.length) parts.push(fill(L.donem.eslik, { liste: withA.map(label).join('; ') }));
    // Örnek kombinasyon (talimat §18): faz ya da burç olayı + Ay burcunun yöneticisiyle açı aynı dönemde
    const rulerAsp = g.members.find((m) => items[m]!.e.tur === 'aci' && items[m]!.ruler && items[m]!.e.hedef === items[m]!.ruler);
    if (rulerAsp !== undefined && g.members.some((m) => items[m]!.e.tur === 'faz' || items[m]!.e.tur === 'burc')) {
      const r = items[rulerAsp]!;
      parts.push(fill(L.donem.yoneticiBag, { burc: SIGN_TR[r.sign!], yonetici: pointName(L, r.ruler!), aciAd: lower(L.aci[r.e.aci as AspKey].ad), tema: L.gezegen[r.ruler as keyof Lib['gezegen']]?.tema ?? '' }));
    }
    if (after.length) parts.push(fill(L.donem.ardindan, { liste: after.map(label).join('; ') }));
    const themes = [...new Set(g.members.map((m) => eventTheme(L, items[m]!.e)))];
    parts.push(fill(L.donem.sentez, { temalar: themes.slice(0, 5).join('; ') }), L.donem.not);
    const devam = items.map((_, i) => i).filter((i) => !used.has(i) && !devamUsed.has(i) && items[i]!.t > g.hi && items[i]!.t <= g.hi + O.devamGun * DAY && items[i]!.t < next).slice(0, 5);
    for (const i of devam) devamUsed.add(i);
    const devamEden = devam.map(label);
    if (devamEden.length) parts.push(fill(L.donem.devam, { liste: devam.map((i) => eventLabel(L, items[i]!.e)).join('; ') }));
    const bas = new Date(g.lo).toISOString(), bitis = new Date(g.hi).toISOString();
    return { bas, bitis, basMetin: D(bas), bitisMetin: D(bitis), ana: `${D(a.e.tarih)} · ${eventLabel(L, a.e)}`, olaylar: g.members.map(label), devamEden, metin: parts.join(' ') };
  });
}

/** İlerletilmiş Ay Analizi: on başlık, gelişim dönemleri, açı yorumları ve faz kombinasyonu. */
export function interpretProgressedMoon(lib: AstroLibrary, inp: MoonReadingInput): {
  readonly bolumler: readonly MoonSection[]; readonly donemler: readonly DevelopmentPeriod[]; readonly aciYorumlari: Readonly<Record<string, string>>;
  readonly aciDetaylari: Readonly<Record<string, readonly EventDetail[]>>;
  readonly kombinasyon: { readonly baslik: string; readonly metin: string; readonly mesafe: number };
  readonly kapanis: string;
} {
  const L = lib.ilerletilmisAy, K = L.kalip, G = L.genel;
  const tz = inp.timeZone, approx = !inp.natal.timeKnown;
  const c = inp.cycle, ip = c.ilerletilmis, nat = c.natal;
  const faz = ip.faz, fazInfo = L.ipFaz[faz];
  const sign = ip.ay.sign, signInfo = L.burc[sign];
  const D = (iso: string) => dateText(iso, tz, approx);
  const nextPhase = PHASES[(PHASES.indexOf(faz) + 1) % 8]!;
  const combo = phaseCombination(L, nat.faz, faz);

  // 10.1 İçinde Bulunduğunuz Yaşam Dönemi
  const p = c.mevcut.zamansalIlerleme;
  const asama = fill(p < 33.34 ? L.asama.erken : p < 66.67 ? L.asama.orta : L.asama.gec, { faz: L.fazAd[faz], sonraki: L.fazAd[nextPhase] });
  const s1 = [
    fill(K.donemBaslik!, { faz: L.fazAd[faz], aci: deg(ip.fazAcisi), bas: D(c.mevcut.bas), bitis: D(c.mevcut.bitis) }),
    fazInfo.metin,
    `${asama} ${fill(L.sentez.oran, { oran: Math.round(p) })} ${fill(L.sentez.acisal, { acisal: Math.round(c.acisalIlerleme) })}`,
    fill(K.donemSentez!, { fazTema: lower(fazInfo.tema), burc: SIGN_TR[sign], ihtiyac: signInfo.ihtiyac }),
  ];

  // 10.2 Natal Ay fazı ve mevcut gelişim süreci (K1, K10)
  const s2 = [
    isEn() ? `At your birth, the Sun was at ${deg(nat.gunes.degreeInSign)} ${SIGN_TR[nat.gunes.sign]} and the Moon was at ${deg(nat.ay.degreeInSign)} ${SIGN_TR[nat.ay.sign]}; your natal Sun–Moon phase angle is ${deg(nat.fazAcisi)} (${L.fazAd[nat.faz]}).` : `Doğumunuzda Güneş ${SIGN_TR[nat.gunes.sign]} ${deg(nat.gunes.degreeInSign)}, Ay ${SIGN_TR[nat.ay.sign]} ${deg(nat.ay.degreeInSign)} konumundaydı; natal Güneş–Ay faz açınız ${deg(nat.fazAcisi)} (${L.fazAd[nat.faz]}).`,
    L.natalFaz[nat.faz].metin,
    `${combo.baslik}: ${combo.metin}`,
    L.karsilastirma.not,
  ];

  // 10.3 Duygusal dünya (K3)
  const sunSign = ip.gunes.sign;
  const eS = ELEMENT[sunSign], eM = ELEMENT[sign];
  const rhythm = eS === eM || COMPLEMENT[eS] === eM;
  const s3 = [
    signInfo.duygusal,
    `${L.elementDuygu[eM]} ${L.nitelikDuygu[MODALITY[sign]]}`,
    fill(K.ipGunes!, { burc: SIGN_TR[sunSign], nitelik: lib.progressionText.burcNitelik[sunSign] }),
    isEn() && sunSign === sign ? `Your progressed Sun and progressed Moon are both in ${SIGN_TR[sign]} and move to the same rhythm; your will and your emotional needs tend to support each other.` : fill(rhythm ? K.gunesAyUyum! : K.gunesAyFark!, { gunes: SIGN_TR[sunSign], ay: SIGN_TR[sign] }),
  ];
  const natSign = nat.ay.sign;
  s3.push(fill(natSign === sign ? L.burcKarsilastirma.ayni : ELEMENT[natSign] === eM ? L.burcKarsilastirma.ayniElement : L.burcKarsilastirma.farkli, { burc: SIGN_TR[sign], natal: SIGN_TR[natSign], ip: SIGN_TR[sign] }));

  // 10.4 Yaşamınızda öne çıkan alanlar (natal ev) ve 10.5 Kişisel gelişim (İP ev, K4)
  const nEv = inp.moon.natalEv, iEv = inp.moon.ipEv;
  const s4: string[] = [];
  if (nEv) {
    const h = L.natalEv[hk(nEv)];
    s4.push(h.metin + (inp.moon.oncekiNatalEvGecisi ? ` ${fill(L.sentez.evGiris, { tarih: D(inp.moon.oncekiNatalEvGecisi) })}` : ''));
    s4.push(fill(L.sentez.fazEv, { faz: L.fazAd[faz], anahtar: L.fazAnahtar[faz].ad, evKisa: L.evKisa[hk(nEv)], ipIstek: L.fazAnahtar[faz].ipIstek }));
    s4.push(fill(L.sentez.burcEv, { burc: SIGN_TR[sign], ihtiyac: signInfo.ihtiyac }));
    s4.push(dil(`Bu alanda fırsat, ${h.firsat}; zorlayıcı olabilecek tema ise ${h.zorluk}.`, `The opportunity in this area lies in ${h.firsat}, while you may need to watch for ${h.zorluk}.`));
    if (inp.moon.oncekiNatalEvGecisi && inp.moon.sonrakiNatalEvGecisi) s4.push(fill(L.sentez.evSure, { yil: years(inp.moon.oncekiNatalEvGecisi, inp.moon.sonrakiNatalEvGecisi.tarih) }));
    if (inp.moon.sonrakiNatalEvGecisi) s4.push(isEn() ? fill('On {tarih}, the Moon enters the {ev} house of your birth chart; your focus may begin to shift toward {alan}.', { tarih: D(inp.moon.sonrakiNatalEvGecisi.tarih), ev: inp.moon.sonrakiNatalEvGecisi.ev, alan: L.evKisa[hk(inp.moon.sonrakiNatalEvGecisi.ev)] }) : `${D(inp.moon.sonrakiNatalEvGecisi.tarih)} tarihinde Ay doğum haritanızın ${inp.moon.sonrakiNatalEvGecisi.ev}. evine geçiyor; odak ${L.evKisa[hk(inp.moon.sonrakiNatalEvGecisi.ev)]} konularına kaymaya başlıyor.`);
  } else s4.push(K.evYok!);
  const s5: string[] = [];
  if (iEv) {
    s5.push(L.ipEv[hk(iEv)] + (inp.moon.oncekiIpEvGecisi ? ` ${fill(L.sentez.evGiris, { tarih: D(inp.moon.oncekiIpEvGecisi) })}` : ''));
    s5.push(L.ipEvDerin[hk(iEv)]);
    s5.push(fill(L.sentez.ipEvFaz, { faz: L.fazAd[faz], ipKisa: L.evKisa[hk(iEv)], anahtar: L.fazAnahtar[faz].ad }));
    if (inp.moon.oncekiIpEvGecisi && inp.moon.sonrakiIpEvGecisi) s5.push(fill(L.sentez.evSureIp, { yil: years(inp.moon.oncekiIpEvGecisi, inp.moon.sonrakiIpEvGecisi.tarih) }));
    if (iEv !== nEv) s5.push(fill(L.sentez.ipEvAlan, { firsat: L.natalEv[hk(iEv)].firsat, zorluk: L.natalEv[hk(iEv)].zorluk }));
    if (nEv) s5.push(nEv === iEv ? fill(L.alanCumle.ayni, { kisa: L.evKisa[hk(nEv)] }) : fill(L.alanCumle.farkli, { natalKisa: L.evKisa[hk(nEv)], ipKisa: L.evKisa[hk(iEv)] }));
    if (inp.moon.sonrakiIpEvGecisi) s5.push(isEn() ? fill('On {tarih}, the Moon enters the {ev} house of the progressed chart. {metin}', { tarih: D(inp.moon.sonrakiIpEvGecisi.tarih), ev: inp.moon.sonrakiIpEvGecisi.ev, metin: L.evGecisi[hk(inp.moon.sonrakiIpEvGecisi.ev)] }) : `${D(inp.moon.sonrakiIpEvGecisi.tarih)} tarihinde Ay ilerletilmiş haritanın ${inp.moon.sonrakiIpEvGecisi.ev}. evine geçiyor: ${L.evGecisi[hk(inp.moon.sonrakiIpEvGecisi.ev)]}`);
  } else s5.push(K.evYok!);

  // 10.6 Ay'ın yöneticisi ve astrolojik gücü (K6, K11)
  const ruler = rulerOf(sign, inp.rulerSystem);
  const sistemAd = isEn() && TRADITIONAL_RULER[sign] === MODERN_RULER[sign] ? 'traditional and modern rulership' : inp.rulerSystem === 'traditional' ? dil('klasik yöneticilik', 'traditional rulership') : dil('modern yöneticilik', 'modern rulership');
  const s6: string[] = [fill(K.yoneticiGiris!, { burc: SIGN_TR[sign], yonetici: L.gezegen[ruler].ad, sistem: sistemAd })];
  if (TRADITIONAL_RULER[sign] !== MODERN_RULER[sign]) {
    s6.push(fill(K.yoneticiModern!, { klasik: L.gezegen[TRADITIONAL_RULER[sign]].ad, modern: L.gezegen[MODERN_RULER[sign]].ad, secili: inp.rulerSystem === 'traditional' ? dil('klasik', 'traditional') : 'modern' }));
  }
  const dign = sign === 'cancer' ? 'yonetim' : sign === 'taurus' ? 'yucelim' : sign === 'capricorn' ? 'zarar' : sign === 'scorpio' ? 'dusus' : 'notr';
  s6.push(L.asalet[dign]);
  let rulerDignity: ReturnType<typeof essentialDignity> | null = null;
  let rulerSign: Sign | null = null;
  if (ruler !== 'moon') {
    const rp = inp.state.noktalar.find((x) => x.key === ruler);
    if (rp) {
      rulerSign = rp.sign;
      s6.push(fill(K.yoneticiKonum!, { yonetici: L.gezegen[ruler].ad, burc: SIGN_TR[rp.sign], ev: '', metin: L.yonetici[ruler] }));
      rulerDignity = essentialDignity(ruler, rp.sign);
      s6.push(fill(L.dispozitor[rulerDignity.tur], { gezegen: L.gezegen[ruler].ad, burc: SIGN_TR[rp.sign], sistem: dignitySystem(rulerDignity.sistem) }));
      if (rp.natalEv && rp.ipEv) s6.push(fill(L.dispozitor.ev, { natalEv: rp.natalEv, natalAlan: L.evKisa[hk(rp.natalEv)], ipEv: rp.ipEv, ipAlan: L.evKisa[hk(rp.ipEv)] }));
      else if (rp.natalEv) s6.push(fill(L.dispozitor.evNatal, { natalEv: rp.natalEv, natalAlan: L.evKisa[hk(rp.natalEv)] }));
    }
    const ra = (inp.rulerAspects ?? []).filter((x) => x.a !== 'moon' && (x.grup === 'ip-natal' || x.b !== 'moon'));
    s6.push(ra.length
      ? fill(L.dispozitor.acilar, { gezegen: L.gezegen[ruler].ad, liste: joinTr(ra.slice(0, 4).map((x) => { const o = x.a === ruler ? x.b : x.a; return `${dil('', 'your ')}${chartWord(x.grup === 'ip-natal' ? 'natal' : 'ilerletilmis')} ${isEn() ? pointName(L, o).replace(/ \([A-Z]+\)$/, '') : pointName(L, o)} (${lower(L.aci[x.type as AspKey]?.ad ?? x.type)})`; })) })
      : fill(L.dispozitor.aciYok, { gezegen: L.gezegen[ruler].ad }));
    const ma = inp.aspects.find((a) => a.hedef === ruler && a.hedefHarita === 'ilerletilmis');
    s6.push(ma ? fill(L.dispozitor.ayIliski, { gezegen: L.gezegen[ruler].ad, aciAd: lower(L.aci[ma.type as AspKey].ad), dinamik: L.aciDinamik[ma.type as AspKey] }) : fill(L.dispozitor.ayIliskiYok, { gezegen: L.gezegen[ruler].ad }));
    if (sign === 'capricorn' && rulerDignity && (rulerDignity.tur === 'yonetim' || rulerDignity.tur === 'yucelim')) s6.push(L.dispozitor.oglakOlumlu);
  } else {
    s6.push(L.yonetici.moon, L.sentez.ayKendi);
    if (nEv) s6.push(fill(L.sentez.ayDispozitorEv, { natalEv: nEv, natalAlan: L.evKisa[hk(nEv)], ipEk: iEv ? fill(L.sentez.ayDispozitorIp, { ipEv: iEv, ipAlan: L.evKisa[hk(iEv)] }) : '' }));
    if (inp.aspects.length) s6.push(fill(L.sentez.ayDispozitorAci, { liste: joinTr(inp.aspects.slice(0, 4).map((a) => isEn() ? `the ${aspectToEn(L, a)}` : `${chartWord(a.hedefHarita)} ${pointName(L, a.hedef)} ile ${lower(L.aci[a.type as AspKey].ad)}`)) }));
  }
  s6.push(L.asalet.not);

  // Açı yorumları (K12)
  const aciYorumlari: Record<string, string> = {};
  const aciDetaylari: Record<string, readonly EventDetail[]> = {};
  for (const a of inp.aspects) {
    const pencere = approx ? null : a.orbBas && a.orbBitis && a.kesinlesme.length ? windowText(L, a.orbBas, a.orbBitis, a.kesinlesme, D, inp.at) : a.kesinlesme.length ? fill(L.aciBaglam.pencereAcik, { tarih: joinTr(a.kesinlesme.map(D)) }) : null;
    const r = aspectReading(L, { hedef: a.hedef, hedefHarita: a.hedefHarita, type: a.type, applying: a.applying, minor: a.grubu === 'minör' }, { pencere });
    const key = `${a.grup}:${a.hedef}:${a.type}`;
    const head = isEn() ? `Your progressed Moon forms ${/^[aeiou]/.test(lower(L.aci[a.type as AspKey].ad)) ? 'an' : 'a'} ${aspectToEn(L, a)} (orb ${deg(a.orb)}).` : `İlerletilmiş Ay ${chartWord(a.hedefHarita)} ${pointName(L, a.hedef)} ile ${lower(L.aci[a.type as AspKey].ad)} açısı yapıyor (orb ${deg(a.orb)}).`;
    aciYorumlari[key] = `${head} ${r.metin}`;
    aciDetaylari[key] = r.detay;
  }

  // 10.7 Güçlü yönler ve 10.8 Dikkat (K2, K7, K12)
  const soft = inp.aspects.filter((a) => SOFT.has(a.type));
  const hard = inp.aspects.filter((a) => HARD.has(a.type));
  const conj = inp.aspects.filter((a) => a.type === 'conjunction');
  const s7 = [fill(K.gucSentez!, { fazGuc: fazInfo.guc, burcGuc: signInfo.guc, evFirsat: nEv ? (isEn() ? L.natalEv[hk(nEv)].firsat : capFirst(L.natalEv[hk(nEv)].firsat)) : dil('Faz ve burç', 'the themes of the phase and the sign') }), fazInfo.firsatCumle, signInfo.firsatCumle, L.elementGuc[eM],
    fill(L.sentez.gucBirlesim, { faz: L.fazAd[faz], anahtar: L.fazAnahtar[faz].ad, burc: SIGN_TR[sign], guc: signInfo.guc.split(',')[0]!.trim() }),
    fill(L.sentez.natalKaynak, { natalEgilim: L.fazAnahtar[nat.faz].natalEgilim })];
  for (const a of [...conj, ...soft].slice(0, 3)) s7.push(isEn() ? `${capFirst(aspectToEn(L, a))}: ${L.noktaAci[a.hedef as PointKey]?.firsat ?? ''}` : `${capFirst(chartWord(a.hedefHarita))} ${pointName(L, a.hedef)} ile ${lower(L.aci[a.type as AspKey].ad)}: ${L.noktaAci[a.hedef as PointKey]?.firsat ?? ''}`);
  if (!soft.length && !conj.length) s7.push(fill(K.uyumluYok!, { burc: SIGN_TR[sign], guc: signInfo.guc.split(',')[0]!.trim() }));
  const outward = OUTWARD.has(faz), activeSign = eM === 'ates' || eM === 'hava';
  const s8 = [
    fill(K.golgeSentez!, { fazGolge: fazInfo.golge, burcGolge: signInfo.golge }),
    fill(outward === activeSign ? K.uyum! : K.gerilim!, { fazTema: lower(fazInfo.tema), burc: SIGN_TR[sign], ihtiyac: signInfo.ihtiyac }),
    fazInfo.dikkatCumle, signInfo.dikkatCumle, L.elementDikkat[eM],
    fill(L.sentez.dikkatBirlesim, { faz: L.fazAd[faz], golge: fazInfo.golge.split(',')[0]!.trim(), burc: SIGN_TR[sign], golge2: signInfo.golge.split(',')[0]!.trim() }),
  ];
  for (const a of hard.slice(0, 3)) s8.push(isEn() ? `${capFirst(aspectToEn(L, a))}: ${L.noktaAci[a.hedef as PointKey]?.dikkat ?? ''}` : `${capFirst(chartWord(a.hedefHarita))} ${pointName(L, a.hedef)} ile ${lower(L.aci[a.type as AspKey].ad)}: ${L.noktaAci[a.hedef as PointKey]?.dikkat ?? ''}`);
  if (nEv) s8.push(`${dil('Ev konumunun gölge yönü', 'The challenging side of this house position')}: ${L.natalEv[hk(nEv)].zorluk}.`);

  // 10.9 Yaklaşan geçişler ve gelişim dönemleri (K13)
  const majors = inp.upcoming.filter((e) => e.tur !== 'aci');
  const s9: string[] = majors.length ? majors.map((e) => {
    const t = D(e.tarih);
    if (e.tur === 'faz') return fill(K.fazGecisSatir!, { tarih: t, metin: L.ipFaz[e.faz!].gecis });
    if (e.tur === 'burc') return fill(K.burcGecisSatir!, { tarih: t, metin: L.burc[e.burc!].gecis });
    return fill(K.evGecisSatir!, { tarih: t, harita: e.tur === 'natal-ev' ? dil('doğum haritanızın', 'your birth chart') : dil('ilerletilmiş haritanın', 'the progressed chart'), ev: e.ev!, metin: L.evGecisi[hk(e.ev!)] });
  }) : [K.gecisYok!];
  const donemler = developmentPeriods(lib, inp.upcoming, inp.natal, tz, sign, inp.rulerSystem);
  if (majors.length) s9.push(K.gecisNot!);
  if (donemler.length) s9.push(K.kumeYonlendirme!);

  // 10.10 Genel değerlendirme: diğer başlıklardaki cümleleri tekrarlamadan, kısa öbeklerle bütünleştirir (K9)
  const first = majors[0];
  const strongest = [...inp.aspects].sort((x, y) => (x.grubu === y.grubu ? x.orb - y.orb : x.grubu === 'majör' ? -1 : 1))[0];
  const ri = ruler !== 'moon' && rulerSign && rulerDignity ? fill(G.yonetici, { yonetici: L.gezegen[ruler].ad, burcAdi: SIGN_TR[rulerSign], asaletKisa: L.asaletKisa[rulerDignity.tur], tema: L.gezegen[ruler].tema }) : '';
  const s10 = [
    fill(G.giris, { ad: L.fazAd[faz], baslik: combo.baslik, ozet: fazInfo.ozet, asama: fill(G.asama, { oran: p < 33.34 ? dil('Evrenin başlarındasınız.', 'You are at the beginning of this phase.') : p < 66.67 ? dil('Evrenin ortalarındasınız.', 'You are around the middle of this phase.') : dil('Evrenin son bölümündesiniz.', 'You are in the final part of this phase.'), bitis: D(c.mevcut.bitis), sonraki: L.fazAd[nextPhase] }) }),
    fill(G.dongu, { bas: D(c.donguBaslangic), sonraki: D(c.sonrakiDonguBaslangic) }),
    fill(G.natal, { natal: L.fazAd[nat.faz], ozet: L.natalFaz[nat.faz].ozet }),
    fill(G.iliski, { natalAnahtar: L.fazAnahtar[nat.faz].ad, ipAnahtar: L.fazAnahtar[faz].ad, iliski: L.fazIliskiKisa[String(combo.mesafe) as keyof Lib['fazIliskiKisa']] }),
    fill(G.duygu, { burc: SIGN_TR[sign], ihtiyac: signInfo.ihtiyac, ritim: fill(rhythm ? G.ritimUyum : G.ritimFark, { gunes: SIGN_TR[sunSign] }) }),
    nEv ? fill(G.alan, { natalKisa: L.evKisa[hk(nEv)], ipEk: iEv && iEv !== nEv ? fill(G.alanIp, { ipKisa: L.evKisa[hk(iEv)] }) : '' }) : '',
    ri || (ruler === 'moon' ? G.yoneticiAy : ''),
    inp.moon.sonrakiBurcGecisi ? fill(G.burcGecis, { tarih: D(inp.moon.sonrakiBurcGecisi.tarih), burc: SIGN_TR[inp.moon.sonrakiBurcGecisi.burc], ihtiyac: L.burc[inp.moon.sonrakiBurcGecisi.burc].ihtiyac }) : '',
    strongest ? `${fill(G.aci, { hedefHarita: chartWord(strongest.hedefHarita), gezegen: pointName(L, strongest.hedef), aciAd: lower(L.aci[strongest.type as AspKey].ad), kisa: L.noktaAci[strongest.hedef as PointKey]?.duygu ?? '' })} ${L.aciDinamik[strongest.type as AspKey]}` : G.aciYok,
    first ? fill(G.gelecek, { tarih: D(first.tarih), olay: eventLabel(L, first) }) : '',
    donemler[0] ? fill(G.donem, { bas: donemler[0].basMetin, bitis: donemler[0].bitisMetin, ana: donemler[0].ana.replace(/^.* · /, ''), tema: eventTheme(L, inp.upcoming.find((e) => `${D(e.tarih)} · ${eventLabel(L, e)}` === donemler[0]!.ana) ?? inp.upcoming[0]!) }) : '',
    fill(G.sonraki, { sonraki: L.fazAd[nextPhase], ozet: L.ipFaz[nextPhase].ozet }),
    L.genelOneri[faz],
    fill(G.kapanis, { guc: joinPair([fazInfo.guc.split(',')[0]!.trim(), signInfo.guc.split(',')[0]!.trim()]), golge: joinPair([fazInfo.golge.split(',')[0]!.trim(), signInfo.golge.split(',')[0]!.trim()]) }),
  ].filter(Boolean).map((x) => x.replace(/\s+/g, ' ').trim());

  const bolumler: MoonSection[] = [
    { id: 'donem', baslik: dil('İçinde Bulunduğunuz Yaşam Dönemi', 'Your Current Period of Life'), paragraflar: s1 },
    { id: 'natal-faz', baslik: dil('Natal Ay Fazınız ve Mevcut Gelişim Süreciniz', 'Your Natal Moon Phase and Current Growth'), paragraflar: s2 },
    { id: 'duygusal', baslik: dil('Duygusal Dünyanız', 'Your Emotional World'), paragraflar: s3 },
    { id: 'alanlar', baslik: dil('Yaşamınızda Öne Çıkan Alanlar', 'Highlighted Areas of Your Life'), paragraflar: s4 },
    { id: 'gelisim', baslik: dil('Kişisel Gelişim Süreciniz', 'Your Personal Growth'), paragraflar: s5 },
    { id: 'yonetici', baslik: dil("Ay'ın Yöneticisi ve Astrolojik Gücü", 'The Moon’s Ruler and Its Astrological Strength'), paragraflar: s6 },
    { id: 'guc', baslik: dil('Güçlü Yönleriniz ve Gelişim Fırsatları', 'Your Strengths and Opportunities for Growth'), paragraflar: s7 },
    { id: 'dikkat', baslik: dil('Dikkat Edilmesi Gereken Konular', 'Points to Watch'), paragraflar: s8 },
    { id: 'gecisler', baslik: dil('Yaklaşan Astrolojik Geçişler', 'Upcoming Astrological Transitions'), paragraflar: s9 },
    { id: 'genel', baslik: dil('Genel Astrolojik Değerlendirme', 'Overall Astrological Assessment'), paragraflar: s10 },
  ];
  return { bolumler, donemler, aciYorumlari, aciDetaylari, kombinasyon: combo, kapanis: K.kapanis! };
}
