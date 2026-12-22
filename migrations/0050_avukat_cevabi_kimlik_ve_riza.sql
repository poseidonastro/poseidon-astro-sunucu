-- 0050 · Avukat cevabı (22.12.2026): Poseidon Astro kullanıcı kodu, yakın profili başvuru referans kodu, Arkadaşlarım'da
-- iki ayrı açık rıza (doğrulama bilgisi ve astrolojik paylaşım) ve satın almada ayrı erken ifa onayı.
--
-- 1) users.poseidon_id (avukat m.8, ikinci yol; kullanıcı kararı 1): maskelenmiş e-posta yerine gösterilen kullanıcı kodu.
--    Biçim: "PA-" + 8 karakter (Crockford benzeri 30 harfli alfabe: 0/O, 1/I/L, U yok) ≈ 39 bit. Rastgele üretilir
--    (gen_random_uuid → pg_strong_random, kriptografik kaynak); e-posta, kimlik numarası, kayıt sırası gibi hiçbir hesap
--    bilgisinden türetilmez; tek başına hiçbir erişim, giriş ya da silme yetkisi vermez. Hesap başına sabittir (değişmez).
--    Eşsizlik kısıtı vardır; üretici çakışmada yeniden dener. Var olan bütün hesaplara bu göçte atanır.
-- 2) birth_profiles.reference_code (avukat m.6): başvuru referans kodu. "YR-" + 8 karakter, aynı alfabe. Onay bağlantısının
--    anahtarından bağımsızdır (anahtar ayrı üretilir, yalnız özeti saklanır); kişisel veri içermez; tek başına erişim ya da
--    silme yetkisi vermez. Var olan bütün profillere atanır.
-- 3) Arkadaşlarım (avukat m.7, m.9; kullanıcı kararı 2): hesap doğrulama bilgisinin (görünen ad + kullanıcı kodu) paylaşımı
--    için ayrı açık rıza. Davette: verify_consent_at (sürüm consent_version ile aynı metin). Arkadaşlıkta: her taraf için
--    *_verify_consent_at + *_verify_consent_version. Var olan arkadaşlıklarda bu alanlar boştur: taraf "Gizlilik Güncellemesi"
--    onayını verene kadar doğrulama bilgisi karşı tarafa gösterilmez (A9).
--    friend_blocks.code_shown: engel anında karşı tarafın doğrulama rızası varsa engel listesinde kullanıcı kodu gösterilir.
-- 4) consents.kind 'early_performance' (avukat m.1): erken ifa (hizmetin hemen başlaması) onayı, diğer sözleşme onaylarından
--    ayrı satır; tarih/saat (created_at) ve metin sürümü (document_version) kaydedilir. Silme ispatına da aynı türle taşınır.

create function poseidon_random_code(prefix text) returns text
language plpgsql volatile as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  b bytea;
  s text := '';
  i int;
  v int;
begin
  -- uuid v4'ün tamamen rastgele baytları (6. ve 8. bayt sürüm/varyant bitleri taşır, atlanır).
  b := uuid_send(gen_random_uuid());
  foreach i in array array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15] loop
    v := get_byte(b, i);
    -- 240 = 8 × 30: üstündeki değerler atılır (mod sapması olmasın)
    if v < 240 then
      s := s || substr(alphabet, (v % 30) + 1, 1);
      exit when length(s) = 8;
    end if;
  end loop;
  if length(s) < 8 then
    return poseidon_random_code(prefix);
  end if;
  return prefix || s;
end;
$$;

create function poseidon_new_user_code() returns text
language plpgsql volatile as $$
declare c text;
begin
  loop
    c := poseidon_random_code('PA-');
    exit when not exists (select 1 from users where poseidon_id = c);
  end loop;
  return c;
end;
$$;

create function poseidon_new_reference_code() returns text
language plpgsql volatile as $$
declare c text;
begin
  loop
    c := poseidon_random_code('YR-');
    exit when not exists (select 1 from birth_profiles where reference_code = c);
  end loop;
  return c;
end;
$$;

alter table users add column poseidon_id text;
update users set poseidon_id = poseidon_new_user_code() where poseidon_id is null;
alter table users alter column poseidon_id set default poseidon_new_user_code();
alter table users alter column poseidon_id set not null;
alter table users add constraint users_poseidon_id_key unique (poseidon_id);
alter table users add constraint users_poseidon_id_format check (poseidon_id ~ '^PA-[2-9A-HJKMNP-TV-Z]{8}$');

alter table birth_profiles add column reference_code text;
update birth_profiles set reference_code = poseidon_new_reference_code() where reference_code is null;
alter table birth_profiles alter column reference_code set default poseidon_new_reference_code();
alter table birth_profiles alter column reference_code set not null;
alter table birth_profiles add constraint birth_profiles_reference_code_key unique (reference_code);
alter table birth_profiles add constraint birth_profiles_reference_code_format check (reference_code ~ '^YR-[2-9A-HJKMNP-TV-Z]{8}$');

alter table friend_invites add column verify_consent_at timestamptz;
alter table friendships add column inviter_verify_consent_at timestamptz;
alter table friendships add column inviter_verify_consent_version text;
alter table friendships add column accepter_verify_consent_at timestamptz;
alter table friendships add column accepter_verify_consent_version text;
alter table friendships add constraint friendships_verify_versions check (
  (inviter_verify_consent_at is null) = (inviter_verify_consent_version is null)
  and (accepter_verify_consent_at is null) = (accepter_verify_consent_version is null)
  and (inviter_verify_consent_version is null or char_length(inviter_verify_consent_version) between 1 and 40)
  and (accepter_verify_consent_version is null or char_length(accepter_verify_consent_version) between 1 and 40));
alter table friend_blocks add column code_shown boolean not null default false;

alter table consents drop constraint consents_kind;
alter table consents add constraint consents_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use', 'pre_contract', 'early_performance'));

alter table consent_proofs drop constraint consent_proofs_kind;
alter table consent_proofs add constraint consent_proofs_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use', 'pre_contract', 'early_performance'));
