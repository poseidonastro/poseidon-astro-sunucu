import type { HouseSystem } from '../ephemeris/swiss.ts';
import { chartAt, type ChartAt, type NatalChart, type NodeType } from './natal.ts';
import { lunarReturns } from './solar-return-details.ts';

/**
 * Ay dönüşü (K-456): Ay'ın doğumdaki tropikal boylamına döndüğü an ve o anın haritası. Dönem yaklaşık 27,3 gündür.
 * Doğum saati gerekir (Ay saatte yaklaşık 0,5° ilerler); konum kişinin yaşadığı yer, yoksa doğum yeridir.
 */
export const LUNAR_RETURN_VERSION = 'ay-donusu-1';
const DAY = 86_400_000;

export type LunarReturn = {
  /** Seçilen günün sonunda geçerli olan dönem: son dönüş ve bir sonraki dönüş (UTC). */
  readonly returnAt: string;
  readonly nextAt: string;
  /** Takvim günleri (gösterim saat diliminde); gezinme için. */
  readonly baslangic: string;
  readonly sonraki: string;
  readonly onceki: string;
  readonly chart: ChartAt;
};

/** Dönem, seçilen yerel günün sonunda geçerli olan dönemdir: dönüş gün içinde olacaksa o gün yeni dönem gösterilir. */
export function lunarPeriod(natalMoon: number, date: string, timeZone: string): Pick<LunarReturn, 'returnAt' | 'nextAt' | 'baslangic' | 'sonraki' | 'onceki'> {
  const end = Temporal.PlainDate.from(date).add({ days: 1 }).toZonedDateTime({ timeZone }).epochMilliseconds - 1;
  const all = lunarReturns(natalMoon, new Date(end - 29 * DAY), new Date(end + 29 * DAY));
  const returnAt = all.filter((x) => Date.parse(x) <= end).at(-1), nextAt = all.find((x) => Date.parse(x) > end);
  if (!returnAt || !nextAt) throw new Error('Ay dönüşü bulunamadı.');
  const day = (iso: string) => Temporal.Instant.from(iso).toZonedDateTimeISO(timeZone).toPlainDate();
  return { returnAt, nextAt, baslangic: day(returnAt).toString(), sonraki: day(nextAt).toString(), onceki: day(returnAt).subtract({ days: 1 }).toString() };
}

export function lunarReturn(natal: NatalChart, date: string, timeZone: string, location: { readonly latitude: number; readonly longitude: number }, options: { houseSystem?: HouseSystem; nodeType?: NodeType } = {}): LunarReturn {
  const p = lunarPeriod(natal.bodies.find((b) => b.key === 'moon')!.longitude, date, timeZone);
  return { ...p, chart: chartAt(new Date(p.returnAt), location, options) };
}
