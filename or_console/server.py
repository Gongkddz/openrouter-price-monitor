from __future__ import annotations

import os
import secrets
import sys
import threading
import time
import urllib.parse
import webbrowser
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __version__
from .service import REPO, ConflictError, ConsoleError, ConsoleService
from .updater import UpdateError, Updater
from .paths import data_root, static_dir


class ManagementKeyBody(BaseModel):
    key: str = Field(min_length=1, max_length=500)


class KeyUpdateBody(BaseModel):
    tracked: bool | None = None
    alias: str | None = Field(default=None, max_length=60)
    archived: bool | None = None


class JobBody(BaseModel):
    kind: str
    expected_version: int | None = None


class DownloadBody(BaseModel):
    version: str = Field(min_length=1, max_length=50)


class SettingsBody(BaseModel):
    currency: str | None = None
    auto_refresh_minutes: int | None = None


class OpenUrlBody(BaseModel):
    url: str = Field(min_length=8, max_length=1000)


class OpenPathBody(BaseModel):
    target: str


def _error(exc: Exception) -> JSONResponse:
    if isinstance(exc, ConflictError):
        code = 409
    elif isinstance(exc, ConsoleError):
        code = 400
    else:
        code = 500
    return JSONResponse({"detail": str(exc)}, status_code=code)


