-- POSEIDON ASTRO · 0003 · doğum yeri arama (GeoNames, CC BY 4.0)
-- Veri kaynağı: https://download.geonames.org/export/dump/ (cities1000 + alternatenames/TR + admin1CodesASCII)
-- Yükleme: npm run places:import (tabloları baştan doldurur; idempotent).

create table places (
  geoname_id   bigint primary key,
  -- Gösterim adı: Türkiye'deki yerler için Türkçe resmî ad, diğerleri için GeoNames adı.
  name         text not null,
  admin1_name  text,
  country_code text not null,
  latitude     numeric(8, 5) not null,
  longitude    numeric(9, 5) not null,
  time_zone    text not null,
  population   bigint not null default 0,
  feature_code text not null,
  constraint places_country_code_format check (country_code ~ '^[A-Z]{2}$'),
  constraint places_latitude_range check (latitude between -90 and 90),
  constraint places_longitude_range check (longitude between -180 and 180),
  constraint places_population_nonnegative check (population >= 0)
);

-- Arama anahtarları: Türkçe karakterden bağımsız, küçük harfe indirgenmiş adlar (ör. "karsiyaka").
create table place_search_keys (
  geoname_id bigint not null references places (geoname_id) on delete cascade,
  search_key text not null,
  constraint place_search_keys_pkey primary key (geoname_id, search_key),
  constraint place_search_keys_format check (search_key ~ '^[a-z0-9]+( [a-z0-9]+)*$')
);
-- Önek araması (like 'kars%') veritabanı dil ayarından bağımsız olarak indeksi kullanabilsin diye text_pattern_ops.
create index place_search_keys_prefix_idx on place_search_keys (search_key text_pattern_ops);
