import type { Db } from '../db/types.ts';
import type { RectOutput } from '../astrology/rectification-engine.ts';
import type { RectStorage } from './storage.ts';
import { exportPackage, technicalHtml, technicalJson, type TechInput } from './technical-doc.ts';

/**
 * Teknik dosyaların üretimi ve kaydı (talimat §30–§32, §51). Hesap tamamlanınca bir kez üretilir ve özel depoda saklanır;
 * her görüntülemede yeniden üretilmez. Belge ve JSON aynı başvuru revizyonuna ve aynı hesap çalıştırmasına aittir.
 */
export async function techInput(db: Db, appId: string, runId?: string): Promise<TechInput | null> {
  const a = await db.query<{ pid: string; ref: string; revision: number; created_at: Date; submitted_at: Date | null; snap: Record<string, unknown> | null; knowledge: string | null; td: Record<string, unknown> | null }>(
    `select public_id::text as pid, reference_number as ref, revision, created_at, submitted_at, birth_snapshot as snap, birth_time_knowledge as knowledge, time_details as td
       from rectification_applications where id = $1`, [appId]);
  const app = a.rows[0];
  if (!app?.snap || !app.knowledge) return null;
  const run = await db.query<{ id: string; pid: string; completed_at: Date | null; settings: { configVersion?: string } | null; result: RectOutput | null }>(
    `select id::text, public_id::text as pid, completed_at, settings, result from rectification_calculation_runs
      where application_id = $1 and status = 'completed' ${runId ? 'and id = $2' : ''} order by id desc limit 1`, runId ? [appId, runId] : [appId]);
  const r = run.rows[0];
  if (!r?.result || !r.result.ok) return null;
  const ev = await db.query<{ id: string; category: string; type: string; date: string; reliability: string; u: number; importance: number; time: string | null; place: string | null; description: string | null; grp: string | null }>(
    `select public_id::text as id, category, event_type as type, to_char(event_date, 'YYYY-MM-DD') as date, date_reliability as reliability, uncertainty_days as u,
            importance, event_time as time, event_place as place, description, event_group as grp
       from rectification_application_events where application_id = $1 order by event_date, id`, [appId]);
  const s = app.snap as { label?: string; birth_date: string; birth_time?: string | null; birth_place_name?: string | null; latitude: number; longitude: number; time_zone: string };
  return {
    applicationId: app.pid, reference: app.ref, revision: Number(app.revision), createdAt: new Date(app.created_at).toISOString(), submittedAt: app.submitted_at ? new Date(app.submitted_at).toISOString() : null,
    birth: { label: s.label ?? null, date: s.birth_date, time: s.birth_time ? String(s.birth_time).slice(0, 5) : null, placeName: s.birth_place_name ?? null, latitude: Number(s.latitude), longitude: Number(s.longitude), timeZone: s.time_zone },
    knowledge: app.knowledge, timeDetails: app.td,
    events: ev.rows.map((e) => ({ id: e.id, category: e.category, type: e.type, date: e.date, reliability: e.reliability, uncertaintyDays: Number(e.u), importance: Number(e.importance), time: e.time, place: e.place, description: e.description, group: e.grp })),
    run: { id: r.pid, completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null, configVersion: r.settings?.configVersion ?? null },
    result: r.result,
  };
}

async function store(db: Db, storage: RectStorage, appId: string, runId: string | null, t: TechInput, type: 'teknik_pdf' | 'veri_json' | 'disa_aktarim', fileName: string, data: string, version: string) {
  const saved = await storage.save(storage.keyFor(t.applicationId, 'calculations', fileName), data);
  await db.query(
    `insert into rectification_documents (application_id, calculation_run_id, document_type, storage_key, file_name, file_size, sha256, version)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [appId, runId, type, saved.storageKey, fileName, saved.size, saved.sha256, version]);
}

/** Hesap tamamlanınca: teknik belge ve JSON (aynı revizyon ve hesap). Dosya adları başvuru numarasıyla (§29). */
export async function generateTechnicalDocuments(db: Db, storage: RectStorage, appId: string, runId: string, now: Date): Promise<boolean> {
  const t = await techInput(db, appId, runId);
  if (!t) return false;
  const version = `r${t.revision}-${t.run.id.slice(-8)}`;
  // Yeniden üretimde aynı hesabın eski kayıtları yerine yenisi yazılır (aynı dosya adı, mükerrer satır yok)
  await db.query("delete from rectification_documents where application_id = $1 and calculation_run_id = $2 and document_type in ('teknik_pdf', 'veri_json')", [appId, runId]);
  await store(db, storage, appId, runId, t, 'teknik_pdf', `${t.reference}-r${t.revision}-BASVURU.html`, technicalHtml(t, now), version);
  await store(db, storage, appId, runId, t, 'veri_json', `${t.reference}-r${t.revision}-VERILER.json`, JSON.stringify(technicalJson(t), null, 2), version);
  return true;
}

/** Hesap silme sonrası dosya temizliği (denetçi R2): kuyruktaki başvuru klasörlerini siler; başarısızları sonraki çalıştırmaya bırakır. */
export async function processFileDeletions(db: Db, storage: RectStorage, ids?: readonly string[]): Promise<{ removed: number; failed: number }> {
  const { rows } = await db.query<{ id: string }>(
    ids ? 'select application_public_id::text as id from rectification_file_deletions where application_public_id = any($1::uuid[])'
        : 'select application_public_id::text as id from rectification_file_deletions order by queued_at limit 500', ids ? [ids] : []);
  let removed = 0, failed = 0;
  for (const r of rows) {
    try {
      await storage.removeApplication(r.id);
      await db.query('delete from rectification_file_deletions where application_public_id = $1', [r.id]);
      removed++;
    } catch (e) {
      failed++;
      await db.query('update rectification_file_deletions set attempts = attempts + 1, last_error = $2 where application_public_id = $1', [r.id, String((e as Error).message ?? e).slice(0, 200)]);
    }
  }
  return { removed, failed };
}

/** Panel "yeniden üret" (denetçi T3): son tamamlanan hesap için teknik dosyalar. */
export async function regenerateDocuments(db: Db, storage: RectStorage, appId: string, now: Date): Promise<boolean> {
  const r = await db.query<{ id: string }>("select id::text from rectification_calculation_runs where application_id = $1 and status = 'completed' order by id desc limit 1", [appId]);
  return r.rows[0] ? generateTechnicalDocuments(db, storage, appId, r.rows[0].id, now) : false;
}

/** §32: dışa aktarım paketi yalnız yönetici ayarı açıkken (hukuki koşullar tamamlanınca) üretilir. */
export async function generateExportPackage(db: Db, storage: RectStorage, appId: string): Promise<{ fileName: string; data: string } | null> {
  const s = await db.query<{ on: boolean }>('select external_export_enabled as on from rectification_settings where id = 1');
  if (!s.rows[0]?.on) return null;
  const t = await techInput(db, appId);
  if (!t) return null;
  const fileName = `${t.reference}-r${t.revision}-DISA-AKTARIM.json`;
  const data = JSON.stringify(exportPackage(t), null, 2);
  await store(db, storage, appId, null, t, 'disa_aktarim', fileName, data, `r${t.revision}`);
  return { fileName, data };
}
