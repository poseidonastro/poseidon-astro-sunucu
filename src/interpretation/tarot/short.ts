import { isEn } from '../../i18n/locale.ts';
import type { QuestionAnalysis } from '../nlu/analyze.ts';
import { labelEn, low1En, lowerL, up1En } from './en-text.ts';
import * as EN from './short-en.ts';

/**
 * Kısa okuma (kullanıcı kararı 06.12.2026: "okumaların uzun olmasını istemiyorum … danışan ne okuduğunu ve sorunun cevabını
 * alabilsin"). Ana metin önce soruyu cevaplar: kısa cevap (2–3 cümle) → kart başına 2–3 cümle → bütünleştirici paragraf
 * (2–4 cümle) → 1–2 öneri → tek satır çekince. Ayrıntılı okuma `ayrinti` alanında durur.
 *
 * Kurallar: olasılık dili (tarih, süre, kesin hüküm yok); soru metni kopyalanmaz (konu analizden gelen isim öbeğidir);
 * kart adlarına ek getirilmez (ad + "ile", "ise" biçimleri); çekince yalnız kapanış satırındadır.
 */

/** Kartın kısa cevaptaki rolü için özet bilgisi. */
export type ShortCard = {
  readonly ad: string;
  readonly ters: boolean;
  /** Kartın bu yöndeki ilk anahtar niteliği (küçük harf), ör. "bereket". */
  readonly key: string;
  /** Destekleyici (+1) ile zorlayıcı (−1) arası ton. */
  readonly ton: number;
  /** Ters kart destek rolünde anıldığında kullanılan yapıcı karşılık (düz anlamına duyulan ihtiyaç). */
  readonly keyPos?: string;
  /** Zaman sıralı açılımda gelecek/sonuç konumu (kısa cevapta ağırlığı fazla). */
  readonly gelecek: boolean;
  /** Ağır temalı kart (Kule, Ölüm, Hagalaz …): yönü ne olursa olsun destek rolüne seçilmez (denetçi b239d04). */
  readonly agir?: boolean;
  /** Ters gelişi iyileşme okunan kart: engel (dikkat) rolüne seçilmez. */
  readonly olumluTers?: boolean;
};

export type Tone = 'destek' | 'kosul' | 'temkin';
type Mode = 'evet' | 'karar' | 'zaman' | 'zihin' | 'nasil' | 'genel';

const label = (c: ShortCard) => (isEn() ? labelEn(c.ad, c.ters) : c.ters ? `ters ${c.ad}` : c.ad);
const Label = (c: ShortCard) => (isEn() ? labelEn(c.ad, c.ters) : c.ters ? `Ters ${c.ad}` : c.ad);
const upper1 = (t: string) => (isEn() ? up1En(t) : t.charAt(0).toLocaleUpperCase('tr') + t.slice(1));
/** İngilizce artikel düzeltmesi: "the the need for …", "the a postponed step" → tek artikel (anahtar nitelik kendi artikelini taşıyabilir). */
const artEn = (t: string) => (isEn() ? t.replace(/\b([Tt])he (?:the|a|an) /g, '$1he ').replace(/\b([Tt])he theme of the need for /g, '$1he need for ') : t);

/** Ağırlıklı ortalama ton: gelecek konumu 1,5 kat. Eşikler 3 kartlık çekilişlerde yaklaşık %40 / %40 / %20 dağılım verir. */
export function toneOf(cards: readonly ShortCard[]): Tone {
  let s = 0, w = 0;
  for (const c of cards) { const k = c.gelecek ? 1.5 : 1; s += c.ton * k; w += k; }
  const m = w ? s / w : 0;
  // Açıkça zorlayıcı bir kart varken açılış "destekleyici / umut verici" olmaz (rakip kıyası 2. tur, bulgu 1: Kule, Kupa Beşlisi)
  // Çok kartlıda dikkat kartı (ton < 0,3: rolesOf ile aynı eşik) varsa da açılış koşullu kalır (Kupa Beşlisi + "olumlu eğilim" çelişkisi)
  if (m >= 0.45) return cards.some((c) => c.ton <= 0.05 || (cards.length > 1 && c.ton < 0.3)) ? 'kosul' : 'destek';
  return m <= 0.05 ? 'temkin' : 'kosul';
}

function modeOf(a: QuestionAnalysis): Mode {
  if (a.zamanSorusu) return 'zaman';
  if (a.reframe === 'zihin') return 'zihin';
  if (a.type === 'karar') return 'karar';
  if (a.type === 'evet-hayir-gelecek' || a.reframe === 'kehanet') return 'evet';
  if (a.type === 'degerlendirme') return 'nasil';
  return 'genel';
}

/** Kısa cevabın destek ve dikkat kartları: en yüksek ve en düşük tonlu kart (eşitlikte gelecek konumu, sonra sıra). */
export function rolesOf(cards: readonly ShortCard[]): { pos: ShortCard; neg: ShortCard | null } {
  const ix = cards.map((c, i) => ({ c, i }));
  // Ağır kart destek rolüne ("bu ağırlığı taşımanıza yardım edebilir") seçilmez; bütün kartlar ağırsa en yüksek tonlu kalır
  const light = ix.filter((x) => !x.c.agir);
  const pos = [...(light.length ? light : ix)].sort((x, y) => y.c.ton - x.c.ton || Number(y.c.gelecek) - Number(x.c.gelecek) || x.i - y.i)[0]!.c;
  const negPool = ix.filter((x) => !x.c.olumluTers);
  const negC = [...(negPool.length ? negPool : ix)].sort((x, y) => x.c.ton - y.c.ton || Number(y.c.gelecek) - Number(x.c.gelecek) || x.i - y.i)[0]!.c;
  const neg = negC !== pos && !negC.olumluTers && negC.ton < 0.3 && negC.key !== pos.key ? negC : null;
  return { pos, neg };
}

type V = { t: string; p: ShortCard; n: ShortCard | null };
/** İngilizce: çoğul anahtarlı öbek ("the misunderstandings that X brings stands out") tekil "the theme of …" öbeğine döner (özne-yüklem uyumu). */
const PLURAL_EN = (k: string | undefined) => !!k && /[a-z]s$/u.test(k) && !/(ss|ness|is|us|ics|ous)$/u.test(k) && !/^the need for /u.test(k);
const pluralFix = (tpl: string, v: V) => (!isEn() ? tpl : tpl
  .replace(/\b(the|The) \{pk\} that/gu, (m, t: string) => (PLURAL_EN(v.p === v.n ? v.p.key : v.p.keyPos ?? v.p.key) ? `${t} theme of {pk} that` : m))
  .replace(/\b(the|The) \{nk\} that/gu, (m, t: string) => (PLURAL_EN(v.n?.key) ? `${t} theme of {nk} that` : m)));
const fillT = (tpl0: string, v: V) => { const tpl = pluralFix(tpl0, v); return topicCommaEn(v.t, artEn(tpl
  .replace(/\{topic\}/g, v.t).replace(/\{Topic\}/g, upper1(v.t))
  .replace(/\{p\}/g, label(v.p)).replace(/\{P\}/g, Label(v.p)).replace(/\{pk\}/g, v.p === v.n ? v.p.key : v.p.keyPos ?? v.p.key)
  .replace(/\{Pk\}/g, upper1(v.p === v.n ? v.p.key : v.p.keyPos ?? v.p.key))
  .replace(/\{n\}/g, v.n ? label(v.n) : '').replace(/\{N\}/g, v.n ? Label(v.n) : '').replace(/\{nk\}/g, v.n?.key ?? ''))); };
/** İngilizce: alt odaklı konu öbeği ("your work life, especially your wish for change") cümle içinde virgülle kapanır. */
const topicCommaEn = (t: string, s: string) => (isEn() && t.includes(EN.ODAK_SEP) ? s.split(`${t} `).join(`${t}, `) : s);

/**
 * Kısa cevap şablonları: [ilk cümle çeşitleri, dikkat kartı cümlesi çeşitleri (dikkat kartı yoksa yok), kapanış cümlesi çeşitleri].
 * İlk cümle her zaman konuyu anar (cevap ilk paragrafta, konu bağlantısı).
 */
