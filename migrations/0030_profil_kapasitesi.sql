-- K104 profil yönetimi ve üyelik limitleri (29.11.2026): toplam profil sınırı sunucu yapılandırmasından (ücretsiz 5, Premium 20).
-- Premium bitince ücretsiz sınırı aşan profiller silinmez, pasif olur; kullanıcının aktif tutmak için seçtiği profiller işaretlenir.
-- Mevcut kayıtlar için varsayılan false: seçim yapılmamışsa kişisel profil ve en eski profiller aktiftir (veri kaybı yok).
alter table birth_profiles add column free_slot boolean not null default false;
