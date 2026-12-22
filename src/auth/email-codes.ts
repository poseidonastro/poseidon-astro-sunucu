import type { Db } from '../db/types.ts';
import { L } from '../i18n/locale.ts';
import { hmacHex, newEmailCode, normalizeEmail, safeEqualHex } from './crypto.ts';

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
/** Tek bir kod için yanlış deneme hakkı. */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** Aynı e-postaya bu pencerede en fazla bu kadar kod gönderilir. */
export const EMAIL_CODE_RATE_WINDOW_MS = 15 * 60 * 1000;
export const EMAIL_CODE_RATE_LIMIT = 3;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Aynı e-postaya 24 saatte en fazla bu kadar kod gönderilir (denetim 29.11.2026, bulgu 1). */
export const EMAIL_CODE_DAILY_LIMIT = 10;
/**
 * Kodlardan bağımsız, adres başına hatalı deneme sınırları (kayan pencere):
 * 1 saatte 10 hata → 1 saat kilit; 24 saatte 20 hata → 24 saat kilit.
 * Böylece bir adrese 24 saatte en fazla 20 tahmin yapılabilir (6 haneli kodda başarı olasılığı ≈ 20 / 1.000.000).
 */
export const EMAIL_FAIL_HOURLY_LIMIT = 10;
export const EMAIL_FAIL_HOURLY_LOCK_MS = HOUR_MS;
export const EMAIL_FAIL_DAILY_LIMIT = 20;
export const EMAIL_FAIL_DAILY_LOCK_MS = DAY_MS;

export class RateLimitedError extends Error {
  constructor(message = L('Çok fazla kod istendi. Lütfen birkaç dakika sonra tekrar deneyin.', 'Too many codes requested. Please try again in a few minutes.')) {
    super(message);
    this.name = 'RateLimitedError';
  }
}

/** Adres, çok fazla hatalı kod nedeniyle e-posta koduyla girişe geçici olarak kapalı. Google/Apple girişini etkilemez. */
export class EmailLoginLockedError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(L(
      'Bu e-posta adresi için çok fazla hatalı kod girildi. Güvenliğiniz için bu adresle e-posta koduyla giriş geçici olarak durduruldu; ' +
        `${describeWait(retryAfterSeconds)} sonra yeniden deneyebilirsiniz. Google veya Apple ile giriş bu durumdan etkilenmez.`,
      'Too many incorrect codes were entered for this email address. For your security, email code sign-in for this address has been paused; ' +
        `you can try again in ${describeWaitEn(retryAfterSeconds)}. Sign in with Google or Apple is not affected.`,
    ));
    this.name = 'EmailLoginLockedError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function describeWait(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return `yaklaşık ${minutes} dakika`;
  return `yaklaşık ${Math.ceil(minutes / 60)} saat`;
}

function describeWaitEn(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `about ${hours} hour${hours === 1 ? '' : 's'}`;
}

function codeHash(secret: string, email: string, code: string): string {
  return hmacHex(secret, `${email}:${code}`);
}

/** Sayaç ve kilit tablolarında adres açık metin tutulmaz. */
export function guardKey(secret: string, email: string): string {
  return hmacHex(secret, `email-login-guard:${email}`);
}

async function assertNotLocked(db: Db, key: string, now: Date): Promise<void> {
  const { rows } = await db.query<{ locked_until: Date | string }>(
    'select locked_until from email_login_locks where email_key = $1 and locked_until > $2',
    [key, now],
  );
  const value = rows[0]?.locked_until;
  if (value === undefined) return;
  throw new EmailLoginLockedError(Math.ceil((new Date(value).getTime() - now.getTime()) / 1000));
}

/** O adresin 24 saatten eski olaylarını ve süresi dolmuş kilidini siler (kayıtlar en fazla 24 saat gereklidir). */
async function pruneKey(db: Db, key: string, now: Date): Promise<void> {
  await db.query('delete from email_login_events where email_key = $1 and created_at <= $2', [key, new Date(now.getTime() - DAY_MS)]);
  await db.query('delete from email_login_locks where email_key = $1 and locked_until <= $2', [key, now]);
}

async function countEvents(db: Db, key: string, kind: 'request' | 'failure', since: Date): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'select count(*)::int as n from email_login_events where email_key = $1 and kind = $2 and created_at > $3',
    [key, kind, since],
  );
  return rows[0]?.n ?? 0;
}

/** Bütün adreslerin eski sayaç/kilit kayıtlarını siler (düzenli bakım işinden çağrılabilir). */
export async function purgeEmailLoginGuards(db: Db, now: Date): Promise<void> {
  await db.query('delete from email_login_events where created_at <= $1', [new Date(now.getTime() - DAY_MS)]);
  await db.query('delete from email_login_locks where locked_until <= $1', [now]);
}

