import { createHash, randomInt } from 'node:crypto';

import { calendarDateIn } from '../domain/full-date.ts';
import type { Db } from '../db/types.ts';
import { isUnder18 } from '../profiles/validation.ts';

/**
 * Arkadaşlarım (09.12.2026): karşılıklı, açık rızaya dayalı harita paylaşımı. Ayrıntı: migrations/0046_arkadaslar.sql ve
 * docs/ozellikler/arkadaslar/kvkk-taslak.md (avukat onayı bekliyor).
 *
 * Arkadaşın gördüğü: "Kendim" profilinden hesaplanan Büyük Üçlü (Güneş, Ay, Yükselen yalnız burç) ve iki harita arasındaki
 * sinastri (açı türleri, yakınlık sınıfı sıkı/orta/geniş, karşılıklı ev yerleşimleri, yorumlar; yorumlarda gezegen burçları
 * geçer; arkadaşın Yükselen/Tepe Noktası açıları yok). Gösterilmeyen: doğum tarihi, saati, yeri, koordinatlar, boylam ve burç
 * içi derece, eksen dereceleri, sayısal orb, profil adı, e-posta, ham harita (UTC an). Her taraf karşısındakini yalnız kendi
 * verdiği takma adla görür.
 * Sürüm geçmişi: taslak-1 (derece paylaşılıyordu) → taslak-2 (yalnız burç ve ev, yuvarlanmış orb) → taslak-3 (orb yalnız sınıf,
 * arkadaşın eksen açıları yok; metin çıkarım riskini açıkça söyler).
 */
export const FRIEND_CONSENT_VERSION = 'arkadas-riza-taslak-3';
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

export const ELIGIBILITY_MESSAGES: Record<'SELF_PROFILE_REQUIRED' | 'UNDERAGE', string> = {
  SELF_PROFILE_REQUIRED: 'Arkadaşlarım için önce kendi doğum profilinizi ("Kendim") ekleyin; arkadaşlarınızla yalnız bu profil paylaşılır.',
  UNDERAGE: 'Arkadaşlarım özelliği yalnız 18 yaşını doldurmuş kullanıcılar içindir.',
};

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

/** Takma ad yoksa gösterilecek ad. */
export const DEFAULT_FRIEND_NAME = 'Arkadaşım';

/** Bakım: süresi dolmuş ya da kullanılmış davetler 7 gün sonra silinir (günlük davet sınırı için kısa süre tutulur). */
export async function purgeFriendInvites(db: Db, now: Date): Promise<number> {
  const r = await db.query<{ n: number }>(
    `with d as (delete from friend_invites where coalesce(used_at, expires_at) < $1 returning 1) select count(*)::int as n from d`,
    [new Date(now.getTime() - 7 * 24 * HOUR_MS)],
  );
  return r.rows[0]?.n ?? 0;
}
