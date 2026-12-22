import { progressionSummaries } from '../interpretation/astro/progression-summary.ts';
import { srSummaries } from '../interpretation/astro/sr-summary.ts';
import { transitSummaries } from '../interpretation/astro/transit-summary.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteHandlerMethod } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { isPremium, premiumRequired } from '../billing/entitlements.ts';
import { ownedProfileId } from '../profiles/routes.ts';
import { defaultFriendName, friendLink } from '../friends/friends.ts';
import { friendModel, friendSafeSynastry } from '../friends/friend-safe.ts';
import { DEFAULT_PROFILE_LIMITS, ensureActiveProfile } from '../profiles/capacity.ts';
import { isValidTimeZone } from '../profiles/validation.ts';
import { loadAstroLibrary, type AstroLibrary } from '../interpretation/content/astro.ts';
import { sadeDonem, sadeEv, sadeNatalChart, sadeTransit } from '../interpretation/sade/sade.ts';
import { aspectValence } from '../interpretation/consistency.ts';
import { interpretElements } from '../interpretation/astro/element-reading.ts';
import { interpretNatal } from '../interpretation/astro/natal-reading.ts';
import { interpretComposite } from '../interpretation/astro/composite-reading.ts';
import { loadCompositeTexts } from '../interpretation/content/composite-content.ts';
import { computeComposite } from './composite.ts';
import { ASTROCARTO_FREE, ASTROCARTO_VERSION, CITY_MAP_KM, CITY_MAP_VERSION, CITY_PLANETS, lineBases, mapLines } from './city-map.ts';
import { computeDavison } from './davison.ts';
import { dayIngress } from './moon-range.ts';
import { LUNAR_RETURN_VERSION, lunarReturn } from './lunar-return.ts';
import { citiesByPlanet, cityReading, davisonFull, davisonNot, davisonSade, lineTexts, relocationReading, lunarFull, lunarSade } from '../interpretation/astro/new-charts.ts';
import { interpretProgressions, interpretSolarReturn, interpretTransits } from '../interpretation/astro/periodic-readings.ts';
import { interpretProgressionPeriod } from '../interpretation/astro/progression-reading.ts';
import { describeEvents, interpretProgressedMoon } from '../interpretation/astro/progressed-moon-reading.ts';
import { localStamp, moonAspects, moonCycle, moonEvents } from './progressed-moon-cycle.ts';
import { chartAt, computeNatal, type NatalResult, type NodeType } from './natal.ts';
import { effectiveSettings, saveSettings, savedSettings, type EffectiveSettings } from './calc-settings.ts';
import { explainEvent, loadDailyContent } from './daily-personal.ts';
import { weeklySade, weeklySummary } from '../interpretation/astro/daily-summary.ts';
import { dailyPacket, DAILY_ENGINE_VERSION, skyPacket, type SkyPacket } from './daily-engine.ts';
import { chartFingerprint, DailyCache } from './daily-cache.ts';
import { DAILY_ORB_POLICY } from './orb-policy.ts';
import { DAILY_READING_VERSION, dailyOrbNote, dailyReading, loadDailyYorum, skyReading, type DailyReading } from '../interpretation/astro/daily-reading.ts';
import { periodRange, periodReading } from '../interpretation/astro/period-reading.ts';
import { oneCikanYil, yearReading } from '../interpretation/astro/year-reading.ts';
import { checkDaily, sanitizeDaily } from '../interpretation/astro/daily-check.ts';
import { generalPersonalDiffers, loadSignContent, weeklySignReading } from './sign-weekly.ts';
import { houseOf, SIGNS, type Sign } from './zodiac.ts';
import { DECLINATION_METHOD, DECLINATION_METHOD_EN, declinationAspects } from './declinations.ts';
import { rulerOf, STRENGTH_METHOD, STRENGTH_METHOD_EN } from './dignities.ts';
import { MOTION_METHOD, MOTION_METHOD_EN } from './motion.ts';
import { ADVANCED_METHOD, ADVANCED_METHOD_EN, midpoints, moonPhase, partOfFortune } from './advanced.ts';
import { asteroids, bigThree, chartRuler, dispositors, elementsAndModalities, FIXED_STAR_METHOD, FIXED_STAR_METHOD_EN, fixedStars, FORMATION_METHOD, FORMATION_METHOD_EN, houseDistributions, houseRulers, nodesAndLilith, planetStrengths } from './natal-details.ts';
import { natalFormations } from './formations.ts';
import { EphemerisError, HOUSE_SYSTEMS, type HouseSystem } from '../ephemeris/swiss.ts';
import { EPHEMERIS_RANGE_MESSAGE, queryOutOfRange } from './ephemeris-range.ts';
import { calendarDateIn, toIsoDate } from '../domain/full-date.ts';
import { MAX_YEAR, MIN_YEAR, natalSolarAspects, progressions, ReturnRangeError, solarReturn } from './returns.ts';
import { solarReturnDetails, srCalcInfo, SR_DETAILS_VERSION } from './solar-return-details.ts';
import { solarReturnTimeline } from './solar-return-timeline.ts';
import { aspectOrbWindow, METHOD_TEXT, PROGRESSION_ENGINE_VERSION, progressedMoon, progressedState, progressionAspects, progressionTimeline, solarArcState } from './progression-engine.ts';
import { MOON_CAL_MAX_YEAR, MOON_CAL_MIN_YEAR, moonCalendar } from './moon-calendar.ts';
import { planetaryHours } from './planetary-hours.ts';
import { SKY_MAX_YEAR, SKY_MIN_YEAR } from './sky.ts';
import { computeSynastry } from './synastry.ts';
import { synastryModel } from './synastry-model.ts';
import { interpretSynastryModel, RELATIONS, type Relation } from '../interpretation/astro/synastry-reading.ts';
import { L, L as tl, locale, localeKey } from '../i18n/locale.ts';
import { MAX_TIMELINE_DAYS, splitApproximateHits, TRANSIT_ORB, transitsAt, transitTimeline } from './transits.ts';
import { activeTransits, importanceMethod, lifeAreas, TRANSIT_ANALYSIS_VERSION, transitPlanets } from './transit-analysis.ts';
import { holisticTransitReading, lifeAreaText, transitText } from '../interpretation/astro/transit-reading.ts';
import { interpretSolarReturnYear } from '../interpretation/astro/solar-return-reading.ts';

const AMBIGUOUS = z.enum(['earlier', 'later']).optional();
/** Harita ayarları (K33): ev sistemi (Placidus dışı Premium, K11) ve düğüm türü; haritanın, yorumun ve ayrıntıların hepsine aynı uygulanır. */
const Settings = {
  houseSystem: z.enum(Object.keys(HOUSE_SYSTEMS) as [HouseSystem, ...HouseSystem[]]).optional(),
  node: z.enum(['true', 'mean']).optional(),
};
const ChartQuery = z.object({ ambiguousChoice: AMBIGUOUS, ...Settings }).strict();
// amac=pdf: Profesyonel Rapor PDF'i için yapılan istek (kullanım takibinde PDF oluşturma sayılır; yanıt aynıdır).
const ReadingQuery = z.object({ derinlik: z.enum(['kisa', 'ayrintili']).default('kisa'), amac: z.enum(['pdf']).optional(), ambiguousChoice: AMBIGUOUS, ...Settings }).strict();
const TransitQuery = z.object({ at: z.iso.datetime({ offset: true }).optional(), ambiguousChoice: AMBIGUOUS }).strict();
/**
 * Solar Return dönüş konumu (talimat §4, K51, 24.11.2026): doğum yeri (varsayılan), yaşadığı şehir (K44 verisi) ya da farklı
 * bir şehir (saklanmaz; yalnızca bu istekte). Eski istemciler için konum verilmeden enlem/boylam gönderilirse "diger" sayılır.
 */
const placeName = z.string().trim().min(1).max(120).refine((v) => !v.includes('\u0000'));
const SR_PLACE = {
  konum: z.enum(['dogum', 'ikamet', 'diger']).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  timeZone: z.string().max(64).refine(isValidTimeZone).optional(),
  yerAdi: placeName.optional(),
};
const SolarReturnQuery = z
  .object({
    year: z.coerce.number().int().min(MIN_YEAR).max(2399),
    ...SR_PLACE,
    ambiguousChoice: AMBIGUOUS,
  })
  .strict()
  .refine((q) => (q.latitude === undefined) === (q.longitude === undefined), { message: tl('Enlem ve boylam birlikte verilmeli.', 'Latitude and longitude must be given together.') });
/**
 * İlerletilmiş Haritalar (talimat 24.11.2026): ark = solar ark yöntemi (gerçek / Naibod), eksen = İP eksen yöntemi,
 * baslangic/bitis = zaman çizelgesi aralığı (gerçek tarih; varsayılan seçilen tarihten 1 yıl önce – 4 yıl sonra, en çok 20 yıl).
 */
const ProgressionQuery = z.object({
  date: z.iso.date().optional(),
  ark: z.enum(['gercek', 'naibod']).optional(),
  eksen: z.enum(['gunes-ra-arki', 'naibod-ra']).optional(),
  baslangic: z.iso.date().optional(),
  bitis: z.iso.date().optional(),
  ambiguousChoice: AMBIGUOUS,
}).strict();
const MoonQuery = z.object({
  date: z.iso.date().optional(),
  aralik: z.enum(['1', '3', '5', '10']).optional(),
  ark: z.enum(['gercek', 'naibod']).optional(),
  eksen: z.enum(['gunes-ra-arki', 'naibod-ra']).optional(),
  ambiguousChoice: AMBIGUOUS,
}).strict();
/** İlerletilmiş Ay modülü yanıt önbelleği (talimat §12: uzun aralıklar). Anahtar hesap girdilerinden; profil değişince anahtar değişir. */
const MOON_CACHE = new Map<string, unknown>();
const MOON_CACHE_MAX = 300;
const SynastryQuery = z.object({ a: z.uuid(), b: z.uuid(), iliski: z.enum(RELATIONS as [Relation, ...Relation[]]).optional() }).strict();
const FriendSynastryQuery = z.object({ iliski: z.enum(RELATIONS as [Relation, ...Relation[]]).optional() }).strict();
const SkyQuery = z.object({ date: z.iso.date().optional(), timeZone: z.string().max(64).optional() }).strict();
const MoonCalendarQuery = z
  .object({
    year: z.coerce.number().int().min(MOON_CAL_MIN_YEAR).max(MOON_CAL_MAX_YEAR).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    timeZone: z.string().max(64).optional(),
  })
  .strict()
  .refine((q) => (q.year === undefined) === (q.month === undefined), { message: tl('Yıl ve ay birlikte verilmeli.', 'Year and month must be given together.') });
const PlanetaryHoursQuery = z
  .object({
    date: z.iso.date().optional(),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    timeZone: z.string().max(64),
  })
  .strict();
const SettingsBody = z.object({ evSistemi: Settings.houseSystem, dugum: Settings.node, yoneticilik: z.enum(['modern', 'geleneksel']).optional() }).strict();
/**
 * Gün sınırları ve saatlerin saat dilimi (İngilizce sürüm, 22.12.2026): İngilizce uygulama cihazın saat dilimini gönderir;
 * verilmezse uygulama saat dilimi (Europe/Istanbul). Türkçe istemci göndermez, yanıtı değişmez.
 */
const ClientTimeZone = z.string().max(64).refine(isValidTimeZone).optional();
// hafta: bu haftaya göre kaç hafta ileri/geri (timeZone verilmişse o saat diliminde, yoksa uygulama saat diliminde).
const WeeklyQuery = z.object({ date: z.iso.date().optional(), hafta: z.coerce.number().int().min(-520).max(520).optional(), timeZone: ClientTimeZone }).strict();
const DailyQuery = z.object({ date: z.iso.date().optional(), ambiguousChoice: AMBIGUOUS, timeZone: ClientTimeZone, ...Settings }).strict();
const PeriodQuery = z.object({ tur: z.enum(['hafta', 'ay', 'yil']), date: z.iso.date().optional(), ambiguousChoice: AMBIGUOUS, timeZone: ClientTimeZone }).strict();
const LunarReturnQuery = z.object({ date: z.iso.date().optional(), ambiguousChoice: AMBIGUOUS }).strict();
const CityMapQuery = z
  .object({ latitude: z.coerce.number().min(-90).max(90).optional(), longitude: z.coerce.number().min(-180).max(180).optional(), ambiguousChoice: AMBIGUOUS })
  .strict()
  .refine((q) => (q.latitude === undefined) === (q.longitude === undefined), { message: tl('Enlem ve boylam birlikte verilmeli.', 'Latitude and longitude must be given together.') });
