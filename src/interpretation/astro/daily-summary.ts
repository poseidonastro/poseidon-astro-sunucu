import type { WeeklySignReading } from '../../astrology/sign-weekly.ts';
import { EN_PLANET } from '../../i18n/en.ts';
import { isEn, localized } from '../../i18n/locale.ts';
import { aspectValence } from '../consistency.ts';
import { sadeEv, type Sade } from '../sade/sade.ts';
import type { AstroLibrary } from '../content/astro.ts';
import { fitSummary, paragraphs, summaryWriter, type GenelOzet } from './genel-ozet.ts';

/**
 * Genel Özet · Günlük Astroloji ve Burçlar (talimat: Tüm modüllerde Genel Özet standardı). Kurala dayalı, aynı istekte.
 *  - Haritama Etkisi'nin beş menüsü (Premium): her menünün kendi göstergeleri anlam düzeyinde bağlanır (gezegen, nokta ve ev
 *    alanı temaları; sayım yok). En az iki yorum içeren menüde üretilir; tek göstergeli menüde özet yazılmaz.
 *  - Genel Gökyüzü (kişisel değil): en az iki gökyüzü olayı varsa.
 *  - Burçlar · haftalık genel yorum.
 * Tarih ve rakam yok ("Bugün" ya da "Seçilen günde"); tema öbekleri bir özette bir kez yazılır (denetçi P1). Bir okumadaki
 * menüler aynı kalıp varyantını paylaşmaz (sayfalar arası tekrar yok).
 */
const NAME: Record<string, string> = {
  sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton',
  ascendant: 'Yükselen', midheaven: 'Tepe Noktası', northNode: 'Kuzey Düğüm', chiron: 'Chiron',
};
const ACI_YALIN: Record<string, string> = { conjunction: 'kavuşum', opposition: 'karşıt açı', square: 'kare', trine: 'üçgen', sextile: 'altmışlık' };
const ACI_ADI: Record<string, string> = { conjunction: 'kavuşumu', opposition: 'karşıtlığı', square: 'karesi', trine: 'üçgeni', sextile: 'altmışlığı' };
/** Ay evresi adları (mobil MOON_PHASE_NAMES ile aynı) ve prog-faz tema anahtarları. */
const PHASE_TR: Record<string, string> = {
  new: 'Yeni Ay', waxingCrescent: 'Büyüyen hilal', firstQuarter: 'İlk dördün', waxingGibbous: 'Büyüyen şişkin ay',
  full: 'Dolunay', waningGibbous: 'Küçülen şişkin ay', lastQuarter: 'Son dördün', waningCrescent: 'Küçülen hilal',
};
const PHASE_FAZ: Record<string, string> = {
  new: 'yeni-ay', waxingCrescent: 'hilal', firstQuarter: 'ilk-dordun', waxingGibbous: 'buyuyen-siskin', full: 'dolunay', waningGibbous: 'kuculen-siskin', lastQuarter: 'son-dordun', waningCrescent: 'balzamik',
};
/** İngilizce adlar: İngilizcede açının yalın adı ile "-i" hâli aynıdır; ay evreleri sözlük §5'teki gibi. */
const NAME_EN: Record<string, string> = { ...EN_PLANET, ascendant: 'Ascendant', midheaven: 'Midheaven', northNode: 'North Node', chiron: 'Chiron' };
const ACI_EN: Record<string, string> = { conjunction: 'conjunction', opposition: 'opposition', square: 'square', trine: 'trine', sextile: 'sextile' };
const PHASE_EN: Record<string, string> = {
  new: 'New Moon', waxingCrescent: 'Waxing Crescent', firstQuarter: 'First Quarter Moon', waxingGibbous: 'Waxing Gibbous Moon',
  full: 'Full Moon', waningGibbous: 'Waning Gibbous Moon', lastQuarter: 'Last Quarter Moon', waningCrescent: 'Waning Crescent',
};
const NAME_L = localized(NAME, NAME_EN);
const ACI_YALIN_L = localized(ACI_YALIN, ACI_EN);
const ACI_ADI_L = localized(ACI_ADI, ACI_EN);
const PHASE_L = localized(PHASE_TR, PHASE_EN);
const valenceKey = (t: string) => aspectValence(t) as 'uyumlu' | 'zorlayici' | 'kavusum';

type Fam = Record<string, readonly string[]>;
type Aspect = { readonly a: string; readonly b: string; readonly type: string };

