-- 0049 · Yakın profili onay sayfasının dili (K7, İngilizce sürüm; 22.12.2026).
-- Onay bağlantısı, onu oluşturan hesabın uygulama dilinde (x-poseidon-lang) saklanır; /onay/<anahtar> sayfası bu dilde açılır
-- (sayfadaki ?dil=tr / ?dil=en seçimi saklanan dili geçersiz kılar). Var olan bütün bağlantılar Türkçe uygulamadan
-- oluşturulmuştur: sütun 'tr' varsayılanıyla eklenir, eski bağlantılar Türkçe açılmaya devam eder.
-- Verilen rızanın dili ayrıca birth_profiles.consent_version kimliğinden okunur (İngilizce: yakin-riza-1-en1; K8 kalıbı,
-- privacy/consents.ts consentVersionFor). O sütunda kısıt yoktur; yeni kısıt gerekmez.

alter table profile_consent_links add column dil text not null default 'tr';
alter table profile_consent_links add constraint profile_consent_links_dil check (dil in ('tr', 'en'));
