-- 0047 · Onay kayıtlarında metin dili (İngilizce sürüm, K8; 22.12.2026).
-- İngilizce metne verilen onay, Türkçe metninkinden ayrı bir sürüm kimliğiyle kaydedilir: Türkçe kimlik + "-en1"
-- (ör. kosullar-2026-11-29-v3 → kosullar-2026-11-29-v3-en1). Dil ayrıca "dil" sütununda tutulur ve sürüm kimliğiyle tutarlı
-- olmak zorundadır (İngilizce kimlikler "-en<n>" ile biter, Türkçeler bitmez).
-- Var olan bütün kayıtlar Türkçe metne verilmiştir: sütun 'tr' varsayılanıyla eklenir (eski satırlar 'tr' olur), bu yüzden
-- Türkçe kullanıcılardan yeniden onay istenmez. consents ve consent_proofs yalnız ekleme kabul eder; sütun eklemek
-- güncelleme tetikleyicisini çalıştırmaz.

alter table consents add column dil text not null default 'tr';
alter table consents add constraint consents_dil check (dil in ('tr', 'en'));
alter table consents add constraint consents_dil_surum check ((dil = 'en') = (document_version ~ '-en[0-9]+$'));

alter table consent_proofs add column dil text not null default 'tr';
alter table consent_proofs add constraint consent_proofs_dil check (dil in ('tr', 'en'));

-- Arkadaşlarım: davet edenin ve kabul edenin onayı ayrı dillerde olabilir. Şimdiye kadar iki taraf da aynı (Türkçe) sürümü
-- onaylıyordu; kabul edenin sürümü bu yüzden consent_version'dan doldurulur.
alter table friend_invites add column dil text not null default 'tr';
alter table friend_invites add constraint friend_invites_dil check (dil in ('tr', 'en'));

alter table friendships add column inviter_dil text not null default 'tr';
alter table friendships add column accepter_consent_version text;
alter table friendships add column accepter_dil text not null default 'tr';
update friendships set accepter_consent_version = consent_version;
alter table friendships alter column accepter_consent_version set not null;
alter table friendships add constraint friendships_dil check (inviter_dil in ('tr', 'en') and accepter_dil in ('tr', 'en'));
alter table friendships add constraint friendships_accepter_consent_version check (char_length(accepter_consent_version) between 1 and 40);
