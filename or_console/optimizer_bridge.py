from __future__ import annotations

import contextlib
import io
import json
import os
import runpy
import sys
import tempfile
from pathlib import Path

from .locks import operation_lock
from .paths import data_root, optimizer_path, state_dir


def run_optimizer(extra_args: list[str] | None = None) -> dict:
    """Run the original optimizer in-process and return its structured result."""
    extra_args = list(extra_args or [])
    apply = "--apply" in extra_args
    fd, tmp_name = tempfile.mkstemp(prefix="route-", suffix=".json", dir=str(state_dir()))
    os.close(fd)
    json_path = Path(tmp_name)
    try:
        argv = ["route-optimizer.py", *extra_args, "--json-out", str(json_path)]
        stdout, stderr = io.StringIO(), io.StringIO()
        code = 0

        def _invoke() -> None:
            old_argv = sys.argv
            old_home = os.environ.get("OR_CONSOLE_HOME")
            old_lock = os.environ.get("OR_CONSOLE_LOCK_HELD")
            os.environ["OR_CONSOLE_HOME"] = str(data_root())
            if apply:
                os.environ["OR_CONSOLE_LOCK_HELD"] = "1"
            sys.argv = argv
            try:
                with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    runpy.run_path(str(optimizer_path()), run_name="__main__")
            except SystemExit as exc:
                nonlocal code
                if isinstance(exc.code, str):
                    # Optimizer uses SystemExit("说明") for safety refusals
                    # (stale snapshot, missing official price, read-back
                    # mismatch). Preserve that explanation for the UI/CLI.
                    stderr.write(exc.code)
                    code = 1
                else:
                    code = int(exc.code or 0) if isinstance(exc.code, (int, type(None))) else 1
            finally:
                sys.argv = old_argv
                if old_home is None:
                    os.environ.pop("OR_CONSOLE_HOME", None)
                else:
                    os.environ["OR_CONSOLE_HOME"] = old_home
                if old_lock is None:
                    os.environ.pop("OR_CONSOLE_LOCK_HELD", None)
                else:
                    os.environ["OR_CONSOLE_LOCK_HELD"] = old_lock

        if apply:
            with operation_lock(blocking=False):
                _invoke()
        else:
            _invoke()
        payload = None
        if json_path.exists() and json_path.stat().st_size:
            payload = json.loads(json_path.read_text(encoding="utf-8"))
        if code not in (0, 2) or payload is None:
            message = (stderr.getvalue() or stdout.getvalue() or "路由优化器没有返回结构化结果").strip()
            raise RuntimeError(message[-1800:])
        payload["_exit_code"] = code
        payload["_stdout"] = stdout.getvalue()
        return payload
    finally:
        try:
            json_path.unlink()
        except OSError:
            pass
