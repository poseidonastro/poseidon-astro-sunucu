import type { Db } from '../db/types.ts';
import { EVENT_CATALOG, isEventTypeV2 } from '../astrology/rectification-catalog.ts';
import { engineConfig } from './calc.ts';

/**
 * Profesyonel Rektifikasyon başvurusu (talimat §12–§18, §28–§29, §36; 24.11.2026).
 * - Taslak, kullanılabilir bir hakkı ayırır (AVAILABLE → RESERVED); gönderimde hak tekil işlemle USED olur (§12).
 * - Olaylar tam tarihli (gün/ay/yıl), doğumdan önce ve gelecekte olamaz (§17.1); yaklaşıkta belirsizlik aralığı (§17.2).
 * - Hassas (sağlık/kayıp) türler, yönetici ayarı açık değilse reddedilir (K59).
 * - En az beş bağımsız olay (bağlantılı olaylar tek sayılır) olmadan gönderilemez (§18).
 * - Başvuru numarası kullanıcıya gösterilir ama erişim yetkisi vermez; bütün sorgular kullanıcı kimliğiyle sınırlıdır (§29, §48).
 */
export class RectError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 422) { super(message); this.code = code; this.status = status; }
}

export const KNOWLEDGE = ['kayitli', 'yaklasik', 'aralik', 'bilinmiyor'] as const;
export type Knowledge = (typeof KNOWLEDGE)[number];
export const MIN_EVENTS = 5;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Veri yeterliliği (§18): ürün eşikleri, bilimsel başarı oranı değildir. */
export function sufficiency(independent: number): { level: 'yetersiz' | 'on' | 'ayrintili' | 'onerilen' | 'kapsamli'; label: string } {
  if (independent < 5) return { level: 'yetersiz', label: 'Veri yetersiz' };
  if (independent < 8) return { level: 'on', label: 'Ön analiz' };
  if (independent < 12) return { level: 'ayrintili', label: 'Ayrıntılı analiz' };
  if (independent < 16) return { level: 'onerilen', label: 'Profesyonel değerlendirme için önerilen düzey' };
  return { level: 'kapsamli', label: 'Kapsamlı analiz' };
}

async function nextReference(tx: Db, now: Date): Promise<string> {
  const { rows } = await tx.query<{ n: string }>("select nextval('rectification_reference_seq')::text as n");
  return `PA-REK-${now.getUTCFullYear()}-${rows[0]!.n.padStart(6, '0')}`;
}

/** Kullanılabilir hakla taslak başvuru; hak zaten bir taslağa ayrılmışsa o taslak döner (ikinci ödeme yok, §12). */
export async function createDraft(db: Db, userId: string, rightPublicId: string, now: Date): Promise<{ id: string; reference: string }> {
  return db.transaction(async (tx) => {
    const r = await tx.query<{ id: string; status: string }>(
      'select id::text, status from rectification_rights where public_id = $1 and user_id = $2 for update', [rightPublicId, userId]);
    const right = r.rows[0];
    if (!right) throw new RectError('RIGHT_NOT_FOUND', 'Başvuru hakkı bulunamadı.', 404);
    if (right.status === 'reserved') {
      const ex = await tx.query<{ id: string; reference_number: string }>('select public_id::text as id, reference_number from rectification_applications where right_id = $1', [right.id]);
      if (ex.rows[0]) return { id: ex.rows[0].id, reference: ex.rows[0].reference_number };
    }
    if (right.status !== 'available') throw new RectError('RIGHT_NOT_AVAILABLE', 'Bu başvuru hakkı kullanılmış ya da kapatılmış.', 409);
    const reference = await nextReference(tx, now);
    const app = await tx.query<{ id: string; pid: string }>(
      "insert into rectification_applications (reference_number, user_id, right_id) values ($1, $2, $3) returning id::text, public_id::text as pid",
      [reference, userId, right.id]);
    await tx.query("update rectification_rights set status = 'reserved', reserved_at = $2 where id = $1", [right.id, now]);
    await tx.query("insert into rectification_status_history (application_id, old_status, new_status, changed_by) values ($1, null, 'draft', $2)", [app.rows[0]!.id, userId]);
    return { id: app.rows[0]!.pid, reference };
  });
}

type AppRow = { id: string; status: string; profile_id: string | null; birth_date: string | null; birth_time_knowledge: string | null; time_details: unknown; search_from: string | null; search_to: string | null };

