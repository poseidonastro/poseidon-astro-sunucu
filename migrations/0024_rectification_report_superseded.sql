-- Rapor sürümleme (talimat §41; denetçi Y2): yeni sürüm yayınlanınca önceki yayınlanmış sürüm "yerini yeni sürüme bıraktı" olur.
-- Kayıt ve dosya silinmez (yayınlanmış PDF'in üzerine yazılmaz); kullanıcı yalnız en güncel yayınlanmış sürüme erişir.
alter table rectification_reports
  drop constraint rectification_reports_status,
  add constraint rectification_reports_status check (status in ('draft', 'published', 'unpublished', 'superseded')),
  add column superseded_at timestamptz;
