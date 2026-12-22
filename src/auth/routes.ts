import { L } from '../i18n/locale.ts';
import { requestUsers, type UsageRecorder } from '../usage/usage.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { currentPlan } from '../billing/entitlements.ts';
import type { Db } from '../db/types.ts';
import { acceptedTermsVersion, TERMS_VERSION } from '../privacy/terms.ts';
import { consentVersionFor } from '../privacy/consents.ts';
import { consumeNonce, issueNonce, nonceMatches, storeAppleToken } from './apple-account.ts';
import type { AppleSiwa } from './apple-siwa.ts';
import { EmailLoginLockedError, RateLimitedError, requestEmailCode, verifyEmailCode } from './email-codes.ts';
import type { EmailSender } from './email-sender.ts';
import { InvalidIdTokenError, type IdTokenVerifier } from './oidc.ts';
import { createSession, resolveSession, revokeAllSessions, revokeSession, type SessionUser } from './sessions.ts';
import { findExistingUserByEmail, findOrCreateUser, type UserRef } from './users.ts';
import { normalizeEmail } from './crypto.ts';
import type { ReviewLogin } from './review-login.ts';
import { touchLive } from '../admin/live.ts';
import { clientPlatform, recordLastPlatform, WEB_SIGNUP_MESSAGE } from './platform.ts';

export type AuthDeps = {
  readonly db: Db;
  readonly secret: string;
  readonly sessionTtlDays: number;
  /** "Beni hatırla" seçili oturumun kayan süresi (gün). Verilmezse 90. */
  readonly rememberTtlDays?: number;
  /** Oturumun açılıştan itibaren mutlak üst ömrü (gün). Verilmezse 90 (sessions.ts). */
  readonly sessionMaxDays?: number;
  readonly emailSender: EmailSender;
  readonly google: IdTokenVerifier;
  readonly apple: IdTokenVerifier;
  readonly now: () => Date;
  /** Apple yetki kodu çevirme ve iptal (H-14). Yapılandırılmamışsa null: giriş çalışır, iptal belirteci saklanmaz. */
  readonly appleSiwa?: AppleSiwa | null;
  /** Mağaza inceleme hesabı (K82-A). Yapılandırılmamışsa null/undefined: özellik kapalı. */
  readonly review?: ReviewLogin | null;
  /** K104: profil sınırları (yapılandırmadan). Verilmezse ücretsiz 5, Premium 20. */
  readonly profileLimits?: { readonly free: number; readonly premium: number };
  /** Profil kullanım takibi (talimat 02.12.2026). Verilmezse kapalı. */
  readonly usage?: UsageRecorder;
  /** Web sitesi kökenleri (ör. https://www.poseidonastro.com). Bu kökenlerden yeni hesap açılmaz (04.12.2026). */
  readonly webOrigins?: readonly string[];
  /** Yönetim paneline erişebilen hesapların e-posta adresleri (küçük harf). Boşsa panel kapalı. */
  readonly adminEmails?: readonly string[];
  /**
   * Üye e-posta listesi uçlarına (/v1/yonetim/uyeler*, /v1/yonetim/silinen*) izin verilen istemci IP'leri ya da aralıkları
   * (ör. 203.0.113.5, 203.0.113.0/24). Boşsa bu uçlar kapalıdır (404). K68 IP katmanının uygulama içi karşılığı.
   */
  readonly adminIps?: readonly string[];
};

/** "Beni hatırla" (06.12.2026): isteğe bağlı; eski istemciler göndermez. */
const Remember = { remember: z.boolean().optional() };
const EmailBody = z.object({ email: z.email().max(254) });
const VerifyBody = z.object({ email: z.email().max(254), code: z.string().regex(/^\d{6}$/) });
const LoginVerifyBody = VerifyBody.extend(Remember);
const IdTokenBody = z.object({ idToken: z.string().min(20).max(8192) });
const GoogleBody = IdTokenBody.extend(Remember);
/** Apple: sunucunun verdiği tek kullanımlık değer zorunlu; yetki kodu hesap silmede iptal için (H-14). */
const AppleBody = IdTokenBody.extend({
  ...Remember,
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  authorizationCode: z.string().min(10).max(2048).optional(),
});

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  const match = header?.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  return match?.[1] ?? null;
}

