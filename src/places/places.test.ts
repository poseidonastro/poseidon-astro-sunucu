import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import {
  foldSearchKey,
  GEONAMES_ATTRIBUTION,
  isTurkeyBirthPlace,
  parseAdminCodes,
  parseCityLine,
  parseTurkishNames,
  toPlaceRecord,
} from './geonames.ts';
import { replacePlaces, searchPlaces } from './store.ts';

// GeoNames "geoname" biçiminde (19 sütun, sekmeyle ayrılmış) örnek satırlar.
const row = (
  id: number, name: string, ascii: string, alts: string, lat: number, lon: number,
  fclass: string, fcode: string, cc: string, a1: string, a2: string, pop: number, tz: string,
) => [id, name, ascii, alts, lat, lon, fclass, fcode, cc, '', a1, a2, '', '', pop, '', '0', tz, '2026-01-01'].join('\t');

const LINES = [
  row(311046, 'İzmir', 'Izmir', 'Izmir,Smyrna,İzmir', 38.41273, 27.13838, 'P', 'PPLA', 'TR', '35', '', 2938292, 'Europe/Istanbul'),
  row(308988, 'Karşıyaka', 'Karsiyaka', '', 38.45772, 27.1142, 'P', 'PPLA2', 'TR', '35', '7732600', 339624, 'Europe/Istanbul'),
  row(747912, 'Karşıyaka', 'Karsiyaka', '', 40.6936, 29.94154, 'P', 'PPL', 'TR', '41', '7732700', 3221, 'Europe/Istanbul'),
  // Yeni adı Döngel olan köy; eski adı Karşıyaka (alternatif ad). Asıl adı Karşıyaka olanlardan sonra gelmeli.
  row(500001, 'Döngel', 'Dongel', 'Karşıyaka', 40.7, 29.9, 'P', 'PPL', 'TR', '41', '7732700', 5000, 'Europe/Istanbul'),
  row(745044, 'Istanbul', 'Istanbul', 'Constantinople,Konstantinopel', 41.01384, 28.94966, 'P', 'PPLA', 'TR', '34', '', 15701602, 'Europe/Istanbul'),
  row(7732501, 'Kadıköy', 'Kadikoey', '', 40.98, 29.06, 'A', 'ADM2', 'TR', '34', '7732501', 467919, 'Europe/Istanbul'),
  row(744906, 'Kadıköy', 'Kadikoey', '', 39.9, 30.1, 'P', 'PPL', 'TR', '26', '7732800', 0, 'Europe/Istanbul'),
  row(888888, 'Tarla', 'Tarla', '', 39.0, 30.0, 'S', 'FRM', 'TR', '26', '', 0, 'Europe/Istanbul'),
  row(2867714, 'Munich', 'Munich', 'Muenchen,München,Münih', 48.13743, 11.57549, 'P', 'PPLA', 'DE', '02', '', 1260391, 'Europe/Berlin'),
  row(9999999, 'Kleinstadt', 'Kleinstadt', 'Kucukkasaba', 50.0, 10.0, 'P', 'PPL', 'DE', '02', '', 1500, 'Europe/Berlin'),
  'bozuk satır',
];

const ADMIN1 = ['TR.35\tİzmir Province\tIzmir Province\t311044', 'TR.34\tIstanbul\tIstanbul\t745042', 'TR.41\tKocaeli\tKocaeli\t742865', 'TR.26\tEskişehir\tEskisehir\t315201', 'DE.02\tBavaria\tBavaria\t2951839'].join('\n');
const ADMIN2 = ['TR.35.7732600\tKarşıyaka\tKarsiyaka\t7732600', 'TR.41.7732700\tKartepe\tKartepe\t7732700', 'TR.34.7732501\tKadıköy\tKadikoey\t7732501', 'TR.26.7732800\tSivrihisar\tSivrihisar\t7732800'].join('\n');

// alternatenames/TR.txt: id, geonameid, dil, ad, tercih, kısa, argo, tarihi, from, to
const TR_NAMES = [
  ['1', '745044', 'tr', 'İstanbul', '1', '', '', '', '', ''],
  ['2', '745044', 'tr', 'Dersaadet', '', '', '', '1', '', ''],
  ['3', '311044', 'tr', 'İzmir', '', '', '', '', '', ''],
  ['4', '745042', 'tr', 'İstanbul', '1', '', '', '', '', ''],
  ['5', '742865', 'tr', 'Kocaeli', '', '', '', '', '', ''],
  ['6', '745044', 'en', 'Istanbul', '', '', '', '', '', ''],
  ['7', '7732600', 'tr', 'Karşıyaka İlçesi', '', '', '', '', '', ''],
].map((c) => c.join('\t')).join('\n');

function buildRecords() {
  const admin1 = parseAdminCodes(ADMIN1);
  const admin2 = parseAdminCodes(ADMIN2);
  const turkish = parseTurkishNames(TR_NAMES);
  return LINES.map(parseCityLine)
    .filter((c) => c !== null)
    .filter((c) => c.countryCode !== 'TR' || isTurkeyBirthPlace(c))
    .map((c) => toPlaceRecord(c, admin1, turkish, admin2));
}

