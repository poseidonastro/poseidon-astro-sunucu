import { randomBytes } from 'node:crypto';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { RectError } from './applications.ts';
import { adminLogin, adminLogout, resolveAdmin, type AdminUser } from './admin-auth.ts';
import {
  addMessage, adminApp, applicationDetail, audit, counters, documentFor, listApplications, publishReport, readSettings, RESULT_TYPES,
  saveReportDraft, setStatus, unpublishReport, updateSettings, uploadResultPdf,
} from './admin.ts';
import { generateExportPackage, regenerateDocuments } from './documents.ts';
import type { RectStorage } from './storage.ts';
import { requeueAdminNotice } from './notifier.ts';
import { featureDisabled } from './routes.ts';

/**
 * Rektifikasyon Yönetimi uç noktaları (talimat §35–§41, §48–§50; K61). Yönetici: normal oturum + TOTP → kısa ömürlü yönetici
 * oturumu (Authorization: Bearer <yönetici anahtarı>). Normal kullanıcı oturumu bu uç noktalara erişemez. Her işlem denetim kaydına yazılır.
 */
export type AdminDeps = {
  readonly storage: RectStorage; readonly maxUploadBytes: number; readonly queue?: { enqueue(appId: string): void } | undefined;
  /** Bekleyen e-posta bildirimlerini gönderir (yayın ve yeniden gönderme sonrası). */
  readonly deliver?: (() => Promise<void>) | undefined;
  /**
   * RECTIFICATION_ENABLED (varsayılan kapalı; revizyon §5). Kapalıyken yeni iş ya da kullanıcı bildirimi üreten yönetici işlemleri
   * (ön analiz, teknik belge üretimi, dışa aktarım, yönetici e-postası, mesaj/ek bilgi, sonuç PDF'i, rapor taslağı ve yayını)
   * 403 FEATURE_DISABLED döner. Okuma (sayaçlar, liste, ayrıntı, belge indirme), durum değişikliği (yarım kalan başvuruyu iptal
   * ya da kapatma), rapor yayından kaldırma ve ayarlar açık kalır.
   */
  readonly enabled?: boolean | undefined;
};

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Id = z.object({ id: z.uuid() });
const IdDoc = z.object({ id: z.uuid(), docId: z.uuid() });
const IdRep = z.object({ id: z.uuid(), reportId: z.uuid() });
const Report = z.object({
  documentId: z.uuid(), version: z.string().regex(/^\d{1,2}\.\d{1,2}$/), resultType: z.enum(RESULT_TYPES),
  recommendedTime: HHMM.nullable().optional(), rangeFrom: HHMM.nullable().optional(), rangeTo: HHMM.nullable().optional(),
  alternativeTimes: z.array(HHMM).max(5).optional(), compatibilityScore: z.number().min(0).max(100).nullable().optional(),
  matchedEvents: z.number().int().min(0).max(200).nullable().optional(), totalEvents: z.number().int().min(0).max(200).nullable().optional(),
  stability: z.enum(['yuksek', 'orta', 'dusuk']).nullable().optional(), summary: z.string().max(1200).nullable().optional(),
  changeNote: z.string().max(300).nullable().optional(), allowDownload: z.boolean().optional(),
}).strict();
const Settings = z.object({
  standardPriceKurus: z.number().int().min(100).max(10_000_000).optional(), premiumPriceKurus: z.number().int().min(100).max(10_000_000).optional(),
  acceptingApplications: z.boolean().optional(), weeklyCapacity: z.number().int().min(0).max(1000).optional(), deliveryDays: z.number().int().min(1).max(90).optional(),
  externalExportEnabled: z.boolean().optional(), sensitiveCategoriesEnabled: z.boolean().optional(), adminEmailAttachmentsEnabled: z.boolean().optional(),
  engineConfig: z.unknown().optional(),
}).strict();

const bearer = (request: FastifyRequest) => request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1] ?? null;
const bad = (reply: FastifyReply) => reply.status(400).send({ error: 'INVALID_BODY', message: 'İstek bilgileri geçersiz.' });
const fail = (reply: FastifyReply, e: unknown) => {
  if (e instanceof RectError) return reply.status(e.status).send({ error: e.code, message: e.message });
  throw e;
};

