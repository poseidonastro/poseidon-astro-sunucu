import type { CivilDate } from './calc.ts';
import type { RelationType } from './content.ts';
import { currentVedicYear, destinyNumber, psychicNumber } from './vedic.ts';
import type { VedicLibrary } from './vedic-content.ts';

/**
 * Vedik numeroloji metinlerinin kişiye bağlanması (denetim 06.12.2026, bulgu 1–3). Hesap vedic.ts'te, metinler
 * content/numeroloji/vedik/ altında; burada yalnız seçim ve süzme yapılır (yapay zekâ yok, metin üretilmez):
 * - Doğum günü metnine yalnız kişinin doğduğu güne ait not eklenir (gunNotlari); kader metnine yalnız koşulu sağlayan
 *   cümle eklenir (kaderKosullu) ve "{dg}" hesaplanan doğum günü sayısıyla doldurulur.
 * - 18 yaş altında iş, kâr, evlilik, hayat arkadaşı, kariyer, para ve yetişkin yaş dilimi cümleleri gösterilmez
 *   (Dönüşüm Yılları'nın yaşa göre başlık seçmesi gibi).
 * - İlişki: metinler türden bağımsız ve hükümsüzdür; seçilen ilişki türü giriş cümlesinde anılır.
 */

/** Bu yaşın altında yetişkin temalı cümleler süzülür. */
export const VEDIC_ADULT_AGE = 18;

/**
 * Yetişkin temaları (cümle düzeyinde). "ortak işler", "iş birliği" gibi gündelik ifadeler eşleşmez.
 * "İ" büyük harfi Unicode'da "i" ile eşleşmediği için (i bayrağı İ/i katlamasını yapmaz) i ile başlayan kökler [iİ] ile yazılır.
 * Denetim 06.12.2026-2 (bulgu 2): duygusal ilişkiler, taahhüt, terfi, iş kurma, ticaret, gelir yolu, ortaklar, yetkililer, iş fırsatı,
 * danışmanlık ve eş temaları da eklendi.
 */
export const VEDIC_ADULT_ONLY =
  /(?<!\p{L})([iİ]ş (hayat|yaşam|dünya|ortağ|ilişki|kur)\p{L}*|hem [iİ]ş(?!\p{L})|[iİ]şte başarı|kendi [iİ]şini|kâr\p{L}*|evlilik\p{L}*|evlen\p{L}*|aşk(ı|ta|a|ın)?(?!\p{L})|sevgili\p{L}*|flört\p{L}*|duygusal ilişki\p{L}*|yeni ilişki\p{L}*|taahhüt\p{L}*|terfi\p{L}*|ticaret\p{L}*|[iİ]thalat|hayat arkadaş\p{L}*|ortağınız\p{L}*|ortaklar\p{L}*|[iİ]ş fırsat\p{L}*|dünya [iİ]şler\p{L}*|girişimler\p{L}*|danışman\p{L}*|yurt dışıyla bağlantılı|ortaklı\p{L}*|yönetici\p{L}*|yetkili\p{L}*|üstleriniz\p{L}*|kurum (içinde|içi)|kariyer\p{L}*|birikim\p{L}*|tasarruf\p{L}*|maddi|mali(?!\p{L})|para(?!\p{L})|paras\p{L}*|parayı|meslek\p{L}*|patron\p{L}*|romanti\p{L}*|eş(?!\p{L})|eşiniz\p{L}*|eşi(?!\p{L})|siyase\p{L}*|siyasi|gelir (kaynağ|yol|elde)\p{L}*|uygun alanlar|(yirmili|otuzlu|kırklı|ellili|altmışlı) yaş\p{L}*|otuz beş|çocukluk yıllarında|ergenlik)/iu;

const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).filter(Boolean);

/** Yaşa göre süzme: 18 yaş altında yetişkin temalı cümleler çıkarılır. */
export function forAge(text: string, age: number): string {
  if (age >= VEDIC_ADULT_AGE) return text;
  return sentences(text).filter((s) => !VEDIC_ADULT_ONLY.test(s)).join(' ');
}

