import { AsyncLocalStorage } from 'node:async_hooks';

import type { FastifyInstance } from 'fastify';

/**
 * İstek dili (İngilizce sürüm, 21.12.2026). Dil yalnızca uygulamanın gönderdiği `x-poseidon-lang` başlığından okunur;
 * başlık yoksa ya da tanınmıyorsa Türkçe kalır → yayındaki sürümler hiçbir değişiklik görmez.
 */
export const LOCALES = ['tr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'tr';
export const LOCALE_HEADER = 'x-poseidon-lang';

const store = new AsyncLocalStorage<Locale>();

export const locale = (): Locale => store.getStore() ?? DEFAULT_LOCALE;
export const isEn = (): boolean => locale() === 'en';
export const runWithLocale = <T>(l: Locale, fn: () => T): T => store.run(l, fn);
export const parseLocale = (v: unknown): Locale => (typeof v === 'string' && v.trim().toLowerCase() === 'en' ? 'en' : DEFAULT_LOCALE);
/** Önbellek anahtarı: dile bağlı metin saklayan her önbellekte kullanılmalı. */
export const localeKey = (key: string): string => `${locale()}|${key}`;

/** Tek cümle: Türkçesi ve İngilizcesi yan yana. Modül düzeyindeki sabitlerde KULLANILMAZ (bkz. localized). */
export function L(tr: string, en: string): string;
export function L<T>(tr: T, en: T): T;
export function L(tr: unknown, en: unknown): unknown { return isEn() ? en : tr; }

/**
 * Modül düzeyindeki metin tabloları ve içerik kütüphaneleri: erişim anındaki dile göre Türkçe ya da İngilizce tabloyu okur.
 * Yalnız düz nesne ve diziler içindir (Map/Set/Date değil). Tablolar aynı anahtarları taşımalıdır (assertSameShape testi).
 */
export function localized<T extends object>(tr: T, en: T): T {
  const cur = () => (isEn() ? en : tr);
  return new Proxy((Array.isArray(tr) ? [] : {}) as T, {
    get: (_t, k) => Reflect.get(cur(), k),
    has: (_t, k) => Reflect.has(cur(), k),
    ownKeys: () => Reflect.ownKeys(cur()),
    getOwnPropertyDescriptor: (t, k) => {
      const d = Reflect.getOwnPropertyDescriptor(cur(), k);
      if (!d) return undefined;
      // Proxy kuralı: hedefte olmayan özellik "configurable: false" bildirilemez; dizinin length özelliği hedefteki niteliklerle döner
      // (tablo dondurulmuş olsa da). Yazma aşağıdaki tuzaklarla zaten engellidir.
      const own = Reflect.getOwnPropertyDescriptor(t, k);
      return own ? { ...own, value: Reflect.get(cur(), k) as unknown } : { ...d, configurable: true };
    },
    preventExtensions: () => false,
    set: () => { throw new TypeError('Dil tablosu değiştirilemez'); },
    defineProperty: () => { throw new TypeError('Dil tablosu değiştirilemez'); },
    deleteProperty: () => { throw new TypeError('Dil tablosu değiştirilemez'); },
  });
}

/** İki dilin şekil farkları: eksik/fazla anahtar, dizi uzunluğu ve {değişken} kümesi. Boş liste = uyumlu. */
export function shapeDiff(tr: unknown, en: unknown, path = ''): string[] {
  if (typeof tr === 'string' || typeof en === 'string') {
    if (typeof tr !== 'string' || typeof en !== 'string') return [`${path}: tür farklı`];
    if (tr.trim() !== '' && en.trim() === '') return [`${path}: İngilizce boş`];
    // Aynı değişken cümlede farklı sayıda geçebilir (İngilizcede ad yinelenebilir ya da düşebilir); burada küme, çeviri denetiminde sayı da raporlanır.
    const vars = (s: string) => [...new Set(s.match(/\{[^{}]+\}/g) ?? [])].sort().join(' ');
    return vars(tr) === vars(en) ? [] : [`${path}: değişkenler farklı (${vars(tr)} ≠ ${vars(en)})`];
  }
  if (Array.isArray(tr) || Array.isArray(en)) {
    if (!Array.isArray(tr) || !Array.isArray(en)) return [`${path}: tür farklı`];
    if (tr.length !== en.length) return [`${path}: dizi uzunluğu ${tr.length} ≠ ${en.length}`];
    return tr.flatMap((x, i) => shapeDiff(x, en[i], `${path}[${i}]`));
  }
  if (tr && en && typeof tr === 'object' && typeof en === 'object') {
    const a = tr as Record<string, unknown>, b = en as Record<string, unknown>;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) =>
      Object.hasOwn(a, k) && Object.hasOwn(b, k) ? shapeDiff(a[k], b[k], path ? `${path}.${k}` : k) : [`${path ? `${path}.` : ''}${k}: ${Object.hasOwn(a, k) ? 'İngilizcede yok' : 'Türkçede yok'}`]);
  }
  return Object.is(tr, en) ? [] : [`${path}: değer farklı (${String(tr)} ≠ ${String(en)})`];
}

/** Her isteği kendi dilinde çalıştırır; aynı andaki istekler birbirinin dilini etkilemez. */
export function registerLocale(app: FastifyInstance): void {
  app.addHook('onRequest', (request, reply, done) => {
    void reply.header('vary', LOCALE_HEADER);
    store.run(parseLocale(request.headers[LOCALE_HEADER]), done);
  });
}
