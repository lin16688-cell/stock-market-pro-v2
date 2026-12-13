# Cloudflare Worker 免費邊緣代理（無 XQ 主機時的備援層 2）

此 Worker 為**可選加掛**（免費方案每日 10 萬次請求），用途是在家裡電腦與 XQ 完全關機時，讓手機／平板上的 GitHub Pages 也能安全抓取被瀏覽器 CORS 限制的 **Yahoo Finance v8 分 K／國際期貨／原物料** 與 **TWSE OpenAPI JSON**。

## 部署步驟（3 步完成）
1. 安裝並登入 Wrangler：`npx wrangler login`
2. 進入本資料夾執行：`npx wrangler deploy`
3. 取得 Worker 網址（例如 `https://stock-market-pro-v2-edge-proxy.<your-sub>.workers.dev`），在儀表板網址加上 `?worker=<你的Worker網址>` 或在頂部連線設定填入即可自動記憶並啟用。
