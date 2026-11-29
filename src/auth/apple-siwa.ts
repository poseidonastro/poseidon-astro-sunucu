import { readFileSync } from 'node:fs';

import { importPKCS8, SignJWT } from 'jose';

/**
 * Apple ile giriş sunucu işlemleri (H-14; Apple TN3194, App Store 5.1.1(v)):
 * - exchangeCode: girişte uygulamanın aldığı yetki kodunu Apple'da yenileme belirtecine çevirir.
 * - revoke: hesap silinince bu belirteci iptal eder (kullanıcının Apple hesabındaki uygulama bağı kalkar).
 * İstemci sırrı (client_secret), Apple Developer'daki "Sign in with Apple" anahtarıyla (.p8) imzalanan kısa ömürlü JWT'dir.
 */
export type AppleSiwa = {
  exchangeCode(authorizationCode: string): Promise<string | null>;
  revoke(refreshToken: string): Promise<void>;
};

export class AppleSiwaError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = 'AppleSiwaError';
    this.retryable = retryable;
  }
}

export type AppleSiwaConfig = {
  readonly teamId: string;
  readonly keyId: string;
  readonly privateKeyPath: string;
  /** Uygulamanın bundle kimliği (yerel uygulamada istemci kimliği budur). */
  readonly clientId: string;
  /** Testlerde sahte fetch. */
  readonly fetch?: typeof fetch;
};

const APPLE = 'https://appleid.apple.com';
const TIMEOUT_MS = 10_000;

export function createAppleSiwa(config: AppleSiwaConfig): AppleSiwa {
  const pem = readFileSync(config.privateKeyPath, 'utf8');
  const doFetch = config.fetch ?? fetch;
  let keyPromise: ReturnType<typeof importPKCS8> | null = null;

  async function clientSecret(): Promise<string> {
    keyPromise ??= importPKCS8(pem, 'ES256');
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: config.keyId })
      .setIssuer(config.teamId)
      .setSubject(config.clientId)
      .setAudience(APPLE)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(await keyPromise);
  }

  async function post(path: string, form: Record<string, string>): Promise<Response> {
    try {
      return await doFetch(`${APPLE}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: config.clientId, client_secret: await clientSecret(), ...form }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new AppleSiwaError('Apple’a ulaşılamadı', true);
    }
  }

  return {
    async exchangeCode(code) {
      const res = await post('/auth/token', { code, grant_type: 'authorization_code' });
      if (!res.ok) throw new AppleSiwaError(`yetki kodu çevrilemedi (${res.status})`, res.status >= 500 || res.status === 429);
      const body = (await res.json()) as { refresh_token?: unknown };
      return typeof body.refresh_token === 'string' ? body.refresh_token : null;
    },
    async revoke(refreshToken) {
      const res = await post('/auth/revoke', { token: refreshToken, token_type_hint: 'refresh_token' });
      // Apple, geçersiz/zaten iptal edilmiş belirteçte de 200 döner; 4xx (429 hariç) yeniden denenmez.
      if (!res.ok) throw new AppleSiwaError(`iptal başarısız (${res.status})`, res.status >= 500 || res.status === 429);
    },
  };
}
