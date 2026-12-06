import { ek } from '../text/suffix.ts';
import type { Topic } from './lexicon.ts';

/**
 * Sorunun ana öğesi (Y99-A, kullanıcı talimatı 05.12.2026: yorum soruya bağlı kalsın). Sorudaki nesne öbeği ("motosikletimi
 * satsam mı") sözlükteki kökten yeniden kurulur ("motosikletinizi satma düşünceniz"). Kullanıcının yazdığı sözcük yanıta
 * kopyalanmaz (KVKK m.4 veri en aza indirme; soru metni yanıta yazılmaz, routes.test): yalnız aşağıdaki listede olan öğeler
 * anılır, özel ad, marka ya da nadir sözcük anılmaz. Desenler katlanmış metinde (normalizeQuestion) çalışır.
 */

type Oge = {
  readonly id: string;
  /** Katlanmış kök deseni; ardından gelen ekler ayrıca çözülür. */
  readonly kok: string;
  /** Yalın ad ("araba"); eylemle birlikte iyeliksiz kullanılır: "araba alma düşünceniz". */
  readonly ad: string;
  /** İkinci çoğul iyelik ("arabanız"); soruda birinci şahıs iyeliği varsa ("arabamı") kullanılır. */
  readonly iyelik: string;
  /** Eylemsiz ve iyeliksiz anış ("araba konusundaki düşünceleriniz" yerine kısa bir öbek). */
  readonly tek: string;
  readonly konu: Topic;
  /** Öğenin konuya katkı ağırlığı (sözlük konu bulamazsa ya da zayıfsa). */
  readonly w?: number;
  /** Kart cümlesinin başına gelen yer öbeği ("patronunuzla ilişkinizde"); yoksa "<öbek> konusunda". */
  readonly yer?: string;
  /** Öğe bir kişidir (patron, iş arkadaşı): kişi ilişkisi öbeği ("iş ortamınızdaki ilişkiler") ayrıca anılmaz. */
  readonly kisi?: boolean;
  /** Üçüncü şahıs iyelik ("okulu"): öğe soruda bir yakına aitse ("torunumun okulu") "torununuzun okulu" kurulur. */
  readonly ucuncu?: string;
};

const O = (id: string, kok: string, ad: string, iyelik: string, tek: string, konu: Topic, w = 1.2, x: { yer?: string; kisi?: boolean; ucuncu?: string } = {}): Oge =>
  ({ id, kok, ad, iyelik, tek, konu, w, ...x });

