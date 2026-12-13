"""Global 7-category/37-symbol catalog, 14 Taiwan special rankings, and AI Investment Report generator."""

from __future__ import annotations

from typing import Any

from data_pipeline import CnyesProvider, MarketGateway
from quant_engine import QuantEngine
from shared_contracts import DataSource
from storage import MarketWarehouse

GLOBAL_CATEGORY_LABELS: dict[str, str] = {
    "global_stocks": "1. 國際股市指數",
    "global_us_futures": "2. 美股期指 (小道/小那/小SP)",
    "global_us_stocks": "3. 熱門美股",
    "global_energy": "4. 國際油價能源貴金屬",
    "global_agri": "5. 國際農產品",
    "global_crypto": "6. 數位貨幣",
    "global_rates": "7. 公債殖利率 / VIX",
}

GLOBAL_QUOTES_CATALOG: list[dict[str, Any]] = [
    {
        "symbol": "^DJI",
        "name": "道瓊指數",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:DJI:INDEX",
    },
    {
        "symbol": "^IXIC",
        "name": "NASDAQ",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:IXIC:INDEX",
    },
    {
        "symbol": "^NDX",
        "name": "NASDAQ100",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:NDX:INDEX",
    },
    {
        "symbol": "^GSPC",
        "name": "S&P 500",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:INX:INDEX",
    },
    {
        "symbol": "^SOX",
        "name": "費城半導體",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:SOX:INDEX",
    },
    {
        "symbol": "^N225",
        "name": "日經225指數",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:NKY:INDEX",
    },
    {
        "symbol": "^KS11",
        "name": "南韓綜合指數",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:KOSPI:INDEX",
    },
    {
        "symbol": "^HSI",
        "name": "恆生指數",
        "category": "global_stocks",
        "unit": "點",
        "decimals": 2,
        "cnyes": "GI:HSI:INDEX",
    },
    {
        "symbol": "YM=F",
        "name": "小道瓊期 (YM=F)",
        "category": "global_us_futures",
        "unit": "點",
        "decimals": 1,
    },
    {
        "symbol": "NQ=F",
        "name": "小那斯達克期 (NQ=F)",
        "category": "global_us_futures",
        "unit": "點",
        "decimals": 2,
    },
    {
        "symbol": "ES=F",
        "name": "小S&P500期 (ES=F)",
        "category": "global_us_futures",
        "unit": "點",
        "decimals": 2,
    },
    {
        "symbol": "RTY=F",
        "name": "小羅素2000期 (RTY=F)",
        "category": "global_us_futures",
        "unit": "點",
        "decimals": 2,
    },
    {
        "symbol": "TSM",
        "name": "台積電ADR",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:TSM:STOCK",
    },
    {
        "symbol": "NVDA",
        "name": "輝達",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:NVDA:STOCK",
    },
    {
        "symbol": "AAPL",
        "name": "蘋果",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:AAPL:STOCK",
    },
    {
        "symbol": "MSFT",
        "name": "微軟",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:MSFT:STOCK",
    },
    {
        "symbol": "TSLA",
        "name": "特斯拉",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:TSLA:STOCK",
    },
    {
        "symbol": "AMD",
        "name": "超微半導體",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:AMD:STOCK",
    },
    {
        "symbol": "AVGO",
        "name": "博通",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:AVGO:STOCK",
    },
    {
        "symbol": "META",
        "name": "Meta平台",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:META:STOCK",
    },
    {
        "symbol": "GOOGL",
        "name": "Alphabet(A)",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:GOOGL:STOCK",
    },
    {
        "symbol": "AMZN",
        "name": "亞馬遜",
        "category": "global_us_stocks",
        "unit": "USD",
        "decimals": 2,
        "cnyes": "USS:AMZN:STOCK",
    },
    {
        "symbol": "BZ=F",
        "name": "倫敦原油期 (Brent)",
        "category": "global_energy",
        "unit": "USD",
        "decimals": 2,
    },
    {"symbol": "CL=F", "name": "道瓊原油期 (WTI)", "category": "global_energy", "unit": "USD", "decimals": 2},
    {
        "symbol": "GC=F",
        "name": "現貨黃金/期 (GC=F)",
        "category": "global_energy",
        "unit": "USD",
        "decimals": 2,
    },
    {
        "symbol": "SI=F",
        "name": "現貨白銀/期 (SI=F)",
        "category": "global_energy",
        "unit": "USD",
        "decimals": 3,
    },
    {"symbol": "ZS=F", "name": "道瓊黃豆", "category": "global_agri", "unit": "USX", "decimals": 2},
    {"symbol": "ZW=F", "name": "道瓊小麥", "category": "global_agri", "unit": "USX", "decimals": 2},
    {"symbol": "ZC=F", "name": "道瓊玉米", "category": "global_agri", "unit": "USX", "decimals": 2},
    {"symbol": "CT=F", "name": "近月紐約棉花", "category": "global_agri", "unit": "USX", "decimals": 2},
    {"symbol": "BTC-USD", "name": "比特幣 BTC", "category": "global_crypto", "unit": "USD", "decimals": 2},
    {"symbol": "ETH-USD", "name": "以太幣 ETH", "category": "global_crypto", "unit": "USD", "decimals": 2},
    {"symbol": "BNB-USD", "name": "幣安幣 BNB", "category": "global_crypto", "unit": "USD", "decimals": 2},
    {"symbol": "XRP-USD", "name": "瑞波幣 XRP", "category": "global_crypto", "unit": "USD", "decimals": 4},
    {"symbol": "^VIX", "name": "VIX恐慌指數", "category": "global_rates", "unit": "點", "decimals": 2},
    {"symbol": "^TNX", "name": "美國10年公債殖利率", "category": "global_rates", "unit": "%", "decimals": 3},
    {"symbol": "^TYX", "name": "美國30年公債殖利率", "category": "global_rates", "unit": "%", "decimals": 3},
]

