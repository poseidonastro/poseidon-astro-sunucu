import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import type { DailyPacket, DailyTransit, Lunation, SkyPacket, TimeBlock } from '../../astrology/daily-engine.ts';
import type { DailyContent } from '../../astrology/daily-personal.ts';
import { DAILY_ORB_POLICY } from '../../astrology/orb-policy.ts';
import { passPosition, type PassPosition } from '../../astrology/transit-analysis.ts';
import { EN_MONTHS, EN_PLANET, EN_SIGN, housesEn, listEn, ordinal, withThe } from '../../i18n/en.ts';
import { isEn, localized } from '../../i18n/locale.ts';
import { sadeTransit } from '../sade/sade.ts';
import { ek } from '../text/suffix.ts';

/**
 * Günlük Astroloji yorum katmanı (günlük astroloji geliştirme talimatı §3, §10–§21; K77-A ile kural tabanlı).
 *
 * Girdi yalnız gösterge paketidir (daily-engine.ts); metin hiçbir hesap yapmaz, yeni gösterge eklemez. Her madde ve her
 * Genel Özet cümlesi dayandığı gösterge kimliklerini `kaynak` alanında taşır (izlenebilirlik, §18). Denetim
 * (daily-check.ts) metindeki gezegen, açı, saat ve orb iddialarını bu kimliklerle karşılaştırır (§23).
 *
 * Yedi aşama (§3) şu sırayla uygulanır: natal yapı (ev, yönetici, harita yöneticisi bağlamı) → uzun vadeli transitler (B) →
 * günlük transitler (A, C) → gökyüzü olayları (lunasyonlar) → yaşam alanları (transit evi, hedef evi, yönetilen evler) →
 * sentez (destek / denge, aynı noktaya ya da alana gelen transitler) → Genel Özet (aynı cümleleri tekrar etmeden).
 */

const Text = z.string().min(3);
const Menu = z.object({ tema: Text, hedef: Text, ask: Text, kariyer: Text, para: Text, duygu: Text }).strict();
const YorumFile = z.object({
  aciklama: z.string(),
  gezegen: z.record(z.string(), Menu),
  nokta: z.record(z.string(), Text),
  aci: z.record(z.string(), z.object({ dinamik: Text, dinamikler: z.array(Text).min(3), fiil: Text }).strict()),
  aks: z.record(z.string(), Text),
  /** Genel Özet için kısa aks adı (uzun `aks` metni maddede geçtiği için özette kopya sayılır). */
  aksKisa: z.record(z.string(), Text),
  menuEvler: z.object({ ask: z.array(z.number()), kariyer: z.array(z.number()), para: z.array(z.number()), duygu: z.array(z.number()) }).strict(),
  bakis: z.object({ uyumlu: z.array(Text).min(2), zorlayici: z.array(Text).min(2), kavusum: z.array(Text).min(2) }).strict(),
  bakisMenu: z.record(z.enum(['ask', 'kariyer', 'para', 'duygu']), z.object({ uyumlu: z.array(Text).min(2), zorlayici: z.array(Text).min(2), kavusum: z.array(Text).min(2) }).strict()),
  uyari: Text,
}).strict();
export type DailyYorum = z.infer<typeof YorumFile>;
/** İki dilli: content/en/astro/gunluk-yorum.json üst düzey anahtarları Türkçenin yerine geçer (menuEvler gibi sayısal tablolar Türkçeden). */
export const loadDailyYorum = (): DailyYorum => {
  const tr = YorumFile.parse(JSON.parse(readFileSync(new URL('../../../content/astro/gunluk-yorum.json', import.meta.url), 'utf8')));
  const enUrl = new URL('../../../content/en/astro/gunluk-yorum.json', import.meta.url);
  if (!existsSync(enUrl)) return tr;
  return localized(tr, YorumFile.parse({ ...tr, ...(JSON.parse(readFileSync(enUrl, 'utf8')) as object) }));
};

export const DAILY_READING_VERSION = 'gunluk-yorum-3';

export const PLANET: Readonly<Record<string, string>> = {
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
};
export const POINT: Readonly<Record<string, string>> = {
  ...PLANET, ascendant: 'Yükselen (ASC)', midheaven: 'Tepe Noktası (MC)', descendant: 'Alçalan (DSC)', imumCoeli: 'Dip Noktası (IC)',
};
export const ASPECT: Readonly<Record<string, { ad: string; sembol: string }>> = {
  conjunction: { ad: 'Kavuşum', sembol: '☌' }, sextile: { ad: 'Altmışlık', sembol: '⚹' }, square: { ad: 'Kare', sembol: '□' },
  trine: { ad: 'Üçgen', sembol: '△' }, opposition: { ad: 'Karşıt', sembol: '☍' },
};
export const SIGN: Readonly<Record<string, string>> = {
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
};
/** İngilizce adlar; dışa açık Türkçe tablolar (PLANET, POINT, ASPECT, SIGN) başka modüllerde de kullanıldığı için değişmez. */
const POINT_EN: Readonly<Record<string, string>> = { ...EN_PLANET, ascendant: 'Ascendant (ASC)', midheaven: 'Midheaven (MC)', descendant: 'Descendant (DSC)', imumCoeli: 'Imum Coeli (IC)' };
const ASPECT_EN: Readonly<Record<string, { ad: string; sembol: string }>> = {
  conjunction: { ad: 'Conjunction', sembol: '☌' }, sextile: { ad: 'Sextile', sembol: '⚹' }, square: { ad: 'Square', sembol: '□' },
  trine: { ad: 'Trine', sembol: '△' }, opposition: { ad: 'Opposition', sembol: '☍' },
};
/** İstek diline göre adlar (günlük yorum ve denetim bunları kullanır). */
export const PLANET_L = localized<Readonly<Record<string, string>>>(PLANET, EN_PLANET);
export const POINT_L = localized<Readonly<Record<string, string>>>(POINT, POINT_EN);
export const ASPECT_L = localized<Readonly<Record<string, { ad: string; sembol: string }>>>(ASPECT, ASPECT_EN);
const SIGN_L = localized<Readonly<Record<string, string>>>(SIGN, EN_SIGN);
const VALENCE: Record<string, 'uyumlu' | 'zorlayici' | 'kavusum'> = { trine: 'uyumlu', sextile: 'uyumlu', square: 'zorlayici', opposition: 'zorlayici', conjunction: 'kavusum' };
const DURUM: Record<string, string> = { yaklasan: 'yaklaşan', kesinlesen: 'gün içinde kesinleşen', uzaklasan: 'uzaklaşan' };
const AXIS_POINT = new Set(['ascendant', 'midheaven', 'descendant', 'imumCoeli']);

/** Orb politikası notu istek dilinde (Türkçesi DAILY_ORB_POLICY.aciklama). */
export const dailyOrbNote = (): string => (isEn()
  ? 'In the daily reading, aspects within 1° count as a tight influence; aspects outside 1° but within 2.5° for Jupiter and Saturn, or within 2° for the other planets, count as a background influence. This is the method used by this app. It is not a universal rule, and orb values do not represent probabilities.'
  : DAILY_ORB_POLICY.aciklama);
export type Item = { readonly baslik: string; readonly metin: string; readonly kaynak: readonly string[]; readonly teknik?: string };
export type Summary = { readonly paragraflar: readonly string[]; readonly kaynak: readonly string[] } | null;
export type EffectCard = {
  readonly id: string; readonly baslik: string; readonly transit: string; readonly natal: string; readonly aci: string; readonly sembol: string;
  readonly orb: string; readonly durum: string; readonly retro: boolean; readonly vade: 'Kısa süreli' | 'Uzun vadeli' | 'Short-term' | 'Long-term';
  readonly kesinlesme: string | null; readonly alan: string | null; readonly neden: string; readonly yorum: string;
};

