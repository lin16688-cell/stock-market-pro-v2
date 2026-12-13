import { create } from 'zustand';
import { canonicalDataBus } from '@/data-hub/bus';
import {
  BarItem,
  ChipItem,
  ConnectionState,
  FundamentalItem,
  HealthReport,
  mainChannelClient,
  SymbolBarsResponse,
  SymbolDirEntry,
} from '@/data-hub/client';
import { AuditRejection, CanonicalEnvelope, CanonicalQuote } from '@/data-hub/schemas';

export type RightCardMode = 'xq_groups' | 'inst' | 'special' | 'watchlist' | 'global' | 'screener';
export type SubchartType = 'tower' | 'bbp_rsi' | 'rs_macd' | 'vol' | 'macd' | 'rsi';
export type ChartViewMode = 'kline' | 'intraday';
export type LayoutPreset = 'classic' | 'wide_chart' | 'swapped';

export type DrawToolType =
  | 'pointer'
  | 'vline'
  | 'hline'
  | 'trendline'
  | 'ray'
  | 'extended'
  | 'channel'
  | 'fib'
  | 'measure'
  | 'text'
  | 'circle'
  | 'rect'
  | 'buy_arrow'
  | 'sell_arrow'
  | 'star'
  | 'check'
  | 'eraser';

export interface MaConfig {
  enabled: boolean;
  period: number;
  color: string;
}

export interface ChartDrawing {
  id: string;
  symbol: string;
  timeframe: string;
  toolType: DrawToolType;
  payload: {
    p1: { index: number; price: number };
    p2?: { index: number; price: number };
    color: string;
    lineWidth: number;
    dash?: 'solid' | 'dashed' | 'dotted';
    label?: string;
  };
}

export interface FlagshipVisibility {
  supertrend: boolean;
  kdjSwing: boolean;
  stepLines: boolean;
  usma: boolean;
  wmaReso: boolean;
  doubleRiver: boolean;
  atrTrail: boolean;
  mtf3k: boolean;
  bestAutoMa: boolean;
}

interface DashboardState {
  // Channel & Audit
  connectionState: ConnectionState;
  health: HealthReport | null;
  quarantine: AuditRejection[];
  auditDrawerOpen: boolean;

  // Symbol & Data
  currentSymbol: string;
  currentName: string;
  currentMarket: string;
  timeframe: string;
  adjMode: boolean;
  visibleCount: number;
  viewEndOffset: number;
  loadingBars: boolean;
  loadError: string | null;

  bars: BarItem[];
  chips: ChipItem[];
  fundamentals: FundamentalItem[];
  indicators: Record<string, any>;
  aiDiagnosis: SymbolBarsResponse['aiDiagnosis'] | null;
  liveQuotes: Record<string, CanonicalQuote>;

  // Directory, Watchlist & Lists
  symbolDirectory: SymbolDirEntry[];
  watchlist: Array<{ symbol: string; market: string; name: string }>;
  xqGroups: Array<{ index: number; name: string; count: number; symbols: Array<{ symbol: string; name: string }> }>;
  selectedXqGroupIdx: number;
  globalCategory: string;
  globalQuotesData: any | null;
  specialTab: string;
  specialRankingsData: any | null;

  // Screener & Investment Report & Backtests
  screenerResult: any | null;
  investmentReport: any | null;
  backtestHistory: Array<any>;
  screenerLoading: boolean;

  // Indicators & Chart UI Controls
  chartViewMode: ChartViewMode;
  rightCardMode: RightCardMode;
  layoutLocked: boolean;
  layoutPreset: LayoutPreset;
  leftWidthPct: number;
  fontScalePct: number;
  fullFrame: boolean;
  crosshairEnabled: boolean;
  crosshairLocked: boolean;
  hoverIndex: number | null;
  subSlots: SubchartType[];
  maConfigs: MaConfig[];
  flagshipVis: FlagshipVisibility;
  bestMaOptMode: 0 | 1 | 2;
  rsCondDisabled: Record<number, boolean>;
  rsModalOpen: boolean;

  // Drawing Tools
  activeDrawTool: DrawToolType;
  drawColor: string;
  drawLineWidth: number;
  drawDash: 'solid' | 'dashed' | 'dotted';
  drawings: ChartDrawing[];

