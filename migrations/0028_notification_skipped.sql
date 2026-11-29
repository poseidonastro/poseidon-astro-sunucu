-- K70 denetim notu: kullanıcının kayıtlı cihazı yokken (izin verilmemiş, web) push satırı gerçek hatalarla karışmasın.
-- 'skipped' = gönderilmedi, hata değil (uygulama içi bildirim zaten var).
alter table rectification_notifications drop constraint rectification_notifications_status;
alter table rectification_notifications add constraint rectification_notifications_status check (delivery_status in ('pending', 'sent', 'failed', 'skipped'));
