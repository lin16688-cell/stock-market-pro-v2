import { BarItem } from '@/data-hub/client';
import { ChartDrawing, FlagshipVisibility, MaConfig, SubchartType } from '@/stores/dashboardStore';
import { ChartViewport, PaneRect } from './viewport';

const UP_COLOR = '#ef4444';
const DOWN_COLOR = '#10b981';
const GRID_COLOR = 'rgba(35, 41, 54, 0.85)';
const TEXT_MUTED = '#787b86';

function getBarPrices(b: BarItem, adj: boolean) {
  if (adj && b.adjClose != null) {
    return {
      o: b.adjOpen ?? b.open,
      h: b.adjHigh ?? b.high,
      l: b.adjLow ?? b.low,
      c: b.adjClose,
    };
  }
  return { o: b.open, h: b.high, l: b.low, c: b.close };
}

export function drawGridAndAxes(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  bars: BarItem[],
): void {
  ctx.save();
  ctx.strokeStyle = GRID_COLOR;
  ctx.lineWidth = 1;
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = '11px "JetBrains Mono", monospace';

  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const y = vp.mainPane.top + (vp.mainPane.height * i) / steps;
    const price = vp.priceMax - ((vp.priceMax - vp.priceMin) * i) / steps;
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, y);
    ctx.lineTo(vp.plotRight, y);
    ctx.stroke();
    ctx.fillText(price.toFixed(price >= 100 ? 1 : 2), vp.plotRight + 6, y + 4);
  }

  for (const sp of vp.subPanes) {
    ctx.strokeStyle = '#2d3748';
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, sp.top);
    ctx.lineTo(vp.width, sp.top);
    ctx.stroke();
  }

  const tickCount = Math.min(6, vp.visibleCount);
  const stride = Math.max(1, Math.floor(vp.visibleCount / Math.max(1, tickCount)));
  ctx.fillStyle = TEXT_MUTED;
  for (let idx = vp.startIndex; idx < vp.endIndex; idx += stride) {
    const x = vp.indexToX(idx);
    const label = bars[idx]?.tradeDate?.slice(5) ?? '';
    ctx.fillText(label, x - 16, vp.height - 6);
  }
  ctx.restore();
}

export function drawCustomMaLayer(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  bars: BarItem[],
  maConfigs: MaConfig[],
  adjMode: boolean,
): void {
  const closes = bars.map((b) => getBarPrices(b, adjMode).c);
  for (const cfg of maConfigs) {
    if (!cfg.enabled || cfg.period < 2) continue;
    const p = cfg.period;
    const series: Array<number | null> = new Array(closes.length).fill(null);
    let sum = 0;
    for (let i = 0; i < closes.length; i++) {
      sum += closes[i];
      if (i >= p) sum -= closes[i - p];
      if (i >= p - 1) series[i] = sum / p;
    }
    drawLineSeries(ctx, vp, series, cfg.color, 1.25);
  }
}

export function drawCandlesticksLayer(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  bars: BarItem[],
  adjMode: boolean,
): void {
  ctx.save();
  for (let i = vp.startIndex; i < vp.endIndex; i++) {
    const { o, h, l, c } = getBarPrices(bars[i], adjMode);
    const x = vp.indexToX(i);
    const yH = vp.priceToY(h);
    const yL = vp.priceToY(l);
    const yO = vp.priceToY(o);
    const yC = vp.priceToY(c);
    const color = c >= o ? UP_COLOR : DOWN_COLOR;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, yH);
    ctx.lineTo(x, yL);
    ctx.stroke();

    const bodyTop = Math.min(yO, yC);
    const bodyH = Math.max(1.5, Math.abs(yC - yO));
    ctx.fillRect(x - vp.barWidth / 2, bodyTop, vp.barWidth, bodyH);
  }
  ctx.restore();
}

