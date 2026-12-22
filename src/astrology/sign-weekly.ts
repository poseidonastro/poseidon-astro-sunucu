import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { bodyPosition, type Body } from '../ephemeris/swiss.ts';
import { EN_PLANET, EN_SIGN, fillEn, houseEn } from '../i18n/en.ts';
import { isEn, localized } from '../i18n/locale.ts';
import { aspectValence, type Claim } from '../interpretation/consistency.ts';
import type { DailyContent } from './daily-personal.ts';
import { dailySky, localDayBounds, type SkyEvent } from './sky.ts';
import { SIGNS, zodiacOf, type Sign } from './zodiac.ts';

/**
 * Burçlar · haftalık genel yorum (modüller arası tutarlılık talimatı, 22.11.2026: "Burçlar: genel dönemsel eğilimler").
 * - Gökyüzü olayları Günlük Astroloji ile aynı hesaptan gelir (dailySky, her günün olayları birleştirilir); ayrı astronomik veri üretilmez.
 * - Evler Güneş burcu yöntemiyle bulunur (seçilen burç 1. ev). Kişisel veri kullanılmaz; kapsam "genel".
 * - Açı niteliği tek kaynaktan (aspectValence). Her madde dayandığı hesabı "kaynak" alanında taşır; açı maddeleri tutarlılık
 *   denetimi için "iddia" olarak da döner.
 * - Hafta: seçilen tarihi içeren Pazartesi–Pazar (uygulama saat dilimi). Ay'ın burç geçişleri haftada 2–3 kez olduğu için
 *   ayrı madde yapılmaz (Ay evreleri yer alır).
 */

const Variants = z.record(z.string(), z.string());
const File = z.object({
  aciklama: z.string(),
  yontem: z.string(),
  giris: z.string(),
  konum: Variants,
  geriEk: z.string(),
  gecisEk: z.string(),
  gecis: z.string(),
  evre: Variants,
  duruk: Variants,
  aci: Variants,
  bos: z.string(),
  kapanis: z.string(),
});
export type SignContent = z.infer<typeof File>;
const readJson = (path: string): object => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as object;
/** İngilizce sürüm: content/en/astro/burclar.json aynı şemayla doğrulanır; tablo okuma anındaki istek diline göre seçilir. */
export const loadSignContent = (): SignContent => {
  const tr = File.parse(readJson('../../content/astro/burclar.json'));
  return localized(tr, File.parse({ ...tr, ...readJson('../../content/en/astro/burclar.json') }));
};

const NAME: Record<string, string> = {
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
};
export const SIGN_TR: Record<Sign, string> = {
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
};
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt açı', square: 'kare açı', trine: 'üçgen açı', sextile: 'altmışlık açı' };
/** İngilizce adlar: metinde artikelli ad ("an opposition"), başlıkta kısa biçim ("Mars opposite Venus", sözlük §1.14). */
const ASPECT_EN: Record<string, string> = { conjunction: 'a conjunction', opposition: 'an opposition', square: 'a square', trine: 'a trine', sextile: 'a sextile' };
const ASPECT_SHORT_EN: Record<string, string> = { conjunction: 'conjunct', opposition: 'opposite', square: 'square', trine: 'trine', sextile: 'sextile' };
const PHASE_TR = { new: 'Yeni Ay', firstQuarter: 'İlk Dördün', full: 'Dolunay', lastQuarter: 'Son Dördün' } as const;
const PHASE_EN = { new: 'New Moon', firstQuarter: 'First Quarter', full: 'Full Moon', lastQuarter: 'Last Quarter' } as const;
const NAME_L = localized<Record<string, string>>(NAME, EN_PLANET);
/** İstek dilinde burç adı (SIGN_TR başka modüllerde Türkçe ad olarak kullanıldığı için değişmez). */
/** Hafta aralığı. EN'de aynı aydaysa "21–27 December"; Türkçe biçim değişmez. */
const weekRange = (fmt: Intl.DateTimeFormat, a: Date, b: Date, en: boolean): string => {
  if (en) {
    const part = (d: Date, t: string) => fmt.formatToParts(d).find((p) => p.type === t)?.value;
    if (part(a, 'month') === part(b, 'month')) return `${part(a, 'day')}–${part(b, 'day')} ${part(a, 'month')}`;
  }
  return `${fmt.format(a)} – ${fmt.format(b)}`;
};

