import type { Db } from '../db/types.ts';
import { StoreVerificationError, type StoreSource, type StoreSubscription } from './store-types.ts';

export type SyncResult =
  | { readonly ok: true; readonly userId: string; readonly sub: StoreSubscription; readonly entitled: boolean }
  /** Abonelik başka bir (var olan) hesaba ait ve O HESABA İŞLENDİ: mağaza işlemi bitirilebilir. */
  | { readonly ok: false; readonly reason: 'OTHER_ACCOUNT' }
  /** Sahibi çözülemedi ya da çelişkili (hesap bağı yok, bağlı hesap silinmiş, zincir çelişkisi): bitirilmez. */
  | { readonly ok: false; readonly reason: 'UNBOUND' };

type SessionUser = { readonly userId: string; readonly publicId: string };

/** Mağaza çağrısı bu süreyi aşarsa geçici hata sayılır; veritabanı bağlantısı uzun süre tutulmaz (Codex incelemesi). */
export const STORE_CALL_TIMEOUT_MS = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new StoreVerificationError('mağaza yanıt vermedi', 'UNAVAILABLE')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const lockKey = (source: StoreSource, ref: string) => `${source}:${ref}`;

async function lock(tx: Db, source: StoreSource, ref: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [lockKey(source, ref)]);
}

/**
 * Bir mağaza aboneliğini mağazanın GÜNCEL durumuna göre hak tablosuna işler.
 * Aynı abonelik için mağazadan okuma ve veritabanına yazma tek bir işlem içinde, aboneliğe özel bir kilitle
 * sıraya alınır: eş zamanlı doğrulama ve bildirimlerde sonra okunan (daha güncel) durum sonra yazılır.
 * Kilit beklemesi ve mağaza çağrısı süreyle sınırlıdır (bağlantı havuzu tükenmesin).
 *
 * onNotFound='revoke': Google iade bildiriminde satın alma artık sorgulanamıyorsa hak aynı kilit altında kapatılır.
 *
 * Hesap bağı kuralları:
 * 1) Abonelik daha önce bir kullanıcıya bağlandıysa yalnızca o kullanıcıya aittir (makbuz paylaşımı engeli).
 * 2) Google yükseltmesinde yeni satın alma eski satın almanın (zincirin) sahibine aittir; mağazadaki hesap bağı
 *    zincir sahibinin public_id'si değilse çelişki sayılır ve yazılmaz.
 * 3) İlk kez görülüyorsa satın almadaki hesap bağı (public_id) zorunludur.
 * Oturumdaki kullanıcı sahip değilse abonelik yine de gerçek sahibine işlenir ve OTHER_ACCOUNT döner.
 */
export async function syncStoreSubscription(
  db: Db,
  source: StoreSource,
  storeRef: string,
  current: (storeRef: string) => Promise<StoreSubscription>,
  now: Date,
  sessionUser?: SessionUser,
  onNotFound: 'throw' | 'revoke' = 'throw',
): Promise<SyncResult | null> {
  return db.transaction(async (tx) => {
    await tx.query(`set local lock_timeout = '15s'`);
    await lock(tx, source, storeRef);
    let sub: StoreSubscription;
    try {
      sub = await withTimeout(current(storeRef), STORE_CALL_TIMEOUT_MS);
    } catch (err) {
      if (onNotFound === 'revoke' && err instanceof StoreVerificationError && err.kind === 'NOT_FOUND') {
        await tx.query(`update entitlements set revoked_at = coalesce(revoked_at, $3) where source = $1 and store_ref = $2`, [source, storeRef, now]);
        return null;
      }
      throw err;
    }
    return apply(tx, sub, now, sessionUser);
  });
}

type Owner = { readonly userId: string; readonly publicId: string };

async function ownerOf(tx: Db, source: StoreSource, storeRef: string): Promise<Owner | null> {
  const { rows } = await tx.query<{ user_id: string; public_id: string }>(
    `select u.id::text as user_id, u.public_id::text as public_id
       from entitlements e join users u on u.id = e.user_id
      where e.source = $1 and e.store_ref = $2
     union all
     select u.id::text, u.public_id::text
       from superseded_store_refs s join users u on u.id = s.user_id
      where s.source = $1 and s.store_ref = $2
     limit 1`,
    [source, storeRef],
  );
  const r = rows[0];
  return r ? { userId: r.user_id, publicId: r.public_id } : null;
}

