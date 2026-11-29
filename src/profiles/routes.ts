import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { isPremium } from '../billing/entitlements.ts';
import { DEFAULT_PROFILE_LIMITS, loadCapacity } from './capacity.ts';
import type { Db } from '../db/types.ts';
import {
  isValidTimeZone,
  validateProfile,
  type FieldError,
} from './validation.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ProfileRow = {
  id: string;
  subject: string;
  declaration_version: string | null;
  declared_at: Date | string | null;
  label: string;
  birth_date: string;
  birth_time: string | null;
  birth_time_accuracy: string;
  birth_place_name: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  time_zone: string | null;
  residence_place_name: string | null;
  residence_latitude: string | number | null;
  residence_longitude: string | number | null;
  residence_time_zone: string | null;
  rectified_time: string | null;
  use_rectified_time: boolean;
  rectified_report: string | null;
  rectified_report_status: string | null;
  created_at: Date | string;
};


// Tarih/saat sütunları metin olarak okunur: sürücülerin yerel saat dilimine çevirmesi (gün kayması) önlenir.
const PROFILE_COLUMNS = `
  public_id::text as id, subject, declaration_version, declared_at, label, birth_date::text as birth_date,
  to_char(birth_time, 'HH24:MI') as birth_time, birth_time_accuracy, birth_place_name,
  latitude, longitude, time_zone, residence_place_name, residence_latitude, residence_longitude, residence_time_zone,
  rectified_time, use_rectified_time, (select r.public_id::text from rectification_reports r where r.id = rectified_report_id) as rectified_report,
  (select r.status from rectification_reports r where r.id = rectified_report_id) as rectified_report_status, created_at`;


const num = (v: string | number | null) => (v === null ? null : Number(v));
const iso = (v: Date | string) => new Date(v).toISOString();

function toProfile(r: ProfileRow, aktif = true) {
  return {
    id: r.id,
    // K104: pasif profil (Premium bitince ücretsiz sınırın dışında kalan) görüntülenir/güncellenir/silinir, analiz alınamaz
    aktif,
    subject: r.subject,
    thirdPartyDeclaration: r.declaration_version === null ? null : { version: r.declaration_version, declaredAt: iso(r.declared_at!) },
    label: r.label,
    birthDate: r.birth_date,
    birthTime: r.birth_time,
    birthTimeAccuracy: r.birth_time_accuracy,
    birthPlaceName: r.birth_place_name,
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    timeZone: r.time_zone,
    // K44: yaşadığı şehir (transit evleri bu yere göre); girilmemişse null
    residence: r.residence_place_name === null ? null : {
      placeName: r.residence_place_name, latitude: num(r.residence_latitude)!, longitude: num(r.residence_longitude)!, timeZone: r.residence_time_zone!,
    },
    // §45: orijinal saat (birthTime) korunur; rektifikasyon aday saati ayrı saklanır; hesaplarda kullanılan aktif saat
    // reportCurrent: uygulanan rapor hâlâ yayındaki sürüm mü (yerini yeni sürüme bıraktı ya da kaldırıldıysa false; denetçi notu)
    rectification: r.rectified_time === null ? null : { time: r.rectified_time, active: r.use_rectified_time, reportId: r.rectified_report, reportCurrent: r.rectified_report_status === 'published' },
    activeBirthTime: r.use_rectified_time && r.rectified_time ? r.rectified_time : r.birth_time,
    createdAt: iso(r.created_at),
  };
}

const notFound = (reply: FastifyReply) => reply.status(404).send({ error: 'NOT_FOUND', message: 'Kayıt bulunamadı.' });
const invalid = (reply: FastifyReply, errors: FieldError[]) =>
  reply.status(422).send({ error: 'VALIDATION_FAILED', message: 'Girilen bilgiler geçersiz.', errors });

