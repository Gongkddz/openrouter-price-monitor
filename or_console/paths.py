from __future__ import annotations

import os
import sys
from pathlib import Path


def resource_root() -> Path:
    """Read-only files shipped with the application."""
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parent.parent


def data_root() -> Path:
    """Mutable local data. Portable builds keep it beside the executable."""
    override = os.environ.get("OR_CONSOLE_HOME")
    if override:
        return Path(override).expanduser().resolve()
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def state_dir() -> Path:
    path = data_root() / "state"
    path.mkdir(parents=True, exist_ok=True)
    return path


def config_path() -> Path:
    local = data_root() / "config.json"
    return local if local.exists() else resource_root() / "config.json"


def static_dir() -> Path:
    return resource_root() / "desktop" / "dist"


def optimizer_path() -> Path:
    bundled = resource_root() / "bridge" / "route-optimizer.py"
    if bundled.exists():
        return bundled
    local = data_root() / "route-optimizer.py"
    return local if local.exists() else resource_root() / "route-optimizer.py"
