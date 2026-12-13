import { describe, expect, it } from 'vitest';
import { CanonicalDataBus } from './bus';

const makeValidQuoteEnvelope = (overrides: Record<string, unknown> = {}) => ({
  seq: 1,
  channel: 'quote',
  symbol: '6190',
  market: 'otc',
  source: 'xq_dde',
  priority: 1,
  exchangeTs: 1797053400000,
  ingestTs: 1797053400100,
  payload: {
    symbol: '6190',
    market: 'otc',
    price: 60.2,
    open: 63.6,
    high: 64.0,
    low: 60.2,
    prevClose: 66.8,
    volume: 4475,
    limitState: 'down',
  },
  ...overrides,
});

describe('Frontend Gate 2 Auditor & CanonicalDataBus', () => {
  it('accepts valid canonical quote envelope and delivers to single-channel subscribers', () => {
    const bus = new CanonicalDataBus();
    const received: unknown[] = [];
    bus.subscribe('quote', '6190', (env) => received.push(env));

    const ok = bus.ingestRaw(makeValidQuoteEnvelope());
    expect(ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(bus.getQuarantine()).toHaveLength(0);
  });

  it('rejects NaN/negative prices and records into quarantine', () => {
    const bus = new CanonicalDataBus();
    const okNaN = bus.ingestRaw(
      makeValidQuoteEnvelope({
        payload: { symbol: '6190', market: 'otc', price: Number.NaN, volume: 10 },
      }),
    );
    const okNeg = bus.ingestRaw(
      makeValidQuoteEnvelope({
        seq: 2,
        payload: { symbol: '6190', market: 'otc', price: -5, volume: 10 },
      }),
    );

    expect(okNaN).toBe(false);
    expect(okNeg).toBe(false);
    expect(bus.getQuarantine()).toHaveLength(2);
    expect(bus.getQuarantine()[0].reasonCode).toBe('PAYLOAD_INVALID');
  });

  it('rejects impossible >15% spike anomaly on Taiwan cash equities', () => {
    const bus = new CanonicalDataBus();
    const ok = bus.ingestRaw(
      makeValidQuoteEnvelope({
        payload: {
          symbol: '6190',
          market: 'otc',
          price: 90.0, // +34.7% from 66.8
          prevClose: 66.8,
          volume: 100,
        },
      }),
    );

    expect(ok).toBe(false);
    expect(bus.getQuarantine()[0].reasonCode).toBe('PRICE_SPIKE_ANOMALY');
  });

  it('rejects timestamp regression and lower-priority stale overwrite', () => {
    const bus = new CanonicalDataBus();
    expect(bus.ingestRaw(makeValidQuoteEnvelope({ seq: 1, exchangeTs: 1797053405000, priority: 1 }))).toBe(true);

    // Older timestamp rejected
    expect(bus.ingestRaw(makeValidQuoteEnvelope({ seq: 2, exchangeTs: 1797053401000, priority: 1 }))).toBe(false);
    expect(bus.getQuarantine()[0].reasonCode).toBe('TIMESTAMP_REGRESSION');

    // Lower priority within 5s window rejected
    expect(
      bus.ingestRaw(
        makeValidQuoteEnvelope({
          seq: 3,
          source: 'yahoo',
          priority: 3,
          exchangeTs: 1797053407000,
        }),
      ),
    ).toBe(false);
    expect(bus.getQuarantine()[0].reasonCode).toBe('LOWER_PRIORITY_STALE');
  });

  it('detects sequence gaps so UI can trigger snapshot resync', () => {
    const bus = new CanonicalDataBus();
    const gaps: Array<{ expected: number; received: number }> = [];
    bus.onSequenceGap((g) => gaps.push(g));

    bus.ingestRaw(makeValidQuoteEnvelope({ seq: 10, exchangeTs: 1797053400000 }));
    bus.ingestRaw(makeValidQuoteEnvelope({ seq: 14, exchangeTs: 1797053401000 }));

    expect(gaps).toEqual([{ expected: 11, received: 14 }]);
  });

  it('rejects malformed OHLC bar geometry (high < close)', () => {
    const bus = new CanonicalDataBus();
    const ok = bus.ingestRaw({
      seq: 1,
      channel: 'bar',
      symbol: '2330',
      market: 'tse',
      source: 'twse_official',
      priority: 2,
      exchangeTs: 1797053400000,
      ingestTs: 1797053400100,
      payload: {
        symbol: '2330',
        market: 'tse',
        timeframe: '1D',
        ts: 1797053400000,
        tradeDate: '2026-12-11',
        open: 1000,
        high: 990, // invalid: lower than open/close
        low: 980,
        close: 1010,
        volume: 25000,
      },
    });

    expect(ok).toBe(false);
    expect(bus.getQuarantine()[0].reasonCode).toBe('PAYLOAD_INVALID');
  });
});
