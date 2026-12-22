import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { L, locale } from '../i18n/locale.ts';
import { consentVersionFor } from '../privacy/consents.ts';
import type { Db } from '../db/types.ts';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { bigThree } from '../astrology/natal-details.ts';
import { computeNatal } from '../astrology/natal.ts';
import {
  blockBetween,
  defaultFriendName,
  eligibility,
  ELIGIBILITY_MESSAGES,
  formatCode,
  FRIEND_CONSENT_VERSION,
  FRIEND_UPDATE_CONSENT_VERSION,
  friendLink,
  hashCode,
  INVITE_TTL_HOURS,
  inviteExpiry,
  MAX_ACTIVE_INVITES,
  MAX_BLOCKS,
  MAX_FRIENDS,
  MAX_INVITES_PER_DAY,
  MAX_REPORTS_PER_DAY,
  newInviteCode,
  normalizeCode,
  REPORT_REASONS,
} from './friends.ts';

/**
 * Arkadaşlarım uç noktaları. Günlüğe kişisel veri yazılmaz: yalnız olay adı ve arkadaşlığın/davetin genel kimliği
 * (kullanıcı kimliği, e-posta, kod, takma ad yazılmaz). Davet kodu yalnız istek gövdesinde gelir (adreste değil).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Nickname = z.string().trim().min(1).max(40).refine((v) => !/[\u0000-\u001f]/.test(v), 'Geçersiz karakter.');
// gorunenAd (K6): karşı tarafa gösterilecek isteğe bağlı ad (takmaAd'dan farklı: takma ad yalnız kendi görünümünüzdür).
// riza: astrolojik bilgilerin paylaşımına açık rıza; dogrulamaRiza: görünen ad ve kullanıcı kodunun (hesap doğrulama bilgisi)
// paylaşımına ayrı açık rıza (avukat m.7). dogrulamaRiza şemada isteğe bağlıdır: eski uygulama önce sürüm uyuşmazlığı (409) alır.
const InviteBody = z.object({ riza: z.literal(true), dogrulamaRiza: z.boolean().optional(), rizaSurumu: z.string().max(40), gorunenAd: Nickname.optional() }).strict();
// onay: eski uygulamaların gönderdiği son onay alanı; artık aranmaz (kullanıcı kararı 22.12.2026: ikinci onay adımı yok), zararsız kabul edilir.
const AcceptBody = z.object({ kod: z.string().max(20), riza: z.literal(true), dogrulamaRiza: z.boolean().optional(), rizaSurumu: z.string().max(40), takmaAd: Nickname.optional(), onay: z.boolean().optional(), gorunenAd: Nickname.optional() }).strict();
const UpdateConsentBody = z.object({ riza: z.literal(true), rizaSurumu: z.string().max(40) }).strict();
const PreviewBody = z.object({ kod: z.string().max(20) }).strict();
const ReportBody = z.object({ neden: z.enum(REPORT_REASONS), aciklama: z.string().trim().min(1).max(500).optional(), engelle: z.boolean().optional() }).strict();
const RenameBody = z.object({ takmaAd: Nickname.nullable() }).strict();

const notFound = (reply: FastifyReply) => reply.status(404).send({ error: 'NOT_FOUND', message: L('Kayıt bulunamadı.', 'Not found.') });
const badBody = (reply: FastifyReply, message = L('İstek geçersiz.', 'The request is invalid.')) => reply.status(422).send({ error: 'VALIDATION_FAILED', message });
const versionMismatch = (reply: FastifyReply) =>
  reply.status(409).send({ error: 'CONSENT_VERSION_MISMATCH', message: L('Onay metni güncellendi. Lütfen uygulamayı güncelleyip metni yeniden okuyun.', 'The consent text has been updated. Please update the app and read the text again.'), rizaSurumu: currentFriendVersion() });
/** K8: istek dilindeki güncel arkadaşlık onay metni sürümü (İngilizce: FRIEND_CONSENT_VERSION + "-en1"). */
const currentFriendVersion = () => consentVersionFor(FRIEND_CONSENT_VERSION);
/** Avukat m.9: Gizlilik Güncellemesi rıza metninin istek dilindeki sürümü. */
const currentUpdateVersion = () => consentVersionFor(FRIEND_UPDATE_CONSENT_VERSION);
const verifyConsentMissing = (reply: FastifyReply) =>
  reply.status(422).send({ error: 'VERIFY_CONSENT_REQUIRED', message: L('Devam etmek için hesap doğrulama bilgilerinin paylaşımına ilişkin onay kutusunu da işaretleyin.', 'To continue, please also check the box for sharing your account verification information.') });
