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

function fmtNum(v: number, dec = 1): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

/** Draw colored segmented subchart header bar (100% matching v1 drawSubHeaderValues with ▲/▼ arrows). */
function drawColoredHeader(
  ctx: CanvasRenderingContext2D,
  xStart: number,
  yBaseline: number,
  title: string,
  segments: Array<{ text: string; color: string; arrow?: 'up' | 'down' | null }>,
  maxRight: number,
  barTop: number,
  barLeft: number,
  barW: number,
) {
  ctx.save();
  ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
  ctx.fillRect(barLeft, barTop, barW, 16);
  ctx.font = 'bold 10px "JetBrains Mono", "Noto Sans TC", monospace';
  let cx = xStart;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(title, cx, yBaseline);
  cx += ctx.measureText(title).width + 8;

  for (const seg of segments) {
    if (cx > maxRight - 24) break;
    ctx.fillStyle = seg.color;
    ctx.fillText(seg.text, cx, yBaseline);
    cx += ctx.measureText(seg.text).width;
    if (seg.arrow) {
      ctx.fillStyle = seg.arrow === 'up' ? '#ef4444' : '#10b981';
      const glyph = seg.arrow === 'up' ? '▲' : '▼';
      ctx.fillText(glyph, cx + 1, yBaseline);
      cx += ctx.measureText(glyph).width + 1;
    }
    cx += 7;
  }
  ctx.restore();
}

