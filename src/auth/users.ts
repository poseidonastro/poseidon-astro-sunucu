import type { Db } from '../db/types.ts';
import { normalizeEmail } from './crypto.ts';

export type Provider = 'google' | 'apple' | 'email';

export type VerifiedIdentity = {
  readonly provider: Provider;
  /** Google/Apple: token'daki "sub". E-posta: küçük harfli adres. */
  readonly subject: string;
  readonly email: string | null;
  /** Sağlayıcı e-postayı doğrulanmış olarak bildirdi mi? Hesap birleştirme yalnızca bu durumda yapılır. */
  readonly emailVerified: boolean;
  /** Belgedeki tek kullanımlık değer (Apple; H-14). */
  readonly nonce?: string | null;
};

export type UserRef = { readonly userId: string; readonly publicId: string; readonly email: string | null };

/**
 * Kimliğe karşılık gelen kullanıcıyı bulur, yoksa oluşturur.
 * 1) Bu sağlayıcı + subject daha önce görüldüyse o kullanıcı.
 * 2) Değilse ve e-posta doğrulanmışsa, aynı e-postalı etkin kullanıcıya bağlanır (hesap birleştirme).
 * 3) Hiçbiri yoksa yeni kullanıcı oluşturulur.
 * Aynı kimlikle eşzamanlı ilk girişte (ör. iki cihaz) benzersizlik çakışması olursa işlem bir kez yeniden denenir;
 * ikinci denemede kimlik artık bulunur (Codex incelemesi bulgusu: aksi hâlde biri 500 alıyordu).
 */
export async function findOrCreateUser(db: Db, identity: VerifiedIdentity, signupPlatform: 'ios' | 'android' | 'web' | null = null): Promise<UserRef> {
  try {
    return await findOrCreateOnce(db, identity, signupPlatform);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return findOrCreateOnce(db, identity, signupPlatform);
  }
}

export type ExistingUserMatch = UserRef | 'not_found' | 'ambiguous';

/**
 * Hesap silme web sayfası için (denetim 29.11.2026, bulgu 3): e-posta adresi kodla doğrulandıktan sonra MEVCUT hesabı bulur,
 * hiçbir koşulda yeni hesap açmaz. Öncelik sırası:
 * 1) E-posta giriş kimliği (auth_identities: provider = 'email', provider_subject = adres).
 * 2) Hesabın doğrulanmış e-postası (users.email; Google Gmail/Workspace ve Apple'ın doğruladığı adresle birleşmiş hesaplar).
 * 3) Google/Apple kimliğinde kayıtlı e-posta (auth_identities.email; ör. Gmail dışı adresli Google hesabı). Bu adres birden
 *    çok etkin hesapta geçiyorsa hangisinin silineceği belirsizdir: 'ambiguous' döner, kullanıcı uygulama içinden silmeye yönlendirilir.
 * Apple "e-postamı gizle" kullanıcısının kimliğinde yalnız gizli aktarma adresi vardır; gerçek adresle eşleşme bulunamaz.
 */
export async function findExistingUserByEmail(db: Db, rawEmail: string): Promise<ExistingUserMatch> {
  const email = normalizeEmail(rawEmail);
  type Row = { user_id: string; public_id: string; email: string | null };
  const toRef = (r: Row): UserRef => ({ userId: r.user_id, publicId: r.public_id, email: r.email });

  const byEmailIdentity = await db.query<Row>(
    `select u.id::text as user_id, u.public_id::text as public_id, u.email
       from auth_identities i join users u on u.id = i.user_id
      where i.provider = 'email' and i.provider_subject = $1 and u.deleted_at is null`,
    [email],
  );
  if (byEmailIdentity.rows[0]) return toRef(byEmailIdentity.rows[0]);

  const byUserEmail = await db.query<Row>(
    `select id::text as user_id, public_id::text as public_id, email
       from users where lower(email) = $1 and deleted_at is null`,
    [email],
  );
  if (byUserEmail.rows[0]) return toRef(byUserEmail.rows[0]);

  const byIdentityEmail = await db.query<Row>(
    `select distinct u.id::text as user_id, u.public_id::text as public_id, u.email
       from auth_identities i join users u on u.id = i.user_id
      where i.provider in ('google', 'apple') and lower(i.email) = $1 and u.deleted_at is null`,
    [email],
  );
  if (byIdentityEmail.rows.length > 1) return 'ambiguous';
  return byIdentityEmail.rows[0] ? toRef(byIdentityEmail.rows[0]) : 'not_found';
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

async function findOrCreateOnce(db: Db, identity: VerifiedIdentity, signupPlatform: 'ios' | 'android' | 'web' | null): Promise<UserRef> {
  const email = identity.email ? normalizeEmail(identity.email) : null;

  return db.transaction(async (tx) => {
    const existing = await tx.query<{ user_id: string; public_id: string; email: string | null }>(
      `select u.id::text as user_id, u.public_id::text as public_id, u.email
         from auth_identities i join users u on u.id = i.user_id
        where i.provider = $1 and i.provider_subject = $2 and u.deleted_at is null`,
      [identity.provider, identity.subject],
    );
    const found = existing.rows[0];
    if (found) return { userId: found.user_id, publicId: found.public_id, email: found.email };

    let user: UserRef | undefined;
    if (email && identity.emailVerified) {
      const byEmail = await tx.query<{ user_id: string; public_id: string; email: string | null }>(
        `select id::text as user_id, public_id::text as public_id, email
           from users where lower(email) = $1 and deleted_at is null`,
        [email],
      );
      const match = byEmail.rows[0];
      if (match) user = { userId: match.user_id, publicId: match.public_id, email: match.email };
    }

    if (!user) {
      const created = await tx.query<{ user_id: string; public_id: string; email: string | null }>(
        // Hesabın açıldığı platform yönetim panelindeki sayımlar içindir (0041).
        'insert into users (email, signup_platform) values ($1, $2) returning id::text as user_id, public_id::text as public_id, email',
        [email && identity.emailVerified ? email : null, signupPlatform],
      );
      const row = created.rows[0]!;
      user = { userId: row.user_id, publicId: row.public_id, email: row.email };
    }

    await tx.query('insert into auth_identities (user_id, provider, provider_subject, email) values ($1, $2, $3, $4)', [
      user.userId,
      identity.provider,
      identity.subject,
      email,
    ]);
    return user;
  });
}
