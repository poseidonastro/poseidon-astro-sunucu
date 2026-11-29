-- H-14: Apple ile giriş yayın şartları.
-- 1) Tek kullanımlık giriş değeri (nonce): sunucu üretir, Apple kimlik belgesine yazılır, ilk kullanımda silinir.
--    Böylece ele geçirilmiş bir belge yeniden kullanılarak oturum açılamaz. Yalnızca özeti saklanır.
create table auth_nonces (
  nonce_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index auth_nonces_expires_idx on auth_nonces (expires_at);

-- 2) Hesap silinince Apple yetkisinin iptali (App Store 5.1.1(v), Apple TN3194): girişte alınan yetki kodu
--    Apple'da yenileme belirtecine çevrilir ve ŞİFRELİ saklanır (AES-256-GCM; anahtar sunucu sırrından türetilir).
alter table auth_identities add column provider_token_enc text;

-- 3) Hesap silindiğinde iptal Apple'a hemen gönderilir; ulaşılamazsa bu kuyrukta yeniden denenir.
--    Kullanıcıya bağlı değildir (hesap silinmiştir); yalnızca şifreli belirteç tutulur, iptal olunca silinir.
create table apple_revocations (
  id              bigint generated always as identity primary key,
  token_enc       text not null,
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null,
  last_error      text,
  created_at      timestamptz not null default now()
);
create index apple_revocations_next_idx on apple_revocations (next_attempt_at);
