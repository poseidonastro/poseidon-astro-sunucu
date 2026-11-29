import { sunRiseSet, type Body } from '../ephemeris/swiss.ts';
import { localDayBounds } from './sky.ts';

/**
 * Gezegen saatleri (geleneksel Keldani sırası). Kişisel veri kullanmaz; yalnızca tarih, saat dilimi ve konum.
 * Gündüz (gün doğumu → gün batımı) ve gece (gün batımı → ertesi gün doğumu) ayrı ayrı 12 eşit parçaya bölünür;
 * bu yüzden "saat" mevsime göre 60 dakikadan kısa ya da uzundur. Günün ilk saatini o günün yöneticisi açar.
 */

export type PlanetaryRuler = Extract<Body, 'saturn' | 'jupiter' | 'mars' | 'sun' | 'venus' | 'mercury' | 'moon'>;

/** Keldani sırası: en yavaştan en hızlıya. */
export const CHALDEAN_ORDER: readonly PlanetaryRuler[] = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon'];

/** Haftanın günlerinin yöneticileri; dizin Temporal dayOfWeek − 1 (Pazartesi = 0). */
const DAY_RULERS: readonly PlanetaryRuler[] = ['moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'sun'];

export type PlanetaryHour = {
  /** 1–12 gündüz, 13–24 gece. */
  readonly index: number;
  readonly period: 'day' | 'night';
  readonly ruler: PlanetaryRuler;
  readonly start: string;
  readonly end: string;
};

export type PlanetaryHoursResult =
  | {
      readonly ok: true;
      readonly date: string;
      readonly timeZone: string;
      readonly latitude: number;
      readonly longitude: number;
      readonly dayRuler: PlanetaryRuler;
      readonly sunrise: string;
      readonly sunset: string;
      readonly nextSunrise: string;
      readonly hours: readonly PlanetaryHour[];
    }
  | { readonly ok: false; readonly code: 'NO_SUNRISE'; readonly message: string };

export function dayRulerOf(date: string): PlanetaryRuler {
  return DAY_RULERS[Temporal.PlainDate.from(date).dayOfWeek - 1]!;
}

export function planetaryHours(date: string, timeZone: string, latitude: number, longitude: number): PlanetaryHoursResult {
  const { start } = localDayBounds(date, timeZone);
  const sunrise = sunRiseSet(new Date(start), latitude, longitude, 'rise');
  const sunset = sunrise && sunRiseSet(sunrise, latitude, longitude, 'set');
  const nextSunrise = sunset && sunRiseSet(sunset, latitude, longitude, 'rise');
  // Kutup gecesi / gece yarısı güneşi: gün ikiye bölünemez. Gün doğumu ertesi takvim gününe kayarsa da hesap yapılmaz.
  if (!sunrise || !sunset || !nextSunrise || sunrise.getTime() - start > 86_400_000) {
    return { ok: false, code: 'NO_SUNRISE', message: 'Bu konumda bu tarihte Güneş doğmuyor veya batmıyor; gezegen saatleri hesaplanamaz.' };
  }

  const dayRuler = dayRulerOf(date);
  const first = CHALDEAN_ORDER.indexOf(dayRuler);
  const hours: PlanetaryHour[] = [];
  const split = (from: number, to: number, period: 'day' | 'night', offset: number) => {
    const len = (to - from) / 12;
    for (let i = 0; i < 12; i++) {
      const index = offset + i;
      hours.push({
        index: index + 1,
        period,
        ruler: CHALDEAN_ORDER[(first + index) % 7]!,
        start: new Date(Math.round(from + i * len)).toISOString(),
        end: new Date(Math.round(from + (i + 1) * len)).toISOString(),
      });
    }
  };
  split(sunrise.getTime(), sunset.getTime(), 'day', 0);
  split(sunset.getTime(), nextSunrise.getTime(), 'night', 12);

  return {
    ok: true,
    date,
    timeZone,
    latitude,
    longitude,
    dayRuler,
    sunrise: sunrise.toISOString(),
    sunset: sunset.toISOString(),
    nextSunrise: nextSunrise.toISOString(),
    hours,
  };
}
