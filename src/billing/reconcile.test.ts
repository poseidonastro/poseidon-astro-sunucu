import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { currentPlan } from './entitlements.ts';
import { reconcileStoreSubscriptions } from './reconcile.ts';
import { StoreVerificationError, type StoreClients, type StoreSubscription } from './store-types.ts';
import { syncStoreSubscription } from './subscriptions.ts';

/** H-15: kaçan bildirime karşı mağaza ile günlük uzlaştırma. */
describe('mağaza uzlaştırması (H-15)', () => {
  const NOW = new Date('2026-11-21T10:00:00Z');
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  let db: Db;
  let a: { userId: string; publicId: string };
  let b: { userId: string; publicId: string };
  const google = new Map<string, StoreSubscription | Error>();
  const apple = new Map<string, StoreSubscription | Error>();
  const acked: string[] = [];
  const appleCalls: { ref: string; sandbox: boolean | undefined }[] = [];
  const read = (m: Map<string, StoreSubscription | Error>, k: string) => {
    const v = m.get(k);
    if (!v) throw new StoreVerificationError('yok', 'NOT_FOUND');
    if (v instanceof Error) throw v;
    return v;
  };
  const stores: StoreClients = {
    apple: {
      async resolveRef() { throw new Error('kullanılmıyor'); },
      async current(ref, sandbox) { appleCalls.push({ ref, sandbox }); return read(apple, ref); },
      async refFromNotification() { throw new Error('kullanılmıyor'); },
    },
    google: {
      packageName: 'com.poseidonastro.app',
      async current(t) { return read(google, t); },
      async acknowledge(s) { acked.push(s.storeRef); },
      async verifyPush() { return false; },
    },
  };
  const g = (ref: string, owner: { publicId: string }, over: Partial<StoreSubscription> = {}): StoreSubscription => ({
    source: 'google_play', storeRef: ref, accountRef: owner.publicId, product: 'premium-aylik', storeProductId: 'premium_aylik',
    startsAt: at(-10), expiresAt: at(20), revokedAt: null, supersedes: null, needsAck: false, test: false, trial: false, periodStart: null, ...over,
  });
  const seed = (s: StoreSubscription) => syncStoreSubscription(db, s.source, s.storeRef, async () => s, NOW);

  before(async () => {
    db = await createTestDb();
    const mk = async (email: string) => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
      return { userId: u.userId, publicId: u.publicId };
    };
    a = await mk('a@x.co');
    b = await mk('b@x.co');
    // a: etkin görünen ama mağazada iade edilmiş (bildirim kaçmış); b: askıdan dönmüş (bildirim kaçmış)
    await seed(g('tok-a-iade-000', a));
    await seed(g('tok-b-askida-0', b, { revokedAt: at(-2) }));
    // Uzun süre önce bitmiş: denetlenmez
    await seed(g('tok-eski-00000', a, { startsAt: at(-400), expiresAt: at(-100) }));
    // Apple Sandbox (App Review) kaydı
    await seed({ ...g('2000000999', a), source: 'app_store', test: true, storeProductId: 'premium_aylik' });
  });
  after(async () => {
    await db.close();
  });

  it('kaçan iadeyi kapatır, askıdan dönen hakkı açar, onaysız satın almayı onaylar; eski kayıtlara dokunmaz', async () => {
    google.set('tok-a-iade-000', g('tok-a-iade-000', a, { revokedAt: NOW }));
    google.set('tok-b-askida-0', g('tok-b-askida-0', b, { expiresAt: at(25), needsAck: true }));
    apple.set('2000000999', { ...g('2000000999', a), source: 'app_store', test: true, expiresAt: at(-1) });

    const s = await reconcileStoreSubscriptions(db, stores, NOW);
    assert.deepEqual(s, { checked: 3, changed: 3, acknowledged: 1, unavailable: 0, failed: 0, skipped: 0 });
    assert.equal((await currentPlan(db, a.userId, NOW)).premium, false);
    assert.equal((await currentPlan(db, b.userId, NOW)).premium, true);
    assert.deepEqual(acked, ['tok-b-askida-0']);
    // Sandbox kaydı önce Sandbox'ta sorgulanır
    assert.deepEqual(appleCalls, [{ ref: '2000000999', sandbox: true }]);
  });

  it('mağazaya ulaşılamazsa kayıt değişmez ve sayılır; yapılandırılmamış mağaza atlanır', async () => {
    google.set('tok-b-askida-0', new StoreVerificationError('ağ', 'UNAVAILABLE'));
    const s = await reconcileStoreSubscriptions(db, { apple: null, google: stores.google }, NOW);
    assert.equal(s.unavailable, 1);
    assert.equal(s.skipped, 1); // Apple kaydı
    assert.equal((await currentPlan(db, b.userId, NOW)).premium, true);
  });

  it('yerini yenisi almış kayıt denetlenmez; destekçe iade edilmiş kayıt denetlenir: iade edilen dönem kapalı kalır, kaçan yeni dönem açılır (denetim #15)', async () => {
    await db.query(`update entitlements set superseded = true where store_ref = 'tok-a-iade-000'`);
    // Kilit tarihi olmayan eski destek kapatması (0032 öncesi, geri doldurulamamış): kalıcı kapalı
    await db.query(`update entitlements set support_revoked = true where store_ref = 'tok-b-askida-0'`);
    google.set('tok-b-askida-0', g('tok-b-askida-0', b, { expiresAt: at(25) }));
    let s = await reconcileStoreSubscriptions(db, { apple: null, google: stores.google }, NOW);
    assert.equal(s.checked, 1);
    assert.equal(s.changed, 1);
    assert.equal((await currentPlan(db, b.userId, NOW)).premium, false);
    // Kilitli iade: aynı dönem kapalı kalır
    await db.query(`update entitlements set refund_locked_from = $1, refund_locked_until = $2 where store_ref = 'tok-b-askida-0'`, [NOW, at(25)]);
    s = await reconcileStoreSubscriptions(db, { apple: null, google: stores.google }, NOW);
    assert.deepEqual([s.checked, s.changed], [1, 0]);
    assert.equal((await currentPlan(db, b.userId, NOW)).premium, false);
    // Bildirimi kaçan iade sonrası yenileme: uzlaştırma hakkı kilit bitişinden itibaren açar
    google.set('tok-b-askida-0', g('tok-b-askida-0', b, { expiresAt: at(60) }));
    s = await reconcileStoreSubscriptions(db, { apple: null, google: stores.google }, at(26));
    assert.deepEqual([s.checked, s.changed], [1, 1]);
    assert.equal((await currentPlan(db, b.userId, at(24))).premium, false);
    assert.equal((await currentPlan(db, b.userId, at(26))).premium, true);
  });

  it('yurt dışı (0052): ülke/para birimi olmayan eski kayıt uzlaştırmada mağazadan okunup dolar; sonraki yanıt bildirmezse korunur', async () => {
    const c = await (async () => {
      const u = await findOrCreateUser(db, { provider: 'email', subject: 'c@x.co', email: 'c@x.co', emailVerified: true });
      return { userId: u.userId, publicId: u.publicId };
    })();
    await seed(g('tok-c-yurtdisi', c)); // 0052 öncesi gibi: ülke/para birimi yok
    const row = async () => (await db.query<{ ulke: string | null; para: string | null; fiyat: string | null }>(
      `select store_country as ulke, store_currency as para, store_price_micros::text as fiyat from entitlements where store_ref = 'tok-c-yurtdisi'`)).rows[0];
    assert.deepEqual(await row(), { ulke: null, para: null, fiyat: null });
    google.set('tok-c-yurtdisi', g('tok-c-yurtdisi', c, { country: 'US', currency: 'USD' }));
    await reconcileStoreSubscriptions(db, { apple: null, google: stores.google }, NOW);
    assert.deepEqual(await row(), { ulke: 'US', para: 'USD', fiyat: null });
    google.set('tok-c-yurtdisi', g('tok-c-yurtdisi', c)); // bildirmeyen yanıt
    await reconcileStoreSubscriptions(db, { apple: null, google: stores.google }, NOW);
    assert.deepEqual(await row(), { ulke: 'US', para: 'USD', fiyat: null });
    // Apple: fiyat da yazılır
    await seed({ ...g('2000000777', c), source: 'app_store', country: 'TR', currency: 'TRY', priceMicros: 169_990_000 });
    const ap = (await db.query<{ ulke: string; para: string; fiyat: string }>(
      `select store_country as ulke, store_currency as para, store_price_micros::text as fiyat from entitlements where store_ref = '2000000777'`)).rows[0];
    assert.deepEqual(ap, { ulke: 'TR', para: 'TRY', fiyat: '169990000' });
  });
});