export function drawGridAndAxes(ctx: CanvasRenderingContext2D, vp: ChartViewport, bars: BarItem[]): void {
  ctx.save();
  ctx.strokeStyle = GRID_COLOR;
  ctx.lineWidth = 1;
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = '10.5px "JetBrains Mono", monospace';

  const steps = 4;
  const plotH = vp.pricePlotBottom - vp.mainPane.top;
  for (let i = 0; i <= steps; i++) {
    const y = vp.mainPane.top + (plotH * i) / steps;
    const price = vp.priceMax - ((vp.priceMax - vp.priceMin) * i) / steps;
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, y);
    ctx.lineTo(vp.plotRight, y);
    ctx.stroke();
    ctx.fillText(fmtNum(price, price >= 100 ? 1 : 2), vp.plotRight + 5, y + 3.5);
  }

  for (const sp of vp.subPanes) {
    ctx.strokeStyle = '#2d3748';
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, sp.top);
    ctx.lineTo(vp.width, sp.top);
    ctx.stroke();
  }

  const tickCount = Math.min(7, vp.visibleCount);
  const stride = Math.max(1, Math.floor(vp.visibleCount / Math.max(1, tickCount)));
  ctx.fillStyle = TEXT_MUTED;
  for (let idx = vp.startIndex; idx < vp.endIndex; idx += stride) {
    const x = vp.indexToX(idx);
    const label = bars[idx]?.tradeDate?.slice(5).replace('-', '/') ?? '';
    ctx.fillText(label, x - 14, vp.height - 6);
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
    drawLineSeries(ctx, vp, series, cfg.color, 1.35);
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
    const prevC = i > 0 ? getBarPrices(bars[i - 1], adjMode).c : o;
    const x = vp.indexToX(i);
    const yH = vp.priceToY(h);
    const yL = vp.priceToY(l);
    const yO = vp.priceToY(o);
    const yC = vp.priceToY(c);
    const color = c >= prevC ? UP_COLOR : DOWN_COLOR;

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
  bars: BarItem[],
  indicators: Record<string, any>,
  vis: FlagshipVisibility,
  adjMode: boolean,
): void {
  const river = indicators.double_river;

  // === LAYER 1: Vibrant Original v1 Double River (Short River + Long River filled ribbons + borders) ===
  if (vis.doubleRiver && river?.smaShort && river?.emaShort && river?.smaLong && river?.emaLong) {
    ctx.save();
    for (let i = vp.startIndex + 1; i < vp.endIndex; i++) {
      const ss0 = river.smaShort[i - 1], es0 = river.emaShort[i - 1];
      const ss1 = river.smaShort[i], es1 = river.emaShort[i];
      const sl0 = river.smaLong[i - 1], el0 = river.emaLong[i - 1];
      const sl1 = river.smaLong[i], el1 = river.emaLong[i];

      if (ss0 != null && es0 != null && ss1 != null && es1 != null && sl0 != null && el0 != null && sl1 != null && el1 != null) {
        const midS = (ss1 + es1) / 2;
        const midL = (sl1 + el1) / 2;
        const isBull = midS >= midL;

        // Long River vibrant fill (matches crimson/emerald deep river in user's screenshots!)
        ctx.fillStyle = isBull ? 'rgba(220, 38, 38, 0.32)' : 'rgba(5, 150, 105, 0.32)';
        ctx.beginPath();
        ctx.moveTo(vp.indexToX(i - 1), vp.priceToY(Math.max(sl0, el0)));
        ctx.lineTo(vp.indexToX(i), vp.priceToY(Math.max(sl1, el1)));
        ctx.lineTo(vp.indexToX(i), vp.priceToY(Math.min(sl1, el1)));
        ctx.lineTo(vp.indexToX(i - 1), vp.priceToY(Math.min(sl0, el0)));
        ctx.closePath();
        ctx.fill();

        // Short River vibrant fill
        const shortBull = ss1 >= es1;
        ctx.fillStyle = shortBull ? 'rgba(245, 158, 11, 0.30)' : 'rgba(6, 182, 212, 0.28)';
        ctx.beginPath();
        ctx.moveTo(vp.indexToX(i - 1), vp.priceToY(Math.max(ss0, es0)));
        ctx.lineTo(vp.indexToX(i), vp.priceToY(Math.max(ss1, es1)));
        ctx.lineTo(vp.indexToX(i), vp.priceToY(Math.min(ss1, es1)));
        ctx.lineTo(vp.indexToX(i - 1), vp.priceToY(Math.min(ss0, es0)));
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    drawLineSeries(ctx, vp, river.smaShort, '#f59e0b', 1.15);
    drawLineSeries(ctx, vp, river.emaShort, '#38bdf8', 1.15);
    drawLineSeries(ctx, vp, river.smaLong, '#ef4444', 1.25);
    drawLineSeries(ctx, vp, river.emaLong, '#10b981', 1.25);
  }

  // === LAYER 2: SuperTrend + Flip Dots (exact v1 circles on flip) ===
  const st = indicators.supertrend;
  if (vis.supertrend && st?.trend) {
    ctx.save();
    ctx.lineWidth = 1.7;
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
        ctx.beginPath();
        ctx.arc(vp.indexToX(i), vp.priceToY(st.up[i]), 3.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (st.sellSignals?.[i] && st.dn[i] != null) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(vp.indexToX(i), vp.priceToY(st.dn[i]), 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // === LAYER 3: Step Lines, USMA, ATR Trail ===
  const stepL = indicators.step_lines;
  if (vis.stepLines && stepL?.lines) {
    ctx.save();
    ctx.setLineDash([2, 3]);
    Object.entries(stepL.lines).forEach(([lv, val]) => {
      const y = vp.priceToY(Number(val));
      if (y < vp.mainPane.top || y > vp.pricePlotBottom) return;
      ctx.strokeStyle = Number(lv) > 1 ? 'rgba(248, 113, 113, 0.45)' : 'rgba(52, 211, 153, 0.45)';
      ctx.beginPath();
      ctx.moveTo(vp.plotLeft, y);
      ctx.lineTo(vp.plotRight, y);
      ctx.stroke();
    });
    ctx.restore();
  }

  if (vis.usma && indicators.usma) {
    drawLineSeries(ctx, vp, indicators.usma.short, '#38bdf8', 1.25);
    drawLineSeries(ctx, vp, indicators.usma.med, '#facc15', 1.35);
    drawLineSeries(ctx, vp, indicators.usma.long, '#c084fc', 1.45);
  }

  if (vis.atrTrail && indicators.atr_trail) {
    drawLineSeries(ctx, vp, indicators.atr_trail.longStop, '#f472b6', 1.4, [5, 2]);
    drawLineSeries(ctx, vp, indicators.atr_trail.shortStop, '#2dd4bf', 1.4, [5, 2]);
  }

  // === LAYER 4: 3K MTF Target Lines ===
  const mtf3k = indicators.mtf_3k;
  if (vis.mtf3k && mtf3k?.t1 != null && mtf3k?.t2 != null && mtf3k.step1Direction) {
    ctx.save();
    ctx.setLineDash([5, 3]);
    ctx.font = '10px "JetBrains Mono", monospace';
    for (const [label, px, col] of [
      ['3K T1', mtf3k.t1, '#facc15'],
      ['3K T2', mtf3k.t2, '#fb923c'],
    ] as const) {
      const y = vp.priceToY(px);
      if (y >= vp.mainPane.top && y <= vp.pricePlotBottom) {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(vp.plotLeft, y);
        ctx.lineTo(vp.plotRight, y);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(`${label} ${fmtNum(px, 1)}`, vp.plotLeft + 6, y - 3);
      }
    }
    ctx.restore();
  }

  // === LAYER 5: V44 Best Auto MA (bright yellow dashed/solid line, exact v1 visual) ===
  const bma = indicators.best_auto_ma;
  if (vis.bestAutoMa && bma?.series) {
    drawLineSeries(ctx, vp, bma.series, '#fbbf24', 2, [6, 3]);
  }

  // === LAYER 6: KDJ Swing Step-Level Lines + Target Line + Non-Overlapping Right Tags ===
  const kdj = indicators.kdj_swing;
  if (vis.kdjSwing && kdj) {
    const drawTag = (label: string, price: number, color: string, alignTop: boolean) => {
      const y = vp.priceToY(price);
      if (y < vp.mainPane.top || y > vp.pricePlotBottom) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(vp.plotLeft, y);
      ctx.lineTo(vp.plotRight, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      const text = `${label} ${fmtNum(price, 1)}`;
      const tw = ctx.measureText(text).width + 10;
      const bx = vp.plotRight - tw - 4;
      const by = alignTop ? Math.max(vp.mainPane.top + 2, y - 18) : Math.min(vp.pricePlotBottom - 18, y + 3);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.94)';
      ctx.fillRect(bx, by, tw, 15);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, by, tw, 15);
      ctx.fillStyle = color;
      ctx.fillText(text, bx + 5, by + 11);
      ctx.restore();
    };
    if (kdj.swingHigh != null) drawTag('波段K高', kdj.swingHigh, '#22d3ee', true);
    const lastTarget = kdj.targetLine?.[vp.endIndex - 1];
    if (lastTarget != null && lastTarget !== kdj.swingHigh) {
      drawTag('對標壓力', lastTarget, '#f59e0b', true);
    }
    if (kdj.swingLow != null) drawTag('波段K低', kdj.swingLow, '#34d399', false);
  }

  // === LAYER 7: 3 Dedicated Non-Overlapping Bottom Signal Lanes (exact match to user's screenshots!) ===
  // Lane 1 (topmost): 7 Trend Blocks colored rectangles
  // Lane 2 (middle):  Buy ▲ / Sell ▼ triangles (River / WMA resonance)
  // Lane 3 (bottom):  V44 BestAutoMA bright yellow ↑ arrows on every bar where close >= bestMa
  const lane1Y = vp.pricePlotBottom + 4;
  const lane2MidY = vp.pricePlotBottom + 15;
  const lane3BotY = vp.mainPane.bottom - 3;
  const lane3TopY = lane3BotY - 10;

  if (vis.doubleRiver && river?.trendBlocks) {
    const blockColors: Record<number, string> = {
      1: '#ef4444', // 強多加速
      2: '#f97316', // 多頭回檔
      3: '#facc15', // 多轉空警訊
      4: '#64748b', // 河道糾結
      5: '#22d3ee', // 空頭反彈
      6: '#38bdf8', // 空轉多契機
      7: '#10b981', // 強空下殺
    };
    ctx.save();
    const w = Math.max(2, vp.barStep * 0.68);
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const tb = river.trendBlocks[i];
      if (!tb) continue;
      ctx.fillStyle = blockColors[tb] || '#64748b';
      ctx.fillRect(vp.indexToX(i) - w / 2, lane1Y, w, 4.5);
    }
    ctx.restore();
  }

  const wmaR = indicators.wma_reso;
  if (vis.wmaReso && wmaR?.bullReso) {
    ctx.save();
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const x = vp.indexToX(i);
      if (wmaR.bullReso[i]) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.moveTo(x, lane2MidY - 3.5);
        ctx.lineTo(x + 3.5, lane2MidY + 3);
        ctx.lineTo(x - 3.5, lane2MidY + 3);
        ctx.closePath();
        ctx.fill();
      } else if (wmaR.bearReso?.[i]) {
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.moveTo(x, lane2MidY + 3.5);
        ctx.lineTo(x + 3.5, lane2MidY - 3);
        ctx.lineTo(x - 3.5, lane2MidY - 3);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  if (vis.bestAutoMa && bma?.series) {
    ctx.save();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const hw = Math.min(3.2, Math.max(2, vp.barStep * 0.32));
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const mv = bma.series[i];
      if (mv == null) continue;
      const closePx = getBarPrices(bars[i], adjMode).c;
      if (closePx >= mv) {
        const x = vp.indexToX(i);
        ctx.moveTo(x, lane3BotY);
        ctx.lineTo(x, lane3TopY);
        ctx.moveTo(x - hw, lane3TopY + 3.5);
        ctx.lineTo(x, lane3TopY);
        ctx.lineTo(x + hw, lane3TopY + 3.5);
      }
    }
    ctx.stroke();
    ctx.restore();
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
  activeIdx: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(vp.plotLeft, pane.top, vp.plotWidth + vp.axisWidth, pane.height);
  ctx.clip();

  const headerH = 16;
  const innerTop = pane.top + headerH + 3;
  const innerH = Math.max(20, pane.height - headerH - 6);
  const actIdx = Math.max(0, Math.min(bars.length - 1, activeIdx));
  const prevIdx = Math.max(0, actIdx - 1);
  const diffDir = (a?: number | null, b?: number | null): 'up' | 'down' | null =>
    a != null && b != null ? (a > b ? 'up' : a < b ? 'down' : null) : null;

  ctx.font = '10px "JetBrains Mono", monospace';

  if (type === 'tower' && indicators.tower?.items) {
    const items = indicators.tower.items;
    const tTopPad = 6;
    const tFootPad = 10;
    const tInnerTop = innerTop + tTopPad;
    const tInnerH = Math.max(14, innerH - tTopPad - tFootPad);

    let mn = Infinity, mx = -Infinity;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      mn = Math.min(mn, it.barBot, it.tMA ?? it.barBot, it.tTrendMA ?? it.barBot);
      mx = Math.max(mx, it.barTop, it.tMA ?? it.barTop, it.tTrendMA ?? it.barTop);
    }
    if (!Number.isFinite(mn) || mx <= mn) {
      mn = 0;
      mx = 100;
    }
    const pad = (mx - mn) * 0.08 || 1;
    mn -= pad;
    mx += pad;
    const yOf = (v: number) => tInnerTop + ((mx - v) / (mx - mn)) * tInnerH;

    // Right axis bounds
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText(fmtNum(mx, 1), vp.plotRight + 5, tInnerTop + 6);
    ctx.fillText(fmtNum(mn, 1), vp.plotRight + 5, tInnerTop + tInnerH);

    // 1. Tower Bricks
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i);
      const y1 = yOf(it.barTop);
      const y2 = yOf(it.barBot);
      ctx.fillStyle = it.trend === 1 ? UP_COLOR : DOWN_COLOR;
      ctx.fillRect(x - vp.barWidth / 2, y1, vp.barWidth, Math.max(1.8, y2 - y1));
    }

    // 2. MA5 (#f59e0b) & TrendMA20 (#38bdf8 / #e879f9)
    for (const [k, col] of [
      ['tMA', '#f59e0b'],
      ['tTrendMA', '#38bdf8'],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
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

    // 3. 9-State Bottom Dots + Flip Red/Green Triangles + Pullback/Rebound Dots + Gold Best-Buy Diamond
    const floorY = pane.bottom - 4;
    const stateCols: Record<number, string> = {
      1: '#ef4444', 2: '#10b981', 5: '#fb923c', 6: '#38bdf8', 7: '#facc15', 8: '#2dd4bf', 9: '#64748b',
    };
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i);
      const yTop = yOf(it.barTop);
      const yBot = yOf(it.barBot);
      if (stateCols[it.stateCode]) {
        ctx.fillStyle = stateCols[it.stateCode];
        ctx.beginPath();
        ctx.arc(x, floorY, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      if (it.flipRed) {
        const ty = Math.min(floorY - 6, yBot + 2);
        ctx.fillStyle = '#ff4d6d';
        ctx.beginPath();
        ctx.moveTo(x, ty);
        ctx.lineTo(x - 3, ty + 5);
        ctx.lineTo(x + 3, ty + 5);
        ctx.closePath();
        ctx.fill();
      } else if (it.flipGreen) {
        const ty = Math.max(tInnerTop, yTop - 7);
        ctx.fillStyle = '#00e676';
        ctx.beginPath();
        ctx.moveTo(x, ty + 5);
        ctx.lineTo(x - 3, ty);
        ctx.lineTo(x + 3, ty);
        ctx.closePath();
        ctx.fill();
      }
      if (it.isBestBuy) {
        const by = Math.min(floorY - 5, yBot + 4);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(x, by - 3);
        ctx.lineTo(x + 3, by);
        ctx.lineTo(x, by + 3);
        ctx.lineTo(x - 3, by);
        ctx.closePath();
        ctx.fill();
      }
    }

    const act = items[actIdx];
    const prv = items[prevIdx];
    const stNames: Record<number, [string, string]> = {
      1: ['買盤', '#f87171'], 2: ['賣盤', '#34d399'], 3: ['回檔', '#fbbf24'], 4: ['反彈', '#38bdf8'],
      5: ['高檔鈍化', '#fb923c'], 6: ['止穩抗跌', '#38bdf8'], 7: ['多空轉折', '#facc15'], 8: ['築底復甦', '#2dd4bf'], 9: ['空方盤跌', '#94a3b8'],
    };
    const segs: Array<{ text: string; color: string; arrow?: 'up' | 'down' | null }> = [];
    if (act) {
      segs.push({ text: act.trend === 1 ? '多頭紅' : '空頭綠', color: act.trend === 1 ? '#f87171' : '#34d399' });
      segs.push({ text: `頂:${fmtNum(act.barTop, 1)}`, color: '#cbd5e1', arrow: diffDir(act.barTop, prv?.barTop) });
      segs.push({ text: `底:${fmtNum(act.barBot, 1)}`, color: '#cbd5e1', arrow: diffDir(act.barBot, prv?.barBot) });
      if (act.tMA != null) segs.push({ text: `MA5:${act.tMA.toFixed(1)}`, color: '#f59e0b', arrow: diffDir(act.tMA, prv?.tMA) });
      if (act.tTrendMA != null) segs.push({ text: `MA20:${act.tTrendMA.toFixed(1)}`, color: '#38bdf8', arrow: diffDir(act.tTrendMA, prv?.tTrendMA) });
      const sn = stNames[act.stateCode];
      if (sn) segs.push({ text: `狀態:${sn[0]}`, color: sn[1] });
      if (act.isBestBuy) segs.push({ text: '★最佳買點', color: '#facc15' });
    }
    drawColoredHeader(ctx, vp.plotLeft + 4, pane.top + 12, '寶塔線(3)', segs, vp.plotRight, pane.top + 1, vp.plotLeft, vp.plotWidth);
  } else if (type === 'bbp_rsi' && indicators.bbp_rsi?.items) {
    // 100% Port of Original v1 2026-牛熊力道指標 (top red/green squares + bottom bars + 4-color power + yellow RSI + dashed cyan BBP)
    const items = indicators.bbp_rsi.items;
    const sq = Math.max(4, Math.min(7, vp.barStep * 0.6));
    const topMarkY = pane.top + headerH + 2;
    const botMarkY = pane.bottom - sq - 2;
    const bInnerTop = topMarkY + sq + 3;
    const bInnerBot = botMarkY - 2;
    const bInnerH = Math.max(16, bInnerBot - bInnerTop);
    const yOf = (v: number) => bInnerTop + ((100 - Math.max(0, Math.min(100, v))) / 100) * bInnerH;
    const yMid = yOf(50);

    // 1. Bottom status vertical bars (Plot14 dark red > Plot12 magenta > Plot11 cyan)
    const yBot = yOf(0);
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i) - vp.barWidth / 2;
      if (it.plot14) {
        ctx.fillStyle = 'rgba(153, 27, 27, 0.85)';
        ctx.fillRect(x, yOf(32), vp.barWidth, yBot - yOf(32));
      } else if (it.plot12) {
        ctx.fillStyle = 'rgba(192, 38, 211, 0.85)';
        ctx.fillRect(x, yOf(22), vp.barWidth, yBot - yOf(22));
      } else if (it.plot11) {
        ctx.fillStyle = 'rgba(6, 182, 212, 0.72)';
        ctx.fillRect(x, yOf(12), vp.barWidth, yBot - yOf(12));
      }
    }

    // 2. 50 Midline
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, yMid);
    ctx.lineTo(vp.plotRight, yMid);
    ctx.stroke();
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText('50', vp.plotRight + 5, yMid + 3);

    // 3. 4-Color Bull/Bear Power Histogram centered on 50 midline
    let maxPow = 0.001;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      maxPow = Math.max(maxPow, Math.abs(it.bullPower || 0), Math.abs(it.bearPower || 0));
    }
    const pScale = 30 / maxPow;
    const pw = Math.max(1.5, vp.barWidth * 0.82);
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i) - pw / 2;
      const drawBar = (val: number, col: string) => {
        const yV = yOf(50 + val * pScale);
        ctx.fillStyle = col;
        ctx.fillRect(x, Math.min(yMid, yV), pw, Math.max(1.2, Math.abs(yV - yMid)));
      };
      if ((it.bullPower || 0) > 0) drawBar(it.bullPower, 'rgba(220, 38, 38, 0.78)');
      if ((it.bearPower || 0) > 0) drawBar(it.bearPower, 'rgba(22, 163, 74, 0.78)');
      if ((it.bearPower || 0) < 0) drawBar(it.bearPower, 'rgba(54, 83, 20, 0.78)');
      if ((it.bullPower || 0) < 0) drawBar(it.bullPower, 'rgba(134, 90, 126, 0.78)');
    }

    // 4. Dashed Cyan BBP + Solid Yellow RSI-1
    ctx.save();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 2]);
    ctx.beginPath();
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i), y = yOf(it.bbpAsRsi);
      if (i === vp.startIndex) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i), y = yOf(it.rsi1);
      if (i === vp.startIndex) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 5. Top Red/Green Mutex Squares (cond1/cond2) & Bottom Entry/Exit Squares (plot20/plot21)
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const it = items[i];
      if (!it) continue;
      const x = vp.indexToX(i) - sq / 2;
      if (it.cond1) {
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(x, topMarkY, sq, sq);
      } else if (it.cond2) {
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(x, topMarkY, sq, sq);
      }
      if (it.plot20) {
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(x, botMarkY, sq, sq);
      } else if (it.plot21) {
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(x, botMarkY, sq, sq);
      }
    }

    const act = items[actIdx];
    const prv = items[prevIdx];
    const segs: Array<{ text: string; color: string; arrow?: 'up' | 'down' | null }> = [];
    if (act) {
      segs.push({ text: `RSI-1:${act.rsi1.toFixed(2)}`, color: '#facc15', arrow: diffDir(act.rsi1, prv?.rsi1) });
      segs.push({ text: `縮放BBP:${act.bbpAsRsi.toFixed(2)}`, color: '#22d3ee', arrow: diffDir(act.bbpAsRsi, prv?.bbpAsRsi) });
      if (act.bullPower != null) segs.push({ text: `多牛:${act.bullPower.toFixed(1)}`, color: '#f87171' });
      if (act.plot12) segs.push({ text: '共同買點:20', color: '#e879f9' });
      if (act.plot14) segs.push({ text: '多頭趨勢:30', color: '#ef4444' });
      if (act.plot20) segs.push({ text: '多進', color: '#ef4444' });
      if (act.plot21) segs.push({ text: '空進', color: '#22c55e' });
    }
    drawColoredHeader(ctx, vp.plotLeft + 4, pane.top + 12, '2026-牛熊力道指標(5,20)', segs, vp.plotRight, pane.top + 1, vp.plotLeft, vp.plotWidth);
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
      const active = (it.conds || []).filter((c: number) => !rsCondDisabled[c]);
      if (active.length > 0) {
        ctx.fillStyle = '#facc15';
        ctx.fillRect(x - 1.5, innerTop + 2, 3, 3);
      }
    }
    const act = items[actIdx];
    const activeConds = (act?.conds || []).filter((c: number) => !rsCondDisabled[c]);
    drawColoredHeader(
      ctx,
      vp.plotLeft + 4,
      pane.top + 12,
      'RS-MACD(74條件)',
      act
        ? [
            { text: `OSC:${act.osc}`, color: act.osc >= 0 ? '#f87171' : '#34d399' },
            { text: `RS:${act.rsiShort}`, color: '#facc15' },
            { text: `RL:${act.rsiLong}`, color: '#38bdf8' },
            ...(activeConds.length ? [{ text: `訊號[${activeConds.slice(0, 4).join(',')}]`, color: '#e879f9' }] : []),
          ]
        : [],
      vp.plotRight,
      pane.top + 1,
      vp.plotLeft,
      vp.plotWidth,
    );
  } else if (type === 'vol') {
    let maxV = 1;
    for (let i = vp.startIndex; i < vp.endIndex; i++) maxV = Math.max(maxV, bars[i]?.volume || 0);
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const b = bars[i];
      const hPx = ((b.volume || 0) / maxV) * innerH;
      ctx.fillStyle = b.close >= b.open ? 'rgba(239, 68, 68, 0.8)' : 'rgba(16, 185, 129, 0.8)';
      ctx.fillRect(vp.indexToX(i) - vp.barWidth / 2, innerTop + innerH - hPx, vp.barWidth, hPx);
    }
    drawColoredHeader(
      ctx,
      vp.plotLeft + 4,
      pane.top + 12,
      '成交量(VOL)',
      [{ text: `量:${Math.round(bars[actIdx]?.volume || 0).toLocaleString()}`, color: '#fbbf24' }],
      vp.plotRight,
      pane.top + 1,
      vp.plotLeft,
      vp.plotWidth,
    );
  } else if (type === 'macd' && indicators.macd) {
    const { dif = [], dea = [], osc = [] } = indicators.macd;
    let maxAbs = 0.01;
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      maxAbs = Math.max(maxAbs, Math.abs(osc[i] || 0), Math.abs(dif[i] || 0), Math.abs(dea[i] || 0));
    }
    const midY = innerTop + innerH / 2;
    const yOf = (v: number) => midY - (v / maxAbs) * (innerH / 2);
    for (let i = vp.startIndex; i < vp.endIndex; i++) {
      const v = osc[i];
      if (v == null) continue;
      const y = yOf(v);
      ctx.fillStyle = v >= 0 ? 'rgba(239, 68, 68, 0.78)' : 'rgba(16, 185, 129, 0.78)';
      ctx.fillRect(vp.indexToX(i) - vp.barWidth / 2, Math.min(y, midY), vp.barWidth, Math.max(1.2, Math.abs(y - midY)));
    }
    for (const [arr, col] of [
      [dif, '#38bdf8'],
      [dea, '#f59e0b'],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = vp.startIndex; i < vp.endIndex; i++) {
        if (arr[i] == null) continue;
        const x = vp.indexToX(i), y = yOf(arr[i]!);
        if (i === vp.startIndex) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    drawColoredHeader(
      ctx,
      vp.plotLeft + 4,
      pane.top + 12,
      'MACD(12,26,9)',
      [
        { text: `DIF:${dif[actIdx] ?? '-'}`, color: '#38bdf8' },
        { text: `DEA:${dea[actIdx] ?? '-'}`, color: '#f59e0b' },
        { text: `OSC:${osc[actIdx] ?? '-'}`, color: (osc[actIdx] ?? 0) >= 0 ? '#f87171' : '#34d399' },
      ],
      vp.plotRight,
      pane.top + 1,
      vp.plotLeft,
      vp.plotWidth,
    );
  } else if (type === 'rsi' && indicators.rsi) {
    const r1 = indicators.rsi.rsi1 || [];
    const r2 = indicators.rsi.rsi2 || [];
    const yOf = (v: number) => innerTop + ((100 - v) / 100) * innerH;
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, yOf(70));
    ctx.lineTo(vp.plotRight, yOf(70));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
    ctx.beginPath();
    ctx.moveTo(vp.plotLeft, yOf(30));
    ctx.lineTo(vp.plotRight, yOf(30));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [arr, col] of [
      [r1, '#e879f9'],
      [r2, '#38bdf8'],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = vp.startIndex; i < vp.endIndex; i++) {
        if (arr[i] == null) continue;
        const x = vp.indexToX(i), y = yOf(arr[i]!);
        if (i === vp.startIndex) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    drawColoredHeader(
      ctx,
      vp.plotLeft + 4,
      pane.top + 12,
      'RSI(6,12)',
      [
        { text: `RSI6:${r1[actIdx] ?? '-'}`, color: '#e879f9' },
        { text: `RSI12:${r2[actIdx] ?? '-'}`, color: '#38bdf8' },
      ],
      vp.plotRight,
      pane.top + 1,
      vp.plotLeft,
      vp.plotWidth,
    );
  }
  ctx.restore();
}

