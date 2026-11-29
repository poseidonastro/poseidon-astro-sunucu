import assert from 'node:assert/strict';

import { PRIVACY_POLICY_VERSION } from '../web/privacy-policy-page.ts';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { requestEmailCode } from '../auth/email-codes.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { hasActiveConsent } from './consents.ts';
import { purgeExpired } from './maintenance.ts';
import { proofEmailHash } from './deletion-proof.ts';
import { DELETE_CONFIRMATION } from './routes.ts';

const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
let clock = new Date('2026-11-21T10:00:00Z');
const tick = (ms = 1000) => (clock = new Date(clock.getTime() + ms));

describe('KVKK: onaylar, veri dışa aktarma, hesap silme, temizlik', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let aliceId: string;
  let alice: string;
  let bob: string;

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false, // sınırın kendisi security.test.ts içinde test edilir
      auth: {
        db,
        secret: SECRET,
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => {
          throw new Error('kullanılmıyor');
        },
        apple: async () => {
          throw new Error('kullanılmıyor');
        },
        now: () => clock,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    await db.exec('delete from users; delete from email_login_codes; delete from deletion_log;');
    const a = await findOrCreateUser(db, { provider: 'email', subject: 'alice@x.co', email: 'alice@x.co', emailVerified: true });
    const b = await findOrCreateUser(db, { provider: 'email', subject: 'bob@x.co', email: 'bob@x.co', emailVerified: true });
    aliceId = a.userId;
    alice = await createSession(db, a.userId, clock, 30);
    bob = await createSession(db, b.userId, clock, 30);
  });

  const req = (method: 'GET' | 'POST' | 'DELETE', url: string, token: string | null, payload?: object) =>
    app.inject({ method, url, ...(payload ? { payload } : {}), headers: token ? { authorization: `Bearer ${token}` } : {} });

  describe('onaylar', () => {
    it('başlangıçta hiçbir onay verilmemiş görünür', async () => {
      const res = await req('GET', '/v1/me/consents', alice);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(
        res.json().consents.map((c: { kind: string; granted: boolean }) => [c.kind, c.granted]),
        [['privacy_notice', false], ['ai_data_transfer', false], ['marketing', false], ['premium_terms', false], ['terms_of_use', false], ['pre_contract', false]],
      );
    });

    it('rıza verilir, geri alınır; geçmiş korunur, son durum geçerlidir', async () => {
      tick();
      await req('POST', '/v1/me/consents', alice, { kind: 'ai_data_transfer', documentVersion: '2026-11', granted: true });
      assert.equal(await hasActiveConsent(db, aliceId, 'ai_data_transfer', '2026-11'), true);
      tick();
      const res = await req('POST', '/v1/me/consents', alice, { kind: 'ai_data_transfer', documentVersion: '2026-11', granted: false });
      assert.equal(res.statusCode, 201);
      assert.equal(await hasActiveConsent(db, aliceId, 'ai_data_transfer', '2026-11'), false);
      const { rows } = await db.query<{ n: number }>('select count(*)::int as n from consents where user_id = $1', [aliceId]);
      assert.equal(rows[0]!.n, 2);
    });

    it('doküman sürümü değişince eski rıza geçersiz sayılır', async () => {
      await req('POST', '/v1/me/consents', alice, { kind: 'ai_data_transfer', documentVersion: '2026-11', granted: true });
      assert.equal(await hasActiveConsent(db, aliceId, 'ai_data_transfer', '2027-01'), false);
    });

    it('H-05: satın alma koşulları onayı (premium_terms) metin sürümüyle kaydedilir', async () => {
      const res = await req('POST', '/v1/me/consents', alice, { kind: 'premium_terms', documentVersion: 'taslak-1', granted: true });
      assert.equal(res.statusCode, 201);
      assert.equal(await hasActiveConsent(db, aliceId, 'premium_terms', 'taslak-1'), true);
    });

    it('K113: aydınlatma gösterimi rıza değildir; sunucu sürümüyle ve kanalla, 24 saatte bir kez; /consents ile yazılamaz', async () => {
      const r1 = await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'kosul-onayi' });
      assert.equal(r1.statusCode, 201);
      assert.equal(r1.json().surum, PRIVACY_POLICY_VERSION);
      assert.equal(r1.json().yazildi, true);
      assert.equal((await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'kosul-onayi' })).json().yazildi, false, 'aynı gün tekrar yazılmaz');
      assert.equal((await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'gizlilik-baglantisi' })).json().yazildi, true, 'başka kanal ayrı kayıt');
      const { rows } = await db.query<{ document_version: string; kanal: string; granted: boolean }>(
        "select document_version, kanal, granted from consents where user_id = $1 and kind = 'privacy_notice' order by id", [aliceId]);
      assert.deepEqual(rows, [
        { document_version: PRIVACY_POLICY_VERSION, kanal: 'kosul-onayi', granted: true },
        { document_version: PRIVACY_POLICY_VERSION, kanal: 'gizlilik-baglantisi', granted: true },
      ]);
      assert.equal((await req('POST', '/v1/me/consents', alice, { kind: 'privacy_notice', documentVersion: 'v1', granted: true })).statusCode, 400);
      assert.equal((await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'baska' })).statusCode, 400);
      assert.equal((await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'kosul-onayi', surum: 'x' })).statusCode, 400, 'sürüm istemciden alınmaz');
      assert.equal((await req('POST', '/v1/me/aydinlatma', null, { kanal: 'kosul-onayi' })).statusCode, 401);
    });

    it('geçersiz gövde 400, oturumsuz istek 401', async () => {
      assert.equal((await req('POST', '/v1/me/consents', alice, { kind: 'baska', documentVersion: 'v1', granted: true })).statusCode, 400);
      assert.equal((await req('POST', '/v1/me/consents', alice, { kind: 'marketing', documentVersion: 'a b', granted: true })).statusCode, 400);
      assert.equal((await req('GET', '/v1/me/consents', null)).statusCode, 401);
    });
  });

  it('veri dışa aktarma: hesabın tüm verisini içerir, başkasınınkini içermez', async () => {
    await req('POST', '/v1/profiles', alice, { subject: 'self', label: 'Ben', birthDate: '17.05.1990' });
    await req('POST', '/v1/profiles', bob, { subject: 'self', label: 'Bob', birthDate: '01.01.1980' });
    await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'gizlilik-baglantisi' });

    const res = await req('GET', '/v1/me/export', alice);
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-disposition']), /attachment/);
    const data = res.json();
    assert.equal(data.account.email, 'alice@x.co');
    // Hesaplama ayarları dahil (K39-A ev sistemi ve düğüm, K41-3 yöneticilik sistemi)
    assert.equal(data.account.houseSystem, 'placidus');
    assert.equal(data.account.nodeType, 'true');
    assert.equal(data.account.rulerSystem, 'modern');
    assert.deepEqual(data.loginMethods.map((l: { provider: string }) => l.provider), ['email']);
    assert.equal(data.birthProfiles.length, 1);
    assert.equal(data.birthProfiles[0].birthDate, '1990-05-17');
    assert.equal(data.rectificationEvents, undefined, 'D1: eski profil olayları kaldırıldı');
    assert.equal(data.consentHistory.length, 1);
    assert.equal(data.consentHistory[0].kanal, 'gizlilik-baglantisi', 'K113: gösterim kanalı dışa aktarımda');
    assert.ok(!JSON.stringify(data).includes('bob@x.co'));
    assert.ok(!JSON.stringify(data).includes('"id":"' + aliceId + '"'), 'iç kimlik dışarı verilmemeli');
  });

  describe('hesap silme', () => {
    it('onay metni olmadan silmez', async () => {
      for (const body of [undefined, {}, { confirm: 'evet' }]) {
        const res = await req('DELETE', '/v1/me', alice, body);
        assert.equal(res.statusCode, 400);
        assert.equal(res.json().error, 'CONFIRMATION_REQUIRED');
      }
      assert.equal((await req('GET', '/v1/me', alice)).statusCode, 200);
    });

    it('hesabı ve tüm bağlı veriyi kalıcı olarak siler; başka kullanıcıya dokunmaz', async () => {
      await req('POST', '/v1/profiles', alice, { subject: 'self', label: 'Ben', birthDate: '17.05.1990' });
      await req('POST', '/v1/me/consents', alice, { kind: 'marketing', documentVersion: 'v1', granted: true });
      await requestEmailCode(db, 'alice@x.co', clock, SECRET);
      await req('POST', '/v1/profiles', bob, { subject: 'self', label: 'Bob', birthDate: '01.01.1980' });

      const res = await req('DELETE', '/v1/me', alice, { confirm: DELETE_CONFIRMATION });
      assert.equal(res.statusCode, 204);
      assert.equal((await req('GET', '/v1/me', alice)).statusCode, 401);

      const { rows } = await db.query<Record<string, number>>(`
        select (select count(*) from users where email = 'alice@x.co')::int as users,
               (select count(*) from auth_identities where email = 'alice@x.co')::int as identities,
               (select count(*) from email_login_codes where email = 'alice@x.co')::int as codes,
               (select count(*) from birth_profiles)::int as profiles,
               (select count(*) from consents)::int as consents`);
      assert.deepEqual(rows[0], { users: 0, identities: 0, codes: 0, profiles: 1, consents: 0 });
      assert.equal((await req('GET', '/v1/profiles', bob)).json().profiles.length, 1);
    });

    it('asgari ispat kaydı bırakır: silme kaydı + onay geçmişi, e-posta açık metin olarak yok, 3 yıl', async () => {
      const me = (await req('GET', '/v1/me', alice)).json();
      await req('POST', '/v1/me/consents', alice, { kind: 'ai_data_transfer', documentVersion: 'v1', granted: true });
      tick();
      await req('POST', '/v1/me/consents', alice, { kind: 'ai_data_transfer', documentVersion: 'v1', granted: false });
      tick();
      await req('POST', '/v1/me/aydinlatma', alice, { kanal: 'kosul-onayi' });
      assert.equal((await req('DELETE', '/v1/me', alice, { confirm: DELETE_CONFIRMATION })).statusCode, 204);

      const log = await db.query<{ subject_ref: string; email_hashes: string[]; years: number; scope: string }>(
        `select subject_ref::text, email_hashes, scope,
                extract(year from age(retain_until, deleted_at))::int as years from deletion_log`,
      );
      assert.equal(log.rows.length, 1);
      assert.equal(log.rows[0]!.subject_ref, me.id);
      assert.equal(log.rows[0]!.scope, 'account');
      assert.equal(log.rows[0]!.years, 3);
      assert.deepEqual(log.rows[0]!.email_hashes, [proofEmailHash(SECRET, 'alice@x.co')]);

      const proofs = await db.query<{ kind: string; granted: boolean; document_version: string; kanal: string | null }>(
        'select kind, granted, document_version, kanal from consent_proofs order by id',
      );
      // K113: aydınlatma gösterim kaydı da kanalıyla ispat kaydına taşınır
      assert.deepEqual(proofs.rows, [
        { kind: 'ai_data_transfer', granted: true, document_version: 'v1', kanal: null },
        { kind: 'ai_data_transfer', granted: false, document_version: 'v1', kanal: null },
        { kind: 'privacy_notice', granted: true, document_version: PRIVACY_POLICY_VERSION, kanal: 'kosul-onayi' },
      ]);
      const dump = JSON.stringify((await db.query('select * from deletion_log')).rows) + JSON.stringify(proofs.rows);
      assert.ok(!dump.includes('alice@x.co'), 'e-posta açık metin olarak saklanmamalı');
      await assert.rejects(db.query("update consent_proofs set granted = true"), /değiştirilemez/);
    });
  });

  it('temizlik işi süresi dolmuş/kullanılmış kodları ve 30 günden eski bitmiş oturumları siler', async () => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'c@x.co', email: 'c@x.co', emailVerified: true });
    const t0 = new Date('2026-09-01T00:00:00Z');
    await requestEmailCode(db, 'old@x.co', t0, SECRET); // süresi çoktan doldu
    await requestEmailCode(db, 'fresh@x.co', clock, SECRET); // hâlâ geçerli
    await createSession(db, u.userId, t0, 1); // 2026-09-02'de bitti → silinmeli
    const live = await createSession(db, u.userId, clock, 30);

    await db.query(
      `insert into deletion_log (subject_ref, scope, deleted_at, retain_until) values
         (uuidv7(), 'account', $1::timestamptz - interval '4 years', $1::timestamptz - interval '1 year'),
         (uuidv7(), 'account', $1::timestamptz, $1::timestamptz + interval '3 years')`,
      [clock],
    );
    await assert.rejects(
      db.query("insert into deletion_log (subject_ref, scope, deleted_at, retain_until) values (uuidv7(), 'account', now(), now() + interval '1 year')"),
      /deletion_log_retention/,
    );
    // K70/B1: 180 günden eski bildirim jetonu silinir, yenisi kalır
    await db.query(`insert into push_tokens (user_id, token, platform, last_seen_at) values
      ($1, 'ExponentPushToken[eskijeton0123456789]', 'android', $2::timestamptz - interval '181 days'),
      ($1, 'ExponentPushToken[yenijeton0123456789]', 'ios', $2::timestamptz - interval '179 days')`, [u.userId, clock]);
    const result = await purgeExpired(db, clock);
    assert.equal(result.pushTokens, 1);
    assert.deepEqual((await db.query<{ token: string }>('select token from push_tokens')).rows.map((r) => r.token), ['ExponentPushToken[yenijeton0123456789]']);
    assert.equal(result.deletionRecords, 1);
    assert.equal((await db.query('select 1 from deletion_log')).rows.length, 1);
    assert.equal(result.emailCodes, 1);
    assert.ok(result.sessions >= 1);
    const left = await db.query<{ email: string }>('select email from email_login_codes');
    assert.deepEqual(left.rows.map((r) => r.email), ['fresh@x.co']);
    assert.equal((await req('GET', '/v1/me', live)).statusCode, 200);
  });
});

import { normalizeConfirmation } from './routes.ts';
describe('Hesap silme onay metni (Türkçe büyük harf)', () => {
  it('"HESABIMI SİL" esas; eski "HESABIMI SIL", küçük harf ve fazladan boşluk da kabul; başka metin kabul edilmez', () => {
    const ok = (s: string) => normalizeConfirmation(s) === normalizeConfirmation(DELETE_CONFIRMATION);
    assert.equal(DELETE_CONFIRMATION, 'HESABIMI SİL');
    for (const s of ['HESABIMI SİL', 'HESABIMI SIL', 'hesabımı sil', '  Hesabımı   sil ']) assert.ok(ok(s), s);
    for (const s of ['HESABIMI', 'SİL', 'HESABIMI SİLME', '']) assert.ok(!ok(s), s);
  });
});
