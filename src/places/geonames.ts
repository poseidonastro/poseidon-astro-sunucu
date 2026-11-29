/**
 * GeoNames dökümlerini (sekme ile ayrılmış metin) uygulamanın yer kayıtlarına dönüştüren saf fonksiyonlar.
 * Lisans: Creative Commons Attribution 4.0 — kullanıcıya kaynak gösterilmelidir.
 */

export const GEONAMES_ATTRIBUTION = 'Yer verileri: GeoNames (geonames.org), CC BY 4.0';

/**
 * Türkçe duyarlı arama anahtarı: "İZMİR" → "izmir", "Karşıyaka" → "karsiyaka", "Kadıköy" → "kadikoy".
 * Harf ve rakam dışındaki her şey tek boşluğa indirgenir.
 */
export function foldSearchKey(input: string): string {
  return input
    .toLocaleLowerCase('tr-TR')
    .replace(/[ıİ]/g, 'i')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export type City = {
  readonly geonameId: number;
  readonly name: string;
  readonly asciiName: string;
  readonly alternateNames: readonly string[];
  readonly latitude: number;
  readonly longitude: number;
  readonly featureClass: string;
  readonly featureCode: string;
  readonly countryCode: string;
  readonly admin1Code: string;
  readonly admin2Code: string;
  readonly population: number;
  readonly timeZone: string;
};

/** GeoNames "geoname" tablosu satırı (cities1000.txt ve ülke dökümleri aynı 19 sütunlu biçimde). */
export function parseCityLine(line: string): City | null {
  const c = line.split('\t');
  if (c.length < 19) return null;
  const latitude = Number(c[4]);
  const longitude = Number(c[5]);
  const timeZone = c[17] ?? '';
  const countryCode = c[8] ?? '';
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !timeZone || !/^[A-Z]{2}$/.test(countryCode)) return null;
  return {
    geonameId: Number(c[0]),
    name: c[1] ?? '',
    asciiName: c[2] ?? '',
    alternateNames: (c[3] ?? '').split(',').filter(Boolean),
    latitude,
    longitude,
    featureClass: c[6] ?? '',
    featureCode: c[7] ?? '',
    countryCode,
    admin1Code: c[10] ?? '',
    admin2Code: c[11] ?? '',
    population: Number(c[14]) || 0,
    timeZone,
  };
}

/** Türkiye tam dökümünden alınacaklar: tüm yerleşim yerleri (şehir, kasaba, köy, mahalle) ve ilçeler. */
export function isTurkeyBirthPlace(city: City): boolean {
  return city.countryCode === 'TR' && (city.featureClass === 'P' || city.featureCode === 'ADM2');
}

export type AdminName = { readonly name: string; readonly geonameId: number };

/**
 * admin1CodesASCII.txt ("TR.35\tİzmir Province\t…\t311044") ve
 * admin2Codes.txt ("TR.34.7732501\tKadıköy\t…\t7732501") aynı biçimdedir: kod → { ad, geonameId }.
 */
export function parseAdminCodes(text: string): Map<string, AdminName> {
  const map = new Map<string, AdminName>();
  for (const line of text.split(/\r?\n/)) {
    const [code, name, , id] = line.split('\t');
    if (code && name && id) map.set(code, { name, geonameId: Number(id) });
  }
  return map;
}

export type TurkishNames = Map<number, { preferred: string | null; all: string[] }>;

/**
 * alternatenames/TR.txt içinden Türkçe ("tr") adları toplar: geonameId → { tercih edilen ad, tüm adlar }.
 * Tarihî ve argo adlar gösterim için kullanılmaz ama aramada kullanılır.
 */
