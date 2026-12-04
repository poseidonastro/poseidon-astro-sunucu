-- Abonelik yönetimi revizyonu (kullanıcı talimatı 04.12.2026). Mevcut veriye dokunmaz; yalnız sütun ve izin verilen değer ekler.
--
-- 1) entitlements.auto_renew: mağazanın doğrulanmış yanıtındaki otomatik yenileme durumu (Apple renewalInfo.autoRenewStatus,
--    Google lineItems.autoRenewingPlan.autoRenewEnabled). Bilinmiyorsa null; ekranda tahmin edilmez.
alter table entitlements add column auto_renew boolean;

-- 2) Destek talepleri ortak yasal başvuru kanalı olur (§7–§9). Yeni kategoriler; mevcut kayıtlar geçerli kalır.
alter table support_tickets drop constraint support_tickets_category;
alter table support_tickets add constraint support_tickets_category check (category in (
  'hesap', 'premium', 'odeme-iade', 'hesaplama', 'rektifikasyon', 'teknik', 'gizlilik', 'oneri', 'diger',
  'abonelik-odeme', 'magaza-iade', 'cayma', 'fesih', 'kalan-sure-iade', 'ayipli-hizmet', 'tuketici-diger'
));

-- Talep anındaki abonelik bilgisi (yönetimde "satın alma platformu" ve "abonelik paketi"; sonradan değişse de başvuru anı görünür).
alter table support_tickets add column store_source text;
alter table support_tickets add column store_product text;
alter table support_tickets add constraint support_tickets_store_source check (store_source is null or store_source in ('app_store', 'google_play', 'manuel', 'promosyon'));

-- Yasal süre (yalnız onaylı belgelerde süresi yazılı başvurularda): fesih 7 gün (Ön Bilgilendirme §5.3),
-- kullanılmayan süre iadesi 15 gün (§7). Diğer kategorilerde null. Talep kapatılsa da değer silinmez (kayıt).
alter table support_tickets add column legal_due_at timestamptz;
create index support_tickets_legal_due_idx on support_tickets (legal_due_at) where legal_due_at is not null and status <> 'tamamlandi';
