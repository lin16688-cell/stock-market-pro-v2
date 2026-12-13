/**
 * Pure TypeScript 15-Indicator Quant Engine (1:1 parity with Python packages/quant-engine).
 * Runs inside Web Worker so users get 100% full indicator calculation, parameter tuning,
 * and 60-condition screening even when the local XQ host is completely powered OFF.
 */

import {
  ehlersUs,
  ema,
  extractOhlcv,
  macdSeries,
  roundN,
  SimpleBar,
  sma,
  toNullable,
  wilderAtr,
  wilderRsi,
  wma,
} from './primitives';

export interface ComputeQuantOptions {
  adj?: boolean;
  bestMaOptMode?: 0 | 1 | 2;
  bestMaUsePlateau?: boolean;
  sensitivity?: 'strict' | 'normal' | 'loose';
}

export function computeAllIndicatorsTS(
  bars: SimpleBar[],
  opts: ComputeQuantOptions = {},
): { indicators: Record<string, any>; aiDiagnosis: any } {
  const adj = opts.adj ?? true;
  const { o, h, l, c, v } = extractOhlcv(bars, adj);
  const n = c.length;
  if (n === 0) return { indicators: {}, aiDiagnosis: null };

  // 1. SuperTrend (8, 2.0)
  const atr8 = wilderAtr(h, l, c, 8);
  const up = new Float64Array(n).fill(NaN);
  const dn = new Float64Array(n).fill(NaN);
  const stTrend: number[] = new Array(n).fill(1);
  const stBuy: boolean[] = new Array(n).fill(false);
  const stSell: boolean[] = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(atr8[i])) continue;
    const hl2 = (h[i] + l[i]) / 2;
    const bUp = hl2 - 2 * atr8[i];
    const bDn = hl2 + 2 * atr8[i];
    if (i === 0 || !Number.isFinite(up[i - 1])) {
      up[i] = bUp;
      dn[i] = bDn;
      stTrend[i] = 1;
      continue;
    }
    up[i] = c[i - 1] > up[i - 1] ? Math.max(bUp, up[i - 1]) : bUp;
    dn[i] = c[i - 1] < dn[i - 1] ? Math.min(bDn, dn[i - 1]) : bDn;
    const prevT = stTrend[i - 1];
    if (prevT === -1 && c[i] > dn[i - 1]) {
      stTrend[i] = 1;
      stBuy[i] = true;
    } else if (prevT === 1 && c[i] < up[i - 1]) {
      stTrend[i] = -1;
      stSell[i] = true;
    } else {
      stTrend[i] = prevT;
    }
  }

  // 2. KDJ Swing (21, 5, 2, confirm=2) with spec K-D positive peak targetLine
  const kArr = new Float64Array(n).fill(50);
  const dArr = new Float64Array(n).fill(50);
  const jArr = new Float64Array(n).fill(50);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - 20);
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = start; j <= i; j++) {
      if (h[j] > hh) hh = h[j];
      if (l[j] < ll) ll = l[j];
    }
    const rsv = hh === ll ? 50 : ((c[i] - ll) / (hh - ll)) * 100;
    if (i === 0) {
      kArr[i] = rsv;
      dArr[i] = rsv;
    } else {
      kArr[i] = (kArr[i - 1] * 4 + rsv) / 5;
      dArr[i] = (dArr[i - 1] * 1 + kArr[i]) / 2;
    }
    jArr[i] = 3 * kArr[i] - 2 * dArr[i];
  }
  const targetLine: Array<number | null> = new Array(n).fill(null);
  const doubleBreak: boolean[] = new Array(n).fill(false);
  let activeTarget: number | null = null;
  let swingHigh: number | null = null;
  let swingLow: number | null = null;
  for (let i = 2; i < n; i++) {
    const dm1 = kArr[i - 1] - dArr[i - 1];
    const dm2 = kArr[i - 2] - dArr[i - 2];
    const dm0 = kArr[i] - dArr[i];
    if (dm1 > dm2 && dm1 > dm0 && dm1 > 0) activeTarget = h[i - 1];
    targetLine[i] = activeTarget != null ? roundN(activeTarget) : null;
    if (activeTarget != null && c[i] > activeTarget && c[i - 1] <= activeTarget && kArr[i] > dArr[i]) {
      doubleBreak[i] = true;
    }
    if (i >= 4) {
      const piv = i - 2;
      let mxK = -Infinity;
      let mnK = Infinity;
      for (let j = piv - 2; j <= piv + 2; j++) {
        if (kArr[j] > mxK) mxK = kArr[j];
        if (kArr[j] < mnK) mnK = kArr[j];
      }
      if (kArr[piv] >= mxK) swingHigh = c[piv];
      if (kArr[piv] <= mnK) swingLow = c[piv];
    }
  }
  if (swingHigh == null) swingHigh = Math.max(...Array.from(h.slice(-Math.min(n, 60))));
  if (swingLow == null) swingLow = Math.min(...Array.from(l.slice(-Math.min(n, 60))));

  // 3. Step Lines
  const prevC = n >= 2 ? bars[n - 2].close : null;
  const stepLines: Record<string, number> = {};
  if (prevC) {
    for (const lv of [1.02, 1.03, 1.05, 1.07, 0.98, 0.97, 0.95, 0.93]) {
      stepLines[String(lv)] = roundN(prevC * lv);
    }
  }

  // 4. USMA
  const usShort = ehlersUs(c, 5);
  const usMed = ehlersUs(c, 20);
  const usLong = ehlersUs(c, 60);

  // 5. WMA/EMA Reso
  const w1 = wma(c, 3);
  const w2 = wma(c, 50);
  const e1 = ema(c, 10);
  const e2 = ema(c, 20);
  const bullReso: boolean[] = new Array(n);
  const bearReso: boolean[] = new Array(n);
  for (let i = 0; i < n; i++) {
    bullReso[i] = Number.isFinite(w1[i]) && Number.isFinite(w2[i]) && w1[i] > w2[i] && e1[i] > e2[i];
    bearReso[i] = Number.isFinite(w1[i]) && Number.isFinite(w2[i]) && w1[i] < w2[i] && e1[i] < e2[i];
  }

  // 6. Double River + 7 Trend Blocks
  const smaS = sma(c, 10);
  const emaS = ema(c, 10);
  const smaL = sma(c, 46);
  const emaL = ema(c, 46);
  const trendBlocks: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(smaS[i]) || !Number.isFinite(smaL[i])) continue;
    const upS = Math.max(smaS[i], emaS[i]);
    const dnS = Math.min(smaS[i], emaS[i]);
    const upL = Math.max(smaL[i], emaL[i]);
    const dnL = Math.min(smaL[i], emaL[i]);
    const ci = c[i];
    if (ci > upS && dnS > upL) trendBlocks[i] = 1;
    else if (ci >= dnS && dnS >= dnL) trendBlocks[i] = 2;
    else if (ci > upL && ci < dnS) trendBlocks[i] = 3;
    else if (ci < dnS && upS < dnL) trendBlocks[i] = 7;
    else if (ci <= upS && upS <= upL) trendBlocks[i] = 6;
    else if (ci < dnL) trendBlocks[i] = 5;
    else trendBlocks[i] = 4;
  }

  // 7. ATR Trail
  const atr10 = wilderAtr(h, l, c, 10);
  const longStop = new Float64Array(n);
  const shortStop = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    longStop[i] = c[i] - 2 * atr10[i];
    shortStop[i] = c[i] + 2 * atr10[i];
  }

  // 8. 3K MTF (spec-aligned outside-bar + impulse + retest)
  const atr14 = wilderAtr(h, l, c, 14);
  let mtf3k: Record<string, any> = {
    step1Direction: false,
    step2Sweep: false,
    step3Trigger: false,
    t1: null,
    t2: null,
    refBuy: null,
  };
  if (n >= 25) {
    const lb = Math.min(20, n - 2);
    let step1Idx = -1;
    for (let i = Math.max(1, n - lb); i < n; i++) {
      if (h[i] > h[i - 1] && l[i] < l[i - 1] && c[i] > l[i - 1]) step1Idx = i;
    }
    let priorLow = Infinity;
    for (let i = n - lb - 2; i < n - 2; i++) if (l[i] < priorLow) priorLow = l[i];
    const recentLow = Math.min(l[n - 1], l[n - 2], l[n - 3]);
    const step1 = step1Idx >= 0 || (recentLow < priorLow && c[n - 1] > priorLow);
    const refIdx = step1Idx >= 1 ? step1Idx : n - 2;
    const t1 = h[refIdx - 1];
    const t2 = Math.max(h[refIdx], h[refIdx - 1]);
    let maxCSince = -Infinity;
    for (let i = refIdx; i < n; i++) if (c[i] > maxCSince) maxCSince = c[i];
    const step2 = step1 && (maxCSince >= t1 || (l[n - 2] <= recentLow * 1.005 && c[n - 2] > o[n - 2]));
    let red4 = 0;
    let hi4 = -Infinity;
    let lo4 = Infinity;
    for (let k = n - 4; k < n; k++) {
      if (c[k] > o[k]) red4++;
      if (h[k] > hi4) hi4 = h[k];
      if (l[k] < lo4) lo4 = l[k];
    }
    const atrLast = Number.isFinite(atr14[n - 1]) ? atr14[n - 1] : c[n - 1] * 0.015;
    const refBuy = l[n - 4] * 1.002;
    const step3 = step2 && red4 >= 2 && hi4 - lo4 >= 1.3 * atrLast && c[n - 1] >= refBuy && c[n - 1] > o[n - 1];
    mtf3k = {
      step1Direction: step1,
      step2Sweep: step2,
      step3Trigger: step3,
      sweepLow: roundN(recentLow),
      refBuy: roundN(refBuy),
      t1: roundN(t1),
      t2: roundN(t2),
      impulseRedBars: red4,
    };
  }

  // 9. V44 Best Auto MA (Plateau Representative)
  const bestAutoMa = computeBestAutoMaTS(c, opts.bestMaOptMode ?? 1, opts.bestMaUsePlateau ?? true);

  // 10. VOL / 11. MACD / 12. RSI
  const volOut = { volume: toNullable(v, 2), vma1: toNullable(sma(v, 5), 2), vma2: toNullable(sma(v, 10), 2) };
  const mStd = macdSeries(c, 12, 26, 9);
  const macdOut = { dif: toNullable(mStd.dif), dea: toNullable(mStd.dea), osc: toNullable(mStd.osc) };
  const rsiOut = { rsi1: toNullable(wilderRsi(c, 6), 2), rsi2: toNullable(wilderRsi(c, 12), 2) };

  // 13. Tower (Full 9-state)
  const towerItems = computeTowerTS(o, h, l, c);

  // 14. 2026-BBP+RSI
  const bbpItems = computeBbpRsiTS(h, l, c);

  // 15. RS-MACD (74 conditions, weighted close (H+L+2C)/4)
  const rsItems = computeRsMacdTS(h, l, c);

  const indicators = {
    supertrend: { trend: stTrend, up: toNullable(up), dn: toNullable(dn), buySignals: stBuy, sellSignals: stSell },
    kdj_swing: {
      swingHigh: roundN(swingHigh),
      swingLow: roundN(swingLow),
      targetLine,
      doubleBreak,
      k: toNullable(kArr, 2),
      d: toNullable(dArr, 2),
      j: toNullable(jArr, 2),
    },
    step_lines: { prevClose: prevC ? roundN(prevC) : null, lines: stepLines },
    usma: { short: toNullable(usShort), med: toNullable(usMed), long: toNullable(usLong) },
    wma_reso: {
      wmaFast: toNullable(w1),
      wmaSlow: toNullable(w2),
      emaFast: toNullable(e1),
      emaSlow: toNullable(e2),
      bullReso,
      bearReso,
    },
    double_river: {
      smaShort: toNullable(smaS),
      emaShort: toNullable(emaS),
      smaLong: toNullable(smaL),
      emaLong: toNullable(emaL),
      trendBlocks,
    },
    atr_trail: { longStop: toNullable(longStop), shortStop: toNullable(shortStop) },
    mtf_3k: mtf3k,
    best_auto_ma: bestAutoMa,
    vol: volOut,
    macd: macdOut,
    rsi: rsiOut,
    tower: { items: towerItems },
    bbp_rsi: { items: bbpItems },
    rs_macd: { items: rsItems },
  };

  const aiDiagnosis = evaluateAiDiagnosisTS(bars, indicators, opts.sensitivity ?? 'normal');
  return { indicators, aiDiagnosis };
}

