-- 0040 · Kullanım eşiklerinin seviye eşlemesi (denetçi bulgusu, 02.12.2026): talimat §5'teki üç düzey §8 renklerine
-- daha sadık eşlenir: Düşük → sarı, Orta → sarı, Yüksek → turuncu; "İnceleme gerekli" (döngü) → turuncu.
-- Kırmızı eşikte tanımlanmaz; en az iki gösterge ailesi birlikte tetiklenip biri turuncu olunca hesaplanır.
update usage_thresholds set level = 'sari', updated_at = now() where key in ('olustur_24s', 'olustur_7g', 'sil_7g', 'pdf_24s', 'degisiklik_7g');
update usage_thresholds set level = 'turuncu', updated_at = now() where key in ('olustur_30g', 'sil_30g', 'pdf_30g', 'dongu_30g');
