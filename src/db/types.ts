/**
 * Veritabanı erişimi için en küçük ortak arayüz. Üretimde `pg` (node-postgres),
 * testlerde PGlite (WebAssembly içinde PostgreSQL 18) bu arayüzü uygular.
 */
export type QueryResult<Row> = { readonly rows: Row[] };

export interface Db {
  /** Parametreli tek sorgu. Parametreler $1, $2… ile verilir; asla string birleştirme yapılmaz. */
  query<Row = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<Row>>;
  /** Parametresiz, birden çok ifade içerebilen SQL (migration dosyaları için). */
  exec(sql: string): Promise<void>;
  /** Verilen işlevi tek bir işlem (transaction) içinde çalıştırır; hata olursa geri alır. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
