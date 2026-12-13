import { useState } from 'react';
import type { ChipItem, FundamentalItem } from '@/data-hub/client';

/** Count consecutive positive/negative net buying streak from latest trading day backwards. */
function calcStreak(values: number[]): number {
  if (!values.length) return 0;
  const last = values[values.length - 1];
  if (last === 0) return 0;
  const sign = last > 0 ? 1 : -1;
  let count = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    if ((sign > 0 && values[i] > 0) || (sign < 0 && values[i] < 0)) count++;
    else break;
  }
  return count * sign;
}

/** 20-Day Institutional Net Buy/Sell Bar Chart + 5/10/20D Sum MA + Streak Cards */
export function InstitutionalChartPanel({ chips }: { chips: ChipItem[] }) {
  const [showF, setShowF] = useState(true);
  const [showT, setShowT] = useState(true);
  const [showD, setShowD] = useState(true);

  const recent = chips.slice(-20);
  const totals = recent.reduce(
    (a, c) => ({ f: a.f + c.foreignNet, t: a.t + c.trustNet, d: a.d + c.dealerNet }),
    { f: 0, t: 0, d: 0 },
  );
  const streakF = calcStreak(chips.map((c) => c.foreignNet));
  const streakT = calcStreak(chips.map((c) => c.trustNet));
  const streakD = calcStreak(chips.map((c) => c.dealerNet));

  const dailyNets = recent.map(
    (c) => (showF ? c.foreignNet : 0) + (showT ? c.trustNet : 0) + (showD ? c.dealerNet : 0),
  );
  const maxAbs = Math.max(1, ...dailyNets.map((v) => Math.abs(v)));

  // 5-day moving average line on selected institutional sum
  const ma5Points = dailyNets
    .map((_, i) => {
      const slice = dailyNets.slice(Math.max(0, i - 4), i + 1);
      const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
      const x = ((i + 0.5) / Math.max(1, dailyNets.length)) * 280;
      const y = 44 - (avg / maxAbs) * 38;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="text-xs font-mono space-y-2">
      <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
        {[
          { label: '外資', val: totals.f, streak: streakF, on: showF, toggle: () => setShowF(!showF) },
          { label: '投信', val: totals.t, streak: streakT, on: showT, toggle: () => setShowT(!showT) },
          { label: '自營', val: totals.d, streak: streakD, on: showD, toggle: () => setShowD(!showD) },
        ].map((item) => (
          <button
            key={item.label}
            onClick={item.toggle}
            className={`rounded p-1 border transition-opacity ${
              item.on ? 'bg-terminal-bg border-terminal-border' : 'bg-terminal-bg/40 border-terminal-border/40 opacity-45'
            }`}
          >
            <div className="text-terminal-muted flex items-center justify-center gap-1">
              <span>20日{item.label}</span>
              {item.streak !== 0 && (
                <span className={item.streak > 0 ? 'text-red-400' : 'text-emerald-400'}>
                  {item.streak > 0 ? `連${item.streak}買` : `連${Math.abs(item.streak)}賣`}
                </span>
              )}
            </div>
            <div className={item.val >= 0 ? 'text-terminal-up font-bold' : 'text-terminal-down font-bold'}>
              {item.val >= 0 ? '+' : ''}
              {Math.round(item.val).toLocaleString()}
            </div>
          </button>
        ))}
      </div>

      {recent.length === 0 ? (
        <div className="text-terminal-muted py-6 text-center">尚無該標的三大法人紀錄</div>
      ) : (
        <>
          <svg viewBox="0 0 280 88" className="w-full h-24 bg-terminal-bg rounded border border-terminal-border/60">
            <line x1="0" y1="44" x2="280" y2="44" stroke="#334155" strokeDasharray="3 2" strokeWidth="0.8" />
            {dailyNets.map((v, i) => {
              const barW = Math.max(4, 260 / recent.length - 3);
              const x = ((i + 0.5) / recent.length) * 280 - barW / 2;
              const hPx = (Math.abs(v) / maxAbs) * 38;
              const y = v >= 0 ? 44 - hPx : 44;
              return (
                <rect
                  key={recent[i].tradeDate}
                  x={x}
                  y={y}
                  width={barW}
                  height={Math.max(1.5, hPx)}
                  fill={v >= 0 ? '#ef4444' : '#10b981'}
                  opacity={0.85}
                >
                  <title>{`${recent[i].tradeDate}: ${Math.round(v).toLocaleString()} 張`}</title>
                </rect>
              );
            })}
            {ma5Points && <polyline fill="none" stroke="#facc15" strokeWidth="1.4" points={ma5Points} />}
          </svg>
          <table className="w-full text-right tabular-nums text-[10px]">
            <thead>
              <tr className="text-terminal-muted border-b border-terminal-border">
                <th className="text-left py-0.5">日期</th>
                <th>外資</th>
                <th>投信</th>
                <th>自營</th>
              </tr>
            </thead>
            <tbody>
              {recent
                .slice(-8)
                .reverse()
                .map((c) => (
                  <tr key={c.tradeDate} className="border-b border-terminal-border/30">
                    <td className="text-left py-0.5 text-terminal-muted">{c.tradeDate.slice(5)}</td>
                    <td className={c.foreignNet >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{c.foreignNet}</td>
                    <td className={c.trustNet >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{c.trustNet}</td>
                    <td className={c.dealerNet >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>{c.dealerNet}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

/** 20-Day Credit Margin Dual-Axis Chart + Utilization / Short-Ratio Progress Bars */
export function CreditDualChart({ chips }: { chips: ChipItem[] }) {
  const recent = chips.slice(-20);
  if (!recent.length) {
    return <div className="text-xs font-mono text-terminal-muted py-4 text-center">尚無信用交易資料</div>;
  }
  const latest = recent[recent.length - 1];
  const utilPct = latest.marginLimit > 0 ? Math.min(100, (latest.marginBal / latest.marginLimit) * 100) : 0;
  const shortRatioPct = latest.marginBal > 0 ? Math.min(100, (latest.shortBal / latest.marginBal) * 100) : 0;

  const mVals = recent.map((c) => c.marginBal);
  const mnM = Math.min(...mVals);
  const mxM = Math.max(...mVals);
  const maxChg = Math.max(1, ...recent.map((c) => Math.abs(c.marginChg)));

  const linePts = recent
    .map((c, i) => {
      const x = ((i + 0.5) / recent.length) * 280;
      const y = 66 - ((c.marginBal - mnM) / Math.max(1, mxM - mnM)) * 54;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-1.5 text-[11px] font-mono">
      <div className="grid grid-cols-2 gap-1.5">
        <div className="bg-terminal-bg rounded p-1.5 border border-terminal-border">
          <div className="flex justify-between text-[10px]">
            <span className="text-terminal-muted">融資餘額</span>
            <span className={latest.marginChg >= 0 ? 'text-terminal-up' : 'text-terminal-down'}>
              {latest.marginChg >= 0 ? '+' : ''}
              {latest.marginChg}
            </span>
          </div>
          <div className="text-amber-300 font-bold">{latest.marginBal.toLocaleString()}</div>
          <div className="h-1 bg-slate-800 rounded mt-1 overflow-hidden">
            <div className="h-full bg-amber-400" style={{ width: `${utilPct}%` }} />
          </div>
        </div>
        <div className="bg-terminal-bg rounded p-1.5 border border-terminal-border">
          <div className="flex justify-between text-[10px]">
            <span className="text-terminal-muted">融券 / 券資比</span>
            <span className="text-sky-300">{shortRatioPct.toFixed(1)}%</span>
          </div>
          <div className="text-sky-300 font-bold">{latest.shortBal.toLocaleString()}</div>
          <div className="h-1 bg-slate-800 rounded mt-1 overflow-hidden">
            <div className="h-full bg-sky-400" style={{ width: `${shortRatioPct}%` }} />
          </div>
        </div>
      </div>

      <svg viewBox="0 0 280 76" className="w-full h-20 bg-terminal-bg rounded border border-terminal-border/60">
        {recent.map((c, i) => {
          const w = Math.max(4, 260 / recent.length - 3);
          const x = ((i + 0.5) / recent.length) * 280 - w / 2;
          const h = (Math.abs(c.marginChg) / maxChg) * 24;
          return (
            <rect
              key={c.tradeDate}
              x={x}
              y={c.marginChg >= 0 ? 50 - h : 50}
              width={w}
              height={Math.max(1.5, h)}
              fill={c.marginChg >= 0 ? 'rgba(239,68,68,0.5)' : 'rgba(16,185,129,0.5)'}
            />
          );
        })}
        <polyline fill="none" stroke="#f59e0b" strokeWidth="1.6" points={linePts} />
      </svg>
    </div>
  );
}

/** 8-Quarter Profitability 3-Margin Line Chart + QoQ % Comparison */
export function MarginsTrendChart({ fundamentals }: { fundamentals: FundamentalItem[] }) {
  const recent = fundamentals.slice(-8);
  if (!recent.length) {
    return <div className="text-terminal-muted py-4 text-center text-xs">尚無季報三率資料</div>;
  }
  const vals: number[] = [];
  recent.forEach((f) => {
    if (f.grossMargin != null) vals.push(f.grossMargin);
    if (f.opMargin != null) vals.push(f.opMargin);
    if (f.netMargin != null) vals.push(f.netMargin);
  });
  const mn = vals.length ? Math.min(...vals) - 2 : 0;
  const mx = vals.length ? Math.max(...vals) + 2 : 100;
  const makePts = (key: 'grossMargin' | 'opMargin' | 'netMargin') =>
    recent
      .map((f, i) => {
        const v = f[key];
        if (v == null) return null;
        const x = ((i + 0.5) / Math.max(1, recent.length)) * 280;
        const y = 64 - ((v - mn) / Math.max(1, mx - mn)) * 54;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean)
      .join(' ');

  const latest = recent[recent.length - 1];
  const prev = recent.length >= 2 ? recent[recent.length - 2] : null;
  const qoq = (a: number | null, b: number | null) =>
    a != null && b != null ? `${a - b >= 0 ? '+' : ''}${(a - b).toFixed(1)}%` : '';

  return (
    <div className="space-y-1.5 text-[11px] font-mono">
      <div className="grid grid-cols-3 gap-1 text-center text-[10px]">
        <div className="bg-terminal-bg rounded p-1 border border-terminal-border">
          <div className="text-terminal-muted">毛利率</div>
          <div className="text-amber-300 font-bold">{latest.grossMargin ?? '--'}%</div>
          <div className="text-[9px] text-slate-400">{qoq(latest.grossMargin, prev?.grossMargin ?? null)}</div>
        </div>
        <div className="bg-terminal-bg rounded p-1 border border-terminal-border">
          <div className="text-terminal-muted">營益率</div>
          <div className="text-sky-300 font-bold">{latest.opMargin ?? '--'}%</div>
          <div className="text-[9px] text-slate-400">{qoq(latest.opMargin, prev?.opMargin ?? null)}</div>
        </div>
        <div className="bg-terminal-bg rounded p-1 border border-terminal-border">
          <div className="text-terminal-muted">淨利率</div>
          <div className="text-emerald-300 font-bold">{latest.netMargin ?? '--'}%</div>
          <div className="text-[9px] text-slate-400">{qoq(latest.netMargin, prev?.netMargin ?? null)}</div>
        </div>
      </div>

      <svg viewBox="0 0 280 72" className="w-full h-20 bg-terminal-bg rounded border border-terminal-border/60">
        <polyline fill="none" stroke="#f59e0b" strokeWidth="1.6" points={makePts('grossMargin')} />
        <polyline fill="none" stroke="#38bdf8" strokeWidth="1.6" points={makePts('opMargin')} />
        <polyline fill="none" stroke="#10b981" strokeWidth="1.6" points={makePts('netMargin')} />
      </svg>
    </div>
  );
}