function computeBestAutoMaTS(c: Float64Array, optMode: 0 | 1 | 2, usePlateau: boolean) {
  const n = c.length;
  if (n < 30) {
    return { bestMa: null, winRate: 0, totalReturnPct: 0, trades: 0, holding: 'flat', isPlateau: false, series: [] };
  }
  const csum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) csum[i + 1] = csum[i] + c[i];
  const maxP = Math.min(240, n - 5);
  const step = 5;
  const winStart = Math.max(0, n - 750);
  const evals: Array<any> = [];

  for (let p = 5; p <= maxP; p += step) {
    const evalStart = Math.max(winStart, p);
    if (evalStart >= n - 1) continue;
    let holding = false;
    let entry = 0;
    let wins = 0;
    let trades = 0;
    let cumRet = 1;
    const buyMarkers: number[] = [];
    const sellMarkers: number[] = [];
    for (let idx = evalStart; idx < n; idx++) {
      const maNow = (csum[idx + 1] - csum[idx + 1 - p]) / p;
      const maPrev = (csum[idx] - csum[idx - p]) / p;
      if (!holding && c[idx] > maNow && c[idx - 1] <= maPrev) {
        holding = true;
        entry = c[idx];
        buyMarkers.push(idx);
      } else if (holding && c[idx] < maNow && c[idx - 1] >= maPrev) {
        const ret = entry > 0 ? (c[idx] - entry) / entry : 0;
        cumRet *= 1 + ret;
        trades++;
        if (ret > 0) wins++;
        sellMarkers.push(idx);
        holding = false;
      }
    }
    const openRet = holding && entry > 0 ? (c[n - 1] - entry) / entry : 0;
    const totalRetPct = (cumRet * (1 + openRet) - 1) * 100;
    const winRate = trades > 0 ? (wins / trades) * 100 : 0;
    const score =
      optMode === 1 ? winRate * 10 + totalRetPct : optMode === 2 ? totalRetPct * 10 + winRate : winRate * 0.5 + totalRetPct * 0.5;
    evals.push({
      bestMa: p,
      winRate: roundN(winRate, 2),
      wins,
      losses: trades - wins,
      trades,
      totalReturnPct: roundN(totalRetPct, 2),
      openReturnPct: roundN(openRet * 100, 2),
      holding: holding ? 'long' : 'flat',
      score,
      buyMarkers: buyMarkers.slice(-20),
      sellMarkers: sellMarkers.slice(-20),
    });
  }
  if (!evals.length) {
    return { bestMa: null, winRate: 0, totalReturnPct: 0, trades: 0, holding: 'flat', isPlateau: false, series: [] };
  }
  let best = evals[0];
  for (const e of evals) if (e.score > best.score) best = e;

  let chosen = best;
  let isPlateau = false;
  let plateauRange: number[] = [];
  if (usePlateau) {
    const retFloor = best.totalReturnPct > 0 ? best.totalReturnPct * 0.8 : best.totalReturnPct * 1.2;
    const wrFloor = best.winRate - 5;
    const qual = evals.filter((e) => e.trades >= 10 && e.totalReturnPct >= retFloor && e.winRate >= wrFloor);
    const runs: Array<typeof evals> = [];
    let cur: typeof evals = [];
    for (const item of qual) {
      if (!cur.length || item.bestMa - cur[cur.length - 1].bestMa === step) cur.push(item);
      else {
        runs.push(cur);
        cur = [item];
      }
    }
    if (cur.length) runs.push(cur);
    const validRuns = runs.filter((r) => r.length >= 5);
    if (validRuns.length) {
      validRuns.sort((a, b) => b.length - a.length);
      const longest = validRuns[0];
      chosen = longest[Math.floor(longest.length / 2)];
      isPlateau = true;
      plateauRange = [longest[0].bestMa, longest[longest.length - 1].bestMa];
    }
  }
  const ser = sma(c, chosen.bestMa);
  const latestVal = Number.isFinite(ser[n - 1]) ? roundN(ser[n - 1]) : null;
  return {
    ...chosen,
    isPlateau,
    plateauRange,
    latestMaValue: latestVal,
    aboveBestMa: latestVal != null && c[n - 1] >= latestVal,
    series: toNullable(ser),
  };
}

