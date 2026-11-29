import type { EmailSender, NoticeEmail } from '../auth/email-sender.ts';
import type { Db } from '../db/types.ts';
import { removePushTokens, userPushTokens, type PushSender } from '../push/expo.ts';
import { STATUS_LABEL } from './admin.ts';
import { independentCount, sufficiency } from './applications.ts';

/**
 * Rektifikasyon e-posta bildirimleri (talimat §33, §42). Varsayılan güvenli yöntem: yalnız bildirim; ek yok, doğum bilgisi,
 * ad ya da olay ayrıntısı yok. Yönetici adresi sunucu yapılandırmasından (RECT_ADMIN_EMAIL). Gönderim başarısız olursa başvuru
 * etkilenmez: hata kaydedilir, en fazla 5 kez kontrollü yeniden denenir; aynı anahtarla ikinci kayıt oluşmaz (mükerrer e-posta yok).
 */
export const MAX_ATTEMPTS = 5;
export type NotifierConfig = { readonly adminEmail?: string | undefined; readonly panelUrl?: string | undefined };

const KN: Record<string, string> = { kayitli: 'Kayıtlı doğum saati', yaklasik: 'Yaklaşık doğum saati', aralik: 'Bilinen saat aralığı', bilinmiyor: 'Doğum saati bilinmiyor' };
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const trDate = (d: Date | null) => (d ? new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }).format(d) : '—');

/** Başvuru gönderilip teknik dosyalar oluşunca yönetici bildirimi kuyruğa alınır (revizyon başına bir kez). */
export async function queueAdminNotice(db: Db, appId: string): Promise<void> {
  await db.query(
    `insert into rectification_notifications (application_id, user_id, notification_type, channel, dedupe_key)
     select id, null, 'yeni_basvuru', 'yonetici_eposta', 'yonetici-yeni:' || public_id::text || ':r' || revision from rectification_applications where id = $1
     on conflict (dedupe_key) do nothing`, [appId]);
}

export async function adminNoticeEmail(db: Db, appId: string, panelUrl?: string): Promise<NoticeEmail | null> {
  const { rows } = await db.query<{ pid: string; ref: string; submitted: Date | null; revision: number; knowledge: string | null; from: string | null; to: string | null; status: string;
    verification: string; store: string; test: boolean; events: string; run: string | null; docs: string }>(
    `select a.public_id::text as pid, a.reference_number as ref, a.submitted_at as submitted, a.revision, a.birth_time_knowledge as knowledge,
            a.search_from as "from", a.search_to as "to", a.status, pu.verification_status as verification, pu.store, pu.test,
            (select count(*) from rectification_application_events e where e.application_id = a.id)::text as events,
            (select status from rectification_calculation_runs c where c.application_id = a.id order by id desc limit 1) as run,
            (select count(*) from rectification_documents d where d.application_id = a.id and d.document_type in ('teknik_pdf', 'veri_json'))::text as docs
       from rectification_applications a join rectification_rights r on r.id = a.right_id join rectification_purchases pu on pu.id = r.purchase_id where a.id = $1`, [appId]);
  const a = rows[0];
  if (!a) return null;
  const indep = await independentCount(db, appId);
  const link = panelUrl ? `${panelUrl.replace(/\/$/, '')}/#/basvuru/${a.pid}` : null;
  const lines: Array<[string, string]> = [
    ['Başvuru numarası', a.ref], ['Başvuru tarihi', trDate(a.submitted)], ['Revizyon', String(a.revision)],
    ['Ödeme onayı', `${a.verification === 'verified' ? 'Doğrulandı' : a.verification}${a.test ? ' (test satın alması)' : ''} · ${a.store === 'app_store' ? 'App Store' : a.store === 'google_play' ? 'Google Play' : a.store}`],
    ['Doğum saati bilgi düzeyi', KN[a.knowledge ?? ''] ?? '—'], ['Yaşam olayı sayısı', a.events],
    ['Veri yeterliliği', `${sufficiency(indep).label} (${indep} bağımsız olay)`],
    ['Tarama aralığı', a.from && a.to ? `${a.from}–${a.to}` : '—'], ['Teknik hesap', a.run === 'completed' ? 'Tamamlandı' : a.run === 'failed' ? 'Hata (teknik kontrol gerekiyor)' : (a.run ?? '—')],
    ['Teknik dosyalar', Number(a.docs) >= 2 ? 'Hazır (panelden indirilir)' : 'Hazır değil'], ['Durum', STATUS_LABEL[a.status] ?? a.status],
  ];
  const subject = `POSEIDON ASTRO | Yeni Rektifikasyon Başvurusu | ${a.ref}`;
  const text = `${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${link ? `Yönetici paneli: ${link}\n\n` : ''}Teknik PDF ve JSON yalnız kimlik doğrulamalı yönetici panelinden indirilir; bu e-posta ek içermez.\n\nPOSEIDON ASTRO`;
  const html = `<!doctype html><html lang="tr"><body style="font-family:Arial,sans-serif;color:#0b1b3a"><h2 style="color:#14283F">Yeni Rektifikasyon Başvurusu</h2>`
    + `<table style="border-collapse:collapse">${lines.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5a6478">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('')}</table>`
    + (link ? `<p><a href="${esc(link)}" style="color:#1F5FA0">Yönetici panelinde aç</a></p>` : '')
    + '<p style="color:#5a6478;font-size:13px">Teknik PDF ve JSON yalnız kimlik doğrulamalı yönetici panelinden indirilir; bu e-posta ek içermez.</p><p>POSEIDON ASTRO</p></body></html>';
  return { subject, text, html };
}

