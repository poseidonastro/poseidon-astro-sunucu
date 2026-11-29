import { randomUUID } from 'node:crypto';

import type { Db } from '../db/types.ts';
import { validateRectConfig } from '../astrology/rectification-config.ts';
import { EVENT_CATALOG } from '../astrology/rectification-catalog.ts';
import { RectError } from './applications.ts';
import type { AdminUser } from './admin-auth.ts';
import type { RectStorage } from './storage.ts';

/**
 * Rektifikasyon yönetimi iş kuralları (talimat §35–§41, §48, §50). Her işlem sunucuda yönetici yetkisiyle yapılır ve
 * denetim kaydına yazılır. Başvuru numarası ya da dosya adı tek başına doğrulama değildir: her belge ve rapor, başvuru
 * kimliğiyle birlikte sorgulanır (§40). Yönetici notları kullanıcıya gösterilmez (§35).
 */

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Başvuru taslağı', submitted: 'Başvurunuz alındı', calculating: 'Teknik hesaplamalar yapılıyor', calculation_failed: 'Teknik kontrol gerekiyor',
  pre_review: 'Ön değerlendirme yapılıyor', additional_info_required: 'Ek bilgi bekleniyor', expert_review: 'Uzman değerlendirmesi',
  report_preparing: 'Raporunuz hazırlanıyor', report_draft: 'Rapor son kontrolde', published: 'Raporunuz hazır', cancelled: 'Başvuru iptal edildi',
};

/** Yöneticinin elle yapabileceği durum geçişleri. Hesap durumları kuyruğa, yayın durumları rapor akışına aittir. */
const ADMIN_TO: Record<string, readonly string[]> = {
  submitted: ['cancelled'],
  calculation_failed: ['cancelled'],
  pre_review: ['expert_review', 'additional_info_required', 'cancelled'],
  additional_info_required: ['pre_review', 'cancelled'],
  expert_review: ['report_preparing', 'additional_info_required', 'pre_review', 'cancelled'],
  report_preparing: ['expert_review', 'additional_info_required', 'cancelled'],
  report_draft: ['report_preparing', 'cancelled'],
};

export async function audit(db: Db, admin: AdminUser | null, appId: string | null, action: string, result: 'ok' | 'reddedildi' | 'hata', detail?: object): Promise<void> {
  await db.query('insert into rectification_audit_logs (actor_id, application_id, action, result, detail) values ($1, $2, $3, $4, $5)',
    [admin?.userId ?? null, appId, action, result, detail ? JSON.stringify(detail) : null]);
}

async function changeStatus(db: Db, admin: AdminUser | null, appId: string, from: string, to: string): Promise<boolean> {
  const r = await db.query<{ id: string }>('update rectification_applications set status = $3 where id = $1 and status = $2 returning id::text', [appId, from, to]);
  if (!r.rows.length) return false;
  await db.query('insert into rectification_status_history (application_id, old_status, new_status, changed_by) values ($1, $2, $3, $4)', [appId, from, to, admin?.userId ?? null]);
  return true;
}

/** Kullanıcı bildirimi kaydı; aynı anahtarla ikinci kez oluşturulmaz (§42 mükerrer bildirim yok). */
export async function notifyUser(db: Db, appId: string, userId: string, type: string, channel: 'uygulama' | 'push' | 'eposta', dedupeKey: string): Promise<boolean> {
  const r = await db.query('insert into rectification_notifications (application_id, user_id, notification_type, channel, dedupe_key, delivery_status, sent_at) values ($1, $2, $3, $4, $5, $6, $7) on conflict (dedupe_key) do nothing returning id',
    [appId, userId, type, channel, dedupeKey, channel === 'uygulama' ? 'sent' : 'pending', channel === 'uygulama' ? new Date() : null]);
  return r.rows.length > 0;
}

