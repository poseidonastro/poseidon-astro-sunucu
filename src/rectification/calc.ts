import type { Db } from '../db/types.ts';
import { effectiveSettings, savedSettings } from '../astrology/calc-settings.ts';
import { isPremium } from '../billing/entitlements.ts';
import { DEFAULT_RECT_CONFIG, validateRectConfig, type RectConfig } from '../astrology/rectification-config.ts';
import { RECT_ALGORITHM_VERSION, type RectInput, type RectOutput, type RectProgress, type TimeKnowledge } from '../astrology/rectification-engine.ts';
import { ephemerisVersion } from '../ephemeris/swiss.ts';

/**
 * Rektifikasyon teknik hesabı (talimat §19–§27, §31, §51; 24.11.2026). Başvuru → motor girdisi (RectInput) → hesap →
 * sonuç kaydı (rectification_calculation_runs.result, jsonb; §31 adları). Hesap, işlem kuyruğunda ve sunucuda ayrı iş
 * parçacığında çalışır (arayüz donmaz); gerçek ilerleme yüzdesi kaydedilir. Hesap başarısızsa sahte sonuç üretilmez.
 * Merkezi hesap ayarları (ev sistemi, düğüm, yöneticilik) kullanıcının diğer modüllerdeki ayarlarıdır (§52).
 */
export type Compute = (input: RectInput, config: RectConfig, onProgress: (p: RectProgress) => void) => Promise<RectOutput>;

export async function buildRectInput(db: Db, appId: string, now: Date): Promise<{ input: RectInput; userId: string; revision: number }> {
  const { rows } = await db.query<{ user_id: string; revision: number; birth_snapshot: Record<string, unknown> | null; knowledge: string | null; td: Record<string, unknown> | null; search_from: string | null; search_to: string | null }>(
    `select user_id::text, revision, birth_snapshot, birth_time_knowledge as knowledge, time_details as td, search_from, search_to
       from rectification_applications where id = $1`, [appId]);
  const a = rows[0];
  if (!a || !a.birth_snapshot || !a.knowledge) throw new Error('başvuru hesap için eksik');
  const b = a.birth_snapshot as { birth_date: string; latitude: number; longitude: number; time_zone: string };
  const td = (a.td ?? {}) as { time?: string; toleranceMinutes?: number; from?: string; to?: string };
  const timeKnowledge: TimeKnowledge =
    a.knowledge === 'bilinmiyor' ? { kind: 'bilinmiyor' }
      : a.knowledge === 'aralik' ? { kind: 'aralik', from: td.from!, to: td.to! }
        : { kind: a.knowledge as 'kayitli' | 'yaklasik', time: td.time!, toleranceMinutes: td.toleranceMinutes ?? (a.knowledge === 'kayitli' ? 5 : 30) };
  const ev = await db.query<{ id: string; type: string; date: string; reliability: 'belge' | 'kesin' | 'yaklasik'; u: number; importance: number; grp: string | null }>(
    `select public_id::text as id, event_type as type, to_char(event_date, 'YYYY-MM-DD') as date, date_reliability as reliability,
            uncertainty_days as u, importance, event_group as grp
       from rectification_application_events where application_id = $1 order by event_date, id`, [appId]);
  const saved = await savedSettings(db, a.user_id);
  const eff = effectiveSettings(saved, await isPremium(db, a.user_id, now));
  return {
    userId: a.user_id, revision: Number(a.revision),
    input: {
      birth: { date: b.birth_date, timeZone: b.time_zone, latitude: Number(b.latitude), longitude: Number(b.longitude) },
      timeKnowledge,
      // Olay şehri serbest metin olarak saklanır; koordinat olmadığından motor doğum yerini kullanır (sınırlılık raporda yazılır).
      events: ev.rows.map((e) => ({ id: e.id, type: e.type, date: e.date, reliability: e.reliability, uncertaintyDays: Number(e.u), importance: Number(e.importance), linkGroup: e.grp })),
      settings: { houseSystem: eff.houseSystem, nodeType: eff.node, rulerSystem: eff.rulerSystem, solarArc: 'gercek', axisMethod: 'gunes-ra-arki' },
      seed: Number(appId) * 1000 + Number(a.revision),
    },
  };
}