const A_TR: Record<Exclude<Mode, 'zaman' | 'zihin'>, Record<Tone, readonly [readonly string[], readonly string[], readonly string[]]>> = {
  genel: {
    destek: [[
      '{Topic} konusunda kartların genel tonu olumlu; en belirgin tema {pk} ve bunu en çok {p} taşıyor.',
      '{Topic} konusunda öne çıkan tema {pk}; {p} bu temayı en güçlü biçimde taşıyor.',
      'Bu soruda kartların ağırlığı olumlu tarafta; {p} ile gelen {pk}, {topic} için en belirgin kaynak gibi duruyor.',
      '{P} ile gelen {pk}, {topic} konusunda okumanın en güçlü ve en olumlu sesi.',
      'Açılımın genel havası {topic} açısından elverişli; bu havayı en çok {p} ile gelen {pk} belirliyor.',
    ], [
      '{N} ise {nk} konusunda dikkatli olmanız gereken noktayı gösteriyor.',
      'Dikkat isteyen taraf ise {n} ile gelen {nk}.',
      'Gözden kaçırılmaması gereken yan ise {n} ile görünen {nk}.',
    ], []],
    kosul: [[
      '{Topic} konusunda kartlar karışık bir tablo çiziyor: {p} ile gelen {pk} destek verirken {n} ile gelen {nk} zorlayıcı taraf olarak öne çıkıyor.',
      '{Topic} konusunda bir yanda {p} ile gelen {pk}, öte yanda {n} ile gelen {nk} duruyor.',
      '{Topic} konusunda iki ayrı ses duyuluyor: {p} ile gelen {pk} bir yöne, {n} ile gelen {nk} başka bir yöne çağırıyor.',
      '{P} ile gelen {pk} ve {n} ile gelen {nk}, {topic} konusunda aynı anda etkili iki eğilim gibi duruyor.',
      'Açılımda {topic} için hem bir imkân hem bir zorluk var: imkân {p} ile gelen {pk}, zorluk {n} ile gelen {nk}.',
    ], [], [
      'Gidişatı büyük ölçüde bu iki yan arasında kuracağınız denge belirleyebilir.',
      'Hangi yanın ağır basacağı, bu dönemde atacağınız adımlarla şekillenebilir.',
      'İki tarafı da görmek, dönemi daha dengeli yaşamanıza yardım edebilir.',
      'Zorlayıcı yanı küçümsemeden güçlü yana yaslanmak bu dönemin anahtarı gibi görünüyor.',
    ]],
    temkin: [[
      '{Topic} konusunda kartlar zorlayıcı bir döneme işaret ediyor; en belirgin tema {nk} ve bunu en çok {n} taşıyor.',
      'Kartlar {topic} konusunda şu sıralar temkinli olmayı öneriyor; öne çıkan zorluk {n} ile gelen {nk}.',
      '{Topic} konusunda kartların ilk söylediği, {n} ile gelen {nk} temasının şu an ağır bastığı.',
      '{N} ile gelen {nk}, {topic} konusunda okumanın en ağır teması olarak öne çıkıyor.',
      'Açılım {topic} açısından zorlayıcı bir eşiği gösteriyor; burada en çok {n} ile gelen {nk} öne çıkıyor.',
    ], [], [
      '{P} ile gelen {pk} ise bu dönemde tutunabileceğiniz yanı gösteriyor.',
      'Bu tabloda size güç verebilecek taraf, {p} ile gelen {pk}.',
      'Yine de {p} ile gelen {pk}, bu ağırlığı taşımanıza yardım edebilecek bir dayanak.',
    ]],
  },
  evet: {
    destek: [[
      'Kartlar {topic} konusunda umut verici bir tabloya işaret ediyor: {p} ile gelen {pk}, bu gelişmeyi destekleyebilir.',
      '{Topic} konusunda kartların cevabı olumlu bir eğilim gösteriyor; {p} ile gelen {pk} bu yöndeki adımları kolaylaştırabilir.',
      '{Topic} konusunda kartlar olumlu bir yöne bakıyor; bunu en açık {p} ile gelen {pk} gösteriyor.',
      '{P} ile gelen {pk}, {topic} konusunda kapının açık durduğunu gösteren en belirgin işaret.',
      'Açılımın eğilimi {topic} açısından elverişli; bu eğilimi en çok {p} ile gelen {pk} taşıyor.',
    ], [
      'Yine de {n} ile görünen {nk}, sonucun atılacak adımlara bağlı olduğunu hatırlatıyor.',
      '{N} ise {nk} konusunun önce konuşulması gerekebileceğini gösteriyor.',
      '{N} ile gelen {nk} ise sürecin dikkat isteyen yanı.',
    ], [
      '{Pk} temasına alan açmak bu gelişmeyi somutlaştırabilir.',
      'Sonucu belirleyecek olan, {pk} temasını nasıl karşıladığınız.',
      '{P} ile gelen {pk}, atacağınız adımlarla güçlenebilecek bir imkân.',
    ]],
    kosul: [[
      '{Topic} konusunda kartların cevabı, {p} ile gelen {pk} ile {n} ile gelen {nk} arasındaki dengeye bağlı görünüyor.',
      '{Topic} konusunda kartların cevabı “belki, ama bazı koşullarla” gibi görünüyor.',
      '{Topic} konusunda kartların cevabı tek bir yöne değil, iki koşula bağlı görünüyor.',
      'Kartlar bu soruya tek bir yönle yanıt vermiyor; {topic} konusunda sonuç koşullara bağlı görünüyor.',
      'Açılım {topic} konusunda bir imkânla bir şartı yan yana koyuyor.',
    ], [], [
      '{P} ile gelen {pk} kapıyı açık tutarken {n} ile gelen {nk} önce ele alınması gereken bir engel gibi duruyor.',
      '{P} ile gelen {pk} bu yönde bir imkân gösteriyor; {n} ile gelen {nk} ise önce aşılması gereken konu gibi görünüyor.',
      'Bir tarafta {p} ile gelen {pk}, öbür tarafta {n} ile gelen {nk} var; hangisinin ağır basacağı atılacak adımlarla şekillenebilir.',
    ]],
    temkin: [[
      'Kartlar {topic} konusunda şimdilik temkinli olmayı öneriyor: {n} ile gelen {nk}, sürecin önünde bir engel olabileceğini gösteriyor.',
      '{N} ile gelen {nk}, {topic} konusunda şu an yolu daraltan tema gibi duruyor; kartların eğilimi şimdilik zayıf.',
      'Açılım {topic} için şimdilik zayıf bir eğilim gösteriyor; tabloyu en çok {n} ile gelen {nk} ağırlaştırıyor.',
      '{Topic} konusunda kartların cevabı şimdilik zayıf bir ihtimale işaret ediyor; öne çıkan engel {n} ile gelen {nk}.',
      '{Topic} konusunda kartların şu anki eğilimi zayıf; en belirgin engel {n} ile gelen {nk}.',
    ], [], [
      '{P} ile gelen {pk} ise durumun hangi koşulda değişebileceğine işaret ediyor.',
      'Durumu değiştirebilecek taraf ise {p} ile gelen {pk}.',
      'Tabloyu değiştirebilecek kaynak, {p} ile gelen {pk}.',
    ]],
  },
  karar: {
    destek: [[
      '{Topic} konusunda kartlar adım atmaktan yana: {p} ile gelen {pk}, zeminin hazır olabileceğine işaret ediyor.',
      'Kartlar {topic} konusunda adım atmaktan yana; bunun en açık işareti {p} ile gelen {pk}.',
      '{P} ile gelen {pk} öne çıkıyor; kartlar {topic} konusunda adım atmaktan yana.',
    ], [
      '{N} ise {nk} konusunu karar vermeden önce netleştirmenizi öneriyor.',
      'Karar öncesinde gözden kaçmaması gereken nokta {nk}; bunu {n} gösteriyor.',
      'Adım atmadan önce {n} ile gelen {nk} konusuna bir kez daha bakmak yerinde olur.',
    ], []],
    kosul: [[
      '{Topic} konusunda kartlar şimdilik beklemekten, önce {n} ile gelen {nk} konusunu netleştirmekten yana; {p} ile gelen {pk} ise sonraki adım için bir imkân.',
      'Kartlar {topic} konusunda şimdilik beklemekten yana: {p} ile gelen {pk} yolu açsa da {n} ile gelen {nk} önce çözülmesi gereken nokta.',
      '{P} ile gelen {pk} bir imkân gösterse de kartlar {topic} konusunda {n} ile gelen {nk} netleşene kadar beklemekten yana.',
    ], [], [
      'Bu nokta netleştiğinde karar vermeniz kolaylaşabilir.',
      'Önce bu soruya cevap bulmak, kararın yükünü hafifletebilir.',
      'Bu konuyu açıklığa kavuşturmak, seçiminizi daha sağlam bir zemine oturtabilir.',
    ]],
    temkin: [[
      '{Topic} konusunda kartlar şimdilik beklemekten yana: {n} ile gelen {nk}, aceleyle atılacak bir adımın zorlayabileceğine işaret ediyor.',
      'Kartlar {topic} konusunda şimdilik beklemekten yana; en belirgin uyarı {n} ile gelen {nk}.',
      '{N} ile gelen {nk} öne çıkıyor; kartlar {topic} konusunda şimdilik beklemekten yana.',
      '{Topic} konusunda kartlar şimdilik beklemekten yana; {n} ile gelen {nk} şu an için bir uyarı gibi duruyor.',
      '{Topic} konusunda kartlar hızlanmaktan çok şimdilik beklemekten yana; en belirgin uyarı {n} ile gelen {nk}.',
    ], [], [
      '{P} ile gelen {pk} ise doğru zemini nasıl kurabileceğinize işaret ediyor.',
      'Zemin güçlendiğinde yön verebilecek taraf, {p} ile gelen {pk}.',
      'Hazır olduğunuzda yol gösterebilecek taraf, {p} ile gelen {pk}.',
    ]],
  },
  nasil: {
    destek: [[
      '{Topic} konusunda kartların öne çıkardığı anahtar {pk}; bunu {p} taşıyor.',
      'Kartlar {topic} konusunda en çok {p} ile gelen {pk} yönüne işaret ediyor.',
      '{Topic} konusunda kartların ilk ipucu {pk}; bu yanı en çok {p} anlatıyor.',
      '{P} ile gelen {pk}, {topic} konusunda izlenebilecek en açık yol.',
      'Açılım {topic} için {pk} temasını öne çıkarıyor; bu yolu en iyi {p} anlatıyor.',
    ], [
      'Zorlayıcı taraf ise {nk}; {n} bu eğilime dikkat etmenizi öneriyor.',
      '{N} ise {nk} eğiliminin sizi yavaşlatabileceğini hatırlatıyor.',
      'Bu yolda {n} ile gelen {nk} eğilimine dikkat etmek iyi olur.',
    ], []],
    kosul: [[
      '{Topic} konusunda kartların öne çıkardığı anahtar {pk} ({p}); ama {n} ile gelen {nk} bu yolu zorlaştırabilir.',
      'Kartlar {topic} konusunda iki şeye işaret ediyor: {p} ile gelen {pk} güçlendirilecek yan, {n} ile gelen {nk} ise fark edilecek engel.',
      '{Topic} konusunda yol iki parçalı görünüyor: {p} ile gelen {pk} kaynağınız, {n} ile gelen {nk} ise üzerinde çalışılacak yan.',
      '{P} ile gelen {pk} güçlü yanınız, {n} ile gelen {nk} ise {topic} konusunda sizi zorlayan taraf gibi duruyor.',
    ], [], [
      'İkisini birlikte gözetmek bu soruya en yakın cevap gibi görünüyor.',
      'Engeli fark ettikçe güçlü yanınızı kullanmak kolaylaşabilir.',
      'Önce engeli adlandırmak, ardından güçlü yanınızla küçük bir adım atmak işe yarayabilir.',
      'Güçlü yanınıza yaslanırken engelin sizi nerede durdurduğunu izlemek yol gösterebilir.',
    ]],
    temkin: [[
      '{Topic} konusunda kartlar önce {nk} ile yüzleşmeyi öne çıkarıyor; bunu {n} gösteriyor.',
      'Kartlar {topic} konusunda asıl düğümün {nk} olduğuna işaret ediyor ({n}).',
      '{Topic} konusunda yolun başında duran tema {nk}; bunu {n} gösteriyor.',
      '{N} ile gelen {nk}, {topic} konusunda önce ele alınması gereken düğüm gibi duruyor.',
    ], [], [
      '{P} ile gelen {pk} ise bu düğümü çözmek için kullanabileceğiniz kaynak.',
      'Bu süreçte dayanabileceğiniz yan, {p} ile gelen {pk}.',
      'Bu düğümle baş ederken {p} ile gelen {pk} size kaynak olabilir.',
    ]],
  },
};