const iso = (v: Date | string) => new Date(v).toISOString();
// Kabul ucunda tahmin denemesi sınırı (genel sınırdan ayrı); davet oluşturmada ayrıca günlük sınır veritabanında sayılır.
const ACCEPT_LIMIT = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };
const INVITE_LIMIT = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };
const BLOCK_LIMIT = { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } };
const REPORT_LIMIT = { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } };

type InviteRow = { id: string; inviter: string; created_at: Date | string; consent_version: string; dil: 'tr' | 'en'; inviter_label: string | null; verify_consent_at: Date | string | null };
type InviteCheck = 'INVALID' | 'SELF' | 'ALREADY' | 'BLOCKED_BY_ME' | InviteRow;

/**
 * Kod denetimi (önizleme ve kabulde aynı kural): geçerli, kullanılmamış, süresi dolmamış, kendi kodu değil, davet eden hâlâ uygun,
 * zaten arkadaş değil ve iki yönde de engel yok. Davet eden kabul edeni engellemişse kod "geçersiz" görünür (engel belli edilmez).
 */
async function checkInvite(db: Db, code: string, userId: string, now: Date, appTimeZone: string, lock: boolean): Promise<InviteCheck> {
  const inv = await db.query<InviteRow>(
    `select id::text as id, inviter_user_id::text as inviter, created_at, consent_version, dil, inviter_label, verify_consent_at from friend_invites
      where code_hash = $1 and used_at is null and expires_at > $2${lock ? ' for update' : ''}`,
    [hashCode(code), now],
  );
  const i = inv.rows[0];
  if (!i) return 'INVALID';
  if (i.inviter === String(userId)) return 'SELF';
  // Davet eden, davetten sonra "Kendim" profilini silmişse tetikleyici daveti de siler; yine de yaş/profil yeniden denetlenir.
  const inviterOk = await eligibility(db, i.inviter, now, appTimeZone);
  if (!inviterOk.ok) return 'INVALID';
  const block = await blockBetween(db, String(userId), i.inviter);
  if (block === 'o') return 'INVALID';
  if (block === 'ben') return 'BLOCKED_BY_ME';
  const [low, high] = BigInt(i.inviter) < BigInt(userId) ? [i.inviter, String(userId)] : [String(userId), i.inviter];
  const exists = await db.query('select 1 from friendships where user_low = $1 and user_high = $2', [low, high]);
  if (exists.rows.length) return 'ALREADY';
  return i;
}