function drawLineSeries(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  series: Array<number | null> | undefined,
  color: string,
  lineWidth = 1.5,
  dash: number[] = [],
): void {
  if (!series || series.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash(dash);
  ctx.beginPath();
  let started = false;
  for (let i = vp.startIndex; i < vp.endIndex; i++) {
    const v = series[i];
    if (v == null || !Number.isFinite(v)) {
      started = false;
      continue;
    }
    const x = vp.indexToX(i);
    const y = vp.priceToY(v);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function drawFlagshipOverlaysLayer(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  indicators: Record<string, any>,
  vis: FlagshipVisibility,
): void {
  // 1. Double River translucent channel
  const river = indicators.double_river;
  if (vis.doubleRiver && river?.smaShort && river?.emaLong) {
    ctx.save();
    for (let i = vp.startIndex + 1; i < vp.endIndex; i++) {
      const s0 = river.smaShort[i - 1];
      const s1 = river.smaShort[i];
      const l0 = river.emaLong[i - 1];
      const l1 = river.emaLong[i];
      if (s0 == null || s1 == null || l0 == null || l1 == null) continue;
      ctx.fillStyle = s1 >= l1 ? 'rgba(239, 68, 68, 0.10)' : 'rgba(16, 185, 129, 0.10)';
      ctx.beginPath();
      ctx.moveTo(vp.indexToX(i - 1), vp.priceToY(s0));
      ctx.lineTo(vp.indexToX(i), vp.priceToY(s1));
      ctx.lineTo(vp.indexToX(i), vp.priceToY(l1));
      ctx.lineTo(vp.indexToX(i - 1), vp.priceToY(l0));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    drawLineSeries(ctx, vp, river.smaShort, '#f59e0b', 1.2);
    drawLineSeries(ctx, vp, river.emaLong, '#38bdf8', 1.2);
  }

  // 2. SuperTrend dynamic trend lines + flip markers
  const st = indicators.supertrend;
  if (vis.supertrend && st?.trend) {
    ctx.save();
    ctx.lineWidth = 1.6;
    for (let i = vp.startIndex + 1; i < vp.endIndex; i++) {
      const t = st.trend[i];
      const prevT = st.trend[i - 1];
      const v0 = t === 1 ? st.up[i - 1] : st.dn[i - 1];
      const v1 = t === 1 ? st.up[i] : st.dn[i];
      if (t === prevT && v0 != null && v1 != null) {
        ctx.strokeStyle = t === 1 ? '#22c55e' : '#ef4444';
        ctx.beginPath();
        ctx.moveTo(vp.indexToX(i - 1), vp.priceToY(v0));
        ctx.lineTo(vp.indexToX(i), vp.priceToY(v1));
        ctx.stroke();
      }
      if (st.buySignals?.[i] && st.up[i] != null) {
        ctx.fillStyle = '#22c55e';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('▲', vp.indexToX(i) - 5, vp.priceToY(st.up[i]) + 12);
      } else if (st.sellSignals?.[i] && st.dn[i] != null) {
        ctx.fillStyle = '#ef4444';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('▼', vp.indexToX(i) - 5, vp.priceToY(st.dn[i]) - 4);
      }
    }
    ctx.restore();
  }

  // 3. Marker Lane Separation along bottom of main pane (zero overlap between Trend Blocks, WMA Reso, V44 ↑)
  const wmaR = indicators.wma_reso;
  const laneTrendY = vp.mainPane.bottom - 14;
  const laneWmaY = vp.mainPane.bottom - 8;
  const laneV44Y = vp.mainPane.bottom - 2;

  // Lane A: 7 Trend Blocks color ribbon
  if (vis.doubleRiver && river?.trendBlocks) {
    const blockColors: Record<number, string> = {
      1: '#ef4444',
      2: '#f97316',
      3: '#facc15',
      4: '#64748b',
      5: '#38bdf8',
      6: '#22d3ee',
      7: '#10b981',
    };
    ctx.save();
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const tb = river.trendBlocks[i];
      if (!tb) continue;
      ctx.fillStyle = blockColors[tb] || '#64748b';
      ctx.fillRect(vp.indexToX(i) - vp.barWidth / 2, laneTrendY, Math.max(2, vp.barWidth), 3.5);
    }
    ctx.restore();
  }

  // Lane B: WMA/EMA Resonance dots
  if (vis.wmaReso && wmaR?.bullReso) {
    ctx.save();
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      if (wmaR.bullReso[i]) {
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(vp.indexToX(i) - 2, laneWmaY, 4, 3.5);
      } else if (wmaR.bearReso?.[i]) {
        ctx.fillStyle = '#10b981';
        ctx.fillRect(vp.indexToX(i) - 2, laneWmaY, 4, 3.5);
      }
    }
    ctx.restore();
  }

  // 4. Step Lines (±2/3/5/7% from prevClose)
  const stepL = indicators.step_lines;
  if (vis.stepLines && stepL?.lines) {
    ctx.save();
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.setLineDash([2, 3]);
    Object.entries(stepL.lines).forEach(([lv, val]) => {
      const px = Number(val);
      const y = vp.priceToY(px);
      if (y < vp.mainPane.top || y > vp.mainPane.bottom) return;
      const isUp = Number(lv) > 1;
      ctx.strokeStyle = isUp ? 'rgba(248, 113, 113, 0.35)' : 'rgba(52, 211, 153, 0.35)';
      ctx.beginPath();
      ctx.moveTo(vp.plotLeft, y);
      ctx.lineTo(vp.plotRight, y);
      ctx.stroke();
    });
    ctx.restore();
  }

  // 5. Ehlers USMA
  if (vis.usma && indicators.usma) {
    drawLineSeries(ctx, vp, indicators.usma.short, '#38bdf8', 1.2);
    drawLineSeries(ctx, vp, indicators.usma.med, '#facc15', 1.3);
    drawLineSeries(ctx, vp, indicators.usma.long, '#c084fc', 1.3);
  }

  // 6. ATR Trail
  if (vis.atrTrail && indicators.atr_trail) {
    drawLineSeries(ctx, vp, indicators.atr_trail.longStop, '#34d399', 1, [3, 3]);
    drawLineSeries(ctx, vp, indicators.atr_trail.shortStop, '#f87171', 1, [3, 3]);
  }

  // 7. Module 6: 3K MTF T1 / T2 Target Lines
  const mtf3k = indicators.mtf_3k;
  if (vis.mtf3k && mtf3k?.t1 != null && mtf3k?.t2 != null && mtf3k.step1Direction) {
    ctx.save();
    ctx.setLineDash([5, 3]);
    ctx.font = '10px "JetBrains Mono", monospace';
    for (const [label, px, col] of [
      ['3K T1', mtf3k.t1, '#38bdf8'],
      ['3K T2', mtf3k.t2, '#facc15'],
    ] as const) {
      const y = vp.priceToY(px);
      if (y >= vp.mainPane.top && y <= vp.mainPane.bottom) {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(vp.plotLeft, y);
        ctx.lineTo(vp.plotRight, y);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(`${label} ${px}`, vp.plotLeft + 6, y - 3);
      }
    }
    ctx.restore();
  }

  // 8. V44 Best Auto MA (spec default: #fbbf24 solid lineWidth 2 + Lane C "↑" buy markers)
  const bma = indicators.best_auto_ma;
  if (vis.bestAutoMa && bma?.series) {
    drawLineSeries(ctx, vp, bma.series, '#fbbf24', 2);
    if (Array.isArray(bma.buyMarkers) && bma.buyMarkers.length) {
      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 10px monospace';
      for (const idx of bma.buyMarkers) {
        if (idx >= vp.startIndex && idx < vp.endIndex) {
          ctx.fillText('↑', vp.indexToX(idx) - 3, laneV44Y);
        }
      }
      ctx.restore();
    }
  }

  // 9. KDJ Swing High / Low non-overlapping labels
  const kdj = indicators.kdj_swing;
  if (vis.kdjSwing && kdj?.swingHigh != null && kdj?.swingLow != null) {
    const drawBadge = (label: string, price: number, borderColor: string, alignTop: boolean) => {
      const y = vp.priceToY(price);
      if (y < vp.mainPane.top || y > vp.mainPane.bottom) return;
      ctx.save();
      ctx.strokeStyle = borderColor;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(vp.plotLeft, y);
      ctx.lineTo(vp.plotRight, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '11px "JetBrains Mono", monospace';
      const text = `${label} ${Number(price).toFixed(1)}`;
      const tw = ctx.measureText(text).width + 12;
      const bx = vp.plotRight - tw - 6;
      const by = alignTop ? Math.max(vp.mainPane.top + 4, y - 20) : Math.min(vp.mainPane.bottom - 20, y + 4);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.92)';
      ctx.fillRect(bx, by, tw, 17);
      ctx.strokeStyle = borderColor;
      ctx.strokeRect(bx, by, tw, 17);
      ctx.fillStyle = borderColor;
      ctx.fillText(text, bx + 6, by + 12);
      ctx.restore();
    };
    drawBadge('波段K高', kdj.swingHigh, '#38bdf8', true);
    drawBadge('波段K低', kdj.swingLow, '#34d399', false);
  }
}

export function drawSubchartPane(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  pane: PaneRect,
  type: SubchartType,
  bars: BarItem[],
  indicators: Record<string, any>,
  rsCondDisabled: Record<number, boolean>,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(vp.plotLeft, pane.top, vp.plotWidth + vp.axisWidth, pane.height);
  ctx.clip();

  const innerTop = pane.top + 18;
  const innerH = Math.max(20, pane.height - 22);
  ctx.font = '11px "JetBrains Mono", monospace';

  if (type === 'tower' && indicators.tower?.items) {
    const items = indicators.tower.items;
    let mn = Infinity;
    let mx = -Infinity;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      mn = Math.min(mn, it.tLow, it.tMA ?? it.tLow, it.tTrendMA ?? it.tLow);
      mx = Math.max(mx, it.tHigh, it.tMA ?? it.tHigh, it.tTrendMA ?? it.tHigh);
    }
    if (!Number.isFinite(mn) || mx <= mn) {
      mn = 0;
      mx = 100;
    }
    const yOf = (v: number) => innerTop + ((mx - v) / (mx - mn)) * innerH;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i);
      const y1 = yOf(it.barTop);
      const y2 = yOf(it.barBot);
      ctx.fillStyle = it.trend === 1 ? UP_COLOR : DOWN_COLOR;
      ctx.fillRect(x - vp.barWidth / 2, y1, vp.barWidth, Math.max(2, y2 - y1));
    }
    // Tower MA5 & MA20 overlay curves
    for (const [k, col] of [
      ['tMA', '#f59e0b'],
      ['tTrendMA', '#e879f9'],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      let st = false;
      for (let i = vp.startIndex; i < vp.endIndex; i++) {
        const v = items[i]?.[k];
        if (v == null) continue;
        const x = vp.indexToX(i);
        const y = yOf(v);
        if (!st) {
          ctx.moveTo(x, y);
          st = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const last = items[vp.endIndex - 1];
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(
      `寶塔線(3) ${last?.trend === 1 ? '多頭紅' : '空頭綠'} 狀態:${last?.stateCode ?? '-'} MA5:${last?.tMA ?? '-'} MA20:${last?.tTrendMA ?? '-'}`,
      vp.plotLeft + 4,
      pane.top + 13,
    );
  } else if (type === 'bbp_rsi' && indicators.bbp_rsi?.items) {
    const items = indicators.bbp_rsi.items;
    const yOf = (v: number) => innerTop + ((100 - Math.max(0, Math.min(100, v))) / 100) * innerH;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.5)';
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, yOf(50));
    ctx.lineTo(vp.plotRight, yOf(50));
    ctx.stroke();

    // Bull/Bear Power background bars
    const midY = yOf(50);
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i);
      const hPx = ((it.bbpAsRsi - 50) / 50) * (innerH * 0.45);
      ctx.fillStyle = hPx >= 0 ? 'rgba(220, 38, 38, 0.35)' : 'rgba(22, 163, 74, 0.35)';
      ctx.fillRect(x - vp.barWidth / 2, hPx >= 0 ? midY - hPx : midY, vp.barWidth, Math.abs(hPx));
    }

    for (const [key, color] of [
      ['rsi1', '#facc15'],
      ['bbpAsRsi', '#22d3ee'],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = vp.startIndex; i < vp.endIndex; i++) {
        const it = items[i];
        if (!it) continue;
        const x = vp.indexToX(i);
        const y = yOf(it[key]);
        if (i === vp.startIndex) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    const last = items[vp.endIndex - 1];
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(
      `2026-牛熊力道(5,20) RSI:${last?.rsi1 ?? '-'} 縮放BBP:${last?.bbpAsRsi ?? '-'}`,
      vp.plotLeft + 4,
      pane.top + 13,
    );
  } else if (type === 'rs_macd' && indicators.rs_macd?.items) {
    const items = indicators.rs_macd.items;
    let maxAbs = 0.01;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (it) maxAbs = Math.max(maxAbs, Math.abs(it.osc));
    }
    const midY = innerTop + innerH / 2;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i);
      const barH = (it.osc / maxAbs) * (innerH / 2);
      ctx.fillStyle =
        it.oscType === 3 ? '#ef4444' : it.oscType === 4 ? '#fca5a5' : it.oscType === 5 ? '#86efac' : '#10b981';
      ctx.fillRect(x - vp.barWidth / 2, barH >= 0 ? midY - barH : midY, vp.barWidth, Math.max(1.5, Math.abs(barH)));

      // Draw active non-disabled condition badge dots (1..74)
      const active = (it.conds || []).filter((c: number) => !rsCondDisabled[c]);
      if (active.length > 0) {
        ctx.fillStyle = '#facc15';
        ctx.fillRect(x - 1.5, innerTop + 2, 3, 3);
      }
    }
    const last = items[vp.endIndex - 1];
    const activeLast = (last?.conds || []).filter((c: number) => !rsCondDisabled[c]);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(
      `RS-MACD(74條件) OSC:${last?.osc ?? '-'} RS:${last?.rsiShort ?? '-'} RL:${last?.rsiLong ?? '-'} 觸發:[${activeLast.join(',')}]`,
      vp.plotLeft + 4,
      pane.top + 13,
    );
  } else if (type === 'vol') {
    let maxV = 1;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      maxV = Math.max(maxV, bars[i]?.volume || 0);
    }
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const b = bars[i];
      const hPx = ((b.volume || 0) / maxV) * innerH;
      ctx.fillStyle = b.close >= b.open ? 'rgba(239, 68, 68, 0.7)' : 'rgba(16, 185, 129, 0.7)';
      ctx.fillRect(vp.indexToX(i) - vp.barWidth / 2, innerTop + innerH - hPx, vp.barWidth, hPx);
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`成交量 VOL: ${Math.round(bars[vp.endIndex - 1]?.volume || 0).toLocaleString()}`, vp.plotLeft + 4, pane.top + 13);
  } else if (type === 'macd' && indicators.macd) {
    const osc = indicators.macd.osc || [];
    let maxAbs = 0.01;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      if (osc[i] != null) maxAbs = Math.max(maxAbs, Math.abs(osc[i]));
    }
    const midY = innerTop + innerH / 2;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const v = osc[i];
      if (v == null) continue;
      const hPx = (v / maxAbs) * (innerH / 2);
      ctx.fillStyle = v >= 0 ? UP_COLOR : DOWN_COLOR;
      ctx.fillRect(vp.indexToX(i) - vp.barWidth / 2, hPx >= 0 ? midY - hPx : midY, vp.barWidth, Math.max(1.5, Math.abs(hPx)));
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`MACD(12,26,9) OSC: ${osc[vp.endIndex - 1] ?? '-'}`, vp.plotLeft + 4, pane.top + 13);
  } else if (type === 'rsi' && indicators.rsi) {
    const r1 = indicators.rsi.rsi1 || [];
    const r2 = indicators.rsi.rsi2 || [];
    const yOf = (v: number) => innerTop + ((100 - v) / 100) * innerH;
    for (const [arr, col] of [
      [r1, '#e879f9'],
      [r2, '#38bdf8'],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = vp.startIndex; i < vp.endIndex; i++) {
        if (arr[i] == null) continue;
        const x = vp.indexToX(i);
        const y = yOf(arr[i]!);
        if (i === vp.startIndex) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`RSI(6,12) R6:${r1[vp.endIndex - 1] ?? '-'} R12:${r2[vp.endIndex - 1] ?? '-'}`, vp.plotLeft + 4, pane.top + 13);
  }
  ctx.restore();
}