/** Dikkat kartı yokken koşullu tonun ilk cümlesi (kart hem imkân hem dikkat noktası taşır). */
const NEUTRAL_TR: Record<Exclude<Mode, 'zaman' | 'zihin'>, readonly string[]> = {
  genel: ['{Topic} konusunda öne çıkan tema {pk}; bunu {p} taşıyor.', 'Kartlar {topic} konusunda en çok {pk} temasına dikkat çekiyor ({p}).',
    '{Topic} konusunda kartların en çok üzerinde durduğu tema {pk}; {p} hem imkânı hem dikkat edilecek yanı taşıyor.'],
  // Evet/hayır ve karar sorusunda kesinlik olmadan bir eğilim söylenir (rakip kıyası 2. tur, bulgu 3)
  evet: [
    'Kartlar {topic} konusunda şimdilik açık, ama koşullar olgunlaştıkça güçlenebilecek bir ihtimale işaret ediyor; belirleyici tema {p} ile gelen {pk}.',
    '{Topic} konusunda kartların eğilimi “şimdilik acele etmeden” yönünde; belirleyici tema {p} ile gelen {pk}.',
    '{Topic} konusunda kartların eğilimi koşullara bağlı; tabloyu en çok {p} ile gelen {pk} belirliyor.',
  ],
  karar: [
    '{Topic} konusunda kartlar şimdilik beklemekten, önce zemini sağlamlaştırmaktan yana; belirleyici tema {p} ile gelen {pk}.',
    'Kartlar {topic} konusunda şimdilik beklemekten yana; hazırlık için belirleyici tema {p} ile gelen {pk}.',
    '{P} ile gelen {pk} belirleyici; kartlar {topic} konusunda acele etmeden şimdilik beklemekten yana.',
  ],
  nasil: ['{Topic} konusunda kartların öne çıkardığı anahtar {pk}; bunu {p} taşıyor.'],
};
/** Dikkat kartı yokken koşullu ve zorlayıcı tonun ikinci cümlesi (olumlu fiil yok). */
const SOLO_TR: Record<Exclude<Tone, 'destek'>, readonly string[]> = {
  kosul: ['Bu temanın hangi yöne evrileceği, ona nasıl yaklaştığınıza bağlı görünüyor.', 'Bu tema hem bir imkân hem de dikkat edilecek bir nokta taşıyor.',
    'Bu temayı bilinçli kullanmak, tablonun yönünü belirleyen asıl etken gibi duruyor.'],
  temkin: ['Bu zorluğu fark etmek ve acele etmemek, atacağınız adımı daha sağlam kılabilir.', 'Önce bu noktayı ele almak, durumu daha net görmenizi sağlayabilir.',
    'Bu uyarıyı adlandırmak, sonraki adımı daha bilinçli seçmenizi sağlayabilir.', 'Acele etmeden bu temaya bakmak, nerede durduğunuzu netleştirebilir.'],
};

/** Karar ve evet/hayır sorusunda dikkat kartı yokken koşullu tonun ikinci cümlesi: eğilimin nasıl değişebileceği. */
const SOLO_KARAR_TR: readonly string[] = [
  'Hazırlığınız somutlaştıkça adım atmak için zemin güçlenebilir.',
  'Bu tema netleştiğinde harekete geçmek daha kolay hâle gelebilir.',
  'Bu tema yerine oturduğunda karar vermek de kolaylaşabilir.',
];

/** Dikkat kartı olmayan destekleyici cevabın ikinci cümlesi. */
const CLOSE_TR: Record<Exclude<Mode, 'zaman' | 'zihin'>, readonly string[]> = {
  genel: ['{Pk} temasını bilinçli olarak beslemek, sürecin olumlu tarafını güçlendirebilir.', '{Pk} temasının hayatınızın hangi alanında belirdiğine bakmak, dönemin imkânını görünür kılabilir.',
    '{P} ile gelen {pk}, bu dönemde dayanabileceğiniz en açık kaynak.'],
  evet: ['{Pk} temasına alan açmak bu gelişmeyi somutlaştırabilir.', 'Sonucu belirleyecek olan, {pk} temasını nasıl karşıladığınız.', '{P} ile gelen {pk}, atacağınız adımlarla güçlenebilecek bir imkân.'],
  karar: ['Adım atmadan önce pratik ayrıntıları netleştirmek bu desteği somutlaştırabilir.', 'Bu desteği küçük ve somut bir ilk adımla sınamak, kararınızı kolaylaştırabilir.',
    'Kararı küçük bir adımla sınamak, bu eğilimin size uyup uymadığını gösterebilir.'],
  nasil: ['Bu yanı küçük ama düzenli adımlarla beslemek, aradığınız değişime en yakın yol gibi görünüyor.', 'Bu niteliği gündelik hayatınızda bilinçli olarak kullanmak, sorunuza en somut cevap olabilir.',
    'Bu yanı her gün küçük bir davranışla çalıştırmak, sorunuzun en uygulanabilir cevabı gibi duruyor.'],
};

