import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  APIException,
  AppStoreServerAPIClient,
  Environment,
  OfferDiscountType,
  SignedDataVerifier,
  Status,
  VerificationException,
  VerificationStatus,
  type JWSRenewalInfoDecodedPayload,
  type JWSTransactionDecodedPayload,
} from '@apple/app-store-server-library';

import { productFor, StoreVerificationError, type StoreClients, type StoreSubscription } from './store-types.ts';

/**
 * App Store aboneliklerini çevirir (K26-A). Durum her zaman Apple'ın imzalı verisinden okunur:
 * - ACTIVE: süre sonuna kadar hak var.
 * - BILLING_GRACE_PERIOD: ödeme sorunu ek süresi sonuna kadar hak var (Apple önerisi).
 * - BILLING_RETRY / EXPIRED: hak yok (bitiş tarihi geçmiştir).
 * - REVOKED ya da revocationDate: iade/aile paylaşımından çıkarma → hak geri alınır.
 * appAccountToken: satın almada uygulamanın verdiği kullanıcı public_id'si (hesap bağı).
 */
export function appleSubscription(
  tx: JWSTransactionDecodedPayload,
  status: number | undefined,
  renewal: JWSRenewalInfoDecodedPayload | null,
): StoreSubscription {
  if (!tx.originalTransactionId || !tx.expiresDate || !tx.originalPurchaseDate) {
    throw new StoreVerificationError('abonelik işlemi değil');
  }
  const grace = status === Status.BILLING_GRACE_PERIOD && renewal?.gracePeriodExpiresDate ? renewal.gracePeriodExpiresDate : null;
  const revoked = status === Status.REVOKED || tx.revocationDate ? new Date(tx.revocationDate ?? tx.signedDate ?? 0) : null;
  return {
    source: 'app_store',
    storeRef: tx.originalTransactionId,
    accountRef: tx.appAccountToken ? tx.appAccountToken.toLowerCase() : null,
    product: productFor(tx.productId),
    storeProductId: tx.productId!,
    startsAt: new Date(tx.originalPurchaseDate),
    expiresAt: new Date(Math.max(tx.expiresDate, grace ?? 0)),
    periodStart: tx.purchaseDate ? new Date(tx.purchaseDate) : null,
    revokedAt: revoked,
    supersedes: null,
    needsAck: false,
    test: tx.environment === Environment.SANDBOX || tx.environment === 'Sandbox',
    trial: String(tx.offerDiscountType) === OfferDiscountType.FREE_TRIAL,
  };
}

export type AppleStoreConfig = {
  readonly bundleId: string;
  readonly environment: 'Sandbox' | 'Production';
  readonly keyId: string;
  readonly issuerId: string;
  /** .p8 özel anahtar dosyası (depoya girmez; sunucuda gizli dosya). */
  readonly privateKeyPath: string;
  /** Üretimde zorunlu: App Store Connect'teki sayısal uygulama kimliği. */
  readonly appAppleId?: number;
};

const ROOT_CERT = fileURLToPath(new URL('../../certs/apple/AppleRootCA-G3.cer', import.meta.url));

/**
 * Production ortamında Sandbox da denenir: App Review ve TestFlight satın almaları Sandbox'tadır ve canlı sunucuda
 * doğrulanabilmelidir (Apple'ın önerdiği sıra: önce Production, bulunamazsa Sandbox). Sandbox kayıtları is_test işaretlenir.
 */
