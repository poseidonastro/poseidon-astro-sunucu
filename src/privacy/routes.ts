import { enqueueAppleRevocations, processAppleRevocations } from '../auth/apple-account.ts';
import type { RectStorage } from '../rectification/storage.ts';
import { processFileDeletions } from '../rectification/documents.ts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { CONSENT_KINDS, currentConsents, NOTICE_CHANNELS, recordConsent, recordNoticeShown } from './consents.ts';
import { PRIVACY_POLICY_VERSION } from '../web/privacy-policy-page.ts';
import { recordDeletionProof } from './deletion-proof.ts';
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

export function registerPrivacyRoutes(app: FastifyInstance, deps: AuthDeps, rectStorage?: RectStorage): void {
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
      return reply.status(400).send({ error: 'INVALID_BODY', message: 'Onay türü, doküman sürümü ve durum gerekli.' });
    }
    // Koşul onayı yalnız kendi uç noktasından ve yürürlükteki sürümle kaydedilir (sürüm denetimi orada).
    if (body.data.kind === 'terms_of_use') {
      return reply.status(400).send({ error: 'INVALID_BODY', message: 'Kullanım koşulları onayı /v1/me/kosullar-onayi ile verilir.' });
    }
    // Aydınlatma rıza değildir; gösterim kaydı yalnız /v1/me/aydinlatma ile, sunucunun sürümüyle (K113).
    if (body.data.kind === 'privacy_notice') {
      return reply.status(400).send({ error: 'INVALID_BODY', message: 'Aydınlatma gösterimi /v1/me/aydinlatma ile kaydedilir.' });
    }
    await recordConsent(db, user.userId, body.data.kind, body.data.documentVersion, body.data.granted, deps.now());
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
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: 'Koşul sürümü gerekli.' });
    if (body.data.surum !== TERMS_VERSION) {
      return reply.status(409).send({
        error: 'TERMS_VERSION_MISMATCH',
        message: 'Kullanım koşulları güncellendi. Lütfen güncel metni okuyup yeniden onaylayın.',
        currentTermsVersion: TERMS_VERSION,
      });
    }
    await recordConsent(db, user.userId, 'terms_of_use', TERMS_VERSION, true, deps.now());
    return reply.status(201).send({ termsVersion: await acceptedTermsVersion(db, user.userId), currentTermsVersion: TERMS_VERSION });
  });

  /**
   * Aydınlatma gösterim/teslim kaydı (avukat görüşü §12.2, K113). Rıza değildir: sürüm istemciden alınmaz, sunucunun
   * yayımladığı gizlilik politikası sürümü (PRIVACY_POLICY_VERSION) yazılır. Aynı sürüm ve kanal 24 saatte bir kez.
   */
  app.post('/v1/me/aydinlatma', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = NoticeBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: 'Gösterim kanalı gerekli.' });
    const yazildi = await recordNoticeShown(db, user.userId, PRIVACY_POLICY_VERSION, body.data.kanal, deps.now());
    return reply.status(201).send({ surum: PRIVACY_POLICY_VERSION, kanal: body.data.kanal, yazildi });
  });

  // KVKK m.11: kişisel verilere erişim hakkı. Kullanıcının tüm verisi tek JSON olarak.
  app.get('/v1/me/export', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const [account, identities, profiles, consents, entitlements, refunds, rectApps, rectPurchases, pushDevices] = await Promise.all([
      db.query(
        `select public_id::text as id, email, display_name as "displayName", locale, house_system as "houseSystem", node_type as "nodeType", ruler_system as "rulerSystem", created_at as "createdAt"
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
                rectified_time as "rectifiedTime", use_rectified_time as "useRectifiedTime", created_at as "createdAt"
           from birth_profiles where user_id = $1 order by id`,
        [user.userId],
      ),
      db.query(
        `select kind, document_version as "documentVersion", granted, kanal, created_at as "createdAt"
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
      // Profesyonel Rektifikasyon (denetçi R1): başvurular, olaylar (açıklama ve yer dahil), kullanıcıya açık mesajlar,
      // yayınlanmış rapor özetleri ve onaylar. Yönetici iç notları ve teknik hesap çıktıları ayrı değerlendirilir (avukat; nihai rapor).
      db.query(
        `select a.reference_number as reference, a.status, a.revision, a.created_at as "createdAt", a.submitted_at as "submittedAt",
                a.birth_snapshot as "birthDataAtSubmission", a.birth_time_knowledge as "birthTimeKnowledge", a.time_details as "timeDetails",
                a.search_from as "searchFrom", a.search_to as "searchTo",
                coalesce((select json_agg(json_build_object('category', e.category, 'type', e.event_type, 'date', e.event_date::text, 'reliability', e.date_reliability,
                    'uncertaintyDays', e.uncertainty_days, 'importance', e.importance, 'time', e.event_time, 'place', e.event_place, 'description', e.description,
                    'group', e.event_group, 'createdAt', e.created_at) order by e.event_date, e.id) from rectification_application_events e where e.application_id = a.id), '[]') as events,
                coalesce((select json_agg(json_build_object('from', case when m.direction = 'kullanici' then 'kullanici' else 'poseidon_astro' end, 'body', m.body, 'createdAt', m.created_at) order by m.id)
                    from rectification_messages m where m.application_id = a.id and m.visibility = 'kullanici'), '[]') as messages,
                coalesce((select json_agg(json_build_object('version', r.version, 'status', r.status, 'resultType', r.result_type, 'recommendedTime', r.recommended_time,
                    'rangeFrom', r.range_from, 'rangeTo', r.range_to, 'alternativeTimes', r.alternative_times, 'compatibilityScore', r.compatibility_score,
                    'matchedEvents', r.matched_events, 'totalEvents', r.total_events, 'stability', r.stability, 'summary', r.summary, 'publishedAt', r.published_at, 'readAt', r.read_at) order by r.id)
                    from rectification_reports r where r.application_id = a.id and r.published_at is not null), '[]') as reports,
                coalesce((select json_agg(json_build_object('type', c.consent_type, 'policyVersion', c.policy_version, 'recordedAt', c.recorded_at) order by c.id)
                    from rectification_consents c where c.application_id = a.id), '[]') as consents,
                (select json_agg(json_build_object('status', h.new_status, 'at', h.changed_at) order by h.id) from rectification_status_history h where h.application_id = a.id) as "statusHistory"
           from rectification_applications a where a.user_id = $1 order by a.id`,
        [user.userId],
      ),
      db.query(
        `select p.product_id as "productId", p.store, p.amount_kurus as "amountKurus", p.currency, p.premium_at_purchase as "premiumAtPurchase",
                p.verification_status as "verificationStatus", p.refund_status as "refundStatus", p.test, p.purchased_at as "purchasedAt",
                p.refunded_at as "refundedAt", r.status as "rightStatus", r.used_at as "rightUsedAt"
           from rectification_purchases p left join rectification_rights r on r.purchase_id = p.id where p.user_id = $1 order by p.id`,
        [user.userId],
      ),
      // K70: bildirim cihazları (jetonun yalnız sonu; tam jeton o cihaza bildirim göndermeye yeter, dosyada tutulmaz)
      db.query(
        `select platform, right(token, 7) as "tokenEnd", created_at as "createdAt", last_seen_at as "lastSeenAt" from push_tokens where user_id = $1 order by id`,
        [user.userId],
      ),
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
        rectificationApplications: rectApps.rows,
        rectificationPurchases: rectPurchases.rows,
        pushDevices: pushDevices.rows,
      });
  });

  // KVKK m.7 / m.11: silme hakkı. Hesap ve ona bağlı tüm veriler kalıcı olarak silinir.
  // Yalnızca asgari ispat kaydı (silme kaydı + onay geçmişi özeti) 3 yıl tutulur; bkz. deletion-proof.ts.
  app.delete('/v1/me', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = DeleteBody.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({
        error: 'CONFIRMATION_REQUIRED',
        message: `Hesabı silmek için onay metni gerekli: "${DELETE_CONFIRMATION}"`,
      });
    }
    const now = deps.now();
    let revocations: string[] = [];
    let rectFolders: string[] = [];
    await db.transaction(async (tx) => {
      // Rektifikasyon dosyaları (denetçi R2): klasör kimlikleri silmeyle aynı işlemde kuyruğa (yalnız UUID; kişisel veri yok)
      const apps = await tx.query<{ id: string }>('select public_id::text as id from rectification_applications where user_id = $1', [user.userId]);
      rectFolders = apps.rows.map((a) => a.id);
      if (rectFolders.length) await tx.query('insert into rectification_file_deletions (application_public_id) select unnest($1::uuid[]) on conflict do nothing', [rectFolders]);
      // H-14: Apple yetkisinin iptali kuyruğa alınır (silme ile aynı işlemde; kaybolmaz).
      revocations = await enqueueAppleRevocations(tx, user.userId, now);
      const emails = await tx.query<{ email: string }>(
        `select lower(email) as email from users where id = $1 and email is not null
         union select lower(email) from auth_identities where user_id = $1 and email is not null`,
        [user.userId],
      );
      const list = emails.rows.map((r) => r.email);
      await recordDeletionProof(tx, user.userId, list, deps.now(), deps.secret);
      // Profiller, olaylar, giriş kimlikleri, oturumlar ve onay kayıtları cascade ile silinir.
      await tx.query('delete from users where id = $1', [user.userId]);
      if (list.length) await tx.query('delete from email_login_codes where email = any($1::text[])', [list]);
    });
    request.log.info('hesap silindi');
    // Dosyalar hemen silinir; başarısız olursa bakım işi (npm run db:purge) yeniden dener
    if (rectFolders.length && rectStorage) {
      await processFileDeletions(db, rectStorage, rectFolders).catch((err: unknown) => request.log.warn({ reason: err instanceof Error ? err.message : 'bilinmiyor' }, 'rektifikasyon dosyaları silinemedi; bakım işi yeniden dener'));
    }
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
