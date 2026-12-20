from __future__ import annotations

import hashlib
import json
import re
import urllib.error
import urllib.request
from pathlib import Path

from . import __version__
from .paths import data_root


class UpdateError(RuntimeError):
    pass


def _ver_tuple(value: str) -> tuple[int, ...]:
    parts = re.findall(r"\d+", str(value).lstrip("vV"))
    return tuple(int(x) for x in parts[:4]) or (0,)


def is_newer(latest: str, current: str) -> bool:
    return _ver_tuple(latest) > _ver_tuple(current)


class Updater:
    def __init__(self, repo: str = "Gongkddz/openrouter-price-monitor", current: str = __version__):
        self.repo = repo
        self.current = current
        self.api = f"https://api.github.com/repos/{repo}"

    def _json(self, url: str) -> dict:
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/vnd.github+json", "User-Agent": "OR-Console-Updater"},
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                raise UpdateError("GitHub 上还没有已发布的 Release。") from exc
            raise UpdateError(f"检查 GitHub Release 失败（HTTP {exc.code}）。") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise UpdateError(f"无法连接 GitHub：{exc}") from exc

    def check(self) -> dict:
        release = self._json(self.api + "/releases/latest")
        tag = str(release.get("tag_name") or "").strip()
        latest = tag.lstrip("vV")
        assets = []
        for asset in release.get("assets") or []:
            assets.append(
                {
                    "name": asset.get("name"),
                    "size": asset.get("size"),
                    "download_url": asset.get("browser_download_url"),
                    "url": asset.get("url"),
                }
            )
        return {
            "current": self.current,
            "latest": latest,
            "tag": tag,
            "has_update": bool(latest) and is_newer(latest, self.current),
            "release_url": release.get("html_url") or f"https://github.com/{self.repo}/releases",
            "published_at": release.get("published_at"),
            "notes": release.get("body") or "",
            "assets": assets,
            "checked_at": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        }

    def _pick_assets(self, release: dict) -> tuple[dict, dict | None]:
        assets = release.get("assets") or []
        package = next(
            (
                a
                for a in assets
                if str(a.get("name") or "").lower().endswith(".zip")
                and "windows" in str(a.get("name") or "").lower()
                and "sha" not in str(a.get("name") or "").lower()
            ),
            None,
        )
        if not package:
            raise UpdateError("最新 Release 中没有 Windows 便携包。请前往 Release 页面手动下载。")
        sums = next((a for a in assets if str(a.get("name") or "").upper() == "SHA256SUMS.TXT"), None)
        return package, sums

    def _download_to(self, asset: dict, target: Path, progress=None) -> str:
        target.parent.mkdir(parents=True, exist_ok=True)
        partial = target.with_suffix(target.suffix + ".part")
        req = urllib.request.Request(
            asset["browser_download_url"],
            headers={"User-Agent": "OR-Console-Updater", "Accept": "application/octet-stream"},
        )
        digest = hashlib.sha256()
        total = int(asset.get("size") or 0)
        received = 0
        try:
            with urllib.request.urlopen(req, timeout=60) as response, partial.open("wb") as handle:
                while True:
                    chunk = response.read(1024 * 256)
                    if not chunk:
                        break
                    handle.write(chunk)
                    digest.update(chunk)
                    received += len(chunk)
                    if progress:
                        progress(received, total)
            partial.replace(target)
        except Exception as exc:
            try:
                partial.unlink()
            except OSError:
                pass
            raise UpdateError(f"下载更新失败：{exc}") from exc
        return digest.hexdigest()

    def download(self, expected_version: str, progress=None) -> dict:
        check = self.check()
        if expected_version and str(expected_version).lstrip("vV") != str(check["latest"]).lstrip("vV"):
            raise UpdateError("Release 刚刚发生变化，请重新检查更新。")
        release = self._json(self.api + "/releases/tags/" + str(check["tag"]))
        package, sums = self._pick_assets(release)
        filename = Path(str(package["name"])).name
        target = data_root() / "updates" / filename

        def report(received: int, total: int) -> None:
            if progress:
                progress(f"正在下载 {filename}：{received / 1_048_576:.1f} / {max(total, 1) / 1_048_576:.1f} MB")

        actual_hash = self._download_to(package, target, report)
        verified = None
        if sums:
            expected_hash = None
            try:
                request = urllib.request.Request(sums["browser_download_url"], headers={"User-Agent": "OR-Console-Updater"})
                with urllib.request.urlopen(request, timeout=20) as response:
                    sums_text = response.read().decode("utf-8-sig", "replace")
                for line in sums_text.splitlines():
                    bits = line.strip().split()
                    if len(bits) >= 2 and bits[-1].lstrip("*") == filename:
                        expected_hash = bits[0].lower()
                        break
            except Exception:
                expected_hash = None
            if expected_hash:
                verified = expected_hash == actual_hash.lower()
                if not verified:
                    target.unlink(missing_ok=True)
                    raise UpdateError("下载文件的 SHA-256 与 Release 的 SHA256SUMS.txt 不一致，已删除。")
        return {
            "version": check["latest"],
            "filename": filename,
            "path": str(target),
            "size": target.stat().st_size,
            "sha256": actual_hash,
            "checksum_verified": verified,
            "release_url": check["release_url"],
            "note": "已下载完整便携包。退出本程序后解压到新目录即可使用；本程序不会自动覆盖正在运行的版本。",
        }