function userReportEmail(type: string): NoticeEmail {
  const t = type === 'rapor_guncellendi' ? 'Rektifikasyon Raporunuz Güncellendi' : 'Rektifikasyon Raporunuz Hazır!';
  const b = type === 'rapor_guncellendi'
    ? 'Rektifikasyon raporunuzun yeni sürümü yayınlandı. Güncel raporunuzu POSEIDON ASTRO uygulamasından inceleyebilirsiniz.'
    : 'Rektifikasyon çalışmanız tamamlandı. Kişisel astroloji raporunuzu POSEIDON ASTRO uygulamasından inceleyebilirsiniz.';
  return { subject: `POSEIDON ASTRO | ${t}`, text: `${t}\n\n${b}\n\nPOSEIDON ASTRO`, html: `<!doctype html><html lang="tr"><body style="font-family:Arial,sans-serif;color:#0b1b3a"><h2 style="color:#14283F">${t}</h2><p>${b}</p><p>POSEIDON ASTRO</p></body></html>` };
}

/**
 * Bekleyen e-posta bildirimlerini gönderir (yönetici ve kullanıcı). Satırlar kilitlenerek alınır: eşzamanlı iki çağrı aynı
 * e-postayı iki kez göndermez. Gönderici ya da adres yoksa satır bekler (yapılandırma sonradan tamamlanınca gönderilir).
 */
export async function deliverPending(db: Db, sender: EmailSender, cfg: NotifierConfig, now: Date, limit = 20): Promise<{ sent: number; failed: number }> {
  if (!sender.sendNotice) return { sent: 0, failed: 0 };
  let sent = 0, failed = 0;
  for (let i = 0; i < limit; i++) {
    const done = await db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string; app: string; channel: string; type: string; attempts: number; email: string | null }>(
        `select n.id::text, n.application_id::text as app, n.channel, n.notification_type as type, n.attempts, u.email
           from rectification_notifications n left join users u on u.id = n.user_id and u.deleted_at is null
          where n.delivery_status = 'pending' and n.channel in ('yonetici_eposta', 'eposta') and n.attempts < $1
            and ($2::boolean or n.channel <> 'yonetici_eposta')
          order by n.id limit 1 for update of n skip locked`, [MAX_ATTEMPTS, !!cfg.adminEmail]);
      const n = rows[0];
      if (!n) return null;
      const to = n.channel === 'yonetici_eposta' ? cfg.adminEmail! : n.email;
      const msg = n.channel === 'yonetici_eposta' ? await adminNoticeEmail(tx, n.app, cfg.panelUrl) : n.type === 'rapor_hazir' || n.type === 'rapor_guncellendi' ? userReportEmail(n.type) : null;
      if (!to || !msg) {
        await tx.query("update rectification_notifications set delivery_status = 'failed', last_error = $2 where id = $1", [n.id, !to ? 'alıcı yok' : 'şablon yok']);
        return 'failed';
      }
      try {
        await sender.sendNotice!(to, msg);
        await tx.query("update rectification_notifications set delivery_status = 'sent', sent_at = $2, attempts = attempts + 1, last_error = null where id = $1", [n.id, now]);
        return 'sent';
      } catch (e) {
        const att = n.attempts + 1;
        await tx.query('update rectification_notifications set attempts = $2, last_error = $3, delivery_status = $4 where id = $1',
          [n.id, att, String((e as Error)?.message ?? e).slice(0, 300), att >= MAX_ATTEMPTS ? 'failed' : 'pending']);
        return 'retry';
      }
    });
    if (done === null) break;
    if (done === 'sent') sent++;
    else { failed++; if (done === 'retry') break; } // sağlayıcı hatasında bu turu bitir; sonraki çalıştırmada yeniden denenir
  }
  return { sent, failed };
}