/** Yönetici panelinde düzenlenmiş yapılandırma (geçersizse varsayılan; geçersizlik kaydedilir). */
export async function engineConfig(db: Db): Promise<RectConfig> {
  const { rows } = await db.query<{ c: unknown }>('select engine_config as c from rectification_settings where id = 1');
  const c = rows[0]?.c;
  if (!c) return DEFAULT_RECT_CONFIG;
  const v = validateRectConfig(c);
  return v.ok ? v.config : DEFAULT_RECT_CONFIG;
}

/** Koşullu durum geçişi; yalnız satır gerçekten değiştiyse geçmişe yazılır (denetçi K5). */
async function setStatus(db: Db, appId: string, from: string, to: string): Promise<void> {
  const r = await db.query<{ id: string }>('update rectification_applications set status = $3 where id = $1 and status = $2 returning id::text', [appId, from, to]);
  if (r.rows.length) await db.query('insert into rectification_status_history (application_id, old_status, new_status) values ($1, $2, $3)', [appId, from, to]);
}

/**
 * Bir başvurunun hesabını çalıştırır: submitted → calculating → pre_review (ya da calculation_failed). Aynı başvuru aynı
 * anda iki kez hesaplanmaz (durum koşullu güncellenir). Yönetici "ön analizi yeniden çalıştır" ile tekrar başlatabilir.
 */
/** Hesap tamamlanınca çalışan işler (teknik dosyalar, yönetici e-postası); hataları hesabı bozmaz. */
export type AfterRun = (appId: string, runId: string) => Promise<void>;

export async function runCalculation(db: Db, appId: string, compute: Compute, now: () => Date, after?: AfterRun): Promise<'completed' | 'failed' | 'skipped'> {
  // Önceki durum, güncellemeyle aynı ifadede okunur (geçmişe doğru "önceki → calculating" yazılır; denetçi K5)
  const claim = await db.query<{ id: string; prev: string }>(
    "update rectification_applications a set status = 'calculating' from (select id, status as prev from rectification_applications where id = $1 for update) o where a.id = o.id and o.prev in ('submitted', 'calculation_failed', 'pre_review') returning a.id::text, o.prev", [appId]);
  if (!claim.rows.length) return 'skipped';
  await db.query("insert into rectification_status_history (application_id, old_status, new_status) values ($1, $2, 'calculating')", [appId, claim.rows[0]!.prev]);
  const config = await engineConfig(db);
  let built: Awaited<ReturnType<typeof buildRectInput>>;
  try { built = await buildRectInput(db, appId, now()); } catch (e) {
    await setStatus(db, appId, 'calculating', 'calculation_failed');
    return 'failed';
  }
  const run = await db.query<{ id: string }>(
    `insert into rectification_calculation_runs (application_id, application_revision, ephemeris_version, algorithm_version, settings)
     values ($1, $2, $3, $4, $5) returning id::text`,
    [appId, built.revision, ephemerisVersion(), RECT_ALGORITHM_VERSION, JSON.stringify({ input: built.input, configVersion: config.version })]);
  const runId = run.rows[0]!.id;
  let last = -1;
  const onProgress = (p: RectProgress) => {
    if (p.percent - last < 5 && p.percent < 100) return;
    last = p.percent;
    // Sırasız tamamlanan güncellemeler ilerlemeyi geri götürmez; biten hesabın üzerine yazmaz (denetçi K3)
    void db.query("update rectification_calculation_runs set progress = greatest(progress, $2), stage = $3 where id = $1 and status = 'running'", [runId, Math.min(100, Math.round(p.percent)), p.stage]).catch(() => {});
  };
  try {
    const out = await compute(built.input, config, onProgress);
    if (!out.ok) {
      await db.query("update rectification_calculation_runs set status = 'failed', error = $2, result = $3, completed_at = $4 where id = $1", [runId, `${out.code}: ${out.message}`, JSON.stringify(out), now()]);
      await setStatus(db, appId, 'calculating', 'calculation_failed');
      return 'failed';
    }
    await db.query("update rectification_calculation_runs set status = 'completed', progress = 100, result = $2, completed_at = $3 where id = $1", [runId, JSON.stringify(out), now()]);
    await setStatus(db, appId, 'calculating', 'pre_review');
    // Belge üretimi hesabı geçersiz kılmaz; ama hata sessiz kalmaz: denetim kaydına yazılır, panelden "yeniden üret" ile tekrarlanır (denetçi T3)
    if (after) {
      await after(appId, runId).catch(async (e: unknown) => {
        const message = String((e as Error)?.message ?? e).slice(0, 500);
        console.error(`[rektifikasyon] teknik belge üretilemedi (başvuru ${appId}): ${message}`);
        await db.query("insert into rectification_audit_logs (application_id, action, result, detail) values ($1, 'teknik_belge_uretimi', 'hata', $2)", [appId, JSON.stringify({ runId, message })]).catch(() => undefined);
      });
    }
    return 'completed';
  } catch (e) {
    await db.query("update rectification_calculation_runs set status = 'failed', error = $2, completed_at = $3 where id = $1", [runId, String((e as Error).message ?? e).slice(0, 500), now()]);
    await setStatus(db, appId, 'calculating', 'calculation_failed');
    return 'failed';
  }
}

