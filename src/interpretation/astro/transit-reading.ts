import { createHash } from 'node:crypto';

import type { NatalChart } from '../../astrology/natal.ts';
import type { ActiveTransit } from '../../astrology/transit-analysis.ts';
import { LIFE_AREAS } from '../../astrology/transit-analysis.ts';
import { aspectValence } from '../consistency.ts';
import type { AstroLibrary } from '../content/astro.ts';

/**
 * Transit Analizi yorumları (kurala dayalı kütüphane; üretken yapay zekâ yok → tarih/saat her değiştiğinde sunucu maliyeti
 * oluşmaz). Yorumlar gerçek verilere bağlanır: transit gezegenin natal evi, natal hedefin burcu ve evi, açı türü, geçiş zamanları.
 * Kesin gelecek tahmini, sağlık/finans/hukuk hükmü içermez (dil denetimi kütüphane testinde).
 */

export const TRANSIT_READING_VERSION = 'transit-yorum-1';
const NAME: Record<string, string> = {
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'Tepe Noktası',
};
const SIGN_TR: Record<string, string> = {
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
};
const ASPECT_TR: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };
const list = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}`);
const fill = (tpl: string, vars: Record<string, string>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Kalıpta eksik değişken: ${k}`);
    return v;
  });

export type TransitText = {
  readonly baslik: string;
  /** Kısa kişisel yorum (kart). */
  readonly metin: string;
  /** Detay penceresi: gezegenlerin anlamı, açının anlamı, natal karşılığı, ev temaları. */
  readonly anlam: { readonly transit: string; readonly hedef: string; readonly aci: string };
  readonly natalKarsilik: string;
  readonly evTemalari: readonly string[];
};

/** Bir transitin kısa yorumu (dönem yorumunun ayrıntıları; Transit Analizi kartındaki metinle aynı). */
export function transitShort(lib: AstroLibrary, t: { readonly transiting: string; readonly natal: string; readonly type: string }): string {
  const T = lib.transit, c = aspectValence(t.type);
  return (T.ozel as Record<string, string>)[`${t.transiting}-${t.natal}-${c}`]
    ?? fill((T.gezegen as Record<string, Record<string, string>>)[t.transiting]![c]!, { hedef: (T.hedef as Record<string, string>)[t.natal] ?? NAME[t.natal] ?? t.natal });
}

export function transitText(lib: AstroLibrary, natal: NatalChart, t: ActiveTransit): TransitText {
  const T = lib.transit;
  const hedef = (T.hedef as Record<string, string>)[t.natal] ?? NAME[t.natal] ?? t.natal;
  const areas = lib.synastry['ev-alani'] as Record<string, string>;
  const body = natal.bodies.find((b) => b.key === t.natal);
  // Hedefin evi motorun hesabından (bağımsız kontrol H1: MC her ev sisteminde 10. evde değildir)
  const place = t.natal === 'ascendant' && natal.angles ? { sign: natal.angles.ascendant.sign, house: t.hedefEv }
    : t.natal === 'midheaven' && natal.angles ? { sign: natal.angles.midheaven.sign, house: t.hedefEv }
      : body ? { sign: body.sign, house: body.house } : null;
  const natalKarsilik = (place
    ? `Natal ${NAME[t.natal]} ${SIGN_TR[place.sign]} burcunda${place.house ? `, ${place.house}. evde` : ''}; bu transit, haritanızdaki ${hedef} temasına dokunuyor.`
    : `Bu transit, haritanızdaki ${hedef} temasına dokunuyor.`)
    // Denetim bulgu 6: saat bilinmiyorsa doğum Ay'ının derecesi yaklaşık; tam an ve kesin orb verilmez
    + (t.yaklasik ? " Doğum saati bilinmediği için doğum Ay'ının derecesi yaklaşık; bu açı yalnız genel bir tema olarak okunur, tam zamanı verilmez." : '');
  const evTemalari: string[] = [];
  if (t.transitEv) evTemalari.push(`Transit ${NAME[t.transiting]} natal ${t.transitEv}. evinizden geçiyor: ${areas[String(t.transitEv)]}.`);
  if (t.hedefEv && t.hedefEv !== t.transitEv) evTemalari.push(`Natal ${NAME[t.natal]} ${t.hedefEv}. evinizde: ${areas[String(t.hedefEv)]}.`);
  return {
    baslik: `Transit ${NAME[t.transiting]} → Natal ${NAME[t.natal]}`,
    metin: transitShort(lib, t),
    anlam: {
      transit: `Transit ${NAME[t.transiting]}: ${(T.anahtar as Record<string, string>)[t.transiting]}.`,
      hedef: `Natal ${NAME[t.natal]}: ${hedef}.`,
      aci: (T['aci-anlami'] as Record<string, string>)[t.type]!,
    },
    natalKarsilik,
    evTemalari,
  };
}

