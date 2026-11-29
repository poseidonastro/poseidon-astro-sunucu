# Bildirimler · Notices

## Lisans

Bu depodaki sunucu kaynak kodu **GNU Affero General Public License 3.0 (AGPL-3.0)** ile sunulur (bkz. `LICENSE`).
Poseidon Astro sunucusu, AGPL-3.0 ile lisanslanan Swiss Ephemeris kütüphanesini kullandığından, sunucuyla ağ üzerinden
etkileşen kullanıcılara bu programın karşılık gelen kaynak kodu AGPL-3.0 §13 uyarınca bu depoda sunulur. Depo, canlı
sunucuda çalışan sürümle aynı sürüme güncellenir (her yayında; sürüm bilgisi `YAYIN.md` dosyasındadır).

The server source code in this repository is licensed under the GNU Affero General Public License 3.0 (see `LICENSE`).
It is published under AGPL-3.0 §13 because the Poseidon Astro server uses the AGPL-licensed Swiss Ephemeris library.

## Swiss Ephemeris

Bu program Swiss Ephemeris kütüphanesini `sweph` Node.js paketi aracılığıyla kullanır.

    Swiss Ephemeris
    Copyright (C) 1997 - 2021 Astrodienst AG, Switzerland. All rights reserved.
    Lisans: GNU Affero General Public License 3.0 (https://www.astro.com/swisseph/)

`ephe/` klasöründeki veri dosyaları (ör. `sefstars.txt`) Swiss Ephemeris dağıtımının parçasıdır ve kendi telif
bildirimlerini taşır.

## Bu depoya dahil edilmeyenler

Hukuki değerlendirme doğrultusunda aşağıdakiler programın kaynak kodu sayılmaz ve bu depoda yer almaz:

- **Yorum içerikleri** (`content/`): astroloji, numeroloji, rune ve tarot yorum metinleri ile kullanım koşulları metinleri.
  Bunlar program kodundan ayrı veridir; tüm hakları saklıdır.
- **Yer verisi** (`data/`): GeoNames yer veritabanı içe aktarma dosyaları (kaynağı: https://www.geonames.org, CC BY 4.0).
- **Gizli bilgiler**: ortam değişkenleri (`.env*`), anahtarlar ve hizmet hesabı dosyaları.
- **Mobil uygulama**: telefon uygulaması Swiss Ephemeris içermez; yalnız bu sunucuyla haberleşir.

Bu nedenle depo, içerik ve yer verisi olmadan tam bir hizmet olarak çalışmaz; hesaplama ve yorum motorlarının kodu eksiksizdir.

## Marka

"Poseidon Astro" adı, logosu, simgeleri ve uygulama görselleri AGPL-3.0 lisansına dahil değildir; tüm hakları saklıdır.
AGPL-3.0, bu adların veya görsellerin kullanımına izin vermez. Bu kodu kullanarak sunulan bir hizmet, Poseidon Astro
adını veya görsellerini kullanamaz ve Poseidon Astro ile ilişkili olduğunu ima edemez.

"Poseidon Astro" name, logo and visual assets are not licensed under AGPL-3.0; all rights reserved.

## İletişim

destek@poseidonastro.com