const ZAMAN_TR = [
  'Kartlar bir zamanlama göstermez; {topic} konusundaki gelişmenin en çok {pk} ile ilgili koşullara bağlı göründüğünü düşündürür ({p}).',
  '{Topic} konusunda kartlar bir zamanlama bildirmez, ama süreci en çok {pk} temasının besleyebileceğini gösterir ({p}).',
] as const;
const ZAMAN_N_TR = ['{N} ile gelen {nk} ise süreci yavaşlatabilecek etkeni gösteriyor.', 'Süreci yavaşlatabilecek taraf ise {n} ile gelen {nk}.'] as const;
const ZIHIN_TR = [
  'Kartlar karşınızdaki kişinin ne düşündüğünü bilemez; ama {topic} konusunda aranızdaki bağın şu sıralar en çok {pk} temasıyla şekillendiğini gösteriyor ({p}).',
  'Karşı tarafın iç dünyası kartlardan okunamaz; {topic} konusunda kartlar sizin gözünüzden en çok {pk} temasını öne çıkarıyor ({p}).',
] as const;
/** Dikkat kartı yokken (tek kart) zamanlama ve başkasının düşüncesi cevabının ikinci cümlesi. */
const ZAMAN_SOLO_TR: Record<Tone, readonly string[]> = {
  destek: ['Bu temayı beslemek süreci kolaylaştırabilir.', 'Bu yanı güçlendirmek, gelişmenin önünü açabilir.'],
  kosul: ['Sürecin akışı, bu temayla nasıl ilgilendiğinize bağlı görünüyor.', 'Bu temaya nasıl yaklaştığınız, sürecin hızını etkileyebilir.'],
  temkin: ['Bu temada sabırlı olmak, sürecin yükünü hafifletebilir.', 'Bu zorluğu fark etmek, süreci kendi lehinize çevirmenin ilk adımı olabilir.'],
};
const ZIHIN_SOLO_TR: Record<Tone, readonly string[]> = {
  destek: ['Bu, ilişkide yakınlaşmaya açık bir zemin olabileceğini düşündürüyor.', 'Tablo, iletişime açık bir dönemi akla getiriyor.'],
  kosul: ['Bu tema, aranızda henüz netleşmemiş bir konu olabileceğini düşündürüyor.', 'Bu, aranızdaki bağın biraz belirsiz bir dönemden geçtiğini akla getiriyor.'],
  temkin: ['Bu tema, aranızda bir mesafe ya da gerginlik olabileceğine işaret ediyor.', 'Bu, aranızda konuşulmayı bekleyen bir gerginlik olabileceğini düşündürüyor.'],
};
const ZIHIN_N_TR: Record<Tone, readonly string[]> = {
  destek: ['Bu, ilişkide yakınlaşmaya açık bir zemin olabileceğini düşündürüyor.', 'Tablo, iletişime açık bir dönemi akla getiriyor.'],
  kosul: ['{N} ile gelen {nk} ise aranızda henüz konuşulmamış bir konu olabileceğine işaret ediyor.', '{N} ise {nk} konusunun aranızda belirsiz kaldığını düşündürüyor.'],
  temkin: ['{N} ile gelen {nk}, aranızda mesafe yaratan bir gerginliğe işaret ediyor.', '{N} ise {nk} konusunun aranızda bir mesafe yarattığını düşündürüyor.'],
};

/**
 * Kısa cevabın karar eğilimi (son tur madde 1): karar sorusunda "adım atmaktan yana" ya da "beklemekten yana"; evet/hayır
 * sorusunda zorlayıcı tonda "bekle". Rehberlik bu eğilimle çelişen öneri (eylem çağrısı ya da yerinde kalma) seçmez.
 */
export function egilimOf(a: QuestionAnalysis, cards: readonly ShortCard[]): 'adim' | 'bekle' | 'temkin' | null {
  const mode = modeOf(a);
  const tone = toneOf(cards);
  if (mode === 'karar') return tone === 'destek' ? 'adim' : 'bekle';
  if (mode === 'evet' && tone === 'temkin') return 'bekle';
  // Genel ve "nasıl" sorularında "temkinli olmayı öneriyor" (6. tur): atak eylem çağrısıyla çelişir, ölçülü adım önerisiyle değil
  if ((mode === 'genel' || mode === 'nasil') && tone === 'temkin') return 'temkin';
  return null;
}

/** Karar sorusunun kısa konu öbeği ("Bu kararda", "İş hayatınızdaki değişim kararında"); yoksa null. */
export function kararKonu(a: QuestionAnalysis, topic: string): string | null {
  return modeOf(a) === 'karar' ? kararPhrase(a, topic) : null;
}

/** Kısa cevap (2–3 cümle). `pick`: okuma içinde sabit çeşit seçimi. */
export function shortAnswer(a: QuestionAnalysis, topic: string, cards: readonly ShortCard[], pick: (xs: readonly string[]) => string, nesne: 'kart' | 'rune' = 'kart'): string {
  const t0 = shortAnswerKart(a, topic, cards, pick);
  return nesne === 'kart' ? t0 : runeWords(t0);
}

/** Rune okumasında "kart" sözcüğü kullanılmaz (rune düzeltme §2). */
export const runeWords = (t: string) => (isEn() ? t.replace(/\bcards\b/g, 'runes').replace(/\bCards\b/g, 'Runes').replace(/\bcard\b/g, 'rune').replace(/\bCard\b/g, 'Rune') : t
  .replace(/(?<!\p{L})Kartların(?!\p{L})/gu, 'Runelerin').replace(/(?<!\p{L})kartların(?!\p{L})/gu, 'runelerin')
  .replace(/(?<!\p{L})Kartlar(?!\p{L})/gu, 'Runeler').replace(/(?<!\p{L})kartlar(?!\p{L})/gu, 'runeler')
  .replace(/(?<!\p{L})kartlardan(?!\p{L})/gu, 'runelerden'));

/**
 * Kısa cevapta konu öbeği: iki alan ya da öğe birlikte anılıyorsa ("iş hayatınız ile iç dünyanız") alt odak eklenmez
 * (denetçi 06.12.2026: "…, özellikle de hedefleriniz ve yönünüz konusunda" kısa cevapta fazla uzun). Ayrıntılı yorum tam öbeği kullanır.
 */
export function shortTopic(topic: string): string {
  if (isEn()) {
    const [b, o] = topic.split(EN.ODAK_SEP);
    return o !== undefined && / (?:and|with) /u.test(b!) ? b! : topic;
  }
  const [base, odak] = topic.split(', özellikle de ');
  return odak !== undefined && / (?:ile|ve) /u.test(base!) ? base! : topic;
}

function shortAnswerKart(a: QuestionAnalysis, topic0: string, cards: readonly ShortCard[], pick0: (xs: readonly string[]) => string): string {
  const topic = shortTopic(topic0);
  // Genel konulu karar sorusunda konu ifadesi atlanır ("hayatınızın şu anki akışı konusundaki bu kararda" yapay; rakip kıyası 2. tur, bulgu 4)
  // Konulu karar sorusunda da uzun konu öbeği ("İş hayatınız, özellikle de değişim isteğiniz konusunda") kısa bir karar öbeğine
  // döner: "İş hayatınızdaki değişim kararında kartlar…" (denetçi eadffd4 notu 2). Ana öğe ya da kişi varsa öbek korunur.
  const kararNp = modeOf(a) === 'karar' ? kararPhrase(a, topic) : null;
  const pick = kararNp ? (xs: readonly string[]) => dropTopic(pick0(xs), kararNp) : pick0;
  const tone = toneOf(cards);
  const { pos, neg } = rolesOf(cards);
  const v: V = { t: topic, p: pos, n: neg };
  const mode = modeOf(a);
  const out: string[] = [];
  const en = isEn();
  const [A, NEUTRAL, SOLO, SOLO_KARAR, CLOSE, ZAMAN, ZAMAN_N, ZIHIN, ZAMAN_SOLO, ZIHIN_SOLO, ZIHIN_N] = en
    ? [EN.A, EN.NEUTRAL, EN.SOLO, EN.SOLO_KARAR, EN.CLOSE, EN.ZAMAN, EN.ZAMAN_N, EN.ZIHIN, EN.ZAMAN_SOLO, EN.ZIHIN_SOLO, EN.ZIHIN_N] as const
    : [A_TR, NEUTRAL_TR, SOLO_TR, SOLO_KARAR_TR, CLOSE_TR, ZAMAN_TR, ZAMAN_N_TR, ZIHIN_TR, ZAMAN_SOLO_TR, ZIHIN_SOLO_TR, ZIHIN_N_TR] as const;
  if (mode === 'zaman') {
    out.push(fillT(pick(ZAMAN), v));
    out.push(fillT(pick(neg ? ZAMAN_N : ZAMAN_SOLO[tone]), v));
  } else if (mode === 'zihin') {
    out.push(fillT(pick(ZIHIN), v));
    out.push(fillT(pick(neg ? ZIHIN_N[tone === 'destek' ? 'kosul' : tone] : ZIHIN_SOLO[tone]), v));
  } else {
    // Dikkat kartı yok (tek kart ya da kartlar aynı tonda): ton kartın kendisinden okunur; zorlayıcı ya da koşullu kart
    // destek şablonuna düşmez (denetçi 5f388a2 kritik bulgusu: ters Ölüm "olumlu eğilim" diye sunuluyordu)
    if (!neg && tone !== 'destek') {
      const vs: V = { t: topic, p: pos, n: pos };
      out.push(fillT(pick(tone === 'temkin' ? A[mode].temkin[0] : NEUTRAL[mode]), vs));
      out.push(fillT(pick(tone === 'kosul' && (mode === 'karar' || mode === 'evet') ? SOLO_KARAR : SOLO[tone]), vs));
      return out.join(' ');
    }
    const t: Tone = tone;
    const [first, negS, last] = A[mode][t];
    // Temkin şablonunun ilk cümlesi dikkat kartını, kapanışı destek kartını anar
    out.push(fillT(pick(first), v));
    if (neg && negS.length) out.push(fillT(pick(negS), v));
    // Bütün kartlar ağırsa destek kartını anan kapanış ("tutunabileceğiniz yan") kurulmaz; nötr kapanış gelir
    const lastL = pos.agir && t !== 'destek' ? SOLO[t] : last;
    // Önceki cümlede geçen "X ile gelen Y" öbeği kapanışta yinelenmez (son tur madde 2: "Tılsım Kraliçesi ile gelen pratik özen" ×2)
    const prior = lowerL(out.join(' '));
    const phrases = (en ? [EN.PHRASE_P, ...(neg ? [EN.PHRASE_N] : [])] : ['{p} ile gelen {pk}', ...(neg ? ['{n} ile gelen {nk}'] : [])]).map((x) => lowerL(fillT(x, v))).filter((x) => prior.includes(x));
    const dup = (x: string) => { const f = lowerL(fillT(x, v)); return phrases.some((ph) => f.includes(ph)); };
    // Bütün kapanışlar yinelemeye düşerse kartları anmayan koşullu kapanış kullanılır
    const fresh = (xs: readonly string[]) => { const ok = xs.filter((x) => !dup(x)); return ok.length ? ok : t === 'destek' ? xs : A.genel.kosul[2]; };
    if (lastL.length && (t !== 'destek' || !neg)) out.push(fillT(pick(fresh(lastL)), v));
    // Tek destek kartı: kısa cevap tek cümlede kalmaz
    else if (!neg && out.length < 2) out.push(fillT(pick(fresh(CLOSE[mode])), v));
  }
  return out.slice(0, 3).join(' ');
}