  // Actions
  bootstrap: () => Promise<void>;
  selectSymbol: (symbol: string, name?: string, market?: string) => Promise<void>;
  setTimeframe: (tf: string) => Promise<void>;
  setAdjMode: (adj: boolean) => Promise<void>;
  setVisibleCount: (n: number) => void;
  setViewEndOffset: (offset: number) => void;
  setHoverIndex: (idx: number | null) => void;
  toggleCrosshair: () => void;
  toggleCrosshairLock: () => void;
  setChartViewMode: (m: ChartViewMode) => void;
  setRightCardMode: (m: RightCardMode) => void;
  setSelectedXqGroupIdx: (idx: number) => void;
  loadGlobalQuotes: (cat?: string) => Promise<void>;
  loadSpecialRankings: (tab?: string) => Promise<void>;
  toggleLayoutLock: () => void;
  setLayoutPreset: (preset: LayoutPreset) => void;
  setLeftWidthPct: (pct: number) => void;
  setFontScalePct: (pct: number) => void;
  resetLayoutDefaults: () => void;
  toggleFullFrame: () => void;
  toggleAuditDrawer: () => void;
  setSubSlot: (slotIdx: number, type: SubchartType) => void;
  addSubSlot: () => void;
  removeSubSlot: (slotIdx: number) => void;
  updateMaConfig: (idx: number, patch: Partial<MaConfig>) => void;
  toggleFlagship: (key: keyof FlagshipVisibility) => void;
  setBestMaOptMode: (mode: 0 | 1 | 2) => Promise<void>;
  toggleRsModal: () => void;
  toggleRsCond: (condNum: number) => void;
  setAllRsConds: (enabled: boolean) => void;
  setActiveDrawTool: (tool: DrawToolType) => void;
  setDrawStyle: (patch: { color?: string; lineWidth?: number; dash?: 'solid' | 'dashed' | 'dotted' }) => void;
  addDrawing: (d: ChartDrawing) => Promise<void>;
  removeDrawing: (id: string) => Promise<void>;
  undoDrawing: () => Promise<void>;
  clearDrawings: () => Promise<void>;
  toggleWatchlist: (symbol: string, name: string, market: string) => Promise<void>;
  runScreener: (mode: 'ai_buy' | 'ai_sell' | 'all', sensitivity: 'strict' | 'normal' | 'loose', backtestDate?: string | null) => Promise<void>;
  loadInvestmentReport: () => Promise<void>;
  loadBacktestHistory: () => Promise<void>;
  deleteBacktestRecord: (id: string) => Promise<void>;
  injectDirtyPacketTest: () => void;
  clearAllQuarantine: () => Promise<void>;
}

let _hubWired = false;

