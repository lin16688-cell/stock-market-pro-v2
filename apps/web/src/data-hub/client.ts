import { canonicalDataBus } from './bus';
import { CanonicalEnvelope } from './schemas';

export interface BarItem {
  symbol: string;
  market: string;
  timeframe: string;
  ts: number;
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount?: number | null;
  adjOpen?: number | null;
  adjHigh?: number | null;
  adjLow?: number | null;
  adjClose?: number | null;
}

export interface ChipItem {
  tradeDate: string;
  foreignNet: number;
  trustNet: number;
  dealerNet: number;
  marginBal: number;
  marginChg: number;
  shortBal: number;
  shortChg: number;
  marginLimit: number;
}

export interface FundamentalItem {
  quarter: string;
  grossMargin: number | null;
  opMargin: number | null;
  netMargin: number | null;
  pe: number | null;
  pb: number | null;
  yieldRate: number | null;
}

export interface SymbolBarsResponse {
  symbol: string;
  market: string;
  timeframe: string;
  adj: boolean;
  count: number;
  bars: BarItem[];
  chips: ChipItem[];
  fundamentals: FundamentalItem[];
  latestQuote: CanonicalEnvelope | null;
  indicators?: Record<string, any>;
  aiDiagnosis?: {
    aiScore: number;
    signal: 'buy' | 'sell' | 'neutral';
    changePct: number;
    bullCount: number;
    bearCount: number;
    bullReasons: string[];
    bearReasons: string[];
    bestAutoMa: Record<string, any>;
    towerState: number;
    rsMacdConds: number[];
  };
}

export interface SymbolDirEntry {
  symbol: string;
  name: string;
  market: string;
  sector: string;
  enName: string;
}

export interface HealthReport {
  status: string;
  version: string;
  server_time: string;
  architecture: string;
  active_clients: number;
  indicator_plugins: string[];
  warehouse: { dailyBars: number; symbolsWithBars: number; directorySymbols: number };
  gateway: {
    seq: number;
    trackedSymbols: number;
    acceptedCount: number;
    rejectionCount: number;
    recentRejections: Array<{
      rejectedAt: number;
      gate: string;
      source: string;
      symbol: string;
      reasonCode: string;
      detail: string;
    }>;
  };
}

export type ConnectionState = 'connecting' | 'ws_live' | 'degraded' | 'offline';

/**
 * The ONLY network module in apps/web.
 * Connects to the single multiplexed /api/v2/ws/hub channel and routes EVERY incoming message
 * through Gate 2 (canonicalDataBus.ingestRaw) before any UI widget can ever see it.
 */
