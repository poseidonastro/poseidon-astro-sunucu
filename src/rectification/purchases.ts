import type { Db } from '../db/types.ts';
import type { OneTimePurchase } from '../billing/store-types.ts';
import { currentPlan } from '../billing/entitlements.ts';

/**
 * Profesyonel Rektifikasyon satın alma ve başvuru hakkı (talimat §10–§12, K56; 24.11.2026).
 * - Fiyat merkezi ayardan (rectification_settings); ekranlara sabitlenmez (§11).
 * - Satın alma yalnızca mağazanın imzalı yanıtıyla hakka dönüşür; uygulamanın bildirdiği değere güvenilmez (§11.1).
 * - Aynı mağaza işlemi tek kez kaydedilir ve tek hak oluşturur (unique store+transaction, unique purchase_id).
 * - Hesap bağı (Apple appAccountToken / Google obfuscatedAccountId = kullanıcının public_id'si) başka hesaba aitse hak verilmez.
 * - Premium indirimli ürün yalnızca satın alma anında ya da doğrulama anında Premium olan hesaba verilir (§8.3: normal
 *   kullanıcı 750 TL ürünüyle satın alamaz); aktif Premium kullanıcıya standart ürün sunulmaz (teklif uç noktası).
 */
export const RECT_PRODUCTS = { standard: 'rectification_standard', premium: 'rectification_premium' } as const;
export type RectProduct = (typeof RECT_PRODUCTS)[keyof typeof RECT_PRODUCTS];
export const isRectProduct = (p: string): p is RectProduct => p === RECT_PRODUCTS.standard || p === RECT_PRODUCTS.premium;

export type RectSettings = {
  readonly standardPriceKurus: number; readonly premiumPriceKurus: number; readonly currency: 'TRY';
  readonly acceptingApplications: boolean; readonly weeklyCapacity: number; readonly deliveryDays: number;
  readonly externalExportEnabled: boolean; readonly sensitiveCategoriesEnabled: boolean; readonly adminEmailAttachmentsEnabled: boolean;
  readonly engineConfig: unknown | null; readonly engineConfigVersion: string | null;
};

export async function getSettings(db: Db): Promise<RectSettings> {
  const { rows } = await db.query<Record<string, unknown>>('select * from rectification_settings where id = 1');
  const r = rows[0]!;
  return {
    standardPriceKurus: Number(r.standard_price_kurus), premiumPriceKurus: Number(r.premium_price_kurus), currency: 'TRY',
    acceptingApplications: !!r.accepting_applications, weeklyCapacity: Number(r.weekly_capacity), deliveryDays: Number(r.delivery_days),
    externalExportEnabled: !!r.external_export_enabled, sensitiveCategoriesEnabled: !!r.sensitive_categories_enabled,
    adminEmailAttachmentsEnabled: !!r.admin_email_attachments_enabled,
    engineConfig: r.engine_config ?? null, engineConfigVersion: (r.engine_config_version as string | null) ?? null,
  };
}

/** Kullanıcıya sunulan teklif: Premium durumu sunucuda belirlenir; hangi ürünün satın alınacağına sunucu karar verir. */
export async function offerFor(db: Db, userId: string, now: Date) {
  const [s, plan, week] = await Promise.all([getSettings(db), currentPlan(db, userId, now),
    // §50: haftalık kapasite (0 = sınırsız): son 7 günde satılan haklar sınıra ulaşınca yeni satış geçici olarak durur
    db.query<{ n: string }>("select count(*)::text as n from rectification_purchases where verification_status = 'verified' and refund_status = 'none' and purchased_at > $1::timestamptz - interval '7 days'", [now])]);
  const premium = plan.premium;
  const full = s.weeklyCapacity > 0 && Number(week.rows[0]!.n) >= s.weeklyCapacity;
  return {
    premium,
    productId: premium ? RECT_PRODUCTS.premium : RECT_PRODUCTS.standard,
    priceKurus: premium ? s.premiumPriceKurus : s.standardPriceKurus,
    standardPriceKurus: s.standardPriceKurus,
    premiumPriceKurus: s.premiumPriceKurus,
    currency: s.currency,
    acceptingApplications: s.acceptingApplications && !full,
    capacityFull: full,
    deliveryDays: s.deliveryDays,
  };
}

