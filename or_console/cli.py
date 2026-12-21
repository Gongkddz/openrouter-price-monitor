"""Headless entry points used by the DSH plugin.

The desktop app is a windowed PyInstaller executable, so the plugin cannot rely
on console stdout. Every command therefore writes one JSON object to --json-out
(and optionally prints it to a real stdout for local debugging/tests).
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
from pathlib import Path

from . import __version__
from .api_client import OpenRouterManagementClient, UpstreamError
from .credentials import CredentialStoreError, KeyringCredentialStore, mask_key, resolve_management_key
from .optimizer_bridge import run_optimizer


def _write_result(path: str | None, payload: dict) -> None:
    text = json.dumps(payload, ensure_ascii=False, indent=1)
    if path:
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
    if sys.stdout is not None:
        try:
            sys.stdout.write(text + "\n")
            sys.stdout.flush()
        except (OSError, ValueError):
            pass


def _load_config() -> dict:
    from .paths import data_root

    path = data_root() / "config.json"
    return json.loads(path.read_text(encoding="utf-8-sig"))


def _credential_status() -> dict:
    try:
        value = resolve_management_key(_load_config())
    except (RuntimeError, CredentialStoreError, OSError, ValueError) as exc:
        return {"configured": False, "masked": "", "error": str(exc)}
    return {"configured": bool(value), "masked": mask_key(value), "error": ""}


def _cmd_status(_args) -> dict:
    return {"ok": True, "version": __version__, "credential": _credential_status()}


def _cmd_optimize(args) -> dict:
    extra: list[str] = []
    if args.apply:
        extra.append("--apply")
    if args.report:
        extra.extend(["--report", args.report])
    if args.max_providers is not None:
        extra.extend(["--max-providers", str(args.max_providers)])
    if args.expect_version is not None:
        extra.extend(["--expect-version", str(args.expect_version)])
    if args.expect_model:
        extra.extend(["--expect-model", args.expect_model])
    payload = run_optimizer(extra)
    payload.pop("_stdout", None)
    payload["ok"] = True
    return payload


def _cmd_set_key(args) -> dict:
    if not args.key_file:
        return {"ok": False, "error": "缺少 --key-file，无法读取管理 Key。"}
    try:
        candidate = Path(args.key_file).read_text(encoding="utf-8-sig").strip()
    except OSError as exc:
        return {"ok": False, "error": f"无法读取管理 Key 临时文件：{exc}"}
    if len(candidate) < 16 or any(ch.isspace() for ch in candidate):
        return {"ok": False, "error": "这不像一个有效的 OpenRouter Management Key，请从 Management Keys 页面重新复制。"}
    try:
        OpenRouterManagementClient(lambda: candidate).analytics_meta()
    except UpstreamError as exc:
        return {
            "ok": False,
            "error": "验证失败。这里只能填写 Settings → Management Keys 创建的 Management Key，不能填写调用模型的 Key。"
            + str(exc),
        }
    except Exception as exc:  # network / TLS / unexpected upstream shape
        return {"ok": False, "error": f"验证管理 Key 时无法连接 OpenRouter：{exc}"}
    try:
        KeyringCredentialStore().set(candidate)
    except CredentialStoreError as exc:
        return {"ok": False, "error": str(exc)}
    return {"ok": True, "credential": _credential_status()}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="OR-Console --cli")
    sub = parser.add_subparsers(dest="command", required=True)
    status = sub.add_parser("status", help="JSON status and credential availability")
    status.add_argument("--json-out", default="")
    status.set_defaults(handler=_cmd_status)

    optimize = sub.add_parser("optimize", help="run route-optimizer.py without a window")
    optimize.add_argument("--apply", action="store_true")
    optimize.add_argument("--report", default="")
    optimize.add_argument("--max-providers", type=int, default=None)
    optimize.add_argument("--expect-version", type=int, default=None)
    optimize.add_argument("--expect-model", default="")
    optimize.add_argument("--json-out", default="")
    optimize.set_defaults(handler=_cmd_optimize)

    set_key = sub.add_parser("set-key", help="verify and store a Management Key in the OS vault")
    set_key.add_argument("--key-file", default="")
    set_key.add_argument("--json-out", default="")
    set_key.set_defaults(handler=_cmd_set_key)
    return parser


def main(argv: list[str] | None = None) -> int:
    # Windowed builds have no stdout/stderr; argparse and optimizer redirection
    # still expect text streams.
    if sys.stdout is None:
        sys.stdout = io.StringIO()
    if sys.stderr is None:
        sys.stderr = io.StringIO()
    parser = build_parser()
    args = parser.parse_args(argv)
    out = getattr(args, "json_out", "") or ""
    try:
        payload = args.handler(args)
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 1
        payload = {"ok": False, "error": f"命令提前退出（{code}）"}
    except Exception as exc:
        payload = {"ok": False, "error": str(exc)}
    _write_result(out, payload)
    return 0 if payload.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
