import { BarItem } from '@/data-hub/client';

export interface PaneRect {
  id: string;
  top: number;
  height: number;
  bottom: number;
}

export interface ChartViewport {
  width: number;
  height: number;
  plotLeft: number;
  plotRight: number;
  plotWidth: number;
  axisWidth: number;
  startIndex: number;
  endIndex: number;
  visibleCount: number;
  barStep: number;
  barWidth: number;
  mainPane: PaneRect;
  pricePlotBottom: number;
  subPanes: PaneRect[];
  priceMin: number;
  priceMax: number;
  indexToX: (barIndex: number) => number;
  xToIndex: (x: number) => number;
  priceToY: (price: number) => number;
  yToPrice: (y: number) => number;
}

/**
 * Pure immutable coordinate projection engine (Layer 1 of 3-layer Canvas engine).
 * Eliminates v1's hidden state.lastMainScale / state.chartSplitYs side-effect coupling.
 */
export function computeChartViewport(params: {
  width: number;
  height: number;
  bars: BarItem[];
  visibleCount: number;
  viewEndOffset: number;
  subPaneCount: number;
  adjMode: boolean;
  extraPriceValues?: Array<number | null | undefined>;
}): ChartViewport {
  const { width, height, bars, visibleCount, viewEndOffset, subPaneCount, adjMode, extraPriceValues } = params;
  const axisWidth = 64;
  const plotLeft = 8;
  const plotRight = Math.max(plotLeft + 40, width - axisWidth);
  const plotWidth = plotRight - plotLeft;
  const topPad = 24;
  const bottomAxisH = 22;
  const usableH = Math.max(120, height - topPad - bottomAxisH);

  const subRatio = subPaneCount === 0 ? 0 : subPaneCount === 1 ? 0.24 : subPaneCount === 2 ? 0.37 : 0.45;
  const mainH = Math.floor(usableH * (1 - subRatio));
  const mainPane: PaneRect = { id: 'main', top: topPad, height: mainH, bottom: topPad + mainH };
  // Reserve 34px dedicated bottom lanes inside mainPane so candles never overlap 7-trend / signal / V44 ↑ lanes
  const bottomLaneReserve = Math.min(34, Math.floor(mainH * 0.16));
  const pricePlotH = Math.max(60, mainH - bottomLaneReserve);
  const pricePlotBottom = mainPane.top + pricePlotH;

  const subPanes: PaneRect[] = [];
  if (subPaneCount > 0) {
    const eachH = Math.floor((usableH - mainH) / subPaneCount);
    for (let s = 0; s < subPaneCount; s++) {
      const top = mainPane.bottom + s * eachH;
      subPanes.push({ id: `sub-${s}`, top, height: eachH, bottom: top + eachH });
    }
  }

  const total = bars.length;
  const clampedEnd = Math.max(0, Math.min(total, total - viewEndOffset));
  const clampedCount = Math.min(total, Math.max(10, visibleCount));
  const startIndex = Math.max(0, clampedEnd - clampedCount);
  const endIndex = Math.max(startIndex, clampedEnd);
  const span = Math.max(1, endIndex - startIndex);

  const barStep = plotWidth / span;
  const barWidth = Math.max(2, Math.min(18, barStep * 0.68));

  let pMin = Infinity;
  let pMax = -Infinity;
  for (let i = startIndex; i < endIndex; i++) {
    const b = bars[i];
    const hi = adjMode && b.adjHigh != null ? b.adjHigh : b.high;
    const lo = adjMode && b.adjLow != null ? b.adjLow : b.low;
    if (hi > pMax) pMax = hi;
    if (lo < pMin) pMin = lo;
  }
  if (extraPriceValues) {
    for (const v of extraPriceValues) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        if (v > pMax) pMax = v;
        if (v < pMin) pMin = v;
      }
    }
  }
  if (!Number.isFinite(pMin) || !Number.isFinite(pMax) || pMax <= pMin) {
    pMin = 0;
    pMax = 100;
  }
  const pad = (pMax - pMin) * 0.08;
  const priceMin = Math.max(0, pMin - pad);
  const priceMax = pMax + pad;

  const indexToX = (barIndex: number) => plotLeft + (barIndex - startIndex + 0.5) * barStep;
  const xToIndex = (x: number) => {
    const raw = Math.floor((x - plotLeft) / barStep) + startIndex;
    return Math.max(startIndex, Math.min(endIndex - 1, raw));
  };
  const priceToY = (price: number) => {
    const ratio = (priceMax - price) / Math.max(1e-9, priceMax - priceMin);
    return mainPane.top + ratio * pricePlotH;
  };
  const yToPrice = (y: number) => {
    const ratio = (y - mainPane.top) / Math.max(1, pricePlotH);
    return priceMax - ratio * (priceMax - priceMin);
  };

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotWidth,
    axisWidth,
    startIndex,
    endIndex,
    visibleCount: span,
    barStep,
    barWidth,
    mainPane,
    pricePlotBottom,
    subPanes,
    priceMin,
    priceMax,
    indexToX,
    xToIndex,
    priceToY,
    yToPrice,
  };
}
