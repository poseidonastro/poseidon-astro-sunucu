-- 0005 · Rektifikasyon olaylarındaki serbest metin notu kaldırılır.
-- Gerekçe: avukat görüşü (21.11.2026, madde 3). Serbest alana yaralanma, ameliyat, hastalık gibi
-- KVKK m.6 kapsamında özel nitelikli sağlık verisi girilebilir. Rektifikasyon hesabı için not gerekmez.
alter table rectification_events drop constraint if exists rectification_events_note_length;
alter table rectification_events drop column note;