export function createAppleStore(config: AppleStoreConfig): NonNullable<StoreClients['apple']> {
  const key = readFileSync(config.privateKeyPath, 'utf8');
  const root = [readFileSync(ROOT_CERT)];
  const envs = config.environment === 'Production' ? [Environment.PRODUCTION, Environment.SANDBOX] : [Environment.SANDBOX];
  const sides = envs.map((env) => ({
    sandbox: env === Environment.SANDBOX,
    client: new AppStoreServerAPIClient(key, config.keyId, config.issuerId, config.bundleId, env),
    verifier: new SignedDataVerifier(root, true, env, config.bundleId, env === Environment.PRODUCTION ? config.appAppleId : undefined),
  }));

  /**
   * Her ortamda sırayla dener; yalnızca "bulunamadı/başka ortam" durumunda bir sonrakine geçer.
   * preferSandbox: ortam önceden biliniyorsa (bildirim, ilk doğrulama) önce o ortam denenir (Codex incelemesi).
   */
  async function firstFound<T>(fn: (side: (typeof sides)[number]) => Promise<T>, preferSandbox?: boolean): Promise<T> {
    const ordered = preferSandbox === undefined ? sides : [...sides].sort((a, b) => Number(b.sandbox === preferSandbox) - Number(a.sandbox === preferSandbox));
    let last: StoreVerificationError | null = null;
    for (const side of ordered) {
      try {
        return await fn(side);
      } catch (err) {
        last = classify(err);
        if (last.kind !== 'NOT_FOUND') throw last;
      }
    }
    throw last ?? new StoreVerificationError('işlem App Store’da bulunamadı', 'NOT_FOUND');
  }

  return {
    resolveRef: (transactionId) =>
      firstFound(async ({ client, verifier, sandbox }) => {
        const info = await client.getTransactionInfo(transactionId);
        if (!info.signedTransactionInfo) throw new StoreVerificationError('işlem App Store’da bulunamadı', 'NOT_FOUND');
        const tx = await verifier.verifyAndDecodeTransaction(info.signedTransactionInfo);
        if (!tx.originalTransactionId || !tx.expiresDate) throw new StoreVerificationError('abonelik işlemi değil');
        return { ref: tx.originalTransactionId, sandbox };
      }),

    current: (originalTransactionId, preferSandbox) =>
      firstFound(async ({ client, verifier }) => {
        const statuses = await client.getAllSubscriptionStatuses(originalTransactionId);
        const last = statuses.data
          ?.flatMap((g) => g.lastTransactions ?? [])
          .find((t) => t.originalTransactionId === originalTransactionId);
        // Güncel durum yoksa karar verilmez; mevcut hak değiştirilmez, işlem yeniden denenir (Codex incelemesi).
        if (!last?.signedTransactionInfo) throw new StoreVerificationError('abonelik durumu alınamadı', 'UNAVAILABLE');
        const tx = await verifier.verifyAndDecodeTransaction(last.signedTransactionInfo);
        const renewal = last.signedRenewalInfo ? await verifier.verifyAndDecodeRenewalInfo(last.signedRenewalInfo) : null;
        return appleSubscription(tx, last.status, renewal);
      }, preferSandbox),

    oneTime: (transactionId) =>
      firstFound(async ({ client, verifier, sandbox }) => {
        const info = await client.getTransactionInfo(transactionId);
        if (!info.signedTransactionInfo) throw new StoreVerificationError('işlem App Store’da bulunamadı', 'NOT_FOUND');
        const tx = await verifier.verifyAndDecodeTransaction(info.signedTransactionInfo);
        // Yalnız tüketilebilir ürün; adet 1 (birden çok adet tek hak vermez, denetçi kontrolü)
        if (!tx.transactionId || !tx.productId || !tx.purchaseDate || tx.expiresDate || String(tx.type) !== 'Consumable') throw new StoreVerificationError('tek seferlik ürün işlemi değil');
        if ((tx.quantity ?? 1) !== 1) throw new StoreVerificationError('birden çok adetli satın alma desteklenmiyor');
        return {
          source: 'app_store', transactionId: tx.transactionId, productId: tx.productId, accountRef: tx.appAccountToken ? tx.appAccountToken.toLowerCase() : null,
          purchasedAt: new Date(tx.purchaseDate), state: 'purchased', revoked: !!tx.revocationDate, consumed: false, test: sandbox,
        };
      }),

    async refundedOneTime(signedPayload) {
      for (const { verifier } of sides) {
        try {
          const n = await verifier.verifyAndDecodeNotification(signedPayload);
          if (!['REFUND', 'REVOKE'].includes(String(n.notificationType)) || !n.data?.signedTransactionInfo) return null;
          const tx = await verifier.verifyAndDecodeTransaction(n.data.signedTransactionInfo);
          return String(tx.type) === 'Consumable' && tx.transactionId ? tx.transactionId : null;
        } catch { /* diğer ortam denenir */ }
      }
      return null;
    },

    async refFromNotification(signedPayload) {
      let retryable: StoreVerificationError | null = null;
      for (const { verifier, sandbox } of sides) {
        try {
          const n = await verifier.verifyAndDecodeNotification(signedPayload);
          if (!n.data?.signedTransactionInfo) return null; // ör. TEST bildirimi
          const tx = await verifier.verifyAndDecodeTransaction(n.data.signedTransactionInfo);
          return tx.expiresDate && tx.originalTransactionId ? { ref: tx.originalTransactionId, sandbox } : null;
        } catch (err) {
          const c = classify(err);
          if (c.kind === 'UNAVAILABLE') retryable = c; // sonraki ortamın hatası geçici hatayı örtmesin
        }
      }
      throw retryable ?? new StoreVerificationError('Apple imzası doğrulanamadı');
    },
  };
}

/**
 * Apple hatalarını sınıflandırır. Yalnızca 400/404 "bulunamadı/geçersiz" sayılır; kimlik bilgisi (401/403),
 * hız sınırı (429), sunucu ve ağ hataları geçicidir: işlem bitirilmez, yeniden denenir (Codex incelemesi).
 */
function classify(err: unknown): StoreVerificationError {
  if (err instanceof StoreVerificationError) return err;
  if (err instanceof VerificationException) {
    if (err.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE) return new StoreVerificationError('Apple sertifika denetimi yapılamadı', 'UNAVAILABLE');
    // Başka ortamın (Sandbox/Production) verisi: sıradaki ortam denenir.
    if (err.status === VerificationStatus.INVALID_ENVIRONMENT) return new StoreVerificationError('başka ortam', 'NOT_FOUND');
    return new StoreVerificationError('Apple imzası doğrulanamadı');
  }
  if (err instanceof APIException && (err.httpStatusCode === 400 || err.httpStatusCode === 404)) {
    return new StoreVerificationError('işlem App Store’da bulunamadı', 'NOT_FOUND');
  }
  return new StoreVerificationError('App Store’a ulaşılamadı', 'UNAVAILABLE');
}
