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

/**
 * Tek seferlik ürün (Profesyonel Rektifikasyon, K56): App Store tüketilebilir ürün, Google Play tek seferlik ürün.
 * Mağazanın imzalı yanıtından okunur; uygulamanın bildirdiği değere güvenilmez.
 */
export type OneTimePurchase = {
  readonly source: StoreSource;
  /** Apple transactionId, Google purchaseToken (mağazada tekil). */
  readonly transactionId: string;
  readonly productId: string;
  /** Satın almada uygulamanın verdiği hesap bağı (Apple appAccountToken, Google obfuscatedAccountId = public_id). */
  readonly accountRef: string | null;
  readonly purchasedAt: Date;
  readonly state: 'purchased' | 'pending' | 'cancelled';
  /** İade ya da iptal (Apple revocationDate, Google purchaseState=1). */
  readonly revoked: boolean;
  /** Google: tüketildi mi (consumptionState). Apple tüketilebilirlerde uygulama işlemi bitirir. */
  readonly consumed: boolean;
  readonly test: boolean;
  /** Google sipariş kimliği (destek ve açık iade için); Apple'da null. */
  readonly orderId?: string | null;
};

/** Mağaza istemcileri. Yapılandırılmamış mağaza null'dır (uç nokta 503 döner). */
export type StoreClients = {
  readonly apple: {
    /** Uygulamanın bildirdiği işlem kimliğinden aboneliğin kalıcı kimliğini (originalTransactionId) ve ortamını bulur. */
    resolveRef(transactionId: string): Promise<AppleRef>;
    /** Aboneliğin güncel durumu (App Store Server API, son işlem + yenileme bilgisi). preferSandbox: önce denenecek ortam. */
    current(originalTransactionId: string, preferSandbox?: boolean): Promise<StoreSubscription>;
    /** App Store Server Notifications V2: imzayı doğrular, ilgili aboneliğin kimliğini döner; abonelik dışıysa null. */
    refFromNotification(signedPayload: string): Promise<AppleRef | null>;
    /** Tek seferlik ürün işleminin güncel durumu (getTransactionInfo + imza doğrulaması). */
    oneTime(transactionId: string): Promise<OneTimePurchase>;
    /** İade/iptal bildirimi tek seferlik (tüketilebilir) ürün içinse işlem kimliği; değilse null. İmza doğrulanır. */
    refundedOneTime(signedPayload: string): Promise<string | null>;
  } | null;
  readonly google: {
    readonly packageName: string;
    /** Google Play Developer API (subscriptionsv2) ile satın alma belirtecinin güncel durumu. */
    current(purchaseToken: string): Promise<StoreSubscription>;
    /** Hakkı kaydedilmiş satın almayı Google'a onaylar (acknowledge). */
    acknowledge(sub: StoreSubscription): Promise<void>;
    /** Pub/Sub push isteğindeki Google imzalı kimlik belgesini doğrular (RTDN). */
    verifyPush(authorizationHeader: string | undefined): Promise<boolean>;
    /** Tek seferlik ürünün güncel durumu (purchases.products.get). */
    oneTime(productId: string, purchaseToken: string): Promise<OneTimePurchase>;
    /** Hak kaydedildikten sonra tüketilebilir ürünü tüketir (yeniden satın alınabilsin; tüketilmezse 3 günde iade edilir). */
    consume(productId: string, purchaseToken: string): Promise<void>;
    /** Reddedilen satın almayı açıkça iade eder ve hakkı geri alır (orders.refund, revoke). Süre dolmasına bırakılmaz. */
    refund(orderId: string): Promise<void>;
  } | null;
};
