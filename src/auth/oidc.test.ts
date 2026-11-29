import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose';

import { APPLE_ISSUER, createAppleVerifier, createGoogleVerifier, InvalidIdTokenError } from './oidc.ts';

const AUD = 'com.poseidonastro.app';

describe('Google / Apple kimlik belgesi doğrulama', () => {
  let keys: JWTVerifyGetKey;
  let sign: (claims: Record<string, unknown>, opts?: { iss?: string; aud?: string; exp?: string | number; kid?: string }) => Promise<string>;
  let foreignSign: typeof sign;

  before(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    keys = createLocalJWKSet({ keys: [jwk] });
    const other = await generateKeyPair('RS256');

    const mk = (key: CryptoKey) => async (claims: Record<string, unknown>, opts: { iss?: string; aud?: string; exp?: string | number; kid?: string } = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: opts.kid ?? 'k1' })
        .setSubject('sub-123')
        .setIssuer(opts.iss ?? 'https://accounts.google.com')
        .setAudience(opts.aud ?? AUD)
        .setIssuedAt()
        .setExpirationTime(opts.exp ?? '10m')
        .sign(key);
    sign = mk(privateKey);
    foreignSign = mk(other.privateKey);
  });

  it('geçerli Google belgesini kabul eder', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    const id = await verify(await sign({ email: 'k@gmail.com', email_verified: true }));
    assert.deepEqual(id, { provider: 'google', subject: 'sub-123', email: 'k@gmail.com', emailVerified: true, nonce: null });
  });

  it('Google: Gmail dışı adres yalnızca Workspace (hd) hesabıysa doğrulanmış sayılır (hesap birleştirme için)', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    // Google hesabına eklenmiş, sonradan el değiştirmiş olabilecek başka bir sağlayıcının adresi
    assert.equal((await verify(await sign({ email: 'k@outlook.com', email_verified: true }))).emailVerified, false);
    assert.equal((await verify(await sign({ email: 'k@sirket.com.tr', email_verified: true, hd: 'sirket.com.tr' }))).emailVerified, true);
    // hd başka bir alan adını gösteriyorsa güvenilmez
    assert.equal((await verify(await sign({ email: 'k@outlook.com', email_verified: true, hd: 'sirket.com.tr' }))).emailVerified, false);
    assert.equal((await verify(await sign({ email: 'K@GoogleMail.com', email_verified: true }))).emailVerified, true);
  });

  it('Apple\'ın "true" metni olarak gönderdiği email_verified değerini tanır', async () => {
    const verify = createAppleVerifier({ audiences: [AUD], keys });
    const id = await verify(await sign({ email: 'x@privaterelay.appleid.com', email_verified: 'true' }, { iss: APPLE_ISSUER }));
    assert.equal(id.emailVerified, true);
    assert.equal(id.provider, 'apple');
  });

  it('başka uygulama için verilmiş (aud) belgeyi reddeder', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    await assert.rejects(verify(await sign({}, { aud: 'baska.uygulama' })), InvalidIdTokenError);
  });

  it('yanlış yayıncıyı (iss) reddeder: Google doğrulayıcısı Apple belgesini kabul etmez', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    await assert.rejects(verify(await sign({}, { iss: APPLE_ISSUER })), InvalidIdTokenError);
  });

  it('süresi dolmuş belgeyi reddeder', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    await assert.rejects(verify(await sign({}, { exp: Math.floor(Date.now() / 1000) - 3600 })), InvalidIdTokenError);
  });

  it('başka anahtarla imzalanmış (sahte) belgeyi reddeder', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    await assert.rejects(verify(await foreignSign({})), InvalidIdTokenError);
  });

  it('istemci kimliği yapılandırılmamışsa her belgeyi reddeder', async () => {
    const verify = createGoogleVerifier({ audiences: [], keys });
    await assert.rejects(verify(await sign({})), /yapılandırılmamış/);
  });

  it('doğrulanmamış e-postayı emailVerified=false olarak bildirir', async () => {
    const verify = createGoogleVerifier({ audiences: [AUD], keys });
    const id = await verify(await sign({ email: 'k@gmail.com', email_verified: false }));
    assert.equal(id.emailVerified, false);
  });
});
