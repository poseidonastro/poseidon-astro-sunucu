import { L } from '../i18n/locale.ts';
import type { ChartAt, NatalChart } from './natal.ts';
import { transitTimeline, type TransitHit } from './transits.ts';
import { houseOf } from './zodiac.ts';

/**
 * Solar Return yıllık zaman çizelgesi (Aşama 8, talimat §6.8, 24.11.2026). Üç yöntem ayrı tutulur:
 *  1. SR aylık dönemlendirme (K52-A): Ay'ın doğumdaki boylamına dönüşleri dönem sınırlarıdır.
 *  2. SR haritasına transitler: Transit Analizi'nin aynı motoru (transitTimeline), hedef SR haritası.
 *  3. Natal haritaya transitler: aynı motor, hedef doğum haritası (karşılaştırma için).
 * Yalnız yavaş/orta gezegenler (Mars–Plüton) kişisel noktalara ve eksenlere; tam açı anları (orb 0) kayıt edilir.
 * Saf hesap; yorum metni yok (yorum katmanı ayrı). Tarihler sembolik dönem göstergeleridir, kesin olay zamanı değildir.
 */
export const SR_TIMELINE_VERSION = 'sr-zaman-1';
const MOVERS = new Set(['mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
const TARGETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'ascendant', 'midheaven']);

export type TimelineHit = TransitHit & { readonly hedefEv: number | null };
export type SrPeriod = {
  readonly no: number; readonly bas: string; readonly bit: string;
  readonly srTransitleri: readonly TimelineHit[]; readonly natalTransitleri: readonly TimelineHit[];
  /** Dönemde öne çıkan SR evleri (SR transit hedeflerinin evleri, sıklık sırasıyla). */
  readonly evler: readonly number[];
};

function hitsFor(target: Pick<NatalChart, 'bodies' | 'angles' | 'houses'>, from: Date, to: Date): TimelineHit[] {
  const cusps = target.houses ? target.houses.cusps.map((c) => c.longitude) : null;
  const lonOf = (k: string) => (k === 'ascendant' ? target.angles?.ascendant.longitude : k === 'midheaven' ? target.angles?.midheaven.longitude : target.bodies.find((b) => b.key === k)?.longitude);
  return transitTimeline(target as NatalChart, from, to)
    // Motor günlük örnekler (aralığın sonu gün başına yuvarlanır): SR yılının dışına düşen anlar alınmaz
    .filter((h) => MOVERS.has(h.transiting) && TARGETS.has(h.natal) && h.exactAt >= from.toISOString() && h.exactAt < to.toISOString())
    .map((h) => {
      const lon = lonOf(h.natal);
      return { ...h, hedefEv: cusps && lon !== undefined ? houseOf(lon + 1e-7, cusps) : null };
    });
}

export function solarReturnTimeline(natal: NatalChart, sr: ChartAt, returnAt: string, nextReturnAt: string, lunarReturns: readonly string[]) {
  const from = new Date(returnAt), to = new Date(nextReturnAt);
  const srHits = hitsFor(sr, from, to);
  const natalHits = hitsFor(natal, from, to);
  const bounds = [returnAt, ...lunarReturns.filter((x) => x > returnAt && x < nextReturnAt), nextReturnAt];
  const donemler: SrPeriod[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const bas = bounds[i]!, bit = bounds[i + 1]!;
    const inP = (h: TimelineHit) => h.exactAt >= bas && h.exactAt < bit;
    const s = srHits.filter(inP), n = natalHits.filter(inP);
    const count = new Map<number, number>();
    for (const h of s) if (h.hedefEv) count.set(h.hedefEv, (count.get(h.hedefEv) ?? 0) + 1);
    const evler = [...count.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0]).map(([e]) => e);
    donemler.push({ no: i + 1, bas, bit, srTransitleri: s, natalTransitleri: n, evler });
  }
  return {
    surum: SR_TIMELINE_VERSION,
    yontemler: {
      donem: L('SR aylık dönemlendirme: Ay\'ın doğum haritasındaki boylamına her dönüşü (yaklaşık 27,3 gün) bir dönem başlatır (K52-A).', 'Monthly periods of the solar return year: each return of the Moon to its longitude in the birth chart (about every 27.3 days) starts a period.'),
      srTransit: L('SR haritasına transitler: Mars, Jüpiter, Satürn, Uranüs, Neptün ve Plüton\'un SR haritasındaki kişisel noktalara ve eksenlere tam açıları (Transit Analizi motoru).', 'Transits to the solar return chart: exact aspects of Mars, Jupiter, Saturn, Uranus, Neptune, and Pluto to the personal points and angles of the solar return chart (the engine used for Transit Analysis).'),
      natalTransit: L('Natal haritaya transitler: aynı gezegenlerin doğum haritasındaki kişisel noktalara ve eksenlere tam açıları (karşılaştırma için).', 'Transits to the natal chart: exact aspects of the same planets to the personal points and angles of the birth chart (for comparison).'),
      not: L('Bunlar yorumlama teknikleridir; tarihler kesin olay zamanı değildir.', 'These are interpretive techniques; the dates are not exact times of events.'),
    },
    donemler,
    srTransitleri: srHits,
    natalTransitleri: natalHits,
  };
}
