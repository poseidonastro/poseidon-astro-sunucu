import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { CITY_PLANETS, cityHits, type CityHit, type LineBase } from '../../astrology/city-map.ts';
import type { DavisonChart } from '../../astrology/davison.ts';
import type { ChartAt } from '../../astrology/natal.ts';
import { capSentences } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import { SIGNS } from '../../astrology/zodiac.ts';
import { aspectValence } from '../consistency.ts';
import type { Sade } from '../sade/sade.ts';
import { PLANET } from './daily-reading.ts';

/** Ay dönüşü, Davison ve şehir haritası yorumları (K-456). Kurala dayalı, sade dil; metinler content/astro altında. */
const T = z.string().min(5);
const HOUSES = Array.from({ length: 12 }, (_, i) => String(i + 1));
const keys = <V extends z.ZodType>(ks: readonly string[], v: V) => z.object(Object.fromEntries(ks.map((k) => [k, v]))).strict() as unknown as z.ZodRecord<z.ZodString, V>;
const read = (f: string): unknown => JSON.parse(readFileSync(new URL(`../../../content/astro/${f}.json`, import.meta.url), 'utf8'));
/**
 * İngilizce sürüm (Ay dönüşü, şehir haritası, büyük şehirler, astrokartografi, relokasyon): content/en/astro altındaki aynı adlı dosyanın
 * üst düzey anahtarları Türkçenin yerine geçer ve aynı şemayla doğrulanır; tablo okuma anındaki istek diline göre seçilir (localized).
 */
const readEn = (f: string): object => { const u = new URL(`../../../content/en/astro/${f}.json`, import.meta.url); return existsSync(u) ? (JSON.parse(readFileSync(u, 'utf8')) as object) : {}; };
const both = <T extends object, R extends object = T>(s: z.ZodType<T>, f: string, pick: (t: T) => R = (t) => t as unknown as R): R => {
  const raw = read(f) as object;
  return localized(pick(s.parse(raw)), pick(s.parse({ ...raw, ...readEn(f) })));
};
const Ikili = z.object({ sonuc: T, ornek: T }).strict();
const Dort = z.array(T).length(4);
const notMoon = CITY_PLANETS.filter((p) => p !== 'moon');

const AY = both(z.object({
  aciklama: z.string(), ev: keys(HOUSES, z.object({ konu: T, ornek: T }).strict()), sonuc: T, yukselen: keys(SIGNS, T), kose: keys(notMoon, T),
  aci: z.object({ konu: keys(notMoon, T), uyumlu: T, zorlayici: T, kavusum: T }).strict(),
}).strict(), 'ay-donusu');
const DV = both(z.object({
  aciklama: z.string(), gunes: keys(SIGNS, Ikili), ay: keys(SIGNS, T), yukselen: keys(SIGNS, T), ev: keys(HOUSES, T), evSonuc: T,
  aci: z.object({ konu: keys(CITY_PLANETS, T), uyumlu: Dort, zorlayici: Dort, kavusum: Dort, oneri: keys(['sun', 'moon', 'mercury', 'venus', 'mars'], z.object({ uyumlu: Dort, zorlayici: Dort }).strict()) }).strict(), saatYok: T,
}).strict(), 'davison');
const SH = both(z.object({
  aciklama: z.string(), gezegen: keys(CITY_PLANETS, z.object({ ad: T, sonuc: T, ornek: T }).strict()),
  kose: z.object({ asc: T, dsc: T, mc: T, ic: T }).strict(), bos: Ikili,
}).strict(), 'sehir-haritasi');
const BS = both(z.object({ aciklama: z.string(), sehirler: z.array(z.object({ ad: z.string(), ulke: z.string(), enlem: z.number(), boylam: z.number() }).strict()).min(50) }).strict(), 'buyuk-sehirler', (x) => x.sehirler);
const KOSELER = ['asc', 'dsc', 'mc', 'ic'] as const, ALANLAR = ['ask', 'kariyer', 'finans', 'aile', 'sosyal', 'gelisim'] as const;
const AK = both(z.object({
  aciklama: z.string(), hat: keys(CITY_PLANETS, keys(KOSELER, z.object({ genel: T, destek: T, dikkat: T }).strict())),
  alan: keys(ALANLAR, z.object({ ad: T, gezegen: keys(CITY_PLANETS, T), yok: T }).strict()), denge: keys(['destek', 'emek', 'karisik', 'sakin'], T),
}).strict(), 'astrokartografi');
const RL = both(z.object({ aciklama: z.string(), yukselen: keys(SIGNS, T), mc: keys(SIGNS, T), gezegen: keys(CITY_PLANETS, T), ev: keys(HOUSES, T), degisen: T, ayni: T }).strict(), 'relokasyon');
export const NEW_CHART_CONTENT = { ay: AY, davison: DV, sehir: SH, astrokartografi: AK, relokasyon: RL };
export const BIG_CITIES = BS;

