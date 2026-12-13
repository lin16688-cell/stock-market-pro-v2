/**
 * Centralized Runtime Configuration & Declarative Catalogs.
 * Edit ONE file to adjust fallback providers, worker proxy URL, or screener condition labels.
 */

export interface RuntimeEndpoints {
  apiBaseUrl: string;
  edgeWorkerUrl: string;
  finmindApiBase: string;
  cnyesQuoteBase: string;
  barCacheTtlMs: number;
  livePollIntervalMs: number;
}

const STORAGE_API_KEY = 'smp_v2_api_url';
const STORAGE_WORKER_KEY = 'smp_v2_worker_url';

export const DEFAULT_RUNTIME_CONFIG: RuntimeEndpoints = {
  apiBaseUrl: '',
  edgeWorkerUrl: '',
  finmindApiBase: 'https://api.finmindtrade.com/api/v4/data',
  cnyesQuoteBase: 'https://ws.api.cnyes.com/ws/api/v1/quote/quotes',
  barCacheTtlMs: 4 * 60 * 60 * 1000, // 4 hours SWR cache in IndexedDB
  livePollIntervalMs: 8000,
};

export function readSavedApiUrl(): string {
  try {
    const q = new URLSearchParams(window.location.search).get('api');
    if (q) {
      const clean = q.trim().replace(/\/+$/, '');
      localStorage.setItem(STORAGE_API_KEY, clean);
      return clean;
    }
    return (localStorage.getItem(STORAGE_API_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveApiUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(STORAGE_API_KEY, clean);
    else localStorage.removeItem(STORAGE_API_KEY);
  } catch {
    // ignore storage errors
  }
}

export function readSavedWorkerUrl(): string {
  try {
    const q = new URLSearchParams(window.location.search).get('worker');
    if (q) {
      const clean = q.trim().replace(/\/+$/, '');
      localStorage.setItem(STORAGE_WORKER_KEY, clean);
      return clean;
    }
    return (localStorage.getItem(STORAGE_WORKER_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveWorkerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(STORAGE_WORKER_KEY, clean);
    else localStorage.removeItem(STORAGE_WORKER_KEY);
  } catch {
    // ignore
  }
}

export interface ScreenerConditionDef {
  id: string;
  group: string;
  label: string;
  side: 'bull' | 'bear' | 'neutral';
}

/** Complete 60-condition screener catalog aligned 100% with backend quant_engine.SCREENER_CONDITIONS */
export const SCREENER_CONDITIONS_CATALOG: ScreenerConditionDef[] = [
  // SuperTrend (4)
  { id: 'st_bull', group: 'SuperTrend', label: 'SuperTrend 多方趨勢', side: 'bull' },
  { id: 'st_flip_buy', group: 'SuperTrend', label: 'SuperTrend 翻多買訊', side: 'bull' },
  { id: 'st_bear', group: 'SuperTrend', label: 'SuperTrend 空方趨勢', side: 'bear' },
  { id: 'st_flip_sell', group: 'SuperTrend', label: 'SuperTrend 翻空賣訊', side: 'bear' },
  // KDJ 波段 (3)
  { id: 'kdj_double_break', group: 'KDJ波段', label: 'KDJ 雙重突破', side: 'bull' },
  { id: 'kdj_above_target', group: 'KDJ波段', label: '站上 KDJ 目標線', side: 'bull' },
  { id: 'kdj_below_target', group: 'KDJ波段', label: '跌破 KDJ 目標線', side: 'bear' },
  // 昨收步進 (2)
  { id: 'step_up2', group: '昨收步進', label: '漲幅突破 +2% 步進', side: 'bull' },
  { id: 'step_dn2', group: '昨收步進', label: '跌幅跌破 -2% 步進', side: 'bear' },
  // Ehlers USMA (2)
  { id: 'us_bull', group: 'Ehlers USMA', label: 'USMA 短>中>長 多排', side: 'bull' },
  { id: 'us_bear', group: 'Ehlers USMA', label: 'USMA 短<中<長 空排', side: 'bear' },
  // WMA/EMA 共振 (4)
  { id: 'wma_cond_bull', group: 'WMA/EMA共振', label: 'WMA/EMA 多方共振', side: 'bull' },
  { id: 'wma_dist_bull', group: 'WMA/EMA共振', label: '收盤站上 WMA 快線', side: 'bull' },
  { id: 'wma_cond_bear', group: 'WMA/EMA共振', label: 'WMA/EMA 空方共振', side: 'bear' },
  { id: 'wma_dist_bear', group: 'WMA/EMA共振', label: '收盤跌破 WMA 快線', side: 'bear' },
  // 雙河流 (6)
  { id: 'river_bull', group: '雙河流', label: '短河在長河之上', side: 'bull' },
  { id: 'river_buy_sig', group: '雙河流', label: '河流多頭買訊', side: 'bull' },
  { id: 'river_dw_reso', group: '雙河流', label: '日/週雙河共振', side: 'bull' },
  { id: 'river_dwm_reso', group: '雙河流', label: '日/週/月三河共振', side: 'bull' },
  { id: 'river_bear', group: '雙河流', label: '短河在長河之下', side: 'bear' },
  { id: 'river_sell_sig', group: '雙河流', label: '河流空頭賣訊', side: 'bear' },
  // 趨勢區塊 (6)
  { id: 'trend_1_strong_bull', group: '趨勢區塊', label: '區塊1 強多主升', side: 'bull' },
  { id: 'trend_2_pullback', group: '趨勢區塊', label: '區塊2 多頭回測', side: 'bull' },
  { id: 'trend_6_bear_to_bull', group: '趨勢區塊', label: '區塊6 空轉多觀察', side: 'bull' },
  { id: 'trend_4_strong_bear', group: '趨勢區塊', label: '區塊7 強空主跌', side: 'bear' },
  { id: 'trend_3_bull_rev', group: '趨勢區塊', label: '區塊3 多頭整理轉弱', side: 'bear' },
  { id: 'trend_7_entangle', group: '趨勢區塊', label: '區塊4 河道糾結盤整', side: 'neutral' },
  // ATR 軌道 (2)
  { id: 'atr_bull', group: 'ATR軌道', label: '站上 ATR 多方止損', side: 'bull' },
  { id: 'atr_bear', group: 'ATR軌道', label: '跌破 ATR 空方止損', side: 'bear' },
  // V44最佳均線 (5)
  { id: 'bestma_above', group: 'V44最佳均線', label: '站上最佳均線', side: 'bull' },
  { id: 'bestma_cross_up', group: 'V44最佳均線', label: '剛突破最佳均線', side: 'bull' },
  { id: 'bestma_plateau_bull', group: 'V44最佳均線', label: '高原代表＋多單持倉', side: 'bull' },
  { id: 'bestma_below', group: 'V44最佳均線', label: '跌破最佳均線', side: 'bear' },
  { id: 'bestma_cross_dn', group: 'V44最佳均線', label: '剛跌破最佳均線', side: 'bear' },
  // 主圖均線 (4)
  { id: 'ma_bull_align', group: '主圖均線', label: 'MA5>MA10>MA20 多排', side: 'bull' },
  { id: 'ma_golden_cross', group: '主圖均線', label: 'MA5 上穿 MA20 金叉', side: 'bull' },
  { id: 'ma_bear_align', group: '主圖均線', label: 'MA5<MA10<MA20 空排', side: 'bear' },
  { id: 'ma_death_cross', group: '主圖均線', label: 'MA5 下穿 MA20 死叉', side: 'bear' },
  // 成交量 (2)
  { id: 'vol_expand', group: '成交量', label: '成交量放大 (>1.5x VMA5)', side: 'bull' },
  { id: 'vol_shrink', group: '成交量', label: '成交量萎縮 (<0.6x VMA5)', side: 'neutral' },
  // MACD (4)
  { id: 'macd_bull', group: 'MACD', label: 'MACD 紅柱多方', side: 'bull' },
  { id: 'macd_golden', group: 'MACD', label: 'MACD 金叉翻紅', side: 'bull' },
  { id: 'macd_bear', group: 'MACD', label: 'MACD 綠柱空方', side: 'bear' },
  { id: 'macd_death', group: 'MACD', label: 'MACD 死叉翻綠', side: 'bear' },
  // RSI (3)
  { id: 'rsi_bull', group: 'RSI', label: 'RSI(6) > 50 多方', side: 'bull' },
  { id: 'rsi_oversold', group: 'RSI', label: 'RSI(6) < 30 超賣', side: 'bull' },
  { id: 'rsi_overbought', group: 'RSI', label: 'RSI(6) > 70 超買', side: 'bear' },
  // 寶塔線 (6)
  { id: 'tower_red', group: '寶塔線', label: '寶塔線紅柱', side: 'bull' },
  { id: 'tower_flip_red', group: '寶塔線', label: '寶塔線翻紅', side: 'bull' },
  { id: 'tower_best_buy', group: '寶塔線', label: '寶塔最佳買點', side: 'bull' },
  { id: 'tower_green', group: '寶塔線', label: '寶塔線綠柱', side: 'bear' },
  { id: 'tower_flip_green', group: '寶塔線', label: '寶塔線翻綠', side: 'bear' },
  { id: 'tower_take_profit', group: '寶塔線', label: '寶塔停利／清倉訊號', side: 'bear' },
  // 牛熊力道 (4)
  { id: 'bbp_sync_bull', group: '牛熊力道', label: '牛熊力道同步強多(Plot11)', side: 'bull' },
  { id: 'bbp_entry_buy', group: '牛熊力道', label: '牛熊力道進場買點(Plot20)', side: 'bull' },
  { id: 'bbp_common_buy', group: '牛熊力道', label: '牛熊力道共振買(Plot14)', side: 'bull' },
  { id: 'bbp_exit_sell', group: '牛熊力道', label: '牛熊力道空方轉弱(Plot21)', side: 'bear' },
  // RS-MACD (3)
  { id: 'rsmacd_bull', group: 'RS-MACD', label: 'RS-MACD OSC>0 且擴張', side: 'bull' },
  { id: 'rsmacd_super_buy', group: 'RS-MACD', label: 'RS-MACD 強力多訊(1/16/32/60)', side: 'bull' },
  { id: 'rsmacd_bear', group: 'RS-MACD', label: 'RS-MACD OSC<0 且擴大', side: 'bear' },
];
