import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { Db } from '../db/types.ts';

/**
 * Destek talepleri (Destek Merkezi talimatı 04.12.2026 §8–§9). Veritabanı işlemleri burada; HTTP katmanı routes.ts'te.
 * - Talep numarası PA-<yıl>-<6 hane>; yıl İstanbul saatine göre.
 * - Giriş yapmamış kişi talebini yalnız takip anahtarıyla görür. Anahtar bir kez üretilip kişiye verilir (ekranda ve e-postada);
 *   veritabanında yalnız SHA-256 özeti durur. Talep numarası tek başına içerik göstermez.
 * - Metinler düz metin olarak saklanır; HTML'e çevrilmez. Gösterimde her zaman kaçış yapılır (sayfada textContent, e-postada escape).
 */
export const CATEGORIES = {
  hesap: 'Hesap ve profil işlemleri',
  premium: 'Premium ve abonelik',
  'odeme-iade': 'Ödeme ve iade',
  hesaplama: 'Astrolojik hesaplama sorunu',
  rektifikasyon: 'Rektifikasyon',
  teknik: 'Teknik sorun',
  gizlilik: 'Gizlilik ve KVKK',
  oneri: 'Öneri ve geri bildirim',
  diger: 'Diğer',
  // Abonelik yönetimi revizyonu (04.12.2026 §8): ortak yasal başvuru ve destek kategorileri.
  'abonelik-odeme': 'Abonelik ve ödeme sorunları',
  'magaza-iade': 'Mağaza tarafından yönlendirilen iade talepleri',
  cayma: 'Cayma hakkı başvurusu',
  fesih: 'Yasal fesih başvurusu',
  'kalan-sure-iade': 'Kullanılmayan abonelik süresine ilişkin iade',
  'ayipli-hizmet': 'Ayıplı hizmet bildirimi',
  'tuketici-diger': 'Diğer tüketici hakları',
} as const;
/**
 * Formda gösterilen kategoriler. "Rektifikasyon" listelenmez: hizmet sunulmuyor (K124, 01.12.2026; Kullanım Koşulları v3'te
 * maddesi yok). Veritabanı kısıtı değeri kabul etmeye devam eder (geriye dönük uyum), API yeni talepte reddeder.
 */
export type Category = keyof typeof CATEGORIES;

/**
 * Yasal başvuru kategorileri (revizyon §7–§9). Yönetimde ayrı işaretlenir; Premium şartı yoktur, mağaza reddi beklenmez.
 * "Premium ve abonelik" ile "Ödeme ve iade" eski kayıtlar için durur; yeni talepte yerlerini "Abonelik ve ödeme sorunları"
 * ile "Mağaza tarafından yönlendirilen iade talepleri" alır.
 */
export const LEGAL_CATEGORIES = ['magaza-iade', 'cayma', 'fesih', 'kalan-sure-iade', 'ayipli-hizmet', 'tuketici-diger'] as const satisfies readonly Category[];
export const GENERAL_CATEGORIES = ['abonelik-odeme', 'hesap', 'hesaplama', 'teknik', 'gizlilik', 'oneri', 'diger'] as const satisfies readonly Category[];
export const FORM_CATEGORIES = [...GENERAL_CATEGORIES, ...LEGAL_CATEGORIES] as const;
export const isLegalCategory = (c: string): boolean => (LEGAL_CATEGORIES as readonly string[]).includes(c);

/**
 * Yasal işlem süresi: yalnız onaylı belgelerde süresi yazılı başvurularda. Ön Bilgilendirme Formu §5.3: fesih talebi
 * "en geç 7 gün içinde işleme alınır"; §7: iadesi gereken bedel "en geç 15 gün içinde iade edilir". Diğer kategorilerde
 * belgede süre yazmadığı için uyarı tarihi konmaz (yönetim notunda belirtilir). Talep kapatılması yükümlülüğü tek başına yerine getirmez.
 */
export const LEGAL_DUE_DAYS: Partial<Record<Category, number>> = {
  fesih: 7,
  'kalan-sure-iade': 15,
  // Mevzuattan, belgeden değil (denetçi bulgusu 04.12.2026): Mesafeli Sözleşmeler Yönetmeliği m.13/1, cayma bildiriminin
  // ulaşmasından itibaren 14 gün içinde iade. Yalnız yönetim panelindeki iç hatırlatmadır; yasal metin değişmez.
  cayma: 14,
};
/** Yönetimde "süre yaklaşıyor" uyarısı: bitişe bu kadar gün kala. */
export const DUE_WARN_DAYS = 2;

export const STORE_SOURCES = { app_store: 'App Store', google_play: 'Google Play', manuel: 'Elle verilen Premium', promosyon: 'Tanıtım dönemi' } as const;
export type StoreSource = keyof typeof STORE_SOURCES;