/** Ortak yazar: tohumlu seçim, okuma içinde varyant kaydı (aynı varyant ikinci kez kullanılmaz), tema bir kez. */
function writer(lib: AstroLibrary, fam: Fam, seed: readonly string[]) {
  const w = summaryWriter(seed);
  const used = new Map<string, Set<number>>();
  /** strict: bütün varyantlar kullanıldıysa null (isteğe bağlı cümle atlanır). */
  const say = (k: string, vars: Record<string, string> = {}, strict = false): string | null => {
    const v = fam[k];
    if (!v) throw new Error(`Genel Özet kalıbı yok: ${k}`);
    const u = used.get(k) ?? new Set<number>();
    const start = v.indexOf(w.pick(v));
    let ix = -1;
    for (let n = 0; n < v.length; n++) { const c = (start + n) % v.length; if (!u.has(c)) { ix = c; break; } }
    if (ix < 0) { if (strict) return null; ix = start; }
    u.add(ix); used.set(k, u);
    return w.fill(v[ix]!, vars);
  };
  const GEZ = lib.genelOzet.gezegen as Record<string, string>;
  const NOKTA = lib.genelOzet['sinastri-nokta'] as Record<string, string>;
  const themeOf = (k: string) => GEZ[k] ?? NOKTA[k] ?? null;
  /**
   * Açı cümlesi: iki noktanın teması da yeniyse tam kalıp (temalar işaretlenir); gezegen kendi natal konumuyla açı yapıyorsa
   * yalın kalıp + "ayni" cümlesi (tema bir kez); aksi hâlde yalın kalıp.
   */
  const aspect = (f: string, x: Aspect, themed: Set<string>, extra: Record<string, string> = {}, ayni = true): string | null => {
    const ta = themeOf(x.a), tb = themeOf(x.b);
    const base = { ...extra, a: NAME_L[x.a] ?? x.a, b: NAME_L[x.b] ?? x.b, aci: ACI_YALIN_L[x.type] ?? x.type, aciAdi: ACI_ADI_L[x.type] ?? x.type };
    const v = valenceKey(x.type);
    if (x.a !== x.b && ta && tb && !themed.has(x.a) && !themed.has(x.b)) { themed.add(x.a); themed.add(x.b); return say(`${f}-${v}`, { ...base, temaA: ta, temaB: tb }); }
    const yalin = say(`${f}-${v}-yalin`, base);
    if (ayni && x.a === x.b && ta && !themed.has(x.a) && fam[`ayni-${v}`]) {
      const s = say(`ayni-${v}`, { a: base.a, tema: ta }, true);
      if (s) { themed.add(x.a); return `${yalin} ${s}`; }
    }
    return yalin;
  };
  /** Tek noktalı tema (Ay'a transit, gökyüzü geçişi): yeniyse tam kalıp, değilse yalın. */
  const single = (f: string, k: string, themed: Set<string>, vars: Record<string, string>): string | null => {
    const t = themeOf(k);
    if (t && !themed.has(k)) { themed.add(k); return say(f, { ...vars, tema: t, temaA: t }); }
    return say(`${f}-yalin`, vars);
  };
  /**
   * Destek ve gerilim tema düzeyinde (progresyon özetiyle aynı kural): yeni temalar "A ile B"; ikisi de anıldıysa gezegen adları.
   * Tema ile ad aynı öbekte karışmaz.
   */
  const pair = (x: Aspect, themed: Set<string>) => {
    const fresh = [x.a, x.b].filter((k, i, arr) => arr.indexOf(k) === i && themeOf(k) && !themed.has(k));
    if (!fresh.length) return `${NAME[x.a] ?? x.a}${x.a !== x.b ? ` ve ${NAME[x.b] ?? x.b}` : ''}`;
    fresh.forEach((k) => themed.add(k));
    return fresh.map((k) => themeOf(k)!).join(' ile ');
  };
  const done = (groups: Array<Array<string | null>>): GenelOzet | null => {
    const ps = paragraphs(...fitSummary(groups, []));
    return ps.length >= 2 ? { paragraflar: ps } : null;
  };
  return { say, aspect, single, pair, done, themeOf };
}

/**
 * Burçlar · haftalık genel yorum Genel Özeti (kişisel değil). Ev alanı adları sayfadaki maddelerle aynı sözlükten gelir
 * (gunluk.json evTema); sinastri ev sözlüğü iki kişilik ilişki bağlamı içindir, burada kullanılmaz (denetim B1, 06.12.2026).
 */