export function lifeAreaText(lib: AstroLibrary, ev: number, transits: readonly ActiveTransit[], seed: string): string {
  const areas = lib.synastry['ev-alani'] as Record<string, string>;
  const pick = picker('yasam', seed, String(ev));
  const names = [...new Set(transits.map((t) => `Transit ${NAME[t.transiting]}`))];
  // Kalıp "{alan} alanında …" ile başlayabilir: cümle başı büyük harf (Türkçe kurallı; denetim 06.12.2026)
  return capFirst(fill(pick(lib.transit['yasam-alani']), { gezegenler: list(names), alan: areas[String(ev)]! }));
}

/** Cümle başı büyük harf, Türkçe kurallı (i → İ); toUpperCase kullanılmaz. */
export const capFirst = (t: string) => t.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase('tr'));

/** Alan öbeği + yaşam alanı etiketi; etiket öbekte zaten geçiyorsa (5. ev "yaratıcılık ve romantizm") ikinci kez yazılmaz. */
export function areaWithLabel(area: string, ev: number): string {
  const label = LIFE_AREAS[ev]!.toLocaleLowerCase('tr');
  return area.toLocaleLowerCase('tr').includes(label) ? area : `${area} (${label})`;
}

function picker(...seed: string[]) {
  const h = createHash('sha256').update([TRANSIT_READING_VERSION, ...seed].join('|')).digest();
  let i = 0;
  return (v: readonly string[]) => v[h[i++ % h.length]! % v.length]!;
}

export type HolisticSection = { readonly tur: 'genel' | 'tema' | 'destek' | 'gerilim' | 'zamanlama' | 'oneri' | 'kapanis'; readonly baslik: string; readonly metin: string };

/**
 * Bütüncül transit yorumu: gezegen açıklamalarını sırayla birleştirmek yerine göstergeleri birlikte değerlendirir —
 * uyumlu/zorlayıcı dengesi, öne çıkan temalar (gezegen anahtarı × etkilenen natal ev), destekleyici ve gerilimli göstergeler,
 * yaklaşan tam anlar (geçiş verisi varsa), farkındalık önerisi.
 */
export function holisticTransitReading(lib: AstroLibrary, transits: readonly ActiveTransit[], at: string, fmt: (iso: string) => string): HolisticSection[] {
  const B = lib.transit.butuncul;
  const areas = lib.synastry['ev-alani'] as Record<string, string>;
  const pick = picker('butuncul', at.slice(0, 13), ...transits.map((t) => t.id));
  const out: HolisticSection[] = [];
  if (!transits.length) {
    out.push({ tur: 'genel', baslik: 'Genel astrolojik görünüm', metin: pick(B['genel-sakin']) });
    out.push({ tur: 'kapanis', baslik: 'Not', metin: pick(lib.transit.kapanis) });
    return out;
  }
  const soft = transits.filter((t) => aspectValence(t.type) === 'uyumlu');
  const hard = transits.filter((t) => aspectValence(t.type) === 'zorlayici');
  const genel = soft.length > hard.length * 1.5 ? B['genel-uyumlu'] : hard.length > soft.length * 1.5 ? B['genel-zorlayici'] : B['genel-dengeli'];
  out.push({ tur: 'genel', baslik: 'Genel astrolojik görünüm', metin: pick(genel) });
  // Ana temalar: önem sırasıyla, her transit gezegen bir kez; alan = transit gezegenin natal evi (yoksa hedefin evi)
  const seen = new Set<string>();
  const themes: string[] = [];
  for (const t of transits) {
    if (seen.has(t.transiting) || themes.length >= 3) continue;
    seen.add(t.transiting);
    const ev = t.transitEv ?? t.hedefEv;
    if (!ev) continue;
    themes.push(fill(pick(B.tema), { gezegen: NAME[t.transiting]!, anahtar: (lib.transit.anahtar as Record<string, string>)[t.transiting]!, alan: areaWithLabel(areas[String(ev)]!, ev) }));
  }
  if (themes.length) out.push({ tur: 'tema', baslik: 'Öne çıkan ana temalar', metin: themes.join(' ') });
  const label = (t: ActiveTransit) => `${NAME[t.transiting]} ${ASPECT_TR[t.type]} natal ${NAME[t.natal]}`;
  if (soft.length) out.push({ tur: 'destek', baslik: 'Destekleyici göstergeler', metin: fill(pick(B.destek), { liste: list(soft.slice(0, 4).map(label)) }) });
  if (hard.length) out.push({ tur: 'gerilim', baslik: 'Gerilim ve yeniden değerlendirme', metin: fill(pick(B.gerilim), { liste: list(hard.slice(0, 4).map(label)) }) });
  const upcoming = transits
    .flatMap((t) => (t.gecis?.kesinler ?? []).filter((k) => k.at >= at).map((k) => ({ t, at: k.at })))
    .sort((x, y) => x.at.localeCompare(y.at))
    .slice(0, 3);
  if (upcoming.length) out.push({ tur: 'zamanlama', baslik: 'Zamanlama', metin: fill(pick(B.zamanlama), { liste: list(upcoming.map((u) => `${label(u.t)} (${fmt(u.at)})`)) }) });
  out.push({ tur: 'oneri', baslik: 'Kişisel farkındalık', metin: pick(B.oneri) });
  out.push({ tur: 'kapanis', baslik: 'Not', metin: pick(lib.transit.kapanis) });
  return out;
}