type AppRef = { id: string; pid: string; ref: string; status: string; userId: string };
export async function adminApp(db: Db, publicId: string): Promise<AppRef> {
  if (!/^[0-9a-f-]{36}$/.test(publicId)) throw new RectError('NOT_FOUND', 'Başvuru bulunamadı.', 404);
  const { rows } = await db.query<AppRef>(
    `select id::text, public_id::text as pid, reference_number as ref, status, user_id::text as "userId" from rectification_applications where public_id = $1 and status <> 'draft'`, [publicId]);
  if (!rows[0]) throw new RectError('NOT_FOUND', 'Başvuru bulunamadı.', 404);
  return rows[0];
}

// ---------- Ana ekran ve liste (§35.1, §35.2) ----------

export async function counters(db: Db): Promise<Record<string, number>> {
  const { rows } = await db.query<{ status: string; n: string }>("select status, count(*)::text as n from rectification_applications where status <> 'draft' group by status");
  const by = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  const g = (...s: string[]) => s.reduce((a, k) => a + (by[k] ?? 0), 0);
  return {
    yeni: g('submitted'), teknikHesapBekleyen: g('submitted', 'calculating', 'calculation_failed'), hesapHatasi: g('calculation_failed'),
    onDegerlendirme: g('pre_review'), ekBilgiBekleyen: g('additional_info_required'), uzmanDegerlendirmesi: g('expert_review'),
    raporHazirlanan: g('report_preparing', 'report_draft'), yayinlanan: g('published'), iptal: g('cancelled'),
    toplam: rows.reduce((a, r) => a + Number(r.n), 0),
  };
}

export type ListFilter = { status?: string | undefined; q?: string | undefined; limit: number; offset: number };
export async function listApplications(db: Db, f: ListFilter) {
  const params: unknown[] = [];
  const where = ["a.status <> 'draft'"];
  if (f.status) { params.push(f.status); where.push(`a.status = $${params.length}`); }
  if (f.q) { params.push(`%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`); where.push(`(a.reference_number ilike $${params.length} or u.email ilike $${params.length} or p.label ilike $${params.length})`); }
  params.push(f.limit, f.offset);
  const { rows } = await db.query<{ id: string; ref: string; email: string | null; label: string | null; store: string; test: boolean; verification: string; refund: string; submitted_at: Date | null; updated_at: Date; status: string; events: string; report: string | null }>(
    `select a.public_id::text as id, a.reference_number as ref, u.email, coalesce(a.birth_snapshot->>'label', p.label) as label,
            pu.store, pu.test, pu.verification_status as verification, pu.refund_status as refund, a.submitted_at, a.updated_at, a.status,
            (select count(*) from rectification_application_events e where e.application_id = a.id)::text as events,
            (select r.status || ':' || r.version from rectification_reports r where r.application_id = a.id order by r.id desc limit 1) as report
       from rectification_applications a
       join users u on u.id = a.user_id
       left join birth_profiles p on p.id = a.profile_id
       join rectification_rights ri on ri.id = a.right_id
       join rectification_purchases pu on pu.id = ri.purchase_id
      where ${where.join(' and ')}
      order by a.submitted_at desc nulls last, a.id desc
      limit $${params.length - 1} offset $${params.length}`, params);
  return rows.map((r) => ({
    id: r.id, reference: r.ref, email: r.email, profileLabel: r.label, payment: { store: r.store, test: r.test, verification: r.verification, refund: r.refund },
    submittedAt: r.submitted_at, updatedAt: r.updated_at, status: r.status, statusLabel: STATUS_LABEL[r.status] ?? r.status, eventCount: Number(r.events),
    report: r.report ? { status: r.report.split(':')[0], version: r.report.split(':')[1] } : null,
  }));
}

// ---------- Ayrıntı (§35.3, §27) ----------

