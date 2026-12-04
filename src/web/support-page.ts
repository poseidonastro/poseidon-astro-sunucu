import type { FastifyInstance } from 'fastify';

import { registerSupportCenter, supportHtml } from '../support/page.ts';

/**
 * Destek sayfası (GET /destek; App Store "Destek URL'si"). 04.12.2026'dan beri Destek Merkezi (support/page.ts):
 * SSS, arama, destek talebi, abonelik yönetimi, hesap ve veri işlemleri, yasal bağlantılar.
 */
export const SUPPORT_HTML = supportHtml(2026);

export function registerSupportPage(app: FastifyInstance): void {
  registerSupportCenter(app);
}
