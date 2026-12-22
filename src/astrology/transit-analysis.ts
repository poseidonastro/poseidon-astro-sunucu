import { bodyPosition, type Body } from '../ephemeris/swiss.ts';
import { L, localized } from '../i18n/locale.ts';
import { MAJOR_ASPECTS, separation, type AspectType } from './aspects.ts';
import type { NatalChart } from './natal.ts';
import { isApproximateTarget, moonOrbRange, TRANSIT_ORB, TRANSITING } from './transits.ts';
import { houseOf, zodiacOf } from './zodiac.ts';

/**
 * Transit Analizi motoru (transit analizi talimatı, 23.11.2026). Tek kaynak: aynı hesap hem Transit Haritası, Aktif
 * Transitler, Genel Bakış, Yaşam Alanları hem de bütüncül yorum için kullanılır (Açı Takvimi `transitTimeline` ile aynı
 * açı tanımı, aynı orb ve aynı tam açı arama yöntemi).
 *
 * - Transit gezegenler: Güneş–Plüton; Ay isteğe bağlı (günde ~13°; kullanıcı tercihi).
 * - Hedefler: doğumdaki 10 gezegen + (saat biliniyorsa) Yükselen ve Tepe Noktası.
 * - Orb: 1° (TRANSIT_ORB; mevcut transit kararıyla aynı).
 * - Geçiş: açının orb'a girişi, orb içindeki bütün tam anları (geri harekette birden çok), orb'dan çıkışı.
 * - Önem puanı: astronomik bir gerçek değil, açıklanabilir yorumlama yöntemi (gerekçeleriyle döner).
 */

export const TRANSIT_ANALYSIS_VERSION = 'transit-analiz-1';
export const ALL_TRANSITING: readonly Body[] = ['moon', ...TRANSITING];
const NATAL_TARGETS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
const ASPECTS = Object.entries(MAJOR_ASPECTS) as Array<[AspectType, { angle: number }]>;
const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Geçiş arama penceresi (gün, her yön) ve örnekleme adımı: yavaş gezegenlerin geri hareketli geçişleri 2 yılı aşabilir. */
const SEARCH: Record<string, { days: number; step: number }> = {
  moon: { days: 3, step: HOUR }, sun: { days: 4, step: 6 * HOUR }, mercury: { days: 60, step: 6 * HOUR }, venus: { days: 60, step: 6 * HOUR },
  mars: { days: 120, step: 12 * HOUR }, jupiter: { days: 400, step: DAY }, saturn: { days: 400, step: DAY },
  uranus: { days: 800, step: DAY }, neptune: { days: 800, step: DAY }, pluto: { days: 800, step: DAY },
};

// ---------- Önem puanı (yorumlama yöntemi) ----------
export const W_TRANSIT: Record<string, number> = { moon: 0.5, sun: 1.5, mercury: 1, venus: 1, mars: 1.5, jupiter: 2, saturn: 3, uranus: 3, neptune: 3, pluto: 3 };
export const W_TARGET: Record<string, number> = { sun: 3, moon: 3, ascendant: 3, midheaven: 2.5, mercury: 2, venus: 2, mars: 2, jupiter: 1.5, saturn: 1.5, uranus: 1, neptune: 1, pluto: 1 };
export const W_ASPECT: Record<string, number> = { conjunction: 3, opposition: 2.5, square: 2.5, trine: 2, sextile: 1.5 };
export const importanceMethod = (): string => L(
  'Önem puanı POSEIDON ASTRO yorumlama yöntemidir (astronomik bir ölçü değildir): transit gezegenin ağırlığı (yavaş gezegenler daha uzun etkili kabul edilir) × natal hedefin ağırlığı (Güneş, Ay, Yükselen ve harita yöneticisi önde) × açı türü × kesin açıya yakınlık; geçiş süresi ve geri hareketle tekrarlanan temas ayrıca eklenir.',
  'The importance score is a POSEIDON ASTRO interpretation method (it is not an astronomical measure): the weight of the transiting planet (slower planets are treated as having a longer influence) × the weight of the natal target (the Sun, the Moon, the Ascendant, and the chart ruler come first) × the type of aspect × closeness to exact; the length of the transit and contact repeated through retrograde motion are added as well.',
);

