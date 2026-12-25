-- 0052 · Yurt dışı satın almalar: mağaza ülkesi ve para birimi (kullanıcı talebi 25.12.2026, yönetim paneli "Ülke ve para birimi").
-- Mevcut veriye dokunmaz; yalnız boş (null) sütun ekler. Değerler mağazanın doğrulanmış yanıtından yazılır:
--   store_country       ISO 3166-1 alpha-2. Apple son işlemin storefront'u (alpha-3, sunucuda alpha-2'ye çevrilir),
--                       Google subscriptionsv2 regionCode (aboneliğin verildiği andaki faturalama ülkesi).
--   store_currency      ISO 4217. Apple işlemin currency alanı, Google lineItems[].autoRenewingPlan.recurringPrice.currencyCode.
--   store_price_micros  Yalnız Apple: işlemin price alanı (milibirim) × 1000. Google'da null (recurringPrice vergi hariç ve
--                       indirimsizdir; Apple fiyatıyla aynı anlamda değil).
-- Eski kayıtlarda null kalır; mağaza yeniden okununca (doğrulama, bildirim ya da günlük uzlaştırma) dolar.
-- Yeni yanıt bir değeri bildirmezse önceki değer korunur (billing/subscriptions.ts).
-- Kişisel veri: ad, e-posta, adres yok; yönetim panelinde yalnız toplu sayı olarak gösterilir.

alter table entitlements add column store_country text;
alter table entitlements add column store_currency text;
alter table entitlements add column store_price_micros bigint;

alter table entitlements add constraint entitlements_store_country check (store_country is null or store_country ~ '^[A-Z]{2,3}$');
alter table entitlements add constraint entitlements_store_currency check (store_currency is null or store_currency ~ '^[A-Z]{3}$');
alter table entitlements add constraint entitlements_store_price_micros check (store_price_micros is null or store_price_micros >= 0);
