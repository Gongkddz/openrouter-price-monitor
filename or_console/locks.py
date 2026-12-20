from __future__ import annotations

import os
import time
from contextlib import contextmanager
from pathlib import Path

from .paths import state_dir


class OperationBusy(RuntimeError):
    pass


class ProcessLock:
    def __init__(self, name: str = "operations"):
        self.path = state_dir() / f"{name}.lock"
        self._fd: int | None = None

    def acquire(self, *, blocking: bool = False, timeout: float = 0.0) -> "ProcessLock":
        import msvcrt

        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(self.path), os.O_RDWR | os.O_CREAT, 0o600)
        if os.path.getsize(self.path) == 0:
            os.write(fd, b"0")
        deadline = time.monotonic() + max(timeout, 0)
        while True:
            try:
                os.lseek(fd, 0, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                self._fd = fd
                return self
            except OSError:
                if blocking and time.monotonic() < deadline:
                    time.sleep(0.15)
                    continue
                os.close(fd)
                raise OperationBusy("另一个巡检、刷新或写回任务正在运行，请稍后重试。")

    def release(self) -> None:
        if self._fd is None:
            return
        import msvcrt

        try:
            os.lseek(self._fd, 0, os.SEEK_SET)
            msvcrt.locking(self._fd, msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        finally:
            try:
                os.close(self._fd)
            except OSError:
                pass
            self._fd = None


@contextmanager
def operation_lock(*, blocking: bool = False, timeout: float = 0.0):
    lock = ProcessLock().acquire(blocking=blocking, timeout=timeout)
    try:
        yield lock
    finally:
        lock.release()
