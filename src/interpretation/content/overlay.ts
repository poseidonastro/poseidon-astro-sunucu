import { existsSync, readFileSync } from 'node:fs';

import { localized } from '../../i18n/locale.ts';

/**
 * İngilizce içerik katmanı (tarot ve rune; İngilizce sürüm 22.12.2026). content/<yol> dosyasının İngilizcesi
 * content/en/<yol>'dadır. Katman anahtar anahtar uygulanır: İngilizcede olmayan anahtar Türkçe kalır (kısmi dosya), makine
 * değerleri (kimlik, sayı, mantıksal değer, takım, element, konum kimlikleri …) her zaman Türkçe dosyadan gelir. İngilizce dosya
 * yoksa Türkçe kullanılır (sessiz geri dönüş); İngilizce dosya şemaya uymuyorsa yükleyici hata verir (testlerde görünür).
 * İçerik sürümü (önbellek ve tohumlu seçim) yalnız Türkçe dosyalardan hesaplanır.
 */
export const CONTENT_ROOT = new URL('../../../content/', import.meta.url);
export const EN_ROOT = new URL('en/', CONTENT_ROOT);

/** Aynı dosyanın İngilizce karşılığı (varsa). İçerik kökü dışındaki dosyalar (test kopyaları) için null. */
export function enUrlOf(u: URL): URL | null {
  if (!u.href.startsWith(CONTENT_ROOT.href) || u.href.startsWith(EN_ROOT.href)) return null;
  const e = new URL(u.href.slice(CONTENT_ROOT.href.length), EN_ROOT);
  return existsSync(e) ? e : null;
}

/** Değeri her zaman Türkçeden alınan metin anahtarları (yalnız küçük harfli kimlik biçimindeki değerlerde). */
const MACHINE = new Set(['id', 'arkana', 'takim', 'element', 'kategori', 'alan', 'a', 'b', 'yon', 'okuma', 'pozisyonlar', 'karsit', 'tur', 'dayanak', 'durum',
  'destekleyen', 'kosullu', 'temkinli', 'zamanSirasi', 'zaman', 'isaret', 'kaynak']);
const SLUG = /^[a-zçğıöşü0-9-]+$/u;

/** Türkçe değerin üzerine İngilizceyi anahtar anahtar uygular (şekil Türkçeden). */
export function overlay(tr: unknown, en: unknown, key = ''): unknown {
  if (typeof tr === 'string') {
    if (MACHINE.has(key) && SLUG.test(tr)) return tr;
    return typeof en === 'string' && en.trim() ? en : tr;
  }
  if (Array.isArray(tr)) {
    if (!Array.isArray(en)) return tr;
    const byId = tr.every((x) => x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string')
      ? new Map(en.filter((x) => x && typeof x === 'object').map((x) => [(x as { id?: unknown }).id, x])) : null;
    return tr.map((x, i) => overlay(x, byId ? byId.get((x as { id: string }).id) : en[i], key));
  }
  if (tr && typeof tr === 'object') {
    if (!en || typeof en !== 'object' || Array.isArray(en)) return tr;
    const e = en as Record<string, unknown>;
    return Object.fromEntries(Object.entries(tr).map(([k, v]) => [k, Object.hasOwn(e, k) ? overlay(v, e[k], k) : v]));
  }
  return tr;
}

/** Ham Türkçe metin ve istenen dildeki JSON (İngilizce: katman uygulanmış). */
export function readContent(u: URL, en: boolean): { readonly raw: string; readonly json: unknown } {
  const raw = readFileSync(u, 'utf8');
  const tr = JSON.parse(raw) as unknown;
  const e = en ? enUrlOf(u) : null;
  if (!e) return { raw, json: tr };
  try {
    return { raw, json: overlay(tr, JSON.parse(readFileSync(e, 'utf8'))) };
  } catch (err) {
    throw new Error(`İngilizce içerik okunamadı: ${e.pathname}: ${(err as Error).message}`);
  }
}

/** İngilizce şema hatası dosya adıyla bildirilir (Türkçe hata olduğu gibi kalır). */
export function parseEn<T>(u: URL, en: boolean, parse: () => T): T {
  if (!en) return parse();
  try { return parse(); } catch (err) { throw new Error(`İngilizce içerik şemaya uymuyor (${enUrlOf(u)?.pathname ?? u.pathname}): ${(err as Error).message}`); }
}

/** İki dilli yükleme: İngilizce dosyalardan hiçbiri yoksa Türkçe nesne; varsa isteğin diline göre okuyan tablo. */
export function bilingual<T extends object>(urls: readonly URL[], load: (en: boolean) => T): T {
  const tr = load(false);
  if (!urls.some((u) => enUrlOf(u))) return tr;
  return localized(tr, load(true));
}
