import { parentPort, workerData } from 'node:worker_threads';

import { initEphemeris } from '../ephemeris/swiss.ts';
import { runRectification, type RectInput } from '../astrology/rectification-engine.ts';
import type { RectConfig } from '../astrology/rectification-config.ts';

/**
 * Rektifikasyon hesabı için iş parçacığı (talimat §51: uzun hesap ana sunucuyu dondurmaz). Aynı efemeris dosyalarıyla
 * başlatılır; her istek için ilerleme ve sonucu ana iş parçacığına iletir.
 */
initEphemeris((workerData as { ephePath?: string }).ephePath);
parentPort!.on('message', (msg: { id: number; input: RectInput; config: RectConfig }) => {
  try {
    const out = runRectification(msg.input, msg.config, { onProgress: (p) => parentPort!.postMessage({ id: msg.id, progress: p }) });
    parentPort!.postMessage({ id: msg.id, result: out });
  } catch (e) {
    parentPort!.postMessage({ id: msg.id, error: String((e as Error).message ?? e) });
  }
});
