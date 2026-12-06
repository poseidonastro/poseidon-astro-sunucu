import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { initEphemeris } from '../ephemeris/swiss.ts';
import { BANNED } from '../interpretation/content/tarot.ts';
import { loadAstroLibrary } from '../interpretation/content/astro.ts';
import { interpretSynastryModel, MENU_TITLE, themesOf } from '../interpretation/astro/synastry-reading.ts';
import { computeNatal, type NatalChart } from './natal.ts';
import { POINT_ORBS, synastryModel } from './synastry-model.ts';

/**
 * Sinastri merkezi veri yapısı ve yorum motoru (sinastri talimatı §4, §6, §7, §11). Gezegen konumları Talimat 2/8'de JPL Horizons
 * ile doğrulandı; burada açılar bu konumlardan BAĞIMSIZ yazılmış bir hesapla (en kısa açısal mesafe, K16 orb tablosu) yeniden
 * bulunur ve motorla birebir karşılaştırılır.
 */
const SIRAC = { birthDate: '2014-01-01', birthTime: '03:40', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 };
const ORNEK = { birthDate: '1990-05-17', birthTime: '14:35', timeZone: 'Europe/Istanbul', latitude: 41.01384, longitude: 28.94966 };
const SAATSIZ = { birthDate: '1988-09-03', birthTime: null, timeZone: 'Europe/Istanbul', latitude: 39.92, longitude: 32.85 };
const IKINCI = { birthDate: '1982-09-14', birthTime: '05:47', timeZone: 'Europe/Istanbul', latitude: 38.42, longitude: 27.14 };

const chart = (b: typeof SIRAC | typeof SAATSIZ): NatalChart => {
  const r = computeNatal(b);
  assert.ok(r.ok);
  return r.chart;
};

/** Bağımsız açı bulucu: en kısa açısal mesafe (0–360 çevrimi), K16: 8/8/7/7/5, Güneş/Ay +2. */
function independent(a: NatalChart, b: NatalChart) {
  const ANG: Array<[string, number, number]> = [['conjunction', 0, 8], ['opposition', 180, 8], ['trine', 120, 7], ['square', 90, 7], ['sextile', 60, 5]];
  const pts = (c: NatalChart) => [
    ...c.bodies.filter((x) => ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(x.key)).map((x) => [x.key, x.longitude] as const),
    ...(c.angles ? [['ascendant', c.angles.ascendant.longitude] as const, ['midheaven', c.angles.midheaven.longitude] as const] : []),
  ];
  const out = new Map<string, number>();
  for (const [p, lp] of pts(a)) for (const [q, lq] of pts(b)) {
    const raw = (((lp - lq) % 360) + 360) % 360;
    const d = Math.min(raw, 360 - raw);
    const lum = ['sun', 'moon'].includes(p) || ['sun', 'moon'].includes(q);
    for (const [t, ang, orb] of ANG) {
      const lim = orb + (lum ? 2 : 0);
      if (Math.abs(d - ang) <= lim) out.set(`a:${p}|b:${q}|${t}`, Math.abs(d - ang));
    }
  }
  return out;
}

