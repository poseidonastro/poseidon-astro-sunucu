import type { AppConfig } from '../config.ts';
import { createAppleStore } from './apple.ts';
import { createGoogleStore } from './google.ts';
import type { StoreClients } from './store-types.ts';

/**
 * Mağaza istemcilerini ortam ayarlarından kurar (sunucu ve uzlaştırma komutu ortak kullanır).
 * Yalnızca gerekli ayarların hepsi varsa ilgili mağaza etkinleşir.
 * Canlıda Apple ortamı açıkça seçilmeli: varsayılan Sandbox canlı satın almaları doğrulayamaz (Codex incelemesi).
 */
export function createStoresFromConfig(config: AppConfig): StoreClients {
  if (config.NODE_ENV === 'production' && config.APPLE_IAP_KEY_ID) {
    if (config.APPLE_IAP_ENVIRONMENT !== 'Production' || !config.APPLE_APP_APPLE_ID) {
      throw new Error('Canlı sunucuda APPLE_IAP_ENVIRONMENT=Production ve APPLE_APP_APPLE_ID zorunludur.');
    }
  }
  return {
    apple:
      config.APPLE_IAP_KEY_ID && config.APPLE_IAP_ISSUER_ID && config.APPLE_IAP_PRIVATE_KEY_FILE
        ? createAppleStore({
            bundleId: config.APPLE_BUNDLE_ID,
            environment: config.APPLE_IAP_ENVIRONMENT ?? 'Sandbox',
            keyId: config.APPLE_IAP_KEY_ID,
            issuerId: config.APPLE_IAP_ISSUER_ID,
            privateKeyPath: config.APPLE_IAP_PRIVATE_KEY_FILE,
            ...(config.APPLE_APP_APPLE_ID ? { appAppleId: config.APPLE_APP_APPLE_ID } : {}),
          })
        : null,
    google:
      config.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE && config.GOOGLE_RTDN_AUDIENCE && config.GOOGLE_RTDN_SERVICE_ACCOUNT
        ? createGoogleStore(
            {
              packageName: config.GOOGLE_PLAY_PACKAGE,
              serviceAccountFile: config.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE,
              pushAudience: config.GOOGLE_RTDN_AUDIENCE,
              pushServiceAccount: config.GOOGLE_RTDN_SERVICE_ACCOUNT,
            },
            () => new Date(),
          )
        : null,
  };
}
