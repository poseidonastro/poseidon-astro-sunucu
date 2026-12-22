import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { grantManual, revokeManual } from './entitlements.ts';

/** K24-A: ücretsiz kullanıcıya kilitli veri gönderilmez; Premium'da aynı uç noktalar tam veri döner. */
describe('Premium ayrımı (K24-A)', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let userId: string;
  let token: string;
  let me: string;
  let partner: string;
  const NOW = new Date('2026-11-21T10:00:00Z');
  const ISTANBUL = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };

  const get = (url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { authorization: `Bearer ${token}` } });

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
        now: () => NOW,
      },
    });
    await app.ready();
    userId = (await findOrCreateUser(db, { provider: 'email', subject: 'free@x.co', email: 'free@x.co', emailVerified: true })).userId;
    token = await createSession(db, userId, NOW, 30);
    me = (await post('/v1/profiles', { subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', ...ISTANBUL })).json().id;
    // Yakın profili ücretsizde eklenemez (22.11.2026): Premium döneminde eklenir, hak geri alınır; profil kullanılmaya devam eder.
    await grantManual(db, userId, 30, NOW);
    partner = (await post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label: 'Eşim', birthDate: '03.03.1992', birthTime: '08:10', birthTimeAccuracy: 'exact', ...ISTANBUL })).json().id;
    await approveRelatedProfiles(db);
    await revokeManual(db, userId, NOW);
    assert.ok(partner);
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('ücretsiz: /v1/me plan bilgisi', async () => {
    const r = (await get('/v1/me')).json();
    assert.equal(r.premium, false);
    assert.equal(r.premiumUntil, null);
  });

  it('ücretsiz: doğum haritası açısız, kısa yorum açık, ayrıntılı yorum 403', async () => {
    const chart = (await get(`/v1/profiles/${me}/chart`)).json();
    assert.deepEqual(chart.aspects, []);
    assert.deepEqual(chart.kilitli, ['acilar']);
    assert.ok(chart.bodies.length >= 10);
    const kisa = await get(`/v1/profiles/${me}/chart/yorum?derinlik=kisa`);
    assert.equal(kisa.statusCode, 200);
    // Talimat 7/8: ücretsiz kısa yorumda Premium verisi (formasyon/açı kalıbı) yok; Premium notu var
    const turler = (kisa.json().bolumler as Array<{ tur: string }>).map((b) => b.tur);
    assert.ok(!turler.includes('formasyon') && !turler.includes('aci'), turler.join());
    assert.ok(turler.includes('not'));
    const detailed = await get(`/v1/profiles/${me}/chart/yorum?derinlik=ayrintili`);
    assert.equal(detailed.statusCode, 403);
    assert.equal(detailed.json().error, 'PREMIUM_REQUIRED');
  });

  it('ücretsiz: anlık transit açık; başka bir an ve tam açı takvimi 403', async () => {
    assert.equal((await get(`/v1/profiles/${me}/transits`)).statusCode, 200);
    // Codex incelemesi: "at" ile geçmiş/gelecek transit hesabı ücretsiz kapsamda değil.
    assert.equal((await get(`/v1/profiles/${me}/transits?at=2027-06-01T12:00:00Z`)).statusCode, 403);
    assert.equal((await get(`/v1/profiles/${me}/transits/timeline?from=2026-11-21&to=2026-12-21`)).statusCode, 403);
  });

  it('ücretsiz: sinastride yalnızca Güneş/Ay/Yükselen açıları; ev ve yorum yok', async () => {
    const r = (await get(`/v1/synastry?a=${me}&b=${partner}`)).json();
    const core = new Set(['sun', 'moon', 'ascendant']);
    assert.ok(r.aspects.every((x: { fromA: string; fromB: string }) => core.has(x.fromA) && core.has(x.fromB)));
    assert.equal(r.aInBHouses, null);
    assert.equal(r.yorum, undefined);
    assert.deepEqual(r.kilitli, ['tum-acilar', 'evler', 'yorum']);

    // Kompozit harita tamamen Premium: ücretsizde hiçbir hesap verisi gönderilmez
    const k = await get(`/v1/composite?a=${me}&b=${partner}`);
    assert.equal(k.statusCode, 403);
    assert.equal(k.json().error, 'PREMIUM_REQUIRED');
  });

  it('ücretsiz: solar return temel çark, ASC/Güneş/Ay ve kısa yorum (K50-B); progresyon yalnızca Güneş ve Ay', async () => {
    const sr = (await get(`/v1/profiles/${me}/solar-return?year=2026`)).json();
    assert.ok(sr.returnAt);
    assert.ok(sr.chart.bodies.find((b: { key: string }) => b.key === 'sun'));
    assert.ok(sr.chart.bodies.find((b: { key: string }) => b.key === 'moon'));
    assert.equal(sr.chart.houses.cusps.length, 12);
    assert.ok(sr.chart.angles.ascendant);
    assert.deepEqual(sr.chart.aspects, []);
    assert.ok(sr.yorum.bolumler.some((x: { baslik?: string }) => /Yükseleni/.test(x.baslik ?? '')));
    // Premium bölümler ücretsiz yanıtta hiç yok (yalnız kilitli değil)
    for (const k of ['natal', 'natalSolarAcilar', 'okuma', 'zamanCizelgesi']) assert.equal(sr[k], undefined, k);
    assert.deepEqual(Object.keys(sr.ayrinti).sort(), ['hesap', 'surum']);
    assert.ok(sr.kilitli.includes('pdf') && sr.kilitli.includes('zaman-cizelgesi'));
    assert.equal((await get(`/v1/profiles/${me}/solar-return/karsilastirma?year=2026&konum=dogum&konum2=dogum`)).statusCode, 403);
    const pr = (await get(`/v1/profiles/${me}/progressions?date=2026-11-21`)).json();
    assert.deepEqual(pr.bodies.map((b: { key: string }) => b.key).sort(), ['moon', 'sun']);
    assert.deepEqual(pr.aspectsToNatal, []);
    assert.equal(pr.angles, null);
    assert.equal(pr.yorum, undefined);
  });

  it('ücretsiz: eski numeroloji ucu (K71-A) yok; K105: numeroloji yaşam yolu da Premium', async () => {
    assert.equal((await get(`/v1/profiles/${me}/numerology`)).statusCode, 404);
    assert.equal((await get(`/v1/profiles/${me}/numerology/life-path`)).statusCode, 403);
    assert.equal((await get(`/v1/profiles/${me}/numerology/cycles`)).statusCode, 403);
  });

  it('K33: harita ayrıntıları; ücretsizde ev yöneticileri ve Büyük Üçlü, diğerleri kilitli; Placidus dışı ev sistemi Premium; düğüm ayarı her yerde aynı', async () => {
    const d = (await get(`/v1/profiles/${me}/chart/ayrintilar`)).json();
    assert.equal(d.evler.length, 12);
    assert.equal(d.buyukUclu.gunes.burc, 'taurus');
    assert.deepEqual(d.kilitli, ['elementler', 'elementAnaliz', 'gucler', 'dugumler', 'asteroitler', 'sabitYildizlar', 'formasyonlar', 'dispozitorler', 'dagilim', 'paraleller', 'ayFazi', 'ortaNoktalar', 'sansNoktasi']);
    for (const k of d.kilitli) assert.equal(d[k], undefined, `${k} gönderilmez`);
    for (const url of [`/v1/profiles/${me}/chart?houseSystem=koch`, `/v1/profiles/${me}/chart/ayrintilar?houseSystem=wholeSign`, `/v1/profiles/${me}/chart/yorum?houseSystem=equal`]) {
      const r = await get(url);
      assert.equal(r.statusCode, 403, url);
      assert.equal(r.json().error, 'PREMIUM_REQUIRED');
    }
    assert.equal((await get(`/v1/profiles/${me}/chart?houseSystem=placidus`)).statusCode, 200);
    const mean = (await get(`/v1/profiles/${me}/chart?node=mean`)).json();
    assert.equal(mean.engine.node, 'mean');
    assert.equal((await get(`/v1/profiles/${me}/chart/ayrintilar?node=mean`)).json().ayarlar.dugum, 'mean');
    assert.equal((await get(`/v1/profiles/${me}/chart?houseSystem=bilinmeyen`)).statusCode, 400);
    await grantManual(db, userId, 30, NOW);
    try {
      const full = (await get(`/v1/profiles/${me}/chart/ayrintilar?houseSystem=koch&node=mean`)).json();
      assert.deepEqual(full.kilitli, []);
      assert.equal(full.ayarlar.evSistemi, 'koch');
      assert.ok(full.elementler && full.elementAnaliz?.bolumler.length === 12 && full.gucler.length === 10 && full.dugumler.ortalama && full.asteroitler.length === 5 && full.sabitYildizlar.length === 15 && Array.isArray(full.formasyonlar));
      const koch = (await get(`/v1/profiles/${me}/chart?houseSystem=koch`)).json();
      assert.equal(koch.houses.used, 'koch');
      assert.ok(koch.aspects.length > 0);
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('K39-A: hesaplama ayarları hesapta saklanır, bütün modüllere uygulanır; Placidus dışı Premium, Premium bitince Placidus kullanılır', async () => {
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/v1/me/hesaplama-ayarlari', payload, headers: { authorization: `Bearer ${token}` } });
    assert.deepEqual((await get('/v1/me/hesaplama-ayarlari')).json(), { evSistemi: 'placidus', dugum: 'true', kullanilanEvSistemi: 'placidus', evSistemiKilitli: false, yoneticilik: 'modern' });
    assert.equal((await put({ evSistemi: 'koch' })).statusCode, 403, 'ücretsizde Placidus dışı kaydedilemez');
    assert.equal((await put({ evSistemi: 'bilinmeyen' })).statusCode, 400);
    assert.equal((await put({ dugum: 'mean' })).json().dugum, 'mean');
    // Düğüm ayarı her modülde aynı: harita, ayrıntılar
    assert.equal((await get(`/v1/profiles/${me}/chart`)).json().engine.node, 'mean');
    assert.equal((await get(`/v1/profiles/${me}/chart/ayrintilar`)).json().ayarlar.dugum, 'mean');
    // K41-3: yöneticilik sistemi hesapta saklanır (ücretsiz); ev yöneticileri, harita yöneticisi aynı sistemle
    assert.equal((await put({ yoneticilik: 'klasik' })).statusCode, 400);
    assert.equal((await put({ yoneticilik: 'geleneksel' })).json().yoneticilik, 'geleneksel');
    const trad = (await get(`/v1/profiles/${me}/chart/ayrintilar`)).json();
    assert.equal(trad.ayarlar.yoneticilik, 'geleneksel');
    const scorpio = trad.evler.find((h: { burc: string }) => h.burc === 'scorpio');
    assert.ok(scorpio, 'örnek haritada Akrep ev başlangıcı var');
    assert.equal(scorpio.secilenYonetici.gezegen, 'mars');
    assert.equal(scorpio.yonetici.gezegen, 'pluto'); // mevcut alan anlamını korur (modern)
    assert.equal(trad.haritaYoneticisi.gezegen, 'mercury'); // Yükselen Başak: iki sistemde de Merkür
    assert.equal(trad.haritaYoneticisi.sistem, 'traditional');
    assert.equal((await put({ yoneticilik: 'modern' })).json().yoneticilik, 'modern');
    assert.equal((await get(`/v1/profiles/${me}/chart/ayrintilar`)).json().evler.find((h: { burc: string }) => h.burc === 'scorpio').secilenYonetici.gezegen, 'pluto');
    await grantManual(db, userId, 30, NOW);
    try {
      assert.equal((await put({ evSistemi: 'wholeSign' })).json().kullanilanEvSistemi, 'wholeSign');
      const chart = (await get(`/v1/profiles/${me}/chart`)).json();
      assert.equal(chart.houses.used, 'wholeSign');
      assert.equal((await get(`/v1/profiles/${me}/chart/ayrintilar`)).json().ayarlar.evSistemi, 'wholeSign');
      // Günlük Astroloji aynı ayarla: sorgu parametresiyle verilen Tam Burç sonucuyla birebir aynı ev geçişleri
      const storedRes = await get(`/v1/profiles/${me}/gunluk`);
      assert.equal(storedRes.statusCode, 200);
      const stored = storedRes.json();
      const explicit = (await get(`/v1/profiles/${me}/gunluk?houseSystem=wholeSign&node=mean`)).json();
      const placidus = (await get(`/v1/profiles/${me}/gunluk?houseSystem=placidus`)).json();
      assert.ok(Array.isArray(stored.kisisel.evler) && stored.kisisel.evler.length > 0, 'ev geçişleri var');
      assert.deepEqual(stored.kisisel.evler, explicit.kisisel.evler);
      assert.notDeepEqual(stored.kisisel.evler, placidus.kisisel.evler, 'kayıtlı ayar gerçekten uygulanıyor');
    } finally {
      await revokeManual(db, userId, NOW);
    }
    // Premium bitti: kayıt korunur, hesapta Placidus kullanılır (kilitli veri gönderilmez)
    assert.deepEqual((await get('/v1/me/hesaplama-ayarlari')).json(), { evSistemi: 'wholeSign', dugum: 'mean', kullanilanEvSistemi: 'placidus', evSistemiKilitli: true, yoneticilik: 'modern' });
    assert.equal((await get(`/v1/profiles/${me}/chart`)).json().houses.used, 'placidus');
    assert.equal((await put({ evSistemi: 'placidus', dugum: 'true' })).json().evSistemiKilitli, false);
  });

  it('Burçlar haftalık genel yorum: oturumsuz ve ücretsiz; geçersiz burç 400; Günlük notu yalnızca ilgili durumda', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/burclar/taurus/haftalik?date=2026-11-22' });
    assert.equal(r.statusCode, 200);
    const w = r.json();
    assert.deepEqual(w.hafta, { baslangic: '2026-11-16', bitis: '2026-11-22' });
    assert.equal(w.konumlar.length, 4);
    // hafta: uygulama saat dilimindeki bugüne göre (NOW = 21.11.2026 Cumartesi)
    assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/burclar/taurus/haftalik' })).json().hafta, { baslangic: '2026-11-16', bitis: '2026-11-22' });
    assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/burclar/taurus/haftalik?hafta=1' })).json().hafta, { baslangic: '2026-11-23', bitis: '2026-11-29' });
    assert.equal((await app.inject({ method: 'GET', url: '/v1/burclar/taurus/haftalik?hafta=9999' })).statusCode, 400);
    assert.ok(w.olaylar.length > 0 && w.olaylar.every((o: { kaynak: { ev: number } }) => o.kaynak.ev >= 1 && o.kaynak.ev <= 12));
    assert.equal(w.iddialar, undefined, 'iç denetim verisi gönderilmez');
    assert.ok(w.genelOzet.paragraflar.length >= 2, 'haftalık Genel Özet');
    assert.equal((await app.inject({ method: 'GET', url: '/v1/burclar/ejderha/haftalik' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/burclar/leo/haftalik?date=1800-01-01' })).statusCode, 400);
    const note = (await get(`/v1/profiles/${me}/gunluk`)).json().tutarlilikNotu;
    assert.ok(note === null || /^Genel burç yorumları burcunuzun dönemsel temalarını ele alır/.test(note));
  });

  it('İngilizce sürüm: timeZone verilirse "bugün" ve gün sınırları o saat diliminde; verilmezse uygulama saat dilimi; geçersiz 400', async () => {
    // NOW = 21.11.2026 10:00 UTC → Kiritimati (UTC+14) 22.11 Pazar, Pago Pago (UTC-11) 20.11 Cuma
    const ki = (await get(`/v1/profiles/${me}/gunluk?timeZone=Pacific/Kiritimati`)).json();
    assert.deepEqual([ki.tarih, ki.saatDilimi], ['2026-11-22', 'Pacific/Kiritimati'], 'ücretsizde de kendi bugünü');
    const ist = (await get(`/v1/profiles/${me}/gunluk`)).json();
    assert.deepEqual([ist.tarih, ist.saatDilimi], ['2026-11-21', 'Europe/Istanbul']);
    assert.equal((await get(`/v1/profiles/${me}/gunluk?date=2026-11-21&timeZone=Pacific/Kiritimati`)).statusCode, 403, 'orada dün: Premium');
    const pp = (await get(`/v1/profiles/${me}/donem?tur=hafta&timeZone=Pacific/Pago_Pago`)).json();
    assert.deepEqual([pp.bugun, pp.baslangic, pp.simdiki], ['2026-11-20', '2026-11-16', true]);
    const yil = (await get(`/v1/profiles/${me}/donem?tur=yil&timeZone=Pacific/Kiritimati`)).json();
    assert.deepEqual([yil.bugun, yil.yil], ['2026-11-22', 2027]);
    const w = (await app.inject({ method: 'GET', url: '/v1/burclar/taurus/haftalik?hafta=1&timeZone=Pacific/Kiritimati' })).json();
    assert.deepEqual(w.hafta, { baslangic: '2026-11-23', bitis: '2026-11-29' });
    for (const u of [`/v1/profiles/${me}/gunluk?timeZone=Mars/Olympus`, `/v1/profiles/${me}/donem?tur=hafta&timeZone=Mars/Olympus`, `/v1/profiles/${me}/gunluk?timeZone=${'A'.repeat(65)}`]) {
      assert.equal((await get(u)).statusCode, 400, u);
    }
    assert.equal((await app.inject({ method: 'GET', url: '/v1/burclar/taurus/haftalik?timeZone=Mars/Olympus' })).statusCode, 400);
  });

  it('K-012-1: dönem yorumu; ücretsizde yalnız bu haftanın kısa sonucu, başka hafta ve ay 403; Premium tam', async () => {
    const free = (await get(`/v1/profiles/${me}/donem?tur=hafta`)).json();
    assert.deepEqual([free.baslangic, free.bitis, free.simdiki, free.bugun], ['2026-11-16', '2026-11-22', true, '2026-11-21']);
    assert.ok(free.sade.sonuc && free.sade.ornek);
    assert.deepEqual(free.kilitli, ['alanlar', 'gunler', 'ayrinti']);
    for (const k of ['alanlar', 'gunler', 'ayrinti', 'suren', 'haftalar']) assert.equal(free[k], undefined, `Premium sızıntısı: ${k}`);
    assert.equal((await get(`/v1/profiles/${me}/donem?tur=hafta&date=2026-11-18`)).statusCode, 200, 'aynı hafta');
    for (const q of ['tur=hafta&date=2026-11-23', 'tur=ay']) {
      const r = await get(`/v1/profiles/${me}/donem?${q}`);
      assert.equal(r.statusCode, 403); assert.equal(r.json().error, 'PREMIUM_REQUIRED');
    }
    for (const q of ['', 'tur=asir', 'tur=ay&x=1']) assert.equal((await get(`/v1/profiles/${me}/donem?${q}`)).statusCode, 400, q);
    assert.equal((await get(`/v1/profiles/${me}/donem?tur=ay&date=3500-01-01`)).statusCode, 422, 'aralık dışı yıl');
    await grantManual(db, userId, 30, NOW);
    try {
      const w = (await get(`/v1/profiles/${me}/donem?tur=hafta&date=2026-11-23`)).json();
      assert.deepEqual(w.kilitli, []); assert.equal(w.simdiki, false); assert.ok(w.alanlar.ask && Array.isArray(w.gunler) && Array.isArray(w.ayrinti));
      const m = (await get(`/v1/profiles/${me}/donem?tur=ay`)).json();
      assert.deepEqual([m.baslangic, m.bitis], ['2026-11-01', '2026-11-30']); assert.ok(m.haftalar.length >= 4);
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('K-RA-7: yıl yorumu; ücretsizde öne çıkan yılın kısa sonucu ve gökyüzü tarihleri, kalanı ve başka yıl Premium', async () => {
    const f = (await get(`/v1/profiles/${me}/donem?tur=yil`)).json();
    assert.deepEqual([f.yil, f.baslangic, f.bitis, f.simdiki], [2027, '2027-01-01', '2027-12-31', false]);
    assert.ok(f.sade.sonuc && f.sade.ornek && f.gokyuzu.length >= 4);
    assert.deepEqual(f.kilitli, ['alanlar', 'aylar', 'ayrinti']);
    for (const k of ['alanlar', 'aylar', 'ayrinti']) assert.equal(f[k], undefined, `Premium sızıntısı: ${k}`);
    const r = await get(`/v1/profiles/${me}/donem?tur=yil&date=2026-01-01`);
    assert.equal(r.statusCode, 403); assert.equal(r.json().error, 'PREMIUM_REQUIRED');
    await grantManual(db, userId, 30, NOW);
    try {
      const y = (await get(`/v1/profiles/${me}/donem?tur=yil&date=2026-01-01`)).json();
      assert.deepEqual([y.yil, y.simdiki, y.aylar.length, y.kilitli.length], [2026, true, 12, 0]);
      assert.ok(y.alanlar.ask.metin && Array.isArray(y.ayrinti));
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('K-456: Ay dönüşü, Davison ve şehir haritası; ücretsizde yalnız kısa sonuç, kalanı Premium; saatsiz profilde 422', async () => {
    const ay = `/v1/profiles/${me}/ay-donusu`, sehir = `/v1/profiles/${me}/sehir-haritasi`, dav = `/v1/davison?a=${me}&b=${partner}`;
    const anahtar = async (u: string) => Object.keys((await get(u)).json()).sort();
    const f = (await get(ay)).json();
    assert.ok(f.baslangic <= '2026-11-21' && '2026-11-21' < f.sonraki && f.simdiki && f.sade.sonuc && f.sade.ornek);
    assert.deepEqual(await anahtar(ay), ['baslangic', 'kilitli', 'saatYaklasik', 'sade', 'simdiki', 'sonraki', 'surum']);
    assert.deepEqual(await anahtar(dav), ['kilitli', 'not', 'saatBiliniyor', 'sade']);
    assert.deepEqual(await anahtar(sehir), ['dogum', 'etkiKm', 'kilitli', 'saatYaklasik', 'surum']);
    for (const u of [`${ay}?date=${f.sonraki}`, `${sehir}?latitude=52.5&longitude=13.4`]) assert.equal((await get(u)).statusCode, 403, u);
    for (const u of [`${ay}?date=x`, `${sehir}?latitude=52.5`, `${sehir}?latitude=95&longitude=1`, '/v1/davison']) assert.equal((await get(u)).statusCode, 400, u);
    assert.equal((await get(`/v1/davison?a=${me}&b=${me}`)).statusCode, 422);
    await grantManual(db, userId, 30, NOW);
    try {
      const n = (await get(`${ay}?date=${f.sonraki}`)).json();
      assert.equal(n.baslangic, f.sonraki); assert.equal(n.simdiki, false); assert.ok(n.harita.houses && Array.isArray(n.gezegenler) && Array.isArray(n.duygular)); assert.deepEqual(n.kilitli, []);
      const d = (await get(dav)).json();
      assert.ok(d.harita.houses); assert.equal(d.bolumler.length, 3); assert.deepEqual(d.sade, (await get(dav)).json().sade);
      const s = (await get(sehir)).json();
      assert.equal(s.cizgiler.length, 10); assert.equal(s.sehirler.length, 10); assert.equal(s.ikamet, null);
      assert.ok((await get(`${sehir}?latitude=52.5&longitude=13.4`)).json().sehir.sade.sonuc);
      const saatsiz = (await post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label: 'Saatsiz', birthDate: '04.04.1991', birthTimeAccuracy: 'unknown', ...ISTANBUL })).json().id;
      await approveRelatedProfiles(db);
      for (const m of ['ay-donusu', 'sehir-haritasi']) { const r = await get(`/v1/profiles/${saatsiz}/${m}`); assert.equal(r.statusCode, 422); assert.equal(r.json().error, 'BIRTH_TIME_REQUIRED'); }
      const eksik = (await get(`/v1/davison?a=${me}&b=${saatsiz}`)).json();
      assert.equal(eksik.saatBiliniyor, false); assert.match(eksik.not, /doğum saati/); assert.deepEqual(eksik.bolumler, []);
      assert.equal(d.not, null);
      assert.equal(typeof (await get(`/v1/profiles/${saatsiz}/chart`)).json().gunIciBurcDegisimi.moon, 'boolean');
      assert.equal((await get(`/v1/profiles/${me}/chart`)).json().gunIciBurcDegisimi, null);
      assert.equal((await app.inject({ method: 'DELETE', url: `/v1/profiles/${saatsiz}`, headers: { authorization: `Bearer ${token}` } })).statusCode, 204);
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('K-AK: astrokartografi; ücretsizde yalnız dört gezegenin verisi, Premium 10; şehir sorgusu kabul edilmez; saatsiz 422', async () => {
    const yol = `/v1/profiles/${me}/astrokartografi`, f = (await get(yol)).json();
    assert.deepEqual(f.hatlar.map((h: { gezegen: string }) => h.gezegen), ['sun', 'moon', 'venus', 'jupiter']);
    assert.deepEqual(Object.keys(f.metinler.gezegen), ['sun', 'moon', 'venus', 'jupiter']); assert.equal(f.kilitli.length, 6);
    assert.deepEqual(Object.keys(f.metinler.hat.sun.mc), ['genel']); assert.equal(f.metinler.alan, undefined); assert.equal(f.metinler.denge, undefined);
    assert.equal((await post(`/v1/profiles/${me}/relokasyon`, { latitude: 52.52, longitude: 13.4 })).statusCode, 403);
    assert.equal((await get(`${yol}?latitude=52.5&longitude=13.4`)).statusCode, 400);
    await grantManual(db, userId, 30, NOW);
    try {
      const p = (await get(yol)).json();
      assert.equal(p.hatlar.length, 10); assert.deepEqual(p.kilitli, []); assert.equal(p.saatYaklasik, false);
      assert.deepEqual(p.hatlar.find((h: { gezegen: string }) => h.gezegen === 'sun'), f.hatlar[0]);
      assert.deepEqual(Object.keys(p.metinler.hat.mars.dsc), ['genel', 'destek', 'dikkat']); assert.equal(Object.keys(p.metinler.alan).length, 6);
      // Relokasyon: an aynı; doğum yerinde harita değişmez, başka yerde gezegen konumları aynı kalır, Yükselen değişir
      const natal = (await get(`/v1/profiles/${me}/chart`)).json(), ayni = (await post(`/v1/profiles/${me}/relokasyon`, { latitude: ISTANBUL.latitude, longitude: ISTANBUL.longitude })).json(), ny = (await post(`/v1/profiles/${me}/relokasyon`, { latitude: 40.71, longitude: -74.01 })).json();
      assert.equal(ayni.harita.angles.ascendant.longitude, ayni.yukselen.dogum.longitude); assert.ok(ayni.ayni);
      assert.equal(ny.utc, natal.utc ?? ny.utc); assert.equal(ny.harita.bodies[0].longitude, ayni.harita.bodies[0].longitude);
      assert.notEqual(Math.round(ny.yukselen.yeni.longitude), Math.round(ny.yukselen.dogum.longitude)); assert.ok(ny.gezegenler.some((x: { metin: string | null }) => x.metin));
      assert.equal((await post(`/v1/profiles/${me}/relokasyon`, { latitude: 120, longitude: 0 })).statusCode, 400);
      const saatsiz = (await post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label: 'Saatsiz', birthDate: '04.04.1991', birthTimeAccuracy: 'unknown', ...ISTANBUL })).json().id;
      await approveRelatedProfiles(db);
      const r = await get(`/v1/profiles/${saatsiz}/astrokartografi`);
      assert.equal(r.statusCode, 422); assert.equal(r.json().error, 'BIRTH_TIME_REQUIRED');
      assert.equal((await app.inject({ method: 'DELETE', url: `/v1/profiles/${saatsiz}`, headers: { authorization: `Bearer ${token}` } })).statusCode, 204);
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('K38/K110: günlük kişisel yorum; ücretsizde bugün özet + kişisel, aşk, kariyer-para; başka gün 403; Premium tam; gökyüzü olaylarında açıklama', async () => {
    const free = (await get(`/v1/profiles/${me}/gunluk`)).json();
    assert.equal(free.tarih, '2026-11-21');
    // Günlük astroloji geliştirme (25.11.2026): bütün günü tarayan gösterge paketi; öğle yalnız özet gösterimi
    assert.equal(free.surum.motor, 'gunluk-motor-2');
    assert.equal(typeof free.ozet, 'string');
    // Orb politikası sürümü teknik alanda (surum.orb); kullanıcıya gösterilen açıklama iç kodu içermez (burç denetimi 06.12.2026)
    assert.ok(typeof free.orbPolitikasi === 'string' && !/gunluk-orb-1/.test(free.orbPolitikasi) && free.surum.orb === 'gunluk-orb-1');
    // K110 (29.11.2026): ücretsizde bugün için üç menü açık, üçü kilitli
    assert.deepEqual(free.kilitli, ['duygusal', 'etkiler', 'zamanAkisi']);
    for (const k of free.kilitli) assert.equal(free[k], undefined);
    assert.ok(free.kisisel && free.ask && free.kariyerPara.kariyer && free.kariyerPara.para, 'ücretsiz bugün: kişisel, aşk, kariyer-para');
    assert.equal(free.genelOzet, undefined, 'Genel Özet ücretsiz yanıtta yok (Premium sızıntısı yok)');
    const other = await get(`/v1/profiles/${me}/gunluk?date=2026-11-25`);
    assert.equal(other.statusCode, 403);
    assert.equal(other.json().error, 'PREMIUM_REQUIRED');
    const sky = (await app.inject({ method: 'GET', url: '/v1/sky?date=2026-11-21' })).json();
    for (const e of sky.events) assert.ok(typeof e.aciklama === 'string' && e.aciklama.length > 40, e.kind);
    await grantManual(db, userId, 30, NOW);
    try {
      const full = (await get(`/v1/profiles/${me}/gunluk?date=2026-11-25&node=mean`)).json();
      assert.deepEqual(full.kilitli, []);
      assert.ok(full.kisisel && full.ask && full.kariyerPara.kariyer && full.kariyerPara.para && full.duygusal && Array.isArray(full.etkiler.baskin));
      assert.equal(full.zamanAkisi.bloklar.length, 5, 'Günün Zaman Akışı: beş dilim');
      assert.match(full.duygusal.ayAkisi.metin, /burcu|burcunda/, 'Ay akışı');
      assert.ok(!/[Bb]ugün/.test(full.ozet), 'seçilen gün bugün değilse "bugün" denmez');
      // Genel Özet: menü başına (tek göstergeli menüde null); başka gün "bugün" demez, rakam yok
      assert.ok(full.genelOzet && 'kisisel' in full.genelOzet && 'etkiler' in full.genelOzet);
      for (const g of Object.values(full.genelOzet) as Array<{ paragraflar: string[] } | null>) {
        if (g) assert.ok(!/(^|\s)bugün(\s|[.,;])|\d{4}/i.test(g.paragraflar.join(' ')), g.paragraflar.join(' '));
      }
    } finally {
      await revokeManual(db, userId, NOW);
    }
  });

  it('K104: ücretsizde toplam 5 profil (kişisel + 4); Premium bitince mevcut profiller korunur', async () => {
    const add = (label: string) => post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label, birthDate: '01.01.1985' });
    // Kurulumda: "Ben" + "Eşim" = 2
    assert.equal((await add('Annem')).statusCode, 201);
    assert.equal((await add('Babam')).statusCode, 201);
    assert.equal((await add('Kardeşim')).statusCode, 201);
    const sixth = await add('Kuzenim');
    assert.equal(sixth.statusCode, 409);
    assert.equal(sixth.json().error, 'PROFILE_LIMIT_REACHED');
    assert.match(sixth.json().message, /en fazla 5 doğum profili/);
    const list = (await get('/v1/profiles')).json();
    assert.equal(list.profiles.length, 5);
    assert.equal(list.kapasite.limit, 5);
    await grantManual(db, userId, 30, NOW); // sonraki test Premium ile devam eder
  });

  it('Premium: aynı uç noktalar tam veri döner; hak geri alınınca yine kilitlenir', async () => {
    assert.equal((await get('/v1/me')).json().premium, true);
    const chart = (await get(`/v1/profiles/${me}/chart`)).json();
    assert.ok(chart.aspects.length > 0);
    assert.deepEqual(chart.kilitli, []);
    assert.equal((await get(`/v1/profiles/${me}/chart/yorum?derinlik=ayrintili`)).statusCode, 200);
    assert.equal((await get(`/v1/profiles/${me}/transits/timeline?from=2026-11-21&to=2026-12-21`)).statusCode, 200);
    const syn = (await get(`/v1/synastry?a=${me}&b=${partner}`)).json();
    assert.ok(syn.okuma?.menuler.genel);
    assert.ok(syn.aInBHouses);
    const komp = (await get(`/v1/composite?a=${me}&b=${partner}`)).json();
    assert.ok(komp.harita.houses && komp.saatBiliniyor);
    assert.ok(komp.okuma.bolumler.some((x: { baslik?: string }) => x.baslik?.startsWith('Kompozit Güneş · ')));
    assert.equal((await get(`/v1/composite?a=${me}&b=${me}`)).statusCode, 422);
    assert.ok((await get(`/v1/profiles/${me}/solar-return?year=2026`)).json().chart);
    assert.equal(typeof (await get(`/v1/profiles/${me}/numerology/cycles`)).json().yil.sonuc.deger, 'number');
    await revokeManual(db, userId, NOW);
    assert.deepEqual((await get(`/v1/profiles/${me}/chart`)).json().aspects, []);
    // K104: Premium bitince profiller silinmez; ücretsiz sınırda (5) yenisi eklenemez
    assert.equal((await get('/v1/profiles')).json().profiles.length, 5);
    const sixth = await post('/v1/profiles', { subject: 'other', declarationVersion: 'v1', label: 'Kuzen', birthDate: '01.01.1995' });
    assert.equal(sixth.statusCode, 409);
    assert.equal(sixth.json().error, 'PROFILE_LIMIT_REACHED');
  });
});
