-- POSEIDON ASTRO · 0020 · Profesyonel Rektifikasyon hizmeti (talimat docs/talimatlar/rektifikasyon.md §12, §29, §36–§41, §47;
-- kararlar K56–K65, 24.11.2026). Mevcut ücretsiz/Premium rektifikasyon (rectification_events) olduğu gibi kalır; bu şema
-- ücretli, yönetici değerlendirmeli başvuruyu ayrı tablolarda tutar. API'ye yalnızca public_id açılır.

-- ---------------------------------------------------------------------------
-- Yönetici rolleri (§35, §49: rol tabanlı erişim, yönetici için TOTP çok faktörlü doğrulama, K62)
-- ---------------------------------------------------------------------------
create table admin_users (
  id           bigint generated always as identity primary key,
  user_id      bigint not null references users (id) on delete cascade,
  role         text not null default 'rektifikasyon',
  -- TOTP gizli anahtarı uygulama anahtarıyla şifreli saklanır (token-box); düz metin değil.
  totp_secret_box text,
  totp_enabled_at timestamptz,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  constraint admin_users_role check (role in ('rektifikasyon', 'yonetici')),
  constraint admin_users_user_key unique (user_id)
);

-- ---------------------------------------------------------------------------
-- Merkezi fiyat ve hizmet yapılandırması (§11, §50): tek satır, sürümlü değişiklik kaydı audit_logs'ta
-- ---------------------------------------------------------------------------
create table rectification_settings (
  id                     smallint primary key default 1,
  standard_price_kurus   integer not null default 150000,
  premium_price_kurus    integer not null default 75000,
  currency               text not null default 'TRY',
  accepting_applications boolean not null default false,
  weekly_capacity        integer not null default 0,
  delivery_days          integer not null default 14,
  -- K58, K59: hukuki koşullar tamamlanınca yönetici açar
  external_export_enabled  boolean not null default false,
  sensitive_categories_enabled boolean not null default false,
  admin_email_attachments_enabled boolean not null default false,
  updated_at             timestamptz not null default now(),
  constraint rectification_settings_single check (id = 1),
  constraint rectification_settings_prices check (standard_price_kurus > 0 and premium_price_kurus > 0 and premium_price_kurus <= standard_price_kurus),
  constraint rectification_settings_currency check (currency = 'TRY'),
  constraint rectification_settings_capacity check (weekly_capacity >= 0 and delivery_days between 1 and 90)
);
insert into rectification_settings (id) values (1);
create trigger rectification_settings_set_updated_at before update on rectification_settings
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Satın almalar (§11, §11.1): mağazada doğrulanmış tek seferlik ürün; aynı işlem iki kez kaydedilemez
-- ---------------------------------------------------------------------------
create table rectification_purchases (
  id                 bigint generated always as identity primary key,
  public_id          uuid not null default uuidv7(),
  user_id            bigint not null references users (id) on delete cascade,
  product_id         text not null,
  store              text not null,
  transaction_id     text not null,
  amount_kurus       integer not null,
  currency           text not null default 'TRY',
  premium_at_purchase boolean not null,
  verification_status text not null,
  refund_status      text not null default 'none',
  test               boolean not null default false,
  purchased_at       timestamptz not null,
  verified_at        timestamptz,
  created_at         timestamptz not null default now(),
  constraint rectification_purchases_public_id_key unique (public_id),
  constraint rectification_purchases_tx_key unique (store, transaction_id),
  constraint rectification_purchases_product check (product_id in ('rectification_standard', 'rectification_premium')),
  constraint rectification_purchases_store check (store in ('app_store', 'google_play', 'test')),
  constraint rectification_purchases_verification check (verification_status in ('pending', 'verified', 'failed')),
  constraint rectification_purchases_refund check (refund_status in ('none', 'requested', 'refunded', 'rejected'))
);
create index rectification_purchases_user_idx on rectification_purchases (user_id);

-- ---------------------------------------------------------------------------
-- Başvuru hakları (§12): AVAILABLE → RESERVED → USED; REFUNDED / REVOKED
-- ---------------------------------------------------------------------------
create table rectification_rights (
  id           bigint generated always as identity primary key,
  public_id    uuid not null default uuidv7(),
  user_id      bigint not null references users (id) on delete cascade,
  purchase_id  bigint not null references rectification_purchases (id) on delete cascade,
  status       text not null default 'available',
  created_at   timestamptz not null default now(),
  reserved_at  timestamptz,
  used_at      timestamptz,
  closed_at    timestamptz,
  constraint rectification_rights_public_id_key unique (public_id),
  -- Bir satın alma tek bir hak oluşturur (aynı ödeme iki hak oluşturamaz, §11.1)
  constraint rectification_rights_purchase_key unique (purchase_id),
  constraint rectification_rights_status check (status in ('available', 'reserved', 'used', 'refunded', 'revoked'))
);
create index rectification_rights_user_idx on rectification_rights (user_id);

