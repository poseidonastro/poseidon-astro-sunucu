-- 0009 · Mağaza işlem kimliği biçimi (bağımsız inceleme bulgusu, 21.11.2026): boş ya da geçersiz karakterli
-- store_ref ile mağaza kaynaklı bir Premium kaydı oluşturulamasın.
alter table entitlements add constraint entitlements_store_ref_format
  check (store_ref is null or store_ref ~ '^[0-9A-Za-z._:-]{1,200}$');
