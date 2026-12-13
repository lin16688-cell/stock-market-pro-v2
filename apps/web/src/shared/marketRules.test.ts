import { describe, expect, it } from 'vitest';
import { calcTwLimitPrices, getTwLimitState, getTwTickSize, resolveSymbolMarket } from './marketRules';

describe('Taiwan marketRules (TS contract)', () => {
  it('resolves markets consistently across equities, indices, futures, and global', () => {
    expect(resolveSymbolMarket('2330')).toBe('tse');
    expect(resolveSymbolMarket('6190', '', '上櫃 · 電子零組件')).toBe('otc');
    expect(resolveSymbolMarket('TAIEX')).toBe('idx');
    expect(resolveSymbolMarket('FITXN*1')).toBe('fut');
    expect(resolveSymbolMarket('NVDA')).toBe('global');
  });

  it('computes official tick sizes for equities and ETFs', () => {
    expect(getTwTickSize(9.5, false)).toBe(0.01);
    expect(getTwTickSize(49.5, false)).toBe(0.05);
    expect(getTwTickSize(66.8, false)).toBe(0.1);
    expect(getTwTickSize(250, false)).toBe(0.5);
    expect(getTwTickSize(800, false)).toBe(1.0);
    expect(getTwTickSize(1050, false)).toBe(5.0);
    expect(getTwTickSize(45, true)).toBe(0.01);
    expect(getTwTickSize(180, true)).toBe(0.05);
  });

  it('computes exact limit up/down prices and detects real limit-down case (6190: 66.8 -> 60.2)', () => {
    const limits = calcTwLimitPrices(66.8, false);
    expect(limits.limitDown).toBe(60.2);
    expect(limits.limitUp).toBe(73.4);
    expect(getTwLimitState(60.2, 66.8, '6190', 'otc')).toBe('down');
    expect(getTwLimitState(73.4, 66.8, '6190', 'otc')).toBe('up');
    expect(getTwLimitState(63.6, 66.8, '6190', 'otc')).toBe('none');
    expect(getTwLimitState(36814, 38880, 'TAIEX', 'idx')).toBe('none');
  });
});
