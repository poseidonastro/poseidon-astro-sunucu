-- 0038 · Rektifikasyon, yönetim paneli ve anlık bildirim tabloları silinir (K124, 01.12.2026 kullanıcı kararı ve onayı:
-- "rektifikasyon uygulamada hiçbir zaman olmayacak"; kod f6d2b5e ile kaldırıldı). Canlıda rektifikasyon kaydı yoktu
-- (0 satın alma, 0 başvuru, 0 rektifiye saat); silinen tek veriler 1 yönetici ve 1 eski bildirim jetonu kaydıdır.
-- Silmeden önce şifreli veritabanı yedeği alındı.

-- Profillerdeki rektifikasyon sütunları (bağlı kısıt, dizin ve rectification_reports yabancı anahtarı sütunla birlikte düşer)
alter table birth_profiles drop column if exists rectified_report_id;
alter table birth_profiles drop column if exists use_rectified_time;
alter table birth_profiles drop column if exists rectified_time;

-- Tablolar tek komutta düşürülür: aralarındaki yabancı anahtarlar yalnız bu tablolar arasındadır (CASCADE gerekmez).
drop table if exists
  rectification_file_deletions,
  rectification_audit_logs,
  rectification_consents,
  rectification_notifications,
  rectification_messages,
  rectification_reports,
  rectification_documents,
  rectification_calculation_runs,
  rectification_status_history,
  rectification_application_events,
  rectification_applications,
  rectification_rights,
  rectification_purchases,
  rectification_settings,
  rectification_events,
  admin_sessions,
  admin_users,
  push_tokens;
