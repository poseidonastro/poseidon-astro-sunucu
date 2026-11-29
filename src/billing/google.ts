import { readFileSync } from 'node:fs';

import { androidpublisher, auth, type androidpublisher_v3 } from '@googleapis/androidpublisher';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

import { GOOGLE_ISSUERS, GOOGLE_JWKS_URL } from '../auth/oidc.ts';
import { productFor, StoreVerificationError, type StoreClients, type StoreSubscription } from './store-types.ts';

/** Hak veren Google Play abonelik durumları. CANCELED: yenileme kapatıldı ama ödenen süre sonuna kadar hak sürer. */
const ENTITLED_STATES = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED']);

/**
 * Google Play aboneliğini çevirir (K26-A; purchases.subscriptionsv2). Askıda, duraklatılmış, beklemede ya da süresi
 * dolmuş abonelikte hak yoktur (revokedAt = şimdi); durum yeniden ACTIVE olursa bir sonraki bildirimde hak geri gelir.
 * obfuscatedExternalAccountId: satın almada uygulamanın verdiği kullanıcı public_id'si (hesap bağı).
 */
export function googleSubscription(v2: androidpublisher_v3.Schema$SubscriptionPurchaseV2, purchaseToken: string, now: Date): StoreSubscription {
  // Bekleyen ödeme (ör. nakit/havale): henüz hak yok, onay da verilmez; ödeme tamamlanınca RTDN gelir (Codex incelemesi).
  if (v2.subscriptionState === 'SUBSCRIPTION_STATE_PENDING') throw new StoreVerificationError('ödeme bekliyor', 'PENDING');
  if (v2.subscriptionState === 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED') throw new StoreVerificationError('bekleyen ödeme iptal edildi');
  const item = (v2.lineItems ?? []).reduce<androidpublisher_v3.Schema$SubscriptionPurchaseLineItem | null>(
    (best, li) => (!best || (li.expiryTime ?? '') > (best.expiryTime ?? '') ? li : best),
    null,
  );
  if (!item?.expiryTime || !v2.startTime) throw new StoreVerificationError('abonelik bilgisi eksik');
  const entitled = ENTITLED_STATES.has(v2.subscriptionState ?? '');
  const account = v2.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? null;
  return {
    source: 'google_play',
    storeRef: purchaseToken,
    accountRef: account ? account.toLowerCase() : null,
    product: productFor(item.productId),
    storeProductId: item.productId!,
    startsAt: new Date(v2.startTime),
    expiresAt: new Date(item.expiryTime),
    periodStart: null, // subscriptionsv2 geçerli dönemin başlangıcını vermez
    revokedAt: entitled ? null : now,
    supersedes: v2.linkedPurchaseToken ?? null,
    needsAck: entitled && v2.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING',
    test: !!v2.testPurchase,
    trial: !!item.offerPhase?.freeTrial,
  };
}

export type GooglePlayConfig = {
  readonly packageName: string;
  /** Play Console'a bağlı hizmet hesabının JSON anahtar dosyası (depoya girmez; sunucuda gizli dosya). */
  readonly serviceAccountFile: string;
  /** Pub/Sub push aboneliğinde tanımlanan kitle (genellikle bildirim uç noktasının tam adresi). */
  readonly pushAudience: string;
  /** Pub/Sub push isteğini imzalayan hizmet hesabının e-postası. */
  readonly pushServiceAccount: string;
  /** Testlerde yerel anahtar seti. */
  readonly pushKeys?: JWTVerifyGetKey;
};

/** Pub/Sub push isteğinin gerçekten Google'dan ve bizim aboneliğimizden geldiğini doğrular. */
export function createPushVerifier(config: Pick<GooglePlayConfig, 'pushAudience' | 'pushServiceAccount' | 'pushKeys'>) {
  const keys = config.pushKeys ?? createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
  return async (header: string | undefined): Promise<boolean> => {
    const token = header?.match(/^Bearer ([A-Za-z0-9._-]+)$/)?.[1];
    if (!token) return false;
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: GOOGLE_ISSUERS,
        audience: config.pushAudience,
        algorithms: ['RS256'],
        clockTolerance: 30,
      });
      return payload['email'] === config.pushServiceAccount && (payload['email_verified'] === true || payload['email_verified'] === 'true');
    } catch {
      return false;
    }
  };
}

export function createGoogleStore(config: GooglePlayConfig, now: () => Date): NonNullable<StoreClients['google']> {
  const client = androidpublisher({
    version: 'v3',
    // Anahtar dosyası açılışta okunur: eksik/bozuk dosya sunucu başlarken fark edilir.
    auth: new auth.GoogleAuth({
      credentials: JSON.parse(readFileSync(config.serviceAccountFile, 'utf8')) as Record<string, string>,
      scopes: ['https://www.googleapis.com/auth/androidpublisher'],
    }),
  });
  return {
    packageName: config.packageName,
    async current(purchaseToken) {
      let data;
      try {
        data = (await client.purchases.subscriptionsv2.get({ packageName: config.packageName, token: purchaseToken })).data;
      } catch (err) {
        const status = (err as { code?: number; status?: number }).code ?? (err as { status?: number }).status;
        if (status === 400 || status === 404 || status === 410) throw new StoreVerificationError('satın alma Google Play’de bulunamadı', 'NOT_FOUND');
        throw new StoreVerificationError('Google Play’e ulaşılamadı', 'UNAVAILABLE');
      }
      return googleSubscription(data, purchaseToken, now());
    },
    async acknowledge(sub) {
      try {
        await client.purchases.subscriptions.acknowledge({ packageName: config.packageName, subscriptionId: sub.storeProductId, token: sub.storeRef });
      } catch {
        throw new StoreVerificationError('Google Play onayı başarısız', 'UNAVAILABLE');
      }
    },
    verifyPush: createPushVerifier(config),
    async oneTime(productId, purchaseToken) {
      let data;
      try {
        data = (await client.purchases.products.get({ packageName: config.packageName, productId, token: purchaseToken })).data;
      } catch (err) {
        const status = (err as { code?: number; status?: number }).code ?? (err as { status?: number }).status;
        if (status === 400 || status === 404 || status === 410) throw new StoreVerificationError('satın alma Google Play’de bulunamadı', 'NOT_FOUND');
        throw new StoreVerificationError('Google Play’e ulaşılamadı', 'UNAVAILABLE');
      }
      // purchaseState: 0 satın alındı, 1 iptal, 2 bekliyor; purchaseType 0: test satın alması
      const state = data.purchaseState === 0 ? 'purchased' : data.purchaseState === 2 ? 'pending' : 'cancelled';
      return {
        source: 'google_play', transactionId: purchaseToken, productId: data.productId ?? productId,
        accountRef: data.obfuscatedExternalAccountId ? data.obfuscatedExternalAccountId.toLowerCase() : null,
        purchasedAt: new Date(Number(data.purchaseTimeMillis ?? 0)), state, revoked: data.purchaseState === 1,
        consumed: data.consumptionState === 1, test: data.purchaseType === 0, orderId: data.orderId ?? null,
      };
    },
    async refund(orderId) {
      try {
        await client.orders.refund({ packageName: config.packageName, orderId, revoke: true });
      } catch {
        throw new StoreVerificationError('Google Play iade işlemi başarısız', 'UNAVAILABLE');
      }
    },
    async consume(productId, purchaseToken) {
      try {
        await client.purchases.products.consume({ packageName: config.packageName, productId, token: purchaseToken });
      } catch {
        throw new StoreVerificationError('Google Play tüketim işlemi başarısız', 'UNAVAILABLE');
      }
    },
  };
}
