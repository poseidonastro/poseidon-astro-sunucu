-- POSEIDON ASTRO · 0004 · doğum yeri arama kalitesi
-- Gerçek veriyle yapılan denemede bulunan sorunlar için:
--  * Türkiye'de ilçe/köy ayrımı → admin2_name
--  * Alternatif/eski adla eşleşmelerin asıl adın önüne geçmesi → is_primary
--  * Kullanıcıya hangi adla eşleştiğini göstermek → original
-- Not: Veri `npm run places:import` ile yeniden yüklenmelidir.

alter table places add column admin2_name text;

alter table place_search_keys add column is_primary boolean not null default false;
alter table place_search_keys add column original text;
alter table place_search_keys add constraint place_search_keys_original_length
  check (original is null or char_length(original) <= 400);
