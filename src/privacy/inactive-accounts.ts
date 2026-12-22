import type { EmailSender, NoticeEmail } from '../auth/email-sender.ts';
import type { Db } from '../db/types.ts';
import { escapeHtml } from '../web/terms-page.ts';
import { deleteAccount } from './account-deletion.ts';

/**
 * Hareketsiz hesapların silinmesi (avukat onaylı Gizlilik Politikası taslak-3 §7, 01.12.2026): "Hesabınızda 2 yıl boyunca
 * hiçbir işlem yapılmazsa kayıtlı e-posta adresinize bildirim gönderilir ve hesabınız silinir."
 *
 * Günlük bakım işinde (purge-cli.ts) çalışır:
 * 1. Bildirim: son hareketi (users.last_activity_at, 0037) INACTIVITY_DAYS'ten eski ve bildirimi gönderilmemiş hesaplara
 *    kayıtlı e-posta adresine bildirim gider; gönderim başarılıysa users.inactivity_notice_at yazılır. Gönderilemezse
 *    yazılmaz, ertesi gün yeniden denenir. E-postası olmayan hesaba bildirim gönderilemez; bu hesaplar silinmez, sayısı raporlanır.
 * 2. Silme: bildirimden NOTICE_GRACE_DAYS gün sonra hâlâ hareket yoksa hesap DELETE /v1/me ile aynı işlevle silinir
 *    (account-deletion.ts: ispat kaydı + Apple yetki iptali kuyruğu). Arada giriş yapılırsa sessions.ts bildirimi temizler.
 *
 * Hariç tutulanlar (bildirim de silme de yapılmaz): etkin Premium hakkı olan hesaplar (mağaza aboneliği sürüyor, sözleşme
 * devam ediyor; hesap silinirse ödenen hizmet verilemez) ve sonuçlanmamış iade talebi olan hesaplar (talep sonuçlanmalı).
 */
export const INACTIVITY_DAYS = 730;
export const NOTICE_GRACE_DAYS = 30;
/** Bir çalıştırmada en çok bu kadar bildirim ve bu kadar silme (e-posta sunucusunu ve veritabanını boğmamak için). */
export const INACTIVITY_BATCH = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

export type InactiveAccountsResult = {
  readonly notified: number;
  readonly notifyFailed: number;
  /** Kayıtlı e-postası olmadığı için bildirim gönderilemeyen (silinmeyen) hesaplar. */
  readonly noEmail: number;
  readonly deleted: number;
  /** E-posta göndericisi bilgilendirme e-postasını desteklemiyor: bildirim adımı atlandı. */
  readonly senderMissing: boolean;
};

/** Hariç tutma koşulu (u: users). */
const ELIGIBLE = `u.deleted_at is null
   and not exists (select 1 from entitlements e where e.user_id = u.id and e.revoked_at is null and e.starts_at <= $1 and e.expires_at > $1)
   and not exists (select 1 from refund_requests r where r.user_id = u.id and r.status = 'alindi')`;

const trDay = (d: Date) => d.toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });

export function inactivityNoticeEmail(deleteAfter: Date): NoticeEmail {
  const date = trDay(deleteAfter);
  const subject = 'Poseidon Astro · hesabınız kullanılmadığı için silinecek';
  const paragraphs = [
    'Merhaba,',
    "Poseidon Astro hesabınızda 2 yıldır hiçbir işlem yapılmadı. Gizlilik Politikası'nın 7. maddesine göre 2 yıl boyunca kullanılmayan hesaplar silinir.",
    // Avukat cevabı m.4 (22.12.2026): "kalıcı olarak silinecek" yerine avukatın kalıbı (aktif sistemler + yedek süresi).
    `Hesabınız ve ona bağlı bütün veriler (doğum profilleri, ayarlar, onay ve abonelik kayıtları) ${date} tarihinden sonra silinecek. Silme işlemi gerçekleştirildiğinde ilgili bilgiler aktif sistemlerden kaldırılır. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir. Hesabınızı korumak istiyorsanız bu tarihe kadar uygulamaya giriş yapmanız yeterlidir; giriş yaptığınızda silme işlemi kendiliğinden iptal olur.`,
    'Silinmeden önce verilerinizin bir kopyasını uygulamada Profil → Hesap ve veriler bölümünden indirebilirsiniz. Hesabınızın silinmesini istiyorsanız bir şey yapmanız gerekmez.',
    'Silinen hesaplar için yalnızca asgari silme ispat kaydı 3 yıl saklanır. Ayrıntılar: https://www.poseidonastro.com/gizlilik',
    'Sorularınız için: destek@poseidonastro.com',
    'Poseidon Astro',
  ];
  const text = paragraphs.join('\n\n');
  const html =
    '<!doctype html><html lang="tr"><body style="font-family:Arial,sans-serif;color:#0b1b3a;line-height:1.5">' +
    paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('') +
    '</body></html>';
  return { subject, text, html };
}

export async function processInactiveAccounts(db: Db, sender: EmailSender, secret: string, now: Date): Promise<InactiveAccountsResult> {
  const inactiveSince = new Date(now.getTime() - INACTIVITY_DAYS * DAY_MS);
  const noticeBefore = new Date(now.getTime() - NOTICE_GRACE_DAYS * DAY_MS);

  // 1) Silme: bildirimden en az 30 gün geçti ve bildirimden sonra hareket yok.
  const due = await db.query<{ id: string }>(
    `select u.id::text as id from users u
      where ${ELIGIBLE}
        and u.inactivity_notice_at is not null and u.inactivity_notice_at <= $2
        and u.last_activity_at <= u.inactivity_notice_at and u.last_activity_at < $3
      order by u.inactivity_notice_at limit ${INACTIVITY_BATCH}`,
    [now, noticeBefore, inactiveSince],
  );
  let deleted = 0;
  for (const { id } of due.rows) {
    // Kilit altında yeniden denetim: seçimden sonra giriş yapan ya da Premium alan kullanıcı silinmez.
    let removed = false;
    await deleteAccount(db, id, now, secret, async (tx) => {
      const still = await tx.query(
        `select 1 from users u where u.id = $2 and ${ELIGIBLE}
           and u.inactivity_notice_at is not null and u.last_activity_at <= u.inactivity_notice_at`,
        [now, id],
      );
      removed = still.rows.length > 0;
      return removed;
    }, 'hareketsizlik');
    if (removed) deleted++;
  }

  // 2) Bildirim
  let notified = 0;
  let notifyFailed = 0;
  let noEmail = 0;
  const send = sender.sendNotice?.bind(sender);
  if (send) {
    const candidates = await db.query<{ id: string; email: string | null }>(
      `select u.id::text as id,
              coalesce(u.email, (select i.email from auth_identities i where i.user_id = u.id and i.email is not null order by i.id limit 1)) as email
         from users u
        where ${ELIGIBLE} and u.inactivity_notice_at is null and u.last_activity_at < $2
        order by u.last_activity_at limit ${INACTIVITY_BATCH}`,
      [now, inactiveSince],
    );
    const message = inactivityNoticeEmail(new Date(now.getTime() + NOTICE_GRACE_DAYS * DAY_MS));
    for (const { id, email } of candidates.rows) {
      if (!email) {
        noEmail++;
        continue;
      }
      try {
        await send(email, message);
      } catch {
        notifyFailed++;
        continue;
      }
      await db.query('update users set inactivity_notice_at = $2 where id = $1 and inactivity_notice_at is null', [id, now]);
      notified++;
    }
  }
  return { notified, notifyFailed, noEmail, deleted, senderMissing: !send };
}
