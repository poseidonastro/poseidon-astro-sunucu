import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { bigThree } from '../astrology/natal-details.ts';
import { computeNatal } from '../astrology/natal.ts';
import {
  DEFAULT_FRIEND_NAME,
  eligibility,
  ELIGIBILITY_MESSAGES,
  formatCode,
  FRIEND_CONSENT_VERSION,
  friendLink,
  hashCode,
  INVITE_TTL_HOURS,
  inviteExpiry,
  MAX_ACTIVE_INVITES,
  MAX_FRIENDS,
  MAX_INVITES_PER_DAY,
  newInviteCode,
  normalizeCode,
} from './friends.ts';

/**
 * Arkadaşlarım uç noktaları. Günlüğe kişisel veri yazılmaz: yalnız olay adı ve arkadaşlığın/davetin genel kimliği
 * (kullanıcı kimliği, e-posta, kod, takma ad yazılmaz). Davet kodu yalnız istek gövdesinde gelir (adreste değil).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Nickname = z.string().trim().min(1).max(40).refine((v) => !/[\u0000-\u001f]/.test(v), 'Geçersiz karakter.');
const InviteBody = z.object({ riza: z.literal(true), rizaSurumu: z.string().max(40) }).strict();
const AcceptBody = z.object({ kod: z.string().max(20), riza: z.literal(true), rizaSurumu: z.string().max(40), takmaAd: Nickname.optional() }).strict();
const RenameBody = z.object({ takmaAd: Nickname.nullable() }).strict();

const notFound = (reply: FastifyReply) => reply.status(404).send({ error: 'NOT_FOUND', message: 'Kayıt bulunamadı.' });
const badBody = (reply: FastifyReply, message = 'İstek geçersiz.') => reply.status(422).send({ error: 'VALIDATION_FAILED', message });
const versionMismatch = (reply: FastifyReply) =>
  reply.status(409).send({ error: 'CONSENT_VERSION_MISMATCH', message: 'Onay metni güncellendi. Lütfen uygulamayı güncelleyip metni yeniden okuyun.', rizaSurumu: FRIEND_CONSENT_VERSION });
const iso = (v: Date | string) => new Date(v).toISOString();
// Kabul ucunda tahmin denemesi sınırı (genel sınırdan ayrı); davet oluşturmada ayrıca günlük sınır veritabanında sayılır.
const ACCEPT_LIMIT = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };
const INVITE_LIMIT = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };

/** Büyük Üçlü'den yalnız burçlar (derece ve ev yok). Saat bilinmiyorsa Ay "yaklaşık", Yükselen null. */
function signsOnly(b: ReturnType<typeof bigThree>) {
  return {
    gunes: { burc: b.gunes.burc },
    ay: { burc: b.ay.burc, yaklasik: b.ay.yaklasik },
    yukselen: b.yukselen ? { burc: b.yukselen.burc } : null,
  };
}

