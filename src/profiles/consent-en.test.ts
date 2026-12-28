import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { loadMigrations, migrate } from '../db/migrate.ts';
import { createTestDb, markRelatedPending } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { versionLocale } from '../privacy/consents.ts';
import { LEGAL_NAME } from '../privacy/legal-contact.ts';
import { consentPageHtml, RELATED_CONSENT_VERSION } from './consent.ts';

// K7 (22.12.2026): yakın profili onay sayfasının İngilizcesi. Bağlantı oluşturan hesabın dilinde saklanır; ?dil seçimi geçersiz
// kılar; İngilizce rıza "-en1" sürümüyle kaydedilir; Türkçe sayfa bayt bayt değişmez.

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const now = new Date(Date.UTC(2026, 11, 1, 10, 0));
const PLACE = { birthPlaceName: 'İstanbul, Türkiye', latitude: 41.01, longitude: 28.97, timeZone: 'Europe/Istanbul' };
const MOM = { subject: 'other', declarationVersion: 'taslak-3', label: 'Annem <b>', birthDate: '03.02.1965', birthTime: '08:10', birthTimeAccuracy: 'exact', ...PLACE };

// Türkçe çıktıların SHA-256 özetleri. K7 öncesi koddan (7734dd61) alınmıştı; avukat cevabıyla (22.12.2026, m.4–6 ve kullanıcı
// kararı 1: maskeli e-posta yerine Poseidon Astro kullanıcı kodu) Türkçe metin bilerek değişti, özetler o metinden yeniden alındı.
// Yalnız "invalid" (geçersiz bağlantı) sayfası değişmedi. Metnin kendisi aşağıdaki içerik kontrolleriyle de doğrulanır.
const P = { id: '1', label: 'Annem <b>', birth_date: '1965-02-03', birth_time: '08:10', birth_time_accuracy: 'exact', birth_place_name: 'İstanbul, Türkiye', reference_code: 'YR-ABCD2345', owner_code: 'PA-ABCD2345' };
/** Kayıtta rastgele üretilen kodlar özetten önce sabitlenir. */
const fixCodes = (html: string) => html.replace(/YR-[2-9A-HJKMNP-TV-Z]{8}/g, 'YR-XXXXXXXX').replace(/PA-[2-9A-HJKMNP-TV-Z]{8}/g, 'PA-XXXXXXXX');
const TOK = 'A'.repeat(43);
const TR_GOLDEN = {
  page: 'b7e3ac3c9aa92a8e3e55620651fd38b533fddb4ac84e62173acf4aaf16bff461',
  pageErr: 'ca3d9f10bdf4d9c96432f8a4ad48ec85343ac954b02279352ac8963e499c47bf',
  pageNoTime: '1ddc106cf32508f21f8488494a8698569837502687cd3467d304b275a8c2ef9f',
  invalid: '706ba132daf8a20c175a3a24ad574ddb5a8498178ec8d857b4151e1626d1ad64',
  ret: '34c15b44f7a414749e7bd84f584dde0a2349d983d88dab231cdc9f93b069aa72',
  ok: '84c4c5879d1507e757beef153de2e3f6f1591263723bc7cd1bc653beddc1790f',
  livePage: '4e7145779e6ae1837f03d4ea53e3b79fa0b0981adb538685e50665805787eef5',
};