/**
 * Kısa kart metninde sözlük tanımı gibi duran cümle ("Söz konusu kart, … simgeler.") akışa sokulur: bağlayıcı özne düşer,
 * tanım yüklemi okura dönük bir yüklemle değişir ("… akla getiriyor."). Belirtme hâlli nesne korunduğu için dil bilgisi aynı kalır.
 */
/** Karar şablonundan konu ifadesini çıkarır (çeşit seçimi aynı kalır). */
function dropTopic(t: string, np: string): string {
  if (isEn()) {
    if (t.startsWith(EN.TOPIC_LEAD)) return `${np} ${t.slice(EN.TOPIC_LEAD.length)}`;
    return t.replace(EN.TOPIC_MID, low1En(np).replace(/,$/u, ''));
  }
  if (t.startsWith('{Topic} konusunda ')) return `${np} ${t.slice(18)}`;
  // Cümle içindeki konu öbeği de kısalır ("Kartlar hayatınızın şu anki akışı konusunda …" → "Kartlar bu kararda …"; son tur madde 4)
  return t.replace('{topic} konusunda', np.charAt(0).toLocaleLowerCase('tr') + np.slice(1));
}
/** Alanın düz konu öbeği (question-link.ts TOPIC_NP); kısaltma yalnız konu bu düz öbekse yapılır. */
const PLAIN_NP: Partial<Record<string, string>> = { kariyer: 'iş hayatınız', ask: 'aşk hayatınız', para: 'maddi durumunuz' };
const KARAR_DEGISIM_NP: Partial<Record<string, string>> = {
  kariyer: 'İş hayatınızdaki değişim kararında', ask: 'İlişkinizdeki değişim kararında', para: 'Maddi konulardaki değişim kararında',
};
/**
 * Karar sorusunda konu öbeğinin kısa biçimi. Soru nesnesi her zaman korunur (denetçi 9187b5d: "Okulu bırakmalı mıyım?" →
 * "Kendinizle ilgili bu kararda" nesneyi düşürüp kör kümede gerileme yaptı): kısaltma yalnız konu düz alan öbeği + "değişim
 * isteğiniz" ise yapılır; ana öğe, kişi, eğitim/arkadaşlık etiketi, ikinci konu ya da başka odak varsa tam öbek kalır.
 */
function kararPhrase(a: QuestionAnalysis, topic: string): string | null {
  const area = a.topics[0]?.topic ?? 'genel';
  if (a.anaOge || a.subject !== 'kendisi' || a.altKonu) return null;
  if (isEn()) {
    if (area === 'genel') return topic === EN.GENEL_TOPIC ? EN.GENEL_KARAR : null;
    const [b, o] = topic.split(EN.ODAK_SEP);
    if (b !== EN.PLAIN_NP[area] || o !== EN.ODAK_DEGISIM) return null;
    return EN.KARAR_DEGISIM_NP[area] ?? null;
  }
  if (area === 'genel') return topic === 'hayatınızın şu anki akışı' ? 'Bu kararda' : null;
  const [base, odak] = topic.split(', özellikle de ');
  if (base !== PLAIN_NP[area] || odak !== 'değişim isteğiniz') return null;
  return KARAR_DEGISIM_NP[area] ?? null;
}

export function naturalCardSentence(t: string, pick: (xs: readonly string[]) => string): string {
  if (isEn()) {
    // "The card symbolizes X." → "It brings to mind X." (bağlayıcı özne düşer, okura dönük yüklem)
    const e = /^(?:The card in question|This card|The card|The rune in question|This rune|The rune),? (?:symbolizes|describes|reflects|evokes) (.+?)([.;])(.*)$/u.exec(t);
    if (e) return `${pick(EN.NATURAL)} ${e[1]}${e[2]}${e[3]}`;
    // Alan girişli tanım cümlesi ("At work, it symbolizes …")
    return t.replace(/^((?:[A-Z][^,.;]*, )?)it symbolizes /u, (_m, pre: string) => `${pre}it ${pick(EN.NATURAL_IT)} `);
  }
  const m = /^(Söz konusu kart|Bu kart|Kart|Söz konusu rune|Bu rune|Rune), (.+?) (simgeler|anlatır|yansıtır|çağrıştırır)([.;])(.*)$/u.exec(t);
  if (m) return `${upper1(m[2]!)} ${pick(['akla getiriyor', 'düşündürüyor'])}${m[4]}${m[5]}`;
  // Özne bağlayıcısı olmadan biten tanım cümlesi ("İş hayatında … duruşu simgeler.")
  return t.replace(/ simgeler\.$/u, () => ` ${pick(['akla getiriyor', 'düşündürüyor'])}.`);
}

/**
 * Kısa okumada paragrafın akışı (rakip kıyası 3. tur talimatı, madde 5):
 * - "X konumunda Y ters geldi; …" cümlesi atlanır (başlık zaten "(Ters)" diyor).
 * - Paragrafta en çok bir "olabilir / düşündürür": sonrakiler çeşitlenir ("görünüyor", "anlatıyor", "akla getiriyor").
 */
export function flowText(sentences: readonly string[], pick: (xs: readonly string[]) => string): string {
  if (isEn()) {
    const TERS_EN = /\b(came up|comes up|appears|has come up) reversed\b/u;
    const keptEn = sentences.filter((s) => !(TERS_EN.test(s.split('; ')[0]!) && sentences.length > 1));
    // Paragrafta en çok bir "may": sonrakiler kipli eşdeğerle çeşitlenir (her öznede dil bilgisi aynı kalır)
    let seenEn = 0;
    return keptEn.join(' ').replace(/\bmay\b/gu, (w: string) => (seenEn++ === 0 ? w : pick(EN.MAY_ALT) || 'might'));
  }
  const TERS = /\bters (geldi|duruyor|çıktı)\b/u;
  const kept: string[] = [];
  // Ters bildirimi cümlesinin geri kalanı konuma özgü kalıp bir cümledir (ör. "bu yolda temanın daha yavaş … ilerleyebileceği");
  // iki ters kartta aynı cümle yinelendiğinden cümle bütünüyle atlanır
  for (const s of sentences) if (!(TERS.test(s.split('; ')[0]!) && sentences.length > 1)) kept.push(s);
  let seen = 0;
  return kept.join(' ').replace(/(?<!\p{L})(\p{L}+ )?(olabilir|düşündürür|düşündürüyor)(?!\p{L})/gu, (_m: string, pre: string | undefined, w: string) => {
    if (seen++ === 0) return `${pre ?? ''}${w}`;
    return w === 'olabilir' ? olabilirYerine(pre) : `${pre ?? ''}${pick(['anlatıyor', 'akla getiriyor', 'gösteriyor'])}`;
  });
}

/**
 * Okuma bütününde kipli belirsizlik sınırı (denetçi eadffd4 notu 1): "olabilir" ve "düşündürür/düşündürüyor" her biri en çok
 * `max` kez kalır; sonrakiler çeşitlenir. Metinler sırayla işlenir (sayım bölümler arasında taşınır).
 */