async function apply(tx: Db, sub: StoreSubscription, now: Date, sessionUser?: SessionUser): Promise<SyncResult> {
  if (sub.supersedes) await lock(tx, sub.source, sub.supersedes); // zincirin eski halkası da aynı sıraya girer
  const existing = await ownerOf(tx, sub.source, sub.storeRef);
  const chainOwner = sub.supersedes ? await ownerOf(tx, sub.source, sub.supersedes) : null;

  let owner: Owner | null = existing ?? chainOwner;
  if (existing && chainOwner && existing.userId !== chainOwner.userId) return { ok: false, reason: 'UNBOUND' };
  if (owner && chainOwner && sub.accountRef && sub.accountRef !== chainOwner.publicId) return { ok: false, reason: 'UNBOUND' };

  if (!owner) {
    if (!sub.accountRef) return { ok: false, reason: 'UNBOUND' };
    const u = await tx.query<{ id: string }>('select id::text as id from users where public_id::text = $1 and deleted_at is null', [sub.accountRef]);
    if (!u.rows[0]) return { ok: false, reason: 'UNBOUND' };
    owner = { userId: u.rows[0].id, publicId: sub.accountRef };
  }

  const superseded = await tx.query('select 1 from superseded_store_refs where source = $1 and store_ref = $2', [sub.source, sub.storeRef]);
  const isSuperseded = superseded.rows.length > 0;

  // Tablo kısıtı: bitiş başlangıçtan sonra olmalı (hiç geçerli olmamış satın almada en küçük süre yazılır).
  const expiresAt = sub.expiresAt > sub.startsAt ? sub.expiresAt : new Date(sub.startsAt.getTime() + 1);
  // Destek iadesi kilidi (denetim #15): kilit [refund_locked_from, refund_locked_until] iade edilen dönemi kapsar.
  // İade sonrası ödenmiş yeni dönem hakkı yeniden açar; iade edilen dönemin kalanı geri gelmez:
  // - geçerli dönem kabulden SONRA başladıysa (Apple yenileme/yükseltme işlemi, $12): hak o dönemin başından açılır;
  // - yoksa bitiş kilidin sonrasındaysa (yenilendi; Google dönem başlangıcı vermez): hak kilit bitişinden açılır;
  // - ikisi de değilse kayıt kapalı kalır. Kilit tarihi olmayan support_revoked kaydı (geri doldurulamamış) kalıcı kapalıdır.
  const L = 'entitlements.refund_locked_until';
  const paidAfterRefund = `($12::timestamptz is not null and $12::timestamptz >= entitlements.refund_locked_from and $12::timestamptz < excluded.expires_at)`;
  const newPeriod = `(${L} is not null and (excluded.expires_at > ${L} or ${paidAfterRefund}))`;
  const written = await tx.query<{ revoked_at: Date | string | null; starts_at: Date | string; expires_at: Date | string }>(
    `insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at, revoked_at, is_test, superseded, is_trial, auto_renew,
                               store_country, store_currency, store_price_micros, store_started_at)
     values ($1, $2, $3, $4, $5, $6, case when $10::boolean then coalesce($7::timestamptz, $9::timestamptz) else $7::timestamptz end, $8, $10::boolean, $11, $13,
             $14, $15, $16, $5)
     on conflict (source, store_ref) where store_ref is not null
     do update set product = excluded.product,
                   starts_at = case when ${newPeriod}
                                    then greatest(excluded.starts_at, case when ${paidAfterRefund} then $12::timestamptz else ${L} end)
                                    else excluded.starts_at end,
                   expires_at = excluded.expires_at,
                   is_test = excluded.is_test, is_trial = excluded.is_trial, auto_renew = excluded.auto_renew,
                   -- Mağaza ülkesi/para birimi: yeni yanıt bildirmezse önceki değer korunur (0052)
                   store_country = coalesce(excluded.store_country, entitlements.store_country),
                   store_currency = coalesce(excluded.store_currency, entitlements.store_currency),
                   store_price_micros = coalesce(excluded.store_price_micros, entitlements.store_price_micros),
                   -- Alındığı tarih (0053): mağazanın ilk başlangıcı; iade kilidiyle kayan starts_at'ten bağımsız, en erken değer korunur
                   store_started_at = least(entitlements.store_started_at, excluded.store_started_at),
                   superseded = entitlements.superseded or excluded.superseded,
                   revoked_at = case when entitlements.superseded or excluded.superseded
                                       or (entitlements.support_revoked and ${L} is null)
                                       or (${L} is not null and not ${newPeriod})
                                     then coalesce(entitlements.revoked_at, excluded.revoked_at, $9)
                                     else excluded.revoked_at end
       where entitlements.user_id = excluded.user_id
     returning revoked_at, starts_at, expires_at`,
    [owner.userId, sub.source, sub.product, sub.storeRef, sub.startsAt, expiresAt, sub.revokedAt, sub.test, now, isSuperseded, sub.trial, sub.periodStart, sub.autoRenew ?? null,
     sub.country ?? null, sub.currency ?? null, sub.priceMicros ?? null],
  );
  const row = written.rows[0];
  if (!row) return { ok: false, reason: 'UNBOUND' };

  if (sub.supersedes) {
    // Eski halka kalıcı olarak kapanır; kaydı henüz yoksa da işaretlenir (sonradan "etkin" eklenemez).
    await tx.query(
      `insert into superseded_store_refs (source, store_ref, superseded_by, user_id) values ($1, $2, $3, $4)
       on conflict (source, store_ref) do nothing`,
      [sub.source, sub.supersedes, sub.storeRef, owner.userId],
    );
    await tx.query(
      `update entitlements set superseded = true, revoked_at = coalesce(revoked_at, $4)
        where source = $1 and store_ref = $2 and user_id = $3`,
      [sub.source, sub.supersedes, owner.userId, now],
    );
  }

  if (sessionUser && owner.userId !== sessionUser.userId) return { ok: false, reason: 'OTHER_ACCOUNT' };
  const entitled = row.revoked_at === null && new Date(row.starts_at) <= now && new Date(row.expires_at) > now;
  return { ok: true, userId: owner.userId, sub, entitled };
}
