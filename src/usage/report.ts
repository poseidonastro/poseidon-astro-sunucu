import type { Db } from '../db/types.ts';
import { classify, cycles, type Counts, type Level, type Threshold } from './usage.ts';

/**
 * Profil kullanım raporu (talimat 02.12.2026 §4, §7, §8). Yalnız sunucuda komut satırından (usage-cli.ts) çalışır; uygulamada ya da
 * web'de hiçbir uç noktası yoktur (kullanıcı kararı: "Admin olarak sadece ben görmek istiyorum"). Sonuçlar insan değerlendirmesi
 * içindir: seviye bir ihlal ya da kötü niyet tespiti değildir; kullanıcıya bildirim gönderilmez, hesap kısıtlanmaz.
 */

const HOUR_MS = 3_600_000;
export const WINDOWS = { '24s': 24, '7g': 168, '30g': 720, '90g': 2160 } as const;
export type Range = { readonly from: Date; readonly to: Date; readonly label: string };

export function parseRange(arg: string | undefined, now: Date): Range {
  const a = arg ?? '30g';
  if (a in WINDOWS) return { from: new Date(now.getTime() - WINDOWS[a as keyof typeof WINDOWS] * HOUR_MS), to: now, label: `son ${a}` };
  const m = /^(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(a);
  if (!m) throw new Error('Aralık: 24s | 7g | 30g | 90g | YYYY-AA-GG:YYYY-AA-GG');
  const from = new Date(`${m[1]}T00:00:00+03:00`);
  const to = new Date(`${m[2]}T23:59:59.999+03:00`);
  if (!(from < to)) throw new Error('Başlangıç tarihi bitişten önce olmalı.');
  return { from, to, label: `${m[1]} – ${m[2]}` };
}

export type UserUsage = {
  readonly hesapId: string;
  readonly uyelik: string;
  readonly aktifProfil: number;
  readonly olusturulan: Readonly<Record<keyof typeof WINDOWS | 'aralik', number>>;
  readonly silinen: Readonly<Record<keyof typeof WINDOWS | 'aralik', number>>;
  readonly kapsamliDegisiklik: { readonly aralik: number; readonly kendim: number; readonly yakin: number };
  readonly pdfOlusturulan: number;
  /** PDF indirme sunucuda görünmez (PDF telefonda üretilir ve paylaşım menüsüyle kaydedilir); bu yüzden null. */
  readonly pdfIndirilen: null;
  readonly moduller: ReadonlyArray<{ readonly modul: string; readonly gun: number }>;
  readonly donguler30g: number;
  readonly sonIslem: string | null;
  readonly seviye: Level;
  readonly gerekce: readonly string[];
};

export async function loadThresholds(db: Pick<Db, 'query'>): Promise<Threshold[]> {
  return (await db.query<Threshold>('select key, metric, window_hours, threshold, level, description from usage_thresholds order by metric, window_hours')).rows;
}

const n = (x: unknown) => Number(x ?? 0);

/** Aralıkta ya da son 90 günde olayı olan bütün hesaplar için istatistik ve seviye. */
export async function usageReport(db: Pick<Db, 'query'>, now: Date, range: Range, limits: { free: number; premium: number }): Promise<UserUsage[]> {
  const thresholds = await loadThresholds(db);
  const extraWindows = [...new Set(thresholds.map((t) => t.window_hours))];
  const since90 = new Date(now.getTime() - WINDOWS['90g'] * HOUR_MS);
  const { rows } = await db.query<Record<string, unknown>>(
    `with hesaplar as (
       select distinct user_id from usage_events where created_at >= least($1::timestamptz, $2::timestamptz)
     )
     select u.id::text as uid, u.public_id::text as hesap_id, u.created_at as acilis,
            (select count(*) from birth_profiles b where b.user_id = u.id) as aktif,
            (select e.product from entitlements e where e.user_id = u.id and e.revoked_at is null and e.starts_at <= $3 and e.expires_at > $3
              order by e.expires_at desc limit 1) as urun,
            (select max(created_at) from usage_events x where x.user_id = u.id) as son
       from users u join hesaplar h on h.user_id = u.id`,
    [range.from, since90, now],
  );
  const out: UserUsage[] = [];
  for (const r of rows) {
    const uid = String(r.uid);
    const ev = (await db.query<{ event: string; subject: string | null; date_changed: boolean; time_changed: boolean; place_changed: boolean; module: string | null; created_at: Date }>(
      `select event, subject, date_changed, time_changed, place_changed, module, created_at from usage_events where user_id = $1 and created_at >= least($2::timestamptz, $3::timestamptz)`,
      [uid, range.from, since90],
    )).rows;
    const within = (e: { created_at: Date }, hours: number) => new Date(e.created_at).getTime() >= now.getTime() - hours * HOUR_MS;
    const inRange = (e: { created_at: Date }) => new Date(e.created_at) >= range.from && new Date(e.created_at) <= range.to;
    const comp = (e: (typeof ev)[number]) => e.event === 'profil_guncelle' && (e.date_changed || (e.time_changed && e.place_changed));
    const count = (pred: (e: (typeof ev)[number]) => boolean, hours?: number) => ev.filter((e) => pred(e) && (hours === undefined ? inRange(e) : within(e, hours))).length;
    const isCreate = (e: (typeof ev)[number]) => e.event === 'profil_olustur';
    const isDelete = (e: (typeof ev)[number]) => e.event === 'profil_sil';
    const isPdf = (e: (typeof ev)[number]) => e.event === 'pdf_olustur';
    const premium = r.urun !== null && r.urun !== undefined;
    const capacity = premium ? limits.premium : limits.free;
    const metricCounts = (pred: (e: (typeof ev)[number]) => boolean) => Object.fromEntries(extraWindows.map((h) => [h, count(pred, h)]));
    const counts: Counts = {
      profil_olustur: metricCounts(isCreate),
      profil_sil: metricCounts(isDelete),
      pdf_olustur: metricCounts(isPdf),
      kapsamli_degisiklik: metricCounts(comp),
      dongu: Object.fromEntries(extraWindows.map((h) => [h, cycles(count(isCreate, h), count(isDelete, h), capacity)])),
    };
    const cls = classify(counts, thresholds, {
      accountAgeDays: (now.getTime() - new Date(r.acilis as Date).getTime()) / (24 * HOUR_MS),
      capacity,
      deleted7d: count(isDelete, 168),
      created7d: count(isCreate, 168),
      selfComprehensive30d: count((e) => comp(e) && e.subject === 'self', 720),
    });
    const modules = new Map<string, number>();
    for (const e of ev) if (e.event === 'modul_kullanimi' && inRange(e)) modules.set(e.module!, (modules.get(e.module!) ?? 0) + 1);
    const win = (pred: (e: (typeof ev)[number]) => boolean) => ({ '24s': count(pred, 24), '7g': count(pred, 168), '30g': count(pred, 720), '90g': count(pred, 2160), aralik: count(pred) });
    out.push({
      hesapId: String(r.hesap_id),
      uyelik: premium ? String(r.urun) : 'ucretsiz',
      aktifProfil: n(r.aktif),
      olusturulan: win(isCreate),
      silinen: win(isDelete),
      kapsamliDegisiklik: { aralik: count(comp), kendim: count((e) => comp(e) && e.subject === 'self'), yakin: count((e) => comp(e) && e.subject === 'other') },
      pdfOlusturulan: count(isPdf),
      pdfIndirilen: null,
      moduller: [...modules.entries()].sort((a, b) => b[1] - a[1]).map(([modul, gun]) => ({ modul, gun })),
      donguler30g: cycles(count(isCreate, 720), count(isDelete, 720), capacity),
      sonIslem: r.son ? new Date(r.son as Date).toISOString() : null,
      seviye: cls.level,
      gerekce: cls.reasons,
    });
  }
  return out;
}

/** Genel istatistik (§7 "Genel Kullanım İstatistikleri", "PDF Kullanım İstatistikleri", "En Çok Kullanılan Premium Modüller"). */
export async function overview(db: Pick<Db, 'query'>, range: Range) {
  const { rows } = await db.query<{ event: string; module: string | null; n: number; hesap: number }>(
    `select event, module, count(*)::int as n, count(distinct user_id)::int as hesap
       from usage_events where created_at between $1 and $2 group by event, module order by event, n desc`,
    [range.from, range.to],
  );
  return {
    olaylar: rows.filter((r) => r.event !== 'modul_kullanimi').map((r) => ({ olay: r.event, sayi: r.n, hesap: r.hesap })),
    moduller: rows.filter((r) => r.event === 'modul_kullanimi').map((r) => ({ modul: r.module, kullanimGunu: r.n, hesap: r.hesap })),
  };
}
