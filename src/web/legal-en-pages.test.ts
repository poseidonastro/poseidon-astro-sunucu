import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { EN_PRIVACY_SOURCE, EN_TERMS_SOURCE, privacyPolicyHtmlEn, publishedEnLines, termsPageHtmlEn } from './legal-en-pages.ts';
import { privacyPolicyHtml } from './privacy-policy-page.ts';
import { SUPPORT_HTML_EN } from './support-page.ts';
import { TERMS_SOURCE, termsPageHtml } from './terms-page.ts';

// Hukuki inceleme H20 (22.12.2026): İngilizce Koşullar ve Gizlilik sayfaları LEGAL_EN_PUBLISHED bayrağıyla kapalı hazırlanır.
const CONTACT = { address: 'Deneme Mah. Deneme Sk. No:9 Deneme/İL', phone: '0 (111) 222 33 44' };
const PAGES = ['/kosullar', '/kosullar?lang=en', '/gizlilik', '/gizlilik?lang=en'] as const;

function makeApp(db: Db, legalEnPublished?: boolean) {
  return buildApp({
    config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
    rateLimit: false,
    legalContact: CONTACT,
    ...(legalEnPublished === undefined ? {} : { legalEnPublished }),
    auth: {
      db,
      secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
      sessionTtlDays: 30,
      emailSender: { sendLoginCode: async () => {} },
      google: async () => { throw new Error('kullanılmıyor'); },
      apple: async () => { throw new Error('kullanılmıyor'); },
      now: () => new Date('2026-12-22T10:00:00Z'),
    },
  });
}

