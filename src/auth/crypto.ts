import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** İstemciye verilen oturum anahtarı: 32 bayt rastgele, base64url (43 karakter). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hmacHex(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

/** İki onaltılık özeti sabit sürede karşılaştırır (zamanlama saldırısına karşı). */
export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

/** 000000–999999 arası, kriptografik olarak güvenli 6 haneli kod. */
export function newEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
