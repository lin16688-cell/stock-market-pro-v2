/**
 * Resilient Offline Persistence Layer (IndexedDB for fast bar SWR caching + versioned localStorage).
 * Guarantees zero crashes even in private browsing or quota-limited mobile WebViews.
 */

import { DEFAULT_RUNTIME_CONFIG } from '@/config/runtimeConfig';
import type { BarItem } from './client';

const IDB_NAME = 'stock_market_pro_v2_cache';
const IDB_STORE = 'bars_v2';
const IDB_VERSION = 1;

interface CachedBarEntry {
  key: string;
  savedAt: number;
  bars: BarItem[];
}

function openBarDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedBars(symbol: string, tf: string): Promise<BarItem[] | null> {
  const db = await openBarDb();
  if (!db) return null;
  const key = `${symbol.toUpperCase()}:${tf}`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const entry = req.result as CachedBarEntry | undefined;
        if (!entry || !Array.isArray(entry.bars) || entry.bars.length === 0) {
          resolve(null);
          return;
        }
        if (Date.now() - entry.savedAt > DEFAULT_RUNTIME_CONFIG.barCacheTtlMs) {
          resolve(null);
          return;
        }
        resolve(entry.bars);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedBars(symbol: string, tf: string, bars: BarItem[]): Promise<void> {
  if (!bars.length) return;
  const db = await openBarDb();
  if (!db) return;
  const key = `${symbol.toUpperCase()}:${tf}`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ key, savedAt: Date.now(), bars } satisfies CachedBarEntry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- Safe localStorage helpers (used seamlessly when XQ host is OFF) ---

export function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export const OFFLINE_KEYS = {
  watchlist: 'smp_v2_offline_watchlist',
  drawingsPrefix: 'smp_v2_offline_drawings_',
  settings: 'smp_v2_offline_settings',
  queryHistory: 'smp_v2_offline_query_history',
  backtests: 'smp_v2_offline_backtests',
  elementStyles: 'smp_v2_element_styles',
  limitColors: 'smp_v2_limit_colors',
} as const;
