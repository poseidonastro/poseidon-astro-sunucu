-- POSEIDON ASTRO · 0022 · Rektifikasyon satın alma takibi (denetçi kontrolü Ö3–Ö5, 24.11.2026)
-- Ö3: Premium olmayan hesabın Premium fiyatlı ürün ödemesi kaydedilir (hak verilmez; yönetici iade sürecine alır).
-- Ö4: sonradan gelen iade/iptal hakkı kapatır. Ö5: Google tüketimi başarısızsa uzlaştırma işi yeniden dener.
alter table rectification_purchases
  add column consumed_at timestamptz,
  add column rejection_reason text,
  add column refunded_at timestamptz,
  add constraint rectification_purchases_rejection check (rejection_reason is null or rejection_reason in ('premium_degil'));
create index rectification_purchases_unconsumed_idx on rectification_purchases (store) where consumed_at is null and store = 'google_play';