export type TransitPlanet = {
  readonly key: Body; readonly longitude: number; readonly sign: string; readonly degreeInSign: number;
  readonly speed: number; readonly retrograde: boolean; readonly natalEv: number | null;
};
export type PassEvent = { readonly at: string; readonly retrograde: boolean };
export type TransitPass = {
  /** Orb'a giriş (pencere içinde bulunamazsa null: geçiş arama penceresinden uzun). */
  readonly giris: string | null;
  readonly cikis: string | null;
  /** Orb içindeki bütün tam anlar (geri harekette 3'e kadar). */
  readonly kesinler: readonly PassEvent[];
  /** Geçiş süresi: orb'a ilk girişten son çıkışa (gün; giriş ya da çıkış bilinmiyorsa null). Arada orb dışı aralıklar olabilir. */
  readonly sureGun: number | null;
  /** Gerçekten orb içinde geçen süre (gün; geri harekette orb dışına çıkılan aralıklar hariç). */
  readonly orbIciGun: number | null;
  /** Orb içi dönemler (geri harekette birden çok: arada orb dışına çıkılır ve yeniden girilir). */
  readonly donemler: ReadonlyArray<{ readonly giris: string; readonly cikis: string }>;
};
export type Importance = { readonly puan: number; readonly duzey: 'yuksek' | 'orta' | 'dusuk'; readonly gerekce: readonly string[] };
export type ActiveTransit = {
  readonly id: string;
  readonly transiting: Body; readonly natal: string; readonly type: AspectType; readonly angle: number;
  readonly orb: number; readonly applying: boolean; readonly retrograde: boolean;
  /** Transit gezegenin natal haritadaki evi; hedefin natal evi (saat bilinmiyorsa null). */
  readonly transitEv: number | null; readonly hedefEv: number | null;
  readonly onem: Importance;
  /**
   * Doğum saati bilinmiyorsa natal Ay hedefi yaklaşıktır (denetim 29.11.2026, bulgu 6; günlük astrolojideki `yaklasik` ile
   * aynı kural): `orb` öğle konumuna göredir, `orbAraligi` gün içi olası aralık; geçişte giriş/çıkış ve tam anlar verilmez;
   * önem düşük. Saat biliniyorsa false / null.
   */
  readonly yaklasik: boolean;
  readonly orbAraligi: { readonly min: number; readonly max: number } | null;
  /** Geçiş (Premium'da dolu; ücretsizde sunucu çıkarır). */
  readonly gecis?: TransitPass;
};

/** Yaklaşık hedefte geçiş: zaman bilgisi verilmez (Ay'ın doğum derecesi ±6–7° belirsiz). */
const APPROX_PASS: TransitPass = { giris: null, cikis: null, kesinler: [], sureGun: null, orbIciGun: null, donemler: [] };
/** Yaklaşık hedefte önem çarpanı (günlük astrolojideki 0,3 ile aynı). */
const APPROX_FACTOR = 0.3;

type Target = { readonly key: string; readonly longitude: number; readonly house: number | null };
function natalTargets(natal: NatalChart): Target[] {
  const t: Target[] = natal.bodies.filter((b) => NATAL_TARGETS.has(b.key)).map((b) => ({ key: b.key, longitude: b.longitude, house: b.house }));
  if (natal.angles) {
    // Bağımsız kontrol H1: ASC ve MC'nin evi seçili ev sistemine göre hesaplanır (Tam Burç ve Eşit sistemde MC 10. evde olmayabilir).
    const cusps = natal.houses ? natal.houses.cusps.map((c) => c.longitude) : null;
    const asc = natal.angles.ascendant.longitude, mc = natal.angles.midheaven.longitude;
    // Eksen tam ev başlangıcının üstündeyse (Placidus'ta ASC = 1., MC = 10. ev) kayan nokta yuvarlaması bir önceki eve düşürmesin.
    const at = (lon: number) => (cusps ? houseOf(lon + 1e-7, cusps) : null);
    t.push({ key: 'ascendant', longitude: asc, house: at(asc) }, { key: 'midheaven', longitude: mc, house: at(mc) });
  }
  return t;
}
const cuspsOf = (natal: NatalChart) => (natal.houses ? natal.houses.cusps.map((c) => c.longitude) : null);
/** (transit − hedef − açı) işaretli farkı, (−180, 180]. */
const signedDiff = (lon: number, target: number, angle: number) => (((lon - target - angle) % 360) + 540) % 360 - 180;

