import { DEFAULT_RUNTIME_CONFIG, readSavedApiUrl, readSavedWorkerUrl, saveApiUrl, saveWorkerUrl } from '@/config/runtimeConfig';
import { quantWorkerClient } from '@/quant/quantClient';
import { canonicalDataBus } from './bus';
import { fetchCnyesLiveEnvelopes, fetchFinMindDailyBars, fetchWorkerYahooBars } from './directProviders';
import { getCachedBars, OFFLINE_KEYS, readJsonStorage, setCachedBars, writeJsonStorage } from './offlineStore';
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
  dataOrigin?: 'xq_api' | 'static_snapshot' | 'finmind_direct' | 'worker_yahoo' | 'indexeddb_cache';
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

export type ConnectionState = 'connecting' | 'ws_live' | 'browser_direct' | 'degraded' | 'offline';

interface SnapshotManifest {
  version: number;
  generatedAt: string;
  source: string;
  directoryCount: number;
  barSymbolCount: number;
  barFiles: Record<string, string>;
}

/**
 * The ONLY network module in apps/web.
 * - When XQ local host / Named Tunnel is reachable: uses single multiplexed /api/v2/ws/hub + REST.
 * - When XQ host is OFF (phone / tablet / other PC): seamlessly switches to Split Static Snapshot
 *   + IndexedDB SWR cache + Browser-Direct Gate 2 Fallback (FinMind + cnyes + optional CF Worker)
 *   + Off-main-thread Pure TS 15-Indicator Web Worker.
 * - EVERY inbound quote passes Gate 2 (canonicalDataBus.ingestRaw) before any UI widget sees it.
 */
