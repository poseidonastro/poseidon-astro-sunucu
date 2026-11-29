-- POSEIDON ASTRO · 0001 · başlangıç şeması
-- Hedef: PostgreSQL 18 (üretim: Docker postgres:18, test: PGlite 18).
-- Kurallar (.claude/skills/postgres-best-practices): bigint identity PK, dış anahtar indeksleri,
-- text + CHECK, timestamptz, küçük harfli tanımlayıcılar.
-- API'ye yalnızca public_id (UUIDv7, zamana göre sıralı) açılır; sıralı iç kimlikler dışarı verilmez.

-- updated_at sütununu her güncellemede yeniler.
create function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Kullanıcılar
-- ---------------------------------------------------------------------------
create table users (
  id           bigint generated always as identity primary key,
  public_id    uuid not null default uuidv7(),
  email        text not null,
  display_name text,
  locale       text not null default 'tr-TR',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- KVKK silme talebi: önce işaretlenir, ardından kalıcı silme işi kişisel veriyi kaldırır.
  deleted_at   timestamptz,
  constraint users_public_id_key unique (public_id),
  constraint users_email_format check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint users_email_length check (char_length(email) <= 254),
  constraint users_display_name_length check (display_name is null or char_length(display_name) between 1 and 60),
  constraint users_locale_format check (locale ~ '^[a-z]{2}-[A-Z]{2}$')
);
-- Aynı e-posta (büyük/küçük harf farkı gözetmeden) yalnızca bir etkin hesapta kullanılabilir.
create unique index users_email_active_key on users (lower(email)) where deleted_at is null;
create trigger users_set_updated_at before update on users
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Doğum profilleri (bir kullanıcı kendisi ve yakınları için birden çok profil tutabilir)
-- ---------------------------------------------------------------------------
create table birth_profiles (
  id                  bigint generated always as identity primary key,
  public_id           uuid not null default uuidv7(),
  user_id             bigint not null references users (id) on delete cascade,
  label               text not null,
  birth_date          date not null,
  -- Yerel saat (doğum yerindeki duvar saati). UTC dönüşümü hesaplama motorunda, time_zone ile yapılır.
  birth_time          time,
  birth_time_accuracy text not null default 'unknown',
  birth_place_name    text,
  latitude            numeric(8, 6),
  longitude           numeric(9, 6),
  -- IANA saat dilimi adı, ör. Europe/Istanbul
  time_zone           text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint birth_profiles_public_id_key unique (public_id),
  constraint birth_profiles_label_length check (char_length(label) between 1 and 60),
  constraint birth_profiles_birth_date_range check (birth_date >= date '1800-01-01'),
  constraint birth_profiles_time_accuracy check (birth_time_accuracy in ('exact', 'approximate', 'unknown')),
  -- Saat bilinmiyorsa birth_time boş; biliniyorsa dolu olmak zorunda.
  constraint birth_profiles_time_consistency check ((birth_time is null) = (birth_time_accuracy = 'unknown')),
  constraint birth_profiles_latitude_range check (latitude between -90 and 90),
  constraint birth_profiles_longitude_range check (longitude between -180 and 180),
  constraint birth_profiles_coordinates_pair check ((latitude is null) = (longitude is null)),
  constraint birth_profiles_place_name_length check (birth_place_name is null or char_length(birth_place_name) <= 200),
  constraint birth_profiles_time_zone_format check (time_zone is null or time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$')
);
create index birth_profiles_user_id_idx on birth_profiles (user_id);
create trigger birth_profiles_set_updated_at before update on birth_profiles
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Rektifikasyon olayları
-- DEĞİŞMEZ KURAL: olay tarihi gün + ay + yıl içerir. `date` tipi bunu yapısal olarak zorunlu kılar;
-- yalnızca ay/yıl girişi API katmanında (src/domain/full-date.ts) reddedilir ve buraya hiç ulaşmaz.
-- "Gelecek tarih olamaz" kuralı zamana bağlı olduğu için CHECK ile değil, API'de uygulanır.
-- Not: Sağlık bilgisi KVKK m.6 kapsamında özel nitelikli veridir; bu yüzden olay türlerinde
-- "sağlık" yok, yalnızca "kaza" var (avukat görüşü K9 ile kesinleşecek).
-- ---------------------------------------------------------------------------
create table rectification_events (
  id         bigint generated always as identity primary key,
  public_id  uuid not null default uuidv7(),
  profile_id bigint not null references birth_profiles (id) on delete cascade,
  event_type text not null,
  event_date date not null,
  note       text,
  created_at timestamptz not null default now(),
  constraint rectification_events_public_id_key unique (public_id),
  constraint rectification_events_type check (event_type in (
    'marriage', 'separation', 'child_birth', 'relocation', 'career', 'education', 'accident', 'loss', 'other'
  )),
  constraint rectification_events_date_range check (event_date >= date '1900-01-01'),
  constraint rectification_events_note_length check (note is null or char_length(note) <= 120)
);
create index rectification_events_profile_date_idx on rectification_events (profile_id, event_date);

-- ---------------------------------------------------------------------------
-- Onay kayıtları (KVKK aydınlatma, yapay zekâ için yurt dışı aktarım rızası, pazarlama)
-- Yalnızca ekleme yapılır: rıza geri alınınca granted=false olan YENİ bir satır eklenir.
-- Geçerli durum = (user_id, kind) için en son satır. Kullanıcı silinince kayıtlar da silinir.
-- ---------------------------------------------------------------------------
create table consents (
  id               bigint generated always as identity primary key,
  user_id          bigint not null references users (id) on delete cascade,
  kind             text not null,
  document_version text not null,
  granted          boolean not null,
  created_at       timestamptz not null default now(),
  constraint consents_kind check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing')),
  constraint consents_document_version_length check (char_length(document_version) between 1 and 32)
);
create index consents_user_kind_created_idx on consents (user_id, kind, created_at desc);

create function consents_reject_update() returns trigger
language plpgsql as $$
begin
  raise exception 'consents tablosu yalnızca ekleme kabul eder; rıza değişikliği için yeni satır ekleyin'
    using errcode = 'check_violation';
end;
$$;
create trigger consents_no_update before update on consents
  for each row execute function consents_reject_update();
