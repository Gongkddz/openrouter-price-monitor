from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .paths import state_dir


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS key_registry (
  key_id TEXT PRIMARY KEY,
  key_hash TEXT,
  remote_name TEXT NOT NULL,
  alias TEXT,
  tracked INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  filterable INTEGER NOT NULL DEFAULT 1,
  metadata TEXT NOT NULL DEFAULT '{}',
  first_seen TEXT NOT NULL,
  last_synced TEXT
);
CREATE TABLE IF NOT EXISTS usage_daily (
  scope TEXT NOT NULL,
  date TEXT NOT NULL,
  model TEXT NOT NULL,
  requests REAL NOT NULL DEFAULT 0,
  prompt REAL NOT NULL DEFAULT 0,
  cached REAL NOT NULL DEFAULT 0,
  uncached REAL NOT NULL DEFAULT 0,
  completion REAL NOT NULL DEFAULT 0,
  usd REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, date, model)
);
CREATE TABLE IF NOT EXISTS price_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fetched_at TEXT NOT NULL,
  model TEXT NOT NULL,
  source TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_price_snapshots_model ON price_snapshots(model, fetched_at);
CREATE TABLE IF NOT EXISTS fx_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fetched_at TEXT NOT NULL,
  rate REAL NOT NULL,
  source TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS route_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  preset_version INTEGER,
  target_model TEXT,
  applied INTEGER NOT NULL DEFAULT 0,
  status TEXT,
  payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  result TEXT,
  error TEXT
);
"""


class Store:
    def __init__(self, path: Path | None = None):
        self.path = path or (state_dir() / "console.db")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.path), timeout=20, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def _init(self) -> None:
        conn = self._connect()
        try:
            conn.executescript(SCHEMA)
            conn.commit()
        finally:
            conn.close()

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    @contextmanager
    def read(self) -> Iterator[sqlite3.Connection]:
        conn = self._connect()
        try:
            yield conn
        finally:
            conn.close()

    # settings -------------------------------------------------------------
    def get_setting(self, key: str, default: Any = None) -> Any:
        with self.read() as conn:
            row = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
        if not row:
            return default
        try:
            return json.loads(row["value"])
        except (ValueError, TypeError):
            return default

    def set_setting(self, key: str, value: Any) -> None:
        with self.transaction() as conn:
            conn.execute(
                "INSERT INTO settings(key, value) VALUES(?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (key, json.dumps(value, ensure_ascii=False)),
            )

    # jobs -----------------------------------------------------------------
    def create_job(self, job_id: str, kind: str, message: str = "") -> None:
        with self.transaction() as conn:
            conn.execute(
                "INSERT INTO jobs(id, kind, status, message, created_at) VALUES(?,?,?,?,?)",
                (job_id, kind, "queued", message, utc_now()),
            )

    def update_job(self, job_id: str, **fields: Any) -> None:
        if not fields:
            return
        if "result" in fields and not isinstance(fields["result"], str):
            fields["result"] = json.dumps(fields["result"], ensure_ascii=False)
        columns = ", ".join(f"{key}=?" for key in fields)
        with self.transaction() as conn:
            conn.execute(f"UPDATE jobs SET {columns} WHERE id=?", (*fields.values(), job_id))

    def get_job(self, job_id: str) -> dict | None:
        with self.read() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
        return _job_dict(row) if row else None

    def list_jobs(self, limit: int = 30) -> list[dict]:
        with self.read() as conn:
            rows = conn.execute(
                "SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?", (max(1, min(limit, 100)),)
            ).fetchall()
        return [_job_dict(row) for row in rows]


def _job_dict(row: sqlite3.Row) -> dict:
    item = dict(row)
    for key in ("result", "error"):
        if item.get(key):
            try:
                item[key] = json.loads(item[key])
            except (ValueError, TypeError):
                pass
    return item