export const PLATFORMS = { web: 'Web sitesi', ios: 'iOS', android: 'Android' } as const;
export type Platform = keyof typeof PLATFORMS;

export const STATUSES = { alindi: 'Alındı', inceleniyor: 'İnceleniyor', yanitlandi: 'Yanıtlandı', tamamlandi: 'Tamamlandı' } as const;
export type Status = keyof typeof STATUSES;

/**
 * Saklama: talep, son hareketinden (sonuçlanma ya da son mesaj) 2 yıl sonra mesajlarıyla birlikte silinir (bakım işi).
 * Gizlilik Politikası §7 "Destek e-postaları: talebin sonuçlanmasından itibaren 2 yıl" ile aynı süre.
 */
export const RETENTION_DAYS = 730;

/** Tekrar gönderim ve kötüye kullanım sınırları. */
export const LIMITS = {
  /** Aynı e-posta + konu + mesaj bu süre içinde ikinci kez gelirse yeni talep açılmaz. */
  duplicateWindowMinutes: 30,
  /** Bir e-posta adresinden 24 saatte açılabilecek en çok talep. */
  perEmailPerDay: 5,
  /** Talep başına kullanıcı mesajı üst sınırı (ilk mesaj dahil). */
  userMessagesPerTicket: 20,
} as const;

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();

export function newAccessKey(): string {
  return randomBytes(18).toString('base64url');
}

export const TICKET_NO_RE = /^PA-\d{4}-\d{6,}$/;
export const ACCESS_KEY_RE = /^[A-Za-z0-9_-]{24}$/;

export type NewTicket = {
  readonly userId: string | null;
  readonly email: string;
  readonly category: Category;
  readonly platform: Platform;
  readonly appVersion: string | null;
  readonly subject: string;
  readonly message: string;
  /** Başvuru anındaki satın alma platformu ve paket (hesaplı talepte sunucu doldurur; misafirde null). */
  readonly storeSource?: StoreSource | null;
  readonly storeProduct?: string | null;
};

export type TicketMessage = { readonly yazar: 'kullanici' | 'destek'; readonly metin: string; readonly tarih: string };
export type TicketView = {
  readonly talepNo: string;
  readonly kategori: Category;
  readonly platform: Platform;
  readonly surum: string | null;
  readonly konu: string;
  readonly durum: Status;
  readonly olusturma: string;
  readonly guncelleme: string;
  readonly mesajlar: readonly TicketMessage[];
};
export type AdminTicketView = TicketView & {
  readonly eposta: string; readonly hesapli: boolean;
  readonly yasal: boolean; readonly satinAlma: StoreSource | null; readonly paket: string | null;
  readonly yasalSure: string | null; readonly sureDurumu: 'gecti' | 'yaklasiyor' | 'var' | null; readonly kapanis: string | null;
};

export class DuplicateTicketError extends Error {}
export class TooManyTicketsError extends Error {}

const iso = (d: Date | string) => new Date(d).toISOString();

export async function createTicket(db: Db, t: NewTicket, now: Date): Promise<{ ticketNo: string; accessKey: string }> {
  const contentHash = sha256(`${t.email}\n${t.subject}\n${t.message}`);
  return db.transaction(async (tx) => {
    const dup = await tx.query('select 1 from support_tickets where content_hash = $1 and created_at > $2 limit 1', [
      contentHash,
      new Date(now.getTime() - LIMITS.duplicateWindowMinutes * 60_000),
    ]);
    if (dup.rows.length) throw new DuplicateTicketError();
    const count = await tx.query<{ n: number }>('select count(*)::int as n from support_tickets where email = $1 and created_at > $2', [
      t.email,
      new Date(now.getTime() - 24 * 60 * 60_000),
    ]);
    if ((count.rows[0]?.n ?? 0) >= LIMITS.perEmailPerDay) throw new TooManyTicketsError();
    const accessKey = newAccessKey();
    const dueDays = LEGAL_DUE_DAYS[t.category];
    const due = dueDays ? new Date(now.getTime() + dueDays * 24 * 60 * 60_000) : null;
    const ins = await tx.query<{ id: string; ticket_no: string }>(
      `insert into support_tickets (ticket_no, user_id, email, category, platform, app_version, subject, access_hash, content_hash, created_at, updated_at,
                                    store_source, store_product, legal_due_at)
       values ('PA-' || to_char($1::timestamptz at time zone 'Europe/Istanbul', 'YYYY') || '-' || lpad(nextval('support_ticket_no_seq')::text, 6, '0'),
               $2, $3, $4, $5, $6, $7, $8, $9, $1, $1, $10, $11, $12)
       returning id, ticket_no`,
      [now, t.userId, t.email, t.category, t.platform, t.appVersion, t.subject, sha256(accessKey), contentHash, t.storeSource ?? null, t.storeProduct ?? null, due],
    );
    const row = ins.rows[0]!;
    await tx.query(`insert into support_messages (ticket_id, author, body, created_at) values ($1, 'kullanici', $2, $3)`, [row.id, t.message, now]);
    return { ticketNo: row.ticket_no, accessKey };
  });
}

