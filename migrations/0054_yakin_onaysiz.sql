-- 0054 · Yakın profili artık ilgili kişinin onayını beklemez (kullanıcı kararı 28.12.2026: "avukat ile görüştüm onayladı").
-- Yakının onay bağlantısı ile açık rıza vermesi ve 14 gün içinde onaylanmayan profilin silinmesi kalkar. Hesap sahibinin beyanı
-- da artık zorunlu değil (0055). Profil sınırları değişmedi (ücretsiz 5, Premium 20 toplam).
-- Yıkıcı değişiklik yok: sütunlar ve profile_consent_links tablosu durur (geçmiş onay kayıtları korunur, eski istemciler
-- 'bekliyor' dışındaki her durumu kullanılabilir sayar). Bekleyen profiller etkinleşir; artık kullanılmayacak bekleyen
-- bağlantılar silinir (yalnız özet tutuluyordu).
update birth_profiles set consent_status = 'gerekmez', consent_pending_since = null where consent_status = 'bekliyor';
delete from profile_consent_links;
