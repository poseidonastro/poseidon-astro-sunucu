-- POSEIDON ASTRO · 0002 · kimlik doğrulama (K13: Google + Apple + e-posta ile giriş)

-- Apple ile girişte kullanıcı e-postasını paylaşmayabilir; e-posta artık zorunlu değil.
alter table users alter column email drop not null;

-- ---------------------------------------------------------------------------
-- Giriş kimlikleri: bir kullanıcı birden çok yöntemle (Google, Apple, e-posta) giriş yapabilir.
-- provider_subject: Google/Apple için token'daki "sub", e-posta için küçük harfli e-posta adresi.
-- ---------------------------------------------------------------------------
create table auth_identities (
  id               bigint generated always as identity primary key,
  user_id          bigint not null references users (id) on delete cascade,
  provider         text not null,
  provider_subject text not null,
  email            text,
  created_at       timestamptz not null default now(),
  constraint auth_identities_provider_subject_key unique (provider, provider_subject),
  constraint auth_identities_provider check (provider in ('google', 'apple', 'email')),
  constraint auth_identities_subject_length check (char_length(provider_subject) between 1 and 255)
);
create index auth_identities_user_id_idx on auth_identities (user_id);

-- ---------------------------------------------------------------------------
-- Oturumlar: istemciye rastgele bir anahtar verilir; veritabanında yalnızca SHA-256 özeti tutulur.
-- ---------------------------------------------------------------------------
create table sessions (
  id         bigint generated always as identity primary key,
  user_id    bigint not null references users (id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint sessions_token_hash_key unique (token_hash),
  constraint sessions_token_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint sessions_expiry check (expires_at > created_at)
);
create index sessions_user_id_idx on sessions (user_id);

-- ---------------------------------------------------------------------------
-- E-posta giriş kodları: 6 haneli kod, gizli anahtarla HMAC-SHA256 özeti olarak saklanır.
-- Kısa ömürlüdür (10 dk); süresi geçen kayıtlar düzenli temizlik işiyle silinir (veri minimizasyonu).
-- ---------------------------------------------------------------------------
create table email_login_codes (
  id          bigint generated always as identity primary key,
  email       text not null,
  code_hash   text not null,
  attempts    smallint not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  constraint email_login_codes_email_lowercase check (email = lower(email)),
  constraint email_login_codes_code_hash_format check (code_hash ~ '^[0-9a-f]{64}$'),
  constraint email_login_codes_attempts_range check (attempts between 0 and 10),
  constraint email_login_codes_expiry check (expires_at > created_at)
);
create index email_login_codes_email_created_idx on email_login_codes (email, created_at desc);