export const signName = (s: Sign): string => (isEn() ? EN_SIGN[s] : SIGN_TR[s]);
const KONUM_BODIES: readonly Body[] = ['sun', 'mercury', 'venus', 'mars'];

/** Kalıp doldurur; cümle başları büyük harf olur (denetim #22: "{gun} günü", "{evtema} alanında" küçük harfle başlıyordu). Sıra sayısı noktası ("6. ev") cümle sonu sayılmaz. */
const fill = (tpl: string, v: Record<string, string>) => isEn()
  ? fillEn(tpl, (k) => { if (v[k] === undefined) throw new Error(`Kalıpta eksik: ${k}`); return v[k]!; })
  : capSentences(tpl.replace(/\{(\w+)\}/g, (_, k: string) => { if (v[k] === undefined) throw new Error(`Kalıpta eksik: ${k}`); return v[k]!; }));
export const capSentences = (t: string) => t.replace(/(^|(?<!\d)[.!?]\s+)(\p{Ll})/gu, (_, pre: string, ch: string) => pre + ch.toLocaleUpperCase('tr-TR'));
const cap = (s: string) => (s ? s[0]!.toLocaleUpperCase('tr-TR') + s.slice(1) : s);

/** Güneş burcu evi: seçilen burç 1. ev. */
export function solarHouse(planetSign: Sign, sign: Sign): number {
  return ((SIGNS.indexOf(planetSign) - SIGNS.indexOf(sign) + 12) % 12) + 1;
}

export type WeeklySource = {
  readonly tur: 'konum' | 'gecis' | 'evre' | 'duruk' | 'aci';
  readonly at?: string;
  readonly gezegen?: string;
  readonly b?: string;
  readonly aci?: string;
  readonly burc: Sign;
  readonly ev: number;
  readonly evB?: number;
  /** Hafta sonundaki ev (hafta içinde burç değişirse). */
  readonly evSon?: number;
  readonly geri?: boolean;
  /** Ay evresi (tur 'evre') ve duruş yönü (tur 'duruk'): Genel Özet için. */
  readonly evre?: 'new' | 'firstQuarter' | 'full' | 'lastQuarter';
  readonly yon?: 'retrograde' | 'direct';
};
export type WeeklyItem = { readonly baslik: string; readonly metin: string; readonly kaynak: WeeklySource };

/** Seçilen tarihi içeren haftanın Pazartesi ve Pazar günleri. */
export function weekOf(date: string): { start: string; end: string; days: string[] } {
  const d = Temporal.PlainDate.from(date, { overflow: 'reject' });
  const monday = d.subtract({ days: d.dayOfWeek - 1 });
  const days = Array.from({ length: 7 }, (_, i) => monday.add({ days: i }).toString());
  return { start: days[0]!, end: days[6]!, days };
}

/**
 * Haftanın gökyüzü olayları 12 burç için aynıdır; hesap bir kez yapılır ve küçük bir bellek önbelleğinde tutulur.
 * Önbellek yalnızca tarih ve saat dilimine bağlıdır (kişisel veri ve hesaplama ayarı içermez), bu yüzden geçersiz kılma gerekmez.
 */
const WEEK_CACHE = new Map<string, readonly SkyEvent[]>();
function weekEvents(start: string, days: readonly string[], timeZone: string): readonly SkyEvent[] {
  const key = `${start}|${timeZone}`;
  let ev = WEEK_CACHE.get(key);
  if (!ev) {
    ev = days.flatMap((d) => dailySky(d, timeZone).events).filter((e) => !(e.kind === 'ingress' && e.body === 'moon'));
    if (WEEK_CACHE.size >= 64) WEEK_CACHE.delete(WEEK_CACHE.keys().next().value!);
    WEEK_CACHE.set(key, ev);
  }
  return ev;
}

