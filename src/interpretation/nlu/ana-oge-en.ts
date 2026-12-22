import type { AnaOge } from './ana-oge.ts';
import type { Topic } from './lexicon.ts';

/**
 * İngilizce ana öğe (Y99-A'nın İngilizce karşılığı): sorudaki nesne sözlükteki kökten yeniden kurulur ("should I sell my car" →
 * "the idea of selling your car"); kullanıcının yazdığı sözcük yanıta kopyalanmaz, yalnız bu listedeki öğeler anılır.
 * Kimlikler Türkçe sözlükle aynıdır (question-link.ts alan kapsama kuralları kimliğe bakar).
 */
type O = {
  readonly id: string; readonly re: string; readonly ad: string; readonly konu: Topic; readonly w?: number;
  /** Eylemsiz anış ("your relationship with your boss"); yoksa "your <ad>". */
  readonly tek?: string; readonly kisi?: boolean;
  /** Kart cümlesinin başına gelen öbek (virgülle). */
  readonly yer?: string;
};
const OGELER_EN: readonly O[] = [
  { id: 'is-arkadasi', re: 'co ?workers?|colleagues?|team ?mates?', ad: 'coworkers', konu: 'kariyer', tek: 'your relationship with your coworkers', kisi: true, yer: 'In your relationship with your coworkers,' },
  { id: 'is-gorusmesi', re: '(job )?interviews?', ad: 'job interview', konu: 'kariyer', tek: 'your job interview', yer: 'In your job interview process,' },
  { id: 'patron', re: 'boss(es)?', ad: 'boss', konu: 'kariyer', tek: 'your relationship with your boss', kisi: true, yer: 'In your relationship with your boss,' },
  { id: 'yonetici', re: 'managers?|supervisors?', ad: 'manager', konu: 'kariyer', tek: 'your relationship with your manager', kisi: true, yer: 'In your relationship with your manager,' },
  { id: 'terfi', re: 'promotions?', ad: 'promotion', konu: 'kariyer', tek: 'your hopes for a promotion', yer: 'In your hopes for a promotion,' },
  { id: 'staj', re: 'internships?', ad: 'internship', konu: 'kariyer', tek: 'your internship' },
  { id: 'maas', re: 'salary|salaries|pay ?raise|pay ?rise', ad: 'salary', konu: 'para', tek: 'your salary expectations', yer: 'In your salary expectations,' },
  { id: 'borc', re: 'debts?|loans?', ad: 'debt', konu: 'para', tek: 'your debts', yer: 'When it comes to your debts,' },
  { id: 'sinav', re: 'exams?|finals', ad: 'exam', konu: 'kisisel-gelisim', tek: 'your exam process', yer: 'In your exam preparation,' },
  { id: 'universite', re: 'universit(y|ies)|college', ad: 'university', konu: 'kisisel-gelisim', tek: 'your university life', yer: 'In your university life,' },
  { id: 'okul', re: 'school', ad: 'school', konu: 'kisisel-gelisim', tek: 'your school life', yer: 'In your school life,' },
  { id: 'yuksek-lisans', re: 'masters( degree)?|graduate school|phd', ad: 'graduate degree', konu: 'kisisel-gelisim', tek: 'your graduate degree plans' },
  { id: 'tez', re: 'thesis|dissertation', ad: 'thesis', konu: 'kisisel-gelisim', tek: 'your thesis work' },
  { id: 'burs', re: 'scholarships?', ad: 'scholarship', konu: 'kisisel-gelisim', tek: 'your scholarship application' },
  { id: 'dil-kursu', re: 'language (course|class|classes)', ad: 'language course', konu: 'kisisel-gelisim', tek: 'your language course plans' },
  { id: 'ehliyet', re: 'driv(ing|ers) (licen[cs]e|test)', ad: 'driving license', konu: 'kisisel-gelisim', tek: 'your driving license goal' },
  { id: 'spor', re: 'gym|fitness|workouts?|sports?', ad: 'fitness', konu: 'kisisel-gelisim', w: 1.0, tek: 'your fitness goals', yer: 'In your fitness goals,' },
  { id: 'dugun', re: 'wedding', ad: 'wedding', konu: 'evlilik-aile', tek: 'your wedding plans', yer: 'In your wedding plans,' },
  { id: 'youtube', re: 'youtube( channel)?', ad: 'YouTube channel', konu: 'kariyer', tek: 'your YouTube channel idea' },
  { id: 'kafe', re: 'cafe|coffee shop', ad: 'café', konu: 'kariyer', tek: 'your café idea' },
  { id: 'restoran', re: 'restaurant', ad: 'restaurant', konu: 'kariyer', tek: 'your restaurant idea' },
  { id: 'dukkan', re: 'shop|store|boutique', ad: 'shop', konu: 'kariyer', tek: 'your plans for the shop' },
  { id: 'araba', re: 'cars?', ad: 'car', konu: 'para', tek: 'the car question' },
  { id: 'motosiklet', re: 'motorbikes?|motorcycles?', ad: 'motorcycle', konu: 'para', tek: 'the motorcycle question' },
  { id: 'ev', re: 'house|apartment|flat', ad: 'home', konu: 'para', w: 0.8, tek: 'the question of your home' },
  { id: 'arsa', re: 'land|plot', ad: 'land', konu: 'para', tek: 'the land question' },
  { id: 'telefon', re: 'phone', ad: 'phone', konu: 'para', w: 0.8, tek: 'the phone question' },
  { id: 'bilgisayar', re: 'laptop|computer', ad: 'computer', konu: 'para', w: 0.8, tek: 'the computer question' },
  { id: 'roman', re: 'book|novel', ad: 'book', konu: 'kisisel-gelisim', w: 0.8, tek: 'your book project' },
  { id: 'kopek', re: 'dog|puppy', ad: 'dog', konu: 'kisisel-gelisim', tek: 'your wish to adopt a dog' },
  { id: 'kedi', re: 'cat|kitten', ad: 'cat', konu: 'kisisel-gelisim', tek: 'your wish to adopt a cat' },
  { id: 'evcil-hayvan', re: 'pets?', ad: 'pet', konu: 'kisisel-gelisim', tek: 'your wish to adopt a pet' },
  { id: 'sac', re: 'hair', ad: 'hair', konu: 'kisisel-gelisim', w: 0.8, tek: 'the change you want to make to your hair' },
  { id: 'tatil', re: 'vacation|holiday|trip', ad: 'vacation', konu: 'kisisel-gelisim', w: 0.8, tek: 'your vacation plans' },
  { id: 'dogum-gunu', re: 'birthday', ad: 'birthday', konu: 'kisisel-gelisim', w: 0.6, tek: 'your birthday plans' },
];

