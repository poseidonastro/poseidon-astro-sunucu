import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import type { DailyPacket, DailyTransit, Lunation, SkyPacket, TimeBlock } from '../../astrology/daily-engine.ts';
import type { DailyContent } from '../../astrology/daily-personal.ts';
import { DAILY_ORB_POLICY } from '../../astrology/orb-policy.ts';
import { passPosition, type PassPosition } from '../../astrology/transit-analysis.ts';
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
export const loadDailyYorum = (): DailyYorum =>
  YorumFile.parse(JSON.parse(readFileSync(new URL('../../../content/astro/gunluk-yorum.json', import.meta.url), 'utf8')));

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
const VALENCE: Record<string, 'uyumlu' | 'zorlayici' | 'kavusum'> = { trine: 'uyumlu', sextile: 'uyumlu', square: 'zorlayici', opposition: 'zorlayici', conjunction: 'kavusum' };
const DURUM: Record<string, string> = { yaklasan: 'yaklaşan', kesinlesen: 'gün içinde kesinleşen', uzaklasan: 'uzaklaşan' };
const AXIS_POINT = new Set(['ascendant', 'midheaven', 'descendant', 'imumCoeli']);

export type Item = { readonly baslik: string; readonly metin: string; readonly kaynak: readonly string[]; readonly teknik?: string };
export type Summary = { readonly paragraflar: readonly string[]; readonly kaynak: readonly string[] } | null;
export type EffectCard = {
  readonly id: string; readonly baslik: string; readonly transit: string; readonly natal: string; readonly aci: string; readonly sembol: string;
  readonly orb: string; readonly durum: string; readonly retro: boolean; readonly vade: 'Kısa süreli' | 'Uzun vadeli';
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
export const evSira = (h: number) => SIRA[h] ?? `${h}.`;
export const sayi = (n: number) => (n === 0 ? 'sıfır' : `${ON[Math.floor(n / 10)]}${n >= 10 && n % 10 ? ' ' : ''}${BIR[n % 10]}`.trim());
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
  const from = day(v.start) < date ? `önceki gün ${time(v.start)}` : time(v.start);
  const to = day(v.end) > date ? `ertesi gün ${time(v.end)}` : time(v.end);
  return `${from}–${to}`;
}
/** Süre metni: "0 saat 7 dakika" değil "7 dakika"; tam saatte "2 saat" (burç denetimi 2). */
export function sureMetni(dk: number): string {
  const h = Math.floor(dk / 60), m = dk % 60;
  return h && m ? `${h} saat ${m} dakika` : h ? `${h} saat` : `${m} dakika`;
}
/** "… temaları temasını" kurulmaz: ifade zaten "temaları" ile bitiyorsa yalnız ek alır. */
const temaEk = (t: string, e: 'nı' | 'yla') => (t.endsWith('temaları') ? `${t}${e}` : `${t} tema${e === 'nı' ? 'sını' : 'sıyla'}`);
const up = (t: string) => { const UP: Record<string, string> = { i: 'İ', ı: 'I', ç: 'Ç', ğ: 'Ğ', ö: 'Ö', ş: 'Ş', ü: 'Ü' }; return (UP[t[0]!] ?? t[0]!.toLocaleUpperCase('tr')) + t.slice(1); };