const AstroCartoQuery = z.object({ ambiguousChoice: AMBIGUOUS }).strict();
const RelocationBody = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict();
const TimelineQuery = z.object({ from: z.iso.date(), to: z.iso.date(), ambiguousChoice: AMBIGUOUS }).strict();
const TransitAnalysisQuery = z.object({ at: z.iso.datetime({ offset: true }).optional(), ay: z.enum(['0', '1']).optional(), ambiguousChoice: AMBIGUOUS }).strict();

type ProfileBirthRow = {
  birth_date: string;
  birth_time: string | null;
  birth_time_accuracy: string;
  latitude: string | number | null;
  longitude: string | number | null;
  time_zone: string | null;
  residence_place_name: string | null;
  residence_latitude: string | number | null;
  residence_longitude: string | number | null;
  residence_time_zone: string | null;
};

/**
 * Doğum haritası. Ev sistemi şimdilik Placidus'a, açılar ana açılara sabittir;
 * ev sistemi seçimi ve küçük açılar Premium yetki altyapısıyla açılacak (K11, K16).
 */
/** Yaş yılı (solar return): seçilen yıl hangisi olursa olsun doğru okunur. */
const SADE_YIL = 'Bu yaş yılınızda';
const sunHouse = (c: { readonly bodies: ReadonlyArray<{ readonly key: string; readonly house: number | null }> }) => c.bodies.find((b) => b.key === 'sun')?.house ?? null;

