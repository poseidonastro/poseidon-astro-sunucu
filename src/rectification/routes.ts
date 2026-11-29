import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { StoreVerificationError, type OneTimePurchase, type StoreClients } from '../billing/store-types.ts';
import { calendarDateIn } from '../domain/full-date.ts';
import { EVENT_CATALOG, EVENT_CATEGORIES } from '../astrology/rectification-catalog.ts';
import { addEvent, createDraft, deleteEvent, independentCount, KNOWLEDGE, ownApplication, RectError, submit, sufficiency, updateDraft, updateEvent } from './applications.ts';
import { getSettings, grantFromPurchase, listRights, markConsumed, offerFor } from './purchases.ts';
import type { RectStorage } from './storage.ts';

/**
 * Profesyonel Rektifikasyon kullanıcı uç noktaları (talimat §7–§18, §28, §36, §43–§44; 24.11.2026).
 * Başvuru numarası ya da kimliği bilmek erişim vermez: her sorgu oturumdaki kullanıcıyla sınırlıdır (§29, §48).
 * Satın alma doğrulama sözleşmesi abonelik doğrulamasıyla aynıdır: 200 hak verildi (işlem bitirilebilir), 202 bekliyor
 * (BİTİRİLMEZ), 409 başka hesap ya da izin verilmeyen ürün, 503 geçici hata (BİTİRİLMEZ).
 */
export const POLICY_VERSION = 'rek-hizmet-1';

const Verify = z.discriminatedUnion('platform', [
  z.object({ platform: z.literal('ios'), transactionId: z.string().regex(/^\d{1,30}$/) }),
  z.object({ platform: z.literal('android'), productId: z.string().regex(/^[a-z_]{3,40}$/), purchaseToken: z.string().min(10).max(4096).regex(/^[A-Za-z0-9._:-]+$/) }),
]);
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Patch = z.object({
  profileId: z.uuid().optional(),
  knowledge: z.enum(KNOWLEDGE).optional(),
  timeDetails: z.object({
    time: HHMM.optional(), source: z.string().max(40).optional(), precision: z.string().max(40).optional(),
    toleranceMinutes: z.number().int().min(1).max(720).optional(), from: HHMM.optional(), to: HHMM.optional(), midnightConfirmed: z.boolean().optional(),
  }).strict().optional(),
}).strict();
const Event = z.object({
  type: z.string().max(40), date: z.iso.date(), reliability: z.enum(['belge', 'kesin', 'yaklasik']),
  uncertaintyDays: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(7), z.literal(15)]).optional(),
  importance: z.number().int().min(1).max(10), time: HHMM.nullable().optional(), place: z.string().max(120).nullable().optional(),
  description: z.string().max(200).nullable().optional(), group: z.string().max(40).nullable().optional(),
}).strict();
const Submit = z.object({ consents: z.array(z.string().max(40)).max(10) }).strict();

const fail = (reply: FastifyReply, e: unknown) => {
  if (e instanceof RectError) return reply.status(e.status).send({ error: e.code, message: e.message });
  throw e;
};
const badBody = (reply: FastifyReply) => reply.status(400).send({ error: 'INVALID_BODY', message: 'İstek bilgileri geçersiz.' });

/**
 * Rektifikasyon özellik bayrağı (RECTIFICATION_ENABLED, varsayılan kapalı; ödeme ve hukuki uyumluluk revizyonu §5, 29.11.2026).
 * Kapalıyken yeni işlem başlatan uçlar (teklif, satın alma doğrulama, katalog, başvuru oluşturma/düzenleme, olay, gönderim,
 * ek bilgi cevabı) 403 FEATURE_DISABLED döner. Kullanıcının mevcut kayıtlarını okuma (haklar, başvurular, raporlar, PDF,
 * bildirimler) ve önceden yayınlanmış raporun aday saatini profile uygulama açık kalır (veri erişim hakkı; yeni iş üretmez).
 */
export const FEATURE_DISABLED = { error: 'FEATURE_DISABLED', message: 'Rektifikasyon hizmeti şu anda sunulmuyor.' } as const;
export const featureDisabled = (reply: FastifyReply) => reply.status(403).send(FEATURE_DISABLED);

