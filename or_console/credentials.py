from __future__ import annotations

import json
import os
from pathlib import Path

from .paths import data_root, resource_root


SERVICE = "openrouter-price-monitor.console"
ACCOUNT = "management-key"


class CredentialStoreError(RuntimeError):
    pass


class KeyringCredentialStore:
    """Small wrapper so tests can replace the OS credential vault."""

    def get(self) -> str | None:
        try:
            import keyring

            return keyring.get_password(SERVICE, ACCOUNT)
        except Exception as exc:  # backend missing / locked vault
            raise CredentialStoreError(f"Windows 凭据管理器不可用：{exc}") from exc

    def set(self, value: str) -> None:
        try:
            import keyring

            keyring.set_password(SERVICE, ACCOUNT, value)
        except Exception as exc:
            raise CredentialStoreError(f"无法写入 Windows 凭据管理器：{exc}") from exc

    def delete(self) -> None:
        try:
            import keyring

            try:
                keyring.delete_password(SERVICE, ACCOUNT)
            except Exception as exc:
                if "not found" not in str(exc).lower() and "不存在" not in str(exc):
                    raise
        except CredentialStoreError:
            raise
        except Exception as exc:
            raise CredentialStoreError(f"无法删除 Windows 凭据管理器中的 Key：{exc}") from exc


class MemoryCredentialStore:
    def __init__(self, value: str | None = None):
        self.value = value

    def get(self) -> str | None:
        return self.value

    def set(self, value: str) -> None:
        self.value = value

    def delete(self) -> None:
        self.value = None


def config_has_legacy_key(config: dict) -> bool:
    return bool(((config.get("preset") or {}).get("keyFile") or "").strip())


def read_legacy_file(config: dict) -> str | None:
    raw = str(((config.get("preset") or {}).get("keyFile") or "")).strip()
    if not raw:
        return None
    path = Path(raw)
    if not path.is_absolute():
        path = data_root() / path
    try:
        return path.read_text(encoding="utf-8-sig").strip() or None
    except OSError:
        return None


def mask_key(value: str | None) -> str:
    if not value:
        return ""
    tail = value[-4:] if len(value) >= 4 else value
    return f"••••••••{tail}"


def legacy_ignored() -> bool:
    return os.environ.get("OR_CONSOLE_IGNORE_LEGACY_KEY") == "1"


def resolve_management_key(config: dict, store=None) -> str:
    """Resolve the management credential: OS vault first, existing file as fallback."""
    try:
        stored = KeyringCredentialStore().get()
        if stored:
            return stored.strip()
    except CredentialStoreError:
        pass
    if not legacy_ignored():
        legacy = read_legacy_file(config)
        if legacy:
            return legacy
    raise RuntimeError("尚未配置 OpenRouter 管理 Key。请到“API Key”页面添加 Management Key。")