-- ---------------------------------------------------------------------------
-- Başvurular (§13–§15, §28–§29, §36)
-- ---------------------------------------------------------------------------
create sequence rectification_reference_seq;
create table rectification_applications (
  id                   bigint generated always as identity primary key,
  public_id            uuid not null default uuidv7(),
  -- Kullanıcıya gösterilen takip numarası (PA-REK-YYYY-NNNNNN); erişim yetkisi vermez (§29)
  reference_number     text not null,
  user_id              bigint not null references users (id) on delete cascade,
  profile_id           bigint references birth_profiles (id) on delete set null,
  right_id             bigint not null references rectification_rights (id),
  -- Gönderim anındaki doğum verisi (profil sonradan değişse de başvuru değişmez)
  birth_snapshot       jsonb,
  birth_time_knowledge text,
  -- Bilgi düzeyine göre ayrıntılar: kayıtlı saat, kaynak, tolerans, aralık (yerel saat)
  time_details         jsonb,
  search_from          text,
  search_to            text,
  revision             integer not null default 1,
  status               text not null default 'draft',
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  submitted_at         timestamptz,
  constraint rectification_applications_public_id_key unique (public_id),
  constraint rectification_applications_reference_key unique (reference_number),
  -- Bir hak tek bir başvuruya bağlanır
  constraint rectification_applications_right_key unique (right_id),
  constraint rectification_applications_knowledge check (birth_time_knowledge is null or birth_time_knowledge in ('kayitli', 'yaklasik', 'aralik', 'bilinmiyor')),
  constraint rectification_applications_search check (
    (search_from is null or search_from ~ '^([01]\d|2[0-3]):[0-5]\d$') and (search_to is null or search_to ~ '^([01]\d|2[0-3]):[0-5]\d$')),
  constraint rectification_applications_status check (status in (
    'draft', 'submitted', 'calculating', 'calculation_failed', 'pre_review', 'additional_info_required',
    'expert_review', 'report_preparing', 'report_draft', 'published', 'cancelled'))
);
create index rectification_applications_user_idx on rectification_applications (user_id);
create index rectification_applications_profile_idx on rectification_applications (profile_id);
create index rectification_applications_status_idx on rectification_applications (status);
create trigger rectification_applications_set_updated_at before update on rectification_applications
  for each row execute function set_updated_at();