export async function applicationDetail(db: Db, publicId: string) {
  const app = await adminApp(db, publicId);
  const [a, events, history, runs, docs, reports, messages, notes, notices] = await Promise.all([
    db.query<Record<string, unknown>>(
      `select a.reference_number as reference, a.status, a.revision, a.created_at as "createdAt", a.submitted_at as "submittedAt", a.updated_at as "updatedAt",
              a.birth_snapshot as "birth", a.birth_time_knowledge as knowledge, a.time_details as "timeDetails", a.search_from as "searchFrom", a.search_to as "searchTo",
              u.email, u.public_id::text as "userId", pu.store, pu.product_id as "productId", pu.amount_kurus as "amountKurus", pu.premium_at_purchase as "premiumAtPurchase",
              pu.verification_status as verification, pu.refund_status as refund, pu.test, pu.purchased_at as "purchasedAt", ri.status as "rightStatus"
         from rectification_applications a join users u on u.id = a.user_id
         join rectification_rights ri on ri.id = a.right_id join rectification_purchases pu on pu.id = ri.purchase_id
        where a.id = $1`, [app.id]),
    db.query(`select public_id::text as id, category, event_type as type, to_char(event_date, 'YYYY-MM-DD') as date, date_reliability as reliability, uncertainty_days as "uncertaintyDays",
                     importance, event_time as time, event_place as place, description, event_group as "group", created_at as "createdAt"
                from rectification_application_events where application_id = $1 order by event_date, id`, [app.id]),
    db.query('select old_status as "from", new_status as "to", changed_at as at, (changed_by is not null and changed_by <> $2) as "byAdmin" from rectification_status_history where application_id = $1 order by id', [app.id, app.userId]),
    db.query<{ id: string; revision: number; status: string; progress: number; stage: string | null; error: string | null; started: Date; completed: Date | null; algorithm: string; result: Record<string, unknown> | null }>(
      `select public_id::text as id, application_revision as revision, status, progress, stage, error, started_at as started, completed_at as completed, algorithm_version as algorithm, result
         from rectification_calculation_runs where application_id = $1 order by id desc`, [app.id]),
    db.query(`select public_id::text as id, document_type as type, file_name as "fileName", file_size as size, sha256, version, created_at as "createdAt", (uploaded_by is not null) as uploaded
                from rectification_documents where application_id = $1 order by id desc`, [app.id]),
    db.query(`select r.public_id::text as id, r.version, r.result_type as "resultType", r.recommended_time as "recommendedTime", r.range_from as "rangeFrom", r.range_to as "rangeTo",
                     r.alternative_times as "alternativeTimes", r.compatibility_score::float as "compatibilityScore", r.matched_events as "matchedEvents", r.total_events as "totalEvents",
                     r.stability, r.summary, r.change_note as "changeNote", r.allow_download as "allowDownload", r.status, r.created_at as "createdAt", r.published_at as "publishedAt",
                     r.unpublished_at as "unpublishedAt", r.read_at as "readAt", d.public_id::text as "documentId", d.file_name as "fileName"
                from rectification_reports r join rectification_documents d on d.id = r.document_id where r.application_id = $1 order by r.id desc`, [app.id]),
    db.query(`select public_id::text as id, body, visibility, direction, created_at as "createdAt", read_at as "readAt" from rectification_messages where application_id = $1 order by id`, [app.id]),
    db.query(`select action, result, detail, created_at as at from rectification_audit_logs where application_id = $1 order by id desc limit 50`, [app.id]),
    db.query(`select notification_type as type, channel, delivery_status as status, attempts, last_error as "lastError", created_at as "createdAt", sent_at as "sentAt"
                from rectification_notifications where application_id = $1 order by id`, [app.id]),
  ]);
  return {
    id: app.pid, ...a.rows[0], statusLabel: STATUS_LABEL[app.status] ?? app.status, allowedStatuses: ADMIN_TO[app.status] ?? [],
    events: events.rows.map((e) => ({ ...e, typeLabel: (EVENT_CATALOG as Record<string, { label: string }>)[String(e.type)]?.label ?? e.type })), statusHistory: history.rows,
    // Hesap sonucu: son tamamlanan çalıştırmanın tam çıktısı (aday listesi, eğri, eşleşmeler; §27); öncekiler özet
    calculations: runs.rows.map((r, i) => ({ id: r.id, revision: r.revision, status: r.status, progress: r.progress, stage: r.stage, error: r.error, startedAt: r.started, completedAt: r.completed, algorithmVersion: r.algorithm, result: i === 0 || r.status !== 'completed' ? r.result : null })),
    documents: docs.rows, reports: reports.rows, messages: messages.rows, auditLog: notes.rows, notifications: notices.rows,
  };
}

