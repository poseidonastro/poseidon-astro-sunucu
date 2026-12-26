import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { loadMigrations, migrate } from '../db/migrate.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { PRIVACY_POLICY_VERSION } from '../web/privacy-policy-page.ts';
import { consentVersionFor, hasActiveConsent, versionLocale } from './consents.ts';
import { PRE_CONTRACT_VERSION } from './pre-contract.ts';
import { TERMS_VERSION } from './terms.ts';
import { versionLabel } from './version-label.ts';

// K8 (22.12.2026): onay sürüm kimlikleri dil başına. Türkçe kullanıcılar yeniden onay vermez; İngilizce onay "-en1" kimliği ve
// dil 'en' ile kaydedilir; dil ile sürüm uyuşmazsa reddedilir; 0047 öncesi satırlar 'tr' olur.
const TERMS_EN = `${TERMS_VERSION}-en1`;

describe('onay dili (K8)', () => {
  it('sürüm kimliği yardımcıları', () => {
    assert.equal(consentVersionFor('taslak-11', 'tr'), 'taslak-11');
    assert.equal(consentVersionFor('taslak-11', 'en'), 'taslak-11-en1');
    assert.equal(consentVersionFor('taslak-11'), 'taslak-11', 'istek dışında varsayılan Türkçe');
    assert.equal(versionLocale('kosullar-2026-11-29-v3'), 'tr');
    assert.equal(versionLocale('kosullar-2026-11-29-v3-en1'), 'en');
    assert.equal(versionLabel(TERMS_VERSION), '5');
    assert.equal(versionLabel(TERMS_EN), '5', 'dil soneki etikete yansımaz');
    assert.equal(versionLabel('on-bilgi-taslak-6-en1'), '6');
  });

  it('migration 0047: var olan onay ve arkadaşlık kayıtları Türkçe sayılır', async () => {
    const all = await loadMigrations();
    const idx = all.findIndex((m) => m.version === '0047');
    assert.ok(idx > 0);
    const pg = new PGlite();
    const db: Db = {
      query: async (sql, params = []) => ({ rows: (await pg.query(sql, params as unknown[])).rows as never[] }),
      exec: async (sql) => { await pg.exec(sql); },
      transaction: async (fn) => fn(db),
      close: async () => { await pg.close(); },
    };
    try {
      await migrate(db, all.slice(0, idx));
      const u = await db.query<{ id: string }>("insert into users (email) values ('eski@x.co'), ('eski2@x.co') returning id::text as id");
      const [a, b] = u.rows.map((r) => r.id) as [string, string];
      await db.query("insert into consents (user_id, kind, document_version, granted) values ($1, 'terms_of_use', $2, true), ($1, 'premium_terms', 'taslak-11', true)", [a, TERMS_VERSION]);
      const [low, high] = BigInt(a) < BigInt(b) ? [a, b] : [b, a];
      await db.query(
        `insert into friendships (user_low, user_high, inviter_user_id, consent_version, inviter_consent_at, accepter_consent_at)
         values ($1, $2, $1, 'arkadas-riza-taslak-3', now(), now())`, [low, high]);
      await migrate(db, all);
      const c = await db.query<{ dil: string }>('select dil from consents order by id');
      assert.deepEqual(c.rows.map((r) => r.dil), ['tr', 'tr']);
      const f = await db.query<{ inviter_dil: string; accepter_dil: string; accepter_consent_version: string }>('select inviter_dil, accepter_dil, accepter_consent_version from friendships');
      assert.deepEqual(f.rows[0], { inviter_dil: 'tr', accepter_dil: 'tr', accepter_consent_version: 'arkadas-riza-taslak-3' });
      // Veritabanı da dil ile sürümün tutarlılığını zorlar
      await assert.rejects(db.query("insert into consents (user_id, kind, document_version, granted, dil) values ($1, 'marketing', 'v1', true, 'en')", [a]), /consents_dil_surum/);
      await assert.rejects(db.query("insert into consents (user_id, kind, document_version, granted, dil) values ($1, 'marketing', 'v1-en1', true, 'tr')", [a]), /consents_dil_surum/);
      await assert.rejects(db.query("insert into consents (user_id, kind, document_version, granted, dil) values ($1, 'marketing', 'v1', true, 'de')", [a]), /consents_dil/);
    } finally {
      await db.close();
    }
  });

  describe('uç noktalar', () => {
    let db: Db;
    let app: ReturnType<typeof buildApp>;
    let token: string;
    let userId: string;
    const now = new Date(Date.UTC(2026, 11, 22, 10, 0));

    before(async () => {
      db = await createTestDb();
      app = buildApp({
        config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
        rateLimit: false,
        auth: {
          db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30, emailSender: { sendLoginCode: async () => {} },
          google: async () => { throw new Error('kullanılmıyor'); }, apple: async () => { throw new Error('kullanılmıyor'); }, now: () => now,
        },
      });
      await app.ready();
    });
    after(async () => { await app.close(); await db.close(); });
    beforeEach(async () => {
      await db.exec('delete from users');
      userId = (await findOrCreateUser(db, { provider: 'email', subject: 'k8@x.co', email: 'k8@x.co', emailVerified: true })).userId;
      token = await createSession(db, userId, now, 30);
    });
    const req = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object, lang?: 'en') =>
      app.inject({ method, url, ...(payload ? { payload } : {}), headers: { authorization: `Bearer ${token}`, ...(lang ? { 'x-poseidon-lang': lang } : {}) } });

    it('Türkçe kullanıcı: önceki (backfill edilmiş) onay geçerli kalır, yeniden onay istenmez', async () => {
      // 0047 öncesi yazılmış gibi: dil belirtilmeden (varsayılan 'tr')
      await db.query("insert into consents (user_id, kind, document_version, granted) values ($1, 'terms_of_use', $2, true)", [userId, TERMS_VERSION]);
      const me = (await req('GET', '/v1/me')).json();
      assert.equal(me.termsVersion, TERMS_VERSION);
      assert.equal(me.currentTermsVersion, TERMS_VERSION);
      const ok = await req('POST', '/v1/me/kosullar-onayi', { surum: TERMS_VERSION });
      assert.equal(ok.statusCode, 201);
      assert.deepEqual(ok.json(), { termsVersion: TERMS_VERSION, currentTermsVersion: TERMS_VERSION });
      assert.equal((await req('POST', '/v1/me/kosullar-onayi', { surum: TERMS_EN })).statusCode, 409, 'Türkçe istekte İngilizce sürüm reddedilir');
      assert.equal((await req('POST', '/v1/me/consents', { kind: 'premium_terms', documentVersion: 'taslak-11', granted: true })).statusCode, 201);
      const rows = await db.query<{ dil: string }>('select dil from consents where user_id = $1', [userId]);
      assert.equal(rows.rows.every((r) => r.dil === 'tr'), true);
    });

    it('TR→EN bir kez İngilizce onay ister; EN onayı -en1 ve dil en ile kaydedilir; EN→TR güncel Türkçe onay geçerli kalır', async () => {
      assert.equal((await req('POST', '/v1/me/kosullar-onayi', { surum: TERMS_VERSION })).statusCode, 201);
      const meEn = (await req('GET', '/v1/me', undefined, 'en')).json();
      assert.deepEqual([meEn.termsVersion, meEn.currentTermsVersion], [null, TERMS_EN], 'İngilizceye geçince İngilizce metin onaylanmalı');
      const wrong = await req('POST', '/v1/me/kosullar-onayi', { surum: TERMS_VERSION }, 'en');
      assert.equal(wrong.statusCode, 409);
      assert.equal(wrong.json().currentTermsVersion, TERMS_EN);
      const ok = await req('POST', '/v1/me/kosullar-onayi', { surum: TERMS_EN }, 'en');
      assert.equal(ok.statusCode, 201);
      assert.deepEqual(ok.json(), { termsVersion: TERMS_EN, currentTermsVersion: TERMS_EN });
      const last = (await db.query<{ document_version: string; dil: string }>("select document_version, dil from consents where kind = 'terms_of_use' order by id desc limit 1")).rows[0];
      assert.deepEqual(last, { document_version: TERMS_EN, dil: 'en' });
      // Türkçeye dönüş: daha önce verilmiş güncel Türkçe onay geçerli
      const meTr = (await req('GET', '/v1/me')).json();
      assert.deepEqual([meTr.termsVersion, meTr.currentTermsVersion], [TERMS_VERSION, TERMS_VERSION]);
      assert.equal(await hasActiveConsent(db, userId, 'terms_of_use', TERMS_VERSION), true);
      assert.equal(await hasActiveConsent(db, userId, 'terms_of_use', TERMS_EN), true);
    });

    it('genel onay ucu: sürümün dili istek diliyle uyuşmalı; İngilizce ön bilgilendirme güncel İngilizce kimlik olmalı', async () => {
      const mismatch = await req('POST', '/v1/me/consents', { kind: 'premium_terms', documentVersion: 'taslak-11', granted: true }, 'en');
      assert.equal(mismatch.statusCode, 409);
      assert.equal(mismatch.json().error, 'CONSENT_LANGUAGE_MISMATCH');
      assert.equal((await req('POST', '/v1/me/consents', { kind: 'premium_terms', documentVersion: 'taslak-11-en1', granted: true })).json().error, 'CONSENT_LANGUAGE_MISMATCH');
      assert.equal((await req('POST', '/v1/me/consents', { kind: 'pre_contract', documentVersion: 'on-bilgi-taslak-4-en1', granted: true }, 'en')).statusCode, 409);
      const pc = await req('POST', '/v1/me/consents', { kind: 'pre_contract', documentVersion: `${PRE_CONTRACT_VERSION}-en1`, granted: true }, 'en');
      assert.equal(pc.statusCode, 201, pc.body);
      // taslak-8 (26.12.2026) yayımlanınca eski uygulamadaki İngilizce satın alma durmaz: taslak-7-en1 de kabul edilir; taslak-6-en1 edilmez.
      assert.equal(PRE_CONTRACT_VERSION, 'on-bilgi-taslak-8');
      assert.equal((await req('POST', '/v1/me/consents', { kind: 'pre_contract', documentVersion: 'on-bilgi-taslak-7-en1', granted: true }, 'en')).statusCode, 201);
      assert.equal((await req('POST', '/v1/me/consents', { kind: 'pre_contract', documentVersion: 'on-bilgi-taslak-6-en1', granted: true }, 'en')).statusCode, 409);
      const pt = await req('POST', '/v1/me/consents', { kind: 'premium_terms', documentVersion: 'taslak-11-en1', granted: true }, 'en');
      assert.equal(pt.statusCode, 201);
      const state = pt.json().consents.find((c: { kind: string }) => c.kind === 'premium_terms');
      assert.deepEqual([state.documentVersion, state.lang], ['taslak-11-en1', 'en']);
      // Aydınlatma gösterimi İngilizce metnin kimliğiyle
      const n = await req('POST', '/v1/me/aydinlatma', { kanal: 'kosul-onayi' }, 'en');
      assert.equal(n.json().surum, `${PRIVACY_POLICY_VERSION}-en1`);
      assert.equal((await req('POST', '/v1/me/aydinlatma', { kanal: 'kosul-onayi' })).json().surum, PRIVACY_POLICY_VERSION);
      // Dışa aktarım ve silme ispatı dili taşır (İngilizce: pre_contract taslak-8 + taslak-7, premium_terms, aydınlatma)
      const exp = (await req('GET', '/v1/me/export')).json();
      assert.deepEqual(exp.consentHistory.map((c: { dil: string }) => c.dil), ['en', 'en', 'en', 'en', 'tr']);
      assert.equal((await req('DELETE', '/v1/me', { confirm: 'HESABIMI SİL' })).statusCode, 204);
      const proofs = await db.query<{ dil: string }>('select dil from consent_proofs order by id');
      assert.deepEqual(proofs.rows.map((r) => r.dil), ['en', 'en', 'en', 'en', 'tr']);
    });
  });
});
