import { listEn } from '../../i18n/en.ts';
import { isEn } from '../../i18n/locale.ts';
import type { QuestionAnalysis } from '../nlu/analyze.ts';
import type { Odak } from '../nlu/lexicon.ts';
import type { Area, Card, CardDepth, SpreadDef, TarotLibrary } from '../content/tarot.ts';
import type { Analysis } from '../tarot/analysis.ts';
import type { EtkilesimTur, Role, RuneKnowledge, RuneSide } from './knowledge.ts';

/**
 * Merkezi rune yorum sistemi (rune düzeltme §6–§18; kurala dayalı, K72-A). Bütün rune açılımları bu tek motoru kullanır:
 * girdi açılım türü, soru analizi (odak ve konu; soru metni değil), runeler, yönler, pozisyonlar ve hesaplanmış dağılımlardır.
 * Sayısal bilgiler (aett, yön, rune sayısı) analiz katmanından gelir; bu modül onları değiştirmez, yalnız anlatır.
 *
 * Soru merkezde, açılım çerçevede (§6): yorumun dili sorunun odağından (ör. "denge") ve konusundan kurulur; açılımın alanı
 * sorudan farklıysa yalnız çerçeve cümlesinde anılır. Soru yazılmadıysa açılımın amacı esas alınır.
 */

export type RuneSectionTur = 'dagilim' | 'pozisyon' | 'etkilesim' | 'baskin' | 'temalar' | 'destek' | 'dikkat' | 'ana-mesaj';
export type RuneBuilt = {
  readonly kartMetinleri: readonly string[];
  readonly cerceveEk: string | null;
  readonly once: ReadonlyArray<{ readonly tur: RuneSectionTur; readonly metin: string }>;
  readonly sonra: ReadonlyArray<{ readonly tur: RuneSectionTur; readonly metin: string }>;
  readonly sorular: readonly string[];
  readonly genelOzet: { readonly paragraflar: readonly string[]; readonly temelMesaj?: string };
};

export type RuneInput = {
  readonly K: RuneKnowledge;
  readonly lib: TarotLibrary;
  readonly def: SpreadDef;
  readonly amac: string;
  readonly positions: readonly string[];
  readonly cards: readonly Card[];
  readonly reversed: readonly boolean[];
  readonly analysis: QuestionAnalysis;
  /** Sorunun kendi konusu (genel olabilir) ve yorumun alanı (soru genelse açılımın alanı). */
  readonly askedArea: Area;
  readonly area: Area;
  readonly second: Area | null;
  readonly analiz: Analysis;
  /** Metodolojideki konu başlıklı pozisyon çiftleri (açılımda bulunanlar). */
  readonly konuCiftleri: ReadonlyArray<{ readonly ia: number; readonly ib: number; readonly konu: string }>;
  readonly aettAlan: Readonly<Record<string, string>>;
  readonly tersOkuma: Readonly<Record<string, readonly string[]>>;
  readonly pick: (v: readonly string[]) => string;
};

