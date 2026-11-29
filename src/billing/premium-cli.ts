import { normalizeEmail } from '../auth/crypto.ts';
import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { currentPlan, grantManual, grantManualPermanent, isPermanent, revokeManual } from './entitlements.ts';

// Geliştirme/test için elle Premium hakkı.
//   npm run premium -- ver <e-posta> <gün>
//   npm run premium -- ver <e-posta> suresiz        (K37-A: aile ve yakınlar için süresiz; geri-al ile kaldırılır)
//   npm run premium -- geri-al <e-posta>
//   npm run premium -- durum <e-posta>
//   npm run premium -- test-magaza <e-posta> <gün> [odenmis]   (yalnızca geliştirme/test: sahte Google Play aboneliği, is_test;
//        'odenmis' yalnız üretim dışında: iade akışı testleri için ödenmiş dönem gibi, is_test=false)
// Mağaza satın almalarının yerini tutmaz; canlı sunucuda yalnızca destek amaçlı ve kayıt altında kullanılır.
const [action, emailArg, daysArg, flagArg] = process.argv.slice(2);
const usage = 'Kullanım: npm run premium -- ver <e-posta> <gün|suresiz> | geri-al <e-posta> | durum <e-posta> | test-magaza <e-posta> <gün>';
if (!action || !emailArg || !['ver', 'geri-al', 'durum', 'test-magaza'].includes(action)) {
  console.error(usage);
  process.exit(1);
}
const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil.');
  process.exit(1);
}
if (action === 'test-magaza' && config.NODE_ENV === 'production') {
  console.error('test-magaza canlı sunucuda kullanılamaz.');
  process.exit(1);
}
const db = createPgDb(config.DATABASE_URL, 1);
try {
  const { rows } = await db.query<{ id: string }>('select id::text as id from users where lower(email) = $1', [normalizeEmail(emailArg)]);
  const userId = rows[0]?.id;
  if (!userId) throw new Error('Bu e-postayla kullanıcı bulunamadı.');
  const now = new Date();
  if (action === 'ver') {
    if (daysArg === 'suresiz') {
      await grantManualPermanent(db, userId, now);
      console.log('Süresiz Premium verildi (geri almak için: geri-al).');
    } else {
      const until = await grantManual(db, userId, Number(daysArg), now);
      console.log(`Premium verildi; bitiş: ${until.toISOString()}`);
    }
  } else if (action === 'test-magaza') {
    // Uçtan uca testler için mağaza aboneliği taklidi (iade akışı yalnızca mağaza aboneliğinde açılır).
    const days = Number(daysArg);
    if (!Number.isInteger(days) || days < 1 || days > 366) throw new RangeError('Gün sayısı 1–366 olmalı.');
    const until = new Date(now.getTime() + days * 86_400_000);
    // Denetim #16 sonrası test kayıtları iadeye uygun değil; iade akışının e2e testi için üretim dışında ödenmiş kayıt taklidi.
    const paid = flagArg === 'odenmis';
    if (paid && process.env.NODE_ENV === 'production') throw new Error("'odenmis' seçeneği üretimde kullanılamaz.");
    await db.query(
      `insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at, is_test)
       values ($1, 'google_play', 'premium-yillik', $2, $3, $4, $5)`,
      [userId, `test-${userId}-${now.getTime()}`, new Date(now.getTime() - 86_400_000), until, !paid],
    );
    console.log(`Test mağaza aboneliği eklendi; bitiş: ${until.toISOString()}`);
  } else if (action === 'geri-al') {
    console.log(`Geri alınan elle verilmiş hak: ${await revokeManual(db, userId, now)}`);
  } else {
    const plan = await currentPlan(db, userId, now);
    console.log(plan.premium ? (plan.premiumUntil && isPermanent(plan.premiumUntil) ? 'Premium (süresiz)' : `Premium (bitiş ${plan.premiumUntil})`) : 'Ücretsiz');
  }
} catch (err) {
  console.error('İşlem başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