describe('K7 · yakın profili onay sayfası İngilizce', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let appEnLegal: ReturnType<typeof buildApp>;
  let seq = 0;

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    const auth = {
      db, now: () => now, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
      emailSender: { sendLoginCode: async () => {} },
      google: async () => { throw new Error('kullanılmıyor'); }, apple: async () => { throw new Error('kullanılmıyor'); },
    };
    app = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth });
    appEnLegal = buildApp({ config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false, auth, legalEnPublished: true });
    await app.ready();
    await appEnLegal.ready();
  });
  after(async () => { await app.close(); await appEnLegal.close(); await db.close(); });

  /**
   * Her çağrıda yeni hesap (ücretsiz profil sınırına takılmasın) + yakın profili + onay bağlantısı; lang 'en' ise istekler
   * x-poseidon-lang: en ile yapılır. Dönen: profil kimliği, /onay/<anahtar> yolu, hesabın oturum başlığı.
   */
  const linkFor = async (lang: 'tr' | 'en') => {
    const email = `mehmet${++seq}@ornek.com`;
    const u = (await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true })).userId;
    const h = { authorization: `Bearer ${await createSession(db, u, now, 30)}` };
    const headers = lang === 'en' ? { ...h, 'x-poseidon-lang': 'en' } : h;
    const id = (await app.inject({ method: 'POST', url: '/v1/profiles', headers, payload: MOM })).json().id as string;
    // 28.12.2026'dan beri yeni yakın profili onay beklemez; sayfa yalnız eski bekleyen kayıtlar için var (migration 0054 öncesi).
    await markRelatedPending(db, id, now);
    const l = await app.inject({ method: 'POST', url: `/v1/profiles/${id}/onay-baglantisi`, headers });
    assert.equal(l.statusCode, 200);
    return { id, h, path: new URL(l.json().url as string).pathname };
  };
  const form = (path: string, body: string) => app.inject({ method: 'POST', url: path, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: body });
  const storedLang = async (path: string) => (await db.query<{ dil: string }>(
    "select l.dil from profile_consent_links l where l.token_hash = decode($1, 'hex')", [sha(path.slice('/onay/'.length))])).rows[0]?.dil;
  const versionOf = async (publicId: string) => (await db.query<{ consent_version: string }>(
    'select consent_version from birth_profiles where public_id = $1', [publicId])).rows[0]?.consent_version;

  it('Türkçe çıktı yalnız avukat cevabıyla değişti; özetler sabit (sayfa, hata, geçersiz bağlantı, ret, onay)', async () => {
    assert.equal(sha(consentPageHtml(P, TOK)), TR_GOLDEN.page);
    assert.equal(sha(consentPageHtml(P, TOK, 'Onay vermek için açık rıza kutusunu işaretleyin.')), TR_GOLDEN.pageErr);
    assert.equal(sha(consentPageHtml({ ...P, birth_time: null, birth_time_accuracy: 'unknown', birth_place_name: null }, TOK)), TR_GOLDEN.pageNoTime);
    assert.equal(sha((await app.inject({ method: 'GET', url: '/onay/kisa' })).body), TR_GOLDEN.invalid);
    const a = await linkFor('tr');
    assert.equal(await storedLang(a.path), 'tr');
    const page = await app.inject({ method: 'GET', url: a.path });
    assert.match(page.body, /<html lang="tr">/);
    // Kullanıcı kararı (K7): Türkçe bağlantıda da TR/EN seçici var; Türkçe metin değişmez, maskeli e-posta yok.
    assert.match(page.body, /<nav aria-label="Dil \/ Language"><p><strong lang="tr" aria-current="page">Türkçe<\/strong> · <a href="\/onay\/[^"]+\?dil=en"/);
    assert.match(page.body, /action="\/onay\/[^"]+\?dil=tr"/);
    assert.doesNotMatch(page.body, /•••/, 'Türkçe sayfada maskeli e-posta yok');
    const stripped = page.body.replace(/\n  <nav aria-label="Dil \/ Language">.*?<\/nav>/, '').replace(/\?dil=tr"/g, '"');
    assert.doesNotMatch(stripped, /English|dil=/, 'seçici satırı dışında Türkçe sayfa eskisiyle aynı yapıda');
    assert.match(page.body, /Bir Poseidon Astro kullanıcısı \(Poseidon Astro kullanıcı kodu: PA-[2-9A-HJKMNP-TV-Z]{8}\), sizin için bir doğum profili oluşturdu ve bu bağlantıyı size iletti\./);
    assert.match(page.body, /<strong>Başvuru referans kodunuz:<\/strong> YR-[2-9A-HJKMNP-TV-Z]{8}\./);
    assert.match(page.body, /<strong>Veri sorumlusu:<\/strong> Poseidon Astro \(destek@poseidonastro\.com\)/);
    assert.equal(sha(fixCodes(page.body).replace(/\/onay\/[^"?]+/g, '/onay/T')), TR_GOLDEN.livePage);
    assert.equal(sha(fixCodes((await form(a.path, 'karar=onay&riza=evet')).body)), TR_GOLDEN.ok);
    assert.equal(await versionOf(a.id), RELATED_CONSENT_VERSION);
    const b = await linkFor('tr');
    assert.equal(sha((await form(b.path, 'karar=ret')).body), TR_GOLDEN.ret);
  });

  it('İngilizce hesaptan oluşturulan bağlantı İngilizce açılır: kullanıcı kodu, veri sorumlusu, kategoriler, amaç, ret/geri alma hakkı', async () => {
    const { path } = await linkFor('en');
    assert.equal(await storedLang(path), 'en');
    const r = await app.inject({ method: 'GET', url: path });
    assert.equal(r.statusCode, 200);
    assert.match(r.headers['content-security-policy'] as string, /form-action 'self'/);
    const b = r.body;
    assert.match(b, /<html lang="en">/);
    assert.match(b, /<title>Poseidon Astro · Birth details consent<\/title>/);
    assert.match(b, /A Poseidon Astro user \(Poseidon Astro user code: PA-[2-9A-HJKMNP-TV-Z]{8}\) has created a birth profile for you/);
    assert.match(b, /<strong>Your application reference code:<\/strong> YR-[2-9A-HJKMNP-TV-Z]{8}\./);
    assert.doesNotMatch(b, /mehmet\d*@ornek\.com|•••/, 'e-posta (maskeli de olsa) gösterilmez');
    assert.ok(b.includes('<strong>Data controller:</strong> Poseidon Astro, destek@poseidonastro.com.'));
    assert.ok(!b.includes(LEGAL_NAME), 'kullanıcı kararı 4: /onay sayfasında veri sorumlusu "Poseidon Astro"');
    assert.match(b, /<strong>Personal data:<\/strong>/);
    assert.match(b, /<strong>Purpose:<\/strong>/);
    assert.match(b, /You are also free to refuse consent/);
    assert.match(b, /withdraw your consent at any time/);
    assert.match(b, /Annem &lt;b&gt;/);
    assert.match(b, /Date of birth: 3 February 1965/);
    assert.match(b, /Time of birth: 08:10 \(exact\)/);
    assert.match(b, /Contact: destek@poseidonastro\.com/);
    // Bayrak kapalı: İngilizce sayfa Türkçe Gizlilik Politikası'na bağlanır ve bunu söyler
    assert.match(b, /<a href="\/gizlilik" rel="noopener" hreflang="tr">Privacy Policy<\/a> \(currently available in Turkish\)/);
    assert.doesNotMatch(b, /Doğum|Onaylıyorum|KVKK m\./, 'Türkçe metin karışmaz');
    // Dil seçici ve form dili korur
    assert.match(b, /<strong lang="en" aria-current="page">English<\/strong>/);
    assert.ok(b.includes(`<a href="${path}?dil=tr" lang="tr" hreflang="tr">Türkçe</a>`));
    assert.ok(b.includes(`<form method="post" action="${path}?dil=en">`));
    // Bayrak açık: İngilizce Gizlilik Politikası
    const pub = await appEnLegal.inject({ method: 'GET', url: path });
    assert.match(pub.body, /<a href="\/gizlilik\?lang=en" rel="noopener" hreflang="en">Privacy Policy<\/a>\./);
    assert.doesNotMatch(pub.body, /currently available in Turkish/);
  });

  it('?dil seçimi iki yönde de saklanan dili geçersiz kılar', async () => {
    const en = await linkFor('en');
    const toTr = await app.inject({ method: 'GET', url: `${en.path}?dil=tr` });
    assert.match(toTr.body, /<html lang="tr">/);
    assert.match(toTr.body, /Aydınlatma \(KVKK m\.10\)/);
    assert.match(toTr.body, /<strong lang="tr" aria-current="page">Türkçe<\/strong>/);
    assert.ok(toTr.body.includes(`<a href="${en.path}?dil=en" lang="en" hreflang="en">English</a>`));
    assert.ok(toTr.body.includes(`action="${en.path}?dil=tr"`));
    assert.doesNotMatch(toTr.body, /•••/);
    const tr = await linkFor('tr');
    const toEn = await app.inject({ method: 'GET', url: `${tr.path}?dil=en` });
    assert.match(toEn.body, /<html lang="en">/);
    assert.match(toEn.body, /Information notice \(KVKK Article 10\)/);
    assert.ok(toEn.body.includes(`action="${tr.path}?dil=en"`));
    const bogus = await app.inject({ method: 'GET', url: `${en.path}?dil=de` });
    assert.match(bogus.body, /<html lang="en">/, 'tanınmayan dil: saklanan dil');
    // Türkçe sayfadan Türkçe onay: Türkçe sürüm
    assert.match((await form(`${en.path}?dil=tr`, 'karar=onay&riza=evet')).body, /açık rızanız kaydedildi/);
    assert.equal(await versionOf(en.id), RELATED_CONSENT_VERSION);
  });

  it('İngilizce onay -en1 sürümüyle kaydedilir; hata, ret ve geçersiz bağlantı sayfaları İngilizce', async () => {
    const a = await linkFor('en');
    const noBox = await form(`${a.path}?dil=en`, 'karar=onay');
    assert.equal(noBox.statusCode, 422);
    assert.match(noBox.body, /To give consent, tick the explicit consent box\./);
    assert.match(noBox.body, /<html lang="en">/);
    const ok = await form(`${a.path}?dil=en`, 'karar=onay&riza=evet');
    assert.equal(ok.statusCode, 200);
    assert.match(ok.body, /<html lang="en">/);
    assert.match(ok.body, /Thank you, your explicit consent has been recorded\./);
    const v = await versionOf(a.id);
    assert.equal(v, `${RELATED_CONSENT_VERSION}-en1`);
    assert.equal(versionLocale(v!), 'en');
    const used = await app.inject({ method: 'GET', url: `${a.path}?dil=en` });
    assert.equal(used.statusCode, 404);
    assert.match(used.body, /This link is invalid or has expired\./);
    const usedTr = await app.inject({ method: 'GET', url: `${a.path}?dil=tr` });
    assert.match(usedTr.body, /Bu bağlantı geçersiz ya da süresi dolmuş\./);
    assert.match(usedTr.body, /English<\/a>/);
    // Saklanan dil İngilizce, sorgu yok: form adresindeki ?dil olmadan da İngilizce sayılır
    const b = await linkFor('en');
    const ret = await form(b.path, 'karar=ret');
    assert.equal(ret.statusCode, 200);
    assert.match(ret.body, /You did not give consent\. The birth details entered for you have been removed from our active systems\./);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/profiles/${b.id}`, headers: b.h })).statusCode, 404);
  });

  it('migration 0049: var olan bağlantılar Türkçe; dil kısıtı · migration 0054: bekleyen profil aktifleşir, silinmez', async () => {
    const all = await loadMigrations();
    const idx = all.findIndex((m) => m.version === '0049');
    assert.ok(idx > 0);
    const pg = new PGlite();
    const mdb: Db = {
      query: async (sql, params = []) => ({ rows: (await pg.query(sql, params as unknown[])).rows as never[] }),
      exec: async (sql) => { await pg.exec(sql); },
      transaction: async (fn) => fn(mdb),
      close: async () => { await pg.close(); },
    };
    try {
      await migrate(mdb, all.slice(0, idx));
      const u = (await mdb.query<{ id: string }>("insert into users (email) values ('eski@x.co') returning id::text as id")).rows[0]!.id;
      const p = (await mdb.query<{ id: string }>(
        `insert into birth_profiles (user_id, subject, label, birth_date, birth_time_accuracy, consent_status, consent_pending_since, declaration_version, declared_at)
         values ($1, 'other', 'Annem', '1965-02-03', 'unknown', 'bekliyor', now(), 'taslak-3', now()) returning id::text as id`, [u])).rows[0]!.id;
      await mdb.query("insert into profile_consent_links (profile_id, token_hash, expires_at) values ($1, '\\x01', now() + interval '7 days')", [p]);
      const i54 = all.findIndex((m) => m.version === '0054');
      assert.ok(i54 > idx);
      await migrate(mdb, all.slice(0, i54));
      assert.deepEqual((await mdb.query<{ dil: string }>('select dil from profile_consent_links')).rows.map((r) => r.dil), ['tr']);
      await assert.rejects(mdb.query("update profile_consent_links set dil = 'de'"), /profile_consent_links_dil/);
      // 0054 (28.12.2026): bekleyen yakın profili silinmez, aktifleşir; artık işe yaramayan onay bağlantıları kaldırılır.
      await migrate(mdb, all);
      const row = (await mdb.query<{ consent_status: string; consent_pending_since: string | null; label: string }>(
        'select consent_status, consent_pending_since, label from birth_profiles where id = $1', [p])).rows[0]!;
      assert.deepEqual({ ...row }, { consent_status: 'gerekmez', consent_pending_since: null, label: 'Annem' });
      assert.equal((await mdb.query('select 1 from profile_consent_links')).rows.length, 0);
    } finally {
      await mdb.close();
    }
  });
});
