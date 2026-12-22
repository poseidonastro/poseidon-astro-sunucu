import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { L } from '../i18n/locale.ts';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { sendContractCopyOnce } from './contract-copy.ts';
import { DEV_LEGAL_CONTACT, type LegalContact } from '../privacy/legal-contact.ts';
import { currentPlan } from './entitlements.ts';
import { createRefundRequest, listRefundRequests, REFUND_DUE_DAYS, REFUND_REASONS, refundCandidates } from './refunds.ts';
import { StoreVerificationError, type StoreClients, type StoreSource, type StoreSubscription } from './store-types.ts';
import { subscriptionStatus } from './subscription-status.ts';
import { syncStoreSubscription, type SyncResult } from './subscriptions.ts';

const VerifyBody = z.discriminatedUnion('platform', [
  z.object({ platform: z.literal('ios'), transactionId: z.string().regex(/^\d{1,30}$/) }),
  z.object({ platform: z.literal('android'), purchaseToken: z.string().min(10).max(4096).regex(/^[A-Za-z0-9._:-]+$/) }),
]);
const AppleNotificationBody = z.object({ signedPayload: z.string().min(20).max(100_000) });
const PushBody = z.object({ message: z.object({ data: z.string().max(20_000) }) });
const TokenField = z.object({ purchaseToken: z.string().min(10).max(4096) });
const RtdnData = z.object({
  packageName: z.string(),
  subscriptionNotification: TokenField.optional(),
  voidedPurchaseNotification: TokenField.optional(),
  testNotification: z.object({}).passthrough().optional(),
});

const RefundBody = z.object({ reason: z.enum(REFUND_REASONS), confirm: z.literal(true) });

const notConfigured = (reply: FastifyReply) =>
  reply.status(503).send({ error: 'STORE_NOT_CONFIGURED', message: L('Mağaza bağlantısı henüz yapılandırılmadı.', 'The store connection is not set up yet.') });
const unavailable = (reply: FastifyReply) =>
  reply.status(503).send({ error: 'STORE_UNAVAILABLE', message: L('Mağazaya şu an ulaşılamıyor. Satın alımınız kaybolmaz; biraz sonra yeniden deneyin.', 'The store can’t be reached right now. Your purchase won’t be lost; please try again in a little while.') });

/**
 * Mağaza satın almaları (K26-A).
 * - POST /v1/billing/verify: uygulama satın almadan sonra (ve açılışta, geri yüklemede) çağırır. Yanıt, işlemin
 *   mağazada bitirilip bitirilemeyeceğini açıkça söyler:
 *     200 {status:'delivered'|'not_entitled'}  → bitirilebilir (hesaba işlendi)
 *     202 {status:'pending'}                   → ödeme bekliyor, BİTİRİLMEZ
 *     409 PURCHASE_OTHER_ACCOUNT               → asıl sahibinin hesabına İŞLENDİ, bitirilebilir
 *     409 PURCHASE_UNBOUND                     → sahibi çözülemedi, BİTİRİLMEZ (destek)
 *     422 / 503                                → BİTİRİLMEZ (geçersiz ya da geçici hata)
 * - POST /v1/billing/apple/notifications: App Store Server Notifications V2.
 * - POST /v1/billing/google/rtdn: Google Play gerçek zamanlı bildirimleri (Pub/Sub push).
 * Bildirim yalnızca "bu abonelikte bir şey değişti" sinyali sayılır: imza doğrulanır, durum mağazadan yeniden okunur.
 */