export function parseTurkishNames(text: string): TurkishNames {
  const map: TurkishNames = new Map();
  for (const line of text.split(/\r?\n/)) {
    const c = line.split('\t');
    if (c[2] !== 'tr' || !c[3]) continue;
    const id = Number(c[1]);
    const entry = map.get(id) ?? { preferred: null, all: [] };
    entry.all.push(c[3]);
    const isPreferred = c[4] === '1';
    const isHistoric = c[7] === '1';
    const isColloquial = c[6] === '1';
    if (!isHistoric && !isColloquial && (isPreferred || entry.preferred === null)) entry.preferred = c[3];
    map.set(id, entry);
  }
  return map;
}

export type SearchKey = {
  readonly key: string;
  /** Asıl ad (gösterilen ad, GeoNames adı veya ASCII yazımı) mı, yoksa alternatif/eski ad mı? */
  readonly primary: boolean;
  /** Alternatif adlarda kullanıcıya gösterilecek özgün yazım. */
  readonly original: string | null;
};

export type PlaceKind = 'city' | 'district' | 'town' | 'neighborhood';

export type PlaceRecord = {
  readonly geonameId: number;
  readonly name: string;
  readonly admin1Name: string | null;
  readonly admin2Name: string | null;
  readonly countryCode: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly timeZone: string;
  readonly population: number;
  readonly featureCode: string;
  readonly searchKeys: readonly SearchKey[];
};

export function placeKind(featureCode: string): PlaceKind {
  if (featureCode === 'ADM2') return 'district';
  if (featureCode === 'PPLX') return 'neighborhood';
  if (featureCode === 'PPLC' || featureCode.startsWith('PPLA')) return 'city';
  return 'town';
}

/** Yurt dışındaki yerlerde alternatif adları yalnızca büyük şehirler için arar (veri boyutunu sınırlar). */
export const FOREIGN_ALTNAME_MIN_POPULATION = 100_000;

function adminDisplay(admin: AdminName | undefined, turkish: TurkishNames, isTR: boolean): string | null {
  if (!admin) return null;
  const tr = turkish.get(admin.geonameId)?.preferred;
  // GeoNames bazı Türkçe adları "Karşıyaka İlçesi" / "İzmir İli" biçiminde verir; gösterimde ek atılır.
  return ((isTR && tr) || admin.name).replace(/ (Province|İlçesi|İli)$/u, '');
}

export function toPlaceRecord(
  city: City,
  admin1: Map<string, AdminName>,
  turkish: TurkishNames,
  admin2: Map<string, AdminName> = new Map(),
): PlaceRecord {
  const tr = turkish.get(city.geonameId);
  const isTR = city.countryCode === 'TR';
  const name = (isTR && tr?.preferred) || city.name;
  const admin1Name = adminDisplay(admin1.get(`${city.countryCode}.${city.admin1Code}`), turkish, isTR);
  // İlçenin kendisi için ilçe adı tekrarlanmaz.
  const admin2Name =
    city.featureCode === 'ADM2'
      ? null
      : adminDisplay(admin2.get(`${city.countryCode}.${city.admin1Code}.${city.admin2Code}`), turkish, isTR);

  const keys = new Map<string, SearchKey>();
  const add = (s: string, primary: boolean) => {
    const key = foldSearchKey(s);
    if (key.length < 2 || key.length > 120) return;
    const existing = keys.get(key);
    if (existing?.primary) return; // asıl ad olarak zaten var
    keys.set(key, { key, primary, original: primary ? null : s.slice(0, 400) });
  };
  add(name, true);
  add(city.name, true);
  add(city.asciiName, true);
  for (const n of tr?.all ?? []) add(n, false);
  if (isTR || city.population >= FOREIGN_ALTNAME_MIN_POPULATION) {
    for (const n of city.alternateNames) add(n, false);
  }

  return {
    geonameId: city.geonameId,
    name,
    admin1Name,
    admin2Name,
    countryCode: city.countryCode,
    latitude: city.latitude,
    longitude: city.longitude,
    timeZone: city.timeZone,
    population: city.population,
    featureCode: city.featureCode,
    searchKeys: [...keys.values()],
  };
}
