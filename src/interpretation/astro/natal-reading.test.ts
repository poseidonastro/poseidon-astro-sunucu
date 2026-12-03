import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../../app.ts';
import { computeNatal } from '../../astrology/natal.ts';
import { createSession } from '../../auth/sessions.ts';
import { findOrCreateUser } from '../../auth/users.ts';
import { grantManual } from '../../billing/entitlements.ts';
import { createTestDb } from '../../db/testing.ts';
import type { Db } from '../../db/types.ts';
import { initEphemeris } from '../../ephemeris/swiss.ts';
import { ASTRO_PLANETS, ASTRO_SIGNS, astroProblems, astroTexts, loadAstroLibrary, PLANET_PAIRS } from '../content/astro.ts';
import { BANNED } from '../content/tarot.ts';
import { checkSummary, sharedSentences } from '../summary-checks.ts';
import { interpretNatal, type NatalReading } from './natal-reading.ts';

const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const PLANET_TR = ['Güneş', 'Ay', 'Merkür', 'Venüs', 'Mars', 'Jüpiter', 'Satürn', 'Uranüs', 'Neptün', 'Plüton'];
const SIGN_TR = ['Koç', 'Boğa', 'İkizler', 'Yengeç', 'Aslan', 'Başak', 'Terazi', 'Akrep', 'Yay', 'Oğlak', 'Kova', 'Balık'];