export async function documentFor(db: Db, appPublicId: string, docPublicId: string) {
  const app = await adminApp(db, appPublicId);
  if (!/^[0-9a-f-]{36}$/.test(docPublicId)) throw new RectError('NOT_FOUND', 'Belge bulunamadı.', 404);
  const { rows } = await db.query<{ key: string; name: string; type: string }>(
    'select storage_key as key, file_name as name, document_type as type from rectification_documents where public_id = $1 and application_id = $2', [docPublicId, app.id]);
  if (!rows[0]) throw new RectError('NOT_FOUND', 'Belge bulunamadı.', 404);
  return { app, ...rows[0] };
}

// ---------- İşlemler (§35.3, §37) ----------

export async function setStatus(db: Db, admin: AdminUser, publicId: string, to: string): Promise<void> {
  const app = await adminApp(db, publicId);
  if (!(ADMIN_TO[app.status] ?? []).includes(to)) {
    await audit(db, admin, app.id, 'durum_degisikligi', 'reddedildi', { from: app.status, to });
    throw new RectError('BAD_TRANSITION', `Bu durumdan (${STATUS_LABEL[app.status] ?? app.status}) "${STATUS_LABEL[to] ?? to}" durumuna geçilemez.`, 409);
  }
  if (!(await changeStatus(db, admin, app.id, app.status, to))) throw new RectError('CONFLICT', 'Başvuru durumu bu sırada değişti; sayfayı yenileyin.', 409);
  await audit(db, admin, app.id, 'durum_degisikligi', 'ok', { from: app.status, to });
  if (to === 'cancelled') await notifyUser(db, app.id, app.userId, 'iptal', 'uygulama', `iptal:${app.pid}`);
}

/** Kullanıcıya mesaj, ek bilgi talebi (§37) ya da kullanıcıya görünmeyen yönetici notu. */
export async function addMessage(db: Db, admin: AdminUser, publicId: string, body: string, visibility: 'kullanici' | 'yonetici_notu', requestInfo: boolean): Promise<string> {
  const app = await adminApp(db, publicId);
  if (requestInfo && visibility !== 'kullanici') throw new RectError('INVALID', 'Ek bilgi talebi kullanıcıya görünen bir mesajla yapılır.');
  if (requestInfo && !(ADMIN_TO[app.status] ?? []).includes('additional_info_required')) throw new RectError('BAD_TRANSITION', 'Bu durumda ek bilgi istenemez.', 409);
  return db.transaction(async (tx) => {
    const m = await tx.query<{ id: string }>("insert into rectification_messages (application_id, sender_id, body, visibility, direction) values ($1, $2, $3, $4, 'yonetici') returning public_id::text as id",
      [app.id, admin.userId, body, visibility]);
    const id = m.rows[0]!.id;
    if (requestInfo && !(await changeStatus(tx, admin, app.id, app.status, 'additional_info_required'))) throw new RectError('CONFLICT', 'Başvuru durumu bu sırada değişti; sayfayı yenileyin.', 409);
    if (visibility === 'kullanici') await notifyUser(tx, app.id, app.userId, requestInfo ? 'ek_bilgi' : 'mesaj', 'uygulama', `mesaj:${id}`);
    if (visibility === 'kullanici' && requestInfo) await notifyUser(tx, app.id, app.userId, 'ek_bilgi', 'push', `mesaj:${id}:push`); // K70
    await audit(tx, admin, app.id, visibility === 'kullanici' ? (requestInfo ? 'ek_bilgi_talebi' : 'kullaniciya_mesaj') : 'yonetici_notu', 'ok');
    return id;
  });
}

// ---------- Sonuç PDF'i (§38) ----------

/**
 * Gerçek dosya biçimi denetimi: başlık %PDF-1.x / 2.0, sonda %%EOF; etkin içerik (JavaScript, otomatik açılan eylem,
 * dış program başlatma, gömülü dosya) içeren PDF reddedilir. Sıkıştırılmış nesne akışlarının içi açılmaz (sınırlılık; nihai rapor):
 * asıl koruma sunumdadır — PDF yanıtları "Content-Security-Policy: sandbox" ve nosniff ile gönderilir.
 */