/** Kullanıcının kendi başvurusu (başka kullanıcının başvurusu 404; numara bilmek yetmez). */
export async function ownApplication(db: Db, userId: string, publicId: string): Promise<AppRow> {
  const { rows } = await db.query<AppRow>(
    `select a.id::text, a.status, a.profile_id::text, to_char(p.birth_date, 'YYYY-MM-DD') as birth_date, a.birth_time_knowledge, a.time_details, a.search_from, a.search_to
       from rectification_applications a left join birth_profiles p on p.id = a.profile_id
      where a.public_id = $1 and a.user_id = $2`, [publicId, userId]);
  if (!rows[0]) throw new RectError('NOT_FOUND', 'Başvuru bulunamadı.', 404);
  return rows[0];
}

const editable = (status: string) => status === 'draft' || status === 'additional_info_required';

export type DraftPatch = {
  profileId?: string | undefined; knowledge?: Knowledge | undefined;
  timeDetails?: { time?: string | undefined; source?: string | undefined; precision?: string | undefined; toleranceMinutes?: number | undefined; from?: string | undefined; to?: string | undefined; midnightConfirmed?: boolean | undefined } | undefined;
};

/** Taslağın profil ve doğum saati bilgisi (§13–§14). Profil değişince saat bilgisi sıfırlanır (önceki profilinkiler aktarılmaz). */
export async function updateDraft(db: Db, userId: string, publicId: string, patch: DraftPatch): Promise<void> {
  const app = await ownApplication(db, userId, publicId);
  if (app.status !== 'draft') throw new RectError('NOT_EDITABLE', 'Gönderilmiş başvuruda profil ve saat bilgisi değiştirilemez.', 409);
  if (patch.profileId !== undefined) {
    const p = await db.query<{ id: string; latitude: unknown; time_zone: string | null }>(
      'select id::text, latitude, time_zone from birth_profiles where public_id = $1 and user_id = $2', [patch.profileId, userId]);
    const prof = p.rows[0];
    if (!prof) throw new RectError('PROFILE_NOT_FOUND', 'Profil bulunamadı.', 404);
    if (prof.latitude === null || !prof.time_zone) throw new RectError('PLACE_REQUIRED', 'Rektifikasyon için doğum yeri (koordinat ve saat dilimi) gereklidir.');
    if (prof.id !== app.profile_id) {
      await db.query('update rectification_applications set profile_id = $2, birth_time_knowledge = null, time_details = null, search_from = null, search_to = null where id = $1', [app.id, prof.id]);
    }
  }
  if (patch.knowledge !== undefined) {
    const t = patch.timeDetails ?? {};
    let from: string, to: string;
    if (patch.knowledge === 'bilinmiyor') { from = '00:00'; to = '23:59'; }
    else if (patch.knowledge === 'aralik') {
      if (!t.from || !t.to || !HHMM.test(t.from) || !HHMM.test(t.to)) throw new RectError('INVALID_RANGE', 'En erken ve en geç saati SS:DD olarak girin.');
      if (t.from === t.to) throw new RectError('INVALID_RANGE', 'Başlangıç ve bitiş saati aynı olamaz.');
      // Gece yarısını aşan aralık: doğum tarihinin ve takvim gününün ayrıca doğrulanması gerekir (§14 C)
      if (t.to < t.from && !t.midnightConfirmed) throw new RectError('MIDNIGHT_CONFIRM', 'Aralık gece yarısını aşıyor. Doğum tarihinin başlangıç saatinin günü olduğunu onaylayın.');
      from = t.from; to = t.to;
    } else {
      if (!t.time || !HHMM.test(t.time)) throw new RectError('INVALID_TIME', 'Saati SS:DD olarak girin.');
      const tol = patch.knowledge === 'kayitli' ? (t.toleranceMinutes ?? 5) : (t.toleranceMinutes ?? 0);
      if (!Number.isInteger(tol) || tol < 1 || tol > 720) throw new RectError('INVALID_TOLERANCE', 'Tolerans 1–720 dakika olmalıdır.');
      const [h, m] = t.time.split(':').map(Number) as [number, number];
      const mm = (x: number) => { const v = ((x % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
      from = mm(h * 60 + m - tol); to = mm(h * 60 + m + tol);
    }
    await db.query('update rectification_applications set birth_time_knowledge = $2, time_details = $3, search_from = $4, search_to = $5 where id = $1',
      [app.id, patch.knowledge, JSON.stringify(t), from, to]);
  }
}

export type EventInput = {
  type: string; date: string; reliability: 'belge' | 'kesin' | 'yaklasik'; uncertaintyDays?: 0 | 1 | 3 | 7 | 15 | undefined;
  importance: number; time?: string | null | undefined; place?: string | null | undefined; description?: string | null | undefined; group?: string | null | undefined;
};

/** Olay doğrulaması (§17): tam tarih, doğumdan önce ve gelecekte değil; hassas türler ayara bağlı (K59). */
export function validateEvent(e: EventInput, birthDate: string | null, today: string, sensitiveEnabled: boolean): void {
  if (!isEventTypeV2(e.type)) throw new RectError('INVALID_TYPE', 'Olay türü geçersiz.');
  const entry = EVENT_CATALOG[e.type];
  if (entry.sensitive && !sensitiveEnabled) throw new RectError('SENSITIVE_DISABLED', 'Bu olay türü şu an kullanılamıyor.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || Number.isNaN(Date.parse(`${e.date}T00:00:00Z`)) || new Date(`${e.date}T00:00:00Z`).toISOString().slice(0, 10) !== e.date) {
    throw new RectError('INVALID_DATE', 'Olay tarihini gün, ay ve yıl olarak girin (GG.AA.YYYY).');
  }
  // Doğum günündeki olay da kabul edilmez (motor doğumdan sonraki olayları ister; denetçi Ö6)
  if (birthDate && e.date <= birthDate) throw new RectError('BEFORE_BIRTH', 'Olay tarihi doğum tarihinden sonra olmalıdır.');
  if (e.date > today) throw new RectError('FUTURE_DATE', 'Gelecekteki olaylar eklenemez.');
  if (!['belge', 'kesin', 'yaklasik'].includes(e.reliability)) throw new RectError('INVALID_RELIABILITY', 'Tarih güvenilirliği geçersiz.');
  const u = e.uncertaintyDays ?? 0;
  if (![0, 1, 3, 7, 15].includes(u) || (e.reliability !== 'yaklasik' && u !== 0)) throw new RectError('INVALID_UNCERTAINTY', 'Belirsizlik aralığı yalnız yaklaşık tarihte seçilebilir.');
  if (!Number.isInteger(e.importance) || e.importance < 1 || e.importance > 10) throw new RectError('INVALID_IMPORTANCE', 'Önem derecesi 1–10 arasında olmalıdır.');
  if (e.time && !HHMM.test(e.time)) throw new RectError('INVALID_TIME', 'Olay saatini SS:DD olarak girin.');
  if (e.description && e.description.length > 200) throw new RectError('DESCRIPTION_LONG', 'Kısa açıklama en çok 200 karakter olabilir.');
  if (e.place && e.place.length > 120) throw new RectError('PLACE_LONG', 'Olay şehri en çok 120 karakter olabilir.');
}

async function context(db: Db, userId: string, publicId: string) {
  const app = await ownApplication(db, userId, publicId);
  if (!editable(app.status)) throw new RectError('NOT_EDITABLE', 'Bu başvuruda olaylar şu an değiştirilemez.', 409);
  const s = await db.query<{ sensitive: boolean }>('select sensitive_categories_enabled as sensitive from rectification_settings where id = 1');
  return { app, sensitive: !!s.rows[0]?.sensitive };
}

export async function addEvent(db: Db, userId: string, publicId: string, e: EventInput, today: string): Promise<string> {
  const { app, sensitive } = await context(db, userId, publicId);
  validateEvent(e, app.birth_date, today, sensitive);
  const { rows } = await db.query<{ id: string }>(
    `insert into rectification_application_events (application_id, category, event_type, event_date, date_reliability, uncertainty_days, importance, event_time, event_place, description, event_group)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning public_id::text as id`,
    [app.id, EVENT_CATALOG[e.type as keyof typeof EVENT_CATALOG].category, e.type, e.date, e.reliability, e.uncertaintyDays ?? 0, e.importance, e.time ?? null, e.place ?? null, e.description ?? null, e.group ?? null]);
  return rows[0]!.id;
}

export async function updateEvent(db: Db, userId: string, publicId: string, eventId: string, e: EventInput, today: string): Promise<void> {
  const { app, sensitive } = await context(db, userId, publicId);
  validateEvent(e, app.birth_date, today, sensitive);
  const r = await db.query<{ id: string }>(
    `update rectification_application_events set category = $3, event_type = $4, event_date = $5, date_reliability = $6, uncertainty_days = $7, importance = $8,
       event_time = $9, event_place = $10, description = $11, event_group = $12 where application_id = $1 and public_id = $2 returning id::text`,
    [app.id, eventId, EVENT_CATALOG[e.type as keyof typeof EVENT_CATALOG].category, e.type, e.date, e.reliability, e.uncertaintyDays ?? 0, e.importance, e.time ?? null, e.place ?? null, e.description ?? null, e.group ?? null]);
  if (!r.rows.length) throw new RectError('EVENT_NOT_FOUND', 'Olay bulunamadı.', 404);
}

export async function deleteEvent(db: Db, userId: string, publicId: string, eventId: string): Promise<void> {
  const { app } = await context(db, userId, publicId);
  const r = await db.query<{ id: string }>('delete from rectification_application_events where application_id = $1 and public_id = $2 returning id::text', [app.id, eventId]);
  if (!r.rows.length) throw new RectError('EVENT_NOT_FOUND', 'Olay bulunamadı.', 404);
}

/** Bağımsız olay sayısı: aynı gruptaki (bağlantılı) olaylar tek sayılır (§17.4). */
export async function independentCount(db: Db, appId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    "select count(distinct coalesce(event_group, public_id::text))::text as n from rectification_application_events where application_id = $1", [appId]);
  return Number(rows[0]!.n);
}

export const CONSENTS_REQUIRED = ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'] as const;

/**
 * Gönderim (§28): profil, saat bilgisi, en az beş bağımsız olay ve gerekli bilgilendirmeler tamam olmalı. Doğum verisi o anki
 * hâliyle saklanır; hak USED olur; durum SUBMITTED. Ek bilgi talebindeyken yeniden gönderim yeni revizyon açar, ücret yok (§37).
 */
export async function submit(db: Db, userId: string, publicId: string, consents: readonly string[], policyVersion: string, now: Date): Promise<{ revision: number }> {
  return db.transaction(async (tx) => {
    // Başvuru satırı kilitlenir: aynı anda iki gönderim çift revizyon ve geçmiş kaydı oluşturmaz (denetçi kontrolü)
    await tx.query('select id from rectification_applications where public_id = $1 and user_id = $2 for update', [publicId, userId]);
    const app = await ownApplication(tx, userId, publicId);
    if (!editable(app.status)) throw new RectError('NOT_EDITABLE', 'Başvuru zaten gönderilmiş.', 409);
    if (!app.profile_id || !app.birth_time_knowledge) throw new RectError('INCOMPLETE', 'Profil ve doğum saati bilgisi eksik.');
    const n = await independentCount(tx, app.id);
    // Eşik, motorun etkin yapılandırmasından (yönetici yükseltirse hesapta düşmesin; denetçi K4); en az 5
    const cfg = await engineConfig(tx);
    const min = Math.max(MIN_EVENTS, cfg.minEvents ?? MIN_EVENTS);
    if (n < min) throw new RectError('NOT_ENOUGH_EVENTS', `En az ${min} bağımsız yaşam olayı gerekir (şu an ${n}).`);
    for (const c of CONSENTS_REQUIRED) if (!consents.includes(c)) throw new RectError('CONSENT_REQUIRED', 'Gerekli bilgilendirmeleri onaylayın.');
    // Olaylar gönderimde yeniden doğrulanır (profil değişmiş olabilir; denetçi D5)
    const evs = await tx.query<{ type: string; date: string; reliability: 'belge' | 'kesin' | 'yaklasik'; u: number; importance: number }>(
      "select event_type as type, to_char(event_date, 'YYYY-MM-DD') as date, date_reliability as reliability, uncertainty_days as u, importance from rectification_application_events where application_id = $1", [app.id]);
    const sens = await tx.query<{ s: boolean }>('select sensitive_categories_enabled as s from rectification_settings where id = 1');
    const today = now.toISOString().slice(0, 10);
    for (const e of evs.rows) validateEvent({ type: e.type, date: e.date, reliability: e.reliability, uncertaintyDays: Number(e.u) as 0, importance: Number(e.importance) }, app.birth_date, today, !!sens.rows[0]?.s);
    const snap = await tx.query<Record<string, unknown>>(
      `select label, to_char(birth_date, 'YYYY-MM-DD') as birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude::float8 as latitude, longitude::float8 as longitude, time_zone
         from birth_profiles where id = $1`, [app.profile_id]);
    const resubmit = app.status === 'additional_info_required';
    const r = await tx.query<{ revision: number }>(
      `update rectification_applications set status = 'submitted', submitted_at = coalesce(submitted_at, $2), birth_snapshot = $3,
         revision = revision + case when $4 then 1 else 0 end where id = $1 returning revision`,
      [app.id, now, JSON.stringify(snap.rows[0]), resubmit]);
    await tx.query("update rectification_rights set status = 'used', used_at = coalesce(used_at, $2) where id = (select right_id from rectification_applications where id = $1)", [app.id, now]);
    await tx.query('insert into rectification_status_history (application_id, old_status, new_status, changed_by) values ($1, $2, $3, $4)', [app.id, app.status, 'submitted', userId]);
    for (const c of consents) await tx.query('insert into rectification_consents (application_id, consent_type, policy_version) values ($1, $2, $3)', [app.id, c, policyVersion]);
    return { revision: Number(r.rows[0]!.revision) };
  });
}