/** Eylem (öğeden önce, en çok üç sözcük): "sell my car", "quit school", "rent out the flat". */
const VERBS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\brent(ing)? out\b/, 'renting out'], [/\bsell(ing)?\b/, 'selling'], [/\bbuy(ing)?\b/, 'buying'], [/\brent(ing)?\b/, 'renting'], [/\bchang(e|ing)\b/, 'changing'],
  [/\bquit(ting)?\b|\bleav(e|ing)\b|\bdrop(ping)? out of\b/, 'leaving'], [/\bopen(ing)?\b|\bstart(ing)?\b/, 'opening'], [/\bclos(e|ing)\b/, 'closing'],
  [/\bmov(e|ing)\b/, 'moving'], [/\badopt(ing)?\b|\bget(ting)? a\b/, 'getting'], [/\bfinish(ing)?\b/, 'finishing'],
];
const YAKIN: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmy grand(child|son|daughter)s?\b/, 'your grandchild’s'], [/\bmy (child|kid)s?\b/, 'your child’s'], [/\bmy sons?\b/, 'your son’s'], [/\bmy daughters?\b/, 'your daughter’s'],
  [/\bmy (brother|sister|sibling)s?\b/, 'your sibling’s'], [/\bmy (niece|nephew)s?\b/, 'your niece’s or nephew’s'],
];
const OWN_ONLY = new Set(['sinav', 'universite', 'okul', 'staj', 'dugun']);

/** İngilizce ana öğe; sözlükte öğe yoksa null. `text`: normalizeEn çıktısı. */
export function anaOgeOfEn(text: string): AnaOge | null {
  const t = ` ${text} `;
  let best: { o: O; at: number } | null = null;
  for (const o of OGELER_EN) {
    const m = new RegExp(`\\b(?:${o.re})\\b`).exec(t);
    if (m && (!best || m.index < best.at)) best = { o, at: m.index };
  }
  if (!best) return null;
  const { o, at } = best;
  const before = t.slice(0, at).trim().split(' ').slice(-4).join(' ');
  const yakin = OWN_ONLY.has(o.id) ? YAKIN.find(([re]) => re.test(` ${before} `))?.[1] : undefined;
  if (yakin) {
    const np = `${yakin} ${o.ad}`;
    return { id: o.id, np, konu: o.konu, w: o.w ?? 1.2, yer: `When it comes to ${np},`, yakin: true };
  }
  const verb = o.kisi ? undefined : VERBS.find(([re]) => re.test(` ${before} `))?.[1];
  const np = verb ? `the idea of ${verb} ${verb === 'getting' ? `a ${o.ad}` : `your ${o.ad}`}` : o.tek ?? `your ${o.ad}`;
  const yer = !verb && o.yer ? o.yer : `When it comes to ${np},`;
  return { id: o.id, np, konu: o.konu, w: o.w ?? 1.2, yer, ...(o.kisi ? { kisi: true } : {}) };
}

/** Türkçe analizden gelen öğenin İngilizce kısa anışı (karışık dilde yazılmış soru; kimlikten). */
export function anaOgeEnById(a: AnaOge): AnaOge | null {
  const o = OGELER_EN.find((x) => x.id === a.id);
  if (!o) return null;
  const np = o.tek ?? `your ${o.ad}`;
  return { id: a.id, np, konu: a.konu, w: a.w, yer: o.yer ?? `When it comes to ${np},`, ...(o.kisi ? { kisi: true } : {}) };
}
