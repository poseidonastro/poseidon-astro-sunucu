-- 0007 · Profilin kime ait olduğu ve yakın (üçüncü kişi) profilleri için kullanıcı beyanı.
-- Avukat görüşü (21.11.2026, m.2 ve imzalı takip yanıtı 2): kullanıcının kendi sözleşmesi yakınlarının verisini
-- işlemek için tek başına dayanak değildir; yetkili olduğuna dair beyan alınmalı, yakınların verisi gereksiz yere
-- yapay zekâ sağlayıcısına aktarılmamalıdır.
--   subject = 'self'  : kullanıcının kendisi (kullanıcı başına en fazla bir tane).
--   subject = 'other' : yakını; beyan metni sürümü ve beyan zamanı zorunlu.
-- Yapay zekâ yorumu yalnızca 'self' profillerinde kullanılabilir (H-03, uygulama katmanında).
-- Varsayılan değer bilerek yok: her kayıt yolu kimin profili olduğunu açıkça belirtmek zorunda.

alter table birth_profiles add column subject text;
alter table birth_profiles add column declaration_version text;
alter table birth_profiles add column declared_at timestamptz;

-- 21.11.2026 itibarıyla canlı veri yok; yalnızca geliştirme kayıtları var. Bunlar güvenli tarafta kalsın diye
-- 'other' sayılır (yapay zekâya gitmez) ve gerçek bir beyan olmadığı 'onceki-kayit' sürümüyle işaretlenir.
update birth_profiles set subject = 'other', declaration_version = 'onceki-kayit', declared_at = created_at;

alter table birth_profiles alter column subject set not null;
alter table birth_profiles add constraint birth_profiles_subject check (subject in ('self', 'other'));
alter table birth_profiles add constraint birth_profiles_declaration check (
  (subject = 'self' and declaration_version is null and declared_at is null)
  or (subject = 'other' and declaration_version is not null and declared_at is not null)
);
alter table birth_profiles add constraint birth_profiles_declaration_version_format
  check (declaration_version is null or declaration_version ~ '^[0-9A-Za-z._-]{1,32}$');
create unique index birth_profiles_one_self_per_user on birth_profiles (user_id) where subject = 'self';