/** Panel "yeniden gönder" (§33): başarısız ya da bekleyen yönetici bildirimini yeniden kuyruğa alır. */
export async function requeueAdminNotice(db: Db, appId: string): Promise<boolean> {
  await queueAdminNotice(db, appId);
  const r = await db.query("update rectification_notifications set delivery_status = 'pending', attempts = 0, last_error = null where application_id = $1 and channel = 'yonetici_eposta' and delivery_status <> 'sent' returning id", [appId]);
  return r.rows.length > 0;
}

/** K70: kilit ekranında görünen push metinleri; kişisel veri yok (ad, doğum bilgisi, aday saat yazılmaz). */
export const PUSH_TEXT: Readonly<Record<string, { title: string; body: string }>> = {
  rapor_hazir: { title: 'Rektifikasyon raporunuz hazır', body: 'Raporunuzu POSEIDON ASTRO uygulamasından inceleyebilirsiniz.' },
  rapor_guncellendi: { title: 'Rektifikasyon raporunuz güncellendi', body: 'Raporunuzun yeni sürümü uygulamada.' },
  ek_bilgi: { title: 'Rektifikasyon başvurunuz için ek bilgi gerekiyor', body: 'Uzmanımızın sorusunu uygulamadan yanıtlayabilirsiniz.' },
};

/**
 * Bekleyen push bildirimlerini gönderir (K70). Kullanıcının kayıtlı cihazı yoksa (izin verilmemiş, web) satır hata
 * değil 'skipped / cihaz yok' olur (hata değil), yeniden denenmez; uygulama içi bildirim zaten vardır. Expo'nun geçersiz dediği jetonlar silinir. Herhangi bir cihaza
 * ulaşılırsa gönderildi sayılır; sağlayıcı hatasında e-postadaki gibi en fazla MAX_ATTEMPTS kez yeniden denenir.
 */
export async function deliverPush(db: Db, sender: PushSender | null, now: Date, limit = 20): Promise<{ sent: number; failed: number; skipped: number }> {
  if (!sender) return { sent: 0, failed: 0, skipped: 0 };
  let sent = 0, failed = 0, skipped = 0;
  for (let i = 0; i < limit; i++) {
    const done = await db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string; userId: string | null; type: string; attempts: number; appPid: string }>(
        `select n.id::text, n.user_id::text as "userId", n.notification_type as type, n.attempts, a.public_id::text as "appPid"
           from rectification_notifications n join rectification_applications a on a.id = n.application_id
          where n.delivery_status = 'pending' and n.channel = 'push' and n.attempts < $1
          order by n.id limit 1 for update of n skip locked`, [MAX_ATTEMPTS]);
      const n = rows[0];
      if (!n) return null;
      const text = PUSH_TEXT[n.type];
      const tokens = n.userId ? await userPushTokens(tx, n.userId) : [];
      if (!text) {
        await tx.query("update rectification_notifications set delivery_status = 'failed', last_error = 'şablon yok' where id = $1", [n.id]);
        return 'failed';
      }
      if (!tokens.length) {
        await tx.query("update rectification_notifications set delivery_status = 'skipped', last_error = 'cihaz yok' where id = $1", [n.id]);
        return 'skipped';
      }
      try {
        const tickets = await sender.send(tokens.map((to) => ({ to, ...text, data: { kind: 'rektifikasyon', applicationId: n.appPid } })));
        await removePushTokens(tx, tokens.filter((_, k) => { const t = tickets[k]; return t?.status === 'error' && t.details?.error === 'DeviceNotRegistered'; }));
        const ok = tickets.some((t) => t.status === 'ok');
        const err = tickets.find((t) => t.status === 'error');
        await tx.query('update rectification_notifications set delivery_status = $2, sent_at = $3, attempts = attempts + 1, last_error = $4 where id = $1',
          [n.id, ok ? 'sent' : 'failed', ok ? now : null, err && err.status === 'error' ? `${err.details?.error ?? 'hata'}: ${err.message}`.slice(0, 300) : null]);
        return ok ? 'sent' : 'failed';
      } catch (e) {
        const att = n.attempts + 1;
        await tx.query('update rectification_notifications set attempts = $2, last_error = $3, delivery_status = $4 where id = $1',
          [n.id, att, String((e as Error)?.message ?? e).slice(0, 300), att >= MAX_ATTEMPTS ? 'failed' : 'pending']);
        return 'retry';
      }
    });
    if (done === null) break;
    if (done === 'sent') sent++;
    else if (done === 'skipped') skipped++;
    else { failed++; if (done === 'retry') break; }
  }
  return { sent, failed, skipped };
}
