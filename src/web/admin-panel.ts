import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FastifyInstance, FastifyReply } from 'fastify';

/**
 * Rektifikasyon Yönetimi web paneli (talimat §35: bilgisayar ve mobil tarayıcıdan erişilebilen güvenli panel).
 * Statik sayfa + kendi betiği; veri yalnız kimlik doğrulamalı /v1/admin uçlarından. Sayfaya özel içerik güvenliği politikası:
 * yalnız kendi betiği ve stili, yalnız aynı kökene istek; PDF önizleme için yalnız blob: çerçevesi. Arama motorlarına kapalı.
 */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; frame-src 'self' blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'yonetim');
const FILES = {
  html: readFileSync(join(DIR, 'index.html'), 'utf8'),
  css: readFileSync(join(DIR, 'app.css'), 'utf8'),
  js: readFileSync(join(DIR, 'app.js'), 'utf8'),
};

function send(reply: FastifyReply, type: string, body: string): FastifyReply {
  return reply.header('content-security-policy', CSP).header('cache-control', 'no-store').header('x-robots-tag', 'noindex, nofollow')
    .header('referrer-policy', 'no-referrer').type(type).send(body);
}

export function registerAdminPanel(app: FastifyInstance): void {
  app.get('/yonetim', async (_request, reply) => send(reply, 'text/html; charset=utf-8', FILES.html));
  app.get('/yonetim/', async (_request, reply) => send(reply, 'text/html; charset=utf-8', FILES.html));
  app.get('/yonetim/app.css', async (_request, reply) => send(reply, 'text/css; charset=utf-8', FILES.css));
  app.get('/yonetim/app.js', async (_request, reply) => send(reply, 'text/javascript; charset=utf-8', FILES.js));
}
