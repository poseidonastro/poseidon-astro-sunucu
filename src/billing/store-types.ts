/**
 * Mağaza aboneliklerinin ortak biçimi (K26-A). Apple ve Google'dan gelen veri önce bu biçime çevrilir,
 * hak tablosuna (entitlements) tek bir yoldan yazılır. Mağaza verisine yalnızca mağazanın kendi
 * sunucusundan (imzalı yanıt / API) okunan GÜNCEL durumla güvenilir; uygulamanın gönderdiği değere ya da
 * bir bildirimin taşıdığı (eski olabilecek) duruma değil.
 */
export type StoreSource = 'app_store' | 'google_play';
export type PremiumProduct = 'premium-aylik' | 'premium-6aylik' | 'premium-yillik';

/** Mağazadaki ürün kimlikleri. Apple ve Google ürün kimliğinde tire kabul etmez; alt çizgi kullanılır. */
export const STORE_PRODUCTS: Readonly<Record<string, PremiumProduct>> = {
  premium_aylik: 'premium-aylik',
  premium_6aylik: 'premium-6aylik',
  premium_yillik: 'premium-yillik',
};

export type StoreSubscription = {
  readonly source: StoreSource;
  /** Aboneliğin mağazadaki kalıcı kimliği: Apple originalTransactionId, Google purchaseToken. */
  readonly storeRef: string;
  /** Satın almada uygulamanın verdiği hesap bağı (kullanıcının public_id'si); mağaza döndürmezse null. */
  readonly accountRef: string | null;
  readonly product: PremiumProduct;
  /** Mağazadaki ürün kimliği (Google onayı için gerekir). */
  readonly storeProductId: string;
  /**
   * Aboneliğin mağazadaki ilk başlangıcı: Apple originalPurchaseDate, Google subscriptionsv2 startTime. Yenilemede değişmez;
   * entitlements.store_started_at'e ("alındığı tarih", 0053) olduğu gibi, starts_at'e iade kilidi kuralıyla yazılır.
   */
  readonly startsAt: Date;
  /** Hakkın geçerli olduğu son an (deneme, yenileme ve ödeme sorunu ek süresi dahil). */
  readonly expiresAt: Date;
  /**
   * Geçerli (son) dönemin başladığı an: Apple son işlemin purchaseDate'i (yenileme ya da yükseltme anı).
   * Google subscriptionsv2 bunu vermez: null. Destek iadesinden SONRA başlamış bir dönem yeni ödemedir (denetim #15).
   */
  readonly periodStart: Date | null;
  /** İade/iptal/askı nedeniyle hak yoksa dolu; hak yeniden geçerli olursa null. */
  readonly revokedAt: Date | null;
  /** Google: yükseltme/düşürmede yerini aldığı eski satın alma (linkedPurchaseToken). */
  readonly supersedes: string | null;
  /** Google: satın alma henüz onaylanmadı (3 gün içinde onaylanmazsa Google iade eder). */
  readonly needsAck: boolean;
  /** Apple Sandbox ya da Google test satın alması. */
  readonly test: boolean;
  /**
   * Geçerli dönem ücretsiz deneme mi (Apple offerDiscountType = FREE_TRIAL, Google offerPhase.freeTrial).
   * Deneme dönemi ödenmiş dönem değildir: kullanılmayan süre iadesine uygun sayılmaz (denetim #16).
   */
  readonly trial: boolean;
  /**
   * Otomatik yenileme açık mı (abonelik yönetimi revizyonu 04.12.2026): Apple renewalInfo.autoRenewStatus,
   * Google lineItems[].autoRenewingPlan.autoRenewEnabled. Mağaza bildirmezse null/undefined (ekranda tahmin edilmez).
   */
  readonly autoRenew?: boolean | null;
  /**
   * Yurt dışı satın almalar (25.12.2026): mağaza ülkesi, ISO 3166-1 alpha-2 (Apple storefront alpha-3'ten çevrilir,
   * Google regionCode). Mağaza bildirmezse null/undefined; tahmin edilmez.
   */
  readonly country?: string | null;
  /** ISO 4217 para birimi (Apple currency, Google autoRenewingPlan.recurringPrice.currencyCode). Bilinmiyorsa null/undefined. */
  readonly currency?: string | null;
  /**
   * Apple işleminin fiyatı, mikro birim (Apple milibirim × 1000; App Store Connect'teki müşteri fiyatı). Google null:
   * recurringPrice vergi hariç ve indirimsizdir, Apple ile aynı anlamda olmadığı için yazılmaz.
   */
  readonly priceMicros?: number | null;
};

export type StoreErrorKind = 'INVALID' | 'NOT_FOUND' | 'UNAVAILABLE' | 'PENDING';

export class StoreVerificationError extends Error {
  readonly kind: StoreErrorKind;
  constructor(message: string, kind: StoreErrorKind = 'INVALID') {
    super(message);
    this.name = 'StoreVerificationError';
    this.kind = kind;
  }
}

export function productFor(storeProductId: string | null | undefined): PremiumProduct {
  const p = storeProductId ? STORE_PRODUCTS[storeProductId] : undefined;
  if (!p) throw new StoreVerificationError(`bilinmeyen ürün: ${storeProductId ?? '(yok)'}`);
  return p;
}

/** Apple aboneliğinin kalıcı kimliği ve doğrulandığı ortam (Sandbox: App Review / TestFlight). */
export type AppleRef = { readonly ref: string; readonly sandbox: boolean };

/** Mağaza istemcileri. Yapılandırılmamış mağaza null'dır (uç nokta 503 döner). */
export type StoreClients = {
  readonly apple: {
    /** Uygulamanın bildirdiği işlem kimliğinden aboneliğin kalıcı kimliğini (originalTransactionId) ve ortamını bulur. */
    resolveRef(transactionId: string): Promise<AppleRef>;
    /** Aboneliğin güncel durumu (App Store Server API, son işlem + yenileme bilgisi). preferSandbox: önce denenecek ortam. */
    current(originalTransactionId: string, preferSandbox?: boolean): Promise<StoreSubscription>;
    /** App Store Server Notifications V2: imzayı doğrular, ilgili aboneliğin kimliğini döner; abonelik dışıysa null. */
    refFromNotification(signedPayload: string): Promise<AppleRef | null>;
  } | null;
  readonly google: {
    readonly packageName: string;
    /** Google Play Developer API (subscriptionsv2) ile satın alma belirtecinin güncel durumu. */
    current(purchaseToken: string): Promise<StoreSubscription>;
    /** Hakkı kaydedilmiş satın almayı Google'a onaylar (acknowledge). */
    acknowledge(sub: StoreSubscription): Promise<void>;
    /** Pub/Sub push isteğindeki Google imzalı kimlik belgesini doğrular (RTDN). */
    verifyPush(authorizationHeader: string | undefined): Promise<boolean>;
  } | null;
};
