import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import Fastify from 'fastify';

import { registerSourceCodePage, SOURCE_CODE_HTML, SOURCE_CODE_URL } from './source-code-page.ts';

describe('K5 · AGPL-3.0 §13 kaynak kodu sayfası', () => {
  it('GET /kaynak-kodu: Türkçe sayfa, yayın deposu ve lisans bağlantısı, betiksiz CSP, marka notu', async () => {
    const app = Fastify();
    registerSourceCodePage(app);
    const res = await app.inject({ method: 'GET', url: '/kaynak-kodu' });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-type']), /text\/html/);
    assert.match(String(res.headers['content-security-policy']), /default-src 'none'/);
    assert.ok(res.body.includes(SOURCE_CODE_URL));
    assert.match(res.body, /AGPL-3\.0/);
    assert.match(res.body, /Astrodienst/);
    assert.match(res.body, /lisansına dahil değildir/);
    assert.ok(!/<script/i.test(SOURCE_CODE_HTML));
    await app.close();
  });
});
