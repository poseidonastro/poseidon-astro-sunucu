import type { Db } from '../db/types.ts';
import { StoreVerificationError, type StoreClients, type StoreSource } from './store-types.ts';
import { syncStoreSubscription } from './subscriptions.ts';

const DAY_MS = 86_400_000;
/** Son 35 günde etkin olan ya da kapanan abonelikler denetlenir (Google'da askı süresi en fazla 30 gün). */
export const RECONCILE_WINDOW_DAYS = 35;

export type ReconcileSummary = {
  readonly checked: number;
  /** Hak durumu değişen kayıtlar (açıldı ya da kapandı) */
  readonly changed: number;
  /** Google'a onayı (acknowledge) yeniden denenip verilen satın almalar */
  readonly acknowledged: number;
  /** Mağazaya ulaşılamadığı için atlananlar (bir sonraki çalışmada yeniden denenir) */
  readonly unavailable: number;
  /** Mağazada bulunamayan / geçersiz olanlar (kayda dokunulmaz, rapor edilir) */
  readonly failed: number;
  /** Yapılandırılmamış mağazaya ait kayıtlar */
  readonly skipped: number;
};

/**
 * Mağaza ile günlük uzlaştırma (H-15; Codex incelemesi). Bildirim kaçarsa (sunucu kapalıyken gelen, yeniden
 * denemesi biten) hak yanlış kalabilir: etkin ya da yakın zamanda kapanmış her mağaza aboneliği mağazadan
 * yeniden okunur ve doğrulama ile aynı yoldan (aynı kilit ve kurallar) işlenir. Yerini yenisi almış kayıtlar atlanır.
 * Destekçe iade edilmiş kayıtlar denetlenir: iade edilen dönem kapalı kalır, kaçan bir "iade sonrası yeni dönem"
 * yenilemesi ise hakkı açar (denetim #15). Sırayla çalışır (mağaza istek sınırlarına takılmamak için).
 */
export async function reconcileStoreSubscriptions(db: Db, stores: StoreClients, now: Date): Promise<ReconcileSummary> {
  const { rows } = await db.query<{ source: StoreSource; store_ref: string; is_test: boolean; entitled: boolean }>(
    `select source, store_ref, is_test,
            (revoked_at is null and starts_at <= $1 and expires_at > $1) as entitled
       from entitlements
      where source in ('app_store', 'google_play') and store_ref is not null
        and not superseded
        and greatest(expires_at, coalesce(revoked_at, expires_at)) > $2
      order by id`,
    [now, new Date(now.getTime() - RECONCILE_WINDOW_DAYS * DAY_MS)],
  );

  let checked = 0, changed = 0, acknowledged = 0, unavailable = 0, failed = 0, skipped = 0;
  for (const row of rows) {
    const apple = stores.apple;
    const google = stores.google;
    if ((row.source === 'app_store' && !apple) || (row.source === 'google_play' && !google)) {
      skipped += 1;
      continue;
    }
    checked += 1;
    try {
      const current = row.source === 'app_store'
        ? (ref: string) => apple!.current(ref, row.is_test)
        : (ref: string) => google!.current(ref);
      const result = await syncStoreSubscription(db, row.source, row.store_ref, current, now);
      if (!result || !result.ok) {
        failed += 1;
        continue;
      }
      if (result.entitled !== row.entitled) changed += 1;
      if (row.source === 'google_play' && result.entitled && result.sub.needsAck) {
        await google!.acknowledge(result.sub);
        acknowledged += 1;
      }
    } catch (err) {
      if (err instanceof StoreVerificationError && err.kind === 'UNAVAILABLE') unavailable += 1;
      else if (err instanceof StoreVerificationError) failed += 1;
      else throw err;
    }
  }
  return { checked, changed, acknowledged, unavailable, failed, skipped };
}
