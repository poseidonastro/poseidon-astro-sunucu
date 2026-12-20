import { BlockList, isIP } from 'node:net';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import type { Db } from '../db/types.ts';
import { proofEmailHash } from '../privacy/deletion-proof.ts';
import { LIVE_WINDOW_MS, liveUsers } from './live.ts';

/**
 * Yönetim paneli üye listesi (kullanıcı isteği 06.12.2026, docs/talimatlar/yonetim-uye-listesi.md). Uygulama sahibi üyelerin
 * e-postalarını yalnız bu panelde görür; liste kimseyle paylaşılmaz.
 *
 * Erişim: oturum + hesabın e-postası ADMIN_EMAILS'te (değilse 404) + istemci IP'si ADMIN_ALLOWED_IPS'te (değilse 403; liste
 * boşsa kapalı). Her görüntüleme, arama, toplu kontrol ve CSV indirmesi admin_audit_log'a yazılır (kim, ne zaman, süzgeç).
 * Silinmiş hesaplar listede yoktur. Silinen hesabın e-postası saklanmaz (deletion_log yalnız HMAC özeti tutar; gizlilik
 * metni md. 7): "silinmiş mi" kontrolü yapıştırılan adresin özetiyle yapılır, yanıtta hiçbir e-posta geri gönderilmez.
 */
const TZ = 'Europe/Istanbul';
export const PAGE_SIZE = 50;
export const MAX_CHECK = 500;
const CSV_MAX = 100_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** İstemci IP'si izin listesinde mi (tek adres ya da CIDR; IPv4 eşlenmiş IPv6 adresi IPv4 sayılır). Boş liste: hayır. */
export function ipAllowed(list: readonly string[], ip: string): boolean {
  const addr = ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
  const fam = isIP(addr);
  if (!fam) return false;
  const bl = new BlockList();
  for (const entry of list) {
    const [a = '', p] = entry.trim().split('/');
    const f = isIP(a);
    if (!f) continue;
    const type = f === 4 ? 'ipv4' : 'ipv6';
    if (p === undefined) bl.addAddress(a, type);
    else {
      const n = Number(p);
      if (Number.isInteger(n) && n >= 0 && n <= (f === 4 ? 32 : 128)) bl.addSubnet(a, n, type);
    }
  }
  return bl.check(addr, fam === 4 ? 'ipv4' : 'ipv6');
}

export type MemberPlan = { readonly urun: 'premium-aylik' | 'premium-6aylik' | 'premium-yillik' | 'premium-manuel'; readonly deneme: boolean };
export type MemberRow = {
  readonly eposta: string;
  readonly kayit: string;
  readonly kanal: 'ios' | 'android' | 'web' | null;
  readonly giris: ReadonlyArray<'e-posta' | 'google' | 'apple'>;
  readonly premium: boolean;
  /** Geçerli Premium'un paketi (kullanıcı isteği 20.12.2026); Premium yoksa null. Mağaza aboneliği elle verilen haktan önce gelir. */
  readonly paket: MemberPlan | null;
  /** Apple "e-postamı gizle" adresi (privaterelay.appleid.com): olduğu gibi gösterilir, ayrıca işaretlenir. */
  readonly gizli: boolean;
};