const invalidBody = (reply: FastifyReply) =>
  reply.status(400).send({ error: 'INVALID_BODY', message: L('İstek gövdesi geçersiz.', 'The request is invalid.') });

const unauthorized = (reply: FastifyReply) =>
  reply.status(401).send({ error: 'UNAUTHORIZED', message: L('Oturum geçersiz veya süresi dolmuş.', 'Your session is invalid or has expired.') });

/** Adres e-posta koduyla girişe geçici olarak kapalı (denetim 29.11.2026, bulgu 1). Yalnız e-posta kodu girişini etkiler. */
const emailLocked = (reply: FastifyReply, err: EmailLoginLockedError) =>
  reply
    .status(429)
    .header('retry-after', String(err.retryAfterSeconds))
    .send({ error: 'EMAIL_LOGIN_LOCKED', message: err.message, retryAfterSeconds: err.retryAfterSeconds });

/** Hesap silme sayfası: kod doğru ama bağlı hesap yok (bulgu 3). Yeni hesap açılmaz. */
export const ACCOUNT_NOT_FOUND_MESSAGE =
  'Bu bilgilerle bağlı bir hesap bulunamadı. Apple ile "E-postamı gizle" seçeneğiyle giriş yaptıysanız ya da hesabınızı başka bir ' +
  'e-posta adresiyle açtıysanız hesabınızı uygulamada Profil → Hesap ve veriler → Hesabımı sil adımıyla silebilirsiniz.';
export const ACCOUNT_AMBIGUOUS_MESSAGE =
  'Bu e-posta adresi birden fazla hesapla ilişkili. Yanlış hesabın silinmemesi için lütfen silmek istediğiniz hesapla uygulamaya ' +
  'giriş yapıp Profil → Hesap ve veriler → Hesabımı sil adımını kullanın.';

/** İstek web sitesindeki uygulamanın kendisinden mi (web kökeni ve "web" platform başlığı birlikte). */
function isWebAppRequestFor(webOrigins: readonly string[]) {
  return (request: FastifyRequest) => clientPlatform(request, webOrigins) === 'web' && request.headers['x-poseidon-platform'] === 'web';
}
const webSignupDisabled = (reply: FastifyReply) => reply.status(403).send({ error: 'WEB_SIGNUP_DISABLED', message: WEB_SIGNUP_MESSAGE });

function sessionResponse(token: string, user: UserRef) {
  return { token, user: { id: user.publicId, email: user.email } };
}

