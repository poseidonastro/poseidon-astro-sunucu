/**
 * Günlük (log) kayıtlarında kişisel veri en aza indirilir (H-12 hazırlığında bulundu):
 * - Adresin sorgu kısmı yazılmaz: doğum yeri araması (?q=), tarih (?at=, ?date=), profil seçimi (?a=&b=) gibi
 *   kullanıcıya özgü değerler günlüğe düşmesin.
 * - Kimlik doğrulama başlığı ve gövde zaten yazılmaz (Fastify varsayılanı); soru metni hiçbir yerde saklanmaz.
 * - İstemci IP adresi güvenlik (kötüye kullanım, istek sınırı) için tutulur; saklama süresi barındırma ayarında sınırlanır.
 */
export function stripQuery(url: string | undefined): string {
  if (!url) return '';
  const i = url.indexOf('?');
  const path = i === -1 ? url : url.slice(0, i);
  // Yolda taşınan tek kullanımlık yetki belirteci (rektifikasyon kısa süreli belge bağlantısı) günlüğe yazılmaz (denetçi P1)
  return path.replace(/^(\/v1\/admin\/rectification\/files\/)[^/]+/, '$1***');
}

import type { FastifyRequest } from 'fastify';

type ReqLike = Pick<FastifyRequest, 'method' | 'url' | 'ip'>;

export const logSerializers = {
  req(req: ReqLike) {
    return { method: req.method, url: stripQuery(req.url), ip: req.ip };
  },
};
