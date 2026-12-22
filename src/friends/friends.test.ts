import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { purgeExpired } from '../privacy/maintenance.ts';
import { coarseText, orbClass } from './friend-safe.ts';
import { CODE_LENGTH, FRIEND_CONSENT_VERSION, MAX_ACTIVE_INVITES, newInviteCode, normalizeCode } from './friends.ts';

// Sentetik test verisi (gerçek kişi değil).
const START = new Date(Date.UTC(2026, 11, 9, 10, 0));
let now = START;

const PROFILE = (label: string, birthDate: string, birthTime: string, place: string, lat: number, lon: number) => ({
  subject: 'self', label, birthDate, birthTime, birthTimeAccuracy: 'exact', birthPlaceName: place, latitude: lat, longitude: lon, timeZone: 'Europe/Istanbul',
});
const A_PROFILE = PROFILE('Deneme A', '03.04.1985', '06:15', 'Ankara, Türkiye', 39.92077, 32.85411);
const B_PROFILE = PROFILE('Deneme B Etiketi', '21.09.1992', '18:40', 'İzmir, Türkiye', 38.41885, 27.12872);
const CONSENT = { riza: true, dogrulamaRiza: true, rizaSurumu: FRIEND_CONSENT_VERSION };
// K6: kabulde kod önizlemesinden sonraki son onay zorunlu.
const ACCEPT = { ...CONSENT, onay: true };

/** Yanıtta konum bildiren sayısal alanlar (yol listesi). */
const POSITION_KEYS = new Set(['longitude', 'latitude', 'degreeInSign', 'derece', 'declination', 'speed', 'aciFarki', 'onem', 'asc', 'dsc', 'mc', 'ic', 'bas', 'son', 'cusps', 'utc']);
function numericLeaks(v: unknown, path = ''): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => numericLeaks(x, `${path}[${i}]`));
  if (v && typeof v === 'object') {
    return Object.entries(v).flatMap(([k, x]) => (POSITION_KEYS.has(k) && x !== null ? [`${path}.${k}`] : numericLeaks(x, `${path}.${k}`)));
  }
  return [];
}

