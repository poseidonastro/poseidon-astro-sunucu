-- 0037 · Hareketsiz hesapların silinmesi (avukat onaylı Gizlilik Politikası taslak-3 §7, 01.12.2026):
-- "Hesabınızda 2 yıl boyunca hiçbir işlem yapılmazsa kayıtlı e-posta adresinize bildirim gönderilir ve hesabınız silinir."
--   last_activity_at     : son giriş ya da oturumla yapılan son istek (oturum kullanımında en çok günde bir güncellenir)
--   inactivity_notice_at : 2 yıllık hareketsizlik bildiriminin gönderildiği an; hesap yeniden kullanılınca temizlenir
-- Var olan hesaplar için başlangıç değeri: son oturumun açıldığı an, yoksa hesabın açıldığı an.

alter table users add column last_activity_at timestamptz not null default now();
alter table users add column inactivity_notice_at timestamptz;

update users u set last_activity_at = greatest(u.created_at, coalesce((select max(s.created_at) from sessions s where s.user_id = u.id), u.created_at));

create index users_last_activity_idx on users (last_activity_at) where deleted_at is null;

-- Hareket kaydı hesabın "güncellenme" anı değildir: yalnız bu iki sütun değiştiyse updated_at korunur.
drop trigger users_set_updated_at on users;
create trigger users_set_updated_at before update on users
  for each row
  when ((to_jsonb(old) - 'last_activity_at' - 'inactivity_notice_at' - 'updated_at') is distinct from (to_jsonb(new) - 'last_activity_at' - 'inactivity_notice_at' - 'updated_at'))
  execute function set_updated_at();