/** Profil, oturumdaki kullanıcıya aitse iç kimliğini döner; değilse null (başkasının profili 404 görünür). */
export async function ownedProfileId(db: Db, userId: string, publicId: string): Promise<string | null> {
  if (!UUID.test(publicId)) return null;
  const { rows } = await db.query<{ id: string }>(
    'select id::text as id from birth_profiles where public_id = $1 and user_id = $2',
    [publicId, userId],
  );
  return rows[0]?.id ?? null;
}

export function registerProfileRoutes(app: FastifyInstance, deps: AuthDeps, appTimeZone: string): void {
  const { db } = deps;
  const limits = deps.profileLimits ?? DEFAULT_PROFILE_LIMITS;

  app.get('/v1/profiles', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const { rows } = await db.query<ProfileRow & { iid: string }>(
      `select ${PROFILE_COLUMNS}, id::text as iid from birth_profiles where user_id = $1 order by created_at, id`,
      [user.userId],
    );
    const { capacity, active } = await loadCapacity(db, user.userId, deps.now(), limits);
    return { profiles: rows.map((r) => toProfile(r, active.has(r.iid))), kapasite: capacity };
  });

  /**
   * K44 (23.11.2026): yaşadığı şehir. Transit evleri ve transit ASC/MC bu yere göre hesaplanır (doğum yeri kullanılmaz).
   * PUT ile kaydedilir/değiştirilir, DELETE ile silinir. Yer, profil oluşturmadaki gibi yer aramasından seçilen değerlerdir.
   */
  const ResidenceBody = z.object({
    placeName: z.string().trim().min(1).max(200).refine((v) => !v.includes('\u0000'), 'Geçersiz karakter.'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    timeZone: z.string().max(64).refine(isValidTimeZone, 'Geçersiz saat dilimi.'),
  }).strict();
  app.put('/v1/profiles/:profileId/yasadigi-sehir', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const id = await ownedProfileId(db, user.userId, (request.params as { profileId: string }).profileId);
    if (!id) return notFound(reply);
    const b = ResidenceBody.safeParse(request.body);
    if (!b.success) return invalid(reply, b.error.issues.map((i) => ({ field: String(i.path[0] ?? 'body'), code: 'INVALID', message: i.message })));
    const { rows } = await db.query<ProfileRow>(
      `update birth_profiles set residence_place_name = $2, residence_latitude = $3, residence_longitude = $4, residence_time_zone = $5
        where id = $1 returning ${PROFILE_COLUMNS}`,
      [id, b.data.placeName, b.data.latitude, b.data.longitude, b.data.timeZone],
    );
    // Sahiplik kontrolü ile güncelleme arasında profil silinmiş olabilir (Codex bulgusu)
    return rows[0] ? toProfile(rows[0]) : notFound(reply);
  });
  app.delete('/v1/profiles/:profileId/yasadigi-sehir', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const id = await ownedProfileId(db, user.userId, (request.params as { profileId: string }).profileId);
    if (!id) return notFound(reply);
    const { rows } = await db.query<ProfileRow>(
      `update birth_profiles set residence_place_name = null, residence_latitude = null, residence_longitude = null, residence_time_zone = null
        where id = $1 returning ${PROFILE_COLUMNS}`,
      [id],
    );
    return rows[0] ? toProfile(rows[0]) : notFound(reply);
  });

  app.post('/v1/profiles', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const v = validateProfile(request.body, deps.now(), appTimeZone);
    if (!v.ok) return invalid(reply, v.errors);
    const p = v.value;

    // K104: toplam profil sınırı (ücretsiz 5, Premium 20; yapılandırmadan). Kişisel profil sınırın içindedir ve en fazla birdir.
    // Premium bitince profiller silinmez; sınırı aşan hesapta yenisi eklenemez.
    let premium = false;
    const created = await db.transaction(async (tx) => {
      // Aynı kullanıcının eşzamanlı istekleri sınırı aşamasın diye kullanıcı satırı kilitlenir.
      await tx.query('select id from users where id = $1 for update', [user.userId]);
      // Plan kilitten sonra okunur: kilit beklenirken biten bir Premium hakkı kullanılamaz (Codex incelemesi bulgusu).
      premium = await isPremium(tx, user.userId, deps.now());
      const limit = premium ? limits.premium : limits.free;
      const count = await tx.query<{ n: number }>('select count(*)::int as n from birth_profiles where user_id = $1', [user.userId]);
      if ((count.rows[0]?.n ?? 0) >= limit) return 'LIMIT_REACHED' as const;
      if (p.subject === 'self') {
        const self = await tx.query('select 1 from birth_profiles where user_id = $1 and subject = $2', [user.userId, 'self']);
        if (self.rows.length) return 'SELF_EXISTS' as const;
      }
      const declaredAt = p.subject === 'other' ? deps.now() : null;
      const { rows } = await tx.query<ProfileRow>(
        `insert into birth_profiles
           (user_id, subject, declaration_version, declared_at, label, birth_date, birth_time, birth_time_accuracy,
            birth_place_name, latitude, longitude, time_zone)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         returning ${PROFILE_COLUMNS}`,
        [user.userId, p.subject, p.declarationVersion, declaredAt, p.label, p.birthDate, p.birthTime, p.birthTimeAccuracy,
         p.birthPlaceName, p.latitude, p.longitude, p.timeZone],
      );
      return rows[0]!;
    });
    if (created === 'LIMIT_REACHED') {
      return reply.status(409).send(premium
        ? { error: 'PROFILE_LIMIT_REACHED', plan: 'premium', limit: limits.premium, message: `Premium üyelikte en fazla ${limits.premium} doğum profili kaydedilebilir. Yeni profil için mevcut profillerinizden birini silebilir ya da güncelleştirebilirsiniz.` }
        : { error: 'PROFILE_LIMIT_REACHED', plan: 'ucretsiz', limit: limits.free, message: `Ücretsiz üyeliğinizle en fazla ${limits.free} doğum profili oluşturabilirsiniz. Premium ile profil kapasitenizi ${limits.premium} profile çıkarabilirsiniz.` });
    }
    if (created === 'SELF_EXISTS') {
      return reply.status(409).send({ error: 'SELF_PROFILE_EXISTS', message: 'Kendi profiliniz zaten var; yeni profil yakınınız için eklenebilir.' });
    }
    return reply.status(201).send(toProfile(created));
  });

  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const id = await ownedProfileId(db, user.userId, request.params.profileId);
    if (!id) return notFound(reply);
    const { rows } = await db.query<ProfileRow>(`select ${PROFILE_COLUMNS} from birth_profiles where id = $1`, [id]);
    const { active } = await loadCapacity(db, user.userId, deps.now(), limits);
    return toProfile(rows[0]!, active.has(id));
  });

  /**
   * Profil güncelleştirme (27.11.2026 kullanıcı kararları; profil-guncellestirme talimatı). Kimlik (public_id) ve kayıt
   * değişmez; yeni profil açılmaz. Gövde oluşturmadaki alanlarla aynı kurallarla doğrulanır.
   * - Yakınlık türü (subject) değişebilir; oluşturmadaki kurallar aynen geçerlidir: yakına geçişte "bilgilendirme ve yetki
   *   beyanı" zorunlu; "Kendim"e
   *   geçişte ikinci bir kendi profili olamaz. Tür değişmezse mevcut beyan korunur. K104: güncelleştirme toplam profil sayısını
   *   değiştirmediği için kapasite harcamaz; pasif profil de güncellenebilir. Kimlik (public_id) değişmez, ücret yoktur.
   * - Doğum tarihi ya da yeri (koordinat/saat dilimi) değişirse eski bilgilere göre bulunmuş rektifikasyon saati geçersiz
   *   olur ve kaldırılır. Yalnız saat değişirse yeni girilen saat kullanılır (rektifiye saat kullanımı kapanır; aday saat
   *   kayıtlı kalır, kullanıcı isterse yeniden seçer). Ad değişince hiçbir hesap yapılmaz.
   */
  app.put<{ Params: { profileId: string } }>('/v1/profiles/:profileId', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const id = await ownedProfileId(db, user.userId, request.params.profileId);
    if (!id) return notFound(reply);
    const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
    const result = await db.transaction(async (tx) => {
      // Oluşturmadaki gibi kullanıcı satırı kilitlenir: eşzamanlı ekleme/güncelleme sınırı aşamasın.
      await tx.query('select id from users where id = $1 for update', [user.userId]);
      const cur = (await tx.query<ProfileRow>(`select ${PROFILE_COLUMNS} from birth_profiles where id = $1`, [id])).rows[0];
      if (!cur) return 'NOT_FOUND' as const;
      const subject = body.subject === undefined ? cur.subject : body.subject;
      const keepDeclaration = subject === cur.subject && body.declarationVersion === undefined;
      const v = validateProfile({ ...body, subject, declarationVersion: keepDeclaration ? cur.declaration_version : body.declarationVersion ?? null }, deps.now(), appTimeZone);
      if (!v.ok) return v;
      const p = v.value;
      if (p.subject !== cur.subject && p.subject === 'self') {
        const self = await tx.query("select 1 from birth_profiles where user_id = $1 and subject = 'self' and id <> $2", [user.userId, id]);
        if (self.rows.length) return 'SELF_EXISTS' as const;
      }
      const same = (a: string | number | null, b: string | number | null) => (a === null || b === null ? a === b : Number(a) === Number(b));
      const placeOrDateChanged = cur.birth_date !== p.birthDate || !same(cur.latitude, p.latitude) || !same(cur.longitude, p.longitude) || cur.time_zone !== p.timeZone;
      const timeChanged = cur.birth_time !== p.birthTime || cur.birth_time_accuracy !== p.birthTimeAccuracy;
      // Beyan zamanı: kendime geçişte yok; beyan korunuyorsa (tür aynı, gövdede sürüm yok) mevcut sürüm ve zaman; yakına yeni
      // geçişte ya da yakın profilinde beyan yeniden verildiğinde (ör. taslak-2 → taslak-3) şimdi. Böylece sürüm ile beyan zamanı
      // hep aynı beyana aittir.
      const declaredAt = p.subject === 'self' ? null : keepDeclaration ? cur.declared_at : deps.now();
      const { rows } = await tx.query<ProfileRow>(
        `update birth_profiles set label = $2, birth_date = $3, birth_time = $4, birth_time_accuracy = $5,
                birth_place_name = $6, latitude = $7, longitude = $8, time_zone = $9,
                rectified_time = case when $10 then null else rectified_time end,
                use_rectified_time = case when $10 or $11 then false else use_rectified_time end,
                rectified_report_id = case when $10 then null else rectified_report_id end,
                subject = $12, declaration_version = $13, declared_at = $14
          where id = $1
          returning ${PROFILE_COLUMNS}`,
        [id, p.label, p.birthDate, p.birthTime, p.birthTimeAccuracy, p.birthPlaceName, p.latitude, p.longitude, p.timeZone,
         placeOrDateChanged, timeChanged, p.subject, p.declarationVersion, declaredAt],
      );
      return rows[0]!;
    });
    if (result === 'NOT_FOUND') return notFound(reply);
    if (result === 'SELF_EXISTS') return reply.status(409).send({ error: 'SELF_PROFILE_EXISTS', message: 'Kendi profiliniz zaten var; bu profil "Kendim" olarak kaydedilemez.' });
    if ('ok' in result) return invalid(reply, result.errors);
    return toProfile(result);
  });

  /**
   * K104: ücretsiz sınırı aşan hesapta aktif kalacak profillerin seçimi (Premium bitince). Kişisel profil her zaman aktiftir;
   * seçim kişisel profil dahil en fazla ücretsiz sınır kadar profil olabilir. Premium'da seçim gerekmez (hepsi aktif).
   */
  const SelectionBody = z.object({ ids: z.array(z.string().regex(UUID)).min(1).max(100) }).strict();
  app.put('/v1/profiles/aktif-secim', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const b = SelectionBody.safeParse(request.body);
    if (!b.success) return invalid(reply, [{ field: 'ids', code: 'INVALID', message: 'Profil listesi geçersiz.' }]);
    const ids = [...new Set(b.data.ids.map((x) => x.toLowerCase()))];
    const out = await db.transaction(async (tx) => {
      await tx.query('select id from users where id = $1 for update', [user.userId]);
      if (await isPremium(tx, user.userId, deps.now())) return 'PREMIUM' as const;
      const own = await tx.query<{ id: string; pid: string; subject: string }>('select id::text as id, public_id::text as pid, subject from birth_profiles where user_id = $1', [user.userId]);
      const chosen = own.rows.filter((r) => ids.includes(r.pid));
      if (chosen.length !== ids.length) return 'NOT_FOUND' as const;
      const self = own.rows.find((r) => r.subject === 'self');
      const final = self && !chosen.includes(self) ? [self, ...chosen] : chosen;
      if (final.length > limits.free) return 'TOO_MANY' as const;
      await tx.query('update birth_profiles set free_slot = (id::text = any($2::text[])) where user_id = $1', [user.userId, final.map((r) => r.id)]);
      return 'OK' as const;
    });
    if (out === 'PREMIUM') return reply.status(409).send({ error: 'NOT_NEEDED', message: 'Premium üyelikte bütün profilleriniz aktiftir.' });
    if (out === 'NOT_FOUND') return notFound(reply);
    if (out === 'TOO_MANY') return reply.status(422).send({ error: 'TOO_MANY', message: `Ücretsiz üyelikte kişisel profiliniz dahil en fazla ${limits.free} profil aktif olabilir.` });
    const { rows } = await db.query<ProfileRow & { iid: string }>(`select ${PROFILE_COLUMNS}, id::text as iid from birth_profiles where user_id = $1 order by created_at, id`, [user.userId]);
    const { capacity, active } = await loadCapacity(db, user.userId, deps.now(), limits);
    return { profiles: rows.map((r) => toProfile(r, active.has(r.iid))), kapasite: capacity };
  });

  app.delete<{ Params: { profileId: string } }>('/v1/profiles/:profileId', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const id = await ownedProfileId(db, user.userId, request.params.profileId);
    if (!id) return notFound(reply);
    await db.query('delete from birth_profiles where id = $1', [id]); // olaylar da silinir (cascade)
    return reply.status(204).send();
  });

  /** §45: "Orijinal Doğum Saatine Dön" ve yeniden rektifiye saate geçiş. Orijinal saat hiçbir zaman değiştirilmez. */
  app.put<{ Params: { profileId: string } }>('/v1/profiles/:profileId/aktif-saat', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const id = await ownedProfileId(db, user.userId, request.params.profileId);
    if (!id) return notFound(reply);
    const body = request.body as { source?: unknown } | null;
    if (body?.source !== 'orijinal' && body?.source !== 'rektifiye') return invalid(reply, [{ field: 'source', code: 'invalid', message: 'orijinal ya da rektifiye olmalı' }]);
    const { rows } = await db.query<ProfileRow>(
      `update birth_profiles set use_rectified_time = $2 where id = $1 and ($2 = false or rectified_time is not null) returning ${PROFILE_COLUMNS}`,
      [id, body.source === 'rektifiye']);
    if (!rows[0]) return reply.status(409).send({ error: 'NO_RECTIFIED_TIME', message: 'Bu profilde uygulanmış rektifikasyon saati yok.' });
    return toProfile(rows[0]);
  });
  // D1 (24.11.2026, K67-A sonrası): eski profil olay uçları (/v1/profiles/:id/events) kaldırıldı; olaylar yalnız
  // Profesyonel Rektifikasyon başvurusunda toplanır (/v1/rectification/applications/:id/events).
}
