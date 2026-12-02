-- 0039 · Profil kullanım takibi ve olağan dışı kullanım analizi (kullanıcı talimatı 02.12.2026,
-- docs/talimatlar/profil-kullanim-takibi.md; Aşama 1: kayıt + eşikler + CLI raporu, web paneli yok).
-- Yalnız ölçüm: profil sınırları, Premium hakları, PDF hakları değişmez; engelleme/kota/ek ücret yok.
-- Veri minimizasyonu (§9): ad, doğum bilgisi, yer, IP, cihaz, yorum içeriği YOK; yalnız hesap kimliği, olay türü,
-- yakınlık türü (self/other), değişen alan bayrakları ve zaman. Hesap silinince olaylar da silinir (cascade).
-- Kayıt yalnız USAGE_TRACKING=true iken yazılır (varsayılan kapalı; avukat değerlendirmesi olmadan üretimde açılmaz).

create table usage_events (
  id            bigint generated always as identity primary key,
  user_id       bigint not null references users (id) on delete cascade,
  event         text not null,
  subject       text,
  -- Profil güncellemesinde hangi doğum alanlarının değiştiği (değer değil, yalnız bayrak)
  date_changed  boolean not null default false,
  time_changed  boolean not null default false,
  place_changed boolean not null default false,
  -- Premium modül kullanımı: modül anahtarı (ör. element-nitelik); günde bir kez sayılır
  module        text,
  day           date not null default (now() at time zone 'Europe/Istanbul')::date,
  created_at    timestamptz not null default now(),
  constraint usage_events_event check (event in ('profil_olustur', 'profil_sil', 'profil_guncelle', 'pdf_olustur', 'pdf_indir', 'modul_kullanimi')),
  constraint usage_events_subject check (subject is null or subject in ('self', 'other')),
  constraint usage_events_module check ((event = 'modul_kullanimi') = (module is not null))
);
create index usage_events_user_time_idx on usage_events (user_id, created_at);
create index usage_events_time_idx on usage_events (created_at);
-- Aynı modülün aynı gün tekrar açılması bir kez sayılır (yeniden deneme ve sayfa yenileme sayaçları şişirmez).
create unique index usage_events_module_daily_uq on usage_events (user_id, module, day) where event = 'modul_kullanimi';

-- Bildirim eşikleri (§5): uygulama sürümü gerektirmeden CLI ile değiştirilebilir. Seviye: sari | turuncu.
-- Kırmızı eşikte tanımlanmaz: birden çok gösterge ailesi birlikte tetiklenince hesaplanır (§8).
create table usage_thresholds (
  key          text primary key,
  metric       text not null,
  window_hours integer not null check (window_hours > 0),
  threshold    integer not null check (threshold > 0),
  level        text not null check (level in ('sari', 'turuncu')),
  description  text not null,
  updated_at   timestamptz not null default now(),
  constraint usage_thresholds_metric check (metric in ('profil_olustur', 'profil_sil', 'pdf_olustur', 'kapsamli_degisiklik', 'dongu'))
);
insert into usage_thresholds (key, metric, window_hours, threshold, level, description) values
  ('olustur_24s', 'profil_olustur', 24, 10, 'sari', '24 saatte 10 veya daha fazla profil oluşturma'),
  ('olustur_7g', 'profil_olustur', 168, 20, 'turuncu', '7 günde 20 veya daha fazla profil oluşturma'),
  ('olustur_30g', 'profil_olustur', 720, 40, 'turuncu', '30 günde 40 veya daha fazla profil oluşturma'),
  ('sil_7g', 'profil_sil', 168, 10, 'turuncu', '7 günde 10 veya daha fazla profil silme'),
  ('sil_30g', 'profil_sil', 720, 20, 'turuncu', '30 günde 20 veya daha fazla profil silme'),
  ('pdf_24s', 'pdf_olustur', 24, 20, 'turuncu', '24 saatte 20 veya daha fazla PDF oluşturma'),
  ('pdf_30g', 'pdf_olustur', 720, 60, 'turuncu', '30 günde 60 veya daha fazla PDF oluşturma'),
  ('degisiklik_7g', 'kapsamli_degisiklik', 168, 10, 'turuncu', '7 günde 10 veya daha fazla kapsamlı doğum bilgisi değişikliği'),
  ('dongu_30g', 'dongu', 720, 2, 'turuncu', '30 günde 2 veya daha fazla oluşturma–silme döngüsü (her döngü: kapasite kadar silme ve ardından oluşturma)');

-- Yönetici erişim denetim kaydı (§10): rapor ve eşik değişiklikleri kimin, ne zaman, hangi parametreyle yaptığı.
create table usage_admin_audit (
  id         bigint generated always as identity primary key,
  actor      text not null,
  action     text not null,
  params     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index usage_admin_audit_time_idx on usage_admin_audit (created_at);
