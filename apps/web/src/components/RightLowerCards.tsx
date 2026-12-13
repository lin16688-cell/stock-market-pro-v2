import { useDashboardStore } from '@/stores/dashboardStore';

export function RightLowerCards() {
  const { currentSymbol, currentName, rightCardMode, bars, chips, fundamentals, liveQuotes } = useDashboardStore();
  const isInstMode = rightCardMode === 'inst';
  const lastBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];
  const live = liveQuotes[currentSymbol];
  const price = live?.price ?? lastBar?.close ?? 0;
  const prevClose = live?.prevClose ?? prevBar?.close ?? 0;
  const diff = prevClose > 0 ? price - prevClose : 0;

  // Mini SVG sparkline for intraday / recent price path
  const recent = bars.slice(-30);
  const closes = recent.map((b) => b.close);
  const mn = closes.length ? Math.min(...closes) : 0;
  const mx = closes.length ? Math.max(...closes) : 100;
  const polyPoints = recent
    .map((b, i) => {
      const x = (i / Math.max(1, recent.length - 1)) * 280;
      const y = 70 - ((b.close - mn) / Math.max(1e-6, mx - mn)) * 60;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <>
      {/* Card 1: Intraday Trend OR Credit Margin */}
      <div className="bg-terminal-panel border border-terminal-border rounded-lg p-2.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-white">
            <span className="text-amber-400 mr-1">●</span>
            {isInstMode ? '信用交易 (融資 / 融券)' : `${currentSymbol} ${currentName} 即時走勢`}
          </span>
          <span className="text-[11px] font-mono text-terminal-muted">均價 {price ? price.toFixed(2) : '--'}</span>
        </div>

        {isInstMode ? (
          <div className="text-xs font-mono text-terminal-muted py-3">
            {chips.length ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-terminal-bg rounded p-2 border border-terminal-border">
                  <div className="text-[10px]">融資餘額</div>
                  <div className="text-sm text-amber-300 font-bold">{chips[chips.length - 1].marginBal.toLocaleString()}</div>
                </div>
                <div className="bg-terminal-bg rounded p-2 border border-terminal-border">
                  <div className="text-[10px]">融券餘額</div>
                  <div className="text-sm text-sky-300 font-bold">{chips[chips.length - 1].shortBal.toLocaleString()}</div>
                </div>
              </div>
            ) : (
              '尚無信用交易資料'
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <svg viewBox="0 0 280 80" className="w-full h-24 bg-terminal-bg rounded border border-terminal-border/60">
              {polyPoints && (
                <polyline
                  fill="none"
                  stroke={diff >= 0 ? '#ef4444' : '#10b981'}
                  strokeWidth="1.8"
                  points={polyPoints}
                />
              )}
            </svg>
            <div className="flex items-center gap-2 text-[10px] font-mono">
              <span className="text-terminal-down">內盤</span>
              <div className="flex-1 h-1.5 rounded-full overflow-hidden bg-slate-800 flex">
                <div className="bg-emerald-500 h-full" style={{ width: '48%' }} />
                <div className="bg-red-500 h-full" style={{ width: '52%' }} />
              </div>
              <span className="text-terminal-up">外盤</span>
            </div>
          </div>
        )}
      </div>

      {/* Card 2: Tick Tape OR Quarterly Profitability Margins */}
      <div className="bg-terminal-panel border border-terminal-border rounded-lg p-2.5 flex flex-col gap-1.5 flex-1 min-h-[170px] overflow-hidden">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-white">
            <span className="text-sky-400 mr-1">●</span>
            {isInstMode ? '獲利能力三率 (近 8 季)' : '即時明細 & 內外盤'}
          </span>
          <span className="text-[10px] font-mono text-terminal-muted">主通道同步</span>
        </div>

        {isInstMode ? (
          <div className="overflow-y-auto text-[11px] font-mono tabular-nums">
            {fundamentals.length === 0 ? (
              <div className="text-terminal-muted py-4 text-center">尚無季報三率資料</div>
            ) : (
              <table className="w-full text-right">
                <thead>
                  <tr className="text-terminal-muted border-b border-terminal-border">
                    <th className="text-left py-1">季度</th>
                    <th>毛利率</th>
                    <th>營益率</th>
                    <th>淨利率</th>
                  </tr>
                </thead>
                <tbody>
                  {fundamentals.slice(-8).reverse().map((f) => (
                    <tr key={f.quarter} className="border-b border-terminal-border/30">
                      <td className="text-left py-1 text-white">{f.quarter}</td>
                      <td className="text-amber-300">{f.grossMargin != null ? `${f.grossMargin}%` : '--'}</td>
                      <td className="text-sky-300">{f.opMargin != null ? `${f.opMargin}%` : '--'}</td>
                      <td className="text-emerald-300">{f.netMargin != null ? `${f.netMargin}%` : '--'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums bg-terminal-bg/60 rounded p-2 border border-terminal-border/60">
            <div className="flex justify-between"><span className="text-terminal-muted">成交</span><span className="text-white">{price || '--'}</span></div>
            <div className="flex justify-between"><span className="text-terminal-muted">昨收</span><span className="text-terminal-text">{prevClose || '--'}</span></div>
            <div className="flex justify-between"><span className="text-terminal-muted">最高</span><span className="text-terminal-up">{lastBar?.high ?? '--'}</span></div>
            <div className="flex justify-between"><span className="text-terminal-muted">最低</span><span className="text-terminal-down">{lastBar?.low ?? '--'}</span></div>
            <div className="flex justify-between"><span className="text-terminal-muted">買價</span><span className="text-terminal-up">{live?.bidPrice ?? '--'}</span></div>
            <div className="flex justify-between"><span className="text-terminal-muted">賣價</span><span className="text-terminal-down">{live?.askPrice ?? '--'}</span></div>
          </div>
        )}
      </div>
    </>
  );
}