const body = (c: ChartAt, k: string) => c.bodies.find((b) => b.key === k)!;
/** Yakın açılar (gezegenler arası), en dar olandan. İki yavaş gezegenin kendi arasındaki açısı kuşak etkisidir (yakın yaştaki herkeste aynı), yorumlanmaz. */
const YAVAS = new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
const near = (c: ChartAt) => c.aspects.filter((x) => x.a in PLANET && x.b in PLANET && !(YAVAS.has(x.a) && YAVAS.has(x.b))).sort((x, y) => x.orb - y.orb);

export function lunarSade(c: ChartAt): Sade {
  const ev = AY.ev[String(body(c, 'moon').house)]!;
  return { sonuc: AY.sonuc.replace('{konu}', ev.konu).replace('{yukselen}', AY.yukselen[c.angles!.ascendant.sign]!), ornek: ev.ornek };
}

export function lunarFull(c: ChartAt) {
  const KOSE = [1, 4, 7, 10];
  const gezegenler = notMoon.map((k) => body(c, k)).filter((b) => KOSE.includes(b.house!)).slice(0, 3).map((b) => ({ gezegen: b.key, ev: b.house!, metin: AY.kose[b.key]! }));
  const duygular = near(c).filter((x) => x.a === 'moon' || x.b === 'moon').slice(0, 3).map((x) => {
    const k = x.a === 'moon' ? x.b : x.a;
    return { gezegen: k, aci: x.type, orb: x.orb, metin: AY.aci[aspectValence(x.type)].replace('{konu}', AY.aci.konu[k]!) };
  });
  return { gezegenler, duygular };
}

export const davisonSade = (c: DavisonChart): Sade => DV.gunes[body(c, 'sun').sign]!;

export function davisonFull(c: DavisonChart) {
  const bolumler = c.timeKnown
    ? [
      { baslik: L('Birlikteyken duygularınız', 'Your feelings when you are together'), metin: DV.ay[body(c, 'moon').sign]! },
      { baslik: L('Dışarıdan nasıl görünürsünüz?', 'How do you come across to others?'), metin: DV.yukselen[c.angles!.ascendant.sign]! },
      { baslik: L('Öne çıkan konu', 'Main focus'), metin: DV.evSonuc.replace('{konu}', DV.ev[String(body(c, 'sun').house)]!) },
    ]
    : [];
  // En çok dört açı; her kutu ayrı kalıp ve ayrı öneri alır (aynı cümle iki kez yazılmaz). Öneri hızlı gezegenin konusundan.
  const acilar = near(c).slice(0, 4).map((x, i) => {
    const [a, b] = YAVAS.has(x.a) ? [x.b, x.a] : [x.a, x.b], s = aspectValence(x.type);
    const metin = DV.aci[s][i]!.replace('{a}', DV.aci.konu[a]!).replace('{b}', DV.aci.konu[b]!).replace('{oneri}', DV.aci.oneri[a]![s === 'zorlayici' ? s : 'uyumlu'][i]!);
    return { a, b, aci: x.type, orb: x.orb, metin: isEn() ? capSentences(metin) : metin.charAt(0).toLocaleUpperCase('tr') + metin.slice(1) };
  });
  return { bolumler, acilar };
}
/** Saat eksikse neyin yorumlanmadığı; ücretsiz yanıtta da gösterilir. */
export const davisonNot = (c: DavisonChart): string | null => (c.timeKnown ? null : DV.saatYok);