/** Transit gezegen konumları ve natal evleri. */
export function transitPlanets(natal: NatalChart, at: Date, withMoon: boolean): TransitPlanet[] {
  const cusps = cuspsOf(natal);
  return (withMoon ? ALL_TRANSITING : TRANSITING).map((key) => {
    const p = bodyPosition(at, key);
    const z = zodiacOf(p.longitude);
    return { key, longitude: p.longitude, sign: z.sign, degreeInSign: z.degreeInSign, speed: p.speed, retrograde: p.retrograde, natalEv: cusps ? houseOf(p.longitude, cusps) : null };
  });
}

/** Aynı transitin tekrarlarını birleştirme aralığı (gün): geri hareket döngüsü içindeki tam anlar tek geçiş sayılır. */
const CLUSTER_GAP: Record<string, number> = { moon: 0.5, sun: 2, mercury: 45, venus: 60, mars: 100, jupiter: 200, saturn: 250, uranus: 300, neptune: 300, pluto: 300 };

/**
 * Bir transit açının geçişi (aynı transitin tekrarları ilişkilendirilmiş): `at` çevresindeki pencerede bütün tam anlar
 * bulunur ve geri hareket döngüsüne göre gruplanır (ardışık iki tam an arası CLUSTER_GAP'ten kısaysa aynı geçiş). `at`'i
 * içeren ya da ona en yakın grup seçilir; ilk tam andan önce orb'a giriş, son tam andan sonra orb'dan çıkış aranır.
 * Arada orb dışına çıkılmış olabilir (geri harekette): yine aynı geçiştir. Düzenli örnekleme + ikiye bölme (~1 dakika).
 */
