import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual, revokeManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';

// 2026-11-20 22:30 UTC = İstanbul'da 21 Kasım 2026
const NOW = new Date(Date.UTC(2026, 10, 20, 22, 30));

const VALID_PROFILE = {
  subject: 'self',
  label: 'Ben',
  birthDate: '17.05.1990',
  birthTime: '14:35',
  birthTimeAccuracy: 'approximate',
  birthPlaceName: 'İstanbul, Türkiye',
  latitude: 41.008238,
  longitude: 28.978359,
  timeZone: 'Europe/Istanbul',
};
/** Yakın profili: kullanıcı beyan metninin v1 sürümünü onayladı. */
const OTHER = { subject: 'other', declarationVersion: 'v1' };

describe('profil uç noktaları', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let alice: string;
  let bob: string;

  before(async () => {
    initEphemeris(); // K104 testi pasif/aktif profilde harita ister
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false, // sınırın kendisi security.test.ts içinde test edilir
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => {
          throw new Error('kullanılmıyor');
        },
        apple: async () => {
          throw new Error('kullanılmıyor');
        },
        now: () => NOW,
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    await db.exec('delete from users');
    const a = await findOrCreateUser(db, { provider: 'email', subject: 'alice@x.co', email: 'alice@x.co', emailVerified: true });
    const b = await findOrCreateUser(db, { provider: 'email', subject: 'bob@x.co', email: 'bob@x.co', emailVerified: true });
    alice = await createSession(db, a.userId, NOW, 30);
    await grantManual(db, a.userId, 366, NOW); // tam erişim testleri Premium hesapla (K24-A); ücretsiz davranış billing/gating.test.ts
    bob = await createSession(db, b.userId, NOW, 30);
  });

  const req = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string | null, payload?: object) =>
    app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  async function createProfile(token: string, body: object = VALID_PROFILE): Promise<string> {
    const res = await req('POST', '/v1/profiles', token, body);
    assert.equal(res.statusCode, 201, res.body);
    return res.json().id;
  }

  it('oturum olmadan 401 döner', async () => {
    assert.equal((await req('GET', '/v1/profiles', null)).statusCode, 401);
    assert.equal((await req('POST', '/v1/profiles', null, VALID_PROFILE)).statusCode, 401);
  });

  it('profil oluşturur, listeler, getirir; tarih ve saat gün kayması olmadan döner', async () => {
    const id = await createProfile(alice);
    const one = (await req('GET', `/v1/profiles/${id}`, alice)).json();
    assert.equal(one.birthDate, '1990-05-17');
    assert.equal(one.birthTime, '14:35');
    assert.equal(one.latitude, 41.008238);
    assert.equal(one.timeZone, 'Europe/Istanbul');
    const list = (await req('GET', '/v1/profiles', alice)).json();
    assert.equal(list.profiles.length, 1);
  });

  it('doğum bilgileri düzenlenir; kimlik aynı kalır; hesapta kullanılan saat profildeki doğum saatidir', async () => {
    const id = await createProfile(alice);
    // Yalnız ad değişir
    const r0 = await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, label: 'Ben (yeni ad)' });
    assert.equal(r0.statusCode, 200, r0.body);
    assert.equal(r0.json().id, id);
    assert.equal(r0.json().birthTime, '14:35');
    assert.equal(r0.json().activeBirthTime, undefined, 'ayrı bir "aktif saat" alanı yok');
    // Saat değişir: kullanıcının yeni girdiği saat kullanılır
    const r1 = await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, label: 'Ben (düzeltildi)', birthTime: '14:40' });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.equal(r1.json().label, 'Ben (düzeltildi)');
    assert.equal(r1.json().birthTime, '14:40');
    assert.equal(r1.json().subject, 'self');
    // 28.12.2026: yakına geçiş beyansız da kabul edilir (onay istenmez); kendime geri dönülür
    const toOther = await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, subject: 'other' });
    assert.equal(toOther.statusCode, 200, toOther.body);
    assert.equal(toOther.json().thirdPartyDeclaration, null);
    assert.equal((await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, subject: 'self' })).statusCode, 200);
    assert.equal((await req('GET', '/v1/profiles', alice)).json().profiles.length, 1, 'yeni profil açılmadı');
    // Yer değişir (Kirkovo, Bulgaristan)
    const r2 = await req('PUT', `/v1/profiles/${id}`, alice, {
      ...VALID_PROFILE, birthPlaceName: 'Kirkovo, Kardzhali, Bulgaristan', latitude: 41.32715, longitude: 25.36379, timeZone: 'Europe/Sofia',
    });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal(r2.json().birthPlaceName, 'Kirkovo, Kardzhali, Bulgaristan');
    assert.equal(r2.json().timeZone, 'Europe/Sofia');
    // Geçersiz tarih 422; başkasının profili 404; oturumsuz 401
    assert.equal((await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, birthDate: '05.1990' })).statusCode, 422);
    assert.equal((await req('PUT', `/v1/profiles/${id}`, bob, VALID_PROFILE)).statusCode, 404);
    assert.equal((await req('PUT', `/v1/profiles/${id}`, null, VALID_PROFILE)).statusCode, 401);
  });

  it('yakınlık türü güncellenir; oluşturma kuralları korunur (beyan, tek kendi profili); güncelleştirme kapasite harcamaz', async () => {
    const self = await createProfile(alice);
    const rel = { ...VALID_PROFILE, subject: 'other', declarationVersion: 'v1', label: 'Annem' };
    const other = await createProfile(alice, rel);
    // Yakın → Kendim: zaten kendi profili var → 409
    const dup = await req('PUT', `/v1/profiles/${other}`, alice, { ...rel, subject: 'self', declarationVersion: null });
    assert.equal(dup.statusCode, 409);
    assert.equal(dup.json().error, 'SELF_PROFILE_EXISTS');
    // Kendim → yakın (beyanla): olur; kimlik aynı, beyan kaydı oluşur
    const toRel = await req('PUT', `/v1/profiles/${self}`, alice, { ...VALID_PROFILE, subject: 'other', declarationVersion: 'v1' });
    assert.equal(toRel.statusCode, 200, toRel.body);
    assert.equal(toRel.json().id, self);
    assert.equal(toRel.json().subject, 'other');
    assert.ok(toRel.json().thirdPartyDeclaration);
    // Artık kendi profili yok: diğer yakın "Kendim" olabilir; beyan kalkar
    const toSelf = await req('PUT', `/v1/profiles/${other}`, alice, { ...rel, subject: 'self', declarationVersion: null });
    assert.equal(toSelf.statusCode, 200, toSelf.body);
    assert.equal(toSelf.json().subject, 'self');
    assert.equal(toSelf.json().thirdPartyDeclaration, null);
    // Tür değişmeden düzenleme: beyan gövdede gönderilmese de korunur
    const keep = await req('PUT', `/v1/profiles/${self}`, alice, { ...VALID_PROFILE, subject: undefined, label: 'Yakın' });
    assert.equal(keep.statusCode, 200, keep.body);
    assert.ok(keep.json().thirdPartyDeclaration);
    // K104: tür değişimi toplam profil sayısını değiştirmez; kapasite aynı kalır
    const list = (await req('GET', '/v1/profiles', alice)).json();
    assert.equal(list.profiles.length, 2, 'profil sayısı değişmedi');
    assert.equal(list.kapasite.kullanilan, 2);
  });

  it('K104: ücretsiz hesapta da kendi profili yakına çevrilebilir (beyanla); kimlik aynı, ücret ve kapasite değişmez', async () => {
    const id = await createProfile(bob);
    const res = await req('PUT', `/v1/profiles/${id}`, bob, { ...VALID_PROFILE, subject: 'other', declarationVersion: 'v1' });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().id, id);
    assert.equal(res.json().subject, 'other');
    assert.equal((await req('GET', '/v1/profiles', bob)).json().kapasite.kullanilan, 1);
  });

  it('saati bilinmeyen profil kabul edilir', async () => {
    await createProfile(alice, { ...OTHER, label: 'Annem', birthDate: '03.02.1965' });
  });

  it('kendi profili bir tane olabilir; yakın profili beyansız da oluşur (28.12.2026), gönderilen beyan kaydı döner', async () => {
    const selfId = await createProfile(alice);
    const self = (await req('GET', `/v1/profiles/${selfId}`, alice)).json();
    assert.equal(self.subject, 'self');
    assert.equal(self.thirdPartyDeclaration, null);

    const second = await req('POST', '/v1/profiles', alice, VALID_PROFILE);
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error, 'SELF_PROFILE_EXISTS');

    // 28.12.2026: yeni istemci beyan göndermez; profil beyansız oluşur ve hemen kullanılabilir
    const noDecl = await req('POST', '/v1/profiles', alice, { subject: 'other', label: 'Annem', birthDate: '03.02.1965' });
    assert.equal(noDecl.statusCode, 201, noDecl.body);
    assert.equal(noDecl.json().thirdPartyDeclaration, null);
    assert.equal(noDecl.json().riza.durum, 'gerekmez');
    assert.equal((await req('GET', `/v1/profiles/${noDecl.json().id}/chart`, alice)).statusCode, 200);

    const selfWithDecl = await req('POST', '/v1/profiles', bob, { ...VALID_PROFILE, declarationVersion: 'v1' });
    assert.ok(selfWithDecl.json().errors.some((e: { code: string }) => e.code === 'DECLARATION_NOT_ALLOWED'));
    const noSubject = await req('POST', '/v1/profiles', bob, { label: 'Kim?', birthDate: '03.02.1965' });
    assert.equal(noSubject.statusCode, 422);

    const other = await req('POST', '/v1/profiles', alice, { ...OTHER, label: 'Annem', birthDate: '03.02.1965' });
    assert.equal(other.statusCode, 201, other.body);
    assert.equal(other.json().subject, 'other');
    assert.deepEqual(other.json().thirdPartyDeclaration, { version: 'v1', declaredAt: NOW.toISOString() });
  });

  it('§7 beyan sürümü: güncel taslak-3 saklanır; eski sürümler (taslak-2, onceki-kayit) geçerli kalır ve düzenlemede korunur', async () => {
    // Güncel uygulama sürümü (mobile/src/legal/related-person.ts DECLARATION_VERSION)
    const cur = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, subject: 'other', declarationVersion: 'taslak-3', label: 'Annem' });
    assert.equal(cur.statusCode, 201, cur.body);
    assert.deepEqual(cur.json().thirdPartyDeclaration, { version: 'taslak-3', declaredAt: NOW.toISOString() });
    // Mağazadaki eski uygulama sürümü hâlâ taslak-2 gönderir: kabul edilir
    const old = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, subject: 'other', declarationVersion: 'taslak-2', label: 'Babam' });
    assert.equal(old.statusCode, 201, old.body);
    assert.equal(old.json().thirdPartyDeclaration.version, 'taslak-2');
    // Biçim dışı sürüm reddedilir
    const bad = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, subject: 'other', declarationVersion: 'taslak 3!', label: 'X' });
    assert.equal(bad.statusCode, 422);

    // Eski kayıtlar: önceki bir tarihte taslak-2 ve 0007 göçünden kalan onceki-kayit
    const earlier = new Date(Date.UTC(2026, 10, 1, 9, 0));
    await db.query('update birth_profiles set declared_at = $2 where public_id::text = $1', [old.json().id, earlier]);
    const legacy = await createProfile(alice, { ...OTHER, label: 'Dayım', birthDate: '03.02.1965' });
    await db.query("update birth_profiles set declaration_version = 'onceki-kayit', declared_at = $2 where public_id::text = $1", [legacy, earlier]);
    for (const [id, version] of [[old.json().id as string, 'taslak-2'], [legacy, 'onceki-kayit']] as const) {
      const got = (await req('GET', `/v1/profiles/${id}`, alice)).json();
      assert.deepEqual(got.thirdPartyDeclaration, { version, declaredAt: earlier.toISOString() }, 'eski beyan okunur');
      // Tür aynı, gövdede sürüm yok: beyan (sürüm ve zaman) olduğu gibi kalır
      const edit = await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, subject: 'other', label: 'Yeni etiket' });
      assert.equal(edit.statusCode, 200, edit.body);
      assert.deepEqual(edit.json().thirdPartyDeclaration, { version, declaredAt: earlier.toISOString() }, 'düzenlemede korunur');
    }
    // Beyan yeniden verilirse (taslak-2 → taslak-3) sürüm ve beyan zamanı birlikte yenilenir
    const renew = await req('PUT', `/v1/profiles/${old.json().id}`, alice, { ...VALID_PROFILE, subject: 'other', declarationVersion: 'taslak-3', label: 'Babam' });
    assert.equal(renew.statusCode, 200, renew.body);
    assert.deepEqual(renew.json().thirdPartyDeclaration, { version: 'taslak-3', declaredAt: NOW.toISOString() });
    // 28.12.2026: beyan zorunlu değil; açıkça boş gönderilirse beyansız kayıt olur
    const cleared = await req('PUT', `/v1/profiles/${legacy}`, alice, { ...VALID_PROFILE, subject: 'other', declarationVersion: null });
    assert.equal(cleared.statusCode, 200, cleared.body);
    assert.equal(cleared.json().thirdPartyDeclaration, null);
  });

  it('§7 veri minimizasyonu: yakın profilinde etiket serbest (takma ad, tek harf); saat ve yer zorunlu değil', async () => {
    for (const label of ['A', 'Annem', 'Kuzen 🌙', 'İş arkadaşım (D.)']) {
      const res = await req('POST', '/v1/profiles', alice, { subject: 'other', declarationVersion: 'taslak-3', label, birthDate: '03.02.1965' });
      assert.equal(res.statusCode, 201, `${label}: ${res.body}`);
      assert.equal(res.json().label, label);
      assert.equal(res.json().birthTime, null);
      assert.equal(res.json().birthPlaceName, null);
    }
    // Yalnızca boş etiket ve 60 karakterden uzun etiket reddedilir
    assert.equal((await req('POST', '/v1/profiles', alice, { ...OTHER, label: '   ', birthDate: '03.02.1965' })).statusCode, 422);
    assert.equal((await req('POST', '/v1/profiles', alice, { ...OTHER, label: 'x'.repeat(61), birthDate: '03.02.1965' })).statusCode, 422);
  });

  it('geçersiz profil alanlarını Türkçe hatalarla 422 döner', async () => {
    const cases: Array<[object, string]> = [
      [{ ...VALID_PROFILE, birthDate: '05.1990' }, 'PARTIAL_DATE'],
      [{ ...VALID_PROFILE, birthDate: '22.11.2026' }, 'TOO_LATE'],
      [{ ...VALID_PROFILE, birthTimeAccuracy: 'unknown' }, 'TIME_ACCURACY_MISMATCH'],
      [{ ...VALID_PROFILE, longitude: null }, 'COORDINATES_PAIR'],
      [{ ...VALID_PROFILE, timeZone: 'Mars/Olympus' }, 'INVALID_TIME_ZONE'],
      [{ ...VALID_PROFILE, birthTime: '25:00' }, 'INVALID_TIME'],
      [{ ...VALID_PROFILE, birthTime: '23:60' }, 'INVALID_TIME'],
      [{ ...VALID_PROFILE, birthTime: '24:00' }, 'INVALID_TIME'],
      [{ ...VALID_PROFILE, birthPlaceName: null, latitude: null, longitude: null, timeZone: null }, 'PLACE_REQUIRED_FOR_TIME'],
    ];
    for (const [body, code] of cases) {
      const res = await req('POST', '/v1/profiles', alice, body);
      assert.equal(res.statusCode, 422, JSON.stringify(body));
      assert.ok(res.json().errors.some((e: { code: string }) => e.code === code), `${code} bekleniyordu: ${res.body}`);
    }
  });

  it('saat girişi (29.11.2026, S1): "14.35", "9:30", "1435", " 14,35 " SS:DD olarak kaydedilir; biçim hatası açık Türkçe metinle', async () => {
    for (const [input, stored] of [['14.35', '14:35'], ['9:30', '09:30'], ['1435', '14:35'], [' 14,35 ', '14:35'], ['14 35', '14:35'], ['935', '09:35']] as const) {
      const res = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, ...OTHER, label: `s${stored}`, birthTime: input, birthTimeAccuracy: 'exact', birthPlaceName: 'İstanbul', latitude: 41.01, longitude: 28.97, timeZone: 'Europe/Istanbul' });
      assert.equal(res.statusCode, 201, `${input}: ${res.body}`);
      assert.equal(res.json().birthTime, stored);
      await req('DELETE', `/v1/profiles/${res.json().id}`, alice);
    }
    const bad = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, birthTime: '14:5' });
    assert.equal(bad.statusCode, 422);
    assert.deepEqual(bad.json().errors.find((e: { field: string }) => e.field === 'birthTime'), { field: 'birthTime', code: 'INVALID_TIME', message: 'Saati 24 saat biçiminde yazın, ör. 14:35 veya 14.35.' });
  });

  it('saat girişi (29.11.2026, S2): saatli profil doğum yeri (saat dilimi) olmadan oluşturulamaz ve güncellenemez; saatsiz profilde yer isteğe bağlı', async () => {
    const noPlace = { birthPlaceName: null, latitude: null, longitude: null, timeZone: null };
    const post = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, ...noPlace });
    assert.equal(post.statusCode, 422);
    const err = post.json().errors.find((e: { code: string }) => e.code === 'PLACE_REQUIRED_FOR_TIME');
    assert.equal(err.field, 'timeZone');
    assert.match(err.message, /doğum yerini listeden seçin/);
    const id = await createProfile(alice);
    const put = await req('PUT', `/v1/profiles/${id}`, alice, { ...VALID_PROFILE, ...noPlace });
    assert.equal(put.statusCode, 422);
    assert.ok(put.json().errors.some((e: { code: string }) => e.code === 'PLACE_REQUIRED_FOR_TIME'));
    const unknownTime = await req('POST', '/v1/profiles', alice, { ...VALID_PROFILE, ...OTHER, ...noPlace, birthTime: null, birthTimeAccuracy: 'unknown' });
    assert.equal(unknownTime.statusCode, 201);
  });

  it('başkasının profili görünmez: 404 (403 değil, varlığı sızdırılmaz)', async () => {
    const id = await createProfile(alice);
    assert.equal((await req('GET', `/v1/profiles/${id}`, bob)).statusCode, 404);
    assert.equal((await req('GET', `/v1/profiles/${id}/events`, bob)).statusCode, 404);
    // D1: eski olay uçları yok (sahibi için de 404)
    assert.equal((await req('POST', `/v1/profiles/${id}/events`, alice, { type: 'marriage', date: '14.03.2015' })).statusCode, 404);
    assert.equal((await req('GET', `/v1/profiles/${id}/events`, alice)).statusCode, 404);
    assert.equal((await req('DELETE', `/v1/profiles/${id}`, bob)).statusCode, 404);
    assert.equal((await req('GET', '/v1/profiles', bob)).json().profiles.length, 0);
    assert.equal((await req('GET', '/v1/profiles/kimlik-degil', alice)).statusCode, 404);
  });

  // K104 (profil yönetimi ve üyelik limitleri, 29.11.2026): toplam sınır ücretsiz 5, Premium 20 (yapılandırmadan).
  const addOther = (token: string, label: string) => req('POST', '/v1/profiles', token, { ...OTHER, label, birthDate: '01.01.1990' });

  it('ücretsiz: 1., 4. ve 5. profil oluşur, 6. profil 409 PROFILE_LIMIT_REACHED (plan ucretsiz); kapasite 5/5', async () => {
    await createProfile(bob); // 1. (kişisel)
    for (let i = 2; i <= 5; i++) assert.equal((await addOther(bob, `Y${i}`)).statusCode, 201, `${i}. profil`);
    const sixth = await addOther(bob, 'Y6');
    assert.equal(sixth.statusCode, 409);
    assert.equal(sixth.json().error, 'PROFILE_LIMIT_REACHED');
    assert.equal(sixth.json().plan, 'ucretsiz');
    assert.equal(sixth.json().limit, 5);
    const l = (await req('GET', '/v1/profiles', bob)).json();
    assert.equal(l.profiles.length, 5);
    assert.deepEqual({ ...l.kapasite }, { plan: 'ucretsiz', limit: 5, kullanilan: 5, ucretsizLimit: 5, premiumLimit: 20, pasif: 0 });
    assert.ok(l.profiles.every((p: { aktif: boolean }) => p.aktif));
  });

  it('Premium: 19. ve 20. profil oluşur, 21. profil 409 (plan premium); silinen profilin yeri yeniden kullanılır', async () => {
    const ids = [await createProfile(alice)];
    for (let i = 2; i <= 20; i++) {
      const r = await addOther(alice, `Y${i}`);
      assert.equal(r.statusCode, 201, `${i}. profil`);
      ids.push(r.json().id);
    }
    const over = await addOther(alice, 'Y21');
    assert.equal(over.statusCode, 409);
    assert.equal(over.json().plan, 'premium');
    assert.equal(over.json().limit, 20);
    assert.equal((await req('DELETE', `/v1/profiles/${ids[5]}`, alice)).statusCode, 204);
    assert.equal((await addOther(alice, 'Yeni')).statusCode, 201, 'boşalan kapasite yeniden kullanılır');
    assert.equal((await addOther(alice, 'Fazla')).statusCode, 409);
    assert.equal((await req('GET', '/v1/profiles', alice)).json().kapasite.kullanilan, 20);
  });

  it('eş zamanlı oluşturma: 4 profil varken aynı anda 4 istek → yalnız 1 tanesi oluşur', async () => {
    await createProfile(bob);
    for (let i = 2; i <= 4; i++) await addOther(bob, `Y${i}`);
    const rs = await Promise.all([1, 2, 3, 4].map((i) => addOther(bob, `E${i}`)));
    assert.equal(rs.filter((r) => r.statusCode === 201).length, 1);
    assert.equal(rs.filter((r) => r.statusCode === 409).length, 3);
    assert.equal((await req('GET', '/v1/profiles', bob)).json().profiles.length, 5);
  });

  it('Premium biter: profil silinmez, 5 aktif (kişisel + en eskiler) diğerleri pasif; pasifte analiz 403, güncelleme/silme serbest; seçim değişir; Premium dönünce hepsi aktif', async () => {
    const userId = (await findOrCreateUser(db, { provider: 'email', subject: 'alice@x.co', email: 'alice@x.co', emailVerified: true })).userId;
    const ids: string[] = [];
    for (let i = 1; i <= 6; i++) ids.push((await addOther(alice, `Y${i}`)).json().id);
    await approveRelatedProfiles(db);
    const self = await createProfile(alice); // en yeni olsa da kişisel profil her zaman aktif
    await revokeManual(db, userId, NOW);
    let l = (await req('GET', '/v1/profiles', alice)).json();
    assert.equal(l.profiles.length, 7, 'hiçbir profil silinmedi');
    assert.equal(l.kapasite.plan, 'ucretsiz');
    assert.equal(l.kapasite.pasif, 2);
    const aktif = (id: string) => l.profiles.find((p: { id: string }) => p.id === id).aktif;
    assert.equal(aktif(self), true);
    assert.deepEqual(ids.map(aktif), [true, true, true, true, false, false]);
    // Pasif profilde yeni analiz yok; aktifte var
    const passive = ids[5]!;
    const r403 = await req('GET', `/v1/profiles/${passive}/chart`, alice);
    assert.equal(r403.statusCode, 403);
    assert.equal(r403.json().error, 'PROFILE_INACTIVE');
    assert.equal((await req('GET', `/v1/profiles/${ids[0]}/chart`, alice)).statusCode, 200);
    // Pasif profil görüntülenir, güncellenir; yeni profil eklenemez (7 > 5)
    assert.equal((await req('GET', `/v1/profiles/${passive}`, alice)).json().aktif, false);
    assert.equal((await req('PUT', `/v1/profiles/${passive}`, alice, { ...VALID_PROFILE, ...OTHER, label: 'Pasif düzenlendi' })).statusCode, 200);
    // 28.12.2026: güncellenen yakın profili yeniden onay beklemez
    assert.equal((await req('GET', `/v1/profiles/${passive}`, alice)).json().riza.durum, 'gerekmez');
    assert.equal((await addOther(alice, 'Yeni')).statusCode, 409);
    // Seçim: kişisel profil gövdede olmasa da aktif kalır; 5'i aşan seçim 422
    assert.equal((await req('PUT', '/v1/profiles/aktif-secim', alice, { ids: [ids[0], ids[1], ids[2], ids[3], ids[4]] })).statusCode, 422);
    const sel = await req('PUT', '/v1/profiles/aktif-secim', alice, { ids: [passive, ids[4], ids[0], ids[1]] });
    assert.equal(sel.statusCode, 200, sel.body);
    l = sel.json();
    assert.deepEqual(ids.map(aktif), [true, true, false, false, true, true]);
    assert.equal(aktif(self), true);
    assert.equal((await req('GET', `/v1/profiles/${passive}/chart`, alice)).statusCode, 200);
    assert.equal((await req('GET', `/v1/profiles/${ids[2]}/chart`, alice)).json().error, 'PROFILE_INACTIVE');
    // Başka kullanıcının profili seçilemez
    const bobId = await createProfile(bob);
    assert.equal((await req('PUT', '/v1/profiles/aktif-secim', alice, { ids: [bobId] })).statusCode, 404);
    // Pasif profil silinir; kalan 6
    assert.equal((await req('DELETE', `/v1/profiles/${ids[3]}`, alice)).statusCode, 204);
    // Premium yeniden: hepsi aktif, seçim gerekmez
    await grantManual(db, userId, 30, NOW);
    l = (await req('GET', '/v1/profiles', alice)).json();
    assert.equal(l.kapasite.pasif, 0);
    assert.ok(l.profiles.every((p: { aktif: boolean }) => p.aktif));
    assert.equal((await req('PUT', '/v1/profiles/aktif-secim', alice, { ids: [passive] })).statusCode, 409);
  });
});

describe('K104: profil sınırları yapılandırmadan', () => {
  it('PROFILE_LIMIT_FREE / PREMIUM değiştirilince sınır değişir (kodda sabit değil)', async () => {
    const db = await createTestDb();
    const app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30, emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); }, apple: async () => { throw new Error('kullanılmıyor'); }, now: () => NOW,
        profileLimits: { free: 2, premium: 3 },
      },
    });
    await app.ready();
    try {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'c@x.co', email: 'c@x.co', emailVerified: true });
      const t = await createSession(db, u.userId, NOW, 30);
      const post = (label: string) => app.inject({ method: 'POST', url: '/v1/profiles', payload: { ...OTHER, label, birthDate: '01.01.1990' }, headers: { authorization: `Bearer ${t}` } });
      assert.equal((await post('A')).statusCode, 201);
      assert.equal((await post('B')).statusCode, 201);
      assert.equal((await post('C')).json().limit, 2);
      await grantManual(db, u.userId, 30, NOW);
      assert.equal((await post('C')).statusCode, 201);
      assert.equal((await post('D')).json().limit, 3);
    } finally {
      await app.close();
      await db.close();
    }
  });
});
