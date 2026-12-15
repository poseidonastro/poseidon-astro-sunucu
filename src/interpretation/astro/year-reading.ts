import { aspectValence } from '../consistency.ts';
import type { Sade, SadeMenu } from '../sade/sade.ts';
import type { AstroLibrary } from '../content/astro.ts';
import type { NatalChart } from '../../astrology/natal.ts';
import { weekOf } from '../../astrology/sign-weekly.ts';
import { bodyPosition, nextEclipse } from '../../ephemeris/swiss.ts';
import { ayrintiSatiri, byScore, etkiler, fill, haftaSec, hash, ikiYari, konu, onerisiz, MENU_OF, PERIOD_CONTENT as C, satirKalibi, SLOW, yarilar, type Hit } from './period-reading.ts';

/**
 * Kişiye özel takvim yılı yorumu (K-RA-7, 0.1.12): "2027 yılınız". Kurala dayalıdır, yapay zekâ yok.
 * Çelişki olmasın diye zincirleme seçilir: ayın konusu, ay ekranında haftalara yazılan konulardan biri; yıl özeti ise ay satırlarından.
 * Üç alan (aşk, kariyer ve para, duygular) yıl boyunca süren yavaş gezegenlerden gelir ve en belirgin olduğu ayları taşır.
 */
export const YEAR_READING_VERSION = 'yil-yorum-2';
/** Kasım ve aralıkta gelecek yıl, diğer aylarda içinde bulunulan yıl öne çıkar (uygulamadaki varsayılanla aynı). */
export const oneCikanYil = (today: string) => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 ? 1 : 0);

export type SkyDate = { readonly tur: 'gunes-tutulmasi' | 'ay-tutulmasi' | 'merkur-geri'; readonly tarih: string; readonly bitis: string | null };
export type YearReading = {
  readonly surum: string;
  readonly tur: 'yil';
  readonly yil: number;
  readonly baslangic: string;
  readonly bitis: string;
  readonly saatBiliniyor: boolean;
  readonly sade: Sade;
  readonly alanlar: Readonly<Record<SadeMenu, { readonly metin: string; readonly aylar: readonly string[] }>>;
  readonly aylar: ReadonlyArray<{ readonly ay: string; readonly metin: string }>;
  readonly gokyuzu: readonly SkyDate[];
  readonly ayrinti: ReadonlyArray<{ readonly tarih: string; readonly baslik: string; readonly metin: string }>;
};

/** Yılın herkes için aynı olan gökyüzü tarihleri: tutulmalar ve Merkür'ün geri hareket dönemleri (yerel gün). */
export function yearSky(yil: number, timeZone: string): SkyDate[] {
  const ms = (y: number) => Temporal.PlainDate.from({ year: y, month: 1, day: 1 }).toZonedDateTime(timeZone).epochMilliseconds;
  const gun = (t: number) => Temporal.Instant.fromEpochMilliseconds(Math.round(t)).toZonedDateTimeISO(timeZone).toPlainDate().toString();
  const bas = ms(yil), son = ms(yil + 1), out: SkyDate[] = [];
  for (const [kind, tur] of [['solar', 'gunes-tutulmasi'], ['lunar', 'ay-tutulmasi']] as const) {
    for (let t = nextEclipse(kind, new Date(bas)).at; t.getTime() < son; t = nextEclipse(kind, new Date(t.getTime() + 86_400_000)).at) out.push({ tur, tarih: gun(t.getTime()), bitis: null });
  }
  const geri = (t: number) => bodyPosition(new Date(t), 'mercury').speed < 0;
  // Geri hareket ~3 hafta sürer: yıla taşan dönemler için 30 gün önceden ve sonraya taranır
  let giris: number | null = null;
  for (let t = bas - 30 * 86_400_000; t < son + 30 * 86_400_000; t += 86_400_000) {
    const a = geri(t), b = geri(t + 86_400_000);
    if (a === b) continue;
    let lo = t, hi = t + 86_400_000;
    while (hi - lo > 60_000) { const m = (lo + hi) / 2; if (geri(m) === a) lo = m; else hi = m; }
    if (b) giris = hi;
    else if (giris !== null) { if (hi >= bas && giris < son) out.push({ tur: 'merkur-geri', tarih: gun(giris), bitis: gun(hi) }); giris = null; }
  }
  return out.sort((a, b) => a.tarih.localeCompare(b.tarih));
}

