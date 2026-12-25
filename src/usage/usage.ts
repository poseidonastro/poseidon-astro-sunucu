import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { Platform } from '../auth/platform.ts';
import type { SessionUser } from '../auth/sessions.ts';
import type { Db } from '../db/types.ts';
import type { FunnelEvent, PremiumSource } from './funnel.ts';

/**
 * Profil kullanım takibi ve olağan dışı kullanım analizi (kullanıcı talimatı 02.12.2026, docs/talimatlar/profil-kullanim-takibi.md).
 * Aşama 1: sunucu tarafında olay kaydı, eşik tablosu ve CLI raporu (usage-cli.ts). Web yönetim paneli yok.
 *
 * Kurallar:
 * - Yalnız ölçüm. Profil sınırları, Premium hakları, PDF hakları değişmez; engelleme, kota, ek ücret, kullanıcıya uyarı YOK.
 * - Kayıt başarılı işlemin AYNI işlem (transaction) içinde yazılır: başarısız istek, bağlantı hatası, yeniden deneme sayılmaz.
 * - Veri minimizasyonu (§9): ad, doğum bilgisi, yer, IP, cihaz, yorum içeriği yazılmaz. Yalnız hesap kimliği, olay türü,
 *   yakınlık türü (self/other), değişen alan bayrakları, modül anahtarı ve zaman.
 * - USAGE_TRACKING kapalıyken (varsayılan) hiçbir şey yazılmaz. Kullanıcı kararı (02.12.2026): avukat aşaması yok; takip,
 *   Gizlilik Politikası'na eklenen kullanım kayıtları satırıyla (KVKK m.10 aydınlatma) aynı dağıtımda açılır.
 */

export type UsageEvent = 'profil_olustur' | 'profil_sil' | 'profil_guncelle' | 'pdf_olustur' | 'pdf_indir' | 'modul_kullanimi' | FunnelEvent;
type Q = Pick<Db, 'query'>;

export type UsageRecorder = {
  readonly enabled: boolean;
  record(q: Q, userId: string, event: Exclude<UsageEvent, 'modul_kullanimi' | FunnelEvent>, opts?: { subject?: 'self' | 'other' | null; dateChanged?: boolean; timeChanged?: boolean; placeChanged?: boolean }): Promise<void>;
  module(q: Q, userId: string, module: string): Promise<void>;
  /** Satın alma hunisi olayı (funnel.ts, migration 0051): kaynak module sütununa, istemci platformu platform sütununa yazılır. */
  funnel(q: Q, userId: string, event: FunnelEvent, source: PremiumSource | null, platform: Platform | null): Promise<void>;
};

