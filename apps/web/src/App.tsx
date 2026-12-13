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
      className="desktop-100vh-shell min-h-screen bg-terminal-bg text-terminal-text flex flex-col"
      style={{ fontSize: `${fontScalePct}%`, '--desktop-left-width': `${leftWidthPct}%` } as CSSProperties}
    >
      <PanelErrorBoundary panelName="頂部行情列">
        <TopHeader />
      </PanelErrorBoundary>

      {/* Main 100vh Workspace: Left Main Chart (~67.5%) + Right Stack (Top Quote Table ~67% + Bottom 2 Side-by-Side Cards ~33%) */}
      <main
        className={`flex-1 min-h-0 max-w-[1920px] w-full mx-auto p-1.5 lg:p-2 gap-2 ${
          isGrid2x2 ? 'grid grid-cols-1 lg:grid-cols-2' : 'flex flex-col lg:flex-row'
        }`}
      >
        <div
          className={`flex flex-col min-w-0 min-h-0 ${
            isGrid2x2 ? '' : `desktop-split-left ${isSwapped ? 'lg:order-2' : 'lg:order-1'}`
          }`}
        >
          <PanelErrorBoundary panelName="主圖與技術指標引擎">
            <FinancialChart />
          </PanelErrorBoundary>
        </div>

        <aside
          className={`flex flex-col gap-2 min-w-0 min-h-0 flex-1 ${
            isGrid2x2 ? '' : isSwapped ? 'lg:order-1' : 'lg:order-2'
          }`}
        >
          {/* Top Right Card (~66% height, expands to 100% in Investment Report mode) */}
          <div className={investReportExpanded ? 'flex-1 min-h-0 flex flex-col' : 'flex-[2.05] min-h-0 flex flex-col'}>
            <PanelErrorBoundary panelName="右側主卡片">
              <RightMainCard />
            </PanelErrorBoundary>
          </div>

          {/* Bottom Two Cards SIDE-BY-SIDE (exact match to original v1 rightCard1 + rightCard2 layout) */}
          {!investReportExpanded && (
            <div className="flex-[1] min-h-[205px] grid grid-cols-1 sm:grid-cols-2 gap-2">
              <PanelErrorBoundary panelName="右側即時與籌碼卡片">
                <RightLowerCards />
              </PanelErrorBoundary>
            </div>
          )}
        </aside>
      </main>

      {/* Floating Bottom Layout Edit Banner (100% matching original v1 #layoutEditBanner) */}
      {!layoutLocked && (
        <div className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-[90] max-w-[calc(100vw-24px)] flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/95 backdrop-blur-md border border-amber-400/70 shadow-2xl text-[11px] text-amber-200">
          <span className="font-bold text-amber-300">🔓 版面調整</span>
          <span className="inline-flex items-center rounded border border-sky-500/50 bg-[#0b0e14]/90 overflow-hidden">
            {([
              ['classic', '預設版面'],
              ['wide_chart', '寬圖'],
              ['grid2x2', '田 2×2'],
              ['swapped', '⇄ 左右對調'],
            ] as const).map(([preset, label]) => (
              <button
                key={preset}
                onClick={() => setLayoutPreset(preset)}
                className={`px-2 py-0.5 cursor-pointer ${
                  layoutPreset === preset ? 'bg-amber-500/25 text-amber-200 font-semibold' : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </span>
          <label className="flex items-center gap-1.5 text-[10px]">
            <span className="text-slate-300">主圖寬 {leftWidthPct}%</span>
            <input
              type="range"
              min={48}
              max={78}
              step={0.5}
              value={leftWidthPct}
              onChange={(e) => setLeftWidthPct(Number(e.target.value))}
              className="w-20 accent-amber-400"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[10px]">
            <span className="text-slate-300">全區字 {fontScalePct}%</span>
            <input
              type="range"
              min={85}
              max={130}
              value={fontScalePct}
              onChange={(e) => setFontScalePct(Number(e.target.value))}
              className="w-20 accent-emerald-400"
            />
          </label>
          <button
            onClick={resetLayoutDefaults}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/50 text-[10px]"
          >
            ↺ 還原圖框與字體
          </button>
        </div>
      )}

      <PanelErrorBoundary panelName="資料審核抽屜">
        <DataAuditDrawer />
      </PanelErrorBoundary>
    </div>
  );
}
