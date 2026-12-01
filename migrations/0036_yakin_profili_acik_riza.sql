-- 0036 · Yakın profili için profil sahibinin açık rızası (avukat görüşü 01.12.2026 m.3; KVKK m.5/1).
-- Kullanıcının yakını için girdiği doğum profili, profil sahibi kendisine gönderilen onay bağlantısında aydınlatma metnini
-- okuyup açık rıza verene kadar "onay bekliyor" durumundadır: hesaplanmaz, yorumlanmaz, hiçbir analizde kullanılmaz.
-- Profil sahibi reddederse ya da profil 14 gün içinde onaylanmazsa profil kalıcı olarak silinir.
--   consent_status: 'gerekmez' (kişisel profil) · 'bekliyor' · 'onaylandi'
--   consent_version: onay sayfasındaki rıza metninin sürümü · consent_at: rızanın verildiği an
-- Onay bağlantısının kendisi saklanmaz; yalnız SHA-256 özeti tutulur (bağlantı 7 gün geçerli, yenisi eskisini geçersiz kılar).

alter table birth_profiles add column consent_status text not null default 'gerekmez';
alter table birth_profiles add constraint birth_profiles_consent_status check (consent_status in ('gerekmez', 'bekliyor', 'onaylandi'));
alter table birth_profiles add column consent_version text;
alter table birth_profiles add column consent_at timestamptz;
-- Onay beklemeye girdiği an (oluşturma ya da yakına çevirme / doğum bilgisinin değişmesi); 14 günlük süre buradan sayılır.
alter table birth_profiles add column consent_pending_since timestamptz;
alter table birth_profiles add constraint birth_profiles_consent_self check (subject = 'other' or consent_status = 'gerekmez');

-- Var olan yakın profilleri (canlıda yok; geliştirme veritabanları için) onay beklemeye alınır.
update birth_profiles set consent_status = 'bekliyor', consent_pending_since = now() where subject = 'other';

create table profile_consent_links (
  profile_id  bigint primary key references birth_profiles (id) on delete cascade,
  token_hash  bytea not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
