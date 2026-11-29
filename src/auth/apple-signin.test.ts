import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { exportPKCS8, exportSPKI, generateKeyPair, importSPKI, jwtVerify } from 'jose';

import { buildApp } from '../app.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { consumeNonce, issueNonce, nonceMatches, processAppleRevocations } from './apple-account.ts';
import { AppleSiwaError, createAppleSiwa, type AppleSiwa } from './apple-siwa.ts';
import { sha256Hex } from './crypto.ts';
import { openToken, sealToken } from './token-box.ts';

const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
const NOW = new Date('2026-11-21T10:00:00Z');

describe('H-14 · şifreli belirteç kutusu', () => {
  it('açılır; değiştirilmiş veri ya da başka sır ile açılmaz; düz metin görünmez', () => {
    const sealed = sealToken(SECRET, 'r.apple-yenileme-belirteci');
    assert.equal(sealed.includes('apple-yenileme'), false);
    assert.equal(openToken(SECRET, sealed), 'r.apple-yenileme-belirteci');
    const parts = sealed.split('.');
    const tampered = [parts[0], parts[1], parts[2], Buffer.from('baska').toString('base64url')].join('.');
    assert.throws(() => openToken(SECRET, tampered));
    assert.throws(() => openToken('baska-bir-sir-en-az-otuz-iki-karakter-olsun', sealed));
  });
});

describe('H-14 · tek kullanımlık değer', () => {
  let db: Db;
  before(async () => { db = await createTestDb(); });
  after(async () => { await db.close(); });

  it('yalnızca bir kez ve süresi içinde tüketilir; veritabanında yalnızca özeti durur', async () => {
    const n = await issueNonce(db, NOW);
    const { rows } = await db.query<{ nonce_hash: string }>('select nonce_hash from auth_nonces');
    assert.deepEqual(rows.map((r) => r.nonce_hash), [sha256Hex(n)]);
    assert.equal(await consumeNonce(db, n, NOW), true);
    assert.equal(await consumeNonce(db, n, NOW), false);
    const late = await issueNonce(db, NOW);
    assert.equal(await consumeNonce(db, late, new Date(NOW.getTime() + 11 * 60_000)), false);
  });

  it('belgedeki değer verilen değerin kendisi ya da SHA-256 özeti olabilir; başka değer eşleşmez', () => {
    assert.equal(nonceMatches('abc', 'abc'), true);
    assert.equal(nonceMatches(sha256Hex('abc'), 'abc'), true);
    assert.equal(nonceMatches('xyz', 'abc'), false);
    assert.equal(nonceMatches(null, 'abc'), false);
  });
});

