import { useState } from 'react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { CreditDualChart, MarginsTrendChart } from './ChipsCharts';

export function RightLowerCards() {
  const { currentSymbol, currentName, rightCardMode, bars, chips, fundamentals, liveQuotes, tickTape } =
    useDashboardStore();
  const [font1Pct, setFont1Pct] = useState(100);
  const [font2Pct, setFont2Pct] = useState(100);

  const isInstMode = rightCardMode === 'inst';
  const lastBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];
  const live = liveQuotes[currentSymbol];
  const price = live?.price ?? lastBar?.close ?? 0;
  const prevClose = live?.prevClose ?? prevBar?.close ?? 0;
  const diff = prevClose > 0 ? price - prevClose : 0;
  const diffPct = prevClose > 0 ? (diff / prevClose) * 100 : 0;
  const dec = price >= 100 ? 1 : 2;
  const fmtP = (v?: number | null) =>
    v != null && v > 0 ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : '-';

  // Mini SVG sparkline with prevClose reference dashed line
  const recent = bars.slice(-30);
  const closes = recent.map((b) => b.close);
  const mn = closes.length ? Math.min(...closes, prevClose || closes[0]) : 0;
  const mx = closes.length ? Math.max(...closes, prevClose || closes[0]) : 100;
  const yOf = (v: number) => 70 - ((v - mn) / Math.max(1e-6, mx - mn)) * 60;
  const polyPoints = recent
    .map((b, i) => `${((i / Math.max(1, recent.length - 1)) * 240).toFixed(1)},${yOf(b.close).toFixed(1)}`)
    .join(' ');
  const refY = prevClose > 0 ? yOf(prevClose) : 40;

  const outerTicks = tickTape.filter((t) => t.side === 'outer').length;
  const innerTicks = tickTape.filter((t) => t.side === 'inner').length;
  const totalSideTicks = outerTicks + innerTicks;
  const outerPct = totalSideTicks > 0 ? Number(((outerTicks / totalSideTicks) * 100).toFixed(1)) : 50.0;
  const innerPct = Number((100 - outerPct).toFixed(1));
  const latestTickTime = tickTape[0]?.timeStr || new Date().toTimeString().slice(0, 8);

  return (
    <>
      {/* Left-Bottom Card (rightCard1): Intraday Trend OR 20-Day Credit Dual-Axis Chart */}
      <div
        style={{ fontSize: `${font1Pct}%` }}
        className="bg-terminal-panel border border-terminal-border rounded-xl p-2 flex flex-col gap-1 min-h-0 overflow-hidden shadow-xl"
      >
        <div className="flex items-center justify-between gap-1 border-b border-terminal-border pb-1 text-[11px] shrink-0">
          <span className="font-bold text-white truncate">
            <span className="text-amber-400 mr-1">●</span>
            {isInstMode ? '信用交易 (融資/融券)' : `${currentSymbol} 即時走勢`}
          </span>
          <span className="inline-flex items-center rounded border border-terminal-border bg-[#0b0e14] overflow-hidden text-[9.5px] font-mono shrink-0">
            <button onClick={() => setFont1Pct((p) => Math.max(85, p - 5))} className="px-1 py-0 text-slate-300 hover:bg-slate-800">－</button>
            <span className="px-1 text-amber-300 border-x border-terminal-border">{font1Pct}%</span>
            <button onClick={() => setFont1Pct((p) => Math.min(120, p + 5))} className="px-1 py-0 text-slate-300 hover:bg-slate-800">＋</button>
          </span>
        </div>

        {isInstMode ? (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <CreditDualChart chips={chips} />
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-1">
            <div className="flex-1 min-h-[85px] bg-[#090d14] border border-terminal-border rounded-lg overflow-hidden flex items-center justify-center relative">
              {polyPoints ? (
                <svg viewBox="0 0 240 80" preserveAspectRatio="none" className="w-full h-full">
                  <line x1="0" y1={refY} x2="240" y2={refY} stroke="#475569" strokeDasharray="3 3" strokeWidth="0.9" />
                  <polyline fill="none" stroke={diff >= 0 ? '#ef4444' : '#10b981'} strokeWidth="1.6" points={polyPoints} />
                </svg>
              ) : (
                <span className="text-[10px] text-slate-500">尚無盤中即時分時資料</span>
              )}
              <span className="absolute right-1.5 top-1 text-[9.5px] font-mono text-amber-300/90">
                {currentName} · 均 {fmtP(price)}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0">
              <span className="text-terminal-down font-semibold">內 {innerPct.toFixed(1)}%</span>
              <div className="flex-1 h-1.5 rounded overflow-hidden bg-slate-800 flex">
                <div className="bg-emerald-500 h-full" style={{ width: `${innerPct}%` }} />
                <div className="bg-red-500 h-full" style={{ width: `${outerPct}%` }} />
              </div>
              <span className="text-terminal-up font-semibold">外 {outerPct.toFixed(1)}%</span>
            </div>
          </div>
        )}
      </div>

      {/* Right-Bottom Card (rightCard2): 10-Field Quote Grid + 60-Row Tick Tape OR 8-Quarter Profitability */}
      <div
        style={{ fontSize: `${font2Pct}%` }}
        className="bg-terminal-panel border border-terminal-border rounded-xl p-2 flex flex-col gap-1 min-h-0 overflow-hidden shadow-xl"
      >
        <div className="flex items-center justify-between gap-1 border-b border-terminal-border pb-1 text-[11px] shrink-0">
          <span className="font-bold text-white truncate">
            <span className="text-sky-400 mr-1">●</span>
            {isInstMode ? '獲利能力三率 (近8季)' : '即時明細 & 內外盤'}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {!isInstMode && <span className="text-[9.5px] font-mono text-slate-400">{latestTickTime}</span>}
            <span className="inline-flex items-center rounded border border-terminal-border bg-[#0b0e14] overflow-hidden text-[9.5px] font-mono">
              <button onClick={() => setFont2Pct((p) => Math.max(85, p - 5))} className="px-1 py-0 text-slate-300 hover:bg-slate-800">－</button>
              <span className="px-1 text-amber-300 border-x border-terminal-border">{font2Pct}%</span>
              <button onClick={() => setFont2Pct((p) => Math.min(120, p + 5))} className="px-1 py-0 text-slate-300 hover:bg-slate-800">＋</button>
            </span>
          </div>
        </div>

        {isInstMode ? (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5">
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
          <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-hidden">
            {/* Exact 2-column 10-field compact quote summary matching original v1 Screenshot 2! */}
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-0.5 text-[10px] font-mono tabular-nums bg-terminal-bg/85 rounded-lg px-2 py-1 border border-terminal-border shrink-0">
              <div className="flex justify-between"><span className="text-terminal-muted">成交</span><span className={diff >= 0 ? 'text-terminal-up font-bold' : 'text-terminal-down font-bold'}>{fmtP(price)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">漲跌</span><span className={diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{diff >= 0 ? `▲+${diff.toFixed(dec)}` : `▼${diff.toFixed(dec)}`}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">漲幅</span><span className={diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{diffPct >= 0 ? `+${diffPct.toFixed(2)}%` : `${diffPct.toFixed(2)}%`}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">均價</span><span className="text-slate-300">{fmtP(price)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">最高</span><span className="text-terminal-up">{fmtP(live?.high ?? lastBar?.high)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">最低</span><span className="text-terminal-down">{fmtP(live?.low ?? lastBar?.low)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">開盤</span><span className="text-slate-200">{fmtP(live?.open ?? lastBar?.open)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">昨收</span><span className="text-slate-200">{fmtP(prevClose)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">買價</span><span className="text-terminal-up">{fmtP(live?.bidPrice)}</span></div>
              <div className="flex justify-between"><span className="text-terminal-muted">賣價</span><span className="text-terminal-down">{fmtP(live?.askPrice)}</span></div>
            </div>

            {/* 4-column Tick Tape: 時間 | 成交 | 漲跌 | 總量 */}
            <div className="flex-1 min-h-0 flex flex-col bg-terminal-bg/85 border border-terminal-border rounded-lg overflow-hidden">
              <div className="grid grid-cols-4 text-[9.5px] font-mono text-terminal-muted border-b border-terminal-border px-1.5 py-0.5 shrink-0">
                <span>時間</span>
                <span className="text-right">成交</span>
                <span className="text-right">漲跌</span>
                <span className="text-right">總量</span>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-1.5 py-0.5 text-[10px] font-mono tabular-nums divide-y divide-terminal-border/25">
                {tickTape.length === 0 ? (
                  <div className="text-slate-500 text-center py-2 text-[9.5px]">等待主通道成交 Tick...</div>
                ) : (
                  tickTape.map((t, idx) => (
                    <div key={`${t.ts}-${idx}`} className="grid grid-cols-4 py-0.5">
                      <span className="text-slate-400">{t.timeStr}</span>
                      <span className={`text-right ${t.side === 'outer' ? 'text-terminal-up' : t.side === 'inner' ? 'text-terminal-down' : 'text-white'}`}>
                        {t.price.toFixed(dec)}
                      </span>
                      <span className={`text-right ${t.diff >= 0 ? 'text-terminal-up' : 'text-terminal-down'}`}>
                        {t.diff >= 0 ? `+${t.diff.toFixed(1)}` : t.diff.toFixed(1)}
                      </span>
                      <span className="text-right text-slate-300">{Math.round(t.volume).toLocaleString()}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
