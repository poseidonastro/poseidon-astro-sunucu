import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import type { NoticeEmail } from '../auth/email-sender.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { addEvent, createDraft, submit, updateDraft } from './applications.ts';
import { notifyUser } from './admin.ts';
import { deliverPending, MAX_ATTEMPTS, queueAdminNotice, requeueAdminNotice } from './notifier.ts';
import { getSettings, grantFromPurchase } from './purchases.ts';

/** Rektifikasyon e-posta bildirimleri (talimat §33, §42). Uydurma veriler. */
describe('rektifikasyon e-posta bildirimleri', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let appId = '';
  let userId = '';
  const sent: Array<{ to: string; m: NoticeEmail }> = [];
  let failNext = 0;
  const sender = {
    async sendLoginCode() {},
    async sendNotice(to: string, m: NoticeEmail) { if (failNext > 0) { failNext--; throw new Error('Resend HTTP 503'); } sent.push({ to, m }); },
  };
  const cfg = { adminEmail: 'yonetim@example.com', panelUrl: 'https://api.example.com/yonetim' };

  before(async () => {
    db = await createTestDb();
    const x = await findOrCreateUser(db, { provider: 'email', subject: 'rek-n@x.co', email: 'rek-n@x.co', emailVerified: true });
    userId = x.userId;
    const g = await grantFromPurchase(db, x, { source: 'google_play', transactionId: 'n-tok', productId: 'rectification_standard', accountRef: x.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
    const prof = (await db.query<{ id: string }>(
      `insert into birth_profiles (user_id, label, birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude, longitude, time_zone, subject)
       values ($1, 'Örnek Kişi', '1990-05-17', '14:35', 'approximate', 'İstanbul, Türkiye', 41.01384, 28.94966, 'Europe/Istanbul', 'self') returning public_id::text as id`, [x.userId])).rows[0]!.id;
    const d = await createDraft(db, x.userId, (g as { rightId: string }).rightId, NOW);
    await updateDraft(db, x.userId, d.id, { profileId: prof, knowledge: 'yaklasik', timeDetails: { time: '14:30', toleranceMinutes: 30 } });
    for (const [type, date] of [['mezuniyet', '2012-06-15'], ['ilk_is', '2012-09-03'], ['evlilik', '2016-06-18'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05']] as const) {
      await addEvent(db, x.userId, d.id, { type, date, reliability: 'kesin', importance: 8, description: 'Ayşe' }, '2026-11-24');
    }
    await submit(db, x.userId, d.id, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    appId = (await db.query<{ id: string }>('select id::text from rectification_applications where public_id = $1', [d.id])).rows[0]!.id;
  });

  it('yönetici bildirimi: konu biçimi, eksiz, doğum bilgisi ve ad yok; revizyon başına bir kez', async () => {
    await queueAdminNotice(db, appId);
    await queueAdminNotice(db, appId);
    const r = await deliverPending(db, sender, cfg, NOW);
    assert.deepEqual(r, { sent: 1, failed: 0 });
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.to, 'yonetim@example.com');
    assert.match(sent[0]!.m.subject, /^POSEIDON ASTRO \| Yeni Rektifikasyon Başvurusu \| PA-REK-2026-\d{6}$/);
    for (const s of ['Başvuru numarası', 'Ödeme onayı', 'Doğum saati bilgi düzeyi', 'Yaşam olayı sayısı: 5', 'Veri yeterliliği: Ön analiz (5 bağımsız olay)', 'Tarama aralığı', 'Teknik hesap', 'https://api.example.com/yonetim/#/basvuru/']) assert.ok(sent[0]!.m.text.includes(s), s);
    assert.doesNotMatch(sent[0]!.m.text + sent[0]!.m.html, /1990|Örnek Kişi|İstanbul|Ayşe|rek-n@x\.co/);
    assert.deepEqual(await deliverPending(db, sender, cfg, NOW), { sent: 0, failed: 0 }, 'mükerrer e-posta yok');
  });

  it('gönderim hatası: kaydedilir, kontrollü yeniden denenir, sınırda başarısız sayılır; yeniden gönderme kuyruğa alır', async () => {
    await db.query("update rectification_applications set revision = 2 where id = $1", [appId]);
    await queueAdminNotice(db, appId);
    failNext = MAX_ATTEMPTS;
    for (let i = 0; i < MAX_ATTEMPTS; i++) await deliverPending(db, sender, cfg, NOW);
    const row = (await db.query<{ s: string; a: number; e: string }>("select delivery_status as s, attempts as a, last_error as e from rectification_notifications where dedupe_key like 'yonetici-yeni:%:r2'")).rows[0]!;
    assert.deepEqual([row.s, row.a, row.e], ['failed', MAX_ATTEMPTS, 'Resend HTTP 503']);
    assert.equal(await requeueAdminNotice(db, appId), true);
    assert.deepEqual(await deliverPending(db, sender, cfg, NOW), { sent: 1, failed: 0 });
    assert.equal(await requeueAdminNotice(db, appId), false, 'gönderilmiş bildirim yeniden kuyruğa alınmaz');
  });

  it('yönetici adresi yoksa bildirim bekler; kullanıcıya rapor e-postası hassas bilgi içermez', async () => {
    await db.query("update rectification_applications set revision = 3 where id = $1", [appId]);
    await queueAdminNotice(db, appId);
    assert.deepEqual(await deliverPending(db, sender, {}, NOW), { sent: 0, failed: 0 });
    await notifyUser(db, appId, userId, 'rapor_hazir', 'eposta', 'rapor:x:eposta');
    const before = sent.length;
    await deliverPending(db, sender, {}, NOW);
    assert.equal(sent.length, before + 1);
    assert.equal(sent.at(-1)!.to, 'rek-n@x.co');
    assert.equal(sent.at(-1)!.m.subject, 'POSEIDON ASTRO | Rektifikasyon Raporunuz Hazır!');
    assert.doesNotMatch(sent.at(-1)!.m.text, /1990|PA-REK|Ayşe/);
  });
});
