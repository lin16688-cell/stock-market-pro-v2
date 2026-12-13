import { useDashboardStore } from '@/stores/dashboardStore';
import { CreditDualChart, MarginsTrendChart } from './ChipsCharts';

export function RightLowerCards() {
  const { currentSymbol, currentName, rightCardMode, bars, chips, fundamentals, liveQuotes, tickTape } =
    useDashboardStore();
  const isInstMode = rightCardMode === 'inst';
  const lastBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];
  const live = liveQuotes[currentSymbol];
  const price = live?.price ?? lastBar?.close ?? 0;
  const prevClose = live?.prevClose ?? prevBar?.close ?? 0;
  const diff = prevClose > 0 ? price - prevClose : 0;

  // Mini SVG sparkline with prevClose reference dashed line
  const recent = bars.slice(-30);
  const closes = recent.map((b) => b.close);
  const mn = closes.length ? Math.min(...closes, prevClose || closes[0]) : 0;
  const mx = closes.length ? Math.max(...closes, prevClose || closes[0]) : 100;
  const yOf = (v: number) => 70 - ((v - mn) / Math.max(1e-6, mx - mn)) * 60;
  const polyPoints = recent
    .map((b, i) => `${((i / Math.max(1, recent.length - 1)) * 280).toFixed(1)},${yOf(b.close).toFixed(1)}`)
    .join(' ');
  const refY = prevClose > 0 ? yOf(prevClose) : 40;

  const outerTicks = tickTape.filter((t) => t.side === 'outer').length;
  const innerTicks = tickTape.filter((t) => t.side === 'inner').length;
  const totalSideTicks = outerTicks + innerTicks;
  const outerPct = totalSideTicks > 0 ? Math.round((outerTicks / totalSideTicks) * 100) : 50;
  const innerPct = 100 - outerPct;

  return (
    <>
      {/* Card 1: Intraday Trend OR Credit Margin Dual-Axis Chart */}
      <div className="bg-terminal-panel border border-terminal-border rounded-lg p-2.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-white">
            <span className="text-amber-400 mr-1">●</span>
            {isInstMode ? '信用交易 (融資 / 融券 20日雙軸)' : `${currentSymbol} ${currentName} 即時走勢`}
          </span>
          <span className="text-[11px] font-mono text-terminal-muted">均價 {price ? price.toFixed(2) : '--'}</span>
        </div>

        {isInstMode ? (
          <CreditDualChart chips={chips} />
        ) : (
          <div className="flex flex-col gap-1">
            <svg viewBox="0 0 280 80" className="w-full h-24 bg-terminal-bg rounded border border-terminal-border/60">
              <line x1="0" y1={refY} x2="280" y2={refY} stroke="#475569" strokeDasharray="3 3" strokeWidth="0.9" />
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
              <span className="text-terminal-down">內盤 {innerPct}%</span>
              <div className="flex-1 h-1.5 rounded-full overflow-hidden bg-slate-800 flex">
                <div className="bg-emerald-500 h-full" style={{ width: `${innerPct}%` }} />
                <div className="bg-red-500 h-full" style={{ width: `${outerPct}%` }} />
              </div>
              <span className="text-terminal-up">外盤 {outerPct}%</span>
            </div>
          </div>
        )}
      </div>

      {/* Card 2: 60-Row Real-Time Tick Tape OR 8-Quarter Profitability 3-Line Chart */}
      <div className="bg-terminal-panel border border-terminal-border rounded-lg p-2.5 flex flex-col gap-1.5 flex-1 min-h-[190px] max-h-[260px] overflow-hidden">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-white">
            <span className="text-sky-400 mr-1">●</span>
            {isInstMode ? '獲利能力三率 (近 8 季折線)' : `即時明細 & 逐筆 Tick (${tickTape.length}/60)`}
          </span>
          <span className="text-[10px] font-mono text-terminal-muted">Gate 2 審核同步</span>
        </div>

        {isInstMode ? (
          <div className="overflow-y-auto space-y-2">
            <MarginsTrendChart fundamentals={fundamentals} />
            {fundamentals.length > 0 && (
              <table className="w-full text-right text-[10px] font-mono tabular-nums">
                <thead>
                  <tr className="text-terminal-muted border-b border-terminal-border">
                    <th className="text-left py-0.5">季度</th>
                    <th>毛利</th>
                    <th>營益</th>
                    <th>淨利</th>
                  </tr>
                </thead>
                <tbody>
                  {fundamentals
                    .slice(-6)
                    .reverse()
                    .map((f) => (
                      <tr key={f.quarter} className="border-b border-terminal-border/30">
                        <td className="text-left py-0.5 text-white">{f.quarter}</td>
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
          <div className="flex-1 flex flex-col gap-1.5 overflow-hidden">
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums bg-terminal-bg/60 rounded p-1.5 border border-terminal-border/60 shrink-0">
              <div className="flex justify-between"><span className="text-terminal-muted">成交</span><span className="text-white">{price || '--'}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">昨收</span><span className="text-terminal-text">{prevClose || '--'}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">最高</span><span className="text-terminal-up">{live?.high ?? lastBar?.high ?? '--'}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">最低</span><span className="text-terminal-down">{live?.low ?? lastBar?.low ?? '--'}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">買價</span><span className="text-terminal-up">{live?.bidPrice ?? '--'}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">賣價</span><span className="text-terminal-down">{live?.askPrice ?? '--'}</span></div>
            </div>

            <div className="flex-1 overflow-y-auto text-[10px] font-mono tabular-nums">
              {tickTape.length === 0 ? (
                <div className="text-terminal-muted text-center py-2">等待主通道新成交 Tick 寫入...</div>
              ) : (
                <table className="w-full text-right">
                  <thead>
                    <tr className="text-terminal-muted border-b border-terminal-border">
                      <th className="text-left py-0.5">時間</th>
                      <th>成交</th>
                      <th>漲跌</th>
                      <th>總量</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tickTape.map((t, idx) => (
                      <tr key={`${t.ts}-${idx}`} className="border-b border-terminal-border/20">
                        <td className="text-left py-0.5 text-terminal-muted">{t.timeStr}</td>
                        <td className={t.side === 'outer' ? 'text-terminal-up' : t.side === 'inner' ? 'text-terminal-down' : 'text-white'}>
                          {t.price.toFixed(t.price >= 100 ? 1 : 2)}
                        </td>
                        <td className={t.diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>
                          {t.diff >= 0 ? `+${t.diff.toFixed(1)}` : t.diff.toFixed(1)}
                        </td>
                        <td className="text-terminal-text">{Math.round(t.volume).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
