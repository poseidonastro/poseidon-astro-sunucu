import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { grantManual } from '../billing/entitlements.ts';
import type { OneTimePurchase } from '../billing/store-types.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { getSettings, grantFromPurchase, listRights, offerFor, RECT_PRODUCTS } from './purchases.ts';

/** Profesyonel Rektifikasyon: satın alma → başvuru hakkı (talimat §10–§12, §55.1; K56). */
describe('rektifikasyon satın alma ve hak', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let a: { userId: string; publicId: string };
  let b: { userId: string; publicId: string };
  let prem: { userId: string; publicId: string };
  const buy = (over: Partial<OneTimePurchase> & { transactionId: string }): OneTimePurchase => ({
    source: 'google_play', productId: RECT_PRODUCTS.standard, accountRef: null, purchasedAt: NOW, state: 'purchased',
    revoked: false, consumed: false, test: true, ...over,
  });
  const mk = async (email: string) => {
    const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
    return { userId: u.userId, publicId: u.publicId };
  };

  before(async () => {
    db = await createTestDb();
    a = await mk('rek-a@x.co'); b = await mk('rek-b@x.co'); prem = await mk('rek-p@x.co');
    await grantManual(db, prem.userId, 30, NOW);
  });

  it('teklif: fiyat merkezi ayardan; Premium sunucuda belirlenir (1.500 / 750 TL)', async () => {
    const s = await getSettings(db);
    assert.equal(s.standardPriceKurus, 150000);
    assert.equal(s.premiumPriceKurus, 75000);
    const std = await offerFor(db, a.userId, NOW);
    assert.equal(std.productId, RECT_PRODUCTS.standard);
    assert.equal(std.priceKurus, 150000);
    const pr = await offerFor(db, prem.userId, NOW);
    assert.equal(pr.productId, RECT_PRODUCTS.premium);
    assert.equal(pr.priceKurus, 75000);
    // Merkezi fiyat değişince teklif de değişir (ekranlara sabit değil)
    await db.query('update rectification_settings set standard_price_kurus = 160000 where id = 1');
    assert.equal((await offerFor(db, a.userId, NOW)).priceKurus, 160000);
    await db.query('update rectification_settings set standard_price_kurus = 150000 where id = 1');
  });

  it('doğrulanmış satın alma tek hak oluşturur; aynı işlem ikinci kez hak vermez', async () => {
    const r1 = await grantFromPurchase(db, a, buy({ transactionId: 'tok-1', accountRef: a.publicId }), NOW, await getSettings(db));
    assert.equal(r1.status, 'granted');
    const r2 = await grantFromPurchase(db, a, buy({ transactionId: 'tok-1', accountRef: a.publicId }), NOW, await getSettings(db));
    assert.equal(r2.status, 'already');
    assert.equal((r2 as { rightId: string }).rightId, (r1 as { rightId: string }).rightId);
    const rights = await listRights(db, a.userId);
    assert.equal(rights.length, 1);
    assert.equal(rights[0]!.status, 'available');
  });

  it('hesap bağı zorunlu ve büyük/küçük harf duyarsız (denetçi Ö1, Ö2)', async () => {
    assert.equal((await grantFromPurchase(db, b, buy({ transactionId: 'tok-unbound', accountRef: null }), NOW, await getSettings(db))).status, 'unbound');
    const up = await grantFromPurchase(db, b, buy({ transactionId: 'tok-upper', accountRef: b.publicId.toUpperCase() }), NOW, await getSettings(db));
    assert.equal(up.status, 'granted');
    await db.query("delete from rectification_rights where purchase_id = (select id from rectification_purchases where transaction_id = 'tok-upper')");
    await db.query("delete from rectification_purchases where transaction_id = 'tok-upper'");
  });

  it('başka hesabın satın alması: hak verilmez (hesap bağı ya da önceden kayıtlı işlem)', async () => {
    assert.equal((await grantFromPurchase(db, b, buy({ transactionId: 'tok-2', accountRef: a.publicId }), NOW, await getSettings(db))).status, 'other_account');
    assert.equal((await grantFromPurchase(db, b, buy({ accountRef: b.publicId, transactionId: 'tok-1' }), NOW, await getSettings(db))).status, 'other_account');
    assert.equal((await listRights(db, b.userId)).length, 0);
  });

  it('bekleyen ödeme kilidi açmaz; iptal/iade edilmiş işlem hak vermez; bilinmeyen ürün reddedilir', async () => {
    assert.equal((await grantFromPurchase(db, b, buy({ accountRef: b.publicId, transactionId: 'tok-3', state: 'pending' }), NOW, await getSettings(db))).status, 'pending');
    assert.deepEqual(await grantFromPurchase(db, b, buy({ accountRef: b.publicId, transactionId: 'tok-4', revoked: true, state: 'cancelled' }), NOW, await getSettings(db)), { status: 'not_allowed', reason: 'revoked' });
    assert.deepEqual(await grantFromPurchase(db, b, buy({ accountRef: b.publicId, transactionId: 'tok-5', productId: 'premium_aylik' }), NOW, await getSettings(db)), { status: 'not_allowed', reason: 'product' });
    assert.equal((await listRights(db, b.userId)).length, 0);
  });

  it('Premium ürünü (750 TL) Premium olmayan hesaba hak vermez; Premium hesapta 750 TL kaydedilir', async () => {
    assert.deepEqual(await grantFromPurchase(db, b, buy({ accountRef: b.publicId, transactionId: 'tok-6', productId: RECT_PRODUCTS.premium }), NOW, await getSettings(db)), { status: 'not_allowed', reason: 'premium' });
    const ok = await grantFromPurchase(db, prem, buy({ accountRef: prem.publicId, transactionId: 'tok-7', productId: RECT_PRODUCTS.premium }), NOW, await getSettings(db));
    assert.equal(ok.status, 'granted');
    const { rows } = await db.query<{ amount_kurus: number; premium_at_purchase: boolean }>("select amount_kurus, premium_at_purchase from rectification_purchases where transaction_id = 'tok-7'");
    assert.equal(Number(rows[0]!.amount_kurus), 75000);
    assert.equal(rows[0]!.premium_at_purchase, true);
  });

  it('Premium bittikten sonra da kullanılmamış hak korunur (§10.2)', async () => {
    const later = new Date(NOW.getTime() + 60 * 86_400_000);
    assert.equal((await offerFor(db, prem.userId, later)).premium, false);
    const rights = await listRights(db, prem.userId);
    assert.equal(rights.length, 1);
    assert.equal(rights[0]!.status, 'available');
  });
});

