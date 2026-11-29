-- 0035 · Aydınlatma (Gizlilik Politikası ve KVKK aydınlatma metni) gösterim/teslim kaydı (avukat görüşü §12.2, 29.11.2026;
-- kullanıcı kararı K113). Aydınlatma rıza değildir: "privacy_notice" satırı kullanıcının onayını değil, metnin hangi sürümünün
-- ne zaman ve hangi kanalda gösterildiğini/teslim edildiğini kaydeder (granted her zaman true = gösterildi).
-- kanal: 'kosul-onayi' (koşul onay ekranında özet ve bağlantıyla gösterildi, onay verildi) · 'gizlilik-baglantisi'
-- (uygulamadaki gizlilik bağlantısı açıldı). Diğer türlerde kanal boştur. Hesap silinince ispat kaydına kanal da taşınır.

alter table consents add column kanal text;
alter table consents add constraint consents_kanal check (kanal is null or kanal in ('kosul-onayi', 'gizlilik-baglantisi'));

alter table consent_proofs add column kanal text;
