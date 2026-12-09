-- 0046 · Arkadaşlarım: kullanıcılar arasında karşılıklı, açık rızaya dayalı harita paylaşımı.
-- Rehber erişimi, kullanıcı arama, herkese açık profil, mesajlaşma ya da kullanıcılar arası serbest metin yoktur.
-- Akış: A davet kodu üretir (açık rıza verir) → kodu kendisi iletir (paylaşım menüsü) → B kodu girer, neyin paylaşılacağını
-- görür ve açık rıza verir → arkadaşlık iki taraflı olur. Her taraf yalnız kendi "Kendim" profilini paylaşır.
-- Taraflardan biri arkadaşlığı kaldırınca satır silinir; erişim iki taraf için hemen biter. Hesap silinince (users cascade)
-- ya da "Kendim" profili silinince / yakına çevrilince (tetikleyici) arkadaşlıklar ve davetler silinir.
-- Davet kodunun kendisi saklanmaz; yalnız SHA-256 özeti tutulur. Kod tek kullanımlıktır ve 48 saat geçerlidir.

create table friend_invites (
  id                bigint generated always as identity primary key,
  public_id         uuid not null default uuidv7(),
  inviter_user_id   bigint not null references users (id) on delete cascade,
  code_hash         bytea not null,
  -- Davet edenin açık rızası: hangi metin sürümüne, ne zaman (davet oluşturma anı = created_at)
  consent_version   text not null,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  used_at           timestamptz,
  constraint friend_invites_public_id_key unique (public_id),
  constraint friend_invites_code_hash_key unique (code_hash),
  constraint friend_invites_expiry check (expires_at > created_at),
  constraint friend_invites_consent_version check (char_length(consent_version) between 1 and 40)
);
create index friend_invites_inviter_idx on friend_invites (inviter_user_id, created_at desc);

-- Arkadaşlık: çift tek satırdır (user_low < user_high). Takma ad her tarafın kendi gördüğü addır; karşı tarafa gösterilmez.
create table friendships (
  id                      bigint generated always as identity primary key,
  public_id               uuid not null default uuidv7(),
  user_low                bigint not null references users (id) on delete cascade,
  user_high               bigint not null references users (id) on delete cascade,
  inviter_user_id         bigint not null references users (id) on delete cascade,
  consent_version         text not null,
  -- İki tarafın açık rıza anları: davet edenin rızası davet oluşturulduğunda, kabul edenin rızası kabulde verilir.
  inviter_consent_at      timestamptz not null,
  accepter_consent_at     timestamptz not null,
  nickname_low            text,
  nickname_high           text,
  created_at              timestamptz not null default now(),
  constraint friendships_public_id_key unique (public_id),
  constraint friendships_pair_key unique (user_low, user_high),
  constraint friendships_order check (user_low < user_high),
  constraint friendships_inviter check (inviter_user_id = user_low or inviter_user_id = user_high),
  constraint friendships_consent_version check (char_length(consent_version) between 1 and 40),
  constraint friendships_nickname check ((nickname_low is null or char_length(nickname_low) between 1 and 40)
                                     and (nickname_high is null or char_length(nickname_high) between 1 and 40))
);
create index friendships_high_idx on friendships (user_high);
create index friendships_inviter_idx on friendships (inviter_user_id);

-- "Kendim" profili silinince ya da yakın profiline çevrilince paylaşılacak veri kalmaz: arkadaşlıklar ve açık davetler silinir.
-- "Kendim" doğum tarihi 18 yaş altına düşecek biçimde düzenlenirse de silinir (denetim A2; K112 ile aynı kural, Türkiye günü).
-- Uygulama ayrıca her arkadaş erişiminde iki tarafın yaşını denetler (friends.ts → friendLink).
create function friendships_end_on_self_profile_change() returns trigger
language plpgsql as $$
begin
  if old.subject = 'self' and (
       tg_op = 'DELETE'
       or new.subject <> 'self'
       or new.birth_date > ((now() at time zone 'Europe/Istanbul')::date - interval '18 years')
     ) then
    delete from friendships where user_low = old.user_id or user_high = old.user_id;
    delete from friend_invites where inviter_user_id = old.user_id;
  end if;
  return null;
end;
$$;
create trigger birth_profiles_end_friendships
  after delete or update of subject, birth_date on birth_profiles
  for each row execute function friendships_end_on_self_profile_change();
