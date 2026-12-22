import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { FAQ_GROUPS } from '../support/content.ts';
import { FAQ_GROUPS_EN } from '../support/content-en.ts';
import { SUPPORT_HTML_EN } from './support-page.ts';
import { escapeHtml } from './terms-page.ts';

// Avukat cevabı m.13 (22.12.2026): İngilizce destek sayfası Türkçe SSS'nin tam çevirisidir (yalnız LEGAL_EN_PUBLISHED açıkken sunulur).
const DRAFT = readFileSync(new URL('../../content/hukuk/en/destek.en.md', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');

describe('İngilizce destek sayfası: Türkçe SSS ile aynı girdiler', () => {
  it('aynı gruplar, aynı sorular, aynı sıra ve aynı paragraf sayısı', () => {
    const shape = (groups: typeof FAQ_GROUPS) => groups.map((g) => ({ id: g.id, icon: g.icon, items: g.items.map((f) => ({ id: f.id, n: f.a.length })) }));
    assert.deepEqual(shape(FAQ_GROUPS_EN), shape(FAQ_GROUPS));
  });

  it('SSS metinleri destek.en.md taslağıyla kelimesi kelimesine aynı', () => {
    const lines = new Set(DRAFT.split('\n'));
    for (const g of FAQ_GROUPS_EN) {
      assert.ok(lines.has(`### ${g.title}`), g.title);
      for (const f of g.items) {
        assert.ok(lines.has(`**${f.q}**`), f.q);
        for (const a of f.a) assert.ok(lines.has(a), a.slice(0, 80));
      }
    }
  });

  it('sayfa: bütün sorular ve cevaplar, İngilizce belge bağlantıları, sayfadaki çapalar; betik ve iç biçim işareti yok', () => {
    for (const g of FAQ_GROUPS_EN) for (const f of g.items) assert.ok(SUPPORT_HTML_EN.includes(`<h3 id="${f.id}">${escapeHtml(f.q)}</h3>`), f.id);
    assert.match(SUPPORT_HTML_EN, /<a href="\/gizlilik\?lang=en">Privacy Policy<\/a>/);
    assert.match(SUPPORT_HTML_EN, /<a href="\/kosullar\?lang=en">Terms of Use<\/a>/);
    assert.match(SUPPORT_HTML_EN, /<a href="\/hesap-silme\?lang=en">account deletion page<\/a>/);
    assert.match(SUPPORT_HTML_EN, /<a href="https:\/\/reportaproblem\.apple\.com" rel="noopener noreferrer">/);
    assert.doesNotMatch(SUPPORT_HTML_EN, /href="\/(gizlilik|kosullar|hesap-silme)"/);
    for (const [, anchor] of SUPPORT_HTML_EN.matchAll(/href="#([\w-]+)"/g)) assert.ok(SUPPORT_HTML_EN.includes(`id="${anchor!}"`), anchor!);
    assert.match(SUPPORT_HTML_EN, /Yes, delete the profile/);
    assert.match(SUPPORT_HTML_EN, /removed from our active systems/);
    assert.doesNotMatch(SUPPORT_HTML_EN, /<script|\*\*|\]\(|permanently|kalıcı/i);
  });
});
