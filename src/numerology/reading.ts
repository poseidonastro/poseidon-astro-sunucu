import { listEn, ordinal } from '../i18n/en.ts';
import { isEn, L } from '../i18n/locale.ts';
import type { NumResult, Step } from './calc.ts';
import { KARMIC_DEBTS, reduce } from './calc.ts';
import type { NumerologyLibrary, RelationType } from './content.ts';

/**
 * Hesap sonuçlarını sabit içerikle birleştirir (sunucuda; ekranlar metin üretmez). Sembolik dil:
 * "ilişkilendirilir, temsil eder, düşündürür". Uyum yüzdesi, kesin sonuç ya da gelecek bildirimi üretilmez.
 */

export type StepView = { readonly etiket: string; readonly islem: string; readonly deger: number };
export type ResultView = {
  readonly deger: number;
  readonly zincir: readonly number[];
  readonly usta: boolean;
  readonly karmik: { readonly sayi: number; readonly ad: string; readonly metin: string } | null;
  readonly adimlar: readonly StepView[];
};
export type Meaning = {
  readonly baslik: string;
  readonly genel: string;
  readonly guclu: readonly string[];
  readonly gelisim: readonly string[];
  readonly iliski: string;
  /** "İş yaşamında" (yetişkin) ya da "Okulda ve oyunda" (18 yaş altı); ekran bu başlığı gösterir. */
  readonly isBaslik: string;
  readonly is: string;
  readonly soru: string;
};

/** Bu yaşın altında iş yaşamı metni yerine okul/oyun metni gösterilir (Vedik bölümdeki VEDIC_ADULT_AGE ile aynı sınır). */
export const ADULT_AGE = 18;

const steps = (s: readonly Step[]): StepView[] => s.map((x) => ({ etiket: x.label, islem: x.expr, deger: x.value }));

/** "a, b ve c" (İngilizcede "a, b, and c"). */
export function joinTr(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  if (isEn()) return listEn(items);
  return `${items.slice(0, -1).join(', ')} ve ${items.at(-1)}`;
}

/** İngilizce cümle içi: ilk harf küçük ("Impatience" → "impatience"). */
export const lowerFirstEn = (x: string): string => x.charAt(0).toLowerCase() + x.slice(1);

export function entry(lib: NumerologyLibrary, n: number) {
  const e = lib.numbers[String(n)] ?? lib.numbers[String(reduce(n, false))];
  if (!e) throw new Error(`İçerikte sayı yok: ${n}`); // iç hata (kullanıcıya gösterilmez)
  return e;
}

export function resultView(lib: NumerologyLibrary, r: NumResult): ResultView {
  const k = r.karmic !== null && (KARMIC_DEBTS as readonly number[]).includes(r.karmic) ? lib.karmic[String(r.karmic)]! : null;
  return {
    deger: r.value,
    zincir: r.chain,
    usta: r.master,
    karmik: k && r.karmic !== null ? { sayi: r.karmic, ad: k.ad, metin: k.metin } : null,
    adimlar: steps(r.steps),
  };
}

/** Ana sayı yorumu (yaşam yolu, ifade). 18 yaş altında iş yaşamı metni okul/oyun metniyle değişir (denetim 06.12.2026-2, bulgu 2). */
export function meaning(lib: NumerologyLibrary, n: number, title: string, age: number = ADULT_AGE): Meaning {
  const e = entry(lib, n);
  const minor = age < ADULT_AGE;
  return { baslik: `${title} ${n} · ${e.ad}`, genel: e.genel, guclu: e.guclu, gelisim: e.gelisim, iliski: e.iliski,
    isBaslik: minor ? L('Okulda ve oyunda', 'At school and play') : L('İş yaşamında', 'At work'), is: minor ? e.isCocuk : e.is, soru: e.soru };
}

export const soulText = (lib: NumerologyLibrary, n: number) =>
  L(`Ruh arzusu ${n}, numeroloji geleneğinde ${entry(lib, n).ruh} ile ilişkilendirilir.`, `In numerology, Soul Urge ${n} is associated with ${entry(lib, n).ruh}.`);
export const personalityText = (lib: NumerologyLibrary, n: number) =>
  L(`Kişilik sayısı ${n}, numeroloji geleneğinde ${entry(lib, n).kisilik} ile ilişkilendirilir.`, `In numerology, Personality number ${n} is associated with ${entry(lib, n).kisilik}.`);

/** Ruh arzusu ile kişiliğin birlikte yorumu (Premium). */
export function soulPersonalityText(lib: NumerologyLibrary, soul: number, pers: number): string {
  const a = entry(lib, soul);
  const b = entry(lib, pers);
  if (isEn()) {
    const baseEn = `Reading your Soul Urge ${soul}, which reflects your inner motivation (${a.ruh}), alongside your Personality number ${pers}, which reflects how you come across (${b.kisilik}), highlights the relationship between what you feel inside and what others see.`;
    return reduce(soul, false) === reduce(pers, false)
      ? `${baseEn} Because both numbers reduce to the same single digit, your inner world and the way you come across may be closely aligned.`
      : `${baseEn} This difference can offer a framework for reflecting on the gap between how others perceive you and how you feel about yourself.`;
  }
  const base = `İç motivasyonu temsil eden ruh arzusu ${soul} (${a.ruh}) ile dışa yansıyan kişilik ${pers} (${b.kisilik}) birlikte okunduğunda, içten hissedilen ile dışarıdan görünen arasındaki ilişki öne çıkar.`;
  return reduce(soul, false) === reduce(pers, false)
    ? `${base} İki sayının aynı temayı taşıması, iç dünyanız ile dışa yansıyan duruşunuzun birbirine yakın olduğunu düşündürür.`
    : `${base} Bu fark, başkalarının sizi nasıl algıladığı ile sizin kendinizi nasıl hissettiğiniz arasındaki mesafeyi düşünmek için bir çerçeve sunabilir.`;
}