export function dailyReading(p: DailyPacket, Y: DailyYorum, base: Pick<DailyContent, 'evTema' | 'burcTema'>, opts: { readonly today: boolean }) {
  const tz = p.saatDilimi;
  const hm = (isoUtc: string) => Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainTime().toString().slice(0, 5);
  const dmy = (isoUtc: string) => { const d = Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainDate(); return `${String(d.day).padStart(2, '0')}.${String(d.month).padStart(2, '0')}.${d.year}`; };
  const G = opts.today ? { gun: 'bugün', Gun: 'Bugün', gunun: 'bugünün' } : { gun: 'seçilen günde', Gun: 'Seçilen günde', gunun: 'seçilen günün' };
  /** Gün dilimi (Genel Özet'te saat yerine; §20 örneğindeki "akşam gerçekleşen Dolunay" gibi). */
  const dilim = (isoUtc: string) => { const h = Number(hm(isoUtc).slice(0, 2)); return h < 6 ? 'gece saatlerinde' : h < 12 ? 'sabah saatlerinde' : h < 14 ? 'öğle saatlerinde' : h < 17 ? 'öğleden sonra' : h < 22 ? 'akşam saatlerinde' : 'gece geç saatlerde'; };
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
  const Pn = (k: string) => PLANET[k] ?? k;
  /** Açının dinamik öbeği, yere göre çeşitlenir: aynı ifade bir okumada sürekli tekrarlanmaz (denetim G5, §19). */
  const dyn = (type: string, key: string) => pick(Y.aci[type]!.dinamikler, `dyn-${type}|${key}`);
  const Nn = (k: string) => POINT[k] ?? k;
  const area = (h: number) => base.evTema[String(h)] ?? `${h}. ev`;
  /**
   * Açının ikinci ucu. Gezegen kendi doğum konumuyla açı yapıyorsa "Satürn'ün Satürn ile" yazılmaz, "kendi doğum konumuyla"
   * yazılır; temalar da kendisiyle eşleştirilmez (burç denetimi 06.12.2026).
   */
  const self = (t: DailyTransit) => t.transiting === t.natal;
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
  const orbPhrase = (t: DailyTransit) => (dayMin(t) ? `gün içindeki en dar orb ${fmtOrb(t.orbEnKucuk)}` : `orb ${fmtOrb(t.orbOgle)}`);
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
    // Bu dönemde geride ve ileride kesinleşme varsa orb daralırken de "kesinleşmeler arası" (aşama cümlesiyle aynı)
    return f === 'daralan' ? 'orbu daralan (bu geçişte yeni kesinleşme yok)' : f === 'acilan' ? (gecmisKesin(t) ? 'kesinleşmeler arası' : 'kesinleşme öncesi, orbu geçici olarak açılan')
      : f === 'yaklasan' && gecmisKesin(t) ? 'kesinleşmeler arası, yaklaşan' : DURUM[f]!;
  };
  const timing = (t: DailyTransit) => {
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
  const technical = (t: DailyTransit) => [
    t.transiting === 'moon' ? `Gün içinde en dar orb ${fmtOrb(t.orbEnKucuk)}` : fmtOrb(t.orbEnKucuk) === fmtOrb(t.orbOgle) ? `Öğle 12:00 orbu ${fmtOrb(t.orbOgle)} (gün içinde en dar)` : `Öğle 12:00 orbu ${fmtOrb(t.orbOgle)} · gün içinde en dar ${fmtOrb(t.orbEnKucuk)}`, durumAd(t),
    t.kapsam === 'hassas' ? (t.transiting !== 'moon' && t.orbOgle <= DAILY_ORB_POLICY.hassas ? 'hassas etki (1° içinde)' : 'hassas etki (gün içinde 1° içine giriyor)') : `arka plan etkisi (${String(DAILY_ORB_POLICY.arkaPlan[t.transiting] ?? 1).replace('.', ',')}° sınırı)`,
    t.vade === 'uzun' ? 'uzun vadeli' : 'kısa süreli',
    houses && t.transitEv ? `${Pn(t.transiting)} ${t.transitEv}. evde` : null, houses && t.hedefEv ? `${Nn(t.natal)} ${t.hedefEv}. evde` : null,
  ].filter(Boolean).join(' · ');
  /** Uzun süren etkinin ölçeği: her yerde aynı eşik (aynı açı bir yerde haftalar, başka yerde aylar olmaz). */
  const yayilan = (t: DailyTransit) => ((t.gecis?.sureGun ?? 0) > 60 ? 'aylara' : 'haftalara');
  const passText = (t: DailyTransit) => {
    const g = t.gecis;
    if (!g) return null;
    const o = String(g.orb).replace('.', ',');
    // Geçmiş tarih geçmiş zamanla yazılır ("08.05.2026 tarihinde kesinleşti")
    const verb = (ats: readonly string[]) => pick(ats.every((x) => Date.parse(x) < noonMs - 43_200_000) ? ['kesinleşti', 'tam açıya ulaştı', 'en dar noktasına geldi'] : ['kesinleşiyor', 'tam açıya ulaşıyor', 'en dar noktasına geliyor'], `passkesin|${t.id}`);
    const sayi = (n: number) => ({ 2: 'iki', 3: 'üç', 4: 'dört' } as Record<number, string>)[n] ?? String(n);
    /** Kesinleşme cümlesi: biri geride, biri ileride olan tarihler tek fiile bağlanmaz. */
    const kes = (ats: readonly string[], neden = ''): string => {
      const gecmis = ats.filter((x) => Date.parse(x) < noonMs - 43_200_000), ileri = ats.filter((x) => !gecmis.includes(x)), ex = ats.map((x) => dmy(x));
      if (gecmis.length && ileri.length) return `${neden}${joinTr(gecmis.map((x) => dmy(x)))} tarihinde ${verb(gecmis)}, ${joinTr(ileri.map((x) => dmy(x)))} tarihinde yeniden ${verb(ileri)}`;
      return ex.length > 1 ? `${neden}${sayi(ex.length)} kez ${verb(ats)} (${joinTr(ex)})` : `${ex[0]} tarihinde ${verb(ats)}`;
    };
    const parts: string[] = [];
    if (g.giris) parts.push(Date.parse(g.giris) <= noonMs ? pick([`${dmy(g.giris)} tarihinde başladı`, `${dmy(g.giris)} itibarıyla etkin`, `${dmy(g.giris)} gününden beri sürüyor`], `passgiris|${t.id}`) : `${dmy(g.giris)} tarihinde başlıyor`);
    if (g.donemler.length > 1) {
      // Geçiş birden çok orb içi dönemden oluşuyor (burç denetimi 2): kesinleşmeler dönemlerine göre, aradaki orb dışı
      // aralıklar tarihleriyle yazılır; okuyucu "yaklaşıyor" ile aylar sonraki tam açıyı birbirine bağlamaz.
      g.donemler.forEach((d, i) => {
        const ats = g.kesinler.filter((k) => k.at >= d.giris && k.at <= d.cikis).map((k) => k.at);
        if (ats.length) parts.push(kes(ats));
        const nx = g.donemler[i + 1];
        if (nx) parts.push(`${dmy(d.cikis)} ile ${dmy(nx.giris)} arasında ${o}° sınırının dışında ${Date.parse(nx.giris) <= noonMs ? 'kaldı' : 'kalıyor'}`);
      });
    } else {
      const ats = g.kesinler.map((k) => k.at);
      if (ats.length) parts.push(kes(ats, `${pick(['retro hareket nedeniyle', 'gerileme döngüsü yüzünden', 'retro dönem içinde'], `passretro|${t.id}`)} `));
    }
    if (g.cikis) parts.push(pick([`${dmy(g.cikis)} tarihinde bu orbun dışına çıkıyor`, `${dmy(g.cikis)} itibarıyla etki alanından ayrılıyor`, `etkisi ${dmy(g.cikis)} tarihine kadar sürüyor`], `passcikis|${t.id}`));
    if (!parts.length) return null;
    const span = yayilan(t);
    // Aşama cümlesi zamanlama cümlesiyle aynı evreden (faz) ve aynı orb içi dönemden yazılır; ikisi çelişmez (burç denetimi B3, 2)
    const f = faz(t);
    const ps = pos(t);
    const past = gecmisKesin(t), future = (ps?.ileride.length ?? 0) > 0, sonra = sonrakiDonemde(t);
    const asama = f === 'kesinlesen' ? ''
      : past && future ? 'Şu an kesinleşmeler arasındaki aşamadasınız.'
        : future ? (g.asama === 'baslangic' ? 'Şu an etkinin başlangıç aşamasındasınız.' : 'Şu an kesinleşme öncesi aşamadasınız.')
          : past ? (sonra ? 'Bu dönemdeki kesinleşme geride kaldı; açı, orb yeniden girildiğinde bir kez daha kesinleşiyor.' : f === 'daralan' ? 'Son kesinleşme geride kaldı; etki bu geçişin son bölümünde sürüyor.' : 'Şu an kesinleşme sonrası, etkinin çözülme aşamasındasınız.')
            : sonra ? 'Bu orb döneminde tam açı oluşmuyor; kesinleşme, aradaki orb dışı aralıktan sonraki dönemde.' : '';
    const lead = pick([`${o}° orb ile bakıldığında bu bağlantı`, `Zamanlama açısından (${o}° orb) bu açı`, `Arka plan orbu ${o}° alındığında bu süreç`], `pass|${t.id}`);
    const tail = pick([`tek günlük bir olay değil, ${span} yayılan bir süreç.`, `etkisi ${span} uzanıyor.`, `bu, ${span} yayılan bir zaman çizgisinin parçası.`], `passtail|${t.id}`);
    return `${lead} ${joinTr(parts)}; ${tail} ${asama}`.trim();
  };
  const areaText = (t: DailyTransit) => {
    if (!houses || (!t.transitEv && !t.hedefEv)) return null;
    const bits: string[] = [];
    const v = pick([0, 1, 2], 'area');
    if (t.transitEv) bits.push(v === 1 ? `${Pn(t.transiting)} şu sıralar ${t.transitEv}. evinizde ilerliyor` : v === 2 ? `${Pn(t.transiting)} doğum haritanızın ${t.transitEv}. evinde bulunuyor` : `${Pn(t.transiting)} doğum haritanızın ${t.transitEv}. evinden geçiyor`);
    if (t.hedefEv && !AXIS_POINT.has(t.natal)) bits.push(`${v === 1 ? 'açının hedefi olan' : v === 2 ? 'doğumdaki' : 'doğum haritanızdaki'} ${Nn(t.natal)} ${t.hedefEv}. evde${t.hedefYonettigi.length ? ` ve ${joinTr(t.hedefYonettigi.map((h) => `${h}.`))} evin yöneticisi` : ''}`);
    const rh = joinTr(t.transitYonettigi.map((h) => `${h}.`));
    const ruled = t.transitYonettigi.length && t.transiting !== 'moon' ? ` ${pick([`${Pn(t.transiting)} ayrıca haritanızda ${rh} evi yönetiyor.`, `Haritanızda ${rh} evin yöneticisi de ${Pn(t.transiting)}.`, `${Pn(t.transiting)}, yönettiği ${rh} ev üzerinden de bu temaya bağlanıyor.`], `ruled|${t.id}`)}` : '';
    const LINK = ['Bu nedenle bağlantı, {a} ile {b} arasında kuruluyor.', 'Böylece {a} ile {b} aynı temada buluşuyor.', 'Konu, {a} ile {b} arasında bir köprü kuruyor.'];
    const link = t.transitEv && t.hedefEv && t.transitEv !== t.hedefEv ? ` ${pick(LINK, `link|${t.id}`).replace('{a}', area(t.transitEv)).replace('{b}', area(t.hedefEv))}` : t.transitEv ? ` Konu en çok ${area(t.transitEv)} alanında hissedilebilir.` : '';
    return `${up(joinTr(bits))}.${ruled}${link}`;
  };
  let relCount = 0;
  const related = (t: DailyTransit) => {
    const o = T.find((u) => u !== t && active(u) && u.transiting !== t.transiting && Y.gezegen[u.transiting]!.hedef !== Y.gezegen[t.transiting]!.hedef && u.kapsam === 'hassas' && (u.natal === t.natal || (houses && u.yasamAlanlari.some((h) => t.yasamAlanlari.includes(h)))) && VALENCE[u.type] !== VALENCE[t.type] && VALENCE[u.type] !== 'kavusum' && VALENCE[t.type] !== 'kavusum');
    if (!o || relCount >= 2) return null;
    relCount++;
    if (relCount === 2) return { id: o.id, text: `Bu tema, ${ek(Pn(o.transiting), 'genitive')} ${ile(o)} ${ASPECT[o.type]!.ad.toLocaleLowerCase('tr')} açısıyla birlikte düşünüldüğünde ${VALENCE[o.type] === 'uyumlu' ? 'destek bulan' : 'ayarlama isteyen'} bir başka yöne de açılıyor.` };
    return { id: o.id, text: `Aynı alana dokunan ${ek(Pn(o.transiting), 'genitive')} ${ile(o)} ${ASPECT[o.type]!.ad.toLocaleLowerCase('tr')} açısı ${VALENCE[o.type] === 'uyumlu' ? 'destekleyici' : 'dengeleme isteyen'} bir başka gösterge; ikisi birlikte, ${Y.gezegen[t.transiting]!.hedef} ile ${Y.gezegen[o.transiting]!.hedef} arasında bilinçli bir denge kurmayı düşündürüyor.` };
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
    const lead = menu === 'duygu' ? 'Duygusal açıdan' : `${MENU_AD[menu]} açısından`;
    const when = t.kesinlesmeler.length ? `saat ${t.kesinlesmeler.map(hm).join(' ve ')} itibarıyla kesinleşen` : faz(t) === 'yaklasan' ? 'kesinleşmeye yaklaşan' : 'etkisini sürdüren';
    const orbTxt = t.transiting === 'moon' || t.kesinlesmeler.length ? '' : ` (${orbPhrase(t)})`;
    const asp = ASPECT[t.type]!.ad.toLocaleLowerCase('tr');
    const S1 = [
      `${lead} ${when} ${ek(Pn(t.transiting), 'genitive')} ${ile(t, true)} ${asp} açısı öne çıkıyor${orbTxt}.`,
      `${lead} dikkat çeken göstergelerden biri, ${when} ${ek(Pn(t.transiting), 'genitive')} ${ile(t)} ${asp} açısı${orbTxt}.`,
      `${up(when)} ${self(t) ? `${ek(Pn(t.transiting), 'genitive')} kendi doğum konumuyla` : `${Pn(t.transiting)}–${Nn(t.natal)}`} ${asp} açısı ${lead.toLocaleLowerCase('tr')} anlamlı bir gösterge${orbTxt}.`,
    ];
    const s1 = pick(S1, `s1|${t.id}|${menu}`);
    const s2 = t.transiting === t.natal
      ? pick([`${up(ek(Pn(t.transiting), 'genitive'))} doğumdaki kendi konumuyla kurduğu bu açı, ${g[menu]} temasında bir döngü noktası olarak düşünülebilir.`, `Gezegen burada kendi doğum konumuna dönüyor; ${g[menu]} bu döngüde yeniden gündeme gelebilir.`, `Bu, ${ek(Pn(t.transiting), 'genitive')} kendi döngüsündeki bir eşik; ${g[menu]} açısından kısa bir yeniden değerlendirme anı.`], `oz|${t.id}|${menu}`)
      : ([
        `Bu açı, ${g[menu]} ile ${Y.nokta[t.natal]} arasında ${dyn(t.type, `${t.id}|${menu}`)} olarak düşünülebilir.`,
        `${up(g[menu])} burada ${Y.nokta[t.natal]} ile buluşuyor; ortaya çıkan tablo ${dyn(t.type, `${t.id}|${menu}`)}.`,
        `${up(Y.nokta[t.natal]!)} ile ${g[menu]} arasında ${dyn(t.type, `${t.id}|${menu}`)} öne çıkabilir.`,
        `${up(g[menu])} ile ${Y.nokta[t.natal]} bu açıda bir araya geliyor; bu, ${dyn(t.type, `${t.id}|${menu}`)} olarak okunabilir.`,
        `Burada ${Y.nokta[t.natal]}, ${temaEk(g[menu], 'yla')} temas ediyor; bu temas ${dyn(t.type, `${t.id}|${menu}`)} biçiminde yorumlanabilir.`,
      ])[(s2mCount++) % 5]!;
    const mh = Y.menuEvler[menu];
    const hit = houses ? t.yasamAlanlari.filter((h) => mh.includes(h)) : [];
    const evs = joinTr(hit.map((h) => `${h}. evinizi (${area(h)})`));
    const S3 = [`Bağlantı bu alanın evlerinden ${evs} doğrudan ilgilendiriyor.`, `Açı, bu alanın evlerinden ${evs} öne çıkarıyor.`, `Bu alanda açı en çok ${evs} etkiliyor.`];
    const s3 = hit.length ? pick(S3, `s3|${t.id}|${menu}`) : null;
    const S4: Record<string, readonly string[]> = {
      ay: ['Bu, günün birkaç saatine yayılan kısa bir vurgudur.', 'Ay birkaç saat içinde ilerlediği için etki gün içinde çözülür.', 'Kısa süreli bir temas; günün yalnız bir bölümünü renklendirir.'],
      uzun: ['Uzun vadeli bir süreç olduğu için bu alanda hızlı sonuç beklemek yerine gelişimi izlemek daha gerçekçi olabilir.', `${up(yayilan(t))} yayılan bir etki olduğundan bu alandaki değişim adım adım fark edilebilir.`, 'Bu süreç bir günle sınırlı değil; zaman içinde olgunlaşan bir tema olarak izlenebilir.', 'Yavaş ilerleyen bir gezegen etkisi; sonuçları günler içinde değil, zamanla fark edilebilir.', 'Bu temada acele etmek yerine sürecin kendi temposunda gelişmesine alan tanımak yararlı olabilir.'],
      kisa: ['Etki birkaç gün içinde çözülen kısa süreli bir vurgudur.', 'Hızlı bir gezegen hareketi olduğu için tema birkaç gün içinde geride kalır.', 'Bu, kısa süreli ve geçici bir vurgu olarak okunabilir.'],
    };
    const s4 = t.yaklasik ? once(['Doğum saati bilinmediği için bu açı yalnız genel bir tema olarak anlatılır.'], 'yaklasik') : once(S4[t.transiting === 'moon' ? 'ay' : t.vade]!, `s4|${t.id}|${menu}`);
    const s5 = once(Y.bakisMenu[menu]![cls], `bm|${t.id}|${menu}`);
    return { baslik: head(t), metin: [s1, s2, s3, s4, s5].filter(Boolean).join(' '), kaynak: [t.id], teknik: technical(t) };
  };
  const transitItem = (t: DailyTransit, menu: 'genel' | 'ask' | 'kariyer' | 'para' | 'duygu'): Item => {
    if (menu !== 'genel') return menuItem(t, menu);
    const g = Y.gezegen[t.transiting]!;
    const focus = menu === 'genel' ? g.tema : g[menu];
    const cls = VALENCE[t.type]!;
    const OPEN = [
      'Güncel gezegen hareketlerinden {P}, doğum haritanızdaki {N} ile {fiil}; {zaman}.',
      'Transit {P}, doğum haritanızdaki {N} ile {fiil}; {zaman}.',
      '{P} şu sıralar doğum haritanızdaki {N} ile {fiil}; {zaman}.',
    ];
    const MEAN = [
      'Bu, {odak} ile {nokta} arasında {dinamik} olarak okunabilir.',
      'Bu etkide {odak} ile {nokta} arasında {dinamik} öne çıkabilir.',
      'Açı, {odak} ile {nokta} arasında {dinamik} anlamı taşıyor.',
    ];
    const s1 = pick(OPEN, `open|${t.id}|${menu}`).replace('{P}', Pn(t.transiting)).replace('{N}', Nn(t.natal)).replace('{fiil}', Y.aci[t.type]!.fiil).replace('{zaman}', timing(t));
    const s2 = t.transiting === t.natal
      ? pick([`${up(ek(Pn(t.transiting), 'genitive'))} doğum haritanızdaki kendi konumuyla kurduğu bu açı, ${Y.nokta[t.natal]} temasında bir döngü noktası olarak okunabilir.`, `Gezegen kendi doğum konumuyla açı yaptığı için bu, ${Y.nokta[t.natal]} temasında bir dönüm anı gibi okunabilir.`, `Bu kendi döngüsüne dönen bir hareket; ${Y.nokta[t.natal]} bu sırada yeniden öne çıkabilir.`], `ozg|${t.id}`)
      : pick(MEAN, `mean|${t.id}|${menu}`).replace('{odak}', focus).replace('{nokta}', Y.nokta[t.natal]!).replace('{dinamik}', dyn(t.type, `${t.id}|${menu}`));
    const MOONV = ['Ay hızlı hareket ettiği için bu, birkaç saatlik bir vurgudur.', 'Ay birkaç saat içinde bu açıdan uzaklaştığı için etki kısa sürelidir.', 'Bu, günün yalnız belirli saatlerine renk katan kısa bir temastır.'];
    const s3 = t.transiting === 'moon' ? once(MOONV, `moonv|${t.id}|${menu}`) : passText(t) ?? (t.vade === 'kisa' ? once(['Hızlı hareket eden bir gezegenin açısı olduğundan etki birkaç gün içinde çözülür.', 'Kısa süreli bir transit; birkaç gün içinde geride kalır.', 'Gezegen hızlı ilerlediği için bu vurgu yalnız birkaç günü kapsar.'], 'hizli') : null);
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
      ? `${G.Gun} saat ${hm(ing[0]!.at)} itibarıyla ${ing[0]!.fromHouse}. evden ${ing[0]!.toHouse}. eve geçiyor.`
      : ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(b) ? pick([`Yavaş hareket ettiği için bu ev bir süredir ${ek(Pn(b), 'genitive')} etkisinde; ${G.gun} yeni başlayan bir geçiş değil, arka planda süren bir tema.`, `Bu, ${G.gun} başlayan bir geçiş değil; ${Pn(b)} bu evde uzun süredir ilerliyor.`, `${up(ek(Pn(b), 'genitive'))} bu evdeki varlığı yeni değil, uzun soluklu bir arka plan oluşturuyor.`], `evyavas|${b}|${menu}`)
        : b === 'moon' ? null : pick(['Hızlı hareket eden bir gezegen olduğu için bu geçiş günlerle ya da birkaç haftayla sınırlı bir vurgu oluşturur.', `${Pn(b)} bu evde kısa bir süre kalır; konu birkaç hafta boyunca daha görünür olabilir.`, 'Bu geçiş kalıcı değil, birkaç haftalık bir dönem için ilgiyi bu alana çeker.'], `evsure|${b}|${menu}`);
    const ruled = p.natal.evYoneticileri.filter((r) => r.yonetici === b).map((r) => r.ev);
    const text = [
      pick([`${Pn(b)}${e.retro ? ' (R)' : ''} doğum haritanızın ${e.house}. evinde, ${SIGN[e.sign]} burcunda ilerliyor.`, `${SIGN[e.sign]} burcundaki ${Pn(b)}${e.retro ? ' (R)' : ''}, doğum haritanızın ${e.house}. evinde bulunuyor.`, `${e.house}. eviniz şu sıralar ${SIGN[e.sign]} burcundaki ${Pn(b)}${e.retro ? ' (R)' : ''} ile çalışıyor.`], `evilk|${b}|${menu}`),
      when,
      pick([`Bu ev ${area(e.house)} ile ilişkilendirilir; ${focus} bu alanda daha görünür hâle gelebilir.`, `${up(area(e.house))} bu evin konusu; ${focus} burada öne çıkabilir.`, `Bu geçiş ${temaEk(focus, 'nı')} ${area(e.house)} alanına taşıyor.`], `evanlam|${b}|${menu}`),
      menu !== 'genel' ? null : pick([`${SIGN[e.sign]} burcundaki konumu bu alana ${base.burcTema[e.sign]} bir ton katıyor.`, `${SIGN[e.sign]} burcu bu geçişe ${base.burcTema[e.sign]} bir nitelik veriyor.`, `Gezegenin ${SIGN[e.sign]} burcunda olması temayı ${base.burcTema[e.sign]} bir çizgiye taşıyor.`], `evburc|${b}|${menu}`),
      ruled.length && menu === 'genel' ? pick([
        `${Pn(b)} haritanızda ${joinTr(ruled.map((h) => `${h}.`))} evi de yönettiği için ${area(ruled[0]!)} konusu bu geçişle dolaylı olarak bağlantılı.`,
        `${joinTr(ruled.map((h) => `${h}.`))} evin yöneticisi de ${Pn(b)} olduğundan ${area(ruled[0]!)} bu geçişin ikinci planında yer alıyor.`,
        `Ev yöneticiliği açısından ${Pn(b)}, ${area(ruled[0]!)} (${ruled[0]}. ev) konusunu da bu tabloya bağlıyor.`,
      ], `evyon|${b}|${menu}`) : null,
    ].filter(Boolean).join(' ');
    return { baslik: `${Pn(b)} · ${e.house}. ev`, metin: text, kaynak: [`ev:${b}:${e.house}`, ...ing.map((x) => `evgecis:${b}:${x.toHouse}`)] };
  };

  // ---------- Lunasyon (§17) ----------
  const LTUR: Record<Lunation['tur'], string> = { yeniay: 'Yeni Ay', dolunay: 'Dolunay', 'gunes-tutulmasi': 'Güneş tutulması', 'ay-tutulmasi': 'Ay tutulması' };
  const lunationItem = (l: Lunation): Item => {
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
    ozetParts.push(`${G.gunun} baskın kişisel teması, ${ek(Pn(top.transiting), 'genitive')} ${ile(top, true)} ${ASPECT[top.type]!.ad.toLocaleLowerCase('tr')} açısı üzerinden şekilleniyor: ${self(top) ? `${Y.nokta[top.natal]} temasında bir döngü noktası` : `${Y.gezegen[top.transiting]!.tema} ile ${Y.nokta[top.natal]} arasında ${dyn(top.type, `ozet|${top.id}`)}`}.`);
    ozetKaynak.push(top.id);
  } else ozetParts.push(`${G.Gun} doğum haritanızdaki noktalarla hassas orb içinde bir transit açısı hesaplanmadı; gün daha çok Ay'ın hareketi ve ev geçişleri üzerinden okunuyor.`);
  const longT = B.find((t) => t !== top) ?? (top?.vade === 'uzun' ? null : A.find((t) => t.vade === 'uzun' && t !== top) ?? null);
  if (longT) { ozetParts.push(`Arka planda ${ek(Pn(longT.transiting), 'genitive')} ${ile(longT)} ${ASPECT[longT.type]!.ad.toLocaleLowerCase('tr')} açısı ${yayilan(longT)} yayılan bir süreç olarak sürüyor.`); ozetKaynak.push(longT.id); }
  const change = p.ay.burcAraliklari.length > 1 ? p.ay.burcAraliklari[1]! : null;
  if (change) { ozetParts.push(`Gün içindeki önemli değişim, Ay'ın saat ${hm(change.from)} itibarıyla ${SIGN[change.sign]} burcuna geçmesi.`); ozetKaynak.push(`ayburc:${change.sign}`); }
  else if (lunations.length) { ozetParts.push(`${LTUR[p.lunasyonlar[0]!.tur]} saat ${hm(p.lunasyonlar[0]!.at)} itibarıyla gerçekleşiyor.`); ozetKaynak.push(lunations[0]!.kaynak[0]!); }
  if (houses && top?.yasamAlanlari.length) ozetParts.push(`Etkilenen başlıca yaşam alanı ${area(top.yasamAlanlari[0]!)}.`);
  // Sentezde kullanılan gösterge gün içinde gerçekten etkin olmalı: en az bir saat hassas orbda (denetim G4)
  const active = (t: DailyTransit) => t.kapsam === 'hassas' && !t.yaklasik && (t.hassasDakika >= 60 || t.kesinlesmeler.length > 0);
  const sup = T.find((t) => active(t) && VALENCE[t.type] === 'uyumlu');
  const hard = T.find((t) => active(t) && VALENCE[t.type] === 'zorlayici');
  if (sup && hard && wc(ozetParts.join(' ')) < 70) { ozetParts.push(`${up(ek(Pn(sup.transiting), 'genitive'))} desteği ile ${ek(Pn(hard.transiting), 'genitive')} gerektirdiği ayarlama birlikte düşünülmeli.`); ozetKaynak.push(sup.id, hard.id); }
  const ozet = up(ozetParts.join(' '));

  // ---------- 1 · Günlük Kişisel Yorumum (§11) ----------
  const used = new Set<string>();
  const dom = A.map((t) => (used.add(t.id), transitItem(t, 'genel')));
  const uzun = B.filter((t) => !used.has(t.id)).slice(0, 4).map((t) => (used.add(t.id), transitItem(t, 'genel')));
  const kisa = C.filter((t) => !used.has(t.id)).slice(0, 5).map((t) => (used.add(t.id), transitItem(t, 'genel')));
  const evlerGenel = houses ? ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'].map((b) => houseItem(b, 'genel')).filter((x): x is Item => !!x) : [];
  const destek = T.filter((t) => active(t) && VALENCE[t.type] === 'uyumlu').slice(0, 3);
  const denge = T.filter((t) => active(t) && VALENCE[t.type] === 'zorlayici').slice(0, 3);
  const CARD: Record<string, readonly string[]> = {
    uyumlu: ['{H} için destekleyici bir gösterge; {N} konusunda işleri kolaylaştırabilir.', '{N} konusunda akışı rahatlatan uyumlu bir etki.', '{H} konusunda fırsatları görünür kılan yardımcı bir bağlantı.'],
    zorlayici: ['{H} konusunda dikkat ve ayarlama isteyen bir gösterge; {N} ile ilgili öncelikleri gözden geçirmeye çağırır.', '{N} konusunda beklentileri yeniden düzenlemeyi gerektiren bir etki.', '{H} ile ilgili kararlarda sabır ve esneklik isteyen bir bağlantı.'],
    notr: ['{H} ile {N} arasında yoğunlaşan, yönü kişinin tutumuna bağlı bir etki.', '{N} konusunu güçlü biçimde öne çıkaran bir odak.', '{H} ve {N} aynı noktada buluşuyor; etki belirgin ama tek yönlü değil.'],
  };
  const cardNote = (t: DailyTransit) => (self(t) ? up(`${Y.nokta[t.natal]} temasında bir döngü noktası; ${VALENCE[t.type] === 'uyumlu' ? 'akışı kolaylaştıran' : VALENCE[t.type] === 'zorlayici' ? 'gözden geçirme isteyen' : 'konuyu yeniden öne çıkaran'} bir etki.`) : up(pick(CARD[VALENCE[t.type] === 'uyumlu' ? 'uyumlu' : VALENCE[t.type] === 'zorlayici' ? 'zorlayici' : 'notr']!, `card-${VALENCE[t.type] ?? 'notr'}|${t.id}`).replace('{H}', Y.gezegen[t.transiting]!.hedef).replace('{N}', Y.nokta[t.natal]!)));
  const shortLine = (t: DailyTransit) => (self(t) ? `${head(t)}: ${Y.nokta[t.natal]} temasında bir döngü noktası.` : `${head(t)}: ${Y.gezegen[t.transiting]!.tema} ile ${Y.nokta[t.natal]} arasında ${dyn(t.type, `short|${t.id}`)}.`);
  const kisisel = {
    tema: top
      ? `${up(G.gunun)} ana teması ${self(top) ? `${Y.nokta[top.natal]} temasındaki döngü noktası` : `${Y.gezegen[top.transiting]!.hedef} ile ${Y.nokta[top.natal]} arasındaki ilişki`}. Aşağıda göstergeler önem sırasıyla ele alınıyor: önce baskın etkiler, ardından uzun vadeli süreçler, kısa süreli transitler, ev geçişleri ve özel gökyüzü olayları.`
      : `${up(G.gunun)} hassas orb içinde baskın bir transit hesaplanmadı; aşağıda ev geçişleri ve günün özel olayları ele alınıyor.`,
    baskin: dom, uzun, kisa,
    evler: evlerGenel,
    destekleyici: destek.map((t) => ({ metin: shortLine(t), kaynak: [t.id] })),
    dengeGerektiren: denge.map((t) => ({ metin: shortLine(t), kaynak: [t.id] })),
    lunasyon: lunations,
    bos: T.length ? null : `${G.Gun} doğum haritanızdaki noktalarla hassas ya da arka plan orbu içinde transit açısı hesaplanmadı. Bu, gün içinde hiçbir astrolojik hareket olmadığı anlamına gelmez; Ay'ın akışı Duygusal Dünyam ve Günün Zaman Akışı menülerinde gösterilir.`,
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
    const gostergeler = [...points.map(Nn), ...(houses ? [`${joinTr(housesFor.map((h) => `${h}.`))} ev ve yöneticileri`] : [])];
    const bos = hassas.length || arka.length || evItems.length ? null
      : `${G.Gun} bu alanın göstergeleriyle (${joinTr(gostergeler)}) hassas ya da arka plan orbu içinde bir transit ya da ev geçişi hesaplanmadı. Bu alanda belirgin bir yeni tema görünmüyor; mevcut düzeninizi gözlemlemek için sakin bir gün olarak okunabilir.`;
    return { giris: `Değerlendirilen göstergeler: ${joinTr(gostergeler)}.${houses ? '' : ' Doğum saati bilinmediği için ev ve ev yöneticisi göstergeleri kullanılmaz.'}`, maddeler: hassas, arkaPlan: arka, evler: evItems, bos };
  };
  const ask = menuSection('ask', ['venus', 'mars', 'moon', 'mercury', ...(houses ? ['descendant'] : [])], Y.menuEvler.ask, ['venus']);
  const kariyer = menuSection('kariyer', ['sun', 'mercury', 'mars', 'jupiter', 'saturn', ...(houses ? ['midheaven'] : [])], Y.menuEvler.kariyer, ['saturn', 'jupiter']);
  const para = menuSection('para', ['venus', 'jupiter', 'saturn', 'pluto'], Y.menuEvler.para, []);
  const askNote = 'İlişki durumunuz bilinmediği için yorum bir ilişkinin varlığını ya da yokluğunu varsaymaz ve başka birinin düşüncesini bildirmez.';
  const paraNote = 'Bu bölüm sembolik bir değerlendirmedir; yatırım, borçlanma ya da kazanç/kayıp tahmini içermez.';

  // Duygusal dünyam (§14): Ay'ın gün içi akışı (burç ve ev), Ay açıları, natal Ay'a gelen transitler, 4/8/12 ve lunasyon
  const moonFlow = (() => {
    const s = p.ay.burcAraliklari;
    const signs = s.length > 1
      ? `Gün ${SIGN[s[0]!.sign]} burcundaki Ay ile başlıyor (${base.burcTema[s[0]!.sign]} bir ton); saat ${hm(s[1]!.from)} itibarıyla Ay ${SIGN[s[1]!.sign]} burcuna geçiyor ve ardından ${base.burcTema[s[1]!.sign]} bir havaya dönüşüyor.`
      : `Ay gün boyunca ${SIGN[s[0]!.sign]} burcunda; duygusal ton ${base.burcTema[s[0]!.sign]} bir çizgide kalıyor.`;
    const ev = houses && p.ay.evAraliklari.length
      ? p.ay.evAraliklari.length > 1
        ? ` Ay doğum haritanızda ${p.ay.evAraliklari[0]!.house}. evden saat ${hm(p.ay.evAraliklari[1]!.from)} itibarıyla ${p.ay.evAraliklari[1]!.house}. eve geçiyor: ${area(p.ay.evAraliklari[0]!.house)} konusundan ${area(p.ay.evAraliklari[1]!.house)} konusuna doğru bir kayma.`
        : ` Ay gün boyunca doğum haritanızın ${p.ay.evAraliklari[0]!.house}. evinde; duygular en çok ${area(p.ay.evAraliklari[0]!.house)} alanında hissedilebilir.`
      : '';
    const voc = p.gokyuzu.bosAy.length ? ` Ay ${vocRange(p.gokyuzu.bosAy[0]!, p.tarih, tz)} arasında boşlukta (son ana açısını yapıp yeni burca geçmeden önceki ara); bu dilim yeni bir şeye başlamaktan çok sindirmeye uygun bir ara olarak okunabilir.` : '';
    return { metin: `${signs}${ev}${voc}`, kaynak: [...s.map((x) => `ayburc:${x.sign}`), ...p.ay.evAraliklari.map((x) => `ayev:${x.house}`), ...p.gokyuzu.bosAy.map((v) => `bosay:${v.start}`)] };
  })();
  const moonT = T.filter((t) => t.transiting === 'moon' && t.kapsam === 'hassas').slice(0, 4).map((t) => transitItem(t, 'duygu'));
  const toMoon = T.filter((t) => t.natal === 'moon' && t.transiting !== 'moon').slice(0, 3).map((t) => transitItem(t, 'duygu'));
  const duyguEv = houses ? p.evler.filter((e) => Y.menuEvler.duygu.includes(e.house) && e.body !== 'moon').slice(0, 2).map((e) => houseItem(e.body, 'duygu')).filter((x): x is Item => !!x) : [];
  const duygusal = {
    giris: "Duygusal ton Ay'ın gün içindeki hareketi, doğum haritanızdaki Ay ve iç dünyayla ilişkilendirilen evler (4., 8., 12.) üzerinden değerlendirilir. Bu bölüm psikolojik değerlendirme değildir.",
    ayAkisi: moonFlow,
    maddeler: [...moonT, ...toMoon],
    evler: duyguEv,
    lunasyon: lunations,
    bos: moonT.length || toMoon.length ? null : `${G.Gun} Ay doğum haritanızdaki noktalarla 1° içinde bir açı kesinleştirmiyor; duygusal ton daha çok Ay'ın burcu ve geçtiği ev üzerinden okunuyor.`,
  };

  // ---------- 5 · Bugünün önemli etkileri (§15) ----------
  const card = (t: DailyTransit): EffectCard => ({
    id: t.id, baslik: head(t), transit: Pn(t.transiting), natal: Nn(t.natal), aci: ASPECT[t.type]!.ad, sembol: ASPECT[t.type]!.sembol,
    orb: dayMin(t) ? `${fmtOrb(t.orbEnKucuk)} (gün içinde en dar)` : `${fmtOrb(t.orbOgle)} (öğle 12:00)`, durum: durumAd(t), retro: t.retro, vade: t.vade === 'uzun' ? 'Uzun vadeli' : 'Kısa süreli',
    kesinlesme: t.kesinlesmeler.length ? `${G.Gun} ${t.kesinlesmeler.map(hm).join(', ')}` : t.gecis?.kesinler.length ? t.gecis.kesinler.map((k) => dmy(k.at)).join(', ') : null,
    alan: houses && t.yasamAlanlari.length ? joinTr(t.yasamAlanlari.map((h) => `${h}. ev (${area(h)})`)) : null,
    neden: t.gerekce.length ? t.gerekce.join('; ') : 'Günün hesaplanmış açıları arasında yer alıyor',
    // Kart yorumu menü maddelerindeki açı niteliği cümlesini tekrar etmez; açının yönünü (destek / ayarlama / yoğunlaşma) kısaca söyler (denetim G5, §19)
    yorum: cardNote(t),
  });
  const etkiler = {
    baskin: A.map(card),
    uzun: B.slice(0, 5).map(card),
    kisa: C.slice(0, 6).map(card),
    bos: T.some((t) => t.kapsam === 'hassas') ? null : `${G.Gun} hassas orb (1°) içinde bir transit yok; varsa arka plan etkileri Günlük Kişisel Yorumum menüsünde ayrıca belirtilir.`,
    orbNotu: DAILY_ORB_POLICY.aciklama,
  };

  // ---------- 6 · Günün zaman akışı (§16) ----------
  const skyLabel = (o: string, at: string): string | null => {
    const e = p.gokyuzu.events.find((x) => x.at === at);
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
      ...b.kesinlesmeler.map((k) => { const t = byId.get(k.id)!; return { saat: hm(k.at), metin: `${head(t)} kesinleşiyor${houses && t.yasamAlanlari.length ? ` · ${joinTr(t.yasamAlanlari.map((h) => `${h}. ev`))}` : ''}`, tur: 'kisisel' as const, kaynak: t.id }; }),
      ...b.evGecisleri.map((x) => ({ saat: hm(x.at), metin: `${Pn(x.body)} ${x.toHouse}. evinize geçiyor (${area(x.toHouse)})`, tur: 'kisisel' as const, kaynak: `evgecis:${x.body}:${x.toHouse}` })),
      // Denetim G3 (§5): hassas orb sınırına giriş ve çıkış anları
      ...b.orbSinirlari.map((x) => { const t = byId.get(x.id)!; return { saat: hm(x.at), metin: `${head(t)} ${x.tur === 'giris' ? 'hassas orba (1°) giriyor' : 'hassas orbun (1°) dışına çıkıyor'}`, tur: 'kisisel' as const, kaynak: t.id }; }),
      ...b.gokyuzu.map((x) => ({ saat: hm(x.at), metin: skyLabel(x.olay, x.at) ?? x.olay, tur: 'gokyuzu' as const, kaynak: `olay:${x.olay}:${x.at}` })),
    ].sort((x, y) => x.saat.localeCompare(y.saat));
    const ay = b.ayBurc.map((x) => SIGN[x.sign]).join(' → ');
    const ev = houses && b.ayEv.length ? ` · ${b.ayEv.map((x) => `${x.house}. ev`).join(' → ')}` : '';
    const personal = olaylar.filter((o) => o.tur === 'kisisel');
    const metin = personal.length
      ? `Ay ${ay} burcunda${ev ? `, doğum haritanızda ${b.ayEv.map((x) => `${x.house}.`).join(' → ')} evde` : ''}. Bu dilimde ${personal.length === 1 ? 'kişisel bir gösterge' : `${personal.length} kişisel gösterge`} zamanlanıyor${houses && b.alanlar.length ? `; ilgili alanlar: ${joinTr(b.alanlar.map((h) => area(h)))}` : ''}.`
      : `Ay ${ay} burcunda${ev ? `, doğum haritanızda ${b.ayEv.map((x) => `${x.house}.`).join(' → ')} evde` : ''}. Bu dilimde kişisel haritanızda yeni bir kesinleşme ya da ev geçişi yok${olaylar.length ? '; yalnızca genel gökyüzü olayları var' : ''}.`;
    return { id: b.id, ad: b.ad, ayBurc: ay, ayEv: houses ? b.ayEv.map((x) => x.house) : [], metin, olaylar, alanlar: houses ? b.alanlar : [] };
  };
  const zamanAkisi = {
    arkaPlan: [...A, ...B].filter((t) => t.vade === 'uzun').slice(0, 4).map((t) => ({ metin: `${head(t)}: gün boyunca süren arka plan etkisi`, kaynak: [t.id] })),
    bloklar: p.zamanAkisi.map(block),
    not: 'Zaman dilimleri iyi ya da kötü saat anlamına gelmez; yalnızca hesaplanmış astrolojik değişimlerin saat sırasını gösterir.',
  };

  // ---------- Genel Özetler (§21) ----------
  const genelOzet = summaries();
  function summaries() {
    const pageText = [ozet, ...[...dom, ...uzun, ...kisa, ...evlerGenel, ...lunations, ...ask.maddeler, ...ask.arkaPlan, ...ask.evler, ...kariyer.maddeler, ...kariyer.evler, ...para.maddeler, ...para.evler, ...duygusal.maddeler, ...duyguEv].map((x) => x.metin), moonFlow.metin];
    const grams = new Set<string>();
    const norm = (t: string) => t.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    for (const t of pageText) { const w = norm(t); for (let i = 0; i + 8 <= w.length; i++) grams.add(w.slice(i, i + 8).join(' ')); }
    const fresh = (s: string) => { const w = norm(s); for (let i = 0; i + 8 <= w.length; i++) if (grams.has(w.slice(i, i + 8).join(' '))) return false; return true; };
    /** Paragraflar sırayla kurulur; üst sınırı (§21 hedefinin biraz üstü) aşacak seçmeli cümle eklenmez (ilk cümle her zaman). */
    const mk = (paras: Array<Array<[string, string[]] | null>>, cap = Infinity): Summary => {
      const out: string[] = [];
      const src = new Set<string>();
      let total = 0;
      for (const para of paras) {
        const ok = para.filter((x): x is [string, string[]] => !!x && fresh(x[0])).filter((x) => { if (total && total + wc(x[0]) > cap) return false; total += wc(x[0]); return true; });
        if (!ok.length) continue;
        out.push(ok.map((x) => x[0]).join(' '));
        for (const x of ok) for (const k of x[1]) src.add(k);
      }
      return out.length ? { paragraflar: out, kaynak: [...src] } : null;
    };
    const nm = (t: DailyTransit) => `${ek(Pn(t.transiting), 'genitive')} ${ile(t)} ${ASPECT[t.type]!.ad.toLocaleLowerCase('tr')} açısı`;
    const Nm = (t: DailyTransit) => up(nm(t));
    const dominant = top ? [`${G.Gun} kişisel tablonun merkezinde ${nm(top)} duruyor; ${self(top) ? `${Y.nokta[top.natal]} bu döngüde yeniden gündeme geliyor.` : `${Y.gezegen[top.transiting]!.hedef} isteği, ${Y.nokta[top.natal]} ile doğrudan temas kuruyor.`}`, [top.id]] as [string, string[]] : null;
    const BAL2 = [
      '{S} tarafı zemini hazırlarken {H} tarafı neyin değişmesi gerektiğini görünür kılıyor; iki gösterge birbirini dışlamıyor.',
      'Biri ({S}) kolaylaştırırken öteki ({H}) gözden geçirme istiyor; ikisini birlikte düşünmek tek yönlü bir okumadan daha gerçekçi.',
      '{S} ile gelen destek, {H} ile gelen ayarlama ihtiyacını taşımayı kolaylaştırabilir.',
    ];
    const balance = sup && hard ? [`Destekleyici tarafta ${nm(sup)} ${Y.gezegen[sup.transiting]!.hedef} için bir kolaylık sağlarken, ${nm(hard)} ${Y.gezegen[hard.transiting]!.hedef} konusunda bir ayarlama istiyor. ${pick(BAL2, `bal2|${sup.id}|${hard.id}`).replace('{S}', Pn(sup.transiting)).replace('{H}', Pn(hard.transiting))}`, [sup.id, hard.id]] as [string, string[]] : sup ? [`Günün belirgin desteği ${nm(sup)}; ${dyn(sup.type, `sup|${sup.id}`)} olarak, ertelenen bir konuyu ele almayı kolaylaştırabilir.`, [sup.id]] as [string, string[]] : hard ? [`Günün dengeleme isteyen göstergesi ${nm(hard)}; bu gerilim bir uyarı değil, önceliklerin yeniden sıralanması için bir işaret olarak okunabilir.`, [hard.id]] as [string, string[]] : null;
    const longLine = B[0] ? [`${up(nm(B[0]))} ${B[0].gecis?.sureGun && B[0].gecis.sureGun > 60 ? 'aylar boyunca' : 'haftalar boyunca'} süren bir arka plan oluştururken, ${C[0] ? `${nm(C[0])} kısa süren bir vurgu olarak kalıyor.` : 'günün hızlı gezegen hareketleri bu süreci yalnız belirli saatlerde öne çıkarıyor.'}`, [B[0].id, ...(C[0] ? [C[0].id] : [])]] as [string, string[]] : C[0] && top && C[0] !== top ? [`Kısa süreli tarafta ${nm(C[0])} günün belirli saatlerine renk katıyor; bu etki birkaç gün içinde çözülür.`, [C[0].id]] as [string, string[]] : null;
    const rulerHit = p.natal.haritaYoneticisi ? T.find((t) => t.kapsam === 'hassas' && t.natal === p.natal.haritaYoneticisi) : undefined;
    const natalLine = rulerHit ? [`Doğum haritanızın yöneticisi ${Pn(p.natal.haritaYoneticisi!)} olduğu için ${nm(rulerHit)} kişisel tablo açısından ayrıca önem taşıyor; harita yöneticisine gelen etkiler genel yaşam yönünü daha doğrudan ilgilendirir.`, [rulerHit.id]] as [string, string[]] : null;
    const areasAll = houses ? [...new Set(T.filter((t) => t.kapsam === 'hassas').flatMap((t) => t.yasamAlanlari))].slice(0, 3) : [];
    const areaLine = areasAll.length ? [`${up(G.gunun)} hesaplanmış bağlantıları en çok ${joinTr(areasAll.map((h) => `${area(h)} (${h}. ev)`))} alanlarında toplanıyor.`, T.filter((t) => t.yasamAlanlari.some((h) => areasAll.includes(h))).slice(0, 3).map((t) => t.id)] as [string, string[]] : null;
    const lun = p.lunasyonlar.find((l) => l.kisisel);
    const lunLine = lun ? [`${up(dilim(lun.at))} gerçekleşen ${LTUR[lun.tur]}, ${houses && lun.kisisel!.aks && Y.aksKisa[axisKey(lun.kisisel!.aks)] ? `${evSira(lun.kisisel!.aks[0])} ve ${evSira(lun.kisisel!.aks[1])} ev aksınızda ${Y.aksKisa[axisKey(lun.kisisel!.aks)]} arasındaki dengeyi değerlendirmek için sembolik bir an oluşturuyor` : 'günün duygusal tonunu belirleyen bir çerçeve oluşturuyor'}.`, [`lunasyon:${lun.tur}:${lun.at}`]] as [string, string[]] : null;
    // "Günün geri kalanı" yalnız geçişten sonra günün anlamlı bir bölümü kalıyorsa söylenir (burç denetimi: son 3 dakika)
    const kalan = change ? (Date.parse(p.gun.end) - Date.parse(change.from)) / 60_000 : 0;
    const moonLine = change ? [kalan >= 180 ? `Ay'ın ${dilim(change.from)} ${SIGN[change.sign]} burcuna geçmesiyle günün geri kalanında tempo ve ilgi alanı değişiyor.` : `Ay ${SIGN[change.sign]} burcuna ancak günün son ${kalan < 60 ? 'dakikalarında' : 'saatlerinde'} geçtiği için günün büyük bölümü önceki burcun temposunda geçiyor.`, [`ayburc:${change.sign}`]] as [string, string[]] : null;
    const close = [`Günün bütününe bakıldığında, ${top ? `${Y.gezegen[top.transiting]!.hedef} isteğini` : 'günlük ritminizi'} gerçekçi bir çerçevede değerlendirmek ve ${hard ? 'gerilim yaratan konularda acele etmeden ilerlemek' : 'kolaylaşan konuları küçük adımlarla ele almak'} üzerinde durabileceğiniz başlıca noktalar.`, []] as [string, string[]];
    const planetsOf = (xs: readonly DailyTransit[]) => joinTr([...new Set(xs.map((t) => Pn(t.transiting)))].slice(0, 3));
    const tally = destek.length && denge.length
      ? [`Destekleyici göstergelerde ${planetsOf(destek)}, dengeleme isteyenlerde ${planetsOf(denge)} öne çıkıyor; tablo tek yönlü değil, iki tarafı birlikte gözetmeyi gerektiriyor.`, [...destek, ...denge].map((t) => t.id)] as [string, string[]]
      : destek.length ? [`Hassas göstergelerin tamamı destekleyici nitelikte (${planetsOf(destek)}); tablo genel olarak akışı kolaylaştıran bir yapıda.`, destek.map((t) => t.id)] as [string, string[]]
        : denge.length ? [`Hassas göstergeler daha çok dengeleme istiyor (${planetsOf(denge)}); acele etmeden gözden geçirmek bu tabloya uygun bir yaklaşım.`, denge.map((t) => t.id)] as [string, string[]] : null;
    const fastEv = evlerGenel.filter((x) => x.kaynak.some((k) => /^ev:(sun|mercury|venus|mars):/u.test(k)));
    const kisiselOz = T.length ? mk([[dominant, natalLine], [longLine], [balance, tally], [areaLine, lunLine, moonLine], [evLine(fastEv), close]], 300) : null;
    const RESOLVE: Record<string, string> = { ask: 'aceleye getirmeden konuşmayı ve karşılıklı sınırları netleştirmeyi', kp: 'önceliklerinizi gerçekçi bir takvime oturtmayı ve kaynak kararlarını sakin bir değerlendirmeyle vermeyi' };
    /** Ev geçişi özet satırı: aynı evdeki gezegenler tek cümlede ("Satürn ve Neptün 7. evinizde"). */
    function evLine(evs: readonly Item[]): [string, string[]] | null {
      const ks = evs.flatMap((x) => x.kaynak).filter((s) => s.startsWith('ev:'));
      if (!ks.length) return null;
      const h = ks[0]!.split(':')[2]!;
      const same = ks.filter((s) => s.split(':')[2] === h);
      const bodies = same.map((s) => s.split(':')[1]!);
      const slow = bodies.every((b) => ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(b));
      const e = bodies.length === 1 ? p.evler.find((x) => x.body === bodies[0]) : undefined;
      const tail = e ? `; ${SIGN[e.sign]} burcundaki konumu bu temaya ${base.burcTema[e.sign]} bir renk katıyor` : '';
      const EVS = [
        `${joinTr(bodies.map(Pn))} ${h}. evinizde ${slow ? 'uzun süredir ilerlediği' : 'ilerlediği'} için ${area(Number(h))} bu alanın ${slow ? 'kalıcı arka planında' : 'gündelik akışında'} duruyor${tail}.`,
        `${up(area(Number(h)))}, ${h}. evinizdeki ${joinTr(bodies.map(Pn))} nedeniyle ${slow ? 'uzun soluklu bir tema olarak' : 'bu günlerde'} öne çıkıyor${tail}.`,
        `${area(Number(h))} (${h}. ev) ${joinTr(bodies.map(Pn))} geçişiyle ${slow ? 'bir süredir' : 'şu sıralar'} daha görünür${tail}.`,
      ];
      return [up(pick(EVS, `evline|${h}|${bodies.join(',')}|${evs.length}`)), same];
    }
    const menuOz = (items: readonly Item[], arka: readonly Item[], evs: readonly Item[], label: string, extraOf: (first: DailyTransit | undefined) => [string, string[]] | null, mkey: 'ask' | 'kp' = 'ask', menuHouses: readonly number[] = []): Summary => {
      const ids = [...items, ...arka].flatMap((x) => x.kaynak).filter((id) => byId.has(id));
      const ts = [...new Set(ids)].map((id) => byId.get(id)!);
      if (!ts.length && !evs.length) return null;
      const s = ts.find((t) => VALENCE[t.type] === 'uyumlu'), h = ts.find((t) => VALENCE[t.type] === 'zorlayici'), l = ts.find((t) => t.vade === 'uzun'), k = ts.find((t) => t.vade === 'kisa' && t !== l);
      const first = ts[0] ? [mkey === 'ask' ? `${label} açısından ${G.gunun} ana göstergesi ${nm(ts[0])}.` : `Kariyer ve maddi konularda öne çıkan gösterge ${nm(ts[0])}.`, [ts[0].id]] as [string, string[]] : null;
      const both = s && h ? [mkey === 'ask' ? `${Nm(s)} bir kolaylık sunarken ${nm(h)} beklentileri yeniden ayarlama ihtiyacına işaret ediyor; ikisi birlikte, ${RESOLVE[mkey]} öne çıkarıyor.` : `${Nm(s)} işleri kolaylaştıran bir zemin hazırlarken ${nm(h)} önceliklerin gözden geçirilmesini istiyor; bu iki gösterge, ${RESOLVE[mkey]} anlamlı kılıyor.`, [s.id, h.id]] as [string, string[]] : s ? [`Bu alanda öne çıkan destek ${nm(s)}; ${dyn(s.type, `menusup|${s.id}|${mkey}`)} olarak değerlendirilebilir.`, [s.id]] as [string, string[]] : h ? [`Bu alanda dengeleme isteyen gösterge ${nm(h)}; gerilim bir uyarı değil, beklentileri gözden geçirme çağrısı olarak okunabilir.`, [h.id]] as [string, string[]] : null;
      const lun = p.lunasyonlar.find((x) => x.kisisel?.aks && x.kisisel.aks.some((hh) => menuHouses.includes(hh)));
      const lunM = houses && lun ? [`${up(dilim(lun.at))} gerçekleşen ${LTUR[lun.tur]} bu alanın evlerinden birini (${lun.kisisel!.aks!.filter((hh) => menuHouses.includes(hh)).map((hh) => `${hh}. ev`).join(', ')}) aydınlattığı için konuyu sembolik olarak daha görünür kılıyor.`, [`lunasyon:${lun.tur}:${lun.at}`]] as [string, string[]] : null;
      const lk = l && k ? [mkey === 'ask' ? `${Nm(l)} uzun soluklu bir arka plan oluştururken ${nm(k)} bu temayı kısa süreli olarak görünür kılıyor.` : `${Nm(l)} mesleki ve maddi konularda ${yayilan(l)} yayılan bir çerçeve çizerken ${nm(k)} bu çerçeveyi ${G.gun} kısa süreliğine öne çıkarıyor.`, [l.id, k.id]] as [string, string[]] : l ? [`${Nm(l)} bu alanda ${yayilan(l)} yayılan bir süreç; günlük göstergeler onu yalnız belirli anlarda öne çıkarıyor.`, [l.id]] as [string, string[]] : null;
      const ev = evLine(evs);
      const usedEv = new Set(ev?.[1] ?? []);
      const rest = evs.filter((x) => !x.kaynak.some((k) => usedEv.has(k)));
      const ev2 = rest.length ? evLine(rest) : null;
      return mk([[first, both], [lk, ev, ev2], [lunM, extraOf(ts[0])]], 185);
    };
    const kTop = kariyer.maddeler[0]?.kaynak[0], pTop = para.maddeler[0]?.kaynak[0];
    const split = kTop && pTop && kTop !== pTop ? [`Kariyer tarafında ${nm(byId.get(kTop)!)} sorumluluk ve yön konularını, para tarafında ${nm(byId.get(pTop)!)} kaynakların yönetimini ayrı ayrı öne çıkarıyor. Bu değerlendirme semboliktir; yatırım, borçlanma ya da kazanç/kayıp tahmini içermez.`, [kTop, pTop]] as [string, string[]] : [`Kariyer tarafında sorumluluk ve yön, para tarafında kaynakların gerçekçi yönetimi ayrı ayrı ele alınabilir. Bu değerlendirme semboliktir; yatırım, borçlanma ya da kazanç/kayıp tahmini içermez.`, []] as [string, string[]];
    const kp = menuOz([...kariyer.maddeler, ...para.maddeler], [...kariyer.arkaPlan, ...para.arkaPlan], [...kariyer.evler, ...para.evler], 'Kariyer ve maddi konular', () => split, 'kp', [...Y.menuEvler.kariyer, ...Y.menuEvler.para]);
    const ao = menuOz(ask.maddeler, ask.arkaPlan, ask.evler, 'İlişkiler', (f) => (f ? [`${self(f) ? `${up(Y.gezegen[f.transiting]!.ask)} temasındaki bu döngü` : `${up(Y.gezegen[f.transiting]!.ask)} ile ${Y.nokta[f.natal]} arasındaki bu bağ`}, ilişkilerde duygusal ihtiyaçları açıkça ifade etmeyi ve karşılıklı beklentileri gözden geçirmeyi anlamlı kılıyor; yorum ilişki durumunuz hakkında bir varsayımda bulunmaz.`, [f.id]] : null), 'ask', Y.menuEvler.ask);
    const dz = (() => {
      const m = moonT.length || toMoon.length ? [...moonT, ...toMoon] : [];
      const ids = m.flatMap((x) => x.kaynak).filter((id) => byId.has(id));
      const t0 = ids.length ? byId.get(ids[0]!)! : null;
      return mk([
        [change && kalan >= 60 ? [`Duygusal açıdan gün iki farklı tonda ilerliyor; ilk bölüm ${SIGN[p.ay.burcAraliklari[0]!.sign]} burcunun ${base.burcTema[p.ay.burcAraliklari[0]!.sign]} havasını, Ay'ın ${dilim(change.from)} yaptığı geçişten sonrası ise ${SIGN[change.sign]} burcunun ${base.burcTema[change.sign]} tonunu taşıyor.`, ['ayburc:' + change.sign]] : [`Duygusal açıdan gün tek bir tonda ilerliyor; Ay ${SIGN[p.ay.burcAraliklari[0]!.sign]} burcunun ${base.burcTema[p.ay.burcAraliklari[0]!.sign]} havasını taşıyor.`, ['ayburc:' + p.ay.burcAraliklari[0]!.sign]]],
        [(() => { const nm0 = p.natal.yerlesim.find((x) => x.key === 'moon'); return nm0 ? [`Doğum haritanızdaki Ay ${SIGN[nm0.sign]} burcunda${houses && nm0.house ? ` ve ${nm0.house}. evde` : ''}; duygusal ihtiyaçlarınızın temel tonu ${base.burcTema[nm0.sign]} bir çizgide ve günün Ay hareketleri bu temelin üzerine ekleniyor.`, []] as [string, string[]] : null; })(),
          t0 ? [`Günün duygusal vurgusu ${nm(t0)}; ${Y.gezegen[t0.transiting]!.duygu} bu vurgunun merkezinde.`, [t0.id]] : null, B.find((t) => t.natal === 'moon') ? [`Doğum haritanızdaki Ay'a gelen uzun vadeli ${nm(B.find((t) => t.natal === 'moon')!)} ise bu günlük dalgalanmaların altında süren daha derin bir süreç.`, [B.find((t) => t.natal === 'moon')!.id]] : null],
        [houses && p.ay.evAraliklari.length ? [p.ay.evAraliklari.length > 1
          ? `Ay gün içinde ${p.ay.evAraliklari[0]!.house}. evden ${p.ay.evAraliklari.at(-1)!.house}. eve geçtiği için duygular önce ${area(p.ay.evAraliklari[0]!.house)}, ardından ${area(p.ay.evAraliklari.at(-1)!.house)} çevresinde hissedilebilir.`
          : `Ay ${p.ay.evAraliklari[0]!.house}. evinizde ilerlediği için duygular en çok ${area(p.ay.evAraliklari[0]!.house)} çevresinde hissedilebilir.`, p.ay.evAraliklari.map((x) => `ayev:${x.house}`)] : null,
          p.gokyuzu.bosAy[0] ? [`${up(dilim(p.gokyuzu.bosAy[0].start))} başlayan Boşlukta Ay dilimi, yeni bir şeye başlamaktan çok o ana kadar yaşananları sindirmek için sakin bir ara olarak kullanılabilir.`, [`bosay:${p.gokyuzu.bosAy[0].start}`]] : null],
        [evLine(duyguEv), lunLine, [`Kendinize dinlenme ve duygularınızı adlandırma alanı tanımak, ${change ? 'günün değişen tonunu' : 'günün duygusal akışını'} daha rahat takip etmenizi sağlayabilir.`, []]],
      ], 185);
    })();
    const et = A.length + B.length + C.length >= 2 ? mk([[top ? [`Önem sırasına göre ${G.gunun} öne çıkan etkisi ${nm(top)}; ${A.length > 1 ? `onu ${joinTr(A.slice(1).map(nm))} izliyor.` : 'öteki göstergeler daha ikincil kalıyor.'}`, [top.id, ...A.slice(1).map((t) => t.id)]] : null, B.length || A.some((t) => t.vade === 'uzun') ? [`Hesaplanan göstergelerden ${sayi([...A, ...B].filter((t) => t.vade === 'uzun').length)} tanesi uzun vadeli süreç, ${sayi([...A, ...C].filter((t) => t.vade === 'kisa').length)} tanesi kısa süreli etki; önem sırası astrolojik bir sıralamadır, gerçekleşme olasılığı değildir.`, [...A, ...B].filter((t) => t.vade === 'uzun').slice(0, 1).map((t) => t.id)] : null]]) : null;
    const busy = zamanAkisi.bloklar.filter((b) => b.olaylar.some((o) => o.tur === 'kisisel'));
    const za = mk([[busy.length ? [`Günün kişisel zamanlamaları en çok ${joinTr([...new Set(busy.map((b) => b.ad.split(' (')[0]!.toLocaleLowerCase('tr')))])} dilimlerinde yoğunlaşıyor.`, []] : [`Bu gün kişisel haritanızda saatlik bir kesinleşme yok; değişimler daha çok Ay'ın burç ve ev hareketiyle sınırlı.`, []],
      change ? [`Günün dönüm noktası, Ay'ın ${dilim(change.from)} ${SIGN[change.sign]} burcuna geçmesi${p.gokyuzu.bosAy[0] ? '; hemen öncesindeki kısa Boşlukta Ay dilimi bir geçiş arası gibi duruyor' : ''}.`, [`ayburc:${change.sign}`]] : null,
      lun ? [`${LTUR[lun.tur]} ${dilim(lun.at)} gerçekleşiyor.`, [`lunasyon:${lun.tur}:${lun.at}`]] : null,
      zamanAkisi.arkaPlan.length ? [`Bu saatlik değişimlerin altında ${sayi(zamanAkisi.arkaPlan.length)} uzun vadeli süreç gün boyunca arka planda sürüyor.`, zamanAkisi.arkaPlan.flatMap((x) => x.kaynak)] : null]]);
    return { kisisel: kisiselOz, ask: ao, kariyerPara: kp, duygusal: dz, etkiler: et, zamanAkisi: za };
  }

  // Sade sonuç (menünün en üstünde): menüde gösterilen ilk göstergeden; göstergesi olmayan menüde sakin gün cümlesi
  const firstOf = (...items: readonly Item[]) => items.flatMap((x) => x.kaynak).map((id) => byId.get(id)).find((t) => !!t) ?? null;
  /** İlk göstergeyle ters nitelikte olup aynı menüde gösterilen gösterge (önce günün hassas etkileri). */
  const karsiOf = (ilk: DailyTransit | null, ...items: readonly Item[]) => (ilk ? items.flatMap((x) => x.kaynak).map((id) => byId.get(id)).find((t) => !!t && ['uyumlu', 'zorlayici'].includes(VALENCE[t.type]!) && VALENCE[t.type] !== VALENCE[ilk.type]) ?? null : null);
  const menuSade = (menu: 'ask' | 'kariyerPara' | 'duygusal', ...items: readonly Item[]) => { const ilk = firstOf(...items); return sadeTransit(G.Gun, ilk, `${p.tarih}|${menu}`, { menu, karsi: karsiOf(ilk, ...items) }); };
  const sadeKisisel = sadeTransit(G.Gun, top, `${p.tarih}|kisisel`, { ev: houses ? top?.yasamAlanlari[0] ?? null : null });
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
  const tz = s.timeZone;
  const hm = (isoUtc: string) => Temporal.Instant.from(isoUtc).toZonedDateTimeISO(tz).toPlainTime().toString().slice(0, 5);
  const lonAt = (body: string) => s.bodies.find((b) => b.key === body);
  const G = opts.today ? 'Bugün' : 'Seçilen günde';
  type Ev = { at: string; ad: string; gezegenler: string[]; konum: string | null; anlam: string; onemli: boolean; tur: string; kaynak: string; iliski?: string };
  const evs: Ev[] = [];
  for (const e of s.events) {
    const kaynak = `olay:${e.kind}:${e.at}`;
    if (e.kind === 'moonPhase') {
      const ev = s.evreler.find((x) => x.at === e.at)!;
      evs.push({ at: e.at, ad: `${PHASE_TR[e.phase]} · ${SIGN[ev.sign]} ${fmtOrb(ev.degreeInSign)}`, gezegenler: ['Güneş', 'Ay'], konum: `Ay ${SIGN[ev.sign]} ${fmtOrb(ev.degreeInSign)}`, anlam: explain(e), onemli: true, tur: 'evre', kaynak });
    } else if (e.kind === 'ingress') evs.push({ at: e.at, ad: `${PLANET[e.body]} ${SIGN[e.sign]} burcuna geçiyor${e.retrograde ? ' (Retro)' : ''}`, gezegenler: [PLANET[e.body]!], konum: `${SIGN[e.sign]} 0°`, anlam: explain(e), onemli: true, tur: 'gecis', kaynak });
    else if (e.kind === 'station') evs.push({ at: e.at, ad: `${PLANET[e.body]} ${e.direction === 'retrograde' ? 'retro harekete başlıyor' : 'direkt harekete dönüyor'}`, gezegenler: [PLANET[e.body]!], konum: lonAt(e.body) ? `${SIGN[lonAt(e.body)!.sign]}` : null, anlam: explain(e), onemli: true, tur: 'durus', kaynak });
    else evs.push({ at: e.at, ad: `${PLANET[e.a]} ${ASPECT[e.type]!.sembol} ${PLANET[e.b]} · ${ASPECT[e.type]!.ad}`, gezegenler: [PLANET[e.a]!, PLANET[e.b]!], konum: [e.a, e.b].map((k) => lonAt(k)).every(Boolean) ? `${SIGN[lonAt(e.a)!.sign]} – ${SIGN[lonAt(e.b)!.sign]}` : null, anlam: explain(e), onemli: ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(e.b) || ['sun', 'mars'].includes(e.a), tur: 'aci', kaynak });
  }
  for (const x of s.ayAcilari) evs.push({ at: x.at, ad: `Ay ${ASPECT[x.type]!.sembol} ${PLANET[x.body]} · ${ASPECT[x.type]!.ad}`, gezegenler: ['Ay', PLANET[x.body]!], konum: null, anlam: `Ay'ın ${PLANET[x.body]} ile kısa süreli ${ASPECT[x.type]!.ad.toLocaleLowerCase('tr')} açısı; gün içindeki duygusal tonu birkaç saatliğine renklendiren bir temas olarak okunur.`, onemli: x.body === 'sun', tur: 'ay-aci', kaynak: `ayaci:${x.body}:${x.at}` });
  for (const v of s.bosAy) evs.push({ at: v.start, ad: 'Boşlukta Ay', gezegenler: ['Ay'], konum: null, anlam: `${vocRange(v, s.date, tz)} arası. ${s.yontem.bosAy}`, onemli: false, tur: 'bos-ay', kaynak: `bosay:${v.start}` });
  for (const t of s.tutulmalar) {
    // Tutulma, aynı lunasyonun (Yeni Ay / Dolunay) kendisidir: ayrı olay olarak sayılmaz, evre adına eklenir (denetim G7)
    const ph = evs.find((e) => e.tur === 'evre' && Math.abs(Date.parse(e.at) - Date.parse(t.at)) < 12 * 3_600_000);
    const TT: Record<string, string> = { total: 'tam', annular: 'halkalı', hybrid: 'karma', partial: 'parçalı', penumbral: 'yarıgölge' };
    if (ph) { ph.ad = `${ph.ad} · ${t.kind === 'solar' ? 'Güneş' : 'Ay'} tutulması (${TT[t.type]})`; ph.anlam = `${ph.anlam} Bu lunasyon aynı zamanda ${TT[t.type]} bir ${t.kind === 'solar' ? 'Güneş' : 'Ay'} tutulması; tutulmalar Yeni Ay ve Dolunay temalarının daha vurgulu yaşandığı sembolik dönemler olarak yorumlanır. ${s.yontem.tutulma}`; continue; }
    evs.push({ at: t.at, ad: t.kind === 'solar' ? `Güneş tutulması (${{ total: 'tam', annular: 'halkalı', hybrid: 'karma', partial: 'parçalı', penumbral: 'yarıgölge' }[t.type]})` : `Ay tutulması (${{ total: 'tam', annular: 'halkalı', hybrid: 'karma', partial: 'parçalı', penumbral: 'yarıgölge' }[t.type]})`, gezegenler: ['Güneş', 'Ay'], konum: null, anlam: `${s.yontem.tutulma} Tutulmalar, Yeni Ay ve Dolunay temalarının daha vurgulu yaşandığı sembolik dönemler olarak yorumlanır.`, onemli: true, tur: 'tutulma', kaynak: `tutulma:${t.at}` });
  }
  evs.sort((a, b) => a.at.localeCompare(b.at));
  // İlişki: aynı gün içindeki önemli olaylar arasındaki zaman bağı
  const imp = evs.filter((e) => e.onemli);
  for (const [i, e] of imp.entries()) {
    const prev = imp[i - 1];
    if (prev && Date.parse(e.at) - Date.parse(prev.at) >= 60_000) { const dm = Math.round((Date.parse(e.at) - Date.parse(prev.at)) / 60_000); e.iliski = `${prev.ad} olayından ${sureMetni(dm)} sonra gerçekleşiyor; iki olay günün aynı akışının parçaları olarak birlikte okunabilir.`; }
  }
  const olaylar = evs.map((e) => ({ ...e, saat: hm(e.at) }));
  // Genel Özet (150–220 kelime, §9.6): kronolojik sentez. Genel Özet standardı gereği rakam ve saat yerine gün dilimi
  // kullanılır (saatler olay listesinde); olaylar arasındaki bağ ve günün akışı anlatılır.
  const dilim = (isoUtc: string) => { const h = Number(hm(isoUtc).slice(0, 2)); return h < 6 ? 'gecenin erken saatlerinde' : h < 12 ? 'sabah saatlerinde' : h < 14 ? 'öğle saatlerinde' : h < 17 ? 'öğleden sonra' : h < 22 ? 'akşam saatlerinde' : 'gece geç saatlerde'; };
  /**
   * Bölümlerin anlatımı gerçek süreye uyar (burç denetimi: Ay 23:56'da geçerken "günün geri kalanı" 3 dakikaydı): geçişten
   * önce ya da sonra bir saatten az kalıyorsa o bölüm "günün ilk / son dakikaları" olarak anılır.
   */
  const skyParts = (s0: string, s1: string, fromIso: string) => {
    const once = (Date.parse(fromIso) - Date.parse(s.dayStartUtc)) / 60_000, sonra = (Date.parse(s.dayEndUtc) - Date.parse(fromIso)) / 60_000;
    if (sonra < 60) return `Günün neredeyse tamamında ${burcTema[s0]} bir hava hâkim; ${burcTema[s1]} ton ancak günün son dakikalarında başlıyor.`;
    if (once < 60) return `Günün ilk dakikalarından sonra ${burcTema[s1]} bir ton hâkim oluyor.`;
    if (sonra < 180) return `Günün büyük bölümünde ${burcTema[s0]} bir hava hâkim; ${burcTema[s1]} ton günün son saatlerinde başlıyor.`;
    return `İlk bölümde ${burcTema[s0]} bir hava hâkimken, günün geri kalanı ${burcTema[s1]} bir tona bürünüyor.`;
  };
  const paras: string[] = [];
  const src: string[] = [];
  const a0 = s.ayBurcAraliklari;
  const sunB = s.bodies.find((b) => b.key === 'sun');
  paras.push([
    a0.length > 1
      ? `${G} gökyüzünün akışı Ay'ın burç değiştirmesiyle iki bölüme ayrılıyor: gün ${SIGN[a0[0]!.sign]} burcundaki Ay ile başlıyor, Ay ${dilim(a0[1]!.from)} ${SIGN[a0[1]!.sign]} burcuna geçiyor. ${skyParts(a0[0]!.sign, a0[1]!.sign, a0[1]!.from)}`
      : `${G} Ay gün boyunca ${SIGN[a0[0]!.sign]} burcunda ilerliyor; gökyüzünün genel tonu ${burcTema[a0[0]!.sign]} bir çizgide kalıyor.`,
    sunB ? `Güneş ${SIGN[sunB.sign]} burcunda ilerlediği için günün geniş arka planı ${burcTema[sunB.sign]} bir tonda.` : '',
  ].filter(Boolean).join(' '));
  src.push(...a0.map((x) => `ayburc:${x.sign}`));
  const ordered = imp.filter((e) => !(e.tur === 'gecis' && e.gezegenler[0] === 'Ay'));
  if (ordered.length) {
    const say = (e: Ev) => {
      // Özne korunur ("bu açı, …"); yalnız niteleme düşer (burç denetimi: öznesi düşmüş "…; ilişkiler … ile ilişkilendirilir")
      const first = e.anlam.split(/(?<=[.!?])\s+/u)[0]!.replace(/^Bu (uyumlu |zorlayıcı )?(açı|geçiş|durum)(,?)\s*/u, 'Bu $2$3 ');
      const label = e.tur === 'evre' ? `${e.ad.split(' · ')[1]?.split(' ')[0] ?? ''} burcunda ${e.ad.split(' · ')[0]}` : e.tur === 'aci' ? `${e.gezegenler[0]} ile ${e.gezegenler[1]} arasındaki ${e.ad.endsWith('Kavuşum') ? 'kavuşum' : `${e.ad.split(' · ')[1]!.toLocaleLowerCase('tr')} açı`}` : e.ad.replace(/ · .*$/u, '').replace(/ burcuna geçiyor \(Retro\)$/u, ' burcuna retro hareketle geçiyor');
      // Geçiş ve duruş adları zaten fiil içerir ("… burcuna geçiyor", "… retro harekete başlıyor"): ikinci fiil eklenmez
      // (denetçi gezinti bulgusu 2: "geçiyor yaşanıyor").
      const verb = e.tur === 'evre' ? ' gerçekleşiyor' : e.tur === 'aci' ? ' kesinleşiyor' : /(yor|ıyor|iyor|uyor|üyor)$/u.test(label) ? '' : ' yaşanıyor';
      return `${dilim(e.at)} ${label}${verb}${first && first.length > 25 && e.tur !== 'evre' ? `; ${first.charAt(0).toLocaleLowerCase('tr')}${first.slice(1).replace(/\.$/u, '')}` : ''}`;
    };
    const lines = ordered.slice(0, 3).map(say);
    paras.push(`Gün içindeki önemli olaylara zaman sırasıyla bakıldığında ${lines.join('. Ardından ')}.`);
    const ev = ordered.find((e) => e.tur === 'evre');
    if (ev) {
      const ecl = ev.ad.includes('tutulması') ? ` ${ev.ad.split(' · ').at(-1)!.replace(/^(\p{Lu})/u, (m) => m)} ile birlikte gerçekleştiği için bu evre daha vurgulu bir lunasyon olarak okunur.` : '';
      paras.push(`${ev.ad.split(' · ')[0]}, Güneş ile Ay arasındaki ana döngünün dönüm noktalarından biri; ${ev.anlam.split(/(?<=[.!?])\s+/u).slice(1, 2).join(' ').replace(/^(\p{Lu})/u, (m) => m.toLocaleLowerCase('tr')) || 'bu anı farkındalık ve değerlendirme için sembolik bir çerçeve olarak okumak mümkün.'}${ecl}`);
    }
    if (a0.length > 1 && ev && wc(paras.join(' ')) < 150) paras.push(`Ay'ın burç değiştirmesi ile ${ev.ad.split(' · ')[0]} aynı günün akışında birbirini izliyor; önce ilgi alanı değişiyor, ardından gün ${ev.ad.split(' · ')[0] === 'Dolunay' ? 'bir tamamlanma ve görünür olma anıyla' : 'yeni bir döngünün başlangıcıyla'} sürüyor.`);
    src.push(...ordered.slice(0, 3).map((e) => e.kaynak));
  }
  if (s.ayAcilari.length) { paras.push(`Ay gün boyunca ${joinTr([...new Set(s.ayAcilari.map((x) => PLANET[x.body]!))])} ile kısa süreli açılar kuruyor; bunlar duygusal tonu saat saat değiştiren geçici temaslardır ve kişisel bir etki bildirmez.`); src.push(...s.ayAcilari.map((x) => `ayaci:${x.body}:${x.at}`)); }
  if (s.bosAy.length) { paras.push(`Ay ${dilim(s.bosAy[0]!.start)} bir süre boşlukta kalıyor; bu ara yeni başlangıçlardan çok mevcut işleri tamamlamaya uygun bir geçiş dilimi olarak yorumlanır ve olumsuz bir sonuç anlamına gelmez.`); src.push(`bosay:${s.bosAy[0]!.start}`); }
  const next = s.yaklasan.find((y) => y.olay === 'yeniay' || y.olay === 'dolunay' || y.olay === 'retro' || y.olay === 'direkt');
  if (next) {
    const days = Math.max(1, Math.round((Date.parse(next.at) - Date.parse(s.dayEndUtc)) / 86_400_000) + 1);
    paras.push(`İleriye bakıldığında sıradaki önemli olay ${sayi(days)} gün sonraki ${{ yeniay: 'Yeni Ay', dolunay: 'Dolunay', retro: `${PLANET[next.body!]} retrosu`, direkt: `${PLANET[next.body!]} direkt dönüşü` }[next.olay as 'yeniay']}. Bu genel gökyüzü bilgisidir; kişisel etkiler Haritama Etkisi sekmesinde ayrıca hesaplanır.`);
    src.push(`yaklasan:${next.olay}:${next.at}`);
  }
  // Paragraf sayısı: kısa paragraflar birleşir (en çok dört)
  while (paras.length > 4) { const last = paras.pop()!; paras[paras.length - 1] += ` ${last}`; }
  const genelOzet = evs.length >= 2 || a0.length > 1 ? { paragraflar: paras, kaynak: src } : null;
  return { olaylar, genelOzet };
}
