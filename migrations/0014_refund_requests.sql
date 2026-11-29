-- H-06: kullanılmayan süre iadesi talepleri (avukat ön görüşü m.9; Abonelik Sözleşmeleri Yön. m.25: 15 gün).
-- Kullanıcı aboneliği sonlandırıp kalan süre iadesini uygulamadan ister; destek 15 gün içinde sonuçlandırır.
-- Serbest metin alanı yoktur (sağlık gibi özel nitelikli veri girilmesin diye; gerekçe listeden seçilir).
create table refund_requests (
  id             bigint generated always as identity primary key,
  public_id      uuid not null default uuidv7(),
  user_id        bigint not null references users (id) on delete cascade,
  entitlement_id bigint references entitlements (id) on delete set null,
  reason         text not null,
  -- Talep anında ödenmiş dönemin bitişi ve kalan gün (destek hesaplaması için; tutarı mağaza kaydı belirler).
  paid_until     timestamptz not null,
  unused_days    integer not null,
  status         text not null default 'alindi',
  resolution     text,
  created_at     timestamptz not null default now(),
  due_at         timestamptz not null,
  resolved_at    timestamptz,
  constraint refund_requests_public_id_key unique (public_id),
  constraint refund_requests_reason check (reason in ('kullanmiyorum', 'memnun-degilim', 'yanlislikla', 'teknik-sorun', 'diger')),
  constraint refund_requests_status check (status in ('alindi', 'kabul', 'ret')),
  constraint refund_requests_resolution check ((status = 'alindi') = (resolved_at is null)),
  constraint refund_requests_unused_days check (unused_days >= 0)
);
create index refund_requests_user_idx on refund_requests (user_id);
create index refund_requests_entitlement_idx on refund_requests (entitlement_id);
create index refund_requests_open_idx on refund_requests (due_at) where status = 'alindi';
-- Aynı hak için aynı anda yalnızca bir açık talep.
create unique index refund_requests_one_open on refund_requests (entitlement_id) where status = 'alindi';

-- Destek iadeyi kabul edince Premium hemen sona erer ve mağazadan gelen sonraki "etkin" yanıtı onu yeniden açamaz.
alter table entitlements add column support_revoked boolean not null default false;
