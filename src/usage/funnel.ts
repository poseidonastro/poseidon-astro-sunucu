import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { clientPlatform } from '../auth/platform.ts';
import { requireUser, type AuthDeps } from '../auth/routes.ts';
import type { Db } from '../db/types.ts';

/**
 * Satın alma hunisi ölçümü (gelir planı adım 1, 24.12.2026; migration 0051). Uygulama yalnız olay adını ve kaynağı gönderir;
 * kayıt usage_events'e, profil kullanım takibiyle aynı yoldan ve aynı bayrakla (USAGE_TRACKING) yazılır.
 *
 * Kurallar:
 * - Yalnız ölçüm: satın alma, Premium hakkı ve doğrulama bu kayda bağlı değildir. Uygulama isteği yanıtı beklemeden gönderir;
 *   sunucu yazamazsa da 204 döner (hata yalnız günlüğe).
 * - Veri minimizasyonu: hesap kimliği, olay türü, kaynak (sabit izin listesi), platform ve zaman. E-posta, doğum bilgisi,
 *   fiyat, mağaza işlem numarası yazılmaz. Kaynak serbest metin değildir: listede olmayan değer 400 alır.
 * - Kaynak "module" sütununda tutulur (yeni sütun yok; ayrıntı 0051). Platform sunucuda istekten çıkarılır (istemci beyanı değil).
 */
export const FUNNEL_EVENTS = ['premium_goruntulendi', 'satin_alma_basladi', 'satin_alma_tamam', 'deneme_basladi', 'satin_alma_iptal'] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

/** Premium ekranını açan yer. Uygulamadaki karşılığı: mobile/src/billing/funnel.ts PREMIUM_KAYNAKLARI (aynı liste). */
export const PREMIUM_SOURCES = [
  'numeroloji', 'harita_menu', 'ev_sistemi', 'harita_panel', 'gunluk', 'astrokartografi',
  'profil_diyalog', 'profil_kart', 'kilit_karti', 'web_ust', 'web_ana', 'otomatik', 'diger',
] as const;
export type PremiumSource = (typeof PREMIUM_SOURCES)[number];

export const FunnelBody = z
  .object({ olay: z.enum(FUNNEL_EVENTS), kaynak: z.enum(PREMIUM_SOURCES).optional() })
  .strict()
  .refine((b) => b.olay !== 'premium_goruntulendi' || b.kaynak !== undefined, { message: 'premium_goruntulendi için kaynak zorunlu', path: ['kaynak'] });

/** Gövdeyi doğrular; geçersizse null. */
export function parseFunnelBody(body: unknown): { readonly olay: FunnelEvent; readonly kaynak: PremiumSource | null } | null {
  const r = FunnelBody.safeParse(body);
  return r.success ? { olay: r.data.olay, kaynak: r.data.kaynak ?? null } : null;
}

/** POST /v1/me/olay: oturumlu kullanıcının huni olayı. Oturumsuz istek 401 (kayıt yok); takip kapalıyken 204 ve kayıt yok. */
export function registerFunnelRoutes(app: FastifyInstance, deps: AuthDeps): void {
  app.post('/v1/me/olay', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = parseFunnelBody(request.body);
    if (!body) return reply.status(400).send({ error: 'VALIDATION', message: 'Olay geçersiz.' });
    if (deps.usage?.enabled) {
      try {
        await deps.usage.funnel(deps.db, user.userId, body.olay, body.kaynak, clientPlatform(request, deps.webOrigins ?? []));
      } catch (err) {
        request.log.warn({ err }, 'huni olayı yazılamadı');
      }
    }
    return reply.status(204).send();
  });
}

// ---------- Yönetim paneli raporu (yalnız toplu sayılar) ----------

