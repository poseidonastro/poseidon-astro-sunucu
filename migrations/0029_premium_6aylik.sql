-- K11 fiyat genişletmesi (27.11.2026): 6 aylık abonelik ürünü (mağaza kimliği premium_6aylik).
alter table entitlements drop constraint entitlements_product;
alter table entitlements add constraint entitlements_product check (product in ('premium-aylik', 'premium-6aylik', 'premium-yillik', 'premium-manuel'));
