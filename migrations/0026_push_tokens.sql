-- K70 (24.11.2026): mobil anlık bildirim (Expo Push). Cihaz jetonu kişisel veridir: kullanıcı silinince cascade ile gider,
-- oturum kapatılınca istemci kendi jetonunu siler, Expo "DeviceNotRegistered" dönerse sunucu siler.
-- Bir jeton tek kullanıcıya aittir (aynı cihazda başka hesapla girilirse jeton yeni hesaba geçer).
create table push_tokens (
  id            bigint generated always as identity primary key,
  user_id       bigint not null references users (id) on delete cascade,
  token         text not null,
  platform      text not null,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  constraint push_tokens_token_key unique (token),
  constraint push_tokens_platform check (platform in ('ios', 'android')),
  constraint push_tokens_format check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$')
);
create index push_tokens_user_idx on push_tokens (user_id);
