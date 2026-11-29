-- Rektifikasyon yönetimi (talimat §35, §49; K61): yönetici için çok faktörlü doğrulama (TOTP) ve ayrı, kısa ömürlü yönetici oturumu.
-- Yönetici önce normal e-posta koduyla giriş yapar, ardından TOTP koduyla yönetici oturumu açar. Oturum anahtarının yalnız özeti saklanır.

alter table admin_users
  -- Aynı TOTP kodunun ikinci kez kullanılmasını engeller (tekrar saldırısı)
  add column totp_last_step bigint,
  -- Art arda hatalı kod sayısı ve geçici kilit (kaba kuvvet denemesine karşı)
  add column totp_failures integer not null default 0,
  add column locked_until timestamptz;

create table admin_sessions (
  id            bigint generated always as identity primary key,
  admin_user_id bigint not null references admin_users (id) on delete cascade,
  token_hash    text not null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  constraint admin_sessions_token_key unique (token_hash)
);
create index admin_sessions_admin_idx on admin_sessions (admin_user_id);

-- Yönetici e-postası yeniden denemesi için alıcı ve gövde bilgisi gerekmez: içerik başvurudan yeniden üretilir.
-- Ek bilgi talebi cevabı (§37): kullanıcının mesajı aynı tabloda 'kullanici' görünürlüğüyle; gönderen yönü ayrıca işaretlenir.
alter table rectification_messages
  add column direction text not null default 'yonetici',
  add constraint rectification_messages_direction check (direction in ('yonetici', 'kullanici'));