/** Sıra önemli: çok sözcüklü kökler önce. */
export const OGELER: readonly Oge[] = [
  // Özgünlük talimatı (06.12.2026, madde 1): okuma sorunun nesnesini (patron, okul, spor …) açıkça anar
  O('is-arkadasi', 'is arkadas', 'iş arkadaşı', 'iş arkadaşınız', 'iş arkadaşlarınızla ilişkiniz', 'kariyer', 1.2, { yer: 'İş arkadaşlarınızla ilişkinizde', kisi: true }),
  O('is-gorusmesi', 'is gorusme|mulakat', 'iş görüşmesi', 'iş görüşmeniz', 'iş görüşmeniz', 'kariyer', 1.2, { yer: 'İş görüşmesi sürecinizde' }),
  O('spor-salonu', 'spor salon', 'spor salonu', 'spor salonunuz', 'spor hedefiniz', 'kisisel-gelisim', 1.0, { yer: 'Spor hedefinizde' }),
  O('patron', 'patron', 'patron', 'patronunuz', 'patronunuzla ilişkiniz', 'kariyer', 1.2, { yer: 'Patronunuzla ilişkinizde', kisi: true }),
  O('yonetici', 'yonetici', 'yönetici', 'yöneticiniz', 'yöneticinizle ilişkiniz', 'kariyer', 1.2, { yer: 'Yöneticinizle ilişkinizde', kisi: true }),
  O('mudur', 'mudur(?!luk)', 'müdür', 'müdürünüz', 'müdürünüzle ilişkiniz', 'kariyer', 1.2, { yer: 'Müdürünüzle ilişkinizde', kisi: true }),
  O('terfi', 'terfi', 'terfi', 'terfiniz', 'terfi beklentiniz', 'kariyer', 1.2, { yer: 'Terfi beklentinizde' }),
  O('staj', 'staj', 'staj', 'stajınız', 'staj süreciniz', 'kariyer', 1.2, { yer: 'Staj sürecinizde', ucuncu: 'stajı' }),
  O('maas', 'maas', 'maaş', 'maaşınız', 'maaş beklentiniz', 'para', 1.2, { yer: 'Maaşınızla ilgili beklentinizde' }),
  O('borc', 'borc', 'borç', 'borcunuz', 'borç meseleniz', 'para', 1.2, { yer: 'Borçlarınızla ilgili konuda' }),
  O('sinav', 'sinav', 'sınav', 'sınavınız', 'sınav süreciniz', 'kisisel-gelisim', 1.2, { yer: 'Sınav sürecinizde', ucuncu: 'sınavı' }),
  O('universite', 'universite', 'üniversite', 'üniversiteniz', 'üniversite hayatınız', 'kisisel-gelisim', 1.2, { yer: 'Üniversite hayatınızda', ucuncu: 'üniversitesi' }),
  O('okul', 'okul(?! ?(taksit|ucret|masraf))', 'okul', 'okulunuz', 'okul hayatınız', 'kisisel-gelisim', 1.2, { yer: 'Okul hayatınızda', ucuncu: 'okulu' }),
  O('spor', 'spor|fitness|pilates', 'spor', 'sporunuz', 'spor hedefiniz', 'kisisel-gelisim', 1.0, { yer: 'Spor hedefinizde' }),
  O('dugun', 'dugun', 'düğün', 'düğününüz', 'düğün planınız', 'evlilik-aile', 1.2, { yer: 'Düğün planınızda', ucuncu: 'düğünü' }),
  O('ikinci-el-araba', 'ikinci el (araba|arac|otomobil)', 'ikinci el araba', 'ikinci el arabanız', 'araba seçiminiz', 'para'),
  O('evcil-hayvan', 'evcil hayvan', 'evcil hayvan', 'evcil hayvanınız', 'evcil hayvan sahiplenme isteğiniz', 'kisisel-gelisim'),
  O('youtube', 'youtube kanal', 'YouTube kanalı', 'YouTube kanalınız', 'YouTube kanalı fikriniz', 'kariyer'),
  O('kuafor', 'kuafor salon|kuafor dukkan|berber dukkan', 'kuaför salonu', 'kuaför salonunuz', 'kuaför salonu fikriniz', 'kariyer'),
  O('yuksek-lisans', 'yuksek lisans|master', 'yüksek lisans', 'yüksek lisansınız', 'yüksek lisans planınız', 'kisisel-gelisim'),
  O('dil-kursu', 'dil kurs', 'dil kursu', 'dil kursunuz', 'dil kursu planınız', 'kisisel-gelisim'),
  O('dogum-gunu', 'dogum gunu', 'doğum günü', 'doğum gününüz', 'doğum günü planınız', 'kisisel-gelisim', 0.6),
  O('motosiklet', 'motosiklet|motor(?!\\w*sik)', 'motosiklet', 'motosikletiniz', 'motosiklet meseleniz', 'para'),
  O('araba', 'araba|arac(?!\\w*l[ia])|otomobil', 'araba', 'arabanız', 'araba meseleniz', 'para'),
  O('daire', 'daire', 'daire', 'daireniz', 'daire meseleniz', 'para'),
  O('arsa', 'arsa|tarla|arazi', 'arsa', 'arsanız', 'arsa meseleniz', 'para'),
  O('yazlik', 'yazlik', 'yazlık', 'yazlığınız', 'yazlık meseleniz', 'para'),
  O('telefon', 'telefon', 'telefon', 'telefonunuz', 'telefon meseleniz', 'para', 0.8),
  O('bilgisayar', 'bilgisayar|laptop', 'bilgisayar', 'bilgisayarınız', 'bilgisayar meseleniz', 'para', 0.8),
  O('dukkan', 'dukkan', 'dükkân', 'dükkânınız', 'dükkânınızla ilgili düşünceniz', 'kariyer'),
  O('kafe', 'kafe|cafe', 'kafe', 'kafeniz', 'kafe fikriniz', 'kariyer'),
  O('restoran', 'restoran|lokanta', 'restoran', 'restoranınız', 'restoran fikriniz', 'kariyer'),
  O('roman', 'roman|kitab|kitap', 'kitap', 'kitabınız', 'kitap projeniz', 'kisisel-gelisim', 0.8),
  O('erasmus', 'erasmus', 'Erasmus', 'Erasmus başvurunuz', 'Erasmus planınız', 'kisisel-gelisim', 1.6),
  O('tez', 'tez', 'tez', 'teziniz', 'tez çalışmanız', 'kisisel-gelisim'),
  O('burs', 'burs', 'burs', 'bursunuz', 'burs başvurunuz', 'kisisel-gelisim'),
  O('ehliyet', 'ehliyet', 'ehliyet', 'ehliyetiniz', 'ehliyet hedefiniz', 'kisisel-gelisim'),
  O('kopek', 'kope[kg]', 'köpek', 'köpeğiniz', 'köpek sahiplenme isteğiniz', 'kisisel-gelisim'),
  O('kedi', 'kedi', 'kedi', 'kediniz', 'kedi sahiplenme isteğiniz', 'kisisel-gelisim'),
  O('sac', 'sac', 'saç', 'saçlarınız', 'saçlarınızla ilgili değişiklik isteğiniz', 'kisisel-gelisim', 0.8),
  O('tatil', 'tatil', 'tatil', 'tatiliniz', 'tatil planınız', 'kisisel-gelisim', 0.8),
  O('ev', 'ev(?! arkadas| hayat| is| ici)', 'ev', 'eviniz', 'ev meseleniz', 'para', 0.8),
];

