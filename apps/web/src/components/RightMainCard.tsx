import { useState } from 'react';
import { getTwLimitState } from '@/shared/marketRules';
import { RightCardMode, useDashboardStore } from '@/stores/dashboardStore';

const MODE_LABELS: Array<{ value: RightCardMode; label: string }> = [
  { value: 'xq_groups', label: 'XQ 報價組合' },
  { value: 'inst', label: '三大法人買賣超 (張)' },
  { value: 'special', label: '台股特別報價 (14排行)' },
  { value: 'watchlist', label: '我的關注' },
  { value: 'global', label: '國際報價 (7類37檔)' },
  { value: 'screener', label: '智慧選股 & 投資報告' },
];

const DEFAULT_SHOWCASE = [
  { symbol: 'TAIEX', name: '加權指數', market: 'idx' },
  { symbol: 'TPEX', name: '櫃買指數', market: 'idx' },
  { symbol: 'FITXN*1', name: '台指期近全', market: 'fut' },
  { symbol: '2330', name: '台積電', market: 'tse' },
  { symbol: '2317', name: '鴻海', market: 'tse' },
  { symbol: '2454', name: '聯發科', market: 'tse' },
];

export function RightMainCard() {
  const {
    rightCardMode,
    setRightCardMode,
    xqGroups,
    selectedXqGroupIdx,
    setSelectedXqGroupIdx,
    watchlist,
    toggleWatchlist,
    chips,
    liveQuotes,
    globalCategory,
    globalQuotesData,
    loadGlobalQuotes,
    specialTab,
    specialRankingsData,
    loadSpecialRankings,
    screenerResult,
    investmentReport,
    backtestHistory,
    screenerLoading,
    selectSymbol,
    runScreener,
    loadInvestmentReport,
    deleteBacktestRecord,
  } = useDashboardStore();

  const [btDate, setBtDate] = useState('');
  const [sensitivity, setSensitivity] = useState<'strict' | 'normal' | 'loose'>('normal');
  const [screenerSubTab, setScreenerSubTab] = useState<'scan' | 'report' | 'history'>('scan');

  const activeGroup = xqGroups[selectedXqGroupIdx];
  const displayRows =
    rightCardMode === 'watchlist'
      ? watchlist
      : rightCardMode === 'xq_groups' && activeGroup?.symbols?.length
        ? activeGroup.symbols.map((s) => ({ symbol: s.symbol, name: s.name || s.symbol, market: 'tse' }))
        : DEFAULT_SHOWCASE;

  // Institutional 20-day totals
  const instSum = chips.slice(-20).reduce(
    (acc, c) => ({
      foreign: acc.foreign + c.foreignNet,
      trust: acc.trust + c.trustNet,
      dealer: acc.dealer + c.dealerNet,
    }),
    { foreign: 0, trust: 0, dealer: 0 },
  );

  return (
    <div className="bg-terminal-panel border border-terminal-border rounded-lg flex flex-col min-h-[290px] max-h-[380px] overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-2.5 py-1.5 border-b border-terminal-border flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-red-500" />
          <select
            aria-label="右側主卡模式"
            value={rightCardMode}
            onChange={(e) => setRightCardMode(e.target.value as RightCardMode)}
            className="bg-terminal-bg border border-terminal-border rounded px-2 py-0.5 text-xs font-semibold text-white"
          >
            {MODE_LABELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setRightCardMode('global')}
            className="px-2 py-0.5 rounded bg-slate-800 border border-terminal-border text-[11px] text-sky-300 hover:bg-slate-700"
          >
            🌐 國際報價
          </button>
          <button
            onClick={() => {
              setRightCardMode('screener');
              setScreenerSubTab('scan');
              void runScreener('all', sensitivity, btDate || null);
            }}
            className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] text-amber-300 hover:bg-amber-500/25"
          >
            ⚡ 智慧選股
          </button>
        </div>
      </div>

      {/* Mode Body */}
      <div className="flex-1 overflow-y-auto px-2 py-1.5">
        {/* 1. XQ Groups Selector */}
        {rightCardMode === 'xq_groups' && xqGroups.length > 0 && (
          <div className="mb-1.5">
            <select
              value={selectedXqGroupIdx}
              onChange={(e) => setSelectedXqGroupIdx(Number(e.target.value))}
              className="w-full bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-xs text-amber-300"
            >
              {xqGroups.map((g) => (
                <option key={g.index} value={g.index}>
                  {g.name} ({g.count})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* 2. Institutional Mode */}
        {rightCardMode === 'inst' ? (
          <div className="text-xs font-mono space-y-2">
            <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
              <div className="bg-terminal-bg rounded p-1 border border-terminal-border">
                <div className="text-terminal-muted">20日外資</div>
                <div className={instSum.foreign >= 0 ? 'text-terminal-up font-bold' : 'text-terminal-down font-bold'}>
                  {Math.round(instSum.foreign).toLocaleString()}
                </div>
              </div>
              <div className="bg-terminal-bg rounded p-1 border border-terminal-border">
                <div className="text-terminal-muted">20日投信</div>
                <div className={instSum.trust >= 0 ? 'text-terminal-up font-bold' : 'text-terminal-down font-bold'}>
                  {Math.round(instSum.trust).toLocaleString()}
                </div>
              </div>
              <div className="bg-terminal-bg rounded p-1 border border-terminal-border">
                <div className="text-terminal-muted">20日自營</div>
                <div className={instSum.dealer >= 0 ? 'text-terminal-up font-bold' : 'text-terminal-down font-bold'}>
                  {Math.round(instSum.dealer).toLocaleString()}
                </div>
              </div>
            </div>
            {chips.length === 0 ? (
              <div className="text-terminal-muted py-6 text-center">尚無該標的三大法人紀錄</div>
            ) : (
              <table className="w-full text-right tabular-nums text-[11px]">
                <thead>
                  <tr className="text-[10px] text-terminal-muted border-b border-terminal-border">
                    <th className="text-left py-1">日期</th>
                    <th>外資</th>
                    <th>投信</th>
                    <th>自營</th>
                  </tr>
                </thead>
                <tbody>
                  {chips.slice(-12).reverse().map((c) => (
                    <tr key={c.tradeDate} className="border-b border-terminal-border/30">
                      <td className="text-left py-1 text-terminal-muted">{c.tradeDate.slice(5)}</td>
                      <td className={c.foreignNet >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{c.foreignNet}</td>
                      <td className={c.trustNet >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{c.trustNet}</td>
                      <td className={c.dealerNet >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{c.dealerNet}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : rightCardMode === 'special' ? (
          /* 3. Special 14 Rankings */
          <div className="flex flex-col gap-1.5 text-xs">
            <select
              value={specialTab}
              onChange={(e) => void loadSpecialRankings(e.target.value)}
              className="w-full bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-xs text-sky-300"
            >
              {(specialRankingsData?.tabs || []).map((t: any) => (
                <option key={t.id} value={t.id}>
                  [{t.group}] {t.label}
                </option>
              ))}
            </select>
            <table className="w-full table-fixed text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="text-terminal-muted border-b border-terminal-border">
                  <th className="text-left py-1 w-[40%]">商品</th>
                  <th className="text-right w-[20%]">成交</th>
                  <th className="text-right w-[20%]">漲幅%</th>
                  <th className="text-right w-[20%]">總量</th>
                </tr>
              </thead>
              <tbody>
                {(specialRankingsData?.items || []).map((r: any) => (
                  <tr
                    key={r.symbol}
                    onClick={() => void selectSymbol(r.symbol, r.name, r.market)}
                    className="cursor-pointer hover:bg-terminal-panel-hover border-b border-terminal-border/30"
                  >
                    <td className="py-1 truncate text-left">
                      <b className="text-white">{r.symbol}</b> <span className="font-sans text-terminal-text">{r.name}</span>
                    </td>
                    <td className={`text-right ${r.changePct >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>{r.price}</td>
                    <td className={`text-right ${r.changePct >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>
                      {r.changePct >= 0 ? '+' : ''}{r.changePct}%
                    </td>
                    <td className="text-right text-terminal-text truncate">{Math.round(r.volume).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : rightCardMode === 'global' ? (
          /* 4. Global 7 Categories / 37 Symbols */
          <div className="flex flex-col gap-1.5 text-xs">
            <select
              value={globalCategory}
              onChange={(e) => void loadGlobalQuotes(e.target.value)}
              className="w-full bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-xs text-sky-300"
            >
              {Object.entries(globalQuotesData?.categories || {}).map(([k, label]) => (
                <option key={k} value={k}>
                  {String(label)}
                </option>
              ))}
            </select>
            <table className="w-full table-fixed text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="text-terminal-muted border-b border-terminal-border">
                  <th className="text-left py-1 w-[48%]">國際商品</th>
                  <th className="text-right w-[26%]">最新價</th>
                  <th className="text-right w-[26%]">漲幅%</th>
                </tr>
              </thead>
              <tbody>
                {(globalQuotesData?.items || []).map((g: any) => (
                  <tr
                    key={g.symbol}
                    onClick={() => void selectSymbol(g.symbol, g.name, 'global')}
                    className="cursor-pointer hover:bg-terminal-panel-hover border-b border-terminal-border/30"
                  >
                    <td className="py-1 truncate text-left">
                      <b className="text-white">{g.name}</b> <span className="text-terminal-muted text-[10px]">{g.symbol}</span>
                    </td>
                    <td className="text-right text-white">
                      {g.price != null ? Number(g.price).toFixed(g.decimals ?? 2) : '--'}
                    </td>
                    <td className={`text-right ${(g.changePct ?? 0) >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>
                      {g.changePct != null ? `${g.changePct >= 0 ? '+' : ''}${g.changePct}%` : '--'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : rightCardMode === 'screener' ? (
          /* 5. Smart Screener + Investment Report + Backtest History */
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex items-center gap-1 border-b border-terminal-border pb-1.5 text-[11px]">
              <button
                onClick={() => setScreenerSubTab('scan')}
                className={`px-2 py-0.5 rounded ${screenerSubTab === 'scan' ? 'bg-blue-600 text-white' : 'bg-terminal-bg text-terminal-muted'}`}
              >
                AI 選股 / 回測
              </button>
              <button
                onClick={() => {
                  setScreenerSubTab('report');
                  void loadInvestmentReport();
                }}
                className={`px-2 py-0.5 rounded ${screenerSubTab === 'report' ? 'bg-amber-600 text-white' : 'bg-terminal-bg text-terminal-muted'}`}
              >
                📊 投資報告
              </button>
              <button
                onClick={() => setScreenerSubTab('history')}
                className={`px-2 py-0.5 rounded ${screenerSubTab === 'history' ? 'bg-emerald-600 text-white' : 'bg-terminal-bg text-terminal-muted'}`}
              >
                回測紀錄({backtestHistory.length})
              </button>
            </div>

            {screenerSubTab === 'scan' && (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={sensitivity}
                    onChange={(e) => setSensitivity(e.target.value as 'strict' | 'normal' | 'loose')}
                    className="bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 text-[11px]"
                  >
                    <option value="strict">嚴格</option>
                    <option value="normal">標準</option>
                    <option value="loose">寬鬆</option>
                  </select>
                  <input
                    type="date"
                    value={btDate}
                    onChange={(e) => setBtDate(e.target.value)}
                    className="bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 text-[11px] font-mono"
                    title="留空為最新盤面，填寫日期啟動無前視歷史回測並寫入 SQLite"
                  />
                  <button
                    onClick={() => void runScreener('all', sensitivity, btDate || null)}
                    className="px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] hover:bg-blue-500"
                  >
                    {screenerLoading ? '掃描中...' : '全倉掃描'}
                  </button>
                </div>
                {screenerResult?.items?.length ? (
                  <table className="w-full text-right text-[11px] font-mono tabular-nums">
                    <thead>
                      <tr className="text-terminal-muted border-b border-terminal-border">
                        <th className="text-left py-1">代碼</th>
                        <th>收盤</th>
                        <th>AI評分</th>
                        <th>訊號</th>
                      </tr>
                    </thead>
                    <tbody>
                      {screenerResult.items.map((it: any) => (
                        <tr
                          key={it.symbol}
                          onClick={() => void selectSymbol(it.symbol)}
                          className="cursor-pointer hover:bg-terminal-panel-hover border-b border-terminal-border/30"
                        >
                          <td className="text-left py-1 text-white font-semibold">{it.symbol}</td>
                          <td>{it.close}</td>
                          <td className={it.aiScore >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{it.aiScore}</td>
                          <td className="uppercase">{it.signal}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="text-terminal-muted text-center py-4">點擊「全倉掃描」執行全市場向量化量化評分</div>
                )}
              </>
            )}

            {screenerSubTab === 'report' && (
              <div className="space-y-2 text-[11px] font-mono">
                {screenerLoading || !investmentReport ? (
                  <div className="text-sky-300 text-center py-4">AI 投資報告運算中...</div>
                ) : (
                  <>
                    <div className="bg-terminal-bg rounded p-2 border border-terminal-border">
                      <div className="flex justify-between mb-1">
                        <span className="text-terminal-up">多方 {investmentReport.breadth.bullPct}% ({investmentReport.breadth.bullCount})</span>
                        <span className="text-terminal-down">空方 {investmentReport.breadth.bearPct}% ({investmentReport.breadth.bearCount})</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden bg-slate-800 flex">
                        <div className="bg-red-500" style={{ width: `${investmentReport.breadth.bullPct}%` }} />
                        <div className="bg-emerald-500" style={{ width: `${investmentReport.breadth.bearPct}%` }} />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {Object.values(investmentReport.benchmarks || {}).map((b: any) => (
                        <div
                          key={b.symbol}
                          onClick={() => void selectSymbol(b.symbol)}
                          className="cursor-pointer bg-terminal-bg rounded p-1.5 border border-terminal-border hover:border-blue-500"
                        >
                          <div className="text-white font-bold">{b.symbol}</div>
                          <div className="text-terminal-muted">{b.close}</div>
                          <div className={b.aiScore >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>
                            評分 {b.aiScore}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="text-amber-300 font-semibold">空方精選 ({investmentReport.bearTop30?.length || 0}) / 多方精選 ({investmentReport.bullTop30?.length || 0})</div>
                    {[...(investmentReport.bullTop30 || []).slice(0, 5), ...(investmentReport.bearTop30 || []).slice(0, 5)].map((r: any) => (
                      <div
                        key={r.symbol}
                        onClick={() => void selectSymbol(r.symbol)}
                        className="cursor-pointer flex justify-between px-1.5 py-0.5 rounded hover:bg-terminal-panel-hover"
                      >
                        <span className="text-white">{r.symbol} {r.name}</span>
                        <span className={r.aiScore >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>
                          {r.aiScore} ({r.signal.toUpperCase()})
                        </span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {screenerSubTab === 'history' && (
              <div className="space-y-1.5 text-[11px] font-mono">
                {backtestHistory.length === 0 ? (
                  <div className="text-terminal-muted text-center py-4">尚無歷史回測紀錄（於選股頁選擇回測日期執行即可儲存）</div>
                ) : (
                  backtestHistory.map((rec: any) => (
                    <div key={rec.id} className="bg-terminal-bg border border-terminal-border rounded px-2 py-1 flex items-center justify-between">
                      <div>
                        <div className="text-white font-semibold">{rec.backtestDate} · {rec.mode}</div>
                        <div className="text-terminal-muted text-[10px]">
                          掃描 {rec.summary?.scannedCount} / 命中 {rec.summary?.matchedCount}
                        </div>
                      </div>
                      <button
                        onClick={() => void deleteBacktestRecord(rec.id)}
                        className="text-red-400 hover:text-red-300 px-1"
                      >
                        刪除
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        ) : (
          /* 6. XQ Groups / Watchlist Table (non-clipping tabular layout with live Gate 1/2 quotes & limit lamps) */
          <table className="w-full table-fixed text-xs font-mono tabular-nums">
            <thead>
              <tr className="text-[10px] text-terminal-muted border-b border-terminal-border">
                <th className="text-left py-1 w-[40%]">代碼 / 商品</th>
                <th className="text-right w-[22%]">成交</th>
                <th className="text-right w-[18%]">漲幅%</th>
                <th className="text-right w-[20%]">總量</th>
              </tr>
            </thead>
            <tbody>
              {displayRows.map((row) => {
                const q = liveQuotes[row.symbol];
                const pct = q && q.prevClose ? ((q.price - q.prevClose) / q.prevClose) * 100 : null;
                const lim = q && q.prevClose ? getTwLimitState(q.price, q.prevClose, row.symbol, row.market) : 'none';
                return (
                  <tr
                    key={row.symbol}
                    onClick={() => void selectSymbol(row.symbol, row.name, row.market)}
                    className="cursor-pointer hover:bg-terminal-panel-hover border-b border-terminal-border/30"
                  >
                    <td className="py-1.5 pr-1 truncate text-left">
                      <span className="font-bold text-white">{row.symbol}</span>{' '}
                      <span className="font-sans text-terminal-text">{row.name}</span>
                      {rightCardMode === 'watchlist' && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleWatchlist(row.symbol, row.name, row.market);
                          }}
                          className="ml-1 text-red-400 text-[10px]"
                          title="移出關注"
                        >
                          ✕
                        </button>
                      )}
                    </td>
                    <td className="text-right">
                      <span
                        className={`px-1 rounded ${
                          lim === 'up'
                            ? 'bg-red-500 text-white'
                            : lim === 'down'
                              ? 'bg-emerald-500 text-white'
                              : pct != null && pct < 0
                                ? 'text-terminal-down'
                                : 'text-terminal-up'
                        }`}
                      >
                        {q ? q.price.toFixed(q.price >= 100 ? 1 : 2) : '--'}
                      </span>
                    </td>
                    <td className={`text-right ${pct != null && pct < 0 ? 'text-terminal-down' : 'text-terminal-up'}`}>
                      {pct != null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '--'}
                    </td>
                    <td className="text-right text-terminal-text truncate">
                      {q ? Math.round(q.volume).toLocaleString() : '--'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
