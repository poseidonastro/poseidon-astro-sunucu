import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isEn, L } from '../i18n/locale.ts';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { resolveSession } from '../auth/sessions.ts';
import { normalizeEmail } from '../auth/crypto.ts';
import { escapeHtml } from '../web/terms-page.ts';
import { purchaseSnapshot } from '../billing/subscription-status.ts';
import {
  ACCESS_KEY_RE, addUserMessage, adminGet, adminList, adminReply, adminSetStatus, CATEGORIES, createTicket, DuplicateTicketError, PLATFORMS,
  FORM_CATEGORIES, STATUSES, TICKET_NO_RE, TicketClosedError, ticketByKey, ticketsForUser, TooManyMessagesError, TooManyTicketsError, type Status,
} from './tickets.ts';

/**
 * Destek talebi API'si (Destek Merkezi talimatı 04.12.2026 §8–§9).
 *
 * Güvenlik:
 * - Uç noktalar yalnız JSON kabul eder (Fastify başka içerik türünü 415 ile reddeder). Çerez kullanılmaz (Bearer) ve
 *   tarayıcıdan gelen istekte Origin yalnız sitenin kendi kökeni olabilir: başka bir sitenin form göndermesi (CSRF) mümkün değil.
 * - IP başına sıkı istek sınırı (rota düzeyinde), e-posta başına günlük sınır ve aynı içeriğin kısa sürede tekrarı engellenir.
 * - Bot tuzağı: formda gizli "web" alanı doluysa ya da form 3 saniyeden kısa sürede gönderildiyse talep açılmaz (başarılı gibi
 *   görünen sahte yanıt da verilmez; genel hata döner).
 * - Bütün alanlar sunucuda doğrulanır; metin düz metin olarak saklanır, e-postada HTML kaçışıyla gösterilir.
 * - Hata iletileri iç ayrıntı içermez.
 */
const SITE = 'https://www.poseidonastro.com';

// Görünmeyen denetim karakterleri temizlenir (satır sonu ve sekme kalır).
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
const text = (min: number, max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().min(min).max(max));

const CreateBody = z.object({
  eposta: z.email().max(254).optional(),
  kategori: z.enum(FORM_CATEGORIES),
  platform: z.enum(Object.keys(PLATFORMS) as [keyof typeof PLATFORMS]),
  surum: z.string().max(20).transform(clean).pipe(z.string().regex(/^[0-9A-Za-z.() -]{0,20}$/)).optional(),
  konu: text(3, 120),
  mesaj: text(20, 4000),
  /** Bot tuzağı: insanlar boş bırakır (alan ekranda gizli). */
  web: z.string().max(200).optional(),
  /** Formun açıldığı an (ms); 3 saniyeden kısa doldurma bot kabul edilir. */
  acilis: z.number().int().nonnegative().optional(),
});
const TrackBody = z.object({ talepNo: z.string().regex(TICKET_NO_RE), anahtar: z.string().regex(ACCESS_KEY_RE) });
const ReplyBody = z.object({ talepNo: z.string().regex(TICKET_NO_RE), anahtar: z.string().regex(ACCESS_KEY_RE).optional(), mesaj: text(2, 4000) });
const AdminReplyBody = z.object({ mesaj: text(2, 5000), durum: z.enum(Object.keys(STATUSES) as [Status]).optional() });
const AdminStatusBody = z.object({ durum: z.enum(Object.keys(STATUSES) as [Status]) });

const bad = (reply: FastifyReply, message = L('Lütfen form alanlarını kontrol edin.', 'Please check the form fields.')) => reply.status(400).send({ error: 'INVALID_BODY', message });
const notFound = (reply: FastifyReply) => reply.status(404).send({ error: 'NOT_FOUND', message: L('Talep bulunamadı. Talep numarasını ve takip anahtarını kontrol edin.', 'Request not found. Please check the request number and tracking key.') });

export const CREATED_MESSAGE = 'Destek talebiniz başarıyla alınmıştır. Talep numaranız üzerinden başvurunuzu takip edebilirsiniz.';
export const CREATED_MESSAGE_EN = 'Your support request has been received. You can follow it using your request number.';

