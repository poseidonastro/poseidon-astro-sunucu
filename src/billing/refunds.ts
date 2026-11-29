import type { Db } from '../db/types.ts';

/**
 * Kullanılmayan süre iadesi (H-06; avukat ön görüşü m.9, Abonelik Sözleşmeleri Yön. m.25).
 * Kullanıcı aboneliğini sonlandırıp ödenmiş dönemin kalanının iadesini ister; talep 15 gün içinde sonuçlandırılır.
 * Mağaza iadesine ek bir yoldur: Apple ve Google'ın kendi iade sistemleri de kullanılabilir.
 * Kabul edilince Premium hemen sona erer (çift yararlanma olmasın). Para iadesinin kendisini destek yapar:
 * Google Play'de Play Console'dan kısmi iade; Apple'da kullanıcı Apple'a yönlendirilir, olmazsa ayrı ödeme (H-12'de netleşecek).
 */
export const REFUND_REASONS = ['kullanmiyorum', 'memnun-degilim', 'yanlislikla', 'teknik-sorun', 'diger'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export const REFUND_DUE_DAYS = 15;
const DAY_MS = 86_400_000;

export type RefundEligibility = {
  readonly entitlementId: string;
  readonly source: 'app_store' | 'google_play';
  readonly product: string;
  readonly paidUntil: Date;
  readonly unusedDays: number;
};

/** Kullanılmayan süre iadesine uygun olmayan etkin abonelik türü: ücretsiz deneme dönemi ya da Sandbox/test satın alması. */
export type RefundExclusion = 'deneme' | 'test';

export type RefundExcluded = {
  readonly source: 'app_store' | 'google_play';
  readonly product: string;
  readonly paidUntil: Date;
  readonly reason: RefundExclusion;
};

type ActiveRow = { id: string; source: 'app_store' | 'google_play'; product: string; expires_at: Date | string; is_test: boolean; is_trial: boolean };

/**
 * Şu an geçerli mağaza abonelikleri (elle verilen hak değil), en geç biteni önce.
 * eligible: ödenmiş dönemdeki (deneme ve test olmayan) en geç biten abonelik.
 * excluded: uygun abonelik yoksa, etkin olup uygun sayılmayanın nedeni (denetim #16: deneme dönemi ve
 * Apple Sandbox / Google test satın alması ödenmiş dönem değildir).
 */
export async function refundCandidates(db: Db, userId: string, now: Date): Promise<{ eligible: RefundEligibility | null; excluded: RefundExcluded | null }> {
  const { rows } = await db.query<ActiveRow>(
    `select id::text as id, source, product, expires_at, is_test, is_trial from entitlements
      where user_id = $1 and source in ('app_store', 'google_play') and revoked_at is null
        and starts_at <= $2 and expires_at > $2
      order by expires_at desc`,
    [userId, now],
  );
  const paid = rows.find((r) => !r.is_test && !r.is_trial);
  if (paid) {
    const paidUntil = new Date(paid.expires_at);
    return {
      eligible: { entitlementId: paid.id, source: paid.source, product: paid.product, paidUntil, unusedDays: Math.floor((paidUntil.getTime() - now.getTime()) / DAY_MS) },
      excluded: null,
    };
  }
  const r = rows[0];
  return { eligible: null, excluded: r ? { source: r.source, product: r.product, paidUntil: new Date(r.expires_at), reason: r.is_test ? 'test' : 'deneme' } : null };
}

/** İade istenebilecek hak: şu an geçerli, mağazadan gelen, ödenmiş dönemdeki (deneme/test değil) en geç biten abonelik. */
export async function refundEligibility(db: Db, userId: string, now: Date): Promise<RefundEligibility | null> {
  return (await refundCandidates(db, userId, now)).eligible;
}

export type RefundRequestView = {
  readonly id: string;
  readonly reason: RefundReason;
  readonly status: 'alindi' | 'kabul' | 'ret';
  readonly unusedDays: number;
  readonly paidUntil: string;
  readonly createdAt: string;
  readonly dueAt: string;
  readonly resolvedAt: string | null;
  /** İlgili abonelik Sandbox/test satın alması (iadeye uygun değil). */
  readonly test: boolean;
  /** İlgili aboneliğin geçerli dönemi ücretsiz deneme (iadeye uygun değil). */
  readonly trial: boolean;
};

const VIEW = `r.public_id::text as id, r.reason, r.status, r.unused_days, r.paid_until, r.created_at, r.due_at, r.resolved_at,
  coalesce(e.is_test, false) as is_test, coalesce(e.is_trial, false) as is_trial`;
const FROM = `refund_requests r left join entitlements e on e.id = r.entitlement_id`;
type Row = {
  id: string; reason: RefundReason; status: 'alindi' | 'kabul' | 'ret'; unused_days: number; paid_until: Date | string;
  created_at: Date | string; due_at: Date | string; resolved_at: Date | string | null; is_test: boolean; is_trial: boolean;
};
const iso = (v: Date | string) => new Date(v).toISOString();
const toView = (r: Row): RefundRequestView => ({
  id: r.id, reason: r.reason, status: r.status, unusedDays: r.unused_days, paidUntil: iso(r.paid_until),
  createdAt: iso(r.created_at), dueAt: iso(r.due_at), resolvedAt: r.resolved_at === null ? null : iso(r.resolved_at),
  test: r.is_test, trial: r.is_trial,
});

export async function listRefundRequests(db: Db, userId: string): Promise<RefundRequestView[]> {
  const { rows } = await db.query<Row>(`select ${VIEW} from ${FROM} where r.user_id = $1 order by r.id desc`, [userId]);
  return rows.map(toView);
}

export type CreateResult = { readonly ok: true; readonly request: RefundRequestView } | { readonly ok: false; readonly reason: 'NOT_ELIGIBLE' | 'ALREADY_OPEN' };

export async function createRefundRequest(db: Db, userId: string, reason: RefundReason, now: Date): Promise<CreateResult> {
  return db.transaction(async (tx) => {
    await tx.query('select id from users where id = $1 for update', [userId]);
    const e = await refundEligibility(tx, userId, now);
    if (!e) return { ok: false, reason: 'NOT_ELIGIBLE' } as const;
    const open = await tx.query('select 1 from refund_requests where entitlement_id = $1 and status = $2', [e.entitlementId, 'alindi']);
    if (open.rows.length) return { ok: false, reason: 'ALREADY_OPEN' } as const;
    const inserted = await tx.query<{ id: string }>(
      `insert into refund_requests (user_id, entitlement_id, reason, paid_until, unused_days, created_at, due_at)
       values ($1, $2, $3, $4, $5, $6, $7) returning id::text as id`,
      [userId, e.entitlementId, reason, e.paidUntil, e.unusedDays, now, new Date(now.getTime() + REFUND_DUE_DAYS * DAY_MS)],
    );
    const { rows } = await tx.query<Row>(`select ${VIEW} from ${FROM} where r.id = $1`, [inserted.rows[0]!.id]);
    return { ok: true, request: toView(rows[0]!) } as const;
  });
}

/**
 * Destek talebi sonuçlandırır (yalnızca komut satırından). Kabulde ilgili hak hemen kapanır (support_revoked) ve
 * iade edilen dönemin sonuna kadar kilitlenir (refund_locked_until = o anki ödenmiş dönem bitişi; denetim #15):
 * mağazadan gelen sonraki "etkin" yanıtı bu dönemi yeniden açamaz. Aynı abonelikte iade sonrası ödenmiş yeni bir
 * dönem (bitişi kilidin sonrasında) gelirse hak kilit bitişinden itibaren yeniden açılır (subscriptions.ts).
 */
export async function resolveRefundRequest(db: Db, publicId: string, decision: 'kabul' | 'ret', resolution: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ entitlement_id: string | null; paid_until: Date | string }>(
      `update refund_requests set status = $2, resolution = $3, resolved_at = $4
        where public_id::text = $1 and status = 'alindi' returning entitlement_id::text as entitlement_id, paid_until`,
      [publicId, decision, resolution, now],
    );
    if (!rows[0]) return false;
    if (decision === 'kabul' && rows[0].entitlement_id) {
      // Kilit: talepteki ödenmiş dönem bitişi, kayıt o zamandan beri uzadıysa (yenilendi) kaydın bitişi; önceki kilit kısalmaz.
      await tx.query(
        `update entitlements set support_revoked = true, revoked_at = coalesce(revoked_at, $2), refund_locked_from = $2,
                refund_locked_until = greatest(refund_locked_until, expires_at, $3::timestamptz)
          where id = $1`,
        [rows[0].entitlement_id, now, rows[0].paid_until],
      );
    }
    return true;
  });
}

/** Açık talepler, son tarihe göre (destek listesi). */
export async function openRefundRequests(db: Db, now: Date) {
  const { rows } = await db.query<{
    id: string; email: string | null; source: string | null; reason: string; unused_days: number; due_at: Date | string; created_at: Date | string;
    is_test: boolean; is_trial: boolean;
  }>(
    `select r.public_id::text as id, u.email, e.source, r.reason, r.unused_days, r.due_at, r.created_at,
            coalesce(e.is_test, false) as is_test, coalesce(e.is_trial, false) as is_trial
       from refund_requests r join users u on u.id = r.user_id left join entitlements e on e.id = r.entitlement_id
      where r.status = 'alindi' order by r.due_at`,
  );
  return rows.map((r) => ({ ...r, overdue: new Date(r.due_at) < now }));
}
