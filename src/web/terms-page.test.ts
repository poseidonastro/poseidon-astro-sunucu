import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { TERMS_OLDER, TERMS_PREVIOUS, TERMS_V3, TERMS_VERSION } from '../privacy/terms.ts';
import { escapeHtml, publishedTermsLines, TERMS_SOURCE, termsToHtml } from './terms-page.ts';
import { termsPlainText } from '../billing/contract-copy.ts';

/** HTML'den görünür metni çıkarır (etiketler boşluk, varlıklar karakter olur). */
const visibleText = (html: string) =>
  html
    .replace(/<br>\n?/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const V4_SOURCE = new URL('../../content/hukuk/kullanim-kosullari-2026-12-22-v4.md', import.meta.url);

describe('Kullanım koşulları sayfası (GET /kosullar)', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  const NOW = new Date('2026-11-29T10:00:00Z');

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    await db.exec('delete from users; delete from deletion_log;');
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'kosul@x.co', email: 'kosul@x.co', emailVerified: true });
    token = await createSession(db, u.userId, NOW, 30);
  });

  it('imaja giren kopya, avukat imzalı metnin (docs/hukuk) bayt bayt aynısıdır', () => {
    const docs = readFileSync(new URL('../../../docs/hukuk/kullanim-kosullari-2026-12-26-v5.md', import.meta.url));
    assert.ok(readFileSync(TERMS_SOURCE).equals(docs), 'backend/content/hukuk kopyası docs/hukuk ile aynı olmalı');
  });

  it('oturumsuz açılır: 200, başlık, sürüm, betiksiz CSP', async () => {
    const res = await app.inject({ method: 'GET', url: '/kosullar' });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /^text\/html; charset=utf-8/);
    const csp = res.headers['content-security-policy'] as string;
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /script-src/);
    assert.match(res.body, /<title>Poseidon Astro · Kullanım Koşulları ve Abonelik Sözleşmesi<\/title>/);
    assert.match(res.body, /<h1>Poseidon Astro · Kullanım Koşulları ve Abonelik Sözleşmesi<\/h1>/);
    assert.equal(TERMS_VERSION, 'kosullar-2026-12-26-v5');
    assert.match(res.body, /Sürüm: 5</);
    assert.doesNotMatch(res.body, /<script/);
  });

  it('metin birebir (v5): 16 madde, sağlayıcı bilgileri, örnek cümleler, imza; aktarım notları yayımlanmaz', async () => {
    const res = await app.inject({ method: 'GET', url: '/kosullar' });
    const text = visibleText(res.body);
    assert.equal((res.body.match(/<h2>/g) ?? []).length, 16);
    assert.match(res.body, /<h2>1\. Taraflar ve sözleşmenin kapsamı<\/h2>/);
    assert.match(res.body, /<h2>16\. Uygulanacak hukuk, uyuşmazlıklar ve iletişim<\/h2>/);
    for (const sentence of [
      'İşbu Kullanım Koşulları ve Abonelik Sözleşmesi ("Sözleşme"), Poseidon Astro mobil uygulamasının ("Uygulama") sağlayıcısı ile Uygulamayı kullanan gerçek kişi ("Kullanıcı") arasındaki ilişkiyi düzenler.',
      'Sağlayıcı / geliştirici: Soykan Eren AYDOĞAR',
      'Uygulama 18 yaşını doldurmuş, sözleşme kurma ehliyetine sahip kişilere yöneliktir.',
      'Ücretsiz üyelikte toplam 5, Premium üyelikte toplam 20 doğum profili oluşturulabilir; varsa ana kişisel profil bu sayıya dahildir.',
      'Uygulamada ilgili mağazaya yönlendiren "Üyeliğimi yönet" bağlantısı ve uygun satın alımlar için geri yükleme işlevi sunulur.',
      "Türkiye'de uygulanabilir abonelik mevzuatı uyarınca fesih en geç 7 gün içinde yerine getirilir; kanunen daha kısa süre varsa o süre esas alınır.",
      'Apple için https://reportaproblem.apple.com/ ve Google Play için https://support.google.com/googleplay/ bağlantıları kullanılabilir.',
      'Bir hükmün geçersizliği, diğer hükümlerin geçerliliğini kendiliğinden etkilemez; geçersiz hüküm yerine ilgili emredici hukuk kuralı uygulanır.',
    ]) assert.ok(text.includes(sentence), `sayfada yok: ${sentence}`);
    // Kullanıcı kararı (02.12.2026): avukat imza bloğu (ad + "Avukat") yayımlanmaz; imzalı kaynak dosyada kalır.
    // Ad bu dosyaya yazılmaz (AGPL yayınına testler girer, content/ girmez): imzalı kaynaktaki "Avukat" satırından önceki satırdan okunur.
    const source = readFileSync(TERMS_SOURCE, 'utf8');
    assert.match(source, /\nAvukat\s*$/, 'imzalı kaynak dosya değişmemeli');
    const srcLines = source.trimEnd().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const signer = srcLines[srcLines.length - 2]!.replace(/[*_]/g, '').trim();
    assert.ok(signer.length > 5);
    assert.ok(!text.includes(signer), 'imza sahibinin adı sayfada yok');
    assert.doesNotMatch(text, /\nAvukat\s*$/);
    assert.ok(!termsPlainText().includes(signer), 'sözleşme kopyası e-postasında da yok');
    assert.doesNotMatch(termsPlainText(), /\nAvukat$/);
    assert.match(res.body, /<a href="https:\/\/reportaproblem\.apple\.com\/" rel="noopener noreferrer">/);
    assert.doesNotMatch(text, /avukat imzalı metin|Bu dosya metnin birebir aktarımıdır|docs\/denetim/);
  });

  it('v4 (avukat cevabı m.2, 22.12.2026): §9 iade süresi avukatın cümlesiyle; sabit "15 gün" iade taahhüdü yok', async () => {
    const text = visibleText((await app.inject({ method: 'GET', url: '/kosullar' })).body);
    const lawyer = 'İadesi gereken tutarlar, yürürlükteki mevzuatta öngörülen süreler içerisinde iade edilir.';
    assert.ok(text.includes(lawyer), 'avukat cümlesi sayfada yok');
    assert.ok(text.includes(`Kanuni cayma halinde bedel mevzuatta öngörülen süre ve yöntemle iade edilir. ${lawyer}`), '§9 paragrafında yerinde');
    assert.doesNotMatch(text, /15 gün/);
    assert.doesNotMatch(termsPlainText(), /15 gün/, 'sözleşme kopyası e-postasında da yok');
    // v3 ile v4 arasında yalnız bu cümle (ve yayımlanmayan aktarım notu) farklıdır.
    const v3 = publishedTermsLines(readFileSync(new URL('../../content/hukuk/kullanim-kosullari-2026-11-29-v3.md', import.meta.url), 'utf8')).join('\n');
    const old = 'Abonelik feshi halinde iadesi gereken sunulmamış hizmet bedeli, uygulanabilir mevzuat uyarınca en geç 15 gün içinde iade edilir.';
    assert.equal(v3.replace(old, lawyer), publishedTermsLines(readFileSync(V4_SOURCE, 'utf8')).join('\n'));
  });

  it('v5 (K-DENEME-1, 26.12.2026): §7 deneme süresi aylık 3 gün, 6 aylık ve yıllık 7 gün; v4 ile yalnız bu cümleler farklı', async () => {
    const text = visibleText((await app.inject({ method: 'GET', url: '/kosullar' })).body);
    const trial = 'Sunulması halinde, uygun Kullanıcılar Aylık Premium için 3 günlük, 6 Aylık ve Yıllık Premium için 7 günlük ücretsiz denemeden yararlanabilir.';
    const charge = 'Ücret, seçilen planın deneme süresinin sonunda tahsil edilir.';
    assert.ok(text.includes(trial), 'yeni deneme cümlesi sayfada yok');
    assert.ok(text.includes(charge), 'ücret cümlesi sayfada yok');
    assert.doesNotMatch(text, /Aylık, 6 Aylık ve Yıllık Premium için sunulması halinde/);
    assert.ok(termsPlainText().includes(trial), 'sözleşme kopyası e-postası yeni metni taşır');
    const v4 = publishedTermsLines(readFileSync(V4_SOURCE, 'utf8')).join('\n');
    const eski = 'Aylık, 6 Aylık ve Yıllık Premium için sunulması halinde, uygun Kullanıcılar 7 günlük ücretsiz denemeden yararlanabilir. Denemenin uygunluk koşulları, bitişi ve sonrasında uygulanacak ücret, satın alma ekranında belirtilir.';
    const yeni = `${trial} Denemenin uygunluk koşulları, bitişi ve sonrasında uygulanacak ücret, satın alma ekranında belirtilir. ${charge}`;
    assert.ok(v4.includes(eski));
    assert.equal(v4.replace(eski, yeni), publishedTermsLines(readFileSync(TERMS_SOURCE, 'utf8')).join('\n'));
  });

  it('kaynak metindeki her paragraf sayfada aynen yer alır (tek harf kaybı yok)', async () => {
    const body = publishedTermsLines(readFileSync(TERMS_SOURCE, 'utf8')).join('\n');
    const text = visibleText((await app.inject({ method: 'GET', url: '/kosullar' })).body);
    const blocks = body.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    assert.ok(blocks.length > 50);
    for (const block of blocks) {
      const plain = block.replace(/^## /, '');
      assert.ok(text.includes(plain), `sayfada yok: ${plain.slice(0, 80)}`);
    }
  });

  it('HTML kaçışı: metne giren etiket ve tırnaklar çalıştırılmaz', () => {
    const html = termsToHtml('## 1. <script>alert(1)</script>\n\nMetin "x" & <img src=x onerror=alert(1)> https://ornek.com/a"b\n\n- madde <b>');
    assert.doesNotMatch(html, /<script|<img|<b>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /&quot;x&quot; &amp; &lt;img/);
    assert.match(html, /<li>madde &lt;b&gt;<\/li>/);
    assert.equal(escapeHtml(`<'">&`), '&lt;&#39;&quot;&gt;&amp;');
  });

  describe('onay (§2): GET /v1/me ve POST /v1/me/kosullar-onayi', () => {
    const auth = () => ({ authorization: `Bearer ${token}` });
    const me = async () => (await app.inject({ method: 'GET', url: '/v1/me', headers: auth() })).json();
    const accept = (payload: object) => app.inject({ method: 'POST', url: '/v1/me/kosullar-onayi', headers: auth(), payload });

    it('yeni hesapta kabul edilen sürüm yok; yürürlükteki sürüm bildirilir', async () => {
      const r = await me();
      assert.equal(r.termsVersion, null);
      assert.equal(r.currentTermsVersion, TERMS_VERSION);
    });

    it('yürürlükteki sürüm kabul edilir ve ispat satırı olarak kaydedilir; her onay yeni satırdır', async () => {
      const res = await accept({ surum: TERMS_VERSION });
      assert.equal(res.statusCode, 201);
      assert.deepEqual(res.json(), { termsVersion: TERMS_VERSION, currentTermsVersion: TERMS_VERSION });
      assert.equal((await me()).termsVersion, TERMS_VERSION);
      assert.equal((await accept({ surum: TERMS_VERSION })).statusCode, 201);
      const { rows } = await db.query<{ n: string }>(`select count(*) as n from consents where kind = 'terms_of_use' and document_version = $1`, [TERMS_VERSION]);
      assert.equal(Number(rows[0]!.n), 2);
    });

    it('eski/bilinmeyen sürüm 409, eksik gövde 400, oturumsuz 401; genel onay uç noktası koşul onayı yazamaz', async () => {
      const stale = await accept({ surum: 'kosullar-2020-01-01' });
      assert.equal(stale.statusCode, 409);
      assert.equal(stale.json().currentTermsVersion, TERMS_VERSION);
      assert.equal((await accept({})).statusCode, 400);
      assert.equal((await app.inject({ method: 'POST', url: '/v1/me/kosullar-onayi', payload: { surum: TERMS_VERSION } })).statusCode, 401);
      const generic = await app.inject({ method: 'POST', url: '/v1/me/consents', headers: auth(), payload: { kind: 'terms_of_use', documentVersion: TERMS_VERSION, granted: true } });
      assert.equal(generic.statusCode, 400);
      assert.equal((await me()).termsVersion, null);
    });

    it('v4 önceki sürüm olarak tanınır: v4 onayı kayıtta kalır, güncel sayılmaz (yeniden onay istenir), v4 ile yeni onay 409', async () => {
      assert.equal(TERMS_PREVIOUS, 'kosullar-2026-12-22-v4');
      assert.equal(TERMS_V3, 'kosullar-2026-11-29-v3');
      assert.deepEqual([...TERMS_OLDER], [TERMS_PREVIOUS, TERMS_V3]);
      assert.ok(!TERMS_OLDER.includes(TERMS_VERSION));
      const { rows: [u] } = await db.query<{ id: string }>(`select id from users limit 1`);
      // v3 onayı v4 yürürlüğe girmeden önce verilmiştir (NOW'dan önce).
      await db.query(`insert into consents (user_id, kind, document_version, granted, created_at) values ($1, 'terms_of_use', $2, true, $3)`, [u!.id, TERMS_PREVIOUS, new Date(NOW.getTime() - 86_400_000)]);
      const r = await me();
      assert.equal(r.termsVersion, TERMS_PREVIOUS);
      assert.equal(r.currentTermsVersion, TERMS_VERSION);
      assert.notEqual(r.termsVersion, r.currentTermsVersion, 'mobil TermsGate yeniden onay ekranını gösterir');
      const stale = await accept({ surum: TERMS_PREVIOUS });
      assert.equal(stale.statusCode, 409);
      assert.equal(stale.json().error, 'TERMS_VERSION_MISMATCH');
      assert.equal((await accept({ surum: TERMS_VERSION })).statusCode, 201);
      assert.equal((await me()).termsVersion, TERMS_VERSION);
    });

    it('hesap silinince koşul onayı ispat kaydına (consent_proofs) taşınır', async () => {
      await accept({ surum: TERMS_VERSION });
      const del = await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth(), payload: { confirm: 'HESABIMI SIL' } });
      assert.equal(del.statusCode, 204);
      const { rows } = await db.query<{ kind: string; document_version: string }>(`select kind, document_version from consent_proofs where kind = 'terms_of_use'`);
      assert.deepEqual(rows.map((r) => [r.kind, r.document_version]), [['terms_of_use', TERMS_VERSION]]);
    });
  });
});
