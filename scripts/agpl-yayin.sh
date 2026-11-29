#!/usr/bin/env bash
# AGPL-3.0 §13 yayın kopyası (K5, avukat görüşü 30.11.2026): sunucunun kaynak kodunu herkese açık yayın deposuna aktarır.
# Her sunucu dağıtımında, sunucuya kurulan commit ile çalıştırılır (canlıdaki sürüm = yayımlanan sürüm).
#
# Kullanım:  backend/scripts/agpl-yayin.sh <yayın-deposu-klonu> [commit]   (commit varsayılanı HEAD)
# Ardından:  git -C <yayın-deposu-klonu> push
#
# Hariç (NOTICE.md): content/ (yorum ve sözleşme metinleri), data/ (izlenmez), .env* (örnek dosyalar hariç), deploy/agpl
# (yayın dosyalarının kaynağı; kökte LICENSE, NOTICE.md, README.md olarak yer alır). Ana deponun geçmişi aktarılmaz.
set -euo pipefail

HEDEF="${1:?Yayın deposu klonunun yolu gerekli}"
COMMIT="${2:-HEAD}"
KOK="$(git rev-parse --show-toplevel)"
SHA="$(git -C "$KOK" rev-parse --short=12 "$COMMIT")"

[ -d "$HEDEF/.git" ] || { echo "Yayın deposu klonu bulunamadı: $HEDEF" >&2; exit 1; }
if [ -n "$(git -C "$HEDEF" status --porcelain)" ]; then echo "Yayın deposunda kaydedilmemiş değişiklik var: $HEDEF" >&2; exit 1; fi

GECICI="$(mktemp -d)"
trap 'rm -rf "$GECICI"' EXIT
git -C "$KOK" archive "$COMMIT" backend | tar -x -C "$GECICI"
K="$GECICI/backend"
[ -f "$K/deploy/agpl/LICENSE" ] || { echo "deploy/agpl/LICENSE bu commit'te yok: $SHA" >&2; exit 1; }

# Yayın dosyaları köke; hariç tutulanlar silinir
cp "$K/deploy/agpl/LICENSE" "$K/deploy/agpl/NOTICE.md" "$GECICI/"
cp "$K/deploy/agpl/README.md" "$GECICI/README.yayin.md"
rm -rf "$K/content" "$K/data" "$K/deploy/agpl"
find "$K" -name '.env*' ! -name '*.example' -exec rm -f {} +
mv "$GECICI/LICENSE" "$GECICI/NOTICE.md" "$K/"
mv "$GECICI/README.yayin.md" "$K/README.md"
printf '# Yayın\n\nCanlı sunucuda çalışan sürüm: `%s` · yayın tarihi %s (UTC)\n' "$SHA" "$(date -u +%Y-%m-%d)" > "$K/YAYIN.md"

# Güvenlik denetimi: gizli anahtar biçimleri bulunursa yayın durur
if grep -rIlE 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|"private_key"[[:space:]]*:' "$K" >/dev/null; then
  echo "Yayın kopyasında özel anahtar biçimi bulundu; yayın durduruldu:" >&2
  grep -rIlE 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|"private_key"[[:space:]]*:' "$K" >&2
  exit 1
fi

# Hedefi .git dışında tamamen yenile
find "$HEDEF" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R "$K"/. "$HEDEF"/
git -C "$HEDEF" add -A
if git -C "$HEDEF" diff --cached --quiet; then
  echo "Değişiklik yok (yayın deposu zaten $SHA ile aynı içerikte)."
else
  # Açık depoda kişisel ad/e-posta görünmesin: yayın commit'leri kurumsal kimlikle
  git -C "$HEDEF" -c user.name="Poseidon Astro" -c user.email="destek@poseidonastro.com" commit -q -m "Sunucu kaynak kodu: $SHA"
  echo "Yayın commit'i hazır: $SHA. Göndermek için: git -C \"$HEDEF\" push"
fi