export function weeklySignReading(c: SignContent, daily: DailyContent, sign: Sign, date: string, timeZone: string) {
  const week = weekOf(date);
  const en = isEn();
  // İngilizce tarih: "Monday 21 December" (sözlük §1.9: gün ay yazıyla)
  const dayFmt = new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', { timeZone, day: 'numeric', month: 'long', weekday: 'long' });
  const shortFmt = new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', { timeZone, day: 'numeric', month: 'long' });
  const evAd = (n: number) => (en ? houseEn(n) : `${n}. ev`);
  const gun = (iso: string) => dayFmt.format(new Date(iso));
  const signAt = (iso: string, body: Body) => zodiacOf(bodyPosition(new Date(iso), body).longitude).sign;
  const evtema = (h: number) => daily.evTema[String(h)]!;

  // Hızlı gezegenlerin burç evleri: hafta başı (Pazartesi 00:00) konumu; hafta içinde burç değişirse metin bunu söyler
  // (anlık konum haftanın tamamına genellenmez; geçişin günü olay listesinde yer alır).
  const startAt = new Date(localDayBounds(week.start, timeZone).start);
  const endAt = new Date(localDayBounds(week.end, timeZone).end - 60_000);
  const konumlar: WeeklyItem[] = KONUM_BODIES.map((b) => {
    const p = bodyPosition(startAt, b);
    const s = zodiacOf(p.longitude).sign;
    const ev = solarHouse(s, sign);
    const sEnd = zodiacOf(bodyPosition(endAt, b).longitude).sign;
    const evSon = solarHouse(sEnd, sign);
    const geri = b !== 'sun' && p.retrograde;
    return {
      baslik: `${NAME_L[b]} · ${evAd(ev)} (${signName(s)})${evSon !== ev ? ` → ${evAd(evSon)} (${signName(sEnd)})` : ''}`,
      metin: fill(c.konum[b]!, { ev: String(ev), evtema: evtema(ev), geri: geri ? c.geriEk : '', gecis: evSon !== ev ? fill(c.gecisEk, { ev2: String(evSon) }) : '' }),
      kaynak: { tur: 'konum', gezegen: b, burc: s, ev, geri, at: startAt.toISOString(), ...(evSon !== ev ? { evSon } : {}) },
    };
  });

  // Olaylar: Günlük Astroloji ile aynı gökyüzü hesabı
  const events = weekEvents(week.start, week.days, timeZone);
  const olaylar: WeeklyItem[] = [];
  const iddialar: Claim[] = [];
  const aralik = [new Date(localDayBounds(week.start, timeZone).start).toISOString(), new Date(localDayBounds(week.end, timeZone).end).toISOString()] as const;
  for (const e of events) {
    const g = gun(e.at);
    switch (e.kind) {
      case 'moonPhase': {
        const s = signAt(e.at, 'moon');
        const ev = solarHouse(s, sign);
        olaylar.push({ baslik: `${cap(g)} · ${(en ? PHASE_EN : PHASE_TR)[e.phase]} · ${evAd(ev)}`, metin: fill(c.evre[e.phase]!, { gun: g, burcAdi: signName(s), ev: String(ev), evtema: evtema(ev) }), kaynak: { tur: 'evre', at: e.at, gezegen: 'moon', burc: s, ev, evre: e.phase } });
        break;
      }
      case 'ingress': {
        const ev = solarHouse(e.sign, sign);
        olaylar.push({ baslik: en ? `${g} · ${NAME_L[e.body]} enters ${EN_SIGN[e.sign]} · ${evAd(ev)}` : `${cap(g)} · ${NAME[e.body]} ${SIGN_TR[e.sign]} burcunda · ${ev}. ev`, metin: fill(c.gecis, { gun: g, gezegen: NAME_L[e.body]!, burcAdi: signName(e.sign), ev: String(ev), gtema: daily.gezegenTema[e.body]!, evtema: evtema(ev) }), kaynak: { tur: 'gecis', at: e.at, gezegen: e.body, burc: e.sign, ev, geri: e.retrograde } });
        break;
      }
      case 'station': {
        const s = signAt(e.at, e.body);
        const ev = solarHouse(s, sign);
        olaylar.push({ baslik: en ? `${g} · ${NAME_L[e.body]} turns ${e.direction === 'retrograde' ? 'retrograde' : 'direct'} · ${evAd(ev)}` : `${cap(g)} · ${NAME[e.body]} ${e.direction === 'retrograde' ? 'geri' : 'düz'} harekete geçiyor · ${ev}. ev`, metin: fill(c.duruk[e.direction]!, { gun: g, gezegen: NAME_L[e.body]!, burcAdi: signName(s), ev: String(ev), gtema: daily.gezegenTema[e.body]!, evtema: evtema(ev) }), kaynak: { tur: 'duruk', at: e.at, gezegen: e.body, burc: s, ev, yon: e.direction } });
        break;
      }
      case 'aspect': {
        const sa = signAt(e.at, e.a);
        const sb = signAt(e.at, e.b);
        const evA = solarHouse(sa, sign);
        const evB = solarHouse(sb, sign);
        const v = aspectValence(e.type);
        const metin = fill(c.aci[v]!, { gun: g, a: NAME_L[e.a]!, b: NAME_L[e.b]!, evA: String(evA), evB: String(evB), aciAdi: (en ? ASPECT_EN : ASPECT_TR)[e.type]!, atema: daily.gezegenTema[e.a]!, btema: daily.gezegenTema[e.b]!, evtemaA: evtema(evA), evtemaB: evtema(evB) });
        olaylar.push({ baslik: `${cap(g)} · ${NAME_L[e.a]} ${(en ? ASPECT_SHORT_EN : ASPECT_TR)[e.type]} ${NAME_L[e.b]}`, metin, kaynak: { tur: 'aci', at: e.at, gezegen: e.a, b: e.b, aci: e.type, burc: sa, ev: evA, evB } });
        iddialar.push({ modul: 'burclar', kapsam: 'genel', aralik, olay: { a: e.a, b: e.b, aci: e.type }, nitelik: v, metin });
        break;
      }
    }
  }
  olaylar.sort((x, y) => (x.kaynak.at! < y.kaynak.at! ? -1 : 1));

  return {
    burc: sign,
    burcAdi: signName(sign),
    hafta: { baslangic: week.start, bitis: week.end },
    saatDilimi: timeZone,
    yontem: c.yontem,
    giris: fill(c.giris, { aralik: weekRange(shortFmt, new Date(aralik[0]), new Date(Date.parse(aralik[1]) - 1), en), burc: signName(sign) }),
    konumlar,
    olaylar,
    bos: olaylar.length ? null : fill(c.bos, { burc: signName(sign) }),
    kapanis: c.kapanis,
    iddialar,
  };
}
export type WeeklySignReading = ReturnType<typeof weeklySignReading>;

/**
 * Genel ↔ kişisel açıklama notu yalnızca ilgili durumda (talimat §6): kişinin Güneş burcunun genel yorumunda bir gezegen
 * bir eve, kişisel haritada başka bir eve düşüyorsa iki yorum farklı alanları vurgular. Ev bilgisi yoksa (doğum saati bilinmiyor)
 * ev karşılaştırması yapılmaz ve not gösterilmez. Karşılaştırma aynı anda yapılır: kişisel yorumun referans anında gezegenin
 * Güneş burcu evi hesaplanır (haftanın başka bir günündeki konum kullanılmaz; Codex bulgusu).
 */
export function generalPersonalDiffers(sign: Sign, at: Date, personalHouses: ReadonlyArray<{ readonly transit: string; readonly ev?: number }>): boolean {
  return personalHouses.some((p) => {
    if (p.ev === undefined || !(p.transit in NAME)) return false;
    return solarHouse(zodiacOf(bodyPosition(at, p.transit as Body).longitude).sign, sign) !== p.ev;
  });
}