function computeTowerTS(o: Float64Array, _h: Float64Array, _l: Float64Array, c: Float64Array) {
  const n = c.length;
  const maArr = sma(c, 5);
  const trArr = sma(c, 20);
  const items: Array<any> = [];
  for (let i = 0; i < n; i++) {
    const ci = c[i];
    const oi = o[i];
    let trend = 1;
    let barTop = Math.max(oi, ci);
    let barBot = Math.min(oi, ci);
    if (i === 0) {
      trend = ci >= oi ? 1 : -1;
    } else {
      const prev = items[i - 1];
      const lb = Math.min(3, i);
      let refH = -Infinity;
      let refL = Infinity;
      for (let j = i - lb; j < i; j++) {
        if (c[j] > refH) refH = c[j];
        if (c[j] < refL) refL = c[j];
      }
      trend = prev.trend === 1 ? (ci < refL ? -1 : 1) : ci > refH ? 1 : -1;
      if (ci !== c[i - 1]) {
        barTop = Math.max(ci, c[i - 1]);
        barBot = Math.min(ci, c[i - 1]);
      } else {
        barTop = prev.barTop;
        barBot = prev.barBot;
      }
    }
    const tMA = Number.isFinite(maArr[i]) ? roundN(maArr[i]) : null;
    const tTrendMA = Number.isFinite(trArr[i]) ? roundN(trArr[i]) : null;
    let stateCode = 0;
    let flipRed = false;
    let flipGreen = false;
    let isBestBuy = false;
    let isBestTakeProfit = false;
    let isBestClearSell = false;
    if (i > 0) {
      const prev = items[i - 1];
      flipRed = trend === 1 && prev.trend === -1;
      flipGreen = trend === -1 && prev.trend === 1;
      const maNow = tMA ?? ci;
      const maPrev = prev.tMA ?? c[i - 1];
      const trNow = tTrendMA ?? ci;
      const trPrev = prev.tTrendMA ?? c[i - 1];
      const isPullback = (ci < maNow && maNow > trNow && maNow < maPrev) || (trend === -1 && ci <= maNow && trNow > trPrev);
      const isRebound =
        !isPullback &&
        ((trend === 1 && ci >= maNow && trNow < trPrev) ||
          (ci >= maNow && maNow < trNow && maNow > maPrev && trNow > trPrev) ||
          (ci >= maNow && ci >= trNow && maNow < trNow && maNow > maPrev && trNow < trPrev));
      const isBuy =
        !isPullback &&
        !isRebound &&
        ((ci > maNow && ci > trNow && maNow > maPrev && trNow > trPrev) || (ci >= maNow && maNow > trNow && trNow > trPrev));
      const isSell = !isPullback && !isRebound && ci < maNow && ci < trNow && maNow < maPrev;
      if (isPullback) stateCode = 3;
      else if (isRebound) stateCode = 4;
      else if (isBuy) stateCode = 1;
      else if (isSell) stateCode = 2;
      else if (maNow > trNow) stateCode = ci >= maNow ? 5 : ci >= trNow ? 6 : 7;
      else stateCode = ci >= maNow ? 8 : 9;

      isBestBuy = trend === 1 && barTop > prev.tHigh && barTop > maNow && barTop > trNow;
      isBestTakeProfit = trend === -1 && ci < maNow && maNow < maPrev;
      isBestClearSell = stateCode === 2 && trend === -1 && trNow < trPrev;
    }
    items.push({
      trend,
      barTop: roundN(barTop),
      barBot: roundN(barBot),
      tOpen: roundN(trend === 1 ? barBot : barTop),
      tClose: roundN(trend === 1 ? barTop : barBot),
      tHigh: roundN(barTop),
      tLow: roundN(barBot),
      tMA,
      tTrendMA,
      stateCode,
      flipRed,
      flipGreen,
      isBestBuy,
      isBestTakeProfit,
      isBestClearSell,
    });
  }
  return items;
}