export function registerFriendRoutes(app: FastifyInstance, deps: AuthDeps, appTimeZone: string): void {
  const { db } = deps;

  const ineligible = (reply: FastifyReply, code: 'SELF_PROFILE_REQUIRED' | 'UNDERAGE') =>
    reply.status(code === 'UNDERAGE' ? 403 : 409).send({ error: code, message: ELIGIBILITY_MESSAGES[code] });

  app.get('/v1/arkadaslar', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const now = deps.now();
    const el = await eligibility(db, user.userId, now, appTimeZone);
    const friends = await db.query<{ id: string; nickname: string | null; created_at: Date | string }>(
      `select public_id::text as id, case when user_low = $1 then nickname_low else nickname_high end as nickname, created_at
         from friendships where user_low = $1 or user_high = $1 order by created_at, id`,
      [user.userId],
    );
    const invites = await db.query<{ id: string; created_at: Date | string; expires_at: Date | string }>(
      `select public_id::text as id, created_at, expires_at from friend_invites
        where inviter_user_id = $1 and used_at is null and expires_at > $2 order by created_at`,
      [user.userId, now],
    );
    return {
      uygun: el.ok,
      uygunsuzluk: el.ok ? null : { kod: el.code, mesaj: ELIGIBILITY_MESSAGES[el.code] },
      rizaSurumu: FRIEND_CONSENT_VERSION,
      sinirlar: { aktifDavet: MAX_ACTIVE_INVITES, arkadas: MAX_FRIENDS, davetSaat: INVITE_TTL_HOURS },
      arkadaslar: friends.rows.map((r) => ({ id: r.id, takmaAd: r.nickname ?? DEFAULT_FRIEND_NAME, takmaAdVerildi: r.nickname !== null, baslangic: iso(r.created_at) })),
      davetler: invites.rows.map((r) => ({ id: r.id, olusturma: iso(r.created_at), gecerlilikBitis: iso(r.expires_at) })),
    };
  });

  /** Davet oluşturma: davet edenin açık rızası (kendi haritasının, kodu kabul edecek kişiyle paylaşılması) burada alınır. */
  app.post('/v1/arkadaslar/davet', INVITE_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = InviteBody.safeParse(request.body);
    if (!b.success) return badBody(reply, 'Davet için paylaşım onayını işaretleyin.');
    if (b.data.rizaSurumu !== FRIEND_CONSENT_VERSION) return versionMismatch(reply);
    const now = deps.now();
    const el = await eligibility(db, user.userId, now, appTimeZone);
    if (!el.ok) return ineligible(reply, el.code);
    const out = await db.transaction(async (tx) => {
      await tx.query('select id from users where id = $1 for update', [user.userId]);
      const c = await tx.query<{ active: number; day: number; friends: number }>(
        `select (select count(*)::int from friend_invites where inviter_user_id = $1 and used_at is null and expires_at > $2) as active,
                (select count(*)::int from friend_invites where inviter_user_id = $1 and created_at > $3) as day,
                (select count(*)::int from friendships where user_low = $1 or user_high = $1) as friends`,
        [user.userId, now, new Date(now.getTime() - 24 * 60 * 60 * 1000)],
      );
      const k = c.rows[0]!;
      if (k.friends >= MAX_FRIENDS) return 'FRIEND_LIMIT' as const;
      if (k.active >= MAX_ACTIVE_INVITES) return 'ACTIVE_LIMIT' as const;
      if (k.day >= MAX_INVITES_PER_DAY) return 'DAILY_LIMIT' as const;
      const code = newInviteCode();
      const expiresAt = inviteExpiry(now);
      const { rows } = await tx.query<{ id: string }>(
        `insert into friend_invites (inviter_user_id, code_hash, consent_version, created_at, expires_at)
         values ($1, $2, $3, $4, $5) returning public_id::text as id`,
        [user.userId, hashCode(code), FRIEND_CONSENT_VERSION, now, expiresAt],
      );
      return { id: rows[0]!.id, code, expiresAt };
    });
    if (out === 'FRIEND_LIMIT') return reply.status(409).send({ error: 'FRIEND_LIMIT', message: `En fazla ${MAX_FRIENDS} arkadaş eklenebilir.` });
    if (out === 'ACTIVE_LIMIT') return reply.status(409).send({ error: 'INVITE_LIMIT', message: `Aynı anda en fazla ${MAX_ACTIVE_INVITES} açık davetiniz olabilir. Kullanılmayan bir daveti iptal edebilirsiniz.` });
    if (out === 'DAILY_LIMIT') return reply.status(429).send({ error: 'INVITE_DAILY_LIMIT', message: 'Bugün için davet sınırına ulaştınız. Lütfen yarın yeniden deneyin.' });
    request.log.info({ olay: 'arkadas_davet_olustur', davet: out.id }, 'arkadaşlık daveti');
    return reply.status(201).send({ id: out.id, kod: formatCode(out.code), gecerlilikBitis: out.expiresAt.toISOString(), gecerlilikSaat: INVITE_TTL_HOURS });
  });

  app.delete<{ Params: { id: string } }>('/v1/arkadaslar/davet/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!UUID.test(request.params.id)) return notFound(reply);
    const { rows } = await db.query('delete from friend_invites where public_id = $1 and inviter_user_id = $2 and used_at is null returning 1', [request.params.id, user.userId]);
    if (!rows.length) return notFound(reply);
    request.log.info({ olay: 'arkadas_davet_iptal', davet: request.params.id }, 'arkadaşlık daveti');
    return reply.status(204).send();
  });

  /** Kabul: kabul edenin açık rızası burada alınır. Kod tek kullanımlık; süresi dolmuş, kullanılmış ya da kendi kodu reddedilir. */
  app.post('/v1/arkadaslar/kabul', ACCEPT_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = AcceptBody.safeParse(request.body);
    if (!b.success) return badBody(reply, 'Kabul için davet kodunu girin ve paylaşım onayını işaretleyin.');
    if (b.data.rizaSurumu !== FRIEND_CONSENT_VERSION) return versionMismatch(reply);
    const code = normalizeCode(b.data.kod);
    const invalidCode = () => reply.status(404).send({ error: 'INVITE_INVALID', message: 'Davet kodu geçersiz, kullanılmış ya da süresi dolmuş. Arkadaşınızdan yeni bir kod isteyebilirsiniz.' });
    if (!code) return invalidCode();
    const now = deps.now();
    const el = await eligibility(db, user.userId, now, appTimeZone);
    if (!el.ok) return ineligible(reply, el.code);
    const out = await db.transaction(async (tx) => {
      const inv = await tx.query<{ id: string; inviter: string; created_at: Date | string; consent_version: string }>(
        `select id::text as id, inviter_user_id::text as inviter, created_at, consent_version from friend_invites
          where code_hash = $1 and used_at is null and expires_at > $2 for update`,
        [hashCode(code), now],
      );
      const i = inv.rows[0];
      if (!i) return 'INVALID' as const;
      if (i.inviter === String(user.userId)) return 'SELF' as const;
      // Davet eden, davetten sonra "Kendim" profilini silmişse tetikleyici daveti de siler; yine de yaş/profil yeniden denetlenir.
      const inviterOk = await eligibility(tx, i.inviter, now, appTimeZone);
      if (!inviterOk.ok) return 'INVALID' as const;
      const [low, high] = BigInt(i.inviter) < BigInt(user.userId) ? [i.inviter, String(user.userId)] : [String(user.userId), i.inviter];
      await tx.query('select id from users where id = any($1::bigint[]) order by id for update', [[low, high]]);
      const exists = await tx.query('select 1 from friendships where user_low = $1 and user_high = $2', [low, high]);
      if (exists.rows.length) return 'ALREADY' as const;
      const counts = await tx.query<{ u: string; n: number }>(
        `select u::text as u, (select count(*)::int from friendships where user_low = u or user_high = u) as n from unnest($1::bigint[]) as u`,
        [[low, high]],
      );
      if (counts.rows.some((r) => r.n >= MAX_FRIENDS)) return 'FRIEND_LIMIT' as const;
      await tx.query('update friend_invites set used_at = $2 where id = $1', [i.id, now]);
      const accepterIsLow = low === String(user.userId);
      const nick = b.data.takmaAd ?? null;
      const { rows } = await tx.query<{ id: string }>(
        `insert into friendships (user_low, user_high, inviter_user_id, consent_version, inviter_consent_at, accepter_consent_at, nickname_low, nickname_high, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $6) returning public_id::text as id`,
        [low, high, i.inviter, i.consent_version, i.created_at, now, accepterIsLow ? nick : null, accepterIsLow ? null : nick],
      );
      return { id: rows[0]!.id };
    });
    if (out === 'INVALID') return invalidCode();
    if (out === 'SELF') return reply.status(422).send({ error: 'INVITE_SELF', message: 'Kendi davet kodunuzu kabul edemezsiniz. Kodu arkadaşınıza gönderin.' });
    if (out === 'ALREADY') return reply.status(409).send({ error: 'ALREADY_FRIENDS', message: 'Bu kişiyle zaten arkadaşsınız.' });
    if (out === 'FRIEND_LIMIT') return reply.status(409).send({ error: 'FRIEND_LIMIT', message: `En fazla ${MAX_FRIENDS} arkadaş eklenebilir.` });
    request.log.info({ olay: 'arkadas_kabul', arkadaslik: out.id }, 'arkadaşlık');
    return reply.status(201).send({ id: out.id, takmaAd: b.data.takmaAd ?? DEFAULT_FRIEND_NAME });
  });

  /**
   * Arkadaş ayrıntısı: yalnız Büyük Üçlü burçları ve saatin bilinip bilinmediği (denetim A1: derece ve ev gönderilmez; derece
   * doğum tarihini/saatini daraltır). Doğum tarihi/saati/yeri dönmez.
   */
  app.get<{ Params: { id: string } }>('/v1/arkadaslar/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const link = await friendLink(db, user.userId, request.params.id, deps.now(), appTimeZone);
    if (!link) return notFound(reply);
    const { rows } = await db.query<{ birth_date: string; birth_time: string | null; time_zone: string | null; latitude: string | number | null; longitude: string | number | null }>(
      `select birth_date::text as birth_date, to_char(birth_time, 'HH24:MI') as birth_time, time_zone, latitude, longitude
         from birth_profiles where id = $1 and subject = 'self'`,
      [link.friendSelfProfileId],
    );
    const p = rows[0];
    if (!p) return notFound(reply);
    const num = (v: string | number | null) => (v === null ? null : Number(v));
    const natal = computeNatal({ birthDate: p.birth_date, birthTime: p.birth_time, timeZone: p.time_zone, latitude: num(p.latitude), longitude: num(p.longitude) });
    if (!natal.ok) return reply.status(422).send({ error: natal.code, message: 'Arkadaşınızın haritası şu anda hesaplanamıyor.' });
    return {
      id: link.id,
      takmaAd: link.nickname ?? DEFAULT_FRIEND_NAME,
      buyukUclu: signsOnly(bigThree(natal.chart)),
      saatBiliniyor: natal.chart.timeKnown,
    };
  });

  /** Takma ad yalnız bu tarafın görünümünü değiştirir; karşı tarafa gösterilmez. null → varsayılan ad. */
  app.put<{ Params: { id: string } }>('/v1/arkadaslar/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!UUID.test(request.params.id)) return notFound(reply);
    const b = RenameBody.safeParse(request.body);
    if (!b.success) return badBody(reply, 'Takma ad 1–40 karakter olmalı.');
    const { rows } = await db.query<{ id: string }>(
      `update friendships set nickname_low = case when user_low = $2 then $3 else nickname_low end,
                              nickname_high = case when user_high = $2 then $3 else nickname_high end
        where public_id = $1 and (user_low = $2 or user_high = $2) returning public_id::text as id`,
      [request.params.id, user.userId, b.data.takmaAd],
    );
    if (!rows[0]) return notFound(reply);
    return { id: rows[0].id, takmaAd: b.data.takmaAd ?? DEFAULT_FRIEND_NAME, takmaAdVerildi: b.data.takmaAd !== null };
  });

  /** Arkadaşlığı kaldırma: iki tarafın erişimi hemen biter (satır silinir; rıza geri alınmış sayılır). */
  app.delete<{ Params: { id: string } }>('/v1/arkadaslar/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!UUID.test(request.params.id)) return notFound(reply);
    const { rows } = await db.query('delete from friendships where public_id = $1 and (user_low = $2 or user_high = $2) returning 1', [request.params.id, user.userId]);
    if (!rows.length) return notFound(reply);
    request.log.info({ olay: 'arkadaslik_sonlandir', arkadaslik: request.params.id }, 'arkadaşlık');
    return reply.status(204).send();
  });
}
