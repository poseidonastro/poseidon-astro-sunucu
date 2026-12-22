import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { localized } from '../../i18n/locale.ts';
import { BANNED } from './tarot.ts';

/**
 * Astroloji yorum kütüphanesi: backend/content/astro/. Sunucu açılırken zod ile doğrulanır.
 * Metinler sembolik/geleneksel anlamlardır; kişiye özel kesin hüküm içermez (avukat görüşü m.10).
 */

export const ASTRO_DIR = new URL('../../../content/astro/', import.meta.url);

export const ASTRO_PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
export const ASTRO_SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'] as const;
export const HOUSE_NUMBERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const;
/** Açı çiftleri: gezegen sırasına göre (a önce). 45 çift. */
export const PLANET_PAIRS: readonly string[] = ASTRO_PLANETS.flatMap((a, i) => ASTRO_PLANETS.slice(i + 1).map((b) => `${a}-${b}`));

const Text = z.string().min(60).max(320);
const keyed = <K extends string, V extends z.ZodType>(keys: readonly K[], value: V) => z.object(Object.fromEntries(keys.map((k) => [k, value])) as Record<K, V>).strict();

const PlanetSignFile = z.object({ aciklama: z.string(), metinler: keyed(ASTRO_PLANETS, keyed(ASTRO_SIGNS, Text)) }).strict();
const PlanetHouseFile = z.object({ aciklama: z.string(), metinler: keyed(ASTRO_PLANETS, keyed(HOUSE_NUMBERS, Text)) }).strict();
const AscendantFile = z.object({ aciklama: z.string(), metinler: keyed(ASTRO_SIGNS, Text) }).strict();
const AspectFile = z
  .object({ aciklama: z.string(), metinler: keyed(PLANET_PAIRS, z.object({ kavusum: Text, uyumlu: Text, zorlayici: Text }).strict()) })
  .strict();
const Variants = z.array(z.string().min(10)).min(1);
const SummaryFile = z
  .object({
    aciklama: z.string(),
    cerceve: Variants,
    'harita-yoneticisi': Variants,
    'element-baskin': keyed(['ateş', 'toprak', 'hava', 'su'] as const, Text),
    'element-eksik': keyed(['ateş', 'toprak', 'hava', 'su'] as const, Text),
    'nitelik-baskin': keyed(['öncü', 'sabit', 'değişken'] as const, Text),
    yigilma: Variants,
    'yarimkure-alt': Variants,
    'yarimkure-ust': Variants,
    asalet: keyed(['yonetim', 'yucelim', 'zarar', 'dusus'] as const, Variants),
    'geri-hareket': Variants,
    'saat-bilinmiyor': Variants,
    /** Saatsiz harita, Ay gün boyu aynı burçta (moonDayRange.burcDegisiyor = false). */
    'saat-bilinmiyor-ay-sabit': Variants,
    /** Eşitlik (denetim 06.12.2026): {elementler}/{nitelikler} ve {temalar}; "baskın" denmez. */
    'element-esit': z.array(z.string().min(10).refine((t) => t.includes('{elementler}') && t.includes('{temalar}'))).min(2),
    'nitelik-esit': z.array(z.string().min(10).refine((t) => t.includes('{nitelikler}') && t.includes('{temalar}'))).min(2),
    'premium-not': Variants,
    kapanis: Variants,
    /** Talimat 7/8: Tepe Noktası (MC) burcu — meslek ve yönelim. */
    mc: keyed(ASTRO_SIGNS, Text),
    /** Talimat 7/8: harita formasyonları ({gezegenler}, {odak}). Stelyum "yigilma" kalıbını kullanır. */
    formasyon: keyed(['buyuk-ucgen', 't-kare', 'buyuk-hac', 'yod', 'ucurtma', 'mistik-dikdortgen', 'kucuk-ucgen'] as const, Variants),
    /** Talimat 7/8: genel sentez ({element}, {nitelik}, {gunes}, {ay}, {yukselen}). */
    sentez: Variants,
  })
  .strict();

