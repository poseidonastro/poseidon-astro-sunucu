import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { _resetLive } from './live.ts';
import { _resetPlatformCache } from '../auth/platform.ts';
import { InvalidIdTokenError } from '../auth/oidc.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { deleteAccount } from '../privacy/account-deletion.ts';
import { csvCell, ipAllowed, normalizeEmail } from './members.ts';

/** Yönetim paneli üye listesi ve silinen hesaplar (06.12.2026). Tüm adresler sahte (example.com). */
describe('yönetim: üye listesi ve silinen hesaplar', () => {
  let db: Db;
  const sent: Array<{ email: string; code: string }> = [];
  // İstanbul 06.12.2026 00:30 (UTC 05.12 21:30): UTC'ye göre "dün", İstanbul'a göre "bugün"
  let clock = new Date('2026-12-05T21:30:00Z');
  const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
  const ALLOWED = '203.0.113.7';
  let app: ReturnType<typeof buildApp>;

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: SECRET, sessionTtlDays: 30,
        emailSender: { sendLoginCode: async (email, code) => void sent.push({ email, code }) },
        google: async () => { throw new InvalidIdTokenError('kapalı'); },
        apple: async () => { throw new InvalidIdTokenError('kapalı'); },
        now: () => clock,
        adminEmails: ['yonetici@example.com'],
        adminIps: [ALLOWED, '198.51.100.0/24'],
      },
    });
    await app.ready();
  });
  after(async () => { await app.close(); await db.close(); });
  beforeEach(async () => {
    sent.length = 0;
    _resetPlatformCache();
    _resetLive();
    clock = new Date('2026-12-05T21:30:00Z');
    await db.exec('delete from admin_audit_log; delete from deletion_log; delete from entitlements; delete from auth_identities; delete from users; delete from email_login_codes; delete from email_login_events; delete from email_login_locks;');
  });

  async function login(email: string, platform?: string): Promise<string> {
    await app.inject({ method: 'POST', url: '/v1/auth/email/request', payload: { email }, headers: platform ? { 'x-poseidon-platform': platform } : {} });
    const res = await app.inject({ method: 'POST', url: '/v1/auth/email/verify', payload: { email, code: sent.at(-1)!.code }, headers: platform ? { 'x-poseidon-platform': platform } : {} });
    assert.equal(res.statusCode, 200);
    return res.json().token as string;
  }
  const setCreated = (email: string, at: string) => db.query('update users set created_at = $1 where email = $2', [new Date(at), email]);
  const uid = async (e: string) => (await db.query<{ id: string }>('select id::text as id from users where email = $1', [e])).rows[0]!.id;
  const req = (method: 'GET' | 'POST', url: string, token?: string, ip = ALLOWED, payload?: object) =>
    app.inject({ method, url, remoteAddress: ip, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  const audits = async () => (await db.query<{ action: string; filter: Record<string, unknown>; result_count: number | null; admin: string }>(
    'select action, filter, result_count, admin_user_id::text as admin from admin_audit_log order by id')).rows;

  async function seed() {
    const admin = await login('yonetici@example.com', 'ios');
    const other = await login('uye@example.com', 'android');
    await login('gizli123@privaterelay.appleid.com', 'ios');
    await login('eski@example.com');
    await setCreated('yonetici@example.com', '2026-11-01T10:00:00Z');
    await setCreated('uye@example.com', '2026-12-05T21:10:00Z'); // İstanbul 06.12 00:10 → bugün
    await setCreated('gizli123@privaterelay.appleid.com', '2026-12-05T20:50:00Z'); // İstanbul 05.12 23:50 → dün
    await setCreated('eski@example.com', '2026-10-01T10:00:00Z');
    await db.query("insert into auth_identities (user_id, provider, provider_subject, email) values ($1, 'apple', 'a-1', 'gizli123@privaterelay.appleid.com')", [await uid('gizli123@privaterelay.appleid.com')]);
    await db.query(
      `insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at, is_test, is_trial) values
        ($1, 'google_play', 'premium-aylik', 'r1', $2, $3, false, false)`,
      [await uid('uye@example.com'), new Date('2026-12-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')],
    );
    return { admin, other };
  }

  it('şu an aktif: son 5 dakikada istek yapanlar görünür, süresi geçen ve silinen düşer; yetki ve günlük kuralları geçerli', async () => {
    const { admin, other } = await seed();
    const url = '/v1/yonetim/canli';
    assert.equal((await req('GET', url)).statusCode, 401);
    assert.equal((await req('GET', url, other)).statusCode, 404);
    assert.equal((await req('GET', url, admin, '192.0.2.55')).statusCode, 403);
    _resetLive();
    await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: `Bearer ${other}`, 'x-poseidon-platform': 'android' } });
    clock = new Date(clock.getTime() + 60_000);
    const first = (await req('GET', url, admin)).json();
    assert.deepEqual(first.uyeler.map((x: { eposta: string; platform: string | null; siz: boolean }) => [x.eposta, x.platform, x.siz]),
      [['yonetici@example.com', null, true], ['uye@example.com', 'android', false]]);
    assert.equal((await req('GET', '/v1/yonetim/ozet', admin)).json().kullanicilar.suAnAktif, 2);
    await req('GET', url, admin);
    assert.deepEqual((await audits()).map((a) => [a.action, a.filter, a.result_count]), [['uye-liste', { canli: true }, 2]]); // yenileme ayrıca yazılmaz
    clock = new Date(clock.getTime() + 5 * 60_000); // üyenin son isteği 6 dk önce
    assert.deepEqual((await req('GET', url, admin)).json().uyeler.map((x: { eposta: string }) => x.eposta), ['yonetici@example.com']);
    assert.equal((await audits()).length, 2); // liste değişti
    await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: `Bearer ${other}` } });
    await deleteAccount(db, await uid('uye@example.com'), clock, SECRET);
    assert.equal((await req('GET', url, admin)).json().uyeler.length, 1);
    assert.equal((await req('GET', '/v1/yonetim/ozet', admin)).json().kullanicilar.suAnAktif, 1);
  });

  it('erişim: oturumsuz 401, yönetici olmayan 404, izinli olmayan IP 403; hiçbiri günlüğe yazılmaz', async () => {
    const { admin, other } = await seed();
    for (const url of ['/v1/yonetim/uyeler/ozet', '/v1/yonetim/uyeler', '/v1/yonetim/uyeler/csv', '/v1/yonetim/silinen']) {
      assert.equal((await req('GET', url)).statusCode, 401, url);
      assert.equal((await req('GET', url, other)).statusCode, 404, url);
      assert.equal((await req('GET', url, admin, '192.0.2.55')).statusCode, 403, url);
      assert.equal((await req('GET', url, admin, '::ffff:198.51.100.9')).statusCode, 200, url); // CIDR + IPv4 eşlenmiş
    }
    assert.equal((await req('POST', '/v1/yonetim/uyeler/kontrol', other, ALLOWED, { epostalar: ['uye@example.com'] })).statusCode, 404);
    assert.equal((await req('POST', '/v1/yonetim/uyeler/kontrol', admin, '192.0.2.55', { epostalar: ['uye@example.com'] })).statusCode, 403);
    assert.equal((await audits()).length, 4); // yalnız izinli 4 görüntüleme
  });

  it('izin listesi boşsa yönetici de giremez (kapalı varsayılan)', async () => {
    assert.equal(ipAllowed([], '127.0.0.1'), false);
    assert.equal(ipAllowed(['10.0.0.0/8'], '10.2.3.4'), true);
    assert.equal(ipAllowed(['10.0.0.0/8', 'bozuk', '1.2.3.4/99'], '11.0.0.1'), false);
    assert.equal(ipAllowed(['2001:db8::/32'], '2001:db8::1'), true);
    assert.equal(ipAllowed([ALLOWED], 'garbage'), false);
  });

  it('özet: "bugün" İstanbul saatine göre; bugünkü üyeler kanal ve giriş yöntemiyle; günlüğe yazılır', async () => {
    const { admin } = await seed();
    const res = await req('GET', '/v1/yonetim/uyeler/ozet', admin);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const o = res.json();
    assert.equal(o.bugun, 1); // UTC'de 05.12 olan 21:10 kaydı İstanbul'da 06.12
    assert.equal(o.son7Gun, 2);
    assert.equal(o.son30Gun, 2);
    assert.equal(o.toplam, 4);
    assert.deepEqual(o.bugunUyeler, [{ eposta: 'uye@example.com', kayit: '2026-12-05T21:10:00.000Z', kanal: 'android', giris: ['e-posta'], premium: true, paket: { urun: 'premium-aylik', deneme: false }, gizli: false }]);
    const a = await audits();
    assert.equal(a.length, 1);
    assert.equal(a[0]!.action, 'uye-ozet');
    assert.equal(a[0]!.admin, await uid('yonetici@example.com'));
  });

  it('liste: en yeni önce, 50\'lik sayfa, Premium, Apple gizli adres işareti; arama ve tarih aralığı; günlük', async () => {
    const { admin } = await seed();
    for (let i = 0; i < 52; i++) await login(`toplu${String(i).padStart(2, '0')}@example.com`);
    await db.query("update users set created_at = '2026-09-01T10:00:00Z'::timestamptz + (substring(email from 6 for 2)::int * interval '1 minute') where email like 'toplu%'");
    const p1 = (await req('GET', '/v1/yonetim/uyeler', admin)).json();
    assert.equal(p1.toplam, 56);
    assert.equal(p1.uyeler.length, 50);
    assert.equal(p1.uyeler[0].eposta, 'uye@example.com');
    assert.deepEqual(p1.uyeler[1], { eposta: 'gizli123@privaterelay.appleid.com', kayit: '2026-12-05T20:50:00.000Z', kanal: 'ios', giris: ['apple'], premium: false, paket: null, gizli: true });
    const p2 = (await req('GET', '/v1/yonetim/uyeler?sayfa=2', admin)).json();
    assert.equal(p2.uyeler.length, 6);
    assert.equal(p2.uyeler.at(-1).eposta, 'toplu00@example.com');

    const s = (await req('GET', '/v1/yonetim/uyeler?q=ESKI', admin)).json();
    assert.deepEqual(s.uyeler.map((u: { eposta: string }) => u.eposta), ['eski@example.com']);
    // LIKE joker karakterleri düz metin sayılır
    assert.equal((await req('GET', '/v1/yonetim/uyeler?q=%25', admin)).json().toplam, 0);
    const r = (await req('GET', '/v1/yonetim/uyeler?baslangic=2026-12-05&bitis=2026-12-06', admin)).json();
    assert.deepEqual(r.uyeler.map((u: { eposta: string }) => u.eposta), ['uye@example.com', 'gizli123@privaterelay.appleid.com']);
    assert.equal((await req('GET', '/v1/yonetim/uyeler?baslangic=06.12.2026', admin)).statusCode, 400);

    const a = await audits();
    assert.deepEqual(a.map((x) => x.action), ['uye-liste', 'uye-liste', 'uye-ara', 'uye-ara', 'uye-liste']);
    assert.deepEqual(a[2]!.filter, { arama: 'eski', sayfa: 1 });
    assert.deepEqual(a[4]!.filter, { baslangic: '2026-12-05', bitis: '2026-12-06', sayfa: 1 });
  });

  it('paket: aylık / 6 aylık / 1 yıllık / elle verilen; deneme işaretli; biten, iade, test ve yerini yenisine bırakan kayıt sayılmaz', async () => {
    const { admin } = await seed();
    const bas = new Date('2026-12-01T00:00:00Z');
    const son = new Date('2027-01-01T00:00:00Z');
    const ekle = async (e: string, source: string, product: string, ref: string | null, o: { son?: Date; deneme?: boolean; test?: boolean; iade?: boolean; eski?: boolean } = {}) =>
      db.query(
        `insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at, is_test, is_trial, revoked_at, superseded)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [await uid(e), source, product, ref, bas, o.son ?? son, o.test ?? false, o.deneme ?? false, o.iade ? bas : null, o.eski ?? false]);
    for (const k of ['alti', 'yil', 'elle', 'cift', 'biten', 'iade', 'test']) await login(`${k}@example.com`);
    await ekle('alti@example.com', 'app_store', 'premium-6aylik', 'p1');
    await ekle('yil@example.com', 'google_play', 'premium-aylik', 'p2', { eski: true, son: new Date('2028-01-01T00:00:00Z') });
    await ekle('yil@example.com', 'google_play', 'premium-yillik', 'p3', { deneme: true });
    await ekle('elle@example.com', 'manuel', 'premium-manuel', null);
    await ekle('cift@example.com', 'manuel', 'premium-manuel', null, { son: new Date('2028-01-01T00:00:00Z') });
    await ekle('cift@example.com', 'app_store', 'premium-yillik', 'p4');
    await ekle('biten@example.com', 'app_store', 'premium-aylik', 'p5', { son: new Date('2026-12-02T00:00:00Z') });
    await ekle('iade@example.com', 'app_store', 'premium-aylik', 'p6', { iade: true });
    await ekle('test@example.com', 'app_store', 'premium-aylik', 'p7', { test: true });
    const paket = async (k: string) => (await req('GET', `/v1/yonetim/uyeler?q=${k}@example.com`, admin)).json().uyeler
      .find((u: { eposta: string }) => u.eposta === `${k}@example.com`).paket;
    assert.deepEqual(await paket('uye'), { urun: 'premium-aylik', deneme: false });
    assert.deepEqual(await paket('alti'), { urun: 'premium-6aylik', deneme: false });
    assert.deepEqual(await paket('yil'), { urun: 'premium-yillik', deneme: true });
    assert.deepEqual(await paket('elle'), { urun: 'premium-manuel', deneme: false });
    assert.deepEqual(await paket('cift'), { urun: 'premium-yillik', deneme: false });
    for (const k of ['biten', 'iade', 'test']) assert.equal(await paket(k), null, k);
    assert.match((await req('GET', '/v1/yonetim/uyeler/csv?q=yil@', admin)).body, /,var,1 yıllık \(deneme\),hayır/);
  });

  it('CSV: aynı süzgeç, tarihli dosya adı, BOM, İstanbul saati, formül enjeksiyonu korunur; günlük', async () => {
    const { admin } = await seed();
    const res = await req('GET', '/v1/yonetim/uyeler/csv?baslangic=2026-12-05', admin);
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /text\/csv/);
    assert.equal(res.headers['content-disposition'], 'attachment; filename="uyeler-2026-12-06_2026-12-05_son.csv"');
    const lines = res.body.replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(lines[0], 'eposta,kayit_tarihi_tr,kanal,giris_yontemi,premium,paket,apple_gizli_adres');
    assert.equal(lines[1], 'uye@example.com,2026-12-06 00:10,Android,E-posta kodu,var,Aylık,hayır');
    assert.equal(lines[2], 'gizli123@privaterelay.appleid.com,2026-12-05 23:50,iOS,Apple,yok,,evet');
    assert.equal(lines.length, 3);
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(csvCell('+90'), "'+90");
    const a = await audits();
    assert.equal(a[0]!.action, 'uye-csv');
    assert.deepEqual(a[0]!.filter, { baslangic: '2026-12-05' });
    assert.equal(a[0]!.result_count, 2);
  });

  it('toplu kontrol + silinmiş mi: üye / silinmiş (tarih) / hiç üye olmamış; silinen adres hiçbir yanıtta geçmez', async () => {
    const { admin } = await seed();
    await login('gidecek@example.com', 'android');
    clock = new Date('2026-12-04T09:00:00Z');
    await deleteAccount(db, await uid('gidecek@example.com'), clock, SECRET);
    clock = new Date('2026-12-05T21:30:00Z');
    // Silinen hesabın e-postası hiçbir yerde açık metin olarak saklanmaz
    const dump = (await db.query<{ t: string }>("select row_to_json(d)::text as t from deletion_log d")).rows.map((r) => r.t).join('');
    assert.doesNotMatch(dump, /gidecek/);

    const input = ['  Uye@Example.com ', '<gidecek@example.com>', 'hic@example.com', 'adres-degil', 'uye@example.com'];
    const res = await req('POST', '/v1/yonetim/uyeler/kontrol', admin, ALLOWED, { epostalar: input });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json().sonuclar, [
      { durum: 'uye', kayit: '2026-12-05T21:10:00.000Z', oncekiSilinme: null },
      { durum: 'silinmis', silinme: '2026-12-04T09:00:00.000Z' },
      { durum: 'yok' },
      { durum: 'gecersiz' },
      { durum: 'uye', kayit: '2026-12-05T21:10:00.000Z', oncekiSilinme: null },
    ]);
    assert.doesNotMatch(res.body, /gidecek/);
    // Silinen hesap listede, aramada, CSV'de ve silinenler özetinde görünmez
    for (const url of ['/v1/yonetim/uyeler', '/v1/yonetim/uyeler?q=gidecek', '/v1/yonetim/uyeler/csv', '/v1/yonetim/uyeler/ozet', '/v1/yonetim/silinen']) {
      assert.doesNotMatch((await req('GET', url, admin)).body, /gidecek/, url);
    }
    assert.equal((await req('GET', '/v1/yonetim/uyeler?q=gidecek', admin)).json().toplam, 0);
    // Aynı adresle yeniden üye olan: üye + önceki silinme tarihi
    await login('gidecek@example.com', 'ios');
    const again = (await req('POST', '/v1/yonetim/uyeler/kontrol', admin, ALLOWED, { epostalar: ['gidecek@example.com'] })).json().sonuclar[0];
    assert.equal(again.durum, 'uye');
    assert.equal(again.oncekiSilinme, '2026-12-04T09:00:00.000Z');

    const k = (await audits()).find((x) => x.action === 'uye-kontrol')!;
    assert.deepEqual(k.filter, { adet: 5, uye: 2, silinmis: 1, yok: 1, gecersiz: 1 });
    assert.doesNotMatch(JSON.stringify(await audits()), /@/); // yapıştırılan adresler günlüğe yazılmaz
    assert.equal((await req('POST', '/v1/yonetim/uyeler/kontrol', admin, ALLOWED, { epostalar: Array(501).fill('a@b.co') })).statusCode, 400);
    assert.equal(normalizeEmail(' "A@B.Co", '), 'a@b.co');
  });

  it('silinen hesaplar: sayılar İstanbul gününe göre, neden (kullanıcı / hareketsizlik / bilinmiyor); özet değeri gösterilmez', async () => {
    const { admin } = await seed();
    await login('k1@example.com');
    await login('h1@example.com');
    await deleteAccount(db, await uid('k1@example.com'), new Date('2026-12-05T21:05:00Z'), SECRET); // İstanbul 06.12 → bugün
    await deleteAccount(db, await uid('h1@example.com'), new Date('2026-12-01T10:00:00Z'), SECRET, undefined, 'hareketsizlik');
    // 0045 öncesi kayıt: neden boş
    await db.query("insert into deletion_log (subject_ref, email_hashes, scope, deleted_at, retain_until) values ('00000000-0000-4000-8000-000000000001', '{}', 'account', '2026-10-01T10:00:00Z', '2029-10-01T10:00:00Z')");
    const res = await req('GET', '/v1/yonetim/silinen', admin);
    assert.equal(res.statusCode, 200);
    const o = res.json();
    assert.equal(o.bugun, 1);
    assert.equal(o.son7Gun, 2);
    assert.equal(o.son30Gun, 2);
    assert.equal(o.toplam, 3);
    assert.deepEqual(o.neden, { kullanici: 1, hareketsizlik: 1, bilinmiyor: 1 });
    assert.deepEqual(o.son30GunListe, [
      { tarih: '2026-12-05T21:05:00.000Z', neden: 'kullanici' },
      { tarih: '2026-12-01T10:00:00.000Z', neden: 'hareketsizlik' },
    ]);
    assert.doesNotMatch(res.body, /[0-9a-f]{32}|k1@|h1@|subject|hash/i);
    assert.deepEqual((await audits()).map((x) => x.action), ['silinen-ozet']);
  });
});
