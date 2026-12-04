-- Destek merkezi talep sistemi (Destek Merkezi talimatı 04.12.2026 §8). Mevcut tablolara dokunmaz; yalnız yeni tablolar.
-- Talep numarası: PA-<yıl>-<6 hane> (ör. PA-2026-000001). Sıra numarası yıllar boyunca artar; numara benzersizdir.
-- Giriş yapmamış kişi talebini yalnız kendisine verilen takip anahtarıyla görür; anahtarın kendisi değil SHA-256 özeti saklanır
-- (talep numarasını bilmek tek başına içeriği göstermez).
-- Hesap silinince o hesaba bağlı talepler de silinir (on delete cascade). Saklama süresi dolan talepler bakım işinde silinir.
-- Dosya eki yoktur (güvenli, herkese kapalı dosya deposu kurulana kadar etkin değil).
create sequence support_ticket_no_seq;

create table support_tickets (
  id          bigint generated always as identity primary key,
  ticket_no   text not null,
  user_id     bigint references users (id) on delete cascade,
  email       text not null,
  category    text not null,
  platform    text not null,
  app_version text,
  subject     text not null,
  status      text not null default 'alindi',
  access_hash bytea not null,
  -- Kısa süreli tekrar gönderim denetimi için içerik özeti (e-posta + konu + mesaj); metnin kendisi değil.
  content_hash bytea not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  closed_at   timestamptz,
  constraint support_tickets_no_key unique (ticket_no),
  constraint support_tickets_no_format check (ticket_no ~ '^PA-[0-9]{4}-[0-9]{6,}$'),
  constraint support_tickets_email check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint support_tickets_category check (category in ('hesap', 'premium', 'odeme-iade', 'hesaplama', 'rektifikasyon', 'teknik', 'gizlilik', 'oneri', 'diger')),
  constraint support_tickets_platform check (platform in ('web', 'ios', 'android')),
  constraint support_tickets_app_version check (app_version is null or app_version ~ '^[0-9A-Za-z.() -]{1,20}$'),
  constraint support_tickets_subject check (char_length(subject) between 3 and 120),
  constraint support_tickets_status check (status in ('alindi', 'inceleniyor', 'yanitlandi', 'tamamlandi')),
  constraint support_tickets_closed check ((status = 'tamamlandi') = (closed_at is not null))
);
create index support_tickets_user_idx on support_tickets (user_id, created_at desc) where user_id is not null;
create index support_tickets_status_idx on support_tickets (status, updated_at desc);
create index support_tickets_email_idx on support_tickets (email, created_at desc);

create table support_messages (
  id         bigint generated always as identity primary key,
  ticket_id  bigint not null references support_tickets (id) on delete cascade,
  author     text not null,
  body       text not null,
  created_at timestamptz not null default now(),
  constraint support_messages_author check (author in ('kullanici', 'destek')),
  constraint support_messages_body check (char_length(body) between 1 and 5000)
);
create index support_messages_ticket_idx on support_messages (ticket_id, created_at);