SPECIAL_RANKING_TABS: list[dict[str, str]] = [
    {"id": "byVol", "group": "行情", "label": "成交量排行"},
    {"id": "byGain", "group": "行情", "label": "漲幅排行"},
    {"id": "byLoss", "group": "行情", "label": "跌幅排行"},
    {"id": "strongRed", "group": "技術面", "label": "強勢紅K"},
    {"id": "highAmp", "group": "技術面", "label": "高振幅"},
    {"id": "longLowerShadow", "group": "技術面", "label": "長下影線"},
    {"id": "highYield", "group": "財務面", "label": "高殖利率"},
    {"id": "lowPe", "group": "財務面", "label": "低本益比"},
    {"id": "lowPb", "group": "財務面", "label": "低股價淨值比"},
    {"id": "foreignBuy", "group": "籌碼面", "label": "外資買超"},
    {"id": "trustBuy", "group": "籌碼面", "label": "投信買超"},
    {"id": "instTotal", "group": "籌碼面", "label": "三大法人合計"},
    {"id": "marginUp", "group": "籌碼面", "label": "融資增加"},
    {"id": "shortRatio", "group": "籌碼面", "label": "高券資比"},
]


async def fetch_global_quotes_catalog(
    cnyes: CnyesProvider,
    gateway: MarketGateway,
    *,
    category: str | None = None,
) -> dict[str, Any]:
    targets = [item for item in GLOBAL_QUOTES_CATALOG if not category or item["category"] == category]
    cnyes_map = {str(item["cnyes"]): (str(item["symbol"]), "global") for item in targets if item.get("cnyes")}
    if cnyes_map:
        try:
            fetched = await cnyes.fetch_quotes_by_cnyes_ids(cnyes_map)
            for q in fetched:
                gateway.ingest_quote(q, source=DataSource.CNYES)
        except Exception:
            pass

    snap = gateway.snapshot_quotes()
    items: list[dict[str, Any]] = []
    for meta in targets:
        sym = str(meta["symbol"])
        env = snap.get(sym)
        payload = env["payload"] if env else None
        price = payload["price"] if payload else None
        prev_c = payload.get("prevClose") if payload else None
        chg = round(price - prev_c, 4) if (price is not None and prev_c) else None
        chg_pct = round((chg / prev_c) * 100.0, 2) if (chg is not None and prev_c) else None
        items.append(
            {
                **meta,
                "price": price,
                "prevClose": prev_c,
                "change": chg,
                "changePct": chg_pct,
                "volume": payload.get("volume") if payload else None,
            }
        )
    return {
        "categories": GLOBAL_CATEGORY_LABELS,
        "selectedCategory": category or "all",
        "count": len(items),
        "items": items,
    }


