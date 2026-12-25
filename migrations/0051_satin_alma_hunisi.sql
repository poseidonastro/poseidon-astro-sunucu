-- 0051 · Satın alma hunisi ölçümü (gelir planı adım 1, 24.12.2026). Yeni tablo yok: olaylar usage_events'e yazılır
-- (0039 ile aynı yol, aynı kurallar: yalnız USAGE_TRACKING=true iken yazılır, hesap silinince cascade, 12 ay sonra bakımda silinir).
--
-- Yeni olaylar:
--   premium_goruntulendi  Premium ekranı açıldı. module = kaynak (ekranı hangi düğme açtı; ör. numeroloji, web_ust).
--   satin_alma_basladi    Mağaza satın alma penceresi istendi. module = kaynak (isteğe bağlı).
--   satin_alma_tamam      Satın alma sunucuda doğrulandı ve Premium teslim edildi. module = kaynak (isteğe bağlı).
--   deneme_basladi        Doğrulanan satın alma ücretsiz deneme teklifiyle yapıldı. module = kaynak (isteğe bağlı).
--   satin_alma_iptal      Kullanıcı mağaza penceresini kapattı / vazgeçti. module = kaynak (isteğe bağlı).
-- Kaynak için yeni sütun açılmadı: "module" sütunu zaten kısa bir ekran/modül anahtarı tutuyor; subject ise self/other ile
-- sınırlı ve anlamı farklı. Kaynak değeri sunucuda sabit bir izin listesinden geçer (serbest metin yazılmaz).
-- platform: isteği gönderen istemci (ios / android / web); sunucu x-poseidon-platform başlığı ve web kökeninden çıkarır.
-- Kişisel veri yok: e-posta, doğum bilgisi, plan fiyatı, mağaza işlem numarası yazılmaz.

alter table usage_events drop constraint usage_events_event;
alter table usage_events add constraint usage_events_event check (event in (
  'profil_olustur', 'profil_sil', 'profil_guncelle', 'pdf_olustur', 'pdf_indir', 'modul_kullanimi',
  'premium_goruntulendi', 'satin_alma_basladi', 'satin_alma_tamam', 'deneme_basladi', 'satin_alma_iptal'
));

-- module: modül kullanımı ve Premium görüntüleme için zorunlu; satın alma olaylarında isteğe bağlı; profil/PDF olaylarında yok.
alter table usage_events drop constraint usage_events_module;
alter table usage_events add constraint usage_events_module check (
  case
    when event in ('modul_kullanimi', 'premium_goruntulendi') then module is not null
    when event in ('satin_alma_basladi', 'satin_alma_tamam', 'deneme_basladi', 'satin_alma_iptal') then true
    else module is null
  end
);

alter table usage_events add column platform text;
alter table usage_events add constraint usage_events_platform check (platform is null or platform in ('ios', 'android', 'web'));

-- Huni raporu son 7/30 günü olay türüne göre okur.
create index usage_events_event_time_idx on usage_events (event, created_at);

-- Yönetim günlüğü: huni raporunun görüntülenmesi de kaydedilir (0045 ile aynı kural).
alter table admin_audit_log drop constraint admin_audit_log_action;
alter table admin_audit_log add constraint admin_audit_log_action
  check (action in ('uye-ozet', 'uye-liste', 'uye-ara', 'uye-kontrol', 'uye-csv', 'silinen-ozet', 'arkadas-bildirim', 'huni'));