export function capHedges(texts: readonly string[], pick: (xs: readonly string[]) => string, max = 2): string[] {
  let ol = 0, dz = 0;
  if (isEn()) {
    return texts.map((t) => t.split(/(?<=[.!?…])\s+/u).map((sn) => sn.endsWith('?') ? sn
      : sn.replace(/\bmay\b/gu, (w: string) => (ol++ < max ? w : pick(EN.MAY_ALT) || 'might'))).join(' '));
  }
  // Soru cümleleri ("… ne olabilir?") değişmez
  return texts.map((t) => t.split(/(?<=[.!?…])\s+/u).map((sn) => sn.endsWith('?') ? sn : sn.replace(/(?<!\p{L})(\p{L}+ )?(olabilir|düşündürür|düşündürüyor)(?!\p{L})/gu, (_m: string, pre: string | undefined, w: string) => {
    if (w === 'olabilir') return ol++ < max ? `${pre ?? ''}${w}` : olabilirYerine(pre);
    return `${pre ?? ''}${dz++ < max ? w : pick(['gösteriyor', 'akla getiriyor', 'anlatıyor'])}`;
  })).join(' '));
}

/**
 * "olabilir" yerine geçen söyleyiş: ad + "olmak" birleşik eylemlerinde ("destek olabilir", "yardımcı olabilir", "neden olabilir")
 * "görünüyor" dil bilgisini bozar ("destek görünüyor"); bunlar kendi eylemiyle kurulur.
 */
export function olabilirYerine(pre: string | undefined): string {
  const w = pre?.trim();
  const fiil: Readonly<Record<string, string>> = {
    destek: 'destek verebilir', yardımcı: 'yardım edebilir', neden: 'yol açabilir', sebep: 'yol açabilir', vesile: 'zemin hazırlayabilir',
    sahip: 'sahip çıkabilir', engel: 'engel çıkarabilir', ilham: 'ilham verebilir', rehber: 'yol gösterebilir', fayda: 'fayda sağlayabilir',
  };
  return w && fiil[w] ? fiil[w]! : `${pre ?? ''}görünüyor`;
}

/**
 * Konum cümlesi olmayan kart paragrafının (tek kart, 7+ kart) ilk cümlesi kartı ve soruyu anarak başlar; sözlük tanımı gibi
 * duran "… temasını anlatır." cümlesi kartın bu sorudaki anlamına çevrilir (rakip kıyası 3. tur talimatı, madde 2).
 */
export function anchorCardSentence(t: string, kart: string, pick: (xs: readonly string[]) => string): string {
  if (t.includes(kart)) return t;
  if (isEn()) {
    const e = /^(?:(.+?), )?(?:it|It|The card in question|This card|The card|The rune in question|This rune|The rune) (symbolizes|describes|reflects|evokes|represents|highlights|brings forward|reminds you|suggests|brings to mind) (.+?)([.;])(.*)$/u.exec(t);
    if (!e) return t;
    const verb = e[2] === 'reminds you' ? 'reminds you' : e[2] === 'suggests' || e[2] === 'brings to mind' ? 'suggests' : 'brings forward';
    const lead = pick(EN.ANCHOR);
    // Alan girişi ("In love,") varsa korunur; yoksa soruya bağlayan öbek gelir
    return `${e[1] ? `${e[1]},` : `${up1En(lead)},`} ${kart} ${verb} ${e[3]}${e[4]}${e[5]}`;
  }
  const m = /^(.+?) (anlatır|simgeler|yansıtır|çağrıştırır|temsil eder|öne çıkarır|düşündürür|hatırlatır|akla getiriyor|düşündürüyor)([.;])(.*)$/u.exec(t);
  if (!m) return t;
  const verb = m[2] === 'hatırlatır' ? 'hatırlatıyor' : m[2] === 'düşündürür' || m[2] === 'düşündürüyor' ? 'düşündürüyor' : 'öne çıkarıyor';
  const body = m[1]!.charAt(0).toLocaleLowerCase('tr') + m[1]!.slice(1);
  // Özel ad ya da kısaltmayla başlayan gövde küçültülmez
  const b = /^\p{Lu}{2}|^(Ay|Güneş|Merkür|Venüs|Mars|Jüpiter|Satürn)\b/u.test(m[1]!) ? m[1]! : body;
  return `${kart}, ${pick(['bu soruda', 'sorunuz açısından', 'bu konuda'])} ${b} ${verb}${m[3]}${m[4]}`;
}

/**
 * Kısa okumada konum açılışı çeşitlenir (rakip kıyası 3. tur talimatı, madde 5): 78 kartın hepsi "Olası gelişme konumunda X, …"
 * diye başladığı için kalıp hissi veriyordu. Ayrıntılı okumadaki metin değişmez.
 */
export function varyPositionOpener(t: string, pick: (xs: readonly string[]) => string): string {
  if (isEn()) return t.replace(/^In the possible development position, /u, () => `${pick(EN.OPENER)} `);
  return t.replace(/^Olası gelişme konumunda /u, () => `${pick(['İleriye bakıldığında', 'Gidişata bakıldığında', 'Olası gelişme açısından'])} `);
}

/**
 * Kartlar arası geçiş: iki kartı adıyla bağlayan tek cümle (rakip kıyası 3. tur talimatı, madde 2). Kartların tonu aynı yöndeyse
 * süreklilik, karşıt yöndeyse çekişme anlatılır. Anahtarlar aynıysa cümle kurulmaz.
 */
export function linkSentence(a: ShortCard, b: ShortCard, pick: (xs: readonly string[]) => string, next = ''): string | null {
  const ka = a.key, kb = b.key;
  // Anahtar sonraki cümlede zaten geçiyorsa geçiş cümlesi tekrar olur
  if (!ka || !kb || ka === kb || lowerL(next).includes(kb)) return null;
  const en = isEn();
  const A = en ? labelEn(a.ad, a.ters) : a.ters ? `ters ${a.ad}` : a.ad, B = en ? labelEn(b.ad, b.ters) : b.ters ? `ters ${b.ad}` : b.ad;
  const same = (a.ton >= 0.3 && b.ton >= 0.3) || (a.ton < 0.3 && b.ton < 0.3);
  const tpl = en ? pick(same ? EN.LINK_SAME : EN.LINK_DIFF) : same
    ? pick(['{A} kartındaki {ka}, {B} kartında yerini {kb} temasına bırakıyor.', '{A} kartının {ka} temasından sonra {B} kartı {kb} temasını öne çıkarıyor.'])
    : pick(['{A} kartının {ka} teması ile {B} kartının {kb} teması arasında bir gerilim var.', '{A} kartının {ka} teması, {B} kartının {kb} temasıyla belirgin bir karşıtlık kuruyor.']);
  return artEn(upper1(tpl.replace('{A}', A).replace('{B}', B).replace('{ka}', ka).replace('{kb}', kb)));
}

/** Metnin ilk n cümlesi (ondalık sayı ve kısaltma noktası bölünmez). */
export function firstSentences(t: string, n: number): string {
  return t.split(/(?<=(?<!\d)[.!?…])\s+/u).slice(0, n).join(' ');
}

export const sentenceCount = (t: string) => t.split(/(?<=(?<!\d)[.!?…])\s+/u).filter((x) => x.trim()).length;

type Ix = { readonly a: ShortCard; readonly b: ShortCard };
const fillI = (tpl: string, m: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_x, k: string) => m[k] ?? `{${k}}`);

/**
 * Bütünleştirici paragraf (2–4 cümle): kartları tek mesajda bağlar. Ortak tema (iki kartta belirgin) ya da ağırlık merkezi;
 * karşıt tema gerilimi; zaman sıralı açılımda son konumun eğilimi. Yetmezse ana mesaj cümlesi.
 */