def create_app(service: ConsoleService | None = None, token: str | None = None, bootstrap: bool = False) -> FastAPI:
    svc = service or ConsoleService()
    console_token = token or secrets.token_urlsafe(32)
    stop_event = threading.Event()

    def fx_loop() -> None:
        while not stop_event.wait(30 * 60):
            try:
                svc.refresh_fx()
            except Exception:
                pass

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        svc._ensure_config()
        if bootstrap:
            threading.Thread(target=fx_loop, name="or-fx-refresh", daemon=True).start()
        yield
        stop_event.set()

    app = FastAPI(title="OR Console", version=__version__, docs_url=None, redoc_url=None, lifespan=lifespan)
    app.state.service = svc
    app.state.console_token = console_token
    app.state.bootstrap = bootstrap

    @app.middleware("http")
    async def local_auth(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            if not secrets.compare_digest(request.headers.get("x-console-token", ""), console_token):
                return JSONResponse({"detail": "本地会话令牌无效，请从应用窗口重新打开。"}, status_code=401)
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response

    # status / settings ---------------------------------------------------
    @app.get("/api/health")
    def health():
        return {"ok": True, "version": __version__}

    @app.get("/api/status")
    def status():
        return svc.status()

    @app.get("/api/settings")
    def get_settings():
        return svc.settings()

    @app.patch("/api/settings")
    def patch_settings(body: SettingsBody):
        try:
            return svc.update_settings(body.model_dump(exclude_none=True))
        except Exception as exc:
            return _error(exc)

    # credentials ---------------------------------------------------------
    @app.post("/api/management-key")
    def set_management_key(body: ManagementKeyBody):
        try:
            verification = svc.set_management_key(body.key)
            return {"credential": svc.credential_status(), "verification": verification, "status": svc.status()}
        except Exception as exc:
            return _error(exc)

    @app.post("/api/management-key/verify")
    def verify_management_key():
        try:
            verification = svc.verify_management_key()
            return {"credential": svc.credential_status(), "verification": verification}
        except Exception as exc:
            return _error(exc)

    @app.delete("/api/management-key")
    def delete_management_key():
        try:
            return {"credential": svc.remove_management_key()}
        except Exception as exc:
            return _error(exc)

    @app.post("/api/management-key/import-legacy")
    def import_legacy_key():
        try:
            verification = svc.import_legacy_key()
            return {"credential": svc.credential_status(), "verification": verification}
        except Exception as exc:
            return _error(exc)

    # key registry --------------------------------------------------------
    @app.get("/api/keys")
    def list_keys():
        return svc.list_keys()

    @app.post("/api/keys/sync")
    def sync_keys():
        try:
            return svc.sync_keys()
        except Exception as exc:
            return _error(exc)

    @app.patch("/api/keys/{key_id:path}")
    def update_key(key_id: str, body: KeyUpdateBody):
        try:
            return svc.update_key(key_id, tracked=body.tracked, alias=body.alias, archived=body.archived)
        except Exception as exc:
            return _error(exc)

    @app.delete("/api/keys/{key_id:path}")
    def remove_key(key_id: str):
        try:
            return svc.update_key(key_id, archived=True)
        except Exception as exc:
            return _error(exc)

    # analytics / pricing -------------------------------------------------
    @app.get("/api/overview")
    def overview(days: int = Query(30, ge=1, le=365), scope: str = "all"):
        try:
            return svc.overview(scope=scope, days=days)
        except Exception as exc:
            return _error(exc)

    @app.get("/api/usage")
    def usage(days: int = Query(30, ge=1, le=365), scope: str = "all", breakdowns: bool = True):
        try:
            return svc.get_usage(days=days, scope=scope, breakdowns=breakdowns)
        except Exception as exc:
            return _error(exc)

    @app.get("/api/prices")
    def prices(scope: str = "all"):
        try:
            return svc.price_analysis(scope=scope)
        except Exception as exc:
            return _error(exc)

    @app.post("/api/fx/refresh")
    def refresh_fx_sync():
        return svc.submit_job("refresh-fx")

    # rules ---------------------------------------------------------------
    @app.get("/api/rules")
    def get_rules():
        return svc.get_rules()

    @app.put("/api/rules")
    def put_rules(body: dict):
        try:
            return svc.update_rules(body)
        except Exception as exc:
            return _error(exc)

    # routing / jobs ------------------------------------------------------
    @app.get("/api/routing")
    def routing():
        return svc.route_page()

    @app.get("/api/jobs")
    def jobs(limit: int = Query(30, ge=1, le=100)):
        return {"jobs": svc.store.list_jobs(limit)}

    @app.post("/api/jobs")
    def submit_job(body: JobBody):
        allowed = {"refresh-data", "sync-usage", "simulate-route", "apply-route", "refresh-fx", "download-update"}
        if body.kind not in allowed:
            raise HTTPException(400, "不支持的任务类型")
        try:
            return svc.submit_job(body.kind, expected_version=body.expected_version)
        except Exception as exc:
            return _error(exc)

    @app.get("/api/jobs/{job_id}")
    def job(job_id: str):
        found = svc.store.get_job(job_id)
        if not found:
            raise HTTPException(404, "任务不存在")
        return found

    @app.get("/api/events")
    def events(limit: int = Query(300, ge=1, le=1000)):
        return {"events": svc.events(limit)}

    # updates / system ----------------------------------------------------
    @app.get("/api/updates/check")
    def check_updates():
        try:
            result = Updater(REPO, __version__).check()
            svc.store.set_setting("update_expected_version", result.get("latest") or "")
            return result
        except UpdateError as exc:
            return JSONResponse({"detail": str(exc)}, status_code=502)
        except Exception as exc:
            return _error(exc)

    @app.post("/api/updates/download")
    def download_update(body: DownloadBody):
        svc.store.set_setting("update_expected_version", body.version)
        return svc.submit_job("download-update")

    @app.post("/api/system/open-url")
    def open_url(body: OpenUrlBody):
        parsed = urllib.parse.urlparse(body.url)
        allowed_hosts = {"github.com", "openrouter.ai", "platform.deepseek.com"}
        if parsed.scheme != "https" or parsed.hostname not in allowed_hosts:
            raise HTTPException(400, "只允许打开受信任的 HTTPS 页面")
        webbrowser.open(body.url)
        return {"opened": True}

    @app.post("/api/system/open-path")
    def open_path(body: OpenPathBody):
        if body.target != "updates":
            raise HTTPException(400, "不支持的目录")
        target = data_root() / "updates"
        target.mkdir(parents=True, exist_ok=True)
        try:
            os.startfile(str(target))  # type: ignore[attr-defined]
        except Exception as exc:
            return _error(ConsoleError(f"无法打开更新目录：{exc}"))
        return {"opened": True, "path": str(target)}

    # frontend ------------------------------------------------------------
    dist = static_dir()
    assets = dist / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

    @app.get("/", include_in_schema=False)
    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str = ""):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found")
        index = dist / "index.html"
        if not index.exists():
            return HTMLResponse(
                "<h1>OR Console</h1><p>前端尚未构建，请在 desktop 目录运行 npm run build。</p>",
                status_code=503,
            )
        if path and (dist / path).is_file():
            return FileResponse(dist / path)
        html = index.read_text(encoding="utf-8")
        inject = (
            "<script>window.__CONSOLE_TOKEN__=" + __import__("json").dumps(console_token)
            + ";window.__CONSOLE_BOOT__=" + __import__("json").dumps({"version": __version__, "repo": REPO})
            + ";</script>"
        )
        return HTMLResponse(html.replace("</head>", inject + "</head>"))

    return app


def main() -> None:
    import uvicorn

    token = secrets.token_urlsafe(24)
    port = int(os.environ.get("OR_CONSOLE_PORT", "8765"))
    url = f"http://127.0.0.1:{port}/"
    from .paths import state_dir

    (state_dir() / "dev-console.json").write_text(
        __import__("json").dumps({"url": url, "token": token}), encoding="utf-8"
    )
    print(f"OR Console dev server: {url}")
    app = create_app(token=token, bootstrap=True)
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