export function fmtOrb(o: number) {
  let total = Math.round(o * 60);
  if (o < 30 && total >= 30 * 60) total = 30 * 60 - 1;
  const d = Math.floor(total / 60);
  return `${d}°${String(total - d * 60).padStart(2, '0')}′`;
}
const BIR = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const ON = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli'];
/** 0–59 arası sayıların yazısı (Genel Özet'te rakam kullanılmaz). */
const SIRA = ['', 'birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci', 'altıncı', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu', 'on birinci', 'on ikinci'];
/** Ev sırası yazıyla (Genel Özet: "üçüncü ve dokuzuncu ev aksı", §20 örneğindeki gibi). */
export const evSira = (h: number) => (isEn() ? ordinal(h) : SIRA[h] ?? `${h}.`);
const ONES_EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS_EN = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
/** 0–59 İngilizce yazıyla ("twenty-one"). */
const sayiEn = (n: number) => (n >= 60 ? String(n) : n < 20 ? ONES_EN[n]! : `${TENS_EN[Math.floor(n / 10)]}${n % 10 ? `-${ONES_EN[n % 10]}` : ''}`);
export const sayi = (n: number) => (isEn() ? sayiEn(n) : n === 0 ? 'sıfır' : `${ON[Math.floor(n / 10)]}${n >= 10 && n % 10 ? ' ' : ''}${BIR[n % 10]}`.trim());
const wc = (t: string) => t.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
const joinTr = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs.at(-1)}`);
/**
 * Boşlukta Ay aralığı: seçilen günün dışına taşan uç "önceki gün" / "ertesi gün" ile belirtilir (burç denetimi 2:
 * "20:36–13:18" bitişin ertesi gün olduğunu söylemiyordu). Mobil `vocRange` (mobile/src/astro/labels.ts) ile aynı ifade.
 */
export function vocRange(v: { readonly start: string; readonly end: string }, date: string, tz: string): string {
  const at = (iso: string) => Temporal.Instant.from(iso).toZonedDateTimeISO(tz);
  const time = (iso: string) => at(iso).toPlainTime().toString().slice(0, 5);
  const day = (iso: string) => at(iso).toPlainDate().toString();
  if (isEn()) return `${day(v.start) < date ? `${time(v.start)} the previous day` : time(v.start)}–${day(v.end) > date ? `${time(v.end)} the next day` : time(v.end)}`;
  const from = day(v.start) < date ? `önceki gün ${time(v.start)}` : time(v.start);
  const to = day(v.end) > date ? `ertesi gün ${time(v.end)}` : time(v.end);
  return `${from}–${to}`;
}
/** Süre metni: "0 saat 7 dakika" değil "7 dakika"; tam saatte "2 saat" (burç denetimi 2). */
export function sureMetni(dk: number): string {
  const h = Math.floor(dk / 60), m = dk % 60;
  if (isEn()) { const H = `${h} hour${h === 1 ? '' : 's'}`, M = `${m} minute${m === 1 ? '' : 's'}`; return h && m ? `${H} ${M}` : h ? H : M; }
  return h && m ? `${h} saat ${m} dakika` : h ? `${h} saat` : `${m} dakika`;
}
/** "… temaları temasını" kurulmaz: ifade zaten "temaları" ile bitiyorsa yalnız ek alır. */
const temaEk = (t: string, e: 'nı' | 'yla') => (t.endsWith('temaları') ? `${t}${e}` : `${t} tema${e === 'nı' ? 'sını' : 'sıyla'}`);
/** İngilizce: cümle başı büyük harf, a/an. */
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const an = (t: string) => `${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${t}`;
const up = (t: string) => { const UP: Record<string, string> = { i: 'İ', ı: 'I', ç: 'Ç', ğ: 'Ğ', ö: 'Ö', ş: 'Ş', ü: 'Ü' }; return (UP[t[0]!] ?? t[0]!.toLocaleUpperCase('tr')) + t.slice(1); };

export function dailyReading(p: DailyPacket, Y: DailyYorum, base: Pick<DailyContent, 'evTema' | 'burcTema'>, opts: { readonly today: boolean }) {
  const en = isEn();
  const tz = p.saatDilimi;
  const hm = (isoUtc: string) => Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainTime().toString().slice(0, 5);
  const dmy = (isoUtc: string) => { const d = Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainDate(); return en ? `${d.day} ${EN_MONTHS[d.month - 1]} ${d.year}` : `${String(d.day).padStart(2, '0')}.${String(d.month).padStart(2, '0')}.${d.year}`; };
  const G = opts.today ? { gun: 'bugün', Gun: 'Bugün', gunun: 'bugünün' } : { gun: 'seçilen günde', Gun: 'Seçilen günde', gunun: 'seçilen günün' };
  const GE = opts.today ? { gun: 'today', Gun: 'Today', poss: 'today’s', Poss: 'Today’s' } : { gun: 'on the selected day', Gun: 'On the selected day', poss: 'the selected day’s', Poss: 'The selected day’s' };
  /** Gün dilimi (Genel Özet'te saat yerine; §20 örneğindeki "akşam gerçekleşen Dolunay" gibi). */
  const dilim = (isoUtc: string) => { const h = Number(hm(isoUtc).slice(0, 2)); if (en) return h < 6 ? 'during the night' : h < 12 ? 'in the morning' : h < 14 ? 'around midday' : h < 17 ? 'in the afternoon' : h < 22 ? 'in the evening' : 'late at night'; return h < 6 ? 'gece saatlerinde' : h < 12 ? 'sabah saatlerinde' : h < 14 ? 'öğle saatlerinde' : h < 17 ? 'öğleden sonra' : h < 22 ? 'akşam saatlerinde' : 'gece geç saatlerde'; };
  const seed = (key: string) => parseInt(createHash('sha256').update(`${p.tarih}|${key}`).digest('hex').slice(0, 8), 16);
  /**
   * Varyant seçimi: aynı kalıp ailesi (anahtarın ilk parçası) okuma içinde sırayla döner, başlangıç noktası tarihe göre
   * kayar. Dağılım eşit olur (kalıp bütçesi, denetim G5); aynı girdi aynı çıktıyı verir (deterministik).
   */
  const turns = new Map<string, number>();
  const pick = <T>(xs: readonly T[], key: string) => {
    const fam = key.split('|')[0]!;
    const n = turns.get(fam) ?? seed(fam);
    turns.set(fam, n + 1);
    return xs[n % xs.length]!;
  };
  /**
   * Kapanış ve öneri cümleleri (bakış, süre notu) bir okumada bir kez geçer (burç denetimi 06.12.2026: aynı öneri bir
   * çıktıda altı kez). Sıradaki varyant kullanılmışsa öteki denenir; hepsi kullanıldıysa cümle atlanır (null).
   */
  const usedOnce = new Set<string>();
  const once = (xs: readonly string[], key: string): string | null => {
    const first = pick(xs, key);
    const i0 = xs.indexOf(first);
    for (let n = 0; n < xs.length; n++) { const x = xs[(i0 + n) % xs.length]!; if (!usedOnce.has(x)) { usedOnce.add(x); return x; } }
    return null;
  };
  const Pn = (k: string) => PLANET_L[k] ?? k;
  const list = (xs: readonly string[]) => (en ? listEn(xs) : joinTr(xs));
  /** İngilizce: Sun ve Moon cümlede "the" alır. */
  const theP = (k: string) => withThe(Pn(k));
  const posP = (k: string) => `${theP(k)}’s`;
  const asp = (type: string) => ASPECT_L[type]!.ad.toLowerCase();
  const ordH = (h: number | string) => `${ordinal(Number(h))} house`;
  const SIGN = SIGN_L;
  const ASPECT = ASPECT_L;
  /** Açının dinamik öbeği, yere göre çeşitlenir: aynı ifade bir okumada sürekli tekrarlanmaz (denetim G5, §19). */
  const dyn = (type: string, key: string) => pick(Y.aci[type]!.dinamikler, `dyn-${type}|${key}`);
  const Nn = (k: string) => POINT_L[k] ?? k;
  const area = (h: number) => base.evTema[String(h)] ?? (en ? ordH(h) : `${h}. ev`);
  /**
   * Açının ikinci ucu. Gezegen kendi doğum konumuyla açı yapıyorsa "Satürn'ün Satürn ile" yazılmaz, "kendi doğum konumuyla"
   * yazılır; temalar da kendisiyle eşleştirilmez (burç denetimi 06.12.2026).
   */
  const self = (t: DailyTransit) => t.transiting === t.natal;
  /** İngilizce açı adı: "Mars’s square to your natal Venus" (denetim bu biçimi tanır). */
  const nmEn = (t: DailyTransit) => `${posP(t.transiting)} ${asp(t.type)} to ${self(t) ? 'its own natal position' : `your natal ${Nn(t.natal)}`}`;
  const ile = (t: DailyTransit, dh = false) => (self(t) ? (dh ? 'doğum haritanızdaki kendi konumuyla' : 'kendi doğum konumuyla') : `${dh ? 'doğum haritanızdaki ' : ''}${Nn(t.natal)} ile`);
  /** Ay aksı anahtarı (1-7 … 6-12) ve anlamı: her aks kendi metnini taşır (burç denetimi B5). */
  const axisKey = (aks: readonly number[]) => { const a = Math.min(...aks) <= 6 ? Math.min(...aks) : Math.max(...aks) - 6; return `${a}-${a + 6}`; };
  const T = p.transitler;
  const byId = new Map(T.map((t) => [t.id, t]));
  const houses = p.saatBiliniyor;

  // ---------- Transit anlatımı (§11 "transit yorumlarının yapısı") ----------
  const head = (t: DailyTransit) => `${Pn(t.transiting)}${t.retro ? ' (R)' : ''} ${ASPECT[t.type]!.sembol} ${Nn(t.natal)} · ${ASPECT[t.type]!.ad}`;
  /**
   * Gösterilen orb ve etiketi aynı değerden gelir (burç denetimi B2, 06.12.2026): Ay'da ve öğlende 1° dışında kalan hassas
   * açıda "gün içindeki en dar orb", ötekilerde öğle 12:00 orbu. Etiketsiz değer yalnız öğle orbudur (daily-check bunu denetler).
   */
  const dayMin = (t: DailyTransit) => t.transiting === 'moon' || (t.kapsam === 'hassas' && t.orbOgle > DAILY_ORB_POLICY.hassas);
  const orbPhrase = (t: DailyTransit) => (en ? (dayMin(t) ? `tightest orb of the day ${fmtOrb(t.orbEnKucuk)}` : `orb ${fmtOrb(t.orbOgle)}`) : dayMin(t) ? `gün içindeki en dar orb ${fmtOrb(t.orbEnKucuk)}` : `orb ${fmtOrb(t.orbOgle)}`);
  const noonMs = Date.parse(p.gun.ogle);
  /**
   * Açının evresi tek kaynaktan (burç denetimi B3): gün içi orb eğilimi (motorun `durum`u) + yavaş gezegende geçişin
   * hesaplanmış kesinleşme anları. "Yaklaşıyor" yalnız orb daralıyor ve ileride bir kesinleşme varsa (hızlı gezegende
   * geçiş taranmaz; orb daralması yeterli) söylenir; orb daralıp kesinleşme kalmadıysa "daralan", orb açılıp kesinleşme
   * ileride ise "acilan". Zamanlama, aşama, menü ve kart metinleri hep bu değerden yazılır.
   * Kesinleşmeler öğleyi içeren kesintisiz orb içi döneme göre sayılır (burç denetimi 2): arada orbun dışına çıkılan
   * sonraki bir dönemdeki kesinleşme bu dönemi "yaklaşan / kesinleşmeler arası" yapmaz; o aralık ayrıca yazılır.
   */
  type Faz = 'kesinlesen' | 'yaklasan' | 'daralan' | 'acilan' | 'uzaklasan';
  const posCache = new Map<string, PassPosition | null>();
  const pos = (t: DailyTransit): PassPosition | null => {
    if (!posCache.has(t.id)) posCache.set(t.id, t.gecis ? passPosition(t.gecis, noonMs) : null);
    return posCache.get(t.id)!;
  };
  const faz = (t: DailyTransit): Faz => {
    if (t.kesinlesmeler.length) return 'kesinlesen';
    const ps = pos(t);
    const ileride = ps ? ps.ileride.length > 0 : null;
    if (t.durum === 'yaklasan') return ileride === false ? 'daralan' : 'yaklasan';
    return ileride === true ? 'acilan' : 'uzaklasan';
  };
  const gecmisKesin = (t: DailyTransit) => (pos(t)?.gecmis.length ?? 0) > 0;
  /** Sonraki kesinleşme, arada orbun dışına çıkılan başka bir dönemde mi? */
  const sonrakiDonemde = (t: DailyTransit) => { const ps = pos(t); return !!(ps?.donem && ps.sonraki.length && !ps.ileride.length); };
  const durumAd = (t: DailyTransit) => {
    const f = faz(t);
    if (en) {
      return f === 'daralan' ? 'orb narrowing (no new exact hit in this pass)' : f === 'acilan' ? (gecmisKesin(t) ? 'between exact hits' : 'before exactness, orb temporarily widening')
        : f === 'yaklasan' && gecmisKesin(t) ? 'between exact hits, applying' : ({ yaklasan: 'applying', kesinlesen: 'becomes exact during the day', uzaklasan: 'separating' } as Record<string, string>)[f]!;
    }
    // Bu dönemde geride ve ileride kesinleşme varsa orb daralırken de "kesinleşmeler arası" (aşama cümlesiyle aynı)
    return f === 'daralan' ? 'orbu daralan (bu geçişte yeni kesinleşme yok)' : f === 'acilan' ? (gecmisKesin(t) ? 'kesinleşmeler arası' : 'kesinleşme öncesi, orbu geçici olarak açılan')
      : f === 'yaklasan' && gecmisKesin(t) ? 'kesinleşmeler arası, yaklaşan' : DURUM[f]!;
  };
  const timing = (t: DailyTransit) => (en ? timingEn(t) : timingTr(t));
  const timingEn = (t: DailyTransit) => {
    if (t.kesinlesmeler.length) return `the aspect becomes exact at ${t.kesinlesmeler.map(hm).join(' and ')}`;
    if (t.yaklasik) return 'because the birth time is unknown, the degree of the natal Moon is approximate, so no exact time is given for this aspect';
    if (t.hassasGiris && (t.transiting === 'moon' || t.orbOgle > DAILY_ORB_POLICY.hassas)) return `the aspect enters the tight orb (1°) at ${hm(t.hassasGiris)}; tightest orb of the day ${fmtOrb(t.orbEnKucuk)}`;
    if (t.hassasCikis && (t.transiting === 'moon' || t.orbOgle > DAILY_ORB_POLICY.hassas)) return `the aspect leaves the tight orb (1°) after ${hm(t.hassasCikis)}; tightest orb of the day ${fmtOrb(t.orbEnKucuk)}`;
    const sonra = sonrakiDonemde(t) ? `; ${gecmisKesin(t) ? 'a new exact aspect' : 'the exact aspect'} forms only after the orb moves outside the limit and back in` : '';
    switch (faz(t)) {
      case 'yaklasan': return `the aspect is approaching exactness (${orbPhrase(t)})`;
      case 'daralan': return sonra ? `the orb of the aspect is currently narrowing (${orbPhrase(t)}), but there is no ${gecmisKesin(t) ? 'new ' : ''}exact aspect in this orb period${sonra}` : `the orb of the aspect is currently narrowing (${orbPhrase(t)}), but no ${gecmisKesin(t) ? 'new ' : ''}exact aspect is calculated in this pass`;
      case 'acilan': return gecmisKesin(t) ? `the aspect is between two exact hits; the orb is currently widening (${orbPhrase(t)})` : `the aspect has not yet become exact; the orb is temporarily widening (${orbPhrase(t)})`;
      default: return (t.gecis && !gecmisKesin(t) ? `the orb of the aspect is widening (${orbPhrase(t)})` : `the aspect is moving past its exact point (${orbPhrase(t)})`) + sonra;
    }
  };
  const timingTr = (t: DailyTransit) => {
    if (t.kesinlesmeler.length) return `açı saat ${t.kesinlesmeler.map(hm).join(' ve ')} itibarıyla kesinleşiyor`;
    if (t.yaklasik) return 'doğum saati bilinmediği için doğum Ay\'ının derecesi yaklaşık; bu nedenle açıya kesinleşme saati verilmez';
    if (t.hassasGiris && (t.transiting === 'moon' || t.orbOgle > DAILY_ORB_POLICY.hassas)) return `açı saat ${hm(t.hassasGiris)} itibarıyla hassas orba (1°) giriyor; gün içindeki en dar orb ${fmtOrb(t.orbEnKucuk)}`;
    if (t.hassasCikis && (t.transiting === 'moon' || t.orbOgle > DAILY_ORB_POLICY.hassas)) return `açı saat ${hm(t.hassasCikis)} sonrasında hassas orbun (1°) dışına çıkıyor; gün içindeki en dar orb ${fmtOrb(t.orbEnKucuk)}`;
    const sonra = sonrakiDonemde(t) ? `; ${gecmisKesin(t) ? 'yeni bir ' : ''}tam açı ancak orb sınırın dışına çıkıp yeniden girdikten sonra oluşuyor` : '';
    switch (faz(t)) {
      case 'yaklasan': return `açı kesinleşmeye yaklaşıyor (${orbPhrase(t)})`;
      case 'daralan': return sonra ? `açının orbu şu sıralar daralıyor (${orbPhrase(t)}), ancak bu orb döneminde ${gecmisKesin(t) ? 'yeni bir ' : ''}kesinleşme yok${sonra}` : `açının orbu şu sıralar daralıyor (${orbPhrase(t)}), ancak bu geçişte ${gecmisKesin(t) ? 'yeni bir ' : ''}kesinleşme hesaplanmıyor`;
      case 'acilan': return gecmisKesin(t) ? `açı iki kesinleşme arasında; orb şu sıralar açılıyor (${orbPhrase(t)})` : `açı henüz kesinleşmedi; orb şu sıralar geçici olarak açılıyor (${orbPhrase(t)})`;
      default: return (t.gecis && !gecmisKesin(t) ? `açının orbu genişliyor (${orbPhrase(t)})` : `açı kesinleşme noktasını geride bırakıyor (${orbPhrase(t)})`) + sonra;
    }
  };
  // Teknik satırda tekrar yok (burç denetimi 2): gün içindeki en dar orb öğle orbuyla aynıysa ikinci kez yazılmaz; retro
  // bilgisi başlıktaki "(R)" ile zaten veriliyor.
  const technical = (t: DailyTransit) => (en ? [
    t.transiting === 'moon' ? `Tightest orb of the day ${fmtOrb(t.orbEnKucuk)}` : fmtOrb(t.orbEnKucuk) === fmtOrb(t.orbOgle) ? `Noon (12:00) orb ${fmtOrb(t.orbOgle)} (tightest of the day)` : `Noon (12:00) orb ${fmtOrb(t.orbOgle)} · tightest of the day ${fmtOrb(t.orbEnKucuk)}`, durumAd(t),
    t.kapsam === 'hassas' ? (t.transiting !== 'moon' && t.orbOgle <= DAILY_ORB_POLICY.hassas ? 'tight influence (within 1°)' : 'tight influence (enters 1° during the day)') : `background influence (${DAILY_ORB_POLICY.arkaPlan[t.transiting] ?? 1}° limit)`,
    t.vade === 'uzun' ? 'long-term' : 'short-term',
    houses && t.transitEv ? `${Pn(t.transiting)} in the ${ordH(t.transitEv)}` : null, houses && t.hedefEv ? `${Nn(t.natal)} in the ${ordH(t.hedefEv)}` : null,
  ] : [
    t.transiting === 'moon' ? `Gün içinde en dar orb ${fmtOrb(t.orbEnKucuk)}` : fmtOrb(t.orbEnKucuk) === fmtOrb(t.orbOgle) ? `Öğle 12:00 orbu ${fmtOrb(t.orbOgle)} (gün içinde en dar)` : `Öğle 12:00 orbu ${fmtOrb(t.orbOgle)} · gün içinde en dar ${fmtOrb(t.orbEnKucuk)}`, durumAd(t),
    t.kapsam === 'hassas' ? (t.transiting !== 'moon' && t.orbOgle <= DAILY_ORB_POLICY.hassas ? 'hassas etki (1° içinde)' : 'hassas etki (gün içinde 1° içine giriyor)') : `arka plan etkisi (${String(DAILY_ORB_POLICY.arkaPlan[t.transiting] ?? 1).replace('.', ',')}° sınırı)`,
    t.vade === 'uzun' ? 'uzun vadeli' : 'kısa süreli',
    houses && t.transitEv ? `${Pn(t.transiting)} ${t.transitEv}. evde` : null, houses && t.hedefEv ? `${Nn(t.natal)} ${t.hedefEv}. evde` : null,
  ]).filter(Boolean).join(' · ');
  /** Uzun süren etkinin ölçeği: her yerde aynı eşik (aynı açı bir yerde haftalar, başka yerde aylar olmaz). */
  const yayilan = (t: DailyTransit) => (en ? ((t.gecis?.sureGun ?? 0) > 60 ? 'months' : 'weeks') : (t.gecis?.sureGun ?? 0) > 60 ? 'aylara' : 'haftalara');
  const passText = (t: DailyTransit) => {
    const g = t.gecis;
    if (!g) return null;
    const o = en ? String(g.orb) : String(g.orb).replace('.', ',');
    // Geçmiş tarih geçmiş zamanla yazılır ("08.05.2026 tarihinde kesinleşti")
    const verb = (ats: readonly string[]) => pick(ats.every((x) => Date.parse(x) < noonMs - 43_200_000) ? (en ? ['became exact', 'was exact', 'reached its tightest point'] : ['kesinleşti', 'tam açıya ulaştı', 'en dar noktasına geldi']) : (en ? ['becomes exact', 'is exact', 'reaches its tightest point'] : ['kesinleşiyor', 'tam açıya ulaşıyor', 'en dar noktasına geliyor']), `passkesin|${t.id}`);
    const sayi = (n: number) => ({ 2: 'iki', 3: 'üç', 4: 'dört' } as Record<number, string>)[n] ?? String(n);
    /** Kesinleşme cümlesi: biri geride, biri ileride olan tarihler tek fiile bağlanmaz. */
    const kes = (ats: readonly string[], neden = ''): string => {
      const gecmis = ats.filter((x) => Date.parse(x) < noonMs - 43_200_000), ileri = ats.filter((x) => !gecmis.includes(x)), ex = ats.map((x) => dmy(x));
      if (en) {
        // İngilizcede neden öbeği fiilden sonra gelir ("became exact three times (…) because of retrograde motion")
        const why = neden ? ` ${neden}` : '';
        if (gecmis.length && ileri.length) return `${verb(gecmis)} on ${listEn(gecmis.map((x) => dmy(x)))} (and ${verb(ileri)} again on ${listEn(ileri.map((x) => dmy(x)))})${why}`;
        return ex.length > 1 ? `${verb(ats)} ${ex.length === 2 ? 'twice' : `${sayiEn(ex.length)} times`} (${listEn(ex)})${why}` : `${verb(ats)} on ${ex[0]}`;
      }
      if (gecmis.length && ileri.length) return `${neden}${joinTr(gecmis.map((x) => dmy(x)))} tarihinde ${verb(gecmis)}, ${joinTr(ileri.map((x) => dmy(x)))} tarihinde yeniden ${verb(ileri)}`;
      return ex.length > 1 ? `${neden}${sayi(ex.length)} kez ${verb(ats)} (${joinTr(ex)})` : `${ex[0]} tarihinde ${verb(ats)}`;
    };
    const parts: string[] = [];
    if (g.giris) parts.push(Date.parse(g.giris) <= noonMs ? pick(en ? [`began on ${dmy(g.giris)}`, `has been active since ${dmy(g.giris)}`, `has been running since ${dmy(g.giris)}`] : [`${dmy(g.giris)} tarihinde başladı`, `${dmy(g.giris)} itibarıyla etkin`, `${dmy(g.giris)} gününden beri sürüyor`], `passgiris|${t.id}`) : en ? `begins on ${dmy(g.giris)}` : `${dmy(g.giris)} tarihinde başlıyor`);
    if (g.donemler.length > 1) {
      // Geçiş birden çok orb içi dönemden oluşuyor (burç denetimi 2): kesinleşmeler dönemlerine göre, aradaki orb dışı
      // aralıklar tarihleriyle yazılır; okuyucu "yaklaşıyor" ile aylar sonraki tam açıyı birbirine bağlamaz.
      g.donemler.forEach((d, i) => {
        const ats = g.kesinler.filter((k) => k.at >= d.giris && k.at <= d.cikis).map((k) => k.at);
        if (ats.length) parts.push(kes(ats));
        const nx = g.donemler[i + 1];
        if (nx) parts.push(en ? `${Date.parse(nx.giris) <= noonMs ? 'stayed' : 'stays'} outside the ${o}° limit between ${dmy(d.cikis)} and ${dmy(nx.giris)}` : `${dmy(d.cikis)} ile ${dmy(nx.giris)} arasında ${o}° sınırının dışında ${Date.parse(nx.giris) <= noonMs ? 'kaldı' : 'kalıyor'}`);
      });
    } else {
      const ats = g.kesinler.map((k) => k.at);
      if (ats.length) parts.push(kes(ats, en ? pick(['because of retrograde motion', 'because of the retrograde cycle', 'as part of the retrograde cycle'], `passretro|${t.id}`) : `${pick(['retro hareket nedeniyle', 'gerileme döngüsü yüzünden', 'retro dönem içinde'], `passretro|${t.id}`)} `));
    }
    if (g.cikis) parts.push(pick(en ? [`leaves this orb on ${dmy(g.cikis)}`, `moves out of range on ${dmy(g.cikis)}`, `remains in effect until ${dmy(g.cikis)}`] : [`${dmy(g.cikis)} tarihinde bu orbun dışına çıkıyor`, `${dmy(g.cikis)} itibarıyla etki alanından ayrılıyor`, `etkisi ${dmy(g.cikis)} tarihine kadar sürüyor`], `passcikis|${t.id}`));
    if (!parts.length) return null;
    const span = yayilan(t);
    // Aşama cümlesi zamanlama cümlesiyle aynı evreden (faz) ve aynı orb içi dönemden yazılır; ikisi çelişmez (burç denetimi B3, 2)
    const f = faz(t);
    const ps = pos(t);
    const past = gecmisKesin(t), future = (ps?.ileride.length ?? 0) > 0, sonra = sonrakiDonemde(t);
    const asamaEn = f === 'kesinlesen' ? ''
      : past && future ? 'You are now in the phase between exact hits.'
        : future ? (g.asama === 'baslangic' ? 'You are now in the opening phase of this influence.' : 'You are now in the phase before exactness.')
          : past ? (sonra ? 'The exact hit of this orb period is behind you; the aspect becomes exact again after it comes back within orb.' : f === 'daralan' ? 'The last exact hit is behind you; the influence continues in the final part of this pass.' : 'You are now past the exact point, in the phase where the influence winds down.')
            : sonra ? 'No exact aspect forms in this orb period; exactness comes in the next period, after a stretch outside the orb.' : '';
    const asama = en ? asamaEn : f === 'kesinlesen' ? ''
      : past && future ? 'Şu an kesinleşmeler arasındaki aşamadasınız.'
        : future ? (g.asama === 'baslangic' ? 'Şu an etkinin başlangıç aşamasındasınız.' : 'Şu an kesinleşme öncesi aşamadasınız.')
          : past ? (sonra ? 'Bu dönemdeki kesinleşme geride kaldı; açı, orb yeniden girildiğinde bir kez daha kesinleşiyor.' : f === 'daralan' ? 'Son kesinleşme geride kaldı; etki bu geçişin son bölümünde sürüyor.' : 'Şu an kesinleşme sonrası, etkinin çözülme aşamasındasınız.')
            : sonra ? 'Bu orb döneminde tam açı oluşmuyor; kesinleşme, aradaki orb dışı aralıktan sonraki dönemde.' : '';
    const lead = pick(en ? [`Seen with a ${o}° orb, this connection`, `In terms of timing (${o}° orb), this aspect`, `With a background orb of ${o}°, this aspect`] : [`${o}° orb ile bakıldığında bu bağlantı`, `Zamanlama açısından (${o}° orb) bu açı`, `Arka plan orbu ${o}° alındığında bu süreç`], `pass|${t.id}`);
    const tail = pick(en ? [`it is not a one-day event but a process that unfolds over ${span}.`, `its influence extends over ${span}.`, `this is part of a timeline that stretches over ${span}.`] : [`tek günlük bir olay değil, ${span} yayılan bir süreç.`, `etkisi ${span} uzanıyor.`, `bu, ${span} yayılan bir zaman çizgisinin parçası.`], `passtail|${t.id}`);
    return `${lead} ${list(parts)}; ${tail} ${asama}`.trim();
  };
  const areaText = (t: DailyTransit) => {
    if (!houses || (!t.transitEv && !t.hedefEv)) return null;
    const bits: string[] = [];
    const v = pick([0, 1, 2], 'area');
    if (t.transitEv) bits.push(en ? (v === 1 ? `${theP(t.transiting)} is currently moving through your ${ordH(t.transitEv)}` : v === 2 ? `${theP(t.transiting)} is in the ${ordH(t.transitEv)} of your birth chart` : `${theP(t.transiting)} is moving through the ${ordH(t.transitEv)} of your birth chart`) : v === 1 ? `${Pn(t.transiting)} şu sıralar ${t.transitEv}. evinizde ilerliyor` : v === 2 ? `${Pn(t.transiting)} doğum haritanızın ${t.transitEv}. evinde bulunuyor` : `${Pn(t.transiting)} doğum haritanızın ${t.transitEv}. evinden geçiyor`);
    if (t.hedefEv && !AXIS_POINT.has(t.natal)) bits.push(en ? `${v === 1 ? `your natal ${Nn(t.natal)}, the point being aspected, is in your` : v === 2 ? `your natal ${Nn(t.natal)} sits in the` : `your natal ${Nn(t.natal)} is in the`} ${ordH(t.hedefEv)}${t.hedefYonettigi.length ? ` and rules your ${housesEn(t.hedefYonettigi)}` : ''}` : `${v === 1 ? 'açının hedefi olan' : v === 2 ? 'doğumdaki' : 'doğum haritanızdaki'} ${Nn(t.natal)} ${t.hedefEv}. evde${t.hedefYonettigi.length ? ` ve ${joinTr(t.hedefYonettigi.map((h) => `${h}.`))} evin yöneticisi` : ''}`);
    const rh = joinTr(t.transitYonettigi.map((h) => `${h}.`));
    const rhE = en ? housesEn(t.transitYonettigi) : '';
    const ruled = t.transitYonettigi.length && t.transiting !== 'moon' ? ` ${pick(en ? [`${cap(theP(t.transiting))} also rules your ${rhE}.`, `In your chart, ${theP(t.transiting)} is also the ruler of your ${rhE}.`, `Through the ${rhE} it rules, ${theP(t.transiting)} also connects to this theme.`] : [`${Pn(t.transiting)} ayrıca haritanızda ${rh} evi yönetiyor.`, `Haritanızda ${rh} evin yöneticisi de ${Pn(t.transiting)}.`, `${Pn(t.transiting)}, yönettiği ${rh} ev üzerinden de bu temaya bağlanıyor.`], `ruled|${t.id}`)}` : '';
    const LINK = en ? ['So the connection runs from {a} to {b}.', 'In this way, the aspect ties {a} to {b} within a single theme.', 'The topic builds a bridge from {a} to {b}.'] : ['Bu nedenle bağlantı, {a} ile {b} arasında kuruluyor.', 'Böylece {a} ile {b} aynı temada buluşuyor.', 'Konu, {a} ile {b} arasında bir köprü kuruyor.'];
    const link = t.transitEv && t.hedefEv && t.transitEv !== t.hedefEv ? ` ${pick(LINK, `link|${t.id}`).replace('{a}', area(t.transitEv)).replace('{b}', area(t.hedefEv))}` : t.transitEv ? (en ? ` The theme may be felt most strongly around ${area(t.transitEv)}.` : ` Konu en çok ${area(t.transitEv)} alanında hissedilebilir.`) : '';
    return en ? `${cap(listEn(bits))}.${ruled}${link}` : `${up(joinTr(bits))}.${ruled}${link}`;
  };
  let relCount = 0;
  const related = (t: DailyTransit) => {
    const o = T.find((u) => u !== t && active(u) && u.transiting !== t.transiting && Y.gezegen[u.transiting]!.hedef !== Y.gezegen[t.transiting]!.hedef && u.kapsam === 'hassas' && (u.natal === t.natal || (houses && u.yasamAlanlari.some((h) => t.yasamAlanlari.includes(h)))) && VALENCE[u.type] !== VALENCE[t.type] && VALENCE[u.type] !== 'kavusum' && VALENCE[t.type] !== 'kavusum');
    if (!o || relCount >= 2) return null;
    relCount++;
    if (relCount === 2) return { id: o.id, text: en ? `Another way to understand this theme is to consider it alongside ${nmEn(o)}, which ${VALENCE[o.type] === 'uyumlu' ? 'offers support' : 'calls for adjustment'}.` : `Bu tema, ${ek(Pn(o.transiting), 'genitive')} ${ile(o)} ${ASPECT[o.type]!.ad.toLocaleLowerCase('tr')} açısıyla birlikte düşünüldüğünde ${VALENCE[o.type] === 'uyumlu' ? 'destek bulan' : 'ayarlama isteyen'} bir başka yöne de açılıyor.` };
    return { id: o.id, text: en ? `${cap(nmEn(o))}, which touches the same area, is another ${VALENCE[o.type] === 'uyumlu' ? 'supportive' : 'challenging'} indicator; taken together, the two suggest consciously balancing ${Y.gezegen[t.transiting]!.hedef} with ${Y.gezegen[o.transiting]!.hedef}.` : `Aynı alana dokunan ${ek(Pn(o.transiting), 'genitive')} ${ile(o)} ${ASPECT[o.type]!.ad.toLocaleLowerCase('tr')} açısı ${VALENCE[o.type] === 'uyumlu' ? 'destekleyici' : 'dengeleme isteyen'} bir başka gösterge; ikisi birlikte, ${Y.gezegen[t.transiting]!.hedef} ile ${Y.gezegen[o.transiting]!.hedef} arasında bilinçli bir denge kurmayı düşündürüyor.` };
  };
  /**
   * Yaşam alanı menülerinde aynı transit, Günlük Kişisel Yorum'daki metnin kısaltılmış kopyası olmaz (§26): menünün kendi
   * açılışı, menüye özgü anlam, yalnız o menünün evleriyle kurulan bağ, kısa süre notu ve menüye özgü bakış cümlesi.
   */
  const MENU_AD: Record<string, string> = { ask: 'İlişkiler', kariyer: 'Kariyer', para: 'Maddi konular', duygu: 'Duygusal açıdan' };
  // Menü anlam cümlesi okuma içinde sırayla döner (eşit dağılım; kalıp bütçesi, denetim G5)
  let s2mCount = 0;
  const menuItem = (t: DailyTransit, menu: 'ask' | 'kariyer' | 'para' | 'duygu'): Item => {
    const g = Y.gezegen[t.transiting]!;
    const cls = VALENCE[t.type]!;
    const lead = en ? ({ ask: 'In relationships', kariyer: 'In your career', para: 'In material matters', duygu: 'Emotionally' } as const)[menu] : menu === 'duygu' ? 'Duygusal açıdan' : `${MENU_AD[menu]} açısından`;
    const whenEn = t.kesinlesmeler.length ? `which becomes exact at ${t.kesinlesmeler.map(hm).join(' and ')}` : faz(t) === 'yaklasan' ? 'which is approaching exactness' : 'which remains in effect';
    const when = t.kesinlesmeler.length ? `saat ${t.kesinlesmeler.map(hm).join(' ve ')} itibarıyla kesinleşen` : faz(t) === 'yaklasan' ? 'kesinleşmeye yaklaşan' : 'etkisini sürdüren';
    const orbTxt = t.transiting === 'moon' || t.kesinlesmeler.length ? '' : ` (${orbPhrase(t)})`;
    const asp = en ? ASPECT[t.type]!.ad.toLowerCase() : ASPECT[t.type]!.ad.toLocaleLowerCase('tr');
    const S1 = en ? [
      `${lead}, ${self(t) ? nmEn(t) : `the ${asp} between ${theP(t.transiting)} and your natal ${Nn(t.natal)}`}, ${whenEn}, stands out${orbTxt}.`,
      `${lead}, one notable indicator is ${nmEn(t)}, ${whenEn}${orbTxt}.`,
      `${self(t) ? cap(nmEn(t)) : `${cap(theP(t.transiting))}’s ${asp} to your natal ${Nn(t.natal)}`}, ${whenEn}, is a meaningful indicator ${({ ask: 'for relationships', kariyer: 'for your career', para: 'for material matters', duygu: 'for your emotional life' } as const)[menu]}${orbTxt}.`,
    ] : [
      `${lead} ${when} ${ek(Pn(t.transiting), 'genitive')} ${ile(t, true)} ${asp} açısı öne çıkıyor${orbTxt}.`,
      `${lead} dikkat çeken göstergelerden biri, ${when} ${ek(Pn(t.transiting), 'genitive')} ${ile(t)} ${asp} açısı${orbTxt}.`,
      `${up(when)} ${self(t) ? `${ek(Pn(t.transiting), 'genitive')} kendi doğum konumuyla` : `${Pn(t.transiting)}–${Nn(t.natal)}`} ${asp} açısı ${lead.toLocaleLowerCase('tr')} anlamlı bir gösterge${orbTxt}.`,
    ];
    const s1 = pick(S1, `s1|${t.id}|${menu}`);
    const s2 = t.transiting === t.natal
      ? pick(en ? [`${cap(posP(t.transiting))} aspect to its own natal position can be seen as a turning point in its cycle around ${g[menu]}.`, `Here the planet forms an aspect to its own natal position, and ${g[menu]} may come up again in this cycle.`, `This point in ${posP(t.transiting)} own cycle may offer an opportunity to reassess ${g[menu]}.`] : [`${up(ek(Pn(t.transiting), 'genitive'))} doğumdaki kendi konumuyla kurduğu bu açı, ${g[menu]} temasında bir döngü noktası olarak düşünülebilir.`, (t.type === 'conjunction' ? `Gezegen burada kendi doğum konumuna dönüyor; ${g[menu]} bu döngüde yeniden gündeme gelebilir.` : `Gezegen burada kendi doğum konumuyla açı kuruyor; ${g[menu]} bu döngüde yeniden gündeme gelebilir.`), `Bu, ${ek(Pn(t.transiting), 'genitive')} kendi döngüsündeki bir eşik; ${g[menu]} açısından kısa bir yeniden değerlendirme anı.`], `oz|${t.id}|${menu}`)
      : (en ? [
        `This aspect links ${g[menu]} with ${Y.nokta[t.natal]}; it can be read as ${dyn(t.type, `${t.id}|${menu}`)}.`,
        `Here the aspect brings ${g[menu]} into contact with ${Y.nokta[t.natal]}; the picture that emerges is ${dyn(t.type, `${t.id}|${menu}`)}.`,
        `With ${Y.nokta[t.natal]} on one side and ${g[menu]} on the other, ${dyn(t.type, `${t.id}|${menu}`)} may come to the fore.`,
        `This aspect ties ${g[menu]} to ${Y.nokta[t.natal]}; this can be read as ${dyn(t.type, `${t.id}|${menu}`)}.`,
        `Here the aspect touches ${Y.nokta[t.natal]} as well as ${g[menu]}; this contact can be interpreted as ${dyn(t.type, `${t.id}|${menu}`)}.`,
      ] : [
        `Bu açı, ${g[menu]} ile ${Y.nokta[t.natal]} arasında ${dyn(t.type, `${t.id}|${menu}`)} olarak düşünülebilir.`,
        `${up(g[menu])} burada ${Y.nokta[t.natal]} ile buluşuyor; ortaya çıkan tablo ${dyn(t.type, `${t.id}|${menu}`)}.`,
        `${up(Y.nokta[t.natal]!)} ile ${g[menu]} arasında ${dyn(t.type, `${t.id}|${menu}`)} öne çıkabilir.`,
        `${up(g[menu])} ile ${Y.nokta[t.natal]} bu açıda bir araya geliyor; bu, ${dyn(t.type, `${t.id}|${menu}`)} olarak okunabilir.`,
        `Burada ${Y.nokta[t.natal]}, ${temaEk(g[menu], 'yla')} temas ediyor; bu temas ${dyn(t.type, `${t.id}|${menu}`)} biçiminde yorumlanabilir.`,
      ])[(s2mCount++) % 5]!;
    const mh = Y.menuEvler[menu];
    const hit = houses ? t.yasamAlanlari.filter((h) => mh.includes(h)) : [];
    const evs = en ? listEn(hit.map((h) => `your ${ordH(h)} (${area(h)})`)) : joinTr(hit.map((h) => `${h}. evinizi (${area(h)})`));
    const S3 = en ? [`Among the houses linked to this area, the connection directly concerns ${evs}.`, `Among this area’s houses, the aspect highlights ${evs}.`, `In this area, the aspect affects ${evs} the most.`] : [`Bağlantı bu alanın evlerinden ${evs} doğrudan ilgilendiriyor.`, `Açı, bu alanın evlerinden ${evs} öne çıkarıyor.`, `Bu alanda açı en çok ${evs} etkiliyor.`];
    const s3 = hit.length ? pick(S3, `s3|${t.id}|${menu}`) : null;
    const S4: Record<string, readonly string[]> = en ? {
      ay: ['This is a brief emphasis spread over a few hours of the day.', 'Because the Moon moves on within a few hours, the effect fades during the day.', 'This short-lived contact may color only part of the day.'],
      uzun: ['Since this is a long-term process, watching how it develops may be more realistic than expecting quick results in this area.', `Because this influence extends over ${yayilan(t)}, change in this area may be noticed step by step.`, 'This process is not limited to a single day; it can be followed as a theme that matures over time.', 'The effects of this slow-moving planetary influence may become noticeable gradually rather than within a few days.', 'Rather than rushing this theme, it may help to let the process unfold at its own pace.'],
      kisa: ['This is a short-lived emphasis that fades within a few days.', 'Because the planet moves quickly, this theme may fade within a few days.', 'This can be read as a brief, passing emphasis.'],
    } : {
      ay: ['Bu, günün birkaç saatine yayılan kısa bir vurgudur.', 'Ay birkaç saat içinde ilerlediği için etki gün içinde çözülür.', 'Kısa süreli bir temas; günün yalnız bir bölümünü renklendirir.'],
      uzun: ['Uzun vadeli bir süreç olduğu için bu alanda hızlı sonuç beklemek yerine gelişimi izlemek daha gerçekçi olabilir.', `${up(yayilan(t))} yayılan bir etki olduğundan bu alandaki değişim adım adım fark edilebilir.`, 'Bu süreç bir günle sınırlı değil; zaman içinde olgunlaşan bir tema olarak izlenebilir.', 'Yavaş ilerleyen bir gezegen etkisi; sonuçları günler içinde değil, zamanla fark edilebilir.', 'Bu temada acele etmek yerine sürecin kendi temposunda gelişmesine alan tanımak yararlı olabilir.'],
      kisa: ['Etki birkaç gün içinde çözülen kısa süreli bir vurgudur.', 'Hızlı bir gezegen hareketi olduğu için tema birkaç gün içinde geride kalır.', 'Bu, kısa süreli ve geçici bir vurgu olarak okunabilir.'],
    };
    const s4 = t.yaklasik ? once(en ? ['Because the birth time is unknown, this aspect is described only as a general theme.'] : ['Doğum saati bilinmediği için bu açı yalnız genel bir tema olarak anlatılır.'], 'yaklasik') : once(S4[t.transiting === 'moon' ? 'ay' : t.vade]!, `s4|${t.id}|${menu}`);
    const s5 = once(Y.bakisMenu[menu]![cls], `bm|${t.id}|${menu}`);
    return { baslik: head(t), metin: [s1, s2, s3, s4, s5].filter(Boolean).join(' '), kaynak: [t.id], teknik: technical(t) };
  };
  const transitItem = (t: DailyTransit, menu: 'genel' | 'ask' | 'kariyer' | 'para' | 'duygu'): Item => {
    if (menu !== 'genel') return menuItem(t, menu);
    const g = Y.gezegen[t.transiting]!;
    const focus = menu === 'genel' ? g.tema : g[menu];
    const cls = VALENCE[t.type]!;
    const OPEN = en ? [
      'Among the current planetary movements, {P} {fiil} with your natal {N}; {zaman}.',
      '{TP} {fiil} with your natal {N}; {zaman}.',
      '{P} {fiil} with your natal {N} these days; {zaman}.',
    ] : [
      'Güncel gezegen hareketlerinden {P}, doğum haritanızdaki {N} ile {fiil}; {zaman}.',
      'Transit {P}, doğum haritanızdaki {N} ile {fiil}; {zaman}.',
      '{P} şu sıralar doğum haritanızdaki {N} ile {fiil}; {zaman}.',
    ];
    const MEAN = en ? [
      'This can be read as {dinamik}, linking {odak} with {nokta}.',
      'This influence may bring {dinamik} into focus, linking {odak} with {nokta}.',
      'The aspect carries the meaning of {dinamik}, linking {odak} with {nokta}.',
    ] : [
      'Bu, {odak} ile {nokta} arasında {dinamik} olarak okunabilir.',
      'Bu etkide {odak} ile {nokta} arasında {dinamik} öne çıkabilir.',
      'Açı, {odak} ile {nokta} arasında {dinamik} anlamı taşıyor.',
    ];
    const s1 = (en ? (x: string) => cap(x.replace('{P}', theP(t.transiting)).replace('{TP}', ['sun', 'moon'].includes(t.transiting) ? `the transiting ${Pn(t.transiting)}` : `transiting ${Pn(t.transiting)}`)) : (x: string) => x.replace('{P}', Pn(t.transiting)))(pick(OPEN, `open|${t.id}|${menu}`)).replace('{N}', Nn(t.natal)).replace('{fiil}', Y.aci[t.type]!.fiil).replace('{zaman}', timing(t));
    const s2 = t.transiting === t.natal
      ? pick(en ? [`${cap(posP(t.transiting))} aspect to its own position in your birth chart can be read as a turning point in the theme of ${Y.nokta[t.natal]}.`, `Because the planet is aspecting its own natal position, this can be read as a turning point for ${Y.nokta[t.natal]}.`, `At this point in the planet’s cycle, ${Y.nokta[t.natal]} may come into focus again.`] : [`${up(ek(Pn(t.transiting), 'genitive'))} doğum haritanızdaki kendi konumuyla kurduğu bu açı, ${Y.nokta[t.natal]} temasında bir döngü noktası olarak okunabilir.`, `Gezegen kendi doğum konumuyla açı yaptığı için bu, ${Y.nokta[t.natal]} temasında bir dönüm anı gibi okunabilir.`, `Bu kendi döngüsüne dönen bir hareket; ${Y.nokta[t.natal]} bu sırada yeniden öne çıkabilir.`], `ozg|${t.id}`)
      : pick(MEAN, `mean|${t.id}|${menu}`).replace('{odak}', focus).replace('{nokta}', Y.nokta[t.natal]!).replace('{dinamik}', dyn(t.type, `${t.id}|${menu}`));
    const MOONV = en ? ['Because the Moon moves quickly, this is an emphasis lasting a few hours.', 'Because the Moon moves away from this aspect within a few hours, the effect is short-lived.', 'This is a brief contact that colors only certain hours of the day.'] : ['Ay hızlı hareket ettiği için bu, birkaç saatlik bir vurgudur.', 'Ay birkaç saat içinde bu açıdan uzaklaştığı için etki kısa sürelidir.', 'Bu, günün yalnız belirli saatlerine renk katan kısa bir temastır.'];
    const s3 = t.transiting === 'moon' ? once(MOONV, `moonv|${t.id}|${menu}`) : passText(t) ?? (t.vade === 'kisa' ? once(en ? ['Because this is an aspect from a fast-moving planet, the effect fades within a few days.', 'This transit may last only a few days.', 'Because the planet moves quickly, this emphasis covers only a few days.'] : ['Hızlı hareket eden bir gezegenin açısı olduğundan etki birkaç gün içinde çözülür.', 'Kısa süreli bir transit; birkaç gün içinde geride kalır.', 'Gezegen hızlı ilerlediği için bu vurgu yalnız birkaç günü kapsar.'], 'hizli') : null);
    const rel = menu === 'genel' ? related(t) : null;
    const s5 = once(Y.bakis[cls], `${t.id}|${menu}`);
    const parts = [s1, s2, areaText(t), s3, rel?.text ?? null, s5].filter((x): x is string => !!x);
    return { baslik: head(t), metin: parts.join(' '), kaynak: [t.id, ...(rel ? [rel.id] : [])], teknik: technical(t) };
  };

  // ---------- Ev geçişleri (§11 "ev geçişi yorumları") ----------
  const houseItem = (b: string, menu: 'genel' | 'ask' | 'kariyer' | 'para' | 'duygu'): Item | null => {
    const e = p.evler.find((x) => x.body === b);
    if (!e) return null;
    const ing = p.evGecisleri.filter((x) => x.body === b);
    const g = Y.gezegen[b]!;
    const focus = menu === 'genel' ? g.tema : g[menu];
    const when = ing.length
      ? (en ? `${GE.Gun} at ${hm(ing[0]!.at)} it moves from your ${ordH(ing[0]!.fromHouse)} into your ${ordH(ing[0]!.toHouse)}.` : `${G.Gun} saat ${hm(ing[0]!.at)} itibarıyla ${ing[0]!.fromHouse}. evden ${ing[0]!.toHouse}. eve geçiyor.`)
      : ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(b) ? pick(en ? [`Because this planet moves slowly, this house has been under ${posP(b)} influence for some time; this is not a transit that begins ${GE.gun}, but a theme that continues in the background.`, `This is not a transit that begins ${GE.gun}; ${theP(b)} has been moving through this house for a long time.`, `${cap(posP(b))} presence in this house is not new; it has been a background influence for some time.`] : [`Yavaş hareket ettiği için bu ev bir süredir ${ek(Pn(b), 'genitive')} etkisinde; ${G.gun} yeni başlayan bir geçiş değil, arka planda süren bir tema.`, `Bu, ${G.gun} başlayan bir geçiş değil; ${Pn(b)} bu evde uzun süredir ilerliyor.`, `${up(ek(Pn(b), 'genitive'))} bu evdeki varlığı yeni değil, uzun soluklu bir arka plan oluşturuyor.`], `evyavas|${b}|${menu}`)
        : b === 'moon' ? null : pick(en ? ['Because this is a fast-moving planet, this transit creates an emphasis limited to days or a few weeks.', `${cap(theP(b))} stays in this house only briefly; the topic may be more visible for a few weeks.`, 'This transit is not permanent; it draws attention to this part of life for a few weeks.'] : ['Hızlı hareket eden bir gezegen olduğu için bu geçiş günlerle ya da birkaç haftayla sınırlı bir vurgu oluşturur.', `${Pn(b)} bu evde kısa bir süre kalır; konu birkaç hafta boyunca daha görünür olabilir.`, 'Bu geçiş kalıcı değil, birkaç haftalık bir dönem için ilgiyi bu alana çeker.'], `evsure|${b}|${menu}`);
    const ruled = p.natal.evYoneticileri.filter((r) => r.yonetici === b).map((r) => r.ev);
    const text = [
      pick(en ? [`${cap(theP(b))}${e.retro ? ' (R)' : ''} is moving through the ${ordH(e.house)} of your birth chart, in ${SIGN[e.sign]}.`, `${cap(theP(b))}${e.retro ? ' (R)' : ''} in ${SIGN[e.sign]} is in the ${ordH(e.house)} of your birth chart.`, `In your ${ordH(e.house)}, ${theP(b)}${e.retro ? ' (R)' : ''} is currently moving through ${SIGN[e.sign]}.`] : [`${Pn(b)}${e.retro ? ' (R)' : ''} doğum haritanızın ${e.house}. evinde, ${SIGN[e.sign]} burcunda ilerliyor.`, `${SIGN[e.sign]} burcundaki ${Pn(b)}${e.retro ? ' (R)' : ''}, doğum haritanızın ${e.house}. evinde bulunuyor.`, `${e.house}. eviniz şu sıralar ${SIGN[e.sign]} burcundaki ${Pn(b)}${e.retro ? ' (R)' : ''} ile çalışıyor.`], `evilk|${b}|${menu}`),
      when,
      pick(en ? [`This house is associated with ${area(e.house)}; ${focus} may become more visible here.`, `This house covers ${area(e.house)}; ${focus} may come to the fore here.`, `This transit brings ${focus} into the area of ${area(e.house)}.`] : [`Bu ev ${area(e.house)} ile ilişkilendirilir; ${focus} bu alanda daha görünür hâle gelebilir.`, `${up(area(e.house))} bu evin konusu; ${focus} burada öne çıkabilir.`, `Bu geçiş ${temaEk(focus, 'nı')} ${area(e.house)} alanına taşıyor.`], `evanlam|${b}|${menu}`),
      menu !== 'genel' ? null : pick(en ? [`Its position in ${SIGN[e.sign]} adds ${an(base.burcTema[e.sign]!)} tone to this area.`, `${SIGN[e.sign]} gives this transit ${an(base.burcTema[e.sign]!)} quality.`, `The planet’s placement in ${SIGN[e.sign]} moves the theme in ${an(base.burcTema[e.sign]!)} direction.`] : [`${SIGN[e.sign]} burcundaki konumu bu alana ${base.burcTema[e.sign]} bir ton katıyor.`, `${SIGN[e.sign]} burcu bu geçişe ${base.burcTema[e.sign]} bir nitelik veriyor.`, `Gezegenin ${SIGN[e.sign]} burcunda olması temayı ${base.burcTema[e.sign]} bir çizgiye taşıyor.`], `evburc|${b}|${menu}`),
      ruled.length && menu === 'genel' ? pick(en ? [
        `Because ${theP(b)} also rules your ${housesEn(ruled)}, this transit is indirectly connected to ${area(ruled[0]!)}.`,
        `Since ${theP(b)} is also the ruler of your ${housesEn(ruled)}, this transit also touches ${area(ruled[0]!)} in the background.`,
        `Through house rulership, ${theP(b)} also links ${area(ruled[0]!)} (${ordH(ruled[0]!)}) to this picture.`,
      ] : [
        `${Pn(b)} haritanızda ${joinTr(ruled.map((h) => `${h}.`))} evi de yönettiği için ${area(ruled[0]!)} konusu bu geçişle dolaylı olarak bağlantılı.`,
        `${joinTr(ruled.map((h) => `${h}.`))} evin yöneticisi de ${Pn(b)} olduğundan ${area(ruled[0]!)} bu geçişin ikinci planında yer alıyor.`,
        `Ev yöneticiliği açısından ${Pn(b)}, ${area(ruled[0]!)} (${ruled[0]}. ev) konusunu da bu tabloya bağlıyor.`,
      ], `evyon|${b}|${menu}`) : null,
    ].filter(Boolean).join(' ');
    return { baslik: en ? `${Pn(b)} · ${ordH(e.house)}` : `${Pn(b)} · ${e.house}. ev`, metin: text, kaynak: [`ev:${b}:${e.house}`, ...ing.map((x) => `evgecis:${b}:${x.toHouse}`)] };
  };

  // ---------- Lunasyon (§17) ----------
  const LTUR: Record<Lunation['tur'], string> = en ? { yeniay: 'New Moon', dolunay: 'Full Moon', 'gunes-tutulmasi': 'Solar eclipse', 'ay-tutulmasi': 'Lunar eclipse' } : { yeniay: 'Yeni Ay', dolunay: 'Dolunay', 'gunes-tutulmasi': 'Güneş tutulması', 'ay-tutulmasi': 'Ay tutulması' };
  /** İngilizce cümle içi ad: "New Moon", "solar eclipse". */
  const ltl = (tur: Lunation['tur']) => (tur === 'gunes-tutulmasi' || tur === 'ay-tutulmasi' ? LTUR[tur].toLowerCase() : LTUR[tur]);
  const lunationItemEn = (l: Lunation): Item => {
    const k = l.kisisel!;
    const deg = `${fmtOrb(l.ay.degreeInSign)} ${SIGN[l.ay.sign]}`;
    const lines = [`At ${hm(l.at)}, ${an(ltl(l.tur))} occurs at ${deg}.`];
    if (houses && k.aks) {
      const ax = Y.aks[axisKey(k.aks)];
      lines.push(l.tur === 'dolunay' || l.tur === 'ay-tutulmasi'
        ? `The Moon is in the ${ordH(k.ayEv!)} of your birth chart and the Sun in your ${ordH(k.gunesEv!)}; this lights up your ${ordinal(k.aks[0]!)}–${ordinal(k.aks[1]!)} house axis.${ax ? ` This axis is associated with ${ax}.` : ''}`
        : `This ${ltl(l.tur)} falls in the ${ordH(k.ayEv!)} of your birth chart; it can be read as the symbolic start of a new cycle around ${area(k.ayEv!)}.${ax ? ` Together with the opposite house, it touches on ${ax}.` : ''}`);
      if (k.aksYoneticileri.length) {
        const active = k.aksYoneticileri.filter((r) => T.some((t) => t.kapsam === 'hassas' && (t.transiting === r.yonetici || t.natal === r.yonetici)));
        lines.push(`The rulers of the axis are ${listEn(k.aksYoneticileri.map((r) => `${theP(r.yonetici)} for the ${ordH(r.ev)}`))}.${active.length ? ` Because ${listEn(active.map((r) => theP(r.yonetici)))} also ${active.length > 1 ? 'appear' : 'appears'} among the day’s calculated transits, this event can be read together with those indicators.` : ''}`);
      }
    } else if (!houses) lines.push('Because the birth time is unknown, the house axis for this event cannot be determined. The interpretation is limited to the signs.');
    if (k.acilar.length) lines.push(`The lunation point forms ${listEn(k.acilar.slice(0, 3).map((a) => `${an(asp(a.type))} with your natal ${Nn(a.natal)} (orb ${fmtOrb(a.orb)})`))}.`);
    const longIds = k.uzunBaglanti.filter((id) => byId.has(id));
    if (longIds.length) lines.push(`This event concerns the same part of your life as the ongoing transit of ${nmEn(byId.get(longIds[0]!)!)}.`);
    lines.push(`${cap(an(ltl(l.tur)))} does not point to a specific life event; it offers a symbolic frame for noticing your needs in this area.`);
    return { baslik: `${LTUR[l.tur]} · ${deg} · personal impact`, metin: lines.join(' '), kaynak: [`lunasyon:${l.tur}:${l.at}`, ...longIds.slice(0, 1)] };
  };
  const lunationItem = (l: Lunation): Item => {
    if (en) return lunationItemEn(l);
    const k = l.kisisel!;
    const sign = SIGN[l.ay.sign]!;
    const lines = [`Saat ${hm(l.at)} itibarıyla ${sign} ${fmtOrb(l.ay.degreeInSign)} üzerinde ${LTUR[l.tur]} gerçekleşiyor.`];
    if (houses && k.aks) {
      const ax = Y.aks[axisKey(k.aks)];
      lines.push(l.tur === 'dolunay' || l.tur === 'ay-tutulmasi'
        ? `Ay doğum haritanızın ${k.ayEv}. evinde, Güneş ${k.gunesEv}. evinde; böylece ${k.aks[0]}–${k.aks[1]}. ev aksı aydınlanıyor.${ax ? ` Bu aks, ${ax} ile ilişkilendirilir.` : ''}`
        : `Bu ${LTUR[l.tur]} doğum haritanızın ${k.ayEv}. evinde; ${area(k.ayEv!)} alanında yeni bir döngünün sembolik başlangıcı olarak okunabilir.${ax ? ` Karşı uçla birlikte bu, ${ax} temasına dokunuyor.` : ''}`);
      if (k.aksYoneticileri.length) {
        const active = k.aksYoneticileri.filter((r) => T.some((t) => t.kapsam === 'hassas' && (t.transiting === r.yonetici || t.natal === r.yonetici)));
        lines.push(`Aksın yöneticileri ${joinTr(k.aksYoneticileri.map((r) => `${r.ev}. ev için ${Pn(r.yonetici)}`))}.${active.length ? ` ${joinTr(active.map((r) => Pn(r.yonetici)))} ${active.length > 1 ? 'günün hesaplanmış transitlerinde de yer aldığı için' : 'günün hesaplanmış transitlerinde de yer aldığı için'} bu olay o göstergelerle birlikte okunabilir.` : ''}`);
      }
    } else if (!houses) lines.push('Doğum saati bilinmediği için olayın evlerinize düştüğü aks hesaplanmaz; yorum burç düzeyinde kalır.');
    if (k.acilar.length) lines.push(`Lunasyon noktası doğum haritanızdaki ${joinTr(k.acilar.slice(0, 3).map((a) => `${Nn(a.natal)} ile ${ASPECT[a.type]!.ad.toLocaleLowerCase('tr')} (orb ${fmtOrb(a.orb)})`))} bağlantısı kuruyor.`);
    const longIds = k.uzunBaglanti.filter((id) => byId.has(id));
    if (longIds.length) { const t = byId.get(longIds[0]!)!; lines.push(`Bu olay, devam eden ${ek(Pn(t.transiting), 'genitive')} ${ile(t)} ${ASPECT[t.type]!.ad.toLocaleLowerCase('tr')} sürecinin dokunduğu alanla kesişiyor.`); }
    lines.push(`${LTUR[l.tur]} belirli bir yaşam olayı bildirmez; bu alandaki ihtiyaçları fark etmek için sembolik bir çerçeve sunar.`);
    return { baslik: `${LTUR[l.tur]} · ${sign} ${fmtOrb(l.ay.degreeInSign)} · kişisel etkisi`, metin: lines.join(' '), kaynak: [`lunasyon:${l.tur}:${l.at}`, ...longIds.slice(0, 1)] };
  };
  const lunations = p.lunasyonlar.filter((l) => l.kisisel).map(lunationItem);

  // ---------- Kategoriler ----------
  const A = T.filter((t) => t.kategori === 'A');
  const B = T.filter((t) => t.kategori === 'B');
  const C = T.filter((t) => t.kategori === 'C');
  const top = A[0] ?? B[0] ?? C[0] ?? null;

  // ---------- 0 · Günün kısa kişisel özeti (60–90 kelime, §10) ----------
  const ozetParts: string[] = [];
  const ozetKaynak: string[] = [];
  if (top) {
    ozetParts.push(en ? `${GE.Poss} dominant personal theme is shaped by ${nmEn(top)}: ${self(top) ? `a turning point in the theme of ${Y.nokta[top.natal]}` : `${dyn(top.type, `ozet|${top.id}`)} linking ${Y.gezegen[top.transiting]!.tema} with ${Y.nokta[top.natal]}`}.` : `${G.gunun} baskın kişisel teması, ${ek(Pn(top.transiting), 'genitive')} ${ile(top, true)} ${ASPECT[top.type]!.ad.toLocaleLowerCase('tr')} açısı üzerinden şekilleniyor: ${self(top) ? `${Y.nokta[top.natal]} temasında bir döngü noktası` : `${Y.gezegen[top.transiting]!.tema} ile ${Y.nokta[top.natal]} arasında ${dyn(top.type, `ozet|${top.id}`)}`}.`);
    ozetKaynak.push(top.id);
  } else ozetParts.push(en ? `${GE.Gun}, no transit aspect to the points in your birth chart is calculated within the tight orb; the interpretation focuses mainly on the Moon’s movement${houses ? ' and the planets moving through your houses' : ''}.` : `${G.Gun} doğum haritanızdaki noktalarla hassas orb içinde bir transit açısı hesaplanmadı; gün daha çok Ay'ın hareketi ve ev geçişleri üzerinden okunuyor.`);
  const longT = B.find((t) => t !== top) ?? (top?.vade === 'uzun' ? null : A.find((t) => t.vade === 'uzun' && t !== top) ?? null);
  if (longT) { ozetParts.push(en ? `In the background, ${nmEn(longT)} continues as a process that unfolds over ${yayilan(longT)}.` : `Arka planda ${ek(Pn(longT.transiting), 'genitive')} ${ile(longT)} ${ASPECT[longT.type]!.ad.toLocaleLowerCase('tr')} açısı ${yayilan(longT)} yayılan bir süreç olarak sürüyor.`); ozetKaynak.push(longT.id); }
  const change = p.ay.burcAraliklari.length > 1 ? p.ay.burcAraliklari[1]! : null;
  if (change) { ozetParts.push(en ? `The key shift of the day is the Moon entering ${SIGN[change.sign]} at ${hm(change.from)}.` : `Gün içindeki önemli değişim, Ay'ın saat ${hm(change.from)} itibarıyla ${SIGN[change.sign]} burcuna geçmesi.`); ozetKaynak.push(`ayburc:${change.sign}`); }
  else if (lunations.length) { ozetParts.push(en ? `The ${ltl(p.lunasyonlar[0]!.tur)} takes place at ${hm(p.lunasyonlar[0]!.at)}.` : `${LTUR[p.lunasyonlar[0]!.tur]} saat ${hm(p.lunasyonlar[0]!.at)} itibarıyla gerçekleşiyor.`); ozetKaynak.push(lunations[0]!.kaynak[0]!); }
  if (houses && top?.yasamAlanlari.length) ozetParts.push(en ? `The main life area affected is ${area(top.yasamAlanlari[0]!)}.` : `Etkilenen başlıca yaşam alanı ${area(top.yasamAlanlari[0]!)}.`);
  // Sentezde kullanılan gösterge gün içinde gerçekten etkin olmalı: en az bir saat hassas orbda (denetim G4)
  const active = (t: DailyTransit) => t.kapsam === 'hassas' && !t.yaklasik && (t.hassasDakika >= 60 || t.kesinlesmeler.length > 0);
  const sup = T.find((t) => active(t) && VALENCE[t.type] === 'uyumlu');
  const hard = T.find((t) => active(t) && VALENCE[t.type] === 'zorlayici');
  if (sup && hard && wc(ozetParts.join(' ')) < (en ? 95 : 70)) { ozetParts.push(en ? `${cap(posP(sup.transiting))} support and the adjustment that ${theP(hard.transiting)} calls for are worth considering together.` : `${up(ek(Pn(sup.transiting), 'genitive'))} desteği ile ${ek(Pn(hard.transiting), 'genitive')} gerektirdiği ayarlama birlikte düşünülmeli.`); ozetKaynak.push(sup.id, hard.id); }
  const ozet = en ? cap(ozetParts.join(' ')) : up(ozetParts.join(' '));

  // ---------- 1 · Günlük Kişisel Yorumum (§11) ----------
  const used = new Set<string>();
  const dom = A.map((t) => (used.add(t.id), transitItem(t, 'genel')));
  const uzun = B.filter((t) => !used.has(t.id)).slice(0, 4).map((t) => (used.add(t.id), transitItem(t, 'genel')));
  const kisa = C.filter((t) => !used.has(t.id)).slice(0, 5).map((t) => (used.add(t.id), transitItem(t, 'genel')));
  const evlerGenel = houses ? ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'].map((b) => houseItem(b, 'genel')).filter((x): x is Item => !!x) : [];
  const destek = T.filter((t) => active(t) && VALENCE[t.type] === 'uyumlu').slice(0, 3);
  const denge = T.filter((t) => active(t) && VALENCE[t.type] === 'zorlayici').slice(0, 3);
  const CARD: Record<string, readonly string[]> = en ? {
    uyumlu: ['This indicator supports {H} and may make things easier when it comes to {N}.', 'A harmonious influence that eases the flow around {N}.', 'A helpful connection that brings opportunities for {H} into view.'],
    zorlayici: ['An indicator that calls for attention and adjustment around {H}; it invites you to review your priorities regarding {N}.', 'An influence that invites you to reconsider your expectations regarding {N}.', 'A connection that calls for patience and flexibility in decisions about {H}.'],
    notr: ['An influence that brings {H} together with {N}, with its direction depending on your approach.', 'A focus that strongly highlights {N}.', 'Here the theme of {H} meets {N} at a single point; the influence is noticeable and can take different forms.'],
  } : {
    uyumlu: ['{H} için destekleyici bir gösterge; {N} konusunda işleri kolaylaştırabilir.', '{N} konusunda akışı rahatlatan uyumlu bir etki.', '{H} konusunda fırsatları görünür kılan yardımcı bir bağlantı.'],
    zorlayici: ['{H} konusunda dikkat ve ayarlama isteyen bir gösterge; {N} ile ilgili öncelikleri gözden geçirmeye çağırır.', '{N} konusunda beklentileri yeniden düzenlemeyi gerektiren bir etki.', '{H} ile ilgili kararlarda sabır ve esneklik isteyen bir bağlantı.'],
    notr: ['{H} ile {N} arasında yoğunlaşan, yönü kişinin tutumuna bağlı bir etki.', '{N} konusunu güçlü biçimde öne çıkaran bir odak.', '{H} ve {N} aynı noktada buluşuyor; etki belirgin ama tek yönlü değil.'],
  };
  const cardNoteEn = (t: DailyTransit) => (self(t) ? `A turning point in the theme of ${Y.nokta[t.natal]}; an influence that ${VALENCE[t.type] === 'uyumlu' ? 'eases the flow' : VALENCE[t.type] === 'zorlayici' ? 'asks for review' : 'brings the topic to the fore again'}.`
    : cap(pick(CARD[VALENCE[t.type] === 'uyumlu' ? 'uyumlu' : VALENCE[t.type] === 'zorlayici' ? 'zorlayici' : 'notr']!, `card-${VALENCE[t.type] ?? 'notr'}|${t.id}`).replace('{H}', Y.gezegen[t.transiting]!.hedef).replace('{N}', Y.nokta[t.natal]!)));
  const cardNote = (t: DailyTransit) => (en ? cardNoteEn(t) : self(t) ? up(`${Y.nokta[t.natal]} temasında bir döngü noktası; ${VALENCE[t.type] === 'uyumlu' ? 'akışı kolaylaştıran' : VALENCE[t.type] === 'zorlayici' ? 'gözden geçirme isteyen' : 'konuyu yeniden öne çıkaran'} bir etki.`) : up(pick(CARD[VALENCE[t.type] === 'uyumlu' ? 'uyumlu' : VALENCE[t.type] === 'zorlayici' ? 'zorlayici' : 'notr']!, `card-${VALENCE[t.type] ?? 'notr'}|${t.id}`).replace('{H}', Y.gezegen[t.transiting]!.hedef).replace('{N}', Y.nokta[t.natal]!)));
  const shortLine = (t: DailyTransit) => (en ? (self(t) ? `${head(t)}: a turning point in the theme of ${Y.nokta[t.natal]}.` : `${head(t)}: ${dyn(t.type, `short|${t.id}`)}, linking ${Y.gezegen[t.transiting]!.tema} with ${Y.nokta[t.natal]}.`) : self(t) ? `${head(t)}: ${Y.nokta[t.natal]} temasında bir döngü noktası.` : `${head(t)}: ${Y.gezegen[t.transiting]!.tema} ile ${Y.nokta[t.natal]} arasında ${dyn(t.type, `short|${t.id}`)}.`);
  const kisisel = {
    tema: en ? (top
      ? `${GE.Poss} main theme is ${self(top) ? `a turning point involving ${Y.nokta[top.natal]}` : `the relationship between ${Y.gezegen[top.transiting]!.hedef} and ${Y.nokta[top.natal]}`}. Below, the indicators are covered in order of importance: first the dominant influences, then long-term processes, short-term transits, planets moving through your houses, and special sky events.`
      : `${GE.Poss} picture shows no dominant transit within the tight orb; below are the planets moving through your houses and the day’s special events.`) : top
      ? `${up(G.gunun)} ana teması ${self(top) ? `${Y.nokta[top.natal]} temasındaki döngü noktası` : `${Y.gezegen[top.transiting]!.hedef} ile ${Y.nokta[top.natal]} arasındaki ilişki`}. Aşağıda göstergeler önem sırasıyla ele alınıyor: önce baskın etkiler, ardından uzun vadeli süreçler, kısa süreli transitler, ev geçişleri ve özel gökyüzü olayları.`
      : `${up(G.gunun)} hassas orb içinde baskın bir transit hesaplanmadı; aşağıda ev geçişleri ve günün özel olayları ele alınıyor.`,
    baskin: dom, uzun, kisa,
    evler: evlerGenel,
    destekleyici: destek.map((t) => ({ metin: shortLine(t), kaynak: [t.id] })),
    dengeGerektiren: denge.map((t) => ({ metin: shortLine(t), kaynak: [t.id] })),
    lunasyon: lunations,
    bos: T.length ? null : en ? `${GE.Gun}, no transit aspect to the points in your birth chart is calculated within the tight or background orb. This does not mean there is no astrological movement during the day; the Moon’s movement is shown in the My Emotional World and Today’s Timeline menus.` : `${G.Gun} doğum haritanızdaki noktalarla hassas ya da arka plan orbu içinde transit açısı hesaplanmadı. Bu, gün içinde hiçbir astrolojik hareket olmadığı anlamına gelmez; Ay'ın akışı Duygusal Dünyam ve Günün Zaman Akışı menülerinde gösterilir.`,
  };

  // ---------- 2–4 · Yaşam alanı menüleri (§12–§14) ----------
  const SELF_OK: Record<'ask' | 'kariyer' | 'para', readonly string[]> = { ask: ['venus', 'mars'], kariyer: ['sun', 'jupiter', 'saturn'], para: ['venus', 'jupiter'] };
  const ruler = (h: number) => p.natal.evYoneticileri.find((r) => r.ev === h)?.yonetici ?? null;
  const menuSection = (menu: 'ask' | 'kariyer' | 'para', points: readonly string[], housesFor: readonly number[], movers: readonly string[]) => {
    const rulerPts = houses ? housesFor.map(ruler).filter((x): x is string => !!x) : [];
    const natalSet = new Set([...points, ...rulerPts]);
    // Gezegenin kendi doğum konumuyla açısı (Uranüs–Uranüs gibi) bir yaşam alanına ancak gezegen o alanın doğal göstergesiyse
    // girer (aşk: Venüs, Mars; kariyer: Güneş, Jüpiter, Satürn; para: Venüs, Jüpiter). Öteki öz döngüler yalnız genel
    // yorumda anlatılır; alana zorla "ana gösterge" olarak taşınmaz (burç denetimi 06.12.2026).
    const pickT = T.filter((t) => (!self(t) || SELF_OK[menu].includes(t.transiting)) && (natalSet.has(t.natal) || movers.includes(t.transiting) || (houses && t.yasamAlanlari.some((h) => housesFor.includes(h)))));
    // Ay her gün çok sayıda açı yapar; yaşam alanı menülerinde en çok bir Ay açısı (kesinleşen önce) gösterilir
    const moonOne = pickT.filter((t) => t.transiting === 'moon' && t.kapsam === 'hassas').sort((x, y) => y.kesinlesmeler.length - x.kesinlesmeler.length || y.puan - x.puan)[0];
    const hassas = pickT.filter((t) => t.kapsam === 'hassas' && (t.transiting !== 'moon' || t === moonOne)).slice(0, 5).map((t) => transitItem(t, menu));
    const arka = pickT.filter((t) => t.kapsam === 'arka-plan' && t.transiting !== 'moon').slice(0, 2).map((t) => transitItem(t, menu));
    const evItems = houses ? p.evler.filter((e) => housesFor.includes(e.house) && e.body !== 'moon').map((e) => houseItem(e.body, menu)).filter((x): x is Item => !!x) : [];
    const gostergeler = en ? [...points.map((k) => withThe(Nn(k))), ...(houses ? [`the ${listEn(housesFor.map(ordinal))} houses and their rulers`] : [])] : [...points.map(Nn), ...(houses ? [`${joinTr(housesFor.map((h) => `${h}.`))} ev ve yöneticileri`] : [])];
    const bos = hassas.length || arka.length || evItems.length ? null
      : en ? `${GE.Gun}, no transit aspect within the tight or background orb and no house ingress have been calculated for this area’s indicators (${listEn(gostergeler)}). No distinct new theme appears in this area; it can be read as a calm day for observing your current situation.` : `${G.Gun} bu alanın göstergeleriyle (${joinTr(gostergeler)}) hassas ya da arka plan orbu içinde bir transit ya da ev geçişi hesaplanmadı. Bu alanda belirgin bir yeni tema görünmüyor; mevcut düzeninizi gözlemlemek için sakin bir gün olarak okunabilir.`;
    return { giris: en ? `Indicators considered: ${listEn(gostergeler)}.${houses ? '' : ' Because the birth time is unknown, house and house-ruler indicators are not used.'}` : `Değerlendirilen göstergeler: ${joinTr(gostergeler)}.${houses ? '' : ' Doğum saati bilinmediği için ev ve ev yöneticisi göstergeleri kullanılmaz.'}`, maddeler: hassas, arkaPlan: arka, evler: evItems, bos };
  };
  const ask = menuSection('ask', ['venus', 'mars', 'moon', 'mercury', ...(houses ? ['descendant'] : [])], Y.menuEvler.ask, ['venus']);
  const kariyer = menuSection('kariyer', ['sun', 'mercury', 'mars', 'jupiter', 'saturn', ...(houses ? ['midheaven'] : [])], Y.menuEvler.kariyer, ['saturn', 'jupiter']);
  const para = menuSection('para', ['venus', 'jupiter', 'saturn', 'pluto'], Y.menuEvler.para, []);
  const askNote = en ? 'Because your relationship status is unknown, this interpretation does not assume whether you are in a relationship and does not claim to know what anyone else thinks.' : 'İlişki durumunuz bilinmediği için yorum bir ilişkinin varlığını ya da yokluğunu varsaymaz ve başka birinin düşüncesini bildirmez.';
  const paraNote = en ? 'This section is a symbolic assessment; it does not include investment, borrowing, or profit/loss predictions.' : 'Bu bölüm sembolik bir değerlendirmedir; yatırım, borçlanma ya da kazanç/kayıp tahmini içermez.';

  // Duygusal dünyam (§14): Ay'ın gün içi akışı (burç ve ev), Ay açıları, natal Ay'a gelen transitler, 4/8/12 ve lunasyon
  const moonFlow = (() => {
    const s = p.ay.burcAraliklari;
    const signs = en ? (s.length > 1
      ? `The day begins with the Moon in ${SIGN[s[0]!.sign]} (${an(base.burcTema[s[0]!.sign]!)} tone); at ${hm(s[1]!.from)} the Moon enters ${SIGN[s[1]!.sign]} and the emotional tone may then become ${base.burcTema[s[1]!.sign]}.`
      : `The Moon stays in ${SIGN[s[0]!.sign]} all day; the emotional tone may remain ${base.burcTema[s[0]!.sign]}.`) : s.length > 1
      ? `Gün ${SIGN[s[0]!.sign]} burcundaki Ay ile başlıyor (${base.burcTema[s[0]!.sign]} bir ton); saat ${hm(s[1]!.from)} itibarıyla Ay ${SIGN[s[1]!.sign]} burcuna geçiyor ve ardından ${base.burcTema[s[1]!.sign]} bir havaya dönüşüyor.`
      : `Ay gün boyunca ${SIGN[s[0]!.sign]} burcunda; duygusal ton ${base.burcTema[s[0]!.sign]} bir çizgide kalıyor.`;
    const ev = houses && p.ay.evAraliklari.length
      ? en ? (p.ay.evAraliklari.length > 1
        ? ` In your birth chart, the Moon moves from your ${ordH(p.ay.evAraliklari[0]!.house)} into your ${ordH(p.ay.evAraliklari[1]!.house)} at ${hm(p.ay.evAraliklari[1]!.from)}: a shift from ${area(p.ay.evAraliklari[0]!.house)} toward ${area(p.ay.evAraliklari[1]!.house)}.`
        : ` The Moon spends the whole day in the ${ordH(p.ay.evAraliklari[0]!.house)} of your birth chart; emotions may be felt most around ${area(p.ay.evAraliklari[0]!.house)}.`)
      : p.ay.evAraliklari.length > 1
        ? ` Ay doğum haritanızda ${p.ay.evAraliklari[0]!.house}. evden saat ${hm(p.ay.evAraliklari[1]!.from)} itibarıyla ${p.ay.evAraliklari[1]!.house}. eve geçiyor: ${area(p.ay.evAraliklari[0]!.house)} konusundan ${area(p.ay.evAraliklari[1]!.house)} konusuna doğru bir kayma.`
        : ` Ay gün boyunca doğum haritanızın ${p.ay.evAraliklari[0]!.house}. evinde; duygular en çok ${area(p.ay.evAraliklari[0]!.house)} alanında hissedilebilir.`
      : '';
    const voc = p.gokyuzu.bosAy.length ? en ? ` The Moon is void of course from ${vocRange(p.gokyuzu.bosAy[0]!, p.tarih, tz).replace('–', ' to ')} (the interval after its last major aspect and before it enters the next sign); this window can be read as better suited to processing recent experiences than to starting something new.` : ` Ay ${vocRange(p.gokyuzu.bosAy[0]!, p.tarih, tz)} arasında boşlukta (son ana açısını yapıp yeni burca geçmeden önceki ara); bu dilim yeni bir şeye başlamaktan çok sindirmeye uygun bir ara olarak okunabilir.` : '';
    return { metin: `${signs}${ev}${voc}`, kaynak: [...s.map((x) => `ayburc:${x.sign}`), ...p.ay.evAraliklari.map((x) => `ayev:${x.house}`), ...p.gokyuzu.bosAy.map((v) => `bosay:${v.start}`)] };
  })();
  const moonT = T.filter((t) => t.transiting === 'moon' && t.kapsam === 'hassas').slice(0, 4).map((t) => transitItem(t, 'duygu'));
  const toMoon = T.filter((t) => t.natal === 'moon' && t.transiting !== 'moon').slice(0, 3).map((t) => transitItem(t, 'duygu'));
  const duyguEv = houses ? p.evler.filter((e) => Y.menuEvler.duygu.includes(e.house) && e.body !== 'moon').slice(0, 2).map((e) => houseItem(e.body, 'duygu')).filter((x): x is Item => !!x) : [];
  const duygusal = {
    giris: en ? `The emotional tone is assessed through the Moon’s movement during the day and the Moon in your birth chart${houses ? ', together with the houses associated with your inner life (4th, 8th, and 12th)' : ', without using house placements because your birth time is unknown'}. This section is not a psychological assessment.` : "Duygusal ton Ay'ın gün içindeki hareketi, doğum haritanızdaki Ay ve iç dünyayla ilişkilendirilen evler (4., 8., 12.) üzerinden değerlendirilir. Bu bölüm psikolojik değerlendirme değildir.",
    ayAkisi: moonFlow,
    maddeler: [...moonT, ...toMoon],
    evler: duyguEv,
    lunasyon: lunations,
    bos: moonT.length || toMoon.length ? null : en ? `${GE.Gun}, the Moon does not complete an aspect within 1° to the points in your birth chart; the emotional interpretation focuses mainly on the Moon’s sign${houses ? ' and the house it moves through' : ''}.` : `${G.Gun} Ay doğum haritanızdaki noktalarla 1° içinde bir açı kesinleştirmiyor; duygusal ton daha çok Ay'ın burcu ve geçtiği ev üzerinden okunuyor.`,
  };

  // ---------- 5 · Bugünün önemli etkileri (§15) ----------
  const card = (t: DailyTransit): EffectCard => ({
    id: t.id, baslik: head(t), transit: Pn(t.transiting), natal: Nn(t.natal), aci: ASPECT[t.type]!.ad, sembol: ASPECT[t.type]!.sembol,
    orb: en ? (dayMin(t) ? `${fmtOrb(t.orbEnKucuk)} (tightest of the day)` : `${fmtOrb(t.orbOgle)} (noon, 12:00)`) : dayMin(t) ? `${fmtOrb(t.orbEnKucuk)} (gün içinde en dar)` : `${fmtOrb(t.orbOgle)} (öğle 12:00)`, durum: durumAd(t), retro: t.retro, vade: en ? (t.vade === 'uzun' ? 'Long-term' : 'Short-term') : t.vade === 'uzun' ? 'Uzun vadeli' : 'Kısa süreli',
    kesinlesme: t.kesinlesmeler.length ? `${en ? (opts.today ? 'Today' : 'Selected day') : G.Gun} ${t.kesinlesmeler.map(hm).join(', ')}` : t.gecis?.kesinler.length ? t.gecis.kesinler.map((k) => dmy(k.at)).join(', ') : null,
    alan: houses && t.yasamAlanlari.length ? en ? listEn(t.yasamAlanlari.map((h) => `${ordH(h)} (${area(h)})`)) : joinTr(t.yasamAlanlari.map((h) => `${h}. ev (${area(h)})`)) : null,
    neden: t.gerekce.length ? t.gerekce.join('; ') : (en ? 'Among the day’s calculated aspects' : 'Günün hesaplanmış açıları arasında yer alıyor'),
    // Kart yorumu menü maddelerindeki açı niteliği cümlesini tekrar etmez; açının yönünü (destek / ayarlama / yoğunlaşma) kısaca söyler (denetim G5, §19)
    yorum: cardNote(t),
  });
  const etkiler = {
    baskin: A.map(card),
    uzun: B.slice(0, 5).map(card),
    kisa: C.slice(0, 6).map(card),
    bos: T.some((t) => t.kapsam === 'hassas') ? null : en ? `${GE.Gun}, there is no transit within the tight orb (1°); any background influences are listed separately in the My Daily Reading menu.` : `${G.Gun} hassas orb (1°) içinde bir transit yok; varsa arka plan etkileri Günlük Kişisel Yorumum menüsünde ayrıca belirtilir.`,
    orbNotu: dailyOrbNote(),
  };

  // ---------- 6 · Günün zaman akışı (§16) ----------
  const skyLabel = (o: string, at: string): string | null => {
    const e = p.gokyuzu.events.find((x) => x.at === at);
    if (en) {
      if (o === 'moonPhase' && e?.kind === 'moonPhase') return { new: 'New Moon', firstQuarter: 'First Quarter', full: 'Full Moon', lastQuarter: 'Last Quarter' }[e.phase];
      if (o === 'ingress' && e?.kind === 'ingress') return `${Pn(e.body)} enters ${SIGN[e.sign]}`;
      if (o === 'station' && e?.kind === 'station') return `${Pn(e.body)} ${e.direction === 'retrograde' ? 'turns retrograde' : 'turns direct'}`;
      if (o === 'aspect' && e?.kind === 'aspect') return `${Pn(e.a)} ${ASPECT[e.type]!.sembol} ${Pn(e.b)} (${asp(e.type)})`;
      if (o === 'ay-aci') { const x = p.gokyuzu.ayAcilari.find((y) => y.at === at); return x ? `Moon ${ASPECT[x.type]!.sembol} ${Pn(x.body)} (${asp(x.type)})` : null; }
      return o === 'bos-ay-basla' ? 'Void-of-course Moon begins' : o === 'bos-ay-bitis' ? 'Void-of-course Moon ends' : o === 'tutulma' ? 'Eclipse' : null;
    }
    if (o === 'moonPhase' && e?.kind === 'moonPhase') return { new: 'Yeni Ay', firstQuarter: 'İlk Dördün', full: 'Dolunay', lastQuarter: 'Son Dördün' }[e.phase];
    if (o === 'ingress' && e?.kind === 'ingress') return `${Pn(e.body)} ${SIGN[e.sign]} burcuna geçiyor`;
    if (o === 'station' && e?.kind === 'station') return `${Pn(e.body)} ${e.direction === 'retrograde' ? 'retro harekete başlıyor' : 'direkt harekete dönüyor'}`;
    if (o === 'aspect' && e?.kind === 'aspect') return `${Pn(e.a)} ${ASPECT[e.type]!.sembol} ${Pn(e.b)} (${ASPECT[e.type]!.ad.toLocaleLowerCase('tr')})`;
    if (o === 'ay-aci') { const x = p.gokyuzu.ayAcilari.find((y) => y.at === at); return x ? `Ay ${ASPECT[x.type]!.sembol} ${Pn(x.body)} (${ASPECT[x.type]!.ad.toLocaleLowerCase('tr')})` : null; }
    if (o === 'bos-ay-basla') return 'Boşlukta Ay başlıyor';
    if (o === 'bos-ay-bitis') return 'Boşlukta Ay sona eriyor';
    if (o === 'tutulma') return 'Tutulma';
    return null;
  };
  const block = (b: TimeBlock) => {
    const olaylar: Array<{ saat: string; metin: string; tur: 'kisisel' | 'gokyuzu'; kaynak: string }> = [
      ...b.kesinlesmeler.map((k) => { const t = byId.get(k.id)!; return { saat: hm(k.at), metin: en ? `${head(t)} becomes exact${houses && t.yasamAlanlari.length ? ` · ${housesEn(t.yasamAlanlari)}` : ''}` : `${head(t)} kesinleşiyor${houses && t.yasamAlanlari.length ? ` · ${joinTr(t.yasamAlanlari.map((h) => `${h}. ev`))}` : ''}`, tur: 'kisisel' as const, kaynak: t.id }; }),
      ...b.evGecisleri.map((x) => ({ saat: hm(x.at), metin: en ? `${cap(theP(x.body))} moves into your ${ordH(x.toHouse)} (${area(x.toHouse)})` : `${Pn(x.body)} ${x.toHouse}. evinize geçiyor (${area(x.toHouse)})`, tur: 'kisisel' as const, kaynak: `evgecis:${x.body}:${x.toHouse}` })),
      // Denetim G3 (§5): hassas orb sınırına giriş ve çıkış anları
      ...b.orbSinirlari.map((x) => { const t = byId.get(x.id)!; return { saat: hm(x.at), metin: en ? `${head(t)} ${x.tur === 'giris' ? 'enters the tight orb (1°)' : 'leaves the tight orb (1°)'}` : `${head(t)} ${x.tur === 'giris' ? 'hassas orba (1°) giriyor' : 'hassas orbun (1°) dışına çıkıyor'}`, tur: 'kisisel' as const, kaynak: t.id }; }),
      ...b.gokyuzu.map((x) => ({ saat: hm(x.at), metin: skyLabel(x.olay, x.at) ?? x.olay, tur: 'gokyuzu' as const, kaynak: `olay:${x.olay}:${x.at}` })),
    ].sort((x, y) => x.saat.localeCompare(y.saat));
    const ay = b.ayBurc.map((x) => SIGN[x.sign]).join(' → ');
    const ev = houses && b.ayEv.length ? en ? ` · ${b.ayEv.map((x) => ordH(x.house)).join(' → ')}` : ` · ${b.ayEv.map((x) => `${x.house}. ev`).join(' → ')}` : '';
    const personal = olaylar.filter((o) => o.tur === 'kisisel');
    const evEn = ev ? `, moving through your ${housesEn(b.ayEv.map((x) => x.house))}` : '';
    const metinEn = personal.length
      ? `The Moon is in ${ay}${evEn}. ${personal.length === 1 ? 'One personal indicator is' : `${cap(sayiEn(personal.length))} personal indicators are`} active during this period${houses && b.alanlar.length ? `; related areas: ${listEn(b.alanlar.map((h) => area(h)))}` : ''}.`
      : `The Moon is in ${ay}${evEn}. There is no new exact aspect or house change in your personal chart during this period${olaylar.length ? '; there are only general sky events' : ''}.`;
    const metin = en ? metinEn : personal.length
      ? `Ay ${ay} burcunda${ev ? `, doğum haritanızda ${b.ayEv.map((x) => `${x.house}.`).join(' → ')} evde` : ''}. Bu dilimde ${personal.length === 1 ? 'kişisel bir gösterge' : `${personal.length} kişisel gösterge`} zamanlanıyor${houses && b.alanlar.length ? `; ilgili alanlar: ${joinTr(b.alanlar.map((h) => area(h)))}` : ''}.`
      : `Ay ${ay} burcunda${ev ? `, doğum haritanızda ${b.ayEv.map((x) => `${x.house}.`).join(' → ')} evde` : ''}. Bu dilimde kişisel haritanızda yeni bir kesinleşme ya da ev geçişi yok${olaylar.length ? '; yalnızca genel gökyüzü olayları var' : ''}.`;
    return { id: b.id, ad: b.ad, ayBurc: ay, ayEv: houses ? b.ayEv.map((x) => x.house) : [], metin, olaylar, alanlar: houses ? b.alanlar : [] };
  };
  const zamanAkisi = {
    arkaPlan: [...A, ...B].filter((t) => t.vade === 'uzun').slice(0, 4).map((t) => ({ metin: en ? `${head(t)}: background influence lasting all day` : `${head(t)}: gün boyunca süren arka plan etkisi`, kaynak: [t.id] })),
    bloklar: p.zamanAkisi.map(block),
    not: en ? 'These time periods do not indicate favorable or unfavorable hours. They simply show when the calculated astrological changes occur.' : 'Zaman dilimleri iyi ya da kötü saat anlamına gelmez; yalnızca hesaplanmış astrolojik değişimlerin saat sırasını gösterir.',
  };

  // ---------- Genel Özetler (§21) ----------
  const genelOzet = summaries();
  function summaries() {
    const pageText = [ozet, ...[...dom, ...uzun, ...kisa, ...evlerGenel, ...lunations, ...ask.maddeler, ...ask.arkaPlan, ...ask.evler, ...kariyer.maddeler, ...kariyer.evler, ...para.maddeler, ...para.evler, ...duygusal.maddeler, ...duyguEv].map((x) => x.metin), moonFlow.metin];
    const grams = new Set<string>();
    const norm = (t: string) => t.toLocaleLowerCase(en ? 'en' : 'tr').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    for (const t of pageText) { const w = norm(t); for (let i = 0; i + 8 <= w.length; i++) grams.add(w.slice(i, i + 8).join(' ')); }
    const fresh = (s: string) => { const w = norm(s); for (let i = 0; i + 8 <= w.length; i++) if (grams.has(w.slice(i, i + 8).join(' '))) return false; return true; };
    /** Paragraflar sırayla kurulur; üst sınırı (§21 hedefinin biraz üstü) aşacak seçmeli cümle eklenmez (ilk cümle her zaman). */
    const mk = (paras: Array<Array<[string, string[]] | null>>, cap = Infinity): Summary => {
      const out: string[] = [];
      const src = new Set<string>();
      let total = 0;
      for (const para of paras) {
        const ok = para.filter((x): x is [string, string[]] => !!x && fresh(x[0])).filter((x) => { if (total && total + wc(x[0]) > cap * (en ? 1.35 : 1)) return false; total += wc(x[0]); return true; });
        if (!ok.length) continue;
        out.push(ok.map((x) => x[0]).join(' '));
        for (const x of ok) for (const k of x[1]) src.add(k);
      }
      return out.length ? { paragraflar: out, kaynak: [...src] } : null;
    };
    const nm = (t: DailyTransit) => en ? nmEn(t) : `${ek(Pn(t.transiting), 'genitive')} ${ile(t)} ${ASPECT[t.type]!.ad.toLocaleLowerCase('tr')} açısı`;
    const Nm = (t: DailyTransit) => (en ? cap(nm(t)) : up(nm(t)));
    const dominant = top ? [en ? `${GE.Gun}, ${nm(top)} sits at the center of your personal picture; ${self(top) ? `${Y.nokta[top.natal]} may come up again in this cycle.` : `your focus on ${Y.gezegen[top.transiting]!.hedef} comes into direct contact with ${Y.nokta[top.natal]}.`}` : `${G.Gun} kişisel tablonun merkezinde ${nm(top)} duruyor; ${self(top) ? `${Y.nokta[top.natal]} bu döngüde yeniden gündeme geliyor.` : `${Y.gezegen[top.transiting]!.hedef} isteği, ${Y.nokta[top.natal]} ile doğrudan temas kuruyor.`}`, [top.id]] as [string, string[]] : null;
    const BAL2 = en ? [
      'The supportive influence of {S} can help lay the groundwork, while the challenging influence of {H} may highlight what needs to change. The two indicators can coexist.',
      'One side ({S}) makes things easier while the other ({H}) asks for review; considering both together is more realistic than a one-sided reading.',
      'Support from {S} may make it easier to handle the adjustments called for by {H}.',
    ] : [
      '{S} tarafı zemini hazırlarken {H} tarafı neyin değişmesi gerektiğini görünür kılıyor; iki gösterge birbirini dışlamıyor.',
      'Biri ({S}) kolaylaştırırken öteki ({H}) gözden geçirme istiyor; ikisini birlikte düşünmek tek yönlü bir okumadan daha gerçekçi.',
      '{S} ile gelen destek, {H} ile gelen ayarlama ihtiyacını taşımayı kolaylaştırabilir.',
    ];
    const balance = sup && hard ? [en ? `On the supportive side, ${nm(sup)} may support ${Y.gezegen[sup.transiting]!.hedef}, while ${nm(hard)} asks for an adjustment around ${Y.gezegen[hard.transiting]!.hedef}. ${pick(BAL2, `bal2|${sup.id}|${hard.id}`).replace('{S}', Pn(sup.transiting)).replace('{H}', Pn(hard.transiting))}` : `Destekleyici tarafta ${nm(sup)} ${Y.gezegen[sup.transiting]!.hedef} için bir kolaylık sağlarken, ${nm(hard)} ${Y.gezegen[hard.transiting]!.hedef} konusunda bir ayarlama istiyor. ${pick(BAL2, `bal2|${sup.id}|${hard.id}`).replace('{S}', Pn(sup.transiting)).replace('{H}', Pn(hard.transiting))}`, [sup.id, hard.id]] as [string, string[]] : sup ? [en ? `The day’s clear support is ${nm(sup)}; as ${dyn(sup.type, `sup|${sup.id}`)}, it can make it easier to take up a postponed matter.` : `Günün belirgin desteği ${nm(sup)}; ${dyn(sup.type, `sup|${sup.id}`)} olarak, ertelenen bir konuyu ele almayı kolaylaştırabilir.`, [sup.id]] as [string, string[]] : hard ? [en ? `The indicator calling for balance today is ${nm(hard)}; this tension is not a warning but can be read as a sign to reorder priorities.` : `Günün dengeleme isteyen göstergesi ${nm(hard)}; bu gerilim bir uyarı değil, önceliklerin yeniden sıralanması için bir işaret olarak okunabilir.`, [hard.id]] as [string, string[]] : null;
    const longLine = B[0] ? [en ? `${cap(nm(B[0]))} forms a background lasting ${B[0].gecis?.sureGun && B[0].gecis.sureGun > 60 ? 'for months' : 'for weeks'}, while ${C[0] ? `${nm(C[0])} remains a brief emphasis.` : 'the day’s fast planetary movements bring this process forward only at certain hours.'}` : `${up(nm(B[0]))} ${B[0].gecis?.sureGun && B[0].gecis.sureGun > 60 ? 'aylar boyunca' : 'haftalar boyunca'} süren bir arka plan oluştururken, ${C[0] ? `${nm(C[0])} kısa süren bir vurgu olarak kalıyor.` : 'günün hızlı gezegen hareketleri bu süreci yalnız belirli saatlerde öne çıkarıyor.'}`, [B[0].id, ...(C[0] ? [C[0].id] : [])]] as [string, string[]] : C[0] && top && C[0] !== top ? [en ? `On the short-term side, ${nm(C[0])} colors certain hours of the day; this influence fades within a few days.` : `Kısa süreli tarafta ${nm(C[0])} günün belirli saatlerine renk katıyor; bu etki birkaç gün içinde çözülür.`, [C[0].id]] as [string, string[]] : null;
    const rulerHit = p.natal.haritaYoneticisi ? T.find((t) => t.kapsam === 'hassas' && t.natal === p.natal.haritaYoneticisi) : undefined;
    const natalLine = rulerHit ? [en ? `Because ${theP(p.natal.haritaYoneticisi!)} is the ruler of your birth chart, ${nm(rulerHit)} carries extra weight in your personal picture; influences on the chart ruler relate more directly to your overall life direction.` : `Doğum haritanızın yöneticisi ${Pn(p.natal.haritaYoneticisi!)} olduğu için ${nm(rulerHit)} kişisel tablo açısından ayrıca önem taşıyor; harita yöneticisine gelen etkiler genel yaşam yönünü daha doğrudan ilgilendirir.`, [rulerHit.id]] as [string, string[]] : null;
    const areasAll = houses ? [...new Set(T.filter((t) => t.kapsam === 'hassas').flatMap((t) => t.yasamAlanlari))].slice(0, 3) : [];
    const areaLine = areasAll.length ? [en ? `${GE.Poss} calculated aspects relate mainly to ${listEn(areasAll.map((h) => `${area(h)} (${ordH(h)})`))}.` : `${up(G.gunun)} hesaplanmış bağlantıları en çok ${joinTr(areasAll.map((h) => `${area(h)} (${h}. ev)`))} alanlarında toplanıyor.`, T.filter((t) => t.yasamAlanlari.some((h) => areasAll.includes(h))).slice(0, 3).map((t) => t.id)] as [string, string[]] : null;
    const lun = p.lunasyonlar.find((l) => l.kisisel);
    const lunLine = lun ? [en ? `The ${ltl(lun.tur)} ${dilim(lun.at)} ${houses && lun.kisisel!.aks && Y.aksKisa[axisKey(lun.kisisel!.aks)] ? `is a symbolic moment for weighing the balance between ${Y.aksKisa[axisKey(lun.kisisel!.aks)]} on your ${evSira(lun.kisisel!.aks[0]!)}–${evSira(lun.kisisel!.aks[1]!)} house axis` : 'may help shape the emotional tone of the day'}.` : `${up(dilim(lun.at))} gerçekleşen ${LTUR[lun.tur]}, ${houses && lun.kisisel!.aks && Y.aksKisa[axisKey(lun.kisisel!.aks)] ? `${evSira(lun.kisisel!.aks[0])} ve ${evSira(lun.kisisel!.aks[1])} ev aksınızda ${Y.aksKisa[axisKey(lun.kisisel!.aks)]} arasındaki dengeyi değerlendirmek için sembolik bir an oluşturuyor` : 'günün duygusal tonunu belirleyen bir çerçeve oluşturuyor'}.`, [`lunasyon:${lun.tur}:${lun.at}`]] as [string, string[]] : null;
    // "Günün geri kalanı" yalnız geçişten sonra günün anlamlı bir bölümü kalıyorsa söylenir (burç denetimi: son 3 dakika)
    const kalan = change ? (Date.parse(p.gun.end) - Date.parse(change.from)) / 60_000 : 0;
    const moonLine = change ? [en ? (kalan >= 180 ? `With the Moon entering ${SIGN[change.sign]} ${dilim(change.from)}, the pace and focus shift for the rest of the day.` : `Because the Moon enters ${SIGN[change.sign]} only in the last ${kalan < 60 ? 'minutes' : 'hours'} of the day, most of the day runs at the pace of the previous sign.`) : kalan >= 180 ? `Ay'ın ${dilim(change.from)} ${SIGN[change.sign]} burcuna geçmesiyle günün geri kalanında tempo ve ilgi alanı değişiyor.` : `Ay ${SIGN[change.sign]} burcuna ancak günün son ${kalan < 60 ? 'dakikalarında' : 'saatlerinde'} geçtiği için günün büyük bölümü önceki burcun temposunda geçiyor.`, [`ayburc:${change.sign}`]] as [string, string[]] : null;
    const close = [en ? `Looking at the day as a whole, it may help to consider ${top ? `your focus on ${Y.gezegen[top.transiting]!.hedef}` : 'your daily rhythm'} realistically and ${hard ? 'address tense matters without rushing' : 'take small steps on matters that are becoming easier'}.` : `Günün bütününe bakıldığında, ${top ? `${Y.gezegen[top.transiting]!.hedef} isteğini` : 'günlük ritminizi'} gerçekçi bir çerçevede değerlendirmek ve ${hard ? 'gerilim yaratan konularda acele etmeden ilerlemek' : 'kolaylaşan konuları küçük adımlarla ele almak'} üzerinde durabileceğiniz başlıca noktalar.`, []] as [string, string[]];
    const planetsOf = (xs: readonly DailyTransit[]) => (en ? (ys: readonly string[]) => withThe(listEn(ys)) : joinTr)([...new Set(xs.map((t) => Pn(t.transiting)))].slice(0, 3));
    const tally = destek.length && denge.length
      ? [en ? `The supportive indicators feature ${planetsOf(destek)}, while those calling for balance feature ${planetsOf(denge)}; the picture is not one-sided and asks you to keep both sides in view.` : `Destekleyici göstergelerde ${planetsOf(destek)}, dengeleme isteyenlerde ${planetsOf(denge)} öne çıkıyor; tablo tek yönlü değil, iki tarafı birlikte gözetmeyi gerektiriyor.`, [...destek, ...denge].map((t) => t.id)] as [string, string[]]
      : destek.length ? [en ? `The supportive indicators within the tight orb involve ${planetsOf(destek)}; overall, the picture tends to ease the flow.` : `Hassas göstergelerin tamamı destekleyici nitelikte (${planetsOf(destek)}); tablo genel olarak akışı kolaylaştıran bir yapıda.`, destek.map((t) => t.id)] as [string, string[]]
        : denge.length ? [en ? `The tight indicators mostly call for balance (${planetsOf(denge)}); reviewing things without rushing suits this picture.` : `Hassas göstergeler daha çok dengeleme istiyor (${planetsOf(denge)}); acele etmeden gözden geçirmek bu tabloya uygun bir yaklaşım.`, denge.map((t) => t.id)] as [string, string[]] : null;
    const fastEv = evlerGenel.filter((x) => x.kaynak.some((k) => /^ev:(sun|mercury|venus|mars):/u.test(k)));
    const kisiselOz = T.length ? mk([[dominant, natalLine], [longLine], [balance, tally], [areaLine, lunLine, moonLine], [evLine(fastEv), close]], 300) : null;
    const RESOLVE: Record<string, string> = en ? { ask: 'talking things through without rushing and clarifying mutual boundaries', kp: 'setting your priorities on a realistic timeline and making resource decisions after calm consideration' } : { ask: 'aceleye getirmeden konuşmayı ve karşılıklı sınırları netleştirmeyi', kp: 'önceliklerinizi gerçekçi bir takvime oturtmayı ve kaynak kararlarını sakin bir değerlendirmeyle vermeyi' };
    /** Ev geçişi özet satırı: aynı evdeki gezegenler tek cümlede ("Satürn ve Neptün 7. evinizde"). */
    function evLine(evs: readonly Item[]): [string, string[]] | null {
      const ks = evs.flatMap((x) => x.kaynak).filter((s) => s.startsWith('ev:'));
      if (!ks.length) return null;
      const h = ks[0]!.split(':')[2]!;
      const same = ks.filter((s) => s.split(':')[2] === h);
      const bodies = same.map((s) => s.split(':')[1]!);
      const slow = bodies.every((b) => ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(b));
      const e = bodies.length === 1 ? p.evler.find((x) => x.body === bodies[0]) : undefined;
      const tail = e ? en ? `; its position in ${SIGN[e.sign]} gives this theme ${an(base.burcTema[e.sign]!)} tone` : `; ${SIGN[e.sign]} burcundaki konumu bu temaya ${base.burcTema[e.sign]} bir renk katıyor` : '';
      const bl = withThe(listEn(bodies.map(Pn))), many = bodies.length > 1;
      const EVS = en ? [
        `Because ${bl} ${slow ? `${many ? 'have' : 'has'} been moving through your ${ordH(h)} for a long time` : `${many ? 'are' : 'is'} moving through your ${ordH(h)}`}, ${area(Number(h))} ${slow ? 'remain important background themes' : 'are part of the day-to-day flow'}${tail}.`,
        `${cap(area(Number(h)))} come to the fore ${slow ? 'as a long-running theme' : 'these days'} because of ${bl} in your ${ordH(h)}${tail}.`,
        `${cap(area(Number(h)))} (${ordH(h)}) ${slow ? 'have been more visible for some time' : 'are currently more visible'} with ${bl} moving through this house${tail}.`,
      ] : [
        `${joinTr(bodies.map(Pn))} ${h}. evinizde ${slow ? 'uzun süredir ilerlediği' : 'ilerlediği'} için ${area(Number(h))} bu alanın ${slow ? 'kalıcı arka planında' : 'gündelik akışında'} duruyor${tail}.`,
        `${up(area(Number(h)))}, ${h}. evinizdeki ${joinTr(bodies.map(Pn))} nedeniyle ${slow ? 'uzun soluklu bir tema olarak' : 'bu günlerde'} öne çıkıyor${tail}.`,
        `${area(Number(h))} (${h}. ev) ${joinTr(bodies.map(Pn))} geçişiyle ${slow ? 'bir süredir' : 'şu sıralar'} daha görünür${tail}.`,
      ];
      return [(en ? cap : up)(pick(EVS, `evline|${h}|${bodies.join(',')}|${evs.length}`)), same];
    }
    const menuOz = (items: readonly Item[], arka: readonly Item[], evs: readonly Item[], label: string, extraOf: (first: DailyTransit | undefined) => [string, string[]] | null, mkey: 'ask' | 'kp' = 'ask', menuHouses: readonly number[] = []): Summary => {
      const ids = [...items, ...arka].flatMap((x) => x.kaynak).filter((id) => byId.has(id));
      const ts = [...new Set(ids)].map((id) => byId.get(id)!);
      if (!ts.length && !evs.length) return null;
      const s = ts.find((t) => VALENCE[t.type] === 'uyumlu'), h = ts.find((t) => VALENCE[t.type] === 'zorlayici'), l = ts.find((t) => t.vade === 'uzun'), k = ts.find((t) => t.vade === 'kisa' && t !== l);
      const first = ts[0] ? [en ? (mkey === 'ask' ? `In relationships, ${GE.poss} main indicator is ${nm(ts[0])}.` : `The indicator that stands out in career and material matters is ${nm(ts[0])}.`) : mkey === 'ask' ? `${label} açısından ${G.gunun} ana göstergesi ${nm(ts[0])}.` : `Kariyer ve maddi konularda öne çıkan gösterge ${nm(ts[0])}.`, [ts[0].id]] as [string, string[]] : null;
      const both = s && h ? [en ? (mkey === 'ask' ? `${Nm(s)} offers ease, while ${nm(h)} points to a need to readjust expectations; together they highlight ${RESOLVE[mkey]}.` : `${Nm(s)} may help things go more smoothly, while ${nm(h)} asks for a review of priorities; together these two indicators make ${RESOLVE[mkey]} meaningful.`) : mkey === 'ask' ? `${Nm(s)} bir kolaylık sunarken ${nm(h)} beklentileri yeniden ayarlama ihtiyacına işaret ediyor; ikisi birlikte, ${RESOLVE[mkey]} öne çıkarıyor.` : `${Nm(s)} işleri kolaylaştıran bir zemin hazırlarken ${nm(h)} önceliklerin gözden geçirilmesini istiyor; bu iki gösterge, ${RESOLVE[mkey]} anlamlı kılıyor.`, [s.id, h.id]] as [string, string[]] : s ? [en ? `The support that stands out in this area is ${nm(s)}; it can be seen as ${dyn(s.type, `menusup|${s.id}|${mkey}`)}.` : `Bu alanda öne çıkan destek ${nm(s)}; ${dyn(s.type, `menusup|${s.id}|${mkey}`)} olarak değerlendirilebilir.`, [s.id]] as [string, string[]] : h ? [en ? `The indicator calling for balance in this area is ${nm(h)}; the tension is not a warning but can be read as an invitation to review expectations.` : `Bu alanda dengeleme isteyen gösterge ${nm(h)}; gerilim bir uyarı değil, beklentileri gözden geçirme çağrısı olarak okunabilir.`, [h.id]] as [string, string[]] : null;
      const lun = p.lunasyonlar.find((x) => x.kisisel?.aks && x.kisisel.aks.some((hh) => menuHouses.includes(hh)));
      const lunM = houses && lun ? [en ? `The ${ltl(lun.tur)} ${dilim(lun.at)} highlights your ${housesEn(lun.kisisel!.aks!.filter((hh) => menuHouses.includes(hh)))}, making the topic symbolically more visible.` : `${up(dilim(lun.at))} gerçekleşen ${LTUR[lun.tur]} bu alanın evlerinden birini (${lun.kisisel!.aks!.filter((hh) => menuHouses.includes(hh)).map((hh) => `${hh}. ev`).join(', ')}) aydınlattığı için konuyu sembolik olarak daha görünür kılıyor.`, [`lunasyon:${lun.tur}:${lun.at}`]] as [string, string[]] : null;
      const lk = l && k ? [en ? (mkey === 'ask' ? `${Nm(l)} forms a long-running background, while ${nm(k)} makes this theme briefly visible.` : `${Nm(l)} provides a broader context for career and financial matters over ${yayilan(l)}, while ${nm(k)} briefly brings these themes into focus ${GE.gun}.`) : mkey === 'ask' ? `${Nm(l)} uzun soluklu bir arka plan oluştururken ${nm(k)} bu temayı kısa süreli olarak görünür kılıyor.` : `${Nm(l)} mesleki ve maddi konularda ${yayilan(l)} yayılan bir çerçeve çizerken ${nm(k)} bu çerçeveyi ${G.gun} kısa süreliğine öne çıkarıyor.`, [l.id, k.id]] as [string, string[]] : l ? [en ? `${Nm(l)} is a process unfolding over ${yayilan(l)} in this area; daily indicators bring it forward only at certain moments.` : `${Nm(l)} bu alanda ${yayilan(l)} yayılan bir süreç; günlük göstergeler onu yalnız belirli anlarda öne çıkarıyor.`, [l.id]] as [string, string[]] : null;
      const ev = evLine(evs);
      const usedEv = new Set(ev?.[1] ?? []);
      const rest = evs.filter((x) => !x.kaynak.some((k) => usedEv.has(k)));
      const ev2 = rest.length ? evLine(rest) : null;
      return mk([[first, both], [lk, ev, ev2], [lunM, extraOf(ts[0])]], 185);
    };
    const kTop = kariyer.maddeler[0]?.kaynak[0], pTop = para.maddeler[0]?.kaynak[0];
    const split = kTop && pTop && kTop !== pTop ? [en ? `On the career side, ${nm(byId.get(kTop)!)} highlights responsibility and direction, while on the money side ${nm(byId.get(pTop)!)} highlights how resources are managed. This assessment is symbolic; it does not include investment, borrowing, or profit/loss predictions.` : `Kariyer tarafında ${nm(byId.get(kTop)!)} sorumluluk ve yön konularını, para tarafında ${nm(byId.get(pTop)!)} kaynakların yönetimini ayrı ayrı öne çıkarıyor. Bu değerlendirme semboliktir; yatırım, borçlanma ya da kazanç/kayıp tahmini içermez.`, [kTop, pTop]] as [string, string[]] : [en ? 'On the career side, responsibility and direction, and on the money side, the realistic management of resources can be considered separately. This assessment is symbolic; it does not include investment, borrowing, or profit/loss predictions.' : `Kariyer tarafında sorumluluk ve yön, para tarafında kaynakların gerçekçi yönetimi ayrı ayrı ele alınabilir. Bu değerlendirme semboliktir; yatırım, borçlanma ya da kazanç/kayıp tahmini içermez.`, []] as [string, string[]];
    const kp = menuOz([...kariyer.maddeler, ...para.maddeler], [...kariyer.arkaPlan, ...para.arkaPlan], [...kariyer.evler, ...para.evler], 'Kariyer ve maddi konular', () => split, 'kp', [...Y.menuEvler.kariyer, ...Y.menuEvler.para]);
    const ao = menuOz(ask.maddeler, ask.arkaPlan, ask.evler, 'İlişkiler', (f) => (f ? [en ? `${self(f) ? `This cycle in the theme of ${Y.gezegen[f.transiting]!.ask}` : `This link between ${Y.gezegen[f.transiting]!.ask} on one side and ${Y.nokta[f.natal]} on the other`} makes it meaningful to express emotional needs openly in relationships and to review mutual expectations; the interpretation makes no assumption about your relationship status.` : `${self(f) ? `${up(Y.gezegen[f.transiting]!.ask)} temasındaki bu döngü` : `${up(Y.gezegen[f.transiting]!.ask)} ile ${Y.nokta[f.natal]} arasındaki bu bağ`}, ilişkilerde duygusal ihtiyaçları açıkça ifade etmeyi ve karşılıklı beklentileri gözden geçirmeyi anlamlı kılıyor; yorum ilişki durumunuz hakkında bir varsayımda bulunmaz.`, [f.id]] : null), 'ask', Y.menuEvler.ask);
    const dz = (() => {
      const m = moonT.length || toMoon.length ? [...moonT, ...toMoon] : [];
      const ids = m.flatMap((x) => x.kaynak).filter((id) => byId.has(id));
      const t0 = ids.length ? byId.get(ids[0]!)! : null;
      return mk([
        [change && kalan >= 60 ? [en ? `The day may have two distinct emotional phases; the first part carries the ${base.burcTema[p.ay.burcAraliklari[0]!.sign]} mood of ${SIGN[p.ay.burcAraliklari[0]!.sign]}, and the part after the Moon’s change of sign ${dilim(change.from)} carries the ${base.burcTema[change.sign]} tone of ${SIGN[change.sign]}.` : `Duygusal açıdan gün iki farklı tonda ilerliyor; ilk bölüm ${SIGN[p.ay.burcAraliklari[0]!.sign]} burcunun ${base.burcTema[p.ay.burcAraliklari[0]!.sign]} havasını, Ay'ın ${dilim(change.from)} yaptığı geçişten sonrası ise ${SIGN[change.sign]} burcunun ${base.burcTema[change.sign]} tonunu taşıyor.`, ['ayburc:' + change.sign]] : [en ? `A similar emotional tone may prevail for most of the day; the Moon carries the ${base.burcTema[p.ay.burcAraliklari[0]!.sign]} mood of ${SIGN[p.ay.burcAraliklari[0]!.sign]}.` : `Duygusal açıdan gün tek bir tonda ilerliyor; Ay ${SIGN[p.ay.burcAraliklari[0]!.sign]} burcunun ${base.burcTema[p.ay.burcAraliklari[0]!.sign]} havasını taşıyor.`, ['ayburc:' + p.ay.burcAraliklari[0]!.sign]]],
        [(() => { const nm0 = p.natal.yerlesim.find((x) => x.key === 'moon'); return nm0 ? [en ? `The Moon in your birth chart is in ${SIGN[nm0.sign]}${houses && nm0.house ? ` and in the ${ordH(nm0.house)}` : ''}; the basic tone of your emotional needs is ${base.burcTema[nm0.sign]}, and the Moon’s movements during the day may build on this foundation.` : `Doğum haritanızdaki Ay ${SIGN[nm0.sign]} burcunda${houses && nm0.house ? ` ve ${nm0.house}. evde` : ''}; duygusal ihtiyaçlarınızın temel tonu ${base.burcTema[nm0.sign]} bir çizgide ve günün Ay hareketleri bu temelin üzerine ekleniyor.`, []] as [string, string[]] : null; })(),
          t0 ? [en ? `The day’s emotional emphasis is ${nm(t0)}; ${Y.gezegen[t0.transiting]!.duygu} may be central to this theme.` : `Günün duygusal vurgusu ${nm(t0)}; ${Y.gezegen[t0.transiting]!.duygu} bu vurgunun merkezinde.`, [t0.id]] : null, B.find((t) => t.natal === 'moon') ? [en ? `Meanwhile, ${nm(B.find((t) => t.natal === 'moon')!)} is a long-term, deeper process running beneath these daily fluctuations.` : `Doğum haritanızdaki Ay'a gelen uzun vadeli ${nm(B.find((t) => t.natal === 'moon')!)} ise bu günlük dalgalanmaların altında süren daha derin bir süreç.`, [B.find((t) => t.natal === 'moon')!.id]] : null],
        [houses && p.ay.evAraliklari.length ? [en ? (p.ay.evAraliklari.length > 1
          ? `Because the Moon moves from your ${ordH(p.ay.evAraliklari[0]!.house)} to your ${ordH(p.ay.evAraliklari.at(-1)!.house)} during the day, emotions may be felt first around ${area(p.ay.evAraliklari[0]!.house)}, then around ${area(p.ay.evAraliklari.at(-1)!.house)}.`
          : `Because the Moon is moving through your ${ordH(p.ay.evAraliklari[0]!.house)}, emotions may be felt most around ${area(p.ay.evAraliklari[0]!.house)}.`) : p.ay.evAraliklari.length > 1
          ? `Ay gün içinde ${p.ay.evAraliklari[0]!.house}. evden ${p.ay.evAraliklari.at(-1)!.house}. eve geçtiği için duygular önce ${area(p.ay.evAraliklari[0]!.house)}, ardından ${area(p.ay.evAraliklari.at(-1)!.house)} çevresinde hissedilebilir.`
          : `Ay ${p.ay.evAraliklari[0]!.house}. evinizde ilerlediği için duygular en çok ${area(p.ay.evAraliklari[0]!.house)} çevresinde hissedilebilir.`, p.ay.evAraliklari.map((x) => `ayev:${x.house}`)] : null,
          p.gokyuzu.bosAy[0] ? [en ? `The void-of-course Moon period that begins ${dilim(p.gokyuzu.bosAy[0].start)} can be used as a calm pause for digesting what has happened so far, rather than for starting something new.` : `${up(dilim(p.gokyuzu.bosAy[0].start))} başlayan Boşlukta Ay dilimi, yeni bir şeye başlamaktan çok o ana kadar yaşananları sindirmek için sakin bir ara olarak kullanılabilir.`, [`bosay:${p.gokyuzu.bosAy[0].start}`]] : null],
        [evLine(duyguEv), lunLine, [en ? `Giving yourself room to rest and to name your feelings may help you follow ${change ? 'the day’s changing tone' : 'the day’s emotional flow'} more easily.` : `Kendinize dinlenme ve duygularınızı adlandırma alanı tanımak, ${change ? 'günün değişen tonunu' : 'günün duygusal akışını'} daha rahat takip etmenizi sağlayabilir.`, []]],
      ], 185);
    })();
    const et = A.length + B.length + C.length >= 2 ? mk([[top ? [en ? `In order of importance, ${GE.poss} leading influence is ${nm(top)}; ${A.length > 1 ? `it is followed by ${listEn(A.slice(1).map(nm))}.` : 'the other indicators are less prominent.'}` : `Önem sırasına göre ${G.gunun} öne çıkan etkisi ${nm(top)}; ${A.length > 1 ? `onu ${joinTr(A.slice(1).map(nm))} izliyor.` : 'öteki göstergeler daha ikincil kalıyor.'}`, [top.id, ...A.slice(1).map((t) => t.id)]] : null, B.length || A.some((t) => t.vade === 'uzun') ? [en ? (() => { const n1 = [...A, ...B].filter((t) => t.vade === 'uzun').length, n2 = [...A, ...C].filter((t) => t.vade === 'kisa').length; return `Of the calculated indicators, ${n1 ? sayi(n1) : 'none'} ${n1 === 1 ? 'is a long-term process' : 'are long-term processes'} and ${n2 ? sayi(n2) : 'none'} ${n2 === 1 ? 'is a short-term influence' : 'are short-term influences'}; the order of importance is an astrological ranking, not a likelihood of events.`; })() : `Hesaplanan göstergelerden ${sayi([...A, ...B].filter((t) => t.vade === 'uzun').length)} tanesi uzun vadeli süreç, ${sayi([...A, ...C].filter((t) => t.vade === 'kisa').length)} tanesi kısa süreli etki; önem sırası astrolojik bir sıralamadır, gerçekleşme olasılığı değildir.`, [...A, ...B].filter((t) => t.vade === 'uzun').slice(0, 1).map((t) => t.id)] : null]]) : null;
    const busy = zamanAkisi.bloklar.filter((b) => b.olaylar.some((o) => o.tur === 'kisisel'));
    const zaNames = [...new Set(busy.map((b) => b.ad.split(' (')[0]!.toLowerCase()))];
    const za = mk([[busy.length ? [en ? `${GE.Poss} personal astrological events occur mainly during the ${listEn(zaNames)} ${zaNames.length > 1 ? 'periods' : 'period'}.` : `Günün kişisel zamanlamaları en çok ${joinTr([...new Set(busy.map((b) => b.ad.split(' (')[0]!.toLocaleLowerCase('tr')))])} dilimlerinde yoğunlaşıyor.`, []] : [en ? 'There is no exact aspect timed to the hour in your personal chart on this day; changes are mostly limited to the Moon’s movement through signs and houses.' : `Bu gün kişisel haritanızda saatlik bir kesinleşme yok; değişimler daha çok Ay'ın burç ve ev hareketiyle sınırlı.`, []],
      change ? [en ? `The turning point of the day is the Moon entering ${SIGN[change.sign]} ${dilim(change.from)}${p.gokyuzu.bosAy[0] ? '; the short void-of-course Moon period just before it acts as a pause between phases' : ''}.` : `Günün dönüm noktası, Ay'ın ${dilim(change.from)} ${SIGN[change.sign]} burcuna geçmesi${p.gokyuzu.bosAy[0] ? '; hemen öncesindeki kısa Boşlukta Ay dilimi bir geçiş arası gibi duruyor' : ''}.`, [`ayburc:${change.sign}`]] : null,
      lun ? [en ? `The ${ltl(lun.tur)} takes place ${dilim(lun.at)}.` : `${LTUR[lun.tur]} ${dilim(lun.at)} gerçekleşiyor.`, [`lunasyon:${lun.tur}:${lun.at}`]] : null,
      zamanAkisi.arkaPlan.length ? [en ? `Beneath these hourly changes, ${sayi(zamanAkisi.arkaPlan.length)} long-term ${zamanAkisi.arkaPlan.length === 1 ? 'process continues' : 'processes continue'} in the background all day.` : `Bu saatlik değişimlerin altında ${sayi(zamanAkisi.arkaPlan.length)} uzun vadeli süreç gün boyunca arka planda sürüyor.`, zamanAkisi.arkaPlan.flatMap((x) => x.kaynak)] : null]]);
    return { kisisel: kisiselOz, ask: ao, kariyerPara: kp, duygusal: dz, etkiler: et, zamanAkisi: za };
  }

  // Sade sonuç (menünün en üstünde): menüde gösterilen ilk göstergeden; göstergesi olmayan menüde sakin gün cümlesi
  const firstOf = (...items: readonly Item[]) => items.flatMap((x) => x.kaynak).map((id) => byId.get(id)).find((t) => !!t) ?? null;
  /** İlk göstergeyle ters nitelikte olup aynı menüde gösterilen gösterge (önce günün hassas etkileri). */
  const karsiOf = (ilk: DailyTransit | null, ...items: readonly Item[]) => (ilk ? items.flatMap((x) => x.kaynak).map((id) => byId.get(id)).find((t) => !!t && ['uyumlu', 'zorlayici'].includes(VALENCE[t.type]!) && VALENCE[t.type] !== VALENCE[ilk.type]) ?? null : null);
  const menuSade = (menu: 'ask' | 'kariyerPara' | 'duygusal', ...items: readonly Item[]) => { const ilk = firstOf(...items); return sadeTransit(en ? GE.Gun : G.Gun, ilk, `${p.tarih}|${menu}`, { menu, karsi: karsiOf(ilk, ...items) }); };
  const sadeKisisel = sadeTransit(en ? GE.Gun : G.Gun, top, `${p.tarih}|kisisel`, { ev: houses ? top?.yasamAlanlari[0] ?? null : null });
  const sade = {
    kisisel: sadeKisisel,
    ask: menuSade('ask', ...ask.maddeler, ...ask.arkaPlan),
    kariyerPara: menuSade('kariyerPara', ...kariyer.maddeler, ...para.maddeler, ...kariyer.arkaPlan, ...para.arkaPlan),
    duygusal: menuSade('duygusal', ...duygusal.maddeler),
    etkiler: sadeKisisel,
  };

  return {
    surum: { yorum: DAILY_READING_VERSION, ...p.surum },
    ozet, ozetKaynak,
    kisisel, ask: { ...ask, not: askNote }, kariyerPara: { kariyer, para, not: paraNote }, duygusal, etkiler, zamanAkisi,
    genelOzet,
    sade,
    uyari: Y.uyari,
  };
}

