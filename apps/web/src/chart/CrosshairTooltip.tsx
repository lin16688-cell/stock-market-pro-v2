import { BarItem } from '@/data-hub/client';
import { FlagshipVisibility, MaConfig, SubchartType } from '@/stores/dashboardStore';

interface Props {
  bars: BarItem[];
  index: number;
  timeframe: string;
  market: string;
  locked: boolean;
  indicators: Record<string, any>;
  flagshipVis: FlagshipVisibility;
  maConfigs: MaConfig[];
  subSlots: SubchartType[];
}

function fmt(v: number, dec = 1): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

interface DiagRow {
  name: string;
  dotColor: string;
  statusText: string;
  statusCls: string;
  adviceText: string;
  adviceCls: string;
  dir: number;
}

/**
 * 100% faithful React/TS port of v1 `08-chart-events.js` 5-section full diagnostic panel:
 * 1. Date & OHLCV  2. 股價與均線 (K棒型態/排列/斜率/撐壓/乖離/互動)
 * 3. 旗艦指標狀態與建議 (5級徽章 + 綜合分析框 + 逐模組建議)
 * 4. 副圖指標狀態與建議 (副圖共振徽章 + 逐副圖建議)
 */
export function CrosshairTooltip({
  bars,
  index,
  timeframe,
  market,
  locked,
  indicators,
  flagshipVis,
  maConfigs,
  subSlots,
}: Props) {
  const bar = bars[index];
  if (!bar) return null;
  const prev = index > 0 ? bars[index - 1] : null;
  const prevBase = prev?.close || bar.open || bar.close || 1;
  const chg = bar.close - prevBase;
  const chgPct = prevBase > 0 ? (chg / prevBase) * 100 : 0;
  const dec = bar.close >= 100 ? 1 : 2;
  const volUnit = market === 'fut' ? '口' : market === 'idx' ? '億' : '張';

  // --- Section 2: 股價與均線 ---
  const body = bar.close - bar.open;
  const absBody = Math.abs(body);
  const range = Math.max(0, bar.high - bar.low);
  const upperShadow = Math.max(0, bar.high - Math.max(bar.open, bar.close));
  const lowerShadow = Math.max(0, Math.min(bar.open, bar.close) - bar.low);

  let candleText = '平盤整理';
  let candleCls = 'text-slate-200';
  if (range > 0 && absBody / range <= 0.12) {
    candleText = '十字變盤K';
    candleCls = 'text-amber-300';
  } else if (range > 0 && upperShadow > Math.max(absBody * 1.4, range * 0.45)) {
    candleText = body >= 0 ? '長上影逢壓' : '長上影收黑';
    candleCls = 'text-amber-300';
  } else if (range > 0 && lowerShadow > Math.max(absBody * 1.4, range * 0.45)) {
    candleText = body >= 0 ? '長下影承接' : '下影測支撐';
    candleCls = 'text-sky-300';
  } else if (body > 0 && range > 0 && absBody / range >= 0.65 && absBody / Math.max(1e-6, prevBase) >= 0.02) {
    candleText = '長紅強攻';
    candleCls = 'text-terminal-up font-semibold';
  } else if (body < 0 && range > 0 && absBody / range >= 0.65 && absBody / Math.max(1e-6, prevBase) >= 0.02) {
    candleText = '長黑壓回';
    candleCls = 'text-terminal-down font-semibold';
  } else if (body > 0) {
    candleText = chg >= 0 ? '紅K收漲' : '紅K反彈';
    candleCls = 'text-terminal-up';
  } else if (body < 0) {
    candleText = chg < 0 ? '黑K收跌' : '黑K拉回';
    candleCls = 'text-terminal-down';
  }

  // Compute MA values at index (or fallback to Double River short/long)
  const calcMaAt = (p: number, idx: number): number | null => {
    if (idx < p - 1 || p < 2) return null;
    let sum = 0;
    for (let k = idx - p + 1; k <= idx; k++) sum += bars[k].close;
    return sum / p;
  };
  let maSourceTag = '';
  let activeMas = maConfigs
    .filter((m) => m.enabled && m.period >= 2)
    .map((m) => ({
      label: `MA${m.period}`,
      period: m.period,
      val: calcMaAt(m.period, index),
      prevVal: index > 0 ? calcMaAt(m.period, index - 1) : null,
    }))
    .filter((m): m is { label: string; period: number; val: number; prevVal: number | null } => m.val != null)
    .sort((a, b) => a.period - b.period);

  const river = indicators.double_river;
  if (!activeMas.length && river?.smaShort?.[index] != null && river?.emaLong?.[index] != null) {
    maSourceTag = '河流均線';
    activeMas = [
      { label: '短河10', period: 10, val: river.smaShort[index], prevVal: river.smaShort[index - 1] ?? null },
      { label: '長河46', period: 46, val: river.emaLong[index], prevVal: river.emaLong[index - 1] ?? null },
    ];
  }

  let alignText = '均線交錯';
  let alignCls = 'text-slate-200';
  let slopeText = '';
  let posText = '';
  let posCls = 'text-sky-200';
  let biasText = '';
  let biasCls = 'text-rose-300';
  const maInteractions: Array<{ text: string; cls: string }> = [];

  if (activeMas.length >= 2) {
    let bullA = true;
    let bearA = true;
    let mx = -Infinity;
    let mn = Infinity;
    for (let i = 0; i < activeMas.length; i++) {
      mx = Math.max(mx, activeMas[i].val);
      mn = Math.min(mn, activeMas[i].val);
      if (i > 0) {
        if (!(activeMas[i - 1].val > activeMas[i].val)) bullA = false;
        if (!(activeMas[i - 1].val < activeMas[i].val)) bearA = false;
      }
    }
    const spreadPct = ((mx - mn) / Math.max(1e-6, bar.close)) * 100;
    if (bullA) {
      alignText = `${maSourceTag}多頭排列`;
      alignCls = 'text-terminal-up font-semibold';
    } else if (bearA) {
      alignText = `${maSourceTag}空頭排列`;
      alignCls = 'text-terminal-down font-semibold';
    } else if (spreadPct <= 1.5) {
      alignText = `${maSourceTag}均線糾結`;
      alignCls = 'text-amber-300 font-semibold';
    } else {
      alignText = `${maSourceTag}均線交錯`;
    }

    const withPrev = activeMas.filter((m) => m.prevVal != null);
    if (withPrev.length) {
      const upCnt = withPrev.filter((m) => m.val > m.prevVal!).length;
      const dnCnt = withPrev.filter((m) => m.val < m.prevVal!).length;
      const sUp = withPrev[0].val >= withPrev[0].prevVal!;
      const lUp = withPrev[withPrev.length - 1].val >= withPrev[withPrev.length - 1].prevVal!;
      if (upCnt === withPrev.length) slopeText = '全線上揚';
      else if (dnCnt === withPrev.length) slopeText = '全線下彎';
      else if (sUp && !lUp) slopeText = '短揚長壓';
      else if (!sUp && lUp) slopeText = '短壓長撐';
      else slopeText = '斜率分歧';
    }
  }

  if (activeMas.length > 0) {
    const above = activeMas.filter((m) => bar.close >= m.val);
    const below = activeMas.filter((m) => bar.close < m.val);
    if (below.length === 0) {
      posText = `站上全均線(${activeMas[0].label}~${activeMas[activeMas.length - 1].label})`;
      posCls = 'text-terminal-up';
    } else if (above.length === 0) {
      posText = `跌破全均線(${activeMas[0].label}~${activeMas[activeMas.length - 1].label})`;
      posCls = 'text-terminal-down';
    } else {
      const sup = above.reduce((a, b) => (b.val > a.val ? b : a));
      const res = below.reduce((a, b) => (b.val < a.val ? b : a));
      posText = `撐${sup.label}(${fmt(sup.val, dec)}) · 壓${res.label}(${fmt(res.val, dec)})`;
    }
    const shortM = activeMas[0];
    const bias = ((bar.close - shortM.val) / Math.max(1e-6, shortM.val)) * 100;
    const hint = bias >= 5 ? '(偏熱)' : bias <= -5 ? '(超跌)' : '';
    biasText = `${shortM.label}乖離${bias >= 0 ? '+' : ''}${bias.toFixed(1)}%${hint}`;
    biasCls = bias >= 0 ? 'text-rose-300' : 'text-emerald-300';

    for (const m of activeMas) {
      if (prev && m.prevVal != null) {
        if (prev.close <= m.prevVal && bar.close > m.val) {
          maInteractions.push({ text: `突破${m.label}`, cls: 'text-terminal-up' });
          continue;
        }
        if (prev.close >= m.prevVal && bar.close < m.val) {
          maInteractions.push({ text: `跌破${m.label}`, cls: 'text-terminal-down' });
          continue;
        }
      }
      if (bar.low <= m.val && bar.close > m.val) {
        maInteractions.push({ text: `回測${m.label}守穩`, cls: 'text-cyan-300' });
      } else if (bar.high >= m.val && bar.close < m.val) {
        maInteractions.push({ text: `觸${m.label}受壓`, cls: 'text-amber-300' });
      }
    }
  }

  // --- Section 3: 旗艦指標狀態與建議 ---
  const flRows: DiagRow[] = [];
  const pushFl = (r: DiagRow) => flRows.push(r);

  if (flagshipVis.supertrend && indicators.supertrend?.trend?.[index] != null) {
    const st = indicators.supertrend;
    const isUp = st.trend[index] === 1;
    const val = isUp ? st.up?.[index] : st.dn?.[index];
    const valStr = val != null ? fmt(val, dec) : '-';
    if (st.buySignals?.[index]) {
      pushFl({
        name: 'SuperTrend', dotColor: '#22c55e', statusText: `★翻多轉折 (${valStr})`,
        statusCls: 'text-terminal-up font-semibold', adviceText: `翻多買進轉折，可沿支撐 ${valStr} 偏多切入`, adviceCls: 'text-rose-200', dir: 2,
      });
    } else if (st.sellSignals?.[index]) {
      pushFl({
        name: 'SuperTrend', dotColor: '#ef4444', statusText: `★翻空轉折 (${valStr})`,
        statusCls: 'text-terminal-down font-semibold', adviceText: `翻空轉折出現，跌破 ${valStr} 建議減碼或賣出`, adviceCls: 'text-emerald-200', dir: -2,
      });
    } else if (isUp) {
      pushFl({
        name: 'SuperTrend', dotColor: '#22c55e', statusText: `多頭支撐 (${valStr})`,
        statusCls: 'text-rose-300', adviceText: `守穩 ${valStr} 可續抱偏多，跌破宜停利`, adviceCls: 'text-rose-200', dir: 1,
      });
    } else {
      pushFl({
        name: 'SuperTrend', dotColor: '#ef4444', statusText: `空頭壓制 (${valStr})`,
        statusCls: 'text-emerald-300', adviceText: `上檔壓力 ${valStr}，突破翻多前保守觀望`, adviceCls: 'text-emerald-200', dir: -1,
      });
    }
  }

  if (flagshipVis.kdjSwing && indicators.kdj_swing) {
    const kdj = indicators.kdj_swing;
    const isDb = Boolean(kdj.doubleBreak?.[index]);
    const tl = kdj.targetLine?.[index];
    const kLow = kdj.swingLow;
    if (isDb) {
      pushFl({
        name: 'KDJ波段', dotColor: '#fde047', statusText: `▲雙重突破 · K低撐 ${kLow ? fmt(kLow, dec) : '-'}`,
        statusCls: 'text-yellow-300 font-semibold', adviceText: '雙重突破買訊啟動，強勢表態可順勢買進', adviceCls: 'text-yellow-200', dir: 2,
      });
    } else if (tl != null && bar.close > tl) {
      pushFl({
        name: 'KDJ波段', dotColor: '#38bdf8', statusText: `突破對標(買) · K低撐 ${kLow ? fmt(kLow, dec) : '-'}`,
        statusCls: 'text-sky-300 font-semibold', adviceText: '突破對標買點成立，守穩突破價可偏多布局', adviceCls: 'text-sky-200', dir: 2,
      });
    } else if (tl != null) {
      pushFl({
        name: 'KDJ波段', dotColor: '#f59e0b', statusText: `對標壓 ${fmt(tl, dec)} · K低撐 ${kLow ? fmt(kLow, dec) : '-'}`,
        statusCls: 'text-amber-300', adviceText: `未站上對標壓 ${fmt(tl, dec)} 前，勿追高待帶量突破`, adviceCls: 'text-amber-200', dir: 0,
      });
    }
  }

  if (flagshipVis.doubleRiver && river?.smaShort?.[index] != null && river?.emaLong?.[index] != null) {
    const s = river.smaShort[index];
    const l = river.emaLong[index];
    if (s >= l && bar.close > s) {
      pushFl({
        name: '雙河流', dotColor: '#f59e0b', statusText: '多河強勢',
        statusCls: 'text-rose-300', adviceText: '站穩多河上緣，波段強勢建議續抱偏多', adviceCls: 'text-rose-200', dir: 1,
      });
    } else if (s >= l) {
      pushFl({
        name: '雙河流', dotColor: '#f59e0b', statusText: '多河支撐',
        statusCls: 'text-rose-300', adviceText: `回測多河支撐帶，守穩長河 ${fmt(l, dec)} 可偏多承接`, adviceCls: 'text-rose-200', dir: 1,
      });
    } else if (bar.close < s) {
      pushFl({
        name: '雙河流', dotColor: '#06b6d4', statusText: '空河弱勢',
        statusCls: 'text-emerald-300', adviceText: '沿空河下壓走弱，空手觀望勿急搶反彈', adviceCls: 'text-emerald-200', dir: -1,
      });
    } else {
      pushFl({
        name: '雙河流', dotColor: '#06b6d4', statusText: '空河反壓',
        statusCls: 'text-emerald-300', adviceText: `反彈遇長河上壓 ${fmt(l, dec)}，未有效站上勿追高`, adviceCls: 'text-emerald-200', dir: -1,
      });
    }

    const tb = river.trendBlocks?.[index];
    const tbMap: Record<number, [string, string, string, string, string, number]> = {
      1: ['1.強多加速', '#ef4444', 'text-terminal-up font-semibold', '強多加速主升段，續抱不預設高點', 'text-rose-200', 2],
      2: ['2.多頭回檔', '#f97316', 'text-amber-300', '多頭回檔修正，留意均線止穩低接點', 'text-amber-200', 1],
      3: ['3.多轉空警訊', '#facc15', 'text-yellow-300', '高檔轉弱警訊，建議先行減碼並設停利', 'text-yellow-200', -1],
      4: ['7.河道糾結', '#94a3b8', 'text-slate-300', '多空河道糾結震盪，耐心等待突破方向', 'text-slate-300', 0],
      5: ['5.空頭反彈', '#22d3ee', 'text-cyan-300', '空方跌深反彈，遇壓建議短線調節不戀戰', 'text-cyan-200', 0],
      6: ['6.空轉多契機', '#38bdf8', 'text-sky-300', '空轉多築底契機，站穩確認可分批試多', 'text-sky-200', 1],
      7: ['4.強空下殺', '#10b981', 'text-terminal-down font-semibold', '空頭加速下殺區，嚴控風險觀望勿接刀', 'text-emerald-200', -2],
    };
    const ti = tb ? tbMap[tb] : null;
    if (ti) {
      pushFl({ name: '趨勢區塊', dotColor: ti[1], statusText: ti[0], statusCls: ti[2], adviceText: ti[3], adviceCls: ti[4], dir: ti[5] });
    }
  }

  if (flagshipVis.atrTrail && indicators.atr_trail) {
    const ls = indicators.atr_trail.longStop?.[index];
    const ss = indicators.atr_trail.shortStop?.[index];
    const isUp = ls != null && bar.close >= ls;
    const val = isUp ? ls : ss;
    if (val != null) {
      pushFl({
        name: 'ATR軌道', dotColor: isUp ? '#f472b6' : '#2dd4bf',
        statusText: `${isUp ? '多頭保護' : '空頭壓制'} (${fmt(val, dec)})`,
        statusCls: isUp ? 'text-rose-300' : 'text-emerald-300',
        adviceText: isUp ? `以 ${fmt(val, dec)} 為移動停利防守，未破續抱偏多` : `ATR 壓力在 ${fmt(val, dec)}，未突破前宜保守`,
        adviceCls: isUp ? 'text-rose-200' : 'text-emerald-200',
        dir: isUp ? 1 : -1,
      });
    }
  }

  if (flagshipVis.bestAutoMa && indicators.best_auto_ma?.series?.[index] != null) {
    const bma = indicators.best_auto_ma;
    const mv = bma.series[index];
    const above = bar.close >= mv;
    const modeLbl = bma.isPlateau ? '高原' : '最佳';
    pushFl({
      name: '最佳均線', dotColor: '#fbbf24',
      statusText: `MA${bma.bestMa}(${modeLbl}) ${fmt(mv, dec)} · ${above ? '股價大於均線 ↑' : '股價於均線下'}`,
      statusCls: above ? 'text-rose-300 font-semibold' : 'text-emerald-300',
      adviceText: above
        ? `收盤站穩 MA${bma.bestMa}(${fmt(mv, dec)}) 之上，續抱偏多操作`
        : `位處 MA${bma.bestMa}(${fmt(mv, dec)}) 之下，待放量站上均線再進場`,
      adviceCls: above ? 'text-rose-200' : 'text-emerald-200',
      dir: above ? 1 : -1,
    });
  }

  const netFl = flRows.reduce((s, r) => s + r.dir, 0);
  let flBadge = '多空拉鋸 · 觀望為主';
  let flBadgeCls = 'bg-amber-500/15 text-amber-300 border-amber-400/40';
  let flSummary = '多空旗艦指標分歧，建議待關鍵價位突破或共振訊號同步再出手';
  let flSummaryCls = 'text-amber-200';
  if (netFl >= 4) {
    flBadge = '多方強勢 · 建議偏買';
    flBadgeCls = 'bg-rose-500/20 text-rose-300 border-rose-400/50';
    flSummary = '多數核心旗艦共振看多，可順勢買進或續抱並沿均線／ATR保護防守';
    flSummaryCls = 'text-rose-200';
  } else if (netFl >= 2) {
    flBadge = '結構偏多 · 逢回偏買';
    flBadgeCls = 'bg-rose-500/15 text-rose-200 border-rose-400/35';
    flSummary = '整體多頭架構佔優，不宜過度追高，回測支撐守穩可分批偏多操作';
    flSummaryCls = 'text-rose-200';
  } else if (netFl <= -4) {
    flBadge = '空方主導 · 建議賣出/避開';
    flBadgeCls = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50';
    flSummary = '空方壓制訊號高度一致，建議減碼出清、嚴設停損並空手觀望';
    flSummaryCls = 'text-emerald-200';
  } else if (netFl <= -2) {
    flBadge = '結構偏空 · 宜減碼觀望';
    flBadgeCls = 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35';
    flSummary = '上檔均線與軌道反壓仍在，反彈不急追高，宜保守控管持股水位';
    flSummaryCls = 'text-emerald-200';
  }

  // --- Section 4: 副圖指標狀態與建議 ---
  const subRows: DiagRow[] = [];
  for (const stype of subSlots) {
    if (stype === 'tower' && indicators.tower?.items?.[index]) {
      const sd = indicators.tower.items[index];
      const stMap: Record<number, string> = {
        1: '買盤', 2: '賣盤', 3: '回檔', 4: '反彈', 5: '高檔鈍化', 6: '止穩抗跌', 7: '多空轉折', 8: '築底復甦', 9: '空方盤跌',
      };
      const stTxt = stMap[sd.stateCode] || (sd.trend === 1 ? '多頭紅' : '空頭綠');
      if (sd.isBestBuy) {
        subRows.push({
          name: '寶塔線(3)', dotColor: '#facc15', statusText: `多頭紅 · ${stTxt} · ★最佳買點`,
          statusCls: 'text-yellow-300 font-semibold', adviceText: '翻紅起漲訊號，可分批偏多進場', adviceCls: 'text-yellow-200', dir: 2,
        });
      } else if (sd.trend === 1) {
        subRows.push({
          name: '寶塔線(3)', dotColor: '#ef4444', statusText: `多頭紅 · ${stTxt}`,
          statusCls: 'text-rose-300', adviceText: '多頭買盤延續，續抱偏多操作', adviceCls: 'text-rose-200', dir: 1,
        });
      } else {
        subRows.push({
          name: '寶塔線(3)', dotColor: '#10b981', statusText: `空頭綠 · ${stTxt}`,
          statusCls: 'text-emerald-300', adviceText: '空頭賣盤主導，保守觀望勿急接刀', adviceCls: 'text-emerald-200', dir: -1,
        });
      }
    } else if (stype === 'bbp_rsi' && indicators.bbp_rsi?.items?.[index]) {
      const sd = indicators.bbp_rsi.items[index];
      const rTxt = `RSI ${sd.rsi1.toFixed(1)} · BBP ${sd.bbpAsRsi.toFixed(1)}`;
      if (sd.plot20) {
        subRows.push({
          name: '牛熊力道(5,20)', dotColor: '#ef4444', statusText: `多進 (${rTxt})`,
          statusCls: 'text-terminal-up font-semibold', adviceText: '牛市力道啟動，偏多進場／續抱', adviceCls: 'text-rose-200', dir: 2,
        });
      } else if (sd.plot21) {
        subRows.push({
          name: '牛熊力道(5,20)', dotColor: '#22c55e', statusText: `空進 (${rTxt})`,
          statusCls: 'text-terminal-down font-semibold', adviceText: '空方力道轉強，宜減碼或避險觀望', adviceCls: 'text-emerald-200', dir: -2,
        });
      } else if (sd.plot12 || sd.plot14) {
        subRows.push({
          name: '牛熊力道(5,20)', dotColor: '#c026d3', statusText: `${sd.plot14 ? '多頭趨勢' : '共同買點'} (${rTxt})`,
          statusCls: 'text-rose-300 font-semibold', adviceText: '多方買訊共振，可留意切入機會', adviceCls: 'text-rose-200', dir: 1,
        });
      } else {
        const bull = sd.rsi1 >= 50 && sd.bbpAsRsi >= 50;
        subRows.push({
          name: '牛熊力道(5,20)', dotColor: bull ? '#facc15' : '#22d3ee',
          statusText: `${bull ? '雙線站上50軸' : '多空震盪'} (${rTxt})`,
          statusCls: bull ? 'text-rose-300' : 'text-amber-300',
          adviceText: bull ? '多方格局佔優，拉回守支撐偏多' : '牛熊力道拉鋸，待共振訊號明朗',
          adviceCls: bull ? 'text-rose-200' : 'text-amber-200',
          dir: bull ? 1 : 0,
        });
      }
    } else if (stype === 'rs_macd' && indicators.rs_macd?.items?.[index]) {
      const sd = indicators.rs_macd.items[index];
      const bull = sd.oscType === 3;
      subRows.push({
        name: 'RS-MACD', dotColor: bull ? '#ef4444' : '#10b981',
        statusText: `OSC ${sd.osc} · RSI短 ${sd.rsiShort}`,
        statusCls: bull ? 'text-terminal-up font-semibold' : 'text-emerald-300',
        adviceText: bull ? '動能加速偏多，順勢操作續抱' : '動能偏弱，宜保守控管部位',
        adviceCls: bull ? 'text-rose-200' : 'text-emerald-200',
        dir: bull ? 2 : -1,
      });
    }
  }

  const netSub = subRows.reduce((s, r) => s + r.dir, 0);
  const subBadge =
    netSub >= 2 ? '副圖共振偏多' : netSub <= -2 ? '副圖共振偏空' : netSub > 0 ? '略偏多操作' : netSub < 0 ? '略偏空保守' : '震盪觀望';
  const subBadgeCls =
    netSub >= 1
      ? 'bg-rose-500/20 text-rose-300 border-rose-400/50'
      : netSub <= -1
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
        : 'bg-amber-500/15 text-amber-300 border-amber-400/40';

  return (
    <div className="pointer-events-none absolute left-2 top-2 z-20 w-[268px] max-h-[calc(100%-16px)] overflow-y-auto rounded-lg border border-slate-700/90 bg-[#0d111a]/95 backdrop-blur-sm p-2.5 shadow-2xl text-[10px] leading-snug">
      {/* 1. Date + OHLCV */}
      <div className="flex items-center justify-between font-mono text-xs font-bold text-white border-b border-slate-800 pb-1 mb-1">
        <span>
          {bar.tradeDate.replace(/-/g, '/')} ({timeframe === '1D' ? '日K' : timeframe})
        </span>
        {locked && <span className="text-[10px] text-amber-300">📌鎖定</span>}
      </div>
      <div className="space-y-0.5 font-mono text-[10.5px] tabular-nums">
        <div className="flex justify-between"><span className="text-slate-400">開盤</span><span className="text-terminal-up">{fmt(bar.open, dec)}</span></div>
        <div className="flex justify-between"><span className="text-slate-400">最高</span><span className="text-terminal-up">{fmt(bar.high, dec)}</span></div>
        <div className="flex justify-between"><span className="text-slate-400">最低</span><span className="text-terminal-down">{fmt(bar.low, dec)}</span></div>
        <div className="flex justify-between">
          <span className="text-slate-400">收盤</span>
          <span className={chg >= 0 ? 'text-terminal-up font-semibold' : 'text-terminal-down font-semibold'}>
            {fmt(bar.close, dec)} ({chgPct >= 0 ? '+' : ''}{chgPct.toFixed(2)}%)
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-400">成交量</span>
          <span className="text-slate-200">{Math.round(bar.volume).toLocaleString()} {volUnit}</span>
        </div>
      </div>

      {/* 2. 股價與均線 */}
      <div className="border-t border-slate-800 pt-1.5 mt-1.5 space-y-0.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-sky-300 font-semibold shrink-0">股價與均線</span>
          <span className="text-right truncate">
            <span className={candleCls}>{candleText}</span>
            <span className="text-slate-600 mx-1">|</span>
            <span className={alignCls}>{alignText}</span>
            {slopeText && <span className="text-slate-400 ml-1">{slopeText}</span>}
          </span>
        </div>
        {posText && (
          <div className="flex items-center justify-between gap-1 text-[9.5px]">
            <span className={`${posCls} truncate`}>{posText}</span>
            <span className={`font-mono ${biasCls} shrink-0`}>{biasText}</span>
          </div>
        )}
        {maInteractions.length > 0 && (
          <div className="text-[9.5px] flex flex-wrap gap-x-1">
            <span className="text-slate-500">均線互動:</span>
            {maInteractions.slice(0, 2).map((a, i) => (
              <span key={i} className={a.cls}>{a.text}</span>
            ))}
          </div>
        )}
      </div>

      {/* 3. 旗艦指標狀態與建議 */}
      {flRows.length > 0 && (
        <div className="border-t border-slate-800 pt-1.5 mt-1.5 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-amber-300 font-semibold shrink-0">旗艦指標狀態與建議</span>
            <span className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold ${flBadgeCls}`}>{flBadge}</span>
          </div>
          <div className={`px-1.5 py-1 rounded bg-slate-900/80 border border-slate-800 ${flSummaryCls} text-[9.5px]`}>
            綜合分析：{flSummary}
          </div>
          {flRows.map((r, i) => (
            <div key={i} className="space-y-0.5">
              <div className="flex items-start justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-slate-300 shrink-0">
                  <i className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: r.dotColor }} />
                  {r.name}
                </span>
                <span className={`${r.statusCls} text-right`}>{r.statusText}</span>
              </div>
              <div className={`${r.adviceCls} text-[9.5px] pl-2.5`}>建議：{r.adviceText}</div>
            </div>
          ))}
        </div>
      )}

      {/* 4. 副圖指標狀態與建議 */}
      {subRows.length > 0 && (
        <div className="border-t border-slate-800 pt-1.5 mt-1.5 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-sky-300 font-semibold">副圖指標狀態與建議</span>
            <span className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold ${subBadgeCls}`}>{subBadge}</span>
          </div>
          {subRows.map((r, i) => (
            <div key={i} className="space-y-0.5">
              <div className="flex items-start justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-slate-300 shrink-0">
                  <i className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: r.dotColor }} />
                  {r.name}
                </span>
                <span className={`${r.statusCls} text-right`}>{r.statusText}</span>
              </div>
              <div className={`${r.adviceCls} text-[9.5px] pl-2.5`}>建議：{r.adviceText}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
