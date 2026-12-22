import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import type { EmailSender, NoticeEmail } from '../auth/email-sender.ts';
import { createSession, resolveSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { proofEmailHash } from './deletion-proof.ts';
import { INACTIVITY_DAYS, inactivityNoticeEmail, NOTICE_GRACE_DAYS, processInactiveAccounts } from './inactive-accounts.ts';

const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
const DAY = 86_400_000;
const T0 = new Date('2026-12-01T09:00:00Z');
const at = (days: number, hours = 0) => new Date(T0.getTime() + days * DAY + hours * 3_600_000);

describe('hareketsiz hesaplar (gizlilik politikası §7: 2 yıl → bildirim → 30 gün sonra silme)', () => {
  let db: Db;
  const sent: { to: string; message: NoticeEmail }[] = [];
  const failFor = new Set<string>();
  const sender: EmailSender = {
    async sendLoginCode() {},
    async sendNotice(to, message) {
      if (failFor.has(to)) throw new Error('SMTP 451');
      sent.push({ to, message });
    },
  };
  const ids: Record<string, string> = {};
  const user = async (id: string) =>
    (await db.query<{ last: Date; notice: Date | null; updated: Date }>(
      'select last_activity_at as last, inactivity_notice_at as notice, updated_at as updated from users where id = $1', [id])).rows[0];

  before(async () => {
    db = await createTestDb();
    for (const name of ['alice', 'bob', 'carol', 'erin', 'frank', 'george']) {
      const u = await findOrCreateUser(db, { provider: 'email', subject: `${name}@x.co`, email: `${name}@x.co`, emailVerified: true });
      ids[name] = u.userId;
      await createSession(db, u.userId, T0, 30);
    }
    // E-postası olmayan hesap (Apple ile girişte e-posta paylaşılmamış)
    const dave = await findOrCreateUser(db, { provider: 'apple', subject: 'apple-dave', email: null, emailVerified: false });
    ids.dave = dave.userId;
    await createSession(db, dave.userId, T0, 30);
    // carol: etkin Premium (2 yıl dolduğunda hâlâ abone)
    await grantManual(db, ids.carol!, 366, at(INACTIVITY_DAYS - 5));
    // erin: sonuçlanmamış iade talebi
    await db.query(
      `insert into refund_requests (user_id, reason, paid_until, unused_days, due_at) values ($1, 'kullanmiyorum', $2, 10, $3)`,
      [ids.erin, at(10), at(15)],
    );
    // bob: 400. gün yeniden giriş yaptı
    await createSession(db, ids.bob!, at(400), 30);
  });
  after(async () => db.close());

  it('oturum kullanımı hareketi en çok günde bir yazar; updated_at değişmez', async () => {
    const token = await createSession(db, ids.george!, at(1), 30);
    const before = await user(ids.george!);
    assert.equal(before!.last.toISOString(), at(1).toISOString());
    assert.ok(await resolveSession(db, token, at(1, 5)));
    assert.equal((await user(ids.george!))!.last.toISOString(), at(1).toISOString(), '5 saat sonra yazılmaz');
    assert.ok(await resolveSession(db, token, at(2, 1)));
    const after = await user(ids.george!);
    assert.equal(after!.last.toISOString(), at(2, 1).toISOString(), '1 günden sonra yazılır');
    assert.equal(after!.updated.toISOString(), before!.updated.toISOString(), 'hareket kaydı updated_at değiştirmez');
    // Sonraki adımlar için george'u yeniden T0'dan hareketsiz say
    await db.query('update users set last_activity_at = $2 where id = $1', [ids.george, T0]);
  });

  it('2 yıl dolmadan hiçbir şey yapılmaz', async () => {
    const r = await processInactiveAccounts(db, sender, SECRET, at(INACTIVITY_DAYS - 1));
    assert.deepEqual(r, { notified: 0, notifyFailed: 0, noEmail: 0, deleted: 0, senderMissing: false });
    assert.equal(sent.length, 0);
  });

  it('e-posta göndericisi yoksa bildirim adımı atlanır, kimse silinmez', async () => {
    const r = await processInactiveAccounts(db, { async sendLoginCode() {} }, SECRET, at(INACTIVITY_DAYS + 1));
    assert.deepEqual(r, { notified: 0, notifyFailed: 0, noEmail: 0, deleted: 0, senderMissing: true });
  });

  it('2 yıl sonra bildirim: Premium, açık iade ve yakın zamanda giriş yapan hariç; e-postasız sayılır; başarısız gönderim yazılmaz', async () => {
    failFor.add('george@x.co');
    const now = at(INACTIVITY_DAYS + 1);
    const r = await processInactiveAccounts(db, sender, SECRET, now);
    assert.deepEqual(r, { notified: 2, notifyFailed: 1, noEmail: 1, deleted: 0, senderMissing: false });
    assert.deepEqual(sent.map((s) => s.to).sort(), ['alice@x.co', 'frank@x.co']);
    assert.equal((await user(ids.alice!))!.notice!.toISOString(), now.toISOString());
    for (const n of ['bob', 'carol', 'erin', 'george', 'dave']) assert.equal((await user(ids[n]!))!.notice, null, n);
    const m = sent[0]!.message;
    assert.equal(m.subject, 'Poseidon Astro · hesabınız kullanılmadığı için silinecek');
    assert.match(m.text, /2 yıldır hiçbir işlem yapılmadı/);
    assert.match(m.text, new RegExp(`${at(INACTIVITY_DAYS + 1 + NOTICE_GRACE_DAYS).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\./g, '\\.')} tarihinden sonra silinecek\\. Silme işlemi gerçekleştirildiğinde ilgili bilgiler aktif sistemlerden kaldırılır`));
    assert.match(m.text, /uygulamaya giriş yapmanız yeterlidir/);
    assert.match(m.html, /^<!doctype html>/);
    failFor.clear();
  });

  it('bildirim tekrarlanmaz; 30 gün dolmadan silinmez; arada giriş yapan hesabın bildirimi kalkar', async () => {
    await createSession(db, ids.frank!, at(INACTIVITY_DAYS + 5), 30); // frank geri döndü
    assert.equal((await user(ids.frank!))!.notice, null);
    const r = await processInactiveAccounts(db, sender, SECRET, at(INACTIVITY_DAYS + 10));
    assert.equal(r.deleted, 0);
    assert.equal(r.notified, 1); // yalnız dünkü gönderimi başarısız olan george
    assert.deepEqual(sent.map((s) => s.to).sort(), ['alice@x.co', 'frank@x.co', 'george@x.co']);
  });

  it('bildirimden 30 gün sonra hâlâ hareketsizse DELETE /v1/me ile aynı yoldan silinir (ispat kaydı dahil)', async () => {
    const r = await processInactiveAccounts(db, sender, SECRET, at(INACTIVITY_DAYS + 1 + NOTICE_GRACE_DAYS));
    assert.equal(r.deleted, 1);
    assert.equal((await db.query('select 1 from users where id = $1', [ids.alice])).rows.length, 0);
    for (const n of ['bob', 'carol', 'dave', 'erin', 'frank', 'george']) {
      assert.equal((await db.query('select 1 from users where id = $1', [ids[n]])).rows.length, 1, n);
    }
    const proof = await db.query<{ email_hashes: string[]; scope: string }>('select email_hashes, scope from deletion_log');
    assert.equal(proof.rows.length, 1);
    assert.deepEqual(proof.rows[0]!.email_hashes, [proofEmailHash(SECRET, 'alice@x.co')]);
    assert.equal(proof.rows[0]!.scope, 'account');
    assert.equal((await db.query('select 1 from sessions where user_id = $1', [ids.alice])).rows.length, 0);
  });

  it('bildirim sonrası Premium alan hesap silinmez', async () => {
    const now = at(INACTIVITY_DAYS + 10 + NOTICE_GRACE_DAYS);
    await grantManual(db, ids.george!, 30, at(INACTIVITY_DAYS + 20));
    // grantManual hareket sayılmaz (yalnız giriş/oturum); george hâlâ hareketsiz ama Premium
    const r = await processInactiveAccounts(db, sender, SECRET, now);
    assert.equal(r.deleted, 0);
    assert.equal((await db.query('select 1 from users where id = $1', [ids.george])).rows.length, 1);
  });

  it('e-posta metni gizlilik politikasına bağlanır', () => {
    const m = inactivityNoticeEmail(at(30));
    assert.match(m.text, /https:\/\/www\.poseidonastro\.com\/gizlilik/);
    assert.match(m.text, /destek@poseidonastro\.com/);
  });
});

describe('hesap silme koşul denetimi (kilit altında yeniden denetim)', () => {
  it('koşul false dönerse hesap ve ispat kaydı oluşmaz; true dönerse silinir', async () => {
    const { deleteAccount } = await import('./account-deletion.ts');
    const db = await createTestDb();
    try {
      const u = (await findOrCreateUser(db, { provider: 'email', subject: 'kosul@x.co', email: 'kosul@x.co', emailVerified: true })).userId;
      await deleteAccount(db, u, T0, SECRET, async () => false);
      assert.equal((await db.query('select 1 from users where id = $1', [u])).rows.length, 1, 'koşul sağlanmadı: silinmedi');
      assert.equal((await db.query('select 1 from deletion_log')).rows.length, 0);
      await deleteAccount(db, u, T0, SECRET, async () => true);
      assert.equal((await db.query('select 1 from users where id = $1', [u])).rows.length, 0);
    } finally { await db.close(); }
  });
});