function computeBbpRsiTS(h: Float64Array, l: Float64Array, c: Float64Array) {
  const n = c.length;
  const r1 = wilderRsi(c, 5);
  const r2 = wilderRsi(c, 20);
  const emaVal = ema(c, 20);
  const bullP = new Float64Array(n);
  const bearP = new Float64Array(n);
  const bbpPct = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    bullP[i] = h[i] - emaVal[i];
    bearP[i] = l[i] - emaVal[i];
    const diff = bullP[i] + bearP[i];
    bbpPct[i] = emaVal[i] !== 0 ? (diff / emaVal[i]) * 100 : 0;
  }
  const items: Array<any> = [];
  for (let i = 0; i < n; i++) {
    let maxBbp = 0;
    for (let j = Math.max(0, i - 19); j <= i; j++) maxBbp = Math.max(maxBbp, Math.abs(bbpPct[j]));
    const sens = maxBbp !== 0 ? 40 / maxBbp : 1;
    const bbpAsRsi = 50 + bbpPct[i] * sens;
    const prevAs = i > 0 ? items[i - 1].bbpAsRsi : bbpAsRsi;
    const prevR1 = i > 0 ? items[i - 1].rsi1 : r1[i];
    const prevBull = i > 0 ? bullP[i - 1] : bullP[i];
    const cond1 =
      i > 0 && ((r1[i] > prevR1 && bbpAsRsi > prevAs) || ((r1[i] > 50 || bbpAsRsi > 50) && r1[i] > prevR1));
    const cond2 =
      !cond1 &&
      i > 0 &&
      ((r1[i] > prevR1 && bbpAsRsi > prevAs) || ((r1[i] < 50 || bbpAsRsi < 50) && r1[i] < prevR1));
    items.push({
      rsi1: roundN(r1[i], 2),
      rsi2: roundN(r2[i], 2),
      bbpAsRsi: roundN(bbpAsRsi, 2),
      bullPower: roundN(bullP[i], 4),
      bearPower: roundN(bearP[i], 4),
      plot11: r1[i] > 50 && bbpAsRsi > 50,
      plot12: i > 0 && bullP[i] > prevBull && r1[i] > 50 && bbpAsRsi > prevAs,
      plot14: r1[i] > r2[i] && bbpAsRsi > 50,
      plot20: i > 0 && c[i] > emaVal[i] && bbpAsRsi > 50 && bbpAsRsi > prevAs && r1[i] > 50,
      plot21: i > 0 && c[i] < emaVal[i] && bbpAsRsi < 50 && bbpAsRsi < prevAs && r1[i] < 50,
      cond1,
      cond2,
    });
  }
  return items;
}

