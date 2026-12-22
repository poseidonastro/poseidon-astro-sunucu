import type { NatalChart } from '../../astrology/natal.ts';
import type { PersonKey, SynAspect, SynastryModel, SynNature, SynOverlay } from '../../astrology/synastry-model.ts';
import { zodiacOf } from '../../astrology/zodiac.ts';
import { EN_ASPECT, EN_SIGN, houseEn, listEn, ordinal, possessive, withThe } from '../../i18n/en.ts';
import { isEn, L, localized } from '../../i18n/locale.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { sadeSinastri, sadeSinastriPaylasim, type Sade } from '../sade/sade.ts';
import { nameGenitive } from '../text/suffix.ts';
import { ELEMENT } from './emphasis.ts';
import { fitSummary, genelOzetTitle, listTr, paragraphs, summaryWriter, wordCount, type GenelOzet } from './genel-ozet.ts';

/**
 * Sinastri yorum motoru (sinastri talimatı §6–7, 23.11.2026). Kurallar:
 * - Her açının metni gezegen ÇİFTİNE özgüdür (kütüphane `cift`); kütüphanede olmayan çiftler iki noktanın kendi anlamlarıyla
 *   kurulur. Ay–Mars ile Güneş–Mars aynı metni almaz.
 * - Bir açının metni ve niteliği bir kez üretilir (`acilar` haritası); bütün menüler aynı metni ve niteliği kullanır, böylece
 *   bir gösterge bir menüde olumlu, başka menüde olumsuz okunamaz.
 * - Bir açı birden çok menüye girebilir; tam metin yalnızca birincil menüde, diğerlerinde kısa özet ve yönlendirme olur (tekrar yok).
 * - Kişiler adlarıyla anılır; sıra değişince (A ↔ B) özneler de değişir.
 */

export const SYNASTRY_READING_VERSION = '1.1.0'; // 1.1.0: Genel Özet (menü sentezlerinin yerine)

export type Relation = 'romantik' | 'evlilik' | 'arkadaslik' | 'aile' | 'is' | 'genel';
export const RELATIONS: readonly Relation[] = ['romantik', 'evlilik', 'arkadaslik', 'aile', 'is', 'genel'];
export type MenuId = 'genel' | 'ask' | 'duygusal' | 'iletisim' | 'evlilik' | 'karmik';

export type SynSection = { readonly tur: 'giris' | 'kisi' | 'madde' | 'ozet' | 'ev' | 'genel-ozet' | 'not'; readonly baslik?: string; readonly metin: string; readonly kaynak?: readonly string[]; readonly paragraflar?: readonly string[] };
export type SynMenu = { readonly id: MenuId; readonly baslik: string; readonly altBaslik: string; readonly bolumler: readonly SynSection[]; readonly gostergeler: readonly string[]; readonly denge: Balance; /** En üstteki sade sonuç ve örnek. */ readonly sade?: Sade | null; /** Paylaşım kartı cümlesi: kişi adı ve doğum bilgisi içermez. */ readonly paylasim?: string | null };
export type AspectReading = { readonly baslik: string; readonly metin: string; readonly kisa: string; readonly temalar: readonly MenuId[]; readonly birincil: MenuId | null };
export type OverlayReading = SynOverlay & { readonly metin: string };
export type Balance = 'destek' | 'zor' | 'dengeli' | 'yok';

export type SynastryReading = {
  readonly surum: { readonly motor: string; readonly icerik: string };
  readonly iliski: Relation | null;
  readonly acilar: Readonly<Record<string, AspectReading>>;
  readonly evler: { readonly aInB: readonly OverlayReading[] | null; readonly bInA: readonly OverlayReading[] | null; readonly birlesik: readonly SynSection[] };
  readonly menuler: Readonly<Record<MenuId, SynMenu>>;
  /** Genel Özet: Gezegen Açıları ve Karşılıklı Ev Yerleşimleri sayfaları (menü özetleri bolumler içinde, tur 'genel-ozet'). */
  readonly ozetler: { readonly acilar: GenelOzet; readonly evler: GenelOzet | null };
};

const ORDER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'ascendant', 'midheaven', 'northNode', 'chiron'];
const SIGN_TR = localized<Record<string, string>>({
  aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak',
  libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık',
}, EN_SIGN);
/** İngilizce artikel: "a square", "an opposition". */
const an = (w: string) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);
/**
 * Romantik bağlam yalnız kullanıcı ilişki türünü romantik ya da evlilik olarak AÇIKÇA seçtiyse. Belirtilmemişse (null) nötr dil:
 * denetim 06.12.2026 — ilişki türü seçilmeyen, aralarında 43 yaş olan bir çifte "Aşk ve Romantik Çekim" yazılıyordu. Çiftin
 * ne tür bir ilişkisi olduğu bilinmeden romantik çerçeve varsayılmaz (aile, arkadaş, iş ortağı da olabilir).
 */
const ROMANTIC = new Set<Relation | null>(['romantik', 'evlilik']);
/** Romantik ya da fiziksel çekim dili içeren çift metinleri: arkadaşlık, aile ve iş bağlamında nötr kurulumla değiştirilir (Codex bulgusu). */
const ROMANTIC_PAIRS = new Set(['venus-mars', 'venus-ascendant', 'mars-ascendant', 'venus-uranus', 'venus-neptune', 'venus-pluto', 'moon-neptune', 'mars-mars', 'mars-pluto', 'moon-venus', 'sun-venus']);
const MENU_ORDER: readonly MenuId[] = ['ask', 'duygusal', 'iletisim', 'evlilik', 'karmik'];

const has = (x: SynAspect, k: string) => x.a.nokta === k || x.b.nokta === k;
const other = (x: SynAspect, k: string) => (x.a.nokta === k ? x.b.nokta : x.a.nokta);
const personal = (k: string) => ['sun', 'moon', 'mercury', 'venus', 'mars'].includes(k);

/** Bir açının ilgili olduğu menüler (talimat §3'teki gösterge listeleri). */
export function themesOf(x: SynAspect): MenuId[] {
  const t: MenuId[] = [];
  const pair = (p: string, q: string) => (has(x, p) && other(x, p) === q) || (p === q && x.a.nokta === p && x.b.nokta === p);
  if (pair('venus', 'mars') || pair('sun', 'venus') || pair('moon', 'venus') || pair('mars', 'mars') || pair('venus', 'venus')
    || (has(x, 'ascendant') && ['venus', 'mars', 'ascendant'].includes(other(x, 'ascendant')))) t.push('ask');
  if (has(x, 'moon') && ['moon', 'sun', 'venus', 'saturn', 'mars', 'neptune', 'pluto'].includes(other(x, 'moon'))) t.push('duygusal');
  if (has(x, 'mercury') && ['mercury', 'moon', 'sun', 'venus', 'mars', 'saturn', 'neptune'].includes(other(x, 'mercury'))) t.push('iletisim');
  if ((has(x, 'saturn') && (personal(other(x, 'saturn')) || ['ascendant', 'midheaven', 'jupiter', 'saturn'].includes(other(x, 'saturn'))))
    || (has(x, 'ascendant') && x.type === 'opposition' && personal(other(x, 'ascendant')))) t.push('evlilik');
  if (x.kategori === 'nokta' || (has(x, 'pluto') && (personal(other(x, 'pluto')) || other(x, 'pluto') === 'ascendant'))) t.push('karmik');
  return t;
}

