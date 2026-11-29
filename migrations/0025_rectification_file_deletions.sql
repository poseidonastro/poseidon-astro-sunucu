-- KVKK silme hakkı (denetçi R2): hesap silinince veritabanı satırları cascade ile gider, ama özel depodaki dosyalar
-- (teknik belge, JSON, dışa aktarım, sonuç PDF'leri) diskte kalıyordu. Silme işlemiyle aynı işlemde başvuru klasör kimlikleri
-- bu kuyruğa yazılır; klasörler hemen, başarısız olursa purge-cli ile silinir. Kuyrukta kişisel veri yok (yalnız UUID).
create table rectification_file_deletions (
  application_public_id uuid primary key,
  queued_at             timestamptz not null default now(),
  attempts              integer not null default 0,
  last_error            text
);
