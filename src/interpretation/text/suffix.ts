import { lowerTr } from './normalize.ts';

/**
 * Türkçe ad çekimi (ünlü uyumu ve kaynaştırma). Yorum metinlerinde özel adlara (kart, gezegen, burç) ek getirmek için:
 *   ek('Güneş', 'genitive')            → "Güneş'in"
 *   ek('Kupa Sekizlisi', 'dative', { possessive: true }) → "Kupa Sekizlisi'ne"   (iyelik ekinden sonra n kaynaştırması)
 * Kapsam: düzenli sözcükler. Ünlü uyumuna uymayan alıntılar (saat, kalp…) gerekiyorsa `lastVowel` ile verilir.
 */

export type Case = 'genitive' | 'dative' | 'accusative' | 'locative' | 'ablative' | 'instrumental';

const VOWELS = 'aıoueiöü';
const BACK = 'aıou';
const ROUNDED = 'oöuü';
const HARD = 'fstkçşhp';

export type SuffixOptions = {
  /** Özel ad: ek kesme işaretiyle ayrılır (varsayılan true). */
  readonly proper?: boolean;
  /** Sözcük 3. tekil iyelik ekiyle bitiyor (Sekizlisi, Kraliçesi, Ası): kaynaştırma ünsüzü n olur. */
  readonly possessive?: boolean;
  /** Ünlü uyumu istisnası için son ünlüyü elle ver (ör. "saat" → 'e'). */
  readonly lastVowel?: string;
};

function lastVowelOf(word: string): string {
  const w = lowerTr(word);
  for (let i = w.length - 1; i >= 0; i--) if (VOWELS.includes(w[i]!)) return w[i]!;
  return 'e';
}

/** İki yönlü uyum: a / e */
const two = (v: string) => (BACK.includes(v) ? 'a' : 'e');
/** Dört yönlü uyum: ı / i / u / ü */
const four = (v: string) => (BACK.includes(v) ? (ROUNDED.includes(v) ? 'u' : 'ı') : ROUNDED.includes(v) ? 'ü' : 'i');

export function ek(word: string, c: Case, options: SuffixOptions = {}): string {
  const proper = options.proper ?? true;
  const w = lowerTr(word);
  const last = w[w.length - 1] ?? '';
  const endsVowel = VOWELS.includes(last);
  const hard = HARD.includes(last);
  const v = options.lastVowel ?? lastVowelOf(word);
  const buffer = (normal: string) => (endsVowel ? (options.possessive ? 'n' : normal) : '');

  let suffix: string;
  switch (c) {
    case 'genitive':
      suffix = `${endsVowel ? 'n' : ''}${four(v)}n`;
      break;
    case 'dative':
      suffix = `${buffer('y')}${two(v)}`;
      break;
    case 'accusative':
      suffix = `${buffer('y')}${four(v)}`;
      break;
    case 'locative':
      suffix = `${options.possessive && endsVowel ? 'n' : ''}${hard ? 't' : 'd'}${two(v)}`;
      break;
    case 'ablative':
      suffix = `${options.possessive && endsVowel ? 'n' : ''}${hard ? 't' : 'd'}${two(v)}n`;
      break;
    case 'instrumental':
      suffix = `${endsVowel ? 'y' : ''}l${two(v)}`;
      break;
  }
  return proper ? `${word}'${suffix}` : `${word}${suffix}`;
}

/** Soru eki: "mı / mi / mu / mü" (ayrı yazılır). */
export const soruEki = (word: string) => `${word} m${four(lastVowelOf(word))}`;

/**
 * Kişi adı için ilgi eki (sinastri; eş oturum denetimi B4): sayıyla bitiyorsa sayının okunuşuna göre ("Profil 2" → "Profil 2'nin",
 * "Kerem 3" → "Kerem 3'ün", "10" → "10'un"); parantezle bitiyorsa ek parantezden önceki ada gelir ("Ahmet (abim)" → "Ahmet'in (abim)").
 */
const DIGIT_WORD: Record<string, string> = { '0': 'sıfır', '1': 'bir', '2': 'iki', '3': 'üç', '4': 'dört', '5': 'beş', '6': 'altı', '7': 'yedi', '8': 'sekiz', '9': 'dokuz' };
const TENS_WORD: Record<string, string> = { '1': 'on', '2': 'yirmi', '3': 'otuz', '4': 'kırk', '5': 'elli', '6': 'altmış', '7': 'yetmiş', '8': 'seksen', '9': 'doksan' };
function numberWord(num: string): string {
  const n = num.replace(/^0+(?=\d)/, '');
  if (/000$/.test(n) && n.length >= 4) return 'bin';
  if (/00$/.test(n) && n.length >= 3) return 'yüz';
  if (n.length >= 2 && n.endsWith('0')) return TENS_WORD[n[n.length - 2]!] ?? 'on';
  return DIGIT_WORD[n[n.length - 1]!] ?? 'bir';
}
export function nameGenitive(name: string): string {
  const w = name.trim();
  const paren = /^(.*\S)\s*(\([^()]*\))$/.exec(w);
  if (paren) return `${nameGenitive(paren[1]!)} ${paren[2]}`;
  const num = /(\d+)$/.exec(w);
  if (num) {
    const spoken = numberWord(num[1]!);
    const g = ek(spoken, 'genitive', { proper: false });
    return `${w}'${g.slice(spoken.length)}`;
  }
  return ek(w, 'genitive');
}
