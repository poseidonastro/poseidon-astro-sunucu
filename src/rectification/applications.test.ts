import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { addEvent, createDraft, deleteEvent, type EventInput, independentCount, ownApplication, RectError, submit, sufficiency, updateDraft, updateEvent } from './applications.ts';
import { getSettings, grantFromPurchase, listRights } from './purchases.ts';

/** Profesyonel Rektifikasyon başvurusu (talimat §12–§18, §28, §55.2). Kişisel veri yok: uydurma profiller. */
describe('rektifikasyon başvurusu', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  const TODAY = '2026-11-24';
  let db: Db;
  let u: { userId: string; publicId: string };
  let other: { userId: string; publicId: string };
  let rightId: string;
  let appId: string;
  let profA: string;
  let profB: string;

  const code = async (fn: () => Promise<unknown>) => { try { await fn(); return 'ok'; } catch (e) { return (e as RectError).code; } };
  const ev = (over: Partial<EventInput> = {}): EventInput => ({ type: 'evlilik', date: '2015-06-20', reliability: 'belge', importance: 9, ...over });
  const profile = async (userId: string, label: string, birth: string, self = true) => (await db.query<{ id: string }>(
    `insert into birth_profiles (user_id, label, birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude, longitude, time_zone, subject, declaration_version, declared_at)
     values ($1, $2, $3, '14:35', 'exact', 'İstanbul, Türkiye', 41.01384, 28.94966, 'Europe/Istanbul', $4, $5, $6) returning public_id::text as id`,
    [userId, label, birth, self ? 'self' : 'other', self ? null : 'v1', self ? null : NOW])).rows[0]!.id;

  before(async () => {
    db = await createTestDb();
    const mk = async (email: string) => { const x = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true }); return { userId: x.userId, publicId: x.publicId }; };
    u = await mk('rek-app@x.co'); other = await mk('rek-app2@x.co');
    const g = await grantFromPurchase(db, u, { source: 'google_play', transactionId: 'app-tok', productId: 'rectification_standard', accountRef: u.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
    rightId = (g as { rightId: string }).rightId;
    profA = await profile(u.userId, 'Örnek', '1990-05-17');
    profB = await profile(u.userId, 'Örnek 2', '1985-01-10', false);
  });

  it('taslak hakkı ayırır; aynı hakla ikinci istek aynı taslağı döner (ikinci ödeme yok); başvuru numarası biçimi', async () => {
    const d = await createDraft(db, u.userId, rightId, NOW);
    assert.match(d.reference, /^PA-REK-2026-\d{6}$/);
    appId = d.id;
    const again = await createDraft(db, u.userId, rightId, NOW);
    assert.equal(again.id, d.id);
    assert.equal((await listRights(db, u.userId))[0]!.status, 'reserved');
  });

  it('başka kullanıcı başvuruyu göremez ve hakkı kullanamaz', async () => {
    assert.equal(await code(() => ownApplication(db, other.userId, appId)), 'NOT_FOUND');
    assert.equal(await code(() => createDraft(db, other.userId, rightId, NOW)), 'RIGHT_NOT_FOUND');
  });

  it('profil ve doğum saati bilgi düzeyi: profil değişince saat bilgisi sıfırlanır; gece yarısını aşan aralık onay ister', async () => {
    await updateDraft(db, u.userId, appId, { profileId: profA, knowledge: 'yaklasik', timeDetails: { time: '14:30', toleranceMinutes: 30 } });
    let a = await ownApplication(db, u.userId, appId);
    assert.equal(a.search_from, '14:00'); assert.equal(a.search_to, '15:00');
    await updateDraft(db, u.userId, appId, { profileId: profB });
    a = await ownApplication(db, u.userId, appId);
    assert.equal(a.birth_time_knowledge, null);
    assert.equal(await code(() => updateDraft(db, u.userId, appId, { knowledge: 'aralik', timeDetails: { from: '23:00', to: '01:00' } })), 'MIDNIGHT_CONFIRM');
    await updateDraft(db, u.userId, appId, { knowledge: 'aralik', timeDetails: { from: '23:00', to: '01:00', midnightConfirmed: true } });
    await updateDraft(db, u.userId, appId, { profileId: profA, knowledge: 'bilinmiyor' });
    a = await ownApplication(db, u.userId, appId);
    assert.equal(a.search_from, '00:00'); assert.equal(a.search_to, '23:59');
  });

  it('olay doğrulaması: ay/yıl yok, doğumdan önce yok, gelecek yok, hassas tür kapalı, belirsizlik yalnız yaklaşıkta', async () => {
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ date: '2015-06' }), TODAY)), 'INVALID_DATE');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ date: '2015-02-30' }), TODAY)), 'INVALID_DATE');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ date: '1989-01-01' }), TODAY)), 'BEFORE_BIRTH');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ date: '1990-05-17' }), TODAY)), 'BEFORE_BIRTH');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ date: '2027-01-01' }), TODAY)), 'FUTURE_DATE');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ type: 'anne_kaybi' }), TODAY)), 'SENSITIVE_DISABLED');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ uncertaintyDays: 7 }), TODAY)), 'INVALID_UNCERTAINTY');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ description: 'x'.repeat(201) }), TODAY)), 'DESCRIPTION_LONG');
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev({ reliability: 'yaklasik', uncertaintyDays: 7 }), TODAY)), 'ok');
  });

  it('bağlantılı olaylar tek sayılır; 5 bağımsız olay ve onaylar olmadan gönderilemez; gönderimde hak kullanılır', async () => {
    const id1 = await addEvent(db, u.userId, appId, ev({ type: 'ilk_is', date: '2012-09-01', group: 'g1' }), TODAY);
    await addEvent(db, u.userId, appId, ev({ type: 'is_degisikligi', date: '2012-09-02', group: 'g1' }), TODAY);
    const a = await ownApplication(db, u.userId, appId);
    assert.equal(await independentCount(db, a.id), 2);
    assert.equal(sufficiency(2).level, 'yetersiz');
    assert.equal(await code(() => submit(db, u.userId, appId, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW)), 'NOT_ENOUGH_EVENTS');
    await updateEvent(db, u.userId, appId, id1, ev({ type: 'ilk_is', date: '2012-09-03', group: 'g1' }), TODAY);
    for (const [type, date] of [['mezuniyet', '2012-06-15'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05']] as const) await addEvent(db, u.userId, appId, ev({ type, date }), TODAY);
    const tmp = await addEvent(db, u.userId, appId, ev({ type: 'odul', date: '2021-05-05' }), TODAY);
    await deleteEvent(db, u.userId, appId, tmp);
    assert.equal(await independentCount(db, a.id), 5);
    assert.equal(await code(() => submit(db, u.userId, appId, ['hizmet_kosullari'], 'v1', NOW)), 'CONSENT_REQUIRED');
    const r = await submit(db, u.userId, appId, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    assert.equal(r.revision, 1);
    assert.equal((await listRights(db, u.userId))[0]!.status, 'used');
    assert.equal((await ownApplication(db, u.userId, appId)).status, 'submitted');
    // Gönderildikten sonra olay değiştirilemez (ek bilgi talebine kadar)
    assert.equal(await code(() => addEvent(db, u.userId, appId, ev(), TODAY)), 'NOT_EDITABLE');
    const { rows } = await db.query<{ n: string }>("select count(*)::text as n from rectification_consents");
    assert.equal(rows[0]!.n, '3');
  });

  it('ek bilgi talebinde yeniden gönderim yeni revizyon açar ve ücret istemez', async () => {
    await db.query("update rectification_applications set status = 'additional_info_required' where public_id = $1", [appId]);
    await addEvent(db, u.userId, appId, ev({ type: 'sehir_degistirme', date: '2022-08-08' }), TODAY);
    const r = await submit(db, u.userId, appId, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    assert.equal(r.revision, 2);
    assert.equal((await listRights(db, u.userId)).length, 1);
  });
});