const ASPECT_CLASSES = ['kavusum', 'uyumlu', 'zorlayici'] as const;
const TARGETS = [...ASTRO_PLANETS, 'ascendant', 'midheaven'] as const;
// Transit analizi (23.11.2026): Ay transitleri kullanıcı tercihine bağlı; kalıpları da kütüphanede.
const TRANSITING = ['moon', 'sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
const Phrase = z.string().min(5).max(80);
const TransitFile = z
  .object({
    aciklama: z.string(),
    cerceve: Variants,
    yok: Variants,
    hedef: keyed(TARGETS, Phrase),
    gezegen: keyed(TRANSITING, keyed(ASPECT_CLASSES, Text.refine((t) => t.includes('{hedef}'), 'kalıpta {hedef} olmalı'))),
    ozel: z.record(z.string().regex(/^[a-z]+-[a-z]+-(kavusum|uyumlu|zorlayici)$/), Text),
    kapanis: Variants,
    /** Transit analizi: gezegen anahtar kavramları, açıların sembolik anlamı, yaşam alanı ve bütüncül yorum kalıpları. */
    anahtar: keyed(TRANSITING, Phrase),
    'aci-anlami': keyed(['conjunction', 'opposition', 'square', 'trine', 'sextile'] as const, Text),
    'yasam-alani': Variants,
    butuncul: z
      .object({
        'genel-uyumlu': Variants, 'genel-zorlayici': Variants, 'genel-dengeli': Variants, 'genel-sakin': Variants,
        tema: Variants, destek: Variants, gerilim: Variants, zamanlama: Variants, oneri: Variants,
      })
      .strict(),
  })
  .strict();
const SynastryFile = z
  .object({
    aciklama: z.string(),
    cerceve: Variants,
    rol: keyed(TARGETS, Phrase),
    dinamik: keyed(ASPECT_CLASSES, Variants),
    /** İki kişinin aynı gezegeni arasındaki açı (Ay–Ay gibi): "İkinizin {gezegen}…" */
    'dinamik-ayni': keyed(ASPECT_CLASSES, Variants),
    'ev-alani': keyed(HOUSE_NUMBERS, Phrase),
    'ev-kalip': Variants,
    denge: keyed(['uyumlu', 'zorlayici', 'dengeli'] as const, Text),
    kapanis: Variants,
  })
  .strict();
const SolarReturnFile = z.object({ aciklama: z.string(), yukselen: keyed(ASTRO_SIGNS, Text), gunesEv: keyed(HOUSE_NUMBERS, Text), ayEv: keyed(HOUSE_NUMBERS, Text) }).strict();
const ProgressionFile = z
  .object({ aciklama: z.string(), ayBurc: keyed(ASTRO_SIGNS, Text), gunesBurc: keyed(ASTRO_SIGNS, Text), aci: keyed(ASPECT_CLASSES, Text) })
  .strict();

/** Sinastri yorum kütüphanesi (sinastri talimatı §6): çifte özgü metinler, düğüm/Chiron, burç satırları, menü metinleri. */
const SYN_POINTS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'ascendant', 'midheaven', 'northNode', 'chiron'] as const;
const SynText = z.string().min(40).max(420);
const SynNatures = z.object({ uyumlu: SynText, zorlayici: SynText, kavusum: SynText }).strict();
const SynNode = z.object({ kavusum: SynText, karsit: SynText, kare: SynText }).strict();
const SignLines = keyed(ASTRO_SIGNS, z.string().min(30).max(200));
const Balance4 = keyed(['destek', 'zor', 'dengeli', 'yok'] as const, z.string().min(40));
const SynastryTextFile = z
  .object({
    aciklama: z.string(),
    nokta: keyed(SYN_POINTS, z.object({ ad: z.string(), iyelik: z.string(), anlam: z.string().min(8) }).strict()),
    aci: keyed(['conjunction', 'opposition', 'square', 'trine', 'sextile'] as const, z.string()),
    'genel-nitelik': keyed(ASPECT_CLASSES, Variants),
    orb: keyed(['dar', 'orta', 'genis'] as const, z.string().min(20)),
    kusaksal: z.string().min(40),
    'saate-bagli': z.string().min(40),
    cift: z.record(z.string().regex(/^[a-zA-Z]+-[a-zA-Z]+$/), SynNatures),
    dugum: SynNode,
    kiron: SynNode,
    'ay-burc': SignLines,
    'merkur-burc': SignLines,
    'venus-burc': SignLines,
    'mars-burc': SignLines,
    'ev-birlesik': z.string().min(40),
    menu: z.object({
      genel: z.object({
        giris: z.string(), sentez: Balance4,
        alan: keyed(['duygusal', 'iletisim', 'ask', 'evlilik', 'karmik'] as const, z.string()),
        'alan-durum': Balance4.or(keyed(['destek', 'zor', 'dengeli', 'yok'] as const, z.string())),
        oneri: keyed(['duygusal', 'iletisim', 'ask', 'evlilik', 'karmik', 'genel'] as const, z.string().min(20)),
      }).strict(),
      ask: z.object({ giris: z.string().min(40), 'giris-diger': z.string().min(40) }).strict(),
      duygusal: z.object({ giris: z.string().min(40) }).strict(),
      iletisim: z.object({ giris: z.string().min(40) }).strict(),
      evlilik: z.object({ giris: z.string().min(40), 'giris-diger': z.string().min(40) }).strict(),
      karmik: z.object({ giris: z.string().min(40) }).strict(),
      acilar: z.object({ giris: z.string().min(40) }).strict(),
      evler: z.object({ giris: z.string().min(40) }).strict(),
      sentez: Balance4,
    }).strict(),
    iliski: keyed(['romantik', 'evlilik', 'arkadaslik', 'aile', 'is', 'genel'] as const, z.string().min(40)),
    cerceve: z.string().min(40),
  })
  .strict();