describe('GeoNames dönüştürme (saf fonksiyonlar)', () => {
  it('Türkçe duyarlı arama anahtarı üretir', () => {
    assert.equal(foldSearchKey('İZMİR'), 'izmir');
    assert.equal(foldSearchKey('Karşıyaka'), 'karsiyaka');
    assert.equal(foldSearchKey('Kadıköy'), 'kadikoy');
    assert.equal(foldSearchKey('  Çağlayan / Şişli  '), 'caglayan sisli');
    assert.equal(foldSearchKey('München'), 'munchen');
    assert.equal(foldSearchKey("50%_'; drop"), '50 drop');
  });

  it('bozuk satırı ve Türkiye\'de yerleşim/ilçe olmayan kayıtları (tarla vb.) almaz', () => {
    assert.equal(parseCityLine('bozuk satır'), null);
    const ids = buildRecords().map((r) => r.geonameId);
    assert.equal(ids.length, 9);
    assert.ok(!ids.includes(888888));
  });

  it('Türkçe resmî adı, il ve ilçe adını kullanır; tarihî adı yalnızca aramada tutar', () => {
    const recs = buildRecords();
    const ist = recs.find((r) => r.geonameId === 745044)!;
    assert.equal(ist.name, 'İstanbul');
    assert.equal(ist.admin1Name, 'İstanbul');
    const dersaadet = ist.searchKeys.find((k) => k.key === 'dersaadet');
    assert.deepEqual(dersaadet, { key: 'dersaadet', primary: false, original: 'Dersaadet' });
    const kars = recs.find((r) => r.geonameId === 308988)!;
    assert.equal(kars.admin1Name, 'İzmir'); // "İzmir Province" değil
    assert.equal(kars.admin2Name, 'Karşıyaka');
    assert.equal(recs.find((r) => r.geonameId === 7732501)!.admin2Name, null); // ilçe kendini tekrarlamaz
  });

  it('yurt dışında küçük yerlerin alternatif adlarını aramaya eklemez, büyük şehirlerinkini ekler', () => {
    const recs = buildRecords();
    const has = (id: number, key: string) => recs.find((r) => r.geonameId === id)!.searchKeys.some((k) => k.key === key);
    assert.ok(has(2867714, 'munih'));
    assert.ok(!has(9999999, 'kucukkasaba'));
  });
});

describe('doğum yeri arama (veritabanı + API)', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  const NOW = new Date('2026-11-21T10:00:00Z');

  before(async () => {
    db = await createTestDb();
    assert.equal((await replacePlaces(db, buildRecords())).places, 9);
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
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'a@x.co', email: 'a@x.co', emailVerified: true });
    token = await createSession(db, u.userId, NOW, 30);
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('büyük/küçük harf ve Türkçe karakterden bağımsız bulur', async () => {
    for (const q of ['izmir', 'İZMİR', 'Izmir', 'izm']) {
      assert.equal((await searchPlaces(db, q, 5))[0]?.name, 'İzmir', q);
    }
  });

  it('asıl adı eşleşenler önce; eski adla eşleşen sonra ve hangi adla eşleştiği belirtilir', async () => {
    const res = await searchPlaces(db, 'karsiyaka', 5);
    assert.deepEqual(res.map((r) => r.name), ['Karşıyaka', 'Karşıyaka', 'Döngel']);
    assert.deepEqual(res.map((r) => r.admin1), ['İzmir', 'Kocaeli', 'Kocaeli']);
    assert.equal(res[0]!.matchedAlternateName, null);
    assert.equal(res[2]!.matchedAlternateName, 'Karşıyaka');
  });

  it('ilçeyi (Kadıköy, İstanbul) nüfussuz köyün önüne koyar ve türünü bildirir', async () => {
    const res = await searchPlaces(db, 'kadikoy', 5);
    assert.equal(res[0]!.admin1, 'İstanbul');
    assert.equal(res[0]!.kind, 'district');
    assert.equal(res[1]!.kind, 'town');
    assert.equal(res[1]!.admin2, 'Sivrihisar');
    assert.equal(res[0]!.timeZone, 'Europe/Istanbul');
    assert.equal(res[0]!.country, 'Türkiye');
  });

  it('tarihî ve yabancı adlarla da bulur', async () => {
    const d = (await searchPlaces(db, 'dersaadet', 5))[0];
    assert.equal(d?.name, 'İstanbul');
    assert.equal(d?.matchedAlternateName, 'Dersaadet');
    const m = (await searchPlaces(db, 'münih', 5))[0];
    assert.equal(m?.name, 'Munich');
    assert.equal(m?.country, 'Almanya');
  });

  it('tek harfli ve joker içeren sorgular sonuç döndürmez veya zarar vermez', async () => {
    assert.deepEqual(await searchPlaces(db, 'i', 5), []);
    assert.deepEqual(await searchPlaces(db, '%%', 5), []);
    assert.deepEqual(await searchPlaces(db, "x'; drop table places; --", 5), []);
    assert.equal((await searchPlaces(db, 'izmir', 5)).length, 1);
  });

  it('API: oturum ister, kaynak gösterir, sınırı uygular', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/places/search?q=izmir' })).statusCode, 401);
    const res = await app.inject({ method: 'GET', url: '/v1/places/search?q=kar&limit=1', headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().attribution, GEONAMES_ATTRIBUTION);
    assert.equal(res.json().places.length, 1);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/v1/places/search?q=izmir&limit=99', headers: { authorization: `Bearer ${token}` } })).statusCode,
      400,
    );
  });

  it('yeniden yükleme eski veriyi tamamen değiştirir', async () => {
    await replacePlaces(db, buildRecords().slice(0, 1));
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from places');
    assert.equal(rows[0]!.n, 1);
    await replacePlaces(db, buildRecords());
  });
});
