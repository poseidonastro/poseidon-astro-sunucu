import type { Platform } from '../auth/platform.ts';

/**
 * "Şu an aktif" kullanıcılar (kullanıcı isteği 18.12.2026). Oturumla yapılan her istekte kullanıcının son istek anı yalnız
 * bellekte tutulur; veritabanına yazılmaz, geçmişi saklanmaz ve sunucu yeniden başlayınca sıfırlanır (KVKK: veri en aza indirme).
 * Son LIVE_WINDOW_MS içinde istek yapan kişi "şu an aktif" sayılır.
 */
export const LIVE_WINDOW_MS = 5 * 60_000;

type Seen = { readonly at: number; readonly platform: Platform | null };
const seen = new Map<string, Seen>();
let lastSweep = 0;

export function touchLive(userId: string, platform: Platform | null, now: Date): void {
  const at = now.getTime();
  seen.set(userId, { at, platform: platform ?? seen.get(userId)?.platform ?? null });
  if (at - lastSweep > LIVE_WINDOW_MS) {
    lastSweep = at;
    for (const [id, s] of seen) if (at - s.at > LIVE_WINDOW_MS) seen.delete(id);
  }
}

/** Şu an aktif olanlar, en son istek yapan önce. */
export function liveUsers(now: Date): Array<{ readonly userId: string } & Seen> {
  const t = now.getTime();
  return [...seen].filter(([, s]) => t - s.at <= LIVE_WINDOW_MS).map(([userId, s]) => ({ userId, ...s })).sort((a, b) => b.at - a.at);
}

/** Yalnız testler için. */
export function _resetLive(): void {
  seen.clear();
  lastSweep = 0;
}
