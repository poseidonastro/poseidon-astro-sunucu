import { isEn } from '../../i18n/locale.ts';
import { capSentences } from '../../i18n/en.ts';

/**
 * Tarot ve rune okumalarının İngilizce yardımcıları (İngilizce sürüm, 22.12.2026). Türkçe yolda hiçbiri çağrılmaz ya da
 * Türkçe davranışı birebir korur (dil seçimi isEn ile).
 */

/** Dile göre küçük harf: Türkçede tr yerel ayarı (I → ı), İngilizcede düz küçük harf ("Intuition" → "intuition", "ıntuition" değil). */
export const lowerL = (s: string): string => (isEn() ? s.toLowerCase() : s.toLocaleLowerCase('tr'));
/** İngilizce ilk harf büyük/küçük. */
export const up1En = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const low1En = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

const RUNES = /^(Fehu|Uruz|Thurisaz|Ansuz|Raidho|Kenaz|Gebo|Wunjo|Hagalaz|Nauthiz|Isa|Jera|Eihwaz|Perthro|Algiz|Sowilo|Tiwaz|Berkano|Ehwaz|Mannaz|Laguz|Ingwaz|Dagaz|Othala)$/u;
/** İngilizce kart etiketi: tarotta "Death reversed" (RWS yazımı), runede "reversed Ansuz" (rune düzeltmesi). Küçük arkana artikeli polishEn ile gelir. */
export const labelEn = (ad: string, ters: boolean): string => (!ters ? ad : RUNES.test(ad) ? `reversed ${ad}` : `${ad} reversed`);
/** İyelik: "The Tower’s", "Ace of Cups’s". */
export const possEn = (s: string): string => `${s}’s`;

const MINOR = /(\b[Tt]he )?\b((?:Ace|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Page|Knight|Queen|King) of (?:Wands|Cups|Swords|Pentacles))\b/g;
/**
 * Okuma metninin son geçişi (yalnız İngilizce): küçük arkana adları cümle içinde "the", cümle başında "The" alır (RWS yazımı:
 * "the Three of Cups", büyük arkana "The Tower" her yerde büyük harfle); cümle başları büyük harf.
 */
export function polishEn(t: string): string {
  const withArticles = t.replace(MINOR, (m: string, the: string | undefined, name: string, off: number, all: string) => {
    if (the) return m;
    const before = all.slice(0, off);
    const start = off === 0 || /(?:[.!?…:]["”’)]?\s+|\n\s*)$/u.test(before);
    return `${start ? 'The' : 'the'} ${name}`;
  });
  // İçerikte artikeli taşıyan adın önüne kalıptan gelen artikel ("the The Relationship’s Direction spread") tek artikele iner
  // Soru işaretiyle biten açılım adından sonra ("the Stay or Go? spread") cümle başı sayılmaz
  const t2 = withArticles.replace(/\b([Tt]he) (?:The|the) (?=\p{Lu})/gu, '$1 ').replace(/\? (spread|reading)\b/gu, '?\u0000$1');
  return capSentences(t2).replace(/\u0000/gu, ' ').replace(/ {2,}/g, ' ');
}

/** Liste: "A, B, and C" (sozluk: Oxford virgülü). */
export const listEnT = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join('') : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(', ')}, and ${xs.at(-1)}`);

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
export const numWordEn = (n: number): string => WORDS[n] ?? String(n);
/** "three of the five cards", "all of the cards". */
export const ratioEn = (k: number, total: number, plural: string): string => (k >= total ? `all of the ${plural}` : `${numWordEn(k)} of the ${numWordEn(total)} ${plural}`);
