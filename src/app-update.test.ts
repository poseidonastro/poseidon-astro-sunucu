import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

const CFG = { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' } as const;

/** Zorunlu güncelleme (29.11.2026 kullanıcı kararı): sunucu desteklenen en düşük yapı numarasını /v1/config ile bildirir. */
describe('zorunlu güncelleme yapılandırması', () => {
  it('ayar yoksa kapalı (0) ve iOS bağlantısı yok', async () => {
    const app = buildApp({ config: CFG, rateLimit: false });
    try {
      const r = await app.inject({ method: 'GET', url: '/v1/config' });
      assert.equal(r.statusCode, 200);
      assert.deepEqual(r.json().guncelleme, { enAzSurum: { android: 0, ios: 0 }, magaza: { ios: null } });
    } finally { await app.close(); }
  });

  it('verilen sınırlar ve iOS mağaza bağlantısı oturumsuz bildirilir', async () => {
    const app = buildApp({ config: CFG, rateLimit: false, appUpdate: { minAndroid: 14, minIos: 3, iosStoreUrl: 'https://apps.apple.com/app/id1' } });
    try {
      const r = await app.inject({ method: 'GET', url: '/v1/config' });
      assert.deepEqual(r.json().guncelleme, { enAzSurum: { android: 14, ios: 3 }, magaza: { ios: 'https://apps.apple.com/app/id1' } });
    } finally { await app.close(); }
  });

  it('ortam değişkenleri: varsayılan 0; negatif ve sayı olmayan reddedilir', () => {
    const env = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' };
    const c = loadConfig(env);
    assert.equal(c.MIN_APP_BUILD_ANDROID, 0);
    assert.equal(c.MIN_APP_BUILD_IOS, 0);
    assert.equal(c.IOS_APP_STORE_URL, undefined);
    assert.equal(loadConfig({ ...env, MIN_APP_BUILD_ANDROID: '14' }).MIN_APP_BUILD_ANDROID, 14);
    assert.throws(() => loadConfig({ ...env, MIN_APP_BUILD_ANDROID: '-1' }));
    assert.throws(() => loadConfig({ ...env, MIN_APP_BUILD_IOS: 'x' }));
  });
});
