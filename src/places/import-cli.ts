import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { isTurkeyBirthPlace, parseAdminCodes, parseCityLine, parseTurkishNames, toPlaceRecord, type PlaceRecord } from './geonames.ts';
import { replacePlaces } from './store.ts';

/**
 * Kullanım: npm run places:import [-- <klasör>]
 * Klasör (varsayılan data/raw/geonames) https://download.geonames.org/export/dump/ adresinden indirilen şu dosyaları içerir:
 *   cities1000/cities1000.txt   (cities1000.zip)       → Türkiye dışındaki şehirler
 *   TR-all/TR.txt               (TR.zip)               → Türkiye: tüm yerleşim yerleri + ilçeler
 *   alt-TR/TR.txt               (alternatenames/TR.zip) → Türkçe adlar
 *   admin1CodesASCII.txt, admin2Codes.txt              → il / ilçe adları
 * Lisans: CC BY 4.0. Dosyalar depoya eklenmez (backend/data/raw/ .gitignore'da).
 */
const dir = process.argv[2] ?? 'data/raw/geonames';
const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil.');
  process.exit(1);
}

const [citiesText, turkeyText, admin1Text, admin2Text, trNamesText] = await Promise.all([
  readFile(join(dir, 'cities1000', 'cities1000.txt'), 'utf8'),
  readFile(join(dir, 'TR-all', 'TR.txt'), 'utf8'),
  readFile(join(dir, 'admin1CodesASCII.txt'), 'utf8'),
  readFile(join(dir, 'admin2Codes.txt'), 'utf8'),
  readFile(join(dir, 'alt-TR', 'TR.txt'), 'utf8'),
]);

const admin1 = parseAdminCodes(admin1Text);
const admin2 = parseAdminCodes(admin2Text);
const turkish = parseTurkishNames(trNamesText);
const records: PlaceRecord[] = [];
let skipped = 0;

for (const line of citiesText.split(/\r?\n/)) {
  if (!line) continue;
  const city = parseCityLine(line);
  if (!city) skipped++;
  else if (city.countryCode !== 'TR') records.push(toPlaceRecord(city, admin1, turkish, admin2));
}
let turkeyCount = 0;
for (const line of turkeyText.split(/\r?\n/)) {
  if (!line) continue;
  const city = parseCityLine(line);
  if (!city) skipped++;
  else if (isTurkeyBirthPlace(city)) {
    records.push(toPlaceRecord(city, admin1, turkish, admin2));
    turkeyCount++;
  }
}

const db = createPgDb(config.DATABASE_URL, 1);
try {
  const started = Date.now();
  const r = await replacePlaces(db, records);
  console.log(
    `Yüklendi: ${r.places} yer (Türkiye: ${turkeyCount}), ${r.keys} arama anahtarı, ${skipped} satır atlandı · ${((Date.now() - started) / 1000).toFixed(1)} sn`,
  );
} catch (err) {
  console.error('Yükleme başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