const invalidCode = (reply: FastifyReply) => reply.status(404).send({ error: 'INVITE_INVALID', message: L('Davet kodu geçersiz, kullanılmış ya da süresi dolmuş. Arkadaşınızdan yeni bir kod isteyebilirsiniz.', 'This invitation code is invalid, already used, or expired. You can ask your friend for a new code.') });
const selfCode = (reply: FastifyReply) => reply.status(422).send({ error: 'INVITE_SELF', message: L('Kendi davet kodunuzu kabul edemezsiniz. Kodu arkadaşınıza gönderin.', 'You can’t accept your own invitation code. Send the code to your friend.') });
const alreadyFriends = (reply: FastifyReply) => reply.status(409).send({ error: 'ALREADY_FRIENDS', message: L('Bu kişiyle zaten arkadaşsınız.', 'You’re already friends with this person.') });
const blockedByMe = (reply: FastifyReply) =>
  reply.status(409).send({ error: 'BLOCKED', message: L('Bu kişiyi engellediniz. Arkadaş olmak için önce engeli kaldırın.', 'You have blocked this person. To become friends, remove the block first.') });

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
    // Karşı tarafın görünen adı (kendisinin verdiği) ve Poseidon Astro kullanıcı kodu: kimle bağlı olduğunuzu görmeniz için.
    // Yalnız karşı taraf doğrulama bilgisinin paylaşımına açık rıza verdiyse gösterilir (avukat m.7; 0050 öncesi arkadaşlıklarda
    // taraf "Gizlilik Güncellemesi" onayını verene kadar boş). Maskelenmiş e-posta hiçbir yanıtta yoktur (avukat m.8).
    const friends = await db.query<{ id: string; nickname: string | null; created_at: Date | string; mine: boolean; other_label: string | null; other_code: string | null; other_ok: boolean; my_ok: boolean }>(
      `select f.public_id::text as id, case when f.user_low = $1 then f.nickname_low else f.nickname_high end as nickname, f.created_at,
              (f.inviter_user_id = $1) as mine, case when f.inviter_user_id = $1 then f.accepter_label else f.inviter_label end as other_label,
              o.poseidon_id as other_code,
              (case when f.inviter_user_id = $1 then f.accepter_verify_consent_at else f.inviter_verify_consent_at end) is not null as other_ok,
              (case when f.inviter_user_id = $1 then f.inviter_verify_consent_at else f.accepter_verify_consent_at end) is not null as my_ok
         from friendships f join users o on o.id = (case when f.user_low = $1 then f.user_high else f.user_low end)
        where f.user_low = $1 or f.user_high = $1 order by f.created_at, f.id`,
      [user.userId],
    );
    const me = await db.query<{ code: string }>('select poseidon_id as code from users where id = $1', [user.userId]);
    const invites = await db.query<{ id: string; created_at: Date | string; expires_at: Date | string }>(
      `select public_id::text as id, created_at, expires_at from friend_invites
        where inviter_user_id = $1 and used_at is null and expires_at > $2 order by created_at`,
      [user.userId, now],
    );
    return {
      uygun: el.ok,
      uygunsuzluk: el.ok ? null : { kod: el.code, mesaj: ELIGIBILITY_MESSAGES[el.code] },
      rizaSurumu: currentFriendVersion(),
      kullaniciKodum: me.rows[0]?.code ?? null,
      // Avukat m.9: bu kullanıcının doğrulama rızası olmayan (0050 öncesi) arkadaşlıkları varsa "Gizlilik Güncellemesi" gösterilir.
      gizlilikGuncellemesi: friends.rows.some((r) => !r.my_ok),
      guncellemeRizaSurumu: currentUpdateVersion(),
      sinirlar: { aktifDavet: MAX_ACTIVE_INVITES, arkadas: MAX_FRIENDS, davetSaat: INVITE_TTL_HOURS },
      arkadaslar: friends.rows.map((r) => ({
        id: r.id, takmaAd: r.nickname ?? defaultFriendName(), takmaAdVerildi: r.nickname !== null, baslangic: iso(r.created_at),
        davetEdenBenim: r.mine, kisi: r.other_ok ? { gorunenAd: r.other_label, kullaniciKodu: r.other_code } : { gorunenAd: null, kullaniciKodu: null },
      })),
      davetler: invites.rows.map((r) => ({ id: r.id, olusturma: iso(r.created_at), gecerlilikBitis: iso(r.expires_at) })),
    };
  });

  /** Davet oluşturma: davet edenin açık rızası (kendi haritasının, kodu kabul edecek kişiyle paylaşılması) burada alınır. */
  app.post('/v1/arkadaslar/davet', INVITE_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = InviteBody.safeParse(request.body);
    if (!b.success) return badBody(reply, L('Davet için paylaşım onayını işaretleyin.', 'To create an invitation, please check the sharing consent box.'));
    if (b.data.rizaSurumu !== currentFriendVersion()) return versionMismatch(reply);
    if (b.data.dogrulamaRiza !== true) return verifyConsentMissing(reply);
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
        `insert into friend_invites (inviter_user_id, code_hash, consent_version, created_at, expires_at, dil, inviter_label, verify_consent_at)
         values ($1, $2, $3, $4, $5, $6, $7, $4) returning public_id::text as id`,
        [user.userId, hashCode(code), currentFriendVersion(), now, expiresAt, locale(), b.data.gorunenAd ?? null],
      );
      return { id: rows[0]!.id, code, expiresAt };
    });
    if (out === 'FRIEND_LIMIT') return reply.status(409).send({ error: 'FRIEND_LIMIT', message: L(`En fazla ${MAX_FRIENDS} arkadaş eklenebilir.`, `You can add up to ${MAX_FRIENDS} friends.`) });
    if (out === 'ACTIVE_LIMIT') return reply.status(409).send({ error: 'INVITE_LIMIT', message: L(`Aynı anda en fazla ${MAX_ACTIVE_INVITES} açık davetiniz olabilir. Kullanılmayan bir daveti iptal edebilirsiniz.`, `You can have up to ${MAX_ACTIVE_INVITES} open invitations at a time. You can cancel an unused invitation.`) });
    if (out === 'DAILY_LIMIT') return reply.status(429).send({ error: 'INVITE_DAILY_LIMIT', message: L('Bugün için davet sınırına ulaştınız. Lütfen yarın yeniden deneyin.', 'You’ve reached today’s invitation limit. Please try again tomorrow.') });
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

  /**
   * K6 · kod önizleme (isteğe bağlı kolaylık): kabul eden, bağlantı kurulmadan önce kimle bağlanacağını (davet edenin görünen
   * adı ve Poseidon Astro kullanıcı kodu) görür; yalnız davet eden davet oluştururken doğrulama bilgisinin paylaşımına açık rıza
   * verdiyse (0050 öncesi davetlerde ikisi de null). Bağlantı kurmaz, kodu kullanmaz; kabul ucuyla aynı denetimler ve aynı
   * istek sınırı. Başka veri dönmez.
   */
  app.post('/v1/arkadaslar/kod-onizleme', ACCEPT_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = PreviewBody.safeParse(request.body);
    if (!b.success) return badBody(reply);
    const code = normalizeCode(b.data.kod);
    if (!code) return invalidCode(reply);
    const now = deps.now();
    const el = await eligibility(db, user.userId, now, appTimeZone);
    if (!el.ok) return ineligible(reply, el.code);
    const i = await checkInvite(db, code, user.userId, now, appTimeZone, false);
    if (i === 'INVALID') return invalidCode(reply);
    if (i === 'SELF') return selfCode(reply);
    if (i === 'ALREADY') return alreadyFriends(reply);
    if (i === 'BLOCKED_BY_ME') return blockedByMe(reply);
    if (!i.verify_consent_at) return { davetEden: { gorunenAd: null, kullaniciKodu: null }, rizaSurumu: currentFriendVersion() };
    const inviter = await db.query<{ code: string }>('select poseidon_id as code from users where id = $1', [i.inviter]);
    return { davetEden: { gorunenAd: i.inviter_label, kullaniciKodu: inviter.rows[0]?.code ?? null }, rizaSurumu: currentFriendVersion() };
  });

  /**
   * Kabul: kabul edenin iki ayrı açık rızası (doğrulama bilgisi ve astrolojik paylaşım) burada alınır. Kod tek kullanımlık;
   * süresi dolmuş, kullanılmış ya da kendi kodu reddedilir. Önizleme ya da ayrı bir son onay şartı yoktur (kullanıcı kararı 22.12.2026).
   */
  app.post('/v1/arkadaslar/kabul', ACCEPT_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = AcceptBody.safeParse(request.body);
    if (!b.success) return badBody(reply, L('Kabul için davet kodunu girin ve paylaşım onayını işaretleyin.', 'To accept, enter the invitation code and check the sharing consent box.'));
    if (b.data.rizaSurumu !== currentFriendVersion()) return versionMismatch(reply);
    if (b.data.dogrulamaRiza !== true) return verifyConsentMissing(reply);
    const code = normalizeCode(b.data.kod);
    if (!code) return invalidCode(reply);
    const now = deps.now();
    const el = await eligibility(db, user.userId, now, appTimeZone);
    if (!el.ok) return ineligible(reply, el.code);
    const out = await db.transaction(async (tx) => {
      const i = await checkInvite(tx, code, user.userId, now, appTimeZone, true);
      if (typeof i === 'string') return i;
      const [low, high] = BigInt(i.inviter) < BigInt(user.userId) ? [i.inviter, String(user.userId)] : [String(user.userId), i.inviter];
      await tx.query('select id from users where id = any($1::bigint[]) order by id for update', [[low, high]]);
      // Kilitten sonra yeniden: aynı anda iki kabul ya da engel yarışmasın.
      const exists = await tx.query('select 1 from friendships where user_low = $1 and user_high = $2', [low, high]);
      if (exists.rows.length) return 'ALREADY' as const;
      if (await blockBetween(tx, String(user.userId), i.inviter)) return 'INVALID' as const;
      const counts = await tx.query<{ u: string; n: number }>(
        `select u::text as u, (select count(*)::int from friendships where user_low = u or user_high = u) as n from unnest($1::bigint[]) as u`,
        [[low, high]],
      );
      if (counts.rows.some((r) => r.n >= MAX_FRIENDS)) return 'FRIEND_LIMIT' as const;
      await tx.query('update friend_invites set used_at = $2 where id = $1', [i.id, now]);
      const accepterIsLow = low === String(user.userId);
      const nick = b.data.takmaAd ?? null;
      const { rows } = await tx.query<{ id: string }>(
        `insert into friendships (user_low, user_high, inviter_user_id, consent_version, inviter_consent_at, accepter_consent_at, nickname_low, nickname_high, created_at,
                                  inviter_dil, accepter_consent_version, accepter_dil, inviter_label, accepter_label,
                                  inviter_verify_consent_at, inviter_verify_consent_version, accepter_verify_consent_at, accepter_verify_consent_version)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $6, $9, $10, $11, $12, $13, $14, $15, $6, $10) returning public_id::text as id`,
        [low, high, i.inviter, i.consent_version, i.created_at, now, accepterIsLow ? nick : null, accepterIsLow ? null : nick,
          i.dil, currentFriendVersion(), locale(), i.inviter_label, b.data.gorunenAd ?? null,
          i.verify_consent_at, i.verify_consent_at ? i.consent_version : null],
      );
      return { id: rows[0]!.id };
    });
    if (out === 'INVALID') return invalidCode(reply);
    if (out === 'SELF') return selfCode(reply);
    if (out === 'ALREADY') return alreadyFriends(reply);
    if (out === 'BLOCKED_BY_ME') return blockedByMe(reply);
    if (out === 'FRIEND_LIMIT') return reply.status(409).send({ error: 'FRIEND_LIMIT', message: L(`En fazla ${MAX_FRIENDS} arkadaş eklenebilir.`, `You can add up to ${MAX_FRIENDS} friends.`) });
    request.log.info({ olay: 'arkadas_kabul', arkadaslik: out.id }, 'arkadaşlık');
    return reply.status(201).send({ id: out.id, takmaAd: b.data.takmaAd ?? defaultFriendName() });
  });

  /**
   * Avukat m.9 "Arkadaşlarım – Gizlilik Güncellemesi": var olan arkadaşlıklarda (doğrulama rızası olmayan) bu kullanıcının
   * görünen adının ve kullanıcı kodunun karşı tarafa gösterilmesine açık rıza. Verilmezse ("Şimdi Değil") hiçbir şey
   * değişmez: o arkadaşlıklarda doğrulama bilgisi gösterilmez, diğer özellikler çalışmaya devam eder.
   */
  app.post('/v1/arkadaslar/gizlilik-guncellemesi', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = UpdateConsentBody.safeParse(request.body);
    if (!b.success) return badBody(reply, L('Devam etmek için onay kutusunu işaretleyin.', 'To continue, please check the consent box.'));
    if (b.data.rizaSurumu !== currentUpdateVersion()) {
      return reply.status(409).send({ error: 'CONSENT_VERSION_MISMATCH', message: L('Onay metni güncellendi. Lütfen uygulamayı güncelleyip metni yeniden okuyun.', 'The consent text has been updated. Please update the app and read the text again.'), rizaSurumu: currentUpdateVersion() });
    }
    const now = deps.now();
    const { rows } = await db.query<{ n: number }>(
      `with u as (
         update friendships set
           inviter_verify_consent_at = case when inviter_user_id = $1 and inviter_verify_consent_at is null then $2 else inviter_verify_consent_at end,
           inviter_verify_consent_version = case when inviter_user_id = $1 and inviter_verify_consent_at is null then $3 else inviter_verify_consent_version end,
           accepter_verify_consent_at = case when inviter_user_id <> $1 and accepter_verify_consent_at is null then $2 else accepter_verify_consent_at end,
           accepter_verify_consent_version = case when inviter_user_id <> $1 and accepter_verify_consent_at is null then $3 else accepter_verify_consent_version end
          where (user_low = $1 or user_high = $1)
            and ((inviter_user_id = $1 and inviter_verify_consent_at is null) or (inviter_user_id <> $1 and accepter_verify_consent_at is null))
          returning 1)
       select count(*)::int as n from u`,
      [user.userId, now, currentUpdateVersion()],
    );
    request.log.info({ olay: 'arkadas_gizlilik_guncellemesi' }, 'arkadaşlık');
    return reply.status(201).send({ guncellenen: rows[0]?.n ?? 0, rizaSurumu: currentUpdateVersion() });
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
    if (!natal.ok) return reply.status(422).send({ error: natal.code, message: L('Arkadaşınızın haritası şu anda hesaplanamıyor.', 'Your friend’s chart can’t be calculated right now.') });
    return {
      id: link.id,
      takmaAd: link.nickname ?? defaultFriendName(),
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
    if (!b.success) return badBody(reply, L('Takma ad 1–40 karakter olmalı.', 'The nickname must be 1–40 characters.'));
    const { rows } = await db.query<{ id: string }>(
      `update friendships set nickname_low = case when user_low = $2 then $3 else nickname_low end,
                              nickname_high = case when user_high = $2 then $3 else nickname_high end
        where public_id = $1 and (user_low = $2 or user_high = $2) returning public_id::text as id`,
      [request.params.id, user.userId, b.data.takmaAd],
    );
    if (!rows[0]) return notFound(reply);
    return { id: rows[0].id, takmaAd: b.data.takmaAd ?? defaultFriendName(), takmaAdVerildi: b.data.takmaAd !== null };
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

  /**
   * K6 · engelleme: arkadaşlık silinir (iki tarafın erişimi hemen biter) ve bu kişiyle iki yönde de yeni davet kabul edilemez.
   * Engel listesinde görünen ad, engelleyenin verdiği takma ad ya da karşı tarafın görünen adıdır; karşı tarafa bildirilmez.
   */
  async function blockFriend(tx: Db, userId: string, friendshipId: string, now: Date): Promise<{ blockId: string; other: string } | 'NOT_FOUND'> {
    // code_shown: karşı tarafın doğrulama rızası varsa engel listesinde kullanıcı kodu gösterilir; yoksa yalnız takma ad.
    const f = await tx.query<{ other: string; label: string | null; other_ok: boolean }>(
      `delete from friendships where public_id = $1 and (user_low = $2 or user_high = $2)
       returning (case when user_low = $2 then user_high else user_low end)::text as other,
                 coalesce(case when user_low = $2 then nickname_low else nickname_high end,
                          case when (case when inviter_user_id = $2 then accepter_verify_consent_at else inviter_verify_consent_at end) is not null
                               then (case when inviter_user_id = $2 then accepter_label else inviter_label end) end) as label,
                 (case when inviter_user_id = $2 then accepter_verify_consent_at else inviter_verify_consent_at end) is not null as other_ok`,
      [friendshipId, userId],
    );
    const row = f.rows[0];
    if (!row) return 'NOT_FOUND';
    const n = await tx.query<{ n: number }>('select count(*)::int as n from friend_blocks where blocker_user_id = $1', [userId]);
    if ((n.rows[0]?.n ?? 0) >= MAX_BLOCKS) throw new BlockLimit();
    const b = await tx.query<{ id: string }>(
      `insert into friend_blocks (blocker_user_id, blocked_user_id, label, created_at, code_shown) values ($1, $2, $3, $4, $5)
       on conflict (blocker_user_id, blocked_user_id) do update set label = coalesce(friend_blocks.label, excluded.label),
                                                                    code_shown = friend_blocks.code_shown or excluded.code_shown
       returning public_id::text as id`,
      [userId, row.other, row.label, now, row.other_ok],
    );
    return { blockId: b.rows[0]!.id, other: row.other };
  }
  class BlockLimit extends Error {}
  const blockLimit = (reply: FastifyReply) => reply.status(409).send({ error: 'BLOCK_LIMIT', message: L(`En fazla ${MAX_BLOCKS} kişiyi engelleyebilirsiniz.`, `You can block up to ${MAX_BLOCKS} people.`) });

  app.post<{ Params: { id: string } }>('/v1/arkadaslar/:id/engelle', BLOCK_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!UUID.test(request.params.id)) return notFound(reply);
    let out: Awaited<ReturnType<typeof blockFriend>>;
    try {
      out = await db.transaction((tx) => blockFriend(tx, user.userId, request.params.id, deps.now()));
    } catch (e) {
      if (e instanceof BlockLimit) return blockLimit(reply);
      throw e;
    }
    if (out === 'NOT_FOUND') return notFound(reply);
    request.log.info({ olay: 'arkadas_engelle', engel: out.blockId }, 'arkadaşlık');
    return reply.status(201).send({ id: out.blockId });
  });

  app.get('/v1/arkadaslar/engellenenler', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const { rows } = await db.query<{ id: string; label: string | null; code: string | null; created_at: Date | string }>(
      `select b.public_id::text as id, b.label, case when b.code_shown then u.poseidon_id end as code, b.created_at
         from friend_blocks b join users u on u.id = b.blocked_user_id
        where b.blocker_user_id = $1 order by b.created_at desc, b.id desc`,
      [user.userId],
    );
    return { engellenenler: rows.map((r) => ({ id: r.id, ad: r.label ?? defaultFriendName(), kullaniciKodu: r.code, olusturma: iso(r.created_at) })) };
  });

  /** Engeli kaldırma: yalnız yeni davetlere yeniden izin verir; eski arkadaşlık geri gelmez (yeni davet ve iki tarafın onayı gerekir). */
  app.delete<{ Params: { id: string } }>('/v1/arkadaslar/engellenenler/:id', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!UUID.test(request.params.id)) return notFound(reply);
    const { rows } = await db.query('delete from friend_blocks where public_id = $1 and blocker_user_id = $2 returning 1', [request.params.id, user.userId]);
    if (!rows.length) return notFound(reply);
    request.log.info({ olay: 'arkadas_engel_kaldir', engel: request.params.id }, 'arkadaşlık');
    return reply.status(204).send();
  });

  /**
   * K6 · kötüye kullanım bildirimi: arkadaş (arkadaşlık kimliği) ya da engellenen kişi (engel kimliği) için. Neden listeden seçilir,
   * isteğe bağlı kısa açıklama (≤500). İsteğe bağlı olarak aynı anda engeller. Bildirim karşı tarafa söylenmez; yönetim listesinde görünür.
   */
  app.post<{ Params: { id: string } }>('/v1/arkadaslar/:id/bildir', REPORT_LIMIT, async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!UUID.test(request.params.id)) return notFound(reply);
    const b = ReportBody.safeParse(request.body);
    if (!b.success) return badBody(reply, L('Bir neden seçin; açıklama en fazla 500 karakter olabilir.', 'Choose a reason; the description can be up to 500 characters.'));
    const now = deps.now();
    let out: { id: string; engellendi: boolean } | 'NOT_FOUND' | 'DAILY_LIMIT';
    try {
      out = await db.transaction(async (tx) => {
        await tx.query('select id from users where id = $1 for update', [user.userId]);
        const day = await tx.query<{ n: number }>('select count(*)::int as n from friend_reports where reporter_user_id = $1 and created_at > $2',
          [user.userId, new Date(now.getTime() - 24 * 60 * 60 * 1000)]);
        if ((day.rows[0]?.n ?? 0) >= MAX_REPORTS_PER_DAY) return 'DAILY_LIMIT' as const;
        const target = await tx.query<{ other: string }>(
          `select (case when user_low = $2 then user_high else user_low end)::text as other from friendships where public_id = $1 and (user_low = $2 or user_high = $2)
           union all
           select blocked_user_id::text from friend_blocks where public_id = $1 and blocker_user_id = $2`,
          [request.params.id, user.userId],
        );
        const other = target.rows[0]?.other;
        if (!other) return 'NOT_FOUND' as const;
        const r = await tx.query<{ id: string }>(
          'insert into friend_reports (reporter_user_id, reported_user_id, reason, note, created_at) values ($1, $2, $3, $4, $5) returning public_id::text as id',
          [user.userId, other, b.data.neden, b.data.aciklama ?? null, now],
        );
        let engellendi = false;
        if (b.data.engelle) engellendi = (await blockFriend(tx, user.userId, request.params.id, now)) !== 'NOT_FOUND';
        return { id: r.rows[0]!.id, engellendi };
      });
    } catch (e) {
      if (e instanceof BlockLimit) return blockLimit(reply);
      throw e;
    }
    if (out === 'NOT_FOUND') return notFound(reply);
    if (out === 'DAILY_LIMIT') return reply.status(429).send({ error: 'REPORT_DAILY_LIMIT', message: L('Bugün için bildirim sınırına ulaştınız. Lütfen yarın yeniden deneyin.', 'You’ve reached today’s report limit. Please try again tomorrow.') });
    request.log.info({ olay: 'arkadas_bildir', bildirim: out.id }, 'arkadaşlık');
    return reply.status(201).send(out);
  });
}