// ——— Türkçe yardımcılar (toUpperCase kullanılmaz: i → İ sorunu) ———
// İngilizce sürüm: büyük/küçük harf dönüşümü Türkçe yerel ayarı olmadan yapılır (İngilizce çıktıda İ ve ı bulunmaz)
const UP: Readonly<Record<string, string>> = { i: 'İ', ı: 'I', ç: 'Ç', ğ: 'Ğ', ö: 'Ö', ş: 'Ş', ü: 'Ü' };
const LOW: Readonly<Record<string, string>> = { İ: 'i', I: 'ı', Ç: 'ç', Ğ: 'ğ', Ö: 'ö', Ş: 'ş', Ü: 'ü' };
export const upperFirst = (t: string) => (isEn() ? t.charAt(0).toUpperCase() : UP[t.charAt(0)] ?? t.charAt(0).toLocaleUpperCase('tr')) + t.slice(1);
export const lowerFirst = (t: string) => (isEn() ? t.charAt(0).toLowerCase() : LOW[t.charAt(0)] ?? t.charAt(0).toLocaleLowerCase('tr')) + t.slice(1);
/** Dile göre küçük harf (İngilizcede "I" → "ı" dönüşümü olmasın). */
const lc = (t: string) => (isEn() ? t.toLowerCase() : t.toLocaleLowerCase('tr'));
const joinTr = (xs: readonly string[]) => (isEn() ? listEn(xs) : xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ve ${xs.at(-1)}`);
/** Ad listesi (boyut adları): öğelerden birinde "ve" geçiyorsa son bağlaç "ile" olur ("yön ve amaç ile beceri ve yetenekler"; denetim R8). */
const joinAd = (xs: readonly string[]) => (isEn() ? listEn(xs) : xs.length <= 1 ? xs.join('')
  : `${xs.slice(0, -1).join(', ')} ${xs.some((x) => / ve /u.test(x)) ? 'ile' : 've'} ${xs.at(-1)}`);
export const wc = (t: string) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
/** "-mek/-mak" ile biten öbek → belirtme hâli ("tanımak" → "tanımayı"). İngilizce öbekler (isim-fiil) bu eke uymaz, değişmez. */
const acc = (p: string) => p.replace(/m([ae])k$/u, (_m, v: string) => `m${v}y${v === 'a' ? 'ı' : 'i'}`);
/** "-mek/-mak" ile biten öbek → ad ("davranmak" → "davranma"); değilse olduğu gibi. */
const noun = (p: string) => p.replace(/m([ae])k$/u, 'm$1');
/** Cümle başındaki "ters X" büyük harfle. */
const capTers = (t: string) => (isEn() ? upperFirst(t).replace(/([.!?:]\s+)reversed /gu, '$1Reversed ') : upperFirst(t).replace(/([.!?:]\s+)ters /gu, '$1Ters '));
const fillT = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
  const x = v[k];
  if (x === undefined) throw new Error(`Rune kalıbında eksik değişken: ${k}`);
  return x;
});
const firstSentence = (t: string) => t.split(/(?<=[.!?])\s+/)[0]!;
const lastSentence = (t: string) => t.split(/(?<=[.!?])\s+/).at(-1)!;

/** Rune başına yorum uzunluğu (§7: 5 runede 90–140; rune sayısına göre). */
export function runeCardRange(n: number): readonly [number, number] {
  return n <= 1 ? [135, 195] : n <= 3 ? [100, 148] : n <= 6 ? [92, 138] : [72, 118];
}
/**
 * Genel Özet hedefi (rune yorum kalitesi §12; kelime sayısına "Açılımın Temel Mesajı" dahil, §14: temel mesaj her açılımda).
 * Talimatta olmayan 4, 6 ve 8 runelik sayılar komşu aralığa bağlıdır (denetçi aracıyla aynı).
 */
export function runeSummaryRange(n: number): { readonly min: number; readonly max: number; readonly temel: boolean } {
  return n <= 1 ? { min: 100, max: 150, temel: true } : n === 2 ? { min: 130, max: 190, temel: true } : n === 3 ? { min: 180, max: 250, temel: true }
    : n <= 5 ? { min: 250, max: 350, temel: true } : n <= 7 ? { min: 300, max: 420, temel: true } : { min: 350, max: 500, temel: true };
}

/**
 * Rune yorumunda runenin açılımın bütünündeki yeri (kalite §3, §8): en anlamlı etkileşimi, etkileşim türüne göre ve
 * etkileşim bölümüyle aynı yargıyla (§15) anlatır. {A} bu rune, {B} öteki rune.
 */
const BUTUN_ON = ['Açılımın bütününde', 'Öteki runelerle birlikte bakıldığında', 'Bu açılımda'] as const;
const BUTUN: Readonly<Record<EtkilesimTur | 'kosullu', readonly string[]>> = {
  destek: ['{on} {A}, {B} ile gelen {temaB} temasıyla aynı yönde çalışıyor.', '{on} {A} ile {B} birbirinin yapıcı yanını büyütüyor: {ifade}.'],
  tamamlayici: ['{on} {A} ile {B}, konunun birbirini tamamlayan iki yüzünü gösteriyor.', '{on} {A}, {B} ile birlikte {ifade} fikrine işaret ediyor.'],
  dengeleyici: ['{on} {A}, {B} ile karşılıklı bir denge kuruyor: {ifade}.', '{on} {A} ile {B} arasında dengeleyici bir bağ var; {temaB} bu runenin aşırıya kaçan yanını yumuşatabilir.', '{on} {A}, {B} ile birlikte {ifade} fikrine işaret ediyor.'],
  karsit: ['{on} {A} ile {B} farklı yönlere çeken iki tema taşıyor; bu gerilim yorumun önemli noktalarından biri.', '{on} {A}, {B} ile bir ölçü arayışı içinde: {ifade}.'],
  golge: ['{on} {A} ile {B} birlikte okunduğunda gölge yönlerin birbirini besleyebileceği bir alan oluşuyor.'],
  donusum: ['{on} {A} ile {B}, aynı dönüşüm sürecinin iki aşaması gibi okunabilir.', '{on} {A}, {B} ile birlikte {ifade} fikrine işaret ediyor.'],
  belirsizlik: ['{on} {A} ile {B} birlikte, netleşmeyi bekleyen bir alanı gösteriyor.'],
  kosullu: ['{on} {A} ile {B} arasındaki ilişki koşula bağlı; {ifade} ancak gölge yan fark edildiğinde kolaylaşabilir.', '{on} {A} ile {B} arasındaki ilişki koşula bağlı; iki temanın nasıl buluştuğu, yorumun tonunu belirleyebilir.'],
};
/** Etkileşimi olmayan (ya da tek) runede soru boyutu cümlesi; kalıp tekrarını önlemek için çeşitlenir (§8). */
const BOYUT_CUMLE = [
  'Bu okumada {ad} en çok {boyut} {konusuna} değiyor.',
  '{Boyut} {konusunda} {ad} üzerinde durmaya değer bir anlam taşıyor.',
  '{ad} yorumunda {boyut} {basligi} öne çıkıyor.',
] as const;
/** Boyut sayısına göre ekli sözcükler (tek: "konusuna", çok: "konularına"). */
const KONU_CUMLE = [
  '{Konu} söz konusu olduğunda {ad} en çok {boyut} {konusunda} anlam kazanıyor.',
  '{Konu} için {ad} runesinin en çok değdiği yer {boyut} olabilir.',
  '{Konu} düşünüldüğünde {ad}, {boyut} {konusuna} yakın duruyor.',
] as const;
const plural = (k: number) => (k > 1
  ? { konusuna: 'konularına', basligi: 'başlıkları', konusunda: 'konularında' }
  : { konusuna: 'konusuna', basligi: 'başlığı', konusunda: 'konusunda' });
const TEMA_AC = ['{G}: {where} ile açılımda belirgin bir yer tutuyor.', '{G}: Bu tema açılımda {where} ile görünür hâle geliyor.', '{G}: Açılıma bu temayı {where} getiriyor.'] as const;
const TEMA_BAG = ['En çok {b} konusuyla kesişiyor.','{B} konusuna yakın duruyor.', 'Bu tema en çok {b} konusunda hissedilebilir.'] as const;
const BASKIN_SON = ['{T} teması bu nedenle açılımın tematik merkezlerinden biri.', 'Bu yüzden {t} açılımın öne çıkan temaları arasında yer alıyor.', '{T}, bu gerekçelerle yorumun ağırlığını taşıyan temalardan biri.', 'Bu nedenle {t} teması yorumda özel bir yer tutuyor.'] as const;
/** Sembolik tema tekrarı notu (denetim 06.12.2026: tek cümle okumaların %79'unda aynıydı). */
const TEKRAR = ['Bu, sembolik bir tema tekrarıdır.', 'Bu fiziksel bir tekrar değil, aynı temanın farklı runelerde yinelenmesidir.', 'Aynı tema böylece birden çok runede beliriyor.'] as const;
/** Ana mesajın son cümlesi (denetim 06.12.2026: tek kalıp okumaların %95'inde aynıydı). */
const ZEMIN = ['daha sürdürülebilir bir zemin oluşturabilir', 'size daha sağlam bir dayanak sağlayabilir', 'adım adım daha net bir tablo kurmanıza yardımcı olabilir', 'daha dengeli bir ilerleyiş sağlayabilir'] as const;
/** Öneri havuzu tükendiğinde kullanılan nötr öneri öbeği. */
const NOTR = 'bu farkındalığı küçük ve sürdürülebilir adımlarla gündelik hayatınıza taşımak';
const NOTR_RE = /^bu farkındalığı küçük/u;
const DENGE_YON = ['daha sürdürülebilir bir yöne taşıyabilir', 'daha dengeli bir zemine çekebilir', 'yumuşatıp taşınabilir kılabilir'] as const;
/** "Olası gelişim yönü" anlatımının uygun olduğu (geleceğe dönük) sonuç pozisyonları; ötekiler ("Bütüncül değerlendirme", "Hedef") nötr anlatılır. */
export const GELISIM_POZ: ReadonlySet<string> = new Set(['olasi-gelisme', 'aksam', 'yonelim', 'donusum', 'yeni-tema']);
const N_AD = ['', 'Tek', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz', 'On', 'On bir', 'On iki'] as const;
/**
 * Genel Özet'in son (sentez) paragrafı için iskelet çeşitleri (denetim R7: tek iskelet açılımlar arasında tekrar ediyordu).
 * {N} rune sayısı, {A}/{B} merkez ve öneri runeleri, {r0}–{r2} runelerin kendi boyutlarından öneriler, {temaA} öneri runesinin teması.
 */
const SENTEZ_BAS = [
  '{N} rune birlikte okunduğunda öne çıkan yapıcı adım, {r0}; {A} ile {B} bu adıma farklı yönlerden işaret ediyor. {R1} {da1} bu adımı tamamlayabilir.',
  'Bütün tabloya bakıldığında {A} ve {B}, {r0} yönünde atılacak bir adımın değerli olabileceğini düşündürüyor. Buna {r1} {da1} eklendiğinde bu adım daha somut hâle gelebilir.',
  '{N} runenin ortak önerisi {r0} olarak özetlenebilir; {A} ile {B} bu öneriyi en açık biçimde taşıyan runeler. {R1}, bunu gündelik hayata taşımanın bir başka yolu olabilir.',
] as const;
/** İlk öneri merkez ve öneri runelerinin boyutlarından gelmediğinde: öneri hiçbir runeye bağlanmaz (ters inceleme İ1). */
const SENTEZ_BAS_ADSIZ = [
  '{N} rune birlikte okunduğunda öne çıkan yapıcı adımlardan biri {r0} olabilir. {R1} {da1} bu adımı tamamlayabilir.',
  'Bütün tablo düşünüldüğünde {r0} yapıcı bir başlangıç olabilir. Buna {r1} {da1} eklendiğinde bu adım daha somut hâle gelebilir.',
] as const;
const SENTEZ_SON = [
  '{R2} {da2} bu sürece eşlik edebilir; {temaA} temasını önce küçük seçimlerde denemek, size uygun adımı görmeyi kolaylaştırabilir.',
  'Bir yandan {r2} yararlı olabilir; {temaA} temasının sizde nasıl karşılık bulduğunu zaman içinde gözlemlemek bu adımları anlamlandırır.',
  'Ayrıca {r2} düşünülebilir; acele etmeden, {temaA} temasının hangi durumlarda size iyi geldiğini fark etmek yeterli bir başlangıç olabilir.',
] as const;
/** Baskın rune gerekçesinde rolün nötr açıklaması; pozisyonun kendi adıyla kullanılır (denetim R2). */
const ROL_ACIKLAMA: Readonly<Record<string, string>> = {
  merkez: 'konunun özünü taşıyor', merkezCok: 'açılımın ana konularından birini taşıyor',
  oneri: 'atılabilecek adımın yönünü gösteriyor', sonuc: 'gidişin olası yönünü gösteriyor',
  destek: 'açılımdaki destekleyici güçlerden birini taşıyor', zorluk: 'dikkat gerektiren yanı gösteriyor',
  gecmis: 'bugünkü tablonun zeminini açıklıyor',
};
// Çeşitleme kaydı dizi kimliğine bağlıdır: varyant dizileri modül düzeyinde sabit tutulur
const TABLO_SON = ['bir ayrıntı daha ekliyor.', 'farklı bir açı katıyor.', 'tamamlayıcı bir renk veriyor.', 'kendi katkısını sunuyor.'] as const;
const KISA = [
  'Destekleyici yanı {guc} yönünde; gölge yanı ise {risk} olabilir.',
  'Bu rune {guc} yönünde bir imkân sunarken {risk} eğilimine karşı uyanık olmayı hatırlatır.',
] as const;
const DIKKAT_EK = [
  'Bunu fark etmek, kararlarınızı daha sakin değerlendirmenize yardımcı olabilir.',
  'Bu bir uyarı değil; kendinizi gözlemlemek için bir farkındalık noktasıdır.',
  'Küçük bir duraklamayla bu eğilimi fark etmek dengeyi korumayı kolaylaştırabilir.',
  'Bu eğilimi tanımak, seçeneklerinizi daha geniş görmenizi sağlayabilir.',
  'Hangi durumlarda belirginleştiğini gözlemlemek, ona daha bilinçli yaklaşmanızı sağlayabilir.',
  'Bunu yargılamadan fark etmek bile tutumunuzu yumuşatabilir.',
  'Bu yanı zaman zaman gözden geçirmek, dengeli bir bakış açısını korumaya katkı sunabilir.',
  'Gündelik kararlarınızda bu eğilime alan tanıyıp tanımadığınızı sormak yararlı olabilir.',
] as const;
/** Alan metinlerinin ortak açılışı (ör. bütün kariyer metinleri "İş hayatında" ile başlar): okuma içinde çeşitlenir (§22). */
const OPENERS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/^Yaşam düzeni (açısından|bakımından),? /u, ['Yaşam düzeni açısından', 'Gündelik düzeniniz açısından', 'Hayatınızın ritmi bakımından', 'Günlük yaşamınızda']],
  [/^Hayat dengesi (açısından|bakımından),? /u, ['Hayat dengesi açısından', 'Dengeli bir yaşam için', 'Kendi dengeniz bakımından', 'Yaşam dengeniz açısından']],
  [/^İş hayatında /u, ['İş hayatında', 'Kariyerinizde', 'Çalışma hayatınızda', 'Mesleki yaşamınızda']],
  [/^Aşkta /u, ['Aşkta', 'Aşk hayatınızda', 'İlişkinizde', 'Duygusal bağlarınızda']],
  [/^Maddi konularda /u, ['Maddi konularda', 'Para konusunda', 'Maddi açıdan', 'Kaynaklarınız açısından']],
  [/^Evlilik ya da aile konusunda /u, ['Evlilik ya da aile konusunda', 'Aile yaşamınızda', 'Ev ve aile düzeninizde', 'Aile ilişkilerinizde']],
  [/^Aile ilişkilerinde ya da evlilik planlarında /u, ['Aile ilişkilerinde ya da evlilik planlarında', 'Aile yaşamınızda', 'Ev ve aile düzeninizde', 'Aile ilişkilerinizde']],
  [/^(Ayrılık ya da barışma|Barışma ya da ayrılık) (konusunda|sürecinde) /u, ['Ayrılık ya da barışma konusunda', 'Bu ayrılık sürecinde', 'Barışma ihtimalini düşünürken', 'İlişkinin bu aşamasında']],
];
// ——— İngilizce sürüm kalıpları (aynı görevler; dizi uzunlukları Türkçeyle aynı tutulmaz, yalnız İngilizcede kullanılır) ———
// Sözlük öbekleri İngilizcede: tema/temaAlt ad öbeği; guc, risk ve boyut önerisi isim-fiil (ya da ad) öbeği; emir küçük harfli
// emir cümlesi; rol, "Fehu in the Past position" öznesinden sonra gelen yüklem (öneri rolleri "it may help to …" ile başlar).
const EN_BUTUN_ON = ['Across the whole spread,', 'Seen together with the other runes,', 'Within this spread,'] as const;
const EN_BUTUN: Readonly<Record<EtkilesimTur | 'kosullu', readonly string[]>> = {
  destek: ['{on} {A} works in the same direction as {temaB} from {B}.', '{on} {A} and {B} amplify each other’s constructive side: {ifade}.'],
  tamamlayici: ['{on} {A} and {B} show two complementary sides of the matter.', '{on} {A}, together with {B}, points to the idea of {ifade}.'],
  dengeleyici: ['{on} {A} strikes a mutual balance with {B}: {ifade}.', '{on} there is a balancing link between {A} and {B}; {temaB} can soften the side of this rune that tends to go too far.', '{on} {A}, together with {B}, points to the idea of {ifade}.'],
  karsit: ['{on} {A} and {B} carry two themes that pull in different directions; this tension is one of the key points of the reading.', '{on} {A} is looking for a sense of measure with {B}: {ifade}.'],
  golge: ['{on} {A} and {B}, read together, point to an area where their shadow sides may feed each other.'],
  donusum: ['{on} {A} and {B} can be read as two stages of the same process of transformation.', '{on} {A}, together with {B}, points to the idea of {ifade}.'],
  belirsizlik: ['{on} {A} and {B} together point to an area that is still waiting to become clear.'],
  kosullu: ['{on} the relationship between {A} and {B} is conditional; {ifade} may only get easier once the shadow side is noticed.', '{on} the relationship between {A} and {B} is conditional; how the two themes meet may set the tone of the reading.'],
};
const EN_BOYUT_CUMLE = [
  '{ad} touches most on {boyut} in this reading.',
  'When it comes to {boyut}, {ad} carries a meaning worth dwelling on.',
  'For {ad}, {boyut} may stand out in this reading.',
] as const;
const EN_KONU_CUMLE = [
  'When it comes to {konu}, {ad} gains the most meaning around {boyut}.',
  'For {konu}, the place {ad} touches most may be {boyut}.',
  'Thinking about {konu}, {ad} stays close to {boyut}.',
] as const;
const EN_TEMA_AC = ['{G}: this theme holds a clear place in the spread through {where}.', '{G}: this theme becomes visible in the spread through {where}.', '{G}: this theme enters the spread through {where}.'] as const;
const EN_TEMA_BAG = ['It overlaps most with {b}.', 'It stays close to {b}.', 'This theme may be felt most around {b}.'] as const;
const EN_BASKIN_SON = ['This makes {t} one of the thematic centers of the spread.', 'This places {t} among the spread’s most prominent themes.', 'For these reasons, {t} can be counted among the themes that carry the weight of the reading.', 'This gives {t} a special place in the reading.'] as const;
const EN_TEKRAR = ['This is a symbolic repetition of a theme.', 'This is not a physical repetition but the same theme recurring in different runes.', 'In this way, the same theme appears in more than one rune.'] as const;
const EN_ZEMIN = ['may create more sustainable ground', 'may give you a firmer footing', 'may help you build a clearer picture step by step', 'may support steadier progress'] as const;
const EN_NOTR = 'bringing this awareness into your daily life through small, sustainable steps';
const EN_NOTR_RE = /^bringing this awareness into your daily life/u;
const EN_DENGE_YON = ['steer {z} in a more sustainable direction', 'draw {z} toward steadier ground', 'soften {z} and make it easier to carry'] as const;
const EN_N_AD = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'] as const;
const EN_SENTEZ_BAS = [
  'Read together, the {N} runes bring forward one constructive step: {r0}; {A} and {B} point to this step from different directions. {R1} can also complement it.',
  'Looking at the whole picture, {A} and {B} suggest that a step toward {r0} may be worthwhile. Adding {r1} may make this step more concrete.',
  'The shared advice of the {N} runes can be summed up as {r0}; {A} and {B} are the runes that carry this advice most clearly. {R1} may be another way to bring it into daily life.',
] as const;
const EN_SENTEZ_BAS_ADSIZ = [
  'Read together, the {N} runes suggest that one constructive step may be {r0}. {R1} can also complement this step.',
  'Considering the whole picture, {r0} may be a constructive start. Adding {r1} may make this step more concrete.',
] as const;
const EN_SENTEZ_SON = [
  '{R2} can accompany this process; trying out {temaA} in small choices first can make it easier to see the step that suits you.',
  'At the same time, {r2} may be helpful; observing over time how {temaA} resonates with you can give these steps meaning.',
  'You might also consider {r2}; noticing, without rushing, in which situations {temaA} does you good can be a good enough start.',
] as const;
const EN_ROL_ACIKLAMA: Readonly<Record<string, string>> = {
  merkez: 'carries the core of the matter', merkezCok: 'carries one of the spread’s main topics',
  oneri: 'shows the direction of a step you might take', sonuc: 'shows the possible direction things may take',
  destek: 'carries one of the supportive forces in the spread', zorluk: 'shows the side that needs attention',
  gecmis: 'explains the ground beneath today’s picture',
};
const EN_TABLO_SON = ['adds one more detail to the picture', 'brings a different angle to the picture', 'adds a complementary note to the picture', 'makes its own contribution to the picture'] as const;
const EN_KISA = [
  'Its supportive side lies in {guc}; its shadow side may be {risk}.',
  'This rune offers a chance for {guc}, while reminding you to watch for {risk}.',
] as const;
const EN_DIKKAT_EK = [
  'Noticing this can help you weigh your decisions more calmly.',
  'This is not a warning; it is a point of awareness for observing yourself.',
  'Noticing this tendency during a short pause can make it easier to keep your balance.',
  'Recognizing this tendency can help you see your options more broadly.',
  'Observing when it becomes more noticeable can help you approach it more consciously.',
  'Even noticing it without judgment can soften your attitude.',
  'Reviewing this side from time to time can help you keep a balanced perspective.',
  'It may help to ask whether you are giving this tendency room in your everyday decisions.',
] as const;
const EN_CONN = ['This rune', 'The rune', 'The rune in question'] as const;
const EN_SMOOTH_CONN = ['On the other hand,', 'Alongside this,', 'At the same time,'];
/** İngilizce kart metinlerinin ortak açılışları (content/en/rune/kartlar: sabit açılışlar); okuma içinde çeşitlenir (§22). */
const EN_OPENERS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/^In your daily routines, /u, ['In your daily routines', 'In your day-to-day life', 'In the rhythm of your life', 'In your everyday life']],
  [/^When it comes to life balance, /u, ['When it comes to life balance', 'For a balanced life', 'For your own balance', 'In terms of your life balance']],
  [/^At work, /u, ['At work', 'In your career', 'In your working life', 'In your professional life']],
  [/^In love, /u, ['In love', 'In your love life', 'In your relationship', 'In your emotional bonds']],
  [/^In money matters, /u, ['In money matters', 'Financially', 'In financial terms', 'Where your resources are concerned']],
  [/^In marriage or family matters, /u, ['In marriage or family matters', 'In your family life', 'At home and in your family', 'In your family relationships']],
  [/^In family relationships or marriage plans, /u, ['In family relationships or marriage plans', 'In your family life', 'At home and in your family', 'In your family relationships']],
  [/^When it comes to separation or reconciliation, /u, ['When it comes to separation or reconciliation', 'During this separation', 'As you think about reconciling', 'At this stage of the relationship']],
];
const EN_AETT_AD: Readonly<Record<string, string>> = { freyr: 'Freyr’s aett', hagal: 'Hagal’s aett', tyr: 'Tyr’s aett' };
/** İngilizce sayı + "rune(s)". */
const runesEn = (k: number) => `${k} rune${k === 1 ? '' : 's'}`;

/** Bağlaç "de/da": son ünlüye göre (Algiz de, Jera da). */
const de = (w: string) => (/[eiöü][^aeıioöuü]*$/u.test(w.toLocaleLowerCase('tr')) ? 'de' : 'da');

type Pair = { i: number; j: number; tur: EtkilesimTur; ifade: string; score: number; boyut: string | null };
type Tur = EtkilesimTur | 'kosullu';

export function buildRuneReading(o: RuneInput): RuneBuilt {
  const { K, cards, reversed, pick } = o;
  const E = isEn();
  const n = cards.length;
  const single = n === 1;
  const sideOf = (i: number): RuneSide => {
    const e = K.sozluk.get(cards[i]!.id)!;
    return reversed[i] && e.ters ? e.ters : e.duz;
  };
  const role = (i: number): Role => K.roller.pozisyonlar[o.positions[i]!]!;
  const R = cards.map((_, i) => role(i));
  const keepCase = new Set(K.roller.buyukHarfKalir);
  const posName = (i: number) => o.lib.positions[o.positions[i]!]!.ad;
  // İngilizcede pozisyon adı etiket olarak büyük harfle kalır ("in the Past position")
  const posMid = (i: number) => (E || keepCase.has(o.positions[i]!) ? posName(i) : lowerFirst(posName(i)));
  const nm = (i: number) => (reversed[i] && !cards[i]!.tersOlmaz ? `${E ? 'reversed' : 'ters'} ${cards[i]!.ad}` : cards[i]!.ad);
  const dims = K.soru.boyutlar;
  /** Gölge ifadesi ad öbeği olarak: "-mek" ile bitiyorsa "… -me eğilimi", değilse olduğu gibi ("… ihtiyacı"). */
  const riskN = (i: number) => (!E && /m[ae]k$/u.test(S[i]!.risk) ? `${noun(S[i]!.risk)} eğilimi` : S[i]!.risk);
  const depth =(i: number): CardDepth | undefined => o.lib.depth?.get(cards[i]!.id);
  /** Ters gelen (yön değiştirebilen) rune: teması gölge temadır ("iletişimde tıkanma"). */
  const tersMi = (i: number) => !!reversed[i] && !cards[i]!.tersOlmaz;
  /**
   * Yapıcı kalıplarda (yol, destek, imkân, öneri, denge) kullanılan tema (rune denetimi 06.12.2026, bulgu A): ters runenin
   * gölge teması bu kalıplara girmez; yerine runenin yapıcı karşılığı (sözlükteki guc öbeği, ad hâlinde) kullanılır.
   */
  const yapici = (i: number) => (tersMi(i) ? noun(S[i]!.guc) : S[i]!.tema);

  // ——— Soru çerçevesi (§6) ———
  const odaklar = (o.analysis.odak ?? []) as readonly Odak[];
  const odak = odaklar[0] ? K.soru.odaklar[odaklar[0]] : null;
  const sorusuz = !!o.analysis.soruYok;
  // Sorunun kendi konusu önce gelir (ikinci konusu da sorunundur); soru genelse açılımın alanı
  // Eğitim ve arkadaşlık soruları kişisel gelişim alanında okunur, kendi adlarıyla anılır (denetçi bulgusu 2)
  // Y99-A: aile bireyiyle ilişki sorusu aşk çerçevesiyle ("ilişkinize ve aşk hayatınıza") değil aile çerçevesiyle anılır
  const frameOf = (a: Area) => K.soru.alanlar[a === 'kisisel-gelisim' && (o.analysis.konuEtiketleri?.[0] ?? o.analysis.konuEtiketi) ? (o.analysis.konuEtiketleri?.[0] ?? o.analysis.konuEtiketi)!
    : a === 'ask' && o.analysis.subject === 'aile' ? 'evlilik-aile' : a]!;
  const alanFrame = frameOf(o.askedArea !== 'genel' ? o.askedArea : (o.second ?? o.area));
  const askedFrame = frameOf(o.askedArea);
  // Soru odağı varsa odak, yoksa sorunun konusu; soru genel ise açılımın alanı
  const boyutlar: readonly string[] = [...new Set([...(odak?.boyutlar ?? []), ...(odak ? [] : alanFrame.boyutlar)])];
  // Y99-A: çok konulu soruda ikinci konu da anılır (denetçi kör küme: rune özetinde ikinci konu yoktu); kişisel gelişim
  // alanındaki ikinci etiket (eğitim + arkadaşlık) de ikinci konu sayılır
  // Evlenme isteği aşk çerçevesiyle okunur ama evlilik isteği olarak anılır (tarot soru bağlantısındaki gibi)
  const evlilik = o.analysis.altKonu === 'evlilik-istegi';
  const adOf = (a: Area) => (a === 'ask' && evlilik ? (E ? 'your wish to marry and your love life' : 'evlilik isteği ve aşk hayatı') : frameOf(a).ad);
  const ikinci = o.second && o.second !== 'genel' && o.second !== o.askedArea && o.askedArea !== 'genel' && !(evlilik && o.second === 'evlilik-aile') ? adOf(o.second)
    : o.askedArea === 'kisisel-gelisim' && (o.analysis.konuEtiketleri?.length ?? 0) > 1 ? K.soru.alanlar[o.analysis.konuEtiketleri![1]!]!.ad : null;
  const alanAd = ikinci ? `${adOf(o.askedArea)} ${E ? 'and' : 'ile'} ${ikinci}` : adOf(o.askedArea !== 'genel' ? o.askedArea : (o.second ?? o.area));
  const oge = o.analysis.anaOge?.np;
  // Adı "Açılımı" ile biten açılımda "Üç Zaman Açılımı açılımının" kurulmaz (rune denetimi 06.12.2026, bulgu C)
  // İngilizcede ad hep "the … spread" içinde geçer: tırnak içinde verilir ("the “My Love Life” spread"); baştaki "The" ("the The") ve sondaki "?" (cümle içinde büyük harf tetikler) düşer
  const acilimKok = E ? `“${o.def.ad.replace(/ Spread$/u, '').replace(/^The /u, '').replace(/\?$/u, '')}”` : o.def.ad.replace(/ Açılımı$/u, '');
  const bas = E ? (sorusuz ? `The purpose of the ${acilimKok} spread` : odak
    ? (o.askedArea !== 'genel' ? `Your question about ${odak.ad} in ${alanAd}` : odak.bas)
    : oge ? (o.askedArea !== 'genel' ? `Your question about ${oge} in ${alanAd}` : `Your question about ${oge}`)
    : ikinci ? `Your question about ${alanAd}`
    : evlilik && o.askedArea === 'ask' ? 'Your question about your wish to marry and your love life'
    : alanFrame.bas)
    : sorusuz ? `${acilimKok} açılımının amacı` : odak
    ? (o.askedArea !== 'genel' ? `${upperFirst(alanAd)} alanındaki ${odak.ad} sorunuz` : odak.bas)
    // Y99-A: sorunun ana öğesi (sözlük kökünden kurulur, soru metni kopyalanmaz) çerçevenin başında anılır
    : oge ? (o.askedArea !== 'genel' ? `${upperFirst(alanAd)} alanında, ${oge} üzerine sorunuz` : `${upperFirst(oge)} üzerine sorunuz`)
    : ikinci ? `${upperFirst(alanAd)} üzerine sorunuz`
    : evlilik && o.askedArea === 'ask' ? 'Evlilik isteğinize ve aşk hayatınıza dair sorunuz'
    : alanFrame.bas;
  const basMid = lowerFirst(bas);
  /** Kart bölümündeki kısa çerçeve: tam çerçeve (ana öğe, ikinci konu) Genel Özet'te anılır; bölümde tekrarlanırsa özet sayfayı kopyalar. */
  const basKisa = E ? (sorusuz ? bas : odak ? (o.askedArea !== 'genel' ? `Your question about ${odak.ad} in ${askedFrame.ad}` : odak.bas) : alanFrame.bas)
    : sorusuz ? bas : odak ? (o.askedArea !== 'genel' ? `${upperFirst(askedFrame.ad)} alanındaki ${odak.ad} sorunuz` : odak.bas) : alanFrame.bas;
  const mesajAd = odak?.mesajAd ?? alanFrame.mesajAd;
  const odakAd = odak?.ad ?? alanFrame.ad;
  /**
   * Runelerin yaşam boyutları sorunun alanına göre süzülür (rune denetimi 06.12.2026, bulgu B): aşk sorusunda "iş ve özel
   * yaşam" önerisi, para sorusunda "duygusal ihtiyaçlar" önerisi çıkmaz. Sorunun odağında ya da ikinci konusunda geçen boyut
   * dışlanmaz; bütün boyutları dışlanan runede liste olduğu gibi kalır.
   */
  // İkinci konu kişisel gelişimse (çoğu soruda yan çağrışım) onun boyutları dışlamayı kaldırmaz
  const keepDims = new Set([...boyutlar, ...(o.second && o.second !== 'genel' && o.second !== 'kisisel-gelisim' ? frameOf(o.second).boyutlar : [])]);
  const disla = new Set((alanFrame.disla ?? []).filter((b) => !keepDims.has(b)));
  const S: readonly RuneSide[] = cards.map((_, i) => {
    const s = sideOf(i);
    const b = s.boyut.filter((x) => !disla.has(x));
    return b.length && b.length < s.boyut.length ? { ...s, boyut: b } : s;
  });
  /** Rune–soru boyutu kesişimi (önem sırası soru modelindeki sıra). */
  const shared = (i: number) => boyutlar.filter((b) => S[i]!.boyut.includes(b));
  const dimOf = (i: number) => shared(i)[0] ?? S[i]!.boyut[0]!;
  /**
   * Öneri öbekleri okuma içinde bir kez kullanılır (destek, ana mesaj ve Genel Özet birbirini kopyalamaz; §14, §16).
   * Önce verilen tercihler, sonra soruyla kesişen boyutlar, sonra runelerin ve sorunun öteki boyutları.
   */
  const usedRec = new Set<string>();
  let recPool: string[] | null = null;
  /** Öneri bir runenin gölge ifadesini tekrar ediyorsa (ilk üç sözcük ortak) özette seçilmez (denetçi D3). */
  const echoesRisk = (x: string) => cards.some((_, i) => S[i]!.risk.split(' ').slice(0, 3).join(' ') === x.split(' ').slice(0, 3).join(' '));
  const take = (...prefs: string[]) => {
    // Havuz yalnız çekilen runelerin kendi boyutlarından (denetim R5): yalnız soruda geçen, hiçbir runenin taşımadığı bir
    // boyutun önerisi bir runeye bağlanmaz. Önce runenin soruyla kesişen boyutları, sonra runelerin öteki boyutları.
    // take() yalnız runeye bağlanmayan cümlelerde kullanılır (ana mesaj, sentezin ikinci ve üçüncü önerisi): runelerin boyutları
    // tükenince nötr öbeğe düşmeden önce sorunun alanına uygun (dışlanmamış) boyutlar gelir (alan süzgeci havuzu daralttığı için)
    recPool ??= [...new Set([...[...cards.keys()].flatMap((i) => shared(i)), ...[...cards.keys()].flatMap((i) => S[i]!.boyut),
      ...boyutlar, ...alanFrame.boyutlar].filter((b) => !disla.has(b)).map((b) => dims[b]!.oneri))];
    const x = [...prefs, ...recPool].find((r) => !usedRec.has(r));
    if (x) { usedRec.add(x); return x; }
    return E ? EN_NOTR : NOTR;
  };
  /** Belirli bir runeye bağlanan öneri: yalnız o runenin boyutlarından (soruyla kesişen önce). */
  const takeFor = (i: number) => {
    const own = [...new Set([...shared(i), ...S[i]!.boyut].map((b) => dims[b]!.oneri))];
    // Runenin bütün önerileri kullanıldıysa başka runenin önerisine geçilmez ve tekrar da edilmez (kopya olur); nötr ifade
    const x = own.find((r) => !usedRec.has(r));
    if (!x) return E ? EN_NOTR : NOTR;
    usedRec.add(x);
    return x;
  };

  // Çerçeve ek cümlesi: soru açılımın alanıyla uyumsuzsa ya da soru yoksa (§6)
  const spreadArea = o.def.alan as Area | undefined;
  let cerceveEk: string | null = null;
  // Açılımda geçmiş pozisyonu yoksa ortak metodolojinin "geçmişten bugüne" amacı yerine açılımın kendi kısa tanımı (kalite §6)
  const gecmisVar = o.positions.some((p) => (E ? /\bpast\b/iu : /geçmiş/iu).test(o.lib.positions[p]!.ad));
  const amac = !gecmisVar && (E ? /\bfrom the past\b/iu : /geçmişten (bugüne|günümüze|bu yana)/iu).test(o.amac) ? `${o.def.kisa}.` : o.amac;
  if (sorusuz) cerceveEk = fillT(pick(K.soru.cerceve.sorusuz), { acilim: acilimKok, amac });
  else if (spreadArea && spreadArea !== 'genel' && (odak || (o.askedArea !== 'genel' && o.askedArea !== spreadArea))) {
    const soruAd = odak ? odak.ad : askedFrame.ad;
    if (!(o.askedArea === spreadArea && odak === null)) cerceveEk = fillT(pick(K.soru.cerceve.uyumsuz), { acilim: acilimKok, acilimAlan: K.soru.alanlar[spreadArea]!.ad, soruAd });
  }

  // ——— Runeler arası etkileşim motoru (§9): bütün çiftler, yalnız anlamlı olanlar ———
  /**
   * Kural eşleşmesi (denetim R1): eşleşen iki etiketten biri runelerden birinin BİRİNCİ etiketi, öteki diğer runenin ilk
   * iki etiketinden biri olmalı (üçüncü etiket yalnız yan çağrışımdır). Runelerden biri bile tersse destek / tamamlayıcı /
   * dönüşüm kuralları uygulanmaz: bu kuralların ifadeleri ("canlı ve berrak bir enerji") düz ikili için yazılmıştır
   * (rune denetimi 06.12.2026, bulgu A: düz ikili başlığı ters runeye uygulanıyordu).
   */
  const tagHit = (x: RuneSide, y: RuneSide, ta: string, tb: string) =>
    (x.etiket[0] === ta && y.etiket.slice(0, 2).includes(tb)) || (y.etiket[0] === tb && x.etiket.slice(0, 2).includes(ta));
  const ruleFor = (a: RuneSide, b: RuneSide, ters = false) => {
    let best: { tur: EtkilesimTur; ifade: string; w: number } | null = null;
    for (const r of K.etkilesim.kurallar) {
      const hit = tagHit(a, b, r.a, r.b) || tagHit(a, b, r.b, r.a);
      if (!hit) continue;
      if (ters && (r.tur === 'destek' || r.tur === 'tamamlayici' || r.tur === 'donusum')) continue;
      const w = r.w ?? K.etkilesim.turAgirlik[r.tur];
      if (!best || w > best.w) best = { tur: r.tur, ifade: r.ifade, w };
    }
    return best;
  };
  const pairs: Pair[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const r = ruleFor(S[i]!, S[j]!, tersMi(i) || tersMi(j));
    const common = boyutlar.find((b) => S[i]!.boyut.includes(b) || S[j]!.boyut.includes(b)) ?? null;
    if (r) {
      const qb = boyutlar.find((b) => S[i]!.boyut.includes(b) && S[j]!.boyut.includes(b)) ?? common;
      const score = r.w + (qb ? 1 : 0) + ([R[i], R[j]].some((x) => x === 'merkez' || x === 'oneri') ? 0.5 : 0);
      pairs.push({ i, j, tur: r.tur, ifade: r.ifade, score, boyut: qb });
    }
  }
  // Ortak soru boyutu: kuralı olmayan ama aynı soru boyutunu taşıyan çiftler tamamlayıcı sayılır (yalnız eksik kalırsa)
  const wantPairs = n <= 1 ? 0 : n === 2 ? 1 : n === 3 ? 2 : n <= 5 ? 4 : n <= 7 ? 4 : 5;
  if (pairs.length < Math.min(2, wantPairs)) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (pairs.some((p) => p.i === i && p.j === j)) continue;
      const b = boyutlar.find((x) => S[i]!.boyut.includes(x) && S[j]!.boyut.includes(x)) ?? S[i]!.boyut.find((x) => S[j]!.boyut.includes(x));
      if (b) pairs.push({ i, j, tur: 'tamamlayici', ifade: E ? `approaching ${dims[b]!.ad} from different angles` : `${dims[b]!.ad} konusunu farklı yönlerden ele almak`, score: 1, boyut: b });
    }
  }
  // Öneri pozisyonundaki runenin öteki runelerle bağlantısı (§9 son madde): hâlâ eksikse
  if (n >= 3 && pairs.length < 2) {
    const ai = R.findIndex((x) => x === 'oneri' || x === 'sonuc');
    const a = ai >= 0 ? ai : n - 1;
    for (let x = 0; x < n && pairs.length < 2; x++) {
      if (x === a || pairs.some((p) => (p.i === Math.min(a, x) && p.j === Math.max(a, x)))) continue;
      pairs.push({ i: Math.min(a, x), j: Math.max(a, x), tur: 'tamamlayici', ifade: E ? `applying ${yapici(a)} to ${S[x]!.tema}` : `${yapici(a)} anlayışını ${S[x]!.tema} temasına uygulamak`, score: 0.5, boyut: boyutlar.find((b) => S[x]!.boyut.includes(b)) ?? null });
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  // Çeşitlilik: aynı rune en çok iki gösterilen etkileşimde
  const shown: Pair[] = [];
  const uses = new Map<number, number>();
  for (const p of pairs) {
    if (shown.length >= wantPairs) break;
    if ((uses.get(p.i) ?? 0) >= 2 || (uses.get(p.j) ?? 0) >= 2) continue;
    shown.push(p); uses.set(p.i, (uses.get(p.i) ?? 0) + 1); uses.set(p.j, (uses.get(p.j) ?? 0) + 1);
  }
  for (const p of pairs) { if (shown.length >= Math.min(wantPairs, 2) || shown.includes(p)) break; shown.push(p); }
  // Kapsam (kalite §5): hiçbir rune etkileşim değerlendirmesinin dışında kalmaz. Gösterilmeyen rune için en güçlü kuralı,
  // kural yoksa soru boyutunu ya da pozisyon önemini paylaştığı runeyle tamamlayıcı bir ilişki eklenir.
  if (n >= 3) {
    const ROLE_P: Record<Role, number> = { merkez: 4, oneri: 3.2, sonuc: 3, destek: 2, zorluk: 1.7, gecmis: 1.3 };
    const extraMax = n <= 7 ? n : 3;
    let extra = 0;
    for (let u = 0; u < n && extra < extraMax; u++) {
      if (shown.some((p) => p.i === u || p.j === u)) continue;
      let p = pairs.find((x) => (x.i === u || x.j === u) && !shown.includes(x) && (uses.get(x.i === u ? x.j : x.i) ?? 0) < 2)
        ?? pairs.find((x) => (x.i === u || x.j === u) && !shown.includes(x));
      if (!p) {
        const others = [...cards.keys()].filter((x) => x !== u);
        const sharedDim = (x: number) => S[u]!.boyut.find((b) => S[x]!.boyut.includes(b));
        const x = others.find((k) => sharedDim(k) && (uses.get(k) ?? 0) < 2) ?? others.sort((a, b) => ROLE_P[R[b]!] - ROLE_P[R[a]!])[0]!;
        p = { i: Math.min(u, x), j: Math.max(u, x), tur: 'tamamlayici', ifade: E ? `keeping both ${S[Math.min(u, x)]!.tema} and ${S[Math.max(u, x)]!.tema} in view` : `${S[Math.min(u, x)]!.tema} ile ${S[Math.max(u, x)]!.tema} temalarını birlikte gözetmek`, score: 0.4, boyut: sharedDim(x) ?? null };
        pairs.push(p);
      }
      shown.push(p); extra++;
      uses.set(p.i, (uses.get(p.i) ?? 0) + 1); uses.set(p.j, (uses.get(p.j) ?? 0) + 1);
    }
  }
  /**
   * Koşula bağlı etkileşim (kalite §5, §15): destekleyici ya da tamamlayıcı bir kural, runelerden yalnız biri zorlayan
   * pozisyondaysa koşula bağlı anlatılır. Pozisyon bölümü o runeyi zorlayıcı sunarken etkileşim bölümü "birbirini destekliyor"
   * demez; destek, gölge eğilimi fark edildiğinde ortaya çıkar. Bütün bölümler bu türü kullanır.
   */
  // Ters rune de böyledir (bulgu A): ters runeli tamamlayıcı ilişki koşula bağlı, iki ters rune gölge ilişkisidir; koşulun
  // öznesi (Z) önce ters rune, sonra zorlayan pozisyondaki rune.
  const effTur = (p: Pair): Tur => {
    const t1 = tersMi(p.i), t2 = tersMi(p.j);
    if (p.tur === 'destek' || p.tur === 'tamamlayici' || p.tur === 'donusum') {
      if (t1 && t2) return 'golge';
      if (t1 || t2 || (p.tur !== 'donusum' && (R[p.i] === 'zorluk' || R[p.j] === 'zorluk'))) return 'kosullu';
    }
    if (p.tur === 'dengeleyici' && t1 && t2) return 'golge';
    return p.tur;
  };
  const zOf = (p: Pair) => (tersMi(p.i) ? p.i : tersMi(p.j) ? p.j : R[p.i] === 'zorluk' ? p.i : p.j);
  const pairOf = (i: number, j: number) => pairs.find((p) => (p.i === i && p.j === j) || (p.i === j && p.j === i)) ?? null;
  const interactCount = (i: number) => pairs.filter((p) => p.i === i || p.j === i).length;

  // ——— Önem sırası (§10): merkez, öneri/sonuç, soru bağı, etkileşim, baskın aett ———
  const aett = o.analiz.aett;
  const topAett = aett ? (Object.entries(aett) as Array<[string, { sayi: number }]>).sort((a, b) => b[1].sayi - a[1].sayi) : [];
  const domAett = topAett.length && topAett[0]![1].sayi >= 2 && topAett[0]![1].sayi > (topAett[1]?.[1].sayi ?? 0) ? topAett[0]![0] : null;
  // Pozisyon önceliklidir (§10: merkez ve öneri); soru bağı, etkileşim ve baskın aett sıralamayı inceltir
  const ROLE_W: Record<Role, number> = { merkez: 4, oneri: 3.2, sonuc: 3, destek: 2, zorluk: 1.7, gecmis: 1.3 };
  // Baskınlık dinamiktir (kalite §7): pozisyon önemi, soru bağı, etkileşimler, ana temaya katkı ve baskın aett birlikte;
  // sıra numarası yalnız eşitlikte ayırır (ilk ya da son rune kendiliğinden baskın sayılmaz)
  const mainGroup = groupScores()[0];
  const importance = cards.map((c, i) => ROLE_W[R[i]!] + shared(i).length * 0.3 + interactCount(i) * 0.2 + (mainGroup?.primary?.includes(i) ? 0.3 : 0) + (domAett && c.takim === domAett ? 0.2 : 0) - i * 0.01);
  /** Fiziksel merkez (kalite §7): açılımın yerleşiminde ortadaki hücre; yerleşim yoksa tek sayıda runenin ortadaki. Yoksa -1. */
  const physCenter = (() => {
    const d = o.def.duzen;
    if (d && d.length === n) {
      const xs = d.map((p) => p[0]), ys = d.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      return d.findIndex((p) => p[0] === cx && p[1] === cy);
    }
    return n >= 3 && n % 2 === 1 ? (n - 1) / 2 : -1;
  })();
  const order = cards.map((_, i) => i).sort((a, b) => importance[b]! - importance[a]!);
  const firstRole = (r: Role) => R.findIndex((x) => x === r);
  const adviceIx = firstRole('oneri') >= 0 ? firstRole('oneri') : firstRole('sonuc') >= 0 ? firstRole('sonuc') : (n > 1 ? n - 1 : 0);
  // Merkez pozisyonu yoksa en önemli öteki rune merkez sayılır (öneri runesiyle aynı olmasın; iki runelik açılımda ikisi de anılır)
  const center = firstRole('merkez') >= 0 ? firstRole('merkez') : (order.find((i) => i !== adviceIx) ?? order[0]!);
  const challenge = [...cards.keys()].filter((i) => R[i] === 'zorluk' || tersMi(i));

  // ——— 1 · Rune yorumları (§7) ———
  const [LO, HI] = runeCardRange(n);
  const CONN = E ? EN_CONN : ['Bu rune', 'Rune', 'Söz konusu rune'] as const;
  let openerIx = 0;
  const links = new Set<string>();
  /** Soru konusunun adı (kalite §4): rune yorumlarının en az yarısı soruya bu adla bağlanır. */
  const konuAd = E ? (sorusuz ? `the purpose of the ${acilimKok} spread` : odak && o.askedArea !== 'genel' ? `${odak.ad} in ${askedFrame.ad}` : odakAd)
    : sorusuz ? `${acilimKok} açılımının amacı` : upperFirst(odak && o.askedArea !== 'genel' ? `${askedFrame.ad} alanında ${odak.ad}` : odakAd);
  // Yorumda soru konusu geçmiyorsa (ör. alan metni başka bir açılışla başlıyorsa) konuya bağlayan bir cümle eklenir
  // Kök: odak varsa odağın, yoksa sorunun konusunun adı; genel ve sık geçen sözcükler ("hayat", "genel") ayırt edici sayılmaz.
  // Soru genelse (odaksız) konu cümlesi zorlanmaz: her yorumda aynı genel ad tekrar ederdi.
  const topicStems = sorusuz || (!odak && alanFrame === K.soru.alanlar.genel) ? [] : [...new Set(lc(konuAd).split(/\s+/).filter((w) => w.length >= 5).map((w) => w.slice(0, 5)))].filter((x) => !(E ? ['overa', 'cours', 'gener', 'about'] : ['hayat', 'genel', 'konul', 'alanı']).includes(x));
  let topicK = 0;
  const butunUse = new Map<Tur, number>();
  const kartMetinleri = cards.map((c, i) => {
    const s = S[i]!;
    const d = depth(i);
    const ters = tersMi(i);
    // Öneri rolünün bir kısmı öznesiz tavsiye cümlesidir ("… not etmek yararlı olabilir"): rune adı özne yapılmaz (denetçi bulgusu 4)
    const rol = s.rol[R[i]!]!;
    const advice = E ? /^it may help to /u.test(rol) : /yararlı olabilir$/u.test(rol.split(/[;.]/u)[0]!.trim());
    const head = E ? (advice ? `${ters ? 'reversed ' : ''}${c.ad} in the ${posName(i)} position` : ters ? `${c.ad}, reversed in the ${posName(i)} position,` : `${c.ad} in the ${posName(i)} position`)
      : ters ? `${posName(i)} konumunda ters gelen ${c.ad}` : `${posName(i)} konumundaki ${c.ad}`;
    const intro = E ? (advice ? `With ${head} in mind, ${rol}` : `${head} ${rol}`) : advice ? `${head} ile birlikte düşünüldüğünde, ${rol}` : `${head}, ${rol}`;
    // Temel anlam: soru odağının metni (denge → sözlükteki denge metni), yoksa sorunun / açılımın alanı
    const side = o.lib.byId.get(c.id)!;
    const anlam = (ters ? side.anlam.ters : side.anlam.duz)!;
    const key = odak?.metin ?? null;
    let main = key === 'denge' ? s.denge : anlam[(key as Area | null) ?? o.area];
    main = E ? main.replace(new RegExp(`^(Reversed )?${c.ad},? `, 'u'), () => `${pick(CONN)} `).replace(/^Reversed (\p{Ll})/u, (_m, ch: string) => upperFirst(ch))
      : main.replace(new RegExp(`^(Ters )?${c.ad}(,| runesi,)? `, 'u'), () => `${pick(CONN)} `).replace(/^Ters (\p{Ll})/u, (_m, ch: string) => upperFirst(ch));
    if (E) { for (const [re, alts] of EN_OPENERS) if (re.test(main)) { main = main.replace(re, `${alts[(openerIx++) % alts.length]}, `); break; } }
    else for (const [re, alts] of OPENERS) if (re.test(main)) { main = main.replace(re, `${alts[(openerIx++) % alts.length]} `); break; }
    const dim = shared(i);
    const bl = dim.length ? dim.slice(0, 2).map((b) => dims[b]!.ad) : [dims[s.boyut[0]!]!.ad];
    // Runenin açılımın bütünündeki yeri (§3): gösterilen etkileşimlerinden henüz anlatılmamış olanı, yoksa soru boyutu
    const bp = shown.find((p) => (p.i === i || p.j === i) && !links.has(`${p.i}-${p.j}`));
    let link: string;
    if (bp) {
      links.add(`${bp.i}-${bp.j}`);
      const other = bp.i === i ? bp.j : bp.i;
      const tt = effTur(bp);
      const vs = (E ? EN_BUTUN : BUTUN)[tt];
      const vi = butunUse.get(tt) ?? 0;
      butunUse.set(tt, vi + 1);
      // "{temaB} bu runenin aşırıya kaçan yanını yumuşatabilir": öteki rune tersse gölge teması dengeleyici sunulmaz
      const vx = tt === 'dengeleyici' && tersMi(other) && vi % vs.length === 1 ? 2 : vi % vs.length;
      link = fillT(vs[vx]!, { on: (E ? EN_BUTUN_ON : BUTUN_ON)[i % BUTUN_ON.length]!, A: nm(i), B: nm(other), temaB: S[other]!.tema, ifade: bp.ifade });
    } else if (single) {
      // Tek runede soru bağı açıkça kurulur (soru konusunun adı yorumda geçer)
      link = E ? `For ${lowerFirst(basKisa)}, this rune touches most on ${joinAd(bl)}.` : `${basKisa} için bu rune en çok ${joinAd(bl)} ${plural(bl.length).konusuna} değiyor.`;
    } else {
      link = fillT((E ? EN_BOYUT_CUMLE : BOYUT_CUMLE)[i % BOYUT_CUMLE.length]!, { ad: c.ad, boyut: joinAd(bl), Boyut: upperFirst(joinAd(bl)), ...plural(bl.length) });
    }
    link = capTers(link);
    const hasTopic = (t: string) => topicStems.some((x) => lc(t).includes(x));
    const topicLink = !single && topicStems.length && !hasTopic(`${intro} ${main} ${link}`)
      ? fillT((E ? EN_KONU_CUMLE : KONU_CUMLE)[(topicK++) % KONU_CUMLE.length]!, { Konu: konuAd, konu: konuAd, ad: c.ad, boyut: joinAd(bl), ...plural(bl.length) })
      : null;
    const pot = d ? (ters ? d.ters?.potansiyel : d.duz.potansiyel) : null;
    const golge = d ? (ters ? d.ters?.dikkat : d.duz.golge) : null;
    const odakTxt = d ? (ters ? d.ters?.odak : d.duz.odak) : null;
    const oneri = odakTxt ? lastSentence(odakTxt) : null;
    const okuma = ters && d?.ters ? o.tersOkuma[d.ters.okuma[0]!] : null;
    const TERS = E ? 'Reversed' : 'Ters';
    const strip = (t: string | null | undefined) => (t ? t.replace(new RegExp(`^${TERS} (\\p{Lu})`, 'u'), '$1').replace(new RegExp(`^${TERS} ${c.ad}`, 'u'), c.ad) : null);
    const parts: string[] = [intro, main, link, ...(topicLink ? [topicLink] : [])];
    // Pozisyonun görevi sırayı belirler (§3): zorlayan pozisyonda önce gölge yan, sonra onu dengeleyen potansiyel
    const full = (R[i] === 'zorluk' ? [strip(golge), strip(pot), strip(oneri)] : [strip(pot), strip(golge), strip(oneri)]).filter((x): x is string => !!x);
    let body = [...parts, ...full];
    if (wc(body.join(' ')) > HI) body = [...parts, fillT(pick(E ? EN_KISA : KISA), { guc: s.guc, risk: noun(s.risk) }), ...(oneri ? [strip(oneri)!] : [])];
    if (wc(body.join(' ')) > HI) body = [intro, link, fillT(pick(E ? EN_KISA : KISA), { guc: s.guc, risk: noun(s.risk) }), ...(oneri ? [strip(oneri)!] : [])];
    // Tek runede modern anlam cümlesi Genel Özet'te yer aldığından burada kullanılmaz (kopya yok)
    const extra = [okuma ? pick(okuma) : null, d ? d.arketip : null, single && odakTxt ? firstSentence(odakTxt) : null].filter((x): x is string => !!x);
    for (const e of extra) { if (wc(body.join(' ')) >= LO) break; if (wc(body.join(' ')) + wc(e) <= HI) body.splice(body.length - 1, 0, e); }
    return body.join(' ');
  });

  const once: Array<{ tur: RuneSectionTur; metin: string }> = [];
  const sonra: Array<{ tur: RuneSectionTur; metin: string }> = [];
  const push = (arr: typeof once, tur: RuneSectionTur, t: string | null) => { if (t) arr.push({ tur, metin: capTers(t) }); };
  const pct = (x: number) => (E ? `${x}%` : `%${String(x).replace('.', ',')}`);
  const AETT_AD: Record<string, string> = E ? EN_AETT_AD : { freyr: 'Freyr aetti', hagal: 'Hagal aetti', tyr: 'Tyr aetti' };

  // ——— 2 · Sembol ve aett dağılımı, yön durumu (§4, §5): ayrı hesaplar ———
  if (n >= 2 && aett && E) {
    const parts: string[] = [];
    const list = (['freyr', 'hagal', 'tyr'] as const).map((k) => `${runesEn(aett[k].sayi)} from ${AETT_AD[k]} (${pct(aett[k].yuzde)})`);
    parts.push(`The aett distribution is calculated across all the runes: ${joinTr(list)}.`);
    if (domAett) {
      const inA = [...cards.keys()].filter((i) => cards[i]!.takim === domAett);
      parts.push(`${AETT_AD[domAett]} stands out; in modern symbolic readings, this aett is associated with themes of ${o.aettAlan[domAett]}. In this spread, it is carried by ${joinTr(inA.map((i) => `${nm(i)} in the ${posMid(i)} position`))}.`);
    } else parts.push('No single aett clearly stands out; the themes of all three aettir are evenly represented.');
    const y = o.analiz.runeYon!;
    parts.push(`Orientation is calculated independently of the aettir: ${y.duz.sayi} upright (${pct(y.duz.yuzde)}), ${y.ters.sayi} reversed (${pct(y.ters.yuzde)}) and ${y.bagimsiz.sayi} that read the same either way (${pct(y.bagimsiz.yuzde)}); 100% in total.`);
    if (y.uygun && y.bagimsiz.sayi > 0) parts.push(`Looking only at the ${runesEn(y.uygun.taban)} that can change orientation, ${pct(y.uygun.duz.yuzde)} are upright and ${pct(y.uygun.ters.yuzde)} reversed; this second calculation leaves out the runes that read the same either way.`);
    else if (!y.uygun) parts.push('Since none of the runes in this spread can change orientation, no upright/reversed ratio is calculated.');
    if (y.bagimsiz.sayi > 0) parts.push('Runes whose shape stays the same when turned 180 degrees are not given a reversed meaning; if they carry a challenging meaning, it comes from their position.');
    parts.push('The percentages are not a positive or negative outcome, a likelihood of something happening, or a success rate; reading runes reversed is a modern interpretive approach.');
    push(once, 'dagilim', parts.join(' '));
  } else if (n >= 2 && aett) {
    const parts: string[] = [];
    const list = (['freyr', 'hagal', 'tyr'] as const).map((k) => `${AETT_AD[k]} ${aett[k].sayi} rune (${pct(aett[k].yuzde)})`);
    parts.push(`Aett dağılımı bütün runeler üzerinden hesaplanır: ${joinTr(list)}.`);
    if (domAett) {
      const inA = [...cards.keys()].filter((i) => cards[i]!.takim === domAett);
      parts.push(`${AETT_AD[domAett]} öne çıkıyor; modern sembolik yorumda bu aett ${o.aettAlan[domAett]} temalarıyla ilişkilendirilir. Bu açılımda onu ${joinTr(inA.map((i) => `${posMid(i)} konumundaki ${nm(i)}`))} taşıyor.`);
    } else parts.push('Hiçbir aett belirgin biçimde öne çıkmıyor; üç aettin temaları dengeli bir biçimde yer alıyor.');
    const y = o.analiz.runeYon!;
    parts.push(`Yön durumu ise aettlerden bağımsız hesaplanır: düz ${y.duz.sayi} rune (${pct(y.duz.yuzde)}), ters ${y.ters.sayi} rune (${pct(y.ters.yuzde)}), yön bağımsız ${y.bagimsiz.sayi} rune (${pct(y.bagimsiz.yuzde)}); toplam %100.`);
    if (y.uygun && y.bagimsiz.sayi > 0) parts.push(`Yalnız yön değişimine uygun ${y.uygun.taban} rune üzerinden bakıldığında düz ${pct(y.uygun.duz.yuzde)}, ters ${pct(y.uygun.ters.yuzde)}; bu ikinci hesap yön bağımsız runeleri içermez.`);
    else if (!y.uygun) parts.push('Açılımdaki runelerin hiçbiri yön değişimine uygun olmadığından düz/ters oranı hesaplanmaz.');
    if (y.bagimsiz.sayi > 0) parts.push('Biçimi 180 derece döndürüldüğünde değişmeyen yön bağımsız runelere ters anlam yüklenmez; zorlayıcı bir anlam taşıyorlarsa bunu pozisyondan alırlar.');
    parts.push('Yüzdeler olumlu ya da olumsuz sonuç, gerçekleşme ihtimali veya başarı oranı değildir; ters rune okuması modern bir yorum yaklaşımıdır.');
    push(once, 'dagilim', parts.join(' '));
  }

  // ——— 3 · Açılıma özel pozisyon etkileşimleri (§8): rol çiftlerinden açılımın ilişki haritası ———
  if (n >= 2) {
    const limit = n === 2 ? 1 : n === 3 ? 2 : n === 4 ? 3 : n <= 7 ? 6 : 7;
    const cands: Array<{ ia: number; ib: number; k: number }> = [];
    K.roller.iliskiler.forEach((rel, k) => {
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        if (a === b || R[a] !== rel.a || R[b] !== rel.b) continue;
        if (rel.a === rel.b && (b !== a + 1)) continue;
        cands.push({ ia: a, ib: b, k });
      }
    });
    const used = new Set<string>();
    const chosen: typeof cands = [];
    // Önce her kuraldan bir çift (çeşitlilik), sonra kalanlar
    for (const pass of [0, 1]) for (const c of cands) {
      if (chosen.length >= limit) break;
      const key = [c.ia, c.ib].sort().join('-');
      if (used.has(key)) continue;
      if (pass === 0 && chosen.some((x) => x.k === c.k)) continue;
      used.add(key); chosen.push(c);
    }
    chosen.sort((a, b) => a.k - b.k);
    // Bulgu A: destek ve öneri rolündeki ters rune yapıcı karşılığıyla anılır ("… yönünde bir yol gösteriyor"); desteklenen
    // ya da beslenen taraf ters runeyse ilişki dengeleme olarak anlatılır (gölge tema desteklenmez)
    const slotTema = (i: number) => ((R[i] === 'destek' || R[i] === 'oneri') && tersMi(i) ? yapici(i) : S[i]!.tema);
    const dengeRel = K.roller.iliskiler.find((x) => x.tur === 'dengeler') ?? null;
    for (const c of chosen) {
      let rel = K.roller.iliskiler[c.k]!;
      let [ia, ib] = [c.ia, c.ib];
      if (dengeRel && rel.tur === 'destekler' && tersMi(ia)) { rel = dengeRel; [ia, ib] = [ib, ia]; }
      else if (dengeRel && rel.tur === 'besler' && tersMi(ib)) rel = dengeRel;
      const konu = o.konuCiftleri.find((x) => (x.ia === c.ia && x.ib === c.ib) || (x.ia === c.ib && x.ib === c.ia))?.konu
        ?? (E ? `${posName(c.ia)} and ${posMid(c.ib)}` : `${posName(c.ia)} ile ${posMid(c.ib)}`);
      const body = fillT(pick(rel.metin), {
        A: nm(ia), B: nm(ib), posA: posMid(ia), posB: posMid(ib), PosA: posName(ia), PosB: posName(ib), temaA: slotTema(ia), temaB: slotTema(ib),
      });
      // Pozisyon bölümü yalnız pozisyonların işlevsel ilişkisini anlatır; rune sembolizminin ilişkisi etkileşim bölümündedir (kalite §6)
      push(sonra, 'pozisyon', `${konu}: ${capTers(body)}`);
    }
  }

  // ——— 4 · Runeler arasındaki etkileşim (§9): tek runede yok ———
  const usedQ = new Set<string>();
  // Rune sembolizminin kendi ilişkisi (kalite §6): pozisyon adları burada anılmaz; soru bağı en çok iki ilişkide, farklı boyutlarla
  let soruCumle = 0;
  for (const p of shown) {
    const tur = effTur(p);
    let t: string;
    if (tur === 'kosullu') {
      const z = zOf(p), y = z === p.i ? p.j : p.i;
      // Koşulun öznesi ters runeyse onun gölge teması "desteklenen" tema olarak anılmaz (bulgu A): ayrı kalıplar
      t = fillT(pick(tersMi(z) ? K.etkilesim.metin.kosulluTers! : K.etkilesim.metin.kosullu!), { Z: nm(z), Y: nm(y), temaZ: S[z]!.tema, temaY: S[y]!.tema, riskZ: riskN(z), gucZ: S[z]!.guc });
    } else {
      // Dengeleyici kalıplarda B dengeleyen, A dengelenen runedir: ters rune dengeleyen yanda anılmaz (bulgu A)
      const [a, b] = tur === 'dengeleyici' && tersMi(p.j) && !tersMi(p.i) ? [p.j, p.i] : [p.i, p.j];
      t = fillT(pick(K.etkilesim.metin[tur]!), { A: nm(a), B: nm(b), temaA: S[a]!.tema, temaB: S[b]!.tema, riskA: noun(S[a]!.risk), riskB: noun(S[b]!.risk) });
    }
    // Soru yoksa "sorunuzda …" cümlesi kurulmaz (denetim R4)
    const q = !sorusuz && p.boyut && !usedQ.has(p.boyut) && soruCumle < 2 ?` ${fillT(pick(K.etkilesim.metin.soru!), { boyut: dims[p.boyut]!.ad, Boyut: upperFirst(dims[p.boyut]!.ad) })}` : '';
    if (q) { usedQ.add(p.boyut!); soruCumle++; }
    push(sonra, 'etkilesim', `${capTers(`${nm(p.i)} ${E ? 'and' : 've'} ${nm(p.j)}`)}: ${upperFirst(p.ifade)}. ${capTers(t)}${q}`);
  }

  // ——— 5 · Baskın runeler ve sembolik temalar (§10): gerekçeli; tek rune zorunlu değil ———
  if (n >= 3) {
    // "Merkezinde" yalnız fiziksel merkezdeki rune için; ötekiler pozisyon adıyla ve "tematik merkez" olarak anılır (kalite §7)
    // Gerekçe pozisyonun kendi adıyla kurulur; rol yalnız nötr açıklamayı seçer (denetim R2: "Fırsat" pozisyonundaki rune
    // için "destekleyen etkilerde" denmez). Birden çok merkez rolü varsa hiçbiri "konunun özü" diye tek başına anılmaz.
    const merkezSay = R.filter((x) => x === 'merkez').length;
    const reason = (i: number) => {
      const r = R[i]!;
      const RA = E ? EN_ROL_ACIKLAMA : ROL_ACIKLAMA;
      const acik = r === 'merkez' && merkezSay > 1 ? RA.merkezCok! : RA[r]!;
      return E ? `sits in the ${posName(i)} position and so ${acik}` : `${posName(i)} konumunda yer aldığı için ${acik}`;
    };
    const top = order.filter((i, k) => k < 2 || (k === 2 && R[i] === 'destek' && n >= 5)).slice(0, 3);
    for (const i of top) {
      const center0 = i === physCenter && R[i] === 'merkez' && o.def.duzen;
      const why = [center0 ? (E ? 'sits at the center of the spread and so carries the core of the matter' : 'açılımın merkezinde yer aldığı için konunun özünü taşıyor') : reason(i)];
      const sh = shared(i);
      if (sh.length) why.push(E ? `forms its strongest link with ${sorusuz ? 'the purpose of the spread' : 'your question'} through ${joinAd(sh.slice(0, 2).map((b) => dims[b]!.ad))}`
        : `${sorusuz ? "açılımın amacıyla" : "soruyla"} en güçlü bağını ${joinAd(sh.slice(0, 2).map((b) => dims[b]!.ad))} üzerinden kuruyor`);
      // D5: gösterilen etkileşimler sayılır (bütün çiftlerin sayısı ayırt edici değil)
      const k = shown.filter((p) => p.i === i || p.j === i).length;
      if (k >= 2) why.push(E ? `takes part in ${k} of the interactions shown` : `gösterilen ${k} etkileşimde yer alıyor`);
      if (mainGroup?.primary?.includes(i) && why.length < 3) why.push(E ? `contributes to the spread’s main theme, ${mainGroup.ad}` : `açılımın ana teması olan ${mainGroup.ad} başlığına katkı veriyor`);
      push(sonra, 'baskin', E ? `${capTers(nm(i))} (${posMid(i)}): It ${joinTr(why)}. ${fillT(pick(EN_BASKIN_SON), { t: S[i]!.tema })}`
        : `${capTers(nm(i))} (${posMid(i)}): ${upperFirst(joinTr(why))}. ${fillT(pick(BASKIN_SON), { T: upperFirst(S[i]!.tema), t: S[i]!.tema })}`);
    }
    if (domAett) {
      const inA = [...cards.keys()].filter((i) => cards[i]!.takim === domAett);
      if (E) push(sonra, 'baskin', `${AETT_AD[domAett]} stands out with ${runesEn(aett![domAett as 'freyr'].sayi)} (${joinTr(inA.map(nm))}). In modern symbolic readings, this aett is associated with themes of ${o.aettAlan[domAett]}; for ${sorusuz ? 'the purpose of the spread' : 'your question'}, this suggests that ${joinTr(inA.slice(0, 3).map((i) => S[i]!.tema))} carry extra weight. This weight does not announce an event or an outcome.`);
      else push(sonra, 'baskin', `${AETT_AD[domAett]} ${aett![domAett as 'freyr'].sayi} runeyle (${joinTr(inA.map(nm))}) öne çıkıyor. Modern sembolik yorumda bu aett ${o.aettAlan[domAett]} temalarıyla ilişkilendirilir; ${sorusuz ? 'açılımın amacı' : 'sorunuz'} için bu, ${joinTr(inA.slice(0, 3).map((i) => S[i]!.tema))} temalarının ağırlık kazandığını düşündürür. Bu ağırlık bir olay ya da sonuç bildirmez.`);
    }
    // Sembolik tema tekrarı ile fiziksel rune tekrarı ayrıdır (açılımda aynı rune iki kez çıkmaz)
    const g = groupScores().find((x) => x.runes.length >= 2);
    if (g && E) push(sonra, 'baskin', `No rune repeats in this spread; however, ${joinTr(g.runes.map(nm))} together point to ${g.ad}. ${pick(EN_TEKRAR)}`);
    else if (g) push(sonra, 'baskin', `Açılımda aynı rune tekrarlanmıyor; ancak ${joinTr(g.runes.map(nm))} birlikte ${g.ad} temasını taşıyor. ${pick(TEKRAR)}`);
  }

  // ——— 6 · Açılımın baskın temaları (§11): kaynak rune, pozisyon, soru bağı, temalar arası ilişki ———
  function groupScores() {
    const W: Record<Role, number> = { merkez: 1.3, oneri: 1.2, sonuc: 1.1, destek: 1, zorluk: 1, gecmis: 0.9 };
    return K.etkilesim.temaGruplari.map((g) => {
      let score = 0;
      const runes: number[] = [];
      // Runenin ilk etiketi temasını belirler; ikinci etiket yalnız zaten var olan bir temaya katkı verir (yakın kavramlar ayrı başlık olmaz)
      const primary = cards.map((_, i) => i).filter((i) => g.etiketler.includes(S[i]!.etiket[0]!));
      if (!primary.length) return { ...g, score: 0, runes };
      cards.forEach((_, i) => {
        const k = S[i]!.etiket.findIndex((t) => g.etiketler.includes(t));
        if (k < 0) return;
        score += (k === 0 ? 1 : 0.5) * W[R[i]!];
        runes.push(i);
      });
      return { ...g, score, runes, primary };
    }).filter((g) => g.runes.length).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)) as Array<{ id: string; ad: string; etiketler: string[]; score: number; runes: number[]; primary: number[] }>;
  }
  if (n >= 2) {
    const groups = groupScores();
    // Her rune yalnız birincil temasının başlığında anılır (rune denetimi 06.12.2026, bulgu C: Ehwaz ve Fehu iki başlıkta
    // birden sayılıyordu); başlığın puanı ikincil etiketlerle hesaplanmaya devam eder
    const pickG: typeof groups = [];
    for (const g of groups) { if (pickG.length >= Math.min(5, n)) break; if (g.primary.length) pickG.push({ ...g, runes: g.primary }); }
    const usedLink = new Set<string>();
    const usedRel = new Set<string>();
    pickG.forEach((g, k) => {
      const where = joinTr(g.runes.map((i) => `${nm(i)} (${posMid(i)})`));
      const b = boyutlar.find((x) => S[g.primary[0]!]!.boyut.includes(x)) ?? boyutlar.find((x) => g.runes.some((i) => S[i]!.boyut.includes(x)));
      const link = b && !usedLink.has(b) ? fillT((E ? EN_TEMA_BAG : TEMA_BAG)[k % TEMA_BAG.length]!, { b: dims[b]!.ad, B: upperFirst(dims[b]!.ad) }) : '';
      if (b) usedLink.add(b);
      const links2 = pickG.filter((h) => h !== g).map((h) => {
        const ps = g.primary.flatMap((i) => h.primary.map((j) => (i !== j ? pairOf(i, j) : null))).filter((x): x is Pair => !!x);
        const best = ps.sort((x, y) => y.score - x.score)[0];
        return best ? { h, p: best } : null;
      }).filter((x): x is { h: (typeof pickG)[number]; p: Pair } => !!x).filter((x) => !usedRel.has([g.id, x.h.id].sort().join('|'))).sort((x, y) => y.p.score - x.p.score);
      const rel = links2[0] ? (() => {
        const { h: other, p } = links2[0];
        usedRel.add([g.id, other.id].sort().join('|'));
        const VERB: Record<Tur, string> = { karsit: 'gerilim içinde duruyor', golge: 'gerilim içinde duruyor', dengeleyici: 'dengeleniyor', destek: 'birbirini besliyor', tamamlayici: 'tamamlanıyor', donusum: 'aynı dönüşüm sürecinde buluşuyor', belirsizlik: 'henüz netleşmemiş aynı alanda buluşuyor', kosullu: 'koşula bağlı bir ilişki içinde duruyor' };
        if (E) {
          const O = `the theme of ${lc(other.ad)}`;
          const EN_VERB: Record<Tur, string> = { karsit: `Here, this theme pulls against ${O}.`, golge: `Here, this theme pulls against ${O}.`, dengeleyici: `Here, this theme and ${O} balance each other.`, destek: `Here, this theme and ${O} nourish each other.`, tamamlayici: `Here, this theme complements ${O}.`, donusum: `Here, this theme meets ${O} in the same process of transformation.`, belirsizlik: `Here, this theme meets ${O} in an area that is not yet clear.`, kosullu: `Here, this theme stands in a conditional relationship with ${O}.` };
          return EN_VERB[effTur(p)];
        }
        return `${upperFirst(g.ad)}, ${other.ad} temasıyla ${VERB[effTur(p)]}.`;
      })() : '';
      push(sonra, 'temalar', [fillT((E ? EN_TEMA_AC : TEMA_AC)[k % TEMA_AC.length]!, { G: upperFirst(g.ad), where }), link, rel].filter(Boolean).join(' '));
    });
  }

  // ——— 7–8 · Destekleyici potansiyeller ve dikkat edilmesi gerekenler (§12, §13): bütün runeler ———
  if (n >= 3) {
    const sel = n <= 6 ? [...cards.keys()] : order.slice(0, 6).sort((a, b) => a - b);
    // Destek: potansiyelin bu soruda nasıl kullanılabileceği; dikkat: süreci zorlaştırabilecek tutum (kalite §9).
    // Her boyutun cümlesi bölüm içinde bir kez; runenin soruyla kesişen boyutu önce.
    const usedDim = new Set<string>(), usedDim2 = new Set<string>();
    for (const i of sel) {
      const b = [...shared(i), ...S[i]!.boyut].find((x) => !usedDim.has(x)) ?? null;
      if (b) usedDim.add(b);
      push(sonra, 'destek', `${capTers(nm(i))} (${posMid(i)}): ${upperFirst(S[i]!.guc)}.${b ? ` ${dims[b]!.destek}` : ''}`);
    }
    for (const i of sel) {
      const b = [...shared(i), ...S[i]!.boyut].find((x) => !usedDim2.has(x)) ?? null;
      if (b) usedDim2.add(b);
      push(sonra, 'dikkat', `${capTers(nm(i))} (${posMid(i)}): ${upperFirst(S[i]!.risk)}. ${b ? dims[b]!.dikkat : pick(E ? EN_DIKKAT_EK : DIKKAT_EK)}`);
    }
  }

  // ——— 9 · Açılımın ana mesajı (§14): 40–80 kelime, Genel Özet'ten farklı kurgu ———
  const top2 = shown[0] ?? null;
  const dimsAll = [...new Set(order.flatMap((i) => shared(i)))];
  // Birbirinden farklı öneriler (önce runelerin soruyla kesişen boyutları, sonra runelerin kendi boyutları, sonra soru boyutları)
  const oner0 = take(...dimsAll.map((b) => dims[b]!.oneri));
  const oner1 = take(...dimsAll.map((b) => dims[b]!.oneri));
  {
    const zi = challenge.find((i) => i !== adviceIx) ?? null;
    const ss: string[] = [];
    if (E) {
      if (single) {
        ss.push(`For ${lowerFirst(basKisa)}, the message of ${cards[0]!.ad} can be summed up as an invitation to consider ${S[0]!.tema} in light of your own circumstances.`);
        ss.push(`In this reading, the focus falls especially on ${dims[dimOf(0)]!.ad}; thinking about the message through this lens can make ${yapici(0)} more concrete.`);
        ss.push(`${upperFirst(oner0)} may be a simple way to bring this message into your daily life.`);
      } else {
        ss.push(`For ${lowerFirst(basKisa)}, its main message can be summed up as linking ${yapici(center)} with ${yapici(adviceIx)}.`);
        ss.push(zi !== null
          ? `${capTers(nm(adviceIx))} brings forward an attitude of ${S[adviceIx]!.guc}, while ${nm(zi)} reminds you to stay careful about ${S[zi]!.risk}.`
          : `${capTers(nm(adviceIx))} brings forward an attitude of ${S[adviceIx]!.guc}; ${nm(center)}, for its part, suggests that this attitude can be supported by ${S[center]!.guc}.`);
        if (top2) ss.push(`The relationship between ${nm(top2.i)} and ${nm(top2.j)} also completes this message: ${top2.ifade}.`);
        ss.push(`So ${oner0} and ${oner1} ${pick(EN_ZEMIN)} when it comes to ${odakAd}.`);
      }
    } else if (single) {
      ss.push(`${basKisa} için ${cards[0]!.ad} runesinin mesajı, ${S[0]!.tema} temasını kendi koşullarınız içinde değerlendirmek olarak özetlenebilir.`);
      // Genel Özet runenin potansiyelini ve gölgesini anlatır; ana mesaj soru boyutuna odaklanır (iki bölüm birbirini kopyalamaz)
      ss.push(`Bu okumada özellikle ${dims[dimOf(0)]!.ad} öne çıkıyor; mesajı bu başlık üzerinden düşünmek, ${yapici(0)} ${tersMi(0) ? 'yönünü' : 'temasını'} somutlaştırabilir.`);
      ss.push(`${upperFirst(oner0)}, bu mesajı gündelik hayatınıza taşımanın sade bir yolu olabilir.`);
    } else {
      ss.push(`${basKisa} için açılımın ana mesajı, ${yapici(center)} ile ${yapici(adviceIx)} ${tersMi(center) || tersMi(adviceIx) ? 'yönlerini' : 'temalarını'} birbirine bağlamak olarak özetlenebilir.`);
      ss.push(zi !== null
        ? `${capTers(nm(adviceIx))} ${S[adviceIx]!.guc} yönünde bir tutumu öne çıkarırken ${nm(zi)} ${noun(S[zi]!.risk)} eğilimine karşı dikkatli olmayı hatırlatıyor.`
        : `${capTers(nm(adviceIx))} ${S[adviceIx]!.guc} yönünde bir tutumu öne çıkarıyor; ${nm(center)} ise bu tutumun ${S[center]!.guc} ile desteklenebileceğini düşündürüyor.`);
      if (top2) ss.push(`${capTers(nm(top2.i))} ile ${nm(top2.j)} arasındaki ilişki de bu mesajı tamamlıyor: ${top2.ifade}.`);
      ss.push(`Bu nedenle ${oner0} ve ${oner1}, ${odakAd} konusunda ${pick(ZEMIN)}.`);
    }
    // Üst sınır 76: bağlaç çeşitlendirmesi sonradan birkaç sözcük ekleyebilir (hedef 40–80)
    if (wc(ss.join(' ')) > 76 && ss.length > 3) ss.splice(2, 1);
    while (wc(ss.join(' ')) > 76 && ss.length > 2) ss.splice(1, 1);
    const msg = ss.join(' ');
    push(sonra, 'ana-mesaj', msg);
  }

  // ——— 10 · Kişisel farkındalık soruları (§15): sorunun boyutlarından ———
  const want = single ? 2 : n <= 3 ? 3 : 5;
  const qs: string[] = [];
  // Çeşitlilik: önem sırasıyla her runenin ilk soru boyutu, sonra ikincisi
  // Açılıma özel sorular (kalite §10): merkezdeki runenin kendi sorusu, en anlamlı etkileşimin iki teması, zorlayan runenin
  // sorusu; kalanlar sorunun runelerle kesişen boyutlarından, en son öneri runesinin sorusu
  const ownQ = (i: number) => { const own = o.lib.byId.get(cards[i]!.id)!; return (reversed[i] && own.soru.ters ? own.soru.ters : own.soru.duz)!; };
  const addQ = (q: string | null) => { if (q && qs.length < want && !qs.includes(q)) qs.push(q); };
  addQ(ownQ(center));
  const qp = shown[0];
  if (qp && !single) {
    const t = effTur(qp);
    const [x, y] = t === 'kosullu' ? [zOf(qp), zOf(qp) === qp.i ? qp.j : qp.i] : [qp.i, qp.j];
    const tension = ['karsit', 'golge', 'dengeleyici', 'kosullu'].includes(t) || tersMi(x) || tersMi(y);
    if (E) addQ(tension
      ? `Between ${S[x]!.tema} (${nm(x)}) and ${S[y]!.tema} (${nm(y)}), do you notice which one you are giving more room to these days?`
      : `Where in your daily life might ${S[x]!.tema} (${nm(x)}) and ${S[y]!.tema} (${nm(y)}) meet in one small step?`);
    else addQ(tension
      ? `${upperFirst(S[x]!.tema)} (${nm(x)}) ile ${S[y]!.tema} (${nm(y)}) arasında, bu sıralar hangisine daha çok alan tanıdığınızı fark ediyor musunuz?`
      : `${upperFirst(S[x]!.tema)} (${nm(x)}) ile ${S[y]!.tema} (${nm(y)}) gündelik hayatınızda hangi küçük adımda buluşabilir?`);
  }
  const zq = challenge.find((i) => i !== center);
  if (zq !== undefined && want > 2) addQ(ownQ(zq));
  const rr: string[] = [];
  for (let k = 0; k < 4; k++) for (const i of order) { const b = shared(i)[k]; if (b && !rr.includes(b)) rr.push(b); }
  for (const b of rr) { if (qs.length >= want - 1) break; addQ(dims[b]!.soru); }
  if (adviceIx !== center) addQ(ownQ(adviceIx));
  for (const b of boyutlar) addQ(dims[b]!.soru);
  for (const i of order) addQ(ownQ(i));

  // ——— 11 · Genel Özet (§16–§18) ———
  let masks: string[] | null = null;
  const genelOzet = summary();
  function summary(): { paragraflar: string[]; temelMesaj?: string } {
    const T = runeSummaryRange(n);
    const P: Array<{ req: string[]; opt: string[]; yedek?: string | undefined }> = [];
    const m = center, a = adviceIx;
    const emir = (i: number) => S[i]!.emir;
    // Soru yoksa "sorunuz" yerine açılımın amacı anılır (denetim R4)
    const baglam = E ? (sorusuz ? 'the purpose of the spread' : 'your question') : sorusuz ? 'açılımın amacı' : 'sorunuz';
    const yonNot = (i: number) => (E ? (cards[i]!.tersOlmaz
      ? `${cards[i]!.ad} reads the same either way, so it takes its meaning not from its orientation but from its position and ${baglam}.`
      : reversed[i] ? `Reading ${cards[i]!.ad} reversed may suggest that ${K.sozluk.get(cards[i]!.id)!.duz.tema} is being experienced in a more inward way for now; it may help to read this not as a warning but as an invitation to awareness.`
        : `${cards[i]!.ad} appearing upright does not on its own mean a positive outcome; its meaning is shaped by its position and ${baglam}.`)
      : cards[i]!.tersOlmaz
      ? `${cards[i]!.ad} yön bağımsız bir rune olduğundan anlamını yönden değil, konumdan ve ${sorusuz ? 'açılımın amacından' : 'sorunuzdan'} alıyor.`
      : reversed[i] ? `${cards[i]!.ad} runesinin ters okunması, ${K.sozluk.get(cards[i]!.id)!.duz.tema} temasının şimdilik daha içe dönük biçimde yaşandığını düşündürebilir; bunu bir uyarı değil, farkındalık daveti olarak okumak yararlı olabilir.`
        : `${cards[i]!.ad} runesinin düz okunması tek başına olumlu bir sonuç anlamına gelmez; anlamını konum ve ${baglam} belirler.`);
    let temel: string;
    if (single) {
      // Tek rune (kalite §12: 100–150 kelime): tema ve soruya yanıt, gölge yan, gündelik öneri; ardından temel mesaj
      P.push({ req: E ? [`For ${basMid}, ${cards[0]!.ad} brings ${S[0]!.tema} into focus.`, `Here the rune suggests that ${S[0]!.guc} may help guide you.`]
        : [`${cards[0]!.ad}, ${basMid} için ${S[0]!.tema} temasını öne çıkarıyor.`, `Bu soruda rune, ${S[0]!.guc} yönünde bir yaklaşımın yol gösterici olabileceğini düşündürüyor.`], opt: [o.K.sozluk.get(cards[0]!.id)!.modern, yonNot(0)] });
      P.push(E ? { req: [`Its shadow side may be ${riskN(0)}; noticing this may make room for ${takeFor(0)}.`], opt: [`In this reading, ${cards[0]!.ad} suggests that ${dims[dimOf(0)]!.ad} may be worth dwelling on.`] }
        : { req: [`Gölge yönü ise ${riskN(0)} olabilir; bunu fark etmek, ${acc(takeFor(0))} kolaylaştırabilir.`], opt: [`${upperFirst(dims[dimOf(0)]!.ad)} konusu, ${cards[0]!.ad} için bu okumada üzerinde durmaya değer bir başlık.`] });
      // Öneri runenin kendi boyutundan; önceki cümleye nedensel bağlanmaz (denetim R5: "Bu yüzden" gerekçesiz kalıyordu)
      // Öneri havuzu tükendiğinde dönen nötr öbek zaten "gündelik hayatınıza" der: "Gündelik hayatta" ile başlatılmaz (bulgu C)
      const r3 = takeFor(0);
      const d2 = dims[S[0]!.boyut.find((b) => b !== dimOf(0)) ?? dimOf(0)]!.ad;
      if (E) P.push({ req: [`${EN_NOTR_RE.test(r3) ? upperFirst(r3) : `In daily life, ${r3}`} may be a constructive step that the ${cards[0]!.ad} reading suggests for this period.`],
        opt: [`In the ${posMid(0)} position, ${cards[0]!.ad} suggests making ${yapici(0)} part of your everyday decisions.`, `${upperFirst(d2)} may also be worth keeping in mind in the ${cards[0]!.ad} reading.`] });
      else P.push({ req: [`${NOTR_RE.test(r3) ? upperFirst(r3) : `Gündelik hayatta ${r3}`}, ${cards[0]!.ad} okumasının bu dönem için önerdiği yapıcı bir adım olabilir.`], opt: [`${upperFirst(posMid(0))} konumunda ${cards[0]!.ad}, ${yapici(0)} ${tersMi(0) ? 'yönünü' : 'temasını'} gündelik kararlarınıza taşımayı öneriyor.`, `${upperFirst(dims[S[0]!.boyut.find((b) => b !== dimOf(0)) ?? dimOf(0)]!.ad)} ${de(dims[S[0]!.boyut.find((b) => b !== dimOf(0)) ?? dimOf(0)]!.ad)} ${cards[0]!.ad} okumasında göz önünde tutulabilecek bir başlık.`] });
      temel = E ? `${upperFirst(emir(0))}; watching out for ${riskN(0)} can make this step more balanced.` : `${upperFirst(emir(0))}; ${riskN(0)} karşısında uyanık kalmak bu adımı daha dengeli kılabilir.`;
    } else {
      // Sentez sırası (kalite §11, §13): atmosfer ve soruya yanıt → fırsatlar ve kaynaklar → dikkat edilecek konu →
      // dengeleyen rune ve ilişkiler → olası gelişim ya da öneri (pozisyon varsa) → bütün açılımın günlük hayata önerisi
      const sonucIx = firstRole('sonuc'), oneriIx = firstRole('oneri');
      const ch = [...challenge].sort((x, y) => Number(R[y] === 'zorluk') - Number(R[x] === 'zorluk') || Number(x === m) - Number(y === m));
      const z = ch[0] ?? null;
      const BAL: readonly Tur[] = ['dengeleyici', 'kosullu', 'destek', 'tamamlayici'];
      // Denge unsuru ters rune olmaz (bulgu A: "Ters Thurisaz bu noktada bir denge unsuru")
      const balP = z === null ? null : [...shown, ...pairs].find((p) => (p.i === z || p.j === z) && BAL.includes(effTur(p)) && (p.i === z ? p.j : p.i) !== m && !tersMi(p.i === z ? p.j : p.i)) ?? null;
      const bal0 = z === null ? null : balP ? (balP.i === z ? balP.j : balP.i)
        : ([...cards.keys()].find((i) => i !== z && i !== m && i !== a && R[i] === 'destek' && !tersMi(i)) ?? null);
      // Küçük açılımda öneri runesi zaten kendi paragrafında anlatılır; aynı rune art arda üç cümlede anılmaz
      const bal = n <= 3 && bal0 === a ? null : bal0;
      const sup = [...cards.keys()].filter((i) => i !== m && i !== a && i !== z && i !== bal && (R[i] === 'destek' || R[i] === 'gecmis' || R[i] === 'merkez'));
      const mentioned = new Set<number>([m]);
      const eslik = order[1] !== undefined && order[1] !== m && order[1] !== a && !sup.slice(0, n > 6 ? 5 : 3).includes(order[1]!) ? order[1]! : null;
      if (eslik !== null) mentioned.add(eslik);

      // P1: genel atmosfer, ana tema ve sorunun sembolik yanıtı
      if (E) P.push({
        req: [
          sorusuz ? `The overall atmosphere of the spread takes shape around ${S[m]!.tema}; this connects directly to the purpose of the ${acilimKok} spread.`
            : `In response to ${basMid}, the overall atmosphere of the spread takes shape around ${S[m]!.tema}.`,
          `${capTers(nm(m))} in the ${posMid(m)} position ${sorusuz ? 'guides this spread' : 'answers this question'} through ${S[m]!.guc}; ${sorusuz ? 'this direction' : 'this answer'} may become clearer especially when it comes to ${dims[dimOf(m)]!.ad}.`,
        ],
        opt: [yonNot(m), o.K.sozluk.get(cards[m]!.id)!.modern,
          ...(domAett ? [`Since ${AETT_AD[domAett]} stands out, themes of ${o.aettAlan[domAett]} can also be read as part of this atmosphere.`] : []),
          ...(eslik !== null
          ? [tersMi(eslik)
            ? `${capTers(nm(eslik))}, for its part, adds a side that needs attention to this picture from the ${posMid(eslik)} position through ${S[eslik]!.tema}.`
            : `${capTers(nm(eslik))} also accompanies this main theme from the ${posMid(eslik)} position through ${S[eslik]!.tema}.`] : [])],
      });
      else P.push({
        req: [
          sorusuz ? `Açılımın genel atmosferi ${S[m]!.tema} etrafında şekilleniyor; bu, ${acilimKok} açılımının amacıyla doğrudan ilişkili.`
            : `Açılımın genel atmosferi, ${basMid} karşısında ${S[m]!.tema} etrafında şekilleniyor.`,
          `${upperFirst(posMid(m))} konumundaki ${nm(m)}, ${sorusuz ? 'bu açılımda' : 'bu soruya'} ${/m[ae]k$/u.test(S[m]!.guc) ? acc(S[m]!.guc) : `${S[m]!.guc} temasını`} öne çıkararak ${sorusuz ? 'yol gösteriyor; bu yön' : 'yanıt veriyor; bu yanıt'} özellikle ${dims[dimOf(m)]!.ad} söz konusu olduğunda belirginleşebilir.`,
        ],
        opt: [yonNot(m), o.K.sozluk.get(cards[m]!.id)!.modern,
          ...(domAett ? [`${AETT_AD[domAett]} öne çıktığı için ${o.aettAlan[domAett]} temaları da bu atmosferin bir parçası olarak okunabilir.`] : []),
          ...(eslik !== null
          ? [tersMi(eslik)
            ? `${capTers(nm(eslik))} ise ${posMid(eslik)} konumundan bu tabloya ${S[eslik]!.tema} eğilimiyle dikkat isteyen bir yan ekliyor.`
            : `${capTers(nm(eslik))} ${de(cards[eslik]!.ad)} ${posMid(eslik)} konumundan bu ana temaya ${S[eslik]!.tema} yönüyle eşlik ediyor.`] : [])],
      });
      // P2: fırsatlar ve güçlü kaynaklar
      const p2: string[] = [], opt2: string[] = [];
      for (const [k, i] of sup.slice(0, n > 6 ? 5 : 3).entries()) {
        mentioned.add(i);
        const b = dimOf(i);
        const s = E ? (R[i] === 'gecmis'
          ? (k % 2 === 0
            ? `${capTers(nm(i))} in the ${posName(i)} position suggests that the experience of ${S[i]!.tema} you have carried into the present is shaping today’s picture.`
            : `${capTers(nm(i))}, too, shows from the ${posMid(i)} position that ${S[i]!.tema} may be an influence reaching from earlier experiences into the present.`)
          : k === 0 ? `${capTers(nm(i))} in the ${posMid(i)} position offers ${tersMi(i) ? S[i]!.guc : S[i]!.tema} as an opportunity; ${takeFor(i)} can make this opportunity concrete.`
            : k === 1 ? `${capTers(nm(i))} in the ${posName(i)} position, for its part, reminds you of your strength in ${S[i]!.guc}; it may help to apply this to ${dims[b]!.ad}.`
              : k === 2 ? (tersMi(i) ? `${capTers(nm(i))} also points to an opportunity for ${S[i]!.guc}.` : `${upperFirst(S[i]!.tema)}, which ${nm(i)} brings, is another resource you have at hand.`)
                : k === 3 ? `${capTers(nm(i))} offers an opportunity for ${S[i]!.guc} in the ${posMid(i)} position.`
                  : tersMi(i) ? `${capTers(nm(i))} also adds an opportunity for ${S[i]!.guc} to the picture.`
                    : `${capTers(nm(i))} also enriches this picture with ${S[i]!.tema}.`)
          : R[i] === 'gecmis'
          ? (k % 2 === 0
            ? `${posName(i)} konumundaki ${nm(i)}, bugüne taşıdığınız ${S[i]!.tema} deneyiminin bugünkü tabloyu biçimlendirdiğini düşündürüyor.`
            : `${capTers(nm(i))} ${de(cards[i]!.ad)} ${posMid(i)} konumundan, ${S[i]!.tema} temasının önceki deneyimlerden bugüne uzanan bir etki olabileceğini gösteriyor.`)
          // Bulgu A: ters runenin gölge teması imkân ya da kaynak olarak sunulmaz; yapıcı karşılığı (guc) anılır
          : k === 0 ? `${capTers(nm(i))}, ${posMid(i)} konumundan ${tersMi(i) ? acc(S[i]!.guc) : `${S[i]!.tema} temasını`} bir imkân olarak öne çıkarıyor; ${takeFor(i)}, bu imkânı somutlaştırabilir.` // R5: runenin kendi boyutundan
            : k === 1 ? `${posName(i)} konumundaki ${nm(i)} ise ${S[i]!.guc} yönündeki gücünüzü hatırlatıyor; bunu ${dims[b]!.ad} konusunda değerlendirmek yararlı olabilir.`
              : k === 2 ? (tersMi(i) ? `${capTers(nm(i))} ${de(cards[i]!.ad)} ${S[i]!.guc} yönünde bir imkânı hatırlatıyor.` : `Elinizdeki kaynaklardan biri de ${nm(i)} runesinin getirdiği ${S[i]!.tema}.`)
                : k === 3 ? `${capTers(nm(i))}, ${posMid(i)} konumunda ${S[i]!.guc} yönünde bir imkân sunuyor.`
                  : tersMi(i) ? `${capTers(nm(i))} ${de(cards[i]!.ad)} ${S[i]!.guc} yönünde bir imkânı tabloya katıyor.`
                    : `${capTers(nm(i))} ${de(cards[i]!.ad)} ${S[i]!.tema} temasıyla bu tabloyu zenginleştiriyor.`;
        (k < 2 ? p2 : opt2).push(s);
      }
      if (p2.length) P.push({ req: p2, opt: opt2 });
      // P3: dikkat edilmesi gereken temel konu
      if (z !== null) {
        mentioned.add(z);
        const p3 = E ? [
          z === m
            ? `The core issue the spread draws attention to lies in the shadow side of the same rune: ${riskN(m)}.`
            : `The core issue the spread draws attention to is the shadow side of ${S[z]!.tema}, seen in ${nm(z)}: ${riskN(z)}.`,
          `Noticing this side of ${S[z]!.tema} may make room for ${takeFor(z)}.`,
        ] : [
          z === m
            ? `Açılımın dikkat çektiği temel konu, aynı runenin gölge yanında saklı: ${riskN(m)}.`
            : `Açılımın dikkat çektiği temel konu, ${nm(z)} runesinde görünen ${S[z]!.tema} temasının gölge yanı: ${riskN(z)}.`,
          `${upperFirst(S[z]!.tema)} temasının bu yanını fark ettiğinizde ${takeFor(z)} kolaylaşabilir.`,
        ];
        const opt3 = ch[1] !== undefined && E ? [`${nm(ch[1])}, too, may have a shadow side worth dwelling on: ${riskN(ch[1])}.`] : ch[1] !== undefined ? [`${capTers(nm(ch[1]))} için de ${riskN(ch[1])} üzerinde durulmaya değer bir gölge yön olabilir.`] : [];
        if (ch[1] !== undefined) mentioned.add(ch[1]);
        if (ch[2] !== undefined) { opt3.push(E ? `There is also a shadow worth noticing on the side of ${nm(ch[2])}: ${riskN(ch[2])}.` : `${capTers(nm(ch[2]))} tarafında da fark edilmesi yararlı bir gölge var: ${riskN(ch[2])}.`); mentioned.add(ch[2]); }
        // Gölge ifadesi sayfadaki dikkat bölümüyle kopya sayılıp düşerse paragraf kaybolmasın (R3 ile "geride bırakılacaklar"
        // pozisyonları da bu paragrafa girer): gölge öbeğini tekrar etmeyen yedek cümle
        // (tema ve pozisyon öbeği birlikte kullanılmaz: pozisyon bölümündeki cümlelerle sekiz sözcüklük kopya oluşturur)
        const yedek3 = E ? `In this spread, the challenging side that ${nm(z)} points to shows itself in the ${posMid(z)} position; noticing it may help you carry the rest of the process more lightly.` : `Bu açılımda ${nm(z)} runesinin işaret ettiği zorlayıcı yan, ${posMid(z)} konumunda kendini gösteriyor; onu fark etmek, sürecin geri kalanını daha hafif taşımanıza yardım edebilir.`;
        P.push({ req: p3, opt: opt3, yedek: yedek3 });
      } else {
        P.push({ req: [E ? `There is no challenging position or reversed rune in this spread; even so, ${riskN(m)} may be a shadow side of ${nm(m)} worth dwelling on.` : `Açılımda zorlayan bir konum ya da ters rune bulunmuyor; yine de ${nm(m)} için ${riskN(m)} üzerinde durulmaya değer bir gölge yön olabilir.`], opt: [] });
      }
      // P4: destekleyici ve zorlayıcı temaların dengelenmesi, runeler arası ilişkiler
      const p4: string[] = [], opt4: string[] = [];
      if (z !== null && bal !== null) {
        mentioned.add(bal);
        if (E) p4.push(`${capTers(nm(bal))} stands out here as an element of balance; ${S[bal]!.tema} can ${fillT(pick(EN_DENGE_YON), { z: S[z]!.tema })}.`);
        else p4.push(`${capTers(nm(bal))} bu noktada bir denge unsuru olarak öne çıkıyor; ${S[bal]!.tema}, ${S[z]!.tema} temasını ${pick(DENGE_YON)}.`);
        if (balP && effTur(balP) === 'kosullu') p4.push(E ? `This balance may be easier to strike once ${riskN(z)} is noticed.` : `Bu denge, ${riskN(z)} fark edildiğinde daha kolay kurulabilir.`);
      }
      // Aynı ifadeli iki ilişki özette bir kez anılır
      const rel = shown.filter((p, k) => p !== balP && shown.findIndex((q) => q.ifade === p.ifade) === k);
      for (const [k, p] of rel.slice(0, n > 6 ? 5 : 3).entries()) {
        const t = effTur(p);
        const s = E ? (t === 'kosullu'
          ? `The conditional relationship between ${nm(p.i)} and ${nm(p.j)} brings up the idea of ${p.ifade}.`
          : k === 0 ? `Looking at the relationships between the runes, ${nm(p.i)} and ${nm(p.j)} together bring forward the idea of ${p.ifade}.`
            : k === 1 ? `${capTers(nm(p.i))} and ${nm(p.j)}, for their part, connect through ${p.ifade}.`
              : k === 2 ? `The bond between ${nm(p.i)} and ${nm(p.j)} also supports the idea of ${p.ifade}.`
                : `Another relationship forms between ${nm(p.i)} and ${nm(p.j)}, carrying the idea of ${p.ifade}.`)
          : t === 'kosullu'
          ? `${capTers(nm(p.i))} ile ${nm(p.j)} arasındaki koşula bağlı ilişki, ${p.ifade} fikrini gündeme getiriyor.`
          : k === 0 ? `Runeler arasındaki ilişkilere bakıldığında ${nm(p.i)} ile ${nm(p.j)} birlikte, ${p.ifade} fikrini öne çıkarıyor.`
            : k === 1 ? `${capTers(nm(p.i))} ve ${nm(p.j)} ise ${p.ifade} yönünde birbirine bağlanıyor.`
              : k === 2 ? `${capTers(nm(p.i))} ile ${nm(p.j)} arasındaki bağ da ${p.ifade} düşüncesini destekliyor.`
                : `Bir başka ilişki ${nm(p.i)} ile ${nm(p.j)} arasında kuruluyor ve ${p.ifade} fikrini taşıyor.`;
        (p4.length < 2 ? p4 : opt4).push(s);
        mentioned.add(p.i); mentioned.add(p.j);
      }
      // Merkez ve öneri aynı runeyse ikinci pencere önem sırasındaki öteki rune (aynı rune iki kez anılmaz)
      const b2 = a !== m ? a : (order.find((i) => i !== m) ?? m);
      const pencere = E ? `${b2 !== m ? `${capTers(nm(m))} and ${nm(b2)}` : capTers(nm(m))} can be read as ${b2 !== m ? 'two windows' : 'a window'} looking at ${sorusuz ? 'the purpose of the spread' : 'your question'} from different directions.` : `${b2 !== m ? `${capTers(nm(m))} ve ${nm(b2)}` : capTers(nm(m))}, ${sorusuz ? 'açılımın amacına' : 'sorunuza'} farklı yönlerden bakan ${b2 !== m ? 'iki pencere' : 'bir pencere'} gibi okunabilir.`;
      if (!p4.length) p4.push(E ? `Although there is no direct symbolic rule between them, ${pencere.replace(/^Reversed /u, 'reversed ')}` : `Aralarında doğrudan bir sembolik kural bulunmasa da ${lowerFirst(pencere)}`);
      // Kopya denetimi ilişki cümlelerini düşürürse paragraf kaybolmasın diye son yedek (sayfada geçmeyen cümle)
      const yedek4 = b2 !== m ? pencere : undefined;
      P.push({ req: p4, opt: opt4, yedek: yedek4 });
      const p4Ix = P.length - 1;
      // P5: olası gelişim yönü (pozisyon varsa) ya da öneri pozisyonu
      const s5 = sonucIx >= 0 && sonucIx !== m ? sonucIx : oneriIx >= 0 && oneriIx !== m ? oneriIx : -1;
      const s5b = s5 >= 0 && R[s5] === 'sonuc' && oneriIx >= 0 && oneriIx !== m && oneriIx !== s5 ? oneriIx : -1;
      if (s5 >= 0) {
        mentioned.add(s5);
        if (s5b >= 0) mentioned.add(s5b);
        // Öneriler o runenin kendi boyutundan (R5); "denemeyi deneyebilirsiniz" yinelemesi olmasın diye fiil kalıbı kullanılmaz (R8)
        const t5 = tersMi(s5);
        const yon5 = s5b >= 0 && E ? `${capTers(nm(s5b))} in the ${posName(s5b)} position suggests that ${t5 ? `this tendency can be balanced through ${S[s5b]!.guc}` : `this direction can be reached through ${S[s5b]!.guc}`}.` : s5b >= 0 ? `${posName(s5b)} konumundaki ${nm(s5b)}, ${t5 ? `bu eğilimin ${S[s5b]!.guc} yoluyla dengelenebileceğini` : `bu yöne ${S[s5b]!.guc} yoluyla ulaşılabileceğini`} düşündürüyor.` : null;
        // Bulgu A ve B: ters runenin gölge teması "desteklenecek yön" ya da "yol" olarak sunulmaz; "olası gelişim yönü" yalnız
        // geleceğe dönük sonuç pozisyonlarında kullanılır
        if (E) P.push(R[s5] === 'sonuc'
          ? { req: [GELISIM_POZ.has(o.positions[s5]!)
            ? (t5
              ? `${capTers(nm(s5))}, for its part, suggests that ${S[s5]!.tema} may become more pronounced as the process develops; this is not a fixed outcome but a possibility that can change with your current attitudes.`
              : `${capTers(nm(s5))}, for its part, represents the possible direction of the process. The process may move toward ${S[s5]!.tema}; this is not a fixed outcome but a possibility your current attitudes point to.`)
            : (t5
              ? `${capTers(nm(s5))} in the ${posName(s5)} position, for its part, shows that ${S[s5]!.tema} calls for attention across the whole picture; this is not a fixed outcome but a situation that can change as it is noticed.`
              : `${capTers(nm(s5))} in the ${posName(s5)} position, for its part, brings ${S[s5]!.tema} forward across the whole picture; this is not a fixed outcome but a direction your current attitudes point to.`)], opt: [
            ...(yon5 ? [yon5] : []),
            t5 ? `${upperFirst(takeFor(s5))} may be one way to soften this tendency.` : `${upperFirst(takeFor(s5))} may be one way to support ${S[s5]!.tema}.`] }
          : { req: [t5
            ? `${capTers(nm(s5))} in the ${posName(s5)} position, for its part, shows that the way forward may lie in ${S[s5]!.guc}.`
            : `${capTers(nm(s5))} in the ${posName(s5)} position, for its part, shows that the way forward may open through ${S[s5]!.tema}.`], opt: [`${upperFirst(takeFor(s5))} may be one way to bring the advice of ${nm(s5)} into daily life.`] });
        else P.push(R[s5] === 'sonuc'
          ? { req: [GELISIM_POZ.has(o.positions[s5]!)
            ? (t5
              ? `${capTers(nm(s5))} ise sürecin olası gelişiminde ${S[s5]!.tema} eğiliminin belirginleşebileceğini düşündürüyor; bu belirlenmiş bir sonuç değil, bugünkü tutumlarınızla değişebilecek bir olasılık.`
              : `${capTers(nm(s5))} ise sürecin olası gelişim yönünü temsil ediyor. Süreç ${S[s5]!.tema} yönünde ilerleyebilir; bu belirlenmiş bir sonuç değil, bugünkü tutumlarınızın işaret ettiği bir olasılık.`)
            : (t5
              ? `${posName(s5)} konumundaki ${nm(s5)} ise tablonun bütününde ${S[s5]!.tema} eğiliminin dikkat istediğini gösteriyor; bu belirlenmiş bir sonuç değil, fark edildikçe değişebilecek bir durum.`
              : `${posName(s5)} konumundaki ${nm(s5)} ise tablonun bütününde ${S[s5]!.tema} temasını öne çıkarıyor; bu belirlenmiş bir sonuç değil, bugünkü tutumlarınızın işaret ettiği bir yön.`)], opt: [
            ...(yon5 ? [yon5] : []),
            t5 ? `${upperFirst(takeFor(s5))}, bu eğilimi yumuşatmanın bir yolu olabilir.` : `${upperFirst(takeFor(s5))}, ${S[s5]!.tema} yönünü desteklemenin bir yolu olabilir.`] }
          : { req: [t5
            ? `${posName(s5)} konumundaki ${nm(s5)} ise yolun ${S[s5]!.guc.replace(/m([ae])k$/u, (_m, v: string) => `m${v}kt${v}n`)} geçebileceğini gösteriyor.`
            : `${posName(s5)} konumundaki ${nm(s5)} ise yolun ${S[s5]!.tema} üzerinden açılabileceğini gösteriyor.`], opt: [`${upperFirst(takeFor(s5))}, ${nm(s5)} runesinin önerisini gündelik hayata taşımanın bir yolu olabilir.`] });
      }
      // Anılmayan runeler bütünlük için seçmeli cümle olarak (kalite §5: hiçbir rune dışarıda kalmaz)
      for (const i of cards.keys()) if (!mentioned.has(i)) P[p4Ix]!.opt.push(E ? `${capTers(nm(i))} in the ${posMid(i)} position ${pick(EN_TABLO_SON)} through ${S[i]!.tema}.` : `${capTers(nm(i))} ${de(cards[i]!.ad)} ${posMid(i)} konumunda ${S[i]!.tema} yönüyle tabloya ${pick(TABLO_SON)}`);
      // P6: bütün açılımın sentezi ve gündelik öneriler
      // İlk öneri yalnız merkez ve öneri runelerinin kendi boyutlarından (R5: iki runeye bağlanan öneri onlardan gelir);
      // ötekiler runelerin boyutlarından. İskelet açılıma göre çeşitlenir (R7).
      // Sentezde anılan iki rune: merkez ve öneri; aynıysa ("Eihwaz ile Eihwaz" hatası) önem sırasındaki öteki rune
      const ma = [...new Set([...shared(m), ...shared(b2), ...S[m]!.boyut, ...S[b2]!.boyut])].map((b) => dims[b]!.oneri).filter((x) => !echoesRisk(x));
      // İkinci ve üçüncü öneri öteki runelerin kendi boyutlarından, önem sırasıyla (soru boyutu her çekilişte aynı öneriyi
      // öne almasın; tekrar oranı G-3)
      const otherDims = order.filter((i) => i !== m && i !== b2).flatMap((i) => S[i]!.boyut).map((b) => dims[b]!.oneri);
      // İlk öneri iki runeye bağlanacaksa yalnız onların boyutlarından gelir; yedeğe düşmez (ters inceleme İ1). Onların
      // önerileri tükendiyse öneri öteki runelerden alınır ve rune adı geçmeyen iskelet kullanılır.
      const r0own = ma.find((x) => !usedRec.has(x)) ?? null;
      if (r0own) usedRec.add(r0own);
      const recs = [r0own ?? take(...otherDims), take(...otherDims), take(...otherDims)];
      const sv = { N: (E ? EN_N_AD : N_AD)[n] ?? String(n), A: nm(m), B: nm(b2), r0: recs[0]!, r1: recs[1]!, R1: upperFirst(recs[1]!), da1: de(recs[1]!), r2: recs[2]!, R2: upperFirst(recs[2]!), da2: de(recs[2]!), temaA: yapici(a) };
      // Öneri havuzu tükenince dönen nötr ifade sentezde tekrar edilmez: ikinci cümle ve kapanış cümlesi o durumda düşer
      const notr = (x: string) => (E ? EN_NOTR_RE : NOTR_RE).test(x);
      const bas6 = capTers(fillT(pick(E ? (r0own ? EN_SENTEZ_BAS : EN_SENTEZ_BAS_ADSIZ) : r0own ? SENTEZ_BAS : SENTEZ_BAS_ADSIZ), sv)).split(/(?<=[.!?])\s+/);
      P.push({
        // Şablon iki cümledir; cümleler ayrı öğe olarak verilir (smooth() art arda aynı yüklemi cümle düzeyinde düzeltir)
        req: notr(recs[1]!) ? bas6.slice(0, 1) : bas6,
        opt: [
          ...(n >= 6 && mainGroup?.primary?.length && E ? [`Brought out by ${joinTr(mainGroup.primary.slice(0, 2).map(nm))}, ${mainGroup.ad} can be read as the common thread of the ${EN_N_AD[n] ?? String(n)} runes.`] : []),
          ...(n >= 6 && mainGroup?.primary?.length && !E ? [`${upperFirst(joinTr(mainGroup.primary.slice(0, 2).map(nm)))} ile belirginleşen ${mainGroup.ad} teması, ${lowerFirst(N_AD[n] ?? String(n))} runenin ortak çizgisi gibi okunabilir.`] : []),
          ...(notr(recs[2]!) || notr(recs[1]!) ? [] : [fillT(pick(E ? EN_SENTEZ_SON : SENTEZ_SON), sv)]),
          ...(n >= 4 && b2 !== m && E ? [`Since ${yapici(m)} and ${yapici(b2)} are the two most prominent directions in this spread, it may help to choose which one to prioritize in this period.`] : []),
          ...(n >= 4 && b2 !== m && !E ? [`${upperFirst(yapici(m))} ile ${yapici(b2)} bu açılımın en belirgin iki yönü olduğundan, bu dönemde önceliği hangisine vereceğinizi seçmek yararlı olabilir.`] : []),
        ],
      });
      // Küçük açılımlarda (3 rune ve altı) olası gelişim cümlesi ilişkiler paragrafına katılır (paragraf dengesi)
      if (n <= 3 && P.length > 5 && s5 >= 0) { const g = P.splice(P.length - 2, 1)[0]!; P[p4Ix]!.req.push(...g.req); P[p4Ix]!.opt.push(...g.opt); }
      // Temel mesaj (kalite §14): bir–iki cümle; runelerin emir kipindeki önerilerinden, açılıma özgü
      const x = [bal, ...sup, ...order].find((i) => i !== null && i !== m && i !== a && i !== z) ?? null;
      const head = x !== null && x !== undefined ? `${upperFirst(emir(m))}, ${emir(x)}` : upperFirst(emir(m));
      if (E) {
        const items = [emir(m), ...(x !== null && x !== undefined ? [emir(x)] : [])];
        temel = a === m ? `${upperFirst(listEn(items))}.`
          : z !== null && z !== a && z !== m ? `${upperFirst(listEn(items))}; instead of ${S[z]!.risk}, ${emir(a)}.`
            : `${upperFirst(listEn([...items, emir(a)]))}.`;
        if (wc(temel) < 12) temel += ` ${mesajAd} may rest on firmer ground through these steps.`;
      } else {
      temel = a === m ? `${head}.`
        : z !== null && z !== a && z !== m ? `${head} ve ${S[z]!.risk} yerine ${emir(a)}.`
          : `${head} ve ${emir(a)}.`;
      if (wc(temel) < 12) temel += ` ${mesajAd}, bu adımlarla daha sağlam bir zemine oturabilir.`;
      }
    }
    // Uzunluk: önce zorunlu cümleler; hedefe kadar seçmeli cümleler sırayla eklenir, üst sınır aşılmaz (temel mesaj dahil)
    const grams = pageGrams();
    const copy = (t: string) => { const w = normW(t); for (let i = 0; i + 8 <= w.length; i++) if (grams.has(w.slice(i, i + 8).join(' '))) return true; return false; };
    for (const [k, p] of P.entries()) {
      p.opt = p.opt.filter((x) => !copy(x));
      // İlk paragrafın soruya yanıt veren iki cümlesi korunur; bir paragrafın ilk zorunlu cümlesi düşerse ona bağlı
      // ikinci cümle de düşer (yarım kalan anlatım olmaz)
      const keep = p.req.filter((x, j) => (k === 0 && j <= 1) || !copy(x));
      const lostHead = k > 0 && p.req.length > 1 && keep[0] !== p.req[0];
      p.req = lostHead ? [] : keep;
      // Yedek cümle yalnız paragrafın bütün cümleleri düştüğünde kullanılır (uzunluk doldurmak için eklenmez)
      if (!p.req.length) p.req = p.yedek && !copy(p.yedek) ? [p.yedek] : p.opt.length ? [p.opt.shift()!] : [];
    }
    const out = P.map((p) => [...p.req]);
    const tw = wc(temel);
    const total = () => wc(out.flat().join(' ')) + tw;
    for (const [k, p] of P.entries()) if (out[k]!.length < 2 && p.opt[0] && total() + wc(p.opt[0]) <= T.max) { out[k]!.push(p.opt[0]); p.opt.shift(); }
    for (let round = 0; round < 8 && total() < T.min; round++) {
      for (const [k, p] of P.entries()) {
        const e = p.opt[round];
        if (e && total() < T.min && total() + wc(e) <= T.max) out[k]!.push(e);
      }
    }
    // Kopya denetiminde bütün cümleleri düşen paragraf gösterilmez
    const outs = out.filter((ss) => ss.length);
    smooth(outs);
    return { paragraflar: outs.map((ss) => capTers(ss.join(' '))), temelMesaj: capTers(temel) };
  }
  /** Sayfadaki bütün metinlerin (rune yorumları, bölümler, sorular, kültürel not) 8 sözcüklük dizileri. */
  /** Kopya karşılaştırması için sözcük dizisi (bazı bilgi tabanı öbekleri tek simgeye indirgenir; aşağıya bakın). */
  function normW(t: string): string[] {
    // Yalnız emir kipindeki öneriler ve okuma içinde bir kez kullanılan öneri öbekleri maskelenir; tema, destek, gölge ve
    // etkileşim ifadeleri maskelenmez (rune adlarıyla birlikte sayfadaki cümleleri tekrar edebilirler)
    masks ??= [...new Set([...S.flatMap((s) => [s.emir]), ...Object.values(dims).map((d) => d.oneri)])]
      .map((x) => lc(x)).sort((a, b) => b.length - a.length);
    let low = lc(t);
    for (const m of masks) low = low.split(m).join(' ◆ ');
    return low.replace(/[’'"“”«».,;:!?…()\-–—]/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  }
  function pageGrams(): Set<string> {
    const g = new Set<string>();
    const texts = [...kartMetinleri, ...once.map((x) => x.metin), ...sonra.map((x) => x.metin), ...qs, ...(single && cards[0]!.kultur ? [cards[0]!.kultur] : [])];
    for (const t of texts) for (const s of t.split(/(?<=[.!?])\s+/)) { const w = normW(s); for (let i = 0; i + 8 <= w.length; i++) g.add(w.slice(i, i + 8).join(' ')); }
    return g;
  }
  /**
   * Art arda iki cümle aynı sözcükle başlamaz ya da aynı yüklemle bitmez (tarot yeniden yapılandırma §20 ile aynı kural):
   * ikinci cümleye bağlaç eklenir, yüklem eş anlamlısıyla değiştirilir.
   */
  function smooth(ps: string[][]) {
    const first = (t: string) => lc(t.match(/\p{L}+/u)?.[0] ?? '');
    const last = (t: string) => lc(t.match(/(\p{L}+)[^\p{L}]*$/u)?.[1] ?? '');
    const ALT: Record<string, string> = {
      düşündürüyor: 'akla getiriyor', 'çıkarıyor': 'belirginleştiriyor', gösteriyor: 'ortaya koyuyor', simgeliyor: 'yansıtıyor',
      çekiyor: 'işaret ediyor', taşıyor: 'barındırıyor', sunuyor: 'veriyor', kolaylaştırabilir: 'destekleyebilir', destekleyebilir: 'besleyebilir',
      dönüştürebilir: 'taşıyabilir', öneriyor: 'hatırlatıyor', ekliyor: 'katıyor', katıyor: 'ekliyor', taşıyabilir: 'yansıtabilir', getiriyor: 'taşıyor', hatırlatıyor: 'anımsatıyor', dokunuyor: 'değiyor', tamamlıyor: 'bütünlüyor', veriyor: 'sağlıyor', görülebilir: 'düşünülebilir', başlık: 'konu',
    };
    const CONN = ['Öte yandan', 'Bunun yanında', 'Aynı zamanda'];
    const names = [...cards.map((c) => c.ad), ...[...keepCase].map((p) => o.lib.positions[p]?.ad ?? '')].filter(Boolean);
    const proper = (t: string) => names.some((x) => t.startsWith(x));
    let prev = '';
    let k = 0;
    for (const p of ps) for (let j = 0; j < p.length; j++) {
      let t = p[j]!;
      // İngilizce: art arda aynı sözcükle başlayan cümlelere bağlaç eklenir (işlev sözcükleri hariç); yüklem eş anlamlısı yoktur
      if (E) {
        if (prev && first(t) === first(prev) && !/^(the|this|in|it|a|an|for|your|and|as|when)$/u.test(first(t))) t = `${EN_SMOOTH_CONN[k++ % EN_SMOOTH_CONN.length]} ${proper(t) ? t : t.startsWith('Reversed ') ? `reversed ${t.slice(9)}` : lowerFirst(t)}`;
        p[j] = t;
        prev = t;
        continue;
      }
      if (prev && first(t) === first(prev) && !/^(olabilir|edebilir)$/u.test(first(t))) t = `${CONN[k++ % CONN.length]} ${t.startsWith('Ters ') || proper(t) ? t : lowerFirst(t)}`.replace(/ Ters /u, ' ters ');
      const l = last(t);
      if (prev && l === last(prev) && ALT[l] && !/^(olabilir|edebilir|ediyor)$/u.test(l)) t = t.replace(new RegExp(`${l}([^\\p{L}]*)$`, 'u'), `${ALT[l]}$1`);
      p[j] = t;
      prev = t;
    }
  }

  // ——— Tema etiketi çeşitlemesi (rune denetimi 06.12.2026, bulgu D: "iletişimde tıkanma" bir okumada 8 kez geçiyordu) ———
  // Okuma sırasıyla (rune yorumları, bölümler, sorular, Genel Özet) bir temanın her ikinci anılışı sözlükteki eş anlamlı adıyla
  // yazılır. Yalnız küçük harfle geçen etiket değişir; cümle başındaki ve başlıklardaki ad korunur.
  const sorular = qs.slice(0, want);
  {
    const labels = [...new Map(cards.map((_, i) => [S[i]!.tema, S[i]!.temaAlt] as const)).entries()].sort((a, b) => b[0].length - a[0].length);
    const seen = new Map<string, number>();
    // Etiketler düz sözcük öbekleridir (sözlük şeması); yine de düzenli ifade karakterleri kaçırılır
    const re = new RegExp(labels.map(([t]) => t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|'), 'gu');
    const alt = new Map(labels);
    // Tema grubu adları ("sabır ve bilinçli duraklama") korunur: içlerindeki rune teması değiştirilmez ve sayılmaz. Adı bir
    // rune temasıyla aynı olan grup ("değişen koşullara uyum") korunmaz; orada eş anlamlı ad da doğru okunur.
    // Etkileşim ifadeleri de korunur: içlerinde bir tema adı geçebilir ("köklere bağlı kalırken değişen koşullara uyum sağlamak")
    const ifadeler = K.etkilesim.kurallar.map((x) => x.ifade).filter((x) => labels.some(([t]) => x.includes(t) && x !== t));
    const grupAd = [...new Set([...K.etkilesim.temaGruplari.filter((g) => !alt.has(g.ad)).map((g) => g.ad), ...ifadeler].flatMap((x) => [x, upperFirst(x)]))].sort((a, b) => b.length - a.length);
    const grupRe = new RegExp(`(${grupAd.map((x) => x.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')})`, 'u');
    const varyPart = (t: string) => t.replace(re, (m) => { const k = seen.get(m) ?? 0; seen.set(m, k + 1); return k % 2 === 1 ? alt.get(m)! : m; });
    const vary = (t: string) => (labels.length ? t.split(grupRe).map((x, k) => (k % 2 === 1 ? x : varyPart(x))).join('') : t);
    kartMetinleri.forEach((t, i) => { kartMetinleri[i] = vary(t); });
    for (const x of [...once, ...sonra]) x.metin = vary(x.metin);
    sorular.forEach((t, i) => { sorular[i] = vary(t); });
    genelOzet.paragraflar = genelOzet.paragraflar.map(vary);
    if (genelOzet.temelMesaj) genelOzet.temelMesaj = vary(genelOzet.temelMesaj);
  }
  return { kartMetinleri, cerceveEk, once, sonra, sorular, genelOzet };
}
