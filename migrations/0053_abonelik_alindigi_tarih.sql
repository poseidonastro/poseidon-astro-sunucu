-- 0053 · Yönetim paneli "Abonelikler" listesi (kullanıcı talebi 25.12.2026): kişi bazında alındığı tarih ve deneme bitişi.
-- store_started_at: aboneliğin mağazadaki İLK başlangıcı (Apple originalPurchaseDate, Google subscriptionsv2 startTime).
--   Neden ayrı sütun: entitlements.starts_at destek iadesi kilidinden sonra yeni ödenmiş dönemin başına kaydırılır
--   (billing/subscriptions.ts, denetim #15); hak hesabı için doğrudur ama "alındığı tarih" olarak güvenilir değildir.
--   Değer mağazanın doğrulanmış yanıtından yazılır; aynı kayıt için görülen en erken değer korunur (least).
--   Mevcut veriye dokunmaz: eski kayıtlarda null kalır, mağaza yeniden okununca (doğrulama, bildirim, günlük uzlaştırma) dolar.
--   O zamana kadar panel, iade kilidi hiç olmamış kayıtta starts_at'i kullanır (o kayıtta starts_at = mağaza ilk başlangıcı).
-- Kişisel veri: yeni kişisel veri kategorisi yok (abonelik dönemi bilgisi; gizlilik metni §2 "Abonelik ve işlem").
-- Not: 0052'deki "yalnız toplu sayı olarak gösterilir" notu bu listeyle değişir: mağaza ülkesi artık yönetim kapısı
-- (yönetici hesabı + izinli IP + denetim günlüğü) arkasında kişi bazında da gösterilir.

alter table entitlements add column store_started_at timestamptz;

alter table admin_audit_log drop constraint admin_audit_log_action;
alter table admin_audit_log add constraint admin_audit_log_action
  check (action in ('uye-ozet', 'uye-liste', 'uye-ara', 'uye-kontrol', 'uye-csv', 'silinen-ozet', 'arkadas-bildirim', 'huni', 'abonelik-liste'));
