from __future__ import annotations

import json
import urllib.error
import urllib.request
from datetime import datetime
from typing import Callable

from .store import Store, utc_now


FX_SOURCES: list[tuple[str, str, Callable[[dict], float]]] = [
    ("open.er-api.com", "https://open.er-api.com/v6/latest/USD", lambda d: float(d["rates"]["CNY"])),
    (
        "cdn.jsdelivr.net",
        "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
        lambda d: float(d["usd"]["cny"]),
    ),
    ("api.frankfurter.app", "https://api.frankfurter.app/latest?from=USD&to=CNY", lambda d: float(d["rates"]["CNY"])),
    ("api.exchangerate-api.com", "https://api.exchangerate-api.com/v4/latest/USD", lambda d: float(d["rates"]["CNY"])),
]


def fetch_fx(store: Store | None = None, timeout: float = 12.0) -> dict:
    errors: list[str] = []
    for name, url, extract in FX_SOURCES:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "OR-Console/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as response:
                rate = extract(json.load(response))
            if not (1.0 < rate < 30.0):
                raise ValueError("rate out of range")
            now = datetime.now().astimezone()
            result = {"rate": rate, "source": name, "at": now.isoformat(timespec="seconds"), "stale": False}
            from .paths import state_dir

            (state_dir() / "fx.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
            if store is not None:
                with store.transaction() as conn:
                    conn.execute(
                        "INSERT INTO fx_history(fetched_at, rate, source) VALUES(?,?,?)",
                        (utc_now(), rate, name),
                    )
                    conn.execute(
                        "INSERT INTO settings(key,value) VALUES('latest_fx',?) "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (json.dumps(result, ensure_ascii=False),),
                    )
            return result
        except Exception as exc:
            errors.append(f"{name}: {type(exc).__name__}")
    cached = read_cached_fx(store)
    if cached:
        cached["stale"] = True
        cached["error"] = "所有汇率源均失败，沿用上次汇率（" + "；".join(errors) + "）"
        return cached
    return {
        "rate": 7.0,
        "source": "fallback",
        "at": "",
        "stale": True,
        "error": "无法取得汇率，暂时按 7.0 显示；USD 计算不受影响。",
    }


def read_cached_fx(store: Store | None = None) -> dict | None:
    if store is not None:
        value = store.get_setting("latest_fx")
        if isinstance(value, dict) and value.get("rate"):
            return value
    from .paths import state_dir

    try:
        value = json.loads((state_dir() / "fx.json").read_text(encoding="utf-8"))
        if value.get("rate"):
            value.setdefault("stale", True)
            return value
    except (OSError, ValueError, TypeError):
        pass
    return None
