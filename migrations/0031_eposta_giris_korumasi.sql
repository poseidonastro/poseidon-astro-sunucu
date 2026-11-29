-- POSEIDON ASTRO · 0031 · e-posta giriş kodu kaba kuvvet koruması (denetim 29.11.2026, Öncelik 1, bulgu 1)
--
-- Kodlardan bağımsız, adres başına sayaç ve kilit. Adres açık metin tutulmaz: email_key = HMAC-SHA256(gizli anahtar, adres)
-- (veri minimizasyonu; hesap silinse de geride okunabilir e-posta kalmaz). Olay kayıtları en fazla 24 saat gereklidir;
-- her istekte o adresin 24 saatten eski kayıtları silinir.
-- Kilit yalnız e-posta koduyla girişi etkiler; Google/Apple girişi bu tablolara bakmaz (başkasının adresini kilitleme riski sınırlı).

create table email_login_events (
  id         bigint generated always as identity primary key,
  email_key  text not null,
  kind       text not null,
  created_at timestamptz not null,
  constraint email_login_events_key_format check (email_key ~ '^[0-9a-f]{64}$'),
  constraint email_login_events_kind check (kind in ('request', 'failure'))
);
create index email_login_events_key_kind_created_idx on email_login_events (email_key, kind, created_at desc);

create table email_login_locks (
  email_key    text primary key,
  locked_until timestamptz not null,
  constraint email_login_locks_key_format check (email_key ~ '^[0-9a-f]{64}$')
);
