import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

import type { VerifiedIdentity } from './users.ts';

/** Mobil uygulamanın Google/Apple'dan aldığı kimlik belgesini (ID token) doğrular. */
export type IdTokenVerifier = (idToken: string) => Promise<VerifiedIdentity>;

export class InvalidIdTokenError extends Error {
  constructor(reason: string) {
    super(`Geçersiz kimlik belgesi: ${reason}`);
    this.name = 'InvalidIdTokenError';
  }
}

type VerifierOptions = {
  /** Kabul edilen istemci kimlikleri (aud): iOS, Android ve web uygulama kimlikleri. */
  readonly audiences: readonly string[];
  /** Testlerde yerel anahtar seti verilebilir; verilmezse sağlayıcının yayımladığı anahtarlar kullanılır. */
  readonly keys?: JWTVerifyGetKey;
};

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
export const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
export const APPLE_ISSUER = 'https://appleid.apple.com';

function asBool(value: unknown): boolean {
  // Apple email_verified değerini bazen "true" metni olarak gönderir.
  return value === true || value === 'true';
}

/**
 * Google, Gmail dışındaki adreslerde email_verified'ı yalnızca hesap açılırken doğrular; adres sonradan el değiştirmiş olabilir.
 * Google'ın sunucu doğrulama rehberine göre adres yalnızca Gmail ise ya da Google Workspace hesabıysa ("hd" alanı) Google'ın yetkisindedir.
 * Hesap birleştirme yalnızca bu durumda yapılır (Codex incelemesi bulgusu).
 */
export function googleIsAuthoritative(email: string, hd: unknown): boolean {
  const domain = email.toLowerCase().split('@').pop() ?? '';
  if (domain === 'gmail.com' || domain === 'googlemail.com') return true;
  return typeof hd === 'string' && hd.toLowerCase() === domain;
}

function createVerifier(
  provider: 'google' | 'apple',
  issuer: string | string[],
  jwksUrl: string,
  options: VerifierOptions,
): IdTokenVerifier {
  if (options.audiences.length === 0) {
    return async () => {
      throw new InvalidIdTokenError(`${provider} istemci kimliği yapılandırılmamış`);
    };
  }
  const keys = options.keys ?? createRemoteJWKSet(new URL(jwksUrl));

  return async (idToken: string) => {
    try {
      const { payload } = await jwtVerify(idToken, keys, {
        issuer,
        audience: [...options.audiences],
        algorithms: ['RS256'],
        clockTolerance: 30,
        requiredClaims: ['sub', 'exp', 'iat'],
      });
      const email = typeof payload['email'] === 'string' ? payload['email'] : null;
      return {
        provider,
        subject: payload.sub!,
        email,
        emailVerified:
          email !== null &&
          asBool(payload['email_verified']) &&
          (provider !== 'google' || googleIsAuthoritative(email, payload['hd'])),
        nonce: typeof payload['nonce'] === 'string' ? payload['nonce'] : null,
      };
    } catch (err) {
      throw new InvalidIdTokenError(err instanceof Error ? err.message : 'doğrulanamadı');
    }
  };
}

export function createGoogleVerifier(options: VerifierOptions): IdTokenVerifier {
  return createVerifier('google', GOOGLE_ISSUERS, GOOGLE_JWKS_URL, options);
}

export function createAppleVerifier(options: VerifierOptions): IdTokenVerifier {
  return createVerifier('apple', APPLE_ISSUER, APPLE_JWKS_URL, options);
}