type TicketRow = {
  id: string; ticket_no: string; email: string; user_id: string | null; category: Category; platform: Platform; app_version: string | null;
  subject: string; status: Status; created_at: Date | string; updated_at: Date | string;
  store_source: StoreSource | null; store_product: string | null; legal_due_at: Date | string | null; closed_at: Date | string | null;
};
const TICKET_COLS = 'id, ticket_no, email, user_id, category, platform, app_version, subject, status, created_at, updated_at, store_source, store_product, legal_due_at, closed_at';

async function messagesFor(db: Db, ids: readonly string[]): Promise<Map<string, TicketMessage[]>> {
  const out = new Map<string, TicketMessage[]>();
  if (!ids.length) return out;
  const { rows } = await db.query<{ ticket_id: string; author: 'kullanici' | 'destek'; body: string; created_at: Date | string }>(
    'select ticket_id, author, body, created_at from support_messages where ticket_id = any($1::bigint[]) order by created_at, id',
    [ids],
  );
  for (const r of rows) {
    const k = String(r.ticket_id);
    out.set(k, [...(out.get(k) ?? []), { yazar: r.author, metin: r.body, tarih: iso(r.created_at) }]);
  }
  return out;
}

const view = (r: TicketRow, msgs: readonly TicketMessage[]): TicketView => ({
  talepNo: r.ticket_no,
  kategori: r.category,
  platform: r.platform,
  surum: r.app_version,
  konu: r.subject,
  durum: r.status,
  olusturma: iso(r.created_at),
  guncelleme: iso(r.updated_at),
  mesajlar: msgs,
});

/** Giriş yapmış kullanıcının kendi talepleri (en yeni önce, en çok 50). */
export async function ticketsForUser(db: Db, userId: string): Promise<TicketView[]> {
  const { rows } = await db.query<TicketRow>(`select ${TICKET_COLS} from support_tickets where user_id = $1 order by created_at desc limit 50`, [userId]);
  const msgs = await messagesFor(db, rows.map((r) => String(r.id)));
  return rows.map((r) => view(r, msgs.get(String(r.id)) ?? []));
}

/** Takip anahtarıyla tek talep. Numara ya da anahtar yanlışsa null (hangisinin yanlış olduğu söylenmez). */
export async function ticketByKey(db: Db, ticketNo: string, accessKey: string): Promise<TicketView | null> {
  const r = await findByKey(db, ticketNo, accessKey);
  if (!r) return null;
  return view(r, (await messagesFor(db, [String(r.id)])).get(String(r.id)) ?? []);
}

async function findByKey(db: Db, ticketNo: string, accessKey: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow & { access_hash: Uint8Array }>(`select ${TICKET_COLS}, access_hash from support_tickets where ticket_no = $1`, [ticketNo]);
  const r = rows[0];
  const given = sha256(accessKey);
  // Talep yoksa da aynı karşılaştırma yapılır (zamanlama farkı olmasın).
  const stored = r ? Buffer.from(r.access_hash) : Buffer.alloc(32);
  const ok = timingSafeEqual(stored, given) && !!r;
  return ok ? r : null;
}

export type ReplyTarget = { readonly kind: 'user'; readonly userId: string } | { readonly kind: 'key'; readonly accessKey: string };

export class TicketClosedError extends Error {}
export class TooManyMessagesError extends Error {}

/** Kullanıcının kendi talebine ek mesajı. Tamamlanmış talebe yazılamaz (yeni talep açılır). Durum "Alındı"ya döner. */
export async function addUserMessage(db: Db, ticketNo: string, target: ReplyTarget, body: string, now: Date): Promise<boolean> {
  let row: TicketRow | null;
  if (target.kind === 'user') {
    const { rows } = await db.query<TicketRow>(`select ${TICKET_COLS} from support_tickets where ticket_no = $1 and user_id = $2`, [ticketNo, target.userId]);
    row = rows[0] ?? null;
  } else {
    row = await findByKey(db, ticketNo, target.accessKey);
  }
  if (!row) return false;
  if (row.status === 'tamamlandi') throw new TicketClosedError();
  const c = await db.query<{ n: number }>(`select count(*)::int as n from support_messages where ticket_id = $1 and author = 'kullanici'`, [row.id]);
  if ((c.rows[0]?.n ?? 0) >= LIMITS.userMessagesPerTicket) throw new TooManyMessagesError();
  await db.transaction(async (tx) => {
    await tx.query(`insert into support_messages (ticket_id, author, body, created_at) values ($1, 'kullanici', $2, $3)`, [row.id, body, now]);
    await tx.query(`update support_tickets set status = 'alindi', updated_at = $2 where id = $1`, [row.id, now]);
  });
  return true;
}

