#!/bin/bash
# POSEIDON ASTRO · günlük veritabanı yedeği (F4-01 hazırlık; cron ile çalışır, rehber: docs/sunucu/kurulum-f401.html)
# Veritabanı ve rektifikasyon belgeleri yedeklenir. Yedek şifrelenmeden diske yazılmaz: pg_dump çıktısı doğrudan age ile açık anahtara şifrelenir.
# Gerekli: sunucuda age (https://age-encryption.org) ve deploy/.env.production içinde YEDEK_ALICI (age açık anahtarı),
# YEDEK_KLASORU (ör. /var/backups/poseidon). Gizli anahtar sunucuda TUTULMAZ (yalnızca geri yüklemede kullanılır).
# Saklama: 14 gün. Sunucu dışına kopyalama (ör. rclone) bu betiğin sonuna eklenir.
# pipefail: pg_dump hata verirse yarım/boş yedek "başarılı" sayılmaz.
set -euo pipefail
cd "$(dirname "$0")"

# .env.production kabukla çalıştırılmaz (değerlerde boşluk ve < > olabilir); yalnızca gereken anahtarlar okunur.
# Satır yoksa boş döner (pipefail ile betik durmasın); çevreleyen tek/çift tırnaklar atılır (Compose sözdizimi).
deger() {
  { grep -E "^$1=" .env.production || true; } | tail -n 1 | cut -d= -f2- \
    | sed -E -e 's/^"(.*)"$/\1/' -e "s/^'(.*)'\$/\1/"
}
YEDEK_ALICI=$(deger YEDEK_ALICI)
YEDEK_KLASORU=$(deger YEDEK_KLASORU)
POSTGRES_USER=$(deger POSTGRES_USER)
POSTGRES_DB=$(deger POSTGRES_DB)
: "${YEDEK_ALICI:?YEDEK_ALICI gerekli}" "${YEDEK_KLASORU:?YEDEK_KLASORU gerekli}" "${POSTGRES_USER:?POSTGRES_USER gerekli}"

mkdir -p "$YEDEK_KLASORU"
chmod 700 "$YEDEK_KLASORU"
dosya="$YEDEK_KLASORU/poseidon-$(date -u +%Y%m%dT%H%MZ).sql.gz.age"
docker compose -f compose.prod.yml --env-file .env.production exec -T db \
  pg_dump -U "$POSTGRES_USER" -d "${POSTGRES_DB:-poseidon_astro}" --no-owner \
  | gzip -9 | age -r "$YEDEK_ALICI" > "$dosya.tmp"
mv "$dosya.tmp" "$dosya"
# Rektifikasyon belgeleri (K63, denetçi T1): kalıcı birimdeki dosyalar aynı açık anahtarla şifreli arşivlenir; düz metin diske yazılmaz.
belge="$YEDEK_KLASORU/poseidon-rektifikasyon-$(date -u +%Y%m%dT%H%MZ).tar.gz.age"
docker compose -f compose.prod.yml --env-file .env.production exec -T api   tar -C /data -cf - rektifikasyon   | gzip -9 | age -r "$YEDEK_ALICI" > "$belge.tmp"
mv "$belge.tmp" "$belge"
find "$YEDEK_KLASORU" \( -name 'poseidon-*.sql.gz.age' -o -name 'poseidon-rektifikasyon-*.tar.gz.age' \) -mtime +14 -delete
echo "yedek tamam: $dosya, $belge"
