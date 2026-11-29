-- Denetim 2026-11-29 #15 ve #16: kullanılmayan süre iadesi.
--
-- #15 refund_locked_from / refund_locked_until: destek iadeyi kabul edince (refund_locked_from = kabul anı) kilit
--     yalnızca iade edilen (o ana kadar ödenmiş) dönemin sonuna (refund_locked_until) kadar geçerlidir. Mağaza aynı
--     abonelikte iade sonrası ödenmiş yeni bir dönem bildirirse (bitişi kilidin sonrasında ya da dönem kabulden sonra
--     başlamış) hak yeniden açılır; iade edilen dönemin hakkı geri gelmez.
--     Önceden kalıcı kapatılmış (support_revoked) kayıtlar geri doldurulur: kilit bitişi, kabul edilen talebin ödenmiş
--     dönem bitişi ile kaydın bitişinin büyüğü; başlangıcı talebin sonuçlandığı an.
-- #16 is_trial: aboneliğin geçerli dönemi ücretsiz deneme mi (Apple offerDiscountType = FREE_TRIAL,
--     Google lineItems[].offerPhase.freeTrial). Deneme ve test (is_test) kayıtları iade uygunluğundan çıkarılır.
alter table entitlements add column refund_locked_from timestamptz;
alter table entitlements add column refund_locked_until timestamptz;
alter table entitlements add column is_trial boolean not null default false;
alter table entitlements add constraint entitlements_refund_lock check ((refund_locked_from is null) = (refund_locked_until is null));

update entitlements e
   set refund_locked_until = greatest(e.expires_at, (
         select max(r.paid_until) from refund_requests r where r.entitlement_id = e.id and r.status = 'kabul')),
       refund_locked_from = coalesce((
         select max(r.resolved_at) from refund_requests r where r.entitlement_id = e.id and r.status = 'kabul'), e.revoked_at, now())
 where e.support_revoked and e.refund_locked_until is null;
