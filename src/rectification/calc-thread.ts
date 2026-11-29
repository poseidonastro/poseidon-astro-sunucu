import { Worker } from 'node:worker_threads';

import { runRectification } from '../astrology/rectification-engine.ts';
import type { Compute } from './calc.ts';

/** Sunucuda: hesap ayrı iş parçacığında (ana sunucu yanıt vermeye devam eder). Hata olursa iş parçacığı yeniden başlatılır. */
export function threadCompute(ephePath: string | undefined): Compute {
  let worker: Worker | null = null;
  let seq = 0;
  const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void; onProgress: Parameters<Compute>[2] }>();
  const start = () => {
    worker = new Worker(new URL('./calc-worker.ts', import.meta.url), { workerData: { ephePath } });
    worker.on('message', (m: { id: number; progress?: unknown; result?: unknown; error?: string }) => {
      const w = waiting.get(m.id);
      if (!w) return;
      if (m.progress) { w.onProgress(m.progress as Parameters<Parameters<Compute>[2]>[0]); return; }
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error)); else w.resolve(m.result as never);
    });
    worker.on('error', (e: unknown) => { for (const w of waiting.values()) w.reject(e instanceof Error ? e : new Error(String(e))); waiting.clear(); worker = null; });
    worker.on('exit', () => { for (const w of waiting.values()) w.reject(new Error('hesap iş parçacığı kapandı')); waiting.clear(); worker = null; });
    worker.unref();
  };
  return (input, config, onProgress) => new Promise((resolve, reject) => {
    if (!worker) start();
    const id = ++seq;
    waiting.set(id, { resolve: resolve as (v: never) => void, reject, onProgress });
    worker!.postMessage({ id, input, config });
  });
}

/** Testlerde: aynı iş parçacığında (efemeris test kurulumunda başlatılmış olmalı). */
export const inlineCompute: Compute = async (input, config, onProgress) => runRectification(input, config, { onProgress });