export type GrantResult =
  | { readonly status: 'granted' | 'already'; readonly rightId: string }
  | { readonly status: 'pending' }
  | { readonly status: 'other_account' }
  | { readonly status: 'unbound' }
  | { readonly status: 'not_allowed'; readonly reason: 'product' | 'premium' | 'revoked' };

/**
 * Doğrulanmış mağaza satın almasını hakka çevirir (tekil ve işlem içinde). Bekleyen işlem hak vermez (§11.1).
 * Dönen 'granted'/'already' işlemin mağazada bitirilebileceğini; 'pending' bitirilmemesi gerektiğini bildirir.
 */
export async function grantFromPurchase(db: Db, user: { userId: string; publicId: string }, p: OneTimePurchase, now: Date, prices: Pick<RectSettings, 'standardPriceKurus' | 'premiumPriceKurus'>): Promise<GrantResult> {
  if (!isRectProduct(p.productId)) return { status: 'not_allowed', reason: 'product' };
  if (p.state === 'pending') return { status: 'pending' };
  if (p.state === 'cancelled' || p.revoked) return { status: 'not_allowed', reason: 'revoked' };
  // Hesap bağı zorunlu (abonelikteki UNBOUND kuralı): bağsız satın alma ilk doğrulayan hesaba verilmez (denetçi Ö2)
  if (!p.accountRef) return { status: 'unbound' };
  if (p.accountRef.toLowerCase() !== user.publicId.toLowerCase()) return { status: 'other_account' };
  return db.transaction(async (tx) => {
    const existing = await tx.query<{ user_id: string; right: string | null; rejected: string | null }>(
      `select p.user_id::text as user_id, r.public_id::text as right, p.rejection_reason as rejected from rectification_purchases p
         left join rectification_rights r on r.purchase_id = p.id where p.store = $1 and p.transaction_id = $2`,
      [p.source, p.transactionId],
    );
    if (existing.rows[0]) {
      if (existing.rows[0].user_id !== String(user.userId)) return { status: 'other_account' } as const;
      if (existing.rows[0].rejected) return { status: 'not_allowed', reason: 'premium' } as const;
      return { status: 'already', rightId: existing.rows[0].right! } as const;
    }
    // Premium ürünü: satın alma ya da doğrulama anında Premium olmalı
    const premiumNow = (await currentPlan(tx, user.userId, now)).premium;
    if (p.productId === RECT_PRODUCTS.premium && !premiumNow && !(await currentPlan(tx, user.userId, p.purchasedAt)).premium) {
      // Ödeme kaydedilir ama hak verilmez; yönetici iade sürecine alır (denetçi Ö3). Aynı işlem tekrar gelirse yeni kayıt açılmaz.
      await tx.query(
        `insert into rectification_purchases (user_id, product_id, store, transaction_id, amount_kurus, premium_at_purchase, verification_status, rejection_reason, test, purchased_at, verified_at)
         values ($1, $2, $3, $4, $5, false, 'failed', 'premium_degil', $6, $7, $8) on conflict (store, transaction_id) do nothing`,
        [user.userId, p.productId, p.source, p.transactionId, prices.premiumPriceKurus, p.test, p.purchasedAt, now]);
      await tx.query("insert into rectification_audit_logs (actor_id, action, result, detail) values ($1, 'odeme_premium_degil', 'reddedildi', $2)", [user.userId, JSON.stringify({ store: p.source, productId: p.productId })]);
      return { status: 'not_allowed', reason: 'premium' } as const;
    }
    const amount = p.productId === RECT_PRODUCTS.premium ? prices.premiumPriceKurus : prices.standardPriceKurus;
    const ins = await tx.query<{ id: string }>(
      `insert into rectification_purchases (user_id, product_id, store, transaction_id, amount_kurus, premium_at_purchase, verification_status, test, purchased_at, verified_at)
       values ($1, $2, $3, $4, $5, $6, 'verified', $7, $8, $9) returning id`,
      [user.userId, p.productId, p.source, p.transactionId, amount, premiumNow, p.test, p.purchasedAt, now],
    );
    const right = await tx.query<{ public_id: string }>(
      'insert into rectification_rights (user_id, purchase_id) values ($1, $2) returning public_id::text',
      [user.userId, ins.rows[0]!.id],
    );
    return { status: 'granted', rightId: right.rows[0]!.public_id } as const;
  });
}