export function checkPdf(buf: Buffer): string | null {
  if (buf.length < 64) return 'Dosya boş ya da çok küçük.';
  if (!/^%PDF-(1\.[0-7]|2\.0)/.test(buf.subarray(0, 8).toString('latin1'))) return 'Dosya geçerli bir PDF değil.';
  if (!buf.subarray(Math.max(0, buf.length - 2048)).toString('latin1').includes('%%EOF')) return 'PDF dosyası eksik ya da bozuk.';
  // PDF ad kaçışları (/J#61vaScript) aramadan önce çözülür (denetçi)
  const text = buf.toString('latin1').replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
  if (/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA)\b/.test(text)) return 'PDF etkin içerik (komut dosyası, otomatik eylem ya da gömülü dosya) içeriyor; yüklenemez.';
  if (/\/Encrypt\b/.test(text)) return 'Parola korumalı PDF yüklenemez.';
  return null;
}

export async function uploadResultPdf(db: Db, storage: RectStorage, admin: AdminUser, publicId: string, buf: Buffer, originalName: string | undefined, maxBytes: number) {
  const app = await adminApp(db, publicId);
  if (app.status === 'cancelled') throw new RectError('NOT_ALLOWED', 'İptal edilmiş başvuruya rapor yüklenemez.', 409);
  if (buf.length > maxBytes) throw new RectError('TOO_LARGE', `Dosya en fazla ${Math.round(maxBytes / 1048576)} MB olabilir.`, 413);
  const bad = checkPdf(buf);
  if (bad) { await audit(db, admin, app.id, 'sonuc_pdf_yukleme', 'reddedildi', { neden: bad }); throw new RectError('INVALID_PDF', bad, 422); }
  // Saklanan ad sunucuda üretilir (kullanıcının dosya adı yol ya da kimlik olarak kullanılmaz)
  const fileName = `${app.ref}-SONUC-${randomUUID().slice(0, 8)}.pdf`;
  const saved = await storage.save(storage.keyFor(app.pid, 'reports', fileName), buf);
  const d = await db.query<{ id: string }>(
    `insert into rectification_documents (application_id, document_type, storage_key, file_name, file_size, sha256, uploaded_by)
     values ($1, 'sonuc_pdf', $2, $3, $4, $5, $6) returning public_id::text as id`, [app.id, saved.storageKey, fileName, saved.size, saved.sha256, admin.userId]);
  await audit(db, admin, app.id, 'sonuc_pdf_yukleme', 'ok', { fileName, originalName: originalName?.slice(0, 120) ?? null, size: saved.size, sha256: saved.sha256 });
  return { documentId: d.rows[0]!.id, fileName, size: saved.size, sha256: saved.sha256 };
}

// ---------- Rapor özeti, taslak, yayın (§39–§41) ----------

export const RESULT_TYPES = ['aday_saat', 'aday_aralik', 'coklu_aday', 'ek_veri', 'ayrim_yok'] as const;
export type ReportInput = {
  documentId: string; version: string; resultType: typeof RESULT_TYPES[number];
  recommendedTime?: string | null | undefined; rangeFrom?: string | null | undefined; rangeTo?: string | null | undefined; alternativeTimes?: readonly string[] | undefined;
  compatibilityScore?: number | null | undefined; matchedEvents?: number | null | undefined; totalEvents?: number | null | undefined;
  stability?: string | null | undefined; summary?: string | null | undefined; changeNote?: string | null | undefined; allowDownload?: boolean | undefined;
};

