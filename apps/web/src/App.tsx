import { useEffect } from 'react';
import { FinancialChart } from './chart/FinancialChart';
import { DataAuditDrawer } from './components/DataAuditDrawer';
import { RightLowerCards } from './components/RightLowerCards';
import { RightMainCard } from './components/RightMainCard';
import { TopHeader } from './components/TopHeader';
import { useDashboardStore } from './stores/dashboardStore';

export function App() {
  const {
    bootstrap,
    layoutLocked,
    layoutPreset,
    leftWidthPct,
    fontScalePct,
    setLayoutPreset,
    setLeftWidthPct,
    setFontScalePct,
    resetLayoutDefaults,
  } = useDashboardStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const isSwapped = layoutPreset === 'swapped';

  return (
    <div
      className="min-h-screen bg-terminal-bg text-terminal-text flex flex-col"
      style={{ fontSize: `${fontScalePct}%` }}
    >
      <TopHeader />

      {/* Unlockable Free-Layout & Font Scale Control Bar (persisted per desktop/mobile scope in SQLite) */}
      {!layoutLocked && (
        <div className="bg-amber-500/10 border-b border-amber-500/30 px-3 py-1.5 text-xs flex flex-wrap items-center gap-3">
          <span className="font-semibold text-amber-300">🔓 版面與字體編輯模式（自動分裝置存檔）</span>
          <div className="flex items-center gap-1">
            {([
              ['classic', '經典雙欄'],
              ['wide_chart', '寬圖模式'],
              ['swapped', '左右對調'],
            ] as const).map(([preset, label]) => (
              <button
                key={preset}
                onClick={() => setLayoutPreset(preset)}
                className={`px-2 py-0.5 rounded border text-[11px] ${
                  layoutPreset === preset
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                    : 'bg-terminal-panel border-terminal-border text-terminal-text'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px]">
            <span className="text-terminal-muted">主圖寬度 {leftWidthPct}%</span>
            <input
              type="range"
              min={50}
              max={78}
              value={leftWidthPct}
              onChange={(e) => setLeftWidthPct(Number(e.target.value))}
              className="w-24 accent-amber-400"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[11px]">
            <span className="text-terminal-muted">字體縮放 {fontScalePct}%</span>
            <input
              type="range"
              min={85}
              max={130}
              value={fontScalePct}
              onChange={(e) => setFontScalePct(Number(e.target.value))}
              className="w-24 accent-amber-400"
            />
          </label>
          <button
            onClick={resetLayoutDefaults}
            className="ml-auto px-2 py-0.5 rounded bg-slate-800 border border-terminal-border text-white text-[11px]"
          >
            還原預設版面
          </button>
        </div>
      )}

      <main className="flex-1 max-w-[1920px] w-full mx-auto p-2.5 flex flex-col lg:flex-row gap-2.5">
        <div
          className={`flex flex-col min-w-0 ${isSwapped ? 'lg:order-2' : 'lg:order-1'}`}
          style={{ flex: `0 0 ${leftWidthPct}%` }}
        >
          <FinancialChart />
        </div>
        <aside
          className={`flex flex-col gap-2.5 min-w-0 flex-1 ${isSwapped ? 'lg:order-1' : 'lg:order-2'}`}
        >
          <RightMainCard />
          <RightLowerCards />
        </aside>
      </main>
      <DataAuditDrawer />
    </div>
  );
}
