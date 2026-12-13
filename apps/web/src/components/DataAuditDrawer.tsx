import { useDashboardStore } from '@/stores/dashboardStore';

/**
 * Dual-Gate Data Quality & Frontend Audit Quarantine Inspector.
 * Visualizes Gate 1 (Backend MarketGateway) + Gate 2 (Frontend Zod/Sanity Auditor) rejections in real time.
 */
export function DataAuditDrawer() {
  const {
    auditDrawerOpen,
    toggleAuditDrawer,
    health,
    quarantine,
    connectionState,
    injectDirtyPacketTest,
    clearAllQuarantine,
  } = useDashboardStore();

  if (!auditDrawerOpen) return null;

  const backendRejects = health?.gateway?.recentRejections ?? [];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex justify-end" onClick={toggleAuditDrawer}>
      <div
        className="w-full max-w-lg bg-terminal-panel border-l border-terminal-border h-full p-4 flex flex-col gap-3 shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-terminal-border pb-2">
          <div>
            <h2 className="text-sm font-bold text-white">🛡 雙閘門資料審核 & 單一主通道監控</h2>
            <p className="text-[11px] font-mono text-terminal-muted">
              Gate 1 (FastAPI MarketGateway) → Single WS Hub → Gate 2 (Frontend Zod + Sanity Guard)
            </p>
          </div>
          <button
            onClick={toggleAuditDrawer}
            className="px-2 py-1 rounded bg-slate-800 border border-terminal-border text-xs text-white"
          >
            關閉
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
          <div className="bg-terminal-bg border border-terminal-border rounded p-2">
            <div className="text-[10px] text-terminal-muted">主通道狀態</div>
            <div className="text-emerald-400 font-bold mt-0.5">{connectionState}</div>
          </div>
          <div className="bg-terminal-bg border border-terminal-border rounded p-2">
            <div className="text-[10px] text-terminal-muted">Gate 1 攔截</div>
            <div className="text-amber-300 font-bold mt-0.5">{health?.gateway?.rejectionCount ?? 0}</div>
          </div>
          <div className="bg-terminal-bg border border-terminal-border rounded p-2">
            <div className="text-[10px] text-terminal-muted">Gate 2 前端隔離</div>
            <div className="text-red-400 font-bold mt-0.5">{quarantine.length}</div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">前端 Gate 2 異常隔離紀錄（Quarantine）</span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void clearAllQuarantine()}
              className="px-2 py-1 rounded bg-slate-800 border border-terminal-border text-terminal-text text-[11px] hover:bg-slate-700"
            >
              清空紀錄
            </button>
            <button
              onClick={injectDirtyPacketTest}
              className="px-2 py-1 rounded bg-red-500/20 border border-red-500/40 text-red-300 text-[11px] hover:bg-red-500/30"
            >
              注入異常測試
            </button>
          </div>
        </div>

        <div className="bg-terminal-bg border border-terminal-border rounded p-2 max-h-60 overflow-y-auto text-[11px] font-mono space-y-1.5">
          {quarantine.length === 0 ? (
            <div className="text-terminal-muted text-center py-4">目前所有進入前端主通道的資料皆 100% 通過審核</div>
          ) : (
            quarantine.map((r, i) => (
              <div key={i} className="border-b border-terminal-border/40 pb-1">
                <div className="flex justify-between text-red-400 font-semibold">
                  <span>[{r.reasonCode}] {r.symbol}</span>
                  <span className="text-terminal-muted">{r.source}</span>
                </div>
                <div className="text-terminal-text">{r.detail}</div>
              </div>
            ))
          )}
        </div>

        <div className="text-xs font-semibold text-white mt-1">中台 Gate 1 審核攔截紀錄</div>
        <div className="bg-terminal-bg border border-terminal-border rounded p-2 max-h-48 overflow-y-auto text-[11px] font-mono space-y-1.5">
          {backendRejects.length === 0 ? (
            <div className="text-terminal-muted text-center py-3">無中台異常攔截紀錄</div>
          ) : (
            backendRejects.map((r, i) => (
              <div key={i} className="border-b border-terminal-border/40 pb-1">
                <div className="flex justify-between text-amber-300">
                  <span>[{r.reasonCode}] {r.symbol}</span>
                  <span>{r.source}</span>
                </div>
                <div className="text-terminal-text">{r.detail}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
