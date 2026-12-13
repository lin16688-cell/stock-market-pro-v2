import { useEffect, useMemo, useRef, useState } from 'react';
import { useLongPressUnlock } from '@/hooks/useLongPressUnlock';
import { CrosshairTooltip } from './CrosshairTooltip';
import {
  drawCandlesticksLayer,
  drawCrosshairLayer,
  drawCustomMaLayer,
  drawFlagshipOverlaysLayer,
  drawGridAndAxes,
  drawSubchartPane,
  drawUserDrawingsLayer,
} from './layers';
import { computeChartViewport } from './viewport';
import { DrawToolType, SubchartType, useDashboardStore } from '@/stores/dashboardStore';

const TIMEFRAMES = ['1m', '3m', '5m', '10m', '15m', '30m', '60m', '1D', '1W', '1M'];
const SUBCHART_OPTIONS: Array<{ value: SubchartType; label: string }> = [
  { value: 'tower', label: '寶塔線(9階)' },
  { value: 'bbp_rsi', label: '2026-牛熊力道' },
  { value: 'rs_macd', label: 'RS-MACD(74條件)' },
  { value: 'vol', label: '成交量 VOL' },
  { value: 'macd', label: 'MACD' },
  { value: 'rsi', label: 'RSI' },
];

const DRAW_TOOLS: Array<{ id: DrawToolType; label: string }> = [
  { id: 'pointer', label: '選取' },
  { id: 'vline', label: '直線' },
  { id: 'hline', label: '橫線' },
  { id: 'trendline', label: '斜線' },
  { id: 'ray', label: '射線' },
  { id: 'extended', label: '延長線' },
  { id: 'channel', label: '通道' },
  { id: 'fib', label: '黃金分割' },
  { id: 'measure', label: '區間測距' },
  { id: 'text', label: '文字' },
  { id: 'circle', label: '圓圈' },
  { id: 'rect', label: '方形' },
  { id: 'buy_arrow', label: '紅↑' },
  { id: 'sell_arrow', label: '綠↓' },
  { id: 'star', label: '★星' },
  { id: 'check', label: '✔確認' },
  { id: 'eraser', label: '橡皮擦' },
];