export function registerAstrologyRoutes(app: FastifyInstance, deps: AuthDeps, appTimeZone = 'Europe/Istanbul', astro: AstroLibrary = loadAstroLibrary()): void {
  const { db } = deps;

  /**
   * Efemeris aralığı (denetim bulgu 19): bu dosyadaki her uç, sorgudaki tarih/yıl efemeris aralığının dışındaysa 422 döner;
   * hesap sırasında tarama aralığı aşarsa (EphemerisError) 500 yerine aynı 422. Yalnız bu fonksiyonda tanımlanan rotalara
   * uygulanır (`own` sonda kapanır). Efemeris dosyalarının varlığı başlangıçta initEphemeris ile doğrulandığından bu hata
   * çalışma anında yalnız aralık dışı tarihten gelir.
   */
  let own = true;
  const rangeError = (reply: FastifyReply) => reply.status(422).send({ error: 'EPHEMERIS_RANGE', message: EPHEMERIS_RANGE_MESSAGE });
  app.addHook('onRoute', (route) => {
    if (!own) return;
    const handler = route.handler as RouteHandlerMethod;
    // Ön denetim yalnız profil uçlarında: genel uçların (haftalık burç, gökyüzü, Ay takvimi 1900–2100) kendi ürün aralığı var ve
    // aralık dışı değerde 400 BAD_QUERY dönmeye devam eder (billing/gating.test). Efemeris hatası yakalama bütün uçlarda.
    const precheck = route.url.startsWith('/v1/profiles/');
    route.handler = async function (this: FastifyInstance, request, reply) {
      if (precheck && queryOutOfRange(request.query)) return rangeError(reply);
      try {
        return await handler.call(this, request, reply);
      } catch (err) {
        if (err instanceof EphemerisError) {
          request.log.warn({ err }, 'efemeris aralığı dışında hesap');
          return rangeError(reply);
        }
        throw err;
      }
    };
  });

  /** Gösterim saat dilimi (yalnız sunum; hesap UTC): yaşadığı yer, yoksa doğum yeri, o da yoksa Türkiye. */
  const displayTimeZone = (l: { readonly residence?: { readonly timeZone: string } | null; readonly timeZone?: string | null }) =>
    l.residence?.timeZone ?? (l.timeZone && l.timeZone !== 'UTC' ? l.timeZone : 'Europe/Istanbul');

  /** Oturum + sahiplik + doğum verisi → doğum haritası. Hata durumunda yanıtı gönderip null döner. */
  async function loadNatal(
    request: FastifyRequest,
    reply: FastifyReply,
    ambiguousChoice: 'earlier' | 'later' | undefined,
    profileId: string = (request.params as { profileId: string }).profileId,
    settings: { houseSystem?: HouseSystem | undefined; node?: NodeType | undefined; minorAspects?: boolean } = {},
  ): Promise<{ result: Extract<NatalResult, { ok: true }>; accuracy: string; userId: string; ayarlar: EffectiveSettings; timeZone: string; residence: { placeName: string; latitude: number; longitude: number; timeZone: string } | null } | null> {
    const user = await requireUser(deps, request, reply);
    if (!user) return null;
    const id = await ownedProfileId(db, user.userId, profileId);
    if (!id) {
      void reply.status(404).send({ error: 'NOT_FOUND', message: tl('Kayıt bulunamadı.', 'Record not found.') });
      return null;
    }
    // K104: pasif profil (Premium bitince ücretsiz sınırın dışında) üzerinden yeni analiz alınamaz
    if (!(await ensureActiveProfile(db, user.userId, id, deps.now(), deps.profileLimits ?? DEFAULT_PROFILE_LIMITS, reply))) return null;
    const { rows } = await db.query<ProfileBirthRow>(
      `select birth_date::text as birth_date, to_char(birth_time, 'HH24:MI') as birth_time, birth_time_accuracy,
              latitude, longitude, time_zone, residence_place_name, residence_latitude, residence_longitude, residence_time_zone
         from birth_profiles where id = $1`,
      [id],
    );
    const p = rows[0]!;
    // K39-A: sorguda ayar verilmediyse hesapta kayıtlı ayar kullanılır (bütün modüller aynı ev sistemi ve düğüm).
    const prem = await isPremium(db, user.userId, deps.now());
    const stored = effectiveSettings(await savedSettings(db, user.userId), prem);
    const ayarlar: EffectiveSettings = { ...stored, houseSystem: settings.houseSystem ?? stored.houseSystem, node: settings.node ?? stored.node };
    const num = (v: string | number | null) => (v === null ? null : Number(v));
    const result = computeNatal(
      { birthDate: p.birth_date, birthTime: p.birth_time, timeZone: p.time_zone, latitude: num(p.latitude), longitude: num(p.longitude) },
      {
        ...(ambiguousChoice ? { ambiguousChoice } : {}),
        houseSystem: ayarlar.houseSystem,
        nodeType: ayarlar.node,
        // K16/K87: küçük açılar yalnız Premium ve yalnız isteyen uçta (harita çizimi ve açı tablosu). Yorumlar ana açılarla kalır.
        ...(settings.minorAspects && prem ? { includeMinorAspects: true } : {}),
      },
    );
    if (!result.ok) {
      void reply.status(422).send({ error: result.code, message: result.message });
      return null;
    }
    return { result, accuracy: p.birth_time_accuracy, userId: user.userId, ayarlar, timeZone: p.time_zone ?? 'UTC',
      // K44: transit evleri için yaşadığı şehir (doğum yeri kullanılmaz)
      residence: p.residence_place_name ? { placeName: p.residence_place_name, latitude: num(p.residence_latitude)!, longitude: num(p.residence_longitude)!, timeZone: p.residence_time_zone ?? p.time_zone ?? 'UTC' } : null };
  }

  const premium = (userId: string) => isPremium(db, userId, deps.now());
  /**
   * Transit anı için ev başlangıçları, ASC/MC ve ek noktalar. K44 (23.11.2026): konum kişinin yaşadığı şehridir; girilmemişse
   * evler ve ASC/MC hesaplanmaz (doğum yeri kullanılmaz). Ev sistemi ve düğüm ayarı haritayla aynı.
   */
  const transitSky = (at: Date, residence: { placeName: string; latitude: number; longitude: number } | null, ayarlar: EffectiveSettings, natal: Extract<NatalResult, { ok: true }>['chart']) => {
    const c = chartAt(at, residence ? { latitude: residence.latitude, longitude: residence.longitude } : null, { houseSystem: ayarlar.houseSystem, nodeType: ayarlar.node });
    const natalCusps = natal.houses ? natal.houses.cusps.map((x) => x.longitude) : null;
    // Düğüm de gerçek hareket yönüyle (gerçek düğüm kısa süre ileri gidebilir; eş oturum notu 1)
    const ek = c.bodies.filter((b) => b.key === 'northNode' || b.key === 'lilith' || b.key === 'chiron').map((b) => ({
      key: b.key, longitude: b.longitude, sign: b.sign, degreeInSign: b.degreeInSign, speed: b.speed,
      retrograde: b.retrograde, natalEv: natalCusps ? houseOf(b.longitude, natalCusps) : null,
    }));
    return {
      yer: residence ? ('yasadigi-sehir' as const) : null,
      yerAdi: residence?.placeName ?? null,
      evSistemi: c.houses?.used ?? null,
      ascendant: c.angles ? { longitude: c.angles.ascendant.longitude, sign: c.angles.ascendant.sign, degreeInSign: c.angles.ascendant.degreeInSign } : null,
      midheaven: c.angles ? { longitude: c.angles.midheaven.longitude, sign: c.angles.midheaven.sign, degreeInSign: c.angles.midheaven.degreeInSign } : null,
      cusps: c.houses ? c.houses.cusps.map((x) => x.longitude) : null,
      ekNoktalar: ek,
      uyarilar: c.warnings,
    };
  };
  const daily = loadDailyContent();
  const dailyYorum = loadDailyYorum();
  // §24: aynı gün ve aynı hesap için paket/yorum bir kez üretilir (bellek içi, kullanıcıya özel anahtar)
  const skyCache = new DailyCache<SkyPacket>(120);
  const personalCache = new DailyCache<{ r: DailyReading; evler: ReadonlyArray<{ transit: string; ev: number }> }>(300);
  const skyFor = (date: string, tz: string) => {
    const k = localeKey(`${DAILY_ENGINE_VERSION}|${date}|${tz}`);
    let s = skyCache.get(k);
    if (!s) { s = skyPacket(date, tz); skyCache.set(k, s); }
    return s;
  };
  const signs = loadSignContent();
  const badQuery = (reply: FastifyReply) => reply.status(400).send({ error: 'BAD_QUERY', message: tl('Geçersiz sorgu parametresi.', 'Invalid query parameter.') });

  /** K11: Placidus dışındaki ev sistemleri Premium. */
  const houseLocked = async (userId: string, hs: HouseSystem | undefined) => hs !== undefined && hs !== 'placidus' && !(await premium(userId));

  /** K39-A: hesap düzeyinde hesaplama ayarları. */
  const settingsView = (e: EffectiveSettings) => ({ evSistemi: e.saved.houseSystem, dugum: e.saved.node, kullanilanEvSistemi: e.houseSystem, evSistemiKilitli: e.houseLocked, yoneticilik: e.saved.rulerSystem === 'traditional' ? 'geleneksel' : 'modern' });
  app.get('/v1/me/hesaplama-ayarlari', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    return settingsView(effectiveSettings(await savedSettings(db, user.userId), await premium(user.userId)));
  });
  app.put('/v1/me/hesaplama-ayarlari', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = SettingsBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'BAD_BODY', message: tl('Geçersiz ayar.', 'Invalid setting.') });
    if (await houseLocked(user.userId, body.data.evSistemi)) return premiumRequired(reply, tl('Ev sistemi seçimi', 'House system selection'));
    await saveSettings(db, user.userId, { ...(body.data.evSistemi ? { houseSystem: body.data.evSistemi } : {}), ...(body.data.dugum ? { node: body.data.dugum } : {}), ...(body.data.yoneticilik ? { rulerSystem: body.data.yoneticilik === 'geleneksel' ? 'traditional' as const : 'modern' as const } : {}) });
    return settingsView(effectiveSettings(await savedSettings(db, user.userId), await premium(user.userId)));
  });

  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/chart', async (request, reply) => {
    const query = ChartQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    // Harita çemberi ve açı tablosu: Premium'da küçük açılar da gelir (denetim bulgusu 27.11.2026; çember "Tüm açılar" ile çizer).
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice, undefined, { ...query.data, minorAspects: true });
    if (!loaded) return reply;
    if (await houseLocked(loaded.userId, query.data.houseSystem)) return premiumRequired(reply, tl('Ev sistemi seçimi', 'House system selection'));
    const warnings = [...loaded.result.chart.warnings];
    if (loaded.accuracy === 'approximate') {
      warnings.unshift(L('Doğum saati yaklaşık girildi: yükselen burç ve ev yerleşimleri değişebilir.', 'The birth time was entered as approximate: the rising sign and house placements may change.'));
    }
    const gunIciBurcDegisimi = dayIngress(loaded.result.chart);
    // K24-A: açı tablosu Premium. Ücretsizde açılar gönderilmez (harita çizimi açı çizgisiz kalır).
    if (!(await premium(loaded.userId))) return { ...loaded.result.chart, gunIciBurcDegisimi, warnings, aspects: [], kilitli: ['acilar'] };
    return { ...loaded.result.chart, gunIciBurcDegisimi, warnings, kilitli: [] };
  });

  // Doğum haritası yorumu (kurala dayalı; K24-A: kisa ücretsiz, ayrintili Premium).
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/chart/yorum', async (request, reply) => {
    const query = ReadingQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice, undefined, query.data);
    if (!loaded) return reply;
    if (await houseLocked(loaded.userId, query.data.houseSystem)) return premiumRequired(reply, tl('Ev sistemi seçimi', 'House system selection'));
    const isPremium = await premium(loaded.userId);
    if (query.data.derinlik === 'ayrintili' && !isPremium) return premiumRequired(reply, tl('Ayrıntılı doğum haritası yorumu', 'The detailed birth chart reading'));
    // Talimat 7/8: kısa yorumdaki açı kalıbı (formasyon) Premium verisidir; ücretsiz hesapta eklenmez.
    const reading = interpretNatal(astro, loaded.result.chart, query.data.derinlik, { rulerSystem: loaded.ayarlar.rulerSystem, premium: isPremium });
    // Kullanım takibi: PDF raporu sunucudan yalnız bu istekle beslenir; PDF'in kendisi telefonda üretilir (indirme sunucuda görünmez).
    // Sayaç hatası kullanıcının isteğini bozmaz (yalnız günlüğe uyarı).
    if (query.data.amac === 'pdf' && deps.usage) {
      try {
        await deps.usage.record(deps.db, loaded.userId, 'pdf_olustur');
      } catch (err) {
        request.log.warn({ err }, 'kullanım kaydı yazılamadı');
      }
    }
    return { ...reading, sade: sadeNatalChart(loaded.result.chart) };
  });

  /**
   * Doğum Haritası Merkezi ayrıntıları (K33). Ücretsiz: ev yöneticileri, Büyük Üçlü. Premium (K11 korunarak): element/nitelik,
   * gezegen güçleri, düğümler ve Lilith, asteroitler, formasyonlar. Kilitli bölümler gönderilmez (kilitli listesinde adı verilir).
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/chart/ayrintilar', async (request, reply) => {
    const query = ChartQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice, undefined, query.data);
    if (!loaded) return reply;
    if (await houseLocked(loaded.userId, query.data.houseSystem)) return premiumRequired(reply, tl('Ev sistemi seçimi', 'House system selection'));
    const chart = loaded.result.chart;
    const utc = new Date(chart.utc);
    const sys = loaded.ayarlar.rulerSystem;
    // K41-3: ev yöneticileri ve harita yöneticisi seçilen yöneticilik sistemine göre (ücretsiz bilgi; yalnızca mevcut konumlardan türetilir).
    const free = { evler: houseRulers(chart, sys), buyukUclu: bigThree(chart), haritaYoneticisi: chartRuler(chart, sys), sade: sadeNatalChart(chart) };
    const ayarlar = { evSistemi: chart.houses?.used ?? null, dugum: chart.engine.node, zodyak: chart.engine.zodiac, saatBiliniyor: chart.timeKnown, yoneticilik: sys === 'traditional' ? 'geleneksel' : 'modern' };
    if (!(await premium(loaded.userId))) return { ...free, ayarlar, kilitli: ['elementler', 'elementAnaliz', 'gucler', 'dugumler', 'asteroitler', 'sabitYildizlar', 'formasyonlar', 'dispozitorler', 'dagilim', 'paraleller', 'ayFazi', 'ortaNoktalar', 'sansNoktasi'] };
    return {
      ...free,
      ayarlar,
      elementler: elementsAndModalities(chart),
      // Element ve Nitelikler modülü (talimat 02.12.2026): merkezi hesap + 12 bölümlük kural tabanlı yorum (yöneticilik ayarına göre).
      elementAnaliz: interpretElements(astro.elementNitelik, chart, { rulerSystem: sys }),
      gucler: planetStrengths(chart),
      gucYontemi: tl<typeof STRENGTH_METHOD | typeof STRENGTH_METHOD_EN>(STRENGTH_METHOD, STRENGTH_METHOD_EN),
      dugumler: nodesAndLilith(chart, utc),
      asteroitler: asteroids(chart, utc),
      sabitYildizlar: fixedStars(chart, utc),
      sabitYildizYontemi: tl<typeof FIXED_STAR_METHOD_EN>(FIXED_STAR_METHOD, FIXED_STAR_METHOD_EN),
      ayFazi: moonPhase(chart, utc),
      ortaNoktalar: midpoints(chart),
      sansNoktasi: partOfFortune(chart),
      ileriYontem: tl<typeof ADVANCED_METHOD_EN>(ADVANCED_METHOD, ADVANCED_METHOD_EN),
      formasyonlar: natalFormations(chart),
      formasyonYontemi: tl<typeof FORMATION_METHOD_EN>(FORMATION_METHOD, FORMATION_METHOD_EN),
      dispozitorler: dispositors(chart, sys),
      dagilim: houseDistributions(chart),
      paraleller: declinationAspects(chart),
      paralelYontemi: tl<typeof DECLINATION_METHOD_EN>(DECLINATION_METHOD, DECLINATION_METHOD_EN),
      hareketYontemi: tl(MOTION_METHOD, MOTION_METHOD_EN),
      kilitli: [],
    };
  });

  // Belirli bir andaki transitler (varsayılan: şimdi). Orb 1°, Ay hariç (transits.ts).
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/transits', async (request, reply) => {
    const query = TransitQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    // K24-A: ücretsizde yalnızca şu anki transitler; başka bir an (geçmiş/gelecek) Premium (Codex incelemesi bulgusu).
    if (query.data.at && !(await premium(loaded.userId))) return premiumRequired(reply, tl('Başka bir tarih için transit hesabı', 'Transits for another date'));
    const at = query.data.at ? new Date(query.data.at) : deps.now();
    const aspects = transitsAt(loaded.result.chart, at);
    return { at: at.toISOString(), orb: TRANSIT_ORB, aspects, natalTimeKnown: loaded.result.chart.timeKnown, yorum: interpretTransits(astro, at.toISOString(), aspects) };
  });

  /**
   * Transit Analizi (transit analizi talimatı, 23.11.2026): tek uç nokta, tek hesap — Genel Bakış, Transit Haritası, Aktif
   * Transitler, Yaşam Alanları ve Detaylı Yorum aynı yanıtı kullanır. Natal harita kayıtlı ayarlarla (ev sistemi) hesaplanır;
   * tarih değişince yalnızca transit kısmı değişir. K24-A korunur: başka bir an (geçmiş/gelecek) Premium; geçiş zamanları
   * (orb'a giriş/çıkış, tam anlar) ve bütüncül yorum Premium (tam açı takvimi ve ayrıntılı yorum gibi). Ay transitleri isteğe bağlı.
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/transits/analiz', async (request, reply) => {
    const query = TransitAnalysisQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const isPremium = await premium(loaded.userId);
    if (query.data.at && !isPremium) return premiumRequired(reply, tl('Başka bir tarih için transit hesabı', 'Transits for another date'));
    const at = query.data.at ? new Date(query.data.at) : deps.now();
    const natal = loaded.result.chart;
    const withMoon = query.data.ay === '1';
    const ruler = chartRuler(natal, loaded.ayarlar.rulerSystem)?.gezegen ?? null;
    const transits = activeTransits(natal, at, { withMoon, withPass: isPremium, ruler });
    // Saatler yaşadığı şehrin saat diliminde (seçilmişse; eş oturum notu 1), yoksa doğum yerinin
    const shownTz = loaded.residence?.timeZone ?? loaded.timeZone;
    const fmt = new Intl.DateTimeFormat(L('tr-TR', 'en-GB'), { timeZone: shownTz, day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const atIso = at.toISOString();
    const areas = lifeAreas(transits).map((a) => ({ ...a, metin: lifeAreaText(astro, a.ev, transits.filter((t) => a.transitler.includes(t.id)), atIso.slice(0, 10)) }));
    const upcoming = transits
      .flatMap((t) => (t.gecis?.kesinler ?? []).filter((k) => k.at >= atIso).map((k) => ({ id: t.id, transiting: t.transiting, natal: t.natal, type: t.type, at: k.at, retrograde: k.retrograde })))
      .sort((x, y) => x.at.localeCompare(y.at))
      .slice(0, 3);
    return {
      surum: TRANSIT_ANALYSIS_VERSION,
      at: atIso,
      saatDilimi: shownTz,
      orb: TRANSIT_ORB,
      ayDahil: withMoon,
      natal: { saatBiliniyor: natal.timeKnown, evSistemi: natal.houses?.used ?? null, haritaYoneticisi: ruler },
      gezegenler: transitPlanets(natal, at, withMoon),
      // Transit anının haritası (transit haritası referans isteği, 23.11.2026): evler, ASC ve MC yaşadığı şehirde (K44) ve seçili
      // ev sisteminde hesaplanır. Ek noktalar (Kuzey Düğüm, Lilith, Chiron)
      // yalnızca konum olarak gösterilir; açı hesabına girmez.
      transitHarita: transitSky(at, loaded.residence, loaded.ayarlar, natal),
      acilar: transits.map((t) => ({ ...t, yorum: transitText(astro, natal, t) })),
      onemliler: transits.slice(0, 3).map((t) => t.id),
      yaklasan: upcoming,
      yasamAlanlari: areas,
      kisaYorum: interpretTransits(astro, atIso, transits.filter((t) => t.transiting !== 'moon').map((t) => ({ transiting: t.transiting, natal: t.natal, type: t.type, orb: t.orb, applying: t.applying, retrograde: t.retrograde }))),
      ...(isPremium ? { butuncul: holisticTransitReading(astro, transits, atIso, (iso) => fmt.format(new Date(iso))) } : {}),
      // Genel Özet (talimat: Tüm modüllerde Genel Özet standardı): her menünün kendi sayfasındaki veriden; ücretsizde Premium veri yok
      genelOzet: transitSummaries(astro, { at: atIso, transits, top: transits.slice(0, 3).map((t) => t.id), areas, upcoming, premium: isPremium }),
      sade: { genel: sadeTransit('Bu dönemde', transits[0], atIso.slice(0, 10), { donem: true, karsi: transits[0] ? transits.slice(1, 3).find((t) => aspectValence(t.type) !== 'kavusum' && aspectValence(t.type) !== aspectValence(transits[0]!.type)) ?? null : null }), alanlar: sadeEv('Bu dönemde', areas[0]?.ev, atIso.slice(0, 10)) },
      onemYontemi: importanceMethod(),
      kilitli: isPremium ? [] : ['baskaTarih', 'gecis', 'butuncul', 'takvim'],
    };
  });

  // Tarih aralığındaki tam transit anları (K24-A: Premium).
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/transits/timeline', async (request, reply) => {
    const query = TimelineQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const from = new Date(`${query.data.from}T00:00:00Z`);
    const to = new Date(`${query.data.to}T00:00:00Z`);
    const days = (to.getTime() - from.getTime()) / 86_400_000;
    if (!(days >= 1 && days <= MAX_TIMELINE_DAYS)) {
      return reply.status(422).send({ error: 'RANGE_INVALID', message: tl(`Tarih aralığı 1 ile ${MAX_TIMELINE_DAYS} gün arasında olmalı.`, `The date range must be between 1 and ${MAX_TIMELINE_DAYS} days.`) });
    }
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    if (!(await premium(loaded.userId))) return premiumRequired(reply, tl('Tam açı takvimi', 'The full aspect calendar'));
    // Saat bilinmiyorsa natal Ay'a yapılan tam anlar `hits`ten çıkar, `yaklasik` listesinde gün aralığıyla döner (denetim bulgu 6)
    const natal = loaded.result.chart;
    const { kesin, yaklasik } = splitApproximateHits(natal, transitTimeline(natal, from, to));
    return { from: from.toISOString(), to: to.toISOString(), hits: kesin, yaklasik, natalTimeKnown: natal.timeKnown };
  });

  // Sinastri: kullanıcının iki profili (ör. kendisi + yakını). Hesap sunucuda yapılır; yapay zekâya veri gitmez (H-07).
  app.get('/v1/synastry', async (request, reply) => {
    const query = SynastryQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    if (query.data.a === query.data.b) return reply.status(422).send({ error: 'SAME_PROFILE', message: tl('İki farklı profil seçin.', 'Please choose two different profiles.') });
    const a = await loadNatal(request, reply, undefined, query.data.a);
    if (!a) return reply;
    const b = await loadNatal(request, reply, undefined, query.data.b);
    if (!b) return reply;
    // Başlıklar için profil bilgileri (yalnızca kullanıcının kendi profilleri; sahiplik loadNatal'da denetlendi)
    const labels = await db.query<{ id: string; label: string; subject: string; birth_date: string; birth_time: string | null; birth_place_name: string | null }>(
      `select public_id::text as id, label, subject, birth_date::text as birth_date, to_char(birth_time, 'HH24:MI') as birth_time, birth_place_name
         from birth_profiles where public_id = any($1::uuid[])`, [[query.data.a, query.data.b]]);
    const row = (id: string) => labels.rows.find((x) => x.id === id);
    const person = (id: string, chart: NatalChartOf): SynPersonOut => {
      const r = row(id);
      return { id, label: r?.label ?? '', subject: r?.subject ?? 'other', birthDate: r?.birth_date ?? '', birthTime: r?.birth_time ?? null, birthPlaceName: r?.birth_place_name ?? null, saatBiliniyor: chart.timeKnown };
    };
    return synastryResponse(a.result.chart, b.result.chart, person(query.data.a, a.result.chart), person(query.data.b, b.result.chart),
      query.data.iliski ?? null, await premium(a.userId));
  });

  type NatalChartOf = Extract<NatalResult, { ok: true }>['chart'];
  type SynPersonOut = { id: string; label: string; subject: string; birthDate: string; birthTime: string | null; birthPlaceName: string | null; saatBiliniyor: boolean };
  /**
   * Sinastri yanıtı (kendi profilleri ve arkadaş sinastrisi aynı yapıyı kullanır). Sinastri talimatı (23.11.2026): tek merkezi
   * veri yapısı; bütün menüler bu yanıttan beslenir; ilişki türü hesabı değiştirmez.
   */
  function synastryResponse(ca: NatalChartOf, cb: NatalChartOf, pa: SynPersonOut, pb: SynPersonOut, rel: Relation | null, isPrem: boolean, forFriend = false) {
    const syn = computeSynastry(ca, cb);
    const full = synastryModel(ca, cb);
    // Arkadaş yanıtında (denetim A1): arkadaşın Yükselen/Tepe Noktası açıları ve olası Ay açıları yok, orb yalnız sınıf
    // temsil değeriyle; yorum da bu azaltılmış modelden üretilir (friend-safe.ts).
    const model = forFriend ? friendModel(full) : full;
    // Belirtilmemişse null: nötr bağlam (romantik dil yalnız romantik/evlilik açıkça seçildiyse; denetim 06.12.2026), "seçildi" cümlesi yazılmaz
    const iliski: Relation | null = rel;
    const common = {
      surum: model.surum,
      kisiler: { a: pa, b: pb },
      iliski,
      haritalar: { a: ca, b: cb },
    };
    // K24-A: ücretsizde yalnızca Güneş, Ay ve Yükselen arasındaki açılar; tüm açılar, ev yerleşimleri ve yorum Premium.
    // Kilit hesap mantığında değil, yalnızca yanıtta: aynı motor, yalnız gösterilen ayrıntı değişir (talimat §10).
    if (!isPrem) {
      const core = new Set(['sun', 'moon', 'ascendant']);
      return {
        aspects: syn.aspects.filter((x) => core.has(x.fromA) && core.has(x.fromB)), aInBHouses: null, bInAHouses: null, warnings: syn.warnings,
        ...common,
        // Ücretsiz /chart ile aynı: konumlar ve evler açık, haritanın kendi açı listesi yok
        haritalar: { a: { ...ca, aspects: [] }, b: { ...cb, aspects: [] } },
        model: { ...model, acilar: model.acilar.filter((x) => core.has(x.a.nokta) && core.has(x.b.nokta)), evler: { aInB: null, bInA: null } },
        okuma: null,
        kilitli: ['tum-acilar', 'evler', 'yorum'],
      };
    }
    const okuma = interpretSynastryModel(astro, model, { a: ca, b: cb }, { a: pa.label, b: pb.label }, iliski);
    // Eski kalıplı yorum (interpretSynastry) artık gönderilmez; bütün yorumlar `okuma`dan (eş oturum notu 1)
    return { ...syn, ...common, model, okuma, kilitli: [] as string[] };
  }

  /**
   * Arkadaş sinastrisi (Arkadaşlarım, 09.12.2026): birinci kişi oturumdaki kullanıcının "Kendim" profili, ikinci kişi arkadaşın
   * "Kendim" profili. Yetki yalnız iki taraflı arkadaşlıktan gelir (friendLink); /v1/synastry'nin sahiplik denetimi değişmez.
   * Premium kilidi /v1/synastry ile aynıdır (isteyen kullanıcının planı). Arkadaşın doğum tarihi/saati/yeri, profil adı, ham
   * haritası, boylam/derece/eksen değerleri ve kesin orb'lar yanıtta yoktur (friend-safe.ts); ikinci kişi yalnız takma adla görünür.
   * Yetki her istekte iki tarafın 18 yaşını da denetler (friendLink).
   */
  app.get<{ Params: { id: string } }>('/v1/arkadaslar/:id/sinastri', async (request, reply) => {
    const query = FriendSynastryQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const link = await friendLink(db, user.userId, request.params.id, deps.now(), appTimeZone);
    if (!link) return reply.status(404).send({ error: 'NOT_FOUND', message: tl('Kayıt bulunamadı.', 'Record not found.') });
    const prem = await premium(user.userId);
    const ayarlar = effectiveSettings(await savedSettings(db, user.userId), prem);
    const chartOf = async (internalId: string) => {
      const { rows } = await db.query<ProfileBirthRow & { label: string }>(
        `select label, birth_date::text as birth_date, to_char(birth_time, 'HH24:MI') as birth_time, birth_time_accuracy,
                latitude, longitude, time_zone, residence_place_name, residence_latitude, residence_longitude, residence_time_zone
           from birth_profiles where id = $1 and subject = 'self'`,
        [internalId],
      );
      const p = rows[0];
      if (!p) return null;
      const num = (v: string | number | null) => (v === null ? null : Number(v));
      const r = computeNatal(
        { birthDate: p.birth_date, birthTime: p.birth_time, timeZone: p.time_zone, latitude: num(p.latitude), longitude: num(p.longitude) },
        { houseSystem: ayarlar.houseSystem, nodeType: ayarlar.node },
      );
      return r.ok ? { chart: r.chart, label: p.label, birthDate: p.birth_date, birthTime: p.birth_time } : null;
    };
    const mine = await chartOf(link.mySelfProfileId);
    const theirs = await chartOf(link.friendSelfProfileId);
    if (!mine || !theirs) return reply.status(422).send({ error: 'CHART_UNAVAILABLE', message: tl('Sinastri şu anda hesaplanamıyor.', 'Synastry cannot be calculated right now.') });
    const friendName = link.nickname ?? defaultFriendName();
    const res = synastryResponse(
      mine.chart, theirs.chart,
      { id: 'ben', label: mine.label, subject: 'self', birthDate: mine.birthDate, birthTime: mine.birthTime, birthPlaceName: null, saatBiliniyor: mine.chart.timeKnown },
      { id: link.id, label: friendName, subject: 'arkadas', birthDate: '', birthTime: null, birthPlaceName: null, saatBiliniyor: theirs.chart.timeKnown },
      query.data.iliski ?? null, prem, true,
    );
    // Ham haritalar, boylamlar, dereceler, eksenler ve kesin orb'lar arkadaş yanıtında gönderilmez (friend-safe.ts).
    return { ...friendSafeSynastry(res), arkadas: true };
  });

  // Kompozit harita (ek kaynak 09): iki profilin orta nokta haritası ve yorumu. Tamamı Premium; metin dosyası yoksa 503.
  const compositeTexts = loadCompositeTexts();
  app.get('/v1/composite', async (request, reply) => {
    const query = SynastryQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    if (query.data.a === query.data.b) return reply.status(422).send({ error: 'SAME_PROFILE', message: tl('İki farklı profil seçin.', 'Please choose two different profiles.') });
    const a = await loadNatal(request, reply, undefined, query.data.a);
    if (!a) return reply;
    const b = await loadNatal(request, reply, undefined, query.data.b);
    if (!b) return reply;
    if (!(await premium(a.userId))) return premiumRequired(reply, tl('Kompozit harita', 'The composite chart'));
    if (!compositeTexts) return reply.status(503).send({ error: 'CONTENT_UNAVAILABLE', message: tl('Kompozit yorum içeriği hazırlanıyor.', 'The composite reading content is being prepared.') });
    const harita = computeComposite(a.result.chart, b.result.chart);
    const okuma = interpretComposite(compositeTexts.t, compositeTexts.version, harita, [a.result.chart.utc, b.result.chart.utc].sort().join('|'), astro);
    return { harita, okuma, saatBiliniyor: harita.timeKnown, uyarilar: harita.warnings };
  });

  /** Davison ilişki haritası (K-456): kısa sonuç ücretsiz; bölümler, açılar ve harita Premium. Arkadaş bağlantısında sunulmaz. */
  app.get('/v1/davison', async (request, reply) => {
    const query = SynastryQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    if (query.data.a === query.data.b) return reply.status(422).send({ error: 'SAME_PROFILE', message: tl('İki farklı profil seçin.', 'Please choose two different profiles.') });
    const a = await loadNatal(request, reply, undefined, query.data.a);
    if (!a) return reply;
    const b = await loadNatal(request, reply, undefined, query.data.b);
    if (!b) return reply;
    const harita = computeDavison(a.result.chart, b.result.chart, await birthLocation(query.data.a), await birthLocation(query.data.b), { houseSystem: a.ayarlar.houseSystem, nodeType: a.ayarlar.node });
    const ortak = { saatBiliniyor: harita.timeKnown, sade: davisonSade(harita), not: davisonNot(harita) };
    if (!(await premium(a.userId))) return { ...ortak, kilitli: ['bolumler', 'acilar', 'harita'] };
    return { ...ortak, ...davisonFull(harita), harita, uyarilar: harita.warnings, kilitli: [] };
  });

  /**
   * Ay dönüşü (K-456): içinde bulunulan dönemin kısa sonucu ücretsiz; ayrıntı, harita ve başka dönemler Premium.
   * Konum: yaşadığı yer, yoksa doğum yeri. Doğum saati ve yeri olmadan hesap yapılmaz.
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/ay-donusu', async (request, reply) => {
    const query = LunarReturnQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const natal = loaded.result.chart;
    if (!natal.timeKnown) return reply.status(422).send({ error: 'BIRTH_TIME_REQUIRED', message: tl('Ay dönüşü için doğum saati gerekir. Ay birkaç saatte yer değiştirdiği için saat olmadan doğru hesap yapılamaz.', 'A lunar return needs your birth time. The Moon changes position within a few hours, so it cannot be calculated accurately without it.') });
    const yer = loaded.residence ?? (await birthLocation(request.params.profileId));
    if (!yer) return reply.status(422).send({ error: 'LOCATION_REQUIRED', message: tl('Ay dönüşü için doğum yeri gerekir.', 'A lunar return needs your birthplace.') });
    const tz = displayTimeZone(loaded);
    const bugun = toIsoDate(calendarDateIn(deps.now(), tz)), date = query.data.date ?? bugun;
    const year = Number(date.slice(0, 4));
    if (year < SKY_MIN_YEAR || year > SKY_MAX_YEAR) return reply.status(422).send({ error: 'RANGE_INVALID', message: tl(`Tarih ${SKY_MIN_YEAR}–${SKY_MAX_YEAR} arasında olmalı.`, `The date must be between ${SKY_MIN_YEAR} and ${SKY_MAX_YEAR}.`) });
    const r = lunarReturn(natal, date, tz, yer, { houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node });
    const simdiki = r.baslangic <= bugun && bugun < r.sonraki;
    const full = await premium(loaded.userId);
    if (!full && !simdiki) return premiumRequired(reply, tl('Başka bir Ay dönüşü dönemi', 'Another lunar return period'));
    const ortak = { surum: LUNAR_RETURN_VERSION, baslangic: r.baslangic, sonraki: r.sonraki, simdiki, saatYaklasik: loaded.accuracy === 'approximate', sade: lunarSade(r.chart) };
    if (!full) return { ...ortak, kilitli: ['gezegenler', 'duygular', 'harita', 'diger-donemler'] };
    return { ...ortak, onceki: r.onceki, ...lunarFull(r.chart), returnAt: r.returnAt, nextAt: r.nextAt, saatDilimi: tz, yer: loaded.residence ? { tur: 'ikamet', ad: loaded.residence.placeName } : { tur: 'dogum', ad: null }, harita: r.chart, uyarilar: r.chart.warnings, kilitli: [] };
  });

  /**
   * Şehir haritası (K-456): doğum şehrinin yorumu ücretsiz; dünya çizgileri, yaşadığı şehir, büyük şehirler ve şehir arama Premium.
   * Aranan şehrin koordinatı saklanmaz. Yorum "taşının" demez.
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/sehir-haritasi', async (request, reply) => {
    const query = CityMapQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const natal = loaded.result.chart;
    if (!natal.timeKnown) return reply.status(422).send({ error: 'BIRTH_TIME_REQUIRED', message: tl('Şehir haritası için doğum saati gerekir. Dört dakikalık fark bile çizgileri yaklaşık yüz kilometre kaydırır.', 'The city map needs your birth time. Even a four-minute difference shifts the lines by about a hundred kilometers.') });
    const dogum = await birthLocation(request.params.profileId);
    if (!dogum) return reply.status(422).send({ error: 'LOCATION_REQUIRED', message: tl('Şehir haritası için doğum yeri gerekir.', 'The city map needs your birthplace.') });
    const full = await premium(loaded.userId);
    const { latitude, longitude } = query.data;
    if (!full && latitude !== undefined) return premiumRequired(reply, tl('Başka bir şehrin yorumu', 'A reading for another city'));
    const bases = lineBases(new Date(natal.utc));
    if (latitude !== undefined && longitude !== undefined) return { surum: CITY_MAP_VERSION, sehir: cityReading(bases, { latitude, longitude }) };
    const ad = (await db.query<{ birth_place_name: string | null }>('select birth_place_name from birth_profiles where public_id = $1', [request.params.profileId])).rows[0]?.birth_place_name ?? null;
    const ortak = { surum: CITY_MAP_VERSION, etkiKm: CITY_MAP_KM, saatYaklasik: loaded.accuracy === 'approximate', dogum: { ad, ...cityReading(bases, dogum) } };
    if (!full) return { ...ortak, kilitli: ['cizgiler', 'ikamet', 'sehirler', 'arama'] };
    const i = loaded.residence;
    return { ...ortak, dogumYeri: dogum, ikamet: i ? { ad: i.placeName, latitude: i.latitude, longitude: i.longitude, ...cityReading(bases, i) } : null, cizgiler: mapLines(bases), sehirler: citiesByPlanet(bases), kilitli: [] };
  });

  /**
   * Astrokartografi (K-AK): gezegen başına deklinasyon ve tepe boylamı; 40 hat ve uzaklıklar uygulamada bunlardan hesaplanır.
   * Ücretsizde yalnız Güneş, Ay, Venüs ve Jüpiter'in verisi gönderilir (kilit sunucudadır). Aranan şehir sunucuya gelmez.
   * Eski sürümler /sehir-haritasi yolunu kullanmayı sürdürür.
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/astrokartografi', async (request, reply) => {
    const query = AstroCartoQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const natal = loaded.result.chart;
    if (!natal.timeKnown) return reply.status(422).send({ error: 'BIRTH_TIME_REQUIRED', message: tl('Gezegen hatları için doğum saati gerekir. Dört dakikalık fark bile hatları yaklaşık yüz kilometre kaydırır.', 'Planetary lines need your birth time. Even a four-minute difference shifts the lines by about a hundred kilometers.') });
    const dogum = await birthLocation(request.params.profileId);
    if (!dogum) return reply.status(422).send({ error: 'LOCATION_REQUIRED', message: tl('Dünya haritanız için doğum yeri gerekir.', 'Your world map needs your birthplace.') });
    const tam = await premium(loaded.userId), acik: readonly string[] = tam ? CITY_PLANETS : ASTROCARTO_FREE;
    const ad = (await db.query<{ birth_place_name: string | null }>('select birth_place_name from birth_profiles where public_id = $1', [request.params.profileId])).rows[0]?.birth_place_name ?? null;
    return {
      surum: ASTROCARTO_VERSION, saatYaklasik: loaded.accuracy === 'approximate', dogumYeri: { ad, ...dogum },
      ikamet: loaded.residence ? { ad: loaded.residence.placeName, latitude: loaded.residence.latitude, longitude: loaded.residence.longitude } : null,
      hatlar: lineBases(new Date(natal.utc)).filter((b) => acik.includes(b.gezegen)),
      metinler: lineTexts(acik, tam), kilitli: CITY_PLANETS.filter((g) => !acik.includes(g)),
    };
  });

  /**
   * Relokasyon haritası (K-AK, Premium): mutlak doğum anı (UTC) değişmez; Yükselen, MC ve evler seçilen yer için yeniden hesaplanır.
   * Konum gövdede gelir (adres satırına ve kayıtlara yazılmaz) ve saklanmaz.
   */
  app.post<{ Params: { profileId: string } }>('/v1/profiles/:profileId/relokasyon', async (request, reply) => {
    const yer = RelocationBody.safeParse(request.body);
    if (!yer.success) return reply.status(400).send({ error: 'INVALID_BODY', message: tl('Geçerli bir yer seçin.', 'Please choose a valid place.') });
    const loaded = await loadNatal(request, reply, undefined);
    if (!loaded) return reply;
    if (!(await premium(loaded.userId))) return premiumRequired(reply, tl('Relokasyon haritası', 'The relocation chart'));
    const natal = loaded.result.chart;
    if (!natal.timeKnown) return reply.status(422).send({ error: 'BIRTH_TIME_REQUIRED', message: tl('Relokasyon haritası için doğum saati gerekir.', 'The relocation chart needs your birth time.') });
    if (!natal.angles) return reply.status(422).send({ error: 'LOCATION_REQUIRED', message: tl('Relokasyon haritası için doğum yeri gerekir.', 'The relocation chart needs your birthplace.') });
    const harita = chartAt(new Date(natal.utc), yer.data, { houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node });
    return { surum: ASTROCARTO_VERSION, utc: natal.utc, saatYaklasik: loaded.accuracy === 'approximate', ...relocationReading(natal, harita), harita, uyarilar: harita.warnings };
  });

  // Solar return: doğum günü civarında Güneş'in doğumdaki boylamına döndüğü an. Konum verilmezse doğum yeri.
  /** K50-B: ücretsiz SR yanıtında bulunmayan bölümler (mobil kilitleri bu listeden okur). */
  const SR_FREE_LOCKS = ['acilar', 'natal-solar', 'ayrinti', 'okuma', 'zaman-cizelgesi', 'karsilastirma', 'pdf'] as const;
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/solar-return', async (request, reply) => {
    const query = SolarReturnQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const natal = loaded.result.chart;
    const q = query.data;
    const place = await srPlace(request.params.profileId, loaded, q);
    if ('error' in place) return reply.status(place.status).send({ error: place.error, message: place.message });
    try {
      const sr = solarReturn(natal, q.year, place.location, { houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node });
      const warnings = [...sr.chart.warnings];
      if (!natal.timeKnown) warnings.push(L('Doğum saati bilinmediği için dönüş anı ±12 saate kadar kayabilir (doğumdaki Güneş derecesi ±0,5° belirsiz); SR evleri, yükselen ve Ay konumu güvenilir değildir.', 'Because the birth time is unknown, the moment of return may shift by up to ±12 hours (the degree of the natal Sun is uncertain by ±0.5°); the solar return houses, Ascendant, and Moon position are not reliable.'));
      // UTC an konumdan bağımsızdır; yerel saat seçilen konumun saat diliminde gösterilir (talimat §4).
      const konum = { ...place.konum, utc: sr.returnAt };
      // Aşama 5: menülerin hesap verisi (yöneticiler, natal evler, ev tablosu, örüntüler, aylık Ay dönüşleri, hesap bilgileri).
      // Bir sonraki dönüş, Ay dönüşlerinin bitişi için (aynı konum gerekmez: yalnızca an).
      // K50-B (talimat §11, Aşama 9): ücretsizde yıl, dönüş anı, konum, temel SR çarkı (açı çizgileri olmadan), Solar ASC/Güneş/Ay,
      // kısa yıllık yorum ve temel gezegen/ev tabloları. Açılar, natal harita, ayrıntılı analiz, zaman çizelgesi, karşılaştırma ve PDF
      // Premium; bu veriler ücretsiz yanıtta hiç yoktur (Premium kontrolü veri erişiminde). Ayrıntılar (yıllık Ay taraması dahil)
      // ücretsizde hesaplanmaz (denetçi notu 1).
      if (!(await premium(loaded.userId))) return { year: sr.year, returnAt: sr.returnAt, location: sr.location, konum, chart: { ...sr.chart, aspects: [], warnings }, ayrinti: { surum: SR_DETAILS_VERSION, hesap: srCalcInfo(natal, sr.chart, loaded.ayarlar.rulerSystem) }, yorum: interpretSolarReturn(astro, sr.year, sr.chart), genelOzet: srSummaries(astro, { year: sr.year, chart: sr.chart, premium: false }), sade: sadeEv(SADE_YIL, sunHouse(sr.chart), String(sr.year)), kilitli: SR_FREE_LOCKS };
      const next = q.year < MAX_YEAR ? solarReturn(natal, q.year + 1, null, { houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node }).returnAt : null;
      const ayrinti = solarReturnDetails(natal, sr.chart, sr.returnAt, next, loaded.ayarlar.rulerSystem);
      const cross = natalSolarAspects(natal, sr.chart);
      // Aşama 8: yıllık zaman çizelgesi (SR dönemleri = Ay dönüşleri; SR ve natal haritaya transitler, Transit motoru)
      const zaman = solarReturnTimeline(natal, sr.chart, sr.returnAt, next ?? new Date(Date.parse(sr.returnAt) + 365.2422 * 86_400_000).toISOString(), ayrinti.ayDonusleri.map((x) => x.at));
      // Aşama 4: Natal–Solar çift çark için çapraz açılar (Premium; K50-B'de de Premium) ve çarkın içi için natal harita
      const okuma = interpretSolarReturnYear(astro, sr.year, natal, sr.chart, ayrinti, cross, zaman);
      // Genel Özet: her menünün kendi verisinden (talimat: Tüm modüllerde Genel Özet standardı)
      const genelOzet = srSummaries(astro, { year: sr.year, chart: sr.chart, premium: true, okuma, ayrinti, cross, zaman });
      return { ...sr, konum, chart: { ...sr.chart, warnings }, natal: natal, natalSolarAcilar: cross, ayrinti, zamanCizelgesi: zaman, okuma, genelOzet, sade: sadeEv(SADE_YIL, okuma?.temalar[0]?.ev ?? sunHouse(sr.chart), String(sr.year)), yorum: interpretSolarReturn(astro, sr.year, sr.chart), kilitli: [] };
    } catch (err) {
      if (err instanceof ReturnRangeError) return reply.status(422).send({ error: 'RANGE_INVALID', message: err.message });
      throw err;
    }
  });

  /**
   * Premium: aynı yılın iki konumdaki dönüş haritası (talimat §4). UTC an aynıdır; yalnızca eksenler, evler ve gezegenlerin evleri
   * değişir. Kesin olay tahmini değil, sembolik karşılaştırma.
   */
  const SolarCompareQuery = z.object({
    year: z.coerce.number().int().min(MIN_YEAR).max(2399),
    ...SR_PLACE,
    konum2: z.enum(['dogum', 'ikamet', 'diger']),
    latitude2: z.coerce.number().min(-90).max(90).optional(),
    longitude2: z.coerce.number().min(-180).max(180).optional(),
    timeZone2: z.string().max(64).refine(isValidTimeZone).optional(),
    yerAdi2: placeName.optional(),
    ambiguousChoice: AMBIGUOUS,
  }).strict();
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/solar-return/karsilastirma', async (request, reply) => {
    const query = SolarCompareQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    if (!(await premium(loaded.userId))) return premiumRequired(reply, tl('Konum karşılaştırması', 'Location comparison'));
    const q = query.data;
    const p1 = await srPlace(request.params.profileId, loaded, q);
    if ('error' in p1) return reply.status(p1.status).send({ error: p1.error, message: p1.message });
    const p2 = await srPlace(request.params.profileId, loaded, { konum: q.konum2, latitude: q.latitude2, longitude: q.longitude2, timeZone: q.timeZone2, yerAdi: q.yerAdi2 });
    if ('error' in p2) return reply.status(p2.status).send({ error: p2.error, message: p2.message });
    if (!p1.location || !p2.location) return reply.status(422).send({ error: 'LOCATION_REQUIRED', message: L('Karşılaştırma için doğum saati ve iki konumun da bilinmesi gerekir.', 'The comparison requires the birth time and both locations.') });
    try {
      const set = { houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node };
      const a = solarReturn(loaded.result.chart, q.year, p1.location, set);
      const b = solarReturn(loaded.result.chart, q.year, p2.location, set);
      const sum = (sr: typeof a, konum: SrKonum) => ({
        konum: { ...konum, utc: sr.returnAt },
        ascendant: sr.chart.angles?.ascendant ?? null, midheaven: sr.chart.angles?.midheaven ?? null,
        evSistemi: sr.chart.houses?.used ?? null, cusps: sr.chart.houses?.cusps.map((c) => c.longitude) ?? null,
        gezegenler: sr.chart.bodies.map((x) => ({ key: x.key, longitude: x.longitude, sign: x.sign, degreeInSign: x.degreeInSign, house: x.house })),
        uyarilar: sr.chart.warnings,
      });
      const A = sum(a, p1.konum), B = sum(b, p2.konum);
      const farklar = A.gezegenler.flatMap((g) => {
        const o = B.gezegenler.find((x) => x.key === g.key);
        return o && o.house !== g.house ? [{ key: g.key, evA: g.house, evB: o.house }] : [];
      });
      return { year: q.year, utc: a.returnAt, a: A, b: B, farklar, not: L('Aynı anın iki konumdaki haritası: gezegen boylamları aynı, eksenler ve evler farklıdır. Sembolik bir karşılaştırmadır; kesin olay tahmini değildir.', 'The chart of the same moment in two locations: the planetary longitudes are the same, while the angles and houses differ. This is a symbolic comparison, not a prediction of specific events.') };
    } catch (err) {
      if (err instanceof ReturnRangeError) return reply.status(422).send({ error: 'RANGE_INVALID', message: err.message });
      throw err;
    }
  });

  // İkincil progresyon: varsayılan tarih bugün.
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/progressions', async (request, reply) => {
    const query = ProgressionQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const at = query.data.date ? new Date(`${query.data.date}T12:00:00Z`) : deps.now();
    try {
      const place = await birthLocation(request.params.profileId);
      const natal = loaded.result.chart;
      const prog = progressions(natal, at, place ? place.latitude : null, { nodeType: loaded.ayarlar.node });
      // İlerletilmiş Haritalar hesap motoru (progression-engine.ts; denetçi oturumu yazdı, koordinatör doğruladı 24.11.2026).
      // İP (ikincil progresyon) ve SA (solar ark) ayrı veri ve ayrı yöntem adıyla; eksenler ayrı (talimat §20 kural 3–4).
      const q = query.data;
      const opts = { birthLatitude: place ? place.latitude : null, houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node, solarArc: q.ark ?? 'gercek', axisMethod: q.eksen ?? 'gunes-ra-arki' } as const;
      const birthMs = Date.parse(natal.utc);
      // Varsayılan başlangıç: seçilen tarihten 1 yıl önce, ama doğumdan önce değil (denetçi bulgusu B1, 24.11.2026)
      // Açık başlangıç yerel doğum tarihiyle karşılaştırılır; doğum günü verilirse aralık doğum anına kırpılır (denetçi bulgusu, İP Aşama 6 B1)
      const birthLocal = natal.time.localDate ?? natal.utc.slice(0, 10);
      const from = q.baslangic ? new Date(Math.max(Date.parse(`${q.baslangic}T00:00:00Z`), birthMs)) : new Date(Math.max(birthMs, at.getTime() - 365.2422 * 86_400_000));
      const to = q.bitis ? new Date(`${q.bitis}T00:00:00Z`) : new Date(at.getTime() + 4 * 365.2422 * 86_400_000);
      if (!(to > from) || to.getTime() - from.getTime() > 20 * 366 * 86_400_000) return reply.status(422).send({ error: 'RANGE_INVALID', message: L('Zaman çizelgesi aralığı geçersiz (en çok 20 yıl).', 'The timeline range is invalid (20 years at most).') });
      if (q.baslangic && q.baslangic < birthLocal) return reply.status(422).send({ error: 'RANGE_INVALID', message: L('Zaman çizelgesi doğumdan önce başlayamaz.', 'The timeline cannot start before birth.') });
      const state = progressedState(natal, at, opts);
      const moon = progressedMoon(natal, at, opts);
      // K-AY2 (03.12.2026): istemci tarihleri bu saat diliminde gösterir (hesap UTC; eski istemciler alanı yok sayar)
      const tz = displayTimeZone(loaded);
      const ilerletim = {
        surum: PROGRESSION_ENGINE_VERSION, saatDilimi: tz,
        yontem: { ...state.yontem, solarArk: METHOD_TEXT.solarArk[opts.solarArc], ...(state.eksenler ? { eksenAciklama: state.eksenler.aciklama } : {}) },
        tarih: state.tarih, ilerletilmisAn: state.ilerletilmisAn, yas: state.yas,
        noktalar: state.noktalar, eksenler: state.eksenler, uyarilar: state.uyarilar,
        solarArk: { gercek: solarArcState(natal, at, 'gercek'), naibod: solarArcState(natal, at, 'naibod') },
        ay: { boylam: moon.boylam, sign: moon.sign, degreeInSign: moon.degreeInSign, natalEv: moon.natalEv, ipEv: moon.ipEv, uzanim: moon.uzanim, faz: moon.faz },
      };
      // K53-A (24.11.2026): ücretsizde çember ve temel bilgiler (İP ve SA noktaları, İP eksenleri, İP Ay konumu ve fazı).
      // Açı grupları, Ay geçiş tarihleri, zaman çizelgesi ve yorum Premium. Eski alanlar geriye uyum için K24-A ile.
      if (!(await premium(loaded.userId))) {
        return { ...prog, bodies: prog.bodies.filter((b) => b.key === 'sun' || b.key === 'moon'), aspectsToNatal: [], angles: null, ilerletim, kilitli: ['acilar', 'yorum', 'ay-gecisleri', 'zaman-cizelgesi'] };
      }
      const acilar = progressionAspects(natal, at, opts);
      const olaylar = progressionTimeline(natal, from, to, opts);
      // Aşama 7 yorumu seçili tarihe bağlı: yorum seçili tarihten üç yıl ileriye bakar (nokta yorumunda burç değişimi ≤3 yıl, önemli değişimler ≤2 yıl); özel aralık yorumu değiştirmez
      const yorumOlaylari = q.baslangic || q.bitis ? progressionTimeline(natal, at, new Date(at.getTime() + 3 * 365.25 * 86_400_000), opts) : olaylar;
      // Genel Özet (yalnız Premium): kısa yorumun ve Kapsamlı Analiz Raporunun sonunda; her biri kendi okumasının içinde
      const ozet = progressionSummaries(astro, { prog, ay: moon, acilar, olaylar: yorumOlaylari, tarih: state.tarih });
      return {
        ...prog, yorum: { ...interpretProgressions(astro, prog), ...(ozet.kisaYorum ? { genelOzet: ozet.kisaYorum } : {}) },
        ilerletim: {
          ...ilerletim,
          ay: moon,
          acilar,
          zamanCizelgesi: { baslangic: from.toISOString(), bitis: to.toISOString(), olaylar },
          sade: sadeDonem(prog.bodies.find((b) => b.key === 'moon')?.sign),
          okuma: { ...interpretProgressionPeriod(astro, natal, { state, ay: moon, acilar, olaylar: yorumOlaylari, sa: ilerletim.solarArk[opts.solarArc], timeZone: tz }, loaded.ayarlar.rulerSystem), ...(ozet.rapor ? { genelOzet: ozet.rapor } : {}) },
        },
        kilitli: [],
      };
    } catch (err) {
      if (err instanceof RangeError) return reply.status(422).send({ error: 'RANGE_INVALID', message: err.message });
      throw err;
    }
  });

  // İlerletilmiş Ay Döngüleri modülü (talimat 03.12.2026): faz döngüsü, natal/İP faz karşılaştırması, faz tarihleri, ~30 yıllık
  // kişisel döngü, kurallı yorum, Ay açıları, Ay olayları (1/3/5/10 yıl). Mevcut motor değişmez; bu uç ek bir görünümdür.
  // Ücretsiz: çember, İP Ay ve İP Güneş konumu, faz, hesaplama bilgileri (önceki K53-A sınırı). Diğerleri Premium.
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/progressions/ay', async (request, reply) => {
    const query = MoonQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const q = query.data;
    const at = q.date ? new Date(`${q.date}T12:00:00Z`) : deps.now();
    try {
      const place = await birthLocation(request.params.profileId);
      const natal = loaded.result.chart;
      if (!(at.getTime() >= Date.parse(natal.utc))) return reply.status(422).send({ error: 'RANGE_INVALID', message: tl('Tarih doğumdan önce olamaz.', 'The date cannot be before birth.') });
      const opts = { birthLatitude: place ? place.latitude : null, houseSystem: loaded.ayarlar.houseSystem, nodeType: loaded.ayarlar.node, solarArc: q.ark ?? 'gercek', axisMethod: q.eksen ?? 'gunes-ra-arki' } as const;
      // Gösterim saat dilimi: yaşadığı yer, yoksa doğum yeri, o da yoksa Türkiye (yalnız sunum; hesap UTC)
      const tz = displayTimeZone(loaded);
      const isPremium = await premium(loaded.userId);
      const years = Number(q.aralik ?? '3');
      const key = JSON.stringify([locale(), natal.utc, natal.timeKnown, place, opts, at.toISOString().slice(0, 10), years, loaded.ayarlar.rulerSystem, tz, isPremium, astro.version]);
      const hit = MOON_CACHE.get(key);
      if (hit) { MOON_CACHE.delete(key); MOON_CACHE.set(key, hit); return hit; }
      const L = astro.ilerletilmisAy;
      const state = progressedState(natal, at, opts);
      const cycle = moonCycle(natal, at);
      const moon = progressedMoon(natal, at, opts);
      const yontem = {
        gezegen: tl('Sekonder (ikincil) progresyon', 'Secondary progressions'),
        anahtar: tl('1 gün = 1 yıl (1 efemeris günü = 1 tropikal yıl, 365,242189 gün)', '1 day = 1 year (1 ephemeris day = 1 tropical year, 365.242189 days)'),
        fazAcisi: tl('Faz açısı = (İlerletilmiş Ay boylamı − İlerletilmiş Güneş boylamı + 360) mod 360; 45°\'lik sekiz faz', 'Phase angle = (progressed Moon longitude − progressed Sun longitude + 360) mod 360; eight phases of 45° each'),
        ev: state.eksenler ? state.eksenler.aciklama : tl('İlerletilmiş evler hesaplanamadı (doğum saati ya da yeri yok).', 'The progressed houses could not be calculated (birth time or birthplace missing).'),
        evSistemi: state.eksenler?.evSistemi ?? natal.houses?.used ?? null,
        zodyak: tl('Tropikal zodyak', 'Tropical zodiac'),
        efemeris: `Swiss Ephemeris ${natal.engine.swissEphemeris}`,
        efemerisYontemi: tl('Swiss Ephemeris veri dosyaları (SEFLG_SWIEPH; sepl/semo/seas). Dosya yoksa hesap durur; Moshier yöntemine sessiz geçiş yapılmaz.', 'Swiss Ephemeris data files (SEFLG_SWIEPH; sepl/semo/seas). If a file is missing, the calculation stops; it never switches silently to the Moshier method.'),
        zamanOlcegi: tl('Doğum anı UTC → UT1 (artık saniyeler ve ΔT Swiss Ephemeris ile); ilerletme oranı UT1 ölçeğinde, gezegen konumları swe_calc_ut ile görünür konum.', 'Birth moment UTC → UT1 (leap seconds and ΔT from Swiss Ephemeris); the progression rate is on the UT1 scale, and planetary positions are apparent positions from swe_calc_ut.'),
        kokBulma: tl('Faz, burç, ev ve açı anları örnekleme + ikiye bölme ile 0,5 saniye toleransla bulunur; ara hesaplarda yuvarlama yapılmaz.', 'The moments of phases, sign and house changes, and aspects are found by sampling and bisection with a tolerance of 0.5 seconds; intermediate results are not rounded.'),
        orb: tl('1° (bütün açı türleri için)', '1° (for all types of aspects)'),
        acilar: tl('Majör: kavuşum, sekstil, kare, üçgen, karşıt. Minör: yarım sekstil, yarım kare, bir buçuk kare (sesquiquadrate), quincunx (150°).', 'Major: conjunction, sextile, square, trine, opposition. Minor: semisextile, semisquare, sesquiquadrate, quincunx (150°).'),
        fazModeli: tl('Sekiz faz, her biri 45°: Yeni Ay 0°, Büyüyen Hilal 45°, İlk Dördün 90°, Büyüyen Şişkin Ay 135°, Dolunay 180°, Küçülen Şişkin Ay 225°, Son Dördün 270°, Balzamik Ay 315°.', 'Eight phases of 45° each: New Moon 0°, Waxing Crescent 45°, First Quarter 90°, Waxing Gibbous 135°, Full Moon 180°, Waning Gibbous 225°, Last Quarter 270°, Balsamic Moon 315°.'),
        yonetici: loaded.ayarlar.rulerSystem === 'traditional' ? tl('Klasik yöneticilik', 'Traditional rulership') : tl('Modern yöneticilik', 'Modern rulership'),
        saatHassasiyeti: L.bilgi.saatHassasiyeti,
        saatDilimi: tl(`Tarihler ${localStamp(at.toISOString(), tz).etiket.replace(/ \(.*\)$/, '')} ile gösterilir; hesap UTC'dedir. Ofset her olayın kendi tarihindeki gerçek ofsettir (yaz saati dahil).`, `Dates are shown in ${localStamp(at.toISOString(), tz).etiket.replace(/ \(.*\)$/, '')}; the calculation is in UTC. The offset is the actual offset on the date of each event (daylight saving time included).`),
      };
      const fazlar = (Object.keys(L.fazAd) as Array<keyof typeof L.fazAd>).map((f, i) => ({ faz: f, ad: L.fazAd[f], baslangic: i * 45, bitis: (i + 1) * 45, aciklama: L.ipFaz[f].ozet }));
      const ip = { gunes: cycle.ilerletilmis.gunes, ay: { ...cycle.ilerletilmis.ay, natalEv: moon.natalEv, ipEv: moon.ipEv }, fazAcisi: cycle.ilerletilmis.fazAcisi, faz: cycle.ilerletilmis.faz, fazAd: L.fazAd[cycle.ilerletilmis.faz] };
      const base = {
        surum: 'ilerletilmis-ay-2', tarih: at.toISOString(), yas: state.yas, saatDilimi: tz, yaklasik: !natal.timeKnown,
        yontem, fazlar, ilerletilmis: { ...ip, ozet: L.ipFaz[ip.faz].ozet, tema: L.ipFaz[ip.faz].tema }, acisalIlerleme: cycle.acisalIlerleme, uyarilar: state.uyarilar,
      };
      let out: unknown;
      if (!isPremium) {
        out = { ...base, kilitli: ['karsilastirma', 'faz-tarihleri', 'dongu', 'analiz', 'acilar', 'olaylar'] };
      } else {
        const approx = !natal.timeKnown;
        const st = (iso: string) => ({ iso, ...localStamp(iso, tz) });
        // Açıların gerçek 1° orb penceresi (kesinleşmeye en yakın an çevresinde; gerçek hareketten)
        const aspects = moonAspects(natal, at, opts, state).map((a) => {
          if (approx || !a.kesinlesme.length) return a;
          const ex = [...a.kesinlesme].sort((x, y) => Math.abs(Date.parse(x) - at.getTime()) - Math.abs(Date.parse(y) - at.getTime()))[0]!;
          const w = aspectOrbWindow(natal, 'moon', a.hedef, a.hedefHarita === 'natal' ? 'natal' : 'ip', a.angle, Date.parse(ex), opts, 1);
          return { ...a, orbBas: w.bas === null ? null : new Date(w.bas).toISOString(), orbBitis: w.bitis === null ? null : new Date(w.bitis).toISOString() };
        });
        // Dispozitör: Ay burcunun yöneticisinin İP açıları
        const ruler = rulerOf(cycle.ilerletilmis.ay.sign, loaded.ayarlar.rulerSystem);
        const rulerAspects = ruler === 'moon' ? [] : progressionAspects(natal, at, opts).filter((x) => (x.grup === 'ip-natal' || x.grup === 'ip-ip') && (x.a === ruler || (x.grup === 'ip-ip' && x.b === ruler))).sort((x, y) => x.orb - y.orb);
        const upcoming = moonEvents(natal, at, new Date(at.getTime() + 3 * 365.2422 * 86_400_000), opts);
        const range = years === 3 ? upcoming : moonEvents(natal, at, new Date(at.getTime() + years * 365.2422 * 86_400_000), opts);
        const okuma = interpretProgressedMoon(astro, { natal, at, cycle, moon, state, aspects, rulerAspects, upcoming, rulerSystem: loaded.ayarlar.rulerSystem, timeZone: tz, orb: 1 });
        const nf = cycle.natal.faz;
        out = {
          ...base,
          natal: { ...cycle.natal, fazAd: L.fazAd[nf], ozet: L.natalFaz[nf].ozet },
          kombinasyon: okuma.kombinasyon,
          mevcutFaz: { ...cycle.mevcut, fazAd: L.fazAd[cycle.mevcut.faz], bas: st(cycle.mevcut.bas), bitis: st(cycle.mevcut.bitis) },
          sonrakiFaz: { faz: cycle.sonraki.faz, fazAd: L.fazAd[cycle.sonraki.faz], bas: st(cycle.sonraki.bas) },
          dongu: cycle.dongu.map((d) => ({ ...d, fazAd: L.fazAd[d.faz], tema: L.ipFaz[d.faz].tema, bas: st(d.bas), bitis: st(d.bitis) })),
          donguBaslangic: st(cycle.donguBaslangic), sonrakiDonguBaslangic: st(cycle.sonrakiDonguBaslangic),
          gecisler: {
            oncekiBurc: moon.oncekiBurcGecisi ? st(moon.oncekiBurcGecisi) : null,
            sonrakiBurc: moon.sonrakiBurcGecisi ? { ...st(moon.sonrakiBurcGecisi.tarih), burc: moon.sonrakiBurcGecisi.burc } : null,
            oncekiNatalEv: moon.oncekiNatalEvGecisi ? st(moon.oncekiNatalEvGecisi) : null,
            sonrakiNatalEv: moon.sonrakiNatalEvGecisi ? { ...st(moon.sonrakiNatalEvGecisi.tarih), ev: moon.sonrakiNatalEvGecisi.ev } : null,
            oncekiIpEv: moon.oncekiIpEvGecisi ? st(moon.oncekiIpEvGecisi) : null,
            sonrakiIpEv: moon.sonrakiIpEvGecisi ? { ...st(moon.sonrakiIpEvGecisi.tarih), ev: moon.sonrakiIpEvGecisi.ev } : null,
          },
          acilar: {
            orb: 1, kontrolEdilen: { majör: tl(['Kavuşum', 'Sekstil', 'Kare', 'Üçgen', 'Karşıt'], ['Conjunction', 'Sextile', 'Square', 'Trine', 'Opposition']), minör: tl(['Yarım sekstil', 'Yarım kare', 'Bir buçuk kare (sesquiquadrate)', 'Quincunx (150°)'], ['Semisextile', 'Semisquare', 'Sesquiquadrate', 'Quincunx (150°)']) },
            liste: aspects.map((a) => {
              const k = `${a.grup}:${a.hedef}:${a.type}`;
              const w = a as { orbBas?: string | null; orbBitis?: string | null };
              return { ...a, ad: L.aci[a.type as keyof typeof L.aci].ad, hedefAd: L.gezegen[a.hedef as keyof typeof L.gezegen]?.ad ?? a.hedef, kesinlesmeYerel: approx ? [] : a.kesinlesme.map(st), orbBasYerel: w.orbBas ? st(w.orbBas) : null, orbBitisYerel: w.orbBitis ? st(w.orbBitis) : null, yorum: okuma.aciYorumlari[k] ?? '', detay: okuma.aciDetaylari[k] ?? [] };
            }),
            bosMetin: aspects.length ? null : L.kalip.aciYok!.replace('{orb}', '1°'),
          },
          olaylar: { aralikYil: years, bas: at.toISOString(), bitis: new Date(at.getTime() + years * 365.2422 * 86_400_000).toISOString(), liste: describeEvents(astro, range, natal, tz) },
          analiz: okuma,
          kilitli: [],
        };
      }
      MOON_CACHE.set(key, out);
      if (MOON_CACHE.size > MOON_CACHE_MAX) MOON_CACHE.delete(MOON_CACHE.keys().next().value!);
      return out;
    } catch (err) {
      if (err instanceof RangeError) return reply.status(422).send({ error: 'RANGE_INVALID', message: err.message });
      throw err;
    }
  });

  // Günlük gökyüzü: kişisel veri yok, oturum gerekmez. Varsayılan gün: uygulama saat dilimindeki bugün.
  app.get('/v1/sky', async (request, reply) => {
    const query = SkyQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const timeZone = query.data.timeZone ?? appTimeZone;
    if (!isTimeZone(timeZone)) return reply.status(400).send({ error: 'BAD_QUERY', message: tl('Geçersiz saat dilimi.', 'Invalid time zone.') });
    const date = query.data.date ?? toIsoDate(calendarDateIn(deps.now(), timeZone));
    const year = Number(date.slice(0, 4));
    if (year < SKY_MIN_YEAR || year > SKY_MAX_YEAR) {
      return reply.status(422).send({ error: 'RANGE_INVALID', message: tl(`Tarih ${SKY_MIN_YEAR}–${SKY_MAX_YEAR} arasında olmalı.`, `The date must be between ${SKY_MIN_YEAR} and ${SKY_MAX_YEAR}.`) });
    }
    // Günlük astroloji geliştirme §9: bütün günü tarayan gökyüzü paketi; olay ayrıntıları ve Genel Özet (kişisel değil).
    const sky = skyFor(date, timeZone);
    const today = date === toIsoDate(calendarDateIn(deps.now(), timeZone));
    const { olaylar, genelOzet } = skyReading(sky, (e) => explainEvent(daily, e), daily.burcTema, { today });
    return { ...sky, events: sky.events.map((e) => ({ ...e, aciklama: explainEvent(daily, e) })), olaylar, genelOzet, surum: { motor: DAILY_ENGINE_VERSION, yorum: DAILY_READING_VERSION } };
  });

  /**
   * K38 · Günlük Astroloji · Haritama Etkisi. Referans an: seçilen günün öğle 12:00'si (uygulama saat dilimi).
   * Ücretsiz (K110, 29.11.2026): yalnız bugün — özet, Günlük Kişisel Yorumum, Aşk ve İlişkiler, Kariyer ve Para (başka gün
   * Premium, K24-A). Premium: ek olarak duygusal dünyam, önemli etkiler, zaman akışı, Genel Özet ve başka günler.
   * Harita ayarları (ev sistemi, düğüm) uygulanır.
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/gunluk', async (request, reply) => {
    const query = DailyQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice, undefined, query.data);
    if (!loaded) return reply;
    if (await houseLocked(loaded.userId, query.data.houseSystem)) return premiumRequired(reply, tl('Ev sistemi seçimi', 'House system selection'));
    const tz = query.data.timeZone ?? appTimeZone;
    const today = toIsoDate(calendarDateIn(deps.now(), tz));
    const date = query.data.date ?? today;
    const full = await premium(loaded.userId);
    if (!full && date !== today) return premiumRequired(reply, tl('Başka bir gün için kişisel günlük yorum', 'A personal daily reading for another day'));
    const at = zonedNoon(date, tz);
    // Günlük astroloji geliştirme §3–§21: bütün alt menüler tek gösterge paketinden (aynı veri kümesi, §22).
    const chart = loaded.result.chart;
    const key = [locale(), loaded.userId, request.params.profileId, chartFingerprint(chart), date, tz, loaded.ayarlar.houseSystem, loaded.ayarlar.rulerSystem, DAILY_ENGINE_VERSION, DAILY_ORB_POLICY.surum, DAILY_READING_VERSION, date === today ? 't' : 'd'].join('|');
    let hit = personalCache.get(key);
    if (!hit) {
      const packet = dailyPacket(chart, date, tz, loaded.ayarlar.rulerSystem, skyFor(date, tz));
      // §23: yorum gösterilmeden önce deterministik denetimden geçer; hatalı madde doğrulanmış sade açıklamayla değişir
      const raw = dailyReading(packet, dailyYorum, daily, { today: date === today });
      const issues = checkDaily(packet, raw);
      if (issues.length) request.log.warn({ gunlukDenetim: issues.map((i) => `${i.kod}@${i.yer}`) }, 'Günlük yorum denetimi: düzeltilen maddeler');
      hit = { r: sanitizeDaily(packet, raw, issues), evler: packet.evler.map((e) => ({ transit: e.body as string, ev: e.house })) };
      personalCache.set(key, hit);
    }
    const r = hit.r;
    // Talimat §6 (Burçlar): genel ↔ kişisel notu yalnızca ilgili durumda; ev bilgisi yoksa (saat bilinmiyor) gösterilmez.
    const sun = chart.bodies.find((b) => b.key === 'sun')!;
    const houses = hit.evler;
    const tutarlilikNotu = generalPersonalDiffers(sun.sign as Sign, at, houses) ? daily.tutarlilik.genelKisisel : null;
    const base = { tarih: date, saatDilimi: tz, surum: r.surum, saatBiliniyor: chart.timeKnown, ozet: r.ozet, ozetKaynak: r.ozetKaynak, tutarlilikNotu, orbPolitikasi: dailyOrbNote(), uyari: r.uyari };
    if (!full) return { ...base, kisisel: r.kisisel, ask: r.ask, kariyerPara: r.kariyerPara, sade: { kisisel: r.sade.kisisel, ask: r.sade.ask, kariyerPara: r.sade.kariyerPara }, kilitli: ['duygusal', 'etkiler', 'zamanAkisi'] };
    return { ...base, kisisel: r.kisisel, ask: r.ask, kariyerPara: r.kariyerPara, duygusal: r.duygusal, etkiler: r.etkiler, zamanAkisi: r.zamanAkisi, genelOzet: r.genelOzet, sade: r.sade, kilitli: [] };
  });

  /**
   * Kişiye özel haftalık ve aylık yorum (K-012-1 A, 0.1.12). Ücretsiz: içinde bulunulan haftanın kısa sonucu. Premium: haftanın
   * alanları, öne çıkan günleri ve ayrıntıları, başka haftalar ve aylık yorumun tamamı.
   */
  app.get<{ Params: { profileId: string } }>('/v1/profiles/:profileId/donem', async (request, reply) => {
    const query = PeriodQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const { tur } = query.data;
    const tz = query.data.timeZone ?? appTimeZone;
    const today = toIsoDate(calendarDateIn(deps.now(), tz));
    const date = query.data.date ?? today;
    const year = Number(date.slice(0, 4));
    if (year < SKY_MIN_YEAR || year > SKY_MAX_YEAR) return reply.status(422).send({ error: 'RANGE_INVALID', message: tl(`Tarih ${SKY_MIN_YEAR}–${SKY_MAX_YEAR} arasında olmalı.`, `The date must be between ${SKY_MIN_YEAR} and ${SKY_MAX_YEAR}.`) });
    const loaded = await loadNatal(request, reply, query.data.ambiguousChoice);
    if (!loaded) return reply;
    const full = await premium(loaded.userId);
    if (!full && tur === 'ay') return premiumRequired(reply, tl('Kişiye özel aylık yorum', 'The personal monthly reading'));
    if (tur === 'yil') {
      // Yıl (K-RA-7): öne çıkan yılın kısa sonucu ve gökyüzü tarihleri ücretsiz; alanlar, ay ay yorum, ayrıntı ve başka yıllar Premium
      const one = oneCikanYil(today), yil = query.data.date ? year : one;
      if (!full && yil !== one) return premiumRequired(reply, tl('Başka bir yılın kişisel yorumu', 'A personal reading for another year'));
      const y = yearReading(astro, loaded.result.chart, yil, tz), simdiki = yil === Number(today.slice(0, 4));
      if (full) return { ...y, bugun: today, simdiki, kilitli: [] };
      return { surum: y.surum, tur, yil, baslangic: y.baslangic, bitis: y.bitis, saatBiliniyor: y.saatBiliniyor, sade: y.sade, gokyuzu: y.gokyuzu, bugun: today, simdiki, kilitli: ['alanlar', 'aylar', 'ayrinti'] };
    }
    const now = periodRange(tur, today), range = periodRange(tur, date);
    if (!full && range.start !== now.start) return premiumRequired(reply, tl('Başka bir haftanın kişisel yorumu', 'A personal reading for another week'));
    const r = periodReading(astro, loaded.result.chart, tur, date, tz);
    const simdiki = range.start === now.start;
    if (full) return { ...r, bugun: today, simdiki, kilitli: [] };
    return { surum: r.surum, tur, baslangic: r.baslangic, bitis: r.bitis, saatBiliniyor: r.saatBiliniyor, sade: r.sade, bugun: today, simdiki, kilitli: ['alanlar', 'gunler', 'ayrinti'] };
  });

  /**
   * Burçlar · haftalık genel yorum (kişisel veri yok, oturum gerekmez; K24-A: burçlar ücretsiz). Seçilen tarihi içeren
   * Pazartesi–Pazar haftası; gökyüzü olayları Günlük Astroloji ile aynı hesaptan gelir.
   */
  app.get<{ Params: { burc: string } }>('/v1/burclar/:burc/haftalik', async (request, reply) => {
    const query = WeeklyQuery.safeParse(request.query);
    const sign = request.params.burc as Sign;
    if (!query.success || !SIGNS.includes(sign)) return badQuery(reply);
    const tz = query.data.timeZone ?? appTimeZone;
    const date = query.data.date ?? Temporal.PlainDate.from(toIsoDate(calendarDateIn(deps.now(), tz))).add({ days: (query.data.hafta ?? 0) * 7 }).toString();
    const year = Number(date.slice(0, 4));
    if (year < SKY_MIN_YEAR || year > SKY_MAX_YEAR) return badQuery(reply);
    const { iddialar: _claims, ...r } = weeklySignReading(signs, daily, sign, date, tz);
    return { ...r, genelOzet: weeklySummary(astro, r, daily.evTema), sade: weeklySade(r) };
  });

  // Ay takvimi: kişisel veri yok, oturum gerekmez. Varsayılan: uygulama saat dilimindeki bu ay.
  app.get('/v1/moon-calendar', async (request, reply) => {
    const query = MoonCalendarQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const timeZone = query.data.timeZone ?? appTimeZone;
    if (!isTimeZone(timeZone)) return reply.status(400).send({ error: 'BAD_QUERY', message: tl('Geçersiz saat dilimi.', 'Invalid time zone.') });
    const today = calendarDateIn(deps.now(), timeZone);
    return moonCalendar(query.data.year ?? today.year, query.data.month ?? today.month, timeZone);
  });

  // Gezegen saatleri: konum istemciden gelir (şehir), sunucuda saklanmaz; oturum gerekmez.
  app.get('/v1/planetary-hours', async (request, reply) => {
    const query = PlanetaryHoursQuery.safeParse(request.query);
    if (!query.success) return badQuery(reply);
    const { latitude, longitude, timeZone } = query.data;
    if (!isTimeZone(timeZone)) return reply.status(400).send({ error: 'BAD_QUERY', message: tl('Geçersiz saat dilimi.', 'Invalid time zone.') });
    const date = query.data.date ?? toIsoDate(calendarDateIn(deps.now(), timeZone));
    const year = Number(date.slice(0, 4));
    if (year < SKY_MIN_YEAR || year > SKY_MAX_YEAR) {
      return reply.status(422).send({ error: 'RANGE_INVALID', message: tl(`Tarih ${SKY_MIN_YEAR}–${SKY_MAX_YEAR} arasında olmalı.`, `The date must be between ${SKY_MIN_YEAR} and ${SKY_MAX_YEAR}.`) });
    }
    const result = planetaryHours(date, timeZone, latitude, longitude);
    if (!result.ok) return reply.status(422).send({ error: result.code, message: result.message });
    const { ok: _ok, ...body } = result;
    return body;
  });

  /** SR dönüş konumunu çözer (K51). Doğum yeri: profil; yaşadığı şehir: K44 kaydı; farklı şehir: istekteki değerler (saklanmaz). */
  type SrPlaceIn = { konum?: 'dogum' | 'ikamet' | 'diger' | undefined; latitude?: number | undefined; longitude?: number | undefined; timeZone?: string | undefined; yerAdi?: string | undefined };
  type SrKonum = { tur: 'dogum' | 'ikamet' | 'diger'; yerAdi: string | null; latitude: number | null; longitude: number | null; saatDilimi: string };
  type Loaded = { result: Extract<NatalResult, { ok: true }>; timeZone: string; residence: { placeName: string; latitude: number; longitude: number; timeZone: string } | null };
  async function srPlace(profileId: string, loaded: Loaded, q: SrPlaceIn):
    Promise<{ location: { latitude: number; longitude: number } | null; konum: SrKonum } | { status: number; error: string; message: string }> {
    const natal = loaded.result.chart;
    // Doğum saati bilinmiyorsa dönüş anı da belirsiz: evler ve eksenler hiçbir konumda hesaplanmaz (önceki davranış).
    const usable = natal.timeKnown;
    const tur = q.konum ?? (q.latitude !== undefined && q.longitude !== undefined ? 'diger' : 'dogum');
    if (tur === 'ikamet') {
      if (!loaded.residence) return { status: 409, error: 'RESIDENCE_MISSING', message: tl('Yaşadığınız şehir kayıtlı değil. Transit Haritası ekranından ekleyebilir ya da farklı bir şehir seçebilirsiniz.', 'Your current city is not saved. You can add it on the Transit Chart screen or choose a different city.') };
      const r = loaded.residence;
      return { location: usable ? { latitude: r.latitude, longitude: r.longitude } : null, konum: { tur, yerAdi: r.placeName, latitude: r.latitude, longitude: r.longitude, saatDilimi: r.timeZone } };
    }
    if (tur === 'diger') {
      if (q.latitude === undefined || q.longitude === undefined) return { status: 400, error: 'BAD_QUERY', message: tl('Farklı şehir için enlem ve boylam gerekir.', 'A different city needs latitude and longitude.') };
      return { location: usable ? { latitude: q.latitude, longitude: q.longitude } : null, konum: { tur, yerAdi: q.yerAdi ?? null, latitude: q.latitude, longitude: q.longitude, saatDilimi: q.timeZone ?? loaded.timeZone } };
    }
    const bp = natal.locationKnown ? await birthLocation(profileId) : null;
    const pn = await db.query<{ birth_place_name: string | null }>('select birth_place_name from birth_profiles where public_id = $1', [profileId]);
    return { location: usable && bp ? bp : null, konum: { tur: 'dogum', yerAdi: pn.rows[0]?.birth_place_name ?? null, latitude: bp?.latitude ?? null, longitude: bp?.longitude ?? null, saatDilimi: loaded.timeZone } };
  }

  async function birthLocation(publicId: string): Promise<{ latitude: number; longitude: number } | null> {
    const { rows } = await db.query<{ latitude: string | number | null; longitude: string | number | null }>(
      'select latitude, longitude from birth_profiles where public_id = $1',
      [publicId],
    );
    const r = rows[0];
    return r && r.latitude !== null && r.longitude !== null ? { latitude: Number(r.latitude), longitude: Number(r.longitude) } : null;
  }
  own = false;
}

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Bir takvim gününün o saat dilimindeki öğle 12:00'si (UTC an). */
function zonedNoon(date: string, timeZone: string): Date {
  const guess = new Date(`${date}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour12: false, hour: '2-digit', minute: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
  return new Date(guess.getTime() - (local - guess.getTime()));
}