export type FunnelWindow = {
  readonly gun: 7 | 30;
  /** Bu pencerede açılan (silinmemiş) hesap. */
  readonly kayit: number;
  /** Premium ekranını en az bir kez açan kişi ve toplam açılış. */
  readonly premiumGoruntuleyen: number;
  readonly premiumGoruntulenme: number;
  readonly satinAlmaBaslatan: number;
  readonly satinAlmaIptal: number;
  readonly denemeBaslatan: number;
  readonly satinAlmaTamamlayan: number;
  /** Karşılaştırma: aynı pencerede mağazadan deneme hakkı açılan kişi (entitlements.is_trial; test satın almaları hariç). */
  readonly denemeMagazaKaydi: number;
};
export type FunnelSource = {
  readonly kaynak: string;
  readonly son7Gun: { readonly kisi: number; readonly gosterim: number };
  readonly son30Gun: { readonly kisi: number; readonly gosterim: number };
};
export type FunnelReport = {
  readonly olusturma: string;
  readonly pencereler: readonly FunnelWindow[];
  readonly kaynaklar: readonly FunnelSource[];
};

/**
 * Son 7 ve 30 günün huni sayıları. Basit sayaçtır (kohort değil): her adım pencere içindeki farklı kişi sayısıdır; örneğin
 * 30 gün önce kayıt olup bugün Premium'u açan kişi "kayıt" adımında değil, "görüntüleyen" adımında sayılır.
 */
export async function funnelReport(db: Pick<Db, 'query'>, now: Date): Promise<FunnelReport> {
  const n = (v: unknown) => Number(v ?? 0);
  const windows: FunnelWindow[] = [];
  for (const gun of [7, 30] as const) {
    const since = new Date(now.getTime() - gun * 86_400_000);
    const [k] = (await db.query<{ c: unknown }>('select count(*) as c from users where deleted_at is null and created_at > $1 and created_at <= $2', [since, now])).rows;
    const [e] = (await db.query<Record<string, unknown>>(
      `select count(distinct user_id) filter (where event = 'premium_goruntulendi') as gor_kisi,
              count(*) filter (where event = 'premium_goruntulendi') as gor,
              count(distinct user_id) filter (where event = 'satin_alma_basladi') as basladi,
              count(distinct user_id) filter (where event = 'satin_alma_iptal') as iptal,
              count(distinct user_id) filter (where event = 'deneme_basladi') as deneme,
              count(distinct user_id) filter (where event = 'satin_alma_tamam') as tamam
         from usage_events
        where event in ('premium_goruntulendi', 'satin_alma_basladi', 'satin_alma_iptal', 'deneme_basladi', 'satin_alma_tamam')
          and created_at > $1 and created_at <= $2`,
      [since, now],
    )).rows;
    const [t] = (await db.query<{ c: unknown }>(
      `select count(distinct e.user_id) as c from entitlements e join users u on u.id = e.user_id
        where e.source in ('app_store', 'google_play') and not e.is_test and e.is_trial and u.deleted_at is null
          and e.created_at > $1 and e.created_at <= $2`,
      [since, now],
    )).rows;
    windows.push({
      gun, kayit: n(k?.c), premiumGoruntuleyen: n(e?.gor_kisi), premiumGoruntulenme: n(e?.gor), satinAlmaBaslatan: n(e?.basladi),
      satinAlmaIptal: n(e?.iptal), denemeBaslatan: n(e?.deneme), satinAlmaTamamlayan: n(e?.tamam), denemeMagazaKaydi: n(t?.c),
    });
  }
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const since7 = new Date(now.getTime() - 7 * 86_400_000);
  const rows = (await db.query<{ kaynak: string; k7: unknown; g7: unknown; k30: unknown; g30: unknown }>(
    `select module as kaynak,
            count(distinct user_id) filter (where created_at > $2) as k7, count(*) filter (where created_at > $2) as g7,
            count(distinct user_id) as k30, count(*) as g30
       from usage_events
      where event = 'premium_goruntulendi' and created_at > $1 and created_at <= $3
      group by module order by g30 desc, module`,
    [since30, since7, now],
  )).rows;
  return {
    olusturma: now.toISOString(),
    pencereler: windows,
    kaynaklar: rows.map((r) => ({ kaynak: r.kaynak, son7Gun: { kisi: n(r.k7), gosterim: n(r.g7) }, son30Gun: { kisi: n(r.k30), gosterim: n(r.g30) } })),
  };
}