/** Tarayıcı isteğinde Origin varsa yalnız sitenin kendi kökeni kabul edilir (telefon uygulaması Origin göndermez). */
function originAllowed(request: FastifyRequest, deps: AuthDeps): boolean {
  const origin = request.headers.origin;
  if (!origin) return true;
  return [...(deps.webOrigins ?? []), SITE].includes(origin);
}

/** İsteğe bağlı oturum: geçerli Bearer varsa kullanıcı, yoksa null (401 göndermez). */
async function optionalUser(deps: AuthDeps, request: FastifyRequest) {
  const m = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  return m?.[1] ? resolveSession(deps.db, m[1], deps.now()) : null;
}

const isAdmin = (deps: AuthDeps, email: string | null | undefined) => !!email && (deps.adminEmails ?? []).includes(email.toLowerCase());

const trackUrl = (no: string, key: string) => `${SITE}/destek#takip=${no}.${key}`;

function receivedEmail(no: string, key: string | null, subject: string) {
  if (isEn()) return receivedEmailEn(no, key, subject);
  const link = key ? trackUrl(no, key) : `${SITE}/destek#taleplerim`;
  const how = key
    ? 'Talebinizi ve yanıtlarımızı aşağıdaki bağlantıdan takip edebilirsiniz. Bağlantı size özeldir; başkalarıyla paylaşmayın.'
    : 'Talebinizi ve yanıtlarımızı hesabınızla giriş yaparak Destek Merkezi\'nde "Taleplerim" bölümünden takip edebilirsiniz.';
  return {
    subject: `Destek talebiniz alındı (${no})`,
    text: `Merhaba,\n\n"${subject}" konulu destek talebiniz alındı. Talep numaranız: ${no}\n\n${how}\n${link}\n\n` +
      'Güvenliğiniz için şifre, ödeme kartı ya da kimlik bilgilerinizi bizimle paylaşmayınız.\n\nPoseidon Astro Destek',
    html: `<p>Merhaba,</p><p>"${escapeHtml(subject)}" konulu destek talebiniz alındı. Talep numaranız: <strong>${no}</strong></p>` +
      `<p>${escapeHtml(how)}<br><a href="${link}">${link}</a></p>` +
      '<p>Güvenliğiniz için şifre, ödeme kartı ya da kimlik bilgilerinizi bizimle paylaşmayınız.</p><p>Poseidon Astro Destek</p>',
  };
}

/** İngilizce alındı e-postası: talep uygulamadan İngilizce açıldığında (istek sırasında gönderilir). Sonraki yanıt e-postaları yönetici isteğinde gider; dilleri Türkçe kalır. */
function receivedEmailEn(no: string, key: string | null, subject: string) {
  const link = key ? trackUrl(no, key) : `${SITE}/destek#taleplerim`;
  const how = key
    ? 'You can follow your request and our replies at the link below. The link is personal to you; please don’t share it with others.'
    : 'You can follow your request and our replies by signing in to your account and opening “My Requests” in the Support Center.';
  const safety = 'For your security, please don’t share passwords, payment card details, or identity information with us.';
  return {
    subject: `We’ve received your support request (${no})`,
    text: `Hello,\n\nWe’ve received your support request “${subject}”. Your request number: ${no}\n\n${how}\n${link}\n\n${safety}\n\nPoseidon Astro Support`,
    html: `<p>Hello,</p><p>We’ve received your support request “${escapeHtml(subject)}”. Your request number: <strong>${no}</strong></p>` +
      `<p>${escapeHtml(how)}<br><a href="${link}">${link}</a></p><p>${escapeHtml(safety)}</p><p>Poseidon Astro Support</p>`,
  };
}

/** Talep tamamlandığında söylenecek cümle (yanıtla birlikte ya da tek başına). Kapalı talebe yazılamaz; yeni talep açılır. */
const CLOSED_LINE = 'Talebiniz tamamlandı olarak kapatıldı. Aynı konuda yeniden yardıma ihtiyacınız olursa Destek Merkezi\'nden yeni bir talep oluşturabilirsiniz.';

