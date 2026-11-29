import type { Planet } from './dignities.ts';

/**
 * Rektifikasyon olay kataloğu (Profesyonel Rektifikasyon talimatı §16, §23, §24; 24.11.2026).
 *
 * Her tür için:
 * - kategori (veritabanı CHECK anahtarlarıyla aynı);
 * - varsayılan önem (§24; kullanıcı 1–10 arasında değiştirir, motor yalnız kullanıcının değerini kullanır);
 * - geleneksel göstergeler (§23): eksen uçları, evler ve gezegenler.
 *
 * Göstergeler geleneksel yorum hipotezleridir, neden-sonuç değildir (§23). Yapay yüksek puan üretmemek için her türe en çok
 * iki eksen ucu, üç ev ve iki gezegen tanımlıdır. Gösterge evlerinin yöneticileri her aday saat için hesap ayarındaki
 * yöneticilik sistemiyle (modern ya da geleneksel; karıştırılmaz) motor tarafından eklenir.
 * sensitive = true: sağlık ve kayıp türleri (K59). Hassas veri koşulları tamamlanmadan API bunları reddeder; motor ayırt etmez.
 */

export const EVENT_CATEGORIES = ['iliski', 'aile', 'saglik', 'kariyer', 'egitim', 'yerlesim', 'maddi', 'hukuki'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export type AngleEnd = 'ascendant' | 'descendant' | 'midheaven' | 'imumCoeli';

export type CatalogEntry = {
  readonly category: EventCategory;
  readonly label: string;
  readonly defaultImportance: number;
  readonly angles: readonly AngleEnd[];
  readonly houses: readonly number[];
  readonly planets: readonly Planet[];
  readonly sensitive: boolean;
};

const e = (
  category: EventCategory, label: string, defaultImportance: number,
  angles: readonly AngleEnd[], houses: readonly number[], planets: readonly Planet[], sensitive = false,
): CatalogEntry => ({ category, label, defaultImportance, angles, houses, planets, sensitive });

const ASC: AngleEnd = 'ascendant';
const DSC: AngleEnd = 'descendant';
const MC: AngleEnd = 'midheaven';
const IC: AngleEnd = 'imumCoeli';

export const EVENT_CATALOG = {
  // 16.1 Aşk ve ilişkiler
  ilk_iliski: e('iliski', 'İlk önemli ilişki', 6, [DSC], [5, 7], ['venus']),
  nisan: e('iliski', 'Nişan', 7, [DSC], [7], ['venus', 'jupiter']),
  evlilik: e('iliski', 'Evlilik', 10, [DSC], [7], ['venus', 'jupiter']),
  ayrilik: e('iliski', 'Ayrılık', 7, [DSC], [7], ['saturn', 'uranus']),
  bosanma: e('iliski', 'Boşanma', 9, [DSC], [7], ['uranus', 'saturn']),
  yeniden_evlilik: e('iliski', 'Yeniden evlilik', 9, [DSC], [7], ['venus', 'jupiter']),
  // 16.2 Aile ve çocuklar (kayıplar hassas: K59)
  cocuk_dogumu: e('aile', 'Çocuk doğumu', 10, [], [5], ['moon']),
  kardes_dogumu: e('aile', 'Kardeş doğumu', 6, [], [3], ['mercury']),
  evlat_edinme: e('aile', 'Evlat edinme', 9, [], [5], ['moon']),
  anne_kaybi: e('aile', 'Anne kaybı', 10, [IC, MC], [4, 10], ['moon'], true),
  baba_kaybi: e('aile', 'Baba kaybı', 10, [IC, MC], [4, 10], ['sun', 'saturn'], true),
  es_kaybi: e('aile', 'Eş kaybı', 10, [DSC], [7, 8], ['saturn'], true),
  kardes_kaybi: e('aile', 'Kardeş kaybı', 8, [], [3, 8], ['saturn'], true),
  aile_diger: e('aile', 'Diğer önemli aile olayı', 5, [IC], [4, 10], []),
  // 16.3 Sağlık ve fiziksel yaşam (hepsi hassas: K59)
  ameliyat: e('saglik', 'Ameliyat', 9, [ASC], [1, 6, 8], ['mars'], true),
  ciddi_kaza: e('saglik', 'Ciddi kaza', 9, [ASC], [1], ['mars', 'uranus'], true),
  trafik_kazasi: e('saglik', 'Trafik kazası', 8, [ASC], [1, 3], ['mars', 'uranus'], true),
  spor_sakatligi: e('saglik', 'Spor sakatlığı', 5, [ASC], [1, 6], ['mars'], true),
  hastaneye_yatis: e('saglik', 'Hastaneye yatış', 7, [ASC], [6, 12], ['mars'], true),
  saglik_olayi: e('saglik', 'Önemli sağlık olayı', 6, [ASC], [1, 6], ['mars'], true),
  tedavi_baslangici: e('saglik', 'Tedavi başlangıcı', 5, [ASC], [6], [], true),
  // 16.4 Kariyer ve meslek
  ilk_is: e('kariyer', 'İlk işe başlama', 8, [MC], [6, 10], []),
  goreve_atanma: e('kariyer', 'Göreve atanma', 7, [MC], [10], ['jupiter', 'saturn']),
  terfi: e('kariyer', 'Terfi', 7, [MC], [10], ['jupiter', 'saturn']),
  is_degisikligi: e('kariyer', 'İş değişikliği', 6, [MC], [6, 10], []),
  gorev_degisikligi: e('kariyer', 'Görev değişikliği', 5, [MC], [10], []),
  askerlik_baslangici: e('kariyer', 'Askerliğe başlama', 6, [MC], [6, 10], ['mars']),
  askerlik_bitisi: e('kariyer', 'Askerlikten ayrılma', 5, [MC], [6, 10], ['mars']),
  isten_ayrilma: e('kariyer', 'İşten ayrılma', 6, [MC], [10], ['saturn', 'uranus']),
  sirket_kurma: e('kariyer', 'Şirket kurma', 7, [MC], [10], ['jupiter']),
  isyeri_acma: e('kariyer', 'İş yeri açma', 7, [MC], [10], ['jupiter']),
  mesleki_basari: e('kariyer', 'Önemli mesleki başarı', 6, [MC], [10], ['jupiter', 'sun']),
  emeklilik: e('kariyer', 'Emeklilik', 8, [MC, IC], [4, 10], ['saturn']),
  // 16.5 Eğitim
  okula_baslama: e('egitim', 'Okula başlama', 5, [], [3], ['mercury']),
  okul_degisikligi: e('egitim', 'Okul değişikliği', 4, [], [3], ['mercury']),
  universiteye_baslama: e('egitim', 'Üniversiteye başlama', 6, [], [9], ['jupiter']),
  mezuniyet: e('egitim', 'Mezuniyet', 6, [MC], [9, 10], []),
  onemli_sinav: e('egitim', 'Önemli sınav', 4, [], [9], ['mercury', 'jupiter']),
  egitim_alani_degisikligi: e('egitim', 'Eğitim alanı değişikliği', 4, [], [9], []),
  // 16.6 Yerleşim ve mülk
  ev_degistirme: e('yerlesim', 'Ev değiştirme', 6, [IC], [4], []),
  sehir_degistirme: e('yerlesim', 'Şehir değiştirme', 7, [IC], [4], []),
  ulke_degistirme: e('yerlesim', 'Ülke değiştirme', 8, [IC], [4, 9], []),
  yurt_disina_yerlesme: e('yerlesim', 'Yurt dışına yerleşme', 8, [IC], [4, 9], []),
  ev_satin_alma: e('yerlesim', 'Ev satın alma', 6, [IC], [4], []),
  ev_satma: e('yerlesim', 'Ev satma', 5, [IC], [4], []),
  mulk_edinimi: e('yerlesim', 'Önemli mülk edinimi', 5, [IC], [2, 4], []),
  // 16.7 Maddi ve finansal
  buyuk_kazanc: e('maddi', 'Büyük maddi kazanç', 6, [], [2, 8, 11], []),
  buyuk_kayip: e('maddi', 'Büyük maddi kayıp', 6, [], [2, 8], []),
  miras: e('maddi', 'Miras', 6, [], [8], []),
  onemli_yatirim: e('maddi', 'Önemli yatırım', 4, [], [2], []),
  iflas: e('maddi', 'İflas', 7, [], [2, 8], []),
  finansal_degisim: e('maddi', 'Önemli finansal değişim', 4, [], [2], []),
  // 16.8 Hukuki ve diğer
  hukuki_baslangic: e('hukuki', 'Önemli hukuki süreç başlangıcı', 6, [DSC], [7, 9], []),
  hukuki_sonuc: e('hukuki', 'Hukuki süreç sonucu', 6, [DSC], [7, 9], []),
  odul: e('hukuki', 'Ödül', 5, [MC], [10], ['jupiter']),
  onemli_basari: e('hukuki', 'Önemli başarı', 5, [MC], [10], []),
  yon_degistiren_olay: e('hukuki', 'Yaşam yönünü değiştiren olay', 6, [ASC, MC], [1, 10], []),
  diger: e('hukuki', 'Diğer', 4, [], [], []),
} as const satisfies Record<string, CatalogEntry>;

export type EventTypeV2 = keyof typeof EVENT_CATALOG;
export const EVENT_TYPES_V2 = Object.keys(EVENT_CATALOG) as EventTypeV2[];
export const isEventTypeV2 = (x: string): x is EventTypeV2 => Object.hasOwn(EVENT_CATALOG, x);

/**
 * Eski 9 türün (rectification_events, K17) yeni kataloğa önerilen karşılığı. Eski türler genel olduğu için birebir değildir;
 * taşıma sırasında kullanıcıya gösterilip onaylatılması önerilir. accident hassas türe düşer (K59); loss hangi kaybın olduğu
 * bilinmediği için hassas olmayan "diğer aile olayı"na eşlenir.
 */
export const LEGACY_TYPE_MAP: Readonly<Record<string, EventTypeV2>> = {
  marriage: 'evlilik',
  separation: 'ayrilik',
  child_birth: 'cocuk_dogumu',
  relocation: 'ev_degistirme',
  career: 'is_degisikligi',
  education: 'universiteye_baslama',
  accident: 'ciddi_kaza',
  loss: 'aile_diger',
  other: 'diger',
};