export const yearText = (lib: NumerologyLibrary, year: number, n: number) =>
  L(`${year} yılı, numeroloji geleneğinde ${entry(lib, n).donem} temalarıyla ilişkilendirilen ${n}. kişisel yıl temasına karşılık gelir.`,
    `${year} is your personal year ${n}, which numerology associates with ${entry(lib, n).donem}.`);
export const themeText = (lib: NumerologyLibrary, n: number) => L(`Sembolik tema: ${joinTr(entry(lib, n).anahtar)}.`, `Symbolic themes: ${joinTr(entry(lib, n).anahtar)}.`);
export const numberText = (lib: NumerologyLibrary, n: number) =>
  L(`${n} sayısı numeroloji geleneğinde ${joinTr(entry(lib, n).anahtar)} temalarıyla ilişkilendirilir.`, `In numerology, the number ${n} is associated with ${joinTr(entry(lib, n).anahtar)}.`);

export const pinnacleText = (lib: NumerologyLibrary, i: number, n: number) =>
  L(`${i}. zirvede ${n} sayısı ${joinTr(entry(lib, n).anahtar.slice(0, 3))} temalarıyla ilişkilendirilir.`, `In your ${ordinal(i)} pinnacle, the number ${n} is associated with ${joinTr(entry(lib, n).anahtar.slice(0, 3))}.`);
export const challengeText = (lib: NumerologyLibrary, n: number) => lib.challenges[String(n)]!;

/** İlişki numerolojisi: iki yaşam yolu ve ilişki türü. Uyum yüzdesi, evlilik/ayrılık ya da sadakat hükmü yok. */
export function relationshipText(lib: NumerologyLibrary, a: number, b: number, type: RelationType) {
  const ea = entry(lib, a);
  const eb = entry(lib, b);
  // Aynı sayı dalı yalnızca iki sayı birebir aynıysa (11 ile 2 farklı sayılardır; Codex incelemesi bulgusu).
  const same = a === b;
  const genel = isEn()
    ? (same
      ? `Since you both have the number ${a}, numerology suggests that ${joinTr(ea.anahtar.slice(0, 2))} may form common ground in the relationship. Similar priorities can bring closeness, and they may also call for noticing similar blind spots together.`
      : `In numerology, the number ${a} is associated with ${joinTr(ea.anahtar.slice(0, 2))}, and the number ${b} with ${joinTr(eb.anahtar.slice(0, 2))}. This combination can be a way to reflect on how two different priorities might complement each other and where they may need balancing.`)
    : same
    ? `İki kişinin de ${a} sayısını taşıması, numerolojide ${joinTr(ea.anahtar.slice(0, 2))} temalarının ilişkide ortak bir zemin oluşturabileceğini düşündürür. Benzer öncelikler yakınlık getirebileceği gibi benzer kör noktaları da birlikte fark etmeyi gerektirebilir.`
    : `Numerolojide ${a} sayısı ${joinTr(ea.anahtar.slice(0, 2))} ile, ${b} sayısı ${joinTr(eb.anahtar.slice(0, 2))} ile ilişkilendirilir. Bu kombinasyon, iki farklı önceliğin birbirini nasıl tamamlayabileceğini ve nerede dengelenmesi gerektiğini düşünmek için kullanılabilir.`;
  const ortak = [...new Set([...ea.guclu.slice(0, 2), ...eb.guclu.slice(0, 2)])];
  const farklar = isEn()
    ? [`For ${a}: ${lowerFirstEn(ea.gelisim[0]!)}`, `For ${b}: ${lowerFirstEn(eb.gelisim[0]!)}`]
    : [`${a} için: ${ea.gelisim[0]!.toLocaleLowerCase('tr-TR')}`, `${b} için: ${eb.gelisim[0]!.toLocaleLowerCase('tr-TR')}`];
  return {
    tur: { id: type, ad: lib.relationTypes[type].ad },
    genel,
    tur_metni: lib.relationTypes[type].metin,
    ortakGucluTemalar: ortak,
    farkliliklarVeGelisim: farklar,
    soru: L('Bu temalardan hangisini birlikte konuşmak ilişkimize iyi gelebilir?', 'Which of these themes might be good for us to talk about together?'),
    not: L('Numeroloji iki kişinin uyumunu ölçmez; bu karşılaştırma yüzde, garanti ya da ilişkinin geleceğine dair bir hüküm içermez.', 'Numerology doesn’t measure how compatible two people are; this comparison includes no percentage, no guarantee, and no judgment about the relationship’s future.'),
  };
}
