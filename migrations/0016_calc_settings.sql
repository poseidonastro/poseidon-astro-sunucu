-- K39-A: hesaplama ayarları hesap düzeyinde saklanır; Doğum Haritası, Günlük Astroloji, Transit ve diğer bütün
-- astroloji modülleri aynı ev sistemini ve Ay düğümü türünü kullanır (modüller arası tutarlılık).
-- Placidus dışındaki ev sistemleri Premium'dur (K11); Premium bitince sunucu Placidus'a döner, kayıt korunur.
alter table users
  add column house_system text not null default 'placidus',
  add column node_type    text not null default 'true',
  add constraint users_house_system_check check (house_system in ('placidus', 'koch', 'equal', 'wholeSign', 'porphyry', 'regiomontanus', 'campanus')),
  add constraint users_node_type_check check (node_type in ('true', 'mean'));
