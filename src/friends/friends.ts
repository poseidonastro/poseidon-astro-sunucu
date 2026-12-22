import { L, localized } from '../i18n/locale.ts';
import { createHash, randomInt } from 'node:crypto';

import { calendarDateIn } from '../domain/full-date.ts';
import type { Db } from '../db/types.ts';
import { isUnder18 } from '../profiles/validation.ts';

/**
 * Arkadaşlarım (09.12.2026): karşılıklı, açık rızaya dayalı harita paylaşımı. Ayrıntı: migrations/0046_arkadaslar.sql,
 * 0048 (K6 güvenlik) ve 0050 (avukat cevabı 22.12.2026: kullanıcı kodu, iki ayrı açık rıza).
 *
 * Arkadaşın gördüğü: "Kendim" profilinden hesaplanan Büyük Üçlü (Güneş, Ay, Yükselen yalnız burç) ve iki harita arasındaki
 * sinastri (açı türleri, yakınlık sınıfı sıkı/orta/geniş, karşılıklı ev yerleşimleri, yorumlar; yorumlarda gezegen burçları
 * geçer; arkadaşın Yükselen/Tepe Noktası açıları yok). Gösterilmeyen: doğum tarihi, saati, yeri, koordinatlar, boylam ve burç
 * içi derece, eksen dereceleri, sayısal orb, profil adı, e-posta, ham harita (UTC an). Her taraf karşısındakini kendi verdiği
 * takma adla görür; ayrıca karşı taraf doğrulama rızası verdiyse onun isteğe bağlı görünen adını ve Poseidon Astro kullanıcı
 * kodunu (users.poseidon_id) görür (avukat m.7.1, m.8 ikinci yol; maskelenmiş e-posta artık hiçbir yanıtta yok).
 *
 * İki ayrı açık rıza (avukat m.7 teknik uygulama): (1) hesap doğrulama bilgisinin (görünen ad + kullanıcı kodu) paylaşımı,
 * (2) astrolojik bilgilerin paylaşımı. Davet eden ikisini davet oluştururken, kabul eden ikisini kabulde verir; ikinci bir
 * onay adımı ya da iki taraflı doğrulama kodu yoktur (kullanıcı kararı 22.12.2026, avukat onaylı).
 * Sürüm geçmişi: taslak-1 (derece paylaşılıyordu) → taslak-2 (yalnız burç ve ev, yuvarlanmış orb) → taslak-3 (orb yalnız sınıf,
 * arkadaşın eksen açıları yok; metin çıkarım riskini açıkça söyler) → arkadas-riza-4 (22.12.2026, avukatın 7.1–7.6 metinleri;
 * kullanıcı kodu; iki ayrı rıza).
 */
export const FRIEND_CONSENT_VERSION = 'arkadas-riza-4';
/**
 * Avukat m.9 "Arkadaşlarım – Gizlilik Güncellemesi": var olan (0050 öncesi) arkadaşlıklarda doğrulama bilgisinin paylaşımına
 * verilen sonradan rıza. Verilmedikçe o tarafın doğrulama bilgisi karşı tarafa gösterilmez; diğer özellikler etkilenmez.
 */
export const FRIEND_UPDATE_CONSENT_VERSION = 'arkadas-guncelleme-1';
export const INVITE_TTL_HOURS = 48;
export const MAX_ACTIVE_INVITES = 3;
export const MAX_INVITES_PER_DAY = 10;
export const MAX_FRIENDS = 50;
const HOUR_MS = 60 * 60 * 1000;

/** Okunması kolay alfabe: 0/O, 1/I/L, U yok (Crockford). 8 karakter ≈ 40 bit; kod 48 saat geçerli, kabul ucu istek sınırlı. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 8;

export function newInviteCode(): string {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** Gösterim: ABCD-EFGH. */
export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * Kullanıcının girdiği kodu sadeleştirir: boşluk ve tire atılır, küçük ASCII harfler büyütülür (Türkçe metin değil, yalnız
 * a–z; toUpperCase kullanılmaz). Alfabe dışı karakter varsa null.
 */