export function transitPass(body: Body, targetLon: number, angle: number, at: Date, orb = TRANSIT_ORB): TransitPass {
  const { days, step } = SEARCH[body] ?? { days: 400, step: DAY };
  const lonAt = (ms: number) => bodyPosition(new Date(ms), body).longitude;
  const t0 = at.getTime();
  const l0 = lonAt(t0);
  // Simetrik olmayan açılar iki yönlü (+açı ve −açı): o an hangisi yakınsa o kol izlenir.
  const arms = angle === 0 || angle === 180 ? [angle] : [angle, -angle];
  const arm = arms.reduce((best, a) => (Math.abs(signedDiff(l0, targetLon, a)) < Math.abs(signedDiff(l0, targetLon, best)) ? a : best), arms[0]!);
  const d = (ms: number) => signedDiff(lonAt(ms), targetLon, arm);
  const out = (ms: number) => Math.abs(d(ms)) - orb; // > 0: orb dışında
  const refine = (lo: number, hi: number, f: (ms: number) => number) => {
    let fLo = f(lo);
    while (hi - lo > 60_000) {
      const mid = (lo + hi) / 2;
      const fm = f(mid);
      if (Math.sign(fm) === Math.sign(fLo)) { lo = mid; fLo = fm; } else hi = mid;
    }
    return (lo + hi) / 2;
  };
  // 1) Penceredeki bütün tam anlar
  const from = t0 - days * DAY;
  const to = t0 + days * DAY;
  const hits: number[] = [];
  let prevMs = from;
  let prevD = d(from);
  for (let ms = from + step; ms <= to; ms += step) {
    const dm = d(ms);
    if (Math.sign(dm) !== Math.sign(prevD) && Math.abs(dm - prevD) < 90) hits.push(refine(prevMs, ms, d));
    prevMs = ms;
    prevD = dm;
  }
  // 2) Gruplama ve `at`'e ait grup
  const gap = (CLUSTER_GAP[body] ?? 250) * DAY;
  const groups: number[][] = [];
  for (const h of hits) {
    const g = groups[groups.length - 1];
    if (g && h - g[g.length - 1]! < gap) g.push(h); else groups.push([h]);
  }
  const dist = (g: number[]) => (t0 < g[0]! ? g[0]! - t0 : t0 > g[g.length - 1]! ? t0 - g[g.length - 1]! : 0);
  const group = groups.reduce<number[] | null>((best, g) => (best === null || dist(g) < dist(best) ? g : best), null) ?? [];
  // 3) Orb'a giriş (ilk tam andan geriye) ve çıkış (son tam andan ileriye)
  const scan = (start: number, dir: 1 | -1): number | null => {
    let prev = start;
    for (let ms = start + dir * step; Math.abs(ms - t0) <= days * DAY; ms += dir * step) {
      if (out(ms) > 0) return dir === 1 ? refine(prev, ms, out) : refine(ms, prev, out);
      prev = ms;
    }
    return null;
  };
  const first = group.length ? Math.min(group[0]!, t0) : t0;
  const last = group.length ? Math.max(group[group.length - 1]!, t0) : t0;
  const enter = scan(first, -1);
  const exit = scan(last, 1);
  // Orb içi dönemler: giriş–çıkış arasında |fark| − orb işaret değişimleri (geri harekette ara çıkış ve yeniden giriş)
  const donemler: Array<{ giris: string; cikis: string }> = [];
  let orbIciGun: number | null = null;
  if (enter !== null && exit !== null) {
    let segStart = enter;
    let prevMs = enter;
    let prevIn = true;
    let total = 0;
    // Örnekler arasında kalan kısa orb dışı aralıklar (gezegen orb sınırının hemen dışında durup dönerse): |fark|'ın yerel
    // tepe noktası iki örnek arasında aranır (altın oran araması); sınırı aşıyorsa çıkış ve yeniden giriş ayrıca bulunur.
    const peakBetween = (lo: number, hi: number) => {
      const g = (Math.sqrt(5) - 1) / 2;
      let a1 = lo, b1 = hi;
      for (let k = 0; k < 40 && b1 - a1 > 60_000; k++) {
        const x1 = b1 - g * (b1 - a1), x2 = a1 + g * (b1 - a1);
        if (out(x1) > out(x2)) b1 = x2; else a1 = x1;
      }
      return (a1 + b1) / 2;
    };
    let prev2 = enter - step;
    for (let ms = enter + step; ms < exit; ms += step) {
      const inside = out(ms) <= 0;
      if (inside !== prevIn) {
        const edge = refine(prevMs, ms, out);
        if (prevIn) { donemler.push({ giris: new Date(segStart).toISOString(), cikis: new Date(edge).toISOString() }); total += edge - segStart; }
        else segStart = edge;
        prevIn = inside;
      } else if (inside && out(prevMs) > out(prev2) && out(prevMs) > out(ms) && out(prevMs) > -0.1) {
        // Yerel tepe örnekler arasında: orb sınırını kısa süre aşıyor mu?
        const peak = peakBetween(prev2, ms);
        if (out(peak) > 0) {
          const ex = refine(prev2, peak, out), back = refine(peak, ms, out);
          donemler.push({ giris: new Date(segStart).toISOString(), cikis: new Date(ex).toISOString() });
          total += ex - segStart;
          segStart = back;
        }
      }
      prev2 = prevMs;
      prevMs = ms;
    }
    donemler.push({ giris: new Date(segStart).toISOString(), cikis: new Date(exit).toISOString() });
    total += exit - segStart;
    orbIciGun = Math.round((total / DAY) * 10) / 10;
  }
  return {
    giris: enter === null ? null : new Date(enter).toISOString(),
    cikis: exit === null ? null : new Date(exit).toISOString(),
    kesinler: group.map((h) => ({ at: new Date(h).toISOString(), retrograde: bodyPosition(new Date(h), body).retrograde })),
    sureGun: enter !== null && exit !== null ? Math.round(((exit - enter) / DAY) * 10) / 10 : null,
    orbIciGun,
    donemler,
  };
}

/** Bir anın geçiş içindeki yeri: o anı içeren orb içi dönem ve kesinleşmelerin bu döneme göre dağılımı. */
export type PassPosition = {
  /** Anı içeren (ya da ona en yakın) orb içi dönem; dönem bilgisi yoksa null. */
  readonly donem: { readonly giris: string; readonly cikis: string } | null;
  /** Bu dönemde andan önceki / sonraki kesinleşmeler (ms). Dönem yoksa geçişin bütün kesinleşmeleri. */
  readonly gecmis: readonly number[];
  readonly ileride: readonly number[];
  /** Önceki / sonraki orb içi dönemlerdeki kesinleşmeler (aradaki aralıkta orb dışına çıkılır). */
  readonly onceki: readonly number[];
  readonly sonraki: readonly number[];
  /** Sonraki kesinleşmenin bulunduğu orb içi dönem (yoksa null). */
  readonly sonrakiDonem: { readonly giris: string; readonly cikis: string } | null;
};

