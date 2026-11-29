-- K26-A (Codex 2. inceleme): Google yükseltme/düşürmesinde yerini yeni satın almanın aldığı eski belirteçler.
-- Yeni satın alma eskisinden önce işlenirse eski belirtecin hak kaydı henüz yoktur; bu tablo olmadan eski belirteç
-- sonradan "etkin" olarak eklenebilir ya da başka hesaba bağlanabilirdi. Kayıt kalıcıdır; kullanıcı silinince gider.
create table superseded_store_refs (
  source        text not null,
  store_ref     text not null,
  superseded_by text not null,
  user_id       bigint not null references users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (source, store_ref),
  constraint superseded_store_refs_source check (source in ('app_store', 'google_play'))
);
