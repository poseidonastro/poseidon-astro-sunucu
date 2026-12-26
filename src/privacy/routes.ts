import { processAppleRevocations } from '../auth/apple-account.ts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { L, locale } from '../i18n/locale.ts';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { CONSENT_KINDS, consentVersionFor, currentConsents, NOTICE_CHANNELS, recordConsent, recordNoticeShown, versionLocale } from './consents.ts';
import { EARLY_PERFORMANCE_VERSION, PRE_CONTRACT_EN_ACCEPTED } from './pre-contract.ts';
import { PRIVACY_POLICY_VERSION } from '../web/privacy-policy-page.ts';
import { deleteAccount } from './account-deletion.ts';
import { acceptedTermsVersion, TERMS_VERSION } from './terms.ts';

/** Kullanım Koşulları onayı (§2): istemci, ekranda gösterdiği ve kullanıcının kabul ettiği sürümü gönderir. */
const TermsBody = z.object({ surum: z.string().max(64) }).strict();
const NoticeBody = z.object({ kanal: z.enum(NOTICE_CHANNELS) }).strict();

const ConsentBody = z.object({
  kind: z.enum(CONSENT_KINDS),
  documentVersion: z.string().regex(/^[0-9A-Za-z._-]{1,32}$/),
  granted: z.boolean(),
});

/** Yanlışlıkla silmeye karşı istemci bu metni aynen göndermelidir. */
/** Onay metni (Türkçe büyük harf, noktalı İ; CLAUDE.md). Eski uygulama sürümlerinin gönderdiği "HESABIMI SIL" ve küçük harfli
 * yazımlar da kabul edilir: karşılaştırma İ/ı farkı, büyük-küçük harf ve boşluklar normalleştirilerek yapılır. */
export const DELETE_CONFIRMATION = 'HESABIMI SİL';
export const normalizeConfirmation = (s: string) => s.trim().replace(/İ/g, 'I').replace(/ı/g, 'i').toLowerCase().replace(/\s+/g, ' ');
const DeleteBody = z.object({ confirm: z.string().max(64).refine((v) => normalizeConfirmation(v) === normalizeConfirmation(DELETE_CONFIRMATION)) });

