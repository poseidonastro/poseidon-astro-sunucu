import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { isPremium, premiumRequired } from '../billing/entitlements.ts';
import { calendarDateIn } from '../domain/full-date.ts';
import { ownedProfileId } from '../profiles/routes.ts';
import { DEFAULT_PROFILE_LIMITS, ensureActiveProfile } from '../profiles/capacity.ts';
import {
  birthdayNumber, digitMatrix, expression, letterTable, lifeCycles, lifePath, METHOD_VERSION, NAME_MAX, nineYearCycle, NumerologyInputError,
  parseDate, parseName, personalDay, personalMonth, personalYear, personality, soulUrge, universalDay, type CivilDate, type NumResult,
} from './calc.ts';
import { loadNumerologyLibrary, RELATION_TYPES, type NumerologyLibrary } from './content.ts';
import { numerologySummaries } from './summary.ts';
import { buildContext, loadTransformationReadingLibrary, transformationOverview, yearReading, type TransformationLibrary } from './transformation-reading.ts';
import { TRANSFORMATION_METHOD, transformationYears } from './transformation.ts';
import { existsSync } from 'node:fs';
import { psychicNumber, VEDIC_METHOD } from './vedic.ts';
import { vedicReading, vedicRelation } from './vedic-reading.ts';
import { loadVedicLibrary, VEDIC_CONTENT_DIR, type VedicLibrary } from './vedic-content.ts';
import {
  ADULT_AGE, challengeText, entry, joinTr, meaning, numberText, personalityText, pinnacleText, relationshipText, resultView, soulPersonalityText, soulText, themeText, yearText,
} from './reading.ts';

/**
 * Numeroloji Merkezi uç noktaları (K32). Hesaplar src/numerology/calc.ts'te, metinler içerik dosyalarındadır.
 * Erişim (K32 + K11 korunarak): ücretsiz → yaşam yolu, rakam matrisi, usta/karmik (yaşam yolundan), rehber, bugünün evrensel sayısı.
 * Premium → isim sayıları (ifade, ruh arzusu, kişilik), kişisel yıl/ay/gün ve 9 yıllık döngü, ilişki, yaşam döngüleri,
 * seçilen tarih ve kişisel gün. Denetim sunucudadır (403 PREMIUM_REQUIRED).
 * Gizlilik: doğum adı yalnızca istek sırasında bellekte işlenir; veritabanına ve loga yazılmaz (K32-2 önerisi, K22-A ilkesi).
 */

const DateQ = z.iso.date();
const DayQuery = z.object({ date: DateQ.optional() }).strict();
const CyclesQuery = z.object({ date: DateQ.optional() }).strict();
const RelQuery = z.object({ b: z.uuid(), tur: z.enum(RELATION_TYPES).default('romantik') }).strict();
const NameBody = z.object({ dogumAdi: z.string().min(1).max(NAME_MAX), guncelAd: z.string().max(NAME_MAX).optional() }).strict();
const UniversalQuery = z.object({ date: DateQ.optional() }).strict();
/** Dönüşüm Yılları: doğum adı isteğe bağlı (isim sayıları Genel Yorum'a katılır); saklanmaz. */
const TransformBody = z.object({ dogumAdi: z.string().min(1).max(NAME_MAX).optional() }).strict();
const YearParam = z.coerce.number().int().min(1800).max(2600);

