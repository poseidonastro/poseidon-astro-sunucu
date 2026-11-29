import type { FastifyInstance } from 'fastify';

/**
 * Kaynak kodu bildirimi (GET /kaynak-kodu; K5, AGPL-3.0 §13, avukat görüşü 30.11.2026). Sunucu Swiss Ephemeris'i
 * (AGPL-3.0) kullandığından, sunucuyla ağ üzerinden etkileşen kullanıcılara karşılık gelen kaynak kodu sunulur.
 * Yayın deposu backend/scripts/agpl-yayin.sh ile her dağıtımda canlı sürüme güncellenir. Sayfada betik yoktur.
 */
export const SOURCE_CODE_URL = 'https://github.com/poseidonastro/poseidon-astro-sunucu';
const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

export const SOURCE_CODE_HTML = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poseidon Astro · Kaynak kodu</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · Kaynak kodu</h1>
  <p>Poseidon Astro'da gezegen konumları Swiss Ephemeris kütüphanesiyle (© Astrodienst AG, İsviçre) hesaplanır. Kütüphane
  GNU Affero Genel Kamu Lisansı 3.0 (AGPL-3.0) ile kullanıldığından, hesapları yapan sunucunun kaynak kodu AGPL-3.0
  uyarınca herkese açıktır ve canlıda çalışan sürümle güncel tutulur.</p>
  <p><a href="${SOURCE_CODE_URL}" rel="noopener noreferrer">Sunucu kaynak kodu (AGPL-3.0)</a> ·
  <a href="https://www.gnu.org/licenses/agpl-3.0.html" rel="noopener noreferrer">AGPL-3.0 lisans metni</a></p>
  <p>Yorum içerikleri, yer verisi ve gizli bilgiler kaynak koduna dahil değildir. "Poseidon Astro" adı, logosu ve görselleri
  AGPL-3.0 lisansına dahil değildir; tüm hakları saklıdır.</p>
  <p>İletişim: destek@poseidonastro.com</p>
</main>
</body>
</html>`;

export function registerSourceCodePage(app: FastifyInstance): void {
  app.get('/kaynak-kodu', async (_request, reply) =>
    reply.header('content-security-policy', CSP).header('cache-control', 'public, max-age=300').type('text/html; charset=utf-8').send(SOURCE_CODE_HTML));
}