export class MainChannelClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private directPollTimer: number | null = null;
  private retryDelayMs = 1000;
  private stateListeners = new Set<(state: ConnectionState) => void>();
  private state: ConnectionState = 'offline';
  private pendingBatch: CanonicalEnvelope[] = [];
  private rafScheduled = false;
  private batchListeners = new Set<(batch: CanonicalEnvelope[]) => void>();
  private resolvedBaseUrl = '';
  private offlineSnapshot: Record<string, any> | null = null;
  private snapshotManifest: SnapshotManifest | null = null;
  private directoryCache: SymbolDirEntry[] = [];
  private activeBarController: AbortController | null = null;
  private watchedDirectSymbols = new Map<string, string>([
    ['TAIEX', 'idx'],
    ['TPEX', 'idx'],
    ['FITXN*1', 'fut'],
    ['2330', 'tse'],
  ]);

  constructor(private readonly initialBaseUrl = '') {
    this.resolvedBaseUrl = initialBaseUrl;
    canonicalDataBus.onSequenceGap(() => {
      void this.resyncSnapshot();
    });
  }

  getResolvedBaseUrl(): string {
    return this.resolvedBaseUrl;
  }

  getWorkerUrl(): string {
    return readSavedWorkerUrl();
  }

  async configureEndpoints(apiUrl: string, workerUrl: string): Promise<void> {
    saveApiUrl(apiUrl);
    saveWorkerUrl(workerUrl);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.stopDirectPolling();
    await this.resolveEndpoint();
    this.connect();
  }

  /**
   * Endpoint auto-discovery:
   * 1. Saved/query ?api=... (personal Cloudflare Named Tunnel or LAN host)
   * 2. Local loopback 127.0.0.1:8765 / 8766
   * 3. Split Static Snapshot + Browser-Direct Taiwan IP Fallback (FinMind + cnyes + optional CF Worker)
   */
  async resolveEndpoint(): Promise<void> {
    if (this.initialBaseUrl) {
      this.resolvedBaseUrl = this.initialBaseUrl.replace(/\/+$/, '');
      return;
    }
    const isStaticHost =
      window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:';

    if (!isStaticHost) {
      this.resolvedBaseUrl = '';
      return;
    }

    const candidates: string[] = [];
    const saved = readSavedApiUrl();
    if (saved) candidates.push(saved);
    candidates.push('http://127.0.0.1:8765', 'http://127.0.0.1:8766');

    for (const url of candidates) {
      try {
        const ctrl = new AbortController();
        const tid = window.setTimeout(() => ctrl.abort(), 850);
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

    // No XQ host reachable -> enter zero-server Browser-Direct + Split Static Snapshot mode
    this.resolvedBaseUrl = '';
    const base = `${import.meta.env.BASE_URL}snapshot/`;
    await Promise.all([
      fetch(`${base}manifest.json`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => {
          this.snapshotManifest = m;
        })
        .catch(() => {
          this.snapshotManifest = null;
        }),
      fetch(`${base}bootstrap.json`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => {
          this.offlineSnapshot = b;
        })
        .catch(() => {
          this.offlineSnapshot = null;
        }),
      fetch(`${base}market_directory.json`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => {
          this.directoryCache = Array.isArray(d) ? d : [];
        })
        .catch(() => {
          this.directoryCache = [];
        }),
    ]);
  }

  isOfflinePagesMode(): boolean {
    return (
      (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:') &&
      !this.resolvedBaseUrl
    );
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

  onAuditedBatch(fn: (batch: CanonicalEnvelope[]) => void): () => void {
    this.batchListeners.add(fn);
    return () => this.batchListeners.delete(fn);
  }

  connect(): void {
    if (this.isOfflinePagesMode()) {
      this.setState('browser_direct');
      this.startDirectPolling();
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

  private startDirectPolling(): void {
    if (this.directPollTimer !== null) return;
    const poll = async () => {
      try {
        const list = Array.from(this.watchedDirectSymbols.entries()).map(([symbol, market]) => ({ symbol, market }));
        const envs = await fetchCnyesLiveEnvelopes(list);
        envs.forEach((env) => this.handleAuditedIngest(env));
      } catch {
        // Silent retry on next interval; static snapshot quotes remain visible
      }
    };
    void poll();
    this.directPollTimer = window.setInterval(() => void poll(), DEFAULT_RUNTIME_CONFIG.livePollIntervalMs);
  }

  private stopDirectPolling(): void {
    if (this.directPollTimer !== null) {
      window.clearInterval(this.directPollTimer);
      this.directPollTimer = null;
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
    const sym = symbol.trim().toUpperCase();
    this.watchedDirectSymbols.set(sym, market);
    if (this.watchedDirectSymbols.size > 20) {
      const firstKey = this.watchedDirectSymbols.keys().next().value;
      if (firstKey && !['TAIEX', 'TPEX', 'FITXN*1'].includes(firstKey)) {
        this.watchedDirectSymbols.delete(firstKey);
      }
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: 'SUBSCRIBE', channel: 'quote', symbol: sym, market }));
    } else if (this.isOfflinePagesMode()) {
      void fetchCnyesLiveEnvelopes([{ symbol: sym, market }])
        .then((envs) => envs.forEach((e) => this.handleAuditedIngest(e)))
        .catch(() => {});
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
    if (this.isOfflinePagesMode()) {
      const all = this.directoryCache.length
        ? this.directoryCache
        : ((this.offlineSnapshot?.symbols || []) as SymbolDirEntry[]);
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

  /**
   * Fast, abort-safe bar loading with IndexedDB SWR + Split Static Snapshot + Browser-Direct FinMind/Worker fallback.
   */
  async fetchSymbolBars(code: string, tf = '1D', adj = true, limit = 300, market = 'tse'): Promise<SymbolBarsResponse> {
    const sym = code.trim().toUpperCase();
    // Cancel any stale in-flight symbol request to eliminate race conditions on fast clicking
    if (this.activeBarController) {
      this.activeBarController.abort();
    }
    const ctrl = new AbortController();
    this.activeBarController = ctrl;

    if (!this.isOfflinePagesMode()) {
      const r = await fetch(
        this.apiUrl(
          `/api/v2/symbols/${encodeURIComponent(sym)}/bars?tf=${encodeURIComponent(tf)}&adj=${adj}&limit=${limit}`,
        ),
        { credentials: 'include', signal: ctrl.signal },
      );
      if (!r.ok) {
        throw new Error(`無法載入 ${sym} 歷史資料 (${r.status})`);
      }
      const data = (await r.json()) as SymbolBarsResponse;
      data.dataOrigin = 'xq_api';
      void setCachedBars(sym, tf, data.bars);
      return data;
    }

    // --- Zero-Server / No-XQ Host Fallback Chain ---
    // 1. Check split static snapshot (instant CDN hit for core/watched stocks captured by XQ host)
    const relBarPath = this.snapshotManifest?.barFiles?.[sym];
    if (tf === '1D' && relBarPath) {
      try {
        const r = await fetch(`${import.meta.env.BASE_URL}snapshot/${relBarPath}`, {
          signal: ctrl.signal,
          cache: 'no-store',
        });
        if (r.ok) {
          const snap = (await r.json()) as SymbolBarsResponse;
          snap.dataOrigin = 'static_snapshot';
          void setCachedBars(sym, tf, snap.bars);
          return snap;
        }
      } catch {
        // fall through to cache/direct
      }
    }

    // 2. Check legacy bundled bootstrap.bySymbol
    const legacyEntry = this.offlineSnapshot?.bySymbol?.[sym];
    if (tf === '1D' && legacyEntry) {
      return { ...legacyEntry, dataOrigin: 'static_snapshot' } as SymbolBarsResponse;
    }

    // 3. Check IndexedDB SWR cache for instant 0ms load on revisited stocks
    const cached = await getCachedBars(sym, tf);
    if (cached && cached.length >= 20) {
      const { indicators, aiDiagnosis } = await quantWorkerClient.compute(cached, { adj });
      return {
        symbol: sym,
        market,
        timeframe: tf,
        adj,
        count: cached.length,
        bars: cached,
        chips: [],
        fundamentals: [],
        latestQuote: null,
        dataOrigin: 'indexeddb_cache',
        indicators,
        aiDiagnosis,
      };
    }

    // 4. Optional Layer 2 Cloudflare Worker (for intraday timeframes or global Yahoo symbols)
    if (tf !== '1D' || market === 'global') {
      const workerBars = await fetchWorkerYahooBars(sym, market, tf, ctrl.signal).catch(() => []);
      if (workerBars.length > 0) {
        void setCachedBars(sym, tf, workerBars);
        const { indicators, aiDiagnosis } = await quantWorkerClient.compute(workerBars, { adj });
        return {
          symbol: sym,
          market,
          timeframe: tf,
          adj,
          count: workerBars.length,
          bars: workerBars,
          chips: [],
          fundamentals: [],
          latestQuote: null,
          dataOrigin: 'worker_yahoo',
          indicators,
          aiDiagnosis,
        };
      }
    }

    // 5. Layer 1 Browser-Direct FinMind public API (works for ANY Taiwan stock on phone/tablet without XQ host!)
    const fmBars = await fetchFinMindDailyBars(sym, market, ctrl.signal).catch(() => []);
    if (fmBars.length > 0) {
      void setCachedBars(sym, '1D', fmBars);
      const { indicators, aiDiagnosis } = await quantWorkerClient.compute(fmBars, { adj });
      return {
        symbol: sym,
        market,
        timeframe: '1D',
        adj,
        count: fmBars.length,
        bars: fmBars,
        chips: [],
        fundamentals: [],
        latestQuote: null,
        dataOrigin: 'finmind_direct',
        indicators,
        aiDiagnosis,
      };
    }

    throw new Error(`無 XQ 主機模式下無法取得 ${sym} (${tf}) 真實行情（分 K 需連線本機或設定 Cloudflare Worker）`);
  }

  async computeIndicatorsOfflineOrApi(
    symbol: string,
    bars: BarItem[],
    paramsById: Record<string, Record<string, any>>,
    adj = true,
  ): Promise<{ indicators: Record<string, any>; aiDiagnosis: any } | null> {
    if (this.isOfflinePagesMode()) {
      const bmaCfg = paramsById.best_auto_ma || {};
      return await quantWorkerClient.compute(bars, {
        adj,
        bestMaOptMode: (bmaCfg.optMode ?? 1) as 0 | 1 | 2,
        bestMaUsePlateau: bmaCfg.usePlateau ?? true,
      });
    }
    const r = await fetch(this.apiUrl('/api/v2/indicators/compute'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, paramsById, adj, limit: 300 }),
    });
    if (!r.ok) return null;
    return await r.json();
  }

  async fetchXqGroups(): Promise<{
    ok: boolean;
    groups: Array<{ index: number; name: string; count: number; symbols: Array<{ symbol: string; name: string }> }>;
  }> {
    if (this.isOfflinePagesMode()) return { ok: true, groups: [] };
    const r = await fetch(this.apiUrl('/api/v2/market/xq-groups'), { credentials: 'include' });
    if (!r.ok) return { ok: false, groups: [] };
    return await r.json();
  }

  async runScreener(payload: {
    mode: 'ai_buy' | 'ai_sell' | 'all' | 'custom';
    sensitivity: 'strict' | 'normal' | 'loose';
    backtestDate?: string | null;
    adj?: boolean;
    conditions?: string[];
    logic?: 'AND' | 'OR';
    excludeEtf?: boolean;
  }): Promise<any> {
    if (this.isOfflinePagesMode() && this.offlineSnapshot?.screener) {
      const base = this.offlineSnapshot.screener;
      let items: Array<any> = [...(base.items || [])];
      if (payload.excludeEtf) items = items.filter((x) => !String(x.symbol).startsWith('00'));
      if (payload.mode === 'ai_buy') items = items.filter((x) => x.signal === 'buy');
      else if (payload.mode === 'ai_sell') items = items.filter((x) => x.signal === 'sell');
      else if (payload.mode === 'custom' && payload.conditions?.length) {
        const wanted = payload.conditions;
        items = items.filter((x) => {
          const tags = new Set<string>(x.matchedConditions || []);
          return payload.logic === 'OR' ? wanted.some((c) => tags.has(c)) : wanted.every((c) => tags.has(c));
        });
      }
      return { ...base, mode: payload.mode, matchedCount: items.length, items };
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
    if (this.isOfflinePagesMode()) {
      return readJsonStorage(OFFLINE_KEYS.watchlist, this.offlineSnapshot?.watchlist || []);
    }
    const r = await fetch(this.apiUrl('/api/v2/watchlist'), { credentials: 'include' });
    if (!r.ok) return [];
    const data = await r.json();
    return data.items || [];
  }

  async saveWatchlist(items: Array<{ symbol: string; market: string; name: string }>): Promise<void> {
    writeJsonStorage(OFFLINE_KEYS.watchlist, items);
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/watchlist'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
  }

  async fetchDrawings(symbol: string, tf: string): Promise<Array<{ id: string; toolType: string; payload: any }>> {
    const key = `${OFFLINE_KEYS.drawingsPrefix}${symbol.toUpperCase()}_${tf}`;
    if (this.isOfflinePagesMode()) {
      return readJsonStorage(key, []);
    }
    const r = await fetch(
      this.apiUrl(`/api/v2/drawings/${encodeURIComponent(symbol)}?tf=${encodeURIComponent(tf)}`),
      { credentials: 'include' },
    );
    if (!r.ok) return readJsonStorage(key, []);
    const data = await r.json();
    return data.items || [];
  }

  async saveDrawing(drawing: { id: string; symbol: string; timeframe: string; toolType: string; payload: any }): Promise<void> {
    const key = `${OFFLINE_KEYS.drawingsPrefix}${drawing.symbol.toUpperCase()}_${drawing.timeframe}`;
    const existing = readJsonStorage<Array<any>>(key, []).filter((d) => d.id !== drawing.id);
    writeJsonStorage(key, [...existing, drawing]);
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/drawings'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(drawing),
    });
  }

  async deleteDrawing(id: string, symbol?: string, timeframe?: string): Promise<void> {
    if (symbol && timeframe) {
      const key = `${OFFLINE_KEYS.drawingsPrefix}${symbol.toUpperCase()}_${timeframe}`;
      const next = readJsonStorage<Array<any>>(key, []).filter((d) => d.id !== id);
      writeJsonStorage(key, next);
    }
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl(`/api/v2/drawings/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      credentials: 'include',
    });
  }

  async saveScopedSettings(scope: 'global' | 'desktop_layout' | 'mobile_layout', entries: Record<string, unknown>): Promise<void> {
    const all = readJsonStorage<Record<string, Record<string, unknown>>>(OFFLINE_KEYS.settings, {});
    all[scope] = { ...(all[scope] || {}), ...entries };
    writeJsonStorage(OFFLINE_KEYS.settings, all);
    if (this.isOfflinePagesMode()) return;
    await fetch(this.apiUrl('/api/v2/settings'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, entries }),
    });
  }

  async fetchScopedSettings(): Promise<{ updatedAt: number; scopes: Record<string, Record<string, any>> }> {
    const local = readJsonStorage<Record<string, Record<string, any>>>(OFFLINE_KEYS.settings, {});
    if (this.isOfflinePagesMode()) return { updatedAt: Date.now(), scopes: local };
    const r = await fetch(this.apiUrl('/api/v2/settings'), { credentials: 'include' });
    if (!r.ok) return { updatedAt: 0, scopes: local };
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
    if (this.isOfflinePagesMode()) return readJsonStorage(OFFLINE_KEYS.backtests, []);
    const r = await fetch(this.apiUrl('/api/v2/screener/backtests'), { credentials: 'include' });
    if (!r.ok) return [];
    const data = await r.json();
    return data.records || [];
  }

  async deleteBacktest(id: string): Promise<void> {
    if (this.isOfflinePagesMode()) {
      const next = readJsonStorage<Array<any>>(OFFLINE_KEYS.backtests, []).filter((r) => r.id !== id);
      writeJsonStorage(OFFLINE_KEYS.backtests, next);
      return;
    }
    await fetch(this.apiUrl(`/api/v2/screener/backtests/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      credentials: 'include',
    });
  }

  async publishStaticSnapshot(pushPagesData = false): Promise<{ ok: boolean; output: string }> {
    if (this.isOfflinePagesMode()) {
      throw new Error('靜態快照發布需於有開本機 XQ 主機時執行');
    }
    const r = await fetch(this.apiUrl('/api/v2/snapshot/publish'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pushPagesData, maxSymbols: 80 }),
    });
    if (!r.ok) throw new Error(`發布快照失敗 (${r.status})`);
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
