import assert from 'node:assert/strict';
import { test } from 'node:test';

import Fastify from 'fastify';

import { registerSupportPage, SUPPORT_HTML } from './support-page.ts';

test('destek sayfası: iletişim e-postası, abonelik yönetimi, yasal bağlantılar; satır içi betik yok', async () => {
  const app = Fastify();
  registerSupportPage(app);
  const res = await app.inject({ method: 'GET', url: '/destek' });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'] as string, /text\/html/);
  assert.match(res.headers['content-security-policy'] as string, /default-src 'none'/);
  assert.match(res.body, /destek@poseidonastro\.com/);
  assert.match(res.body, /href="\/gizlilik"/);
  assert.match(res.body, /href="\/kosullar"/);
  assert.match(res.body, /href="\/hesap-silme"/);
  assert.doesNotMatch(SUPPORT_HTML, /<script>(?!\s*$)/i);
  assert.doesNotMatch(SUPPORT_HTML, /ders notu/i);
  await app.close();
});