export function registerNumerologyRoutes(app: FastifyInstance, deps: AuthDeps, appTimeZone = 'Europe/Istanbul', lib: NumerologyLibrary = loadNumerologyLibrary(),
  tlib: TransformationLibrary = loadTransformationReadingLibrary()): void {
  const { db } = deps;
  const surum = { yontem: METHOD_VERSION, icerik: lib.version };
  const today = (): CivilDate => calendarDateIn(deps.now(), appTimeZone);
  // Genel Özet (talimat: Tüm modüllerde Genel Özet standardı): her menünün yorumlarının sentezi; aynı istekte, kurala dayalı
  const ozet = numerologySummaries(lib);
  const trDate = (d: CivilDate) => `${String(d.day).padStart(2, '0')}.${String(d.month).padStart(2, '0')}.${d.year}`;
  const iso = (d: CivilDate) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
  const premium = (userId: string) => isPremium(db, userId, deps.now());
  /** Bugünkü tam yaş. 18 yaş altında yetişkin temaları (iş yaşamı) okul/oyun metniyle değişir (reading.ts ADULT_AGE). */
  const ageOn = (b: CivilDate, d: CivilDate) => d.year - b.year - (d.month < b.month || (d.month === b.month && d.day < b.day) ? 1 : 0);
  const bad = (reply: FastifyReply, message = 'Geçersiz istek.') => reply.status(400).send({ error: 'BAD_REQUEST', message });

  /** Oturum + profil sahipliği + doğum tarihi. Hata durumunda yanıtı gönderip null döner. */
  async function loadProfile(request: FastifyRequest, reply: FastifyReply, publicId: string) {
    const user = await requireUser(deps, request, reply);
    if (!user) return null;
    const id = await ownedProfileId(db, user.userId, publicId);
    if (!id) {
      void reply.status(404).send({ error: 'NOT_FOUND', message: 'Kayıt bulunamadı.' });
      return null;
    }
    // K104: pasif profil üzerinden yeni analiz alınamaz
    if (!(await ensureActiveProfile(db, user.userId, id, deps.now(), deps.profileLimits ?? DEFAULT_PROFILE_LIMITS, reply))) return null;
    const { rows } = await db.query<{ birth_date: string; label: string }>('select birth_date::text as birth_date, label from birth_profiles where id = $1', [id]);
    return { userId: user.userId, birth: parseDate(rows[0]!.birth_date), label: rows[0]!.label, publicId };
  }
  type P = { Params: { profileId: string } };
  // Vedik numeroloji (K99): içerik dosyaları yoksa (geliştirme sırasında) uç nokta 503 döner; Pisagor menüleri etkilenmez.
  const vlib: VedicLibrary | null = existsSync(new URL('sayilar.json', VEDIC_CONTENT_DIR)) ? loadVedicLibrary() : null;
  const view = (r: NumResult) => resultView(lib, r);

  // Rehber ve sayı anlamları. K106 (29.11.2026 kullanıcı kararı): numerolojinin tamamı Premium; Rehber de oturum ve Premium ister.
  app.get('/v1/numerology/rehber', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!(await premium(user.userId))) return premiumRequired(reply, 'Numeroloji Rehberi');
    return {
    bolumler: lib.guide,
    sayilar: Object.fromEntries(Object.entries(lib.numbers).map(([n, e]) => [n, { ad: e.ad, anahtar: e.anahtar, genel: e.genel, guclu: e.guclu, gelisim: e.gelisim, iliski: e.iliski, is: e.is, soru: e.soru }])),
    karmik: lib.karmic,
    surum,
    };
  });

  // 1 · Yaşam yolu (ücretsiz).
  // K105 (29.11.2026 kullanıcı kararı): numeroloji Premium'dur (yalnız Rehber, karar bekliyor). Kilit sunucuda.
  app.get<P>('/v1/profiles/:profileId/numerology/life-path', async (request, reply) => {
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Yaşam yolu');
    const r = lifePath(p.birth);
    const v = view(r);
    const age = ageOn(p.birth, today());
    return { profil: { etiket: p.label, dogumTarihi: iso(p.birth) }, sonuc: v, anlam: meaning(lib, r.value, 'Yaşam yolu', age), genelOzet: ozet.yasamYolu(r.value, r.master, v.karmik?.ad ?? null, age < ADULT_AGE), surum };
  });

  // 2–3 · İsim sayıları (Premium, K11). Ad saklanmaz.
  app.post<P>('/v1/profiles/:profileId/numerology/name', async (request, reply) => {
    const body = NameBody.safeParse(request.body);
    if (!body.success) return bad(reply);
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'İsim numerolojisi');
    const age = ageOn(p.birth, today());
    try {
      const analyze = (raw: string) => {
        const name = parseName(raw);
        const ex = expression(name);
        const soul = (() => { try { return soulUrge(name); } catch { return null; } })();
        const pers = (() => { try { return personality(name); } catch { return null; } })();
        return {
          ad: name.original,
          hesaplananAd: name.normalized,
          ifade: { sonuc: view(ex), anlam: meaning(lib, ex.value, 'İfade sayısı', age) },
          ruhArzusu: soul ? { sonuc: view(soul), metin: soulText(lib, soul.value) } : null,
          kisilik: pers ? { sonuc: view(pers), metin: personalityText(lib, pers.value) } : null,
          birlikte: soul && pers ? soulPersonalityText(lib, soul.value, pers.value) : null,
          harfler: letterTable(name),
        };
      };
      const dogum = analyze(body.data.dogumAdi);
      const guncel = body.data.guncelAd?.trim() ? analyze(body.data.guncelAd) : null;
      const ruhS = dogum.ruhArzusu?.sonuc.deger ?? null, kisS = dogum.kisilik?.sonuc.deger ?? null;
      return {
        // İsim ekranı ve Ruh Arzusu ve Kişilik ekranı (ikincisinde "Ruh ve kişilik dengesi" bölümünün yerini alır)
        genelOzet: {
          isim: ozet.isim({ ifade: dogum.ifade.sonuc.deger, ruh: ruhS, kisilik: kisS, guncel: guncel?.ifade.sonuc.deger ?? null }),
          ruh: ruhS !== null && kisS !== null ? ozet.ruh({ ruh: ruhS, kisilik: kisS, ifade: dogum.ifade.sonuc.deger }) : null,
        },
        dogumAdi: dogum,
        guncelAd: guncel,
        fark: guncel ? (guncel.ifade.sonuc.deger === dogum.ifade.sonuc.deger
          ? 'Doğum adınız ile güncel adınızın ifade sayısı aynı; iki ad benzer sembolik temaları taşıyor.'
          : `Doğum adınızın ifade sayısı ${dogum.ifade.sonuc.deger}, güncel adınızınki ${guncel.ifade.sonuc.deger}. Numeroloji geleneğinde doğum adı temel, güncel ad ise bugün nasıl tanındığınıza ilişkin bir katman olarak ayrı ayrı yorumlanır.`) : null,
        yontem: 'Pisagor tablosu; Ç→C, Ğ→G, I/İ→I, Ö→O, Ş→S, Ü→U; Y sessiz sayılır; kelime toplamları birleştirilip indirgenir, usta sayılar korunur.',
        surum,
      };
    } catch (err) {
      if (err instanceof NumerologyInputError) return reply.status(422).send({ error: 'INVALID_NAME', message: err.message });
      throw err;
    }
  });

  // 4 · Kişisel yıl, ay, gün ve 9 yıllık döngü (Premium, K11).
  app.get<P>('/v1/profiles/:profileId/numerology/cycles', async (request, reply) => {
    const q = CyclesQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Kişisel yıl, ay ve gün');
    let d: CivilDate;
    try { d = q.data.date ? parseDate(q.data.date) : today(); } catch { return bad(reply, 'Geçersiz tarih.'); }
    const py = personalYear(p.birth, d.year);
    const pm = personalMonth(p.birth, d.year, d.month);
    const pd = personalDay(p.birth, d);
    return {
      tarih: iso(d),
      yil: { sonuc: view(py), metin: yearText(lib, d.year, py.value) },
      ay: { sonuc: view(pm), metin: themeText(lib, pm.value) },
      gun: { sonuc: view(pd), metin: themeText(lib, pd.value) },
      dongu: nineYearCycle(p.birth, d.year).map((x) => ({ yil: x.year, sayi: x.number, tema: joinTr(entry(lib, x.number).anahtar.slice(0, 2)) })),
      genelOzet: ozet.donem({ yil: d.year, py: py.value, pm: pm.value, pd: pd.value, next: personalYear(p.birth, d.year + 1).value }),
      surum,
    };
  });

  // 6 · Yaşam döngüleri: dört zirve, dört zorluk (Premium).
  app.get<P>('/v1/profiles/:profileId/numerology/life-cycles', async (request, reply) => {
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Yaşam döngüleri');
    const c = lifeCycles(p.birth);
    return {
      genelOzet: ozet.donguler({ yil: today().year, donemler: c.periods.map((x) => ({ no: x.index, yilBaslangic: x.fromYear, yilBitis: x.toYear, zirve: x.pinnacle.value, zorluk: x.challenge.value })) }),
      bilesenler: { gun: c.components.day, ay: c.components.month, yil: c.components.year },
      kural: c.rule,
      donemler: c.periods.map((x) => ({
        no: x.index, yasBaslangic: x.fromAge, yasBitis: x.toAge, yilBaslangic: x.fromYear, yilBitis: x.toYear,
        zirve: { sonuc: view(x.pinnacle), metin: pinnacleText(lib, x.index, x.pinnacle.value) },
        zorluk: { sonuc: view(x.challenge), metin: challengeText(lib, x.challenge.value) },
      })),
      surum,
    };
  });

  // 7 · Doğum sayı matrisi (ücretsiz).
  /**
   * Dönüşüm Yılları (talimat docs/talimatlar/donusum-yillari.md; K92-A kural tabanlı, K93). Erişim: Yaşam Döngüleri gibi Premium
   * (K11 korunur). Hesap ve metin her istekte deterministik olarak üretilir (yapay zekâ ve dış API yok); yanıt profil doğum
   * bilgisine bağlıdır, profil güncelleştirilince (K88) sonraki istek yeni sonucu verir. Doğum adı yalnız istek gövdesinde
   * gelir, saklanmaz ve loga yazılmaz.
   */
  const transformName = (raw: string | undefined) => (raw?.trim() ? parseName(raw) : null);
  app.post<P>('/v1/profiles/:profileId/numerology/donusum', async (request, reply) => {
    const body = TransformBody.safeParse(request.body ?? {});
    if (!body.success) return bad(reply);
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Dönüşüm Yılları');
    try {
      const name = transformName(body.data.dogumAdi);
      const now = today();
      const o = transformationOverview(buildContext(p.birth, lib, tlib), now.year, name);
      const core = { yasamYolu: lifePath(p.birth).value, dogumGunu: birthdayNumber(p.birth).value, kader: name ? expression(name).value : null };
      return { profil: { etiket: p.label, dogumTarihi: iso(p.birth), yas: ageOn(p.birth, now), ...core }, bugun: iso(now), ...o, surum: { ...surum, donusum: TRANSFORMATION_METHOD, donusumIcerik: tlib.version } };
    } catch (err) {
      if (err instanceof NumerologyInputError) return reply.status(422).send({ error: 'INVALID_NAME', message: err.message });
      throw err;
    }
  });
  app.post<{ Params: { profileId: string; year: string } }>('/v1/profiles/:profileId/numerology/donusum/:year', async (request, reply) => {
    const body = TransformBody.safeParse(request.body ?? {});
    const year = YearParam.safeParse(request.params.year);
    if (!body.success || !year.success) return bad(reply);
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Dönüşüm Yılları');
    const ty = transformationYears(p.birth).years.find((y) => y.year === year.data);
    if (!ty) return reply.status(404).send({ error: 'NOT_TRANSFORMATION_YEAR', message: 'Bu yıl hesaplanan dönüşüm yıllarınız arasında değil.' });
    return { ...yearReading(buildContext(p.birth, lib, tlib), ty, today().year), surum: { ...surum, donusum: TRANSFORMATION_METHOD, donusumIcerik: tlib.version } };
  });

  app.get<P>('/v1/profiles/:profileId/numerology/matrix', async (request, reply) => {
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Doğum sayı matrisi');
    const m = digitMatrix(p.birth);
    return {
      rakamlar: m.digits, sayilar: m.counts, izgara: m.grid, tekrar: m.repeated, eksik: m.missing,
      genelOzet: ozet.matris({ sayilar: m.counts, eksik: m.missing, seed: iso(p.birth) }),
      anlamlar: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, numberText(lib, n)])),
      not: 'Bu tablo, doğum tarihindeki rakamların sıklığını gösterir (sıfırlar alınmaz) ve Lo Shu sisteminden bağımsızdır. Bulunmayan sayılar kişisel bir kusur ya da yetenek eksikliği anlamına gelmez.',
      surum,
    };
  });

  // 8 · Usta ve karmik sayılar: ücretsizde yaşam yolundan; Premium'da doğum günü sayısı da (K24-A). İsim tespiti isim ekranında.
  app.get<P>('/v1/profiles/:profileId/numerology/special', async (request, reply) => {
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Usta ve karmik sayılar');
    const full = true; // K105: menü tamamen Premium
    const sources: Array<{ anahtar: string; ad: string; r: NumResult }> = [{ anahtar: 'yasam-yolu', ad: 'Yaşam yolu', r: lifePath(p.birth) }];
    if (full) sources.push({ anahtar: 'dogum-gunu', ad: 'Doğum günü', r: birthdayNumber(p.birth) });
    // Denetim 06.12.2026 (bulgu 5): aynı usta/karmik sayı yaşam yolu ve doğum gününde birlikte çıkarsa tek kayıt; kaynaklar birlikte anılır
    const byNumber = (xs: Array<{ ad: string; n: number }>) => [...new Set(xs.map((x) => x.n))].map((n) => ({
      kaynak: joinTr(xs.filter((x) => x.n === n).map((x, i) => (i === 0 ? x.ad : x.ad.toLocaleLowerCase('tr-TR')))), sayi: n,
    }));
    const usta = byNumber(sources.filter((s) => s.r.master).map((s) => ({ ad: s.ad, n: s.r.value }))).map((u) => ({ ...u, metin: entry(lib, u.sayi).genel }));
    const karmik = byNumber(sources.filter((s) => s.r.karmic !== null).map((s) => ({ ad: s.ad, n: s.r.karmic! }))).map((k) => ({ ...k, ...lib.karmic[String(k.sayi)]! }));
    return {
      genelOzet: ozet.ozel({ usta, karmik }),
      tespitler: sources.map((s) => ({ kaynak: s.anahtar, ad: s.ad, sonuc: view(s.r) })),
      usta,
      karmik,
      kilitli: full ? [] : ['dogum-gunu', 'isim'],
      yontem: 'Karmik borç (13/4, 14/5, 16/7, 19/1) yalnızca yaşam yolu, ifade, ruh arzusu ve kişilik sayılarının indirgeme zinciri ile doğum günü sayısında işaretlenir.',
      surum,
    };
  });

  // Vedik numeroloji (K99, K100): doğum günü sayısı (kitapta psychic number), bileşik gün, kader sayısı, gezegen, takvim, yıl sayısı.
  // Pisagor menülerinden ayrı (iki sistem karıştırılmaz). Premium.
  app.get<P>('/v1/profiles/:profileId/numerology/vedik', async (request, reply) => {
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Vedik numeroloji');
    if (!vlib) return reply.status(503).send({ error: 'NOT_READY', message: 'Bu bölüm hazırlanıyor.' });
    // Denetim 06.12.2026: metin kişinin hesaplanan değerlerine bağlanır ve yaşa göre süzülür (vedic-reading.ts)
    const now = today();
    return {
      profil: { etiket: p.label },
      ...vedicReading(vlib, p.birth, now, ageOn(p.birth, now)),
      yontem: 'Doğum günü sayısı ayın gününden, kader sayısı doğum tarihinin bütün rakamlarından, yıl sayısı ay, gün, yılın son iki hanesi ve doğum gününün o yıl denk geldiği günün sayısından hesaplanır; usta sayı kullanılmaz. Yıl sayısı doğum gününden bir sonraki doğum gününe kadar geçerlidir.',
      surum: { ...surum, vedik: VEDIC_METHOD, vedikIcerik: vlib.version },
    };
  });

  // 9 · Özel tarih: bugünün evrensel sayısı ücretsiz (oturumsuz); başka tarih Premium.
  app.get('/v1/numerology/universal-day', async (request, reply) => {
    const q = UniversalQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    const t = today();
    let d: CivilDate;
    try { d = q.data.date ? parseDate(q.data.date) : t; } catch { return bad(reply, 'Geçersiz tarih.'); }
    // K105: evrensel gün (bugün dahil) Premium; oturum gerekir
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    if (!(await premium(user.userId))) return premiumRequired(reply, iso(d) !== iso(t) ? 'Seçilen tarihin analizi' : 'Bugünün sayısı');
    const r = universalDay(d);
    return { tarih: iso(d), bugun: iso(d) === iso(t), sonuc: view(r), metin: numberText(lib, r.value), surum };
  });

  // 9 · Özel tarih: aynı tarihte kişisel gün (Premium; kişisel döngü K11).
  app.get<P>('/v1/profiles/:profileId/numerology/day', async (request, reply) => {
    const q = DayQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    const p = await loadProfile(request, reply, request.params.profileId);
    if (!p) return reply;
    if (!(await premium(p.userId))) return premiumRequired(reply, 'Kişisel gün');
    let d: CivilDate;
    try { d = q.data.date ? parseDate(q.data.date) : today(); } catch { return bad(reply, 'Geçersiz tarih.'); }
    const pd = personalDay(p.birth, d);
    const u = universalDay(d);
    return { tarih: iso(d), kisiselGun: { sonuc: view(pd), metin: themeText(lib, pd.value) }, evrenselGun: { sonuc: view(u), metin: numberText(lib, u.value) }, genelOzet: ozet.tarih({ tarih: trDate(d), u: u.value, pd: pd.value }), surum };
  });

  // 5 · İlişki numerolojisi (Premium): iki profilin yaşam yolu.
  app.get<P>('/v1/profiles/:profileId/numerology/relationship', async (request, reply) => {
    const q = RelQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    const a = await loadProfile(request, reply, request.params.profileId);
    if (!a) return reply;
    const bid = await ownedProfileId(db, a.userId, q.data.b);
    if (!bid) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Kayıt bulunamadı.' });
    if (!(await ensureActiveProfile(db, a.userId, bid, deps.now(), deps.profileLimits ?? DEFAULT_PROFILE_LIMITS, reply))) return reply;
    if (!(await premium(a.userId))) return premiumRequired(reply, 'İlişki numerolojisi');
    const { rows } = await db.query<{ birth_date: string; label: string }>('select birth_date::text as birth_date, label from birth_profiles where id = $1', [bid]);
    const bBirth = parseDate(rows[0]!.birth_date);
    const la = lifePath(a.birth);
    const lb = lifePath(bBirth);
    return {
      kisi1: { etiket: a.label, yasamYolu: view(la) },
      kisi2: { etiket: rows[0]!.label, yasamYolu: view(lb) },
      yorum: relationshipText(lib, la.value, lb.value, q.data.tur),
      // Vedik bakış (K99): iki kişinin doğum günü sayılarının ilişkisi (her iki yönden); içerik yoksa null
      // Denetim 06.12.2026 (bulgu 1): türden bağımsız, hükümsüz metin; seçilen tür giriş cümlesinde; 18 yaş altı varsa yaşa göre süzülür
      vedik: vlib ? vedicRelation(vlib, psychicNumber(a.birth).sayi, psychicNumber(bBirth).sayi, { id: q.data.tur, ad: lib.relationTypes[q.data.tur].ad },
        Math.min(ageOn(a.birth, today()), ageOn(bBirth, today()))) : null,
      genelOzet: ozet.iliski({ e1: a.label, e2: rows[0]!.label, a: la.value, b: lb.value, tur: lib.relationTypes[q.data.tur].ad }),
      surum,
    };
  });
}
