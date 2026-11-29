import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { addEvent, createDraft, submit, updateDraft } from './applications.ts';
import { RectQueue } from './calc.ts';
import { inlineCompute } from './calc-thread.ts';
import { generateExportPackage, generateTechnicalDocuments } from './documents.ts';
import { getSettings, grantFromPurchase } from './purchases.ts';
import { createRectStorage } from './storage.ts';
import { aspectName, point } from './technical-doc.ts';

/** Teknik başvuru dosyaları (talimat §30–§32, §48, §51). Uydurma profil; açıklamada kimlik bilgisi taşıyan örnek metin. */
describe('rektifikasyon teknik dosyaları', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let dir: string;
  let storage: ReturnType<typeof createRectStorage>;
  let appId: string;

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    dir = await mkdtemp(join(tmpdir(), 'rek-'));
    storage = createRectStorage(dir);
    const x = await findOrCreateUser(db, { provider: 'email', subject: 'rek-d@x.co', email: 'rek-d@x.co', emailVerified: true });
    const u = { userId: x.userId, publicId: x.publicId };
    const g = await grantFromPurchase(db, u, { source: 'google_play', transactionId: 'doc-tok', productId: 'rectification_standard', accountRef: u.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
    const prof = (await db.query<{ id: string }>(
      `insert into birth_profiles (user_id, label, birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude, longitude, time_zone, subject)
       values ($1, 'Örnek Kişi', '1990-05-17', '14:35', 'approximate', 'İstanbul, Türkiye', 41.01384, 28.94966, 'Europe/Istanbul', 'self') returning public_id::text as id`, [u.userId])).rows[0]!.id;
    const d = await createDraft(db, u.userId, (g as { rightId: string }).rightId, NOW);
    await updateDraft(db, u.userId, d.id, { profileId: prof, knowledge: 'yaklasik', timeDetails: { time: '14:30', toleranceMinutes: 60 } });
    for (const [type, date] of [['mezuniyet', '2012-06-15'], ['ilk_is', '2012-09-03'], ['evlilik', '2016-06-18'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05'], ['cocuk_dogumu', '2021-08-14']] as const) {
      await addEvent(db, u.userId, d.id, { type, date, reliability: 'kesin', importance: 8, description: type === 'evlilik' ? 'Ayşe ile evlendik' : null, place: 'Kadıköy', group: type === 'evlilik' || type === 'ev_degistirme' ? 'Ayşe ile' : null }, '2026-11-24');
    }
    await submit(db, u.userId, d.id, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    appId = (await db.query<{ id: string }>('select id::text from rectification_applications where public_id = $1', [d.id])).rows[0]!.id;
    const q = new RectQueue(db, inlineCompute, () => NOW, undefined, async (a, run) => { await generateTechnicalDocuments(db, storage, a, run, NOW); });
    q.enqueue(appId);
    await q.idle();
  });

  it('hesap bitince teknik belge ve JSON bir kez üretilir; aynı revizyon ve aynı hesap; dosya adı başvuru numarasıyla', async () => {
    const { rows } = await db.query<{ document_type: string; file_name: string; storage_key: string; sha256: string; calculation_run_id: string; version: string }>(
      'select document_type, file_name, storage_key, sha256, calculation_run_id::text, version from rectification_documents where application_id = $1 order by id', [appId]);
    assert.deepEqual(rows.map((r) => r.document_type), ['teknik_pdf', 'veri_json']);
    assert.match(rows[0]!.file_name, /^PA-REK-2026-\d{6}-r1-BASVURU\.html$/);
    assert.match(rows[1]!.file_name, /^PA-REK-2026-\d{6}-r1-VERILER\.json$/);
    assert.equal(rows[0]!.calculation_run_id, rows[1]!.calculation_run_id);
    assert.equal(rows[0]!.version, rows[1]!.version);
    const html = (await storage.read(rows[0]!.storage_key)).toString('utf8');
    for (let n = 2; n <= 17; n++) assert.match(html, new RegExp(`<h2>${n}\\. `), `bölüm ${n}`);
    assert.match(html, /Teknik Rektifikasyon Başvuru Dosyası/);
    assert.match(html, /nihai rektifikasyon raporu değildir/);
    assert.match(html, /<svg/);
    assert.match(html, /Bildirilen yaklaşık doğum saati: <b>1990-05-17 14:30/);
    assert.match(html, /<td>Bildirilen saat<\/td>/);
    const json = JSON.parse((await storage.read(rows[1]!.storage_key)).toString('utf8'));
    for (const k of ['schemaVersion', 'applicationId', 'applicationReference', 'applicationRevision', 'birthData', 'locationCoordinates', 'historicalTimezone', 'birthTimeKnowledge', 'searchInterval', 'lifeEvents', 'calculationSettings', 'ephemerisVersion', 'algorithmVersion', 'techniqueWeights', 'aspectSettings', 'scanResults', 'candidateTimes', 'candidateCharts', 'planetaryPositions', 'houseCusps', 'recordedChart', 'eventMatches', 'techniqueScores', 'validationResults', 'limitations', 'calculationErrors']) assert.ok(k in json, k);
    assert.equal(json.applicationRevision, 1);
    assert.ok(json.eventMatches[0].contacts !== undefined, 'puan bileşenleri saklanır');
  });

  it('§32 dışa aktarım: ayar kapalıyken üretilmez; açıkken ad, açıklama ve yer adı içermez', async () => {
    assert.equal(await generateExportPackage(db, storage, appId), null);
    await db.query('update rectification_settings set external_export_enabled = true where id = 1');
    const p = await generateExportPackage(db, storage, appId);
    assert.ok(p);
    assert.doesNotMatch(p.data, /Örnek Kişi|Ayşe|Kadıköy|İstanbul, Türkiye/);
    assert.match(p.data, /anonim veri değildir/);
    // Denetçi T2: iç kimlikler ve grup adları yok; bağlantılı olaylar takma grup değeriyle korunur
    const pid = (await db.query<{ pid: string }>('select public_id::text as pid from rectification_applications where id = $1', [appId])).rows[0]!.pid;
    assert.ok(!p.data.includes(pid));
    assert.doesNotMatch(p.data, /"applicationId"|"calculationRunId"|[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
    const pkg = JSON.parse(p.data) as { lifeEvents: Array<{ id: string; group: string | null }> };
    assert.deepEqual(pkg.lifeEvents.map((e) => e.group).filter(Boolean), ['g1', 'g1']);
    assert.ok(pkg.lifeEvents.every((e, i) => e.id === `o${i + 1}`));
    await db.query('update rectification_settings set external_export_enabled = false where id = 1');
  });

  it('depo: yol saldırısı ve geçersiz anahtar reddedilir; dosyalar özel klasörde', async () => {
    await assert.rejects(storage.save('rectification/applications/../../etc/x', 'x'));
    await assert.rejects(storage.read('../secret'));
    const k = storage.keyFor('019a0000-0000-7000-8000-000000000001', 'reports', 'a.pdf');
    const s = await storage.save(k, Buffer.from('%PDF-1.4'));
    assert.equal(s.size, 8);
    assert.equal((await readFile(join(dir, k))).toString(), '%PDF-1.4');
  });

  it('motor nokta ve açı adları Türkçeye çevrilir (denetçi T4–T6)', () => {
    assert.equal(point('sa:sun'), 'SA Güneş');
    assert.equal(point('transit:saturn'), 'Transit Satürn');
    assert.equal(point('ip:ascendant-descendant'), 'İP ASC–DSC ekseni');
    assert.equal(point('midheaven-imumCoeli'), 'MC–IC ekseni');
    assert.equal(point('ev7'), '7. ev');
    assert.equal(point('yonetici:venus'), 'Yönetici Venüs');
    assert.equal(point('profeksiyon:29.yas'), 'Profeksiyon 29 yaş');
    assert.equal(point('ev5/yonetici:venus'), '5. ev / Yönetici Venüs');
    assert.equal(aspectName('square'), 'Kare');
    assert.equal(aspectName(null), '—');
  });
});
