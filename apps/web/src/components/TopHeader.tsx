import { useMemo, useState } from 'react';
import { mainChannelClient } from '@/data-hub/client';
import { getTwLimitState } from '@/shared/marketRules';
import { useDashboardStore } from '@/stores/dashboardStore';

const ORIGIN_LABELS: Record<string, string> = {
  xq_api: '本機 XQ/倉儲',
  static_snapshot: 'XQ 靜態快照',
  finmind_direct: 'FinMind 直連',
  worker_yahoo: 'CF Worker',
  indexeddb_cache: '本機快取',
};

export function TopHeader() {
  const {
    currentSymbol,
    currentName,
    currentMarket,
    bars,
    fundamentals,
    liveQuotes,
    connectionState,
    dataOrigin,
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
  const [apiInput, setApiInput] = useState(() => mainChannelClient.getResolvedBaseUrl());
  const [workerInput, setWorkerInput] = useState(() => mainChannelClient.getWorkerUrl());

  const live = liveQuotes[currentSymbol];
  const lastBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];
  const latestFund = fundamentals[fundamentals.length - 1];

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

  const searchHits = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return symbolDirectory.slice(0, 12);
    return symbolDirectory
      .filter((s) => s.symbol.includes(q) || s.name.toUpperCase().includes(q))
      .slice(0, 12);
  }, [query, symbolDirectory]);

  const gate1Rejects = health?.gateway?.rejectionCount ?? 0;
  const totalRejects = gate1Rejects + quarantine.length;

  const connLabel =
    connectionState === 'ws_live'
      ? '單一主通道即時'
      : connectionState === 'browser_direct'
        ? '免主機台灣直連 (快照+FinMind+鉅亨)'
        : connectionState === 'connecting'
          ? '連線中...'
          : '本機倉儲模式';

  const connColor =
    connectionState === 'ws_live'
      ? 'text-emerald-400'
      : connectionState === 'browser_direct'
        ? 'text-cyan-300'
        : 'text-amber-400';

  return (
    <header className="bg-terminal-panel border-b border-terminal-border px-3 py-1.5 shadow-lg shrink-0 z-30">
      <div className="max-w-[1920px] mx-auto flex flex-col gap-1.5">
        {/* Row 1: Brand + Symbol Switcher + Live Price + Watchlist + Search + View Mode */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-500/20 to-amber-500/20 border border-red-500/40 flex items-center justify-center font-mono font-bold text-red-400 text-xs shrink-0">
              TW
            </div>

            <div className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="選擇個股"
                  value={currentSymbol}
                  onChange={(e) => void selectSymbol(e.target.value)}
                  className="zfold-cover-selector bg-terminal-bg border border-terminal-border rounded px-2 py-0.5 text-sm font-bold text-white focus:outline-none focus:border-blue-500"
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
                <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-terminal-border text-[10px] font-mono text-sky-300 uppercase">
                  {currentMarket}
                </span>
                {dataOrigin && (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-slate-800/80 border border-terminal-border text-[10px] font-mono text-slate-300">
                    {ORIGIN_LABELS[dataOrigin] || dataOrigin}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] font-mono">
                <button
                  onClick={toggleBridgeBar}
                  className={`${connColor} hover:underline text-left`}
                  title="點擊展開主機 / Cloudflare Worker 設定與 XQ 靜態快照發布工具"
                >
                  ● {connLabel} ▾
                </button>
                <button
                  onClick={toggleAuditDrawer}
                  className="px-1.5 py-0 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 hover:bg-blue-500/25"
                  title="開啟 Gate 1 + Gate 2 資料審核與異常隔離監視器"
                >
                  🛡 雙閘門審核 · 隔離 {totalRejects}
                </button>
              </div>
            </div>

            {/* Big Price + Spec Glow Limit Lamp */}
            <div className="flex items-center gap-2 pl-1">
              <span
                className={`zfold-cover-price text-2xl font-mono font-bold tabular-nums px-2 py-0.5 rounded ${
                  limitState === 'up'
                    ? 'limit-up-pill'
                    : limitState === 'down'
                      ? 'limit-down-pill'
                      : diff >= 0
                        ? 'text-terminal-up'
                        : 'text-terminal-down'
                }`}
              >
                {price > 0 ? price.toFixed(price >= 100 ? 1 : 2) : '--'}
              </span>
              {limitState !== 'none' && (
                <span
                  className={`px-1.5 py-0.5 rounded text-xs font-bold ${
                    limitState === 'up' ? 'limit-up-pill' : 'limit-down-pill'
                  }`}
                >
                  ● {limitState === 'up' ? '漲停' : '跌停'}
                </span>
              )}
              <div className={`text-xs font-mono tabular-nums ${diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>
                <div>
                  {diff >= 0 ? '▲ +' : '▼ '}
                  {diff.toFixed(2)}
                </div>
                <div>({diffPct >= 0 ? '+' : ''}{diffPct.toFixed(2)}%)</div>
              </div>
            </div>

            <button
              onClick={() => void toggleWatchlist(currentSymbol, currentName, currentMarket)}
              className={`px-2 py-1 rounded text-xs border transition-colors ${
                isWatched
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-terminal-bg text-terminal-muted border-terminal-border hover:text-white'
              }`}
            >
              ★ 關注 {watchlist.length}
            </button>
          </div>

          {/* Right side: Full-market search + chart mode + layout lock */}
          <div className="flex flex-wrap items-center gap-2">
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
                placeholder={`搜尋全市場 (${symbolDirectory.length || health?.warehouse?.directorySymbols || 0} 檔)`}
                className="w-56 sm:w-64 bg-terminal-bg border border-terminal-border rounded px-2.5 py-1 text-xs text-white placeholder:text-terminal-muted focus:outline-none focus:border-blue-500"
              />
              {searchOpen && searchHits.length > 0 && (
                <div className="absolute right-0 mt-1 w-72 max-h-64 overflow-y-auto bg-terminal-panel border border-terminal-border rounded-lg shadow-2xl z-50">
                  {searchHits.map((s) => (
                    <button
                      key={s.symbol}
                      onMouseDown={() => {
                        void selectSymbol(s.symbol, s.name, s.market);
                        setQuery('');
                        setSearchOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs hover:bg-terminal-panel-hover flex items-center justify-between border-b border-terminal-border/40"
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

            <div className="flex items-center bg-terminal-bg rounded border border-terminal-border p-0.5 text-xs">
              <button
                onClick={() => setChartViewMode('intraday')}
                className={`px-2 py-0.5 rounded ${chartViewMode === 'intraday' ? 'bg-blue-600 text-white' : 'text-terminal-muted'}`}
              >
                即時走勢
              </button>
              <button
                onClick={() => setChartViewMode('kline')}
                className={`px-2 py-0.5 rounded ${chartViewMode === 'kline' ? 'bg-blue-600 text-white' : 'text-terminal-muted'}`}
              >
                K線圖
              </button>
            </div>

            <button
              onClick={toggleLayoutLock}
              className={`px-2 py-1 rounded text-xs border ${
                layoutLocked
                  ? 'bg-slate-800 border-terminal-border text-terminal-text'
                  : 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              }`}
            >
              {layoutLocked ? '🔒 版面鎖定' : '🔓 編輯版面'}
            </button>
          </div>
        </div>

        {/* Expandable Bridge / Worker URL + One-Click XQ Static Snapshot Publisher Bar */}
        {bridgeBarOpen && (
          <div className="bg-terminal-bg border border-terminal-border rounded p-2 text-[11px] font-mono flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              <span className="text-terminal-muted">主機/Tunnel:</span>
              <input
                type="text"
                value={apiInput}
                onChange={(e) => setApiInput(e.target.value)}
                placeholder="http://127.0.0.1:8765 或固定網域"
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

        {/* Row 2: 10-Metric Market Strip (Z Fold 6 5-breakpoint responsive grid) */}
        <div className="header-metrics-grid grid grid-cols-5 sm:grid-cols-10 gap-1.5 bg-terminal-bg/60 border border-terminal-border/80 rounded px-2.5 py-1 text-[11px] font-mono tabular-nums">
          <div><span className="text-terminal-muted block text-[10px]">開盤</span><span className="text-terminal-text">{open || '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">最高</span><span className="text-terminal-up">{high || '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">最低</span><span className="text-terminal-down">{low || '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">收盤</span><span className="text-white font-semibold">{price || '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">成交量</span><span className="text-amber-300">{volume ? Math.round(volume).toLocaleString() : '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">漲跌</span><span className={diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{diff >= 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">昨收盤</span><span className="text-terminal-text">{prevClose || '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">成交值</span><span className="text-terminal-text">{lastBar?.amount ? `${(lastBar.amount / 1e8).toFixed(1)}億` : '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">本益比</span><span className="text-sky-300">{latestFund?.pe != null ? latestFund.pe.toFixed(1) : '--'}</span></div>
          <div><span className="text-terminal-muted block text-[10px]">殖利率</span><span className="text-emerald-300">{latestFund?.yieldRate != null ? `${latestFund.yieldRate.toFixed(2)}%` : '--'}</span></div>
        </div>
      </div>
    </header>
  );
}