/** Solar Return yorum kütüphanesi (Aşama 6): nokta anlamları, ev alanları, MC ve Ay burç satırları, yönetici, köşe ev, natal ev,
 * çapraz açı, stelyum, tekrar ve sentez kalıpları. */
const SR_POINTS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'ascendant', 'midheaven'] as const;
const SrSign = keyed(ASTRO_SIGNS, z.string().min(40).max(220));
const SolarReturnTextFile = z
  .object({
    aciklama: z.string(),
    nokta: keyed(SR_POINTS, z.object({ ad: z.string(), anlam: z.string().min(6) }).strict()),
    ev: keyed(HOUSE_NUMBERS, z.string().min(8)),
    'mc-burc': SrSign,
    'ay-burc': SrSign,
    yonetici: z.string().min(40),
    'mc-yonetici': z.string().min(40),
    kose: z.string().min(40),
    'natal-ev': z.string().min(40),
    capraz: keyed(['uyumlu', 'zorlayici', 'kavusum'] as const, z.string().min(40)),
    stelyum: z.string().min(40),
    tekrar: z.object({ yukselen: z.string().min(40), ay: z.string().min(40), eksen: z.string().min(40) }).strict(),
    sentez: z.object({ giris: z.string(), tek: z.string(), iki: z.string(), dagitik: z.string(), kapanis: z.string() }).strict(),
    aci: keyed(['conjunction', 'opposition', 'square', 'trine', 'sextile'] as const, z.string()),
    alanlar: keyed(['ask', 'kariyer', 'para', 'aile', 'yaraticilik', 'egitim', 'esenlik'] as const, z.object({ ad: z.string(), giris: z.string().min(40), evler: z.record(z.string().regex(/^\d{1,2}$/), z.string().min(10)) }).strict()),
    'alan-kalip': z.object({
      ev: z.string().min(40), gezegen: z.string().min(30), bos: z.string().min(40), aci: z.string().min(40), natal: z.string().min(40), onceki: z.string().min(40), 'onceki-yonetici': z.string().min(40), 'ev-yonetici': z.string().min(40),
      nitelik: keyed(['uyumlu', 'zorlayici', 'kavusum'] as const, z.string()),
      yogunluk: keyed(['yuksek', 'orta', 'dusuk'] as const, z.string().min(40)),
    }).strict(),
    zaman: z.object({ donem: z.string().min(40), sakin: z.string().min(40) }).strict(),
  })
  .strict();

