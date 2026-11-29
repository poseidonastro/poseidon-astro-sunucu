import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { addEvent, createDraft, submit, updateDraft } from './applications.ts';
import { adminLogin, base32Encode, grantAdmin, matchTotp, resolveAdmin, revokeAdmin, stepAt, totpCode } from './admin-auth.ts';
import { checkPdf } from './admin.ts';
import { RectQueue } from './calc.ts';
import { inlineCompute } from './calc-thread.ts';
import { generateTechnicalDocuments } from './documents.ts';
import { getSettings, grantFromPurchase } from './purchases.ts';
import { createRectStorage } from './storage.ts';

const SECRET = 'test-secret-en-az-otuz-iki-karakter-uzunlugunda';
/** Geçerli, etkin içeriksiz küçük PDF (sınama için; gerçek rapor değil). */
const PDF = Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`, 'latin1');

describe('yönetici TOTP (RFC 6238)', () => {
  it('RFC 6238 ek B test vektörü (SHA-1): T=59 → 287082, T=1111111109 → 081804', () => {
    const s = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
    assert.equal(s, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    assert.equal(totpCode(s, Math.floor(59 / 30)), '287082');
    assert.equal(totpCode(s, Math.floor(1111111109 / 30)), '081804');
    assert.equal(matchTotp(s, '287082', new Date(59_000)), 1);
    assert.equal(matchTotp(s, '287082', new Date(200_000)), null);
    assert.equal(matchTotp(s, 'abc123', new Date(59_000)), null);
  });
});

describe('rektifikasyon yönetimi', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let storage: ReturnType<typeof createRectStorage>;
  let storageRoot = '';
  const u: Record<string, { userId: string; publicId: string; h: Record<string, string> }> = {};
  let totpSecret = '';
  let adminH: Record<string, string> = {};
  let appPid = '';
  let ref = '';
  let otherPid = '';

  async function makeApplication(who: string, tok: string): Promise<{ pid: string; id: string; ref: string }> {
    const x = u[who]!;
    const g = await grantFromPurchase(db, x, { source: 'google_play', transactionId: tok, productId: 'rectification_standard', accountRef: x.publicId, purchasedAt: NOW, state: 'purchased', revoked: false, consumed: false, test: true }, NOW, await getSettings(db));
    const prof = (await db.query<{ id: string }>(
      `insert into birth_profiles (user_id, label, birth_date, birth_time, birth_time_accuracy, birth_place_name, latitude, longitude, time_zone, subject)
       values ($1, 'Örnek', '1990-05-17', '14:35', 'approximate', 'İstanbul, Türkiye', 41.01384, 28.94966, 'Europe/Istanbul', 'self') returning public_id::text as id`, [x.userId])).rows[0]!.id;
    const d = await createDraft(db, x.userId, (g as { rightId: string }).rightId, NOW);
    await updateDraft(db, x.userId, d.id, { profileId: prof, knowledge: 'yaklasik', timeDetails: { time: '14:30', toleranceMinutes: 30 } });
    for (const [type, date] of [['mezuniyet', '2012-06-15'], ['ilk_is', '2012-09-03'], ['evlilik', '2016-06-18'], ['ev_degistirme', '2018-03-10'], ['terfi', '2020-01-05']] as const) {
      await addEvent(db, x.userId, d.id, { type, date, reliability: 'kesin', importance: 8 }, '2026-11-24');
    }
    await submit(db, x.userId, d.id, ['hizmet_kosullari', 'aydinlatma', 'garanti_yok'], 'v1', NOW);
    const r = (await db.query<{ id: string; ref: string }>('select id::text, reference_number as ref from rectification_applications where public_id = $1', [d.id])).rows[0]!;
    return { pid: d.id, id: r.id, ref: r.ref };
  }
  const as = (h: Record<string, string>, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object | Buffer, extra: Record<string, string> = {}) =>
    app.inject({ method, url, headers: { ...h, ...extra }, ...(payload ? { payload } : {}) });
  const code = (at = NOW) => totpCode(totpSecret, stepAt(at));

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    storageRoot = await mkdtemp(join(tmpdir(), 'rek-adm-'));
    storage = createRectStorage(storageRoot);
    for (const name of ['owner', 'a', 'b']) {
      const x = await findOrCreateUser(db, { provider: 'email', subject: `rek-adm-${name}@x.co`, email: `rek-adm-${name}@x.co`, emailVerified: true });
      u[name] = { userId: x.userId, publicId: x.publicId, h: { authorization: `Bearer ${await createSession(db, x.userId, NOW, 30)}` } };
    }
    const q = new RectQueue(db, inlineCompute, () => NOW, undefined, async (a, run) => { await generateTechnicalDocuments(db, storage, a, run, NOW); });
    const main = await makeApplication('a', 'adm-a');
    appPid = main.pid; ref = main.ref;
    q.enqueue(main.id);
    otherPid = (await makeApplication('b', 'adm-b')).pid;
    await q.idle();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: { db, secret: SECRET, sessionTtlDays: 30, emailSender: { sendLoginCode: async () => {} }, google: async () => { throw new Error('x'); }, apple: async () => { throw new Error('x'); }, now: () => NOW },
      rectQueue: { enqueue: () => {} },
      rectAdmin: { storage, maxUploadBytes: 2 * 1024 * 1024 },
      rectificationEnabled: true, // revizyon §5: bayrak açıkken eski davranış
    });
  });
  after(async () => { await app?.close(); });

  it('yetkisiz: normal kullanıcı oturumu yönetici uç noktalarına erişemez; yetkisiz TOTP girişi reddedilir', async () => {
    assert.equal((await as(u.a!.h, 'GET', '/v1/admin/rectification/applications')).statusCode, 401);
    assert.equal((await as({}, 'GET', '/v1/admin/rectification/summary')).statusCode, 401);
    assert.equal((await as(u.owner!.h, 'POST', '/v1/admin/login', { code: '123456' })).statusCode, 403);
  });

  it('TOTP girişi: hatalı kod, doğru kod, aynı kodun tekrarı, 5 hatada kilit; yetki kaldırılınca oturum düşer', async () => {
    totpSecret = (await grantAdmin(db, SECRET, 'rek-adm-owner@x.co', 'yonetici')).secret;
    const wrong = code() === '000000' ? '111111' : '000000';
    assert.equal((await as(u.owner!.h, 'POST', '/v1/admin/login', { code: wrong })).statusCode, 401);
    const ok = await as(u.owner!.h, 'POST', '/v1/admin/login', { code: code() });
    assert.equal(ok.statusCode, 200);
    adminH = { authorization: `Bearer ${ok.json().token}` };
    assert.equal((await as(u.owner!.h, 'POST', '/v1/admin/login', { code: code() })).statusCode, 401, 'aynı kod ikinci kez kullanılamaz');
    assert.equal((await as(adminH, 'GET', '/v1/admin/me')).json().role, 'yonetici');
    // Kilit: ayrı yönetici (rektifikasyon rolü) üzerinde
    const s2 = (await grantAdmin(db, SECRET, 'rek-adm-b@x.co', 'rektifikasyon')).secret;
    for (let i = 0; i < 4; i++) assert.equal((await adminLogin(db, SECRET, u.b!.userId, wrong === totpCode(s2, stepAt(NOW)) ? '222222' : wrong, NOW)).ok, false);
    const fifth = await adminLogin(db, SECRET, u.b!.userId, '999999' === totpCode(s2, stepAt(NOW)) ? '888888' : '999999', NOW);
    assert.deepEqual(fifth, { ok: false, reason: 'kilitli' });
    assert.deepEqual(await adminLogin(db, SECRET, u.b!.userId, totpCode(s2, stepAt(NOW)), NOW), { ok: false, reason: 'kilitli' }, 'kilitliyken doğru kod da reddedilir');
    const later = new Date(NOW.getTime() + 16 * 60_000);
    const ok2 = await adminLogin(db, SECRET, u.b!.userId, totpCode(s2, stepAt(later)), later);
    assert.equal(ok2.ok, true);
    assert.ok(ok2.ok && await resolveAdmin(db, ok2.token, later));
    assert.equal(await revokeAdmin(db, 'rek-adm-b@x.co'), true);
    assert.equal(ok2.ok && await resolveAdmin(db, ok2.token, later), null);
    const logs = await db.query<{ n: string }>("select count(*)::text as n from rectification_audit_logs where action = 'yonetici_giris' and result = 'reddedildi'");
    assert.ok(Number(logs.rows[0]!.n) >= 6);
  });

  it('sayaçlar, liste ve ayrıntı (§35); teknik belge indirilir; başka başvurunun belgesi bu başvurudan indirilemez', async () => {
    const sum = (await as(adminH, 'GET', '/v1/admin/rectification/summary')).json();
    assert.equal(sum.counters.toplam, 2);
    assert.equal(sum.counters.onDegerlendirme, 1);
    const list = (await as(adminH, 'GET', '/v1/admin/rectification/applications?status=pre_review')).json().applications;
    assert.equal(list.length, 1);
    assert.equal(list[0].reference, ref);
    assert.equal(list[0].eventCount, 5);
    const byQ = (await as(adminH, 'GET', `/v1/admin/rectification/applications?q=${encodeURIComponent('rek-adm-b')}`)).json().applications;
    assert.equal(byQ.length, 1);
    const d = (await as(adminH, 'GET', `/v1/admin/rectification/applications/${appPid}`)).json();
    assert.equal(d.reference, ref);
    assert.equal(d.events.length, 5);
    assert.ok(d.calculations[0].result.candidateTimes.length > 0);
    assert.deepEqual(d.allowedStatuses, ['expert_review', 'additional_info_required', 'cancelled']);
    const tech = d.documents.find((x: { type: string }) => x.type === 'teknik_pdf');
    const dl = await as(adminH, 'GET', `/v1/admin/rectification/applications/${appPid}/documents/${tech.id}`);
    assert.equal(dl.statusCode, 200);
    assert.match(dl.headers['content-type'] as string, /text\/html/);
    assert.equal(dl.headers['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox allow-modals; frame-ancestors 'self'", 'genel CSP bu uçta ezilir (denetçi Y1)');
    assert.match(dl.body, /Teknik Rektifikasyon Başvuru Dosyası/);
    assert.equal((await as(adminH, 'GET', `/v1/admin/rectification/applications/${otherPid}/documents/${tech.id}`)).statusCode, 404);
    assert.equal((await as(u.a!.h, 'GET', `/v1/admin/rectification/applications/${appPid}/documents/${tech.id}`)).statusCode, 401);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/export`)).statusCode, 403, 'dışa aktarım kapalı');
    // Kısa süreli bağlantı (§48): tek kullanımlık; yönetici oturumu olmadan üretilemez
    assert.equal((await as(u.a!.h, 'POST', `/v1/admin/rectification/applications/${appPid}/documents/${tech.id}/link`)).statusCode, 401);
    const link = (await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/documents/${tech.id}/link`)).json().url as string;
    assert.match(link, /^\/v1\/admin\/rectification\/files\/[A-Za-z0-9_-]{43}$/);
    const first = await as({}, 'GET', link);
    assert.equal(first.statusCode, 200);
    assert.match(first.body, /Teknik Rektifikasyon Başvuru Dosyası/);
    assert.equal((await as({}, 'GET', link)).statusCode, 404, 'ikinci kullanım');
    // Panel sayfası: kendi CSP'si, arama motorlarına kapalı
    const page = await as({}, 'GET', '/yonetim');
    assert.equal(page.statusCode, 200);
    assert.match(page.headers['content-security-policy'] as string, /script-src 'self'; style-src 'self'/);
    assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal((await as({}, 'GET', '/yonetim/app.js')).statusCode, 200);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/regenerate-documents`)).statusCode, 201);
    const again = (await as(adminH, 'GET', `/v1/admin/rectification/applications/${appPid}`)).json();
    assert.equal(again.documents.filter((x: { type: string }) => x.type === 'teknik_pdf').length, 1, 'yeniden üretim mükerrer kayıt oluşturmaz');
  });

  it('ek bilgi talebi (§37): kullanıcı mesajı görür, yönetici notunu görmez; cevap verir; durum geçişleri sunucuda denetlenir', async () => {
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/messages`, { body: 'İç not: 2. aday güçlü.', visibility: 'yonetici_notu' })).statusCode, 201);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/messages`, { body: 'Kesin tarihini bildiğiniz üç olay daha ekler misiniz?', visibility: 'kullanici', requestInfo: true })).statusCode, 201);
    const mine = (await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}`)).json();
    assert.equal(mine.status, 'additional_info_required');
    assert.deepEqual(mine.messages.map((m: { body: string }) => m.body), ['Kesin tarihini bildiğiniz üç olay daha ekler misiniz?']);
    const notes = (await as(u.a!.h, 'GET', '/v1/rectification/notifications')).json().notifications;
    assert.equal(notes[0].type, 'ek_bilgi');
    assert.doesNotMatch(JSON.stringify(notes), /1990|İstanbul/);
    assert.equal((await as(u.a!.h, 'POST', `/v1/rectification/applications/${appPid}/messages`, { body: 'Ekledim.' })).statusCode, 201);
    assert.equal((await as(u.b!.h, 'POST', `/v1/rectification/applications/${appPid}/messages`, { body: 'x' })).statusCode, 404);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/status`, { status: 'published' })).statusCode, 409);
    for (const s of ['pre_review', 'expert_review', 'report_preparing']) assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/status`, { status: s })).statusCode, 200, s);
  });

  it('sonuç PDF (§38): MIME, gerçek biçim ve etkin içerik sunucuda denetlenir; boyut sınırı', async () => {
    const up = (body: Buffer, ct = 'application/pdf', name = 'rapor.pdf') => as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/result-pdf?fileName=${name}`, body, { 'content-type': ct });
    assert.equal((await up(Buffer.from('merhaba dünya, bu bir pdf değil ama uzun bir metin olsun diye uzatıyoruz...........'))).statusCode, 422);
    assert.equal((await up(PDF, 'application/octet-stream')).statusCode, 415);
    assert.equal((await up(Buffer.concat([PDF.subarray(0, 40), Buffer.from('/OpenAction << /S /JavaScript /JS (app.alert(1)) >>'), PDF.subarray(40)]))).statusCode, 422);
    assert.equal((await up(Buffer.concat([PDF, Buffer.alloc(3 * 1024 * 1024)]))).statusCode, 413);
    assert.equal(checkPdf(PDF), null);
    assert.notEqual(checkPdf(Buffer.concat([PDF.subarray(0, 40), Buffer.from('/OpenAction << /S /J#61vaScript >>'), PDF.subarray(40)])), null, '#xx kaçışlı ad');
    const ok = await up(PDF);
    assert.equal(ok.statusCode, 201);
    assert.match(ok.json().fileName, new RegExp(`^${ref}-SONUC-[0-9a-f]{8}\\.pdf$`));
  });

  it('rapor taslağı, son onay, yayın (§39–§41): taslak görünmez; başka başvurunun PDF\'i bağlanamaz; kullanıcı yalnız kendi raporunu indirir', async () => {
    const d = (await as(adminH, 'GET', `/v1/admin/rectification/applications/${appPid}`)).json();
    const pdfId = d.documents.find((x: { type: string }) => x.type === 'sonuc_pdf').id;
    const base = { documentId: pdfId, version: '1.0', resultType: 'aday_saat', recommendedTime: '14:22', compatibilityScore: 71.5, matchedEvents: 4, totalEvents: 5, stability: 'orta', summary: 'Kısa değerlendirme.' };
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports`, { ...base, recommendedTime: null })).statusCode, 422, 'aday saat sonucu saat ister');
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${otherPid}/reports`, base)).statusCode, 422, 'başka başvurunun PDF\'i');
    const created = await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports`, base);
    assert.equal(created.statusCode, 201);
    let rid = created.json().id as string;
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports`, base)).statusCode, 409, 'aynı sürüm');
    assert.deepEqual((await as(u.a!.h, 'GET', '/v1/rectification/reports')).json().reports, [], 'taslak görünmez');
    assert.equal((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${rid}/pdf`)).statusCode, 404);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports/${rid}/publish`, { confirmReference: 'PA-REK-2026-999999' })).statusCode, 422);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports/${rid}/publish`, { confirmReference: ref, notifyApp: true })).statusCode, 200);
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports/${rid}/publish`, { confirmReference: ref, notifyApp: true })).statusCode, 409, 'ikinci yayın yok');
    const reps = (await as(u.a!.h, 'GET', '/v1/rectification/reports')).json().reports;
    assert.equal(reps.length, 1);
    assert.equal(reps[0].report.recommendedTime, '14:22');
    assert.equal(reps[0].profileChanged, false, 'profil başvurudan sonra değişmedi');
    const view = await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${rid}/pdf`);
    assert.equal(view.statusCode, 200);
    assert.equal(view.headers['content-type'], 'application/pdf');
    assert.match(view.headers['content-disposition'] as string, /^inline/);
    assert.equal(view.headers['content-security-policy'], "sandbox; default-src 'none'");
    assert.match((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${rid}/pdf?download=1`)).headers['content-disposition'] as string, /^attachment/);
    assert.equal((await as(u.b!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${rid}/pdf`)).statusCode, 404, 'başka kullanıcı');
    assert.equal((await as(u.b!.h, 'GET', `/v1/rectification/applications/${otherPid}/reports/${rid}/pdf`)).statusCode, 404, 'kendi başvuru numarasıyla başkasının raporu');
    const notes = (await as(u.a!.h, 'GET', '/v1/rectification/notifications')).json().notifications;
    assert.equal(notes.filter((n: { type: string }) => n.type === 'rapor_hazir').length, 1);
    assert.equal(notes[0].title, 'Rektifikasyon Raporunuz Hazır!');
    assert.equal((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}`)).json().status, 'published');
    // §41 (denetçi Y2): 1.1 yayınlanınca 1.0 yerini bırakır; eski PDF kapanır; "güncellendi" bildirimi
    const r11 = (await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports`, { ...base, version: '1.1', changeNote: 'Açıklama düzeltmesi.' })).json().id as string;
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports/${r11}/publish`, { confirmReference: ref, notifyApp: true })).statusCode, 200);
    assert.equal((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${rid}/pdf`)).statusCode, 404, 'eski sürüm kapalı');
    assert.equal((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${r11}/pdf`)).statusCode, 200);
    assert.deepEqual((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}`)).json().reports.map((x: { version: string }) => x.version), ['1.1']);
    assert.equal((await as(u.a!.h, 'GET', '/v1/rectification/notifications')).json().notifications[0].title, 'Rektifikasyon Raporunuz Güncellendi');
    const st = (await db.query<{ v: string; s: string }>("select r.version as v, r.status as s from rectification_reports r join rectification_applications a on a.id = r.application_id where a.public_id = $1 order by r.id", [appPid])).rows;
    assert.deepEqual(st.map((x) => `${x.v}:${x.s}`), ['1.0:superseded', '1.1:published']);
    const old10 = rid;
    rid = r11;
    // §45 Aday saati profile uygula: orijinal saat korunur; diğer modüller aktif saati kullanır; orijinale dönülebilir
    const prof = (await db.query<{ id: string }>('select p.public_id::text as id from birth_profiles p join rectification_applications a on a.profile_id = p.id where a.public_id = $1', [appPid])).rows[0]!.id;
    const before = (await as(u.a!.h, 'GET', `/v1/profiles/${prof}/chart`)).json();
    assert.equal((await as(u.b!.h, 'POST', `/v1/rectification/applications/${appPid}/reports/${r11}/apply-to-profile`)).statusCode, 404, 'başkasının raporu');
    assert.equal((await as(u.a!.h, 'POST', `/v1/rectification/applications/${appPid}/reports/${old10}/apply-to-profile`)).statusCode, 404, 'yerini bırakan sürüm');
    assert.equal((await as(u.a!.h, 'POST', `/v1/rectification/applications/${appPid}/reports/${r11}/apply-to-profile`)).statusCode, 200);
    const pr = (await as(u.a!.h, 'GET', '/v1/profiles')).json().profiles.find((x: { id: string }) => x.id === prof);
    assert.equal(pr.birthTime, '14:35', 'orijinal saat değişmez');
    assert.deepEqual([pr.activeBirthTime, pr.rectification.time, pr.rectification.active], ['14:22', '14:22', true]);
    const after = (await as(u.a!.h, 'GET', `/v1/profiles/${prof}/chart`)).json();
    assert.notDeepEqual(after.houses, before.houses, 'harita aktif saatle hesaplanır');
    assert.match(after.warnings[0], /rektifikasyon raporunuzdaki aday doğum saati/);
    const back = await as(u.a!.h, 'PUT', `/v1/profiles/${prof}/aktif-saat`, { source: 'orijinal' });
    assert.equal(back.json().activeBirthTime, '14:35');
    assert.deepEqual((await as(u.a!.h, 'GET', `/v1/profiles/${prof}/chart`)).json().houses, before.houses);
    assert.equal((await as(u.b!.h, 'PUT', `/v1/profiles/${prof}/aktif-saat`, { source: 'rektifiye' })).statusCode, 404);
    // Profil güncelleştirme §6: profil saati sonradan değişince rapor listesinde "eski bilgilerle hazırlandı" işareti
    await db.query("update birth_profiles set birth_time = '15:10' where public_id = $1", [prof]);
    assert.equal((await as(u.a!.h, 'GET', '/v1/rectification/reports')).json().reports[0].profileChanged, true);
    await db.query("update birth_profiles set birth_time = '14:35' where public_id = $1", [prof]);
    // Yayından kaldırma: kullanıcı artık göremez; durum rapor hazırlanıyor
    assert.equal((await as(adminH, 'POST', `/v1/admin/rectification/applications/${appPid}/reports/${rid}/unpublish`)).statusCode, 200);
    assert.equal((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}/reports/${rid}/pdf`)).statusCode, 404);
    assert.equal((await as(u.a!.h, 'GET', `/v1/rectification/applications/${appPid}`)).json().status, 'report_preparing');
  });

  it('ayarlar (§50): hizmet sahibi değiştirir ve denetim kaydına yazılır; geçersiz motor yapılandırması reddedilir', async () => {
    const r = await as(adminH, 'PATCH', '/v1/admin/rectification/settings', { acceptingApplications: true, weeklyCapacity: 10, deliveryDays: 14 });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().weeklyCapacity, 10);
    // §50: haftalık kapasite dolunca yeni satış durur (son 7 günde 2 doğrulanmış satın alma var)
    assert.equal((await as(u.a!.h, 'GET', '/v1/rectification/offer')).json().acceptingApplications, true);
    await as(adminH, 'PATCH', '/v1/admin/rectification/settings', { weeklyCapacity: 2 });
    const full = (await as(u.a!.h, 'GET', '/v1/rectification/offer')).json();
    assert.deepEqual([full.acceptingApplications, full.capacityFull], [false, true]);
    assert.equal((await as(adminH, 'PATCH', '/v1/admin/rectification/settings', { premiumPriceKurus: 200000 })).statusCode, 422, 'Premium standarttan yüksek olamaz');
    assert.equal((await as(adminH, 'PATCH', '/v1/admin/rectification/settings', { engineConfig: { version: 'x' } })).statusCode, 422);
    const a = await db.query<{ n: string }>("select count(*)::text as n from rectification_audit_logs where action = 'ayar_degisikligi' and result = 'ok'");
    assert.equal(a.rows[0]!.n, '2');
  });

  it('KVKK (denetçi R1, R2): veri indirmede rektifikasyon verileri var, yönetici notu yok; hesap silinince depodaki dosyalar da silinir', async () => {
    const ex = (await as(u.a!.h, 'GET', '/v1/me/export')).json();
    const app0 = ex.rectificationApplications[0];
    assert.equal(app0.reference, ref);
    assert.equal(app0.events.length, 5);
    assert.ok(app0.reports.some((r: { version: string }) => r.version === '1.1'));
    assert.ok(app0.messages.some((m: { from: string }) => m.from === 'kullanici'));
    assert.doesNotMatch(JSON.stringify(ex), /İç not: 2\. aday güçlü/, 'yönetici notu indirmede yok');
    assert.equal(ex.rectificationPurchases[0].productId, 'rectification_standard');
    assert.ok('rectifiedTime' in ex.birthProfiles[0]);
    const dir = join(storageRoot, 'rectification', 'applications', appPid);
    assert.ok(existsSync(dir), 'silmeden önce dosyalar var');
    assert.equal((await as(u.a!.h, 'DELETE', '/v1/me', { confirm: 'HESABIMI SIL' })).statusCode, 204);
    assert.equal(existsSync(dir), false, 'başvuru klasörü silindi');
    assert.equal((await db.query('select 1 from rectification_file_deletions')).rows.length, 0);
  });
});