function answeredEmail(no: string, subject: string, body: string, hasAccount: boolean, closed = false) {
  const how = hasAccount
    ? `Talebinizin tamamını hesabınızla giriş yaparak Destek Merkezi'nde "Taleplerim" bölümünden görebilir${closed ? 'siniz.' : ' ve yanıt yazabilirsiniz.'}`
    : `Talebinizin tamamını, talep alındığında gönderdiğimiz e-postadaki takip bağlantısıyla görebilir${closed ? 'siniz.' : ' ve yanıt yazabilirsiniz.'}`;
  const end = closed ? `${CLOSED_LINE}\n\n` : '';
  return {
    subject: closed ? `Destek talebiniz yanıtlandı ve tamamlandı (${no})` : `Destek talebinize yanıt verildi (${no})`,
    text: `Merhaba,\n\n"${subject}" konulu talebinize (${no}) yanıtımız:\n\n${body}\n\n${end}${how}\n${SITE}/destek\n\nPoseidon Astro Destek`,
    html: `<p>Merhaba,</p><p>"${escapeHtml(subject)}" konulu talebinize (<strong>${no}</strong>) yanıtımız:</p>` +
      `<blockquote style="white-space:pre-wrap">${escapeHtml(body)}</blockquote>${closed ? `<p>${escapeHtml(CLOSED_LINE)}</p>` : ''}` +
      `<p>${escapeHtml(how)}<br><a href="${SITE}/destek">${SITE}/destek</a></p><p>Poseidon Astro Destek</p>`,
  };
}

/** Yanıt yazılmadan "Tamamlandı" yapıldığında kullanıcıya giden kısa bilgi (talep habersiz kapanmasın). */
function closedEmail(no: string, subject: string) {
  return {
    subject: `Destek talebiniz tamamlandı (${no})`,
    text: `Merhaba,\n\n"${subject}" konulu talebiniz (${no}) tamamlandı olarak kapatıldı. Aynı konuda yeniden yardıma ihtiyacınız olursa Destek Merkezi'nden yeni bir talep oluşturabilirsiniz.\n${SITE}/destek\n\nPoseidon Astro Destek`,
    html: `<p>Merhaba,</p><p>"${escapeHtml(subject)}" konulu talebiniz (<strong>${no}</strong>) tamamlandı olarak kapatıldı. Aynı konuda yeniden yardıma ihtiyacınız olursa Destek Merkezi'nden yeni bir talep oluşturabilirsiniz.</p>` +
      `<p><a href="${SITE}/destek">${SITE}/destek</a></p><p>Poseidon Astro Destek</p>`,
  };
}

