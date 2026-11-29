-- 0006 · Silinen hesaplar için asgari ispat kayıtları (avukat görüşü 21.11.2026, m.6 ve takip sorusu 3).
-- Hesap silinince kişisel veriler silinir; yalnızca aşağıdaki asgari kayıtlar sınırlı süre tutulur:
--   • consent_proofs: rızanın alındığını / geri alındığını ispat için (tarih, metin sürümü, kapsam, durum).
--   • deletion_log:   silme / imha işleminin yapıldığının kaydı (mevzuat gereği en az 3 yıl).
-- Kullanıcı referansı: silinen hesabın public_id'si + e-posta adresinin HMAC özeti (e-postanın kendisi tutulmaz).
-- Süre dolunca kayıtlar temizlik işiyle (purgeExpired) silinir.

create table deletion_log (
  id            bigint generated always as identity primary key,
  subject_ref   uuid not null,
  email_hashes  text[] not null default '{}',
  scope         text not null,
  deleted_at    timestamptz not null,
  retain_until  timestamptz not null,
  constraint deletion_log_scope check (scope in ('account')),
  constraint deletion_log_retention check (retain_until >= deleted_at + interval '3 years')
);
create index deletion_log_retain_until_idx on deletion_log (retain_until);

create table consent_proofs (
  id               bigint generated always as identity primary key,
  deletion_id      bigint not null references deletion_log (id) on delete cascade,
  kind             text not null,
  document_version text not null,
  granted          boolean not null,
  recorded_at      timestamptz not null,
  constraint consent_proofs_kind check (kind in ('privacy_notice', 'ai_data_transfer', 'marketing'))
);
create index consent_proofs_deletion_id_idx on consent_proofs (deletion_id);

-- İspat kayıtları değiştirilemez; yalnızca süre dolunca silinir.
create function proof_reject_update() returns trigger
language plpgsql as $$
begin
  raise exception '% tablosu değiştirilemez (ispat kaydı)', tg_table_name using errcode = 'check_violation';
end;
$$;
create trigger deletion_log_no_update before update on deletion_log
  for each row execute function proof_reject_update();
create trigger consent_proofs_no_update before update on consent_proofs
  for each row execute function proof_reject_update();
