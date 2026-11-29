import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { addEvent, createDraft, submit, updateDraft } from './applications.ts';
import { buildRectInput, RectQueue, runCalculation } from './calc.ts';
import { inlineCompute, threadCompute } from './calc-thread.ts';
import { getSettings, grantFromPurchase } from './purchases.ts';

/** Rektifikasyon hesap kuyruğu (talimat §19–§27, §31, §51, §55.5). Uydurma profil ve olaylar. */
describe('rektifikasyon hesabı ve kuyruk', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let appInternalId: string;
  let appPublicId: string;

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    const x = await findOrCreateUser(db, { provider: 'email', subject: 'rek-c@x.co', email: 'rek-c@x.co', emailVerified: true });
    const u = { userId: x.userId, publicId: x.publicId };
    const g = await grantFromPurchase(db, u, { source: 'google_play', transactionId: 'calc-tok', productId: 'rectification_standard', accountRef: u.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
    const prof = (await db.query<{ id: string }>(
      `insert into birth_profiles (user_id, label, birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude, longitude, time_zone, subject)
       values ($1, 'Örnek', '1990-05-17', '14:35', 'approximate', 'İstanbul, Türkiye', 41.01384, 28.94966, 'Europe/Istanbul', 'self') returning public_id::text as id`, [u.userId])).rows[0]!.id;
    const d = await createDraft(db, u.userId, (g as { rightId: string }).rightId, NOW);
    appPublicId = d.id;
    await updateDraft(db, u.userId, d.id, { profileId: prof, knowledge: 'yaklasik', timeDetails: { time: '14:30', toleranceMinutes: 60 } });
    for (const [type, date] of [['mezuniyet', '2012-06-15'], ['ilk_is', '2012-09-03'], ['evlilik', '2016-06-18'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05'], ['cocuk_dogumu', '2021-04-22']] as const) {
      await addEvent(db, u.userId, d.id, { type, date, reliability: 'kesin', importance: 8 }, '2026-11-24');
    }
    await submit(db, u.userId, d.id, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    appInternalId = (await db.query<{ id: string }>('select id::text from rectification_applications where public_id = $1', [d.id])).rows[0]!.id;
  });

  it('motor girdisi başvurudan kurulur: doğum anlık görüntüsü, saat bilgisi, olaylar, merkezi ayarlar', async () => {
    const { input } = await buildRectInput(db, appInternalId, NOW);
    assert.equal(input.birth.date, '1990-05-17');
    assert.equal(input.birth.timeZone, 'Europe/Istanbul');
    assert.deepEqual(input.timeKnowledge, { kind: 'yaklasik', time: '14:30', toleranceMinutes: 60 });
    assert.equal(input.events.length, 6);
    assert.equal(input.settings.houseSystem, 'placidus');
  });

  it('kuyruk: submitted → calculating → pre_review; sonuç §31 adlarıyla kaydedilir; ilerleme 100', async () => {
    const q = new RectQueue(db, inlineCompute, () => NOW);
    q.enqueue(appInternalId);
    await q.idle();
    const a = await db.query<{ status: string }>('select status from rectification_applications where id = $1', [appInternalId]);
    assert.equal(a.rows[0]!.status, 'pre_review');
    const r = await db.query<{ status: string; progress: number; result: Record<string, unknown>; algorithm_version: string }>(
      'select status, progress, result, algorithm_version from rectification_calculation_runs where application_id = $1 order by id desc limit 1', [appInternalId]);
    assert.equal(r.rows[0]!.status, 'completed');
    assert.equal(Number(r.rows[0]!.progress), 100);
    assert.equal(r.rows[0]!.algorithm_version, 'rek-2');
    const res = r.rows[0]!.result;
    for (const k of ['schemaVersion', 'scanResults', 'candidateTimes', 'candidateCharts', 'eventMatches', 'techniqueScores', 'validationResults', 'limitations']) assert.ok(k in res, k);
    const hist = await db.query<{ s: string }>('select new_status as s from rectification_status_history where application_id = $1 order by id', [appInternalId]);
    assert.deepEqual(hist.rows.map((x) => x.s), ['draft', 'submitted', 'calculating', 'pre_review']);
  });

  it('aynı başvuru aynı anda iki kez hesaplanmaz; yönetici yeniden çalıştırabilir (pre_review → yeni çalıştırma)', async () => {
    await db.query("update rectification_applications set status = 'calculating' where id = $1", [appInternalId]);
    assert.equal(await runCalculation(db, appInternalId, inlineCompute, () => NOW), 'skipped');
    await db.query("update rectification_applications set status = 'pre_review' where id = $1", [appInternalId]);
    assert.equal(await runCalculation(db, appInternalId, inlineCompute, () => NOW), 'completed');
    const n = await db.query<{ n: string }>('select count(*)::text as n from rectification_calculation_runs where application_id = $1', [appInternalId]);
    assert.equal(n.rows[0]!.n, '2');
  });

  it('motor hatası sahte sonuç üretmez: durum calculation_failed, hata kaydı', async () => {
    await db.query("update rectification_applications set status = 'submitted' where id = $1", [appInternalId]);
    const r = await runCalculation(db, appInternalId, async () => { throw new Error('deneme hatası'); }, () => NOW);
    assert.equal(r, 'failed');
    const a = await db.query<{ status: string }>('select status from rectification_applications where id = $1', [appInternalId]);
    assert.equal(a.rows[0]!.status, 'calculation_failed');
    const run = await db.query<{ error: string; result: unknown }>('select error, result from rectification_calculation_runs where application_id = $1 order by id desc limit 1', [appInternalId]);
    assert.match(run.rows[0]!.error, /deneme hatası/);
    assert.equal(run.rows[0]!.result, null);
  });

  it('sunucu yeniden başlarsa yarıda kalan hesap toplanır ve yeniden hesaplanır', async () => {
    await db.query("update rectification_applications set status = 'calculating' where id = $1", [appInternalId]);
    await db.query("insert into rectification_calculation_runs (application_id, application_revision, ephemeris_version, algorithm_version, settings) values ($1, 1, 'x', 'rek-2', '{}')", [appInternalId]);
    const q = new RectQueue(db, inlineCompute, () => NOW);
    await q.recover();
    await q.idle();
    const a = await db.query<{ status: string }>('select status from rectification_applications where id = $1', [appInternalId]);
    assert.equal(a.rows[0]!.status, 'pre_review');
    const stale = await db.query<{ n: string }>("select count(*)::text as n from rectification_calculation_runs where application_id = $1 and status = 'running'", [appInternalId]);
    assert.equal(stale.rows[0]!.n, '0');
  });

  it('iş parçacığı: motor ayrı iş parçacığında çalışır ve aynı sonucu verir', async () => {
    const { input } = await buildRectInput(db, appInternalId, NOW);
    const { engineConfig } = await import('./calc.ts');
    const config = await engineConfig(db);
    let progressed = 0;
    const viaThread = await threadCompute(undefined)(input, config, () => { progressed++; });
    const inline = await inlineCompute(input, config, () => {});
    assert.equal(viaThread.ok, true);
    assert.ok(progressed > 0);
    assert.deepEqual((viaThread as { candidateTimes: unknown }).candidateTimes, (inline as { candidateTimes: unknown }).candidateTimes);
    assert.ok(appPublicId);
  });
});