/**
 * Geçişte "yaklaşan / kesinleşmeler arası" gibi evreler `kesinler`in tamamına göre değil, anı içeren kesintisiz orb içi
 * döneme göre belirlenir (burç denetimi 2, 06.12.2026): `transitPass` aynı geri hareket döngüsündeki tam anları tek
 * geçiş sayar; Jüpiter'in orbu dönemler arasında aylarca sınırın dışına çıkabilir. Ör. orb Kasım–Ocak arasında
 * daralıp açılıyor, kesinleşme ise ancak Temmuz'daki ikinci dönemde: bu durumda bu dönemde ileride kesinleşme yoktur.
 * Konum hesabı değişmez; yalnız `transitPass` çıktısı (kesinler, donemler) sınıflandırılır.
 */
export function passPosition(pass: TransitPass, ms: number): PassPosition {
  const ex = pass.kesinler.map((k) => Date.parse(k.at));
  const ds = pass.donemler.map((d) => ({ d, a: Date.parse(d.giris), b: Date.parse(d.cikis) }));
  if (!ds.length) return { donem: null, gecmis: ex.filter((x) => x < ms), ileride: ex.filter((x) => x > ms), onceki: [], sonraki: [], sonrakiDonem: null };
  const dist = (x: { a: number; b: number }) => (ms < x.a ? x.a - ms : ms > x.b ? ms - x.b : 0);
  const cur = ds.reduce((best, x) => (dist(x) < dist(best) ? x : best), ds[0]!);
  const sonraki = ex.filter((x) => x > cur.b);
  const next = sonraki.length ? ds.find((x) => x.a <= sonraki[0]! && sonraki[0]! <= x.b) : undefined;
  return {
    donem: cur.d,
    gecmis: ex.filter((x) => x >= cur.a && x <= cur.b && x < ms),
    ileride: ex.filter((x) => x >= cur.a && x <= cur.b && x > ms),
    onceki: ex.filter((x) => x < cur.a),
    sonraki,
    sonrakiDonem: next?.d ?? null,
  };
}

function importance(a: { transiting: string; natal: string; type: string; orb: number }, ruler: string | null, pass: TransitPass | null, yaklasik = false): Importance {
  const gerekce: string[] = [];
  const wt = W_TRANSIT[a.transiting] ?? 1;
  let wg = W_TARGET[a.natal] ?? 1;
  if (ruler && a.natal === ruler) { wg += 1; gerekce.push(L('Hedef harita yöneticisi', 'The target is the chart ruler')); }
  const wa = W_ASPECT[a.type] ?? 1;
  const close = 1 - (a.orb / TRANSIT_ORB) * 0.5;
  let puan = wt * wg * wa * close;
  if (wt >= 3) gerekce.push(L('Yavaş gezegen (uzun süreli tema)', 'Slow planet (long-lasting theme)'));
  if ((W_TARGET[a.natal] ?? 1) >= 3) gerekce.push(L('Kişisel ana nokta (Güneş, Ay ya da Yükselen)', 'Main personal point (Sun, Moon, or Ascendant)'));
  if (a.type === 'conjunction' || a.type === 'opposition' || a.type === 'square') gerekce.push(L('Güçlü açı türü', 'Strong aspect type'));
  if (a.orb < 0.25) gerekce.push(L('Kesin açıya çok yakın', 'Very close to exact'));
  if (pass && pass.kesinler.length > 1) { puan *= 1.15; gerekce.push(L(`Geri hareketle ${pass.kesinler.length} kez kesinleşiyor`, `Becomes exact ${pass.kesinler.length} times through retrograde motion`)); }
  if (pass?.orbIciGun && pass.orbIciGun > 60) { puan *= 1.1; gerekce.push(L('Uzun süre orb içinde', 'Within orb for a long time')); }
  if (yaklasik) {
    puan = Math.round(puan * APPROX_FACTOR * 10) / 10;
    gerekce.push(L("Doğum saati bilinmediği için doğum Ay'ının konumu yaklaşık; önem düşük tutuldu", 'The birth time is unknown, so the natal Moon position is approximate; importance is kept low'));
    return { puan, duzey: 'dusuk', gerekce };
  }
  puan = Math.round(puan * 10) / 10;
  return { puan, duzey: puan >= 18 ? 'yuksek' : puan >= 7 ? 'orta' : 'dusuk', gerekce };
}