/** Birincil menü: tam metin yalnızca burada (öncelik: düğüm/Chiron → Merkür → Ay → Satürn → Plüton → Venüs/Mars). */
function primaryOf(x: SynAspect, themes: readonly MenuId[]): MenuId | null {
  const pref: MenuId[] = x.kategori === 'nokta' ? ['karmik']
    : has(x, 'mercury') ? ['iletisim'] : has(x, 'moon') ? ['duygusal'] : has(x, 'saturn') ? ['evlilik'] : has(x, 'pluto') ? ['karmik'] : ['ask'];
  for (const p of [...pref, ...MENU_ORDER]) if (themes.includes(p)) return p;
  return null;
}

/** Belirtili açı adı ("Güneş–Ay kavuşumu", "Satürn–Venüs karesi"). */
const ACI_ADI = localized<Record<string, string>>({ conjunction: 'kavuşumu', opposition: 'karşıtlığı', square: 'karesi', trine: 'üçgeni', sextile: 'altmışlığı' }, EN_ASPECT);
/** Kısa açı adı ("… kare bağı", "… karşıtlık bağı"); "karşıt açı bağı" gibi çift ad kurulmaz. */
const ACI_KISA = localized<Record<string, string>>({ conjunction: 'kavuşum', opposition: 'karşıtlık', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' }, EN_ASPECT);
const natureKey = (type: string) => (type === 'conjunction' ? 'kavusum' : type === 'trine' || type === 'sextile' ? 'uyumlu' : 'zorlayici');
const nodeKey = (type: string) => (type === 'conjunction' ? 'kavusum' : type === 'opposition' ? 'karsit' : 'kare');

export function fmtOrb(d: number): string {
  let deg = Math.floor(d);
  let min = Math.round((d - deg) * 60);
  if (min === 60) { deg += 1; min = 0; }
  return `${deg}°${String(min).padStart(2, '0')}′`;
}

function balanceOf(xs: readonly SynAspect[]): Balance {
  const relevant = xs.filter((x) => !x.kusaksal);
  let d = 0, z = 0;
  for (const x of relevant) {
    if (x.nitelik === 'destekleyici') d += x.onem;
    else if (x.nitelik === 'zorlayici') z += x.onem;
    else if (x.nitelik === 'yogun') { z += x.onem * 0.5; d += x.onem * 0.25; }
  }
  if (d + z < 15) return 'yok';
  if (d >= z * 1.5) return 'destek';
  if (z >= d * 1.5) return 'zor';
  return 'dengeli';
}

export function interpretSynastryModel(lib: AstroLibrary, m: SynastryModel, charts: { a: NatalChart; b: NatalChart }, labels: { a: string; b: string }, iliski: Relation | null = null): SynastryReading {
  const Y = lib.synastryText;
  const N = Y.nokta as Record<string, { ad: string; iyelik: string; anlam: string }>;
  const en = isEn();
  const name = (k: PersonKey) => labels[k] || (k === 'a' ? L('Birinci kişi', 'Person 1') : L('İkinci kişi', 'Person 2'));
  const gen = (k: PersonKey) => (en ? possessive(name(k)) : nameGenitive(name(k)));
  const phrase = (k: PersonKey, p: string) => `${gen(k)} ${N[p]?.iyelik ?? p}`;
  const romantic = ROMANTIC.has(iliski);
  const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Sinastri kalıbında eksik değişken: ${k}`);
    return v;
  });
  // 1) Açı metinleri (tek kaynak)
  const acilar: Record<string, AspectReading> = {};
  for (const x of m.acilar) {
    const aci = (Y.aci as Record<string, string>)[x.type] ?? x.type;
    const head = `${name('a')} · ${N[x.a.nokta]?.ad} — ${name('b')} · ${N[x.b.nokta]?.ad} · ${aci} (orb ${fmtOrb(x.orb)})`;
    let body: string;
    const isNode = x.a.nokta === 'northNode' || x.b.nokta === 'northNode';
    const isChiron = !isNode && (x.a.nokta === 'chiron' || x.b.nokta === 'chiron');
    if (isNode || isChiron) {
      const key = isNode ? 'northNode' : 'chiron';
      const holder = x.a.nokta === key ? x.a : x.b;
      const target = x.a.nokta === key ? x.b : x.a;
      const tpl = (isNode ? Y.dugum : Y.kiron) as Record<string, string>;
      body = fill(tpl[nodeKey(x.type)]!, {
        x: phrase(holder.kisi, holder.nokta), y: phrase(target.kisi, target.nokta), X: name(holder.kisi), Y: name(target.kisi), anlam: N[target.nokta]?.anlam ?? '',
      });
    } else {
      const [p, q] = [x.a, x.b].sort((u, v) => ORDER.indexOf(u.nokta) - ORDER.indexOf(v.nokta)) as [typeof x.a, typeof x.b];
      const entry = (Y.cift as Record<string, Record<string, string>>)[`${p.nokta}-${q.nokta}`];
      const vars = { x: phrase(p.kisi, p.nokta), y: phrase(q.kisi, q.nokta), X: name(p.kisi), Y: name(q.kisi) };
      if (entry && (romantic || !ROMANTIC_PAIRS.has(`${p.nokta}-${q.nokta}`))) body = fill(entry[natureKey(x.type)]!, vars);
      else {
        const variants = (Y['genel-nitelik'] as Record<string, readonly string[]>)[natureKey(x.type)]!;
        const v = variants[(ORDER.indexOf(p.nokta) + ORDER.indexOf(q.nokta)) % variants.length]!;
        body = en ? `${vars.x} (${N[p.nokta]?.anlam}) and ${vars.y} (${N[q.nokta]?.anlam}) form ${an(aci)}. ${v}`
          : `${vars.x} (${N[p.nokta]?.anlam}) ile ${vars.y} (${N[q.nokta]?.anlam}) arasında ${aci} var. ${v}`;
      }
    }
    const orbTone = fill(x.orb <= 1 ? Y.orb.dar : x.orb <= 3 ? Y.orb.orta : Y.orb.genis, { orb: fmtOrb(x.orb) });
    const extra = [orbTone, x.kusaksal ? Y.kusaksal : null, x.saateBagli ? Y['saate-bagli'] : null].filter(Boolean).join(' ');
    const temalar = themesOf(x);
    // Kısa metin ilk cümleciktir; "X ile Y kavuşuyor" tek başına anlam taşımadığı için iki noktadan sonrası da alınır
    // İngilizcede cümle sonu da bölücüdür (metinler noktalı virgül yerine nokta kullanabilir); "is conjunct …" Türkçedeki "kavuşuyor" gibi
    const ilk = body.split(en ? /[;:]|(?<!\b[A-Z])\.(?:\s|$)/ : /[;:]/)[0]!.trim();
    const first = (en ? / is conjunct .+$| meet at the same point$/u : /(kavuşuyor|buluşuyor)$/u).test(ilk) ? body.split(en ? /;|(?<!\b[A-Z])\.(?:\s|$)/ : /[;.]/)[0]!.trim() : ilk;
    acilar[x.id] = { baslik: head, metin: `${body} ${extra}`, kisa: `${first}.`, temalar, birincil: primaryOf(x, temalar) };
  }

  // 2) Ev yerleşimleri (iki yön; aynı eve düşen birden çok gezegen birlikte)
  const rol = lib.synastry.rol as Record<string, string>;
  // Romantik olmayan bağlamda 5. ev "romantizm" yerine ortak keyif olarak anılır (talimat §3.3)
  const alan = romantic ? lib.synastry['ev-alani'] as Record<string, string> : { ...(lib.synastry['ev-alani'] as Record<string, string>), '5': L('keyif, yaratıcılık ve ortak eğlence', 'enjoyment, creativity, and shared fun') };
  const overlayText = (o: SynOverlay) => (en
    ? `${phrase(o.gezegenSahibi, o.gezegen)} falls in ${gen(o.evSahibi)} ${houseEn(o.ev)}: ${name(o.evSahibi)} may feel the influence of ${gen(o.gezegenSahibi)} ${rol[o.gezegen]} in matters of ${alan[String(o.ev)]}.`
      + (o.olasiEvler ? ` Because the birth time is unknown, the Moon may fall in the ${listEn(o.olasiEvler.map(ordinal)).replace(/,? and (?=\S+$)/, ' or ')} house during the day; this placement depends on the birth time (${houseEn(o.ev)} assuming noon).` : '')
    : `${phrase(o.gezegenSahibi, o.gezegen)}, ${gen(o.evSahibi)} ${o.ev}. evine düşüyor: ${gen(o.gezegenSahibi)} ${rol[o.gezegen]}, ${gen(o.evSahibi)} ${alan[String(o.ev)]} alanında hissedilebilir.`
      + (o.olasiEvler ? ` Doğum saati bilinmediği için Ay gün içinde ${o.olasiEvler.join(', ')}. evlerde olabilir; bu yerleşim saate bağlıdır (öğle varsayımına göre ${o.ev}. ev).` : ''));
  const withText = (rows: readonly SynOverlay[] | null) => (rows ? rows.map((o) => ({ ...o, metin: overlayText(o) })) : null);
  const birlesik: SynSection[] = [];
  for (const rows of [m.evler.aInB, m.evler.bInA]) {
    if (!rows) continue;
    const byHouse = new Map<number, SynOverlay[]>();
    for (const o of rows) byHouse.set(o.ev, [...(byHouse.get(o.ev) ?? []), o]);
    for (const [ev, list] of [...byHouse.entries()].sort((p, q) => p[0] - q[0])) {
      if (list.length < 2) continue;
      const o = list[0]!;
      birlesik.push({
        tur: 'ev', baslik: en ? `${gen(o.evSahibi)} ${houseEn(ev)} · ${list.length} planets` : `${gen(o.evSahibi)} ${ev}. evi · ${list.length} gezegen`,
        metin: fill(Y['ev-birlesik'], { Y: name(o.evSahibi), n: en ? ordinal(ev) : String(ev), liste: en ? listEn(list.map((r) => withThe(N[r.gezegen]?.ad ?? r.gezegen))) : list.map((r) => N[r.gezegen]?.ad ?? r.gezegen).join(', '), alan: alan[String(ev)]! }),
      });
    }
  }
  const evler = { aInB: withText(m.evler.aInB), bInA: withText(m.evler.bInA), birlesik };

  // 3) Genel Özet üreticileri (kurala dayalı; yalnız ilgili sayfada gösterilen göstergelerden)
  const GO = lib.genelOzet;
  const SY = GO.sinastri as Record<string, readonly string[]>;
  const KONU = GO['sinastri-konu'] as Record<string, string>;
  const w = summaryWriter(['sinastri', iliski ?? '-', labels.a, labels.b, ...m.acilar.map((x) => x.id)]);
  const A = name('a'), B = name('b');
  // Okuma genelinde kalıp kaydı (denetçi S1): bir kalıp varyantı bir sayfada kullanıldıysa diğer sayfa başka varyant alır;
  // böylece aynı çiftin farklı sayfa özetleri aynı cümle çerçevesini tekrar etmez.
  const usedFrames = new Map<string, Set<number>>();
  /** strict: bütün varyantlar başka sayfalarda kullanıldıysa null (isteğe bağlı cümle tekrar etmek yerine atlanır). */
  const sayFrame = (k: string, vars: Record<string, string>, strict: boolean): string | null => {
    const v = SY[k]!;
    // Tam, "-tek" ve "-yalin" varyantları aynı sırada aynı çerçeveyi kullanır: kayıt aile tabanına göre tutulur
    const base = k.replace(/-(tek|yalin)$/, '');
    const used = usedFrames.get(base) ?? new Set<number>();
    const start = v.indexOf(w.pick(v));
    let ix = -1;
    for (let n = 0; n < v.length; n++) { const c = (start + n) % v.length; if (!used.has(c)) { ix = c; break; } }
    if (ix < 0) { if (strict) return null; ix = start; }
    used.add(ix);
    usedFrames.set(base, used);
    return w.fill(v[ix]!, { A, B, ...vars });
  };
  const say = (k: string, vars: Record<string, string> = {}) => sayFrame(k, vars, false)!;
  const MENU_IX: Record<MenuId, number> = { ask: 0, duygusal: 1, iletisim: 2, evlilik: 3, karmik: 4, genel: 0 };
  /** Menüye göre varyant: aynı kalıp ailesinden farklı menüler farklı cümle alır (denetçi S1, sayfalar arası tekrar). */
  const sayAt = (k: string, id: MenuId, vars: Record<string, string> = {}) => { const v = SY[k]!; return w.fill(v[MENU_IX[id] % v.length]!, { A, B, ...vars }); };
  const closingOf = (id: MenuId) => say(`kapanis-menu-${id}`);
  const konuKey = (id: MenuId) => (id === 'ask' && !romantic ? 'ask-diger' : id === 'evlilik' && !romantic ? 'evlilik-diger' : id);
  // İngilizcede cümle başı konu bir giriş öbeğidir ("In terms of …, …"): "Affection and attraction … is" gibi uyum sorunu çıkmaz
  const konuVars = (id: MenuId) => ({ konu: KONU[konuKey(id)]!, konuBas: en ? `in terms of ${KONU[konuKey(id)]!}` : KONU[`${konuKey(id)}-bas`]! });
  const pointTheme0 = (p: string) => (GO.gezegen as Record<string, string>)[p] ?? (GO['sinastri-nokta'] as Record<string, string>)[p] ?? N[p]?.anlam ?? p;
  // Ortak tablo tek kişiye yazılmış ("goals and your role …"); iki kişilik metinde "your" düşer
  const pointTheme = (p: string) => (en ? pointTheme0(p).replace(/\byour /g, '') : pointTheme0(p));
  const natureOf = (x: SynAspect) => (x.nitelik === 'destekleyici' ? 'destekleyici' : x.nitelik === 'zorlayici' ? 'zorlayici' : 'kavusum');
  /** Açı cümlesi: nokta teması özette bir kez (denetçi N1); iki tema yeniyse tam, biri yeniyse "-tek", hiçbiri değilse "-yalin". */
  const aspectSentence = (fam: 'ana' | 'ikinci', x: SynAspect, themed: Set<string>): string | null => {
    const base = { x: phrase(x.a.kisi, x.a.nokta), y: phrase(x.b.kisi, x.b.nokta), aci: (Y.aci as Record<string, string>)[x.type] ?? x.type };
    const fa = !themed.has(x.a.nokta), fb = !themed.has(x.b.nokta) && x.b.nokta !== x.a.nokta;
    const k = `${fam}-${natureOf(x)}`;
    const strict = fam === 'ikinci';
    // Tema yalnız cümle gerçekten kurulursa "anıldı" sayılır
    if (fa && fb) { const s0 = sayFrame(k, { ...base, temaX: pointTheme(x.a.nokta), temaY: pointTheme(x.b.nokta) }, strict); if (s0) { themed.add(x.a.nokta); themed.add(x.b.nokta); } return s0; }
    if (fa || fb) { const p0 = fa ? x.a.nokta : x.b.nokta; const s0 = sayFrame(`${k}-tek`, { ...base, tema: pointTheme(p0) }, strict); if (s0) themed.add(p0); return s0; }
    return sayFrame(`${k}-yalin`, base, strict);
  };
  const summarySection = (g: GenelOzet): SynSection => ({ tur: 'genel-ozet', baslik: genelOzetTitle(), metin: g.paragraflar.join('\n\n'), paragraflar: g.paragraflar });
  const done = (groups: Array<Array<string | null>>, optional: Array<string | null> = []): GenelOzet => ({ paragraflar: paragraphs(...fitSummary(groups, optional)) });
  /** Menüde gösterilen burç satırı (kisi): iki kişinin aynı gezegeninin burçları; saati bilinmeyen Ay iki burçta olabiliyorsa anılmaz. */
  const signPair = (planet: string, themed: Set<string>) => {
    const sa = charts.a.bodies.find((b) => b.key === planet), sb = charts.b.bodies.find((b) => b.key === planet);
    if (!sa || !sb) return null;
    if (planet === 'moon' && (['a', 'b'] as const).some((k) => (m.guvenilirlik.ayAraligi[k]?.burclar.length ?? 1) > 1)) return null;
    const [ga, gb] = [zodiacOf(sa.longitude).sign, zodiacOf(sb.longitude).sign];
    const tema = themed.has(planet) ? N[planet]?.anlam ?? pointTheme(planet) : (themed.add(planet), pointTheme(planet));
    const vars = { gezegen: N[planet]?.ad ?? planet, tema, burc: SIGN_TR[ga]!, burcA: SIGN_TR[ga]!, burcB: SIGN_TR[gb]! };
    return ga === gb ? say('kisi-ayni-burc', vars) : ELEMENT[ga as keyof typeof ELEMENT] === ELEMENT[gb as keyof typeof ELEMENT] ? say('kisi-ayni-element', vars) : say('kisi-farkli', vars);
  };
  const KISI: Partial<Record<MenuId, readonly string[]>> = { ask: romantic ? ['venus', 'mars'] : ['venus'], duygusal: ['moon'], iletisim: ['mercury'] };
  const overlaySentence = (o: SynOverlay) => say('ev', { x: phrase(o.gezegenSahibi, o.gezegen), Bin: gen(o.evSahibi), ev: String(o.ev), alan: alan[String(o.ev)]! });

  /** Alan menüsü özeti: denge, en belirgin açı, burç satırı, ikinci açı (mümkünse farklı nitelikte), ev yerleşimi, kapanış. */
  const areaSummary = (id: Exclude<MenuId, 'genel'>, xs: readonly SynAspect[], bal: Balance): GenelOzet => {
    const themed = new Set<string>();
    const kv = konuVars(id);
    // Bu menüde birincil olan açılar önce (aynı açı başka menünün özetinde de "en belirgin" diye anlatılmasın)
    const own = xs.filter((x) => acilar[x.id]!.birincil === id);
    const pool = own.length >= 2 ? own : [...own, ...xs.filter((x) => !own.includes(x))];
    const first = pool[0];
    const anaS = first ? aspectSentence('ana', first, themed) : null;
    let kisiS: string | null = null;
    for (const pl of KISI[id] ?? []) { kisiS = signPair(pl, themed); if (kisiS) break; }
    const second = first ? pool.find((x) => x !== first && natureOf(x) !== natureOf(first)) ?? pool.find((x) => x !== first) : undefined;
    const ikinciS = second ? aspectSentence('ikinci', second, themed) : null;
    const ov = [...(evler.aInB ?? []), ...(evler.bInA ?? [])].find((o) => menusOfOverlay(o).includes(id) && primaryOfOverlay(o) === id && !o.olasiEvler);
    const evS = ov ? overlaySentence(ov) : null;
    const groups: Array<Array<string | null>> = [[sayAt(`denge-${bal}`, id, kv), anaS], [kisiS, ikinciS], [evS, closingOf(id)]];
    // Sayfada başka açı da gösteriliyorsa ve özet kısa kaldıysa bir açı daha (kelime doldurma değil, sayfadaki gösterge)
    const third = pool.find((x) => x !== first && x !== second && !x.kusaksal);
    if (third && wordCount(groups.flat().filter((g): g is string => !!g)) < 110) groups[1]!.push(aspectSentence('ikinci', third, themed) ?? null);
    return done(groups, [evS]);
  };

  /** Genel İlişki Analizi özeti: genel denge, en belirgin gösterge, karşı nitelikteki güçlü gösterge, alanların görünümü. */
  const generalSummary = (core: readonly SynAspect[], sup: readonly SynAspect[], hard: readonly SynAspect[], bal: Balance, areas: readonly SynMenu[]): GenelOzet => {
    const themed = new Set<string>();
    const first = core[0];
    // Genel sayfa kendi kalıplarını kullanır ("X ile Y … bağı"): alan menüleri ve açı sayfasıyla ortak kelime dizisi oluşmaz (denetçi S1)
    const av = (x: SynAspect) => ({ x: phrase(x.a.kisi, x.a.nokta), y: phrase(x.b.kisi, x.b.nokta), aci: ACI_KISA[x.type] ?? x.type });
    void themed;
    // Genel sayfa açıyı tema ifadesiyle değil, belirleyici olduğu menülerle anlatır (alan özetleriyle ortak dizi oluşmaz)
    const menuler = first ? acilar[first.id]!.temalar.map((t) => MENU_TITLE(t, romantic)) : [];
    const menuYer = en ? `in the ${listEn(menuler.map((t) => `“${t}”`))} ${menuler.length > 1 ? 'sections' : 'section'}` : `${listTr(menuler)} ${menuler.length > 1 ? 'başlıklarında' : 'başlığında'}`;
    const anaS = first ? (menuler.length ? say(`genel-ana-${natureOf(first)}`, { ...av(first), menuYer }) : say('genel-ana-genel', av(first))) : null;
    const counter = first ? (natureOf(first) === 'destekleyici' ? hard : sup).find((x) => x !== first) : undefined;
    const ikinciS = counter ? say(`genel-karsi-${natureOf(counter) === 'destekleyici' ? 'destekleyici' : 'zorlayici'}`, av(counter)) : null;
    const iyi = areas.find((a) => a.denge === 'destek');
    const zor = areas.find((a) => a.denge === 'zor');
    const alanS = iyi && zor ? say('genel-alanlar', { iyi: iyi.baslik, zor: zor.baslik }) : iyi ? say('genel-alan-iyi', { iyi: iyi.baslik }) : zor ? say('genel-alan-zor', { zor: zor.baslik }) : null;
    // "Temel dinamik" bölümündeki en dar açı (ana ve karşı göstergeden farklıysa)
    const tight = [...core].sort((p, q) => p.orb - q.orb)[0];
    const darS = tight && tight !== first && tight !== counter ? say('genel-dar', av(tight)) : null;
    return done([[say(`genel-denge-${bal}`), anaS], [ikinciS, darS, alanS], [closingOf('genel')]]);
  };

  /** Gezegen Açıları sayfası (Premium): nitelik dağılımı, en belirgin ve en dar açı, kuşaksal açılar. Rakam ve orb değeri yok. */
  const aspectsSummary = (core: readonly SynAspect[], bal: Balance): GenelOzet => {
    const themed = new Set<string>();
    const all = m.acilar;
    const parts: Array<[number, string]> = [
      [all.filter((x) => x.nitelik === 'destekleyici').length, 'destekleyici'],
      [all.filter((x) => x.nitelik === 'zorlayici').length, 'zorlayıcı'],
      [all.filter((x) => x.nitelik === 'yogun' || x.nitelik === 'notr').length, 'kavuşum niteliğinde'],
    ];
    const nz = parts.filter(([n]) => n > 0);
    // Denetçi P2 (toplu geçiş): dağılım sayıyla değil tonla anlatılır
    const [u, z, k] = parts.map(([n]) => n) as [number, number, number];
    const ton = k * 2 > all.length ? 'kavusum' : u > z * 1.5 ? 'destek' : z > u * 1.5 ? 'gerilim' : 'dengeli';
    const dist = nz.length ? say(`acilar-ton-${ton}`) : null;
    const first = core[0];
    const av = (x: SynAspect) => ({ pa: N[x.a.nokta]?.ad ?? x.a.nokta, pb: N[x.b.nokta]?.ad ?? x.b.nokta, aci: ACI_ADI[x.type] ?? x.type });
    void themed;
    // Açı sayfası: listedeki yeri ("X–Y açı") ve kendi kapanışı; genel ve alan özetleriyle ortak cümle yok (denetçi S1)
    const anaS = first ? say(`acilar-ana-${natureOf(first)}`, av(first)) : null;
    const tight = [...core].sort((p, q) => p.orb - q.orb)[0];
    const darS = tight && tight !== first ? say('acilar-dar', av(tight)) : null;
    const second = core.find((x) => x !== first && x !== tight);
    const NIT: Record<string, string> = L({ destekleyici: 'destekleyici', zorlayici: 'zorlayıcı', kavusum: 'yoğun' }, { destekleyici: 'supportive', zorlayici: 'challenging', kavusum: 'intense' });
    const ikinciS = second ? say('acilar-ikinci', { ...av(second), nitelik: NIT[natureOf(second)]! }) : null;
    const kusS = all.some((x) => x.kusaksal) ? say('acilar-kusaksal') : null;
    void bal;
    return done([[dist, anaS, ikinciS], [darS, kusS], [say('acilar-kapanis')]]);
  };

  /** Karşılıklı Ev Yerleşimleri sayfası (Premium): her yönde en çok gezegen alan ev, aynı eve düşen gezegenler. */
  const housesSummary = (): GenelOzet | null => {
    const topHouse = (rows: readonly SynOverlay[] | null) => {
      if (!rows?.length) return null;
      const c = new Map<number, number>();
      for (const o of rows) c.set(o.ev, (c.get(o.ev) ?? 0) + 1);
      return [...c.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]![0];
    };
    const evA = topHouse(evler.aInB), evB = topHouse(evler.bInA);
    if (evA === null && evB === null) return null;
    const Ain = gen('a'), Bin = gen('b');
    const giris = evA !== null && evB !== null
      ? say('evler-giris', { Ain, Bin, evA: String(evA), evB: String(evB) })
      : say('evler-tek-yon', evA !== null ? { X: A, Xin: Ain, Yin: Bin, ev: String(evA) } : { X: B, Xin: Bin, Yin: Ain, ev: String(evB) });
    const alanS = evA !== null && evB !== null
      ? (evA !== evB ? say('evler-alan', { alanA: alan[String(evA)]!, alanB: alan[String(evB)]! }) : say('evler-alan-ortak', { alan: alan[String(evA)]! }))
      : null;
    // Ev alanı ve "kişinin N. evi" bir kez (denetçi G1): anılan ev "bu ev", alanı yazılmış ev "anılan alan" olarak geçer
    const named = new Set<string>([...(evA !== null ? [`${Bin}|${evA}`] : []), ...(evB !== null ? [`${Ain}|${evB}`] : [])]);
    const alanUsed = new Set<number>(alanS ? [evA!, evB!] : []);
    const placeSay = (fam: string, owner: string, ev: number, vars: Record<string, string>) => {
      const k = `${owner}|${ev}`;
      if (named.has(k)) return say(`${fam}-yalin`, vars);
      named.add(k);
      if (alanUsed.has(ev)) return say(`${fam}-tek`, vars);
      alanUsed.add(ev);
      return say(fam, { ...vars, alan: alan[String(ev)]! });
    };
    const b0 = birlesik[0];
    const bm = b0 ? (en ? /^(.+) (\d+)(?:st|nd|rd|th) house · / : /^(.+) (\d+)\. evi · /).exec(b0.baslik ?? '') : null;
    const birS = bm ? placeSay('evler-birlesik', bm[1]!, Number(bm[2]), { Yin: bm[1]!, ev: bm[2]! }) : null;
    const key = [...(evler.aInB ?? []), ...(evler.bInA ?? [])].find((o) => ['sun', 'moon', 'venus', 'mars'].includes(o.gezegen) && [1, 5, 7].includes(o.ev) && !o.olasiEvler);
    const keyS = key ? placeSay('evler-anahtar', gen(key.evSahibi), key.ev, { Bin: gen(key.evSahibi), ev: String(key.ev), gezegen: phrase(key.gezegenSahibi, key.gezegen), tema: (lib.genelOzet.gezegen as Record<string, string>)[key.gezegen]! }) : null;
    return done([[giris, alanS, keyS], [birS, say('evler-kapanis')]]);
  };

  // 4) Menüler
  const M = Y.menu;
  const ctx = iliski ? (Y.iliski as Record<Relation, string>)[iliski] : '';
  const inMenu = (id: MenuId) => m.acilar.filter((x) => acilar[x.id]!.temalar.includes(id));
  const aspectSections = (id: MenuId): SynSection[] => inMenu(id).map((x) => {
    const r = acilar[x.id]!;
    if (r.birincil === id) return { tur: 'madde', baslik: r.baslik, metin: r.metin, kaynak: [x.id] };
    const where = r.birincil ? MENU_TITLE(r.birincil, romantic) : '';
    return { tur: 'ozet', baslik: r.baslik, metin: en ? `${r.kisa} The full reading is in the “${where}” section.` : `${r.kisa} Ayrıntılı yorum ${where} bölümünde.`, kaynak: [x.id] };
  });
  // Ev yerleşimleri de açılar gibi: tam metin yalnızca birincil menüde, diğerlerinde kısa yönlendirme (eş oturum denetimi B3)
  const HOUSE_MENUS: ReadonlyArray<[MenuId, readonly number[], readonly string[]]> = [
    ['ask', [5, 7], ['sun', 'moon', 'venus', 'mars']], ['duygusal', [4], ['moon']], ['iletisim', [3], ['mercury']],
    ['evlilik', [4, 7], ['sun', 'moon', 'venus', 'saturn', 'jupiter']], ['karmik', [8, 12], ['saturn', 'pluto']],
  ];
  const menusOfOverlay = (o: SynOverlay) => HOUSE_MENUS.filter(([, hs, ps]) => hs.includes(o.ev) && ps.includes(o.gezegen)).map(([id]) => id);
  const primaryOfOverlay = (o: SynOverlay): MenuId | null => {
    const ms = menusOfOverlay(o);
    const pref: MenuId = o.gezegen === 'mercury' ? 'iletisim' : o.gezegen === 'moon' ? 'duygusal' : o.gezegen === 'saturn' || o.gezegen === 'jupiter' ? 'evlilik' : o.gezegen === 'pluto' ? 'karmik' : 'ask';
    return ms.includes(pref) ? pref : MENU_ORDER.find((x) => ms.includes(x)) ?? null;
  };
  const houseSections = (id: MenuId): SynSection[] => {
    const out: SynSection[] = [];
    for (const rows of [evler.aInB, evler.bInA]) {
      for (const o of rows ?? []) {
        if (!menusOfOverlay(o).includes(id)) continue;
        const baslik = `${name(o.gezegenSahibi)} · ${N[o.gezegen]?.ad} → ${name(o.evSahibi)} · ${en ? houseEn(o.ev) : `${o.ev}. ev`}`;
        const p = primaryOfOverlay(o);
        out.push(p === id ? { tur: 'ev', baslik, metin: o.metin } : { tur: 'ozet', baslik, metin: en ? `${o.metin.split(':')[0]}. The full reading is in the “${MENU_TITLE(p!, romantic)}” section.` : `${o.metin.split(':')[0]}. Ayrıntılı yorum ${MENU_TITLE(p!, romantic)} bölümünde.` });
      }
    }
    return out;
  };
  const signLine = (k: PersonKey, body: string, key: 'ay-burc' | 'merkur-burc' | 'venus-burc' | 'mars-burc') => {
    const c = charts[k];
    const lon = c.bodies.find((b) => b.key === body)?.longitude;
    if (lon === undefined) return null;
    const s = zodiacOf(lon).sign;
    const text = (Y[key] as Record<string, string>)[s]!;
    const range = body === 'moon' ? m.guvenilirlik.ayAraligi[k] : null;
    if (en) {
      const noteEn = range && range.burclar.length > 1 ? ` (Because the birth time is unknown, the Moon may be in ${range.burclar.map((b) => SIGN_TR[b]).join(' or ')} during the day; this line assumes 12:00 local time.)` : '';
      return { tur: 'kisi' as const, baslik: `${name(k)} · ${N[body]?.ad} in ${SIGN_TR[s]}`, metin: `${phrase(k, body)} is in ${SIGN_TR[s]}. Traditionally, this placement describes someone who ${text}${noteEn}` };
    }
    const note = range && range.burclar.length > 1 ? ` (Doğum saati bilinmediği için Ay gün içinde ${range.burclar.map((b) => SIGN_TR[b]).join(' ve ')} burçlarında olabilir; bu satır yerel 12:00 varsayımına göre.)` : '';
    return { tur: 'kisi' as const, baslik: `${name(k)} · ${N[body]?.ad} ${SIGN_TR[s]} burcunda`, metin: `${phrase(k, body)} ${SIGN_TR[s]} burcunda. Bu yerleşim geleneksel olarak şöyle yorumlanır: ${text}${note}` };
  };
  const menu = (id: Exclude<MenuId, 'genel'>, giris: string, extra: SynSection[] = [], houses: SynSection[] = []): SynMenu => {
    const xs = inMenu(id);
    const bal = balanceOf(xs);
    const bolumler: SynSection[] = [{ tur: 'giris', metin: `${giris} ${ctx}`.trim() }, ...extra];
    const asp = aspectSections(id);
    bolumler.push(...asp, ...houses);
    if (id !== 'karmik' && m.guvenilirlik.seviye === 'kismi') bolumler.push({ tur: 'not', metin: m.guvenilirlik.notlar.join(' ') });
    // Genel Özet (talimat: Tüm modüllerde Genel Özet standardı): eski tek cümlelik alan sentezinin yerine, menünün en altında
    bolumler.push(summarySection(areaSummary(id, xs, bal)));
    return { id, baslik: MENU_TITLE(id, romantic), altBaslik: MENU_SUB(id, romantic), bolumler, gostergeler: xs.map((x) => x.id), denge: bal };
  };

  // Saati bilinmeyen Ay: öğlede olmayıp günün başka saatlerinde oluşabilen açılar (yorumsuz; eş oturum denetimi B1)
  const possibleMoon: SynSection[] = m.olasiAyAcilari.length ? [en ? {
    tur: 'not', baslik: 'Moon aspects that depend on the birth time',
    metin: `Because the birth time is unknown, the Moon may also form these aspects at other times of the day; they were not interpreted because they are uncertain: ${m.olasiAyAcilari.map((p) => `${phrase(p.ayKisi, 'moon')} → ${phrase(p.hedefKisi, p.hedef)} ${(Y.aci as Record<string, string>)[p.type]} (between ${p.saatler[0]} and ${p.saatler[1]} local time)`).join('; ')}.`,
  } : {
    tur: 'not', baslik: 'Saate göre oluşabilecek Ay açıları',
    metin: `Doğum saati bilinmediği için Ay günün başka saatlerinde şu açıları da yapabilir; bunlar kesin olmadığından yorumlanmadı: ${m.olasiAyAcilari.map((p) => `${phrase(p.ayKisi, 'moon')} → ${phrase(p.hedefKisi, p.hedef)} ${(Y.aci as Record<string, string>)[p.type]} (yerel ${p.saatler[0]}–${p.saatler[1]} arası)`).join('; ')}.`,
  }] : [];
  const ask = menu('ask', romantic ? M.ask.giris : M.ask['giris-diger'],
    [signLine('a', 'venus', 'venus-burc'), signLine('b', 'venus', 'venus-burc'), ...(romantic ? [signLine('a', 'mars', 'mars-burc'), signLine('b', 'mars', 'mars-burc')] : [])].filter((s): s is NonNullable<typeof s> => s !== null),
    houseSections('ask'));
  const duygusal = menu('duygusal', M.duygusal.giris, [signLine('a', 'moon', 'ay-burc'), signLine('b', 'moon', 'ay-burc')].filter((s): s is NonNullable<typeof s> => s !== null), [...houseSections('duygusal'), ...possibleMoon]);
  const iletisim = menu('iletisim', M.iletisim.giris, [signLine('a', 'mercury', 'merkur-burc'), signLine('b', 'mercury', 'merkur-burc')].filter((s): s is NonNullable<typeof s> => s !== null), houseSections('iletisim'));
  const evlilik = menu('evlilik', romantic ? M.evlilik.giris : M.evlilik['giris-diger'], [], houseSections('evlilik'));
  const karmik = menu('karmik', M.karmik.giris, [], houseSections('karmik'));

  // Genel İlişki Analizi: temel dinamik, en güçlü destekleyici ve zorlayıcı göstergeler, alanların özeti, çalışılabilecek konular, sentez
  const G = M.genel;
  const core = m.acilar.filter((x) => !x.kusaksal);
  const sup = core.filter((x) => x.nitelik === 'destekleyici').slice(0, 3);
  const hard = core.filter((x) => x.nitelik === 'zorlayici' || x.nitelik === 'yogun').slice(0, 3);
  const genel: SynSection[] = [{ tur: 'giris', metin: `${Y.cerceve} ${G.giris} ${ctx}`.trim() }];
  const top = core.slice(0, 3);
  // Temel dinamik: sayısal tablo ve en belirgin göstergelerin adları (metinleri aşağıdaki listelerde; tekrar yok)
  const pers = core.filter((x) => x.kategori === 'kisisel' || x.kategori === 'eksen');
  const cnt = (n: SynNature) => pers.filter((x) => x.nitelik === n).length;
  const tight = [...core].sort((p, q) => p.orb - q.orb)[0];
  if (top.length) {
    genel.push({
      tur: 'ozet', baslik: L('Temel dinamik', 'Core dynamic'), kaynak: top.map((x) => x.id),
      metin: en
        ? `Among aspects involving personal planets or angles: ${cnt('destekleyici')} supportive, ${cnt('zorlayici')} challenging, and ${cnt('yogun') + cnt('notr')} intense or neutral conjunctions. `
          + `The most prominent indicators: ${top.map((x) => `${N[x.a.nokta]?.ad}–${N[x.b.nokta]?.ad} ${(Y.aci as Record<string, string>)[x.type]}`).join(', ')}.`
          + (tight ? ` The contact closest to exact is the ${N[tight.a.nokta]?.ad}–${N[tight.b.nokta]?.ad} ${(Y.aci as Record<string, string>)[tight.type]}.` : '')
        : `Kişisel gezegenler ve eksenler arasında ${cnt('destekleyici')} destekleyici, ${cnt('zorlayici')} zorlayıcı ve ${cnt('yogun') + cnt('notr')} kavuşum niteliğinde açı var. `
        + `En belirgin göstergeler: ${top.map((x) => `${N[x.a.nokta]?.ad}–${N[x.b.nokta]?.ad} ${(Y.aci as Record<string, string>)[x.type]}`).join(', ')}.`
        + (tight ? ` Tam açıya en yakın temas ${N[tight.a.nokta]?.ad}–${N[tight.b.nokta]?.ad} ${(Y.aci as Record<string, string>)[tight.type]}.` : ''),
    });
  }
  if (sup.length) genel.push({ tur: 'ozet', baslik: L('Güçlü destekleyici göstergeler', 'Strong supportive indicators'), metin: sup.map((x) => `${acilar[x.id]!.baslik}: ${acilar[x.id]!.kisa}`).join('\n'), kaynak: sup.map((x) => x.id) });
  if (hard.length) genel.push({ tur: 'ozet', baslik: L('Önemli zorlayıcı ya da yoğun göstergeler', 'Key challenging or intense indicators'), metin: hard.map((x) => `${acilar[x.id]!.baslik}: ${acilar[x.id]!.kisa}`).join('\n'), kaynak: hard.map((x) => x.id) });
  const areaMenus: Array<[keyof typeof G.alan, SynMenu]> = [['duygusal', duygusal], ['iletisim', iletisim], ['ask', ask], ['evlilik', evlilik], ['karmik', karmik]];
  const areaLines: string[] = [];
  const work: string[] = [];
  for (const [k, mm] of areaMenus) {
    const strongest = m.acilar.find((x) => mm.gostergeler.includes(x.id) && !x.kusaksal);
    const label = k === 'ask' && !romantic ? L('Yakınlık ve sıcaklık', 'Closeness and warmth') : k === 'evlilik' && !romantic ? L('Uzun vadeli iş birliği', 'Long-term cooperation') : G.alan[k];
    const strongestS = strongest ? `${N[strongest.a.nokta]?.ad}–${N[strongest.b.nokta]?.ad} ${(Y.aci as Record<string, string>)[strongest.type]}` : '';
    areaLines.push(en
      ? `${label}: ${(G['alan-durum'] as Record<Balance, string>)[mm.denge]}${strongest ? ` (most prominent: ${strongestS})` : ''}. Details: ${mm.baslik}.`
      : `${label}: ${(G['alan-durum'] as Record<Balance, string>)[mm.denge]}${strongest ? ` (en belirgin: ${strongestS})` : ''}. Ayrıntı: ${mm.baslik}.`);
    if (mm.denge === 'zor' || mm.denge === 'dengeli') work.push((G.oneri as Record<string, string>)[k]!);
  }
  genel.push({ tur: 'ozet', baslik: L('Alanlara göre görünüm', 'Outlook by area'), metin: areaLines.join('\n') });
  genel.push({ tur: 'ozet', baslik: L('Üzerinde çalışılabilecek konular', 'Things you can work on'), metin: (work.length ? work : [G.oneri.genel]).join('\n') });
  const gBal = balanceOf(core);
  if (m.guvenilirlik.seviye === 'kismi') genel.push({ tur: 'not', metin: m.guvenilirlik.notlar.join(' ') });
  genel.push(summarySection(generalSummary(core, sup, hard, gBal, areaMenus.map(([, mm]) => mm))));
  const genelMenu: SynMenu = { id: 'genel', baslik: MENU_TITLE('genel', romantic), altBaslik: MENU_SUB('genel', romantic), bolumler: genel, gostergeler: core.slice(0, 6).map((x) => x.id), denge: gBal };

  // Sade sonuç: ekranda gösterilen en belirgin destekleyici ve zorlayıcı gösterge; genelde en kolay ve en çok emek isteyen alan
  const uclar = (x: (typeof core)[number]) => ({ a: (x.a.kisi === 'a' ? x.a : x.b).nokta, b: (x.a.kisi === 'a' ? x.b : x.a).nokta });
  // "farkli": dengeli sonuçta aynı özellik iki kez anılmasın diye, varsa uçları ayrı olan gösterge öne alınır
  const cift = (id: MenuId, nitelik: SynNature, farkli?: { a: string; b: string } | null) => { const xs = (id === 'genel' ? core : inMenu(id)).filter((y) => !y.kusaksal && y.nitelik === nitelik).map(uclar); return (farkli ? xs.find((y) => y.a !== farkli.a && y.b !== farkli.b) : undefined) ?? xs[0] ?? null; };
  const alanOf = (d: Balance) => areaMenus.find(([, mm]) => mm.denge === d)?.[0] ?? null;
  const sadeOf = (id: MenuId, d: Balance) => { const destek = cift(id, 'destekleyici'); return sadeSinastri(id, d, { a: A, b: B }, romantic, { destek, zor: cift(id, 'zorlayici', d === 'dengeli' ? destek : null), ...(id === 'genel' ? { iyiAlan: alanOf('destek'), zorAlan: alanOf('zor') } : {}) }); };

  return {
    surum: { motor: SYNASTRY_READING_VERSION, icerik: lib.version },
    iliski,
    acilar,
    evler,
    menuler: Object.fromEntries(Object.entries({ genel: genelMenu, ask, duygusal, iletisim, evlilik, karmik }).map(([k, x]) => [k, { ...x, sade: sadeOf(k as MenuId, x.denge), paylasim: sadeSinastriPaylasim(k, x.denge, romantic, k === 'genel' ? { iyiAlan: alanOf('destek'), zorAlan: alanOf('zor') } : {}) }])) as Record<MenuId, SynMenu>,
    ozetler: { acilar: aspectsSummary(core, gBal), evler: housesSummary() },
  };
}

export function MENU_TITLE(id: MenuId, romantic: boolean): string {
  switch (id) {
    case 'genel': return L('Genel İlişki Analizi', 'Relationship Analysis');
    case 'ask': return romantic ? L('Aşk ve Romantik Çekim', 'Love and Romantic Attraction') : L('Yakınlık ve Sevgi Dili', 'Closeness and Love Language');
    case 'duygusal': return L('Duygusal Uyum', 'Emotional Compatibility');
    case 'iletisim': return L('İletişim ve Zihinsel Uyum', 'Communication and Mental Rapport');
    case 'evlilik': return romantic ? L('Evlilik ve Uzun Vadeli Bağlar', 'Marriage and Long-Term Bonds') : L('Uzun Vadeli Bağlar ve Sorumluluk', 'Long-Term Bonds and Responsibility');
    case 'karmik': return L('Karmik Bağlar ve Dönüşüm', 'Karmic Bonds and Transformation');
  }
}
function MENU_SUB(id: MenuId, romantic: boolean): string {
  switch (id) {
    case 'genel': return L('İlişkinin temel dinamikleri', 'The core dynamics of the relationship');
    case 'ask': return romantic ? L('Venüs, Mars ve romantik bağlar', 'Venus, Mars, and romantic bonds') : L('Venüs, Mars ve sıcaklık', 'Venus, Mars, and warmth');
    case 'duygusal': return L('Ay temasları ve duygusal güven', 'Moon contacts and emotional security');
    case 'iletisim': return L('Merkür ve iletişim dinamikleri', 'Mercury and how you communicate');
    case 'evlilik': return L('Satürn ve ortak yaşam temaları', 'Saturn and shared life themes');
    case 'karmik': return L('Ay düğümleri ve dönüşüm', 'The lunar nodes and transformation');
  }
}

export type { SynNature };
