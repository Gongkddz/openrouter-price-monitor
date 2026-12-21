from __future__ import annotations

import copy
import json
import os
import re
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from . import __version__
from .api_client import OpenRouterManagementClient, UpstreamError, day_of, num
from .credentials import (
    CredentialStoreError,
    KeyringCredentialStore,
    mask_key,
    read_legacy_file,
)
from .locks import OperationBusy, operation_lock
from .market import fetch_fx, read_cached_fx
from .optimizer_bridge import run_optimizer
from .paths import config_path, data_root, resource_root, state_dir
from .store import Store, utc_now


REPO = "Gongkddz/openrouter-price-monitor"

DEFAULT_POLICY = {
    "days": 7,
    "health_hours": 6.0,
    "profile_hours": 24.0,
    "profile_prior_tokens": 2_000_000,
    "min_uptime": 99.0,
    "min_requests": 5,
    "max_incomplete": 0.30,
    "min_improvement": 0.10,
    "max_writes_per_day": 2,
    "min_write_interval_hours": 6.0,
    "max_providers": 5,
}

POLICY_RANGES = {
    "days": (1, 90),
    "health_hours": (0.1, 168),
    "profile_hours": (0.1, 744),
    "profile_prior_tokens": (0, 1_000_000_000),
    "min_uptime": (0, 100),
    "min_requests": (1, 1_000_000),
    "max_incomplete": (0, 1),
    "min_improvement": (0, 1),
    "max_writes_per_day": (0, 100),
    "min_write_interval_hours": (0, 744),
    "max_providers": (0, 500),
}

USAGE_METRICS = [
    "request_count",
    "tokens_prompt",
    "tokens_completion",
    "cached_tokens",
    "uncached_input_tokens",
    "total_usage",
]


class ConsoleError(RuntimeError):
    pass


class ConflictError(ConsoleError):
    pass


def _is_peak_now(cfg: dict) -> bool:
    now = datetime.now(timezone.utc)
    if now.weekday() >= 5:
        return False
    holidays = (cfg.get("priceBands") or {}).get("holidaysUTC") or []
    if now.strftime("%Y-%m-%d") in holidays:
        return False
    hm = now.strftime("%H:%M")
    return "01:00" <= hm < "04:00" or "06:00" <= hm < "10:00"


