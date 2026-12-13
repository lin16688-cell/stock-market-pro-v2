/**
 * Browser-Direct Taiwan-Friendly Fallback Providers (when local XQ host is OFF).
 * Every single quote/bar passes Gate 2 Auditor (canonicalDataBus) before reaching any UI component.
 *
 * Layer 1 (Zero server, uses user's own Taiwan phone/Wi-Fi IP):
 *   - FinMind public API (CORS-open) -> any TW stock 420-day real OHLCV
 *   - cnyes public API (CORS-open)   -> real-time quotes for TW stocks, TAIEX, TPEX, FITXN*1, Global/US
 * Layer 2 (Optional free Cloudflare Worker edge proxy):
 *   - Yahoo Finance v8 intraday/global JSON + TWSE OpenAPI v1
 */

import { DEFAULT_RUNTIME_CONFIG, readSavedWorkerUrl } from '@/config/runtimeConfig';
import type { BarItem } from './client';
import type { CanonicalEnvelope } from './schemas';

let _directSeq = 1;

export function toCnyesId(symbol: string, market = 'tse'): string | null {
  const s = symbol.trim().toUpperCase();
  if (s === 'TAIEX') return 'TWS:TSE01:INDEX';
  if (s === 'TPEX') return 'TWS:OTC01:INDEX';
  if (s === 'FITXN*1') return 'TWF:TXF0:FUTURE';
  if (market === 'otc' || market === 'tse' || /^\d{4,6}[A-Z]?$/.test(s)) {
    return `TWS:${s}:STOCK`;
  }
  return null;
}

