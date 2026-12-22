-- 0048 · Arkadaşlarım güvenliği (K6; 22.12.2026): kimle bağlanıldığının gösterilmesi, engelleme ve kötüye kullanım bildirimi.
--
-- Görünen ad: davet eden (davet oluştururken) ve kabul eden (kabul ederken) isteğe bağlı olarak karşı tarafa görünecek
-- kısa bir ad yazabilir. Kod girildiğinde kabul eden, davet edenin görünen adını ve maskelenmiş e-postasını
-- (ilk harf + "•••" + "@" + alan adı) görür ve son bir onay verir; davet eden de listesinde kimin kabul ettiğini
-- (görünen ad + maskelenmiş e-posta) görür. E-postanın kendisi kopyalanmaz; maske her istekte users.email'den üretilir.
alter table friend_invites add column inviter_label text;
alter table friend_invites add constraint friend_invites_inviter_label check (inviter_label is null or char_length(inviter_label) between 1 and 40);
alter table friendships add column inviter_label text;
alter table friendships add column accepter_label text;
alter table friendships add constraint friendships_labels check ((inviter_label is null or char_length(inviter_label) between 1 and 40)
                                                            and (accepter_label is null or char_length(accepter_label) between 1 and 40));

-- Engelleme: arkadaşlık silinir ve engellenen kişiyle (iki yönde de) yeni davet kabul edilemez. Engel listeden kaldırılabilir.
-- label: engelleyenin listede göreceği ad (engel anındaki takma adı ya da karşı tarafın görünen adı); karşı tarafa gösterilmez.
create table friend_blocks (
  id               bigint generated always as identity primary key,
  public_id        uuid not null default uuidv7(),
  blocker_user_id  bigint not null references users (id) on delete cascade,
  blocked_user_id  bigint not null references users (id) on delete cascade,
  label            text,
  created_at       timestamptz not null default now(),
  constraint friend_blocks_public_id_key unique (public_id),
  constraint friend_blocks_pair_key unique (blocker_user_id, blocked_user_id),
  constraint friend_blocks_not_self check (blocker_user_id <> blocked_user_id),
  constraint friend_blocks_label check (label is null or char_length(label) between 1 and 40)
);
create index friend_blocks_blocked_idx on friend_blocks (blocked_user_id);

-- Kötüye kullanım bildirimi: yalnız saklanır ve yönetim uç noktasında listelenir (GET /v1/yonetim/arkadas-bildirimleri).
-- Taraflardan biri hesabını silerse bildirim de silinir (users cascade; KVKK silme engellenmez).
create table friend_reports (
  id                bigint generated always as identity primary key,
  public_id         uuid not null default uuidv7(),
  reporter_user_id  bigint not null references users (id) on delete cascade,
  reported_user_id  bigint not null references users (id) on delete cascade,
  reason            text not null,
  note              text,
  created_at        timestamptz not null default now(),
  constraint friend_reports_public_id_key unique (public_id),
  constraint friend_reports_not_self check (reporter_user_id <> reported_user_id),
  constraint friend_reports_reason check (reason in ('tanimiyorum', 'taciz', 'sahte_hesap', 'yas_siniri', 'diger')),
  constraint friend_reports_note check (note is null or char_length(note) between 1 and 500)
);
create index friend_reports_reporter_idx on friend_reports (reporter_user_id, created_at desc);
create index friend_reports_reported_idx on friend_reports (reported_user_id);
create index friend_reports_created_idx on friend_reports (created_at desc);

-- Yönetim günlüğü: bildirim listesinin görüntülenmesi de kaydedilir (0045 ile aynı kural).
alter table admin_audit_log drop constraint admin_audit_log_action;
alter table admin_audit_log add constraint admin_audit_log_action
  check (action in ('uye-ozet', 'uye-liste', 'uye-ara', 'uye-kontrol', 'uye-csv', 'silinen-ozet', 'arkadas-bildirim'));
