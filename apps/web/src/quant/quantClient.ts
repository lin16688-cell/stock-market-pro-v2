/**
 * Off-main-thread Quant Worker Client with graceful synchronous fallback in test/SSR environments.
 */

import { computeAllIndicatorsTS, ComputeQuantOptions } from './engine';
import type { SimpleBar } from './primitives';

class QuantWorkerClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('./quantWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (evt: MessageEvent) => {
          const { id, ok, result, error } = evt.data || {};
          const entry = this.pending.get(id);
          if (!entry) return;
          this.pending.delete(id);
          if (ok) entry.resolve(result);
          else entry.reject(new Error(error || 'Quant worker computation failed'));
        };
        this.worker.onerror = () => {
          this.worker?.terminate();
          this.worker = null;
        };
      } catch {
        this.worker = null;
      }
    }
    return this.worker;
  }

  async compute(bars: SimpleBar[], options: ComputeQuantOptions = {}): Promise<{ indicators: Record<string, any>; aiDiagnosis: any }> {
    const w = this.ensureWorker();
    if (!w) {
      return computeAllIndicatorsTS(bars, options);
    }
    const id = ++this.reqId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ id, bars, options });
    });
  }
}

export const quantWorkerClient = new QuantWorkerClient();
