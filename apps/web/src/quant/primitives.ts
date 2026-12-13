/**
 * Pure TypeScript Numerical Primitives matching packages/quant-engine/primitives.py 1:1.
 * Used inside the off-main-thread Web Worker so all 15 indicators run smoothly without a backend.
 */

export interface OhlcvArrays {
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  v: Float64Array;
}

export interface SimpleBar {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  tradeDate?: string;
  adjOpen?: number | null;
  adjHigh?: number | null;
  adjLow?: number | null;
  adjClose?: number | null;
}

export function extractOhlcv(bars: SimpleBar[], adj = true): OhlcvArrays {
  const n = bars.length;
  const o = new Float64Array(n);
  const h = new Float64Array(n);
  const l = new Float64Array(n);
  const c = new Float64Array(n);
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (adj && b.adjClose != null) {
      o[i] = b.adjOpen ?? b.open;
      h[i] = b.adjHigh ?? b.high;
      l[i] = b.adjLow ?? b.low;
      c[i] = b.adjClose;
    } else {
      o[i] = b.open;
      h[i] = b.high;
      l[i] = b.low;
      c[i] = b.close;
    }
    v[i] = b.volume || 0;
  }
  return { o, h, l, c, v };
}

export function sma(values: Float64Array, period: number): Float64Array {
  const n = values.length;
  const out = new Float64Array(n).fill(NaN);
  const p = Math.max(1, Math.floor(period));
  if (n < p) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
    if (i >= p) sum -= values[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

export function ema(values: Float64Array, period: number): Float64Array {
  const n = values.length;
  const out = new Float64Array(n).fill(NaN);
  if (n === 0) return out;
  const k = 2 / (Math.max(1, period) + 1);
  out[0] = values[0];
  for (let i = 1; i < n; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function wma(values: Float64Array, period: number): Float64Array {
  const n = values.length;
  const out = new Float64Array(n).fill(NaN);
  const p = Math.max(1, Math.floor(period));
  if (n < p) return out;
  const denom = (p * (p + 1)) / 2;
  for (let i = p - 1; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < p; j++) {
      acc += values[i - p + 1 + j] * (j + 1);
    }
    out[i] = acc / denom;
  }
  return out;
}

export function wilderAtr(h: Float64Array, l: Float64Array, c: Float64Array, period: number): Float64Array {
  const n = c.length;
  const out = new Float64Array(n).fill(NaN);
  if (n === 0) return out;
  const p = Math.max(1, Math.floor(period));
  const tr = new Float64Array(n);
  tr[0] = h[0] - l[0];
  for (let i = 1; i < n; i++) {
    tr[i] = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  }
  if (n < p) return out;
  let sum = 0;
  for (let i = 0; i < p; i++) sum += tr[i];
  out[p - 1] = sum / p;
  for (let i = p; i < n; i++) {
    out[i] = (out[i - 1] * (p - 1) + tr[i]) / p;
  }
  return out;
}

export function wilderRsi(c: Float64Array, period: number): Float64Array {
  const n = c.length;
  const out = new Float64Array(n).fill(50);
  const p = Math.max(1, Math.floor(period));
  if (n <= p) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= p; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) avgGain += d;
    else avgLoss -= d;
  }
  avgGain /= p;
  avgLoss /= p;
  out[p] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = p + 1; i < n; i++) {
    const d = c[i] - c[i - 1];
    const g = d > 0 ? d : 0;
    const lo = d < 0 ? -d : 0;
    avgGain = (avgGain * (p - 1) + g) / p;
    avgLoss = (avgLoss * (p - 1) + lo) / p;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function macdSeries(c: Float64Array, fast = 12, slow = 26, sig = 9) {
  const ef = ema(c, fast);
  const es = ema(c, slow);
  const dif = new Float64Array(c.length);
  for (let i = 0; i < c.length; i++) dif[i] = ef[i] - es[i];
  const dea = ema(dif, sig);
  const osc = new Float64Array(c.length);
  for (let i = 0; i < c.length; i++) osc[i] = dif[i] - dea[i];
  return { dif, dea, osc };
}

export function ehlersUs(c: Float64Array, period: number): Float64Array {
  const n = c.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(2, period);
  const a1 = Math.exp((-1.414 * Math.PI) / p);
  const b1 = 2 * a1 * Math.cos((1.414 * Math.PI) / p);
  const c2 = b1;
  const c3 = -a1 * a1;
  const c1 = 1 - c2 - c3;
  out[0] = c[0];
  if (n > 1) out[1] = c[1];
  for (let i = 2; i < n; i++) {
    out[i] = (c1 * (c[i] + c[i - 1])) / 2 + c2 * out[i - 1] + c3 * out[i - 2];
  }
  return out;
}

export function toNullable(arr: Float64Array, decimals = 4): Array<number | null> {
  const m = 10 ** decimals;
  const res: Array<number | null> = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    res[i] = Number.isFinite(v) ? Math.round(v * m) / m : null;
  }
  return res;
}

export function roundN(v: number, decimals = 4): number {
  const m = 10 ** decimals;
  return Math.round(v * m) / m;
}