export function registerPrivacyRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const { db } = deps;

  app.get('/v1/me/consents', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    return { consents: await currentConsents(db, user.userId) };
  });

  app.post('/v1/me/consents', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = ConsentBody.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'INVALID_BODY', message: L('Onay türü, doküman sürümü ve durum gerekli.', 'Consent type, document version, and status are required.') });
    }
    // Koşul onayı yalnız kendi uç noktasından ve yürürlükteki sürümle kaydedilir (sürüm denetimi orada).
    if (body.data.kind === 'terms_of_use') {
      return reply.status(400).send({ error: 'INVALID_BODY', message: L('Kullanım koşulları onayı /v1/me/kosullar-onayi ile verilir.', 'Acceptance of the Terms of Use is recorded via /v1/me/kosullar-onayi.') });
    }
    // Aydınlatma rıza değildir; gösterim kaydı yalnız /v1/me/aydinlatma ile, sunucunun sürümüyle (K113).
    if (body.data.kind === 'privacy_notice') {
      return reply.status(400).send({ error: 'INVALID_BODY', message: L('Aydınlatma gösterimi /v1/me/aydinlatma ile kaydedilir.', 'Display of the privacy notice is recorded via /v1/me/aydinlatma.') });
    }
    // K8: sürüm kimliğinin dili istek diliyle aynı olmalı (İngilizce metnin kimliği "-en1" ile biter). Sunucunun bildiği
    // İngilizce metinlerde kimlik ayrıca güncel İngilizce kimlikle aynı olmalı. Türkçe isteklerde önceki davranış korunur.
    const v = body.data.documentVersion;
    // Avukat m.1: erken ifa onayı yalnız yürürlükteki metin sürümüyle (istek dilinde) kaydedilir.
    if (body.data.kind === 'early_performance' && v !== consentVersionFor(EARLY_PERFORMANCE_VERSION)) {
      return reply.status(409).send({
        error: 'CONSENT_VERSION_MISMATCH',
        message: L('Onay metni güncellendi. Lütfen uygulamayı güncelleyip metni yeniden okuyun.', 'The consent text has been updated. Please update the app and read the text again.'),
        currentVersion: consentVersionFor(EARLY_PERFORMANCE_VERSION),
      });
    }
    if (versionLocale(v) !== locale() || (locale() === 'en' && body.data.kind === 'pre_contract' && !PRE_CONTRACT_EN_ACCEPTED.some((x) => v === consentVersionFor(x)))) {
      return reply.status(409).send({
        error: 'CONSENT_LANGUAGE_MISMATCH',
        message: L('Onay metninin sürümü uygulama diliyle uyuşmuyor. Lütfen uygulamayı güncelleyip metni yeniden okuyun.', 'The consent text version does not match the app language. Please update the app and read the text again.'),
      });
    }
    await recordConsent(db, user.userId, body.data.kind, v, body.data.granted, deps.now());
    return reply.status(201).send({ consents: await currentConsents(db, user.userId) });
  });

  /**
   * Kullanım Koşulları ve Abonelik Sözleşmesi onayı (avukat imzalı metin §2): "okudum, kabul ediyorum, 18 yaşını doldurdum" (K115; 29.11.2026 öncesi "18 yaşından büyüğüm").
   * İlk girişte, koşul sürümü değişince ve her satın almadan önce (premium_terms ile birlikte) çağrılır; her çağrı
   * consents tablosuna terms_of_use türünde yeni satır ekler (ispat). Yalnız yürürlükteki sürüm kabul edilir.
   */
  app.post('/v1/me/kosullar-onayi', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = TermsBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: L('Koşul sürümü gerekli.', 'The terms version is required.') });
    // K8: istek dilindeki güncel sürüm (İngilizce: TERMS_VERSION + "-en1"); başka dilin sürümü de uyuşmazlıktır.
    const current = consentVersionFor(TERMS_VERSION);
    if (body.data.surum !== current) {
      return reply.status(409).send({
        error: 'TERMS_VERSION_MISMATCH',
        message: L('Kullanım koşulları güncellendi. Lütfen güncel metni okuyup yeniden onaylayın.', 'The Terms of Use have been updated. Please read the current version and accept it again.'),
        currentTermsVersion: current,
      });
    }
    await recordConsent(db, user.userId, 'terms_of_use', current, true, deps.now());
    return reply.status(201).send({ termsVersion: await acceptedTermsVersion(db, user.userId), currentTermsVersion: current });
  });

  /**
   * Aydınlatma gösterim/teslim kaydı (avukat görüşü §12.2, K113). Rıza değildir: sürüm istemciden alınmaz, sunucunun
   * yayımladığı gizlilik politikası sürümü (PRIVACY_POLICY_VERSION) yazılır. Aynı sürüm ve kanal 24 saatte bir kez.
   */
  app.post('/v1/me/aydinlatma', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = NoticeBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: L('Gösterim kanalı gerekli.', 'The display channel is required.') });
    const surum = consentVersionFor(PRIVACY_POLICY_VERSION); // K8: İngilizce metnin gösterimi ayrı kimlikle
    const yazildi = await recordNoticeShown(db, user.userId, surum, body.data.kanal, deps.now());
    return reply.status(201).send({ surum, kanal: body.data.kanal, yazildi });
  });

  // KVKK m.11: kişisel verilere erişim hakkı. Kullanıcının tüm verisi tek JSON olarak.
  app.get('/v1/me/export', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const [account, identities, profiles, consents, entitlements, refunds, usage, friendships, friendInvites, friendBlocks, friendReports] = await Promise.all([
      db.query(
        `select public_id::text as id, poseidon_id as "poseidonKullaniciKodu", email, display_name as "displayName", locale, house_system as "houseSystem", node_type as "nodeType", ruler_system as "rulerSystem", created_at as "createdAt"
           from users where id = $1`,
        [user.userId],
      ),
      db.query(`select provider, email, created_at as "createdAt" from auth_identities where user_id = $1 order by id`, [user.userId]),
      db.query(
        `select public_id::text as id, subject, declaration_version as "declarationVersion", declared_at as "declaredAt",
                label, birth_date::text as "birthDate", to_char(birth_time, 'HH24:MI') as "birthTime",
                birth_time_accuracy as "birthTimeAccuracy", birth_place_name as "birthPlaceName",
                latitude::float8 as latitude, longitude::float8 as longitude, time_zone as "timeZone",
                residence_place_name as "residencePlaceName", residence_latitude::float8 as "residenceLatitude",
                residence_longitude::float8 as "residenceLongitude", residence_time_zone as "residenceTimeZone",
                consent_status as "rizaDurumu", consent_version as "rizaMetniSurumu", consent_at as "rizaTarihi",
                reference_code as "basvuruReferansKodu", created_at as "createdAt"
           from birth_profiles where user_id = $1 order by id`,
        [user.userId],
      ),
      db.query(
        `select kind, document_version as "documentVersion", granted, kanal, dil, created_at as "createdAt"
           from consents where user_id = $1 order by id`,
        [user.userId],
      ),
      db.query(
        `select source, product, starts_at as "startsAt", expires_at as "expiresAt", revoked_at as "revokedAt"
           from entitlements where user_id = $1 order by id`,
        [user.userId],
      ),
      db.query(
        `select public_id::text as id, reason, status, unused_days as "unusedDays", paid_until as "paidUntil",
                created_at as "createdAt", due_at as "dueAt", resolved_at as "resolvedAt"
           from refund_requests where user_id = $1 order by id`,
        [user.userId],
      ),
      // Kullanım takibi kayıtları (talimat 02.12.2026): yalnız olay türü, yakınlık türü, değişen alan bayrakları, modül, zaman.
      db.query(
        `select event as "olay", subject as "yakinlikTuru", date_changed as "tarihDegisti", time_changed as "saatDegisti",
                place_changed as "yerDegisti", module as "modul", platform, created_at as "createdAt"
           from usage_events where user_id = $1 order by id`,
        [user.userId],
      ),
      // Arkadaşlarım (09.12.2026): arkadaşlıklar (karşı tarafın kişisel verisi olmadan) ve açık rıza kayıtları
      db.query(
        `select public_id::text as id, case when user_low = $1 then nickname_low else nickname_high end as "takmaAd",
                (inviter_user_id = $1) as "davetEdenBenim",
                case when inviter_user_id = $1 then consent_version else accepter_consent_version end as "rizaMetniSurumu",
                case when inviter_user_id = $1 then inviter_dil else accepter_dil end as "rizaDili",
                case when inviter_user_id = $1 then inviter_consent_at else accepter_consent_at end as "rizaTarihim",
                case when inviter_user_id = $1 then inviter_label else accepter_label end as "gorunenAdim",
                case when inviter_user_id = $1 then inviter_verify_consent_version else accepter_verify_consent_version end as "dogrulamaRizaMetniSurumu",
                case when inviter_user_id = $1 then inviter_verify_consent_at else accepter_verify_consent_at end as "dogrulamaRizaTarihim",
                created_at as "baslangic"
           from friendships where user_low = $1 or user_high = $1 order by id`,
        [user.userId],
      ),
      db.query(
        `select public_id::text as id, consent_version as "rizaMetniSurumu", dil as "rizaDili", inviter_label as "gorunenAdim",
                verify_consent_at as "dogrulamaRizaTarihi", created_at as "createdAt", expires_at as "expiresAt", used_at as "usedAt"
           from friend_invites where inviter_user_id = $1 order by id`,
        [user.userId],
      ),
      // K6: kullanıcının koyduğu engeller (kendi verdiği ad) ve kendi yaptığı bildirimler (karşı tarafın verisi olmadan)
      db.query(`select public_id::text as id, label as "ad", created_at as "createdAt" from friend_blocks where blocker_user_id = $1 order by id`, [user.userId]),
      db.query(`select public_id::text as id, reason as "neden", note as "aciklama", created_at as "createdAt" from friend_reports where reporter_user_id = $1 order by id`, [user.userId]),
    ]);
    return reply
      .header('content-disposition', 'attachment; filename="poseidon-astro-verilerim.json"')
      .send({
        exportedAt: deps.now().toISOString(),
        account: account.rows[0] ?? null,
        loginMethods: identities.rows,
        birthProfiles: profiles.rows,
        consentHistory: consents.rows,
        premiumHistory: entitlements.rows,
        refundRequests: refunds.rows,
        usageEvents: usage.rows,
        friendships: friendships.rows,
        friendInvites: friendInvites.rows,
        friendBlocks: friendBlocks.rows,
        friendReports: friendReports.rows,
      });
  });

  // KVKK m.7 / m.11: silme hakkı. Hesap ve ona bağlı tüm veriler aktif sistemlerden kaldırılır; yedeklerdeki kopyalar
  // Gizlilik Politikası'ndaki sürede silinir (avukat cevabı 22.12.2026 m.4).
  // Yalnızca asgari ispat kaydı (silme kaydı + onay geçmişi özeti) 3 yıl tutulur; bkz. deletion-proof.ts.
  app.delete('/v1/me', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = DeleteBody.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({
        error: 'CONFIRMATION_REQUIRED',
        // İngilizce sürümde de sunucu Türkçe onay metnini denetler; uygulama onay verilince bu metni kendisi gönderir.
        message: L(`Hesabı silmek için onay metni gerekli: "${DELETE_CONFIRMATION}"`, `Deleting your account requires the confirmation text “${DELETE_CONFIRMATION}”. The app sends this text automatically when you confirm the deletion.`),
      });
    }
    const now = deps.now();
    // Silme, ispat kaydı ve Apple iptal kuyruğu tek işlemde (account-deletion.ts; hareketsiz hesap silme de aynı yolu kullanır).
    const revocations = await deleteAccount(db, user.userId, now, deps.secret);
    request.log.info('hesap silindi');
    // İptal hemen denenir; ulaşılamazsa günlük bakım işi yeniden dener (npm run db:purge). Silmeyi engellemez.
    if (revocations.length && deps.appleSiwa) {
      try {
        await processAppleRevocations(db, deps.appleSiwa, deps.secret, now, revocations);
      } catch (err) {
        request.log.warn({ reason: err instanceof Error ? err.message : 'bilinmiyor' }, 'Apple iptali ertelendi');
      }
    }
    return reply.status(204).send();
  });
}
