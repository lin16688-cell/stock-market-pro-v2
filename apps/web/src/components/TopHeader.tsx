import { useMemo, useState } from 'react';
import { mainChannelClient } from '@/data-hub/client';
import { getTwLimitState } from '@/shared/marketRules';
import { useDashboardStore } from '@/stores/dashboardStore';

const MARKET_BADGE: Record<string, string> = {
  tse: '上市 · TWSE',
  otc: '上櫃 · TPEx',
  idx: '指數 · INDEX',
  fut: '期貨 · TAIFEX',
  global: '國際行情',
};

export function TopHeader() {
  const {
    currentSymbol,
    currentName,
    currentMarket,
    bars,
    fundamentals,
    indicators,
    liveQuotes,
    connectionState,
    quarantine,
    health,
    symbolDirectory,
    queryHistory,
    watchlist,
    chartViewMode,
    layoutLocked,
    bridgeBarOpen,
    snapshotStatus,
    selectSymbol,
    toggleWatchlist,
    setChartViewMode,
    toggleLayoutLock,
    toggleAuditDrawer,
    toggleBridgeBar,
    applyCustomEndpoints,
    triggerSnapshotPublish,
  } = useDashboardStore();

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [metricsFontPct, setMetricsFontPct] = useState(100);
  const [apiInput, setApiInput] = useState(() => mainChannelClient.getResolvedBaseUrl());
  const [workerInput, setWorkerInput] = useState(() => mainChannelClient.getWorkerUrl());

  const live = liveQuotes[currentSymbol];
  const lastBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];
  const latestFund = fundamentals[fundamentals.length - 1];
  const bma = indicators.best_auto_ma;

  const price = live?.price ?? lastBar?.close ?? 0;
  const open = live?.open ?? lastBar?.open ?? 0;
  const high = live?.high ?? lastBar?.high ?? 0;
  const low = live?.low ?? lastBar?.low ?? 0;
  const prevClose = live?.prevClose ?? prevBar?.close ?? 0;
  const volume = live?.volume ?? lastBar?.volume ?? 0;
  const diff = prevClose > 0 ? price - prevClose : 0;
  const diffPct = prevClose > 0 ? (diff / prevClose) * 100 : 0;
  const limitState = getTwLimitState(price, prevClose, currentSymbol, currentMarket);
  const isWatched = watchlist.some((w) => w.symbol === currentSymbol);
  const dec = price >= 100 ? 1 : 2;
  const fmtP = (v: number) => (v > 0 ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : '-');

  const searchHits = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return symbolDirectory.slice(0, 14);
    return symbolDirectory
      .filter((s) => s.symbol.includes(q) || s.name.toUpperCase().includes(q))
      .slice(0, 14);
  }, [query, symbolDirectory]);

  const gate1Rejects = health?.gateway?.rejectionCount ?? 0;
  const totalRejects = gate1Rejects + quarantine.length;

  const nowTimeStr = new Date().toTimeString().slice(0, 8);
  const connText =
    connectionState === 'ws_live'
      ? `XQ 即時 · ${nowTimeStr}`
      : connectionState === 'browser_direct'
        ? `台灣直連 · ${nowTimeStr}`
        : `靜態倉儲 · ${nowTimeStr}`;

  const connDot =
    connectionState === 'ws_live' ? 'bg-emerald-400' : connectionState === 'browser_direct' ? 'bg-cyan-400' : 'bg-amber-400';

  return (
    <header className="bg-terminal-panel border-b border-terminal-border px-2.5 py-1 z-30 shadow-lg shrink-0">
      <div className="max-w-[1920px] mx-auto flex flex-col gap-1">
        {/* SINGLE ULTRA-DENSE ORIGINAL V1 HEADER ROW */}
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-x-2 gap-y-1">
          {/* 1. Brand + Market Badge on top, Chart Mode Toggle underneath */}
          <div className="flex flex-col gap-0.5 shrink-0">
            <div className="flex items-center gap-1.5">
              <div className="w-7 h-7 rounded-md bg-gradient-to-br from-red-500/20 to-amber-500/20 border border-red-500/40 flex items-center justify-center font-mono font-bold text-red-400 text-[11px] shrink-0">
                TW
              </div>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] text-slate-200 whitespace-nowrap">
                {MARKET_BADGE[currentMarket] || currentMarket.toUpperCase()}
              </span>
            </div>
            <div className="flex items-center bg-terminal-bg p-0.5 rounded border border-terminal-border text-[10px]">
              <button
                onClick={() => setChartViewMode('intraday')}
                className={`px-1.5 py-0.5 rounded transition-colors ${
                  chartViewMode === 'intraday' ? 'bg-terminal-accent text-white font-semibold' : 'text-terminal-muted hover:text-white'
                }`}
              >
                即時走勢
              </button>
              <button
                onClick={() => setChartViewMode('kline')}
                className={`px-1.5 py-0.5 rounded transition-colors ${
                  chartViewMode === 'kline' ? 'bg-terminal-accent text-white font-semibold' : 'text-terminal-muted hover:text-white'
                }`}
              >
                K線圖
              </button>
            </div>
          </div>

          {/* 2. Stock Selector + Live Source Badge + Auto Best MA Pill (exact v1 3-line stack!) */}
          <div className="flex flex-col gap-0.5 shrink-0">
            <select
              aria-label="選擇個股"
              value={currentSymbol}
              onChange={(e) => void selectSymbol(e.target.value)}
              className="zfold-cover-selector bg-terminal-bg border border-terminal-border text-white font-bold text-xs rounded px-1.5 py-0.5 focus:outline-none focus:border-terminal-accent max-w-[175px]"
            >
              {queryHistory.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} {s.name}
                </option>
              ))}
              {!queryHistory.some((s) => s.symbol === currentSymbol) && (
                <option value={currentSymbol}>
                  {currentSymbol} {currentName}
                </option>
              )}
            </select>
            <div className="flex items-center gap-1 text-[10px] font-mono">
              <button
                onClick={toggleBridgeBar}
                className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-terminal-bg/90 border border-terminal-border hover:border-terminal-accent text-emerald-300"
                title="點擊展開主機 / Cloudflare Worker 設定與 XQ 靜態快照發布工具"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${connDot}`} />
                <span>{connText}</span>
                <span className="text-sky-400">⚙</span>
              </button>
              <button
                onClick={toggleAuditDrawer}
                className="px-1 py-0 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 hover:bg-blue-500/25"
                title="雙閘門資料審核與隔離監視器"
              >
                🛡{totalRejects}
              </button>
            </div>
            {bma?.bestMa && (
              <div className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-mono text-amber-300 w-fit">
                <span>
                  自動 最佳均線 MA={bma.bestMa}:{bma.latestMaValue != null ? fmtP(bma.latestMaValue) : '-'} {bma.aboveBestMa ? '↑' : '↓'}
                </span>
              </div>
            )}
          </div>

          {/* 3. Full-Market Search on top + Expandable Watchlist Popover underneath */}
          <div className="flex flex-col gap-1 shrink-0">
            <div className="relative">
              <input
                type="text"
                value={query}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchHits[0]) {
                    void selectSymbol(searchHits[0].symbol, searchHits[0].name, searchHits[0].market);
                    setQuery('');
                    setSearchOpen(false);
                  }
                }}
                placeholder={`搜尋全市場 (${symbolDirectory.length || health?.warehouse?.directorySymbols || 2422} 檔上...)`}
                className="w-40 bg-terminal-bg border border-terminal-border text-slate-200 placeholder:text-slate-500 text-[11px] rounded px-2 py-0.5 focus:outline-none focus:border-terminal-accent"
              />
              {searchOpen && searchHits.length > 0 && (
                <div className="absolute left-0 top-full mt-1 w-72 max-h-64 overflow-y-auto bg-[#0f131d] border border-terminal-border rounded-lg shadow-2xl z-50 divide-y divide-terminal-border/60">
                  {searchHits.map((s) => (
                    <button
                      key={s.symbol}
                      onMouseDown={() => {
                        void selectSymbol(s.symbol, s.name, s.market);
                        setQuery('');
                        setSearchOpen(false);
                      }}
                      className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-terminal-panel-hover flex items-center justify-between"
                    >
                      <span className="font-mono font-semibold text-white">
                        {s.symbol} <span className="font-sans font-normal text-terminal-text">{s.name}</span>
                      </span>
                      <span className="text-[10px] font-mono text-terminal-muted uppercase">{s.market}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => setWatchlistOpen(!watchlistOpen)}
                className="inline-flex items-center gap-1 bg-terminal-bg hover:bg-slate-800 border border-amber-500/40 rounded px-2 py-0.5 text-[11px]"
              >
                <span className="text-amber-400">★</span>
                <span className="font-semibold text-slate-200">關注</span>
                <span className="px-1 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]">{watchlist.length}</span>
                <span className="text-[9px] text-terminal-muted">▼</span>
              </button>
              <button
                type="button"
                onClick={() => void toggleWatchlist(currentSymbol, currentName, currentMarket)}
                className={`px-1.5 py-0.5 rounded border text-[10px] ${
                  isWatched
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : 'bg-terminal-bg border-terminal-border text-terminal-muted hover:text-white'
                }`}
                title={isWatched ? '移出關注' : '加入目前標的至關注'}
              >
                {isWatched ? '已關注' : '+關注'}
              </button>

              {watchlistOpen && (
                <div className="absolute left-0 top-full mt-1 w-72 bg-[#0f131d] border border-amber-500/40 rounded-lg shadow-2xl z-50 p-2">
                  <div className="flex items-center justify-between border-b border-terminal-border pb-1 mb-1.5 text-[11px] font-semibold text-amber-300">
                    <span>★ 我的關注清單 ({watchlist.length})</span>
                    <button onClick={() => setWatchlistOpen(false)} className="text-slate-400 hover:text-white">
                      ✕
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1 text-xs font-mono">
                    {watchlist.length === 0 ? (
                      <div className="text-terminal-muted text-center py-3">尚無關注標的</div>
                    ) : (
                      watchlist.map((w) => (
                        <div
                          key={w.symbol}
                          className="flex items-center justify-between px-1.5 py-1 rounded hover:bg-slate-800/80 cursor-pointer"
                          onClick={() => {
                            void selectSymbol(w.symbol, w.name, w.market);
                            setWatchlistOpen(false);
                          }}
                        >
                          <span className="text-white">
                            <b>{w.symbol}</b> <span className="font-sans text-slate-300">{w.name}</span>
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleWatchlist(w.symbol, w.name, w.market);
                            }}
                            className="text-red-400 hover:text-red-300 px-1"
                          >
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 4. Big Live Price + Diff/Pct + Spec Glow Limit Lamp */}
          <div className="flex items-center gap-1.5 shrink-0 px-1">
            <span
              className={`zfold-cover-price text-2xl font-mono font-bold tabular-nums tracking-tight px-1.5 py-0.5 rounded ${
                limitState === 'up'
                  ? 'limit-up-pill'
                  : limitState === 'down'
                    ? 'limit-down-pill'
                    : diff >= 0
                      ? 'text-terminal-up'
                      : 'text-terminal-down'
              }`}
            >
              {fmtP(price)}
            </span>
            {limitState !== 'none' && (
              <span className={`px-1 py-0.5 rounded text-[10px] font-bold ${limitState === 'up' ? 'limit-up-pill' : 'limit-down-pill'}`}>
                {limitState === 'up' ? '漲停' : '跌停'}
              </span>
            )}
            <div className={`flex flex-col font-mono text-[11px] font-semibold tabular-nums leading-tight ${diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>
              <span>
                {diff >= 0 ? '▲ +' : '▼ '}
                {diff.toFixed(dec)}
              </span>
              <span>({diffPct >= 0 ? '+' : ''}{diffPct.toFixed(2)}%)</span>
            </div>
          </div>

          {/* 5. Horizontal 10-Metric Strip RIGHT INSIDE the same top bar (exact v1 #headerMetricsCard!) */}
          <div
            style={{ fontSize: `${metricsFontPct}%` }}
            className="header-metrics-grid flex-1 min-w-0 grid grid-cols-5 xl:flex xl:flex-nowrap items-center justify-between gap-x-2.5 gap-y-0.5 bg-terminal-bg/80 px-2.5 py-1 rounded-lg border border-terminal-border/80 tabular-nums font-mono whitespace-nowrap overflow-x-auto"
          >
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">開盤</div>
              <div className={`text-xs font-semibold ${open >= prevClose ? 'text-terminal-up' : 'text-terminal-down'}`}>{fmtP(open)}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">最高</div>
              <div className="text-xs font-semibold text-terminal-up">{fmtP(high)}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">最低</div>
              <div className="text-xs font-semibold text-terminal-down">{fmtP(low)}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">收盤</div>
              <div className={`text-xs font-semibold ${diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>{fmtP(price)}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">成交量</div>
              <div className="text-xs font-semibold text-amber-400">{volume ? Math.round(volume).toLocaleString() : '-'}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">漲跌</div>
              <div className={`text-xs font-semibold ${diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>
                {diff >= 0 ? `▲+${diff.toFixed(dec)}` : `▼${diff.toFixed(dec)}`}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">昨收盤</div>
              <div className="text-xs font-semibold text-slate-200">{fmtP(prevClose)}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">成交值</div>
              <div className="text-xs font-semibold text-slate-200">
                {lastBar?.amount ? `${(lastBar.amount / 1e8).toFixed(1)}億` : '-'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">本益比</div>
              <div className="text-xs font-semibold text-sky-400">{latestFund?.pe != null ? `${latestFund.pe.toFixed(1)}x` : '-'}</div>
            </div>
            <div>
              <div className="text-[10px] text-terminal-muted font-sans">殖利率</div>
              <div className="text-xs font-semibold text-emerald-400">
                {latestFund?.yieldRate != null ? `${latestFund.yieldRate.toFixed(2)}%` : '-'}
              </div>
            </div>
            <div className="hidden xl:flex items-center border-l border-terminal-border/70 pl-1.5">
              <span className="inline-flex items-center rounded border border-terminal-border bg-[#0b0e14] overflow-hidden text-[10px]">
                <button
                  onClick={() => setMetricsFontPct((p) => Math.max(85, p - 5))}
                  className="px-1 py-0.5 text-slate-300 hover:bg-slate-800"
                  title="縮小報價列字體"
                >
                  －
                </button>
                <button
                  onClick={() => setMetricsFontPct((p) => Math.min(125, p + 5))}
                  className="px-1 py-0.5 text-slate-300 hover:bg-slate-800 border-l border-terminal-border"
                  title="放大報價列字體"
                >
                  ＋
                </button>
              </span>
            </div>
          </div>

          {/* 6. Far Right: Layout Lock Toggle */}
          <button
            onClick={toggleLayoutLock}
            className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${
              layoutLocked
                ? 'border-slate-700 bg-terminal-bg text-slate-300 hover:text-white'
                : 'border-amber-400/70 bg-amber-500/20 text-amber-200'
            }`}
          >
            {layoutLocked ? '🔒 版面鎖定' : '🔓 編輯中'}
          </button>
        </div>

        {/* Expandable Bridge / Worker URL + One-Click XQ Static Snapshot Publisher Bar */}
        {bridgeBarOpen && (
          <div className="bg-terminal-bg border border-terminal-border rounded px-2.5 py-1.5 text-[11px] font-mono flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              <span className="text-terminal-muted">主機/Tunnel:</span>
              <input
                type="text"
                value={apiInput}
                onChange={(e) => setApiInput(e.target.value)}
                placeholder="http://127.0.0.1:8765 或個人固定網域"
                className="w-52 bg-terminal-panel border border-terminal-border rounded px-2 py-0.5 text-white"
              />
            </label>
            <label className="flex items-center gap-1">
              <span className="text-terminal-muted">CF Worker (選配):</span>
              <input
                type="text"
                value={workerInput}
                onChange={(e) => setWorkerInput(e.target.value)}
                placeholder="https://xxx.workers.dev"
                className="w-48 bg-terminal-panel border border-terminal-border rounded px-2 py-0.5 text-white"
              />
            </label>
            <button
              onClick={() => void applyCustomEndpoints(apiInput, workerInput)}
              className="px-2 py-0.5 rounded bg-blue-600 text-white hover:bg-blue-500"
            >
              套用重連
            </button>
            {connectionState === 'ws_live' && (
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  onClick={() => void triggerSnapshotPublish(false)}
                  className="px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30"
                >
                  💾 擷取 XQ 存靜態
                </button>
                <button
                  onClick={() => void triggerSnapshotPublish(true)}
                  className="px-2 py-0.5 rounded bg-amber-600/20 border border-amber-500/40 text-amber-300 hover:bg-amber-600/30"
                >
                  ☁ 推至 pages-data
                </button>
              </div>
            )}
            {snapshotStatus && <span className="text-sky-300 w-full">{snapshotStatus}</span>}
          </div>
        )}
      </div>
    </header>
  );
}