export function normalizeCode(input: string): string | null {
  let s = '';
  for (const ch of input) {
    if (ch === ' ' || ch === '-') continue;
    const c = ch.charCodeAt(0);
    const up = c >= 97 && c <= 122 ? String.fromCharCode(c - 32) : ch;
    if (!ALPHABET.includes(up)) return null;
    s += up;
  }
  return s.length === CODE_LENGTH ? s : null;
}

export const hashCode = (code: string) => createHash('sha256').update(`poseidon-arkadas:${code}`, 'utf8').digest();

export const inviteExpiry = (now: Date) => new Date(now.getTime() + INVITE_TTL_HOURS * HOUR_MS);

/**
 * Arkadaşlık özelliğine uygunluk: "Kendim" profili olmalı ve 18 yaşını doldurmuş olmalı (K112 ile aynı kural; 18 yaş altı
 * "Kendim" profili zaten kaydedilemez, eski kayıtlar için yeniden denetlenir).
 */
export type Eligibility = { readonly ok: true; readonly profileId: string } | { readonly ok: false; readonly code: 'SELF_PROFILE_REQUIRED' | 'UNDERAGE' };

export async function eligibility(db: Db, userId: string, now: Date, appTimeZone: string): Promise<Eligibility> {
  const { rows } = await db.query<{ id: string; birth_date: string }>(
    "select id::text as id, birth_date::text as birth_date from birth_profiles where user_id = $1 and subject = 'self'",
    [userId],
  );
  const self = rows[0];
  if (!self) return { ok: false, code: 'SELF_PROFILE_REQUIRED' };
  if (isUnder18(self.birth_date, calendarDateIn(now, appTimeZone))) return { ok: false, code: 'UNDERAGE' };
  return { ok: true, profileId: self.id };
}

export const ELIGIBILITY_MESSAGES: Record<'SELF_PROFILE_REQUIRED' | 'UNDERAGE', string> = localized({
  SELF_PROFILE_REQUIRED: 'Arkadaşlarım için önce kendi doğum profilinizi ("Kendim") ekleyin; arkadaşlarınızla yalnız bu profil paylaşılır.',
  UNDERAGE: 'Arkadaşlarım özelliği yalnız 18 yaşını doldurmuş kullanıcılar içindir.',
}, {
  SELF_PROFILE_REQUIRED: 'To use My Friends, first add your own birth profile (“Me”); only this profile is shared with your friends.',
  UNDERAGE: 'My Friends is only available to users aged 18 or older.',
});

export type FriendLink = {
  /** Arkadaşlığın genel kimliği. */
  readonly id: string;
  readonly mySelfProfileId: string;
  readonly friendSelfProfileId: string;
  readonly nickname: string | null;
};

