import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { currentPlan, grantManual, grantManualPermanent, isPermanent, PERMANENT_UNTIL, revokeManual, setPremiumPromo } from './entitlements.ts';

describe('Premium hakları', () => {
  let db: Db;
  let userId: string;
  const t0 = new Date('2026-11-21T10:00:00Z');
  const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);

  before(async () => {
    db = await createTestDb();
    userId = (await findOrCreateUser(db, { provider: 'email', subject: 'premium@example.com', email: 'premium@example.com', emailVerified: true })).userId;
  });
  after(async () => db.close());

  it('hak yoksa ücretsiz; elle verilen hak süresince Premium, bitince ücretsiz', async () => {
    assert.deepEqual(await currentPlan(db, userId, t0), { premium: false, premiumUntil: null });
    await grantManual(db, userId, 30, t0);
    const p = await currentPlan(db, userId, day(29));
    assert.equal(p.premium, true);
    assert.equal(p.premiumUntil, day(30).toISOString());
    assert.equal((await currentPlan(db, userId, day(30))).premium, false);
  });

  it('geri alınan hak geçersiz; gün sayısı sınırlı', async () => {
    await grantManual(db, userId, 10, day(40));
    assert.equal((await currentPlan(db, userId, day(41))).premium, true);
    assert.equal(await revokeManual(db, userId, day(41)), 1);
    assert.equal((await currentPlan(db, userId, day(42))).premium, false);
    await assert.rejects(grantManual(db, userId, 0, t0), RangeError);
    await assert.rejects(grantManual(db, userId, 400, t0), RangeError);
  });

  it('K37-A: süresiz elle hak; yıllar sonra da Premium, "süresiz" olarak tanınır, geri alınabilir', async () => {
    await grantManualPermanent(db, userId, day(100));
    const p = await currentPlan(db, userId, new Date('2090-01-01T00:00:00Z'));
    assert.equal(p.premium, true);
    assert.equal(p.premiumUntil, PERMANENT_UNTIL.toISOString());
    assert.ok(isPermanent(p.premiumUntil!));
    assert.equal(isPermanent(day(30)), false);
    assert.equal(await revokeManual(db, userId, day(101)), 1);
    assert.equal((await currentPlan(db, userId, day(102))).premium, false);
  });

  it('tanıtım dönemi: bitişe kadar herkes Premium, sonra ücretsiz; daha uzun kendi hakkı korunur', async () => {
    const other = (await findOrCreateUser(db, { provider: 'email', subject: 'promo@example.com', email: 'promo@example.com', emailVerified: true })).userId;
    const promoEnd = day(500);
    setPremiumPromo(promoEnd);
    try {
      assert.deepEqual(await currentPlan(db, other, day(499)), { premium: true, premiumUntil: promoEnd.toISOString() });
      assert.equal((await currentPlan(db, other, day(500))).premium, false);
      await grantManual(db, other, 30, day(490));
      assert.equal((await currentPlan(db, other, day(495))).premiumUntil, day(520).toISOString());
    } finally {
      setPremiumPromo(null);
    }
    assert.equal((await currentPlan(db, other, day(1000))).premium, false);
  });

  it('veritabanı kuralları: mağaza kaydı işlem kimliği ister, elle kayıt istemez; bitiş başlangıçtan sonra', async () => {
    await assert.rejects(db.query(`insert into entitlements (user_id, source, product, starts_at, expires_at) values ($1, 'google_play', 'premium-aylik', $2, $3)`, [userId, t0, day(30)]));
    await assert.rejects(db.query(`insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at) values ($1, 'manuel', 'premium-manuel', 'x', $2, $3)`, [userId, t0, day(30)]));
    await assert.rejects(db.query(`insert into entitlements (user_id, source, product, starts_at, expires_at) values ($1, 'manuel', 'premium-manuel', $2, $2)`, [userId, t0]));
    // Boş işlem kimliğiyle mağaza kaydı olmaz (migration 0009, bağımsız inceleme bulgusu).
    await assert.rejects(db.query(`insert into entitlements (user_id, source, product, store_ref, starts_at, expires_at) values ($1, 'google_play', 'premium-aylik', '', $2, $3)`, [userId, t0, day(30)]));
  });

  it('hesap silinince haklar da silinir', async () => {
    await grantManual(db, userId, 5, t0);
    await db.query('delete from users where id = $1', [userId]);
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from entitlements where user_id = $1', [userId]);
    assert.equal(rows[0]!.n, 0);
  });
});