describe('H-14 · Apple ile giriş ve hesap silmede yetki iptali', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const exchanged: string[] = [];
  const revoked: string[] = [];
  let revokeMode: 'ok' | 'retry' | 'fatal' = 'ok';
  const siwa: AppleSiwa = {
    async exchangeCode(code) { exchanged.push(code); return `refresh-for-${code}`; },
    async revoke(token) {
      if (revokeMode === 'retry') throw new AppleSiwaError('ağ', true);
      if (revokeMode === 'fatal') throw new AppleSiwaError('geçersiz', false);
      revoked.push(token);
    },
  };
  // Sahte Apple doğrulayıcısı: belge "belge::<sub>::<nonce>" biçiminde
  const appleBelge = (sub: string, nonce: string) => `belge::${sub}::${nonce}`;

  const post = (url: string, payload?: object, token?: string) =>
    app.inject({ method: 'POST', url, ...(payload ? { payload } : {}), headers: token ? { authorization: `Bearer ${token}` } : {} });
  const login = async (sub: string, code?: string, hashed = false) => {
    const nonce = (await post('/v1/auth/apple/nonce')).json().nonce as string;
    return post('/v1/auth/apple', { idToken: appleBelge(sub, hashed ? sha256Hex(nonce) : nonce), nonce, ...(code ? { authorizationCode: code } : {}) });
  };

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: SECRET, sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async (idToken) => {
          const [, sub, nonce] = idToken.split('::');
          return { provider: 'apple', subject: sub!, email: `${sub}@privaterelay.appleid.com`, emailVerified: true, nonce: nonce ?? null };
        },
        now: () => NOW,
        appleSiwa: siwa,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('tek kullanımlık değer zorunlu; eşleşmeyen ya da ikinci kez kullanılan değer 401', async () => {
    assert.equal((await post('/v1/auth/apple', { idToken: appleBelge('s1', 'x'.repeat(20)) })).statusCode, 400);
    const nonce = (await post('/v1/auth/apple/nonce')).json().nonce as string;
    assert.equal((await post('/v1/auth/apple', { idToken: appleBelge('s1', 'baska-deger-1234567890'), nonce })).statusCode, 401);
    // Uydurma değer (sunucu vermedi): belgeyle eşleşse de 401
    const fake = 'uydurma-deger-123456789';
    assert.equal((await post('/v1/auth/apple', { idToken: appleBelge('s1', fake), nonce: fake })).statusCode, 401);
    const nonce2 = (await post('/v1/auth/apple/nonce')).json().nonce as string;
    const ok = await post('/v1/auth/apple', { idToken: appleBelge('s1', nonce2), nonce: nonce2 });
    assert.equal(ok.statusCode, 200);
    // Aynı belge yeniden oynatılır → 401
    assert.equal((await post('/v1/auth/apple', { idToken: appleBelge('s1', nonce2), nonce: nonce2 })).statusCode, 401);
  });

  it('özeti alınmış değer de kabul edilir', async () => {
    assert.equal((await login('s-hash', undefined, true)).statusCode, 200);
  });

  it('yetki kodu Apple yenileme belirtecine çevrilir ve şifreli saklanır', async () => {
    const r = await login('s2', 'kod-0123456789');
    assert.equal(r.statusCode, 200);
    assert.deepEqual(exchanged, ['kod-0123456789']);
    const { rows } = await db.query<{ enc: string }>(`select provider_token_enc as enc from auth_identities where provider_subject = 's2'`);
    assert.ok(rows[0]!.enc.startsWith('v1.'));
    assert.equal(rows[0]!.enc.includes('refresh-for'), false);
    assert.equal(openToken(SECRET, rows[0]!.enc), 'refresh-for-kod-0123456789');
  });

  it('hesap silinince Apple yetkisi hemen iptal edilir; kuyruk boşalır', async () => {
    const token = (await login('s3', 'kod-silme-0001')).json().token as string;
    const del = await app.inject({ method: 'DELETE', url: '/v1/me', payload: { confirm: 'HESABIMI SIL' }, headers: { authorization: `Bearer ${token}` } });
    assert.equal(del.statusCode, 204);
    assert.deepEqual(revoked, ['refresh-for-kod-silme-0001']);
    assert.equal((await db.query<{ n: number }>('select count(*)::int as n from apple_revocations')).rows[0]!.n, 0);
  });

  it('Apple\'a ulaşılamazsa silme yine tamamlanır; iptal kuyrukta kalır ve günlük işte yeniden denenir', async () => {
    const token = (await login('s4', 'kod-silme-0002')).json().token as string;
    revokeMode = 'retry';
    const del = await app.inject({ method: 'DELETE', url: '/v1/me', payload: { confirm: 'HESABIMI SIL' }, headers: { authorization: `Bearer ${token}` } });
    assert.equal(del.statusCode, 204);
    const q = await db.query<{ attempts: number; next: Date | string }>('select attempts, next_attempt_at as next from apple_revocations');
    assert.equal(q.rows[0]!.attempts, 1);
    assert.ok(new Date(q.rows[0]!.next) > NOW);
    // Günlük iş: süresi gelince ve Apple yanıt verince iptal edilir
    revokeMode = 'ok';
    const later = new Date(NOW.getTime() + 3 * 3_600_000);
    assert.deepEqual(await processAppleRevocations(db, siwa, SECRET, later), { revoked: 1, retrying: 0, dropped: 0 });
    assert.ok(revoked.includes('refresh-for-kod-silme-0002'));
  });

  it('kalıcı Apple hatasında (4xx) kayıt düşürülür, sonsuz deneme olmaz', async () => {
    const token = (await login('s5', 'kod-silme-0003')).json().token as string;
    revokeMode = 'fatal';
    await app.inject({ method: 'DELETE', url: '/v1/me', payload: { confirm: 'HESABIMI SIL' }, headers: { authorization: `Bearer ${token}` } });
    assert.equal((await db.query<{ n: number }>('select count(*)::int as n from apple_revocations')).rows[0]!.n, 0);
    revokeMode = 'ok';
  });
});

describe('H-14 · Apple istemci sırrı ve uç noktalar', () => {
  it('istemci sırrı ES256 ile imzalı, doğru takım/uygulama/kitle; çevirme ve iptal istekleri doğru biçimde', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
    const dir = mkdtempSync(join(tmpdir(), 'siwa-'));
    const keyFile = join(dir, 'AuthKey_TEST.p8');
    writeFileSync(keyFile, await exportPKCS8(privateKey));
    const calls: { url: string; form: URLSearchParams }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, form: new URLSearchParams(String(init.body)) });
      if (url.endsWith('/auth/token')) return new Response(JSON.stringify({ refresh_token: 'r.123', id_token: 'x' }), { status: 200 });
      return new Response('', { status: calls.length > 2 ? 503 : 200 });
    }) as unknown as typeof fetch;
    const siwa = createAppleSiwa({ teamId: 'TEAM123456', keyId: 'KEY1234567', privateKeyPath: keyFile, clientId: 'com.poseidonastro.app', fetch: fakeFetch });

    assert.equal(await siwa.exchangeCode('kod-abc'), 'r.123');
    await siwa.revoke('r.123');
    await assert.rejects(siwa.revoke('r.123'), (e: unknown) => e instanceof AppleSiwaError && e.retryable);

    assert.equal(calls[0]!.url, 'https://appleid.apple.com/auth/token');
    assert.equal(calls[0]!.form.get('grant_type'), 'authorization_code');
    assert.equal(calls[1]!.url, 'https://appleid.apple.com/auth/revoke');
    assert.equal(calls[1]!.form.get('token_type_hint'), 'refresh_token');
    const secret = calls[0]!.form.get('client_secret')!;
    const pub = await importSPKI(await exportSPKI(publicKey), 'ES256');
    const { payload, protectedHeader } = await jwtVerify(secret, pub, { issuer: 'TEAM123456', audience: 'https://appleid.apple.com', subject: 'com.poseidonastro.app' });
    assert.equal(protectedHeader.kid, 'KEY1234567');
    assert.ok(payload.exp! - payload.iat! <= 300);
  });
});
