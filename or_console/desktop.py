from __future__ import annotations

import ctypes
import socket
import secrets
import sys
import threading
import time
import urllib.request

from . import __version__
from .locks import OperationBusy, ProcessLock
from .paths import resource_root
from .server import create_app


def _show_error(text: str, title: str = "OR Console") -> None:
    try:
        ctypes.windll.user32.MessageBoxW(0, text, title, 0x10)
    except Exception:
        print(text, file=sys.stderr)


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def main() -> None:
    instance = ProcessLock("desktop-instance")
    try:
        instance.acquire()
    except OperationBusy:
        _show_error("OR Console 已经在一个窗口中运行。请切换到已打开的窗口。")
        return
    try:
        import uvicorn
        import webview

        token = secrets.token_urlsafe(32)
        port = _free_port()
        app = create_app(token=token, bootstrap=True)
        config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False)
        server = uvicorn.Server(config)
        thread = threading.Thread(target=server.run, name="or-console-http", daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                req = urllib.request.Request(base + "/api/health", headers={"X-Console-Token": token})
                with urllib.request.urlopen(req, timeout=0.5) as response:
                    if response.status == 200:
                        break
            except Exception:
                time.sleep(0.08)
        webview.create_window(
            f"OR Console · v{__version__}",
            base + "/",
            width=1380,
            height=900,
            min_size=(1080, 680),
            background_color="#F6F7F9",
            text_select=True,
        )
        icon = resource_root() / "branding" / "or-console.ico"
        webview.start(gui="edgechromium", debug=False, private_mode=False, icon=str(icon) if icon.exists() else None)
        server.should_exit = True
        thread.join(timeout=5)
    except Exception as exc:
        _show_error(f"OR Console 启动失败：\n{exc}")
    finally:
        instance.release()


if __name__ == "__main__":
    main()