export function drawUserDrawingsLayer(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  drawings: ChartDrawing[],
): void {
  ctx.save();
  for (const d of drawings) {
    const x1 = vp.indexToX(d.payload.p1.index);
    const y1 = vp.priceToY(d.payload.p1.price);
    ctx.strokeStyle = d.payload.color || '#facc15';
    ctx.fillStyle = d.payload.color || '#facc15';
    ctx.lineWidth = d.payload.lineWidth || 2;
    ctx.setLineDash(d.payload.dash === 'dashed' ? [6, 4] : d.payload.dash === 'dotted' ? [2, 3] : []);

    if (d.toolType === 'hline') {
      ctx.beginPath();
      ctx.moveTo(vp.plotLeft, y1);
      ctx.lineTo(vp.plotRight, y1);
      ctx.stroke();
    } else if (d.toolType === 'vline') {
      ctx.beginPath();
      ctx.moveTo(x1, vp.mainPane.top);
      ctx.lineTo(x1, vp.mainPane.bottom);
      ctx.stroke();
    } else if (d.toolType === 'text') {
      ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
      ctx.fillText(d.payload.label || '註記', x1, y1);
    } else if (d.toolType === 'buy_arrow' || d.toolType === 'sell_arrow' || d.toolType === 'star' || d.toolType === 'check') {
      ctx.font = 'bold 16px sans-serif';
      const glyph =
        d.toolType === 'buy_arrow' ? '▲' : d.toolType === 'sell_arrow' ? '▼' : d.toolType === 'star' ? '★' : '✔';
      ctx.fillText(glyph, x1 - 7, y1 + 5);
    } else if (d.payload.p2) {
      const x2 = vp.indexToX(d.payload.p2.index);
      const y2 = vp.priceToY(d.payload.p2.price);
      if (d.toolType === 'rect' || d.toolType === 'measure') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.12)';
        ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        if (d.toolType === 'measure') {
          const pct = ((d.payload.p2.price - d.payload.p1.price) / Math.max(1e-6, d.payload.p1.price)) * 100;
          const barSpan = Math.abs(d.payload.p2.index - d.payload.p1.index);
          ctx.fillStyle = '#fde047';
          ctx.font = '11px "JetBrains Mono", monospace';
          ctx.fillText(`${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% (${barSpan}K)`, Math.min(x1, x2) + 4, Math.min(y1, y2) - 4);
        }
      } else if (d.toolType === 'circle') {
        const rx = Math.max(4, Math.abs(x2 - x1) / 2);
        const ry = Math.max(4, Math.abs(y2 - y1) / 2);
        ctx.beginPath();
        ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (d.toolType === 'fib') {
        const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        ctx.font = '10px "JetBrains Mono", monospace';
        for (const lv of levels) {
          const py = y1 + (y2 - y1) * lv;
          const pr = d.payload.p1.price + (d.payload.p2.price - d.payload.p1.price) * lv;
          ctx.beginPath();
          ctx.moveTo(minX, py);
          ctx.lineTo(maxX, py);
          ctx.stroke();
          ctx.fillText(`${(lv * 100).toFixed(1)}% (${pr.toFixed(1)})`, minX + 4, py - 2);
        }
      } else if (d.toolType === 'channel') {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.moveTo(x1, y1 - 28);
        ctx.lineTo(x2, y2 - 28);
        ctx.moveTo(x1, y1 + 28);
        ctx.lineTo(x2, y2 + 28);
        ctx.stroke();
      } else if (d.toolType === 'ray' || d.toolType === 'extended') {
        const dx = x2 - x1 || 1;
        const slope = (y2 - y1) / dx;
        const startX = d.toolType === 'extended' ? vp.plotLeft : x1;
        const endX = vp.plotRight;
        ctx.beginPath();
        ctx.moveTo(startX, y1 + slope * (startX - x1));
        ctx.lineTo(endX, y1 + slope * (endX - x1));
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

export function drawCrosshairLayer(
  ctx: CanvasRenderingContext2D,
  vp: ChartViewport,
  bars: BarItem[],
  hoverIndex: number | null,
  adjMode: boolean,
): void {
  if (hoverIndex == null || hoverIndex < vp.startIndex || hoverIndex >= vp.endIndex) return;
  const b = bars[hoverIndex];
  if (!b) return;
  const { c } = getBarPrices(b, adjMode);
  const x = vp.indexToX(hoverIndex);
  const y = vp.priceToY(c);

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, vp.mainPane.top);
  ctx.lineTo(x, vp.height - 20);
  ctx.moveTo(vp.plotLeft, y);
  ctx.lineTo(vp.plotRight, y);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#2962ff';
  ctx.fillRect(vp.plotRight + 2, y - 9, vp.axisWidth - 4, 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  ctx.fillText(c.toFixed(c >= 100 ? 1 : 2), vp.plotRight + 6, y + 4);
  ctx.restore();
}