export function registerBillingRoutes(app: FastifyInstance, deps: AuthDeps, stores: StoreClients, legalContact: LegalContact = DEV_LEGAL_CONTACT): void {
  const { db } = deps;

  /** Google: hakkı kaydedilmiş, onaylanmamış satın almayı sunucudan onaylar (uygulama kapansa da 3 gün sınırı kaçmaz). */
  async function acknowledgeIfNeeded(result: SyncResult, request: FastifyRequest): Promise<boolean> {
    if (!result.ok || !result.entitled || !result.sub.needsAck || !stores.google) return true;
    try {
      await stores.google.acknowledge(result.sub);
      return true;
    } catch {
      request.log.warn('Google Play onayı başarısız; yeniden denenecek');
      return false;
    }
  }

  /**
   * Yeni hak açıldığında sözleşme örneği e-postası (Kullanım Koşulları §2; contract-copy.ts). Aynı satın alma için bir kez;
   * yapılandırma yoksa atlanır. Hata satın alma yanıtını değiştirmez.
   */
  async function contractCopy(result: SyncResult, request: FastifyRequest): Promise<void> {
    if (!result.ok || !result.entitled) return;
    await sendContractCopyOnce(db, deps.emailSender, request.log, result.userId, result.sub, deps.now(), legalContact);
  }

  app.post('/v1/billing/verify', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = VerifyBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: L('Satın alma bilgisi geçersiz.', 'The purchase information is invalid.') });

    const now = deps.now();
    const session = { userId: user.userId, publicId: user.publicId };
    let result: SyncResult;
    try {
      if (body.data.platform === 'ios') {
        const apple = stores.apple;
        if (!apple) return notConfigured(reply);
        const { ref, sandbox } = await apple.resolveRef(body.data.transactionId);
        result = (await syncStoreSubscription(db, 'app_store', ref, (r) => apple.current(r, sandbox), now, session))!;
      } else {
        const google = stores.google;
        if (!google) return notConfigured(reply);
        result = (await syncStoreSubscription(db, 'google_play', body.data.purchaseToken, (t) => google.current(t), now, session))!;
      }
    } catch (err) {
      if (!(err instanceof StoreVerificationError)) throw err;
      request.log.info({ platform: body.data.platform, kind: err.kind, reason: err.message }, 'satın alma doğrulanamadı');
      if (err.kind === 'PENDING') return reply.status(202).send({ status: 'pending', message: L('Ödemeniz onay bekliyor. Onaylanınca Premium otomatik açılır.', 'Your payment is awaiting approval. Premium turns on automatically once it’s approved.') });
      if (err.kind === 'UNAVAILABLE') return unavailable(reply);
      return reply.status(422).send({ error: 'PURCHASE_INVALID', message: L('Satın alma doğrulanamadı.', 'The purchase could not be verified.') });
    }

    if (!result.ok) {
      return result.reason === 'OTHER_ACCOUNT'
        ? reply.status(409).send({ error: 'PURCHASE_OTHER_ACCOUNT', message: L('Bu abonelik başka bir Poseidon Astro hesabına bağlı. Satın aldığınız hesapla giriş yapın.', 'This subscription is linked to another Poseidon Astro account. Please sign in with the account you used to purchase it.') })
        : reply.status(409).send({ error: 'PURCHASE_UNBOUND', message: L('Bu satın alma bir hesaba bağlanamadı. Destek ekibimiz yardımcı olabilir.', 'This purchase could not be linked to an account. Our support team can help.') });
    }
    await acknowledgeIfNeeded(result, request); // uygulama da işlemi bitirirken onaylar; burada başarısızlık yanıtı değiştirmez
    await contractCopy(result, request);
    return reply.status(200).send({ status: result.entitled ? 'delivered' : 'not_entitled', plan: await currentPlan(db, user.userId, now) });
  });

  // Abonelik yönetimi ekranı (revizyon 04.12.2026 §3–§4): doğrulanmış abonelik bilgisi ve satın alma platformu.
  // Web'de "Üyelik Durumumu Yenile" de yalnız bunu yeniden sorgular (§5); mağaza işlemi başlatmaz.
  app.get('/v1/billing/abonelik', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    return subscriptionStatus(db, user.userId, deps.now());
  });

  // H-06: kullanılmayan süre iadesi talebi. Kullanıcı onaylar: talep kabul edilince Premium hemen sona erer.
  app.get('/v1/billing/refund-requests', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const { eligible: e, excluded: x } = await refundCandidates(db, user.userId, deps.now());
    return {
      eligible: e ? { source: e.source, product: e.product, paidUntil: e.paidUntil.toISOString(), unusedDays: e.unusedDays } : null,
      // Etkin ama iadeye uygun olmayan abonelik (ücretsiz deneme ya da Sandbox/test; denetim #16). Uygun abonelik varsa null.
      excluded: x ? { source: x.source, product: x.product, paidUntil: x.paidUntil.toISOString(), reason: x.reason } : null,
      dueDays: REFUND_DUE_DAYS,
      requests: await listRefundRequests(db, user.userId),
    };
  });

  app.post('/v1/billing/refund-requests', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = RefundBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: L('Gerekçe seçilmeli ve koşullar onaylanmalı.', 'Please choose a reason and accept the terms.') });
    const r = await createRefundRequest(db, user.userId, body.data.reason, deps.now());
    if (!r.ok) {
      return r.reason === 'ALREADY_OPEN'
        ? reply.status(409).send({ error: 'REFUND_ALREADY_OPEN', message: L('Bu abonelik için açık bir iade talebiniz var.', 'You already have an open refund request for this subscription.') })
        : reply.status(422).send({ error: 'REFUND_NOT_ELIGIBLE', message: L('İade istenebilecek etkin bir mağaza aboneliği bulunamadı.', 'No active store subscription eligible for a refund request was found.') });
    }
    request.log.info({ refundRequest: r.request.id }, 'iade talebi alındı');
    return reply.status(201).send(r.request);
  });

  app.post('/v1/billing/apple/notifications', async (request, reply) => {
    const apple = stores.apple;
    if (!apple) return notConfigured(reply);
    const body = AppleNotificationBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY' });
    try {
      const found = await apple.refFromNotification(body.data.signedPayload);
      if (found) await sync('app_store', found.ref, (r) => apple.current(r, found.sandbox), request);
    } catch (err) {
      if (!(err instanceof StoreVerificationError)) throw err;
      // Geçici hata: 5xx → Apple bildirimi yeniden gönderir. İmza hatası: 400 (sahte istek).
      if (err.kind === 'UNAVAILABLE') return unavailable(reply);
      request.log.warn({ kind: err.kind, reason: err.message }, 'Apple bildirimi işlenemedi');
      if (err.kind === 'INVALID') return reply.status(400).send({ error: 'INVALID_SIGNATURE' });
    }
    return reply.status(200).send({ ok: true });
  });

  app.post('/v1/billing/google/rtdn', async (request, reply) => {
    const google = stores.google;
    if (!google) return notConfigured(reply);
    if (!(await google.verifyPush(request.headers.authorization))) return reply.status(401).send({ error: 'UNAUTHORIZED' });
    const body = PushBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY' });
    let data;
    try {
      data = RtdnData.parse(JSON.parse(Buffer.from(body.data.message.data, 'base64').toString('utf8')));
    } catch {
      return reply.status(400).send({ error: 'INVALID_BODY' });
    }
    if (data.packageName !== google.packageName) return reply.status(200).send({ ok: true }); // başka uygulamanın bildirimi
    const token = data.subscriptionNotification?.purchaseToken ?? data.voidedPurchaseNotification?.purchaseToken;
    if (!token) return reply.status(200).send({ ok: true }); // test ya da abonelik dışı bildirim
    try {
      // İade bildirimi ama satın alma artık sorgulanamıyor: imzalı iade bildirimine dayanarak hak aynı kilit altında kapatılır.
      const result = await sync('google_play', token, (t) => google.current(t), request, data.voidedPurchaseNotification ? 'revoke' : 'throw');
      if (result && !(await acknowledgeIfNeeded(result, request))) return unavailable(reply); // Pub/Sub yeniden dener
    } catch (err) {
      if (!(err instanceof StoreVerificationError)) throw err;
      if (err.kind === 'UNAVAILABLE') return unavailable(reply);
      request.log.warn({ kind: err.kind, reason: err.message }, 'Google bildirimi işlenemedi');
    }
    return reply.status(200).send({ ok: true });
  });

  async function sync(
    source: StoreSource, ref: string, current: (ref: string) => Promise<StoreSubscription>, request: FastifyRequest,
    onNotFound: 'throw' | 'revoke' = 'throw',
  ) {
    const result = await syncStoreSubscription(db, source, ref, current, deps.now(), undefined, onNotFound);
    // Silinmiş hesap ya da henüz doğrulanmamış satın alma: kayıt yok; uygulama doğrulayınca hak yine bağlanır.
    if (result && !result.ok) request.log.info({ source, reason: result.reason }, 'mağaza bildirimi bir hesaba bağlanmadı');
    // Uygulama doğrulamayı tamamlayamadıysa (kapandı, ağ) sözleşme örneği bildirim yolundan gönderilir; bir kez.
    if (result) await contractCopy(result, request);
    return result;
  }
}