/** Yeni giriş kodu üretir ve saklar; gönderilecek kodu döner. Kilitli adreste EmailLoginLockedError, sınırda RateLimitedError. */
export async function requestEmailCode(db: Db, rawEmail: string, now: Date, secret: string): Promise<string> {
  const email = normalizeEmail(rawEmail);
  const key = guardKey(secret, email);
  await pruneKey(db, key, now);
  await assertNotLocked(db, key, now);

  if ((await countEvents(db, key, 'request', new Date(now.getTime() - DAY_MS))) >= EMAIL_CODE_DAILY_LIMIT) {
    throw new RateLimitedError(L(
      'Bu e-posta adresi için son 24 saatte çok fazla kod istendi. Lütfen daha sonra yeniden deneyin ya da Google veya Apple ile giriş yapın.',
      'Too many codes were requested for this email address in the last 24 hours. Please try again later or sign in with Google or Apple.',
    ));
  }
  const { rows } = await db.query<{ n: number }>(
    'select count(*)::int as n from email_login_codes where email = $1 and created_at > $2',
    [email, new Date(now.getTime() - EMAIL_CODE_RATE_WINDOW_MS)],
  );
  if ((rows[0]?.n ?? 0) >= EMAIL_CODE_RATE_LIMIT) throw new RateLimitedError();

  const code = newEmailCode();
  await db.query('insert into email_login_codes (email, code_hash, created_at, expires_at) values ($1, $2, $3, $4)', [
    email,
    codeHash(secret, email, code),
    now,
    new Date(now.getTime() + EMAIL_CODE_TTL_MS),
  ]);
  // Günlük sayaç kod tablosundan ayrı tutulur: kullanılan/süresi geçen kodlar bakım işinde silindiği için orada sayılamaz.
  await db.query("insert into email_login_events (email_key, kind, created_at) values ($1, 'request', $2)", [key, now]);
  return code;
}

/**
 * Kodu doğrular. Yalnızca en son, kullanılmamış ve süresi geçmemiş kod dikkate alınır.
 * Yanlış denemeler hem kodda (EMAIL_CODE_MAX_ATTEMPTS) hem kodlardan bağımsız adres sayacında sayılır;
 * adres sınırı aşılınca adres kilitlenir ve EmailLoginLockedError fırlatılır. Kilitliyken doğru kod da kabul edilmez.
 * Başarılı kod tek kullanımlıktır; başarılı girişte adresin hata sayacı sıfırlanır (kilit sürerken başarı mümkün değildir).
 */
export async function verifyEmailCode(db: Db, rawEmail: string, code: string, now: Date, secret: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const email = normalizeEmail(rawEmail);
  const key = guardKey(secret, email);

  const result = await db.transaction(async (tx): Promise<boolean | { lockedForMs: number }> => {
    const { rows } = await tx.query<{ id: string; code_hash: string; attempts: number }>(
      `select id::text as id, code_hash, attempts
         from email_login_codes
        where email = $1 and consumed_at is null and expires_at > $2
        order by created_at desc, id desc
        limit 1
        for update`,
      [email, now],
    );
    // Kilit, kod satırı kilitlendikten sonra okunur: aynı koda eşzamanlı denemeler sırayla değerlendirilir.
    await assertNotLocked(tx, key, now);
    const row = rows[0];
    // Etkin kod yoksa tahmin başarılı olamaz; adres sayacına yazılmaz (gereksiz kilitlemeyi önler).
    if (!row || row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) return false;

    if (!safeEqualHex(row.code_hash, codeHash(secret, email, code))) {
      await tx.query('update email_login_codes set attempts = attempts + 1 where id = $1', [row.id]);
      await pruneKey(tx, key, now);
      await tx.query("insert into email_login_events (email_key, kind, created_at) values ($1, 'failure', $2)", [key, now]);
      const daily = await countEvents(tx, key, 'failure', new Date(now.getTime() - DAY_MS));
      const hourly = await countEvents(tx, key, 'failure', new Date(now.getTime() - HOUR_MS));
      const lockMs =
        daily >= EMAIL_FAIL_DAILY_LIMIT ? EMAIL_FAIL_DAILY_LOCK_MS : hourly >= EMAIL_FAIL_HOURLY_LIMIT ? EMAIL_FAIL_HOURLY_LOCK_MS : 0;
      if (lockMs === 0) return false;
      await tx.query(
        `insert into email_login_locks (email_key, locked_until) values ($1, $2)
         on conflict (email_key) do update set locked_until = greatest(email_login_locks.locked_until, excluded.locked_until)`,
        [key, new Date(now.getTime() + lockMs)],
      );
      return { lockedForMs: lockMs };
    }
    await tx.query('update email_login_codes set consumed_at = $2 where id = $1', [row.id, now]);
    await tx.query("delete from email_login_events where email_key = $1 and kind = 'failure'", [key]);
    return true;
  });
  if (typeof result === 'object') throw new EmailLoginLockedError(Math.ceil(result.lockedForMs / 1000));
  return result;
}
