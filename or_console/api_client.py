from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable


API = "https://openrouter.ai/api/v1"


class UpstreamError(RuntimeError):
    def __init__(self, status: int | None, message: str):
        self.status = status
        super().__init__(message)


def _redact(text: str) -> str:
    import re

    return re.sub(r"sk-or-[A-Za-z0-9_\-]+", "sk-or-***", text)


class OpenRouterManagementClient:
    """Allow-listed management client.

    This class deliberately has no generic request method and no inference method.
    It cannot spend credits on model calls. The preset metadata update endpoint uses
    the management credential and is only called by route-optimizer.py.
    """

    def __init__(self, get_key: Callable[[], str], api_base: str = API, timeout: float = 45.0):
        self._get_key = get_key
        self.api_base = api_base.rstrip("/")
        self.timeout = timeout

    def _request(self, method: str, path: str, body: dict | None = None, *, auth: bool) -> dict:
        allowed = (
            path == "/models"
            or path.startswith("/models/")
            or path.startswith("/presets/")
            or path.startswith("/analytics/")
            or path.startswith("/keys")
        )
        if not allowed:
            raise ValueError("该接口不在允许列表中")
        headers = {"Accept": "application/json", "User-Agent": "OR-Console/1.0"}
        data = None
        if auth:
            headers["Authorization"] = "Bearer " + self._get_key()
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.api_base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            try:
                detail = exc.read().decode("utf-8", "replace")[:500]
            except OSError:
                detail = ""
            message = _redact(detail)
            if exc.code in (401, 403):
                hint = "凭据无效或没有这项权限。请确认使用的是 OpenRouter 的 Management Key。"
            else:
                hint = "OpenRouter 请求失败。"
            raise UpstreamError(exc.code, f"{hint}（HTTP {exc.code}）{message}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise UpstreamError(None, f"无法连接 OpenRouter：{_redact(str(exc))}") from exc
        except ValueError as exc:
            raise UpstreamError(None, "OpenRouter 返回了无法解析的数据。") from exc

    # Catalogue / pricing ------------------------------------------------
    def endpoints(self, model: str, *, auth: bool = True) -> list[dict]:
        path = "/models/" + urllib.parse.quote(model, safe="/") + "/endpoints"
        payload = self._request("GET", path, auth=auth)
        return list(((payload.get("data") or {}).get("endpoints") or []))

    def models(self) -> list[dict]:
        return list(self._request("GET", "/models", auth=False).get("data") or [])

    # Presets ------------------------------------------------------------
    def get_preset(self, slug: str) -> dict:
        payload = self._request("GET", "/presets/" + urllib.parse.quote(slug, safe=""), auth=True)
        designated = (payload.get("data") or {}).get("designated_version") or {}
        return {
            "version": designated.get("version"),
            "config": designated.get("config") or {},
        }

    # Analytics ----------------------------------------------------------
    def analytics_meta(self) -> dict:
        return self._request("GET", "/analytics/meta", auth=True)

    def analytics_query(self, body: dict) -> list[dict]:
        payload = self._request("POST", "/analytics/query", body, auth=True)
        return list(((payload.get("data") or {}).get("data") or []))

    # Key metadata (never inference secrets) -----------------------------
    def list_keys(self) -> list[dict]:
        items: list[dict] = []
        offset = 0
        for _ in range(20):
            payload = self._request("GET", f"/keys?offset={offset}&limit=100", auth=True)
            data = payload.get("data")
            batch = data if isinstance(data, list) else []
            items.extend(x for x in batch if isinstance(x, dict))
            if len(batch) < 100:
                break
            offset += 100
        return items

    # Used only to prove that a pasted credential is a management key.
    def verify_management(self) -> dict:
        self.analytics_meta()
        return {"ok": True}


def num(value: Any) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def day_of(row: dict) -> str:
    raw = row.get("created_at__day") or row.get("date__day") or row.get("date") or row.get("created_at") or ""
    return str(raw)[:10]
