-- POSEIDON ASTRO · 0021 · Rektifikasyon hesap ilerlemesi (talimat §51: gerçek ilerleme gösterilir)
alter table rectification_calculation_runs
  add column progress smallint not null default 0,
  add column stage text,
  add constraint rectification_calculation_runs_progress check (progress between 0 and 100);
