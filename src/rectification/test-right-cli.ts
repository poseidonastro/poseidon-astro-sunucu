import { normalizeEmail } from '../auth/crypto.ts';
import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';

// Yalnız geliştirme ve uçtan uca test: test hesabına rektifikasyon başvuru hakkı (mağaza 'test', is_test).
//   node --env-file-if-exists=.env src/rectification/test-right-cli.ts <e-posta> [standart|premium]
// Canlı sunucuda çalışmaz (talimat §56: üretimde sahte ödeme yok). Web sürümünde mağaza olmadığı için e2e bunu kullanır.
const [emailArg, kind = 'standart'] = process.argv.slice(2);
const config = loadConfig();
if (!emailArg || !['standart', 'premium'].includes(kind)) { console.error('Kullanım: test-right-cli.ts <e-posta> [standart|premium]'); process.exit(1); }
// Açık izin ve yerel veritabanı şartı: NODE_ENV tanımsız bir kabuktan canlı veritabanına sahte hak yazılamaz (denetçi M6)
if (config.NODE_ENV === 'production' || process.env.ALLOW_TEST_RIGHTS !== '1') { console.error('Test hakkı yalnız geliştirmede ve ALLOW_TEST_RIGHTS=1 ile verilebilir.'); process.exit(1); }
if (!/@(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(config.DATABASE_URL ?? '')) { console.error('Test hakkı yalnız yerel veritabanına yazılabilir.'); process.exit(1); }
if (!config.DATABASE_URL) { console.error('DATABASE_URL tanımlı değil.'); process.exit(1); }
const db = createPgDb(config.DATABASE_URL, 1);
try {
  const { rows } = await db.query<{ id: string }>('select id::text as id from users where lower(email) = $1', [normalizeEmail(emailArg)]);
  if (!rows[0]) throw new Error('kullanıcı bulunamadı');
  const premium = kind === 'premium';
  const p = await db.query<{ id: string }>(
    `insert into rectification_purchases (user_id, product_id, store, transaction_id, amount_kurus, premium_at_purchase, verification_status, test, purchased_at, verified_at, consumed_at)
     values ($1, $2, 'test', $3, $4, $5, 'verified', true, now(), now(), now()) returning id::text`,
    [rows[0].id, premium ? 'rectification_premium' : 'rectification_standard', `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, premium ? 75000 : 150000, premium]);
  const r = await db.query<{ id: string }>('insert into rectification_rights (user_id, purchase_id) values ($1, $2) returning public_id::text as id', [rows[0].id, p.rows[0]!.id]);
  console.log(r.rows[0]!.id);
} catch (err) {
  console.error('Test hakkı verilemedi:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
