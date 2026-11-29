-- K44 ek (Codex incelemesi): yaşadığı şehir adı boş olamaz (API zaten en az 1 karakter ister; veritabanı da korur).
alter table birth_profiles
  add constraint birth_profiles_residence_name_nonempty check (residence_place_name is null or length(btrim(residence_place_name)) > 0);