/** İlerletilmiş Haritalar yorum kütüphanesi (talimat §12, Aşama 7): parça metinler; tek başına burç metni yok. */
const PROG_POINTS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'chiron', 'northNode', 'southNode', 'ascendant', 'midheaven'] as const;
const PROG_PHASES = ['yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'dolunay', 'kuculen-siskin', 'son-dordun', 'balzamik'] as const;
const PT = z.string().min(30);
const ProgressionTextFile = z
  .object({
    aciklama: z.string(),
    gezegen: keyed(PROG_POINTS, z.object({ ad: z.string().min(2), rol: z.string().min(8) }).strict()),
    burcNitelik: keyed(ASTRO_SIGNS, z.string().min(15)),
    kalip: z.object({
      konum: PT, natalEv: PT, ipEv: PT, yonetici: PT, natalAci: PT, geri: PT, istasyon: PT, burcDegisimi: PT,
      aci: keyed(ASPECT_CLASSES, PT), ipAci: keyed(ASPECT_CLASSES, PT),
      yaklasma: z.object({ yaklasan: z.string().min(5), yaklasanTarihsiz: z.string().min(5), ayrilan: z.string().min(5), tam: z.string().min(2) }).strict(),
      faz: keyed(PROG_PHASES, PT),
      alanVurgu: PT, anaTema: PT, anaTemaBos: PT, bos: PT, alanEv: PT,
      degisim: z.object({ aci: z.string().min(15), ipAci: z.string().min(15), burc: PT, ev: PT, ipEv: PT, faz: z.string().min(15), istasyonGeri: PT, istasyonIleri: PT, yok: PT }).strict(),
      yontem: PT, kapanis: PT,
    }).strict(),
  })
  .strict();

/** Genel Özet (talimat: Tüm modüllerde Genel Özet standardı): ad öbekleri + modül kalıpları. */
const GenelOzetFile = z.object({
  aciklama: z.string(),
  burc: keyed(ASTRO_SIGNS, Phrase),
  gezegen: keyed(ASTRO_PLANETS, Phrase),
  element: keyed(['ateş', 'toprak', 'hava', 'su'] as const, Phrase),
  nitelik: keyed(['öncü', 'sabit', 'değişken'] as const, Phrase),
  transit: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  sinastri: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  sr: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  prog: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  gunluk: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  gokyuzu: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  haftalik: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  kompozit: z.record(z.string().regex(/^[a-z-]+$/), Variants),
  'prog-faz': z.record(z.string().regex(/^[a-z-]+$/), Phrase),
  'sinastri-nokta': keyed(['ascendant', 'midheaven', 'northNode', 'chiron'] as const, Phrase),
  'sinastri-konu': z.record(z.string().regex(/^[a-z-]+$/), Phrase),
  natal: keyed(['giris', 'giris-ayni', 'yukselen', 'yukselen-ayni', 'saat-yok', 'denge', 'denge-kisa', 'yonetici', 'yerlesim', 'yerlesim-ayni', 'yerlesim-ortak', 'destek', 'destek-tek', 'destek-yalin', 'kavusum', 'kavusum-tek', 'kavusum-yalin', 'zorlayici', 'zorlayici-tek', 'zorlayici-yalin', 'formasyon', 'eksik', 'mc', 'mc-ayni', 'kapanis', 'denge-esit', 'nitelik-tek', 'nitelik-esit', 'kapanis-esit', 'kapanis-kisa'] as const, Variants),
}).strict();
export type GenelOzetLibrary = z.infer<typeof GenelOzetFile>;

/** Natal ek metinleri (K97: ek kaynakla tamamlanan alanlar; mevcut metinler değişmez). Yalnız ayrıntılı (Premium) natal yorumda. */
const H12 = Array.from({ length: 12 }, (_, i) => String(i + 1));
const Long = z.string().min(60).max(420);
const NodePair = z.object({ kuzeyIlk: Long, kuzeyIkinci: Long }).strict();
export const NatalEkFile = z.object({
  aciklama: z.string(),
  yoneticiEv: keyed(H12, Long),
  iliskiYoneticiEv: keyed(H12, Long),
  meslekYoneticiEv: keyed(H12, Long),
  ayFazi: keyed(['new', 'waxingCrescent', 'firstQuarter', 'waxingGibbous', 'full', 'waningGibbous', 'lastQuarter', 'waningCrescent'] as const, Long),
  dugumEksen: keyed(['1-7', '2-8', '3-9', '4-10', '5-11', '6-12'] as const, NodePair),
  dugumBurc: keyed(['koc-terazi', 'boga-akrep', 'ikizler-yay', 'yengec-oglak', 'aslan-kova', 'basak-balik'] as const, NodePair),
  kironEv: keyed(H12, Long),
  /** coklu: birden çok gezegen kendi burcunda (ayrı son dispozitörler); dongu yalnız gerçek ≥ 3'lü döngüde. */
  dispozitor: z.object({ son: z.array(Long).min(1), dongu: z.array(Long).min(1), karsilikli: z.array(Long).min(1), coklu: z.array(Long).min(2) }).strict(),
  /** Aynı ev ≥ 2 kez anlatıldıktan sonra ev yöneticisi / Chiron bölümünün kısa bağlantı cümlesi ({ev}, {konu}). */
  evTekrar: z.array(z.string().min(60).max(300).refine((t) => t.includes('{ev}') && t.includes('{konu}'))).min(3),
  /** Burç ve ev metninin tonu ters düştüğünde eklenen bağlayıcı cümle. */
  evKarsitlik: z.array(z.string().min(40).max(240)).min(3),
  /** Açı türünün kendi işlevi (kare ile karşıt, üçgen ile altmışlık mevcut metinlerde birleşik; K97). */
  aciTuru: keyed(['conjunction', 'sextile', 'square', 'trine', 'opposition'] as const, z.array(Long).min(1)),
  /** Gezegen dağılım modelleri (astroloji ek kaynağı 06.1A; motor: astrology/distribution.ts). Odak kalıpları sap/dış/öncü gezegen için. */
  dagilim: z.object({
    modeller: keyed(['daginik', 'kase', 'kova', 'lokomotif', 'tahterevalli', 'demet', 'yelpaze', 'sacayak'] as const, z.array(z.string().min(400).max(1100)).min(2)),
    odak: keyed(['kova', 'yelpaze', 'lokomotif'] as const, z.array(z.string().min(120).max(420).refine((t) => ['{gezegen}', '{gezegenTema}', '{ev}', '{evTema}'].every((v) => t.includes(v)))).min(2)),
    /** Cümle içine yerleşen ev alanı öbekleri (nokta ile bitmez). */
    evTema: keyed(H12, z.string().min(5).max(80)),
  }).strict().optional(),
}).strict();
export type NatalEk = z.infer<typeof NatalEkFile>;

/** Element ve Nitelikler modülü (talimat 02.12.2026): element/nitelik/polarite metinleri, kalıplar ve doğal taş kütüphanesi. */
const EL_KEYS = ['ates', 'toprak', 'hava', 'su'] as const;
const S = (min: number, max = 600) => z.string().min(min).max(max);
const Oneriler = z.array(S(4, 90)).length(6);
const Stone = z.object({ id: z.string().regex(/^[a-z-]+$/), ad: S(3, 40), uluslararasi: S(3, 40), anlam: S(20, 160), kullanim: S(20, 200) }).strict();
export const ElementNitelikFile = z.object({
  aciklama: z.string(),
  element: keyed(EL_KEYS, z.object({
    ad: S(2, 10), tema: S(10, 80), ozu: S(60), mizac: S(80), motivasyon: S(60), yapici: S(80), asiri: S(60), dusuk: S(60), gunluk: S(60),
    potansiyel: S(60), golge: S(60), dusukGolge: S(40), dengeAciklama: S(60), dengeOneri: Oneriler, destekAciklama: S(60), destekOneri: Oneriler,
    iliski: S(80), farkliYaklasim: S(80), fazlaGunluk: S(60), destekNeden: S(60), guc: S(40),
    baskinGunluk: S(80), eksikFarkindalik: S(60), potansiyelAlan: S(60), renkCesitlendirme: S(60), destekGunluk: S(80), tasTema: S(60),
  }).strict()),
  cift: keyed(['ates-toprak', 'ates-hava', 'ates-su', 'toprak-hava', 'toprak-su', 'hava-su'] as const, S(60)),
  nitelik: keyed(['oncu', 'sabit', 'degisken'] as const, z.object({ ad: S(4, 10), tema: S(5, 60), ozu: S(60), baskin: S(80), dusuk: S(60), karar: S(60), potansiyel: S(40), golge: S(40), davranis: S(60), esneklik: S(60) }).strict()),
  polarite: z.object({ not: S(40), aktif: S(40), alici: S(40), aktifBaskin: S(80), aliciBaskin: S(80), esit: S(60), yakin: S(40), birlikte: S(40), aktifGuc: S(40), aliciGuc: S(40), esitGuc: S(40) }).strict(),
  polariteNitelik: keyed(['aktif-oncu', 'aktif-sabit', 'aktif-degisken', 'alici-oncu', 'alici-sabit', 'alici-degisken', 'esit-oncu', 'esit-sabit', 'esit-degisken'] as const, S(60)),
  burc: keyed(ASTRO_SIGNS, z.object({ kombinasyon: S(7, 20), ifade: S(30, 160) }).strict()),
  gosterge: z.record(z.string(), z.object({ ad: S(2, 30), rol: S(4, 60) }).strict()),
  evTema: keyed(HOUSE_NUMBERS, S(5, 60)),
  asalet: keyed(['yonetim', 'yucelim', 'zarar', 'dusus'] as const, S(20, 160)),
  aci: keyed(['conjunction', 'sextile', 'trine', 'square', 'opposition'] as const, S(20, 160)),
  kalip: z.record(z.string().regex(/^[a-zA-Z]+$/), S(10, 500)),
  taslar: keyed(EL_KEYS, z.array(Stone).length(5)),
  tasNotu: S(100, 600),
}).strict();
export type ElementNitelikLibrary = z.infer<typeof ElementNitelikFile>;


/** İlerletilmiş Ay Döngüleri modülü (talimat 03.12.2026): faz, burç, ev, geçiş, açı, yönetici metinleri ve sentez kalıpları. */
const MOON_PHASE_KEYS = ['yeni-ay', 'hilal', 'ilk-dordun', 'buyuyen-siskin', 'dolunay', 'kuculen-siskin', 'son-dordun', 'balzamik'] as const;
const MOON_ASPECT_KEYS = ['conjunction', 'sextile', 'square', 'trine', 'opposition', 'semisextile', 'semisquare', 'sesquiquadrate', 'quincunx'] as const;
const MOON_POINT_KEYS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'chiron', 'northNode', 'southNode', 'ascendant', 'midheaven'] as const;
export const ProgressedMoonFile = z.object({
  aciklama: z.string(),
  fazAd: keyed(MOON_PHASE_KEYS, S(4, 30)),
  natalFaz: keyed(MOON_PHASE_KEYS, z.object({ ozet: S(20, 120), metin: S(150, 600) }).strict()),
  ipFaz: keyed(MOON_PHASE_KEYS, z.object({ tema: S(10, 60), ozet: S(40, 200), metin: S(250, 800), guc: S(20, 120), golge: S(20, 120), gecis: S(60, 300), firsatCumle: S(60, 300), dikkatCumle: S(60, 300) }).strict()),
  asama: z.object({ erken: S(40, 300), orta: S(30, 300), gec: S(40, 300) }).strict(),
  karsilastirma: z.object({ ayni: S(60), 'buyuyen-buyuyen': S(60), 'kuculen-kuculen': S(60), 'buyuyen-kuculen': S(60), 'kuculen-buyuyen': S(60), not: S(40) }).strict(),
  burc: keyed(ASTRO_SIGNS, z.object({ duygusal: S(150, 700), ihtiyac: S(10, 80), guc: S(10, 80), golge: S(10, 80), gecis: S(60, 300), firsatCumle: S(60, 300), dikkatCumle: S(60, 300) }).strict()),
  natalEv: keyed(HOUSE_NUMBERS, z.object({ alan: S(10, 60), metin: S(120, 500), firsat: S(10, 80), zorluk: S(5, 80) }).strict()),
  ipEv: keyed(HOUSE_NUMBERS, S(60, 300)),
  evGecisi: keyed(HOUSE_NUMBERS, S(60, 300)),
  aci: keyed(MOON_ASPECT_KEYS, z.object({ ad: S(3, 40), dogasi: S(10, 80) }).strict()),
  gezegen: keyed(MOON_POINT_KEYS, z.object({ ad: S(2, 30), tema: S(5, 80) }).strict()),
  asalet: z.object({ yonetim: S(40), yucelim: S(40), zarar: S(40), dusus: S(40), notr: S(40), not: S(40) }).strict(),
  yonetici: keyed(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const, S(40, 300)),
  kalip: z.record(z.string().regex(/^[a-zA-Z]+$/), S(10, 700)),
  // Nihai kalite talimatı (03.12.2026) §12–§24: sentez, açı, dispozitör, gelişim dönemi ve genel değerlendirme metinleri
  fazAnahtar: keyed(MOON_PHASE_KEYS, z.object({ ad: S(4, 30), ablatif: S(4, 30), datif: S(4, 30), natalEgilim: S(20, 120), ipIstek: S(15, 120) }).strict()),
  fazIliski: keyed(['0', '1', '2', '3', '4', '5', '6', '7'] as const, S(150, 700)),
  fazIliskiKisa: keyed(['0', '1', '2', '3', '4', '5', '6', '7'] as const, S(10, 100)),
  evKisa: keyed(HOUSE_NUMBERS, S(10, 80)),
  noktaAci: keyed(MOON_POINT_KEYS, z.object({ kavusum: S(60, 300), uyumlu: S(60, 300), gergin: S(60, 300), duygu: S(40, 300), firsat: S(40, 300), dikkat: S(40, 300) }).strict()),
  aciDinamik: keyed(MOON_ASPECT_KEYS, S(60, 300)),
  aciBaglam: z.object({ natal: S(40), ilerletilmis: S(40), yaklasan: S(20), tam: S(20), uzaklasan: S(20), minor: S(20), pencere: S(20), pencereAcik: S(20) }).strict(),
  dispozitor: z.object({ yonetim: S(40), yucelim: S(40), zarar: S(40), dusus: S(40), notr: S(40), ev: S(40), evNatal: S(40), acilar: S(40), aciYok: S(40), ayIliski: S(20), ayIliskiYok: S(40), oglakOlumlu: S(40) }).strict(),
  oncelik: z.object({
    aciklama: z.string(),
    faz: keyed(MOON_PHASE_KEYS, z.number().min(0).max(1000)),
    burc: z.number().min(0), 'natal-ev': z.number().min(0), 'ip-ev': z.number().min(0),
    aci: z.record(z.string(), z.number().min(0)), hedef: z.record(z.string(), z.number().min(0)),
    yoneticiEk: z.number().min(0), pencereGun: z.number().min(1).max(90), devamGun: z.number().min(1), anaEsik: z.number().min(0),
  }).strict(),
  donem: z.object({ ana: S(10), eslik: S(10), yoneticiBag: S(40), ardindan: S(20), sentez: S(20), not: S(40), devam: S(10) }).strict(),
  genel: z.object({ giris: S(20), iliski: S(20), duygu: S(20), alan: S(20), alanIp: S(10), ritimUyum: S(40), ritimFark: S(40), asama: S(10), yonetici: S(20), aci: S(20), aciYok: S(40), gelecek: S(20), donem: S(20), kapanis: S(40), dongu: S(40), natal: S(10), aciDinamik: S(3), sonraki: S(10), element: S(3), yoneticiAy: S(40), burcGecis: S(40) }).strict(),
  alanCumle: z.object({ farkli: S(40), ayni: S(40), yalnizNatal: S(20) }).strict(),
  asaletKisa: z.object({ yonetim: S(5), yucelim: S(5), zarar: S(5), dusus: S(5), notr: S(5) }).strict(),
  kartBaslik: z.object({ ayni: S(5), farkli: S(5) }).strict(),
  bilgi: z.object({ saatHassasiyeti: S(80) }).strict(),
  elementDuygu: z.object({ ates: S(80), toprak: S(80), hava: S(80), su: S(80) }).strict(),
  nitelikDuygu: z.object({ oncu: S(60), sabit: S(60), degisken: S(60) }).strict(),
  sentez: z.object({ fazEv: S(40), burcEv: S(40), evGiris: S(10), ipEvAlan: S(20), ipEvFaz: S(40), acisal: S(40), oran: S(10), ayDispozitorEv: S(40), ayDispozitorIp: S(10), ayDispozitorAci: S(40), ayKendi: S(40), gucBirlesim: S(40), dikkatBirlesim: S(40), evSure: S(40), evSureIp: S(40), natalKaynak: S(30) }).strict(),
  genelOneri: keyed(MOON_PHASE_KEYS, S(60, 300)),
  elementGuc: z.object({ ates: S(80), toprak: S(80), hava: S(80), su: S(80) }).strict(),
  elementDikkat: z.object({ ates: S(80), toprak: S(80), hava: S(80), su: S(80) }).strict(),
  ipEvDerin: keyed(HOUSE_NUMBERS, S(60, 300)),
  burcKarsilastirma: z.object({ ayni: S(60), ayniElement: S(60), farkli: S(60) }).strict(),
}).strict();
export type ProgressedMoonLibrary = z.infer<typeof ProgressedMoonFile>;