export class MainChannelClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private retryDelayMs = 1000;
  private stateListeners = new Set<(state: ConnectionState) => void>();
  private state: ConnectionState = 'offline';
  private pendingBatch: CanonicalEnvelope[] = [];
  private rafScheduled = false;
  private batchListeners = new Set<(batch: CanonicalEnvelope[]) => void>();
  private resolvedBaseUrl = '';
  private offlineSnapshot: Record<string, any> | null = null;

  constructor(private readonly initialBaseUrl = '') {
    this.resolvedBaseUrl = initialBaseUrl;
    canonicalDataBus.onSequenceGap(() => {
      void this.resyncSnapshot();
    });
  }

  /**
   * Auto-detect API endpoint when opened from GitHub Pages (*.github.io):
   * Priority: ?api=... query -> saved custom Cloudflare domain -> local 8765 -> local 8766 -> offline snapshot.
   */
  async resolveEndpoint(): Promise<void> {
    if (this.initialBaseUrl) {
      this.resolvedBaseUrl = this.initialBaseUrl.replace(/\/+$/, '');
      return;
    }
    if (!window.location.hostname.endsWith('github.io')) {
      this.resolvedBaseUrl = '';
      return;
    }

    const candidates: string[] = [];
    try {
      const qApi = new URLSearchParams(window.location.search).get('api');
      if (qApi) {
        const clean = qApi.replace(/\/+$/, '');
        localStorage.setItem('smp_v2_api_url', clean);
        candidates.push(clean);
      }
      const saved = localStorage.getItem('smp_v2_api_url');
      if (saved && !candidates.includes(saved)) candidates.push(saved);
    } catch {
      // ignore storage errors
    }
    candidates.push('http://127.0.0.1:8765', 'http://127.0.0.1:8766');

    for (const url of candidates) {
      try {
        const ctrl = new AbortController();
        const tid = window.setTimeout(() => ctrl.abort(), 900);
        const r = await fetch(`${url}/api/v2/health`, { signal: ctrl.signal, cache: 'no-store' });
        window.clearTimeout(tid);
        if (r.ok) {
          this.resolvedBaseUrl = url;
          return;
        }
      } catch {
        // try next candidate
      }
    }

    // No local/tunnel API reachable -> load static real-data snapshot bundled with GitHub Pages
    this.resolvedBaseUrl = '';
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}snapshot/bootstrap.json`, { cache: 'no-store' });
      if (r.ok) {
        this.offlineSnapshot = await r.json();
      }
    } catch {
      this.offlineSnapshot = null;
    }
  }

  isOfflinePagesMode(): boolean {
    return window.location.hostname.endsWith('github.io') && !this.resolvedBaseUrl;
  }

  private apiUrl(path: string): string {
    return `${this.resolvedBaseUrl}${path}`;
  }

  private wsUrl(path: string): string {
    if (this.resolvedBaseUrl) {
      return this.resolvedBaseUrl.replace(/^http/i, 'ws') + path;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${path}`;
  }

  private setState(next: ConnectionState): void {
    this.state = next;
    this.stateListeners.forEach((fn) => fn(next));
  }

  getConnectionState(): ConnectionState {
    return this.state;
  }

  onConnectionChange(fn: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(fn);
    fn(this.state);
    return () => this.stateListeners.delete(fn);
  }

  /** Subscribe to 60FPS rAF-coalesced audited envelopes emitted from Gate 2. */
  onAuditedBatch(fn: (batch: CanonicalEnvelope[]) => void): () => void {
    this.batchListeners.add(fn);
    return () => this.batchListeners.delete(fn);
  }

  connect(): void {
    if (this.isOfflinePagesMode()) {
      this.setState('offline');
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.setState('connecting');
    try {
      const ws = new WebSocket(this.wsUrl('/api/v2/ws/hub'));
      this.ws = ws;

      ws.onopen = () => {
        this.retryDelayMs = 1000;
        this.setState('ws_live');
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg && msg.type === 'WELCOME' && msg.snapshot) {
            Object.values(msg.snapshot).forEach((env) => this.handleAuditedIngest(env));
            return;
          }
          if (msg && msg.channel && msg.symbol) {
            this.handleAuditedIngest(msg);
          }
        } catch {
          // Malformed JSON ignored safely
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.setState('degraded');
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.setState('offline');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.retryDelayMs = Math.min(15000, this.retryDelayMs * 1.5);
      this.connect();
    }, this.retryDelayMs);
  }

  subscribeSymbol(symbol: string, market = 'tse'): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: 'SUBSCRIBE', channel: 'quote', symbol, market }));
    }
  }

  private handleAuditedIngest(raw: unknown): void {
    const ok = canonicalDataBus.ingestRaw(raw);
    if (!ok) return;
    this.pendingBatch.push(raw as CanonicalEnvelope);
    if (!this.rafScheduled) {
      this.rafScheduled = true;
      requestAnimationFrame(() => {
        this.rafScheduled = false;
        const batch = this.pendingBatch;
        this.pendingBatch = [];
        if (batch.length > 0) {
          this.batchListeners.forEach((fn) => fn(batch));
        }
      });
    }
  }

  async resyncSnapshot(): Promise<void> {
    if (this.isOfflinePagesMode()) {
      const quotes = this.offlineSnapshot?.quotes || {};
      Object.values(quotes).forEach((env) => this.handleAuditedIngest(env));
      return;
    }
    try {
      const r = await fetch(this.apiUrl('/api/v2/quotes/snapshot'), { credentials: 'include' });
      if (!r.ok) return;
      const data = await r.json();
      Object.values(data.quotes || {}).forEach((env) => this.handleAuditedIngest(env));
    } catch {
      // Ignore transient network errors
    }
  }

  async fetchHealth(): Promise<HealthReport | null> {
    if (this.isOfflinePagesMode() && this.offlineSnapshot) {
      return this.offlineSnapshot.health as HealthReport;
    }
    try {
      const r = await fetch(this.apiUrl('/api/v2/health'), { credentials: 'include' });
      return r.ok ? ((await r.json()) as HealthReport) : null;
    } catch {
      return null;
    }
  }

  async searchSymbols(q = '', limit = 50): Promise<SymbolDirEntry[]> {
    if (this.isOfflinePagesMode() && this.offlineSnapshot) {
      const all = (this.offlineSnapshot.symbols || []) as SymbolDirEntry[];
      const up = q.trim().toUpperCase();
      return (up ? all.filter((s) => s.symbol.includes(up) || s.name.toUpperCase().includes(up)) : all).slice(0, limit);
    }
    const r = await fetch(
      this.apiUrl(`/api/v2/symbols?q=${encodeURIComponent(q)}&limit=${limit}`),
      { credentials: 'include' },
    );
    if (!r.ok) return [];
    const data = await r.json();
    return (data.items || []) as SymbolDirEntry[];
  }

  async fetchSymbolBars(code: string, tf = '1D', adj = true, limit = 300): Promise<SymbolBarsResponse> {
    if (this.isOfflinePagesMode() && this.offlineSnapshot) {
      const sym = code.trim().toUpperCase();
      const entry = this.offlineSnapshot.bySymbol?.[sym] || this.offlineSnapshot.bySymbol?.['2330'];
      if (!entry) throw new Error(`離線快照尚未包含 ${sym}（啟動本機 v2 即可查詢全市場）`);
      return entry as SymbolBarsResponse;
    }
    const r = await fetch(
      this.apiUrl(
        `/api/v2/symbols/${encodeURIComponent(code)}/bars?tf=${encodeURIComponent(tf)}&adj=${adj}&limit=${limit}`,
      ),
      { credentials: 'include' },
    );
    if (!r.ok) {
      throw new Error(`無法載入 ${code} 歷史資料 (${r.status})`);
    }
    return (await r.json()) as SymbolBarsResponse;
  }

  async fetchXqGroups(): Promise<{ ok: boolean; groups: Array<{ index: number; name: string; count: number; symbols: Array<{ symbol: string; name: string }> }> }> {
    if (this.isOfflinePagesMode()) return { ok: true, groups: [] };
    const r = await fetch(this.apiUrl('/api/v2/market/xq-groups'), { credentials: 'include' });
    if (!r.ok) return { ok: false, groups: [] };
    return await r.json();
  }

  async runScreener(payload: {
    mode: 'ai_buy' | 'ai_sell' | 'all';
    sensitivity: 'strict' | 'normal' | 'loose';
    backtestDate?: string | null;
    adj?: boolean;
  }): Promise<any> {
    if (this.isOfflinePagesMode() && this.offlineSnapshot?.screener) {
      return this.offlineSnapshot.screener;
    }
    const r = await fetch(this.apiUrl('/api/v2/screener/run'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) throw new Error(`選股失敗 (${r.status})`);
    return await r.json();
  }

  async fetchWatchlist(): Promise<Array<{ symbol: string; market: string; name: string }>> {
    if (this.isOfflinePagesMode()) return this.offlineSnapshot?.watchlist || [];
    const r = await fetch(this.apiUrl('/api/v2/watchlist'), { credentials: 'include' });
    if (!r.ok) return [];
    const data = await r.json();
    return data.items || [];
  }

  async saveWatchlist(items: Array<{ symbol: string; market: string; name: string }>): Promise<void> {
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/watchlist'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
  }

  async fetchDrawings(symbol: string, tf: string): Promise<Array<{ id: string; toolType: string; payload: any }>> {
    if (this.isOfflinePagesMode()) return [];
    const r = await fetch(
      this.apiUrl(`/api/v2/drawings/${encodeURIComponent(symbol)}?tf=${encodeURIComponent(tf)}`),
      { credentials: 'include' },
    );
    if (!r.ok) return [];
    const data = await r.json();
    return data.items || [];
  }

  async saveDrawing(drawing: { id: string; symbol: string; timeframe: string; toolType: string; payload: any }): Promise<void> {
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/drawings'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(drawing),
    });
  }

  async deleteDrawing(id: string): Promise<void> {
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl(`/api/v2/drawings/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      credentials: 'include',
    });
  }

  async saveScopedSettings(scope: 'global' | 'desktop_layout' | 'mobile_layout', entries: Record<string, unknown>): Promise<void> {
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/settings'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, entries }),
    });
  }

  async fetchScopedSettings(): Promise<{ updatedAt: number; scopes: Record<string, Record<string, any>> }> {
    if (this.isOfflinePagesMode()) return { updatedAt: 0, scopes: {} };
    const r = await fetch(this.apiUrl('/api/v2/settings'), { credentials: 'include' });
    if (!r.ok) return { updatedAt: 0, scopes: {} };
    return await r.json();
  }

  async fetchGlobalQuotes(cat = 'global_stocks'): Promise<any> {
    if (this.isOfflinePagesMode()) return this.offlineSnapshot?.globalQuotes || { categories: {}, items: [] };
    const r = await fetch(this.apiUrl(`/api/v2/market/global?cat=${encodeURIComponent(cat)}`), {
      credentials: 'include',
    });
    if (!r.ok) return { categories: {}, items: [] };
    return await r.json();
  }

  async fetchSpecialRankings(tab = 'byVol'): Promise<any> {
    if (this.isOfflinePagesMode()) return this.offlineSnapshot?.specialRankings || { tab, tabs: [], items: [] };
    const r = await fetch(this.apiUrl(`/api/v2/market/special?tab=${encodeURIComponent(tab)}`), {
      credentials: 'include',
    });
    if (!r.ok) return { tab, tabs: [], items: [] };
    return await r.json();
  }

  async runInvestmentReport(adj = true): Promise<any> {
    if (this.isOfflinePagesMode() && this.offlineSnapshot?.investmentReport) {
      return this.offlineSnapshot.investmentReport;
    }
    const r = await fetch(this.apiUrl(`/api/v2/screener/report?adj=${adj}`), {
      method: 'POST',
      credentials: 'include',
    });
    if (!r.ok) throw new Error(`投資報告生成失敗 (${r.status})`);
    return await r.json();
  }

  async fetchBacktests(): Promise<Array<any>> {
    if (this.isOfflinePagesMode()) return [];
    const r = await fetch(this.apiUrl('/api/v2/screener/backtests'), { credentials: 'include' });
    if (!r.ok) return [];
    const data = await r.json();
    return data.records || [];
  }

  async deleteBacktest(id: string): Promise<void> {
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl(`/api/v2/screener/backtests/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      credentials: 'include',
    });
  }

  async computeCustomIndicators(symbol: string, paramsById: Record<string, Record<string, any>>, adj = true): Promise<any> {
    if (this.isOfflinePagesMode()) return null;
    const r = await fetch(this.apiUrl('/api/v2/indicators/compute'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, paramsById, adj, limit: 300 }),
    });
    if (!r.ok) return null;
    return await r.json();
  }

  async clearBackendRejections(): Promise<void> {
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/gateway/clear-rejections'), {
      method: 'POST',
      credentials: 'include',
    });
  }
}

export const mainChannelClient = new MainChannelClient();
