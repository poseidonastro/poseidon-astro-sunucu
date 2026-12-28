-- 0055 · Yakın profili için hesap sahibinin "bilgilendirme ve yetki beyanı" artık zorunlu değil (kullanıcı kararı 28.12.2026:
-- "onay istenmeyecek hiç bir şekilde"). Yeni istemci beyan göndermez; eski istemci (0.1.17) gönderirse sürüm ve zaman saklanır.
-- Yalnız kısıt gevşer: var olan hiçbir kayıt değişmez, veri silinmez. Kendim profilinde beyan yine olamaz; sürüm ile zaman
-- birlikte vardır ya da birlikte yoktur.
alter table birth_profiles drop constraint birth_profiles_declaration;
alter table birth_profiles add constraint birth_profiles_declaration check (
  (subject = 'self' and declaration_version is null and declared_at is null)
  or (subject = 'other' and (declaration_version is null) = (declared_at is null))
);