function persistLayoutScope(leftWidthPct: number, fontScalePct: number, layoutPreset: LayoutPreset) {
  const scope = window.innerWidth >= 1024 ? 'desktop_layout' : 'mobile_layout';
  void mainChannelClient.saveScopedSettings(scope, { leftWidthPct, fontScalePct, layoutPreset });
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  connectionState: 'offline',
  health: null,
  quarantine: [],
  auditDrawerOpen: false,

  currentSymbol: '2330',
  currentName: '台積電',
  currentMarket: 'tse',
  timeframe: '1D',
  adjMode: true,
  visibleCount: 120,
  viewEndOffset: 0,
  loadingBars: false,
  loadError: null,

  bars: [],
  chips: [],
  fundamentals: [],
  indicators: {},
  aiDiagnosis: null,
  liveQuotes: {},

  symbolDirectory: [],
  watchlist: [],
  xqGroups: [],
  selectedXqGroupIdx: 0,
  globalCategory: 'global_stocks',
  globalQuotesData: null,
  specialTab: 'byVol',
  specialRankingsData: null,

  screenerResult: null,
  investmentReport: null,
  backtestHistory: [],
  screenerLoading: false,

  chartViewMode: 'kline',
  rightCardMode: 'xq_groups',
  layoutLocked: true,
  layoutPreset: 'classic',
  leftWidthPct: 67,
  fontScalePct: 100,
  fullFrame: false,
  crosshairEnabled: true,
  crosshairLocked: false,
  hoverIndex: null,
  subSlots: ['tower', 'bbp_rsi'],
  maConfigs: [
    { enabled: true, period: 5, color: '#f59e0b' },
    { enabled: true, period: 10, color: '#38bdf8' },
    { enabled: true, period: 20, color: '#e879f9' },
    { enabled: false, period: 60, color: '#a3e635' },
  ],
  flagshipVis: {
    supertrend: true,
    kdjSwing: true,
    stepLines: false,
    usma: false,
    wmaReso: true,
    doubleRiver: true,
    atrTrail: false,
    mtf3k: true,
    bestAutoMa: true,
  },
  bestMaOptMode: 1,
  rsCondDisabled: {},
  rsModalOpen: false,

  activeDrawTool: 'pointer',
  drawColor: '#facc15',
  drawLineWidth: 2,
  drawDash: 'solid',
  drawings: [],

  bootstrap: async () => {
    await mainChannelClient.resolveEndpoint();
    if (!_hubWired) {
      _hubWired = true;
      mainChannelClient.onConnectionChange((connectionState) => set({ connectionState }));
      canonicalDataBus.onRejection(() => {
        set({ quarantine: [...canonicalDataBus.getQuarantine()] });
      });
      mainChannelClient.onAuditedBatch((batch: CanonicalEnvelope[]) => {
        set((s) => {
          const nextQuotes = { ...s.liveQuotes };
          for (const env of batch) {
            if (env.channel === 'quote') {
              nextQuotes[env.symbol] = env.payload as CanonicalQuote;
            }
          }
          return { liveQuotes: nextQuotes };
        });
      });
      mainChannelClient.connect();
    }

    const [health, dir, wl, xq, scoped, special, globalData] = await Promise.all([
      mainChannelClient.fetchHealth(),
      mainChannelClient.searchSymbols('', 2500),
      mainChannelClient.fetchWatchlist(),
      mainChannelClient.fetchXqGroups(),
      mainChannelClient.fetchScopedSettings(),
      mainChannelClient.fetchSpecialRankings('byVol'),
      mainChannelClient.fetchGlobalQuotes('global_stocks'),
    ]);

    const scopeKey = window.innerWidth >= 1024 ? 'desktop_layout' : 'mobile_layout';
    const layoutSaved = scoped?.scopes?.[scopeKey] || {};

    set({
      health,
      symbolDirectory: dir,
      watchlist: wl,
      xqGroups: xq.groups || [],
      specialRankingsData: special,
      globalQuotesData: globalData,
      leftWidthPct: typeof layoutSaved.leftWidthPct === 'number' ? layoutSaved.leftWidthPct : 67,
      fontScalePct: typeof layoutSaved.fontScalePct === 'number' ? layoutSaved.fontScalePct : 100,
      layoutPreset: (layoutSaved.layoutPreset as LayoutPreset) || 'classic',
      quarantine: [...canonicalDataBus.getQuarantine()],
    });

    await mainChannelClient.resyncSnapshot();
    await get().selectSymbol(get().currentSymbol, get().currentName, get().currentMarket);
  },

  selectSymbol: async (symbol, name, market) => {
    const sym = symbol.trim().toUpperCase();
    const dirHit = get().symbolDirectory.find((x) => x.symbol === sym);
    const resolvedName = name || dirHit?.name || sym;
    const resolvedMarket = market || dirHit?.market || 'tse';

    set({
      currentSymbol: sym,
      currentName: resolvedName,
      currentMarket: resolvedMarket,
      loadingBars: true,
      loadError: null,
      viewEndOffset: 0,
      hoverIndex: null,
    });

    mainChannelClient.subscribeSymbol(sym, resolvedMarket);

    try {
      const [resp, drawings, health] = await Promise.all([
        mainChannelClient.fetchSymbolBars(sym, get().timeframe, get().adjMode, 300),
        mainChannelClient.fetchDrawings(sym, get().timeframe),
        mainChannelClient.fetchHealth(),
      ]);

      set({
        bars: resp.bars,
        chips: resp.chips,
        fundamentals: resp.fundamentals,
        indicators: resp.indicators || {},
        aiDiagnosis: resp.aiDiagnosis || null,
        drawings: drawings.map((d) => ({
          id: d.id,
          symbol: sym,
          timeframe: get().timeframe,
          toolType: d.toolType as DrawToolType,
          payload: d.payload,
        })),
        health,
        loadingBars: false,
      });
    } catch (err) {
      set({
        loadingBars: false,
        loadError: err instanceof Error ? err.message : '載入失敗',
      });
    }
  },

  setTimeframe: async (tf) => {
    set({ timeframe: tf });
    await get().selectSymbol(get().currentSymbol, get().currentName, get().currentMarket);
  },

  setAdjMode: async (adj) => {
    set({ adjMode: adj });
    await get().selectSymbol(get().currentSymbol, get().currentName, get().currentMarket);
  },

  setVisibleCount: (n) => set({ visibleCount: Math.max(20, Math.min(500, n)) }),
  setViewEndOffset: (offset) => set({ viewEndOffset: Math.max(0, offset) }),
  setHoverIndex: (idx) => set({ hoverIndex: idx }),
  toggleCrosshair: () => set((s) => ({ crosshairEnabled: !s.crosshairEnabled })),
  toggleCrosshairLock: () => set((s) => ({ crosshairLocked: !s.crosshairLocked })),
  setChartViewMode: (chartViewMode) => set({ chartViewMode }),

  setRightCardMode: (rightCardMode) => {
    set({ rightCardMode });
    if (rightCardMode === 'global') void get().loadGlobalQuotes(get().globalCategory);
    if (rightCardMode === 'special') void get().loadSpecialRankings(get().specialTab);
    if (rightCardMode === 'screener') void get().loadBacktestHistory();
  },

  setSelectedXqGroupIdx: (selectedXqGroupIdx) => set({ selectedXqGroupIdx }),

  loadGlobalQuotes: async (cat) => {
    const nextCat = cat || get().globalCategory;
    set({ globalCategory: nextCat });
    const data = await mainChannelClient.fetchGlobalQuotes(nextCat);
    set({ globalQuotesData: data });
  },

  loadSpecialRankings: async (tab) => {
    const nextTab = tab || get().specialTab;
    set({ specialTab: nextTab });
    const data = await mainChannelClient.fetchSpecialRankings(nextTab);
    set({ specialRankingsData: data });
  },

  toggleLayoutLock: () => set((s) => ({ layoutLocked: !s.layoutLocked })),

  setLayoutPreset: (layoutPreset) => {
    const leftWidthPct = layoutPreset === 'wide_chart' ? 74 : 67;
    set({ layoutPreset, leftWidthPct });
    persistLayoutScope(leftWidthPct, get().fontScalePct, layoutPreset);
  },

  setLeftWidthPct: (pct) => {
    const clamped = Math.max(50, Math.min(78, pct));
    set({ leftWidthPct: clamped });
    persistLayoutScope(clamped, get().fontScalePct, get().layoutPreset);
  },

  setFontScalePct: (pct) => {
    const clamped = Math.max(85, Math.min(130, pct));
    set({ fontScalePct: clamped });
    persistLayoutScope(get().leftWidthPct, clamped, get().layoutPreset);
  },

  resetLayoutDefaults: () => {
    set({ layoutPreset: 'classic', leftWidthPct: 67, fontScalePct: 100 });
    persistLayoutScope(67, 100, 'classic');
  },

  toggleFullFrame: () => set((s) => ({ fullFrame: !s.fullFrame })),
  toggleAuditDrawer: () => set((s) => ({ auditDrawerOpen: !s.auditDrawerOpen })),

  setSubSlot: (slotIdx, type) =>
    set((s) => {
      const next = [...s.subSlots];
      next[slotIdx] = type;
      return { subSlots: next };
    }),

  addSubSlot: () =>
    set((s) => (s.subSlots.length < 3 ? { subSlots: [...s.subSlots, 'rs_macd'] } : s)),

  removeSubSlot: (slotIdx) =>
    set((s) => ({ subSlots: s.subSlots.filter((_, i) => i !== slotIdx) })),

  updateMaConfig: (idx, patch) =>
    set((s) => ({
      maConfigs: s.maConfigs.map((m, i) => (i === idx ? { ...m, ...patch } : m)),
    })),

  toggleFlagship: (key) =>
    set((s) => ({
      flagshipVis: { ...s.flagshipVis, [key]: !s.flagshipVis[key] },
    })),

  setBestMaOptMode: async (mode) => {
    set({ bestMaOptMode: mode });
    const res = await mainChannelClient.computeCustomIndicators(
      get().currentSymbol,
      { best_auto_ma: { optMode: mode } },
      get().adjMode,
    );
    if (res?.indicators) {
      set({ indicators: res.indicators, aiDiagnosis: res.aiDiagnosis || get().aiDiagnosis });
    }
  },

  toggleRsModal: () => set((s) => ({ rsModalOpen: !s.rsModalOpen })),

  toggleRsCond: (condNum) =>
    set((s) => ({
      rsCondDisabled: { ...s.rsCondDisabled, [condNum]: !s.rsCondDisabled[condNum] },
    })),

  setAllRsConds: (enabled) => {
    if (enabled) {
      set({ rsCondDisabled: {} });
    } else {
      const map: Record<number, boolean> = {};
      for (let i = 1; i <= 74; i++) map[i] = true;
      set({ rsCondDisabled: map });
    }
  },

  setActiveDrawTool: (activeDrawTool) => set({ activeDrawTool }),

  setDrawStyle: (patch) =>
    set((s) => ({
      drawColor: patch.color ?? s.drawColor,
      drawLineWidth: patch.lineWidth ?? s.drawLineWidth,
      drawDash: patch.dash ?? s.drawDash,
    })),

  addDrawing: async (d) => {
    set((s) => ({ drawings: [...s.drawings, d] }));
    await mainChannelClient.saveDrawing(d);
  },

  removeDrawing: async (id) => {
    set((s) => ({ drawings: s.drawings.filter((x) => x.id !== id) }));
    await mainChannelClient.deleteDrawing(id);
  },

  undoDrawing: async () => {
    const list = get().drawings;
    if (!list.length) return;
    const last = list[list.length - 1];
    await get().removeDrawing(last.id);
  },

  clearDrawings: async () => {
    const list = get().drawings;
    set({ drawings: [] });
    await Promise.all(list.map((d) => mainChannelClient.deleteDrawing(d.id)));
  },

  toggleWatchlist: async (symbol, name, market) => {
    const sym = symbol.toUpperCase();
    const cur = get().watchlist;
    const exists = cur.some((x) => x.symbol === sym);
    const next = exists ? cur.filter((x) => x.symbol !== sym) : [...cur, { symbol: sym, name, market }];
    set({ watchlist: next });
    await mainChannelClient.saveWatchlist(next);
  },

  runScreener: async (mode, sensitivity, backtestDate = null) => {
    set({ screenerLoading: true });
    try {
      const res = await mainChannelClient.runScreener({
        mode,
        sensitivity,
        backtestDate,
        adj: get().adjMode,
      });
      set({ screenerResult: res, screenerLoading: false });
      if (backtestDate) void get().loadBacktestHistory();
    } catch {
      set({ screenerLoading: false });
    }
  },

  loadInvestmentReport: async () => {
    set({ screenerLoading: true });
    try {
      const rep = await mainChannelClient.runInvestmentReport(get().adjMode);
      set({ investmentReport: rep, screenerLoading: false });
    } catch {
      set({ screenerLoading: false });
    }
  },

  loadBacktestHistory: async () => {
    const records = await mainChannelClient.fetchBacktests();
    set({ backtestHistory: records });
  },

  deleteBacktestRecord: async (id) => {
    await mainChannelClient.deleteBacktest(id);
    set((s) => ({ backtestHistory: s.backtestHistory.filter((r) => r.id !== id) }));
  },

  injectDirtyPacketTest: () => {
    canonicalDataBus.ingestRaw({
      seq: 999999,
      channel: 'quote',
      symbol: get().currentSymbol,
      market: 'tse',
      source: 'yahoo',
      priority: 3,
      exchangeTs: Date.now(),
      ingestTs: Date.now(),
      payload: {
        symbol: get().currentSymbol,
        market: 'tse',
        price: 999999,
        prevClose: 1000,
        volume: 100,
      },
    });
    set({ quarantine: [...canonicalDataBus.getQuarantine()] });
  },

  clearAllQuarantine: async () => {
    canonicalDataBus.clearQuarantine();
    await mainChannelClient.clearBackendRejections();
    const health = await mainChannelClient.fetchHealth();
    set({ quarantine: [], health });
  },
}));