export function integrative(o: {
  readonly ortak: (Ix & { readonly tema: string }) | null;
  /** zayif: kartın bu temadaki ağırlığı düşük; tema karta atfedilmez. */
  readonly agirlik: { readonly c: ShortCard; readonly tema: string; readonly zayif?: boolean } | null;
  readonly gerilim: (Ix & { readonly ta: string; readonly tb: string }) | null;
  readonly son: ShortCard | null;
  readonly anaMesaj: string | null;
  /** Sorunun konu öbeği ("patronunuzla ilişkiniz"); ana mesajın soruya dönen cümlesinde kullanılır. */
  readonly konu?: string | null;
}, pick: (xs: readonly string[]) => string): string | null {
  const out: string[] = [];
  const I = isEn() ? EN.INTEG : null;
  if (o.ortak) {
    out.push(fillI(I ? pick(I.ortak) : pick([
      // Ana mesaj sorunun özüne döner (rakip kıyası 3. tur talimatı, madde 3)
      'Sorunuz açısından asıl mesele {tema}: {a} ile {b} aynı noktada buluşuyor.',
      'Belirleyici olan {tema}; bu tema hem {a} hem {b} ile görünür oluyor.',
      'Bu soruda asıl düğüm {tema}; {a} ile {b} bu temayı farklı yönlerden taşıyor.',
    ]), { A: Label(o.ortak.a), a: label(o.ortak.a), b: label(o.ortak.b), tema: o.ortak.tema, Tema: upper1(o.ortak.tema) }));
  } else if (o.agirlik?.zayif) {
    out.push(fillI(I ? pick(I.zayif) : pick([
      'Sorunuz açısından asıl mesele {tema}; kartlar bir arada okunduğunda en çok bu tema hissediliyor.',
      'Açılımın genelinde öne çıkan tema {tema}.',
      'Bu soruda kartların ortak paydası {tema}; tek bir kart değil, açılımın bütünü bu temayı taşıyor.',
    ]), { tema: o.agirlik.tema }));
  } else if (o.agirlik) {
    out.push(fillI(I ? pick(I.agirlik) : pick([
      'Sorunuz açısından asıl mesele {tema}; {a} bunu en açık biçimde gösteriyor.',
      'Belirleyici olan {tema}; özellikle {a} bu yöne işaret ediyor.',
      'Bu soruda asıl düğüm {tema}; onu en açık taşıyan kart {a}.',
    ]), { a: label(o.agirlik.c), tema: o.agirlik.tema, Tema: upper1(o.agirlik.tema) }));
  }
  if (o.gerilim) {
    out.push(fillI(I ? pick(I.gerilim) : pick([
      '{A} {ta}, {b} ise {tb} yönüne çekiyor; bu iki ihtiyaç arasındaki denge sorunuzun düğüm noktası gibi görünüyor.',
      'Bir yanda {a} ile gelen {ta}, öte yanda {b} ile gelen {tb} var; ikisini birlikte gözetmek bu sorunun anahtarı olabilir.',
      '{Ta} ile {tb} arasındaki çekişme ({a} ve {b}) bu okumanın ana meselesi gibi duruyor; ikisine de alan açmak işinizi kolaylaştırabilir.',
    ]), { A: Label(o.gerilim.a), a: label(o.gerilim.a), b: label(o.gerilim.b), ta: o.gerilim.ta, Ta: upper1(o.gerilim.ta), tb: o.gerilim.tb }));
  }
  if (o.son) {
    out.push(fillI(I ? pick(I.son) : pick([
      'Mevcut gidişat sürerse {s} ile gelen {sk}, önünüzdeki adımlarda daha belirgin hâle gelebilir.',
      'Bu tablo değişmezse {sk} yanının ağırlık kazanması olası görünüyor; bunu {s} gösteriyor.',
      'Son konumdaki {s}, {sk} temasının ilerleyen adımlarda ağırlık kazanabileceğine işaret ediyor.',
    ]), { s: label(o.son), sk: o.son.key }));
  }
  // Yetmezse sorunun konusuna dönen cümle; "Açılımın ana mesajı … olarak özetlenebilir" kalıbı kullanılmaz (özgünlük talimatı madde 5)
  if (out.length < 2 && o.konu) {
    out.push(fillI(I ? pick(I.konu) : pick([
      '{Konu} açısından bu temayı somut bir adıma dönüştürmek, kartların en net çağrısı gibi duruyor.',
      '{Konu} konusunda bu temayı nasıl yaşadığınıza bakmak, sonraki adımı da belirginleştirebilir.',
      'Bu temanın {konu} içinde nerede karşınıza çıktığı, okumanın asıl sorusu gibi görünüyor.',
    ]), { konu: o.konu, Konu: upper1(o.konu) }));
  } else if (out.length < 2 && o.anaMesaj) out.push(firstSentences(o.anaMesaj, 1));
  return out.length ? artEn(out.slice(0, 4).join(' ')) : null;
}

/**
 * Kart × konum cümlesi (özgünlük talimatı madde 2): kısa okumada sabit konum kalıbı ("Engel konumundaki X, … işaret ediyor")
 * yerine kartın anahtar temasını konuma bağlayan cümle. Öneri niteliğindeki konumlarda (öneri, eylem, güçlü yan, ortak zemin)
 * ters kartın gölge teması değil, düz anlamına duyulan ihtiyaç anılır. Zaman konumları (geçmiş, şimdi, olası gelişme) kartın
 * kendi konum cümlesini kullanır; burada yoktur.
 */
const POS_KEY: Readonly<Record<string, { readonly tavsiye?: boolean; readonly t: readonly string[] }>> = {
  durum: { t: ['Durumun bugünkü resmi {k} etrafında şekilleniyor; bunu {kart} gösteriyor.', '{Kart}, şu anki tablonun merkezine {k} temasını koyuyor.', 'Şu an olup biteni en iyi {k} anlatıyor; bunu taşıyan kart {kart}.'] },
  engel: { t: ['Önünüzdeki engelin adı {k} gibi görünüyor; bunu {kart} gösteriyor.', '{Kart}, ilerlemeyi zorlaştıran şeyin {k} olabileceğine işaret ediyor.', 'Yolu daraltan tema {k}; {kart} bu noktaya dikkat çekiyor.'] },
  oneri: { tavsiye: true, t: ['{Kart}, bu durumda {k} temasına yaslanmayı öneriyor.', 'Bu durumda yol gösterebilecek tema {k}; {kart} bunu öneriyor.', '{K} temasını öne almak, {kart} kartının önerisi gibi duruyor.'] },
  dusunce: { t: ['Zihninizde en çok {k} dönüyor gibi; bunu {kart} gösteriyor.', '{Kart}, konuya bakışınızı {k} temasının renklendirdiğini gösteriyor.', 'Düşüncelerinizin odağında {k} var; {kart} bunu yansıtıyor.'] },
  duygu: { t: ['Bu konuda içinizde en çok {k} yer tutuyor gibi; bunu {kart} yansıtıyor.', '{Kart}, duygusal tarafta {k} temasını öne çıkarıyor.', 'Kalbinizdeki tablo {k} etrafında; {kart} bunu anlatıyor.'] },
  eylem: { tavsiye: true, t: ['Atılabilecek adım {k} temasıyla ilgili; {kart} bu yönü gösteriyor.', '{Kart}, harekete geçerken {k} temasını rehber almayı öneriyor.', 'Somut adımın anahtarı {k}; bunu {kart} anlatıyor.'] },
  'gizli-etki': { t: ['Arka planda sessizce işleyen tema {k}; {kart} bunu görünür kılıyor.', '{Kart}, fark edilmeden etkili olan şeyin {k} olabileceğine işaret ediyor.', 'Göze görünmeyen ama durumu etkileyen tema {k}; bunu {kart} gösteriyor.'] },
  siz: { t: ['Sizi bu konuda en iyi {k} anlatıyor; bunu {kart} gösteriyor.', '{Kart}, bu konudaki duruşunuzu {k} temasıyla yansıtıyor.', 'Sizin tarafınızda öne çıkan tema {k}; {kart} bunu taşıyor.'] },
  'iliski-dinamigi': { t: ['İlişkinin genel akışı {k} etrafında dönüyor; bunu {kart} yansıtıyor.', '{Kart}, aranızdaki dinamiği {k} temasıyla anlatıyor.', 'Bağın ritmini {k} belirliyor gibi; {kart} bunu gösteriyor.'] },
  'ortak-zemin': { tavsiye: true, t: ['Sizi birbirinize bağlayan ortak nokta {k}; {kart} bunu gösteriyor.', '{Kart}, ortak zemininizde {k} temasını öne çıkarıyor.', 'Bağı besleyen tema {k}; bunu {kart} taşıyor.'] },
  'guclu-yan': { tavsiye: true, t: ['Dayanabileceğiniz güç {k}; bunu {kart} gösteriyor.', '{Kart}, en güçlü kaynağınızın {k} olduğuna işaret ediyor.', 'Bu konuda size güç veren tema {k}; {kart} bunu taşıyor.'] },
  zorluk: { t: ['Üzerinde çalışılacak nokta {k}; {kart} bunu gösteriyor.', '{Kart}, zorlanılan yerin {k} olduğuna işaret ediyor.', 'Asıl zorlayan tema {k}; bunu {kart} anlatıyor.'] },
  'yakin-donem': { t: ['Önünüzdeki adımlarda {k} teması belirginleşebilir; bunu {kart} gösteriyor.', '{Kart}, yaklaşan süreçte {k} temasının öne çıkabileceğine işaret ediyor.', 'Yaklaşan süreçte dikkat çeken tema {k}; {kart} bunu taşıyor.'] },
  cevre: { t: ['Çevrenizden gelen etki {k} temasını taşıyor; bunu {kart} gösteriyor.', '{Kart}, yakın çevrenizin size {k} temasıyla yansıdığını gösteriyor.', 'Etrafınızdaki koşulları {k} anlatıyor; {kart} bunu yansıtıyor.'] },
  'umut-kaygi': { t: ['İçinizde taşıdığınız beklenti {k} etrafında; bunu {kart} yansıtıyor.', '{Kart}, umutlarınızla kaygılarınızın {k} temasında buluştuğunu gösteriyor.', 'Hem umut hem kaygı olarak {k} öne çıkıyor; {kart} bunu gösteriyor.'] },
  'yakin-gecmis': { t: ['Bugünü hazırlayan yakın etkilerde {k} öne çıkıyor; {kart} bunu anlatıyor.', 'Son yaşananların ardında {k} teması var gibi; bunu {kart} gösteriyor.', '{Kart}, bugüne gelen yolda {k} temasının iz bıraktığını gösteriyor.'] },
};
const POS_ALIAS: Readonly<Record<string, string>> = { zihin: 'dusunce', kalp: 'duygu', 'an-enerjisi': 'durum' };