describe('Astroloji içerik kütüphanesi', () => {
  const lib = loadAstroLibrary();

  it('tüm metinler dil denetiminden geçer; aynı cümle iki kez yok', () => {
    assert.deepEqual(astroProblems(lib).slice(0, 10), []);
    const seen = new Map<string, string>();
    for (const { where, text } of astroTexts(lib)) {
      // Sinastri yorum kütüphanesinde ad öbekleri (nokta adı/iyelik/anlam, açı adı, alan etiketleri): cümle değil, tekrar edebilir
      // ("Tepe Noktası" hem ad hem iyelik).
      const synName = /^sinastri-yorum\.(nokta|aci|menu\.genel\.(alan|alan-durum))\./.test(where) || /^solar-return-yorum\.(nokta|ev|aci|sentez\.giris|alanlar\.\w+\.(ad|evler)|alan-kalip\.nitelik)/.test(where) || /^solar-return-yorum\./.test(where) && /\{/.test(text)
        // İlerletilmiş yorum kütüphanesi: ad, rol ve burç niteliği öbekleri ile yer tutuculu kalıplar cümle değildir
        || /^ilerletilmis-yorum\.(gezegen|burcNitelik|kalip\.yaklasma)\./.test(where) || /^ilerletilmis-yorum\./.test(where) && /\{/.test(text)
        // Element ve Nitelikler (02.12.2026): ad, tema, öneri maddeleri, burç/gösterge/ev öbekleri ve taş adları cümle değildir.
        || /^element-nitelik\.(element\.\w+\.(ad|tema|dengeOneri|destekOneri)|nitelik\.\w+\.(ad|tema)|burc|gosterge|evTema|asalet|aci|kalip.(destekDurumYok|sentezPolariteEsit)|taslar\.\w+\[\d+\]\.(id|ad|uluslararasi))/.test(where)
        || /^element-nitelik\.kalip\./.test(where) && /\{/.test(text)
        // İlerletilmiş Ay Döngüleri (03.12.2026): faz/açı/gezegen adları, tema ve güç/gölge/ihtiyaç öbekleri, ev alanları ve yer tutuculu kalıplar cümle değildir.
        || /^ilerletilmis-ay\.(fazAd|ipFaz\.[\w-]+\.(tema|guc|golge)|burc\.\w+\.(ihtiyac|guc|golge)|natalEv\.\d+\.(alan|firsat|zorluk)|aci\.\w+\.(ad|dogasi)|gezegen\.\w+\.(ad|tema))\b/.test(where)
        || /^ilerletilmis-ay\.(fazAnahtar|fazIliskiKisa|evKisa|asaletKisa)\./.test(where)
        || /^ilerletilmis-ay\./.test(where) && /\{/.test(text);
      if (!synName) {
        assert.ok(!seen.has(text), `${where} = ${seen.get(text)}`);
        seen.set(text, where);
      }
      // İsim öbekleri (transit hedefi, sinastri rolü ve ev alanı) cümle içine yerleşir; nokta ile bitmez.
      const phrase = synName || /^(transit\.(hedef|anahtar)|sinastri\.(rol|ev-alani)|genel-ozet\.(burc|gezegen|element|nitelik|sinastri-nokta|sinastri-konu|prog-faz)|natal-ek\.dagilim\.evTema)\./.test(where);
      if (!phrase && !where.startsWith('ozet.asalet') && !where.startsWith('ozet.geri') && !/\{/.test(text)) assert.match(text, /[.]$/, where);
    }
  });

  it('metin açılışları kalıba uygun (motor başlıksız birleştirir)', () => {
    ASTRO_PLANETS.forEach((p, i) => {
      ASTRO_SIGNS.forEach((s, j) => assert.ok(lib.planetSign[p][s].startsWith(`${PLANET_TR[i]} ${SIGN_TR[j]} burcunda`), `${p}.${s}: ${lib.planetSign[p][s].slice(0, 40)}`));
      for (let h = 1; h <= 12; h++) {
        const t = (lib.planetHouse[p] as Record<string, string>)[String(h)]!;
        assert.ok(t.startsWith(`${PLANET_TR[i]} ${h}. evde`), `${p}.${h}: ${t.slice(0, 40)}`);
      }
    });
    ASTRO_SIGNS.forEach((s, j) => assert.ok(lib.ascendant[s].startsWith(`Yükselen ${SIGN_TR[j]}`), s));
    assert.equal(PLANET_PAIRS.length, 45);
  });
});

describe('Doğum haritası yorumu', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());
  const natal = (time: string | null) => {
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: time, ...IST });
    assert.ok(r.ok);
    return r.chart;
  };
  const lint = (texts: string[]) => texts.flatMap((t) => BANNED.slice(1).filter((b) => b.re.test(t)).map((b) => `${b.why}: ${t}`));

  it('kısa (ücretsiz): Güneş, Ay, Yükselen (yalnız burç), öne çıkan yerleşim, denge, Premium notu; formasyon yok', () => {
    const r = interpretNatal(lib, natal('14:35'), 'kisa', { premium: false });
    assert.deepEqual(r.bolumler.map((s) => s.tur), ['cerceve', 'buyuk-uclu', 'buyuk-uclu', 'buyuk-uclu', 'yerlesim', 'denge', 'not', 'genel-ozet', 'kapanis']);
    assert.match(r.bolumler[1]!.baslik!, /^Güneş · Boğa$/);
    assert.match(r.bolumler[3]!.baslik!, /^Yükselen · Başak$/);
    assert.ok(r.bolumler[1]!.metin.startsWith('Güneş Boğa burcunda'));
    assert.ok(!r.bolumler[1]!.metin.includes('Güneş 9. evde')); // ev ayrıntısı Ayrıntılı yorumda
    assert.deepEqual([...new Set(r.bolumler.map((s) => s.grup).filter(Boolean))], ['Güneş, Ay ve Yükselen', 'Öne çıkan yerleşim', 'Güçlü ve gelişime açık temalar']);
    assert.deepEqual(lint(r.bolumler.map((s) => s.metin)), []);
  });

  it('Talimat 7/8: kısa ve ayrıntılı ayrı yapılar; ayrıntılı on başlık sırasıyla; aynı metin bir yorumda bir kez', async () => {
    const { DETAILED_GROUPS } = await import('./natal-reading.ts');
    for (const time of ['14:35', null] as const) {
      const c = natal(time);
      const kisa = interpretNatal(lib, c, 'kisa', { premium: true });
      const uzun = interpretNatal(lib, c, 'ayrintili');
      const groups = [...new Set(uzun.bolumler.map((s) => s.grup).filter(Boolean))];
      // Başlıklar DETAILED_GROUPS sırasında (veri yoksa başlık atlanır; sıra bozulmaz)
      assert.deepEqual(groups, DETAILED_GROUPS.filter((g) => (groups as string[]).includes(g)));
      for (const g of ['Haritanın genel karakteri', 'Güneş, Ay ve Yükselen sentezi', 'Gezegen ve ev yerleşimleri', 'Element ve nitelik dengesi', 'İlişki ve iletişim eğilimleri', 'Meslek, hedef ve yönelim']) assert.ok((groups as string[]).includes(g), `${time} ${g}`);
      // Genel Özet: grup dışı, kapanış notundan hemen önce (eski onuncu sentez başlığı yok)
      assert.deepEqual(uzun.bolumler.slice(-2).map((s) => s.tur), ['genel-ozet', 'kapanis']);
      assert.ok(!(groups as string[]).some((g) => /sentez$/i.test(g) && g !== 'Güneş, Ay ve Yükselen sentezi'));
      // Tekrar yok: hiçbir cümle ayrıntılı yorumda iki kez geçmez
      const sentences = uzun.bolumler.flatMap((s) => s.metin.split(/(?<=[.;])\s+/)).filter((x) => x.length > 25);
      assert.equal(new Set(sentences).size, sentences.length, `${time}: tekrar eden cümle`);
      // Kısa, ayrıntılının kısaltılmışı değil: bölüm yapısı farklı
      assert.notDeepEqual(kisa.bolumler.map((s) => s.grup), uzun.bolumler.map((s) => s.grup));
      for (const s of uzun.bolumler) assert.ok(!/\{|\}|undefined|  /.test(s.metin), s.metin);
      assert.deepEqual(lint(uzun.bolumler.map((s) => s.metin)), []);
    }
  });

  it('Talimat 7/8: yorum haritayla tutarlı — bağlantılar haritada var; burç/ev başlıkları haritadan; baskın element raporla aynı', async () => {
    const { formations, elementsAndModalities } = await import('../../astrology/natal-details.ts');
    const EL_TR: Record<string, string> = { ates: 'ateş', toprak: 'toprak', hava: 'hava', su: 'su' };
    for (const hs of ['placidus', 'wholeSign', 'koch'] as const) {
      const r0 = computeNatal({ birthDate: '2014-01-01', birthTime: '03:40', latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' }, { houseSystem: hs });
      assert.ok(r0.ok);
      const c = r0.chart;
      const r = interpretNatal(lib, c, 'ayrintili');
      const fs = formations(c);
      for (const s of r.bolumler) {
        const ref = s.ref;
        if (!ref) continue;
        if (ref.tur === 'noktalar') for (const k of ref.anahtarlar) assert.ok(c.bodies.some((b) => b.key === k) || ((k === 'ascendant' || k === 'midheaven') && c.angles), k);
        if (ref.tur === 'aci') assert.ok(c.aspects.some((a) => a.a === ref.a && a.b === ref.b && a.type === ref.aci), `${ref.a}-${ref.b}`);
        if (ref.tur === 'formasyon') assert.ok(fs.some((f) => f.tur === ref.formasyon && f.gezegenler.join() === ref.gezegenler.join()), ref.formasyon);
        // Başlıktaki burç ve ev, haritadaki gerçek konumla aynı (ev sistemi değişince ev başlıkları da değişir)
        const m = /^(Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton) · (\S+)(?: · (\d+)\. ev)?$/.exec(s.baslik ?? '');
        if (m && ref.tur === 'noktalar') {
          const b = c.bodies.find((x) => x.key === ref.anahtarlar[0])!;
          assert.equal(m[2]!, SIGN_TR[['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'].indexOf(b.sign)]!, s.baslik ?? '');
          assert.equal(m[3] ? Number(m[3]) : null, b.house, `${hs} ${s.baslik}`);
        }
      }
      // Siraç haritası: iki T-kare de "Belirgin harita formasyonları" başlığında; olmayan formasyon yok
      assert.equal(r.bolumler.filter((s) => s.tur === 'formasyon').length, fs.filter((f) => f.tur !== 'stelyum-burc' && f.tur !== 'stelyum-ev').length);
      // Baskın element yorumu, Element ve Nitelikler menüsüyle aynı
      const dom = EL_TR[elementsAndModalities(c).baskinElement]!;
      assert.ok(r.bolumler.find((s) => s.grup === 'Element ve nitelik dengesi')!.metin.startsWith(lib.summary['element-baskin'][dom as 'toprak']), hs);
    }
  });

  it('ayrıntılı: harita yöneticisi (Merkür), üç öne çıkan yerleşim, üç açı', () => {
    const r = interpretNatal(lib, natal('14:35'), 'ayrintili');
    const tur = r.bolumler.map((s) => s.tur);
    assert.equal(tur.filter((t) => t === 'yonetici').length, 1);
    assert.equal(tur.filter((t) => t === 'yerlesim').length, 3);
    assert.equal(tur.filter((t) => t === 'aci').length, 3);
    assert.match(r.bolumler.find((s) => s.tur === 'yonetici')!.baslik!, /Merkür/);
    for (const s of r.bolumler) assert.ok(!/\{|\}|undefined/.test(s.metin), s.metin);
    assert.deepEqual(lint(r.bolumler.map((s) => s.metin)), []);
    assert.deepEqual(interpretNatal(lib, natal('14:35'), 'ayrintili'), r);
  });

  it('doğum saati bilinmiyorsa: Yükselen, evler ve yönetici yok; açıklama notu var', () => {
    const r = interpretNatal(lib, natal(null), 'ayrintili');
    assert.ok(!r.bolumler.some((s) => s.tur === 'yonetici' || s.baslik?.startsWith('Yükselen')));
    assert.ok(r.bolumler.some((s) => s.tur === 'not' && /saati bilinmediği/.test(s.metin)));
    assert.ok(!r.bolumler.some((s) => / \d+\. ev$/.test(s.baslik ?? '')));
    // Ay'ın konumu gün içinde ~13° değişir: saat bilinmiyorsa Ay açıları yorumlanmaz
    assert.ok(!r.bolumler.some((s) => s.tur === 'aci' && /(^Ay – |– Ay ·)/.test(s.baslik ?? '')));
  });
});

describe('Yorum uç noktası', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  const NOW = new Date('2026-11-21T10:00:00Z');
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
  after(async () => {
    await app.close();
    await db.close();
  });

  it('GET /v1/profiles/:id/chart/yorum: kısa/ayrıntılı; yalnızca sahibine', async () => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'yorum@x.co', email: 'yorum@x.co', emailVerified: true });
    const token = await createSession(db, u.userId, NOW, 30);
    await grantManual(db, u.userId, 366, NOW); // tam erişim testleri Premium hesapla (K24-A); ücretsiz davranış billing/gating.test.ts
    const h = { authorization: `Bearer ${token}` };
    const created = await app.inject({ method: 'POST', url: '/v1/profiles', headers: h, payload: { subject: 'self', label: 'Ben', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', ...IST } });
    const url = `/v1/profiles/${created.json().id}/chart/yorum`;
    const kisa = await app.inject({ method: 'GET', url, headers: h });
    assert.equal(kisa.statusCode, 200, kisa.body);
    assert.equal(kisa.json().derinlik, 'kisa');
    assert.equal((await app.inject({ method: 'GET', url: `${url}?derinlik=ayrintili`, headers: h })).json().derinlik, 'ayrintili');
    assert.equal((await app.inject({ method: 'GET', url: `${url}?derinlik=uzun`, headers: h })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  });
});

describe('Dönemsel yorumlar (transit, sinastri, solar return, progresyon)', () => {
  const lib = loadAstroLibrary();
  const lint = (texts: string[]) => texts.flatMap((t) => BANNED.slice(1).filter((b) => b.re.test(t)).map((b) => `${b.why}: ${t}`));
  before(() => initEphemeris());

  it('transit, solar return ve progresyon yorumları üretilir; dil denetimi temiz; şablon artığı yok', async () => {
    const { transitsAt } = await import('../../astrology/transits.ts');
    const { solarReturn, progressions } = await import('../../astrology/returns.ts');
    const { interpretTransits, interpretSolarReturn, interpretProgressions } = await import('./periodic-readings.ts');
    const r = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST });
    assert.ok(r.ok);
    const texts: string[] = [];
    for (const day of ['2024-01-15', '2025-06-01', '2026-11-21', '2019-12-01']) {
      const at = new Date(`${day}T12:00:00Z`);
      const t = interpretTransits(lib, at.toISOString(), transitsAt(r.chart, at));
      texts.push(...t.bolumler.map((s) => s.metin));
      assert.equal(t.bolumler[0]!.tur, 'cerceve');
    }
    const sr = solarReturn(r.chart, 2026, { latitude: IST.latitude, longitude: IST.longitude });
    const srr = interpretSolarReturn(lib, 2026, sr.chart);
    assert.ok(srr.bolumler.some((s) => /Yükseleni$/.test(s.baslik ?? '')));
    texts.push(...srr.bolumler.map((s) => s.metin));
    const pr = interpretProgressions(lib, progressions(r.chart, new Date('2026-11-21T12:00:00Z'), IST.latitude));
    assert.ok(pr.bolumler.some((s) => s.baslik?.startsWith('İlerletilmiş Ay')));
    texts.push(...pr.bolumler.map((s) => s.metin));
    for (const t of texts) assert.ok(!/\{|\}|undefined|  /.test(t), t);
    assert.deepEqual(lint(texts.filter((t) => !/kesin/.test(t))), []);
  });

  it('sinastri: uyum puanı yok; ev yerleşimleri ve genel görünüm', async () => {
    const { computeSynastry } = await import('../../astrology/synastry.ts');
    const { interpretSynastry } = await import('./periodic-readings.ts');
    const a = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST });
    const b = computeNatal({ birthDate: '1965-02-03', birthTime: '08:10', latitude: 39.91987, longitude: 32.85427, timeZone: 'Europe/Istanbul' });
    assert.ok(a.ok && b.ok);
    const r = interpretSynastry(lib, computeSynastry(a.chart, b.chart), 'Ben', 'Annem');
    assert.ok(r.bolumler.some((s) => / → Annem · \d+\. ev$/.test(s.baslik ?? '')));
    assert.ok(r.bolumler.some((s) => s.tur === 'denge'));
    // Çerçeve ve kapanış "uyum puanı değildir" gibi olumsuzlayan açıklamalar içerebilir; denetim yorum maddelerinde.
    const all = r.bolumler.filter((s) => s.tur !== 'cerceve' && s.tur !== 'kapanis').map((s) => s.metin).join(' ');
    assert.ok(!/%|puan|uyumlusunuz|uyumsuzsunuz/.test(all));
    assert.deepEqual(lint(r.bolumler.map((s) => s.metin).filter((t) => !/kesin/.test(t))), []);
  });
});