export function registerRectificationRoutes(app: FastifyInstance, deps: AuthDeps, stores: StoreClients, appTimeZone: string, queue?: { enqueue(appId: string): void }, storage?: RectStorage, enabled = false): void {
  const { db } = deps;
  /** Yeni işlem başlatan uçlarda: oturum denetiminden sonra bayrak kapalıysa 403. */
  const closed = (reply: FastifyReply) => (enabled ? null : featureDisabled(reply));

  /** Teklif (§8, §11): fiyat merkezi ayardan, Premium sunucuda; kullanılmamış hak varsa ödeme gerekmez (§10.2). */
  app.get('/v1/rectification/offer', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const [offer, rights] = await Promise.all([offerFor(db, user.userId, deps.now()), listRights(db, user.userId)]);
    const open = rights.find((r) => r.status === 'available' || r.status === 'reserved') ?? null;
    return { ...offer, openRight: open };
  });

  /** Mağaza satın almasını doğrular ve hak tanımlar (§10.1, §11.1). */
  app.post('/v1/rectification/purchases/verify', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = Verify.safeParse(request.body);
    if (!body.success) return badBody(reply);
    let p: OneTimePurchase;
    try {
      if (body.data.platform === 'ios') {
        if (!stores.apple) return reply.status(503).send({ error: 'STORE_NOT_CONFIGURED', message: 'Mağaza bağlantısı henüz yapılandırılmadı.' });
        p = await stores.apple.oneTime(body.data.transactionId);
      } else {
        if (!stores.google) return reply.status(503).send({ error: 'STORE_NOT_CONFIGURED', message: 'Mağaza bağlantısı henüz yapılandırılmadı.' });
        p = await stores.google.oneTime(body.data.productId, body.data.purchaseToken);
      }
    } catch (e) {
      if (e instanceof StoreVerificationError) {
        if (e.kind === 'UNAVAILABLE') return reply.status(503).send({ error: 'STORE_UNAVAILABLE', message: 'Mağazaya şu an ulaşılamıyor. Ödemeniz kaybolmaz; biraz sonra yeniden deneyin.' });
        return reply.status(422).send({ error: 'PURCHASE_INVALID', message: 'Ödeme doğrulanamadı.' });
      }
      throw e;
    }
    const r = await grantFromPurchase(db, user, p, deps.now(), await getSettings(db));
    if (r.status === 'pending') return reply.status(202).send({ status: 'pending', message: 'Ödeme onayı bekleniyor. Onaylanınca başvuru hakkınız tanımlanır.' });
    if (r.status === 'other_account') return reply.status(409).send({ error: 'PURCHASE_OTHER_ACCOUNT', message: 'Bu satın alma başka bir hesaba ait.' });
    if (r.status === 'unbound') return reply.status(409).send({ error: 'PURCHASE_UNBOUND', message: 'Satın alma hesabınızla eşleştirilemedi. Destekle iletişime geçin; ödemeniz kaybolmaz.' });
    if (r.status === 'not_allowed') {
      if (r.reason === 'premium') {
        // Google: reddedilen ödeme hemen iade edilir ve geri alınır (3 günlük süreye bırakılmaz; Google önerisi). App Store'da
        // geliştirici iade yapamaz; kullanıcı Apple'dan ister. Her iki durumda uygulama işlemi bitirir (denetçi K1, K2).
        if (body.data.platform === 'android' && stores.google && p.orderId) {
          try {
            await stores.google.refund(p.orderId);
            await db.query("update rectification_purchases set refund_status = 'refunded', refunded_at = coalesce(refunded_at, $3) where store = 'google_play' and transaction_id = $1 and user_id = $2", [p.transactionId, user.userId, deps.now()]);
            return reply.status(409).send({ error: 'PURCHASE_NOT_ALLOWED', finish: true, message: 'Premium fiyatlı ürün yalnız aktif Premium üyeler içindir. Ödemeniz iade edildi.' });
          } catch { request.log.warn('Google iadesi yapılamadı; yönetici iade listesinde'); }
        }
        return reply.status(409).send({
          error: 'PURCHASE_NOT_ALLOWED', finish: true,
          message: body.data.platform === 'ios'
            ? 'Premium fiyatlı ürün yalnız aktif Premium üyeler içindir. İade talebinizi Apple üzerinden (reportaproblem.apple.com) iletebilirsiniz.'
            : 'Premium fiyatlı ürün yalnız aktif Premium üyeler içindir. Ödemeniz kaydedildi; iade işlemi yapılacak.',
        });
      }
      return reply.status(409).send({ error: 'PURCHASE_NOT_ALLOWED', finish: true, message: r.reason === 'revoked' ? 'Bu satın alma iptal ya da iade edilmiş.' : 'Ürün geçersiz.' });
    }
    // Google tüketilebilir ürün: hak kaydedildikten sonra tüketilir (tüketilmezse 3 günde iade edilir)
    if (body.data.platform === 'android' && stores.google && !p.consumed) {
      try { await stores.google.consume(p.productId, p.transactionId); await markConsumed(db, p.transactionId, deps.now()); } catch { request.log.warn('Google tüketim işlemi başarısız; uzlaştırma işi yeniden deneyecek'); }
    }
    return { status: r.status, rightId: r.rightId, message: 'Ödemeniz Başarıyla Tamamlandı' };
  });

  app.get('/v1/rectification/rights', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    return { rights: await listRights(db, user.userId) };
  });

  /** Olay kataloğu (§16): hassas türler ayar kapalıysa listelenmez (K59). */
  app.get('/v1/rectification/catalog', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const s = await getSettings(db);
    const types = Object.entries(EVENT_CATALOG).filter(([, e]) => s.sensitiveCategoriesEnabled || !e.sensitive)
      .map(([key, e]) => ({ key, category: e.category, label: e.label, defaultImportance: e.defaultImportance }));
    return { categories: EVENT_CATEGORIES, types };
  });

  app.post('/v1/rectification/applications', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = z.object({ rightId: z.uuid() }).strict().safeParse(request.body);
    if (!body.success) return badBody(reply);
    try { return reply.status(201).send(await createDraft(db, user.userId, body.data.rightId, deps.now())); } catch (e) { return fail(reply, e); }
  });

  /** Başvurularım (§7.2): ödeme yapılmadan da erişilebilir; yalnız kullanıcının kendi başvuruları. */
  app.get('/v1/rectification/applications', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const { rows } = await db.query<Record<string, unknown>>(
      `select a.public_id::text as id, a.reference_number as reference, a.status, a.created_at, a.submitted_at, a.updated_at, p.label as profile_label,
              (select count(*) from rectification_reports r where r.application_id = a.id and r.status = 'published' and r.read_at is null)::int as unread_reports
         from rectification_applications a left join birth_profiles p on p.id = a.profile_id
        where a.user_id = $1 order by a.created_at desc`, [user.userId]);
    return { applications: rows };
  });

  /** Başvuru ayrıntısı (§36, §43): durum geçmişi, olaylar, kullanıcıya açık mesajlar, yeterlilik. Yönetici notları yok. */
  app.get<{ Params: { id: string } }>('/v1/rectification/applications/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!z.uuid().safeParse(request.params.id).success) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Başvuru bulunamadı.' });
    try {
      const a = await ownApplication(db, user.userId, request.params.id);
      const [meta, events, history, messages, n, calc, reps] = await Promise.all([
        db.query<Record<string, unknown>>(
          `select a.reference_number as reference, a.status, a.revision, a.created_at, a.submitted_at, a.birth_time_knowledge as knowledge, a.time_details,
                  a.search_from, a.search_to, p.public_id::text as profile_id, p.label as profile_label, pu.premium_at_purchase
             from rectification_applications a left join birth_profiles p on p.id = a.profile_id
             join rectification_rights r on r.id = a.right_id join rectification_purchases pu on pu.id = r.purchase_id where a.id = $1`, [a.id]),
        db.query<Record<string, unknown>>(
          `select public_id::text as id, category, event_type as type, to_char(event_date, 'YYYY-MM-DD') as date, date_reliability as reliability,
                  uncertainty_days as "uncertaintyDays", importance, event_time as time, event_place as place, description, event_group as "group"
             from rectification_application_events where application_id = $1 order by event_date, id`, [a.id]),
        db.query<Record<string, unknown>>('select new_status as status, changed_at as at from rectification_status_history where application_id = $1 order by changed_at, id', [a.id]),
        db.query<Record<string, unknown>>("select public_id::text as id, body, created_at as at, (direction = 'kullanici') as mine from rectification_messages where application_id = $1 and visibility = 'kullanici' order by created_at", [a.id]),
        independentCount(db, a.id),
        db.query<Record<string, unknown>>('select status, progress, stage, completed_at from rectification_calculation_runs where application_id = $1 order by id desc limit 1', [a.id]),
        publishedReports(db, a.id),
      ]);
      return { id: request.params.id, ...meta.rows[0], events: events.rows, history: history.rows, messages: messages.rows, independentEvents: n, sufficiency: sufficiency(n), calculation: calc.rows[0] ?? null, reports: reps };
    } catch (e) { return fail(reply, e); }
  });

  app.patch<{ Params: { id: string } }>('/v1/rectification/applications/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = Patch.safeParse(request.body);
    if (!body.success) return badBody(reply);
    try { await updateDraft(db, user.userId, request.params.id, body.data); return { ok: true }; } catch (e) { return fail(reply, e); }
  });

  const today = () => { const d = calendarDateIn(deps.now(), appTimeZone); return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`; };
  app.post<{ Params: { id: string } }>('/v1/rectification/applications/:id/events', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = Event.safeParse(request.body);
    if (!body.success) return badBody(reply);
    try { return reply.status(201).send({ id: await addEvent(db, user.userId, request.params.id, body.data, today()) }); } catch (e) { return fail(reply, e); }
  });
  app.put<{ Params: { id: string; eventId: string } }>('/v1/rectification/applications/:id/events/:eventId', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = Event.safeParse(request.body);
    if (!body.success) return badBody(reply);
    try { await updateEvent(db, user.userId, request.params.id, request.params.eventId, body.data, today()); return { ok: true }; } catch (e) { return fail(reply, e); }
  });
  app.delete<{ Params: { id: string; eventId: string } }>('/v1/rectification/applications/:id/events/:eventId', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    try { await deleteEvent(db, user.userId, request.params.id, request.params.eventId); return { ok: true }; } catch (e) { return fail(reply, e); }
  });

  /** Gönderim (§28): bilgilendirmeler ve onaylar; hesaplama kuyruğa alınır (worker). */
  app.post<{ Params: { id: string } }>('/v1/rectification/applications/:id/submit', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = Submit.safeParse(request.body);
    if (!body.success) return badBody(reply);
    try {
      const r = await submit(db, user.userId, request.params.id, body.data.consents, POLICY_VERSION, deps.now());
      const a = await ownApplication(db, user.userId, request.params.id);
      queue?.enqueue(a.id);
      return r;
    } catch (e) { return fail(reply, e); }
  });

  /** Ek bilgi talebine kısa cevap (§37). Olay ekleme/düzeltme olay uç noktalarıyla; ardından /submit yeni revizyon olarak yeniden gönderir. */
  app.post<{ Params: { id: string } }>('/v1/rectification/applications/:id/messages', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (closed(reply)) return reply;
    const body = z.object({ body: z.string().trim().min(1).max(1000) }).strict().safeParse(request.body);
    if (!body.success) return badBody(reply);
    try {
      const a = await ownApplication(db, user.userId, request.params.id);
      if (a.status !== 'additional_info_required') return reply.status(409).send({ error: 'NOT_ALLOWED', message: 'Mesaj yalnız ek bilgi talebine cevap olarak gönderilebilir.' });
      const m = await db.query<{ id: string }>("insert into rectification_messages (application_id, sender_id, body, visibility, direction) values ($1, $2, $3, 'kullanici', 'kullanici') returning public_id::text as id", [a.id, user.userId, body.data.body]);
      return reply.status(201).send({ id: m.rows[0]!.id });
    } catch (e) { return fail(reply, e); }
  });

  /** Rektifikasyon Raporlarım (§44): yalnız yayınlanmış raporlar; Premium bitse de erişim sürer. */
  app.get('/v1/rectification/reports', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    // profileChanged (profil güncelleştirme talimatı §6, 27.11.2026): rapor başvurudaki doğum bilgileriyle hazırlandı; profil
    // sonradan değiştiyse (tarih, saat, yer) kullanıcıya belirtilir. Profil silinmişse null.
    const { rows } = await db.query<{ app_id: string; ref: string; label: string | null; id: string; changed: boolean | null }>(
      `select a.public_id::text as app_id, a.reference_number as ref, a.birth_snapshot->>'label' as label, a.id::text as id,
              case when p.id is null then null else not (p.birth_date::text = a.birth_snapshot->>'birth_date'
                and p.latitude::float8 = (a.birth_snapshot->>'latitude')::float8 and p.longitude::float8 = (a.birth_snapshot->>'longitude')::float8
                and p.time_zone = a.birth_snapshot->>'time_zone'
                and coalesce(to_char(p.birth_time, 'HH24:MI'), '') = coalesce(left(a.birth_snapshot->>'birth_time', 5), '')) end as changed
         from rectification_applications a left join birth_profiles p on p.id = a.profile_id and p.user_id = a.user_id
        where a.user_id = $1 and exists (select 1 from rectification_reports r where r.application_id = a.id and r.status = 'published')
        order by a.submitted_at desc`, [user.userId]);
    const out = [];
    for (const r of rows) out.push({ applicationId: r.app_id, reference: r.ref, profileLabel: r.label, profileChanged: r.changed, report: (await publishedReports(db, r.id))[0] ?? null });
    return { reports: out };
  });

  /** PDF görüntüle/indir (§44, §48): sahiplik + yayın + başvuru ilişkisi sunucuda; indirme yalnız izin verilmişse. */
  app.get<{ Params: { id: string; reportId: string }; Querystring: { download?: string } }>('/v1/rectification/applications/:id/reports/:reportId/pdf', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!z.uuid().safeParse(request.params.id).success || !z.uuid().safeParse(request.params.reportId).success) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapor bulunamadı.' });
    try {
      const a = await ownApplication(db, user.userId, request.params.id);
      const { rows } = await db.query<{ key: string; allow: boolean; ref: string; version: string }>(
        `select d.storage_key as key, r.allow_download as allow, ap.reference_number as ref, r.version
           from rectification_reports r join rectification_documents d on d.id = r.document_id and d.application_id = r.application_id
           join rectification_applications ap on ap.id = r.application_id
          where r.public_id = $1 and r.application_id = $2 and r.status = 'published'`, [request.params.reportId, a.id]);
      const r = rows[0];
      if (!r || !storage) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapor bulunamadı.' });
      const download = request.query.download === '1';
      if (download && !r.allow) return reply.status(403).send({ error: 'DOWNLOAD_DISABLED', message: 'Bu rapor için indirme kapalı.' });
      const buf = await storage.read(r.key);
      await db.query('update rectification_reports set read_at = coalesce(read_at, now()) where public_id = $1', [request.params.reportId]);
      // PDF içindeki etkin içerik tarayıcıda çalışmasın (denetçi): sandbox + nosniff
      return reply.header('content-type', 'application/pdf').header('cache-control', 'private, no-store')
        .header('content-security-policy', "sandbox; default-src 'none'").header('x-content-type-options', 'nosniff')
        .header('content-disposition', `${download ? 'attachment' : 'inline'}; filename="${r.ref}-rapor-${r.version}.pdf"`).send(buf);
    } catch (e) { return fail(reply, e); }
  });

  /**
   * §45 "Aday Saati Profile Uygula": yalnız yayınlanmış ve aday saat öneren raporda; kullanıcının onayıyla. Orijinal saat korunur.
   * Profil başvurudan sonra değişmişse (tarih, yer) uygulanmaz: aday saat başka doğum verisine ait olur.
   */
  app.post<{ Params: { id: string; reportId: string } }>('/v1/rectification/applications/:id/reports/:reportId/apply-to-profile', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!z.uuid().safeParse(request.params.id).success || !z.uuid().safeParse(request.params.reportId).success) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapor bulunamadı.' });
    try {
      const a = await ownApplication(db, user.userId, request.params.id);
      const { rows } = await db.query<{ rid: string; time: string | null; type: string; same: boolean | null }>(
        `select r.id::text as rid, r.recommended_time as time, r.result_type as type,
                (p.birth_date::text = ap.birth_snapshot->>'birth_date' and p.latitude::float8 = (ap.birth_snapshot->>'latitude')::float8
                  and p.longitude::float8 = (ap.birth_snapshot->>'longitude')::float8 and p.time_zone = ap.birth_snapshot->>'time_zone') as same
           from rectification_reports r join rectification_applications ap on ap.id = r.application_id
           left join birth_profiles p on p.id = ap.profile_id and p.user_id = ap.user_id
          where r.public_id = $1 and r.application_id = $2 and r.status = 'published'`, [request.params.reportId, a.id]);
      const r = rows[0];
      if (!r) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapor bulunamadı.' });
      if (r.type !== 'aday_saat' || !r.time) return reply.status(409).send({ error: 'NO_CANDIDATE', message: 'Bu raporda profile uygulanabilecek kesin bir aday saat önerilmedi.' });
      if (!a.profile_id || r.same !== true) return reply.status(409).send({ error: 'PROFILE_CHANGED', message: 'Profil bilgileri başvurudaki bilgilerle aynı değil; aday saat uygulanamaz.' });
      await db.query('update birth_profiles set rectified_time = $2, rectified_report_id = $3, use_rectified_time = true where id = $1 and user_id = $4', [a.profile_id, r.time, r.rid, user.userId]);
      return { ok: true, activeBirthTime: r.time };
    } catch (e) { return fail(reply, e); }
  });

  /** Uygulama içi bildirimler (§42): yalnız kullanıcının kendi kayıtları; hassas içerik yok. */
  app.get('/v1/rectification/notifications', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const { rows } = await db.query<{ id: string; type: string; applicationId: string; reference: string; createdAt: Date; readAt: Date | null }>(
      `select n.public_id::text as id, n.notification_type as type, a.public_id::text as "applicationId", a.reference_number as reference, n.created_at as "createdAt", n.read_at as "readAt"
         from rectification_notifications n join rectification_applications a on a.id = n.application_id
        where n.user_id = $1 and n.channel = 'uygulama' order by n.id desc limit 50`, [user.userId]);
    return { notifications: rows.map((n) => ({ ...n, ...(NOTICE[n.type] ?? { title: 'Rektifikasyon başvurunuz güncellendi', body: '' }) })) };
  });
  app.post<{ Params: { id: string } }>('/v1/rectification/notifications/:id/read', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!z.uuid().safeParse(request.params.id).success) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Bildirim bulunamadı.' });
    await db.query('update rectification_notifications set read_at = coalesce(read_at, now()) where public_id = $1 and user_id = $2', [request.params.id, user.userId]);
    return { ok: true };
  });
}

/** Bildirim metinleri (§42): doğum tarihi, sağlık ya da olay ayrıntısı içermez. */
export const NOTICE: Record<string, { title: string; body: string }> = {
  rapor_hazir: { title: 'Rektifikasyon Raporunuz Hazır!', body: 'Rektifikasyon çalışmanız tamamlandı. Kişisel astroloji raporunuzu POSEIDON ASTRO uygulamasından inceleyebilirsiniz.' },
  rapor_guncellendi: { title: 'Rektifikasyon Raporunuz Güncellendi', body: 'Rektifikasyon raporunuzun yeni sürümü yayınlandı. Güncel raporunuzu POSEIDON ASTRO uygulamasından inceleyebilirsiniz.' },
  ek_bilgi: { title: 'Rektifikasyon başvurunuz için ek bilgi gerekiyor', body: 'Başvurunuzu ayrıntılandırmak için ek bilgi rica ediyoruz. Mesajı başvuru ekranından görebilirsiniz.' },
  mesaj: { title: 'Rektifikasyon başvurunuz hakkında yeni mesaj', body: 'Başvuru ekranından mesajı görüntüleyebilirsiniz.' },
  iptal: { title: 'Rektifikasyon başvurunuz iptal edildi', body: 'Ayrıntılar için başvuru ekranına bakabilirsiniz.' },
};

/** Yayınlanmış raporlar, en yeni sürüm önce (§41). Taslak ve yayından kaldırılmış raporlar dönmez. */
async function publishedReports(db: AuthDeps['db'], appId: string) {
  const { rows } = await db.query(
    `select public_id::text as id, version, result_type as "resultType", recommended_time as "recommendedTime", range_from as "rangeFrom", range_to as "rangeTo",
            alternative_times as "alternativeTimes", compatibility_score::float as "compatibilityScore", matched_events as "matchedEvents", total_events as "totalEvents",
            stability, summary, allow_download as "allowDownload", published_at as "publishedAt", read_at as "readAt"
       from rectification_reports where application_id = $1 and status = 'published' order by published_at desc, id desc`, [appId]);
  return rows;
}
