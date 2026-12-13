"""Validate real historical golden fixtures against CanonicalBar schema."""

from __future__ import annotations

import json
from pathlib import Path

from shared_contracts import CanonicalBar

FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "real_market_samples.json"


def test_real_golden_fixtures_pass_canonical_contract() -> None:
    assert FIXTURE_PATH.exists(), f"Run build_golden_fixtures.py first: {FIXTURE_PATH}"
    data = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    symbols = data["symbols"]

    for expected_sym in ("2330", "TAIEX", "TPEx", "FITXN*1"):
        assert expected_sym in symbols
        entry = symbols[expected_sym]
        assert entry["barCount"] >= 60
        prev_ts = 0
        for row in entry["bars"]:
            bar = CanonicalBar.model_validate(row)
            assert bar.ts > prev_ts, f"Non-monotonic ts in {expected_sym}: {bar.trade_date}"
            prev_ts = bar.ts