/** İstekteki oturumu çözer; geçersizse 401 yanıtı gönderip null döner. */
export async function requireUser(deps: AuthDeps, request: FastifyRequest, reply: FastifyReply): Promise<SessionUser | null> {
  const token = bearerToken(request);
  const user = token ? await resolveSession(deps.db, token, deps.now(), deps.sessionMaxDays) : null;
  if (!user) {
    await unauthorized(reply);
    return null;
  }
  requestUsers.set(request, user);
  // Yönetim panelindeki platform sayımları için son kullanılan platform (saatte en çok bir yazma)
  const platform = clientPlatform(request, deps.webOrigins ?? []);
  touchLive(user.userId, platform, deps.now()); // yönetim paneli "Şu an aktif" (yalnız bellekte)
  await recordLastPlatform(deps.db, user.userId, platform, deps.now());
  return user;
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const isWebAppRequest = isWebAppRequestFor(deps.webOrigins ?? []);
  /**
   * Giriş oturumunun süresi ("Beni hatırla", docs/talimatlar/beni-hatirla.md):
   * - remember=true → rememberTtlDays (90) gün, kayan (kullanıldıkça uzar; en çok günde bir yazma).
   * - Her durumda açılıştan itibaren en çok sessionMaxDays (90) gün; sonra yeniden kod istenir (kullanıcı kararı 06.12.2026).
   * - remember=false → sessionTtlDays (30) gün, sabit (bugünkü davranış).
   * - alan yok (eski istemciler) → sessionTtlDays (30) gün; ilk süre bugünküyle aynıdır, kullanıldıkça uzar. Talimatın "Yayın"
   *   bölümü: kayan uzatma tek başına mevcut telefon uygulamasında da yeniden kod isteğini azaltır.
   */
  const openSession = (userId: string, now: Date, remember: boolean | undefined) =>
    remember === true
      ? createSession(deps.db, userId, now, deps.rememberTtlDays ?? 90, { sliding: true, ...(deps.sessionMaxDays ? { maxDays: deps.sessionMaxDays } : {}) })
      : createSession(deps.db, userId, now, deps.sessionTtlDays, { sliding: remember === undefined, ...(deps.sessionMaxDays ? { maxDays: deps.sessionMaxDays } : {}) });
  // E-posta ile giriş · 1. adım: kod iste. Hesabın var olup olmadığı yanıttan anlaşılmaz.
  app.post('/v1/auth/email/request', async (request, reply) => {
    const body = EmailBody.safeParse(request.body);
    if (!body.success) return invalidBody(reply);
    // İnceleme adresi: e-posta gönderilmez, kod sunucu ortamındadır (K82-A). Yanıt diğer adreslerle aynıdır.
    if (deps.review?.isReviewEmail(body.data.email)) return reply.status(202).send({ sent: true });
    // Web sitesi girişi (kullanıcı kararı 04.12.2026): uygulamada açılmış hesap yoksa kod gönderilmez; site mağaza yönlendirmesini
    // gösterir. Yalnız web uygulamasının giriş ekranı (web kökeni + "web" platform başlığı) için; hesap silme sayfası başlık
    // göndermez ve orada hesabın varlığı yine kod doğrulanmadan söylenmez (denetim 29.11.2026, bulgu 3).
    if (isWebAppRequest(request) && (await findExistingUserByEmail(deps.db, normalizeEmail(body.data.email))) === 'not_found') {
      return webSignupDisabled(reply);
    }
    let code: string;
    try {
      code = await requestEmailCode(deps.db, body.data.email, deps.now(), deps.secret);
    } catch (err) {
      if (err instanceof EmailLoginLockedError) return emailLocked(reply, err);
      if (err instanceof RateLimitedError) {
        return reply.status(429).send({ error: 'RATE_LIMITED', message: err.message });
      }
      throw err;
    }
    try {
      await deps.emailSender.sendLoginCode(normalizeEmail(body.data.email), code);
    } catch (err) {
      // E-posta sağlayıcısı hatası/zaman aşımı: genel 500 yerine açıklayıcı ve yeniden denenebilir yanıt.
      // Ayrıntı yalnızca loga (anahtar ve kod içermez; EmailSendError mesajı).
      request.log.error({ reason: err instanceof Error ? err.message : 'bilinmiyor' }, 'giriş kodu e-postası gönderilemedi');
      return reply.status(503).send({ error: 'EMAIL_UNAVAILABLE', message: L('Kod e-postası şu an gönderilemedi. Lütfen biraz sonra yeniden deneyin.', 'The code email could not be sent right now. Please try again in a little while.') });
    }
    return reply.status(202).send({ sent: true });
  });

  /** Kodu doğrular; yanıt gönderildiyse (hata/kilit) false döner. İnceleme adresi kendi doğrulamasını kullanır (K82-A). */
  async function checkEmailCode(request: FastifyRequest, reply: FastifyReply, email: string, code: string, now: Date): Promise<boolean> {
    const review = deps.review?.isReviewEmail(email) ? deps.review : null;
    let ok: boolean;
    try {
      ok = review ? review.verify(code) : await verifyEmailCode(deps.db, email, code, now, deps.secret);
    } catch (err) {
      if (err instanceof EmailLoginLockedError) {
        await emailLocked(reply, err);
        return false;
      }
      throw err;
    }
    if (review && !ok && review.locked()) request.log.warn('inceleme girişi çok fazla yanlış deneme nedeniyle kapandı');
    if (!ok) {
      await reply.status(401).send({ error: 'INVALID_CODE', message: L('Kod hatalı veya süresi dolmuş.', 'The code is incorrect or has expired.') });
      return false;
    }
    return true;
  }

  // E-posta ile giriş · 2. adım: kodu doğrula, oturum aç.
  app.post('/v1/auth/email/verify', async (request, reply) => {
    const body = LoginVerifyBody.safeParse(request.body);
    if (!body.success) return invalidBody(reply);
    const now = deps.now();
    if (!(await checkEmailCode(request, reply, body.data.email, body.data.code, now))) return reply;

    const email = normalizeEmail(body.data.email);
    const platform = clientPlatform(request, deps.webOrigins ?? []);
    // Web sitesi (04.12.2026): yalnız uygulamada açılmış hesaba giriş; yeni hesap açılmaz.
    if (platform === 'web') {
      const match = await findExistingUserByEmail(deps.db, email);
      if (match === 'not_found') return webSignupDisabled(reply);
      if (match === 'ambiguous') return reply.status(409).send({ error: 'ACCOUNT_AMBIGUOUS', message: ACCOUNT_AMBIGUOUS_MESSAGE });
      await recordLastPlatform(deps.db, match.userId, platform, now);
      const token = await openSession(match.userId, now, body.data.remember);
      return reply.status(200).send(sessionResponse(token, match));
    }
    const user = await findOrCreateUser(deps.db, { provider: 'email', subject: email, email, emailVerified: true }, platform);
    await recordLastPlatform(deps.db, user.userId, platform, now);
    const token = await openSession(user.userId, now, body.data.remember);
    return reply.status(200).send(sessionResponse(token, user));
  });

  // Hesap silme web sayfası (/hesap-silme): kodu doğrular, YALNIZ mevcut hesaba oturum açar; hiçbir koşulda yeni hesap açmaz
  // ve yeni giriş kimliği bağlamaz (denetim 29.11.2026, bulgu 3). Hesabın varlığı ancak kod doğrulandıktan sonra söylenir.
  app.post('/v1/auth/email/verify-existing', async (request, reply) => {
    const body = VerifyBody.safeParse(request.body);
    if (!body.success) return invalidBody(reply);
    const now = deps.now();
    if (!(await checkEmailCode(request, reply, body.data.email, body.data.code, now))) return reply;

    const match = await findExistingUserByEmail(deps.db, body.data.email);
    if (match === 'not_found') return reply.status(404).send({ error: 'ACCOUNT_NOT_FOUND', message: ACCOUNT_NOT_FOUND_MESSAGE });
    if (match === 'ambiguous') return reply.status(409).send({ error: 'ACCOUNT_AMBIGUOUS', message: ACCOUNT_AMBIGUOUS_MESSAGE });
    const token = await createSession(deps.db, match.userId, now, deps.sessionTtlDays);
    return reply.status(200).send(sessionResponse(token, match));
  });

  const invalidToken = (reply: FastifyReply) => reply.status(401).send({ error: 'INVALID_TOKEN', message: L('Giriş doğrulanamadı.', 'Sign-in could not be verified.') });

  async function verifyIdToken(provider: 'google' | 'apple', idToken: string, request: FastifyRequest) {
    try {
      return await deps[provider](idToken);
    } catch (err) {
      if (err instanceof InvalidIdTokenError) {
        request.log.info({ provider, reason: err.message }, 'kimlik belgesi reddedildi');
        return null;
      }
      throw err;
    }
  }

  // Google ile giriş. (Google'ın uygulama içi kütüphanesi tek kullanımlık değer desteklemez.)
  app.post('/v1/auth/google', async (request, reply) => {
    const body = GoogleBody.safeParse(request.body);
    if (!body.success) return invalidBody(reply);
    // Web sitesinde Google/Apple ile giriş yok (yalnız e-posta koduyla, mevcut hesaba)
    if (clientPlatform(request, deps.webOrigins ?? []) === 'web') return webSignupDisabled(reply);
    const identity = await verifyIdToken('google', body.data.idToken, request);
    if (!identity) return invalidToken(reply);
    const platform = clientPlatform(request, deps.webOrigins ?? []);
    const user = await findOrCreateUser(deps.db, identity, platform);
    await recordLastPlatform(deps.db, user.userId, platform, deps.now());
    const token = await openSession(user.userId, deps.now(), body.data.remember);
    return reply.status(200).send(sessionResponse(token, user));
  });

  // Apple ile giriş · 1. adım: tek kullanımlık değer (10 dk). Kimlik belgesine yazılır; belge yalnızca bir kez kullanılabilir.
  app.post('/v1/auth/apple/nonce', async (_request, reply) => {
    return reply.status(200).send({ nonce: await issueNonce(deps.db, deps.now()) });
  });

  // Apple ile giriş · 2. adım: belge + aynı değer (+ yetki kodu). Değer eşleşmez ya da daha önce kullanıldıysa 401.
  app.post('/v1/auth/apple', async (request, reply) => {
    const body = AppleBody.safeParse(request.body);
    if (!body.success) return invalidBody(reply);
    if (clientPlatform(request, deps.webOrigins ?? []) === 'web') return webSignupDisabled(reply);
    const identity = await verifyIdToken('apple', body.data.idToken, request);
    if (!identity) return invalidToken(reply);
    const now = deps.now();
    if (!nonceMatches(identity.nonce, body.data.nonce) || !(await consumeNonce(deps.db, body.data.nonce, now))) {
      request.log.info('Apple belgesi: tek kullanımlık değer geçersiz ya da kullanılmış');
      return invalidToken(reply);
    }
    // "Apple ile giriş" yalnız iPhone uygulamasında var
    const platform = clientPlatform(request, deps.webOrigins ?? []) ?? 'ios';
    const user = await findOrCreateUser(deps.db, identity, platform);
    await recordLastPlatform(deps.db, user.userId, platform, now);
    // Hesap silinince Apple yetkisini iptal edebilmek için yenileme belirteci alınır ve şifreli saklanır.
    // Başarısızlık girişi engellemez (her girişte yeniden denenir); günlüğe yazılır.
    if (body.data.authorizationCode && deps.appleSiwa) {
      try {
        const refresh = await deps.appleSiwa.exchangeCode(body.data.authorizationCode);
        if (refresh) await storeAppleToken(deps.db, deps.secret, identity.subject, refresh);
      } catch (err) {
        request.log.warn({ reason: err instanceof Error ? err.message : 'bilinmiyor' }, 'Apple yetki kodu çevrilemedi');
      }
    }
    const token = await openSession(user.userId, now, body.data.remember);
    return reply.status(200).send(sessionResponse(token, user));
  });

  app.post('/v1/auth/logout', async (request, reply) => {
    const token = bearerToken(request);
    if (token) await revokeSession(deps.db, token, deps.now());
    return reply.status(204).send();
  });

  // "Tüm cihazlardan çıkış" (06.12.2026): geçerli oturumla; kullanıcının bu cihaz dahil bütün oturumları iptal edilir.
  // /v1/auth/* olduğundan giriş uç noktalarının IP hız sınırı uygulanır (security.ts).
  app.post('/v1/auth/logout-all', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    await revokeAllSessions(deps.db, user.userId, deps.now());
    return reply.status(204).send();
  });

  app.get('/v1/me', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    // Plan bilgisi istemcide yalnızca gösterim içindir; Premium kontrolü her uç noktada sunucuda yapılır.
    // termsVersion: kullanıcının kabul ettiği Kullanım Koşulları sürümü (yoksa null); currentTermsVersion'dan farklıysa
    // uygulama engelleyici onay ekranını gösterir (avukat imzalı metin §2; POST /v1/me/kosullar-onayi).
    const [plan, termsVersion] = await Promise.all([currentPlan(deps.db, user.userId, deps.now()), acceptedTermsVersion(deps.db, user.userId)]);
    // yonetici: yalnız ADMIN_EMAILS'teki hesapta true; uygulama Hesap ekranında "Yönetim paneli" düğmesini gösterir (yetki sunucuda denetlenir).
    const yonetici = !!user.email && (deps.adminEmails ?? []).includes(user.email.toLowerCase());
    return { id: user.publicId, email: user.email, ...plan, termsVersion, currentTermsVersion: consentVersionFor(TERMS_VERSION), ...(yonetici ? { yonetici: true } : {}) };
  });
}