export function yearReading(lib: AstroLibrary, natal: NatalChart, yil: number, timeZone: string): YearReading {
  const ilkGun = Temporal.PlainDate.from({ year: yil, month: 1, day: 1 });
  const start = ilkGun.toString(), end = `${start.slice(0, 4)}-12-31`;
  // İlk ve son hafta tam alınır: ayların haftaları ay ekranındakiyle aynı etkilerden seçilir
  const genis = etkiler(natal, weekOf(start).start, weekOf(end).end, timeZone);
  const yavas = genis.filter((h) => SLOW.has(h.transiting) && h.tarih >= start && h.tarih <= end);

  const used = new Set<string>();
  const etken = (h: Hit): string | null => {
    const v = C.oneri[h.natal]![aspectValence(h.type)], i = hash(`yil|${h.transiting}|${h.natal}`) % 3;
    const e = [v[i]!, v[(i + 1) % 3]!, v[(i + 2) % 3]!].find((x) => !used.has(x)) ?? null;
    if (e) used.add(e);
    return e;
  };

  // --- Ayların konusu ---
  const secim: Array<{ readonly ay: string; readonly h: Hit | null }> = [];
  for (let m = 0; m < 12; m++) {
    const a = ilkGun.add({ months: m }), s = a.toString(), e = a.with({ day: a.daysInMonth }).toString();
    const gs = weekOf(s).start, ge = weekOf(e).end;
    // Aday: ay ekranında haftalara yazılan etkiler. Yıl içinde en az anılan konu önde, eşitlikte güçlü etki
    const sayi = (h: Hit) => secim.filter((x) => x.h?.natal === h.natal).length;
    const onceki = (h: Hit) => Number(secim.at(-1)?.h?.natal === h.natal); // eşitlikte önceki ayın konusu sona
    const aday = byScore(haftaSec(genis.filter((h) => h.tarih >= gs && h.tarih <= ge), gs, ge).flatMap((x) => (x.h && x.h.tarih >= s && x.h.tarih <= e ? [x.h] : [])));
    secim.push({ ay: s.slice(0, 7), h: aday.toSorted((a, b) => sayi(a) - sayi(b) || onceki(a) - onceki(b))[0] ?? null });
  }
  const secilen = secim.map((x) => x.h).filter((x): x is Hit => !!x);

  // --- Kısa sonuç: ay satırlarındaki konulardan, yılın iki yarısından birer tane ---
  const [first, second] = yarilar(secilen, `${start.slice(0, 4)}-07-01`);
  const cumle = (zaman: string, h: Hit, i: number) => {
    const e = etken(h);
    return e ? fill(C.sonuc[aspectValence(h.type)][(yil + i) % 2]!, { zaman, konu: konu(h), etken: e }) : null;
  };
  const parts = ikiYari('Yıl', [first, second], cumle);
  const lead = byScore([first, second].filter((x): x is Hit => !!x))[0];
  const sade: Sade = parts.length && lead ? { sonuc: parts.join(' '), ornek: C.ornekYil[lead.natal]! } : { sonuc: C.sakin.yil, ornek: C.sakin.ornek[1]! };

  // --- Üç alan: ilgili doğum noktasına değen en belirgin yavaş etki; aynı ayın satırına ters düşen etki seçilmez ---
  const ayi = (h: Hit) => h.tarih.slice(0, 7);
  const ters = (h: Hit) => secim.some((x) => x.ay === ayi(h) && x.h?.natal === h.natal && aspectValence(x.h.type) !== aspectValence(h.type));
  const anilan = new Set<string>();
  const alan = (m: SadeMenu) => {
    const xs = byScore(yavas.filter((h) => MENU_OF[m].natal.has(h.natal) && !ters(h)));
    const h = xs.find((x) => !anilan.has(`${x.transiting}|${x.natal}`)) ?? xs[0];
    if (!h) return { metin: C.sakin.yilAlan, aylar: [] };
    anilan.add(`${h.transiting}|${h.natal}`);
    const n = aspectValence(h.type);
    return { metin: C.yilAlan[m][h.transiting]![n], aylar: [...new Set(xs.filter((x) => x.transiting === h.transiting && x.natal === h.natal && aspectValence(x.type) === n).map(ayi))].sort() };
  };
  const alanlar = { ask: alan('ask'), kariyerPara: alan('kariyerPara'), duygusal: alan('duygusal') };

  // --- Ay ay ---
  const aylar = secim.map(({ ay, h }, i) => {
    if (!h) return { ay, metin: C.sakin.haftaKisa };
    const e = etken(h);
    const kalip = satirKalibi(C.ay, h, secim.slice(0, i).map((x) => x.h).filter((x): x is Hit => !!x));
    return { ay, metin: e ? fill(kalip, { konu: konu(h), etken: e }) : onerisiz(kalip, h) };
  });

  return { surum: YEAR_READING_VERSION, tur: 'yil', yil, baslangic: start, bitis: end, saatBiliniyor: natal.timeKnown, sade, alanlar, aylar, gokyuzu: yearSky(yil, timeZone), ayrinti: yavas.map((h) => ayrintiSatiri(lib, h)) };
}