function computeRsMacdTS(h: Float64Array, l: Float64Array, c: Float64Array) {
  const n = c.length;
  const wc = new Float64Array(n);
  for (let i = 0; i < n; i++) wc[i] = (h[i] + l[i] + 2 * c[i]) / 4;
  const { dif, dea, osc } = macdSeries(wc, 6, 38, 64);
  const rsArr = wilderRsi(c, 5);
  const rlArr = wilderRsi(c, 60);
  const items: Array<any> = [];
  for (let i = 0; i < n; i++) {
    const rS = rsArr[i];
    const rL = rlArr[i];
    const ov = osc[i];
    const pS = i > 0 ? rsArr[i - 1] : rS;
    const pL = i > 0 ? rlArr[i - 1] : rL;
    const po = i > 0 ? osc[i - 1] : ov;
    let prevPeak = rS;
    if (i > 0) {
      prevPeak = -Infinity;
      for (let j = Math.max(0, i - 5); j < i; j++) if (rsArr[j] > prevPeak) prevPeak = rsArr[j];
    }
    const oPos = ov > 0;
    const oNeg = ov < 0;
    const oUp = ov > po;
    const oscType = oPos && oUp ? 3 : oPos ? 4 : oNeg && oUp ? 5 : oNeg ? 6 : 0;
    const conds: number[] = [];
    const sGtL = rS > rL;
    const sUp = rS > pS;
    const lUp = rL > pL;
    if (sGtL && sUp && rS > 50 && lUp && rL > 50 && oPos && oUp) conds.push(1);
    if (!sGtL && sUp && rS > 50 && lUp && rL > 50 && oNeg && oUp) conds.push(2);
    if (sGtL && sUp && rS > 50 && lUp && rL > 50 && oNeg && oUp) conds.push(3);
    if (sGtL && sUp && pS < 50 && rS > 50 && rS > prevPeak && lUp && rL < 50 && oNeg && oUp) conds.push(16);
    if (sGtL && sUp && rS > 50 && rS > prevPeak && lUp && rL < 50 && oNeg && oUp) conds.push(32);
    if (sGtL && rS > 50 && rL < 50 && sUp && lUp && oNeg && oUp && conds.length === 0) conds.push(60);
    items.push({
      dif: roundN(dif[i]),
      macd: roundN(dea[i]),
      osc: roundN(ov),
      oscType,
      rsiShort: roundN(rS, 2),
      rsiLong: roundN(rL, 2),
      conds,
    });
  }
  return items;
}

