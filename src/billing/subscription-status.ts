import type { Db } from '../db/types.ts';
import { currentPlan, isPermanent, premiumPromoUntil } from './entitlements.ts';

/**
 * Abonelik yönetimi ekranı için doğrulanmış abonelik bilgisi (abonelik yönetimi revizyonu 04.12.2026 §3–§4).
 * Kaynak yalnız sunucudaki hak kayıtlarıdır (mağazadan doğrulanmış); cihaz türünden tahmin yapılmaz.
 *
 * - kaynak 'magaza'   → abonelik nesnesi dolu; platform satın almanın yapıldığı mağazadır (yönlendirme buna göre).
 * - kaynak 'manuel'   → elle verilmiş Premium (destek/aile). Mağaza yönlendirmesi yapılmaz.
 * - kaynak 'promosyon'→ tanıtım dönemi Premium'u. Mağaza yönlendirmesi yapılmaz.
 * - abonelik null ve geçmişte mağaza kaydı yoksa platform bilinmez; ekran iki mağazayı da gösterir.
 *
 * Mağaza aboneliği varsa (etkin ya da sona ermiş) bilgisi her durumda döner: kullanıcı sona ermiş aboneliğini de görür.
 * Başka hesaba taşınmış (superseded) kayıtlar dikkate alınmaz.
 */
export type StorePlatform = 'app_store' | 'google_play';
export type SubscriptionState = 'aktif' | 'deneme' | 'yenileme-kapali' | 'sona-erdi' | 'iptal-iade';

export type SubscriptionStatus = {
  readonly uyelik: 'premium' | 'ucretsiz';
  readonly kaynak: 'magaza' | 'manuel' | 'promosyon' | null;
  readonly premiumUntil: string | null;
  readonly suresiz: boolean;
  readonly abonelik: null | {
    readonly platform: StorePlatform;
    readonly paket: 'premium-aylik' | 'premium-6aylik' | 'premium-yillik';
    readonly baslangic: string;
    readonly bitis: string;
    readonly otomatikYenileme: boolean | null;
    readonly durum: SubscriptionState;
    readonly test: boolean;
  };
};

type Row = {
  source: StorePlatform; product: 'premium-aylik' | 'premium-6aylik' | 'premium-yillik';
  starts_at: Date | string; expires_at: Date | string; revoked_at: Date | string | null;
  auto_renew: boolean | null; is_trial: boolean; is_test: boolean;
};

const iso = (d: Date | string) => new Date(d).toISOString();

/** Satın alma platformu ve paketi (destek talebine başvuru anı bilgisi olarak yazılır). */
export async function purchaseSnapshot(db: Db, userId: string, now: Date): Promise<{ source: StorePlatform | 'manuel' | 'promosyon' | null; product: string | null }> {
  const s = await subscriptionStatus(db, userId, now);
  if (s.abonelik) return { source: s.abonelik.platform, product: s.abonelik.paket };
  if (s.kaynak === 'manuel' || s.kaynak === 'promosyon') return { source: s.kaynak, product: null };
  return { source: null, product: null };
}

export async function subscriptionStatus(db: Db, userId: string, now: Date): Promise<SubscriptionStatus> {
  const plan = await currentPlan(db, userId, now);

  // En güncel mağaza kaydı: önce şu an geçerli olan, yoksa en son biten.
  const { rows } = await db.query<Row>(
    `select source, product, starts_at, expires_at, revoked_at, auto_renew, is_trial, is_test
       from entitlements
      where user_id = $1 and source in ('app_store', 'google_play') and not superseded
      order by (revoked_at is null and starts_at <= $2 and expires_at > $2) desc, expires_at desc, id desc
      limit 1`,
    [userId, now],
  );
  const r = rows[0];
  const storeActive = !!r && r.revoked_at === null && new Date(r.starts_at) <= now && new Date(r.expires_at) > now;

  let abonelik: SubscriptionStatus['abonelik'] = null;
  if (r) {
    // Süresi dolmadan geri alınmış kayıt: mağaza iadesi/iptali (Apple revocation, Google iade). Diğer etkin olmayanlar: sona erdi.
    const cutShort = r.revoked_at !== null && new Date(r.expires_at) > now;
    const durum: SubscriptionState = !storeActive ? (cutShort ? 'iptal-iade' : 'sona-erdi')
      : r.is_trial ? 'deneme'
      : r.auto_renew === false ? 'yenileme-kapali'
      : 'aktif';
    abonelik = {
      platform: r.source, paket: r.product, baslangic: iso(r.starts_at), bitis: iso(r.expires_at),
      otomatikYenileme: r.auto_renew, durum, test: r.is_test,
    };
  }

  let kaynak: SubscriptionStatus['kaynak'] = null;
  if (plan.premium) {
    if (storeActive) kaynak = 'magaza';
    else {
      const manual = await db.query(
        `select 1 from entitlements where user_id = $1 and source = 'manuel' and revoked_at is null and starts_at <= $2 and expires_at > $2 limit 1`,
        [userId, now],
      );
      const promo = premiumPromoUntil();
      kaynak = manual.rows.length ? 'manuel' : promo && promo > now ? 'promosyon' : null;
    }
  }

  return {
    uyelik: plan.premium ? 'premium' : 'ucretsiz',
    kaynak,
    premiumUntil: plan.premiumUntil,
    suresiz: !!plan.premiumUntil && isPermanent(plan.premiumUntil),
    abonelik,
  };
}
