import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { analyzeQuestion } from './nlu/analyze.ts';
import { loadRuneLibrary, loadTarotLibrary } from './content/tarot.ts';
import { resolveAnalysis } from './routes.ts';

describe('Tarot uç noktaları', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let token = '';
  const NOW = new Date('2026-11-21T10:00:00Z');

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
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'tarot@x.co', email: 'tarot@x.co', emailVerified: true });
    token = await createSession(db, u.userId, NOW, 30);
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  const post = (url: string, payload: unknown, auth = true) =>
    app.inject({ method: 'POST', url, payload: payload as object, headers: auth ? { authorization: `Bearer ${token}` } : {} });

  it('açılım: sunucu kart çeker ve yorumlar; soru metni yanıtta yok', async () => {
    const q = 'Eşim Mehmet ile barışmak istiyorum, ne yapmalıyım?';
    const res = await post('/v1/tarot/acilim', { soru: q, acilim: 'uc' });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.equal(body.analiz.durum, 'tamam');
    assert.equal(body.yorum.kartlar.length, 3);
    assert.ok(body.yorum.bolumler.length >= 5);
    assert.ok(!res.body.toLocaleLowerCase('tr-TR').includes('mehmet'));
    assert.match(body.surum.icerik, /^[0-9a-f]{12}$/);
  });

  it('kriz, engelli konu ve anlaşılamayan soru: yorum yerine mesaj', async () => {
    const crisis = (await post('/v1/tarot/acilim', { soru: 'artık yaşamak istemiyorum', acilim: 'uc' })).json();
    assert.equal(crisis.analiz.durum, 'destek');
    assert.match(crisis.mesaj, /112/);
    assert.equal(crisis.yorum, undefined);
    const blocked = (await post('/v1/tarot/acilim', { soru: 'Ameliyatım başarılı geçecek mi?', acilim: 'tek' })).json();
    assert.equal(blocked.analiz.durum, 'yonlendirme');
    assert.equal(blocked.analiz.engelliKonu, 'saglik');
    const unclear = (await post('/v1/tarot/acilim', { soru: 'asdf qwer', acilim: 'tek' })).json();
    assert.equal(unclear.analiz.durum, 'aciklama');
    assert.ok(unclear.konuSecenekleri.includes('kariyer'));
  });

  it('tarot soru düzeltmesi (05.12.2026): gelecek, zamanlama ve başkasının düşüncesi soruları yorumlanır; özet soruya bağlanır, zaman ve kesinlik yok', async () => {
    const TIME = /(?<!\p{L})(ne zaman|\d+\s*(gün|hafta|ay|yıl)|haftaya|seneye|gelecek (hafta|ay|yıl)|önümüzdeki (gün|hafta|ay|yıl|süreç)|ileride|yakında)(?!\p{L})/iu;
    const CERT = /(?<!\p{L})(kesinlikle|mutlaka|kaçınılmaz|kesin olarak|garanti)/iu;
    for (const [soru, acilim, pattern] of [
      ['Bu yıl evlenecek miyim?', 'uc', /sonu[çc]|gelişme/u],
      ['Eski sevgilim ne düşünüyor?', 'tek', /bilemez|duygularına|iç dünya|zihnini/u],
      ['Ne zaman iş bulacağım?', 'uc', /zaman/iu],
      ['Sevgilimle ne zaman barışacağım?', 'tek', /zaman/iu],
    ] as const) {
      const r = (await post('/v1/tarot/acilim', { soru, acilim })).json();
      assert.equal(r.analiz.durum, 'tamam', soru);
      assert.ok(r.yorum, soru);
      // Ayrıntılı okumada Genel Özet soruya bağlanır; kısa okuma soruya cevapla açılır (kullanıcı kararı 06.12.2026)
      const ozet = r.yorum.ayrinti.genelOzet.paragraflar.join(' ');
      assert.match(ozet.split(/(?<=[.!?])\s+/u)[0], pattern, `${soru}: ${ozet}`);
      assert.equal(r.yorum.bolumler[0].tur, 'cevap', soru);
      assert.equal(r.yorum.genelOzet, undefined, 'eski sürüm uzun özeti göstermez');
      const cevap = r.yorum.bolumler[0].metin as string;
      if (/düşünüyor/u.test(soru)) assert.match(cevap, /bilemez|okunamaz/u, cevap);
      if (/ne zaman/iu.test(soru)) assert.match(cevap, /zamanlama (göstermez|bildirmez)/u, cevap);
      const all = [...r.yorum.bolumler, ...r.yorum.ayrinti.bolumler];
      const body = all.filter((b: { tur: string }) => b.tur !== 'kapanis').map((b: { metin: string }) => b.metin).join(' ') + ' ' + ozet;
      assert.ok(!TIME.test(body.replace(/zamanlama (göstermez|bildirmez|sorusu|göstermediği)|zamanlamayı merak|Zamanlama (kartlarla|runelerle) belirlenemez|bir zamana dönük|bir zaman belirtmek yerine|zamanlamaya dönük/giu, '')), `${soru}: ${body.match(TIME)?.[0]}`);
      assert.ok(!CERT.test(body), `${soru}: ${body.match(CERT)?.[0]}`);
      assert.ok(!r.mesaj, soru);
    }
    const given = (await post('/v1/tarot/yorumla', { soru: 'Barışacak mıyız?', acilim: 'tek', kartlar: [{ id: 'yildiz', ters: false }] })).json();
    assert.ok(given.yorum);
  });

  it('konu seçilerek (sorusuz) açılım', async () => {
    const res = await post('/v1/tarot/acilim', { konu: 'kariyer', acilim: 'tek' });
    assert.equal(res.json().yorum.alan, 'kariyer');
    assert.equal((await post('/v1/tarot/acilim', { acilim: 'tek' })).statusCode, 400);
  });

  it('yorumla: aynı kartlar → aynı yorum; geçersiz kartlar reddedilir', async () => {
    const payload = { soru: 'İşimden istifa etmeli miyim?', acilim: 'uc', kartlar: [{ id: 'deli', ters: false }, { id: 'ay', ters: true }, { id: 'gunes', ters: false }] };
    const a = (await post('/v1/tarot/yorumla', payload)).json();
    const b = (await post('/v1/tarot/yorumla', payload)).json();
    assert.deepEqual(a, b);
    assert.equal(a.analiz.soruTuru, 'karar');
    assert.equal((await post('/v1/tarot/yorumla', { ...payload, kartlar: [{ id: 'deli', ters: false }] })).statusCode, 422);
    assert.equal((await post('/v1/tarot/yorumla', { ...payload, kartlar: [{ id: 'deli', ters: false }, { id: 'deli', ters: true }, { id: 'ay', ters: false }] })).statusCode, 422);
    assert.equal((await post('/v1/tarot/yorumla', { ...payload, kartlar: [{ id: 'yok', ters: false }, { id: 'ay', ters: true }, { id: 'gunes', ters: false }] })).statusCode, 422);
  });

  it('oturum gerekir; geçersiz gövde reddedilir; soru 500 karakteri aşamaz', async () => {
    assert.equal((await post('/v1/tarot/acilim', { soru: 'Barışacak mıyız?', acilim: 'uc' }, false)).statusCode, 401);
    assert.equal((await post('/v1/tarot/acilim', { soru: 'Barışacak mıyız?', acilim: 'kelt' })).statusCode, 422); // bilinmeyen açılım (K29)
    assert.equal((await post('/v1/tarot/acilim', { soru: 'Barışacak mıyız?', acilim: 'Kelt Haçı' })).statusCode, 400);
    assert.equal((await post('/v1/tarot/acilim', { soru: 'x'.repeat(501), acilim: 'tek' })).statusCode, 400);
    assert.equal((await post('/v1/tarot/acilim', { soru: 'Barışacak mıyız?', acilim: 'tek', fazla: 1 })).statusCode, 400);
  });

  it('K29: açılım listesi; tek ve üç kart ücretsiz, diğerleri Premium (sunucuda denetlenir)', async () => {
    const list = (await app.inject({ method: 'GET', url: '/v1/tarot/acilimlar' })).json();
    const ids = list.acilimlar.map((s: { id: string }) => s.id);
    for (const id of ['tek', 'uc', 'kelt-haci', 'at-nali', 'karar', 'iliski', 'astrolojik']) assert.ok(ids.includes(id), id);
    for (const s of list.acilimlar as Array<{ id: string; premium: boolean; kartSayisi: number; pozisyonlar: Array<{ ad: string; aciklama: string }> }>) {
      assert.equal(s.premium, !['tek', 'uc'].includes(s.id), s.id);
      assert.equal(s.pozisyonlar.length, s.kartSayisi);
      for (const p of s.pozisyonlar) assert.ok(p.ad && p.aciklama.length >= 10);
    }
    const q = 'İşimden istifa etmeli miyim?';
    // Ücretsiz kullanıcı: Premium açılım 403, kart çekilmez; ücretsiz açılımlar çalışır.
    const locked = await post('/v1/tarot/acilim', { soru: q, acilim: 'kelt-haci' });
    assert.equal(locked.statusCode, 403);
    assert.equal(locked.json().error, 'PREMIUM_REQUIRED');
    assert.equal(locked.json().yorum, undefined);
    const lockedOwn = await post('/v1/tarot/yorumla', { soru: q, acilim: 'durum-engel-oneri', kartlar: [{ id: 'deli', ters: false }, { id: 'ay', ters: false }, { id: 'gunes', ters: true }] });
    assert.equal(lockedOwn.statusCode, 403);
    // Kriz mesajı plandan bağımsız gösterilir.
    const crisis = (await post('/v1/tarot/acilim', { soru: 'artık yaşamak istemiyorum', acilim: 'kelt-haci' })).json();
    assert.equal(crisis.analiz.durum, 'destek');
    // /yorumla: kart sayısı yanlış olsa da kriz mesajı önce gelir (Codex incelemesi bulgusu).
    const crisisOwn = await post('/v1/tarot/yorumla', { soru: 'artık yaşamak istemiyorum', acilim: 'kelt-haci', kartlar: [{ id: 'deli', ters: false }] });
    assert.equal(crisisOwn.statusCode, 200);
    assert.equal(crisisOwn.json().analiz.durum, 'destek');
    assert.equal((await post('/v1/tarot/acilim', { soru: q, acilim: 'yok-boyle' })).statusCode, 422);
    const free = await post('/v1/tarot/acilim', { soru: q, acilim: 'uc' });
    assert.equal(free.statusCode, 200);
    // §26: PDF hakkı sunucuda; ücretsiz kullanıcıda false
    assert.equal(free.json().pdf, false);
    // Premium kullanıcı: bütün açılımlar; kart sayısı ve pozisyon adları açılımla aynı.
    const pu = await findOrCreateUser(db, { provider: 'email', subject: 'tarot-premium@x.co', email: 'tarot-premium@x.co', emailVerified: true });
    await grantManual(db, pu.userId, 30, NOW);
    const ptoken = await createSession(db, pu.userId, NOW, 30);
    // Ruh kartı açılımı doğum profili ister (kurgusal tarih); diğer açılımlar profil alanını yok sayar.
    const profil = (await app.inject({ method: 'POST', url: '/v1/profiles', payload: { subject: 'self', label: 'Ben', birthDate: '28.07.1979', birthTimeAccuracy: 'unknown', latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' }, headers: { authorization: `Bearer ${ptoken}` } })).json().id;
    for (const s of list.acilimlar as Array<{ id: string; ad: string; kartSayisi: number; pozisyonlar: Array<{ ad: string }> }>) {
      const res = await app.inject({ method: 'POST', url: '/v1/tarot/acilim', payload: { soru: q, acilim: s.id, profil }, headers: { authorization: `Bearer ${ptoken}` } });
      assert.equal(res.statusCode, 200, `${s.id}: ${res.body}`);
      const y = res.json().yorum;
      assert.equal(res.json().pdf, true, `${s.id}: Premium kullanıcıda PDF hakkı`);
      assert.equal(y.acilim, s.id);
      assert.equal(y.acilimAd, s.ad);
      assert.equal(y.kartlar.length, s.kartSayisi);
      // Karar açılımı, soruda iki seçenek yoksa nötr etken adlarıyla gösterilir (tek seferde düzeltme madde 5)
      const notr = s.id === 'karar' && !analyzeQuestion(q).ikiSecenek;
      const NOTR = ['Durum', 'Birinci etken', 'İkinci etken', 'Birinci etkenin gidişi', 'İkinci etkenin gidişi'];
      assert.deepEqual(y.kartlar.map((k: { pozisyonAd: string }) => k.pozisyonAd), notr ? NOTR : s.pozisyonlar.map((p) => p.ad));
    }
    const twelve = (await app.inject({ method: 'GET', url: '/v1/tarot/kartlar' })).json().kartlar.slice(0, 12).map((k: { id: string }) => ({ id: k.id, ters: false }));
    const own = await app.inject({ method: 'POST', url: '/v1/tarot/yorumla', payload: { soru: q, acilim: 'astrolojik', kartlar: twelve }, headers: { authorization: `Bearer ${ptoken}` } });
    assert.equal(own.statusCode, 200, own.body);
  });

  it('Ruh kartı açılımı (talimat §12–§13): ruh kartı profilden, düz ve ortada; diğerleri Büyük Arkana; doğum tarihi yanıtta yok', async () => {
    const pu = await findOrCreateUser(db, { provider: 'email', subject: 'tarot-ruh@x.co', email: 'tarot-ruh@x.co', emailVerified: true });
    await grantManual(db, pu.userId, 30, NOW);
    const t = await createSession(db, pu.userId, NOW, 30);
    const h = { authorization: `Bearer ${t}` };
    // Kurgusal tarih: 2+8+0+7+1+9+7+9 = 43 → 7 (Savaş Arabası); gün 28 → 10 (Kader Çarkı), altta Büyücü ve Deli.
    const profil = (await app.inject({ method: 'POST', url: '/v1/profiles', payload: { subject: 'self', label: 'Ben', birthDate: '28.07.1979', birthTimeAccuracy: 'unknown', latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' }, headers: h })).json().id;
    const q = 'Hayatımdaki bu dönemi nasıl değerlendirmeliyim?';
    for (let i = 0; i < 20; i++) {
      const res = await app.inject({ method: 'POST', url: '/v1/tarot/acilim', payload: { soru: q, acilim: 'ruh-karti', profil }, headers: h });
      assert.equal(res.statusCode, 200, res.body);
      const { yorum } = res.json();
      assert.deepEqual([yorum.kartlar[0].id, yorum.kartlar[0].ters], ['savas-arabasi', false]);
      assert.equal(yorum.kartlar.length, 6);
      const lib = loadTarotLibrary();
      for (const k of yorum.kartlar) assert.equal(lib.byId.get(k.id)!.arkana, 'buyuk', k.id);
      assert.equal(new Set(yorum.kartlar.map((k: { id: string }) => k.id)).size, 6);
      assert.deepEqual(yorum.ruhKarti, { kart: 'savas-arabasi', ad: lib.byId.get('savas-arabasi')!.ad, numara: 7 });
      assert.equal(yorum.kisilikKarti.kart, 'kader-carki');
      assert.ok(!/1979|28\.07|07\.1979/.test(res.body), 'doğum tarihi yanıtta yok');
    }
    // Profil yok → 422; başkasının profili → 404; ücretsiz kullanıcı → 403
    assert.equal((await app.inject({ method: 'POST', url: '/v1/tarot/acilim', payload: { soru: q, acilim: 'ruh-karti' }, headers: h })).json().error, 'PROFILE_REQUIRED');
    assert.equal((await app.inject({ method: 'POST', url: '/v1/tarot/acilim', payload: { soru: q, acilim: 'ruh-karti', profil }, headers: { authorization: `Bearer ${token}` } })).statusCode, 403);
    // Kendi kartlarıyla: ilk kart ruh kartı (düz) olmalı, diğerleri Büyük Arkana
    const good = [{ id: 'savas-arabasi', ters: false }, { id: 'ay', ters: true }, { id: 'gunes', ters: false }, { id: 'dunya', ters: false }, { id: 'guc', ters: false }, { id: 'adalet', ters: false }];
    const ok = await app.inject({ method: 'POST', url: '/v1/tarot/yorumla', payload: { soru: q, acilim: 'ruh-karti', profil, kartlar: good }, headers: h });
    assert.equal(ok.statusCode, 200, ok.body);
    const again = await app.inject({ method: 'POST', url: '/v1/tarot/yorumla', payload: { soru: q, acilim: 'ruh-karti', profil, kartlar: good }, headers: h });
    assert.deepEqual(again.json().yorum.bolumler, ok.json().yorum.bolumler);
    for (const bad of [[{ id: 'ay', ters: false }, ...good.slice(1, 5), { id: 'savas-arabasi', ters: false }], [{ id: 'savas-arabasi', ters: true }, ...good.slice(1)], [...good.slice(0, 5), { id: 'kupalar-01', ters: false }]]) {
      const r = await app.inject({ method: 'POST', url: '/v1/tarot/yorumla', payload: { soru: q, acilim: 'ruh-karti', profil, kartlar: bad }, headers: h });
      assert.equal(r.statusCode, 422, r.body);
    }
  });

  it('kart kütüphanesi oturumsuz; tek kart ayrıntısı', async () => {
    const list = (await app.inject({ method: 'GET', url: '/v1/tarot/kartlar' })).json();
    assert.ok(list.kartlar.length >= 22);
    const card = await app.inject({ method: 'GET', url: '/v1/tarot/kartlar/buyucu' });
    assert.equal(card.json().kart.ad, 'Büyücü');
    assert.equal(card.json().kart.kaynak, undefined);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/tarot/kartlar/yok' })).statusCode, 404);
  });
});

describe('Rune uç noktaları', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let token = '';
  let pToken = '';
  const NOW = new Date('2026-11-21T10:00:00Z');
  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30,
        emailSender: { sendLoginCode: async () => {} },
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });
    await app.ready();
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'rune@x.co', email: 'rune@x.co', emailVerified: true });
    token = await createSession(db, u.userId, NOW, 30);    // K107: yalnız günlük iki açılım ücretsiz; diğer açılımların içerik testleri Premium hesapla
    const pu = await findOrCreateUser(db, { provider: 'email', subject: 'rune-p@x.co', email: 'rune-p@x.co', emailVerified: true });
    await grantManual(db, pu.userId, 30, NOW);
    pToken = await createSession(db, pu.userId, NOW, 30);
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });
  const postP = (url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as object, headers: { authorization: `Bearer ${pToken}` } });

  it('K36: bütün hazır sorular yorumlanabilir (çözümleyici + açılım alanı); kriz yine yorumlanmaz, gelecek sorusu yorumlanır', () => {
    const bad: string[] = [];
    for (const lib of [loadTarotLibrary(), loadRuneLibrary()]) {
      for (const d of lib.spreads) for (const q of d.sorular ?? []) if (resolveAnalysis(analyzeQuestion(q), d).status !== 'tamam') bad.push(`${d.id}: ${q}`);
    }
    assert.deepEqual(bad, []);
    const d = loadRuneLibrary().spreadById.get('ask-hayatim')!;
    assert.equal(resolveAnalysis(analyzeQuestion('artık yaşamak istemiyorum'), d).status, 'destek');
    assert.equal(resolveAnalysis(analyzeQuestion('Eski sevgilim geri dönecek mi?'), d).status, 'tamam'); // 05.12.2026: gelecek sorusu yorumlanır
  });

  it('K36/K107: rune açılımları; 11 kategori, ücretsiz yalnız günlük iki açılım; Günün Rune\'u aynı gün aynı; Tek Soruluk Rune eğilimi', async () => {
    const list = (await app.inject({ method: 'GET', url: '/v1/rune/acilimlar' })).json();
    assert.equal(list.kategoriler.length, 11);
    assert.equal(list.acilimlar.length, 63);
    assert.deepEqual(list.acilimlar.filter((x: { premium: boolean }) => !x.premium).map((x: { id: string }) => x.id).sort(), ['gunun-enerjisi', 'gunun-runu']); // K107
    for (const x of list.acilimlar as Array<{ kategori: string | null; sorular: string[]; duzen: number[][] | null; kartSayisi: number }>) {
      assert.ok(x.kategori && x.sorular.length >= 2);
      if (x.duzen) assert.equal(x.duzen.length, x.kartSayisi);
    }
    const day1 = (await post('/v1/rune/acilim', { konu: 'genel', acilim: 'gunun-runu' })).json();
    const day2 = (await post('/v1/rune/acilim', { konu: 'genel', acilim: 'gunun-runu' })).json();
    assert.deepEqual(day1.yorum.kartlar, day2.yorum.kartlar, 'aynı gün aynı rune');
    // İngilizce sürüm: "aynı gün" cihazın saat dilimine göre; aynı takvim günü → aynı rune; geçersiz saat dilimi 400
    const dayTz = (await post('/v1/rune/acilim', { konu: 'genel', acilim: 'gunun-runu', timeZone: 'Europe/Istanbul' })).json();
    assert.deepEqual(dayTz.yorum.kartlar, day1.yorum.kartlar);
    assert.equal((await post('/v1/rune/acilim', { konu: 'genel', acilim: 'gunun-runu', timeZone: 'Mars/Olympus' })).statusCode, 400);
    const yn = (await postP('/v1/rune/acilim', { soru: 'Bu adımı atarken hangi koşulları göz önünde bulundurmalıyım?', acilim: 'tek' })).json();
    assert.match(yn.yorum.ayrinti.bolumler.find((b: { tur: string }) => b.tur === 'egilim').metin, /^Sembolik eğilim: (Destekleyen|Koşullara bağlı|Temkin öneren) tema..*cevabı veya olasılık değildir/);
    assert.equal((await post('/v1/rune/acilim', { konu: 'genel', acilim: 'ask-hayatim' })).statusCode, 403, 'K107: ücretsizde yalnız günlük açılımlar');
    const ask = (await postP('/v1/rune/acilim', { konu: 'genel', acilim: 'ask-hayatim' })).json();
    assert.equal(ask.yorum.alan, 'ask', 'soru genel ise açılımın alanı');
    assert.match(ask.yorum.bolumler.find((b: { tur: string }) => b.tur === 'kart').metin, /^Aşk hayatınızın bugünü konumun(da|a|daki) /);
    assert.equal((await post('/v1/rune/acilim', { konu: 'genel', acilim: 'klasik-rune-haci' })).statusCode, 403);
  });

  it('rune açılımı: 24 rune, ters gelmeyen runeler hiç ters çekilmez; yönlendirme mesajı runelere göre', async () => {
    const list = (await app.inject({ method: 'GET', url: '/v1/rune/kartlar' })).json();
    assert.equal(list.kartlar.length, 24);
    const symmetric = new Set(list.kartlar.filter((k: { tersOlmaz: boolean }) => k.tersOlmaz).map((k: { id: string }) => k.id));
    // Yön bağımsız (180° döndürmede biçimi değişmeyen) 9 rune; Nauthiz rune düzeltme §4 ile eklendi
    assert.equal(symmetric.size, 9);
    for (let i = 0; i < 40; i++) {
      const r = (await postP('/v1/rune/acilim', { soru: 'İşimden istifa etmeli miyim?', acilim: 'uc' })).json();
      assert.equal(r.yorum.kartlar.length, 3);
      for (const k of r.yorum.kartlar) if (symmetric.has(k.id)) assert.equal(k.ters, false);
    }
    const blocked = (await postP('/v1/rune/acilim', { soru: 'Bitcoin yükselecek mi?', acilim: 'tek' })).json();
    assert.match(blocked.mesaj, /runelerle/);
    assert.equal((await postP('/v1/rune/yorumla', { soru: 'Barışmak istiyorum, ne yapmalıyım?', acilim: 'tek', kartlar: [{ id: 'isa', ters: true }] })).statusCode, 422); // Isa ters gelmez
  });
});