describe('Sinastri modeli: hesap', () => {
  before(() => initEphemeris());
  const lib = loadAstroLibrary();

  it('gezegen/eksen açıları bağımsız hesapla birebir aynı (iki çift; açı türü, orb, gerçek açısal fark)', () => {
    for (const [x, y] of [[SIRAC, ORNEK], [IKINCI, ORNEK]] as const) {
      const a = chart(x), b = chart(y);
      const m = synastryModel(a, b);
      const ind = independent(a, b);
      const mine = new Map(m.acilar.filter((r) => r.kategori !== 'nokta').map((r) => [r.id, r.orb]));
      assert.deepEqual([...mine.keys()].sort(), [...ind.keys()].sort());
      for (const [k, orb] of ind) assert.ok(Math.abs(mine.get(k)! - orb) < 1e-9, k);
      for (const r of m.acilar) {
        const raw = (((r.a.longitude - r.b.longitude) % 360) + 360) % 360;
        assert.ok(Math.abs(r.aciFarki - Math.min(raw, 360 - raw)) < 1e-9, `${r.id} açısal fark`);
        assert.ok(r.orb <= r.izinOrb + 1e-9, `${r.id} izin verilen orb içinde`);
      }
    }
  });

  it('orb kuralı açıkça yazılı: ışık payı olan ve olmayan açı; düğüm/Chiron yalnız kavuşum, karşıt (3°), kare (2°)', () => {
    const m = synastryModel(chart(SIRAC), chart(ORNEK));
    for (const r of m.acilar) {
      if (r.kategori === 'nokta') {
        assert.ok(['conjunction', 'opposition', 'square'].includes(r.type), r.id);
        assert.equal(r.izinOrb, POINT_ORBS[r.type]);
        continue;
      }
      const lum = ['sun', 'moon'].includes(r.a.nokta) || ['sun', 'moon'].includes(r.b.nokta);
      assert.match(r.kural, lum ? /ışık payı 2° = \d+°$/ : /^\S+ \d+° = \d+°$/, r.id);
      assert.ok(r.kural.endsWith(`= ${r.izinOrb}°`), r.id);
    }
    assert.ok(m.acilar.some((r) => r.kategori === 'nokta'), 'en az bir düğüm/Chiron açısı (örnek çift)');
  });

  it('sıra değişince (A ↔ B) aynı açılar ters rollerle, ev yerleşimleri yer değiştirir', () => {
    const a = chart(SIRAC), b = chart(ORNEK);
    const ab = synastryModel(a, b), ba = synastryModel(b, a);
    const flip = (id: string) => { const [p, q, t] = id.split('|'); return `a:${q!.slice(2)}|b:${p!.slice(2)}|${t}`; };
    assert.deepEqual(ab.acilar.map((x) => flip(x.id)).sort(), ba.acilar.map((x) => x.id).sort());
    assert.deepEqual(ab.evler.aInB!.map((o) => [o.gezegen, o.ev]), ba.evler.bInA!.map((o) => [o.gezegen, o.ev]));
    assert.deepEqual(ab.evler.bInA!.map((o) => [o.gezegen, o.ev]), ba.evler.aInB!.map((o) => [o.gezegen, o.ev]));
  });

  it('saati bilinmeyen kişi: eksen açısı yok, evler yok, güvenilirlik kısmi, Ay aralığı ve saate bağlı Ay açıları işaretli', () => {
    const a = chart(SIRAC), b = chart(SAATSIZ);
    const m = synastryModel(a, b);
    assert.equal(m.guvenilirlik.seviye, 'kismi');
    assert.equal(m.eksenler.b, null);
    assert.equal(m.evler.aInB, null);
    assert.ok(m.acilar.every((x) => x.b.nokta !== 'ascendant' && x.b.nokta !== 'midheaven'));
    const r = m.guvenilirlik.ayAraligi.b!;
    assert.ok(r.derece > 11 && r.derece < 16, `Ay günlük hızı ${r.derece}`);
    assert.match(m.guvenilirlik.notlar.join(' '), /12:00/);
    // Saate bağlılık: Ay açısının orb'u, Ay'ın ±yarım günlük hareketinden küçükse uçlarda açı bozulabilir
    for (const x of m.acilar.filter((y) => y.b.nokta === 'moon')) {
      const spare = x.izinOrb - x.orb;
      if (spare < r.derece / 2 - 1) assert.equal(x.saateBagli, true, `${x.id} orb payı ${spare}`);
    }
    assert.ok(m.acilar.filter((y) => y.b.nokta !== 'moon').every((y) => !y.saateBagli));
  });

  it('iki kişinin de saati bilinmiyorsa Ay–Ay iki Ay birlikte denenir; düğüm/Chiron–Ay açıları da saate bağlılık için denetlenir', () => {
    const a = chart({ ...SAATSIZ, birthDate: '1990-05-17' }), b = chart(SAATSIZ);
    const m = synastryModel(a, b);
    const sa = Math.abs(a.bodies.find((x) => x.key === 'moon')!.speed), sb = Math.abs(b.bodies.find((x) => x.key === 'moon')!.speed);
    for (const x of m.acilar.filter((y) => y.a.nokta === 'moon' && y.b.nokta === 'moon')) {
      // İki Ay zıt yönde yarım gün kayınca fark (sa + sb) / 2 kadar değişebilir
      if (x.izinOrb - x.orb < (sa + sb) / 2 - 1) assert.equal(x.saateBagli, true, x.id);
    }
    for (const x of m.acilar.filter((y) => y.kategori === 'nokta' && (y.a.nokta === 'moon' || y.b.nokta === 'moon'))) {
      if (x.izinOrb - x.orb < Math.min(sa, sb) / 2 - 1) assert.equal(x.saateBagli, true, x.id);
    }
  });

  it('arkadaşlık, aile ve iş bağlamında romantik ya da fiziksel çekim dili yok (çift metni nötr kurulur)', () => {
    const a = chart(SIRAC), b = chart(ORNEK);
    for (const rel of ['arkadaslik', 'aile', 'is'] as const) {
      const r = interpretSynastryModel(lib, synastryModel(a, b), { a, b }, { a: 'Siraç', b: 'Ayşe' }, rel);
      const t = [...Object.values(r.acilar).map((x) => x.metin), ...Object.values(r.menuler).flatMap((mm) => mm.bolumler.map((s) => s.metin))].join(' ');
      assert.ok(!/romanti|fiziksel|tutku|çekim/iu.test(t), `${rel}: ${t.match(/.{0,50}(romanti|fiziksel|tutku|çekim).{0,30}/iu)?.[0]}`);
    }
  });

  it('saatsiz Ay: öğlede olmayıp gün içinde oluşabilen açılar ayrı listede (yorumsuz), Ay ev yerleşimi saate bağlı', () => {
    const a = chart(SIRAC), b = chart({ ...ORNEK, birthTime: null });
    const m = synastryModel(a, b);
    const present = new Set(m.acilar.map((x) => x.id));
    assert.ok(m.olasiAyAcilari.length > 0);
    for (const p of m.olasiAyAcilari) {
      assert.equal(p.ayKisi, 'b');
      assert.ok(!present.has(`a:${p.hedef}|b:moon|${p.type}`), 'öğlede var olan açı tekrar listelenmez');
      assert.match(p.saatler[0], /^\d\d:\d\d$/);
      assert.ok(p.saatler[0] >= '00:00' && p.saatler[1] <= '24:00' && p.saatler[0] <= p.saatler[1], `${p.saatler}`);
    }
    // Eş oturum denetimindeki örnek: Siraç Mars – saatsiz Ay üçgeni günün bir bölümünde oluşur
    assert.ok(m.olasiAyAcilari.some((p) => p.hedef === 'mars' && p.type === 'trine'));
    const r = interpretSynastryModel(lib, m, { a, b }, { a: 'Siraç', b: 'Ayşe' }, null);
    assert.ok(r.menuler.duygusal.bolumler.some((s) => s.baslik === 'Saate göre oluşabilecek Ay açıları'));
    // Ay'ın evi: gün içinde değişiyorsa olası evler listelenir ve metin "saate bağlı" der (en az bir örnek çiftte)
    let seen = 0;
    for (const owner of [SIRAC, { ...SIRAC, birthDate: '1982-09-14' }, { ...SIRAC, birthDate: '1988-03-03' }]) {
      const oc = chart(owner);
      const mm = synastryModel(oc, b);
      const row = mm.evler.bInA!.find((o) => o.gezegen === 'moon')!;
      const rr = interpretSynastryModel(lib, mm, { a: oc, b }, { a: 'X', b: 'Ayşe' }, null).evler.bInA!.find((o) => o.gezegen === 'moon')!;
      if (row.olasiEvler) {
        seen++;
        assert.ok(row.olasiEvler.length > 1 && row.olasiEvler.includes(row.ev));
        assert.match(rr.metin, /saate bağlıdır/);
      } else assert.doesNotMatch(rr.metin, /saate bağlıdır/);
    }
    assert.ok(seen >= 1, 'en az bir çiftte Ay gün içinde ev değiştirir');
  });

  it('ev yerleşimi tam metni tek menüde; diğer menüde kısa yönlendirme; "genel karşılaştırma" ve belirtilmemiş ilişki nötr', () => {
    const a = chart(SIRAC), b = chart(ORNEK);
    const m = synastryModel(a, b);
    const r = interpretSynastryModel(lib, m, { a, b }, { a: 'Siraç', b: 'Ayşe' }, null);
    const evTexts = Object.values(r.menuler).flatMap((mm) => mm.bolumler.filter((s) => s.tur === 'ev').map((s) => s.metin));
    assert.equal(new Set(evTexts).size, evTexts.length, 'aynı ev metni iki menüde tam olarak yok');
    // Denetim 06.12.2026: ilişki türü belirtilmemişse romantik çerçeve varsayılmaz
    assert.equal(r.menuler.ask.baslik, 'Yakınlık ve Sevgi Dili');
    assert.equal(r.menuler.evlilik.baslik, MENU_TITLE('evlilik', false));
    const allText = JSON.stringify(r);
    assert.doesNotMatch(allText, /Aşk ve Romantik|romantik ve fiziksel/);
    assert.equal(interpretSynastryModel(lib, m, { a, b }, { a: 'Siraç', b: 'Ayşe' }, 'romantik').menuler.ask.baslik, 'Aşk ve Romantik Çekim');
    assert.ok(!/İlişki türü/.test(r.menuler.ask.bolumler[0]!.metin), 'belirtilmemişse "seçildi" cümlesi yok');
    const g = interpretSynastryModel(lib, m, { a, b }, { a: 'Siraç', b: 'Ayşe' }, 'genel');
    assert.equal(g.menuler.ask.baslik, 'Yakınlık ve Sevgi Dili');
  });

  it('kişi adlarında ilgi eki: sayı ve parantez', async () => {
    const { nameGenitive } = await import('../interpretation/text/suffix.ts');
    assert.equal(nameGenitive('Profil 2'), "Profil 2'nin");
    assert.equal(nameGenitive('Kerem 3'), "Kerem 3'ün");
    assert.equal(nameGenitive('Ece 10'), "Ece 10'un");
    assert.equal(nameGenitive('Ali 6'), "Ali 6'nın");
    assert.equal(nameGenitive('Ahmet (abim)'), "Ahmet'in (abim)");
    assert.equal(nameGenitive('Ayşe'), "Ayşe'nin");
  });

  it('kuşaksal açı (iki dış gezegen) düşük ağırlıklı; kişisel açılardan önce gelmez', () => {
    const m = synastryModel(chart(SIRAC), chart(ORNEK));
    const gen = m.acilar.filter((x) => x.kusaksal);
    for (const g of gen) assert.ok(g.onem <= 25, `${g.id} ${g.onem}`);
    const firstPersonal = m.acilar.findIndex((x) => x.kategori === 'kisisel');
    assert.ok(gen.every((g) => m.acilar.indexOf(g) > firstPersonal));
  });

  it('yorum: çifte özgü (Ay–Mars ≠ Güneş–Mars), menüler arası tek metin ve nitelik, tekrar yok, dil kuralları, karmik dilde kader yok', () => {
    const a = chart(SIRAC), b = chart(ORNEK);
    const m = synastryModel(a, b);
    const r = interpretSynastryModel(lib, m, { a, b }, { a: 'Siraç', b: 'Ayşe' }, 'romantik');
    const cift = lib.synastryText.cift;
    for (const k of ['uyumlu', 'zorlayici', 'kavusum'] as const) assert.notEqual(cift['moon-mars']![k], cift['sun-mars']![k]);
    // Bütün çift metinleri birbirinden farklı
    const all = Object.values(cift).flatMap((v) => Object.values(v));
    assert.equal(new Set(all).size, all.length);
    // Her açının metni bütün menülerde aynı; tam metin yalnızca birincil menüde
    for (const menu of Object.values(r.menuler)) {
      for (const s of menu.bolumler) {
        if (!s.kaynak || s.tur !== 'madde') continue;
        assert.equal(s.metin, r.acilar[s.kaynak[0]!]!.metin);
        assert.equal(r.acilar[s.kaynak[0]!]!.birincil, menu.id);
      }
    }
    const fullTexts = Object.values(r.menuler).flatMap((mm) => mm.bolumler.filter((s) => s.tur === 'madde').map((s) => s.metin));
    assert.equal(new Set(fullTexts).size, fullTexts.length, 'aynı tam metin iki kez yok');
    const bodies = Object.values(r.acilar).map((x) => x.metin);
    assert.equal(new Set(bodies).size, bodies.length, 'iki açı aynı metni almaz');
    // Dil
    const texts = [...Object.values(r.menuler).flatMap((mm) => mm.bolumler.map((s) => s.metin)), ...bodies, ...(r.evler.aInB ?? []).map((o) => o.metin)];
    for (const t of texts) for (const ban of BANNED) assert.ok(!ban.re.test(t), `${ban.why}: ${t}`);
    for (const s of r.menuler.karmik.bolumler) assert.ok(!/geçmiş yaşam|kader/iu.test(s.metin), s.metin);
    // Kişiler adlarıyla anılır
    assert.match(r.menuler.genel.bolumler.map((s) => s.metin).join(' '), /Siraç'ın|Ayşe'nin/);
  });

  it('sıra değişince özneler değişir; ilişki türü hesabı değil yalnız bağlamı ve başlıkları değiştirir; farklı çift farklı içerik', () => {
    const a = chart(SIRAC), b = chart(ORNEK), c = chart(IKINCI);
    const ab = interpretSynastryModel(lib, synastryModel(a, b), { a, b }, { a: 'Siraç', b: 'Ayşe' }, 'romantik');
    const ba = interpretSynastryModel(lib, synastryModel(b, a), { a: b, b: a }, { a: 'Ayşe', b: 'Siraç' }, 'romantik');
    const t1 = Object.values(ab.acilar)[0]!.baslik, t2 = Object.values(ba.acilar).map((x) => x.baslik);
    assert.ok(t1.startsWith('Siraç'));
    assert.ok(t2.every((x) => x.startsWith('Ayşe')));
    const is = interpretSynastryModel(lib, synastryModel(a, b), { a, b }, { a: 'Siraç', b: 'Ayşe' }, 'is');
    assert.deepEqual(Object.keys(is.acilar), Object.keys(ab.acilar));
    assert.equal(is.menuler.ask.baslik, MENU_TITLE('ask', false));
    assert.equal(ab.menuler.ask.baslik, 'Aşk ve Romantik Çekim');
    assert.ok(!is.menuler.ask.bolumler.some((s) => /Mars .* burcunda/.test(s.baslik ?? '')), 'romantik olmayan türde fiziksel çekim satırı yok');
    const ac = interpretSynastryModel(lib, synastryModel(a, c), { a, b: c }, { a: 'Siraç', b: 'Ayşe' }, 'romantik');
    assert.notDeepEqual(ac.menuler.genel.bolumler.map((s) => s.metin), ab.menuler.genel.bolumler.map((s) => s.metin));
  });

  it('menü göstergeleri talimattaki listelere uyar (ör. Ay–Mars duygusal, Merkür–Satürn iletişim ve evlilik)', () => {
    const fake = (p: string, q: string, type = 'square') => ({ id: 'x', a: { kisi: 'a' as const, nokta: p, longitude: 0 }, b: { kisi: 'b' as const, nokta: q, longitude: 90 }, type, aciFarki: 90, orb: 0, izinOrb: 7, kural: '', kategori: 'kisisel' as const, kusaksal: false, nitelik: 'zorlayici' as const, onem: 50, saateBagli: false }) as Parameters<typeof themesOf>[0];
    assert.deepEqual(themesOf(fake('moon', 'mars')), ['duygusal']);
    assert.deepEqual(themesOf(fake('venus', 'mars')), ['ask']);
    assert.deepEqual(themesOf(fake('mercury', 'saturn')), ['iletisim', 'evlilik']);
    assert.deepEqual(themesOf(fake('moon', 'venus')), ['ask', 'duygusal']);
    assert.deepEqual(themesOf(fake('venus', 'ascendant', 'opposition')), ['ask', 'evlilik']);
  });
});