describe('Arkadaşlarım: davet, kabul, yetki', () => {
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

  const req = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string | null, payload?: object) =>
    app.inject({ method, url, ...(payload ? { payload } : {}), headers: token ? { authorization: `Bearer ${token}` } : {} });

  async function selfProfile(token: string, body: object): Promise<string> {
    const r = await req('POST', '/v1/profiles', token, body);
    assert.equal(r.statusCode, 201, r.body);
    return r.json().id;
  }
  async function invite(token: string): Promise<string> {
    const r = await req('POST', '/v1/arkadaslar/davet', token, CONSENT);
    assert.equal(r.statusCode, 201, r.body);
    return r.json().kod;
  }
  async function befriend(): Promise<string> {
    await selfProfile(alice, A_PROFILE);
    await selfProfile(bob, B_PROFILE);
    const kod = await invite(alice);
    const r = await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...ACCEPT, takmaAd: 'Okul' });
    assert.equal(r.statusCode, 201, r.body);
    return r.json().id;
  }

  it('kod üretimi ve girişi: 8 karakter, büyük/küçük harf, boşluk ve tire esnek; alfabe dışı reddedilir', () => {
    const c = newInviteCode();
    assert.equal(c.length, CODE_LENGTH);
    assert.equal(normalizeCode(`${c.slice(0, 4).toLowerCase()} - ${c.slice(4)}`), c);
    assert.equal(normalizeCode('ABCD-EFG0'), null, '0 alfabede yok');
    assert.equal(normalizeCode('ABC'), null);
    assert.equal(normalizeCode('ABCD-EFGİ'), null, 'Türkçe karakter kabul edilmez');
  });

  it('metin azaltma: orb sınıf sözcüğüne, Ay hızı aralığa, kalan derece sayısı sözcüğe döner', () => {
    assert.equal(coarseText('Kare (orb 1°00′)'), 'Kare (sıkı açı)');
    assert.equal(coarseText('(orb 3°00′) ve (orb 6°00′)'), '(orta açı) ve (geniş açı)');
    assert.equal(coarseText('Ay gün içinde yaklaşık 13,2° ilerler'), 'Ay gün içinde yaklaşık 12–15 derece ilerler');
    assert.equal(/\d+°/.test(coarseText('Kare 7° + ışık payı 2° = 9°')), false);
    assert.equal(orbClass(2), 'siki');
    assert.equal(orbClass(2.01), 'orta');
    assert.equal(orbClass(5), 'orta');
    assert.equal(orbClass(5.5), 'genis');
  });

  it('oturumsuz 401; "Kendim" profili yoksa davet oluşturulamaz', async () => {
    assert.equal((await req('GET', '/v1/arkadaslar', null)).statusCode, 401);
    assert.equal((await req('POST', '/v1/arkadaslar/davet', null, CONSENT)).statusCode, 401);
    const list = (await req('GET', '/v1/arkadaslar', alice)).json();
    assert.equal(list.uygun, false);
    assert.equal(list.uygunsuzluk.kod, 'SELF_PROFILE_REQUIRED');
    const r = await req('POST', '/v1/arkadaslar/davet', alice, CONSENT);
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().error, 'SELF_PROFILE_REQUIRED');
  });

  it('açık rıza zorunlu ve metin sürümü güncel olmalı', async () => {
    await selfProfile(alice, A_PROFILE);
    assert.equal((await req('POST', '/v1/arkadaslar/davet', alice, {})).statusCode, 422);
    assert.equal((await req('POST', '/v1/arkadaslar/davet', alice, { riza: false, rizaSurumu: FRIEND_CONSENT_VERSION })).statusCode, 422);
    const old = await req('POST', '/v1/arkadaslar/davet', alice, { riza: true, rizaSurumu: 'eski-surum' });
    assert.equal(old.statusCode, 409);
    assert.equal(old.json().error, 'CONSENT_VERSION_MISMATCH');
    await selfProfile(bob, B_PROFILE);
    const kod = await invite(alice);
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod })).statusCode, 422, 'kabulde de rıza zorunlu');
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod, riza: true, rizaSurumu: 'eski' })).statusCode, 409);
  });

  it('kendi davet kodu kabul edilemez', async () => {
    await selfProfile(alice, A_PROFILE);
    const kod = await invite(alice);
    const r = await req('POST', '/v1/arkadaslar/kabul', alice, { kod, ...ACCEPT });
    assert.equal(r.statusCode, 422);
    assert.equal(r.json().error, 'INVITE_SELF');
  });

  it('kod tek kullanımlık: ikinci kabul 404; süresi dolan kod 404; yanlış kod 404', async () => {
    await selfProfile(alice, A_PROFILE);
    await selfProfile(bob, B_PROFILE);
    await selfProfile(carol, PROFILE('Deneme C', '11.11.1988', '09:00', 'Bursa, Türkiye', 40.19559, 29.06013));
    const kod = await invite(alice);
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...ACCEPT })).statusCode, 201);
    const again = await req('POST', '/v1/arkadaslar/kabul', carol, { kod, ...ACCEPT });
    assert.equal(again.statusCode, 404);
    assert.equal(again.json().error, 'INVITE_INVALID');
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', carol, { kod: 'ZZZZ-ZZZZ', ...ACCEPT })).statusCode, 404);
    const kod2 = await invite(alice);
    now = new Date(START.getTime() + 48 * 3600_000 + 1000);
    // Oturum süresi 30 gün; 48 saat sonra hâlâ geçerli
    const late = await req('POST', '/v1/arkadaslar/kabul', carol, { kod: kod2, ...ACCEPT });
    assert.equal(late.statusCode, 404, 'süresi dolan kod');
    // Zaten arkadaş olunan kişinin yeni kodu 409
    now = START;
    const kod3 = await invite(alice);
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod: kod3, ...ACCEPT })).json().error, 'ALREADY_FRIENDS');
  });

  it('aynı anda en fazla 3 açık davet; iptal edilen davet sayılmaz ve kodu çalışmaz', async () => {
    await selfProfile(alice, A_PROFILE);
    await selfProfile(bob, B_PROFILE);
    const codes: string[] = [];
    for (let i = 0; i < MAX_ACTIVE_INVITES; i++) codes.push(await invite(alice));
    const over = await req('POST', '/v1/arkadaslar/davet', alice, CONSENT);
    assert.equal(over.statusCode, 409);
    assert.equal(over.json().error, 'INVITE_LIMIT');
    const list = (await req('GET', '/v1/arkadaslar', alice)).json();
    assert.equal(list.davetler.length, MAX_ACTIVE_INVITES);
    assert.equal(JSON.stringify(list).includes(codes[0]!), false, 'kodun kendisi listede dönmez (saklanmaz)');
    assert.equal((await req('DELETE', `/v1/arkadaslar/davet/${list.davetler[0].id}`, bob)).statusCode, 404, 'başkasının davetini iptal edemez');
    assert.equal((await req('DELETE', `/v1/arkadaslar/davet/${list.davetler[0].id}`, alice)).statusCode, 204);
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', bob, { kod: codes[0], ...ACCEPT })).statusCode, 404, 'iptal edilen kod');
    await invite(alice);
  });

  it('18 yaş altı "Kendim" profili (eski kayıt) davet oluşturamaz ve kabul edemez', async () => {
    await selfProfile(alice, A_PROFILE);
    // Doğrulama 18 altı kendi profilini engeller (K112); eski kayıt durumunu doğrudan veritabanında kurarız.
    await db.query(
      `insert into birth_profiles (user_id, subject, label, birth_date, birth_time_accuracy) values ($1, 'self', 'Genç', '2012-01-01', 'unknown')`,
      [ids.carol],
    );
    const r = await req('POST', '/v1/arkadaslar/davet', carol, CONSENT);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'UNDERAGE');
    const kod = await invite(alice);
    assert.equal((await req('POST', '/v1/arkadaslar/kabul', carol, { kod, ...ACCEPT })).json().error, 'UNDERAGE');
  });

  it('arkadaş Büyük Üçlü görür; doğum tarihi/saati/yeri, profil adı ve koordinat dönmez; arkadaş olmayan 404 alır', async () => {
    const fid = await befriend();
    const listA = (await req('GET', '/v1/arkadaslar', alice)).json();
    assert.equal(listA.arkadaslar.length, 1);
    assert.equal(listA.arkadaslar[0].takmaAd, 'Arkadaşım', 'Alice takma ad vermedi; Bob\'un verdiği ad Alice\'e gösterilmez');
    const listB = (await req('GET', '/v1/arkadaslar', bob)).json();
    assert.equal(listB.arkadaslar[0].takmaAd, 'Okul');

    const r = await req('GET', `/v1/arkadaslar/${fid}`, alice);
    assert.equal(r.statusCode, 200, r.body);
    const d = r.json();
    assert.ok(d.buyukUclu.gunes.burc);
    assert.ok(d.buyukUclu.yukselen?.burc);
    // Denetim A1: yalnız burç; derece ve ev yok
    assert.deepEqual(Object.keys(d.buyukUclu.gunes), ['burc']);
    assert.deepEqual(Object.keys(d.buyukUclu.yukselen), ['burc']);
    assert.deepEqual(Object.keys(d.buyukUclu.ay).sort(), ['burc', 'yaklasik']);
    const raw = r.body;
    for (const leak of ['1992-09-21', '21.09.1992', '18:40', 'İzmir', 'Deneme B', '38.41', '27.12', 'bob@x.co', 'utc']) {
      assert.equal(raw.includes(leak), false, `arkadaş yanıtında "${leak}" olmamalı`);
    }
    // Arkadaş olmayan: ayrıntı ve sinastri 404; kimlik biçimi bozuk 404
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, carol)).statusCode, 404);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}/sinastri`, carol)).statusCode, 404);
    assert.equal((await req('GET', '/v1/arkadaslar/xyz', alice)).statusCode, 404);
    // Mevcut sinastri ucunun sahiplik denetimi değişmedi: arkadaşın profil kimliğiyle /v1/synastry 404
    const bobProfile = (await req('GET', '/v1/profiles', bob)).json().profiles[0].id;
    const aliceProfile = (await req('GET', '/v1/profiles', alice)).json().profiles[0].id;
    assert.equal((await req('GET', `/v1/synastry?a=${aliceProfile}&b=${bobProfile}`, alice)).statusCode, 404);
    assert.equal((await req('GET', `/v1/profiles/${bobProfile}`, alice)).statusCode, 404);
    assert.equal((await req('GET', `/v1/profiles/${bobProfile}/chart`, alice)).statusCode, 404);
  });

  it('arkadaş sinastrisi: ücretsizde sinastri ile aynı kilit; Premium\'da yorum; ham harita ve doğum bilgisi yok', async () => {
    const fid = await befriend();
    const free = await req('GET', `/v1/arkadaslar/${fid}/sinastri`, alice);
    assert.equal(free.statusCode, 200, free.body);
    const f = free.json();
    assert.deepEqual(f.kilitli, ['tum-acilar', 'evler', 'yorum']);
    assert.equal(f.okuma, null);
    assert.ok(f.model.acilar.every((x: { a: { nokta: string }; b: { nokta: string } }) => ['sun', 'moon', 'ascendant'].includes(x.a.nokta) && ['sun', 'moon', 'ascendant'].includes(x.b.nokta)));
    assert.equal(f.haritalar, undefined);
    assert.equal(f.kisiler.b.label, 'Arkadaşım');

    await grantManual(db, ids.alice, 30, now);
    const prem = await req('GET', `/v1/arkadaslar/${fid}/sinastri?iliski=arkadaslik`, alice);
    assert.equal(prem.statusCode, 200, prem.body);
    const p = prem.json();
    assert.deepEqual(p.kilitli, []);
    assert.ok(p.okuma);
    assert.equal(p.haritalar, undefined);
    assert.equal(p.iliski, 'arkadaslik');
    for (const leak of ['1992-09-21', '18:40', 'İzmir', 'Deneme B', 'bob@x.co']) {
      assert.equal(prem.body.includes(leak), false, `sinastri yanıtında "${leak}" olmamalı`);
    }
    // Denetim A1 (artık bulgu): konum sayıları ve sayısal orb yok, arkadaşın eksen açıları yok, metinde derece sayısı yok
    for (const body of [free.json(), p]) {
      const { kisiler: _k, ...rest } = body;
      const bad = numericLeaks(rest);
      assert.deepEqual(bad, [], `arkadaş yanıtında konum alanı: ${bad.slice(0, 5).join(', ')}`);
      assert.deepEqual(body.aspects, []);
      assert.equal(body.model.olasiAyAcilari.length, 0);
      assert.deepEqual(body.model.eksenler, { a: null, b: null });
      assert.ok(body.model.acilar.length > 0);
      for (const x of body.model.acilar as Array<{ a: { kisi: string; nokta: string }; b: { kisi: string; nokta: string }; orb?: unknown; orbSinifi: string }>) {
        assert.equal(x.orb, undefined, 'sayısal orb yok');
        assert.ok(['siki', 'orta', 'genis'].includes(x.orbSinifi));
        for (const pt of [x.a, x.b]) {
          if (pt.kisi === 'b') assert.equal(['ascendant', 'midheaven', 'descendant', 'ic'].includes(pt.nokta), false, `arkadaşın ${pt.nokta} açısı olmamalı`);
        }
      }
      const text = JSON.stringify(rest);
      assert.equal(/\d+°/.test(text), false, 'metinde derece sayısı kalmamalı');
      assert.equal(/"orb":/.test(text), false, 'hiçbir yerde orb alanı yok');
    }
    // Arkadaşın Yükselen açıları gerçekten vardı (çıkarılanın boş olmadığı): kendi sinastride aynı çift için Yükselen açısı bulunur
    // Kendi profilleri için /v1/synastry değişmedi: boylamlar ve kesin orb var
    const own = (await req('GET', '/v1/profiles', alice)).json().profiles[0].id;
    const other = await req('POST', '/v1/profiles', alice, { ...B_PROFILE, subject: 'other', declarationVersion: 'v1', label: 'Sentetik yakın' });
    assert.equal(other.statusCode, 201, other.body);
    await approveRelatedProfiles(db);
    const mine = await req('GET', `/v1/synastry?a=${own}&b=${other.json().id}`, alice);
    assert.equal(mine.statusCode, 200, mine.body);
    assert.equal(typeof mine.json().model.acilar[0].a.longitude, 'number');
    assert.equal(typeof mine.json().model.acilar[0].orb, 'number');
    assert.ok(mine.json().model.acilar.some((x: { b: { nokta: string } }) => x.b.nokta === 'ascendant' || x.b.nokta === 'midheaven'), 'kendi sinastride eksen açıları var');
    assert.ok(mine.json().haritalar);
    // Bob tarafı (ücretsiz) aynı arkadaşlıkla kendi sinastrisini görür; takma adı kendi verdiği ad
    const fromBob = await req('GET', `/v1/arkadaslar/${fid}/sinastri`, bob);
    assert.equal(fromBob.statusCode, 200);
    assert.equal(fromBob.json().kisiler.b.label, 'Okul');
    assert.equal(fromBob.body.includes('1985-04-03'), false);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}/sinastri?iliski=yok`, alice)).statusCode, 400);
  });

  it('18 yaş her erişimde denetlenir; "Kendim" doğum tarihi 18 altına düşerse arkadaşlık silinir (denetim A2)', async () => {
    const fid = await befriend();
    // Erişim sorgusu: aynı kayıtlar, ama "bugün" iki tarafın 18 yaşından önceki bir güne çekilirse erişim yok
    now = new Date(Date.UTC(2003, 0, 1, 12));
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).statusCode, 404);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}/sinastri`, alice)).statusCode, 404);
    now = START;
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).statusCode, 200);
    // Doğrulama 18 altı kendi profilini engeller; eski istemci/doğrudan düzenleme durumunu veritabanında kurarız
    await invite(bob);
    await db.query("update birth_profiles set birth_date = '2015-06-01' where user_id = $1 and subject = 'self'", [ids.bob]);
    assert.equal((await db.query('select 1 from friendships')).rows.length, 0, 'tetikleyici arkadaşlığı sildi');
    assert.equal((await db.query('select 1 from friend_invites where inviter_user_id = $1', [ids.bob])).rows.length, 0);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).statusCode, 404);
  });

  it('takma ad yalnız kendi tarafında değişir', async () => {
    const fid = await befriend();
    const r = await req('PUT', `/v1/arkadaslar/${fid}`, alice, { takmaAd: 'Komşu' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).json().takmaAd, 'Komşu');
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, bob)).json().takmaAd, 'Okul');
    assert.equal((await req('PUT', `/v1/arkadaslar/${fid}`, carol, { takmaAd: 'X' })).statusCode, 404);
    assert.equal((await req('PUT', `/v1/arkadaslar/${fid}`, alice, { takmaAd: '' })).statusCode, 422);
  });

  it('arkadaşlığı kaldıran taraf fark etmez: iki tarafın erişimi hemen biter', async () => {
    const fid = await befriend();
    assert.equal((await req('DELETE', `/v1/arkadaslar/${fid}`, carol)).statusCode, 404, 'üçüncü kişi kaldıramaz');
    assert.equal((await req('DELETE', `/v1/arkadaslar/${fid}`, bob)).statusCode, 204);
    for (const t of [alice, bob]) {
      assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, t)).statusCode, 404);
      assert.equal((await req('GET', `/v1/arkadaslar/${fid}/sinastri`, t)).statusCode, 404);
      assert.equal((await req('GET', '/v1/arkadaslar', t)).json().arkadaslar.length, 0);
    }
  });

  it('"Kendim" profili silinince ya da yakına çevrilince arkadaşlıklar ve davetler silinir', async () => {
    const fid = await befriend();
    await invite(bob);
    const bobProfile = (await req('GET', '/v1/profiles', bob)).json().profiles[0].id;
    assert.equal((await req('DELETE', `/v1/profiles/${bobProfile}`, bob)).statusCode, 204);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, alice)).statusCode, 404);
    assert.equal((await db.query('select 1 from friendships')).rows.length, 0);
    assert.equal((await db.query('select 1 from friend_invites where inviter_user_id = $1', [ids.bob])).rows.length, 0);

    // Yakına çevirme
    await selfProfile(bob, B_PROFILE);
    const kod = await invite(alice);
    const fid2 = (await req('POST', '/v1/arkadaslar/kabul', bob, { kod, ...ACCEPT })).json().id;
    const aliceProfile = (await req('GET', '/v1/profiles', alice)).json().profiles[0].id;
    const toOther = await req('PUT', `/v1/profiles/${aliceProfile}`, alice, { ...A_PROFILE, subject: 'other', declarationVersion: 'v1' });
    assert.equal(toOther.statusCode, 200, toOther.body);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid2}`, bob)).statusCode, 404);
  });

  it('hesap silinince arkadaşlıklar silinir; dışa aktarımda arkadaşlık ve rıza kaydı var', async () => {
    const fid = await befriend();
    const exp = (await req('GET', '/v1/me/export', bob)).json();
    assert.equal(exp.friendships.length, 1);
    assert.equal(exp.friendships[0].id, fid);
    assert.equal(exp.friendships[0].rizaMetniSurumu, FRIEND_CONSENT_VERSION);
    assert.equal(exp.friendships[0].davetEdenBenim, false);
    assert.equal(JSON.stringify(exp).includes('1985-04-03'), false, 'arkadaşın doğum verisi dışa aktarımda yok');
    await db.query('delete from users where id = $1', [ids.alice]);
    assert.equal((await req('GET', `/v1/arkadaslar/${fid}`, bob)).statusCode, 404);
    assert.equal((await req('GET', '/v1/arkadaslar', bob)).json().arkadaslar.length, 0);
  });

  it('bakım işi süresi dolmuş davetleri 7 gün sonra siler', async () => {
    await selfProfile(alice, A_PROFILE);
    await invite(alice);
    await purgeExpired(db, new Date(START.getTime() + 3 * 24 * 3600_000));
    assert.equal((await db.query('select 1 from friend_invites')).rows.length, 1);
    await purgeExpired(db, new Date(START.getTime() + 10 * 24 * 3600_000));
    assert.equal((await db.query('select 1 from friend_invites')).rows.length, 0);
  });
});