describe('İngilizce yasal sayfalar (H20, LEGAL_EN_PUBLISHED)', () => {
  let db: Db;
  const turkishTerms = termsPageHtml(readFileSync(TERMS_SOURCE, 'utf8'));
  const turkishPrivacy = privacyPolicyHtml(CONTACT);

  before(async () => { db = await createTestDb(); });
  after(async () => { await db.close(); });

  it('ortam değişkeni: varsayılan false; yalnız "true" açar', () => {
    const env = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' };
    assert.equal(loadConfig(env).LEGAL_EN_PUBLISHED, false);
    assert.equal(loadConfig({ ...env, LEGAL_EN_PUBLISHED: '' }).LEGAL_EN_PUBLISHED, false);
    assert.equal(loadConfig({ ...env, LEGAL_EN_PUBLISHED: 'false' }).LEGAL_EN_PUBLISHED, false);
    assert.equal(loadConfig({ ...env, LEGAL_EN_PUBLISHED: 'true' }).LEGAL_EN_PUBLISHED, true);
  });

  for (const flag of [undefined, false] as const) {
    it(`bayrak kapalı (${String(flag)}): /kosullar ve /gizlilik bugünkü Türkçe sayfayı aynen döner; ?lang=en yok sayılır`, async () => {
      const app = makeApp(db, flag);
      try {
        await app.ready();
        for (const url of PAGES) {
          const r = await app.inject({ method: 'GET', url });
          assert.equal(r.statusCode, 200, url);
          assert.equal(r.body, url.startsWith('/kosullar') ? turkishTerms : turkishPrivacy, url);
          assert.equal(r.headers['content-language'], undefined, url);
          assert.equal(r.headers['cache-control'], 'public, max-age=300');
        }
      } finally { await app.close(); }
    });
  }

  it('bayrak açık: ?lang=en İngilizce metni, dil verilmezse aynı Türkçe sayfayı döner', async () => {
    const app = makeApp(db, true);
    try {
      await app.ready();
      const tr = await app.inject({ method: 'GET', url: '/kosullar' });
      assert.equal(tr.body, turkishTerms);
      assert.equal(tr.headers['content-language'], 'tr');
      assert.equal((await app.inject({ method: 'GET', url: '/gizlilik' })).body, turkishPrivacy);

      const terms = await app.inject({ method: 'GET', url: '/kosullar?lang=en' });
      assert.equal(terms.statusCode, 200);
      assert.equal(terms.headers['content-language'], 'en');
      assert.match(terms.headers['content-security-policy'] as string, /default-src 'none'/);
      assert.equal(terms.body, termsPageHtmlEn());
      assert.match(terms.body, /<html lang="en">/);
      assert.match(terms.body, /<h1>Poseidon Astro · Terms of Use and Subscription Agreement<\/h1>/);
      assert.ok(terms.body.includes('Amounts to be refunded are refunded within the periods required by applicable law.'));
      assert.doesNotMatch(terms.body, /\b15[- ]days?\b|fifteen/i);
      // v5 (26.12.2026): aylık plan 3 gün, 6 aylık ve yıllık 7 gün deneme.
      assert.ok(terms.body.includes('Where offered, eligible Users may take advantage of a 3-day free trial for Monthly Premium and a 7-day free trial for 6 Months and Yearly Premium.'));
      assert.ok(terms.body.includes('The fee is charged at the end of the trial period of the selected plan.'));
      assert.doesNotMatch(terms.body, /Monthly, 6 Months, and Yearly Premium, eligible Users may take advantage of a 7-day/);
      assert.ok(terms.body.includes('Where required by applicable law, Poseidon Astro will assist with or fulfill statutory requests.'));

      const privacy = await app.inject({ method: 'GET', url: '/gizlilik?lang=en' });
      assert.equal(privacy.statusCode, 200);
      assert.equal(privacy.body, privacyPolicyHtmlEn(CONTACT));
      assert.ok(privacy.body.includes(`Address: ${CONTACT.address} · Email: destek@poseidonastro.com`));
      assert.match(privacy.body, /<table>/);
      assert.match(privacy.body, /<strong>Soykan Eren AYDOĞAR<\/strong>/);
      assert.match(privacy.body, /<p>Version: 9 · 24\.12\.2026<\/p>/);

      for (const body of [terms.body, privacy.body]) {
        assert.doesNotMatch(body, /<script/i);
        assert.doesNotMatch(body, /awaiting legal review|Notes for legal review|Translator|not yet published|`/i);
        assert.doesNotMatch(body, /Siraç|TUNÇEL|Attorney/, 'avukat imza bloğu yayımlanmaz');
        assert.doesNotMatch(body, /\[address/);
        assert.doesNotMatch(body, /\*\*/);
      }
    } finally { await app.close(); }
  });

  it('gövde: ilk "## " maddesinden başlar, inceleme notları ve imza bloğu atılır; iç not kalırsa hata', () => {
    for (const src of [EN_TERMS_SOURCE, EN_PRIVACY_SOURCE]) {
      const lines = publishedEnLines(readFileSync(src, 'utf8'));
      assert.ok(lines[0]!.startsWith('## '));
      assert.ok(!lines.includes('## Notes for legal review'));
      assert.notEqual(lines.at(-1)!.trim(), '---');
    }
    assert.throws(() => publishedEnLines('## 1. A\n\n> **English text — awaiting legal review; not yet published.**\n'));
    assert.throws(() => publishedEnLines('no heading'));
  });
  it('avukat cevabı m.13: İngilizce hesap silme ve destek sayfaları yalnız bayrak açıkken; kapalıyken Türkçe sayfa aynen', async () => {
    const off = makeApp(db, false);
    const on = makeApp(db, true);
    try {
      await off.ready();
      await on.ready();
      for (const url of ['/hesap-silme', '/destek']) {
        const tr = (await off.inject({ method: 'GET', url })).body;
        assert.match(tr, /<html lang="tr">/, url);
        assert.equal((await off.inject({ method: 'GET', url: `${url}?lang=en` })).body, tr, `${url}: bayrak kapalı, ?lang=en yok sayılır`);
        assert.equal((await on.inject({ method: 'GET', url })).body, tr, `${url}: dil verilmezse Türkçe sayfa`);
        const en = (await on.inject({ method: 'GET', url: `${url}?lang=en` })).body;
        assert.match(en, /<html lang="en">/, url);
        assert.doesNotMatch(en, /permanently|kalıcı/i, url);
      }
      const del = (await on.inject({ method: 'GET', url: '/hesap-silme?lang=en' })).body;
      assert.match(del, /<h1>Poseidon Astro · Account deletion<\/h1>/);
      assert.match(del, /<script src="\/hesap-silme\.en\.js"><\/script>/);
      const js = await on.inject({ method: 'GET', url: '/hesap-silme.en.js' });
      assert.equal(js.statusCode, 200);
      assert.match(js.headers['content-type'] as string, /javascript/);
      const sup = (await on.inject({ method: 'GET', url: '/destek?lang=en' })).body;
      assert.match(sup, /<title>Poseidon Astro · Support and Contact<\/title>/);
      assert.match(sup, /href="\/kosullar\?lang=en"/);
      assert.match(sup, /href="\/gizlilik\?lang=en"/);
      assert.equal(sup, SUPPORT_HTML_EN);
    } finally {
      await off.close();
      await on.close();
    }
  });

  it('hesap-silme.en.md taslağı sunulan İngilizce sayfa ve betikle kelimesi kelimesine aynı; "permanently" yok', async () => {
    const on = makeApp(db, true);
    try {
      await on.ready();
      const visible = (await on.inject({ method: 'GET', url: '/hesap-silme?lang=en' })).body
        .replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
      const js = (await on.inject({ method: 'GET', url: '/hesap-silme.en.js' })).body;
      const md = readFileSync(new URL('../../content/hukuk/en/hesap-silme.en.md', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
      assert.doesNotMatch(md.slice(md.indexOf('# Poseidon'), md.indexOf('## Notes for legal review')), /permanent/i);
      const body = md.slice(md.indexOf('# Poseidon'), md.indexOf('## Status messages')).split('\n').map((l) => l.trim()).filter((l) => l && l !== '---');
      for (const line of body) {
        const text = line.replace(/^#+ /, '').replace(/^- (Field label|Button): /, '').replace(/^- /, '').replace(/\*\*/g, '');
        assert.ok(visible.includes(text), text);
      }
      const rows = md.slice(md.indexOf('## Status messages'), md.indexOf('## Notes for legal review')).split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Situation'));
      assert.equal(rows.length, 11);
      for (const row of rows) {
        const message = row.split(' | ')[1]!.replace(/ \|$/, '');
        assert.ok(js.includes(JSON.stringify(message)) || js.includes(message), message);
      }
    } finally { await on.close(); }
  });

  it('avukat cevabı m.13: /hesap-silme.en.js yalnız bayrak açıkken vardır; kapalıyken 404, Türkçe betik her iki durumda 200', async () => {
    const off = makeApp(db, false);
    const unset = makeApp(db);
    const on = makeApp(db, true);
    try {
      for (const a of [off, unset, on]) await a.ready();
      for (const a of [off, unset]) {
        assert.equal((await a.inject({ method: 'GET', url: '/hesap-silme.en.js' })).statusCode, 404);
        assert.equal((await a.inject({ method: 'GET', url: '/hesap-silme.js' })).statusCode, 200);
        assert.doesNotMatch((await a.inject({ method: 'GET', url: '/hesap-silme?lang=en' })).body, /hesap-silme\.en\.js/);
      }
      assert.equal((await on.inject({ method: 'GET', url: '/hesap-silme.en.js' })).statusCode, 200);
    } finally {
      await off.close();
      await unset.close();
      await on.close();
    }
  });
});