export function registerSupportRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const send = async (to: string, msg: { subject: string; text: string; html: string }, request: FastifyRequest) => {
    try {
      await deps.emailSender.sendNotice?.(to, msg);
    } catch (err) {
      // E-posta gönderilemese de kayıt durur; kullanıcıya başarılı kaydın bilgisi zaten verilmiştir.
      request.log.warn({ err: err instanceof Error ? err.message : 'bilinmiyor' }, 'destek e-postası gönderilemedi');
    }
  };

  // Yeni talep: IP başına 10 dakikada en çok 5 (genel sınırın yanında).
  app.post('/v1/destek/talepler', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (request, reply) => {
    if (!originAllowed(request, deps)) return reply.status(403).send({ error: 'FORBIDDEN', message: L('İzin verilmeyen istek.', 'This request is not allowed.') });
    const parsed = CreateBody.safeParse(request.body);
    if (!parsed.success) return bad(reply);
    const b = parsed.data;
    const now = deps.now();
    if (b.web || (b.acilis !== undefined && now.getTime() - b.acilis < 3000 && now.getTime() >= b.acilis)) {
      return reply.status(400).send({ error: 'REJECTED', message: L('Talebiniz gönderilemedi. Lütfen birkaç saniye sonra tekrar deneyin.', 'Your request could not be sent. Please try again in a few seconds.') });
    }
    const user = await optionalUser(deps, request);
    const email = user?.email ? normalizeEmail(user.email) : b.eposta ? normalizeEmail(b.eposta) : null;
    if (!email) return bad(reply, L('Lütfen e-posta adresinizi yazın.', 'Please enter your email address.'));
    // Başvuru anındaki satın alma platformu ve paket (yönetim için). Yalnız okunur: talep Premium'u etkilemez (revizyon §12).
    const snap = user ? await purchaseSnapshot(deps.db, user.userId, now) : null;
    try {
      const { ticketNo, accessKey } = await createTicket(deps.db, {
        userId: user?.userId ?? null, email, category: b.kategori, platform: b.platform,
        appVersion: b.surum ? b.surum : null, subject: b.konu, message: b.mesaj,
        storeSource: snap?.source ?? null, storeProduct: snap?.product ?? null,
      }, now);
      // Bildirimler kayıt tamamlandıktan sonra; başarısız olursa kayıt kaybolmaz.
      await send(email, receivedEmail(ticketNo, user ? null : accessKey, b.konu), request);
      for (const admin of deps.adminEmails ?? []) {
        // Yöneticiye içerik ya da kişisel veri gönderilmez; yalnız numara ve kategori.
        await send(admin, {
          subject: `Yeni destek talebi ${ticketNo}`,
          text: `Yeni destek talebi: ${ticketNo} (${CATEGORIES[b.kategori]}). Ayrıntılar yönetim panelinde.`,
          html: `<p>Yeni destek talebi: <strong>${ticketNo}</strong> (${escapeHtml(CATEGORIES[b.kategori])}). Ayrıntılar yönetim panelinde.</p>`,
        }, request);
      }
      reply.header('cache-control', 'no-store');
      return reply.status(201).send({ talepNo: ticketNo, mesaj: L(CREATED_MESSAGE, CREATED_MESSAGE_EN), ...(user ? { hesapli: true } : { anahtar: accessKey, takipAdresi: trackUrl(ticketNo, accessKey) }) });
    } catch (err) {
      if (err instanceof DuplicateTicketError) {
        return reply.status(409).send({ error: 'DUPLICATE', message: L('Bu talep birkaç dakika önce alındı. Talep numaranız e-posta adresinize gönderildi.', 'This request was received a few minutes ago. Your request number has been sent to your email address.') });
      }
      if (err instanceof TooManyTicketsError) {
        return reply.status(429).send({ error: 'TOO_MANY', message: L('Bu e-posta adresiyle bugün çok sayıda talep oluşturuldu. Mevcut talebinize yanıt yazabilirsiniz.', 'Too many requests have been created with this email address today. You can reply to your existing request.') });
      }
      throw err;
    }
  });

  // Giriş yapmış kullanıcının talepleri ve destek sayfasında gerekenler (e-posta, aboneliğin mağazası).
  app.get('/v1/destek/taleplerim', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const snap = await purchaseSnapshot(deps.db, user.userId, deps.now());
    const aboneMagaza = snap.source === 'app_store' || snap.source === 'google_play' ? snap.source : null;
    reply.header('cache-control', 'no-store');
    return { eposta: user.email, aboneMagaza, talepler: await ticketsForUser(deps.db, user.userId) };
  });

  // Giriş yapmadan takip: numara + anahtar (anahtar adreste değil gövdede; sunucu loglarına düşmez).
  app.post('/v1/destek/takip', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (request, reply) => {
    if (!originAllowed(request, deps)) return reply.status(403).send({ error: 'FORBIDDEN', message: L('İzin verilmeyen istek.', 'This request is not allowed.') });
    const parsed = TrackBody.safeParse(request.body);
    if (!parsed.success) return notFound(reply);
    const t = await ticketByKey(deps.db, parsed.data.talepNo, parsed.data.anahtar);
    if (!t) return notFound(reply);
    reply.header('cache-control', 'no-store');
    return t;
  });

  // Kullanıcının talebine ek mesajı (oturum ya da takip anahtarı ile).
  app.post('/v1/destek/yanit', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (request, reply) => {
    if (!originAllowed(request, deps)) return reply.status(403).send({ error: 'FORBIDDEN', message: L('İzin verilmeyen istek.', 'This request is not allowed.') });
    const parsed = ReplyBody.safeParse(request.body);
    if (!parsed.success) return bad(reply, L('Lütfen mesajınızı yazın.', 'Please write your message.'));
    const { talepNo, anahtar, mesaj } = parsed.data;
    let target: { kind: 'user'; userId: string } | { kind: 'key'; accessKey: string };
    if (anahtar) target = { kind: 'key', accessKey: anahtar };
    else {
      const user = await requireUser(deps, request, reply);
      if (!user) return reply;
      target = { kind: 'user', userId: user.userId };
    }
    try {
      const ok = await addUserMessage(deps.db, talepNo, target, mesaj, deps.now());
      if (!ok) return notFound(reply);
    } catch (err) {
      if (err instanceof TicketClosedError) return reply.status(409).send({ error: 'CLOSED', message: L('Bu talep tamamlandı. Yeni bir destek talebi oluşturabilirsiniz.', 'This request has been completed. You can create a new support request.') });
      if (err instanceof TooManyMessagesError) return reply.status(429).send({ error: 'TOO_MANY', message: L('Bu talebe yazılabilecek mesaj sınırına ulaşıldı. Yeni bir talep oluşturabilirsiniz.', 'This request has reached its message limit. You can create a new request.') });
      throw err;
    }
    return reply.status(201).send({ ok: true });
  });

  // ---- Yönetim paneli (yalnız ADMIN_EMAILS; diğer herkese 404) ----
  const admin = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return null;
    if (!isAdmin(deps, user.email)) {
      await reply.status(404).send({ error: 'NOT_FOUND', message: L('Bulunamadı.', 'Not found.') });
      return null;
    }
    reply.header('cache-control', 'no-store');
    return user;
  };
  const statusParam = z.enum(Object.keys(STATUSES) as [Status]).optional();
  const noParam = z.string().regex(TICKET_NO_RE);

  app.get('/v1/yonetim/destek', async (request, reply) => {
    if (!(await admin(request, reply))) return reply;
    const s = statusParam.safeParse((request.query as { durum?: string }).durum || undefined);
    return { talepler: await adminList(deps.db, s.success ? (s.data ?? null) : null, deps.now()) };
  });

  app.get('/v1/yonetim/destek/:no', async (request, reply) => {
    if (!(await admin(request, reply))) return reply;
    const no = noParam.safeParse((request.params as { no: string }).no);
    const t = no.success ? await adminGet(deps.db, no.data, deps.now()) : null;
    return t ?? reply.status(404).send({ error: 'NOT_FOUND', message: L('Talep bulunamadı.', 'Request not found.') });
  });

  app.post('/v1/yonetim/destek/:no/yanit', async (request, reply) => {
    if (!(await admin(request, reply))) return reply;
    const no = noParam.safeParse((request.params as { no: string }).no);
    const body = AdminReplyBody.safeParse(request.body);
    if (!no.success || !body.success) return bad(reply, L('Yanıt metni gerekli.', 'A reply text is required.'));
    const t = await adminReply(deps.db, no.data, body.data.mesaj, body.data.durum ?? 'yanitlandi', deps.now());
    if (!t) return reply.status(404).send({ error: 'NOT_FOUND', message: L('Talep bulunamadı.', 'Request not found.') });
    await send(t.eposta, answeredEmail(t.talepNo, t.konu, body.data.mesaj, t.hesapli, t.durum === 'tamamlandi'), request);
    return t;
  });

  app.post('/v1/yonetim/destek/:no/durum', async (request, reply) => {
    if (!(await admin(request, reply))) return reply;
    const no = noParam.safeParse((request.params as { no: string }).no);
    const body = AdminStatusBody.safeParse(request.body);
    if (!no.success || !body.success) return bad(reply);
    const before = await adminGet(deps.db, no.data, deps.now());
    const t = await adminSetStatus(deps.db, no.data, body.data.durum, deps.now());
    if (!t) return reply.status(404).send({ error: 'NOT_FOUND', message: L('Talep bulunamadı.', 'Request not found.') });
    // Yanıtsız kapatma: kullanıcıya kısa bilgi (zaten kapalıysa tekrar gönderilmez).
    if (t.durum === 'tamamlandi' && before?.durum !== 'tamamlandi') await send(t.eposta, closedEmail(t.talepNo, t.konu), request);
    return t;
  });
}
