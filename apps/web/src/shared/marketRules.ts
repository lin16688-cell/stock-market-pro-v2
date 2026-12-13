/**
 * Single Source of Truth (TypeScript mirror of packages/shared-contracts/src/shared_contracts/market_rules.py).
 * Locked by cross-language golden tests.
 */

export type MarketType = 'tse' | 'otc' | 'idx' | 'fut' | 'global';
export type LimitState = 'up' | 'down' | 'none';

export interface LimitPrices {
  limitUp: number;
  limitDown: number;
  tickUp: number;
  tickDown: number;
}

const INDEX_CODES = new Set(['TAIEX', 'TPEX', '^TWII', '^TWOII']);
const ETF_RE = /^00\d/;

export function isEtfSymbol(code: string): boolean {
  return ETF_RE.test((code || '').trim().toUpperCase());
}

export function resolveSymbolMarket(
  code: string,
  hint = '',
  sector = '',
  knownGlobalCodes: ReadonlySet<string> = new Set(),
): MarketType {
  const cU = (code || '').trim().toUpperCase();
  const mL = (hint || '').trim().toLowerCase();
  const sec = (sector || '').trim();

  if (mL === 'idx' || mL === 'fut' || mL === 'global' || mL === 'tse' || mL === 'otc') {
    return mL;
  }
  if (INDEX_CODES.has(cU) || sec.includes('指數')) return 'idx';
  if (
    cU.includes('*') ||
    cU.startsWith('FITX') ||
    cU.startsWith('FIMTX') ||
    cU.startsWith('FITE') ||
    cU.startsWith('FITF') ||
    sec.includes('期貨')
  ) {
    return 'fut';
  }
  if (
    knownGlobalCodes.has(cU) ||
    sec.includes('國際') ||
    cU.startsWith('^') ||
    cU.includes('=') ||
    cU.includes('-USD') ||
    (/^[A-Z]{1,5}$/.test(cU) && !INDEX_CODES.has(cU))
  ) {
    return 'global';
  }
  if (sec.includes('上櫃') || sec.toUpperCase().includes('TPEX') || sec.toUpperCase().includes('OTC')) {
    return 'otc';
  }
  return 'tse';
}

export function getTwTickSize(price: number, isEtf = false): number {
  if (!(price > 0)) return 0.01;
  if (isEtf) return price < 50 ? 0.01 : 0.05;
  if (price < 10) return 0.01;
  if (price < 50) return 0.05;
  if (price < 100) return 0.1;
  if (price < 500) return 0.5;
  if (price < 1000) return 1.0;
  return 5.0;
}

export function calcTwLimitPrices(prevClose: number, isEtf = false): LimitPrices {
  // Use integer scaling (*10000) to match Python Decimal precision without IEEE-754 drift
  const pcScaled = Math.round(prevClose * 10000);
  const rawUpScaled = Math.round(pcScaled * 1.1);
  const rawDnScaled = Math.round(pcScaled * 0.9);

  const tickUp = getTwTickSize(rawUpScaled / 10000, isEtf);
  const tickDn = getTwTickSize(rawDnScaled / 10000, isEtf);
  const tickUpScaled = Math.round(tickUp * 10000);
  const tickDnScaled = Math.round(tickDn * 10000);

  const limitUp = (Math.floor(rawUpScaled / tickUpScaled) * tickUpScaled) / 10000;
  const limitDown = (Math.ceil(rawDnScaled / tickDnScaled) * tickDnScaled) / 10000;

  return { limitUp, limitDown, tickUp, tickDown: tickDn };
}

export function getTwLimitState(
  price: number,
  prevClose: number,
  code = '',
  market = '',
  sector = '',
): LimitState {
  if (!(price > 0) || !(prevClose > 0)) return 'none';
  const resolved = resolveSymbolMarket(code, market, sector);
  if (resolved === 'idx' || resolved === 'fut' || resolved === 'global') return 'none';

  const etf = isEtfSymbol(code);
  const pct = (price - prevClose) / prevClose;
  if (Math.abs(pct) < 0.09) return 'none';

  const limits = calcTwLimitPrices(prevClose, etf);
  if (pct >= 0.09) {
    const tol = Math.max(1e-4, limits.tickUp * 0.25);
    if (
      Math.abs(price - limits.limitUp) <= tol ||
      (!etf && pct >= 0.0985 && price >= limits.limitUp - limits.tickUp * 0.5)
    ) {
      return 'up';
    }
  } else if (pct <= -0.09) {
    const tol = Math.max(1e-4, limits.tickDown * 0.25);
    if (
      Math.abs(price - limits.limitDown) <= tol ||
      (!etf && pct <= -0.0985 && price <= limits.limitDown + limits.tickDown * 0.5)
    ) {
      return 'down';
    }
  }
  return 'none';
}