export type DailyReading = ReturnType<typeof dailyReading>;

// ---------- Genel Gökyüzü (§9) ----------

const PHASE_TR: Record<string, string> = { new: 'Yeni Ay', firstQuarter: 'İlk Dördün', full: 'Dolunay', lastQuarter: 'Son Dördün' };
/** Gökyüzü olayı ayrıntısı (dokununca açılan alan, §9.2) ve Genel Gökyüzü Genel Özeti (150–220 kelime, §9.6). Kişisel veri yok. */
export function skyReading(s: SkyPacket, explain: (e: SkyPacket['events'][number]) => string, burcTema: Readonly<Record<string, string>>, opts: { readonly today: boolean }) {
  const en = isEn();
  const PLANET = PLANET_L, SIGN = SIGN_L, ASPECT = ASPECT_L;
  const theP = (k: string) => withThe(PLANET[k] ?? String(k));
  /** İngilizce evre olayının burcu (olay adından ayrıştırılmaz). */
  const evSign = new Map<object, string>();
  const tz = s.timeZone;
  const hm = (isoUtc: string) => Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainTime().toString().slice(0, 5);
  const lonAt = (body: string) => s.bodies.find((b) => b.key === body);
  const G = en ? (opts.today ? 'Today' : 'On the selected day') : opts.today ? 'Bugün' : 'Seçilen günde';
  type Ev = { at: string; ad: string; gezegenler: string[]; konum: string | null; anlam: string; onemli: boolean; tur: string; kaynak: string; iliski?: string };
  const evs: Ev[] = [];
  for (const e of s.events) {
    const kaynak = `olay:${e.kind}:${e.at}`;
    if (e.kind === 'moonPhase') {
      const ev = s.evreler.find((x) => x.at === e.at)!;
      if (en) {
        const x: Ev = { at: e.at, ad: `${({ new: 'New Moon', firstQuarter: 'First Quarter', full: 'Full Moon', lastQuarter: 'Last Quarter' } as Record<string, string>)[e.phase]} · ${fmtOrb(ev.degreeInSign)} ${SIGN[ev.sign]}`, gezegenler: ['Sun', 'Moon'], konum: `Moon ${fmtOrb(ev.degreeInSign)} ${SIGN[ev.sign]}`, anlam: explain(e), onemli: true, tur: 'evre', kaynak };
        evSign.set(x, SIGN[ev.sign]!);
        evs.push(x);
      } else evs.push({ at: e.at, ad: `${PHASE_TR[e.phase]} · ${SIGN[ev.sign]} ${fmtOrb(ev.degreeInSign)}`, gezegenler: ['Güneş', 'Ay'], konum: `Ay ${SIGN[ev.sign]} ${fmtOrb(ev.degreeInSign)}`, anlam: explain(e), onemli: true, tur: 'evre', kaynak });
    } else if (e.kind === 'ingress') evs.push({ at: e.at, ad: en ? `${PLANET[e.body]} enters ${SIGN[e.sign]}${e.retrograde ? ' (retrograde)' : ''}` : `${PLANET[e.body]} ${SIGN[e.sign]} burcuna geçiyor${e.retrograde ? ' (Retro)' : ''}`, gezegenler: [PLANET[e.body]!], konum: en ? `0° ${SIGN[e.sign]}` : `${SIGN[e.sign]} 0°`, anlam: explain(e), onemli: true, tur: 'gecis', kaynak });
    else if (e.kind === 'station') evs.push({ at: e.at, ad: en ? `${PLANET[e.body]} ${e.direction === 'retrograde' ? 'turns retrograde' : 'turns direct'}` : `${PLANET[e.body]} ${e.direction === 'retrograde' ? 'retro harekete başlıyor' : 'direkt harekete dönüyor'}`, gezegenler: [PLANET[e.body]!], konum: lonAt(e.body) ? `${SIGN[lonAt(e.body)!.sign]}` : null, anlam: explain(e), onemli: true, tur: 'durus', kaynak });
    else evs.push({ at: e.at, ad: `${PLANET[e.a]} ${ASPECT[e.type]!.sembol} ${PLANET[e.b]} · ${ASPECT[e.type]!.ad}`, gezegenler: [PLANET[e.a]!, PLANET[e.b]!], konum: [e.a, e.b].map((k) => lonAt(k)).every(Boolean) ? `${SIGN[lonAt(e.a)!.sign]} – ${SIGN[lonAt(e.b)!.sign]}` : null, anlam: explain(e), onemli: ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(e.b) || ['sun', 'mars'].includes(e.a), tur: 'aci', kaynak });
  }
  for (const x of s.ayAcilari) evs.push(en ? { at: x.at, ad: `Moon ${ASPECT[x.type]!.sembol} ${PLANET[x.body]} · ${ASPECT[x.type]!.ad}`, gezegenler: ['Moon', PLANET[x.body]!], konum: null, anlam: `This brief ${ASPECT[x.type]!.ad.toLowerCase()} between the Moon and ${theP(x.body)} may influence the emotional tone for a few hours.`, onemli: x.body === 'sun', tur: 'ay-aci', kaynak: `ayaci:${x.body}:${x.at}` } : { at: x.at, ad: `Ay ${ASPECT[x.type]!.sembol} ${PLANET[x.body]} · ${ASPECT[x.type]!.ad}`, gezegenler: ['Ay', PLANET[x.body]!], konum: null, anlam: `Ay'ın ${PLANET[x.body]} ile kısa süreli ${ASPECT[x.type]!.ad.toLocaleLowerCase('tr')} açısı; gün içindeki duygusal tonu birkaç saatliğine renklendiren bir temas olarak okunur.`, onemli: x.body === 'sun', tur: 'ay-aci', kaynak: `ayaci:${x.body}:${x.at}` });
  for (const v of s.bosAy) evs.push({ at: v.start, ad: en ? 'Void-of-course Moon' : 'Boşlukta Ay', gezegenler: [en ? 'Moon' : 'Ay'], konum: null, anlam: en ? `Time window: ${vocRange(v, s.date, tz)}. ${s.yontem.bosAy}` : `${vocRange(v, s.date, tz)} arası. ${s.yontem.bosAy}`, onemli: false, tur: 'bos-ay', kaynak: `bosay:${v.start}` });
  for (const t of s.tutulmalar) {
    // Tutulma, aynı lunasyonun (Yeni Ay / Dolunay) kendisidir: ayrı olay olarak sayılmaz, evre adına eklenir (denetim G7)
    const ph = evs.find((e) => e.tur === 'evre' && Math.abs(Date.parse(e.at) - Date.parse(t.at)) < 12 * 3_600_000);
    const TT: Record<string, string> = en ? { total: 'total', annular: 'annular', hybrid: 'hybrid', partial: 'partial', penumbral: 'penumbral' } : { total: 'tam', annular: 'halkalı', hybrid: 'karma', partial: 'parçalı', penumbral: 'yarıgölge' };
    if (ph && en) { ph.ad = `${ph.ad} · ${t.kind === 'solar' ? 'Solar' : 'Lunar'} eclipse (${TT[t.type]})`; ph.anlam = `${ph.anlam} This lunation is also ${an(TT[t.type]!)} ${t.kind === 'solar' ? 'solar' : 'lunar'} eclipse; eclipses are interpreted as symbolic periods when New Moon and Full Moon themes are experienced more intensely. ${s.yontem.tutulma}`; continue; }
    if (en) { evs.push({ at: t.at, ad: `${t.kind === 'solar' ? 'Solar' : 'Lunar'} eclipse (${TT[t.type]})`, gezegenler: ['Sun', 'Moon'], konum: null, anlam: `${s.yontem.tutulma} Eclipses are interpreted as symbolic periods when New Moon and Full Moon themes are experienced more intensely.`, onemli: true, tur: 'tutulma', kaynak: `tutulma:${t.at}` }); continue; }
    if (ph) { ph.ad = `${ph.ad} · ${t.kind === 'solar' ? 'Güneş' : 'Ay'} tutulması (${TT[t.type]})`; ph.anlam = `${ph.anlam} Bu lunasyon aynı zamanda ${TT[t.type]} bir ${t.kind === 'solar' ? 'Güneş' : 'Ay'} tutulması; tutulmalar Yeni Ay ve Dolunay temalarının daha vurgulu yaşandığı sembolik dönemler olarak yorumlanır. ${s.yontem.tutulma}`; continue; }
    evs.push({ at: t.at, ad: t.kind === 'solar' ? `Güneş tutulması (${{ total: 'tam', annular: 'halkalı', hybrid: 'karma', partial: 'parçalı', penumbral: 'yarıgölge' }[t.type]})` : `Ay tutulması (${{ total: 'tam', annular: 'halkalı', hybrid: 'karma', partial: 'parçalı', penumbral: 'yarıgölge' }[t.type]})`, gezegenler: ['Güneş', 'Ay'], konum: null, anlam: `${s.yontem.tutulma} Tutulmalar, Yeni Ay ve Dolunay temalarının daha vurgulu yaşandığı sembolik dönemler olarak yorumlanır.`, onemli: true, tur: 'tutulma', kaynak: `tutulma:${t.at}` });
  }
  evs.sort((a, b) => a.at.localeCompare(b.at));
  // İlişki: aynı gün içindeki önemli olaylar arasındaki zaman bağı
  const imp = evs.filter((e) => e.onemli);
  for (const [i, e] of imp.entries()) {
    const prev = imp[i - 1];
    if (prev && Date.parse(e.at) - Date.parse(prev.at) >= 60_000) { const dm = Math.round((Date.parse(e.at) - Date.parse(prev.at)) / 60_000); e.iliski = en ? `This occurs ${sureMetni(dm)} after “${prev.ad}”. The two events can be interpreted together in the context of the day.` : `${prev.ad} olayından ${sureMetni(dm)} sonra gerçekleşiyor; iki olay günün aynı akışının parçaları olarak birlikte okunabilir.`; }
  }
  const olaylar = evs.map((e) => ({ ...e, saat: hm(e.at) }));
  // Genel Özet (150–220 kelime, §9.6): kronolojik sentez. Genel Özet standardı gereği rakam ve saat yerine gün dilimi
  // kullanılır (saatler olay listesinde); olaylar arasındaki bağ ve günün akışı anlatılır.
  const dilim = (isoUtc: string) => { const h = Number(hm(isoUtc).slice(0, 2)); if (en) return h < 6 ? 'in the early hours' : h < 12 ? 'in the morning' : h < 14 ? 'around midday' : h < 17 ? 'in the afternoon' : h < 22 ? 'in the evening' : 'late at night'; return h < 6 ? 'gecenin erken saatlerinde' : h < 12 ? 'sabah saatlerinde' : h < 14 ? 'öğle saatlerinde' : h < 17 ? 'öğleden sonra' : h < 22 ? 'akşam saatlerinde' : 'gece geç saatlerde'; };
  /**
   * Bölümlerin anlatımı gerçek süreye uyar (burç denetimi: Ay 23:56'da geçerken "günün geri kalanı" 3 dakikaydı): geçişten
   * önce ya da sonra bir saatten az kalıyorsa o bölüm "günün ilk / son dakikaları" olarak anılır.
   */
  const skyParts = (s0: string, s1: string, fromIso: string) => {
    const once = (Date.parse(fromIso) - Date.parse(s.dayStartUtc)) / 60_000, sonra = (Date.parse(s.dayEndUtc) - Date.parse(fromIso)) / 60_000;
    if (en) {
      const b0 = burcTema[s0]!, b1 = burcTema[s1]!;
      if (sonra < 60) return `For almost the whole day ${an(b0)} mood prevails; the ${b1} tone begins only in the last minutes of the day.`;
      if (once < 60) return `After the first minutes of the day, ${an(b1)} tone takes over.`;
      if (sonra < 180) return `For most of the day ${an(b0)} mood prevails; the ${b1} tone begins in the last hours of the day.`;
      return `While ${an(b0)} mood prevails in the first part, the rest of the day takes on ${an(b1)} tone.`;
    }
    if (sonra < 60) return `Günün neredeyse tamamında ${burcTema[s0]} bir hava hâkim; ${burcTema[s1]} ton ancak günün son dakikalarında başlıyor.`;
    if (once < 60) return `Günün ilk dakikalarından sonra ${burcTema[s1]} bir ton hâkim oluyor.`;
    if (sonra < 180) return `Günün büyük bölümünde ${burcTema[s0]} bir hava hâkim; ${burcTema[s1]} ton günün son saatlerinde başlıyor.`;
    return `İlk bölümde ${burcTema[s0]} bir hava hâkimken, günün geri kalanı ${burcTema[s1]} bir tona bürünüyor.`;
  };
  const paras: string[] = [];
  const src: string[] = [];
  const a0 = s.ayBurcAraliklari;
  const sunB = s.bodies.find((b) => b.key === 'sun');
  paras.push((en ? [
    a0.length > 1
      ? `${G}, the Moon’s change of sign divides the day into two phases: the day begins with the Moon in ${SIGN[a0[0]!.sign]}, and the Moon enters ${SIGN[a0[1]!.sign]} ${dilim(a0[1]!.from)}. ${skyParts(a0[0]!.sign, a0[1]!.sign, a0[1]!.from)}`
      : `${G}, the Moon moves through ${SIGN[a0[0]!.sign]} all day; the overall tone of the sky stays ${burcTema[a0[0]!.sign]}.`,
    sunB ? `With the Sun moving through ${SIGN[sunB.sign]}, the day may have ${an(burcTema[sunB.sign]!)} underlying tone.` : '',
  ] : [
    a0.length > 1
      ? `${G} gökyüzünün akışı Ay'ın burç değiştirmesiyle iki bölüme ayrılıyor: gün ${SIGN[a0[0]!.sign]} burcundaki Ay ile başlıyor, Ay ${dilim(a0[1]!.from)} ${SIGN[a0[1]!.sign]} burcuna geçiyor. ${skyParts(a0[0]!.sign, a0[1]!.sign, a0[1]!.from)}`
      : `${G} Ay gün boyunca ${SIGN[a0[0]!.sign]} burcunda ilerliyor; gökyüzünün genel tonu ${burcTema[a0[0]!.sign]} bir çizgide kalıyor.`,
    sunB ? `Güneş ${SIGN[sunB.sign]} burcunda ilerlediği için günün geniş arka planı ${burcTema[sunB.sign]} bir tonda.` : '',
  ]).filter(Boolean).join(' '));
  src.push(...a0.map((x) => `ayburc:${x.sign}`));
  const ordered = imp.filter((e) => !(e.tur === 'gecis' && e.gezegenler[0] === PLANET.moon));
  if (ordered.length) {
    const sayEn = (e: Ev) => {
      const first = e.anlam.split(/(?<=[.!?])\s+/u)[0]!.replace(/^This (harmonious |challenging )?(aspect|ingress|station)(,?)\s*/u, 'This $2$3 ');
      const aName = e.ad.split(' · ')[1]?.toLowerCase() ?? '';
      const label = e.tur === 'evre' ? `the ${e.ad.split(' · ')[0]} in ${evSign.get(e) ?? ''}`
        : e.tur === 'aci' ? `the ${aName} between ${withThe(e.gezegenler[0]!)} and ${withThe(e.gezegenler[1]!)}`
          : e.tur === 'ay-aci' ? `the Moon’s ${aName} with ${withThe(e.gezegenler[1]!)}`
            : e.tur === 'tutulma' ? an(e.ad.toLowerCase())
              : withThe(e.ad.replace(/ · .*$/u, '').replace(/ \(retrograde\)$/u, ' while retrograde'));
      const verb = e.tur === 'evre' || e.tur === 'tutulma' ? ' takes place' : e.tur === 'aci' || e.tur === 'ay-aci' ? ' becomes exact' : '';
      return `${dilim(e.at)} ${label}${verb}${first && first.length > 25 && e.tur !== 'evre' ? `; ${first.charAt(0).toLowerCase()}${first.slice(1).replace(/\.$/u, '')}` : ''}`;
    };
    const say = (e: Ev) => {
      if (en) return sayEn(e);
      // Özne korunur ("bu açı, …"); yalnız niteleme düşer (burç denetimi: öznesi düşmüş "…; ilişkiler … ile ilişkilendirilir")
      const first = e.anlam.split(/(?<=[.!?])\s+/u)[0]!.replace(/^Bu (uyumlu |zorlayıcı )?(açı|geçiş|durum)(,?)\s*/u, 'Bu $2$3 ');
      const label = e.tur === 'evre' ? `${e.ad.split(' · ')[1]?.split(' ')[0] ?? ''} burcunda ${e.ad.split(' · ')[0]}` : e.tur === 'aci' ? `${e.gezegenler[0]} ile ${e.gezegenler[1]} arasındaki ${e.ad.endsWith('Kavuşum') ? 'kavuşum' : `${e.ad.split(' · ')[1]!.toLocaleLowerCase('tr')} açı`}` : e.ad.replace(/ · .*$/u, '').replace(/ burcuna geçiyor \(Retro\)$/u, ' burcuna retro hareketle geçiyor');
      // Geçiş ve duruş adları zaten fiil içerir ("… burcuna geçiyor", "… retro harekete başlıyor"): ikinci fiil eklenmez
      // (denetçi gezinti bulgusu 2: "geçiyor yaşanıyor").
      const verb = e.tur === 'evre' ? ' gerçekleşiyor' : e.tur === 'aci' ? ' kesinleşiyor' : /(yor|ıyor|iyor|uyor|üyor)$/u.test(label) ? '' : ' yaşanıyor';
      return `${dilim(e.at)} ${label}${verb}${first && first.length > 25 && e.tur !== 'evre' ? `; ${first.charAt(0).toLocaleLowerCase('tr')}${first.slice(1).replace(/\.$/u, '')}` : ''}`;
    };
    const lines = ordered.slice(0, 3).map(say);
    paras.push(en ? `The day’s main events unfold in this order. ${cap(lines.join('. Then, '))}.` : `Gün içindeki önemli olaylara zaman sırasıyla bakıldığında ${lines.join('. Ardından ')}.`);
    const ev = ordered.find((e) => e.tur === 'evre');
    if (ev && en) {
      const ecl = ev.ad.includes('eclipse') ? ` Because it coincides with ${an(ev.ad.split(' · ').at(-1)!.toLowerCase())}, this lunation is traditionally given greater significance.` : '';
      const second = ev.anlam.split(/(?<=[.!?])\s+/u).slice(1, 2).join(' ');
      paras.push(`The ${ev.ad.split(' · ')[0]} is one of the turning points of the main cycle between the Sun and the Moon; ${second ? `${second.charAt(0).toLowerCase()}${second.slice(1)}` : 'this moment can be read as a symbolic frame for awareness and review.'}${ecl}`);
    } else if (ev) {
      const ecl = ev.ad.includes('tutulması') ? ` ${ev.ad.split(' · ').at(-1)!.replace(/^(\p{Lu})/u, (m) => m)} ile birlikte gerçekleştiği için bu evre daha vurgulu bir lunasyon olarak okunur.` : '';
      paras.push(`${ev.ad.split(' · ')[0]}, Güneş ile Ay arasındaki ana döngünün dönüm noktalarından biri; ${ev.anlam.split(/(?<=[.!?])\s+/u).slice(1, 2).join(' ').replace(/^(\p{Lu})/u, (m) => m.toLocaleLowerCase('tr')) || 'bu anı farkındalık ve değerlendirme için sembolik bir çerçeve olarak okumak mümkün.'}${ecl}`);
    }
    if (a0.length > 1 && ev && wc(paras.join(' ')) < (en ? 200 : 150)) paras.push(en ? `The Moon’s change of sign and the ${ev.ad.split(' · ')[0]} follow each other in the same day’s flow; the shift in focus coincides on the same day with ${({ 'Full Moon': 'a moment of completion and visibility', 'New Moon': 'the start of a new cycle', 'First Quarter': 'a time for action and decisions', 'Last Quarter': 'a time for review and letting go' } as Record<string, string>)[ev.ad.split(' · ')[0]!]}.` : `Ay'ın burç değiştirmesi ile ${ev.ad.split(' · ')[0]} aynı günün akışında birbirini izliyor; önce ilgi alanı değişiyor, ardından gün ${ev.ad.split(' · ')[0] === 'Dolunay' ? 'bir tamamlanma ve görünür olma anıyla' : 'yeni bir döngünün başlangıcıyla'} sürüyor.`);
    src.push(...ordered.slice(0, 3).map((e) => e.kaynak));
  }
  if (s.ayAcilari.length) { paras.push(en ? `During the day the Moon forms brief aspects with ${withThe(listEn([...new Set(s.ayAcilari.map((x) => PLANET[x.body]!))]))}; these passing contacts may influence the emotional tone at different times of day and do not indicate a personal influence.` : `Ay gün boyunca ${joinTr([...new Set(s.ayAcilari.map((x) => PLANET[x.body]!))])} ile kısa süreli açılar kuruyor; bunlar duygusal tonu saat saat değiştiren geçici temaslardır ve kişisel bir etki bildirmez.`); src.push(...s.ayAcilari.map((x) => `ayaci:${x.body}:${x.at}`)); }
  if (s.bosAy.length) { paras.push(en ? `The Moon is void of course for a while ${dilim(s.bosAy[0]!.start)}; this interval is interpreted as a transitional window better suited to finishing current tasks than to new beginnings, and it does not mean a negative outcome.` : `Ay ${dilim(s.bosAy[0]!.start)} bir süre boşlukta kalıyor; bu ara yeni başlangıçlardan çok mevcut işleri tamamlamaya uygun bir geçiş dilimi olarak yorumlanır ve olumsuz bir sonuç anlamına gelmez.`); src.push(`bosay:${s.bosAy[0]!.start}`); }
  const next = s.yaklasan.find((y) => y.olay === 'yeniay' || y.olay === 'dolunay' || y.olay === 'retro' || y.olay === 'direkt');
  if (next) {
    const days = Math.max(1, Math.round((Date.parse(next.at) - Date.parse(s.dayEndUtc)) / 86_400_000) + 1);
    paras.push(en ? `Looking ahead, the next major event, in ${sayi(days)} ${days === 1 ? 'day' : 'days'}, is ${({ yeniay: 'the New Moon', dolunay: 'the Full Moon', retro: `${theP(next.body!)}’s retrograde station`, direkt: `${theP(next.body!)}’s turn to direct motion` } as Record<string, string>)[next.olay]}. This is general sky information; personal influences are calculated separately in the Effects on My Chart tab.` : `İleriye bakıldığında sıradaki önemli olay ${sayi(days)} gün sonraki ${{ yeniay: 'Yeni Ay', dolunay: 'Dolunay', retro: `${PLANET[next.body!]} retrosu`, direkt: `${PLANET[next.body!]} direkt dönüşü` }[next.olay as 'yeniay']}. Bu genel gökyüzü bilgisidir; kişisel etkiler Haritama Etkisi sekmesinde ayrıca hesaplanır.`);
    src.push(`yaklasan:${next.olay}:${next.at}`);
  }
  // Paragraf sayısı: kısa paragraflar birleşir (en çok dört)
  while (paras.length > 4) { const last = paras.pop()!; paras[paras.length - 1] += ` ${last}`; }
  const genelOzet = evs.length >= 2 || a0.length > 1 ? { paragraflar: paras, kaynak: src } : null;
  return { olaylar, genelOzet };
}