export function positionSentence(pos: string, kart: string, key: string, keyPos: string | undefined, pick: (xs: readonly string[]) => string): string | null {
  const d = (isEn() ? EN.POS_KEY : POS_KEY)[POS_ALIAS[pos] ?? pos];
  if (!d || !key) return null;
  const k = d.tavsiye && keyPos ? keyPos : key;
  if (isEn()) return artEn(pick(d.t).replace(/\{Kart\}/g, upper1(kart)).replace(/\{kart\}/g, kart).replace(/\{K\}/g, upper1(k)).replace(/\{k\}/g, k));
  return pick(d.t).replace(/\{Kart\}/g, upper1(kart)).replace(/\{kart\}/g, kart).replace(/\{K\}/g, upper1(k)).replace(/\{k\}/g, k);
}

/**
 * Kart birleşimi cümlesi (özgünlük talimatı madde 3): iki kartın birlikte ne anlattığı; yalnız ağır + umutlu kart çifti.
 * Uygun birleşim yoksa null (geçiş cümlesi kullanılır).
 */
export type ComboCard = { readonly ad: string; readonly ters: boolean; readonly key: string; readonly ton: number; readonly agir: boolean; readonly arkana: string; readonly takim?: string | null };
export function comboSentence(a: ComboCard, b: ComboCard, pick: (xs: readonly string[]) => string): string | null {
  const en = isEn();
  const A = en ? labelEn(a.ad, a.ters) : a.ters ? `ters ${a.ad}` : a.ad, B = en ? labelEn(b.ad, b.ters) : b.ters ? `ters ${b.ad}` : b.ad;
  const fill = (t: string, m: Record<string, string>) => artEn(upper1(t.replace(/\{(\w+)\}/g, (_x, k: string) => m[k] ?? '')));
  const [h, u] = a.agir && b.ton >= 0.3 ? [a, b] : b.agir && a.ton >= 0.3 ? [b, a] : [null, null];
  if (h && u) {
    return fill(en ? pick(EN.COMBO) : pick([
      '{H} ile gelen {hk} zorlayıcı bir zemin kurarken, {U} ile gelen {uk} bu zeminde nereden güç alabileceğinizi gösteriyor.',
      '{H} {hk} temasını öne çıkarıyor; {U} ise {uk} ile bu süreçte elinizde kalan kaynağa işaret ediyor.',
      '{hk} ({H}) ile {uk} ({U}) aynı tabloda: zorlayıcı olanla iyileştirici olan yan yana duruyor.',
    ]), { H: h === a ? A : B, U: u === a ? A : B, hk: h.key, uk: u.key });
  }
  // "Aynı takım" ve "iki Büyük Arkana" birleşimleri anlam taşımayan dolgu bulundu (4. tur, tek seferde düzeltme madde 2)
  return null;
}

/**
 * Alan kalıbı okuma başına bir kez (6. tur, Ek 2 madde 2): "Ayrılık ya da barışma", "Barışma ya da ayrılık", "Ayrılık ile barışma",
 * çekimli biçimler ("Barışmayı ya da ayrılığı") dahil. İlk geçiş kalır; sonrakiler bağlama göre kısa bir gönderime döner
 * ("… sürecinde" → "Bu süreçte", "… kararında" → "Bu kararda", "… konusunda" atılır, "Barışmayı ya da ayrılığı" → "Sonucu").
 */
export const ALAN_CIFT = /(?<!\p{L})((?:ayrıl|barış)\p{L}*) (?:ya da|veya|ve|ile) ((?:ayrıl|barış)\p{L}*)(?: (sürecinde|karar\p{L}*|konusunda,?|sonrasında|arasında)(?!\p{L}))?/giu;
// "… kararından / kararını / kararına" gibi çekimler: "bu süreç kararından" yerine doğru çekimli "bu karar…"
const KARAR: Record<string, string> = { karar: 'bu karar', kararı: 'bu kararı', kararını: 'bu kararı', kararına: 'bu karara', kararında: 'bu kararda', kararından: 'bu karardan', kararının: 'bu kararın', kararla: 'bu kararla' };
// Gönderim de art arda aynı kalmasın: okuma içinde sırayla değişir
const SUREC = ['bu süreçte', 'bu dönemde', 'bu aşamada'] as const;
const ARA = ['iki yön arasında', 'iki ihtimal arasında'] as const;
const ciftYerine = (ikinci: string, sonra: string | undefined, n: number): string => {
  if (sonra) {
    const s = sonra.replace(/,$/u, '').toLocaleLowerCase('tr');
    if (s.startsWith('karar')) return KARAR[s] ?? 'bu kararla ilgili';
    return s === 'sürecinde' ? SUREC[n % SUREC.length]! : s === 'sonrasında' ? 'bu süreç sonrasında' : s === 'arasında' ? ARA[n % ARA.length]! : '';
  }
  const w = ikinci.toLocaleLowerCase('tr');
  if (/(?:dan|den|tan|ten)$/u.test(w)) return 'bu süreçten';
  if (/(?:da|de|ta|te)$/u.test(w)) return 'bu süreçte';
  if (/(?:ın|in|nın|nin)$/u.test(w)) return 'bu sürecin';
  if (/(?:ya|ye|ğa|ğe)$/u.test(w)) return 'bu sonuca';
  if (/(?:yı|yi|ğı|ği)$/u.test(w)) return 'sonucu';
  return 'bu süreç';
};
const BUYUT = '\u0001';
/** Tek alanlı giriş öbekleri ("Maddi konularda", "İş hayatında"): ilk geçişten sonra cümle başında atılır, cümle içinde "bu konuda" olur. */
export const ALAN_TEK = /(?<!\p{L})(aile ilişkilerinde ya da evlilik planlarında|iş hayatında|maddi konularda|evlilik ya da aile konusunda|aile ilişkilerinde|eğitim hayatınızda|eğitim sürecinde|aile içinde|bu ilişki konusunda)(?!\p{L}),?/giu;
const atStart = (off: number, all: string) => off === 0 || /[.!?…;:]\s*$/u.test(all.slice(0, off));
export function alanOnce(texts: readonly string[]): string[] {
  if (isEn()) {
    // İngilizce alan girişi ("At work,", "In love,", "Around a breakup or reconciliation,"): ilk geçiş kalır, sonrakiler cümle
    // başında atılır ve sonraki sözcük büyük harfle başlar
    const seenEn = new Set<string>();
    return texts.map((t) => t.replace(EN.AREA_ONCE, (m: string, pre: string, g: string, c: string) => {
      const key = EN.areaKey(g);
      if (!seenEn.has(key)) { seenEn.add(key); return m; }
      return `${pre}${c.toUpperCase()}`;
    }));
  }
  let seen = false;
  let n = 0;
  const seenTek = new Set<string>();
  return texts.map((t) => t.replace(ALAN_CIFT, (m, _a: string, b: string, sonra: string | undefined, off: number, all: string) => {
    if (!seen) { seen = true; return m; }
    const r = ciftYerine(b, sonra, n++);
    const start = off === 0 || /[.!?…]\s*$/u.test(all.slice(0, off));
    // Cümle başındaki "… konusunda" atılınca sonraki sözcük büyük harfle başlar (işaret: BUYUT)
    return start ? (r ? upper1(r) : BUYUT) : r;
  }).replace(ALAN_TEK, (m, g: string, off: number, all: string) => {
    const key = g.toLocaleLowerCase('tr');
    if (!seenTek.has(key)) { seenTek.add(key); return m; }
    // Cümle başında atılır (konu zaten anıldı); "Bu konuda" gibi bir gönderim de yinelenmesin diye yerine bir şey konmaz
    return atStart(off, all) && /[.!?…]\s*$|^$/u.test(all.slice(0, off)) ? BUYUT : 'bu konuda';
  }).replace(new RegExp(BUYUT + '\\s*(\\p{L})', 'gu'), (_m, c: string) => c.toLocaleUpperCase('tr')).replace(/ {2,}/gu, ' '));
}
