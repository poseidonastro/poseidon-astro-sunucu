import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual, revokeManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { BANNED } from '../interpretation/content/tarot.ts';
import { allTexts, loadNumerologyLibrary, RELATION_TYPES } from './content.ts';
import { VEDIC_ADULT_ONLY } from './vedic-reading.ts';
import { RELATION_VERDICT } from './vedic-content.ts';

/** Numeroloji Merkezi uç noktaları (K32): erişim, dokümandaki örnek değerler, gizlilik ve dil denetimi. */
describe('Numeroloji Merkezi uç noktaları', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let userId: string;
  let token: string;
  let deniz: string;
  let ece: string;
  const NOW = new Date('2026-11-22T09:00:00Z');
  const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
  const get = (url: string, auth = true) => app.inject({ method: 'GET', url, headers: auth ? { authorization: `Bearer ${token}` } : {} });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { authorization: `Bearer ${token}` } });

  before(async () => {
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
        now: () => NOW,
      },
    });
    await app.ready();
    userId = (await findOrCreateUser(db, { provider: 'email', subject: 'num@x.co', email: 'num@x.co', emailVerified: true })).userId;
    token = await createSession(db, userId, NOW, 30);
    deniz = (await post('/v1/profiles', { subject: 'self', label: 'Ben', birthDate: '15.08.1990', birthTimeAccuracy: 'unknown', ...ISTANBUL })).json().id;
    // Yakın profili ücretsizde eklenemez (22.11.2026): Premium döneminde eklenip hak geri alınır; profil kullanılmaya devam eder.
    await grantManual(db, userId, 30, NOW);
    ece = (await post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label: 'Ece', birthDate: '12.03.1995', birthTimeAccuracy: 'unknown', ...ISTANBUL })).json().id;
    await approveRelatedProfiles(db);
    await revokeManual(db, userId, NOW);
    assert.ok(deniz && ece);
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('K105/K106: numerolojinin tamamı Premium (rehber dahil); yaşam yolu, matris, usta/karmik, evrensel sayı 403; oturumsuz 401', async () => {
    assert.equal((await get('/v1/numerology/rehber', false)).statusCode, 401);
    for (const r of [
      await get('/v1/numerology/rehber'),
      await get(`/v1/profiles/${deniz}/numerology/life-path`),
      await get(`/v1/profiles/${deniz}/numerology/matrix`),
      await get(`/v1/profiles/${deniz}/numerology/special`),
      await get('/v1/numerology/universal-day'),
    ]) {
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(r.json().error, 'PREMIUM_REQUIRED');
      assert.ok(!/"deger"/.test(r.body), 'kilitli veri gönderilmez');
    }
    assert.equal((await get('/v1/numerology/universal-day', false)).statusCode, 401);
  });

  it('ücretsiz: isim, kişisel döngüler, yaşam döngüleri, ilişki, seçilen tarih ve kişisel gün 403 (K11 korunur)', async () => {
    const locked = [
      await post(`/v1/profiles/${deniz}/numerology/name`, { dogumAdi: 'Deniz Yılmaz' }),
      await get(`/v1/profiles/${deniz}/numerology/cycles`),
      await get(`/v1/profiles/${deniz}/numerology/life-cycles`),
      await get(`/v1/profiles/${deniz}/numerology/relationship?b=${ece}`),
      await get(`/v1/profiles/${deniz}/numerology/day`),
      await get('/v1/numerology/universal-day?date=2026-12-01'),
    ];
    for (const r of locked) {
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(r.json().error, 'PREMIUM_REQUIRED');
      assert.ok(!/"deger"/.test(r.body), 'kilitli veri gönderilmez');
    }
    // Başka tarih oturumsuz istenemez
    assert.equal((await get('/v1/numerology/universal-day?date=2026-12-01', false)).statusCode, 401);
  });

  it('Premium: dokümandaki örnek değerler (9, 6, 3; 6, 8, 3; 5-7-3-9 / 2-5-3-7; 6 ve 3; 7)', async () => {
    await grantManual(db, userId, 30, NOW);
    try {
      const lp = (await get(`/v1/profiles/${deniz}/numerology/life-path`)).json();
      assert.equal(lp.sonuc.deger, 6);
      assert.match(lp.anlam.baslik, /^Yaşam yolu 6 · Denge ve sorumluluk$/);
      assert.equal(lp.sonuc.adimlar.at(-1).islem, '1 + 5 = 6');
      const m = (await get(`/v1/profiles/${deniz}/numerology/matrix`)).json();
      assert.deepEqual(m.sayilar, { 1: 2, 2: 0, 3: 0, 4: 0, 5: 1, 6: 0, 7: 0, 8: 1, 9: 2 });
      assert.match(m.anlamlar['9'], /^9 sayısı numeroloji geleneğinde bütünlük, idealizm/);
      const u = await get('/v1/numerology/universal-day');
      assert.equal(u.statusCode, 200);
      const g = (await get('/v1/numerology/rehber')).json();
      assert.ok(g.bolumler.length >= 10);
      assert.ok(g.sayilar['33']);
      assert.equal(u.json().tarih, '2026-11-22');
      assert.equal(u.json().sonuc.deger, 7);
      // İngilizce sürüm: cihazın saat dilimi verilirse "bugün" onun günü (NOW = 22.11 09:00 UTC → Pago Pago 21.11)
      const uPp = (await get('/v1/numerology/universal-day?timeZone=Pacific/Pago_Pago')).json();
      assert.deepEqual([uPp.tarih, uPp.bugun], ['2026-11-21', true]);
      assert.equal((await get(`/v1/profiles/${deniz}/numerology/day?timeZone=Pacific/Pago_Pago`)).json().tarih, '2026-11-21');
      assert.equal((await get(`/v1/profiles/${deniz}/numerology/day`)).json().tarih, '2026-11-22');
      assert.equal((await get('/v1/numerology/universal-day?timeZone=Mars/Olympus')).statusCode, 400);
      const n = (await post(`/v1/profiles/${deniz}/numerology/name`, { dogumAdi: 'Deniz Yılmaz', guncelAd: 'Deniz Kaya' })).json();
      assert.equal(n.dogumAdi.ad, 'Deniz Yılmaz');
      assert.equal(n.dogumAdi.hesaplananAd, 'DENIZ YILMAZ');
      assert.deepEqual([n.dogumAdi.ifade.sonuc.deger, n.dogumAdi.ruhArzusu.sonuc.deger, n.dogumAdi.kisilik.sonuc.deger], [9, 6, 3]);
      assert.deepEqual(n.dogumAdi.ifade.sonuc.zincir, [63, 9]);
      assert.match(n.dogumAdi.ruhArzusu.metin, /^Ruh arzusu 6, numeroloji geleneğinde ait olma/);
      assert.ok(n.guncelAd && n.fark, 'doğum adı ve güncel ad ayrı analiz edilir');
      assert.notEqual(n.guncelAd.ifade.sonuc.deger, undefined);
      const c = (await get(`/v1/profiles/${deniz}/numerology/cycles?date=2026-11-22`)).json();
      assert.deepEqual([c.yil.sonuc.deger, c.ay.sonuc.deger, c.gun.sonuc.deger], [6, 8, 3]);
      assert.deepEqual(c.dongu.map((x: { sayi: number }) => x.sayi), [6, 7, 8, 9, 1, 2, 3, 4, 5]);
      const lc = (await get(`/v1/profiles/${deniz}/numerology/life-cycles`)).json();
      assert.deepEqual(lc.donemler.map((d: { zirve: { sonuc: { deger: number } } }) => d.zirve.sonuc.deger), [5, 7, 3, 9]);
      assert.deepEqual(lc.donemler.map((d: { zorluk: { sonuc: { deger: number } } }) => d.zorluk.sonuc.deger), [2, 5, 3, 7]);
      assert.deepEqual(lc.donemler.map((d: { yasBaslangic: number; yasBitis: number | null }) => [d.yasBaslangic, d.yasBitis]), [[0, 30], [31, 39], [40, 48], [49, null]]);
      const r = (await get(`/v1/profiles/${deniz}/numerology/relationship?b=${ece}&tur=is`)).json();
      assert.deepEqual([r.kisi1.yasamYolu.deger, r.kisi2.yasamYolu.deger], [6, 3]);
      assert.equal(r.yorum.tur.id, 'is');
      // Yorumda yüzde ya da garanti yok (uyarı notu hariç: "yüzde, garanti … içermez")
      assert.doesNotMatch(JSON.stringify({ ...r.yorum, not: '' }), /%|yüzde|garanti/);
      const d = (await get(`/v1/profiles/${deniz}/numerology/day?date=2026-11-22`)).json();
      assert.deepEqual([d.kisiselGun.sonuc.deger, d.evrenselGun.sonuc.deger], [3, 7]);
      const sp = (await get(`/v1/profiles/${deniz}/numerology/special`)).json();
      assert.deepEqual(sp.kilitli, []);
      assert.equal((await get('/v1/numerology/universal-day?date=2026-12-01')).statusCode, 200);
      // Geçersiz girdiler
      assert.equal((await post(`/v1/profiles/${deniz}/numerology/name`, { dogumAdi: '1234' })).statusCode, 422);
      assert.equal((await post(`/v1/profiles/${deniz}/numerology/name`, { dogumAdi: '' })).statusCode, 400);
      assert.equal((await get(`/v1/profiles/${deniz}/numerology/cycles?date=2026-02-30`)).statusCode, 400);
      assert.equal((await get(`/v1/profiles/${deniz}/numerology/relationship?b=${ece}&tur=bilinmeyen`)).statusCode, 400);
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('gizlilik: doğum adı veritabanına yazılmaz; başkasının profili 404', async () => {
    await grantManual(db, userId, 30, NOW);
    try {
      await post(`/v1/profiles/${deniz}/numerology/name`, { dogumAdi: 'Zümrüt Özgürsoy' });
      const { rows } = await db.query<{ hit: boolean }>(`select exists (
        select 1 from information_schema.columns c where c.table_schema = current_schema() and c.data_type in ('text', 'character varying', 'jsonb')
      ) as hit`);
      assert.ok(rows[0]!.hit);
      // Bütün metin sütunlarında ad aranır
      const cols = await db.query<{ table_name: string; column_name: string }>(`select table_name, column_name from information_schema.columns
        where table_schema = current_schema() and data_type in ('text', 'character varying', 'jsonb')`);
      for (const c of cols.rows) {
        const r = await db.query<{ n: string }>(`select count(*)::text as n from "${c.table_name}" where "${c.column_name}"::text ilike '%Özgürsoy%'`);
        assert.equal(r.rows[0]!.n, '0', `${c.table_name}.${c.column_name}`);
      }
    } finally {
      await revokeManual(db, userId, NOW);
    }
    const other = (await findOrCreateUser(db, { provider: 'email', subject: 'other@x.co', email: 'other@x.co', emailVerified: true })).userId;
    const otherToken = await createSession(db, other, NOW, 30);
    const res = await app.inject({ method: 'GET', url: `/v1/profiles/${deniz}/numerology/life-path`, headers: { authorization: `Bearer ${otherToken}` } });
    assert.equal(res.statusCode, 404);
  });

  it('dil denetimi: içerik ve üretilen metinlerde yasaklı ifade, "sen" hitabı ve tahmin kalıbı yok', () => {
    const lib = loadNumerologyLibrary();
    const RISKY = /yakında|kısa sürede|ihtimali yüksek|olasılığı yüksek|kesin(likle)? (mutlu|başarı)|uyum yüzdesi|garanti/iu;
    const problems: string[] = [];
    for (const t of allTexts(lib)) {
      for (const [i, b] of BANNED.entries()) if (b.re.test(t) && !(i === 0 && /değil|değildir|bildirmez/.test(t))) problems.push(`${b.why}: ${t}`);
      if (RISKY.test(t)) problems.push(`riskli kalıp: ${t}`);
    }
    assert.deepEqual(problems, []);
  });

  it('Dönüşüm Yılları: ücretsizde 403; Premium genel görünüm, yıl ayrıntısı (17 başlık), dönüşüm yılı olmayan yıl 404; ad saklanmaz', async () => {
    const free = await post(`/v1/profiles/${deniz}/numerology/donusum`, {});
    assert.equal(free.statusCode, 403);
    assert.ok(!/"timeline"/.test(free.body));
    await grantManual(db, userId, 30, NOW);
    try {
      // 15.08.1990: rakam toplamı 1+5+0+8+1+9+9+0 = 33 → başlangıç 6 → ilk dönüşüm yılı 1996
      const o = await post(`/v1/profiles/${deniz}/numerology/donusum`, { dogumAdi: 'Deniz Yılmaz' });
      assert.equal(o.statusCode, 200, o.body);
      const j = o.json();
      assert.equal(j.calc.birthSum, 33);
      assert.equal(j.calc.start, 6);
      assert.equal(j.timeline[0].year, 1996);
      assert.equal(j.profil.yasamYolu, 6);
      assert.equal(j.profil.kader, 9);
      assert.equal(j.profil.yas, 36);
      assert.ok(j.general.length >= 10);
      assert.ok(!/ders|kaynak not|tarot/i.test(o.body), 'K93: kaynağa atıf yok');
      const y = await post(`/v1/profiles/${deniz}/numerology/donusum/1996`, {});
      assert.equal(y.statusCode, 200, y.body);
      assert.equal(y.json().sections.length, 17);
      assert.equal(y.json().age, 6);
      assert.equal(y.json().sections[4].baslik, 'Öğrenme, Okul ve Merak');
      assert.equal((await post(`/v1/profiles/${deniz}/numerology/donusum/1997`, {})).statusCode, 404);
      assert.equal((await post(`/v1/profiles/${deniz}/numerology/donusum/abc`, {})).statusCode, 400);
      assert.equal((await post(`/v1/profiles/${deniz}/numerology/donusum`, { dogumAdi: '123' })).statusCode, 422);
      const stored = await db.query("select count(*)::int as n from birth_profiles where label like '%Yılmaz%'");
      assert.equal(stored.rows[0]!.n, 0);
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });
  it('Vedik numeroloji (K99): doğum günü 15 → 6 (bileşik 15), kader 33 → 6, yıl sayısı; ücretsizde kilit; ilişkide Vedik bakış; doğum tarihi yanıtta yok', async () => {
    await revokeManual(db, userId, NOW);
    assert.equal((await get(`/v1/profiles/${deniz}/numerology/vedik`)).statusCode, 403);
    await grantManual(db, userId, 30, NOW);
    const res = await get(`/v1/profiles/${deniz}/numerology/vedik`);
    assert.equal(res.statusCode, 200, res.body);
    const v = res.json();
    assert.deepEqual([v.dogumGunu.sayi, v.dogumGunu.bilesik, v.dogumGunu.gezegen], [6, 15, 'Venüs']);
    assert.deepEqual([v.kader.sayi, v.kader.gezegen], [6, 'Venüs']);
    assert.equal(v.kader.gezegenMetni, null, 'kader ile doğum günü aynı gezegense gezegen metni tekrarlanmaz');
    assert.ok(v.dogumGunu.metin.split(/\s+/).length >= 220 && v.dogumGunu.bilesikMetin && v.kader.metin && v.yil.metin);
    // NOW = 21.11.2026: bu yılın doğum günü (15 Ağustos) geçti → 2026 yıl sayısı (bağımsız hesap: vedicYear)
    const { vedicYear } = await import('./vedic.ts');
    const y = vedicYear({ day: 15, month: 8, year: 1990 }, 2026);
    assert.deepEqual([v.yil.yil, v.yil.sayi, v.yil.toplam], [2026, y.sayi, y.toplam]);
    assert.equal(y.toplam, 8 + 15 + 26 + y.gunSayisi);
    assert.ok(!/1990|15\.08|08\.1990/.test(res.body), 'doğum tarihi yanıtta yok');
    // İlişki: Vedik bakış, iki yönlü (6 ve 3)
    const r = (await get(`/v1/profiles/${deniz}/numerology/relationship?b=${ece}`)).json();
    assert.deepEqual(r.vedik.sayilar, [6, 3]);
    assert.equal(r.vedik.metinler.length, 2);
  });
  it('denetim 06.12.2026: Vedik ilişki her türde hükümsüz ve türe saygılı; çocuk profilde yetişkin metni yok; aynı karmik sayı tek kayıt', async () => {
    await grantManual(db, userId, 30, NOW);
    try {
      const mk = async (label: string, birthDate: string) => (await post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label, birthDate, birthTimeAccuracy: 'unknown', ...ISTANBUL })).json().id as string;
      // Kurgusal profiller: P5 (14.08.1972: yaşam yolu ve doğum günü 14/5; Vedik doğum günü 5), P6 (16.10.1961: Vedik 7), çocuk (17.01.2016, 10 yaş)
      const p5 = await mk('P5', '14.08.1972');
      const p6 = await mk('P6', '16.10.1961');
      const kid = await mk('Çocuk', '17.01.2016');
      await approveRelatedProfiles(db);
      const TYPE_WORD: Record<string, RegExp> = { romantik: /Romantik/, evlilik: /Evlilik/, arkadaslik: /Arkadaşlık/, aile: /Aile/, is: /iş ortaklığı/ };
      for (const [a, b] of [[p5, p6], [p6, p5], [kid, p5]] as const) {
        for (const tur of RELATION_TYPES) {
          const res = await get(`/v1/profiles/${a}/numerology/relationship?b=${b}&tur=${tur}`);
          assert.equal(res.statusCode, 200, res.body);
          const v = res.json().vedik;
          assert.equal(v.tur.id, tur);
          assert.match(v.giris, TYPE_WORD[tur]!, 'seçilen ilişki türü giriş cümlesinde anılır');
          assert.match(v.not, /karar, yön ya da sonuç bildirmez/);
          for (const t of v.metinler as string[]) {
            for (const [re, why] of RELATION_VERDICT) assert.ok(!re.test(t), `${tur} ${why}: ${t.match(re)?.[0]} → ${t}`);
            assert.doesNotMatch(t, /uygun bir eşleşme|önerilir|uyumsuz|düzeyinde tut/iu);
          }
          // Giriş ve not da hüküm içermez (tür adı dışında)
          for (const [re, why] of RELATION_VERDICT.slice(0, 3)) assert.ok(!re.test(v.giris + ' ' + v.not), `${tur} giriş/not ${why}`);
          if (a === kid) for (const t of v.metinler as string[]) assert.doesNotMatch(t, VEDIC_ADULT_ONLY);
        }
      }
      // Bulgu 1'deki çift (P5–P6, aile): önceki metindeki hüküm cümleleri yok
      const fam = (await get(`/v1/profiles/${p5}/numerology/relationship?b=${p6}&tur=aile`)).json().vedik;
      assert.deepEqual(fam.sayilar, [5, 7]);
      assert.doesNotMatch(fam.metinler.join(' '), /arkadaşlık, iş ortaklığı ve evlilik|arkadaşlık düzeyinde/);

      // Çocuk profil (10 yaş): Vedik bölümde iş, kâr, evlilik, hayat arkadaşı, yetişkin yaş dilimi cümlesi yok; metinler boş değil
      const kv = (await get(`/v1/profiles/${kid}/numerology/vedik`)).json();
      const kidTexts = [kv.dogumGunu.gezegenMetni, kv.dogumGunu.metin, kv.dogumGunu.bilesikMetin, kv.dogumGunu.gelisim, ...Object.values(kv.dogumGunu.takvim), kv.kader.gezegenMetni, kv.kader.metin, kv.yil.metin].filter((x) => x !== null) as string[];
      for (const t of kidTexts) {
        assert.ok(t.split(/\s+/).length >= 15, t);
        assert.doesNotMatch(t, VEDIC_ADULT_ONLY);
        assert.doesNotMatch(t, /iş hayatında|(?<!\p{L})kâr|hayat arkadaşınıza|iş ortağınıza|mücadele, engel/iu);
      }
      // Bulgu 2: bilinen değer koşul olarak yazılmaz; kader 9 metni hesaplanan doğum günü sayısını (8) kullanır
      assert.deepEqual([kv.dogumGunu.sayi, kv.kader.sayi], [8, 9]);
      for (const t of kidTexts) assert.doesNotMatch(t, /doğduysanız|sayınız \d+ ise|isim sayı|uyumluysa|uyumsuzsa|\{dg\}/iu, t);
      assert.match(kv.kader.metin, /doğum günü sayınız, yani 8 belirler/);
      assert.match(kv.dogumGunu.bilesikMetin, /^Ayın 17'sinde doğduğunuz için doğum günü sayınız 8'dir/);

      // Denetim 06.12.2026-2 (bulgu 2): çocuk profilde yaşam yolu ve ifade anlamında "İş yaşamında" yerine okul/oyun metni;
      // Vedik bölümde duygusal ilişki ve büyük taahhüt cümleleri de yok. Yetişkin profil eskisi gibi iş yaşamı metnini alır.
      const kl = (await get(`/v1/profiles/${kid}/numerology/life-path`)).json();
      assert.equal(kl.anlam.isBaslik, 'Okulda ve oyunda');
      assert.match(kl.anlam.is, /^Okulda ve oyunda /);
      assert.doesNotMatch(JSON.stringify(kl), /[iİ]ş yaşamı/u);
      const kn = (await post(`/v1/profiles/${kid}/numerology/name`, { dogumAdi: 'Işıl Öykü Ilıcalı' })).json();
      assert.equal(kn.dogumAdi.ifade.anlam.isBaslik, 'Okulda ve oyunda');
      assert.doesNotMatch(kn.dogumAdi.ifade.anlam.is, /[iİ]ş yaşamı/u);
      for (const t of kidTexts) assert.doesNotMatch(t, /duygusal ilişki|taahhüt|[iİ]ş yaşamı|[iİ]ş fırsat/iu, t);
      const al = (await get(`/v1/profiles/${p5}/numerology/life-path`)).json();
      assert.equal(al.anlam.isBaslik, 'İş yaşamında');
      assert.match(al.anlam.is, /^İş yaşamında /);

      // Bulgu 5: P5'te yaşam yolu ve doğum günü aynı karmik borcu (14/5) taşır → tek kayıt, metin bir kez
      const sp = (await get(`/v1/profiles/${p5}/numerology/special`)).json();
      assert.equal(sp.karmik.length, 1);
      assert.deepEqual([sp.karmik[0].kaynak, sp.karmik[0].sayi], ['Yaşam yolu ve doğum günü', 14]);
      assert.equal(sp.tespitler.length, 2, 'hesap tespitleri ayrı ayrı gösterilmeye devam eder');
      assert.equal(sp.genelOzet, null, 'tek işaret kalınca özet yazılmaz');
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });
});
