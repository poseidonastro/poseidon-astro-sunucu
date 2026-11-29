-- 0033 · Kullanım Koşulları ve Abonelik Sözleşmesi onayı ("terms_of_use"; avukat imzalı metin 29.11.2026, §2).
-- Hesap açılırken (ilk girişte) ve koşul sürümü değiştiğinde kullanıcı "okudum, kabul ediyorum, 18 yaşından büyüğüm"
-- beyanını verir; her onay metin sürümüyle (ör. kosullar-2026-11-29) consents tablosuna yeni satır olarak eklenir.
-- Satın almada da onaylanan koşul sürümü aynı türle ayrıca kaydedilir (premium_terms satırının yanında).
-- Hesap silinince ispat kaydına (consent_proofs) aynı türle taşınabilmesi için iki kısıt birlikte genişletilir (0010 ile aynı yol).

alter table consents drop constraint consents_kind;
alter table consents add constraint consents_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use'));

alter table consent_proofs drop constraint consent_proofs_kind;
alter table consent_proofs add constraint consent_proofs_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use'));