export type CityReading = { readonly sade: Sade; readonly etkiler: ReadonlyArray<CityHit & { readonly ad: string; readonly metin: string }> };
/** Bir şehrin yorumu: en yakın üç çizgi; sonuç en yakın çizgiden. Yakında çizgi yoksa bunu açıkça söyler. */
export function cityReading(bases: readonly LineBase[], yer: { readonly latitude: number; readonly longitude: number }): CityReading {
  const etkiler = cityHits(bases, yer).slice(0, 3).map((h) => ({ ...h, ad: SH.gezegen[h.gezegen]!.ad, metin: `${SH.gezegen[h.gezegen]!.sonuc} ${SH.kose[h.kose]}` }));
  const ilk = etkiler[0];
  return { sade: ilk ? { sonuc: ilk.metin, ornek: SH.gezegen[ilk.gezegen]!.ornek } : SH.bos, etkiler };
}

/**
 * Astrokartografi metinleri; yalnız açık gezegenler. Ücretsizde hattın genel anlamı; Premium'da kolaylaştıran ve dikkat isteyen yanı ile
 * şehir analizinin konu metinleri de gider. Hangi metnin gösterileceğini uygulama, şehre gerçek uzaklıklara göre seçer.
 */
export const lineTexts = (gezegenler: readonly string[], tam: boolean) => ({
  gezegen: Object.fromEntries(gezegenler.map((g) => [g, { ad: SH.gezegen[g]!.ad }])),
  hat: Object.fromEntries(gezegenler.map((g) => [g, tam ? AK.hat[g]! : Object.fromEntries(Object.entries(AK.hat[g]!).map(([k, m]) => [k, { genel: m.genel }]))])),
  ...(tam ? { alan: AK.alan, denge: AK.denge } : {}),
});

/** Relokasyon karşılaştırması: doğum haritası ile aynı anın seçilen şehirdeki haritası. */
export function relocationReading(natal: ChartAt, yeni: ChartAt) {
  const ikili = (k: 'ascendant' | 'midheaven') => ({ dogum: natal.angles![k], yeni: yeni.angles![k], metin: (k === 'ascendant' ? RL.yukselen : RL.mc)[yeni.angles![k].sign]! });
  const gezegenler = CITY_PLANETS.map((g) => {
    const dogumEv = body(natal, g).house!, yeniEv = body(yeni, g).house!;
    return { gezegen: g, dogumEv, yeniEv, metin: dogumEv === yeniEv ? null : RL.degisen.replace('{gezegen}', RL.gezegen[g]!).replace('{ev}', RL.ev[String(yeniEv)]!) };
  });
  return { yukselen: ikili('ascendant'), mc: ikili('midheaven'), gezegenler, ayni: gezegenler.every((x) => !x.metin) ? RL.ayni : null };
}

/** Konu konu yakın büyük şehirler (her gezegen için en yakın üç). */
export function citiesByPlanet(bases: readonly LineBase[]) {
  const hits = BS.flatMap((s) => cityHits(bases, { latitude: s.enlem, longitude: s.boylam }).map((h) => ({ ...h, ad: s.ad, ulke: s.ulke, enlem: s.enlem, boylam: s.boylam })));
  return CITY_PLANETS.map((g) => ({
    gezegen: g, konu: SH.gezegen[g]!.ad, metin: SH.gezegen[g]!.sonuc,
    sehirler: hits.filter((h) => h.gezegen === g).sort((x, y) => x.km - y.km).slice(0, 3).map(({ gezegen: _g, ...x }) => x),
  }));
}
