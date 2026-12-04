-- 0041 · Kullanıcının platformu (kullanıcı talebi 04.12.2026: yönetim panelinde iOS / Google Play kullanıcı sayıları).
-- signup_platform: hesabın açıldığı platform (yalnız yeni hesaplarda yazılır). last_platform: en son kullanılan platform.
-- Değerler uygulamanın bildirdiği platformdur; kişisel veri değildir, yalnız toplu sayımlarda kullanılır.
alter table users
  add column signup_platform text check (signup_platform in ('ios', 'android', 'web')),
  add column last_platform text check (last_platform in ('ios', 'android', 'web')),
  add column last_platform_at timestamptz;

-- Geriye dönük: "Apple ile giriş" yalnız iPhone uygulamasında var; bu hesaplar iOS'ta açılmıştır.
update users u set signup_platform = 'ios'
 where exists (select 1 from auth_identities i where i.user_id = u.id and i.provider = 'apple');

-- Geriye dönük: mağaza aboneliği (test satın almaları dahil) hangi mağazadansa hesap o platformda kullanılmıştır.
-- Kayıt platformu ilk mağaza kaydından, son platform en son mağaza kaydından alınır (Apple kimliği varsa iOS kalır).
update users u set signup_platform = case f.source when 'app_store' then 'ios' else 'android' end
  from (select distinct on (user_id) user_id, source from entitlements
         where source in ('app_store', 'google_play') order by user_id, starts_at asc) f
 where f.user_id = u.id and u.signup_platform is null;
update users u set last_platform = case l.source when 'app_store' then 'ios' else 'android' end, last_platform_at = l.starts_at
  from (select distinct on (user_id) user_id, source, starts_at from entitlements
         where source in ('app_store', 'google_play') order by user_id, starts_at desc) l
 where l.user_id = u.id and u.last_platform is null;
