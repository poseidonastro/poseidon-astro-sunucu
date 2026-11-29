-- K26-A: mağaza aboneliklerinin durumu (Codex incelemesi bulguları).
--   superseded: Google'da yükseltme/düşürme ile yerini yeni satın almanın aldığı kayıt. Böyle bir kayıt, eski
--               belirteç için sonradan gelen bir mağaza yanıtıyla yeniden açılamaz.
--   is_test:    Apple Sandbox (App Review, TestFlight) ya da Google lisanslı test satın alması. Hak verir ama
--               raporlarda gerçek gelirden ayrılır.
alter table entitlements add column superseded boolean not null default false;
alter table entitlements add column is_test boolean not null default false;
