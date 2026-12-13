# Cloudflare Named Tunnel + Cloudflare Access 設定指南（固定個人網域、零 Git 污染）

本指南取代舊版 `start_tunnel_and_sync.py` 隨機網址與自動推 Git 的作法，設定完成後手機端永遠使用同一固定網址且受 Cloudflare Access 登入保護。

## 設定步驟（僅需操作一次）

1. **安裝 `cloudflared`**（以 PowerShell 執行）：
   ```powershell
   winget install --id Cloudflare.cloudflared -e
   ```
2. **登入並建立固定 Named Tunnel**：
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create stock-dashboard-v2
   ```
3. **綁定您的個人網域 DNS**：
   ```powershell
   cloudflared tunnel route dns stock-dashboard-v2 stock.your-domain.com
   ```
4. **建立 `C:\Users\<帳號>\.cloudflared\config.yml`**（參考本目錄 `config.example.yml`），將 `stock.your-domain.com` 指向 `http://127.0.0.1:8765`。
5. **在 Cloudflare Zero Trust 後台建立 Access 政策**：
   - 進入 **Zero Trust → Access → Applications → Add an application → Self-hosted**。
   - 填寫網域 `stock.your-domain.com`，Policy 設為僅允許您的 Email（可用一次性驗證碼 OTP 或 Google 登入）。
   - 將產生的 **Application Audience (AUD) Tag** 與 **Team Domain** 填入專案根目錄 `.env`（參考 `.env.example`）。
6. **啟動服務**：
   ```powershell
   # 1. 免提權啟動 v2 API + XQ DDE 代理
   .\infra\scripts\start_v2.ps1

   # 2. 啟動固定通道（或安裝為 Windows 背景服務）
   cloudflared tunnel run stock-dashboard-v2
   ```