/** İstanbul takvim günü (modül kullanımı günde bir sayılır). */
const istanbulDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** now: uygulama saati (testlerde sabit saat; üretimde gerçek saat). */
export function usageRecorder(enabled: boolean, now: () => Date = () => new Date()): UsageRecorder {
  return {
    enabled,
    async record(q, userId, event, opts = {}) {
      if (!enabled) return;
      const at = now();
      await q.query(
        `insert into usage_events (user_id, event, subject, date_changed, time_changed, place_changed, created_at, day) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [userId, event, opts.subject ?? null, !!opts.dateChanged, !!opts.timeChanged, !!opts.placeChanged, at, istanbulDay(at)],
      );
    },
    async module(q, userId, module) {
      if (!enabled) return;
      const at = now();
      // Aynı modül aynı gün bir kez sayılır (benzersiz dizin): yenileme ve yeniden deneme sayacı şişirmez.
      await q.query(
        `insert into usage_events (user_id, event, module, created_at, day) values ($1, 'modul_kullanimi', $2, $3, $4) on conflict do nothing`,
        [userId, module, at, istanbulDay(at)],
      );
    },
    async funnel(q, userId, event, source, platform) {
      if (!enabled) return;
      const at = now();
      await q.query(
        `insert into usage_events (user_id, event, module, platform, created_at, day) values ($1, $2, $3, $4, $5, $6)`,
        [userId, event, source, platform, at, istanbulDay(at)],
      );
    },
  };
}

/** Kapsamlı doğum bilgisi değişikliği: tarih değişti ya da saat ve yer birlikte değişti. Tek saat ya da tek yer düzeltmesi değildir (§3). */
export const isComprehensive = (e: { date_changed: boolean; time_changed: boolean; place_changed: boolean }) => e.date_changed || (e.time_changed && e.place_changed);

/**
 * Analiz modülleri (rota → modül anahtarı). Yalnız başarılı (200) yanıt ve oturumlu kullanıcı sayılır. Doğum haritası çemberi
 * (/chart) birçok ekranda ortak kullanıldığı için sayılmaz. Tarot/rune soruları kaydedilmez; yalnız modül anahtarı.
 */
const MODULES: ReadonlyArray<readonly [string, string, ((r: FastifyRequest) => boolean)?]> = [
  ['/v1/profiles/:profileId/chart/ayrintilar', 'harita-merkezi'],
  ['/v1/profiles/:profileId/chart/yorum', 'harita-yorumu-ayrintili', (r) => (r.query as { derinlik?: string } | undefined)?.derinlik === 'ayrintili'],
  ['/v1/profiles/:profileId/transits/analiz', 'transit'],
  ['/v1/profiles/:profileId/transits/timeline', 'transit'],
  ['/v1/synastry', 'sinastri'],
  ['/v1/composite', 'kompozit'],
  ['/v1/davison', 'davison'],
  ['/v1/profiles/:profileId/ay-donusu', 'ay-donusu'],
  ['/v1/profiles/:profileId/sehir-haritasi', 'sehir-haritasi'],
  ['/v1/profiles/:profileId/astrokartografi', 'sehir-haritasi'],
  ['/v1/profiles/:profileId/relokasyon', 'sehir-haritasi'],
  ['/v1/profiles/:profileId/solar-return', 'solar-return'],
  ['/v1/profiles/:profileId/solar-return/karsilastirma', 'solar-return'],
  ['/v1/profiles/:profileId/progressions', 'progresyon'],
  ['/v1/profiles/:profileId/progressions/ay', 'progresyon'],
  ['/v1/profiles/:profileId/gunluk', 'gunluk-astroloji'],
  ['/v1/profiles/:profileId/donem', 'gunluk-astroloji'],
  ['/v1/tarot/yorumla', 'tarot'],
  ['/v1/rune/yorumla', 'rune'],
];
const NUMEROLOGY_PREFIX = '/v1/profiles/:profileId/numerology/';

/** requireUser tarafından doldurulur; yanıt kancası ikinci kez oturum sorgusu yapmaz. */
export const requestUsers = new WeakMap<FastifyRequest, SessionUser>();

export function moduleOf(request: FastifyRequest): string | null {
  const url = request.routeOptions?.url ?? '';
  if (url.startsWith(NUMEROLOGY_PREFIX)) return 'numeroloji';
  for (const [route, key, when] of MODULES) if (route === url) return !when || when(request) ? key : null;
  return null;
}

/** Başarılı analiz yanıtlarında modül kullanımını kaydeder (yanıt gönderildikten sonra; hata yanıtı etkilemez). */
export function registerUsageHook(app: FastifyInstance, db: Db, rec: UsageRecorder): void {
  if (!rec.enabled) return;
  app.addHook('onResponse', async (request, reply) => {
    if (reply.statusCode !== 200) return;
    const user = requestUsers.get(request);
    if (!user) return;
    const module = moduleOf(request);
    if (!module) return;
    try {
      await rec.module(db, user.userId, module);
    } catch (err) {
      request.log.warn({ err }, 'kullanım kaydı yazılamadı');
    }
  });
}

// ---------- Sınıflandırma (§5, §8) ----------

export type Level = 'yesil' | 'sari' | 'turuncu' | 'kirmizi';
export type Threshold = { readonly key: string; readonly metric: 'profil_olustur' | 'profil_sil' | 'pdf_olustur' | 'kapsamli_degisiklik' | 'dongu'; readonly window_hours: number; readonly threshold: number; readonly level: 'sari' | 'turuncu'; readonly description: string };
/** Bir hesabın pencere sayımları: metrik → (pencere saat → sayı). */
export type Counts = Readonly<Record<Threshold['metric'], Readonly<Record<number, number>>>>;
export type ClassifyContext = {
  /** Hesabın açılışından bu yana geçen gün. */
  readonly accountAgeDays: number;
  /** Plan sınırı (ücretsiz 5, Premium 20). */
  readonly capacity: number;
  /** Son 7 gündeki profil silme sayısı. */
  readonly deleted7d: number;
  /** Son 7 gündeki oluşturma sayısı. */
  readonly created7d: number;
  /** Kendi profilindeki ("Kendim") kapsamlı doğum bilgisi değişikliği (30 gün): yakın profilinden farklı olarak profil sahibinin onayı gerekmez. */
  readonly selfComprehensive30d: number;
};

const RANK: Record<Level, number> = { yesil: 0, sari: 1, turuncu: 2, kirmizi: 3 };

/**
 * Seviye kuralı:
 * - Her metrik bir "gösterge ailesi"dir; ailenin seviyesi tetiklenen eşiklerin en yükseğidir (aynı metriğin 24s ve 7g eşiği
 *   birlikte tetiklense de tek gösterge sayılır).
 * - Kırmızı: en az iki farklı ailede gösterge ve en az biri turuncu (§8 "birden fazla olağan dışı kullanım göstergesi").
 * - Aksi hâlde en yüksek aile seviyesi; hiç yoksa yeşil.
 * - İlk hafta kurulumu (§5): hesabın ilk 7 gününde, hiç silme yokken ve oluşturma plan kapasitesini aşmıyorsa oluşturma ailesi
 *   gösterge sayılmaz (aileye 20 profil eklemek tek başına bildirim üretmez).
 * - Bildirim bir ihlal tespiti değildir; gerekçeler insan değerlendirmesi içindir.
 */
export function classify(counts: Counts, thresholds: readonly Threshold[], ctx: ClassifyContext): { level: Level; reasons: string[]; families: string[] } {
  const reasons: string[] = [];
  const family = new Map<string, Level>();
  const onboarding = ctx.accountAgeDays <= 7 && ctx.deleted7d === 0 && ctx.created7d <= ctx.capacity;
  for (const t of thresholds) {
    const n = counts[t.metric]?.[t.window_hours] ?? 0;
    if (n < t.threshold) continue;
    if (t.metric === 'profil_olustur' && onboarding) {
      reasons.push(`${t.description}: ${n} (ilk hafta profil kurulumu; gösterge sayılmadı)`);
      continue;
    }
    reasons.push(`${t.description}: ${n}`);
    const cur = family.get(t.metric) ?? 'yesil';
    if (RANK[t.level] > RANK[cur]) family.set(t.metric, t.level);
  }
  if (ctx.selfComprehensive30d > 0) reasons.push(`"Kendim" profilinde 30 günde ${ctx.selfComprehensive30d} kapsamlı doğum bilgisi değişikliği (profil sahibi onayı gerekmeyen tek değişiklik türü)`);
  const levels = [...family.values()];
  let level: Level = levels.reduce<Level>((a, b) => (RANK[b] > RANK[a] ? b : a), 'yesil');
  if (family.size >= 2 && levels.includes('turuncu')) level = 'kirmizi';
  return { level, reasons, families: [...family.keys()] };
}

/** Oluşturma–silme döngüsü: pencere içinde min(oluşturma, silme) ÷ kapasite (tam sayı). Aktif profil sayısı sınırı aşmasa da görünür (§6). */
export const cycles = (created: number, deleted: number, capacity: number) => (capacity > 0 ? Math.floor(Math.min(created, deleted) / capacity) : 0);