/** Fetch real 420-day historical daily bars directly from FinMind public API (Taiwan CORS-friendly). */
export async function fetchFinMindDailyBars(
  symbol: string,
  market = 'tse',
  signal?: AbortSignal,
): Promise<BarItem[]> {
  const sym = symbol.trim().toUpperCase();
  const dataId = sym === 'TAIEX' ? 'TAIEX' : sym === 'TPEX' ? 'TPEx' : sym;
  const startDate = new Date(Date.now() - 420 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const url = `${DEFAULT_RUNTIME_CONFIG.finmindApiBase}?dataset=TaiwanStockPrice&data_id=${encodeURIComponent(
    dataId,
  )}&start_date=${startDate}`;

  const r = await fetch(url, { signal, cache: 'no-store' });
  if (!r.ok) return [];
  const json = await r.json();
  const rows: Array<any> = Array.isArray(json?.data) ? json.data : [];
  const bars: BarItem[] = [];
  for (const row of rows) {
    const o = Number(row.open);
    const h = Number(row.max);
    const l = Number(row.min);
    const c = Number(row.close);
    const vol = Number(row.Trading_Volume || 0);
    const amt = Number(row.Trading_money || 0);
    const tradeDate = String(row.date || '').slice(0, 10);
    if (!tradeDate || !(o > 0 && h > 0 && l > 0 && c > 0)) continue;
    const ts = Date.parse(`${tradeDate}T13:30:00+08:00`);
    bars.push({
      symbol: sym,
      market,
      timeframe: '1D',
      ts: Number.isFinite(ts) ? ts : Date.now(),
      tradeDate,
      open: o,
      high: Math.max(h, o, c),
      low: Math.min(l, o, c),
      close: c,
      volume: Math.round(vol / 1000), // convert shares -> lots (張) to match TW convention
      amount: amt > 0 ? amt : null,
      adjOpen: o,
      adjHigh: Math.max(h, o, c),
      adjLow: Math.min(l, o, c),
      adjClose: c,
    });
  }
  return bars;
}

/** Fetch real-time quotes directly from cnyes (CORS-open) and wrap as CanonicalEnvelopes for Gate 2. */
export async function fetchCnyesLiveEnvelopes(
  symbols: Array<{ symbol: string; market?: string }>,
  signal?: AbortSignal,
): Promise<CanonicalEnvelope[]> {
  type MarketKind = 'tse' | 'otc' | 'idx' | 'fut' | 'global';
  const normalizeMarket = (m?: string): MarketKind => {
    if (m === 'otc' || m === 'idx' || m === 'fut' || m === 'global') return m;
    return 'tse';
  };
  const mapping = new Map<string, { symbol: string; market: MarketKind }>();
  for (const s of symbols) {
    const cid = toCnyesId(s.symbol, s.market);
    if (cid) mapping.set(cid, { symbol: s.symbol.toUpperCase(), market: normalizeMarket(s.market) });
  }
  if (mapping.size === 0) return [];

  const url = `${DEFAULT_RUNTIME_CONFIG.cnyesQuoteBase}/${Array.from(mapping.keys()).join(',')}`;
  const r = await fetch(url, { signal, cache: 'no-store' });
  if (!r.ok) return [];
  const json = await r.json();
  const rows: Array<any> = Array.isArray(json?.data) ? json.data : [];
  const now = Date.now();
  const envelopes: CanonicalEnvelope[] = [];

  for (const row of rows) {
    const cid = String(row['0'] || '');
    const meta = mapping.get(cid);
    if (!meta) continue;
    const price = Number(row['6']);
    const prevClose = Number(row['21']);
    if (!(price > 0)) continue;
    envelopes.push({
      seq: _directSeq++,
      channel: 'quote',
      symbol: meta.symbol,
      market: meta.market,
      source: 'cnyes',
      priority: 2,
      exchangeTs: now,
      ingestTs: now,
      payload: {
        symbol: meta.symbol,
        market: meta.market,
        price,
        open: Number(row['12']) || undefined,
        high: Number(row['13']) || undefined,
        low: Number(row['14']) || undefined,
        prevClose: prevClose > 0 ? prevClose : undefined,
        volume: Number(row['800001']) || 0,
      },
    });
  }
  return envelopes;
}

/** Optional Layer 2: Fetch Yahoo v8 bars through user's free Cloudflare Worker edge proxy. */
export async function fetchWorkerYahooBars(
  symbol: string,
  market: string,
  tf: string,
  signal?: AbortSignal,
): Promise<BarItem[]> {
  const workerUrl = readSavedWorkerUrl();
  if (!workerUrl) return [];
  const sym = symbol.trim().toUpperCase();
  const ySym =
    sym === 'TAIEX'
      ? '^TWII'
      : sym === 'TPEX'
        ? '^TWOII'
        : /^\d{4,6}[A-Z]?$/.test(sym)
          ? `${sym}.${market === 'otc' ? 'TWO' : 'TW'}`
          : sym;
  const intervalMap: Record<string, { interval: string; range: string }> = {
    '1m': { interval: '1m', range: '5d' },
    '5m': { interval: '5m', range: '1mo' },
    '15m': { interval: '15m', range: '1mo' },
    '30m': { interval: '30m', range: '1mo' },
    '60m': { interval: '60m', range: '3mo' },
    '1D': { interval: '1d', range: '2y' },
    '1W': { interval: '1wk', range: '5y' },
    '1M': { interval: '1mo', range: '10y' },
  };
  const spec = intervalMap[tf] || { interval: '1d', range: '2y' };
  const url = `${workerUrl}/yahoo/chart?symbol=${encodeURIComponent(ySym)}&interval=${spec.interval}&range=${spec.range}`;
  const r = await fetch(url, { signal, cache: 'no-store' });
  if (!r.ok) return [];
  const json = await r.json();
  const res = json?.chart?.result?.[0];
  if (!res?.timestamp?.length) return [];
  const q = res.indicators?.quote?.[0] || {};
  const adj = res.indicators?.adjclose?.[0]?.adjclose || [];
  const bars: BarItem[] = [];
  for (let i = 0; i < res.timestamp.length; i++) {
    const o = Number(q.open?.[i]);
    const h = Number(q.high?.[i]);
    const l = Number(q.low?.[i]);
    const c = Number(q.close?.[i]);
    if (!(o > 0 && h > 0 && l > 0 && c > 0)) continue;
    const tsMs = Number(res.timestamp[i]) * 1000;
    const d = new Date(tsMs + 8 * 3600 * 1000);
    const tradeDate = d.toISOString().slice(0, 10);
    const ac = Number(adj[i]) || c;
    const ratio = ac / c;
    bars.push({
      symbol: sym,
      market,
      timeframe: tf,
      ts: tsMs,
      tradeDate,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: Math.round(Number(q.volume?.[i] || 0) / 1000),
      adjOpen: o * ratio,
      adjHigh: h * ratio,
      adjLow: l * ratio,
      adjClose: ac,
    });
  }
  return bars;
}