/** Belirli bir andaki aktif transitler (orb ≤ 1°), önem puanına göre sıralı; geçiş bilgisi isteğe bağlı. */
export function activeTransits(natal: NatalChart, at: Date, opts: { readonly withMoon: boolean; readonly withPass: boolean; readonly ruler: string | null }): ActiveTransit[] {
  const targets = natalTargets(natal);
  const cusps = cuspsOf(natal);
  const out: ActiveTransit[] = [];
  for (const body of opts.withMoon ? ALL_TRANSITING : TRANSITING) {
    const p = bodyPosition(at, body);
    for (const t of targets) {
      const sep = separation(p.longitude, t.longitude);
      for (const [type, def] of ASPECTS) {
        const orb = Math.abs(sep - def.angle);
        if (orb > TRANSIT_ORB) continue;
        // Yaklaşma (bağımsız kontrol H2): en yakın açı kolunda işaretli fark d ve gezegen hızı ters işaretliyse |d| küçülüyordur.
        // (Önceki yöntem gezegeni 1 saat ilerletiyordu; tam açıya 1 saatten az kalınca yanlışlıkla "ayrılan" çıkıyordu.)
        const arms = def.angle === 0 || def.angle === 180 ? [def.angle] : [def.angle, -def.angle];
        const dNow = arms.map((a) => signedDiff(p.longitude, t.longitude, a)).reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x));
        const applying = dNow * p.speed < 0;
        const yaklasik = isApproximateTarget(natal, t.key);
        const pass = opts.withPass ? (yaklasik ? APPROX_PASS : transitPass(body, t.longitude, def.angle, at)) : null;
        const base = { transiting: body, natal: t.key, type, orb, applying };
        out.push({
          id: `${body}-${t.key}-${type}`,
          ...base,
          angle: def.angle,
          retrograde: p.retrograde,
          transitEv: cusps ? houseOf(p.longitude, cusps) : null,
          hedefEv: t.house,
          onem: importance(base, opts.ruler, pass, yaklasik),
          yaklasik,
          orbAraligi: yaklasik ? moonOrbRange(natal, p.longitude, def.angle) : null,
          ...(pass ? { gecis: pass } : {}),
        });
      }
    }
  }
  return out.sort((x, y) => y.onem.puan - x.onem.puan || x.orb - y.orb);
}

/** Yaşam alanı başlıkları (natal evler). */
export const LIFE_AREAS: Readonly<Record<number, string>> = localized<Record<number, string>>({
  1: 'Kişisel gelişim', 2: 'Maddi kaynaklar', 3: 'İletişim ve öğrenme', 4: 'Aile ve yaşam alanı', 5: 'Yaratıcılık ve romantizm', 6: 'Günlük düzen',
  7: 'İlişkiler ve ortaklıklar', 8: 'Paylaşılan kaynaklar', 9: 'Eğitim ve ufuk genişletme', 10: 'Kariyer ve toplumsal rol', 11: 'Sosyal çevre', 12: 'İçsel değerlendirme',
}, {
  1: 'Personal growth', 2: 'Material resources', 3: 'Communication and learning', 4: 'Family and living space', 5: 'Creativity and romance', 6: 'Daily routines',
  7: 'Relationships and partnerships', 8: 'Shared resources', 9: 'Education and broader horizons', 10: 'Career and public role', 11: 'Social circle', 12: 'Inner reflection',
});

/**
 * Yaşam alanları: yalnızca gerçek transit bağlantısı olan evler (transit gezegenin bulunduğu natal ev ya da açı yapılan natal
 * hedefin evi). Bağlantısı olmayan alan için içerik üretilmez. Saat bilinmiyorsa evler hesaplanamaz → boş.
 */
export function lifeAreas(transits: readonly ActiveTransit[]): Array<{ ev: number; baslik: string; transitler: string[]; neden: Array<'transit-ev' | 'hedef-ev'> }> {
  const map = new Map<number, { ids: Set<string>; why: Set<'transit-ev' | 'hedef-ev'> }>();
  const add = (ev: number | null, id: string, why: 'transit-ev' | 'hedef-ev') => {
    if (!ev) return;
    const e = map.get(ev) ?? { ids: new Set(), why: new Set() };
    e.ids.add(id); e.why.add(why); map.set(ev, e);
  };
  for (const t of transits) { add(t.transitEv, t.id, 'transit-ev'); add(t.hedefEv, t.id, 'hedef-ev'); }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([ev, e]) => ({ ev, baslik: LIFE_AREAS[ev]!, transitler: [...e.ids], neden: [...e.why] }));
}
