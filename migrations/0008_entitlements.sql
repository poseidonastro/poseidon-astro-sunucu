-- 0008 · Premium hakları (F3-05, K11).
-- Premium, kullanıcı tablosunda bir bayrak değil, süreli hak kayıtlarıdır: her kayıt bir kaynaktan (mağaza
-- satın alması ya da elle verilen hak) gelir ve bir bitiş zamanı vardır. Kullanıcı, şu an geçerli en az bir
-- kaydı varsa Premium'dur. Mağaza satın almalarının doğrulanması ve yenilemeler H-05 ile eklenecek.
--   source = 'app_store' | 'google_play' : mağaza aboneliği (store_ref = mağazanın işlem kimliği)
--   source = 'manuel'                    : geliştirme/test ya da destek tarafından verilen hak (yalnızca komut satırından)
-- Hesap silinince kayıtlar cascade ile silinir. İade talepleri için saklama gereği (H-06) ayrıca değerlendirilecek.

create table entitlements (
  id          bigint generated always as identity primary key,
  user_id     bigint not null references users (id) on delete cascade,
  source      text not null,
  product     text not null,
  store_ref   text,
  starts_at   timestamptz not null,
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  constraint entitlements_source check (source in ('app_store', 'google_play', 'manuel')),
  constraint entitlements_product check (product in ('premium-aylik', 'premium-yillik', 'premium-manuel')),
  constraint entitlements_period check (expires_at > starts_at),
  constraint entitlements_store_ref check ((source = 'manuel') = (store_ref is null))
);
create index entitlements_user_idx on entitlements (user_id, expires_at);
create unique index entitlements_store_ref_uniq on entitlements (source, store_ref) where store_ref is not null;