const SINGLE_CLICK_TOOLS = new Set<DrawToolType>(['vline', 'hline', 'text', 'buy_arrow', 'sell_arrow', 'star', 'check']);
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function formatDateWithWeekday(iso?: string): string {
  if (!iso) return '--/--/--(-)';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${iso.replace(/-/g, '/')}(${WEEKDAYS[d.getDay()]})`;
}

export function FinancialChart() {
  const {
    currentSymbol,
    currentMarket,
    timeframe,
    adjMode,
    bars,
    indicators,
    visibleCount,
    viewEndOffset,
    hoverIndex,
    crosshairEnabled,
    crosshairLocked,
    subSlots,
    maConfigs,
    flagshipVis,
    bestMaOptMode,
    bestMaUsePlateau,
    rsCondDisabled,
    rsModalOpen,
    activeDrawTool,
    drawColor,
    drawLineWidth,
    drawDash,
    drawings,
    fullFrame,
    loadingBars,
    loadError,
    setTimeframe,
    setAdjMode,
    setVisibleCount,
    setViewEndOffset,
    setHoverIndex,
    toggleCrosshair,
    toggleCrosshairLock,
    toggleFullFrame,
    setSubSlot,
    addSubSlot,
    removeSubSlot,
    updateMaConfig,
    toggleFlagship,
    setBestMaOptMode,
    toggleBestMaPlateau,
    toggleRsModal,
    toggleRsCond,
    setAllRsConds,
    setActiveDrawTool,
    setDrawStyle,
    addDrawing,
    removeDrawing,
    undoDrawing,
    clearDrawings,
  } = useDashboardStore();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 820, height: 560 });
  const [drawer, setDrawer] = useState<'none' | 'flagship' | 'subchart' | 'draw'>('none');
  const [chartFontPct, setChartFontPct] = useState(100);
  const dragStartRef = useRef<{ x: number; offset: number } | null>(null);
  const pendingDrawP1Ref = useRef<{ index: number; price: number } | null>(null);
  const { hud: longPressHud, startHold, checkMove } = useLongPressUnlock(1000);
  const [badgePos, setBadgePos] = useState<{ left: number; bottomPct: number }>({ left: 10, bottomPct: 40 });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'Escape' && fullFrame) {
        toggleFullFrame();
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && bars.length > 0) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        const cur = hoverIndex ?? bars.length - 1;
        setHoverIndex(Math.max(0, Math.min(bars.length - 1, cur + (e.key === 'ArrowLeft' ? -step : step))));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullFrame, toggleFullFrame, bars.length, hoverIndex, setHoverIndex]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 50 && rect.height > 100) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const viewport = useMemo(() => {
    const extra: Array<number | null> = [];
    if (flagshipVis.kdjSwing && indicators.kdj_swing) {
      extra.push(indicators.kdj_swing.swingHigh, indicators.kdj_swing.swingLow);
    }
    return computeChartViewport({
      width: size.width,
      height: size.height,
      bars,
      visibleCount,
      viewEndOffset,
      subPaneCount: subSlots.length,
      adjMode,
      extraPriceValues: extra,
    });
  }, [size, bars, visibleCount, viewEndOffset, subSlots.length, adjMode, flagshipVis.kdjSwing, indicators]);

  const activeIdx = hoverIndex ?? Math.max(0, bars.length - 1);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, size.width, size.height);

    if (bars.length > 0) {
      drawGridAndAxes(ctx, viewport, bars);
      drawFlagshipOverlaysLayer(ctx, viewport, bars, indicators, flagshipVis, adjMode);
      drawCustomMaLayer(ctx, viewport, bars, maConfigs, adjMode);
      drawCandlesticksLayer(ctx, viewport, bars, adjMode);
      drawUserDrawingsLayer(ctx, viewport, drawings);
      viewport.subPanes.forEach((pane, idx) => {
        const stype = subSlots[idx];
        if (stype) drawSubchartPane(ctx, viewport, pane, stype, bars, indicators, rsCondDisabled, activeIdx);
      });
      if (crosshairEnabled) {
        drawCrosshairLayer(ctx, viewport, bars, hoverIndex, adjMode);
      }
    }
    ctx.restore();
  }, [
    size,
    viewport,
    bars,
    indicators,
    flagshipVis,
    maConfigs,
    adjMode,
    drawings,
    subSlots,
    rsCondDisabled,
    crosshairEnabled,
    hoverIndex,
    activeIdx,
  ]);

  const activeBar = bars[activeIdx] ?? null;
  const prevBar = bars[activeIdx - 1] ?? null;
  const diff = activeBar && prevBar ? activeBar.close - prevBar.close : 0;
  const diffPct = activeBar && prevBar && prevBar.close > 0 ? (diff / prevBar.close) * 100 : 0;
  const bma = indicators.best_auto_ma;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const idx = viewport.xToIndex(x);
    const price = Number(viewport.yToPrice(y).toFixed(2));

    if (activeDrawTool === 'eraser') {
      const hit = drawings.find((d) => {
        const dx = Math.abs(viewport.indexToX(d.payload.p1.index) - x);
        const dy = Math.abs(viewport.priceToY(d.payload.p1.price) - y);
        return dx < 20 && dy < 20;
      });
      if (hit) void removeDrawing(hit.id);
      return;
    }

    if (activeDrawTool !== 'pointer') {
      if (SINGLE_CLICK_TOOLS.has(activeDrawTool)) {
        const label = activeDrawTool === 'text' ? window.prompt('輸入文字註記：', '支撐觀察') || '註記' : undefined;
        void addDrawing({
          id: `drw-${Date.now()}`,
          symbol: currentSymbol,
          timeframe,
          toolType: activeDrawTool,
          payload: { p1: { index: idx, price }, color: drawColor, lineWidth: drawLineWidth, dash: drawDash, label },
        });
        setActiveDrawTool('pointer');
        return;
      }
      if (!pendingDrawP1Ref.current) {
        pendingDrawP1Ref.current = { index: idx, price };
      } else {
        void addDrawing({
          id: `drw-${Date.now()}`,
          symbol: currentSymbol,
          timeframe,
          toolType: activeDrawTool,
          payload: {
            p1: pendingDrawP1Ref.current,
            p2: { index: idx, price },
            color: drawColor,
            lineWidth: drawLineWidth,
            dash: drawDash,
          },
        });
        pendingDrawP1Ref.current = null;
        setActiveDrawTool('pointer');
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, offset: viewEndOffset };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const barDelta = Math.round(dx / Math.max(4, viewport.barStep));
      setViewEndOffset(Math.min(Math.max(0, bars.length - 20), Math.max(0, dragStartRef.current.offset + barDelta)));
      return;
    }
    if (crosshairEnabled && !crosshairLocked && bars.length > 0) {
      setHoverIndex(viewport.xToIndex(x));
    }
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setVisibleCount(visibleCount + (e.deltaY > 0 ? 15 : -15));
  };

  return (
    <section
      style={{ fontSize: `${chartFontPct}%` }}
      className={`bg-terminal-panel border border-terminal-border rounded-xl flex flex-col overflow-hidden shadow-xl ${
        fullFrame ? 'fixed inset-2 z-50 shadow-2xl' : 'flex-1 min-h-0'
      }`}
    >
      {/* 100% Original v1 XQ-Style 2-Row Chart Header with Big Left Date Box */}
      <div className="px-2 py-1 border-b border-terminal-border bg-[#0e121b] shrink-0 flex flex-col sm:flex-row items-stretch gap-1.5">
        <div className="bg-[#080b11] border border-terminal-border/90 rounded-md px-2.5 py-1 flex items-center justify-center shrink-0 min-w-[126px] font-mono text-sm font-bold text-white tracking-tight tabular-nums select-none whitespace-nowrap">
          {formatDateWithWeekday(activeBar?.tradeDate)}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-1">
          {/* Row 1: Single-line OHLCV + Visible/Total + Font Zoom + Full-Frame */}
          <div className="flex flex-nowrap items-center justify-between gap-x-1.5 text-[11px] font-mono tabular-nums min-w-0">
            <div className="flex flex-nowrap items-center gap-x-2 min-w-0 flex-1 whitespace-nowrap overflow-hidden">
              <span className="text-sky-300 font-semibold">{timeframe === '1D' ? '日線圖' : timeframe}</span>
              {activeBar ? (
                <>
                  <span className="text-slate-400">開 <b className="text-terminal-up">{activeBar.open.toLocaleString()}</b></span>
                  <span className="text-slate-400">高 <b className="text-terminal-up">{activeBar.high.toLocaleString()}</b></span>
                  <span className="text-slate-400">低 <b className="text-terminal-down">{activeBar.low.toLocaleString()}</b></span>
                  <span className="text-slate-400">
                    收 <b className={diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{activeBar.close.toLocaleString()}{diff >= 0 ? '↑' : '↓'}</b>
                  </span>
                  <span className="text-slate-400">量 <b className="text-white">{Math.round(activeBar.volume).toLocaleString()}</b></span>
                  <span className={diff >= 0 ? 'text-terminal-up font-semibold' : 'text-terminal-down font-semibold'}>
                    {diff >= 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)} ({diffPct >= 0 ? '+' : ''}{diffPct.toFixed(2)}%)
                  </span>
                </>
              ) : (
                <span className="text-slate-500">載入 K 線資訊中...</span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10px] text-slate-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-terminal-accent" />
                {Math.min(visibleCount, bars.length)}/{bars.length}
              </span>
              <span className="inline-flex items-center rounded border border-terminal-border bg-[#0b0e14] overflow-hidden text-[10px]">
                <button onClick={() => setChartFontPct((p) => Math.max(85, p - 5))} className="px-1 py-0.5 text-slate-300 hover:bg-slate-800">－</button>
                <span className="px-1 text-amber-300 border-x border-terminal-border">{chartFontPct}%</span>
                <button onClick={() => setChartFontPct((p) => Math.min(130, p + 5))} className="px-1 py-0.5 text-slate-300 hover:bg-slate-800">＋</button>
              </span>
              <button
                onClick={toggleFullFrame}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-sky-500/45 bg-[#0b0e14] hover:bg-slate-800 text-[11px] font-medium text-sky-300"
              >
                ⛶ {fullFrame ? '原框' : '全框'}
              </button>
            </div>
          </div>

          {/* Row 2: Timeframes | Adj | Ranges | Crosshair | Draw | Flagship | MA/Subcharts | RS-MACD 74 */}
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-1">
              <div className="flex items-center bg-terminal-bg rounded border border-terminal-border overflow-hidden">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => void setTimeframe(tf)}
                    className={`px-1.5 py-0.5 text-[11px] font-mono ${
                      timeframe === tf ? 'bg-slate-700 text-white font-bold' : 'text-sky-300 hover:bg-slate-800'
                    }`}
                  >
                    {tf === '1D' ? '日' : tf === '1W' ? '週' : tf === '1M' ? '月' : tf.replace('m', '')}
                  </button>
                ))}
              </div>

              <div className="flex items-center bg-terminal-bg rounded border border-terminal-border p-0.5">
                <button
                  onClick={() => void setAdjMode(false)}
                  className={`px-1.5 py-0 rounded text-[10.5px] ${!adjMode ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-terminal-muted'}`}
                >
                  原始
                </button>
                <button
                  onClick={() => void setAdjMode(true)}
                  className={`px-1.5 py-0 rounded text-[10.5px] ${adjMode ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-terminal-muted'}`}
                >
                  還原
                </button>
              </div>

              <div className="flex items-center gap-0.5 text-[10.5px] font-mono">
                {[60, 120, 240].map((n) => (
                  <button
                    key={n}
                    onClick={() => setVisibleCount(n)}
                    className={`px-1.5 py-0.5 rounded ${visibleCount === n ? 'bg-blue-600/30 text-blue-300' : 'text-terminal-muted hover:text-white'}`}
                  >
                    {n}
                  </button>
                ))}
                <button onClick={() => setVisibleCount(bars.length || 300)} className="px-1 py-0.5 rounded text-terminal-muted hover:text-white">
                  全部
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                onClick={toggleCrosshair}
                className={`px-1.5 py-0.5 rounded border text-[10.5px] ${
                  crosshairEnabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-slate-800 text-slate-400 border-terminal-border'
                }`}
              >
                十字:{crosshairEnabled ? '開' : '關'}
              </button>
              <button
                onClick={() => setDrawer(drawer === 'draw' ? 'none' : 'draw')}
                className="px-1.5 py-0.5 rounded bg-slate-800 border border-terminal-border text-emerald-300 hover:bg-slate-700 text-[10.5px]"
              >
                ✎ 繪圖 {drawer === 'draw' ? '▲' : '▼'}
              </button>
              <button
                onClick={() => setDrawer(drawer === 'flagship' ? 'none' : 'flagship')}
                className="px-1.5 py-0.5 rounded bg-slate-800 border border-terminal-border text-amber-300 hover:bg-slate-700 text-[10.5px]"
              >
                旗艦指標 {drawer === 'flagship' ? '▲' : '▼'}
              </button>
              <button
                onClick={() => setDrawer(drawer === 'subchart' ? 'none' : 'subchart')}
                className="px-1.5 py-0.5 rounded bg-slate-800 border border-terminal-border text-sky-300 hover:bg-slate-700 text-[10.5px]"
              >
                均線/副圖 {drawer === 'subchart' ? '▲' : '▼'}
              </button>
              <button
                onClick={toggleRsModal}
                className="px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-500/35 text-purple-300 hover:bg-purple-500/25 text-[10.5px]"
              >
                RS-MACD 74號
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Drawers (Flagship / Subchart / Draw) */}
      {drawer === 'flagship' && (
        <div className="px-3 py-1.5 border-b border-terminal-border bg-terminal-bg flex flex-wrap items-center gap-3 text-xs shrink-0">
          {([
            ['supertrend', '1.SuperTrend'],
            ['kdjSwing', '2.KDJ波段雙突破'],
            ['stepLines', '3.昨收步進線'],
            ['usma', '4.Ehlers USMA'],
            ['wmaReso', '5.WMA/EMA共振'],
            ['doubleRiver', '雙河流+7趨勢'],
            ['atrTrail', 'ATR追蹤軌'],
            ['mtf3k', '6.3K多週期'],
            ['bestAutoMa', '7.V44最佳均線'],
          ] as const).map(([key, label]) => (
            <label key={key} className="flex items-center gap-1 cursor-pointer select-none">
              <input type="checkbox" checked={flagshipVis[key]} onChange={() => toggleFlagship(key)} className="accent-amber-400" />
              <span>{label}</span>
            </label>
          ))}
          <div className="flex items-center gap-1 ml-auto border-l border-terminal-border pl-3">
            <span className="text-terminal-muted text-[11px]">V44：</span>
            {([
              [1, '勝率優先'],
              [2, '報酬優先'],
              [0, '平衡穩健'],
            ] as const).map(([m, txt]) => (
              <button
                key={m}
                onClick={() => void setBestMaOptMode(m)}
                className={`px-1.5 py-0.5 rounded text-[11px] ${
                  bestMaOptMode === m ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'text-terminal-muted'
                }`}
              >
                {txt}
              </button>
            ))}
            <label className="flex items-center gap-1 ml-2 text-[11px] cursor-pointer text-sky-300">
              <input type="checkbox" checked={bestMaUsePlateau} onChange={() => void toggleBestMaPlateau()} />
              高原代表
            </label>
          </div>
        </div>
      )}

      {drawer === 'subchart' && (
        <div className="px-3 py-1.5 border-b border-terminal-border bg-terminal-bg flex flex-col gap-1.5 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-terminal-muted">主圖均線：</span>
            {maConfigs.map((m, idx) => (
              <div key={idx} className="flex items-center gap-1 bg-terminal-panel border border-terminal-border rounded px-1.5 py-0.5">
                <input type="checkbox" checked={m.enabled} onChange={(e) => updateMaConfig(idx, { enabled: e.target.checked })} />
                <span className="text-[11px]" style={{ color: m.color }}>MA</span>
                <input
                  type="number"
                  min={2}
                  max={240}
                  value={m.period}
                  onChange={(e) => updateMaConfig(idx, { period: Math.max(2, Number(e.target.value) || 5) })}
                  className="w-11 bg-terminal-bg border border-terminal-border rounded px-1 text-[11px] font-mono text-white"
                />
                <input
                  type="color"
                  value={m.color}
                  onChange={(e) => updateMaConfig(idx, { color: e.target.value })}
                  className="w-4 h-4 bg-transparent border-0 cursor-pointer"
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-terminal-muted">副圖槽位：</span>
            {subSlots.map((slot, idx) => (
              <div key={idx} className="flex items-center gap-1">
                <select
                  value={slot}
                  onChange={(e) => setSubSlot(idx, e.target.value as SubchartType)}
                  className="bg-terminal-panel border border-terminal-border rounded px-2 py-0.5 text-white text-[11px]"
                >
                  {SUBCHART_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      副圖{idx + 1}: {opt.label}
                    </option>
                  ))}
                </select>
                {subSlots.length > 1 && (
                  <button onClick={() => removeSubSlot(idx)} className="px-1 text-red-400 hover:text-red-300">✕</button>
                )}
              </div>
            ))}
            {subSlots.length < 3 && (
              <button onClick={addSubSlot} className="px-2 py-0.5 rounded bg-blue-600/20 border border-blue-500/40 text-blue-300 text-[11px]">
                ＋ 新增副圖槽
              </button>
            )}
          </div>
        </div>
      )}

      {drawer === 'draw' && (
        <div className="px-3 py-1.5 border-b border-terminal-border bg-terminal-bg flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          {DRAW_TOOLS.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveDrawTool(t.id)}
              className={`px-2 py-0.5 rounded border text-[11px] ${
                activeDrawTool === t.id
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                  : 'bg-terminal-panel border-terminal-border text-terminal-text hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
          <div className="flex items-center gap-1.5 ml-auto border-l border-terminal-border pl-2">
            <input type="color" value={drawColor} onChange={(e) => setDrawStyle({ color: e.target.value })} className="w-5 h-5 bg-transparent cursor-pointer" />
            <select value={drawLineWidth} onChange={(e) => setDrawStyle({ lineWidth: Number(e.target.value) })} className="bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-[11px]">
              {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
            </select>
            <select value={drawDash} onChange={(e) => setDrawStyle({ dash: e.target.value as 'solid' | 'dashed' | 'dotted' })} className="bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-[11px]">
              <option value="solid">實線</option>
              <option value="dashed">虛線</option>
              <option value="dotted">點線</option>
            </select>
            <button onClick={() => void undoDrawing()} className="px-1.5 py-0.5 rounded bg-slate-800 text-[11px]">復原</button>
            <button onClick={() => void clearDrawings()} className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 text-[11px]">清空({drawings.length})</button>
          </div>
        </div>
      )}

      {/* Main Canvas + Full 5-Section Diagnostic Tooltip + V44 Floating Box */}
      <div ref={containerRef} className="relative flex-1 min-h-[380px] select-none overflow-hidden">
        {loadingBars && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-terminal-bg/60 text-xs font-mono text-sky-300">
            載入 {currentSymbol} 真實行情與 15 組指標中...
          </div>
        )}
        {loadError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-terminal-bg/80 text-xs font-mono text-red-400 px-4 text-center">
            {loadError}
          </div>
        )}

        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={() => {
            if (activeDrawTool === 'pointer' && crosshairEnabled) toggleCrosshairLock();
          }}
          onDoubleClick={() => {
            if (activeDrawTool === 'pointer') toggleCrosshair();
          }}
          onPointerLeave={() => {
            dragStartRef.current = null;
            if (!crosshairLocked) setHoverIndex(null);
          }}
          onWheel={handleWheel}
          className="w-full h-full block cursor-crosshair touch-manipulation"
        />

        {/* Spec 1-second Continuous Long-Press HUD */}
        {longPressHud.active && (
          <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-full bg-slate-900/95 border border-amber-400/60 text-xs font-mono text-amber-200 shadow-2xl">
            {longPressHud.unlocked
              ? `✓ 已長壓滿 1 秒，已調整「${longPressHud.label}」`
              : `⏳ 左鍵長壓 1 秒解鎖「${longPressHud.label}」(還需 ${longPressHud.remainingSec.toFixed(1)}s)`}
          </div>
        )}

        {/* Full 5-Section Crosshair Diagnostic Panel (100% match to Screenshot 1!) */}
        {crosshairEnabled && hoverIndex !== null && (
          <CrosshairTooltip
            bars={bars}
            index={hoverIndex}
            timeframe={timeframe}
            market={currentMarket}
            locked={crosshairLocked}
            indicators={indicators}
            flagshipVis={flagshipVis}
            maConfigs={maConfigs}
            subSlots={subSlots}
          />
        )}

        {/* V44 Best Auto MA Summary Card (100% match to Screenshot 2 bottom-left yellow box!) */}
        {flagshipVis.bestAutoMa && bma?.bestMa && hoverIndex === null && (
          <div
            style={{ left: `${badgePos.left}px`, bottom: `${badgePos.bottomPct}%` }}
            onPointerDown={(e) => {
              startHold('V44 最佳均線浮動卡', e.clientX, e.clientY, () => {
                setBadgePos((prev) => ({ left: prev.left === 10 ? 220 : 10, bottomPct: prev.bottomPct }));
              });
            }}
            onPointerMove={(e) => checkMove(e.clientX, e.clientY)}
            className="absolute z-10 max-w-[360px] rounded border border-amber-500/45 bg-[#0b0e14]/92 px-2.5 py-1.5 text-[10px] font-mono shadow-lg cursor-grab select-none leading-snug"
            title="長壓 1 秒解鎖搬移此卡片"
          >
            <div className="text-amber-300 font-bold">
              自動 最佳均線 · MA={bma.bestMa} ({bma.isPlateau ? '高原代表' : '單點最佳'}) · 持倉:{bma.holding === 'long' ? '持多' : '空手'}
            </div>
            <div className="text-rose-200">
              勝率 {bma.winRate}% ({bma.wins}勝/{bma.losses}敗·{bma.trades}筆) · 報酬 {bma.totalReturnPct >= 0 ? '+' : ''}
              {bma.totalReturnPct}% · 未平倉 {bma.openReturnPct >= 0 ? '+' : ''}{bma.openReturnPct ?? 0}%
            </div>
            <div className="text-slate-300">
              {bma.isPlateau
                ? `高原區間 MA[${bma.plateauRange?.join('~')}] · 測試 ${bma.testedCount ?? 48} 組`
                : `無符合高原區間 · 採單點最佳 MA=${bma.bestMa} · 測試 ${bma.testedCount ?? 48} 組 (${bars.length}K)`}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Time Slider + Zoom */}
      <div className="px-2.5 py-1 border-t border-terminal-border bg-[#0e121b] flex items-center gap-2.5 text-xs shrink-0">
        <span className="text-terminal-muted text-[10.5px] shrink-0">時間軸捲動 / 縮放：</span>
        <input
          type="range"
          min={0}
          max={Math.max(0, bars.length - 20)}
          value={Math.max(0, bars.length - 20 - viewEndOffset)}
          onChange={(e) => setViewEndOffset(Math.max(0, bars.length - 20 - Number(e.target.value)))}
          className="flex-1 accent-blue-500"
        />
        <button onClick={() => setVisibleCount(visibleCount - 20)} className="px-2 py-0.5 rounded bg-slate-800 border border-terminal-border text-white text-[11px]">
          ＋ 放大
        </button>
        <button onClick={() => setVisibleCount(visibleCount + 20)} className="px-2 py-0.5 rounded bg-slate-800 border border-terminal-border text-white text-[11px]">
          － 縮小
        </button>
      </div>

      {/* RS-MACD 1~74 Signal Configuration Modal */}
      {rsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" onClick={toggleRsModal}>
          <div
            className="w-full max-w-2xl bg-terminal-panel border border-terminal-border rounded-lg p-4 shadow-2xl flex flex-col gap-3 max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-terminal-border pb-2">
              <div>
                <h3 className="text-sm font-bold text-white">RS-MACD 完整 1~74 號多空條件開關</h3>
                <p className="text-[11px] text-terminal-muted">前後端統一完整 74 條規則（加權收盤價 (高+低+2×收)/4）</p>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button onClick={() => setAllRsConds(true)} className="px-2 py-1 rounded bg-emerald-600/20 text-emerald-300 border border-emerald-500/30">全部開啟</button>
                <button onClick={() => setAllRsConds(false)} className="px-2 py-1 rounded bg-slate-800 text-terminal-muted border border-terminal-border">全部關閉</button>
                <button onClick={toggleRsModal} className="px-2 py-1 rounded bg-blue-600 text-white">完成</button>
              </div>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 overflow-y-auto py-1 font-mono text-xs">
              {Array.from({ length: 74 }, (_, i) => i + 1).map((num) => {
                const enabled = !rsCondDisabled[num];
                return (
                  <button
                    key={num}
                    onClick={() => toggleRsCond(num)}
                    className={`py-1 rounded border text-center ${
                      enabled
                        ? 'bg-purple-500/20 border-purple-400/50 text-purple-200 font-semibold'
                        : 'bg-terminal-bg border-terminal-border text-terminal-muted opacity-50'
                    }`}
                  >
                    #{num}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
