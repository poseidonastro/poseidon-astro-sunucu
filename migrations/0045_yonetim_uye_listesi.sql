-- 0045 · Yönetim paneli üye listesi (kullanıcı isteği 06.12.2026, docs/talimatlar/yonetim-uye-listesi.md).
-- 1) Yönetici denetim günlüğü: üye e-postalarının her görüntülenmesi, araması, toplu kontrolü ve CSV indirmesi kaydedilir
--    (kim, ne zaman, hangi süzgeç). Toplu kontrolde yapıştırılan adresler yazılmaz; yalnız adet ve sonuç sayıları.
-- 2) Silme nedeni: deletion_log'a "kullanıcı isteği" ya da "hareketsizlik" yazılır. Eski kayıtlarda boş (= bilinmiyor).
--    deletion_log değiştirilemez (0006 tetikleyicisi); sütun yalnız yeni kayıtlarda doldurulur. E-posta yine saklanmaz.

create table admin_audit_log (
  id            bigint generated always as identity primary key,
  admin_user_id bigint references users (id) on delete set null,
  action        text not null,
  filter        jsonb not null default '{}'::jsonb,
  result_count  integer,
  created_at    timestamptz not null default now(),
  constraint admin_audit_log_action check (action in ('uye-ozet', 'uye-liste', 'uye-ara', 'uye-kontrol', 'uye-csv', 'silinen-ozet'))
);
create index admin_audit_log_created_idx on admin_audit_log (created_at desc);
create index admin_audit_log_admin_idx on admin_audit_log (admin_user_id);

alter table deletion_log add column reason text;
alter table deletion_log add constraint deletion_log_reason check (reason is null or reason in ('kullanici', 'hareketsizlik'));
create index deletion_log_deleted_at_idx on deletion_log (deleted_at desc);