export type AstroLibrary = {
  /** K97 ek metinleri; dosya yoksa null. */
  readonly natalEk: NatalEk | null;
  /** Element ve Nitelikler modülü (talimat 02.12.2026). */
  readonly elementNitelik: ElementNitelikLibrary;
  /** İlerletilmiş Ay Döngüleri modülü (talimat 03.12.2026). */
  readonly ilerletilmisAy: ProgressedMoonLibrary;
  readonly genelOzet: GenelOzetLibrary;
  readonly progressionText: z.infer<typeof ProgressionTextFile>;
  readonly solarReturnText: z.infer<typeof SolarReturnTextFile>;
  readonly transit: z.infer<typeof TransitFile>;
  readonly synastry: z.infer<typeof SynastryFile>;
  readonly synastryText: z.infer<typeof SynastryTextFile>;
  readonly solarReturn: z.infer<typeof SolarReturnFile>;
  readonly progression: z.infer<typeof ProgressionFile>;
  readonly planetSign: z.infer<typeof PlanetSignFile>['metinler'];
  readonly planetHouse: z.infer<typeof PlanetHouseFile>['metinler'];
  readonly ascendant: z.infer<typeof AscendantFile>['metinler'];
  readonly aspects: z.infer<typeof AspectFile>['metinler'];
  readonly summary: z.infer<typeof SummaryFile>;
  readonly version: string;
};