def build_special_rankings(
    warehouse: MarketWarehouse,
    gateway: MarketGateway,
    *,
    tab: str = "byVol",
    limit: int = 30,
) -> dict[str, Any]:
    """Compute all 14 Taiwan special rankings from DuckDB warehouse + live Gate 1 quotes."""
    dir_map = {s["symbol"]: s for s in warehouse.search_symbols("", limit=3000)}
    live_snap = gateway.snapshot_quotes()
    symbols = warehouse.list_available_symbols()

    rows: list[dict[str, Any]] = []
    for sym in symbols:
        bars = warehouse.get_daily_bars(sym, limit=2)
        if not bars:
            continue
        last = bars[-1]
        prev = bars[-2] if len(bars) >= 2 else None
        env = live_snap.get(sym)
        p = float(env["payload"]["price"]) if env else float(last["close"])
        o = float(env["payload"].get("open") or last["open"]) if env else float(last["open"])
        h = float(env["payload"].get("high") or last["high"]) if env else float(last["high"])
        lo = float(env["payload"].get("low") or last["low"]) if env else float(last["low"])
        pc = (
            float(env["payload"].get("prevClose") or (prev["close"] if prev else o))
            if env
            else float(prev["close"] if prev else o)
        )
        vol = float(env["payload"].get("volume") or last["volume"]) if env else float(last["volume"])
        chg = round(p - pc, 2) if pc > 0 else 0.0
        chg_pct = round((chg / pc) * 100.0, 2) if pc > 0 else 0.0
        amp_pct = round(((h - lo) / pc) * 100.0, 2) if pc > 0 else 0.0
        body_pct = round(((p - o) / o) * 100.0, 2) if o > 0 else 0.0
        lower_shadow_pct = round(((min(o, p) - lo) / pc) * 100.0, 2) if pc > 0 else 0.0

        chips = warehouse.get_chips(sym, limit=1)
        c_last = chips[-1] if chips else {}
        funds = warehouse.get_fundamentals(sym, limit=1)
        f_last = funds[-1] if funds else {}
        foreign_net = float(c_last.get("foreignNet") or 0.0)
        trust_net = float(c_last.get("trustNet") or 0.0)
        dealer_net = float(c_last.get("dealerNet") or 0.0)
        margin_bal = float(c_last.get("marginBal") or 0.0)
        short_bal = float(c_last.get("shortBal") or 0.0)

        rows.append(
            {
                "symbol": sym,
                "name": dir_map.get(sym, {}).get("name") or sym,
                "market": last["market"],
                "price": p,
                "change": chg,
                "changePct": chg_pct,
                "volume": vol,
                "ampPct": amp_pct,
                "bodyPct": body_pct,
                "lowerShadowPct": lower_shadow_pct,
                "yieldRate": float(f_last.get("yieldRate") or 0.0),
                "pe": float(f_last.get("pe") or 999.0),
                "pb": float(f_last.get("pb") or 999.0),
                "foreignNet": foreign_net,
                "trustNet": trust_net,
                "instTotal": round(foreign_net + trust_net + dealer_net, 2),
                "marginChg": float(c_last.get("marginChg") or 0.0),
                "shortRatio": round((short_bal / margin_bal * 100.0), 2) if margin_bal > 0 else 0.0,
            }
        )

    sort_key_map: dict[str, tuple[str, bool]] = {
        "byVol": ("volume", True),
        "byGain": ("changePct", True),
        "byLoss": ("changePct", False),
        "strongRed": ("bodyPct", True),
        "highAmp": ("ampPct", True),
        "longLowerShadow": ("lowerShadowPct", True),
        "highYield": ("yieldRate", True),
        "lowPe": ("pe", False),
        "lowPb": ("pb", False),
        "foreignBuy": ("foreignNet", True),
        "trustBuy": ("trustNet", True),
        "instTotal": ("instTotal", True),
        "marginUp": ("marginChg", True),
        "shortRatio": ("shortRatio", True),
    }
    key_name, desc = sort_key_map.get(tab, ("volume", True))
    rows.sort(key=lambda r: float(r[key_name]), reverse=desc)
    return {
        "tab": tab,
        "tabs": SPECIAL_RANKING_TABS,
        "count": min(len(rows), limit),
        "items": rows[:limit],
    }


