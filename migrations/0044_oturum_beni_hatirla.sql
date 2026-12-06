-- 0044 · "Beni hatırla" (kullanıcı talimatı 06.12.2026, docs/talimatlar/beni-hatirla.md). Mevcut oturumlara dokunmaz.
--
-- sliding_days: kayan oturumun pencere uzunluğu (gün). Doluysa oturum kullanıldıkça bitiş tarihi "şimdi + sliding_days" olarak
-- ileri alınır (sessions.ts; yazma yükü için en çok günde bir). Boşsa (null) bitiş tarihi sabittir (bu migration'dan önceki davranış).
--   · "Beni hatırla" seçili (remember=true): 180 gün, kayan.
--   · "Beni hatırla" seçilmemiş (remember=false): SESSION_TTL_DAYS (30) gün, sabit.
--   · Eski istemci (alan yok): SESSION_TTL_DAYS (30) gün, kayan.
alter table sessions add column sliding_days smallint;
alter table sessions add constraint sessions_sliding_days check (sliding_days is null or sliding_days between 1 and 365);