describe('Genel Özet · doğum haritası', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());
  const PROFILES = [
    ['1990-05-17', '14:35'], ['1984-02-21', '22:50'], ['1975-11-03', '06:10'], ['2001-08-29', '19:45'], ['1962-01-12', null], ['1996-07-08', '09:20'], ['2014-01-01', '03:40'],
  ] as const;
  const chart = (d: string, t: string | null) => {
    const r = computeNatal({ birthDate: d, birthTime: t, ...IST });
    assert.ok(r.ok);
    return r.chart;
  };
  const summaryOf = (r: NatalReading) => r.bolumler.find((s) => s.tur === 'genel-ozet')!;
  // Kaynak: aynı yanıtta özetin üstünde gösterilen bölümler (başlık + metin); çerçeve ve kapanış uyarısı hariç
  const sources = (r: NatalReading) => r.bolumler.filter((s) => s.tur !== 'genel-ozet' && s.tur !== 'cerceve' && s.tur !== 'kapanis').flatMap((s) => [s.baslik ?? '', s.metin]);

  it('ayrıntılı: 3 paragraf, 120–180 kelime, dayanaksız terim, kopya, kesinlik yok; profiller arası kalıp cümle yok', () => {
    const all: string[][] = [];
    for (const [d, t] of PROFILES) {
      const r = interpretNatal(lib, chart(d, t), 'ayrintili');
      const g = summaryOf(r);
      assert.equal(g.baslik, 'Genel Özet');
      assert.deepEqual(checkSummary(g.paragraflar!, sources(r)), [], `${d} ${t}`);
      assert.equal(g.metin, g.paragraflar!.join('\n\n'));
      // Aynı burç (Güneş = Ay, Yükselen ya da MC aynı burçta) tema ifadesini iki kez yazdırmaz
      // Burç ve gezegen tema ifadeleri özette en çok bir kez (denetçi N1)
      for (const ph of [...Object.values(lib.genelOzet.burc), ...Object.values(lib.genelOzet.gezegen)]) assert.ok(g.metin.split(ph).length <= 2, `${d} ${t}: "${ph}" tekrarlandı`);
      all.push([...g.paragraflar!]);
    }
    for (const x of sharedSentences(all)) assert.ok(x.oran < 0.5, `kalıp cümle (${x.oran}): ${x.cumle}`);
  });

  it('kısa: yalnız kısa yorumda gösterilenlerden (nitelik, açı yok); az gösterge olduğu için 100 kelimeye inebilir', () => {
    for (const [d, t] of PROFILES) {
      for (const premium of [false, true]) {
        const r = interpretNatal(lib, chart(d, t), 'kisa', { premium });
        const g = summaryOf(r);
        assert.deepEqual(checkSummary(g.paragraflar!, sources(r), { min: 95, maxParagraphs: 2 }), [], `${d} ${t} ${premium}`);
        assert.ok(!/nitelik|açısı|kavuşumu/.test(g.metin), g.metin);
      }
    }
  });

  it('denetçi N1/N2 örnekleri (Ankara): gezegen ve burç teması tekrar etmez; Premium notu özetin üstünde', () => {
    const ANK = { latitude: 39.91987, longitude: 32.85427, timeZone: 'Europe/Istanbul' };
    for (const [d, t] of [['1999-10-30', '23:05'], ['1988-03-09', '11:25']] as const) {
      const r0 = computeNatal({ birthDate: d, birthTime: t, ...ANK });
      assert.ok(r0.ok);
      for (const [depth, premium] of [['ayrintili', true], ['kisa', false], ['kisa', true]] as const) {
        const r = interpretNatal(lib, r0.chart, depth, { premium });
        const g = summaryOf(r);
        for (const ph of [...Object.values(lib.genelOzet.burc), ...Object.values(lib.genelOzet.gezegen)]) assert.ok(g.metin.split(ph).length <= 2, `${d} ${depth}: "${ph}"`);
        // Aynı kelimeyle başlayan gezegen ve burç temaları art arda gelmez ("sorumluluk … alanında sorumluluk …")
        assert.ok(!/(\p{L}+), [^.;]*? (alanında|konularına) /u.test(g.metin), g.metin);
        if (depth === 'kisa' && !premium) assert.deepEqual(r.bolumler.slice(-3).map((s) => s.tur), ['not', 'genel-ozet', 'kapanis']);
      }
    }
  });

  it('denetçi N4: "aynı/anılan tema" diyen cümle, kastedilen temalar daha önce yazıldıysa kullanılır (kırpma iki geçişli)', () => {
    const PL: Record<string, string> = { Güneş: 'sun', Ay: 'moon', Merkür: 'mercury', Venüs: 'venus', Mars: 'mars', Jüpiter: 'jupiter', Satürn: 'saturn', Uranüs: 'uranus', Neptün: 'neptune', Plüton: 'pluto' };
    const ANK = { latitude: 39.91987, longitude: 32.85427, timeZone: 'Europe/Istanbul' };
    const cases: Array<[string, string | null, typeof IST]> = [['1999-10-30', '23:05', ANK], ...PROFILES.map(([d, t]) => [d, t, IST] as [string, string | null, typeof IST])];
    for (let y = 1950; y < 2010; y += 4) cases.push([`${y}-${String(1 + (y % 12)).padStart(2, '0')}-${String(1 + (y % 27)).padStart(2, '0')}`, '23:05', ANK]);
    for (const [d, t, loc] of cases) {
      const r0 = computeNatal({ birthDate: d, birthTime: t, ...loc });
      assert.ok(r0.ok);
      const text = summaryOf(interpretNatal(lib, r0.chart, 'ayrintili')).metin;
      for (const sent of text.split(/(?<=[.])\s+/)) {
        const before = text.slice(0, text.indexOf(sent));
        if (/anılan temaları|aynı temaların|bu iki gezegenin (temalarını|ihtiyaçları)/.test(sent)) {
          const names = [...sent.matchAll(/(Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton)(?=[ –])/g)].map((m) => m[1]!).slice(0, 2);
          for (const n of names) assert.ok(n === 'Güneş' || n === 'Ay' || before.includes(lib.genelOzet.gezegen[PL[n] as 'sun']), `${d}: ${n} teması önce yok → ${sent}`);
        }
        if (/MC'nin de|aynı vurguyu/.test(sent)) {
          const sign = /(Koç|Boğa|İkizler|Yengeç|Aslan|Başak|Terazi|Akrep|Yay|Oğlak|Kova|Balık)/.exec(sent)![1]!;
          assert.ok(before.includes(`${sign} `), `${d}: ${sign} önce anılmadı → ${sent}`);
        }
      }
    }
  });

  it('Premium sızıntısı yok: ücretsiz kısa özette formasyon geçmez; Premium kısa özette yalnız yorumdaki formasyon', () => {
    const FORM = /Büyük üçgen|T-kare|Büyük haç|Yod|Uçurtma|Mistik dikdörtgen|Küçük üçgen/;
    for (const [d, t] of PROFILES) {
      const free = summaryOf(interpretNatal(lib, chart(d, t), 'kisa', { premium: false })).metin;
      assert.ok(!FORM.test(free), free);
      const paid = interpretNatal(lib, chart(d, t), 'kisa', { premium: true });
      const m = FORM.exec(summaryOf(paid).metin);
      if (m) assert.ok(paid.bolumler.some((s) => s.tur === 'formasyon' && s.baslik!.startsWith(m[0])), m[0]);
    }
  });
});