function checkReport(r: ReportInput): void {
  if (r.resultType === 'aday_saat' && !r.recommendedTime) throw new RectError('INVALID', 'Aday saat sonucu için önerilen saat girilmelidir.');
  if (r.resultType === 'aday_aralik' && (!r.rangeFrom || !r.rangeTo)) throw new RectError('INVALID', 'Aday aralık sonucu için aralığın başı ve sonu girilmelidir.');
  if (r.resultType === 'coklu_aday' && (r.alternativeTimes?.length ?? 0) < 2) throw new RectError('INVALID', 'Birden fazla güçlü aday sonucu için en az iki aday saat girilmelidir.');
  // Sonuç yoksa saat önerilmez: profil güncelleme düğmesi yalnız aday saatte etkin olur (§45)
  if ((r.resultType === 'ek_veri' || r.resultType === 'ayrim_yok') && r.recommendedTime) throw new RectError('INVALID', 'Bu sonuç türünde önerilen saat girilmez.');
  if (r.resultType !== 'aday_saat' && r.resultType !== 'coklu_aday' && r.recommendedTime) throw new RectError('INVALID', 'Önerilen saat yalnız aday saat sonucunda girilir.');
  if (r.matchedEvents != null && r.totalEvents != null && r.matchedEvents > r.totalEvents) throw new RectError('INVALID', 'Uyumlu olay sayısı toplam olay sayısından büyük olamaz.');
}

export async function saveReportDraft(db: Db, admin: AdminUser, publicId: string, r: ReportInput, reportId?: string): Promise<string> {
  const app = await adminApp(db, publicId);
  if (app.status === 'cancelled' || app.status === 'draft') throw new RectError('NOT_ALLOWED', 'Bu başvuruya rapor hazırlanamaz.', 409);
  checkReport(r);
  // Belge bu başvurunun sonuç PDF'i olmalı (başka başvurunun dosyası bağlanamaz; §40)
  const d = await db.query<{ id: string }>("select id::text from rectification_documents where public_id = $1 and application_id = $2 and document_type = 'sonuc_pdf'", [r.documentId, app.id]);
  if (!d.rows[0]) throw new RectError('DOCUMENT_NOT_FOUND', 'Sonuç PDF\'i bu başvuruya ait değil ya da bulunamadı.', 422);
  const vals = [d.rows[0].id, r.version, r.resultType, r.recommendedTime ?? null, r.rangeFrom ?? null, r.rangeTo ?? null, r.alternativeTimes ?? [], r.compatibilityScore ?? null,
    r.matchedEvents ?? null, r.totalEvents ?? null, r.stability ?? null, r.summary ?? null, r.changeNote ?? null, r.allowDownload ?? true];
  return db.transaction(async (tx) => {
    let id: string;
    if (reportId) {
      const u = await tx.query<{ id: string }>(
        `update rectification_reports set document_id = $3, version = $4, result_type = $5, recommended_time = $6, range_from = $7, range_to = $8, alternative_times = $9,
                compatibility_score = $10, matched_events = $11, total_events = $12, stability = $13, summary = $14, change_note = $15, allow_download = $16
          where public_id = $1 and application_id = $2 and status = 'draft' returning public_id::text as id`, [reportId, app.id, ...vals]);
      if (!u.rows[0]) throw new RectError('NOT_EDITABLE', 'Yalnız taslak rapor düzenlenebilir; yayınlanmış rapor için yeni sürüm oluşturun.', 409);
      id = u.rows[0].id;
    } else {
      const dup = await tx.query('select 1 from rectification_reports where application_id = $1 and version = $2', [app.id, r.version]);
      if (dup.rows.length) throw new RectError('VERSION_EXISTS', `${r.version} sürümü zaten var; yayınlanmış rapor üzerine yazılmaz (§41).`, 409);
      const i = await tx.query<{ id: string }>(
        `insert into rectification_reports (application_id, document_id, version, result_type, recommended_time, range_from, range_to, alternative_times, compatibility_score,
                matched_events, total_events, stability, summary, change_note, allow_download, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning public_id::text as id`, [app.id, ...vals, admin.userId]);
      id = i.rows[0]!.id;
    }
    // Yayında rapor varken yeni sürüm taslağı kullanıcıdan mevcut raporu gizlemez
    if (app.status !== 'published' && app.status !== 'report_draft') await changeStatus(tx, admin, app.id, app.status, 'report_draft');
    await audit(tx, admin, app.id, 'rapor_taslak', 'ok', { reportId: id, version: r.version, resultType: r.resultType });
    return id;
  });
}

