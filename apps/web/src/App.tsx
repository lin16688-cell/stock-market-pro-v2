import { CSSProperties, useEffect } from 'react';
import { FinancialChart } from './chart/FinancialChart';
import { DataAuditDrawer } from './components/DataAuditDrawer';
import { PanelErrorBoundary } from './components/PanelErrorBoundary';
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
    investReportExpanded,
    setLayoutPreset,
    setLeftWidthPct,
    setFontScalePct,
    resetLayoutDefaults,
  } = useDashboardStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const isSwapped = layoutPreset === 'swapped';
  const isGrid2x2 = layoutPreset === 'grid2x2';

  return (
    <div
      className="min-h-screen bg-terminal-bg text-terminal-text flex flex-col"
      style={{ fontSize: `${fontScalePct}%`, '--desktop-left-width': `${leftWidthPct}%` } as CSSProperties}
    >
      <PanelErrorBoundary panelName="頂部行情列">
        <TopHeader />
      </PanelErrorBoundary>

      {/* Unlockable Free-Layout & Font Scale Control Bar (persisted per desktop/mobile scope) */}
      {!layoutLocked && (
        <div className="bg-amber-500/10 border-b border-amber-500/30 px-3 py-1.5 text-xs flex flex-wrap items-center gap-3">
          <span className="font-semibold text-amber-300">🔓 版面與字體編輯模式（自動分裝置存檔）</span>
          <div className="flex flex-wrap items-center gap-1">
            {([
              ['classic', '經典雙欄'],
              ['wide_chart', '寬圖模式'],
              ['grid2x2', '田字 2×2'],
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
              min={48}
              max={78}
              step={0.5}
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

      <main
        className={`flex-1 max-w-[1920px] w-full mx-auto p-2.5 gap-2.5 ${
          isGrid2x2 ? 'grid grid-cols-1 lg:grid-cols-2' : 'flex flex-col lg:flex-row'
        }`}
      >
        <div
          className={`flex flex-col min-w-0 ${
            isGrid2x2 ? '' : `desktop-split-left ${isSwapped ? 'lg:order-2' : 'lg:order-1'}`
          }`}
        >
          <PanelErrorBoundary panelName="主圖與技術指標引擎">
            <FinancialChart />
          </PanelErrorBoundary>
        </div>
        <aside
          className={`flex flex-col gap-2.5 min-w-0 flex-1 ${
            isGrid2x2 ? '' : isSwapped ? 'lg:order-1' : 'lg:order-2'
          }`}
        >
          <PanelErrorBoundary panelName="右側主卡片">
            <RightMainCard />
          </PanelErrorBoundary>
          {!investReportExpanded && (
            <PanelErrorBoundary panelName="右側即時與籌碼卡片">
              <RightLowerCards />
            </PanelErrorBoundary>
          )}
        </aside>
      </main>
      <PanelErrorBoundary panelName="資料審核抽屜">
        <DataAuditDrawer />
      </PanelErrorBoundary>
    </div>
  );
}
