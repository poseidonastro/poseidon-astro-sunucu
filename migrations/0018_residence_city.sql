-- K44 (23.11.2026, kullanıcı kararı): transit evleri ve transit ASC/MC kişinin yaşadığı şehre göre hesaplanır, doğum yerine
-- göre değil. Yaşadığı şehir profil başına saklanır (isteğe bağlı); girilmemişse transit evleri hesaplanmaz.
alter table birth_profiles
  add column residence_place_name text,
  add column residence_latitude   numeric(8, 6),
  add column residence_longitude  numeric(9, 6),
  add column residence_time_zone  text,
  add constraint birth_profiles_residence_latitude_range check (residence_latitude between -90 and 90),
  add constraint birth_profiles_residence_longitude_range check (residence_longitude between -180 and 180),
  add constraint birth_profiles_residence_complete check (
    (residence_latitude is null and residence_longitude is null and residence_place_name is null and residence_time_zone is null)
    or (residence_latitude is not null and residence_longitude is not null and residence_place_name is not null and residence_time_zone is not null));