/** Kütüphanedeki tüm metinler (dil denetimi için), dosya ve anahtar yoluyla. */
export function astroTexts(lib: AstroLibrary): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  const walk = (prefix: string, v: unknown) => {
    if (typeof v === 'string') out.push({ where: prefix, text: v });
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${prefix}[${i}]`, x));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'aciklama') walk(prefix ? `${prefix}.${k}` : k, x);
  };
  walk('gezegen-burc', lib.planetSign);
  walk('gezegen-ev', lib.planetHouse);
  walk('yukselen', lib.ascendant);
  walk('acilar', lib.aspects);
  walk('ozet', lib.summary);
  walk('transit', lib.transit);
  walk('sinastri', lib.synastry);
  walk('sinastri-yorum', lib.synastryText);
  walk('solar-return', lib.solarReturn);
  walk('solar-return-yorum', lib.solarReturnText);
  walk('progresyon', lib.progression);
  walk('ilerletilmis-yorum', lib.progressionText);
  walk('genel-ozet', lib.genelOzet);
  if (lib.natalEk) walk('natal-ek', lib.natalEk);
  walk('element-nitelik', lib.elementNitelik);
  walk('ilerletilmis-ay', lib.ilerletilmisAy);
  return out;
}

/** Yasaklı ifade denetimi (tarot ile aynı kurallar). Özet çerçeve/kapanışta "kesin … değildir" olumsuz kullanımı serbesttir. */
export function astroProblems(lib: AstroLibrary): string[] {
  const problems: string[] = [];
  for (const { where, text } of astroTexts(lib)) {
    for (const [i, b] of BANNED.entries()) {
      if (i === 0 && /^(ozet|transit|sinastri)\.(cerceve|kapanis|premium-not)/.test(where)) continue;
      if (b.re.test(text)) problems.push(`${where}: ${b.why} → ${text}`);
    }
  }
  return problems;
}

export const ASTRO_EN_DIR = new URL('../../../content/en/astro/', import.meta.url);

/** İki dilli kütüphane: metinler isteğin dilinden gelir. Sürüm Türkçe içerikten: kalıp seçimi iki dilde aynı kalır. */
export function loadAstroLibrary(dir: URL = ASTRO_DIR): AstroLibrary {
  const tr = loadAstroFiles(dir);
  if (dir.href !== ASTRO_DIR.href) return tr;
  return localized(tr, { ...loadAstroFiles(dir, ASTRO_EN_DIR), version: tr.version });
}

/** `overlay`: aynı adlı İngilizce dosyanın üst düzey anahtarları Türkçenin yerine geçer (eksikler dil testiyle bulunur). */
function loadAstroFiles(dir: URL, overlay?: URL): AstroLibrary {
  const hash = createHash('sha256');
  const read = <T>(file: string, schema: z.ZodType<T>): T => {
    const raw = readFileSync(new URL(file, dir), 'utf8');
    hash.update(raw);
    const base = JSON.parse(raw) as object;
    const over = overlay && existsSync(new URL(file, overlay)) ? (JSON.parse(readFileSync(new URL(file, overlay), 'utf8')) as object) : null;
    return schema.parse(over ? { ...base, ...over } : base);
  };
  const planetSign = read('gezegen-burc.json', PlanetSignFile).metinler;
  const planetHouse = read('gezegen-ev.json', PlanetHouseFile).metinler;
  const ascendant = read('yukselen.json', AscendantFile).metinler;
  const aspects = read('acilar.json', AspectFile).metinler;
  const summary = read('ozet.json', SummaryFile);
  const transit = read('transit.json', TransitFile);
  const synastry = read('sinastri.json', SynastryFile);
  const synastryText = read('sinastri-yorum.json', SynastryTextFile);
  const solarReturn = read('solar-return.json', SolarReturnFile);
  const solarReturnText = read('solar-return-yorum.json', SolarReturnTextFile);
  const progression = read('progresyon.json', ProgressionFile);
  const progressionText = read('ilerletilmis-yorum.json', ProgressionTextFile);
  const genelOzet = read('genel-ozet.json', GenelOzetFile);
  const natalEk = existsSync(new URL('natal-ek.json', dir)) ? read('natal-ek.json', NatalEkFile) : null;
  const elementNitelik = read('element-nitelik.json', ElementNitelikFile);
  const ilerletilmisAy = read('ilerletilmis-ay.json', ProgressedMoonFile);
  return { natalEk, elementNitelik, ilerletilmisAy, genelOzet, progressionText, planetSign, planetHouse, ascendant, aspects, summary, transit, synastry, synastryText, solarReturn, solarReturnText, progression, version: hash.digest('hex').slice(0, 12) };
}