export function drawUserDrawingsLayer(ctx: CanvasRenderingContext2D, vp: ChartViewport, drawings: ChartDrawing[]): void {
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
      const glyph = d.toolType === 'buy_arrow' ? '▲' : d.toolType === 'sell_arrow' ? '▼' : d.toolType === 'star' ? '★' : '✔';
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
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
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
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.moveTo(x1, y1 - 28); ctx.lineTo(x2, y2 - 28);
        ctx.moveTo(x1, y1 + 28); ctx.lineTo(x2, y2 + 28);
        ctx.stroke();
      } else if (d.toolType === 'ray' || d.toolType === 'extended') {
        const dx = x2 - x1 || 1;
        const slope = (y2 - y1) / dx;
        const startX = d.toolType === 'extended' ? vp.plotLeft : x1;
        ctx.beginPath();
        ctx.moveTo(startX, y1 + slope * (startX - x1));
        ctx.lineTo(vp.plotRight, y1 + slope * (vp.plotRight - x1));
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
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, vp.mainPane.top);
  ctx.lineTo(x, vp.height - 20);
  ctx.moveTo(vp.plotLeft, y);
  ctx.lineTo(vp.plotRight, y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Right price tag (blue)
  ctx.fillStyle = '#2962ff';
  ctx.fillRect(vp.plotRight + 2, y - 9, vp.axisWidth - 4, 17);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
  ctx.fillText(fmtNum(c, c >= 100 ? 1 : 2), vp.plotRight + 5, y + 3.5);

  // Bottom date pill (blue, exact match to screenshot 1!)
  const dateLbl = b.tradeDate.replace(/-/g, '/');
  const tw = ctx.measureText(dateLbl).width + 10;
  const bx = Math.max(vp.plotLeft, Math.min(vp.plotRight - tw, x - tw / 2));
  ctx.fillStyle = '#2962ff';
  ctx.fillRect(bx, vp.height - 19, tw, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(dateLbl, bx + 5, vp.height - 7);
  ctx.restore();
}