type Eylem = { readonly re: RegExp; readonly ad: string; readonly son?: string };
/** Eylem → eylem adı. Sıra: uzun kalıp önce; "al-" yalnız açık çekimlerle (almak, almalı, alsam…). */
const EYLEMLER: readonly Eylem[] = [
  { re: /\bkiraya ver\w*/, ad: 'kiraya verme' },
  { re: /\bsatin al\w*/, ad: 'satın alma' },
  { re: /\bsat(sam|sak|mali|malı|mak|ma|ip|ayim|alim|tik|arsam|ilir|is)\w*|\bsatay\w*|\bsatsak\w*/, ad: 'satma' },
  { re: /\bal(sam|sak|mali|mak|ma(m|k)?(?!nca)|ayim|alim|irsam|ip|abilir)\w*|\balay\w*/, ad: 'alma' },
  { re: /\bdegistir\w*/, ad: 'değiştirme' },
  { re: /\byenile\w*/, ad: 'yenileme' },
  { re: /\bdevret\w*/, ad: 'devretme' },
  { re: /\bkirala\w*/, ad: 'kiralama' },
  { re: /\bbirak\w*/, ad: 'bırakma' },
  { re: /\bbuyut\w*/, ad: 'büyütme' },
  { re: /\bkapat\w*/, ad: 'kapatma' },
  { re: /\btasi(mali|sam|mak|yay)\w*/, ad: 'taşıma' },
  { re: /\bsahiplen\w*/, ad: 'sahiplenme' },
  { re: /\bkestir\w*/, ad: 'kestirme' },
  { re: /\bgonder\w*/, ad: 'gönderme' },
  { re: /\bac(sam|sak|mali|mak|ayim|ilir)\w*|\bacay\w*/, ad: 'açma' },
  { re: /\bbitir\w*/, ad: 'bitirme', son: 'hedefiniz' },
];

/** Birinci şahıs iyeliği ("arabam", "evimi", "kitabımızı") ve belirtme durumu ("evi", "arabayı"). */
const POSS1 = /^(lar|ler)?(i|u)?m(iz|uz)?(i|u|a|e|da|de|dan|den|la|le|in|un)?$/;
const ACC = /^(lar|ler)?(y?i|y?u)$/;
/** Kökten sonra gelebilecek ad çekimi (iyelik, durum, çoğul); "evlilik", "evet", "romantik" gibi başka sözcükler elenir. */
const SUFFIX = /^(lar|ler)?((i|u)?m(iz|uz)?|(i|u)?n(iz|uz)?|s?(i|u))?(n?(i|u|a|e|da|de|ta|te|dan|den|tan|ten|in|un|la|le)|y(i|u|a|e|la|le|in|un)|ki)?$/;

const OGE_WORD = new RegExp(`^(?:${OGELER.map((o) => o.kok).join('|')})\\w*$`);
/** Sözlükteki öğe sözcüğü (yazım düzeltmesi bu sözcükleri değiştirmez: "kitabimi" → "kitabini" olmasın). */
export function isOgeWord(word: string): boolean {
  return OGE_WORD.test(word);
}

/** Ek kuralına uymayan belirtme durumları: ünsüz yumuşaması (kitap → kitabı) ve iyelikli tamlama (dil kursu → dil kursunu). */
const BEL: Readonly<Record<string, string>> = {
  'YouTube kanalı': 'YouTube kanalını', 'kuaför salonu': 'kuaför salonunu', 'dil kursu': 'dil kursunu', 'doğum günü': 'doğum gününü',
  yazlık: 'yazlığı', dükkân: 'dükkânı', kitap: 'kitabı', köpek: 'köpeği',
};