const Filter = z.object({
  q: z.string().trim().max(100).optional().transform((v) => (v ? v.toLowerCase() : undefined)),
  baslangic: z.string().regex(DAY).optional(),
  bitis: z.string().regex(DAY).optional(),
});
type FilterT = z.infer<typeof Filter>;
const ListQuery = Filter.extend({ sayfa: z.coerce.number().int().min(1).max(100_000).default(1) });
const CheckBody = z.object({ epostalar: z.array(z.string().max(320)).min(1).max(MAX_CHECK) });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Yapıştırılan satırdaki adres: boşluk, tırnak ve köşeli parantez atılır, küçük harfe çevrilir. */
export const normalizeEmail = (s: string) => s.trim().replace(/^[<"']+|[>"',;]+$/g, '').toLowerCase();

const esc = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
function where(f: FilterT, params: unknown[]): string {
  const c = ['u.deleted_at is null'];
  if (f.q) { params.push(`%${esc(f.q)}%`); c.push(`lower(u.email) like $${params.length} escape '\\'`); }
  if (f.baslangic) { params.push(f.baslangic); c.push(`(u.created_at at time zone '${TZ}')::date >= $${params.length}::date`); }
  if (f.bitis) { params.push(f.bitis); c.push(`(u.created_at at time zone '${TZ}')::date <= $${params.length}::date`); }
  return c.join(' and ');
}
const SELECT = (nowParam: number) => `
  select u.email, u.created_at, u.signup_platform as kanal,
         coalesce((select array_agg(distinct i.provider order by i.provider) from auth_identities i
                    where i.user_id = u.id and i.provider in ('google', 'apple')), '{}') as giris,
         (select json_build_object('urun', e.product, 'deneme', e.is_trial) from entitlements e
           where e.user_id = u.id and not e.is_test and e.revoked_at is null and not e.superseded
             and e.starts_at <= $${nowParam} and (e.expires_at is null or e.expires_at > $${nowParam})
           order by (e.source = 'manuel'), e.expires_at desc, e.id desc limit 1) as paket
    from users u`;
type Raw = { email: string; created_at: Date; kanal: MemberRow['kanal']; giris: string[]; paket: MemberPlan | null };
const toRow = (r: Raw): MemberRow => ({
  eposta: r.email,
  kayit: new Date(r.created_at).toISOString(),
  kanal: r.kanal,
  giris: r.giris.length ? (r.giris.filter((g) => g === 'google' || g === 'apple') as Array<'google' | 'apple'>) : ['e-posta'],
  premium: r.paket !== null,
  paket: r.paket,
  gizli: /@privaterelay\.appleid\.com$/i.test(r.email),
});

export async function listMembers(db: Db, f: FilterT, sayfa: number, now: Date): Promise<{ toplam: number; uyeler: MemberRow[] }> {
  const params: unknown[] = [now];
  const w = where(f, params);
  const [{ c }] = (await db.query<{ c: string }>(`select count(*)::text as c from users u where $1::timestamptz is not null and ${w}`, params)).rows as [{ c: string }];
  const rows = (await db.query<Raw>(`${SELECT(1)} where ${w} order by u.created_at desc, u.id desc limit ${PAGE_SIZE} offset ${(sayfa - 1) * PAGE_SIZE}`, params)).rows;
  return { toplam: Number(c), uyeler: rows.map(toRow) };
}

export async function memberSummary(db: Db, now: Date) {
  const [u] = (await db.query<{ bugun: string; yedi: string; otuz: string; toplam: string }>(
    `select count(*) filter (where (created_at at time zone '${TZ}')::date = ($1::timestamptz at time zone '${TZ}')::date)::text as bugun,
            count(*) filter (where created_at > $1::timestamptz - interval '7 days')::text as yedi,
            count(*) filter (where created_at > $1::timestamptz - interval '30 days')::text as otuz,
            count(*)::text as toplam
       from users where deleted_at is null`,
    [now],
  )).rows;
  const today = (await db.query<Raw>(
    `${SELECT(1)} where u.deleted_at is null and (u.created_at at time zone '${TZ}')::date = ($1::timestamptz at time zone '${TZ}')::date
      order by u.created_at desc, u.id desc limit 500`,
    [now],
  )).rows;
  return { bugun: Number(u?.bugun ?? 0), son7Gun: Number(u?.yedi ?? 0), son30Gun: Number(u?.otuz ?? 0), toplam: Number(u?.toplam ?? 0), bugunUyeler: today.map(toRow) };
}

/** Silinen hesaplar: yalnız sayılar, tarih ve neden (e-posta saklanmaz, özet değerleri gösterilmez). */
export async function deletedSummary(db: Db, now: Date) {
  const [s] = (await db.query<Record<string, string>>(
    `select count(*) filter (where (deleted_at at time zone '${TZ}')::date = ($1::timestamptz at time zone '${TZ}')::date)::text as bugun,
            count(*) filter (where deleted_at > $1::timestamptz - interval '7 days')::text as yedi,
            count(*) filter (where deleted_at > $1::timestamptz - interval '30 days')::text as otuz,
            count(*)::text as toplam,
            count(*) filter (where reason = 'kullanici')::text as kullanici,
            count(*) filter (where reason = 'hareketsizlik')::text as hareketsizlik,
            count(*) filter (where reason is null)::text as bilinmiyor
       from deletion_log where scope = 'account'`,
    [now],
  )).rows;
  const list = (await db.query<{ deleted_at: Date; reason: string | null }>(
    `select deleted_at, reason from deletion_log
      where scope = 'account' and deleted_at > $1::timestamptz - interval '30 days'
      order by deleted_at desc limit 500`,
    [now],
  )).rows;
  const n = (k: string) => Number(s?.[k] ?? 0);
  return {
    bugun: n('bugun'), son7Gun: n('yedi'), son30Gun: n('otuz'), toplam: n('toplam'),
    neden: { kullanici: n('kullanici'), hareketsizlik: n('hareketsizlik'), bilinmiyor: n('bilinmiyor') },
    son30GunListe: list.map((r) => ({ tarih: new Date(r.deleted_at).toISOString(), neden: (r.reason ?? 'bilinmiyor') as 'kullanici' | 'hareketsizlik' | 'bilinmiyor' })),
  };
}

export type CheckResult =
  | { readonly durum: 'uye'; readonly kayit: string; readonly oncekiSilinme: string | null }
  | { readonly durum: 'silinmis'; readonly silinme: string }
  | { readonly durum: 'yok' }
  | { readonly durum: 'gecersiz' };

/**
 * Toplu kontrol: her satır için üye / silinmiş (tarih) / hiç üye olmamış. Sonuçlar girdiyle aynı sırada döner; yanıtta e-posta
 * yoktur (silinen hesabın adresi sunucudan hiçbir biçimde geri gelmez). Silinmiş kontrolü yalnız HMAC özetiyle yapılır.
 */
export async function checkEmails(db: Db, secret: string, inputs: readonly string[]): Promise<CheckResult[]> {
  const norm = inputs.map(normalizeEmail);
  const valid = [...new Set(norm.filter((e) => EMAIL.test(e)))];
  const members = new Map<string, string>();
  const deleted = new Map<string, string>();
  if (valid.length) {
    for (const r of (await db.query<{ e: string; created_at: Date }>(
      'select lower(email) as e, created_at from users where deleted_at is null and lower(email) = any($1::text[])', [valid])).rows) {
      members.set(r.e, new Date(r.created_at).toISOString());
    }
    const hashes = valid.map((e) => proofEmailHash(secret, e));
    for (const r of (await db.query<{ h: string; t: Date }>(
      `select h, max(d.deleted_at) as t from deletion_log d, unnest(d.email_hashes) h
        where d.scope = 'account' and h = any($1::text[]) group by h`, [hashes])).rows) {
      deleted.set(r.h, new Date(r.t).toISOString());
    }
  }
  return norm.map((e): CheckResult => {
    if (!EMAIL.test(e)) return { durum: 'gecersiz' };
    const del = deleted.get(proofEmailHash(secret, e)) ?? null;
    const m = members.get(e);
    if (m) return { durum: 'uye', kayit: m, oncekiSilinme: del };
    return del ? { durum: 'silinmis', silinme: del } : { durum: 'yok' };
  });
}

/** CSV alanı: tırnak kaçışı; formül enjeksiyonuna karşı = + - @ ile başlayan alan tek tırnakla başlatılır. */
export const csvCell = (v: string) => {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const KANAL: Record<string, string> = { ios: 'iOS', android: 'Android', web: 'Web' };
const GIRIS: Record<string, string> = { 'e-posta': 'E-posta kodu', google: 'Google', apple: 'Apple' };
const PAKET: Record<MemberPlan['urun'], string> = { 'premium-aylik': 'Aylık', 'premium-6aylik': '6 aylık', 'premium-yillik': '1 yıllık', 'premium-manuel': 'Elle verildi' };
const localTime = (iso: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
export const istanbulDay = (d: Date) => localTime(d.toISOString()).slice(0, 10);

export async function membersCsv(db: Db, f: FilterT, now: Date): Promise<{ csv: string; adet: number }> {
  const params: unknown[] = [now];
  const w = where(f, params);
  const rows = (await db.query<Raw>(`${SELECT(1)} where ${w} order by u.created_at desc, u.id desc limit ${CSV_MAX}`, params)).rows.map(toRow);
  const head = ['eposta', 'kayit_tarihi_tr', 'kanal', 'giris_yontemi', 'premium', 'paket', 'apple_gizli_adres'];
  const lines = rows.map((r) => [r.eposta, localTime(r.kayit), r.kanal ? KANAL[r.kanal]! : 'Bilinmiyor', r.giris.map((g) => GIRIS[g]).join(' + '), r.premium ? 'var' : 'yok', r.paket ? `${PAKET[r.paket.urun]}${r.paket.deneme ? ' (deneme)' : ''}` : '', r.gizli ? 'evet' : 'hayır'].map(csvCell).join(','));
  // Excel'in UTF-8 olarak açması için BOM
  return { csv: `﻿${[head.join(','), ...lines].join('\r\n')}\r\n`, adet: rows.length };
}

export type LiveRow = {
  readonly eposta: string; readonly gizli: boolean; readonly platform: 'ios' | 'android' | 'web' | null; readonly sonIstek: string;
  /** Paneli açan yöneticinin kendisi. */
  readonly siz: boolean;
};

/** Şu an aktif üyeler (son 5 dakika), en son istek yapan önce. */
export async function liveMembers(db: Db, adminId: string, now: Date): Promise<LiveRow[]> {
  const live = liveUsers(now);
  if (!live.length) return [];
  const emails = new Map((await db.query<{ id: string; email: string }>(
    'select id::text as id, email from users where deleted_at is null and id = any($1::bigint[])', [live.map((x) => x.userId)])).rows.map((r) => [r.id, r.email]));
  return live.flatMap((x) => {
    const eposta = emails.get(x.userId);
    return eposta ? [{ eposta, gizli: /@privaterelay\.appleid\.com$/i.test(eposta), platform: x.platform, sonIstek: new Date(x.at).toISOString(), siz: x.userId === adminId }] : [];
  });
}

type Action = 'uye-ozet' | 'uye-liste' | 'uye-ara' | 'uye-kontrol' | 'uye-csv' | 'silinen-ozet';
async function audit(db: Db, adminId: string, action: Action, filter: Record<string, unknown>, count: number | null, now: Date): Promise<void> {
  await db.query('insert into admin_audit_log (admin_user_id, action, filter, result_count, created_at) values ($1, $2, $3::jsonb, $4, $5)',
    [adminId, action, JSON.stringify(filter), count, now]);
}
const filterLog = (f: FilterT) => Object.fromEntries(Object.entries({ arama: f.q, baslangic: f.baslangic, bitis: f.bitis }).filter(([, v]) => v !== undefined));

export function registerMemberRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const gate = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return null;
    if (!user.email || !(deps.adminEmails ?? []).includes(user.email.toLowerCase())) {
      await reply.status(404).send({ error: 'NOT_FOUND', message: 'Bulunamadı.' });
      return null;
    }
    // Yönetici, izinli olmayan bir IP'den: sebebi kendisine söylenir (yalnız yöneticiler bu yanıtı görebilir)
    if (!ipAllowed(deps.adminIps ?? [], request.ip)) {
      await reply.status(403).send({ error: 'IP_NOT_ALLOWED', message: 'Üye listesi yalnız izin verilen IP adresinden açılır.' });
      return null;
    }
    reply.header('cache-control', 'no-store');
    return user;
  };

  app.get('/v1/yonetim/uyeler/ozet', async (request, reply) => {
    const user = await gate(request, reply);
    if (!user) return reply;
    const now = deps.now();
    const out = await memberSummary(deps.db, now);
    await audit(deps.db, user.userId, 'uye-ozet', {}, out.bugunUyeler.length, now);
    return out;
  });

  app.get('/v1/yonetim/uyeler', async (request, reply) => {
    const user = await gate(request, reply);
    if (!user) return reply;
    const q = ListQuery.safeParse(request.query);
    if (!q.success) return reply.status(400).send({ error: 'VALIDATION', message: 'Süzgeç geçersiz (tarih YYYY-AA-GG).' });
    const now = deps.now();
    const { sayfa, ...f } = q.data;
    const out = await listMembers(deps.db, f, sayfa, now);
    await audit(deps.db, user.userId, f.q ? 'uye-ara' : 'uye-liste', { ...filterLog(f), sayfa }, out.uyeler.length, now);
    return { ...out, sayfa, sayfaBoyu: PAGE_SIZE };
  });

  // Panel bu listeyi kendiliğinden yeniler: görünen kişiler değişince ya da 10 dakikada bir günlüğe yazılır (her yenilemede değil)
  const lastLiveAudit = new Map<string, { at: number; key: string }>();
  app.get('/v1/yonetim/canli', async (request, reply) => {
    const user = await gate(request, reply);
    if (!user) return reply;
    const now = deps.now();
    const uyeler = await liveMembers(deps.db, user.userId, now);
    const key = uyeler.map((x) => x.eposta).sort().join(',');
    const prev = lastLiveAudit.get(user.userId);
    if (!prev || prev.key !== key || now.getTime() - prev.at >= 600_000) {
      lastLiveAudit.set(user.userId, { at: now.getTime(), key });
      await audit(deps.db, user.userId, 'uye-liste', { canli: true }, uyeler.length, now);
    }
    return { olusturma: now.toISOString(), pencereDakika: LIVE_WINDOW_MS / 60_000, uyeler };
  });

  app.post('/v1/yonetim/uyeler/kontrol', async (request, reply) => {
    const user = await gate(request, reply);
    if (!user) return reply;
    const b = CheckBody.safeParse(request.body);
    if (!b.success) return reply.status(400).send({ error: 'VALIDATION', message: `En çok ${MAX_CHECK} adres kontrol edilebilir.` });
    const now = deps.now();
    const sonuclar = await checkEmails(deps.db, deps.secret, b.data.epostalar);
    const say = (d: CheckResult['durum']) => sonuclar.filter((x) => x.durum === d).length;
    // Yapıştırılan adresler günlüğe yazılmaz; yalnız adet ve sonuç sayıları
    await audit(deps.db, user.userId, 'uye-kontrol', { adet: sonuclar.length, uye: say('uye'), silinmis: say('silinmis'), yok: say('yok'), gecersiz: say('gecersiz') }, sonuclar.length, now);
    return { sonuclar };
  });

  app.get('/v1/yonetim/uyeler/csv', async (request, reply) => {
    const user = await gate(request, reply);
    if (!user) return reply;
    const f = Filter.safeParse(request.query);
    if (!f.success) return reply.status(400).send({ error: 'VALIDATION', message: 'Süzgeç geçersiz (tarih YYYY-AA-GG).' });
    const now = deps.now();
    const { csv, adet } = await membersCsv(deps.db, f.data, now);
    await audit(deps.db, user.userId, 'uye-csv', filterLog(f.data), adet, now);
    const range = f.data.baslangic || f.data.bitis ? `_${f.data.baslangic ?? 'ilk'}_${f.data.bitis ?? 'son'}` : '';
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="uyeler-${istanbulDay(now)}${range}.csv"`)
      .send(csv);
  });

  app.get('/v1/yonetim/silinen', async (request, reply) => {
    const user = await gate(request, reply);
    if (!user) return reply;
    const now = deps.now();
    const out = await deletedSummary(deps.db, now);
    await audit(deps.db, user.userId, 'silinen-ozet', {}, out.son30GunListe.length, now);
    return out;
  });
}