export type RightView = { readonly id: string; readonly status: string; readonly createdAt: string; readonly applicationId: string | null; readonly productId: string; readonly test: boolean };

/** Kullanıcının hakları (sunucuda; cihaz değişse de korunur, §10.2). */
export async function listRights(db: Db, userId: string): Promise<RightView[]> {
  const { rows } = await db.query<{ id: string; status: string; created_at: Date; application_id: string | null; product_id: string; test: boolean }>(
    `select r.public_id::text as id, r.status, r.created_at, a.public_id::text as application_id, p.product_id, p.test
       from rectification_rights r
       join rectification_purchases p on p.id = r.purchase_id
       left join rectification_applications a on a.right_id = r.id
      where r.user_id = $1 order by r.created_at desc`,
    [userId],
  );
  return rows.map((r) => ({ id: r.id, status: r.status, createdAt: new Date(r.created_at).toISOString(), applicationId: r.application_id, productId: r.product_id, test: r.test }));
}

/**
 * Sonradan gelen iade/iptal (denetçi Ö4): satın alma iade edildi işaretlenir. Hak kullanılmamışsa (available/reserved) kapanır
 * ve taslak iptal edilir; gönderilmiş başvuru otomatik iptal edilmez (hizmet koşullarına göre yönetici karar verir, §12),
 * denetim kaydına yazılır. Bilinmeyen işlem için false döner (abonelik akışına devam edilir).
 */
export async function markRefunded(db: Db, store: 'app_store' | 'google_play', transactionId: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const p = await tx.query<{ id: string; user_id: string }>(
      "update rectification_purchases set refund_status = 'refunded', refunded_at = coalesce(refunded_at, $3) where store = $1 and transaction_id = $2 returning id::text, user_id::text",
      [store, transactionId, now]);
    if (!p.rows[0]) return false;
    const r = await tx.query<{ id: string; status: string }>('select id::text, status from rectification_rights where purchase_id = $1 for update', [p.rows[0].id]);
    const right = r.rows[0];
    let action = 'iade_kaydedildi';
    if (right && (right.status === 'available' || right.status === 'reserved')) {
      await tx.query("update rectification_rights set status = 'refunded', closed_at = $2 where id = $1", [right.id, now]);
      const app = await tx.query<{ id: string }>("select id::text from rectification_applications where right_id = $1 and status = 'draft'", [right.id]);
      if (app.rows[0]) {
        await tx.query("update rectification_applications set status = 'cancelled' where id = $1", [app.rows[0].id]);
        await tx.query("insert into rectification_status_history (application_id, old_status, new_status) values ($1, 'draft', 'cancelled')", [app.rows[0].id]);
      }
      action = 'iade_hak_kapatildi';
    } else if (right?.status === 'used') {
      action = 'iade_kullanilmis_hak';
    }
    const appId = right ? (await tx.query<{ id: string }>('select id::text from rectification_applications where right_id = $1', [right.id])).rows[0]?.id ?? null : null;
    await tx.query("insert into rectification_audit_logs (actor_id, application_id, action, result, detail) values (null, $1, $2, 'ok', $3)", [appId, action, JSON.stringify({ store })]);
    return true;
  });
}

/** Google tüketim işlemi başarısız kalmış satın almalar (denetçi Ö5): uzlaştırma işi yeniden dener. */
export async function retryGoogleConsumes(db: Db, consume: (productId: string, token: string) => Promise<void>, now: Date): Promise<{ consumed: number; failed: number }> {
  const { rows } = await db.query<{ product_id: string; transaction_id: string }>(
    "select product_id, transaction_id from rectification_purchases where store = 'google_play' and consumed_at is null and verification_status = 'verified' and refund_status = 'none'");
  let consumed = 0, failed = 0;
  for (const r of rows) {
    try { await consume(r.product_id, r.transaction_id); await markConsumed(db, r.transaction_id, now); consumed++; } catch { failed++; }
  }
  return { consumed, failed };
}

export async function markConsumed(db: Db, transactionId: string, now: Date): Promise<void> {
  await db.query("update rectification_purchases set consumed_at = coalesce(consumed_at, $2) where store = 'google_play' and transaction_id = $1", [transactionId, now]);
}
