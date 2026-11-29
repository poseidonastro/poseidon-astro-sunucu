import type { Db } from '../db/types.ts';

/**
 * premium_terms: satın alma öncesi koşulların ve cayma hakkı bilgilendirmesinin onayı (H-05); her satın almada yeni satır.
 * pre_contract: mesafeli sözleşme ön bilgilendirme formunun okunduğu beyanı (0034; sürüm PRE_CONTRACT_VERSION, satın almadan önce).
 * terms_of_use: Kullanım Koşulları ve Abonelik Sözleşmesi onayı ve 18 yaş beyanı (0033; yalnız POST /v1/me/kosullar-onayi yazar).
 * privacy_notice: RIZA DEĞİL — aydınlatma metninin gösterim/teslim kaydı (0035, K113; yalnız POST /v1/me/aydinlatma yazar;
 *   sürüm sunucunun sunduğu PRIVACY_POLICY_VERSION, kanal: kosul-onayi | gizlilik-baglantisi).
 */
export const NOTICE_CHANNELS = ['kosul-onayi', 'gizlilik-baglantisi'] as const;
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number];

/**
 * Aydınlatma gösterimini kaydeder. Aynı sürüm ve kanal için 24 saat içinde tekrar yazılmaz (bağlantı her açıldığında satır
 * çoğalmasın). Yazıldıysa true.
 */
export async function recordNoticeShown(db: Db, userId: string, version: string, kanal: NoticeChannel, now: Date): Promise<boolean> {
  const r = await db.query<{ id: string }>(
    `insert into consents (user_id, kind, document_version, granted, created_at, kanal)
     select $1, 'privacy_notice', $2, true, $4, $3
      where not exists (select 1 from consents where user_id = $1 and kind = 'privacy_notice' and document_version = $2
                          and kanal = $3 and created_at > $4::timestamptz - interval '24 hours')
     returning id`,
    [userId, version, kanal, now],
  );
  return r.rows.length > 0;
}
export const CONSENT_KINDS = ['privacy_notice', 'ai_data_transfer', 'marketing', 'premium_terms', 'terms_of_use', 'pre_contract'] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

export type ConsentState = {
  readonly kind: ConsentKind;
  readonly granted: boolean;
  readonly documentVersion: string | null;
  readonly updatedAt: string | null;
};

/** Her onay türü için en son kaydı döner; hiç kayıt yoksa granted=false. */
export async function currentConsents(db: Db, userId: string): Promise<ConsentState[]> {
  const { rows } = await db.query<{ kind: ConsentKind; granted: boolean; document_version: string; created_at: Date | string }>(
    `select distinct on (kind) kind, granted, document_version, created_at
       from consents where user_id = $1
      order by kind, created_at desc, id desc`,
    [userId],
  );
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  return CONSENT_KINDS.map((kind) => {
    const r = byKind.get(kind);
    return r
      ? { kind, granted: r.granted, documentVersion: r.document_version, updatedAt: new Date(r.created_at).toISOString() }
      : { kind, granted: false, documentVersion: null, updatedAt: null };
  });
}

/** Onay verir veya geri alır: her zaman yeni satır eklenir, geçmiş korunur. */
export async function recordConsent(
  db: Db,
  userId: string,
  kind: ConsentKind,
  documentVersion: string,
  granted: boolean,
  now: Date,
): Promise<void> {
  await db.query('insert into consents (user_id, kind, document_version, granted, created_at) values ($1, $2, $3, $4, $5)', [
    userId,
    kind,
    documentVersion,
    granted,
    now,
  ]);
}

/**
 * Yapay zekâ yorumu gibi işlemlerden önce çağrılır. Rıza verilmiş ve kayıtlı doküman sürümü
 * güncel sürümle aynıysa true. Metin değişince kullanıcıdan yeniden rıza istenir.
 */
export async function hasActiveConsent(db: Db, userId: string, kind: ConsentKind, requiredVersion: string): Promise<boolean> {
  const state = (await currentConsents(db, userId)).find((c) => c.kind === kind);
  return !!state?.granted && state.documentVersion === requiredVersion;
}
