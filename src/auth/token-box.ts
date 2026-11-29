import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Sağlayıcı belirteçlerini (Apple yenileme belirteci) veritabanında şifreli tutar: AES-256-GCM.
 * Anahtar sunucu sırrından (AUTH_SECRET) amaca özel olarak türetilir; veritabanı tek başına sızarsa belirteç okunamaz.
 * Biçim: v1.<iv>.<etiket>.<şifreli> (base64url).
 */
function keyFrom(secret: string): Buffer {
  return createHash('sha256').update(`poseidon/provider-token/v1\0${secret}`, 'utf8').digest();
}

export function sealToken(secret: string, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
}

export function openToken(secret: string, sealed: string): string {
  const [v, iv, tag, enc] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('şifreli belirteç biçimi geçersiz');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(enc, 'base64url')), decipher.final()]).toString('utf8');
}
