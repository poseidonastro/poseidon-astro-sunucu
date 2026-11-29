-- 0034 · Mesafeli sözleşme ön bilgilendirme onayı ("pre_contract") ve sözleşme örneğinin kalıcı veri saklayıcısıyla iletimi.
-- Satın almadan önce kullanıcının okuduğu ön bilgilendirme formunun sürümü consents tablosuna yeni satır olarak yazılır
-- (premium_terms ve terms_of_use satırlarının yanında). Hesap silinince ispat kaydına (consent_proofs) aynı türle taşınabilmesi
-- için iki kısıt birlikte genişletilir (0010, 0033 ile aynı yol).
--
-- contract_copy_emails: satın alma doğrulanıp hak açıldığında kullanıcıya kabul ettiği sözleşme sürümleri e-postayla gönderilir
-- (Kullanım Koşulları §2 "Sözleşmenin bir örneği kalıcı veri saklayıcısıyla Kullanıcıya sunulur"). Aynı satın alma
-- (mağaza + kalıcı abonelik kimliği) için bir kez: satır gönderimden önce yazılır (kilit), gönderim başarısızsa silinir
-- (sonraki doğrulamada yeniden denenir). E-posta adresi burada tutulmaz.

alter table consents drop constraint consents_kind;
alter table consents add constraint consents_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use', 'pre_contract'));

alter table consent_proofs drop constraint consent_proofs_kind;
alter table consent_proofs add constraint consent_proofs_kind
  check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use', 'pre_contract'));

create table contract_copy_emails (
  id bigint generated always as identity primary key,
  user_id bigint not null references users (id) on delete cascade,
  source text not null,
  store_ref text not null,
  created_at timestamptz not null,
  sent_at timestamptz,
  constraint contract_copy_emails_source check (source in ('app_store', 'google_play')),
  constraint contract_copy_emails_once unique (source, store_ref)
);
create index contract_copy_emails_user on contract_copy_emails (user_id);
