import { describe, expect, it } from 'vitest';
import golden from '../../../../../tests/golden/fixtures/real_market_samples.json';
import { computeAllIndicatorsTS } from '../engine';
import { SCREENER_CONDITIONS_CATALOG } from '@/config/runtimeConfig';

describe('Pure TS 15-Indicator Quant Engine (Offline Web Worker Parity)', () => {
  it('computes all 15 indicators and AI diagnosis on real 2330 bars without backend', () => {
    const bars = golden.symbols['2330'].bars;
    const { indicators, aiDiagnosis } = computeAllIndicatorsTS(bars, {
      adj: true,
      bestMaOptMode: 1,
      bestMaUsePlateau: true,
    });

    expect(Object.keys(indicators)).toHaveLength(15);
    expect(indicators.supertrend.trend).toHaveLength(bars.length);
    expect(indicators.tower.items).toHaveLength(bars.length);
    expect(indicators.rs_macd.items).toHaveLength(bars.length);
    expect(indicators.best_auto_ma.bestMa).toBeGreaterThan(0);
    expect(typeof indicators.best_auto_ma.isPlateau).toBe('boolean');
    expect(aiDiagnosis).not.toBeNull();
    expect(typeof aiDiagnosis?.aiScore).toBe('number');
  });

  it('exposes the complete 60-condition screener catalog', () => {
    expect(SCREENER_CONDITIONS_CATALOG).toHaveLength(60);
    const ids = new Set(SCREENER_CONDITIONS_CATALOG.map((c) => c.id));
    expect(ids.size).toBe(60);
  });
});