export async function publishReport(db: Db, storage: RectStorage, admin: AdminUser, publicId: string, reportId: string, opts: { confirmReference: string; notifyApp: boolean; notifyEmail: boolean }) {
  const app = await adminApp(db, publicId);
  if (opts.confirmReference !== app.ref) throw new RectError('CONFIRM_MISMATCH', 'Son onay için başvuru numarasını doğru yazın.', 422);
  const r = await db.query<{ id: string; key: string; size: number; version: string; status: string }>(
    `select r.id::text, d.storage_key as key, d.file_size as size, r.version, r.status from rectification_reports r join rectification_documents d on d.id = r.document_id
      where r.public_id = $1 and r.application_id = $2 and d.application_id = $2`, [reportId, app.id]);
  const rep = r.rows[0];
  if (!rep) throw new RectError('NOT_FOUND', 'Rapor bulunamadı.', 404);
  if (rep.status !== 'draft') throw new RectError('NOT_DRAFT', 'Yalnız taslak rapor yayınlanabilir.', 409);
  // Yükleme gerçekten tamamlanmadan yayın yok (§40): dosya depoda okunabilir ve boyutu kayıtla aynı olmalı
  const file = await storage.read(rep.key).catch(() => null);
  if (!file || file.length !== rep.size) { await audit(db, admin, app.id, 'rapor_yayin', 'hata', { reportId, neden: 'dosya_yok' }); throw new RectError('FILE_MISSING', 'Rapor dosyası depoda bulunamadı; PDF\'i yeniden yükleyin.', 409); }
  await db.transaction(async (tx) => {
    const u = await tx.query("update rectification_reports set status = 'published', published_at = now(), published_by = $2 where id = $1 and status = 'draft' returning id", [rep.id, admin.userId]);
    if (!u.rows.length) throw new RectError('NOT_DRAFT', 'Rapor bu sırada değişti.', 409);
    const cur = await tx.query<{ status: string }>('select status from rectification_applications where id = $1 for update', [app.id]);
    const s = cur.rows[0]!.status;
    if (s !== 'published') await changeStatus(tx, admin, app.id, s, 'published');
    // §41 (denetçi Y2): önceki yayınlanmış sürüm(ler) yerini yeni sürüme bırakır; kayıt ve dosya korunur, kullanıcı yalnız yeniyi görür
    const sup = await tx.query("update rectification_reports set status = 'superseded', superseded_at = now() where application_id = $1 and status = 'published' and id <> $2 returning id", [app.id, rep.id]);
    const type = sup.rows.length ? 'rapor_guncellendi' : 'rapor_hazir';
    if (opts.notifyApp) await notifyUser(tx, app.id, app.userId, type, 'uygulama', `rapor:${reportId}:uygulama`);
    if (opts.notifyApp) await notifyUser(tx, app.id, app.userId, type, 'push', `rapor:${reportId}:push`);
    if (opts.notifyEmail) await notifyUser(tx, app.id, app.userId, type, 'eposta', `rapor:${reportId}:eposta`);
    await audit(tx, admin, app.id, 'rapor_yayin', 'ok', { reportId, version: rep.version, notifyApp: opts.notifyApp, notifyEmail: opts.notifyEmail, supersededCount: sup.rows.length });
  });
}

export async function unpublishReport(db: Db, admin: AdminUser, publicId: string, reportId: string): Promise<void> {
  const app = await adminApp(db, publicId);
  await db.transaction(async (tx) => {
    const u = await tx.query("update rectification_reports set status = 'unpublished', unpublished_at = now() where public_id = $1 and application_id = $2 and status = 'published' returning id", [reportId, app.id]);
    if (!u.rows.length) throw new RectError('NOT_PUBLISHED', 'Rapor yayında değil.', 409);
    const left = await tx.query("select 1 from rectification_reports where application_id = $1 and status = 'published'", [app.id]);
    if (!left.rows.length) await changeStatus(tx, admin, app.id, 'published', 'report_preparing');
    await audit(tx, admin, app.id, 'rapor_yayindan_kaldir', 'ok', { reportId });
  });
}

// ---------- Hizmet ayarları (§11, §50, K58–K60) ----------

