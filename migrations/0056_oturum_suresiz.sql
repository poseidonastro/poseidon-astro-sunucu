-- 0056 · Oturumlar süresiz (kullanıcı kararı 28.12.2026: "giren kişilerde oturum sürekli açık kalsın süre tanımlaması yapma.
-- tekrar tekrar kendi bilgisini girip kod almasın"). Açık (iptal edilmemiş) oturumlar ile son 30 günde süresi dolmuş ama
-- iptal edilmemiş oturumlar 100 yıl geçerli olur (yeni oturumlar da öyle açılır, auth/routes.ts). Çıkış yapılmış (revoked)
-- oturumlara dokunulmaz; veri silinmez.
update sessions
   set expires_at = created_at + interval '36500 days',
       sliding_days = null
 where revoked_at is null
   and expires_at > now() - interval '30 days';