describe('rektifikasyon satın alma takibi (denetçi Ö3–Ö5)', () => {
  const NOW = new Date('2026-11-24T10:00:00Z');
  let db: Db;
  let u: { userId: string; publicId: string };
  const buy = (tx: string, over: Partial<OneTimePurchase> = {}): OneTimePurchase => ({
    source: 'google_play', transactionId: tx, productId: RECT_PRODUCTS.standard, accountRef: u.publicId, purchasedAt: NOW,
    state: 'purchased', revoked: false, consumed: false, test: true, ...over,
  });
  before(async () => {
    db = await createTestDb();
    const x = await findOrCreateUser(db, { provider: 'email', subject: 'rek-f@x.co', email: 'rek-f@x.co', emailVerified: true });
    u = { userId: x.userId, publicId: x.publicId };
  });

  it('Ö3: Premium olmayan hesabın 750 TL ödemesi kaydedilir, hak verilmez, tekrar doğrulamada yeni kayıt açılmaz', async () => {
    const r1 = await grantFromPurchase(db, u, buy('f-prem', { productId: RECT_PRODUCTS.premium }), NOW, await getSettings(db));
    const r2 = await grantFromPurchase(db, u, buy('f-prem', { productId: RECT_PRODUCTS.premium }), NOW, await getSettings(db));
    assert.deepEqual(r1, { status: 'not_allowed', reason: 'premium' });
    assert.deepEqual(r2, { status: 'not_allowed', reason: 'premium' });
    const { rows } = await db.query<{ n: string; reason: string }>("select count(*)::text as n, max(rejection_reason) as reason from rectification_purchases where transaction_id = 'f-prem'");
    assert.equal(rows[0]!.n, '1'); assert.equal(rows[0]!.reason, 'premium_degil');
    assert.equal((await listRights(db, u.userId)).length, 0);
  });

  it('Ö4: sonradan iade kullanılmamış hakkı ve taslağı kapatır; kullanılmış hakta başvuru otomatik iptal edilmez', async () => {
    const { markRefunded } = await import('./purchases.ts');
    const { createDraft } = await import('./applications.ts');
    const g = await grantFromPurchase(db, u, buy('f-ref'), NOW, await getSettings(db));
    const d = await createDraft(db, u.userId, (g as { rightId: string }).rightId, NOW);
    assert.equal(await markRefunded(db, 'google_play', 'f-ref', NOW), true);
    assert.equal((await listRights(db, u.userId)).find((r) => r.id === (g as { rightId: string }).rightId)!.status, 'refunded');
    const a = await db.query<{ status: string }>('select status from rectification_applications where public_id = $1', [d.id]);
    assert.equal(a.rows[0]!.status, 'cancelled');
    assert.equal(await markRefunded(db, 'google_play', 'bilinmeyen', NOW), false);
    // Kullanılmış hak: başvuru yerinde kalır, denetim kaydı
    const g2 = await grantFromPurchase(db, u, buy('f-used'), NOW, await getSettings(db));
    await db.query("update rectification_rights set status = 'used' where public_id = $1", [(g2 as { rightId: string }).rightId]);
    await markRefunded(db, 'google_play', 'f-used', NOW);
    assert.equal((await listRights(db, u.userId)).find((r) => r.id === (g2 as { rightId: string }).rightId)!.status, 'used');
    const log = await db.query<{ n: string }>("select count(*)::text as n from rectification_audit_logs where action = 'iade_kullanilmis_hak'");
    assert.equal(log.rows[0]!.n, '1');
  });

  it('Ö5: tüketilmemiş Google satın almaları uzlaştırmada yeniden tüketilir; başarısız olan sayılır', async () => {
    const { retryGoogleConsumes } = await import('./purchases.ts');
    await grantFromPurchase(db, u, buy('f-c1'), NOW, await getSettings(db));
    await grantFromPurchase(db, u, buy('f-c2'), NOW, await getSettings(db));
    const calls: string[] = [];
    const r = await retryGoogleConsumes(db, async (_p, tok) => { calls.push(tok); if (tok === 'f-c2') throw new Error('ağ'); }, NOW);
    assert.ok(calls.includes('f-c1') && calls.includes('f-c2'));
    assert.ok(!calls.includes('f-ref'), 'iade edilmiş satın alma tüketilmez');
    assert.ok(r.failed >= 1 && r.consumed >= 1);
    const again: string[] = [];
    await retryGoogleConsumes(db, async (_p, tok) => { again.push(tok); }, NOW);
    assert.ok(!again.includes('f-c1'), 'tüketilmiş olan tekrar denenmez');
  });
});
