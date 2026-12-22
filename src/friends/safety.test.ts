import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { FRIEND_CONSENT_VERSION, FRIEND_UPDATE_CONSENT_VERSION } from './friends.ts';

// K6 (kimle bağlanıldığının gösterilmesi, son onay, engelleme, bildirim) ve K8 (arkadaşlık onayında dil başına sürüm).
// Sentetik test verisi (gerçek kişi değil).
const START = new Date(Date.UTC(2026, 11, 22, 10, 0));
let now = START;
const PROFILE = (label: string, birthDate: string) => ({
  subject: 'self', label, birthDate, birthTime: '12:00', birthTimeAccuracy: 'exact', birthPlaceName: 'Ankara, Türkiye', latitude: 39.92077, longitude: 32.85411, timeZone: 'Europe/Istanbul',
});
const CONSENT = { riza: true, dogrulamaRiza: true, rizaSurumu: FRIEND_CONSENT_VERSION };
const ACCEPT = { ...CONSENT, onay: true };
const USER_CODE = /^PA-[2-9A-HJKMNP-TV-Z]{8}$/;
const EN_VERSION = `${FRIEND_CONSENT_VERSION}-en1`;

describe('Arkadaşlarım güvenliği (K6) ve onay dili (K8)', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let alice: string;
  let bob: string;
  let carol: string;
  let ids: Record<'alice' | 'bob' | 'carol', string>;

  before(async () => {
    initEphemeris();
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => now,
        adminEmails: ['carol@x.co'],
        adminIps: ['127.0.0.1'],
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    now = START;
    await db.exec('delete from users');
    const mk = async (e: string) => (await findOrCreateUser(db, { provider: 'email', subject: e, email: e, emailVerified: true })).userId;
    ids = { alice: await mk('alice@x.co'), bob: await mk('bob@x.co'), carol: await mk('carol@x.co') };
    alice = await createSession(db, ids.alice, now, 30);
    bob = await createSession(db, ids.bob, now, 30);
    carol = await createSession(db, ids.carol, now, 30);
  });

  const req = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string | null, payload?: object, lang?: 'en') =>
    app.inject({ method, url, ...(payload ? { payload } : {}), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(lang ? { 'x-poseidon-lang': lang } : {}) } });

  async function selfProfiles(...tokens: string[]) {
    for (const [i, t] of tokens.entries()) {
      const r = await req('POST', '/v1/profiles', t, PROFILE(`Deneme ${i}`, `0${i + 1}.04.1985`));
      assert.equal(r.statusCode, 201, r.body);
    }
  }
  async function invite(token: string, extra: object = {}, lang?: 'en'): Promise<string> {
    const r = await req('POST', '/v1/arkadaslar/davet', token, { ...CONSENT, ...(lang ? { rizaSurumu: EN_VERSION } : {}), ...extra }, lang);
    assert.equal(r.statusCode, 201, r.body);
    return r.json().kod;
  }
  async function befriend(): Promise<string> {
    await selfProfiles(alice, bob);
    const kod = await invite(alice, { gorunenAd: 'Ayşe' });
    const r = await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...ACCEPT, gorunenAd: 'Bora' });
    assert.equal(r.statusCode, 201, r.body);
    return r.json().id;
  }

  async function codeOf(id: string): Promise<string> {
    return (await db.query<{ c: string }>('select poseidon_id as c from users where id = $1', [id])).rows[0]!.c;
  }

  it('Poseidon Astro kullanıcı kodu: rastgele, benzersiz, kişisel veri içermez', async () => {
    const codes = await Promise.all([ids.alice, ids.bob, ids.carol].map(codeOf));
    for (const c of codes) assert.match(c, USER_CODE);
    assert.equal(new Set(codes).size, 3);
    assert.equal(codes.some((c) => /alice|bob|carol/i.test(c)), false);
    assert.equal(await codeOf(ids.alice), codes[0], 'kod kullanıcı başına sabit');
  });

  it('kod önizleme: yalnız görünen ad ve kullanıcı kodu döner; bağlantı kurmaz, kodu kullanmaz', async () => {
    await selfProfiles(alice, bob);
    const kod = await invite(alice, { gorunenAd: 'Ayşe' });
    assert.equal((await req('POST', '/v1/arkadaslar/kod-onizleme', null, { kod })).statusCode, 401);
    const p = await req('POST', '/v1/arkadaslar/kod-onizleme', bob, { kod });
    assert.equal(p.statusCode, 200, p.body);
    assert.deepEqual(p.json(), { davetEden: { gorunenAd: 'Ayşe', kullaniciKodu: await codeOf(ids.alice) }, rizaSurumu: FRIEND_CONSENT_VERSION });
    assert.equal(p.body.includes('alice@x.co'), false);
    assert.equal(p.body.includes('@'), false, 'e-posta (maskeli de olsa) dönmez');
    assert.equal((await db.query('select 1 from friendships')).rows.length, 0, 'önizleme bağlantı kurmaz');
    assert.equal((await db.query('select 1 from friend_invites where used_at is null')).rows.length, 1, 'kod kullanılmadı');
    const kod2 = await invite(alice);
    assert.deepEqual((await req('POST', '/v1/arkadaslar/kod-onizleme', bob, { kod: kod2 })).json().davetEden, { gorunenAd: null, kullaniciKodu: await codeOf(ids.alice) });
    // Doğrulama rızası olmadan oluşturulmuş (eski) davet: doğrulama bilgisi gösterilmez
    await db.query('update friend_invites set verify_consent_at = null');
    assert.deepEqual((await req('POST', '/v1/arkadaslar/kod-onizleme', bob, { kod })).json().davetEden, { gorunenAd: null, kullaniciKodu: null });
    assert.equal((await req('POST', '/v1/arkadaslar/kod-onizleme', bob, { kod: 'ZZZZ-ZZZZ' })).json().error, 'INVITE_INVALID');
    assert.equal((await req('POST', '/v1/arkadaslar/kod-onizleme', alice, { kod })).json().error, 'INVITE_SELF');
    assert.equal((await req('POST', '/v1/arkadaslar/kod-onizleme', bob, { kod: 'ABCD-EFGİ' })).statusCode, 404);
  });

  it('iki ayrı rıza: doğrulama rızası olmadan davet ve kabul yapılmaz; ikinci onay adımı yok', async () => {
    await selfProfiles(alice, bob);
    const noVerify = await req('POST', '/v1/arkadaslar/davet', alice, { riza: true, rizaSurumu: FRIEND_CONSENT_VERSION });
    assert.equal(noVerify.statusCode, 422);
    assert.equal(noVerify.json().error, 'VERIFY_CONSENT_REQUIRED');
    assert.equal((await req('POST', '/v1/arkadaslar/davet', alice, { ...CONSENT, dogrulamaRiza: false })).json().error, 'VERIFY_CONSENT_REQUIRED');
    assert.equal((await db.query('select 1 from friend_invites')).rows.length, 0);
    const kod = await invite(alice, { gorunenAd: 'Ayşe' });
    const accNoVerify = await req('POST', '/v1/arkadaslar/kabul', bob, { kod, riza: true, rizaSurumu: FRIEND_CONSENT_VERSION });
    assert.equal(accNoVerify.statusCode, 422);
    assert.equal(accNoVerify.json().error, 'VERIFY_CONSENT_REQUIRED');
    assert.equal((await db.query('select 1 from friend_invites where used_at is null')).rows.length, 1, 'rızasız istek kodu harcamaz');
    // "onay" alanı artık gerekmez (avukat m.7: ikinci onay adımı yok)
    const ok = await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...CONSENT, gorunenAd: 'Bora' });
    assert.equal(ok.statusCode, 201, ok.body);
    const inviterView = (await req('GET', '/v1/arkadaslar', alice)).json();
    assert.equal(inviterView.arkadaslar[0].davetEdenBenim, true);
    assert.deepEqual(inviterView.arkadaslar[0].kisi, { gorunenAd: 'Bora', kullaniciKodu: await codeOf(ids.bob) });
    assert.equal(inviterView.kullaniciKodum, await codeOf(ids.alice));
    assert.equal(inviterView.gizlilikGuncellemesi, false);
    const accepterView = (await req('GET', '/v1/arkadaslar', bob)).json().arkadaslar[0];
    assert.equal(accepterView.davetEdenBenim, false);
    assert.deepEqual(accepterView.kisi, { gorunenAd: 'Ayşe', kullaniciKodu: await codeOf(ids.alice) });
    assert.equal(JSON.stringify(accepterView).includes('@'), false);
    const f = (await db.query<{ a: Date | null; av: string | null; b: Date | null; bv: string | null }>(
      'select inviter_verify_consent_at as a, inviter_verify_consent_version as av, accepter_verify_consent_at as b, accepter_verify_consent_version as bv from friendships')).rows[0]!;
    assert.equal(f.av, FRIEND_CONSENT_VERSION);
    assert.equal(f.bv, FRIEND_CONSENT_VERSION);
    assert.ok(f.a && f.b, 'iki tarafın doğrulama rızası zamanıyla kaydedilir');
  });

  it('gizlilik güncellemesi: rıza verilene kadar karşı tarafın doğrulama bilgisi gizlenir; "Şimdi Değil" diğer özellikleri engellemez', async () => {
    const fid = await befriend();
    // Eski arkadaşlık: alice'in (davet eden) doğrulama rızası yok
    await db.query('update friendships set inviter_verify_consent_at = null, inviter_verify_consent_version = null');
    const bobView = (await req('GET', '/v1/arkadaslar', bob)).json();
    assert.deepEqual(bobView.arkadaslar[0].kisi, { gorunenAd: null, kullaniciKodu: null }, 'rızası olmayan tarafın bilgisi gösterilmez');
    assert.equal(bobView.gizlilikGuncellemesi, false);
    const aliceView = (await req('GET', '/v1/arkadaslar', alice)).json();
    assert.equal(aliceView.gizlilikGuncellemesi, true);
    assert.equal(aliceView.guncellemeRizaSurumu, FRIEND_UPDATE_CONSENT_VERSION);
    assert.deepEqual(aliceView.arkadaslar[0].kisi, { gorunenAd: 'Bora', kullaniciKodu: await codeOf(ids.bob) });
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).statusCode, 200, 'rıza vermeden de arkadaş ayrıntısı açılır');
    assert.equal((await req('POST', '/v1/arkadaslar/gizlilik-guncellemesi', alice, { riza: true, rizaSurumu: 'eski' })).statusCode, 409);
    assert.equal((await req('POST', '/v1/arkadaslar/gizlilik-guncellemesi', alice, { riza: false, rizaSurumu: FRIEND_UPDATE_CONSENT_VERSION })).statusCode, 422);
    const up = await req('POST', '/v1/arkadaslar/gizlilik-guncellemesi', alice, { riza: true, rizaSurumu: FRIEND_UPDATE_CONSENT_VERSION });
    assert.equal(up.statusCode, 201, up.body);
    assert.equal(up.json().guncellenen, 1);
    const v = (await db.query<{ v: string }>('select inviter_verify_consent_version as v from friendships')).rows[0]!;
    assert.equal(v.v, FRIEND_UPDATE_CONSENT_VERSION);
    assert.deepEqual((await req('GET', '/v1/arkadaslar', bob)).json().arkadaslar[0].kisi, { gorunenAd: 'Ayşe', kullaniciKodu: await codeOf(ids.alice) });
    assert.equal((await req('GET', '/v1/arkadaslar', alice)).json().gizlilikGuncellemesi, false);
  });

  it('engelleme: arkadaşlık iki taraf için biter; iki yönde de yeni davet kabul edilemez; engel kaldırılabilir', async () => {
    const fid = await befriend();
    assert.equal((await req('POST', `/v1/arkadaslar/${fid}/engelle`, carol)).statusCode, 404, 'taraf olmayan engelleyemez');
    const bl = await req('POST', `/v1/arkadaslar/${fid}/engelle`, bob);
    assert.equal(bl.statusCode, 201, bl.body);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).statusCode, 404);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, bob)).statusCode, 404);
    const list = (await req('GET', '/v1/arkadaslar/engellenenler', bob)).json().engellenenler;
    assert.equal(list.length, 1);
    assert.deepEqual({ ad: list[0].ad, kullaniciKodu: list[0].kullaniciKodu }, { ad: 'Ayşe', kullaniciKodu: await codeOf(ids.alice) });
    assert.equal((await req('GET', '/v1/arkadaslar/engellenenler', alice)).json().engellenenler.length, 0, 'engellenen engeli görmez');
    // Engellenen (alice) → engelleyenin (bob) kodu: geçersiz görünür (engel belli edilmez)
    const bobCode = await invite(bob);
    assert.equal((await req('POST', '/v1/arkadaslar/kod-onizleme', alice, { kod: bobCode })).json().error, 'INVITE_INVALID');
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', alice, { kod: bobCode, ...ACCEPT })).json().error, 'INVITE_INVALID');
    // Engelleyen (bob) → engellenenin (alice) kodu: engeli kaldırması söylenir
    const aliceCode = await invite(alice);
    assert.equal((await req('POST', '/v1/arkadaslar/kod-onizleme', bob, { kod: aliceCode })).json().error, 'BLOCKED');
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod: aliceCode, ...ACCEPT })).json().error, 'BLOCKED');
    assert.equal((await db.query('select 1 from friendships')).rows.length, 0);
    // Engeli kaldırma: yalnız engelleyen
    assert.equal((await req('DELETE', `/v1/arkadaslar/engellenenler/${list[0].id}`, alice)).statusCode, 404);
    assert.equal((await req('DELETE', `/v1/arkadaslar/engellenenler/${list[0].id}`, bob)).statusCode, 204);
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod: aliceCode, ...ACCEPT })).statusCode, 201, 'engel kalkınca yeni davet kabul edilir');
  });

  it('kötüye kullanım bildirimi: kaydedilir, isteğe bağlı engeller; yönetim listesinde görünür', async () => {
    const fid = await befriend();
    assert.equal((await req('POST', `/v1/arkadaslar/${fid}/bildir`, bob, { neden: 'baska' })).statusCode, 422);
    assert.equal((await req('POST', `/v1/arkadaslar/${fid}/bildir`, bob, { neden: 'taciz', aciklama: 'x'.repeat(501) })).statusCode, 422);
    assert.equal((await req('POST', `/v1/arkadaslar/${fid}/bildir`, carol, { neden: 'taciz' })).statusCode, 404, 'taraf olmayan bildiremez');
    const r = await req('POST', `/v1/arkadaslar/${fid}/bildir`, bob, { neden: 'tanimiyorum', aciklama: 'Bu kişiyi tanımıyorum.' });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().engellendi, false);
    const rows = (await db.query<{ reporter: string; reported: string; reason: string; note: string }>(
      'select reporter_user_id::text as reporter, reported_user_id::text as reported, reason, note from friend_reports')).rows;
    assert.deepEqual(rows, [{ reporter: String(ids.bob), reported: String(ids.alice), reason: 'tanimiyorum', note: 'Bu kişiyi tanımıyorum.' }]);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, bob)).statusCode, 200, 'bildirim tek başına arkadaşlığı bitirmez');
    // Bildir ve engelle
    const r2 = await req('POST', `/v1/arkadaslar/${fid}/bildir`, bob, { neden: 'taciz', engelle: true });
    assert.equal(r2.json().engellendi, true);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, bob)).statusCode, 404);
    // Engel listesinden de bildirilebilir
    const blockId = (await req('GET', '/v1/arkadaslar/engellenenler', bob)).json().engellenenler[0].id;
    assert.equal((await req('POST', `/v1/arkadaslar/${blockId}/bildir`, bob, { neden: 'sahte_hesap' })).statusCode, 201);
    assert.equal((await req('POST', `/v1/arkadaslar/${blockId}/bildir`, alice, { neden: 'sahte_hesap' })).statusCode, 404, 'engellenen, engel kimliğiyle bildiremez');
    // Yönetim: yalnız yönetici (carol) görür
    assert.equal((await req('GET', '/v1/yonetim/arkadas-bildirimleri', bob)).statusCode, 404);
    const adm = await req('GET', '/v1/yonetim/arkadas-bildirimleri', carol);
    assert.equal(adm.statusCode, 200, adm.body);
    const list = adm.json().bildirimler;
    assert.equal(list.length, 3);
    assert.equal(list.every((x: { bildirilen: { eposta: string }; bildirilenToplam: number }) => x.bildirilen.eposta === 'alice@x.co' && x.bildirilenToplam === 3), true);
    assert.equal((await db.query("select 1 from admin_audit_log where action = 'arkadas-bildirim'")).rows.length, 1);
    // Hesap silinince bildirim de silinir (KVKK)
    await db.query('delete from users where id = $1', [ids.alice]);
    assert.equal((await db.query('select 1 from friend_reports')).rows.length, 0);
  });

  it('K8: İngilizce onay -en1 sürümüyle ve dil "en" ile kaydedilir; dil/sürüm uyuşmazlığı reddedilir', async () => {
    await selfProfiles(alice, bob);
    assert.equal((await req('GET', '/v1/arkadaslar', alice, undefined, 'en')).json().rizaSurumu, EN_VERSION);
    assert.equal((await req('GET', '/v1/arkadaslar', alice)).json().rizaSurumu, FRIEND_CONSENT_VERSION, 'Türkçe değişmedi');
    // İngilizce istekte Türkçe sürüm, Türkçe istekte İngilizce sürüm: 409 ve istek dilinin güncel sürümü
    const wrongEn = await req('POST', '/v1/arkadaslar/davet', alice, CONSENT, 'en');
    assert.equal(wrongEn.statusCode, 409);
    assert.equal(wrongEn.json().rizaSurumu, EN_VERSION);
    const wrongTr = await req('POST', '/v1/arkadaslar/davet', alice, { riza: true, rizaSurumu: EN_VERSION });
    assert.equal(wrongTr.statusCode, 409);
    assert.equal(wrongTr.json().rizaSurumu, FRIEND_CONSENT_VERSION);
    const kod = await invite(alice, {}, 'en');
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...ACCEPT, rizaSurumu: EN_VERSION })).statusCode, 409, 'Türkçe kabul eden İngilizce sürüm gönderemez');
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...ACCEPT })).statusCode, 201);
    const f = (await db.query<{ consent_version: string; inviter_dil: string; accepter_consent_version: string; accepter_dil: string }>(
      'select consent_version, inviter_dil, accepter_consent_version, accepter_dil from friendships')).rows[0];
    assert.deepEqual(f, { consent_version: EN_VERSION, inviter_dil: 'en', accepter_consent_version: FRIEND_CONSENT_VERSION, accepter_dil: 'tr' });
    const inv = (await db.query<{ dil: string }>('select dil from friend_invites')).rows[0];
    assert.equal(inv?.dil, 'en');
    const expA = (await req('GET', '/v1/me/export', alice)).json().friendships[0];
    const expB = (await req('GET', '/v1/me/export', bob)).json().friendships[0];
    assert.deepEqual([expA.rizaMetniSurumu, expA.rizaDili, expB.rizaMetniSurumu, expB.rizaDili], [EN_VERSION, 'en', FRIEND_CONSENT_VERSION, 'tr']);
  });
});
