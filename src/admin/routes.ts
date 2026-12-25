import type { FastifyInstance } from 'fastify';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { premiumPromoUntil } from '../billing/entitlements.ts';
import { liveUsers } from './live.ts';

/**
 * Yönetim paneli özeti (kullanıcı talebi 04.12.2026): iOS / Google Play kullanıcı sayıları, Premium satın alan ve almayan sayısı.
 * Yalnız toplu sayılar döner; ad, e-posta ya da kişi listesi döndürmez (KVKK: amaçla sınırlılık, veri en aza indirme).
 * Erişim: oturum + hesabın e-postası ADMIN_EMAILS listesinde. Diğer herkese 404 (uç noktanın varlığı belli edilmez).
 */
export type AdminSummary = {
  readonly olusturma: string;
  readonly kullanicilar: {
    readonly toplam: number;
    /** Hesabın açıldığı platform (0.1.3 öncesi e-posta hesaplarında bilinmiyor). */
    readonly kayitPlatformu: Record<'ios' | 'android' | 'web' | 'bilinmiyor', number>;
    /** En son kullanılan platform (uygulama 0.1.3 ile bildirmeye başlar). */
    readonly sonPlatform: Record<'ios' | 'android' | 'web' | 'bilinmiyor', number>;
    readonly bugunYeni: number;
    readonly son7GunYeni: number;
    /** Bugün (İstanbul saatiyle) uygulamayı ya da siteyi kullanan kişi. */
    readonly bugunAktif: number;
    /** Son 5 dakikada uygulamayı ya da siteyi kullanan kişi (bellekten; yalnız sayı). */
    readonly suAnAktif: number;
    readonly son7GunAktif: number;
    readonly son30GunAktif: number;
    readonly silinen: number;
    /** Son 30 günün günlük yeni kayıtları (İstanbul saatiyle). */
    readonly gunluk: ReadonlyArray<{ readonly gun: string; readonly ios: number; readonly android: number; readonly web: number; readonly bilinmiyor: number }>;
  };
  readonly premium: {
    /** Mağazadan abonelik başlatmış kişi (deneme dahil; test satın almaları hariç). */
    readonly satinAlan: { readonly toplam: number; readonly appStore: number; readonly googlePlay: number };
    /** Denemeden sonra en az bir ücretli dönemi olan kişi. */
    readonly odemeYapan: { readonly toplam: number; readonly appStore: number; readonly googlePlay: number };
    /** Şu an etkin mağaza aboneliği olan kişi. */
    readonly aktifAbone: {
      readonly toplam: number; readonly appStore: number; readonly googlePlay: number; readonly denemede: number;
      readonly urun: Record<string, number>;
      /** Etkin abonelikler plan ve mağazaya göre (aylık / 6 aylık / yıllık × App Store / Google Play). */
      readonly plan: ReadonlyArray<{ readonly urun: string; readonly fiyat: string | null; readonly appStore: number; readonly googlePlay: number; readonly denemede: number }>;
    };
    /**
     * Yurt dışı satın almalar (25.12.2026): mağaza ülkesi × para birimi × mağaza başına kişi sayısı (test satın almaları hariç).
     * ulke ISO 3166-1 alpha-2 (Apple'da tabloda olmayan kod alpha-3 kalabilir), paraBirimi ISO 4217; null = bilinmiyor
     * (0052 öncesi kayıt, henüz mağazadan yeniden okunmadı). Yalnız toplu sayı; kişi bilgisi yok.
     */
    readonly ulkeParaBirimi: ReadonlyArray<{
      readonly ulke: string | null; readonly paraBirimi: string | null; readonly magaza: 'app_store' | 'google_play';
      /** Şu an etkin aboneliği bu gruptaki kişi. */
      readonly aktifAbone: number;
      /** Bu grupta mağazadan abonelik başlatmış kişi (deneme dahil). */
      readonly satinAlan: number;
    }>;
    readonly hicSatinAlmayan: number;
    readonly manuelAktif: number;
    readonly iadeTalebi: number;
    readonly promosyonBitis: string | null;
  };
};

const PLATFORMS = ['ios', 'android', 'web'] as const;

/**
 * Mağaza fiyatları (Türkiye, vergiler dahil; iki mağazada aynı). Kaynak: App Store Connect API abonelik fiyatları (04.12.2026)
 * ve Play Console temel plan fiyatları (01.12.2026). Mağazada fiyat değişirse burası da güncellenir.
 */
