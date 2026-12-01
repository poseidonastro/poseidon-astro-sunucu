import { enqueueAppleRevocations, processAppleRevocations } from '../auth/apple-account.ts';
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
    const [account, identities, profiles, consents, entitlements, refunds, pushDevices] = await Promise.all([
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
                consent_status as "rizaDurumu", consent_version as "rizaMetniSurumu", consent_at as "rizaTarihi", created_at as "createdAt"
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
    await db.transaction(async (tx) => {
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