describe('Gezegen dağılım modeli (ayrıntılı natal yorum)', () => {
  const lib = loadAstroLibrary();
  before(() => initEphemeris());
  const chart = (time: string | null) => {
    const r = computeNatal({ birthDate: '1985-11-02', birthTime: time, ...IST });
    assert.ok(r.ok);
    return r.chart;
  };
  it('saat biliniyorsa model bölümü formasyonlar başlığında; odak gezegenin evi ve teması metinde', () => {
    const secs = interpretNatal(lib, chart('14:35'), 'ayrintili').bolumler;
    const s = secs.find((x) => x.baslik?.startsWith('Gezegen dağılımı'));
    assert.ok(s, 'dağılım bölümü yok');
    assert.equal(s.grup, 'Belirgin harita formasyonları');
    assert.match(s.baslik!, /^Gezegen dağılımı · Yelpaze · Ay$/);
    assert.match(s.metin, /Ay[;:] duygular ve iç güven (temaları|konuları)/); // iki çeşit kalıp
    assert.match(s.metin, /\d+\. evde (bulunması|yer aldığı)/);
    assert.ok(!/\{/.test(s.metin));
  });
  it('saat bilinmiyorsa ve kısa yorumda dağılım bölümü yok', () => {
    assert.ok(!interpretNatal(lib, chart(null), 'ayrintili').bolumler.some((x) => x.baslik?.startsWith('Gezegen dağılımı')));
    assert.ok(!interpretNatal(lib, chart('14:35'), 'kisa').bolumler.some((x) => x.baslik?.startsWith('Gezegen dağılımı')));
  });
});