export const PLAN_FIYATLARI: Readonly<Record<string, string>> = {
  'premium-aylik': '169,99 TL / ay',
  'premium-6aylik': '799,99 TL / 6 ay',
  'premium-yillik': '1.199,99 TL / yıl',
};

export function registerAdminRoutes(app: FastifyInstance, deps: AuthDeps): void {
  app.get('/v1/yonetim/ozet', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const admins = deps.adminEmails ?? [];
    if (!user.email || !admins.includes(user.email.toLowerCase())) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Bulunamadı.' });
    }
    reply.header('cache-control', 'no-store');
    return buildSummary(deps, deps.now());
  });
}

export async function buildSummary(deps: Pick<AuthDeps, 'db'>, now: Date): Promise<AdminSummary> {
  const q = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => (await deps.db.query<T>(sql, params)).rows;
  const n = (v: unknown) => Number(v ?? 0);
  const byPlatform = (rows: Array<{ p: string | null; c: unknown }>) => {
    const out = { ios: 0, android: 0, web: 0, bilinmiyor: 0 };
    for (const r of rows) out[(PLATFORMS as readonly string[]).includes(r.p ?? '') ? (r.p as 'ios') : 'bilinmiyor'] += n(r.c);
    return out;
  };

  const [u] = await q<{ toplam: unknown; silinen: unknown; bugun: unknown; yeni7: unknown; aktifBugun: unknown; aktif7: unknown; aktif30: unknown }>(
    `select count(*) filter (where deleted_at is null) as toplam,
            (select count(*) from deletion_log where scope = 'account') as silinen, -- hesaplar kalıcı silinir; sayı silme kaydından
            count(*) filter (where deleted_at is null and (created_at at time zone 'Europe/Istanbul')::date = ($1::timestamptz at time zone 'Europe/Istanbul')::date) as bugun,
            count(*) filter (where deleted_at is null and created_at > $1::timestamptz - interval '7 days') as yeni7,
            count(*) filter (where deleted_at is null and (last_activity_at at time zone 'Europe/Istanbul')::date = ($1::timestamptz at time zone 'Europe/Istanbul')::date) as "aktifBugun",
            count(*) filter (where deleted_at is null and last_activity_at > $1::timestamptz - interval '7 days') as aktif7,
            count(*) filter (where deleted_at is null and last_activity_at > $1::timestamptz - interval '30 days') as aktif30
       from users`,
    [now],
  );
  const kayit = await q<{ p: string | null; c: unknown }>('select signup_platform as p, count(*) as c from users where deleted_at is null group by 1');
  const son = await q<{ p: string | null; c: unknown }>('select last_platform as p, count(*) as c from users where deleted_at is null group by 1');
  const gunlukRows = await q<{ gun: string; p: string | null; c: unknown }>(
    `select to_char(created_at at time zone 'Europe/Istanbul', 'YYYY-MM-DD') as gun, signup_platform as p, count(*) as c
       from users where deleted_at is null and created_at > $1::timestamptz - interval '30 days'
      group by 1, 2 order by 1`,
    [now],
  );
  const gunMap = new Map<string, { gun: string; ios: number; android: number; web: number; bilinmiyor: number }>();
  for (const r of gunlukRows) {
    const g = gunMap.get(r.gun) ?? { gun: r.gun, ios: 0, android: 0, web: 0, bilinmiyor: 0 };
    g[(PLATFORMS as readonly string[]).includes(r.p ?? '') ? (r.p as 'ios') : 'bilinmiyor'] += n(r.c);
    gunMap.set(r.gun, g);
  }

  // Mağaza yetkileri: test satın almaları ve yerine yenisi gelmiş kayıtlar hariç; silinmiş hesaplar hariç.
  const STORE = `e.source in ('app_store', 'google_play') and not e.is_test`;
  const [s] = await q<Record<string, unknown>>(
    `select count(distinct e.user_id) as satin_alan,
            count(distinct e.user_id) filter (where e.source = 'app_store') as satin_alan_apple,
            count(distinct e.user_id) filter (where e.source = 'google_play') as satin_alan_google,
            count(distinct e.user_id) filter (where not e.is_trial) as odeyen,
            count(distinct e.user_id) filter (where not e.is_trial and e.source = 'app_store') as odeyen_apple,
            count(distinct e.user_id) filter (where not e.is_trial and e.source = 'google_play') as odeyen_google
       from entitlements e join users u on u.id = e.user_id
      where ${STORE} and u.deleted_at is null`,
  );
  const ACTIVE = `e.revoked_at is null and e.starts_at <= $1 and (e.expires_at is null or e.expires_at > $1) and not e.superseded`;
  const [a] = await q<Record<string, unknown>>(
    `select count(distinct e.user_id) as toplam,
            count(distinct e.user_id) filter (where e.source = 'app_store') as apple,
            count(distinct e.user_id) filter (where e.source = 'google_play') as google,
            count(distinct e.user_id) filter (where e.is_trial) as deneme
       from entitlements e join users u on u.id = e.user_id
      where ${STORE} and ${ACTIVE} and u.deleted_at is null`,
    [now],
  );
  const urunRows = await q<{ product: string; c: unknown }>(
    `select e.product, count(distinct e.user_id) as c
       from entitlements e join users u on u.id = e.user_id
      where ${STORE} and ${ACTIVE} and u.deleted_at is null group by 1 order by 1`,
    [now],
  );
  const planRows = await q<{ product: string; apple: unknown; google: unknown; deneme: unknown }>(
    `select e.product,
            count(distinct e.user_id) filter (where e.source = 'app_store') as apple,
            count(distinct e.user_id) filter (where e.source = 'google_play') as google,
            count(distinct e.user_id) filter (where e.is_trial) as deneme
       from entitlements e join users u on u.id = e.user_id
      where ${STORE} and ${ACTIVE} and u.deleted_at is null group by 1`,
    [now],
  );
  const PLAN_ORDER = ['premium-aylik', 'premium-6aylik', 'premium-yillik'];
  const plan = [...PLAN_ORDER, ...planRows.map((x) => x.product).filter((x) => !PLAN_ORDER.includes(x))].map((urun) => {
    const row = planRows.find((x) => x.product === urun);
    return { urun, fiyat: PLAN_FIYATLARI[urun] ?? null, appStore: n(row?.apple), googlePlay: n(row?.google), denemede: n(row?.deneme) };
  });
  const ulkeRows = await q<{ ulke: string | null; para: string | null; source: 'app_store' | 'google_play'; aktif: unknown; satin: unknown }>(
    `select e.store_country as ulke, e.store_currency as para, e.source,
            count(distinct e.user_id) filter (where ${ACTIVE}) as aktif,
            count(distinct e.user_id) as satin
       from entitlements e join users u on u.id = e.user_id
      where ${STORE} and u.deleted_at is null
      group by 1, 2, 3
      order by aktif desc, satin desc, e.store_country nulls last, e.store_currency nulls last, e.source`,
    [now],
  );
  const [m] = await q<{ c: unknown }>(
    `select count(distinct e.user_id) as c from entitlements e join users u on u.id = e.user_id
      where e.source = 'manuel' and ${ACTIVE} and u.deleted_at is null`,
    [now],
  );
  const [r] = await q<{ c: unknown }>('select count(*) as c from refund_requests');
  const [c] = await q<{ c: unknown }>('select count(*) as c from users where deleted_at is null and id = any($1::bigint[])', [liveUsers(now).map((x) => x.userId)]);
  const promo = premiumPromoUntil();

  return {
    olusturma: now.toISOString(),
    kullanicilar: {
      toplam: n(u?.toplam), kayitPlatformu: byPlatform(kayit), sonPlatform: byPlatform(son),
      bugunYeni: n(u?.bugun), son7GunYeni: n(u?.yeni7), bugunAktif: n(u?.aktifBugun), suAnAktif: n(c?.c), son7GunAktif: n(u?.aktif7), son30GunAktif: n(u?.aktif30), silinen: n(u?.silinen),
      gunluk: [...gunMap.values()],
    },
    premium: {
      satinAlan: { toplam: n(s?.satin_alan), appStore: n(s?.satin_alan_apple), googlePlay: n(s?.satin_alan_google) },
      odemeYapan: { toplam: n(s?.odeyen), appStore: n(s?.odeyen_apple), googlePlay: n(s?.odeyen_google) },
      aktifAbone: {
        toplam: n(a?.toplam), appStore: n(a?.apple), googlePlay: n(a?.google), denemede: n(a?.deneme),
        urun: Object.fromEntries(urunRows.map((x) => [x.product, n(x.c)])),
        plan,
      },
      ulkeParaBirimi: ulkeRows.map((x) => ({ ulke: x.ulke, paraBirimi: x.para, magaza: x.source, aktifAbone: n(x.aktif), satinAlan: n(x.satin) })),
      hicSatinAlmayan: Math.max(0, n(u?.toplam) - n(s?.satin_alan)),
      manuelAktif: n(m?.c),
      iadeTalebi: n(r?.c),
      promosyonBitis: promo && promo > now ? promo.toISOString() : null,
    },
  };
}
