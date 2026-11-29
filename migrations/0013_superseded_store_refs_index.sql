-- 0012'deki superseded_store_refs.user_id dış anahtarı için indeks (şema kuralı: her dış anahtarın indeksi olur;
-- kullanıcı silinince cascade taraması hızlı kalır).
create index superseded_store_refs_user_idx on superseded_store_refs (user_id);