export function weeklySummary(lib: AstroLibrary, wk: Pick<WeeklySignReading, 'burc' | 'burcAdi' | 'hafta' | 'konumlar' | 'olaylar'>, evTema: Readonly<Record<string, string>>): GenelOzet | null {
  const F = lib.genelOzet.haftalik as Fam;
  const EV = evTema;
  const FAZ = lib.genelOzet['prog-faz'] as Record<string, string>;
  const w = writer(lib, F, ['haftalik', wk.burc, wk.hafta.baslangic]);
  const themed = new Set<string>();
  const alanUsed = new Set<number>();
  /** Ev alanı bir kez: ikinci anışta "N. evin". İngilizcede "this same area" yalnız hemen önce anılan ev için; araya başka ev girdiyse alan adı yinelenir. */
  let lastEv = -1;
  const alan = (ev: number) => {
    if (alanUsed.has(ev)) {
      if (!isEn()) return `${ev}. evin`;
      if (ev === lastEv) return 'this same area';
    }
    alanUsed.add(ev); lastEv = ev; return EV[String(ev)]!;
  };
  const sun = wk.konumlar.find((k) => k.kaynak.gezegen === 'sun');
  if (!sun) return null;
  const sunEv = sun.kaynak.ev;
  themed.add('sun');
  const gunes = w.say('gunes', { burc: wk.burcAdi, ev: String(sunEv), alan: alan(sunEv) });
  const others = wk.konumlar.filter((k) => k.kaynak.gezegen !== 'sun');
  const same = others.filter((k) => k.kaynak.ev === sunEv).slice(0, 1);
  const diff = others.filter((k) => k.kaynak.ev !== sunEv).slice(0, 3 - same.length);
  const konum = [
    ...same.map((k) => w.single('konum-ayni', k.kaynak.gezegen!, themed, { gez: NAME_L[k.kaynak.gezegen!]! })),
    ...diff.map((k) => {
      const ev = k.kaynak.ev;
      if (alanUsed.has(ev) && (!isEn() || ev === lastEv)) return w.single('konum-ayni', k.kaynak.gezegen!, themed, { gez: NAME_L[k.kaynak.gezegen!]! });
      return w.single('konum', k.kaynak.gezegen!, themed, { gez: NAME_L[k.kaynak.gezegen!]!, ev: String(ev), alan: alan(ev) });
    }),
  ];
  const rank = (t: string) => ({ duruk: 4, aci: 3, evre: 2, gecis: 1 })[t] ?? 0;
  const ev = wk.olaylar.filter((o) => o.kaynak.gezegen !== 'moon' || o.kaynak.tur === 'evre').slice().sort((x, y) => rank(y.kaynak.tur) - rank(x.kaynak.tur)).slice(0, 3);
  const olay = ev.map((o) => {
    const k = o.kaynak;
    switch (k.tur) {
      case 'duruk': return w.say(`duruk-${k.yon ?? 'retrograde'}`, { gez: NAME_L[k.gezegen!]!, ev: String(k.ev), alan: alan(k.ev) });
      case 'aci': return w.aspect('aci', { a: k.gezegen!, b: k.b!, type: k.aci! }, themed, {}, false);
      case 'evre': return w.say('evre', { evre: PHASE_L[k.evre ?? 'new']!, ev: String(k.ev), alan: alan(k.ev), fazTema: FAZ[PHASE_FAZ[k.evre ?? 'new']!]! });
      case 'gecis': return w.say('gecis', { gez: NAME_L[k.gezegen!]!, evYeni: String(k.ev), alanYeni: alan(k.ev) });
      default: return null;
    }
  });
  const firstOlay = ev[0]?.kaynak;
  const gez = firstOlay?.gezegen && firstOlay.tur !== 'evre' ? NAME_L[firstOlay.gezegen]! : NAME_L.sun!;
  return w.done([[gunes, ...konum], olay.length ? olay : [w.say('olay-yok')], [w.say('kapanis', { burc: wk.burcAdi, gez })]]);
}

/** Haftalık burç yorumunun sade sonucu: haftanın en belirgin olayının (yoksa Güneş'in) evinden. */
export function weeklySade(wk: Pick<WeeklySignReading, 'burc' | 'hafta' | 'konumlar' | 'olaylar'>): Sade | null {
  const order = ['duruk', 'aci', 'evre', 'gecis'];
  const ev = order.map((t) => wk.olaylar.find((o) => o.kaynak.tur === t && (o.kaynak.gezegen !== 'moon' || t === 'evre'))).find((o) => !!o)?.kaynak.ev
    ?? wk.konumlar.find((k) => k.kaynak.gezegen === 'sun')?.kaynak.ev;
  return sadeEv('Haftanın genelinde', ev, `${wk.burc}|${wk.hafta.baslangic}`);
}
