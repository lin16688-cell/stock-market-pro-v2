"""Build immutable golden test fixtures strictly from REAL v1 historical market data (Zero Mock)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

V1_DATA_DIR = Path(r"C:\Users\USER\.gemini\antigravity\scratch\stock-market-pro-dashboard-src\data")
OUT_FILE = Path(__file__).resolve().parent / "fixtures" / "real_market_samples.json"

TARGETS = [
    ("2330", "tse", "2330.json", 120),
    ("TAIEX", "idx", "TAIEX.json", 120),
    ("TPEx", "idx", "TPEx.json", 120),
    ("FITXN*1", "fut", "FITXN_1.json", 120),
]


def _date_to_epoch_ms(date_str: str) -> int:
    clean = date_str.strip().replace("/", "-")
    dt = datetime.strptime(clean[:10], "%Y-%m-%d").replace(tzinfo=UTC)
    return int(dt.timestamp() * 1000)


def main() -> None:
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    bundle: dict[str, object] = {
        "sourceRepo": "lin16688-cell/stock-market-pro-dashboard@9b91be5",
        "note": "Real historical OHLCV slices extracted from v1 repo for golden verification.",
        "symbols": {},
    }
    symbols_out: dict[str, object] = {}

    for symbol, market, fname, tail_n in TARGETS:
        fp = V1_DATA_DIR / fname
        if not fp.exists():
            raise FileNotFoundError(f"Missing real v1 data file: {fp}")
        raw = json.loads(fp.read_text(encoding="utf-8"))
        klines = raw.get("kline") or raw.get("klineData") or []
        sliced = klines[-tail_n:]
        normalized = []
        for row in sliced:
            d = str(row.get("date") or "")
            o = float(row["open"])
            h = float(row["high"])
            lo = float(row["low"])
            c = float(row["close"])
            if not (o > 0 and h > 0 and lo > 0 and c > 0):
                continue
            normalized.append(
                {
                    "symbol": symbol,
                    "market": market,
                    "timeframe": "1D",
                    "ts": _date_to_epoch_ms(d),
                    "tradeDate": d.replace("/", "-"),
                    "open": o,
                    "high": max(h, o, c),
                    "low": min(lo, o, c),
                    "close": c,
                    "volume": max(0.0, float(row.get("volume") or 0.0)),
                    "amount": float(row["amount"]) if row.get("amount") is not None else None,
                    "adjOpen": float(row["adjOpen"]) if row.get("adjOpen") else None,
                    "adjHigh": float(row["adjHigh"]) if row.get("adjHigh") else None,
                    "adjLow": float(row["adjLow"]) if row.get("adjLow") else None,
                    "adjClose": float(row["adjClose"]) if row.get("adjClose") else None,
                }
            )
        symbols_out[symbol] = {
            "market": market,
            "barCount": len(normalized),
            "firstDate": normalized[0]["tradeDate"] if normalized else None,
            "lastDate": normalized[-1]["tradeDate"] if normalized else None,
            "bars": normalized,
        }

    bundle["symbols"] = symbols_out
    OUT_FILE.write_text(json.dumps(bundle, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote real golden fixtures to {OUT_FILE}")


if __name__ == "__main__":
    main()