def build_investment_report(
    warehouse: MarketWarehouse,
    quant: QuantEngine,
    *,
    adj: bool = True,
) -> dict[str, Any]:
    """Generate full AI Investment Report: TAIEX/TPEx/FITXN*1 diagnosis + breadth + bullTop30/bearTop30."""
    dir_map = {s["symbol"]: s for s in warehouse.search_symbols("", limit=3000)}
    benchmarks: dict[str, Any] = {}
    for bench in ("TAIEX", "TPEX", "FITXN*1"):
        bars = warehouse.get_daily_bars(bench, limit=300)
        if len(bars) >= 30:
            diag = quant.evaluate_ai_score(bars, adj=adj, sensitivity="normal")
            benchmarks[bench] = {
                "symbol": bench,
                "name": dir_map.get(bench, {}).get("name") or bench,
                "close": bars[-1]["close"],
                "tradeDate": bars[-1]["tradeDate"],
                **diag,
            }

    bull_items: list[dict[str, Any]] = []
    bear_items: list[dict[str, Any]] = []
    bull_cnt = 0
    bear_cnt = 0
    neutral_cnt = 0

    for sym in warehouse.list_available_symbols():
        bars = warehouse.get_daily_bars(sym, limit=300)
        if len(bars) < 35:
            continue
        diag = quant.evaluate_ai_score(bars, adj=adj, sensitivity="normal")
        score = float(diag["aiScore"])
        chg = float(diag["changePct"])
        row = {
            "symbol": sym,
            "name": dir_map.get(sym, {}).get("name") or sym,
            "market": bars[-1]["market"],
            "close": bars[-1]["close"],
            "tradeDate": bars[-1]["tradeDate"],
            **diag,
        }
        if score > 0:
            bull_cnt += 1
            if chg > -3.5 and diag.get("bestAutoMa", {}).get("aboveBestMa", True):
                bull_items.append(row)
        elif score < 0:
            bear_cnt += 1
            if chg < 3.5:
                bear_items.append(row)
        else:
            neutral_cnt += 1

    bull_items.sort(key=lambda x: float(x["aiScore"]), reverse=True)
    bear_items.sort(key=lambda x: float(x["aiScore"]))
    total = max(1, bull_cnt + bear_cnt + neutral_cnt)
    return {
        "benchmarks": benchmarks,
        "breadth": {
            "total": bull_cnt + bear_cnt + neutral_cnt,
            "bullCount": bull_cnt,
            "bearCount": bear_cnt,
            "neutralCount": neutral_cnt,
            "bullPct": round(bull_cnt / total * 100.0, 1),
            "bearPct": round(bear_cnt / total * 100.0, 1),
        },
        "bullTop30": bull_items[:30],
        "bearTop30": bear_items[:30],
    }