-- Yaşam olayları (§16–§17): tam tarih (gün/ay/yıl), güvenilirlik, belirsizlik, önem; kısa açıklama en çok 200 karakter (K60)
create table rectification_application_events (
  id               bigint generated always as identity primary key,
  public_id        uuid not null default uuidv7(),
  application_id   bigint not null references rectification_applications (id) on delete cascade,
  category         text not null,
  event_type       text not null,
  event_date       date not null,
  date_reliability text not null,
  uncertainty_days integer not null default 0,
  importance       smallint not null,
  event_time       text,
  event_place      text,
  description      text,
  -- Aynı temel olaydan gelen kayıtlar aynı grupta (aşırı puanlama önlenir, §17.4)
  event_group      text,
  created_at       timestamptz not null default now(),
  constraint rectification_application_events_public_id_key unique (public_id),
  constraint rae_category check (category in ('iliski', 'aile', 'saglik', 'kariyer', 'egitim', 'yerlesim', 'maddi', 'hukuki')),
  constraint rae_reliability check (date_reliability in ('belge', 'kesin', 'yaklasik')),
  constraint rae_uncertainty check (uncertainty_days in (0, 1, 3, 7, 15) and ((date_reliability = 'yaklasik') or uncertainty_days = 0)),
  constraint rae_importance check (importance between 1 and 10),
  constraint rae_time check (event_time is null or event_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  constraint rae_date_range check (event_date >= date '1900-01-01'),
  constraint rae_description_length check (description is null or char_length(description) <= 200),
  constraint rae_place_length check (event_place is null or char_length(event_place) <= 120)
);
create index rectification_application_events_app_idx on rectification_application_events (application_id);

-- Durum geçmişi (§36): her değişiklik tarih ve kişiyle
create table rectification_status_history (
  id             bigint generated always as identity primary key,
  application_id bigint not null references rectification_applications (id) on delete cascade,
  old_status     text,
  new_status     text not null,
  changed_by     bigint references users (id) on delete set null,
  changed_at     timestamptz not null default now()
);
create index rectification_status_history_app_idx on rectification_status_history (application_id);

-- Hesap çalıştırmaları (§19–§27, §31): motor çıktısı jsonb (adaylar, eşleşmeler, teknik puanları, doğrulama)
create table rectification_calculation_runs (
  id                   bigint generated always as identity primary key,
  public_id            uuid not null default uuidv7(),
  application_id       bigint not null references rectification_applications (id) on delete cascade,
  application_revision integer not null,
  ephemeris_version    text not null,
  algorithm_version    text not null,
  settings             jsonb not null,
  status               text not null default 'running',
  result               jsonb,
  error                text,
  started_at           timestamptz not null default now(),
  completed_at         timestamptz,
  constraint rectification_calculation_runs_public_id_key unique (public_id),
  constraint rectification_calculation_runs_status check (status in ('running', 'completed', 'failed'))
);
create index rectification_calculation_runs_app_idx on rectification_calculation_runs (application_id);

-- Belgeler (§30, §31, §38, §41, §48): teknik PDF, JSON, dışa aktarım paketi, nihai rapor; özel disk alanında (K63)
create table rectification_documents (
  id                 bigint generated always as identity primary key,
  public_id          uuid not null default uuidv7(),
  application_id     bigint not null references rectification_applications (id) on delete cascade,
  calculation_run_id bigint references rectification_calculation_runs (id) on delete set null,
  document_type      text not null,
  storage_key        text not null,
  file_name          text not null,
  file_size          integer not null,
  sha256             text not null,
  version            text,
  uploaded_by        bigint references users (id) on delete set null,
  created_at         timestamptz not null default now(),
  constraint rectification_documents_public_id_key unique (public_id),
  constraint rectification_documents_type check (document_type in ('teknik_pdf', 'veri_json', 'disa_aktarim', 'sonuc_pdf')),
  constraint rectification_documents_size check (file_size > 0)
);
create index rectification_documents_app_idx on rectification_documents (application_id);

-- Raporlar ve sürümleri (§39–§41): yayınlanmış sürümün üzerine yazılmaz
create table rectification_reports (
  id                  bigint generated always as identity primary key,
  public_id           uuid not null default uuidv7(),
  application_id      bigint not null references rectification_applications (id) on delete cascade,
  document_id         bigint not null references rectification_documents (id),
  version             text not null,
  result_type         text not null,
  recommended_time    text,
  range_from          text,
  range_to            text,
  alternative_times   text[] not null default '{}',
  compatibility_score numeric(5, 1),
  matched_events      integer,
  total_events        integer,
  stability           text,
  summary             text,
  change_note         text,
  allow_download      boolean not null default true,
  status              text not null default 'draft',
  created_by          bigint references users (id) on delete set null,
  created_at          timestamptz not null default now(),
  published_at        timestamptz,
  published_by        bigint references users (id) on delete set null,
  unpublished_at      timestamptz,
  read_at             timestamptz,
  constraint rectification_reports_public_id_key unique (public_id),
  constraint rectification_reports_version_key unique (application_id, version),
  constraint rectification_reports_result check (result_type in ('aday_saat', 'aday_aralik', 'coklu_aday', 'ek_veri', 'ayrim_yok')),
  constraint rectification_reports_status check (status in ('draft', 'published', 'unpublished')),
  constraint rectification_reports_time check (
    (recommended_time is null or recommended_time ~ '^([01]\d|2[0-3]):[0-5]\d$')
    and (range_from is null or range_from ~ '^([01]\d|2[0-3]):[0-5]\d$')
    and (range_to is null or range_to ~ '^([01]\d|2[0-3]):[0-5]\d$')),
  -- Saat yalnız saat ya da aralık önerilen sonuçlarda; diğerlerinde zorunlu değil (§39)
  constraint rectification_reports_time_needed check (result_type <> 'aday_saat' or recommended_time is not null),
  constraint rectification_reports_score check (compatibility_score is null or compatibility_score between 0 and 100),
  constraint rectification_reports_summary_length check (summary is null or char_length(summary) <= 1200)
);
create index rectification_reports_app_idx on rectification_reports (application_id);

-- Mesajlar (§37): ek bilgi talebi ve cevabı; yönetici notları yalnız yöneticiye görünür
create table rectification_messages (
  id             bigint generated always as identity primary key,
  public_id      uuid not null default uuidv7(),
  application_id bigint not null references rectification_applications (id) on delete cascade,
  sender_id      bigint references users (id) on delete set null,
  body           text not null,
  visibility     text not null,
  created_at     timestamptz not null default now(),
  read_at        timestamptz,
  constraint rectification_messages_public_id_key unique (public_id),
  constraint rectification_messages_visibility check (visibility in ('kullanici', 'yonetici_notu')),
  constraint rectification_messages_length check (char_length(body) between 1 and 1000)
);
create index rectification_messages_app_idx on rectification_messages (application_id);

-- Bildirimler (§33, §42): uygulama içi, push, e-posta; aynı olay için tek kayıt (mükerrer yok)
create table rectification_notifications (
  id                bigint generated always as identity primary key,
  public_id         uuid not null default uuidv7(),
  application_id    bigint not null references rectification_applications (id) on delete cascade,
  user_id           bigint references users (id) on delete cascade,
  notification_type text not null,
  channel           text not null,
  dedupe_key        text not null,
  delivery_status   text not null default 'pending',
  attempts          integer not null default 0,
  last_error        text,
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  read_at           timestamptz,
  constraint rectification_notifications_public_id_key unique (public_id),
  constraint rectification_notifications_dedupe_key unique (dedupe_key),
  constraint rectification_notifications_channel check (channel in ('uygulama', 'push', 'eposta', 'yonetici_eposta')),
  constraint rectification_notifications_status check (delivery_status in ('pending', 'sent', 'failed'))
);
create index rectification_notifications_user_idx on rectification_notifications (user_id);

-- Onay kayıtları (§28, §49): hangi metnin hangi sürümü
create table rectification_consents (
  id             bigint generated always as identity primary key,
  application_id bigint not null references rectification_applications (id) on delete cascade,
  consent_type   text not null,
  policy_version text not null,
  recorded_at    timestamptz not null default now(),
  constraint rectification_consents_type check (consent_type in ('hizmet_kosullari', 'aydinlatma', 'garanti_yok', 'yurt_disi_aktarim', 'ozel_nitelikli'))
);
create index rectification_consents_app_idx on rectification_consents (application_id);

-- Denetim kaydı (§49): yönetici ve sistem işlemleri
create table rectification_audit_logs (
  id             bigint generated always as identity primary key,
  actor_id       bigint references users (id) on delete set null,
  application_id bigint references rectification_applications (id) on delete set null,
  action         text not null,
  result         text not null,
  detail         jsonb,
  created_at     timestamptz not null default now(),
  constraint rectification_audit_logs_result check (result in ('ok', 'reddedildi', 'hata'))
);
create index rectification_audit_logs_app_idx on rectification_audit_logs (application_id);

-- Profilde aktif hesaplama saati (§45): orijinal saat birth_time'da kalır; aday saat ayrı tutulur
alter table birth_profiles
  add column rectified_time text,
  add column rectified_report_id bigint references rectification_reports (id) on delete set null,
  add column use_rectified_time boolean not null default false,
  add constraint birth_profiles_rectified_time check (rectified_time is null or rectified_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  add constraint birth_profiles_rectified_use check (not use_rectified_time or rectified_time is not null);

-- Dış anahtar indeksleri (şema kuralı: her dış anahtarın indeksi)
create index rectification_status_history_changed_by_idx on rectification_status_history (changed_by);
create index rectification_documents_run_idx on rectification_documents (calculation_run_id);
create index rectification_documents_uploaded_by_idx on rectification_documents (uploaded_by);
create index rectification_reports_created_by_idx on rectification_reports (created_by);
create index rectification_reports_published_by_idx on rectification_reports (published_by);
create index rectification_reports_document_idx on rectification_reports (document_id);
create index rectification_messages_sender_idx on rectification_messages (sender_id);
create index rectification_notifications_app_idx on rectification_notifications (application_id);
create index rectification_audit_logs_actor_idx on rectification_audit_logs (actor_id);
create index birth_profiles_rectified_report_idx on birth_profiles (rectified_report_id);

-- Motor yapılandırması (ağırlıklar, orb'lar, tarama adımları): panelde düzenlenir, sürümüyle saklanır; boşsa motor varsayılanı (§21, §22)
alter table rectification_settings
  add column engine_config jsonb,
  add column engine_config_version text;