// ---- Yönetim ----

const DAY = 24 * 60 * 60_000;
/** Yasal süre uyarısı: açık talepte bitiş geçtiyse "gecti", DUE_WARN_DAYS içindeyse "yaklasiyor". Kapalı talepte uyarı yok. */
function dueState(r: TicketRow, now: Date): AdminTicketView['sureDurumu'] {
  if (!r.legal_due_at) return null;
  if (r.status === 'tamamlandi') return 'var';
  const left = new Date(r.legal_due_at).getTime() - now.getTime();
  return left < 0 ? 'gecti' : left <= DUE_WARN_DAYS * DAY ? 'yaklasiyor' : 'var';
}
const adminExtra = (r: TicketRow, now: Date) => ({
  eposta: r.email, hesapli: r.user_id !== null, yasal: isLegalCategory(r.category),
  satinAlma: r.store_source, paket: r.store_product,
  yasalSure: r.legal_due_at ? iso(r.legal_due_at) : null, sureDurumu: dueState(r, now), kapanis: r.closed_at ? iso(r.closed_at) : null,
});

export async function adminList(db: Db, status: Status | null, now: Date = new Date()): Promise<Array<Omit<AdminTicketView, 'mesajlar'> & { readonly mesajSayisi: number }>> {
  const { rows } = await db.query<TicketRow & { n: number }>(
    `select ${TICKET_COLS.split(', ').map((c) => `t.${c}`).join(', ')}, (select count(*)::int from support_messages m where m.ticket_id = t.id) as n
       from support_tickets t where ($1::text is null or t.status = $1)
      order by (t.legal_due_at is not null and t.status <> 'tamamlandi') desc, t.legal_due_at asc nulls last, t.updated_at desc limit 200`,
    [status],
  );
  return rows.map((r) => {
    const { mesajlar: _m, ...rest } = view(r, []);
    return { ...rest, ...adminExtra(r, now), mesajSayisi: r.n };
  });
}

export async function adminGet(db: Db, ticketNo: string, now: Date = new Date()): Promise<AdminTicketView | null> {
  const { rows } = await db.query<TicketRow>(`select ${TICKET_COLS} from support_tickets where ticket_no = $1`, [ticketNo]);
  const r = rows[0];
  if (!r) return null;
  return { ...view(r, (await messagesFor(db, [String(r.id)])).get(String(r.id)) ?? []), ...adminExtra(r, now) };
}

/** Destek yanıtı ekler ve durumu günceller (verilmezse "Yanıtlandı"). Talep yoksa null. */
export async function adminReply(db: Db, ticketNo: string, body: string, status: Status, now: Date): Promise<AdminTicketView | null> {
  const found = await db.query<{ id: string }>('select id from support_tickets where ticket_no = $1', [ticketNo]);
  const id = found.rows[0]?.id;
  if (!id) return null;
  await db.transaction(async (tx) => {
    await tx.query(`insert into support_messages (ticket_id, author, body, created_at) values ($1, 'destek', $2, $3)`, [id, body, now]);
    await setStatusTx(tx, id, status, now);
  });
  return adminGet(db, ticketNo, now);
}

export async function adminSetStatus(db: Db, ticketNo: string, status: Status, now: Date): Promise<AdminTicketView | null> {
  const found = await db.query<{ id: string }>('select id from support_tickets where ticket_no = $1', [ticketNo]);
  const id = found.rows[0]?.id;
  if (!id) return null;
  await setStatusTx(db, id, status, now);
  return adminGet(db, ticketNo, now);
}

async function setStatusTx(db: Db, id: string, status: Status, now: Date) {
  await db.query(
    `update support_tickets set status = $2, updated_at = $3, closed_at = case when $2 = 'tamamlandi' then $3::timestamptz else null end where id = $1`,
    [id, status, now],
  );
}

/** Bakım: saklama süresi dolan talepleri (mesajlarıyla) siler. */
export async function purgeOldTickets(db: Db, now: Date): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `with d as (delete from support_tickets where updated_at < $1 returning 1) select count(*)::int as n from d`,
    [new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60_000)],
  );
  return rows[0]?.n ?? 0;
}
