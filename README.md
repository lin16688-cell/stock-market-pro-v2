# 台股專業金融看盤儀表板 v2 (Taiwan Stock Market Pro Dashboard v2)

四層解耦、外掛式擴充、具備雙閘門資料審核與單一多工主通道的現代化台股看盤與量化分析系統。

## 架構分層

- `apps/web`：Vite + TypeScript + React + Zustand + 分層 Canvas 2D 引擎 + `DataHubWorker` 前端審核閘門與唯一主通道
- `apps/api`：FastAPI + Uvicorn 中台 BFF、單一 WebSocket/SSE 多工主通道、Cloudflare Access JWT 驗證
- `apps/desktop-agent`：Windows 免提權 XQ DDEML 代理與 `SymbolList.xml` 監控
- `packages/shared-contracts`：前後端共用市場規則、台股檔位漲跌停引擎與 Canonical Envelope 契約
- `packages/storage`：SQLite WAL（設定／關注／繪圖／回測）＋ DuckDB / Parquet（全市場行情與籌碼倉儲）
- `packages/data-pipeline`：7 大外部資料 Provider 與統一 `MarketGateway`
- `packages/quant-engine`：外掛式量化指標、3K MTF、V44 自動最佳均線與全市場選股核心

## 快速驗證（Phase 0）

```powershell
# Python 測試與靜態檢查
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\python.exe -m ruff check .

# 前端型別檢查、測試與建置
cd apps\web
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
```
