/** Dedicated Web Worker executing all 15 indicators off the UI main thread (keeps 60fps Canvas smooth). */

import { computeAllIndicatorsTS, ComputeQuantOptions } from './engine';
import type { SimpleBar } from './primitives';

interface WorkerRequest {
  id: number;
  bars: SimpleBar[];
  options: ComputeQuantOptions;
}

self.onmessage = (evt: MessageEvent<WorkerRequest>) => {
  const { id, bars, options } = evt.data;
  try {
    const result = computeAllIndicatorsTS(bars, options);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
