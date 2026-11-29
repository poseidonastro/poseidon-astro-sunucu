-- K41-3: yöneticilik sistemi hesap düzeyinde saklanır (ev sistemi ve düğüm ayarıyla aynı yerde, K39-A).
-- Ev yöneticileri, harita yöneticisi, dispozitörler ve yorum motoru bu sistemi kullanır. Varsayılan modern (mevcut davranış).
-- Geleneksel öz asalet puanı (Lilly) bu ayardan bağımsızdır, her zaman geleneksel tablodur.
alter table users
  add column ruler_system text not null default 'modern',
  add constraint users_ruler_system_check check (ruler_system in ('modern', 'traditional'));