/** Sıralı hesap kuyruğu: aynı anda tek hesap (sunucu yükü), başvuru başına tekil; açılışta bekleyenleri toplar. */
export class RectQueue {
  private readonly pending: string[] = [];
  private running = false;
  private readonly db: Db;
  private readonly compute: Compute;
  private readonly now: () => Date;
  private readonly onDone: ((appId: string, r: string) => void) | undefined;
  private readonly after: AfterRun | undefined;
  constructor(db: Db, compute: Compute, now: () => Date, onDone?: (appId: string, r: string) => void, after?: AfterRun) {
    this.db = db; this.compute = compute; this.now = now; this.onDone = onDone; this.after = after;
  }
  enqueue(appId: string): void {
    if (!this.pending.includes(appId)) this.pending.push(appId);
    void this.drain();
  }
  /**
   * Açılışta: gönderilmiş ama hesaplanmamış başvurular ve yarıda kalmış hesaplar (sunucu yeniden başlatıldı, §55.5).
   * Tek API sunucusu varsayılır (F4-01): birden çok sunucu çalıştırılırsa bu toparlama diğerinin süren hesabını kesebilir;
   * o durumda hesap için ayrı bir iş sırası ve kilit gerekir (denetçi K6).
   */
  async recover(): Promise<void> {
    await this.db.query("update rectification_calculation_runs set status = 'failed', error = 'sunucu yeniden başlatıldı', completed_at = now() where status = 'running'");
    await this.db.query("update rectification_applications set status = 'submitted' where status = 'calculating'");
    const { rows } = await this.db.query<{ id: string }>("select id::text from rectification_applications where status = 'submitted' order by submitted_at");
    for (const r of rows) this.enqueue(r.id);
  }
  async idle(): Promise<void> {
    while (this.running || this.pending.length) await new Promise((r) => setTimeout(r, 20));
  }
  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.pending.length) {
        const id = this.pending.shift()!;
        const r = await runCalculation(this.db, id, this.compute, this.now, this.after).catch(() => 'failed');
        this.onDone?.(id, r);
      }
    } finally { this.running = false; }
  }
}