/** 18 yaşını doldurmuş sayılmak için en geç doğum tarihi (YYYY-AA-GG; isUnder18 ile aynı kural, metin karşılaştırması). */
export function adultCutoff(now: Date, timeZone: string): string {
  const t = calendarDateIn(now, timeZone);
  return `${String(t.year - 18).padStart(4, '0')}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
}

/**
 * Yetki denetimi (tek yer): oturumdaki kullanıcının bu arkadaşlıkta taraf olduğunu, iki tarafın da "Kendim" profili
 * bulunduğunu ve iki tarafın da 18 yaşını doldurmuş olduğunu (denetim A2: doğum tarihi sonradan değişse de) doğrular.
 * Aksi hâlde null (istemciye 404). Yakın profilleri hiçbir zaman dönmez: yalnız subject = 'self'.
 */
export async function friendLink(db: Db, userId: string, publicId: string, now: Date, appTimeZone: string): Promise<FriendLink | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(publicId)) return null;
  const { rows } = await db.query<FriendLink>(
    `select f.public_id::text as id, mine.id::text as "mySelfProfileId", theirs.id::text as "friendSelfProfileId",
            case when f.user_low = $1 then f.nickname_low else f.nickname_high end as nickname
       from friendships f
       join birth_profiles mine on mine.user_id = $1 and mine.subject = 'self'
       join birth_profiles theirs on theirs.user_id = (case when f.user_low = $1 then f.user_high else f.user_low end) and theirs.subject = 'self'
      where f.public_id = $2 and (f.user_low = $1 or f.user_high = $1)
        and mine.birth_date::text <= $3 and theirs.birth_date::text <= $3`,
    [userId, publicId, adultCutoff(now, appTimeZone)],
  );
  return rows[0] ?? null;
}

/** K6: iki kullanıcı arasında engel. "ben": a, b'yi engellemiş; "o": b, a'yı engellemiş; yoksa null. */
export async function blockBetween(db: Db, a: string, b: string): Promise<'ben' | 'o' | null> {
  const { rows } = await db.query<{ blocker: string }>(
    `select blocker_user_id::text as blocker from friend_blocks
      where (blocker_user_id = $1 and blocked_user_id = $2) or (blocker_user_id = $2 and blocked_user_id = $1)`,
    [a, b],
  );
  if (rows.some((r) => r.blocker === String(a))) return 'ben';
  return rows.length ? 'o' : null;
}

/** K6: kötüye kullanım bildirim nedenleri. */
export const REPORT_REASONS = ['tanimiyorum', 'taciz', 'sahte_hesap', 'yas_siniri', 'diger'] as const;
export const MAX_REPORTS_PER_DAY = 10;
export const MAX_BLOCKS = 200;

/** Takma ad yoksa gösterilecek ad. */
export const DEFAULT_FRIEND_NAME = 'Arkadaşım';
export const DEFAULT_FRIEND_NAME_EN = 'My friend';
/** İstek dilinde varsayılan ad. */
export const defaultFriendName = (): string => L(DEFAULT_FRIEND_NAME, DEFAULT_FRIEND_NAME_EN);

/** Bakım: süresi dolmuş ya da kullanılmış davetler 7 gün sonra silinir (günlük davet sınırı için kısa süre tutulur). */
export async function purgeFriendInvites(db: Db, now: Date): Promise<number> {
  const r = await db.query<{ n: number }>(
    `with d as (delete from friend_invites where coalesce(used_at, expires_at) < $1 returning 1) select count(*)::int as n from d`,
    [new Date(now.getTime() - 7 * 24 * HOUR_MS)],
  );
  return r.rows[0]?.n ?? 0;
}

/** K6 · yönetim: son kötüye kullanım bildirimleri (yalnız yönetici uç noktası; e-postalar yönetim panelindeki üye listesi gibi açık). */
export type FriendReportRow = {
  readonly id: string; readonly neden: string; readonly aciklama: string | null; readonly olusturma: string;
  readonly bildiren: { readonly id: string; readonly eposta: string | null };
  readonly bildirilen: { readonly id: string; readonly eposta: string | null };
  /** Bildirilen kişinin toplam bildirim sayısı (tekrarlayan şikâyetleri görmek için). */
  readonly bildirilenToplam: number;
};

export async function listFriendReports(db: Db, limit = 200): Promise<FriendReportRow[]> {
  const { rows } = await db.query<{ id: string; reason: string; note: string | null; created_at: Date | string; rid: string; remail: string | null; tid: string; temail: string | null; n: number }>(
    `select r.public_id::text as id, r.reason, r.note, r.created_at,
            a.public_id::text as rid, a.email as remail, b.public_id::text as tid, b.email as temail,
            (select count(*)::int from friend_reports x where x.reported_user_id = r.reported_user_id) as n
       from friend_reports r join users a on a.id = r.reporter_user_id join users b on b.id = r.reported_user_id
      order by r.created_at desc, r.id desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: r.id, neden: r.reason, aciklama: r.note, olusturma: new Date(r.created_at).toISOString(),
    bildiren: { id: r.rid, eposta: r.remail }, bildirilen: { id: r.tid, eposta: r.temail }, bildirilenToplam: r.n,
  }));
}