describe('Sinastri uç noktası: merkezi yapı', () => {
  let app: ReturnType<typeof buildApp>;
  let db: Db;
  const NOW = new Date('2026-11-23T10:00:00Z');
  before(async () => {
    initEphemeris();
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
  });
  after(async () => { await app.close(); await db.close(); });

  const setup = async (email: string, premium: boolean) => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    if (premium) await grantManual(db, u.userId, 366, NOW);
    const h = { authorization: `Bearer ${token}` };
    const mk = async (p: object) => (await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: p })).json().id as string;
    const me = await mk({ subject: 'other', declarationVersion: 'taslak-3', label: 'Siraç', birthDate: '01.01.2014', birthTime: '03:40', birthTimeAccuracy: 'exact', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' });
    const other = premium ? await mk({ subject: 'other', declarationVersion: 'v1', label: 'Ayşe', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' }) : null;
    await approveRelatedProfiles(db);
    return { h, me, other };
  };

  it('Premium: kişiler, iki harita, model, altı yorum menüsü, ilişki türü; sıra değişince kişiler yer değiştirir; geçersiz tür 400', async () => {
    const { h, me, other } = await setup('syn-p@x.co', true);
    const r = await app.inject({ method: 'GET', url: `/v1/synastry?a=${me}&b=${other}&iliski=romantik`, headers: h });
    assert.equal(r.statusCode, 200, r.body);
    const j = r.json();
    assert.equal(j.kisiler.a.label, 'Siraç');
    assert.equal(j.kisiler.b.label, 'Ayşe');
    assert.equal(j.iliski, 'romantik');
    assert.ok(j.haritalar.a.bodies.length > 10 && j.haritalar.b.bodies.length > 10);
    assert.deepEqual(Object.keys(j.okuma.menuler).sort(), ['ask', 'duygusal', 'evlilik', 'genel', 'iletisim', 'karmik']);
    assert.ok(j.model.acilar.every((x: { id: string }) => j.okuma.acilar[x.id]));
    assert.ok(j.model.orbPolitikasi.aciklama.length > 40);
    const s = (await app.inject({ method: 'GET', url: `/v1/synastry?a=${other}&b=${me}`, headers: h })).json();
    assert.equal(s.kisiler.a.label, 'Ayşe');
    assert.equal(s.iliski, null);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/synastry?a=${me}&b=${other}&iliski=sevgili`, headers: h })).statusCode, 400);
  });

  it('ücretsiz (K24-A): yalnız Güneş/Ay/Yükselen açıları, evler ve yorum yok; aynı motor (açılar Premium yanıtın alt kümesi)', async () => {
    const { h, me } = await setup('syn-f@x.co', false);
    // Ücretsiz kullanıcı yakın profili ekleyemez (K40); iki profil için Premium hesapta oluşturup ücretsiz hesabın kendi
    // profillerini kullanmak gerekir — burada hakkı geçici verip yakını ekledikten sonra geri alınmış gibi davranmak yerine
    // ikinci bir kendi profili olmadığından yalnızca 422/404 sınırlarını ve ücretsiz alanların biçimini Premium yanıtla karşılaştırırız.
    const prem = await setup('syn-f2@x.co', true);
    const full = (await app.inject({ method: 'GET', url: `/v1/synastry?a=${prem.me}&b=${prem.other}`, headers: prem.h })).json();
    await db.query('delete from entitlements where user_id = (select user_id from birth_profiles where public_id = $1)', [prem.me]);
    const free = (await app.inject({ method: 'GET', url: `/v1/synastry?a=${prem.me}&b=${prem.other}`, headers: prem.h })).json();
    assert.deepEqual(free.kilitli, ['tum-acilar', 'evler', 'yorum']);
    assert.equal(free.okuma, null);
    assert.equal(free.model.evler.aInB, null);
    const core = new Set(['sun', 'moon', 'ascendant']);
    assert.ok(free.model.acilar.every((x: { a: { nokta: string }; b: { nokta: string } }) => core.has(x.a.nokta) && core.has(x.b.nokta)));
    const fullCore = full.model.acilar.filter((x: { a: { nokta: string }; b: { nokta: string } }) => core.has(x.a.nokta) && core.has(x.b.nokta));
    assert.deepEqual(free.model.acilar, fullCore);
    // Ücretsiz /chart ile aynı: haritaların kendi açı listesi yok; konumlar ve evler açık
    assert.deepEqual(free.haritalar.a.aspects, []);
    assert.deepEqual(free.haritalar.b.aspects, []);
    assert.equal((await app.inject({ method: 'GET', url: `/v1/synastry?a=${me}&b=${prem.other}`, headers: h })).statusCode, 404);
  });
});