export type SettingsPatch = {
  standardPriceKurus?: number | undefined; premiumPriceKurus?: number | undefined; acceptingApplications?: boolean | undefined; weeklyCapacity?: number | undefined;
  deliveryDays?: number | undefined; externalExportEnabled?: boolean | undefined; sensitiveCategoriesEnabled?: boolean | undefined; adminEmailAttachmentsEnabled?: boolean | undefined;
  engineConfig?: unknown;
};
const COLS: Record<keyof Omit<SettingsPatch, 'engineConfig'>, string> = {
  standardPriceKurus: 'standard_price_kurus', premiumPriceKurus: 'premium_price_kurus', acceptingApplications: 'accepting_applications', weeklyCapacity: 'weekly_capacity',
  deliveryDays: 'delivery_days', externalExportEnabled: 'external_export_enabled', sensitiveCategoriesEnabled: 'sensitive_categories_enabled', adminEmailAttachmentsEnabled: 'admin_email_attachments_enabled',
};
/** Hukuki koşula bağlı anahtarlar (K58, K59) ve fiyat yalnız 'yonetici' rolüyle değişir. */
const OWNER_ONLY = new Set(['standardPriceKurus', 'premiumPriceKurus', 'externalExportEnabled', 'sensitiveCategoriesEnabled', 'adminEmailAttachmentsEnabled', 'engineConfig']);

export async function readSettings(db: Db) {
  const { rows } = await db.query<Record<string, unknown>>(
    `select standard_price_kurus as "standardPriceKurus", premium_price_kurus as "premiumPriceKurus", currency, accepting_applications as "acceptingApplications",
            weekly_capacity as "weeklyCapacity", delivery_days as "deliveryDays", external_export_enabled as "externalExportEnabled",
            sensitive_categories_enabled as "sensitiveCategoriesEnabled", admin_email_attachments_enabled as "adminEmailAttachmentsEnabled",
            engine_config as "engineConfig", engine_config_version as "engineConfigVersion", updated_at as "updatedAt"
       from rectification_settings where id = 1`);
  return rows[0]!;
}

export async function updateSettings(db: Db, admin: AdminUser, patch: SettingsPatch) {
  const keys = Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined);
  if (!keys.length) return readSettings(db);
  if (admin.role !== 'yonetici' && keys.some((k) => OWNER_ONLY.has(k))) {
    await audit(db, admin, null, 'ayar_degisikligi', 'reddedildi', { keys });
    throw new RectError('FORBIDDEN', 'Fiyat, hukuki koşula bağlı anahtarlar ve motor yapılandırması yalnız hizmet sahibi rolüyle değiştirilir.', 403);
  }
  const before = await readSettings(db);
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const k of keys) {
    if (k === 'engineConfig') {
      if (patch.engineConfig === null) { sets.push('engine_config = null', 'engine_config_version = null'); continue; }
      const v = validateRectConfig(patch.engineConfig);
      if (!v.ok) throw new RectError('INVALID_CONFIG', `Motor yapılandırması geçersiz: ${v.errors.slice(0, 3).join('; ')}`);
      params.push(JSON.stringify(v.config)); sets.push(`engine_config = $${params.length}`);
      params.push(v.config.version); sets.push(`engine_config_version = $${params.length}`);
      continue;
    }
    params.push((patch as Record<string, unknown>)[k]); sets.push(`${COLS[k as keyof typeof COLS]} = $${params.length}`);
  }
  try {
    await db.query(`update rectification_settings set ${sets.join(', ')} where id = 1`, params);
  } catch (e) {
    if (/check constraint/i.test(String((e as Error).message))) throw new RectError('INVALID', 'Ayar değerleri geçersiz (ör. Premium fiyatı standart fiyattan yüksek olamaz; teslim süresi 1–90 gün).');
    throw e;
  }
  const after = await readSettings(db);
  const diff = Object.fromEntries(keys.map((k) => [k, { once: k === 'engineConfig' ? before.engineConfigVersion : before[k], sonra: k === 'engineConfig' ? after.engineConfigVersion : after[k] }]));
  await audit(db, admin, null, 'ayar_degisikligi', 'ok', diff);
  return after;
}