/** Belge yanıtı: genel Helmet CSP'si (default-src 'none') satır içi stili engeller; bu uçta yalnız stil ve veri görselleri açılır.
 *  sandbox: betik ve form çalışmaz (kaçış hatasına karşı ikinci savunma); panel aynı kaynaktan iframe'de gösterebilir (denetçi Y1). */
function sendDoc(reply: FastifyReply, name: string, buf: Buffer) {
  const html = name.endsWith('.html');
  const type = html ? 'text/html; charset=utf-8' : name.endsWith('.pdf') ? 'application/pdf' : 'application/json; charset=utf-8';
  return reply
    .header('content-type', type)
    .header('content-disposition', `${html || name.endsWith('.pdf') ? 'inline' : 'attachment'}; filename="${name}"`)
    .header('cache-control', 'no-store')
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', html ? "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox allow-modals; frame-ancestors 'self'" : "sandbox; default-src 'none'")
    .send(buf);
}

export function registerAdminRoutes(app: FastifyInstance, deps: AuthDeps, admin: AdminDeps): void {
  const { db } = deps;
  const links = new Map<string, { key: string; name: string; appId: string; admin: AdminUser; exp: number }>();

  async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<AdminUser | null> {
    const t = bearer(request);
    const a = t ? await resolveAdmin(db, t, deps.now()) : null;
    if (!a) { await reply.status(401).send({ error: 'ADMIN_UNAUTHORIZED', message: 'Yönetici oturumu geçersiz ya da süresi dolmuş.' }); return null; }
    return a;
  }

  void app.register(async (s) => {
    // Sonuç PDF'i ham gövde olarak gelir (çok parçalı form ayrıştırıcısı gerekmez); sınır yapılandırmadan (§38, 25 MB)
    s.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: admin.maxUploadBytes + 1 }, (_req, body, done) => done(null, body));

    /** Normal oturum + TOTP → yönetici oturumu (§49 çok faktörlü doğrulama). */
    s.post('/v1/admin/login', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
      const user = await requireUser(deps, request, reply);
      if (!user) return reply;
      const b = z.object({ code: z.string().regex(/^\d{6}$/) }).strict().safeParse(request.body);
      if (!b.success) return bad(reply);
      const r = await adminLogin(db, deps.secret, user.userId, b.data.code, deps.now());
      if (!r.ok) {
        const msg = r.reason === 'kilitli' ? 'Çok fazla hatalı deneme; 15 dakika sonra yeniden deneyin.' : r.reason === 'yetki_yok' ? 'Bu hesabın yönetici yetkisi yok.' : 'Doğrulama kodu hatalı.';
        return reply.status(r.reason === 'yetki_yok' ? 403 : r.reason === 'kilitli' ? 429 : 401).send({ error: r.reason.toUpperCase(), message: msg });
      }
      return { token: r.token, expiresAt: r.expiresAt, role: r.role };
    });
    s.post('/v1/admin/logout', async (request, reply) => {
      const t = bearer(request);
      if (t) await adminLogout(db, t, deps.now());
      return reply.status(204).send();
    });
    s.get('/v1/admin/me', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      return { email: a.email, role: a.role };
    });

    s.get('/v1/admin/rectification/summary', async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return reply;
      return { counters: await counters(db), settings: await readSettings(db) };
    });

    s.get('/v1/admin/rectification/applications', async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return reply;
      const q = z.object({ status: z.string().regex(/^[a-z_]{3,30}$/).optional(), q: z.string().max(80).optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }).safeParse(request.query);
      if (!q.success) return bad(reply);
      return { applications: await listApplications(db, q.data) };
    });

    s.get('/v1/admin/rectification/applications/:id', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      const p = Id.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const d = await applicationDetail(db, p.data.id);
        return d;
      } catch (e) { return fail(reply, e); }
    });

    /** Teknik belge, JSON, dışa aktarım ya da sonuç PDF'i: kimlik doğrulamalı indirme (§33 varsayılan güvenli yöntem, §48). */
    s.get('/v1/admin/rectification/applications/:id/documents/:docId', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      const p = IdDoc.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const d = await documentFor(db, p.data.id, p.data.docId);
        await audit(db, a, d.app.id, 'belge_indirme', 'ok', { type: d.type, fileName: d.name });
        return sendDoc(reply, d.name, await admin.storage.read(d.key));
      } catch (e) { return fail(reply, e); }
    });

    /**
     * Kısa süreli yetkili bağlantı (§48): panel belgeyi yeni pencerede açabilsin diye (Authorization başlığı taşınamaz).
     * 60 saniye geçerli, tek kullanımlık, bellekte; yönetici oturumu gerektirerek üretilir. Tek sunucu varsayımı (K55).
     */
    s.post('/v1/admin/rectification/applications/:id/documents/:docId/link', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      const p = IdDoc.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const d = await documentFor(db, p.data.id, p.data.docId);
        const now = deps.now().getTime();
        for (const [k, v] of links) if (v.exp < now) links.delete(k);
        const token = randomBytes(32).toString('base64url');
        links.set(token, { key: d.key, name: d.name, appId: d.app.id, admin: a, exp: now + 60_000 });
        return { url: `/v1/admin/rectification/files/${token}` };
      } catch (e) { return fail(reply, e); }
    });
    s.get<{ Params: { token: string } }>('/v1/admin/rectification/files/:token', async (request, reply) => {
      const l = links.get(request.params.token);
      links.delete(request.params.token);
      if (!l || l.exp < deps.now().getTime()) return reply.status(404).type('text/plain; charset=utf-8').send('Bağlantının süresi doldu. Panelden yeniden açın.');
      await audit(db, l.admin, l.appId, 'belge_indirme', 'ok', { fileName: l.name, yontem: 'kisa_sureli_baglanti' });
      return sendDoc(reply, l.name, await admin.storage.read(l.key));
    });

    s.post('/v1/admin/rectification/applications/:id/export', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const app = await adminApp(db, p.data.id);
        const pkg = await generateExportPackage(db, admin.storage, app.id);
        if (!pkg) { await audit(db, a, app.id, 'disa_aktarim', 'reddedildi'); return reply.status(403).send({ error: 'EXPORT_DISABLED', message: 'Harici değerlendirme dışa aktarımı kapalı (hukuki koşullar tamamlanınca açılır; K58).' }); }
        await audit(db, a, app.id, 'disa_aktarim', 'ok', { fileName: pkg.fileName });
        return reply.status(201).send({ fileName: pkg.fileName });
      } catch (e) { return fail(reply, e); }
    });

    s.post('/v1/admin/rectification/applications/:id/recalculate', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const app = await adminApp(db, p.data.id);
        if (!['submitted', 'calculation_failed', 'pre_review'].includes(app.status) || !admin.queue) {
          return reply.status(409).send({ error: 'NOT_ALLOWED', message: 'Ön analiz yalnız gönderilmiş, hesap hatası almış ya da ön değerlendirmedeki başvuruda yeniden çalıştırılır.' });
        }
        admin.queue.enqueue(app.id);
        await audit(db, a, app.id, 'hesap_yeniden', 'ok');
        return reply.status(202).send({ queued: true });
      } catch (e) { return fail(reply, e); }
    });

    s.post('/v1/admin/rectification/applications/:id/regenerate-documents', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const app = await adminApp(db, p.data.id);
        const ok = await regenerateDocuments(db, admin.storage, app.id, deps.now());
        await audit(db, a, app.id, 'teknik_belge_uretimi', ok ? 'ok' : 'reddedildi');
        return ok ? reply.status(201).send({ ok: true }) : reply.status(409).send({ error: 'NO_RUN', message: 'Tamamlanmış teknik hesap yok.' });
      } catch (e) { return fail(reply, e); }
    });

    /** §33: yönetici bildirim e-postasını yeniden gönder (mükerrer kayıt oluşturmaz). */
    s.post('/v1/admin/rectification/applications/:id/resend-admin-email', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      if (!p.success) return bad(reply);
      try {
        const app = await adminApp(db, p.data.id);
        const ok = await requeueAdminNotice(db, app.id);
        await audit(db, a, app.id, 'yonetici_eposta_yeniden', ok ? 'ok' : 'reddedildi');
        if (ok && admin.deliver) await admin.deliver();
        return ok ? { ok: true } : reply.status(409).send({ error: 'ALREADY_SENT', message: 'Bildirim zaten gönderildi.' });
      } catch (e) { return fail(reply, e); }
    });

    s.post('/v1/admin/rectification/applications/:id/status', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      const p = Id.safeParse(request.params);
      const b = z.object({ status: z.string().regex(/^[a-z_]{3,30}$/) }).strict().safeParse(request.body);
      if (!p.success || !b.success) return bad(reply);
      try { await setStatus(db, a, p.data.id, b.data.status); return { ok: true }; } catch (e) { return fail(reply, e); }
    });

    s.post('/v1/admin/rectification/applications/:id/messages', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      const b = z.object({ body: z.string().trim().min(1).max(1000), visibility: z.enum(['kullanici', 'yonetici_notu']), requestInfo: z.boolean().default(false) }).strict().safeParse(request.body);
      if (!p.success || !b.success) return bad(reply);
      try { const id = await addMessage(db, a, p.data.id, b.data.body, b.data.visibility, b.data.requestInfo); if (b.data.requestInfo && admin.deliver) void admin.deliver(); return reply.status(201).send({ id }); } catch (e) { return fail(reply, e); }
    });

    /** Sonuç Raporunu Yükle (§38): gövde ham PDF; uzantı, MIME ve gerçek biçim sunucuda denetlenir. */
    s.post('/v1/admin/rectification/applications/:id/result-pdf', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      const q = z.object({ fileName: z.string().max(200).regex(/\.pdf$/i, 'uzantı .pdf olmalı').optional() }).safeParse(request.query);
      if (!p.success || !q.success) return bad(reply);
      if (request.headers['content-type'] !== 'application/pdf' || !Buffer.isBuffer(request.body)) {
        return reply.status(415).send({ error: 'UNSUPPORTED_TYPE', message: 'Yalnız PDF dosyası yüklenebilir.' });
      }
      try { return reply.status(201).send(await uploadResultPdf(db, admin.storage, a, p.data.id, request.body, q.data.fileName, admin.maxUploadBytes)); } catch (e) { return fail(reply, e); }
    });

    s.post('/v1/admin/rectification/applications/:id/reports', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = Id.safeParse(request.params);
      const b = Report.safeParse(request.body);
      if (!p.success || !b.success) return bad(reply);
      try { return reply.status(201).send({ id: await saveReportDraft(db, a, p.data.id, b.data) }); } catch (e) { return fail(reply, e); }
    });
    s.put('/v1/admin/rectification/applications/:id/reports/:reportId', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = IdRep.safeParse(request.params);
      const b = Report.safeParse(request.body);
      if (!p.success || !b.success) return bad(reply);
      try { return { id: await saveReportDraft(db, a, p.data.id, b.data, p.data.reportId) }; } catch (e) { return fail(reply, e); }
    });
    /** Son onay (§40): başvuru numarası yeniden yazılır; yükleme tamamlanmadan yayın yok. */
    s.post('/v1/admin/rectification/applications/:id/reports/:reportId/publish', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      if (!admin.enabled) return featureDisabled(reply);
      const p = IdRep.safeParse(request.params);
      const b = z.object({ confirmReference: z.string().max(40), notifyApp: z.boolean().default(true), notifyEmail: z.boolean().default(false) }).strict().safeParse(request.body);
      if (!p.success || !b.success) return bad(reply);
      try { await publishReport(db, admin.storage, a, p.data.id, p.data.reportId, b.data); if (admin.deliver) void admin.deliver(); return { ok: true }; } catch (e) { return fail(reply, e); }
    });
    s.post('/v1/admin/rectification/applications/:id/reports/:reportId/unpublish', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      const p = IdRep.safeParse(request.params);
      if (!p.success) return bad(reply);
      try { await unpublishReport(db, a, p.data.id, p.data.reportId); return { ok: true }; } catch (e) { return fail(reply, e); }
    });

    s.get('/v1/admin/rectification/settings', async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return reply;
      return readSettings(db);
    });
    s.patch('/v1/admin/rectification/settings', async (request, reply) => {
      const a = await requireAdmin(request, reply);
      if (!a) return reply;
      const b = Settings.safeParse(request.body);
      if (!b.success) return bad(reply);
      try { return await updateSettings(db, a, b.data); } catch (e) { return fail(reply, e); }
    });
  });
}
