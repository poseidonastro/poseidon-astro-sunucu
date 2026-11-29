import type { Db } from '../db/types.ts';
import { foldSearchKey, placeKind, type PlaceKind, type PlaceRecord } from './geonames.ts';

const BATCH = 2000;

/** Yer tablolarını verilen kayıtlarla baştan doldurur (tek işlem; yarıda kalırsa eski veri korunur). */
export async function replacePlaces(db: Db, records: readonly PlaceRecord[]): Promise<{ places: number; keys: number }> {
  let keys = 0;
  await db.transaction(async (tx) => {
    await tx.exec('delete from place_search_keys; delete from places;');
    for (let i = 0; i < records.length; i += BATCH) {
      const chunk = records.slice(i, i + BATCH);
      await tx.query(
        `insert into places (geoname_id, name, admin1_name, admin2_name, country_code, latitude, longitude, time_zone, population, feature_code)
         select * from unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::text[], $9::bigint[], $10::text[])`,
        [
          chunk.map((r) => r.geonameId),
          chunk.map((r) => r.name),
          chunk.map((r) => r.admin1Name),
          chunk.map((r) => r.admin2Name),
          chunk.map((r) => r.countryCode),
          chunk.map((r) => r.latitude),
          chunk.map((r) => r.longitude),
          chunk.map((r) => r.timeZone),
          chunk.map((r) => r.population),
          chunk.map((r) => r.featureCode),
        ],
      );
      const ids: number[] = [];
      const ks: string[] = [];
      const primary: boolean[] = [];
      const original: (string | null)[] = [];
      for (const r of chunk) {
        for (const k of r.searchKeys) {
          ids.push(r.geonameId);
          ks.push(k.key);
          primary.push(k.primary);
          original.push(k.original);
        }
      }
      await tx.query(
        `insert into place_search_keys (geoname_id, search_key, is_primary, original)
         select * from unnest($1::bigint[], $2::text[], $3::boolean[], $4::text[])`,
        [ids, ks, primary, original],
      );
      keys += ks.length;
    }
  });
  return { places: records.length, keys };
}

export type PlaceResult = {
  readonly id: number;
  readonly name: string;
  readonly kind: PlaceKind;
  /** Yer asıl adıyla değil de eski/alternatif adıyla bulunduysa o ad (ör. "Karşıyaka"). */
  readonly matchedAlternateName: string | null;
  readonly admin2: string | null;
  readonly admin1: string | null;
  readonly country: string;
  readonly countryCode: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly timeZone: string;
};

const countryNames = new Intl.DisplayNames(['tr'], { type: 'region' });

/**
 * Önek araması. Sıralama: asıl adı birebir eşleşen → asıl adı ile başlayan → alternatif adı birebir eşleşen
 * → Türkiye → nüfus. Sorgu en az 2 harf olmalı. Arama anahtarı yalnızca [a-z0-9 ] içerdiği için
 * LIKE joker karakterleri sorguya giremez.
 */
export async function searchPlaces(db: Db, query: string, limit: number): Promise<PlaceResult[]> {
  const q = foldSearchKey(query);
  if (q.length < 2) return [];
  const { rows } = await db.query<{
    geoname_id: string | number;
    name: string;
    feature_code: string;
    admin1_name: string | null;
    admin2_name: string | null;
    country_code: string;
    latitude: string | number;
    longitude: string | number;
    time_zone: string;
    primary_match: boolean;
    alt_original: string | null;
  }>(
    `select p.geoname_id, p.name, p.feature_code, p.admin1_name, p.admin2_name, p.country_code,
            p.latitude, p.longitude, p.time_zone,
            bool_or(k.is_primary) as primary_match,
            min(k.original) filter (where not k.is_primary) as alt_original,
            bool_or(k.is_primary and k.search_key = $1) as primary_exact,
            bool_or(not k.is_primary and k.search_key = $1) as alt_exact
       from place_search_keys k
       join places p on p.geoname_id = k.geoname_id
      where k.search_key like $1 || '%'
      group by p.geoname_id
      order by primary_exact desc, primary_match desc, alt_exact desc,
               (p.country_code = 'TR') desc, p.population desc, p.name
      limit $2`,
    [q, limit],
  );
  return rows.map((r) => ({
    id: Number(r.geoname_id),
    name: r.name,
    kind: placeKind(r.feature_code),
    matchedAlternateName: r.primary_match ? null : r.alt_original,
    admin2: r.admin2_name,
    admin1: r.admin1_name,
    country: countryNames.of(r.country_code) ?? r.country_code,
    countryCode: r.country_code,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    timeZone: r.time_zone,
  }));
}