class ConsoleService:
    def __init__(
        self,
        store: Store | None = None,
        credential_store=None,
        client_factory=None,
        probe_factory=None,
        fx_fetcher=None,
        optimizer_runner=None,
    ):
        self.store = store or Store()
        self.creds = credential_store or KeyringCredentialStore()
        self.client_factory = client_factory or (lambda: OpenRouterManagementClient(self.require_key))
        self.probe_factory = probe_factory or (lambda candidate: OpenRouterManagementClient(lambda: candidate))
        self.fx_fetcher = fx_fetcher or fetch_fx
        self.optimizer_runner = optimizer_runner or run_optimizer
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="or-job")
        self._memo: dict[str, tuple[float, Any]] = {}
        self._memo_lock = threading.Lock()
        self._credential_error = ""
        self._ensure_config()
        self._migrate_legacy()

    # configuration / credentials ---------------------------------------
    def _ensure_config(self) -> None:
        local = data_root() / "config.json"
        if local.exists():
            return
        source = resource_root() / "config.example.json"
        if not source.exists():
            source = resource_root() / "config.json"
        if source.exists():
            local.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, local)

    def load_config(self) -> dict:
        return json.loads(config_path().read_text(encoding="utf-8-sig"))

    def save_config(self, cfg: dict) -> None:
        target = data_root() / "config.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        backup = state_dir() / f"config-backup-{datetime.now():%Y%m%d-%H%M%S}.json"
        if target.exists():
            shutil.copyfile(target, backup)
        tmp = target.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, target)

    def _migrate_legacy(self) -> None:
        try:
            if self.creds.get():
                return
            value = read_legacy_file(self.load_config())
            if value:
                self.creds.set(value)
        except (CredentialStoreError, OSError, ValueError) as exc:
            self._credential_error = str(exc)

    def stored_management_key(self) -> str | None:
        try:
            value = self.creds.get()
        except CredentialStoreError as exc:
            self._credential_error = str(exc)
            return None
        return value.strip() if value else None

    def require_key(self) -> str:
        stored = self.stored_management_key()
        if stored:
            return stored
        if self.store.get_setting("ignore_legacy_key", False):
            raise ConsoleError("尚未配置管理 Key。请到“API Key”页面添加 OpenRouter 的 Management Key。")
        legacy = read_legacy_file(self.load_config())
        if legacy:
            return legacy
        raise ConsoleError("尚未配置管理 Key。请到“API Key”页面添加 OpenRouter 的 Management Key。")

    def credential_status(self) -> dict:
        try:
            stored = self.creds.get()
            self._credential_error = ""
        except CredentialStoreError as exc:
            stored = None
            self._credential_error = str(exc)
        cfg = self.load_config()
        legacy_present = bool(read_legacy_file(cfg))
        ignored = bool(self.store.get_setting("ignore_legacy_key", False))
        source = "credential-manager" if stored else ("legacy-file" if legacy_present and not ignored else "")
        key = stored or (read_legacy_file(cfg) if source == "legacy-file" else None)
        verification = self.store.get_setting("management_verification", {}) or {}
        return {
            "configured": bool(key),
            "source": source,
            "source_label": {"credential-manager": "Windows 凭据管理器", "legacy-file": "旧版明文文件（待迁移）"}.get(
                source, "未配置"
            ),
            "masked": mask_key(key),
            "legacy_file_present": legacy_present,
            "legacy_ignored": ignored,
            "vault_error": self._credential_error,
            "verification": verification,
        }

    def set_management_key(self, candidate: str) -> dict:
        candidate = candidate.strip()
        if not candidate:
            raise ConsoleError("请输入 Management Key。")
        if any(ch.isspace() for ch in candidate) or len(candidate) < 16:
            raise ConsoleError("这不像一个有效的 OpenRouter Management Key，请从 Management Keys 页面重新复制。")
        probe = self.probe_factory(candidate)
        try:
            probe.verify_management()
        except UpstreamError as exc:
            raise ConsoleError(
                "验证失败。这里只能填写 Settings → Management Keys 创建的 Management Key，不能填写调用模型的 Key。"
                + str(exc)
            ) from exc
        try:
            self.creds.set(candidate)
        except CredentialStoreError as exc:
            raise ConsoleError(str(exc)) from exc
        self.store.set_setting("ignore_legacy_key", False)
        self._credential_error = ""
        return self.verify_management_key()

    def verify_management_key(self) -> dict:
        self.require_key()
        cfg = self.load_config()
        client = self.client_factory()
        try:
            client.analytics_meta()
        except UpstreamError as exc:
            raise ConsoleError(str(exc)) from exc
        capabilities = {"analytics": True, "preset_read": False, "preset_write_available": False, "keys_list": False}
        slug = str(((cfg.get("preset") or {}).get("slug") or "")).strip()
        if slug:
            try:
                client.get_preset(slug)
                capabilities["preset_read"] = True
                capabilities["preset_write_available"] = True
            except UpstreamError:
                pass
        try:
            client.list_keys()
            capabilities["keys_list"] = True
        except UpstreamError:
            pass
        info = {
            "ok": True,
            "at": utc_now(),
            "capabilities": capabilities,
            "scope": self.store.get_setting("workspace_scope", "unknown"),
        }
        self.store.set_setting("management_verification", info)
        return info

    def remove_management_key(self) -> dict:
        try:
            self.creds.delete()
        except CredentialStoreError as exc:
            raise ConsoleError(str(exc)) from exc
        self.store.set_setting("ignore_legacy_key", True)
        self.store.set_setting("management_verification", {})
        return self.credential_status()

    def import_legacy_key(self) -> dict:
        legacy = read_legacy_file(self.load_config())
        if not legacy:
            raise ConsoleError("没有找到可导入的旧版明文 Key 文件。")
        return self.set_management_key(legacy)

    def clear_fx_memo(self) -> None:
        with self._memo_lock:
            self._memo.clear()

    # rules --------------------------------------------------------------
    def effective_policy(self) -> dict:
        raw = self.load_config().get("policy") or {}
        out = dict(DEFAULT_POLICY)
        for key in DEFAULT_POLICY:
            if key in raw:
                if key == "max_providers":
                    value = raw[key]
                    if isinstance(value, bool) or value is None:
                        continue
                    try:
                        number = float(value)
                    except (TypeError, ValueError):
                        continue
                    if number < 0 or number > 500 or not number.is_integer():
                        continue
                    out[key] = int(number)
                    continue
                try:
                    out[key] = type(DEFAULT_POLICY[key])(raw[key])
                except (TypeError, ValueError):
                    pass
        return out

    def get_rules(self) -> dict:
        cfg = self.load_config()
        return {
            "model": str(cfg.get("model") or ""),
            "familyPrefix": str(cfg.get("familyPrefix") or ""),
            "officialTag": str(cfg.get("officialTag") or ""),
            "presetSlug": str(((cfg.get("preset") or {}).get("slug") or "")),
            "holidaysUTC": list(((cfg.get("priceBands") or {}).get("holidaysUTC") or [])),
            "ignoredTags": list(cfg.get("ignoredTags") or []),
            "roles": {"C_min_images": int((cfg.get("roles") or {}).get("C_min_images") or 0)},
            "capabilities": copy.deepcopy(cfg.get("capabilities") or {}),
            "policy": self.effective_policy(),
            "policy_defaults": DEFAULT_POLICY,
            "scope_notes": {
                "ignoredTags": "只影响巡检提醒，不影响路由优化器是否选入端点。",
                "capabilities_roles": "只影响巡检快照中的图片角色最优展示，不参与路由准入。",
                "holidaysUTC": "同时影响巡检的价格带与路由优化的官方空闲价还原；节假日需人工维护。",
                "preset": "预设写回使用管理 Key。修改规则不会自动试算或更新预设。",
            },
        }

    def update_rules(self, body: dict) -> dict:
        cfg = self.load_config()
        new = copy.deepcopy(cfg)
        if "model" in body:
            model = str(body["model"]).strip()
            if not model or len(model) > 200 or any(ch.isspace() for ch in model):
                raise ConsoleError("兜底模型名格式不正确。")
            new["model"] = model
        if "familyPrefix" in body:
            val = str(body["familyPrefix"]).strip()
            if len(val) > 120:
                raise ConsoleError("模型族前缀过长。")
            new["familyPrefix"] = val
        if "officialTag" in body:
            val = str(body["officialTag"]).strip()
            if len(val) > 100 or any(ch.isspace() for ch in val):
                raise ConsoleError("官方端点 tag 格式不正确。")
            new["officialTag"] = val
        if "presetSlug" in body:
            slug = str(body["presetSlug"]).strip()
            if not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", slug):
                raise ConsoleError("预设 slug 只能包含字母、数字、点、下划线和连字符。")
            new.setdefault("preset", {})["slug"] = slug
        if "holidaysUTC" in body:
            values = body["holidaysUTC"]
            if not isinstance(values, list):
                raise ConsoleError("节假日必须是日期列表。")
            cleaned = []
            for item in values:
                try:
                    parsed = date.fromisoformat(str(item))
                except ValueError as exc:
                    raise ConsoleError(f"节假日日期格式错误：{item}") from exc
                cleaned.append(parsed.isoformat())
            new.setdefault("priceBands", {})["holidaysUTC"] = sorted(set(cleaned))
        if "ignoredTags" in body:
            values = body["ignoredTags"]
            if not isinstance(values, list) or any(not isinstance(v, str) or len(v) > 160 for v in values):
                raise ConsoleError("忽略的标签必须是文本列表。")
            new["ignoredTags"] = sorted({v.strip() for v in values if v.strip()})
        if "roles" in body:
            try:
                images = int((body["roles"] or {}).get("C_min_images"))
            except (TypeError, ValueError) as exc:
                raise ConsoleError("C 角色图片上限必须是整数。") from exc
            if not 0 <= images <= 1_000_000:
                raise ConsoleError("C 角色图片上限超出范围。")
            new.setdefault("roles", {})["C_min_images"] = images
        if "capabilities" in body:
            caps = body["capabilities"]
            if not isinstance(caps, dict) or len(caps) > 1000:
                raise ConsoleError("人工能力表格式不正确。")
            cleaned_caps = {}
            for tag, value in caps.items():
                if not isinstance(tag, str) or not tag.strip() or len(tag) > 160:
                    raise ConsoleError("人工能力表的端点 tag 不正确。")
                try:
                    images = int((value or {}).get("images"))
                except (TypeError, ValueError) as exc:
                    raise ConsoleError(f"{tag} 的图片上限必须是整数。") from exc
                if not 0 <= images <= 1_000_000:
                    raise ConsoleError(f"{tag} 的图片上限超出范围。")
                cleaned_caps[tag.strip()] = {"images": images}
            new["capabilities"] = cleaned_caps
        if "policy" in body:
            policy = body["policy"]
            if not isinstance(policy, dict):
                raise ConsoleError("优化规则格式不正确。")
            merged = self.effective_policy()
            for key, (lo, hi) in POLICY_RANGES.items():
                if key not in policy:
                    continue
                try:
                    value = float(policy[key])
                except (TypeError, ValueError) as exc:
                    raise ConsoleError(f"规则 {key} 必须是数字。") from exc
                if not lo <= value <= hi:
                    raise ConsoleError(f"规则 {key} 必须在 {lo}–{hi} 之间。")
                if key in ("days", "min_requests", "max_writes_per_day", "profile_prior_tokens", "max_providers"):
                    if abs(value - int(value)) > 1e-9:
                        raise ConsoleError(f"规则 {key} 必须是整数。")
                    value = int(value)
                merged[key] = value
            new["policy"] = merged
        self.save_config(new)
        self.clear_fx_memo()
        return self.get_rules()

    # keys ---------------------------------------------------------------
    def _key_row(self, row) -> dict:
        item = dict(row)
        raw_hash = item.get("key_hash") or ""
        return {
            "id": item["key_id"],
            "fingerprint": (raw_hash[:8] + "…" + raw_hash[-6:]) if len(raw_hash) > 16 else (raw_hash or item["key_id"]),
            "remote_name": item["remote_name"],
            "alias": item.get("alias") or "",
            "display_name": item.get("alias") or item["remote_name"],
            "tracked": bool(item["tracked"]),
            "archived": bool(item["archived"]),
            "status": item["status"],
            "filterable": bool(item["filterable"]),
            "metadata": json.loads(item.get("metadata") or "{}"),
            "last_synced": item.get("last_synced"),
        }

    def list_keys(self) -> dict:
        with self.store.read() as conn:
            rows = conn.execute(
                "SELECT * FROM key_registry ORDER BY archived ASC, tracked DESC, "
                "COALESCE(NULLIF(alias,''), remote_name) COLLATE NOCASE"
            ).fetchall()
        keys = [self._key_row(row) for row in rows]
        return {"keys": keys, "tracked_count": sum(1 for k in keys if k["tracked"] and not k["archived"])}

    def sync_keys(self) -> dict:
        self.require_key()
        try:
            items = self.client_factory().list_keys()
        except UpstreamError as exc:
            raise ConsoleError(
                "无法读取调用 Key 清单。当前管理 Key 可能没有“查看 API Keys”权限，"
                "或只限定了工作区；可到 OpenRouter 调整权限后重试。" + str(exc)
            ) from exc
        now = utc_now()
        seen: set[str] = set()
        with self.store.transaction() as conn:
            for item in items:
                raw_hash = str(item.get("hash") or "").strip()
                numeric_id = item.get("id")
                key_id = raw_hash or (str(numeric_id) if numeric_id is not None else "")
                if not key_id:
                    continue
                seen.add(key_id)
                # GET /keys returns the user-facing name in `name` and the masked
                # sk-or-… string in `label`. Never use the masked secret as a name.
                remote_name = str(item.get("name") or item.get("label") or f"Key {key_id[:8]}")
                meta_keys = ("disabled", "limit", "limit_remaining", "usage", "usage_daily",
                             "usage_weekly", "usage_monthly", "byok_usage_monthly", "created_at", "updated_at")
                metadata = {k: item[k] for k in meta_keys if k in item}
                conn.execute(
                    "INSERT INTO key_registry(key_id,key_hash,remote_name,tracked,status,filterable,metadata,first_seen,last_synced) "
                    "VALUES(?,?,?,0,'active',1,?,?,?) ON CONFLICT(key_id) DO UPDATE SET "
                    "key_hash=excluded.key_hash, remote_name=excluded.remote_name, metadata=excluded.metadata, "
                    "status='active', filterable=1, last_synced=excluded.last_synced",
                    (key_id, raw_hash or key_id, remote_name, json.dumps(metadata, ensure_ascii=False), now, now),
                )
            if seen:
                placeholders = ",".join("?" for _ in seen)
                conn.execute(
                    f"UPDATE key_registry SET status='missing' WHERE key_id NOT IN ({placeholders}) AND archived=0",
                    tuple(seen),
                )
        result = self.list_keys()
        result["synced"] = len(seen)
        result["synced_at"] = now
        self.store.set_setting("keys_synced_at", now)
        return result

    def update_key(self, key_id: str, *, tracked: bool | None = None, alias: str | None = None,
                   archived: bool | None = None) -> dict:
        with self.store.read() as conn:
            row = conn.execute("SELECT * FROM key_registry WHERE key_id=?", (key_id,)).fetchone()
        if not row:
            raise ConsoleError("没有找到这个本地 Key 登记。")
        current = self._key_row(row)
        new_alias = current["alias"] if alias is None else str(alias).strip()[:60]
        new_tracked = current["tracked"] if tracked is None else bool(tracked)
        new_archived = current["archived"] if archived is None else bool(archived)
        if new_tracked and not current["filterable"]:
            raise ConsoleError("这个 Key 缺少可用于筛选的稳定标识，只能出现在账单分布里。")
        if new_archived:
            new_tracked = False
        with self.store.transaction() as conn:
            conn.execute(
                "UPDATE key_registry SET alias=?, tracked=?, archived=? WHERE key_id=?",
                (new_alias, int(new_tracked), int(new_archived), key_id),
            )
        return self.list_keys()

    def _key_by_scope(self, scope: str) -> dict | None:
        if scope == "all":
            return None
        key_id = scope[4:] if scope.startswith("key:") else scope
        with self.store.read() as conn:
            row = conn.execute("SELECT * FROM key_registry WHERE key_id=?", (key_id,)).fetchone()
        if not row:
            raise ConsoleError("所选 Key 的本地登记不存在，可能已移除。请重新选择“全部 Key”。")
        item = self._key_row(row)
        if not item["filterable"]:
            raise ConsoleError("这个 Key 缺少稳定标识，无法单独筛选。")
        return item

    def _scope_filter(self, scope: str) -> list[dict]:
        key = self._key_by_scope(scope)
        if not key:
            return []
        raw = self.store.get_setting("_unused", None)
        # The key hash is the stable filter value documented for api_key_id.
        with self.store.read() as conn:
            row = conn.execute("SELECT key_hash,key_id FROM key_registry WHERE key_id=?", (key["id"],)).fetchone()
        value = (row["key_hash"] if row else None) or key["id"]
        return [{"field": "api_key_id", "operator": "eq", "value": value}]

    # market / FX --------------------------------------------------------
    def refresh_fx(self) -> dict:
        result = self.fx_fetcher(self.store)
        cached = read_cached_fx(self.store)
        if result.get("error") and cached:
            result = dict(cached)
            result["stale"] = True
        elif not result.get("error"):
            self.store.set_setting("latest_fx", result)
        self.clear_fx_memo()
        return result

    def fx_status(self) -> dict:
        cached = read_cached_fx(self.store)
        if cached:
            return cached
        return {"rate": 7.0, "source": "fallback", "at": "", "stale": True, "error": "尚未取得实时汇率。"}

    def _parse_endpoints(self, items: list[dict], official_tag: str) -> list[dict]:
        out = []
        for item in items:
            pricing = item.get("pricing") or {}
            params = item.get("supported_parameters") or []
            tag = str(item.get("tag") or "")
            try:
                pin = float(pricing.get("prompt") or 0) * 1e6
                pcache = float(pricing.get("input_cache_read") or 0) * 1e6
                pout = float(pricing.get("completion") or 0) * 1e6
            except (TypeError, ValueError):
                continue
            try:
                context = int(item.get("context_length") or item.get("max_context_length") or 0)
            except (TypeError, ValueError):
                context = 0
            try:
                maxout = int(item.get("max_completion_tokens") or 0)
            except (TypeError, ValueError):
                maxout = 0
            out.append(
                {
                    "tag": tag,
                    "slug": tag.split("/")[0],
                    "name": str(item.get("provider_name") or item.get("name") or tag.split("/")[0]),
                    "quant": str(item.get("quantization") or "unknown"),
                    "pin": pin,
                    "pcache": pcache,
                    "pout": pout,
                    "status": item.get("status"),
                    "up5": item.get("uptime_last_5m"),
                    "up30": item.get("uptime_last_30m"),
                    "context": context,
                    "maxout": maxout,
                    "tools": "tools" in params,
                    "response_format": any(k in params for k in ("response_format", "structured_outputs")),
                    "is_official": bool(official_tag and tag == official_tag),
                }
            )
        return out

    def refresh_market(self, progress=None) -> dict:
        self.require_key()
        cfg = self.load_config()
        slug = str(((cfg.get("preset") or {}).get("slug") or "")).strip()
        if not slug:
            raise ConsoleError("config.json 缺少 preset.slug。")
        if progress:
            progress("读取当前预设…")
        client = self.client_factory()
        preset = client.get_preset(slug)
        config = preset.get("config") or {}
        model = str(config.get("model") or cfg.get("model") or "").strip()
        if not model:
            raise ConsoleError("预设和 config.json 里都没有模型名。")
        if progress:
            progress("拉取端点价格与健康信号…")
        endpoint_items = client.endpoints(model, auth=True)
        official_tag = str(cfg.get("officialTag") or "")
        endpoints = self._parse_endpoints(endpoint_items, official_tag)
        public_error = ""
        official = next((e for e in endpoints if e["is_official"]), None)
        official_source = "带 Key 的端点清单" if official else ""
        public_endpoints: list[dict] = []
        if official_tag and not official:
            try:
                public_endpoints = self._parse_endpoints(client.endpoints(model, auth=False), official_tag)
                official = next((e for e in public_endpoints if e["is_official"]), None)
                official_source = "匿名公开端点清单" if official else ""
            except Exception as exc:
                public_error = str(exc)
        official_baseline = None
        is_peak = _is_peak_now(cfg)
        if official:
            factor = 0.5 if is_peak else 1.0
            official_baseline = {
                **official,
                "pin": official["pin"] * factor,
                "pcache": official["pcache"] * factor,
                "pout": official["pout"] * factor,
                "source": official_source,
            }
        now = utc_now()
        payload = {
            "fetched_at": now,
            "model": model,
            "preset_slug": slug,
            "preset": preset,
            "endpoints": endpoints,
            "official": official_baseline,
            "official_source": official_source,
            "official_error": public_error,
            "is_peak": is_peak,
        }
        self.store.set_setting("last_market", payload)
        self.store.set_setting("last_market_at", now)
        with self.store.transaction() as conn:
            conn.execute(
                "INSERT INTO price_snapshots(fetched_at, model, source, data) VALUES(?,?,?,?)",
                (now, model, "management", json.dumps(endpoints, ensure_ascii=False)),
            )
            if public_endpoints:
                conn.execute(
                    "INSERT INTO price_snapshots(fetched_at, model, source, data) VALUES(?,?,?,?)",
                    (now, model, "public", json.dumps(public_endpoints, ensure_ascii=False)),
                )
        return payload

    def market_snapshot(self) -> dict | None:
        return self.store.get_setting("last_market")

    # usage --------------------------------------------------------------
    @staticmethod
    def _window(days: int) -> tuple[str, str, str]:
        today = datetime.now(timezone.utc).date()
        start = today - timedelta(days=max(1, days) - 1)
        return start.isoformat(), today.isoformat(), (today + timedelta(days=1)).isoformat()

    def _fetch_scope(self, scope: str, days: int) -> list[dict]:
        start, _, end = self._window(days)
        payload = {
            "metrics": USAGE_METRICS,
            "dimensions": ["model"],
            "granularity": "day",
            "time_range": {"start": start + "T00:00:00Z", "end": end + "T00:00:00Z"},
            "limit": 5000,
            "group_limit": 500,
        }
        filters = self._scope_filter(scope)
        if filters:
            payload["filters"] = filters
        return self.client_factory().analytics_query(payload)

    def sync_usage(self, progress=None) -> dict:
        self.require_key()
        scopes = ["all"]
        with self.store.read() as conn:
            rows = conn.execute(
                "SELECT key_id FROM key_registry WHERE tracked=1 AND archived=0 AND filterable=1"
            ).fetchall()
        scopes += ["key:" + row["key_id"] for row in rows]
        synced = []
        with operation_lock(blocking=False):
            for scope in scopes:
                if progress:
                    progress("同步用量：" + ("全部 Key" if scope == "all" else "所选 Key"))
                rows = self._fetch_scope(scope, 31)
                aggregate: dict[tuple[str, str], dict[str, float]] = {}
                for row in rows:
                    dt = day_of(row)
                    if not dt:
                        continue
                    key = (dt, str(row.get("model") or "unknown"))
                    item = aggregate.setdefault(
                        key,
                        {"requests": 0.0, "prompt": 0.0, "cached": 0.0, "uncached": 0.0, "completion": 0.0, "usd": 0.0},
                    )
                    item["requests"] += num(row.get("request_count"))
                    item["prompt"] += num(row.get("tokens_prompt"))
                    item["cached"] += num(row.get("cached_tokens"))
                    item["uncached"] += num(row.get("uncached_input_tokens"))
                    item["completion"] += num(row.get("tokens_completion"))
                    item["usd"] += num(row.get("total_usage"))
                start, today, _ = self._window(31)
                now = utc_now()
                with self.store.transaction() as conn:
                    conn.execute(
                        "DELETE FROM usage_daily WHERE scope=? AND date>=? AND date<=?", (scope, start, today)
                    )
                    conn.executemany(
                        "INSERT INTO usage_daily(scope,date,model,requests,prompt,cached,uncached,completion,usd,updated_at) "
                        "VALUES(?,?,?,?,?,?,?,?,?,?)",
                        [
                            (scope, dt, model, v["requests"], v["prompt"], v["cached"], v["uncached"],
                             v["completion"], v["usd"], now)
                            for (dt, model), v in aggregate.items()
                        ],
                    )
                synced.append({"scope": scope, "rows": len(aggregate)})
            now = utc_now()
            self.store.set_setting("last_usage_sync", now)
        return {"synced": synced, "at": now, "days": 31}

    def _cached(self, key: str, ttl: int, loader):
        now = time.monotonic()
        with self._memo_lock:
            hit = self._memo.get(key)
            if hit and now - hit[0] < ttl:
                return copy.deepcopy(hit[1])
        value = loader()
        with self._memo_lock:
            self._memo[key] = (now, copy.deepcopy(value))
        return value

    def _breakdown_live(self, dimension: str, days: int, scope: str) -> list[dict]:
        def load():
            start, _, end = self._window(days)
            payload = {
                "metrics": USAGE_METRICS,
                "dimensions": [dimension],
                "time_range": {"start": start + "T00:00:00Z", "end": end + "T00:00:00Z"},
                "limit": 500,
                "group_limit": 500,
            }
            filters = self._scope_filter(scope)
            if filters:
                payload["filters"] = filters
            rows = self.client_factory().analytics_query(payload)
            out = []
            for row in rows:
                raw = row.get(dimension)
                label = raw if raw not in (None, "") else "未归属 / 未归因"
                out.append(
                    {
                        "name": str(label),
                        "requests": num(row.get("request_count")),
                        "prompt": num(row.get("tokens_prompt")),
                        "cached": num(row.get("cached_tokens")),
                        "completion": num(row.get("tokens_completion")),
                        "tokens": num(row.get("tokens_prompt")) + num(row.get("tokens_completion")),
                        "usd": num(row.get("total_usage")),
                    }
                )
            return sorted(out, key=lambda x: x["usd"], reverse=True)

        return self._cached(f"breakdown:{dimension}:{scope}:{days}", 90, load)

    def get_usage(self, days: int = 30, scope: str = "all", breakdowns: bool = True) -> dict:
        days = max(1, min(int(days), 365))
        self._key_by_scope(scope)
        start, today, end = self._window(days)
        with self.store.read() as conn:
            rows = conn.execute(
                "SELECT date,model,SUM(requests) requests,SUM(prompt) prompt,SUM(cached) cached,"
                "SUM(uncached) uncached,SUM(completion) completion,SUM(usd) usd "
                "FROM usage_daily WHERE scope=? AND date>=? AND date<=? GROUP BY date,model",
                (scope, start, today),
            ).fetchall()
            coverage = conn.execute(
                "SELECT MIN(date) min_date, MAX(date) max_date, COUNT(*) rows FROM usage_daily WHERE scope=?",
                (scope,),
            ).fetchone()
        rows = [dict(r) for r in rows]
        daily_map: dict[str, dict] = {}
        model_map: dict[str, dict] = {}
        totals = dict(req=0.0, prompt=0.0, cached=0.0, unc=0.0, comp=0.0, usd=0.0)
        for row in rows:
            day = row["date"]
            d = daily_map.setdefault(
                day, {"date": day, "req": 0.0, "prompt": 0.0, "cached": 0.0, "unc": 0.0, "comp": 0.0, "usd": 0.0}
            )
            m = model_map.setdefault(
                row["model"], {"name": row["model"], "req": 0.0, "prompt": 0.0, "cached": 0.0, "unc": 0.0,
                               "comp": 0.0, "usd": 0.0}
            )
            for dest in (d, m):
                dest["req"] += row["requests"]
                dest["prompt"] += row["prompt"]
                dest["cached"] += row["cached"]
                dest["unc"] += row["uncached"]
                dest["comp"] += row["completion"]
                dest["usd"] += row["usd"]
            totals["req"] += row["requests"]
            totals["prompt"] += row["prompt"]
            totals["cached"] += row["cached"]
            totals["unc"] += row["uncached"]
            totals["comp"] += row["completion"]
            totals["usd"] += row["usd"]
        totals["tokens"] = totals["prompt"] + totals["comp"]
        totals["hit"] = totals["cached"] / totals["prompt"] if totals["prompt"] else 0.0
        totals["cost_per_request"] = totals["usd"] / totals["req"] if totals["req"] else 0.0
        totals["effective_per_million"] = (
            totals["usd"] / totals["tokens"] * 1_000_000 if totals["tokens"] else 0.0
        )
        warnings: list[str] = []
        by_provider: list[dict] = []
        by_app: list[dict] = []
        by_key: list[dict] = []
        if breakdowns:
            live: dict[str, list[dict] | None] = {}
            with ThreadPoolExecutor(max_workers=3, thread_name_prefix="or-breakdown") as pool:
                pending = {
                    dim: pool.submit(self._breakdown_live, dim, days, scope)
                    for dim in ("provider", "app", "api_key_id")
                }
                for dim, future in pending.items():
                    try:
                        live[dim] = future.result()
                    except (UpstreamError, ConsoleError) as exc:
                        live[dim] = None
                        warnings.append(
                            ("供应商" if dim == "provider" else "应用" if dim == "app" else "按 Key")
                            + f" 拆分暂时无法获取：{exc}"
                        )
            by_provider = live.get("provider") or []
            by_app = live.get("app") or []
            raw_keys = live.get("api_key_id")
            if raw_keys is not None:
                try:
                    registry = self.list_keys()["keys"]
                    by_name: dict[str, list[dict]] = {}
                    for k in registry:
                        by_name.setdefault(k["remote_name"], []).append(k)
                    for item in raw_keys:
                        matches = by_name.get(item["name"], [])
                        match = matches[0] if len(matches) == 1 else None
                        by_key.append(
                            {
                                **item,
                                "key_id": match["id"] if match else None,
                                "alias": match["display_name"] if match else item["name"],
                                "tracked": match["tracked"] if match else False,
                                "ambiguous": len(matches) > 1,
                            }
                        )
                except Exception as exc:
                    warnings.append(f"按 Key 拆分暂时无法归并本地别名：{exc}")
        key_obj = self._key_by_scope(scope)
        return {
            "scope": scope,
            "scope_name": key_obj["display_name"] if key_obj else "全部可见 Key",
            "days": days,
            "from": start,
            "to": today,
            "totals": totals,
            "daily": [daily_map[k] for k in sorted(daily_map)],
            "by_model": sorted(model_map.values(), key=lambda x: x["usd"], reverse=True),
            "by_provider": by_provider,
            "by_app": by_app,
            "by_key": by_key,
            "coverage": {
                "min_date": coverage["min_date"],
                "max_date": coverage["max_date"],
                "rows": coverage["rows"],
                "last_synced": self.store.get_setting("last_usage_sync"),
            },
            "warnings": warnings,
            "cny_note": "金额原值为 USD；CNY 由界面按当前汇率折算。",
        }

    # price analysis -----------------------------------------------------
    def _family_rows(self, rows: list[dict], model: str, prefix: str) -> tuple[list[dict], str]:
        stem = re.sub(r"-\d{4,8}$", "", model)
        same = re.compile(r"^" + re.escape(stem) + r"(?:-\d{4,8})?(?::\w+)?$")
        selected = [r for r in rows if same.match(r.get("model") or "")]
        scope = f"同系列 {stem}*"
        if not selected and prefix:
            selected = [r for r in rows if (r.get("model") or "").startswith(prefix)]
            scope = f"整个 {prefix}* 家族（该系列暂无用量）"
        return selected, scope

    def _provider_hits(self, scope: str, hours: float) -> dict[str, dict]:
        def load():
            end = datetime.now(timezone.utc)
            start = end - timedelta(hours=hours)
            payload = {
                "metrics": ["tokens_prompt", "cached_tokens", "tokens_completion", "total_usage", "request_count"],
                "dimensions": ["provider"],
                "time_range": {"start": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                               "end": end.strftime("%Y-%m-%dT%H:%M:%SZ")},
                "limit": 500,
                "group_limit": 500,
            }
            filters = self._scope_filter(scope)
            if filters:
                payload["filters"] = filters
            rows = self.client_factory().analytics_query(payload)
            out: dict[str, dict] = {}
            for row in rows:
                name = str(row.get("provider") or "?")
                item = out.setdefault(name, {"prompt": 0.0, "cached": 0.0, "completion": 0.0, "usage": 0.0, "req": 0.0})
                item["prompt"] += num(row.get("tokens_prompt"))
                item["cached"] += num(row.get("cached_tokens"))
                item["completion"] += num(row.get("tokens_completion"))
                item["usage"] += num(row.get("total_usage"))
                item["req"] += num(row.get("request_count"))
            return out

        return self._cached(f"profile:{scope}:{hours}", 90, load)

    def price_analysis(self, scope: str = "all") -> dict:
        self._key_by_scope(scope)
        market = self.market_snapshot()
        if not market:
            market = self.refresh_market()
        cfg = self.load_config()
        policy = self.effective_policy()
        days = policy["days"]
        start, today, _ = self._window(days)
        with self.store.read() as conn:
            raw_rows = conn.execute(
                "SELECT date,model,requests,prompt,cached,uncached,completion,usd FROM usage_daily "
                "WHERE scope=? AND date>=? AND date<=?",
                (scope, start, today),
            ).fetchall()
        family_rows, usage_scope = self._family_rows([dict(r) for r in raw_rows], market["model"], cfg.get("familyPrefix") or "")
        totals = dict(req=0.0, prompt=0.0, cached=0.0, unc=0.0, comp=0.0, usd=0.0)
        for r in family_rows:
            totals["req"] += r["requests"]
            totals["prompt"] += r["prompt"]
            totals["cached"] += r["cached"]
            totals["unc"] += r["uncached"]
            totals["comp"] += r["completion"]
            totals["usd"] += r["usd"]
        warnings: list[str] = []
        if not totals["prompt"]:
            warnings.append("当前分析范围在统计窗口内没有该模型系列的用量，成本列为 0，暂不能用于比价。")
        global_hit = totals["cached"] / totals["prompt"] if totals["prompt"] else 0.0
        try:
            profile = self._provider_hits(scope, policy["profile_hours"])
        except Exception as exc:
            profile = {}
            warnings.append(f"按供应商的缓存画像暂时无法更新，暂按全局命中率估算：{exc}")
        prior = float(policy["profile_prior_tokens"])

        def hit_for(name: str) -> float:
            p = profile.get(name)
            if not p or not p["prompt"]:
                return global_hit
            return (p["cached"] + prior * global_hit) / (p["prompt"] + prior)

        official = market.get("official")
        off_cost = None
        if official:
            off_cost = (
                totals["unc"] * official["pin"] + totals["cached"] * official["pcache"] + totals["comp"] * official["pout"]
            ) / 1e6
        else:
            warnings.append("未取得官方谷价基准，无法判断是否严格更便宜；路由优化器也会拒绝写回。")
        entries = []
        for e in market["endpoints"]:
            hit = hit_for(e["name"])
            cost = (totals["prompt"] * (1 - hit) * e["pin"] + totals["prompt"] * hit * e["pcache"]
                    + totals["comp"] * e["pout"]) / 1e6
            up_ok = all(e[k] is None or e[k] >= policy["min_uptime"] for k in ("up5", "up30"))
            reasons = []
            if e["status"] not in (0, None):
                reasons.append(f"status={e['status']}")
            if not up_ok:
                reasons.append("在线率低于门槛")
            if not e["tools"]:
                reasons.append("不支持 tools")
            if not e["response_format"]:
                reasons.append("不支持 response_format")
            entry = {
                **e,
                "hit": hit,
                "cost": cost,
                "per_request": cost / max(totals["req"], 1),
                "delta_pct": (100 * (1 - cost / off_cost)) if off_cost else None,
                "health_reasons": reasons,
                "best_for_provider": False,
                "selected": False,
                "decision": "",
                "decision_reason": "",
            }
            entries.append(entry)
        # One cheapest endpoint per provider can enter the preset.
        best: dict[str, dict] = {}
        for e in entries:
            if e["slug"] not in best or e["cost"] < best[e["slug"]]["cost"]:
                best[e["slug"]] = e
        for e in entries:
            e["best_for_provider"] = best[e["slug"]] is e
            if e["health_reasons"]:
                e["decision"] = "health"
                e["decision_reason"] = "、".join(e["health_reasons"])
            elif off_cost is None:
                e["decision"] = "no_baseline"
                e["decision_reason"] = "缺少官方谷价基准"
            elif not (e["cost"] < off_cost - max(1e-12, abs(off_cost) * 1e-12)):
                e["decision"] = "not_cheaper"
                e["decision_reason"] = "持平或高于官方谷价"
            elif not e["best_for_provider"]:
                e["decision"] = "not_cheapest"
                e["decision_reason"] = f"同供应商已有更便宜的 {best[e['slug']]['tag']}"
            else:
                e["selected"] = True
                e["decision"] = "selected"
                e["decision_reason"] = "健康且严格低于官方谷价，为同供应商成本最低端点"
        # 与优化器共用同一条数量上限：默认只让成本最低的 5 家合格供应商进入预设。
        max_providers = int(policy.get("max_providers", DEFAULT_POLICY["max_providers"]))
        eligible_best = sorted((e for e in best.values() if e["selected"]), key=lambda x: x["cost"])
        if max_providers > 0:
            for e in eligible_best[max_providers:]:
                e["selected"] = False
                e["decision"] = "over_limit"
                e["decision_reason"] = f"超出数量上限：仅保留成本最低的 {max_providers} 家合格供应商"
        entries.sort(key=lambda x: x["cost"])
        return {
            "model": market["model"],
            "snapshot_at": market["fetched_at"],
            "preset_version": (market.get("preset") or {}).get("version"),
            "scope": scope,
            "scope_name": self._key_by_scope(scope)["display_name"] if scope != "all" else "全部可见 Key",
            "analysis_only": True,
            "usage_scope": usage_scope,
            "usage": totals,
            "global_hit": global_hit,
            "official": official,
            "official_cost": off_cost,
            "official_source": market.get("official_source") or "",
            "official_error": market.get("official_error") or "",
            "is_peak": bool(market.get("is_peak")),
            "policy": {k: policy[k] for k in ("days", "profile_hours", "profile_prior_tokens", "min_uptime")},
            "selected_count": sum(1 for e in entries if e["selected"]),
            "provider_limit": {
                "enabled": max_providers > 0,
                "max_providers": max_providers,
                "qualified_count": len(eligible_best),
                "kept_count": min(len(eligible_best), max_providers) if max_providers > 0 else len(eligible_best),
                "excluded_count": sum(1 for e in entries if e["decision"] == "over_limit"),
            },
            "entries": entries,
            "warnings": warnings,
        }

    # route --------------------------------------------------------------
    def _save_route_run(self, payload: dict, applied: bool) -> None:
        with self.store.transaction() as conn:
            conn.execute(
                "INSERT INTO route_runs(at,preset_version,target_model,applied,status,payload) VALUES(?,?,?,?,?,?)",
                (utc_now(), payload.get("preset_version"), payload.get("target_model") or payload.get("model"),
                 int(applied), payload.get("run_status") or "", json.dumps(payload, ensure_ascii=False)),
            )

    def latest_route_run(self) -> dict | None:
        with self.store.read() as conn:
            row = conn.execute("SELECT * FROM route_runs ORDER BY id DESC LIMIT 1").fetchone()
        if not row:
            return None
        item = dict(row)
        try:
            return json.loads(item["payload"])
        except (ValueError, TypeError):
            return None

    def route_page(self) -> dict:
        market = self.market_snapshot() or {}
        latest = self.latest_route_run()
        history = self.store.get_setting("noop", None)
        return {
            "latest": latest,
            "current_preset": market.get("preset") or {},
            "model": market.get("model") or self.load_config().get("model") or "",
            "policy": self.effective_policy(),
            "optimizer_scope": "全部可见 Key · 最近 %d 天" % self.effective_policy()["days"],
            "analysis_filter_does_not_apply": True,
        }

    def _job_simulate(self, progress) -> dict:
        progress("按真实用量与规则试算，不会写回预设…")
        payload = self.optimizer_runner([])
        self._save_route_run(payload, False)
        return payload

    def _job_apply(self, expected_version, progress) -> dict:
        progress("检查预设版本…")
        self.require_key()
        cfg = self.load_config()
        slug = str(((cfg.get("preset") or {}).get("slug") or "")).strip()
        current = self.client_factory().get_preset(slug)
        if current.get("version") != expected_version:
            raise ConflictError(
                f"预设已从 v{expected_version} 变为 v{current.get('version')}；为避免覆盖新变化，请重新试算后再更新。"
            )
        progress("应用推荐顺序并读回校验…")
        payload = self.optimizer_runner(["--apply"])
        applied = payload.get("_exit_code") == 2 or payload.get("run_status") == "已写回"
        self._save_route_run(payload, applied)
        return payload

    def _job_refresh(self, progress) -> dict:
        fx = self.refresh_fx()
        progress("读取预设和端点行情…")
        market = self.refresh_market(progress)
        progress("同步最近 31 天用量…")
        usage = self.sync_usage(progress)
        # Dry-run only: reads the freshly synced data, never changes the preset.
        # Folding it into the refresh keeps opening/refreshing the console a
        # single zero-click path for the user.
        route = None
        route_error = None
        try:
            route = self._job_simulate(progress)
        except Exception as exc:
            route_error = str(exc)
        return {
            "fx": fx,
            "market": {"model": market["model"], "endpoints": len(market["endpoints"]),
                       "preset_version": market["preset"].get("version"), "fetched_at": market["fetched_at"]},
            "usage": usage,
            "route": {
                "run_status": route.get("run_status"),
                "preset_version": route.get("preset_version"),
                "applied": False,
                "reasons": route.get("reasons") or [],
            } if route else None,
            "route_error": route_error,
        }

    def submit_job(self, kind: str, *, expected_version: int | None = None) -> dict:
        job_id = uuid.uuid4().hex[:12]
        labels = {"refresh-data": "刷新数据", "sync-usage": "同步用量", "simulate-route": "试算路由",
                  "apply-route": "更新预设", "refresh-fx": "刷新汇率", "download-update": "下载更新"}
        if kind not in labels:
            raise ConsoleError("未知任务类型。")
        self.store.create_job(job_id, kind, "排队中")
        self._executor.submit(self._run_job, job_id, kind, labels[kind], expected_version)
        return self.store.get_job(job_id) or {"id": job_id, "kind": kind, "status": "queued"}

    def _run_job(self, job_id: str, kind: str, label: str, expected_version: int | None) -> None:
        self.store.update_job(job_id, status="running", started_at=utc_now(), message=label + "…")

        def progress(message: str) -> None:
            self.store.update_job(job_id, message=message)

        try:
            if kind == "refresh-data":
                result = self._job_refresh(progress)
            elif kind == "sync-usage":
                progress("同步账单用量…")
                result = self.sync_usage(progress)
            elif kind == "simulate-route":
                result = self._job_simulate(progress)
            elif kind == "apply-route":
                if expected_version is None:
                    raise ConsoleError("更新前必须确认经过试算的预设版本。")
                result = self._job_apply(expected_version, progress)
            elif kind == "refresh-fx":
                progress("查询实时汇率…")
                result = self.refresh_fx()
            elif kind == "download-update":
                from .updater import Updater

                updater = Updater(REPO, __version__)
                version = str(self.store.get_setting("update_expected_version", "") or "")
                result = updater.download(version, progress)
            else:
                raise ConsoleError("未知任务类型。")
            self.store.update_job(job_id, status="succeeded", finished_at=utc_now(), message="完成", result=result)
        except (Exception, SystemExit) as exc:
            message = str(exc) or exc.__class__.__name__
            self.store.update_job(job_id, status="failed", finished_at=utc_now(), message="失败", error=message)

    # events / overview --------------------------------------------------
    def changes(self) -> list[dict]:
        path = state_dir() / "changes.jsonl"
        items = []
        try:
            for line in path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
                if not line.strip():
                    continue
                try:
                    obj = json.loads(line)
                except ValueError:
                    continue
                items.append(
                    {"source": "monitor", "at": obj.get("at"), "kind": obj.get("kind") or "EVENT",
                     "tag": obj.get("tag") or "", "detail": obj.get("detail") or ""}
                )
        except OSError:
            pass
        return items

    def events(self, limit: int = 300) -> list[dict]:
        limit = max(1, min(int(limit), 1000))
        items = self.changes()
        for job in self.store.list_jobs(limit=80):
            detail = job.get("error") or job.get("message") or ""
            items.append(
                {"source": "job", "at": job.get("finished_at") or job.get("started_at") or job.get("created_at"),
                 "kind": "JOB", "tag": job.get("kind") or "", "status": job.get("status"),
                 "detail": detail, "job_id": job.get("id")}
            )
        items.sort(key=lambda x: str(x.get("at") or ""), reverse=True)
        return items[:limit]

    def _last_check(self) -> dict:
        try:
            text = (state_dir() / "last-run.txt").read_text(encoding="utf-8-sig", errors="replace").strip()
        except OSError:
            text = ""
        return {"text": text, "at": text.split("|")[1].strip() if text.count("|") >= 3 else ""}

    def settings(self) -> dict:
        return {
            "currency": self.store.get_setting("currency", "USD"),
            "auto_refresh_minutes": self.store.get_setting("auto_refresh_minutes", 30),
            "last_usage_sync": self.store.get_setting("last_usage_sync"),
            "last_market_at": self.store.get_setting("last_market_at"),
            "keys_synced_at": self.store.get_setting("keys_synced_at"),
        }

    def update_settings(self, body: dict) -> dict:
        if "currency" in body:
            currency = str(body["currency"]).upper()
            if currency not in ("USD", "CNY"):
                raise ConsoleError("货币只能是 USD 或 CNY。")
            self.store.set_setting("currency", currency)
        if "auto_refresh_minutes" in body:
            try:
                minutes = int(body["auto_refresh_minutes"])
            except (TypeError, ValueError) as exc:
                raise ConsoleError("自动刷新间隔必须是整数分钟。") from exc
            if minutes not in (5, 15, 30, 60):
                raise ConsoleError("自动刷新间隔只支持 5、15、30 或 60 分钟。")
            self.store.set_setting("auto_refresh_minutes", minutes)
        return self.settings()

    def status(self) -> dict:
        market = self.market_snapshot() or {}
        return {
            "version": __version__,
            "repo": REPO,
            "credential": self.credential_status(),
            "fx": self.fx_status(),
            "settings": self.settings(),
            "model": market.get("model") or self.load_config().get("model") or "",
            "preset_slug": ((self.load_config().get("preset") or {}).get("slug") or ""),
            "preset_version": (market.get("preset") or {}).get("version"),
            "price_band": {"is_peak": _is_peak_now(self.load_config()),
                           "label": "高峰价格带" if _is_peak_now(self.load_config()) else "空闲价格带"},
            "market_at": market.get("fetched_at"),
            "keys_synced_at": self.store.get_setting("keys_synced_at"),
            "last_check": self._last_check(),
            "latest_route": (self.latest_route_run() or {}).get("run_status"),
            "data_dir": str(data_root()),
        }

    def overview(self, scope: str = "all", days: int = 30) -> dict:
        # The overview needs the provider split for its donut. Other breakdowns
        # are cached alongside it and reused by the usage page.
        usage = self.get_usage(days=min(days, 365), scope=scope, breakdowns=True)
        latest = self.latest_route_run()
        if latest:
            route_summary = {
                k: latest.get(k)
                for k in ("run_status", "preset_version", "target_model", "reasons", "order", "gain",
                          "new_version", "written_version", "recommended_order", "active_order",
                          "written_order", "previous_order", "applied", "same", "blocked_reason")
            }
        else:
            route_summary = None
        return {
            "usage": usage,
            "route": route_summary,
            "recent_events": self.events(limit=8),
            "last_check": self._last_check(),
            "market_at": self.store.get_setting("last_market_at"),
            "needs_sync": not usage["coverage"]["rows"],
        }

    def wait_job(self, job_id: str, timeout: float = 120.0) -> dict:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            job = self.store.get_job(job_id)
            if job and job["status"] in ("succeeded", "failed"):
                return job
            time.sleep(0.25)
        return self.store.get_job(job_id) or {"id": job_id, "status": "unknown"}
