-- D1 (24.11.2026, denetçi bulgusu; K67-A sonrası): eski Premium aday saat ekranının profil düzeyindeki olay tablosu.
-- Ekran ve uçları kaldırıldı; bu veriler hiçbir hesapta kullanılmıyor ve kullanıcı uygulamada göremiyor/silemiyordu
-- (KVKK m.4 ölçülülük, m.7 amacı ortadan kalkan verinin silinmesi). Henüz canlı kullanıcı yok; tablo verisiyle birlikte kaldırılır.
-- Profesyonel Rektifikasyon olayları ayrı tabloda (rectification_application_events) ve başvuruya bağlıdır.
drop table if exists rectification_events;
