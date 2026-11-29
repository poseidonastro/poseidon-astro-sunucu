-- H-05: satın alma öncesi Premium koşullarının ve cayma hakkı bilgilendirmesinin onayı ("premium_terms").
-- Her satın alma denemesinde onaylanan metin sürümüyle yeni satır eklenir (consents yalnızca ekleme kabul eder).
-- Hesap silinince ispat kaydına (consent_proofs) da aynı türle taşınabilmesi için iki kısıt birlikte genişletilir.

alter table consents drop constraint consents_kind;
alter table consents add constraint consents_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms'));

alter table consent_proofs drop constraint consent_proofs_kind;
alter table consent_proofs add constraint consent_proofs_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms'));