export function vedicReading(vlib: VedicLibrary, birth: CivilDate, today: CivilDate, age: number) {
  const d = psychicNumber(birth);
  const k = destinyNumber(birth);
  const y = currentVedicYear(birth, today);
  const S = (n: number) => vlib.sayilar[String(n)]!;
  const A = (t: string) => forAge(t, age);
  const weekday = new Date(Date.UTC(birth.year, birth.month - 1, birth.day)).getUTCDay();
  const gunNotu = S(d.sayi).gunNotlari?.[String(birth.day)];
  const kosul = (S(k.sayi).kaderKosullu ?? [])
    .filter((c) => c.dogumGunu.includes(d.sayi) && (c.haftaGunu === undefined || c.haftaGunu === weekday))
    .map((c) => c.metin);
  const fillDg = (t: string) => t.replaceAll('{dg}', String(d.sayi));
  const t = S(d.sayi).takvim;
  return {
    dogumGunu: {
      ...d,
      gezegenMetni: A(S(d.sayi).gezegen),
      metin: A([S(d.sayi).dogumGunu, gunNotu].filter(Boolean).join(' ')),
      bilesikMetin: d.bilesik ? (vlib.bilesik[String(d.bilesik)]?.metin ? A(vlib.bilesik[String(d.bilesik)]!.metin) : null) : null,
      gelisim: A(S(d.sayi).gelisim),
      takvim: { gunler: A(t.gunler), renkler: A(t.renkler), donemler: A(t.donemler), iyiYaslar: A(t.iyiYaslar) },
    },
    kader: { sayi: k.sayi, gezegen: k.gezegen, gezegenMetni: k.sayi === d.sayi ? null : A(S(k.sayi).gezegen), metin: A(fillDg([S(k.sayi).kader, ...kosul].join(' '))) },
    yil: { ...y, metin: A(S(y.sayi).yil) },
  };
}

/** Seçilen ilişki türü giriş cümlesinde anılır; metinler türden bağımsızdır. Uygunluk hükmü yok. */
export const VEDIC_RELATION_INTRO: Readonly<Record<RelationType, string>> = {
  romantik: 'Romantik bir ilişkide Vedik doğum günü sayıları, iki kişinin yakınlık kurma ve birbirine alan tanıma biçimlerini düşünmek için okunabilir.',
  evlilik: 'Evlilikte Vedik doğum günü sayıları, gündelik sorumlulukların paylaşımı ve birbirini dinleme biçimleri üzerine düşünmek için okunabilir.',
  arkadaslik: 'Arkadaşlıkta Vedik doğum günü sayıları, birlikte vakit geçirme ve birbirine destek olma tarzlarını düşünmek için okunabilir.',
  aile: 'Aile ilişkilerinde Vedik doğum günü sayıları, roller, beklentiler ve iletişim alışkanlıkları üzerine düşünmek için okunabilir.',
  is: 'Bir iş ortaklığında Vedik doğum günü sayıları, görev paylaşımı ve karar alma biçimleri üzerine düşünmek için okunabilir.',
};
export const VEDIC_RELATION_NOTE = 'Bu metinler iki kişinin eğilimlerini sembolik olarak anlatır; ilişki hakkında bir karar, yön ya da sonuç bildirmez.';

export function vedicRelation(vlib: VedicLibrary, a: number, b: number, tur: { id: RelationType; ad: string }, minAge: number) {
  const R = (x: number, y: number) => forAge(vlib.sayilar[String(x)]!.iliskiler[String(y)]!, minAge);
  return {
    sayilar: [a, b],
    tur,
    giris: VEDIC_RELATION_INTRO[tur.id],
    metinler: [R(a, b), ...(a === b ? [] : [R(b, a)])],
    not: VEDIC_RELATION_NOTE,
  };
}