export type AnaOge = {
  readonly id: string; readonly np: string; readonly konu: Topic; readonly w: number;
  /** Kart cümlesine giriş öbeği, büyük harfle başlar ("Patronunuzla ilişkinizde", "Arabanızı satma düşünceniz konusunda"). */
  readonly yer: string;
  readonly kisi?: boolean;
  /** Öğe soruyu soranın değil bir yakınının ("torununuzun okulu"): aile ilişkisi öbekte zaten anılır. */
  readonly yakin?: boolean;
};

/** Öğenin sahibi olan yakın (birinci şahıs iyelikli: "torunumun okulu", "çocuğumu okula"); katlanmış metin. */
const YAKIN: ReadonlyArray<readonly [RegExp, string]> = [
  [/\btorun(um|larim)/, 'torununuzun'], [/\bcocuklarim/, 'çocuklarınızın'], [/\bcocug(um)/, 'çocuğunuzun'], [/\bogl(um)/, 'oğlunuzun'],
  [/\bkiz(im)/, 'kızınızın'], [/\bkardes(im|lerim)/, 'kardeşinizin'], [/\byegen(im)/, 'yeğeninizin'],
];

/**
 * Ana öğe: katlanmış metinde ilk eşleşen sözlük öğesi; eylem varsa "…-ı X-me düşünceniz", yoksa iyelikli ya da kısa öbek.
 * `null`: sözlükte öğe yok (yorum konu ya da odak adıyla bağlanır).
 */
export function anaOgeOf(text: string): AnaOge | null {
  const t = ` ${text} `;
  let best: { o: Oge; at: number; end: number; rest: string } | null = null;
  for (const o of OGELER) {
    const re = new RegExp(`\\b(?:${o.kok})(\\w*)`, 'g');
    for (let m = re.exec(t); m; m = re.exec(t)) {
      // Son grup ek kısmıdır (kök deseninde alternatif grupları olabilir: "ikinci el (araba|arac)")
      const tail = m[m.length - 1] ?? '';
      if (!SUFFIX.test(tail)) continue;
      if (!best || m.index < best.at) best = { o, at: m.index, end: m.index + m[0].length, rest: tail };
      break;
    }
  }
  if (!best) return null;
  const { o } = best;
  // Kökün kendisi de eklerin bir parçası olabilir ("araba" + "mi"); kökü aşan kısım ek sayılır
  const rest = best.rest;
  const poss = POSS1.test(rest);
  const acc = !poss && ACC.test(rest);
  // Eylem nesnenin hemen ardından gelmeli (Türkçe nesne + eylem; en çok iki sözcük sonra): "burs alamazsam okulu bırakmak"
  // sorusunda "bırakmak" bursun değil okulun eylemidir
  const after = ` ${t.slice(best.end).trim().split(' ').slice(0, 2).join(' ')} `;
  const verb = EYLEMLER.find((e) => e.re.test(after));
  const np = verb
    ? poss ? `${ek(o.iyelik, 'accusative', { proper: false })} ${verb.ad} ${verb.son ?? 'düşünceniz'}`
      : acc ? `${BEL[o.ad] ?? ek(o.ad, 'accusative', { proper: o.ad === 'Erasmus' })} ${verb.ad} ${verb.son ?? 'düşünceniz'}`
      : `${o.ad} ${verb.ad} ${verb.son ?? 'düşünceniz'}`
    : poss && !o.kisi ? o.iyelik : o.tek;
  // Eylemli öbekte ("okulu bırakma düşünceniz") yer öbeği öbeğin kendisinden kurulur
  const yer = !verb && o.yer ? o.yer : `${np.charAt(0).toLocaleUpperCase('tr')}${np.slice(1)} konusunda`;
  // Denetçi 9b1d560: "Torunumu özel okula mı verelim" sorusunda okul soranın değil torunun; "okul hayatınız" denmez
  const before = t.slice(0, best.at);
  const yakin = o.ucuncu && !poss ? YAKIN.find(([re]) => re.test(before))?.[1] : undefined;
  if (yakin) {
    const ynp = `${yakin} ${o.ucuncu}`;
    return { id: o.id, np: ynp, konu: o.konu, w: o.w ?? 1.2, yer: `${ynp.charAt(0).toLocaleUpperCase('tr')}${ynp.slice(1)} konusunda`, yakin: true };
  }
  return { id: o.id, np, konu: o.konu, w: o.w ?? 1.2, yer, ...(o.kisi ? { kisi: true } : {}) };
}