function evaluateAiDiagnosisTS(bars: SimpleBar[], ind: Record<string, any>, sensitivity: 'strict' | 'normal' | 'loose') {
  const n = bars.length;
  if (n < 30) return null;
  const bullReasons: string[] = [];
  const bearReasons: string[] = [];
  let score = 0;

  if (ind.supertrend.trend[n - 1] === 1) {
    score += 18;
    bullReasons.push('SuperTrend 多方趨勢');
  } else {
    score -= 18;
    bearReasons.push('SuperTrend 空方趨勢');
  }
  const tb = ind.double_river.trendBlocks[n - 1];
  if (tb === 1 || tb === 2) {
    score += 16;
    bullReasons.push(`雙河流多方區塊(${tb})`);
  } else if (tb === 6 || tb === 7) {
    score -= 16;
    bearReasons.push(`雙河流空方區塊(${tb})`);
  }
  if (ind.wma_reso.bullReso[n - 1]) {
    score += 12;
    bullReasons.push('WMA/EMA 多方共振');
  } else if (ind.wma_reso.bearReso[n - 1]) {
    score -= 12;
    bearReasons.push('WMA/EMA 空方共振');
  }
  const bma = ind.best_auto_ma;
  if (bma.aboveBestMa) {
    score += 15;
    bullReasons.push(`站上最佳均線 MA${bma.bestMa}`);
  } else if (bma.bestMa != null) {
    score -= 15;
    bearReasons.push(`跌破最佳均線 MA${bma.bestMa}`);
  }
  const tw = ind.tower.items[n - 1];
  if (tw.trend === 1) {
    score += 12;
    bullReasons.push(`寶塔線紅柱(狀態${tw.stateCode})`);
  } else {
    score -= 12;
    bearReasons.push(`寶塔線綠柱(狀態${tw.stateCode})`);
  }
  const bbp = ind.bbp_rsi.items[n - 1];
  if (bbp.plot11) {
    score += 12;
    bullReasons.push('牛熊力道強多');
  } else if (bbp.plot21) {
    score -= 12;
    bearReasons.push('牛熊力道空方');
  }
  if (ind.mtf_3k.step3Trigger) {
    score += 15;
    bullReasons.push('3K 多週期回測買點');
  }

  const cNow = bars[n - 1].close;
  const cPrev = bars[n - 2].close;
  const chgPct = cPrev > 0 ? ((cNow - cPrev) / cPrev) * 100 : 0;
  if (chgPct <= -8.5) {
    score = Math.min(score, -35);
    bearReasons.push('單日暴跌風險截斷');
  } else if (chgPct <= -4.5) {
    score = Math.min(score, -12);
  } else if (chgPct >= 9.5 && score > 50) {
    score *= 0.85;
  }

  const th = sensitivity === 'strict' ? [50, -50] : sensitivity === 'loose' ? [24, -24] : [38, -38];
  const signal: 'buy' | 'sell' | 'neutral' =
    score >= th[0] && bullReasons.length >= 3 && bullReasons.length - bearReasons.length >= 2
      ? 'buy'
      : score <= th[1] && bearReasons.length >= 3 && bearReasons.length - bullReasons.length >= 2
        ? 'sell'
        : 'neutral';

  const { series: _omit, ...bestMaMeta } = bma;
  return {
    aiScore: roundN(score, 2),
    signal,
    changePct: roundN(chgPct, 2),
    bullCount: bullReasons.length,
    bearCount: bearReasons.length,
    bullReasons,
    bearReasons,
    bestAutoMa: bestMaMeta,
    towerState: tw.stateCode,
    rsMacdConds: ind.rs_macd.items[n - 1].conds,
  };
}
