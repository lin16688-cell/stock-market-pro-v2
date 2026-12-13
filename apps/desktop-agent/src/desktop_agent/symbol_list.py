"""Sanitized XQ SymbolList.xml parser (never leaks local user paths to external clients)."""

from __future__ import annotations

import glob
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

DEFAULT_XQ_GLOBS = (
    r"C:\SysJust\XQLite\User\*\Data\SymbolList.xml",
    r"C:\SysJust\XQ\User\*\Data\SymbolList.xml",
)


def find_xq_symbol_list_path() -> Path | None:
    candidates: list[Path] = []
    for pattern in DEFAULT_XQ_GLOBS:
        for matched in glob.glob(pattern):
            p = Path(matched)
            if p.is_file():
                candidates.append(p)
    if not candidates:
        return None
    candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return candidates[0]


def parse_xq_symbol_list_xml(raw_bytes: bytes) -> list[dict[str, Any]]:
    """Parse Big5/UTF-8 XQ SymbolList.xml into sanitized group definitions."""
    text = raw_bytes.decode("cp950", errors="replace")
    text = re.sub(r'encoding=["\'][^"\']+["\']', 'encoding="utf-8"', text, count=1)
    root = ET.fromstring(text.encode("utf-8"))
    groups: list[dict[str, Any]] = []
    for idx, grp in enumerate(root.findall(".//Group")):
        gname = (grp.attrib.get("Name") or grp.attrib.get("name") or f"Group {idx + 1}").strip()
        symbols: list[dict[str, str]] = []
        for sym_el in grp.findall(".//Symbol"):
            raw_id = (sym_el.attrib.get("ID") or sym_el.attrib.get("id") or sym_el.text or "").strip()
            if not raw_id:
                continue
            code = raw_id.split(".")[0].strip().upper()
            name = (sym_el.attrib.get("Name") or sym_el.attrib.get("name") or "").strip()
            symbols.append({"symbol": code, "name": name})
        groups.append({"index": idx, "name": gname, "count": len(symbols), "symbols": symbols})
    return groups


def load_sanitized_xq_groups() -> dict[str, Any]:
    """Return XQ watchlist groups WITHOUT exposing local Windows filesystem or account paths."""
    path = find_xq_symbol_list_path()
    if path is None:
        return {"ok": False, "available": False, "groups": [], "reason": "XQ SymbolList.xml not found"}
    try:
        groups = parse_xq_symbol_list_xml(path.read_bytes())
        return {"ok": True, "available": True, "groupCount": len(groups), "groups": groups}
    except Exception as err:
        return {"ok": False, "available": False, "groups": [], "reason": f"Parse error: {err}"}
