#!/usr/bin/env python3
"""Make Hindsight respect an OpenRouter @preset's provider policy, and attribute its spend.

Two patches to Hindsight 1.3.2's OpenAI-compatible provider:

1. Preset policy: Hindsight adds a request-level `provider: {"require_parameters": true}`
   whenever a call uses response_format and the endpoint is OpenRouter.  OpenRouter
   replaces a preset's whole `provider` object with the request-level one, so `order` /
   `only` / `allow_fallbacks: false` from the preset are silently dropped for Hindsight's
   retain / consolidation calls; they then go through default routing (Relace, Parasail,
   ...).  For `@preset/...` models we therefore do not inject the request-level override.
   Endpoints in the preset's `only` whitelist are required by route-optimizer.py to
   support response_format, so structured output keeps working.

2. Attribution: the OpenRouter app headers (HTTP-Referer / X-OpenRouter-Title: Hindsight)
   were only added when provider == "openrouter".  With provider=openai +
   base_url=https://openrouter.ai/api/v1 OpenRouter filed the calls under "Unknown", so
   they could not be separated from other apps when checking cost.  Add them whenever
   the base URL is OpenRouter (using the same _is_openrouter helper).

The plugin runs Hindsight from uv's cache (one snapshot per resolved install), so this
patches every cached copy it finds.  Keep this file and rerun it after a Hindsight update
(uv cache pruning may drop patched copies and future installs will contain the old code).

Permanent setup (2026-12-21): Hindsight now runs from the fixed local branch exported to
C:\\hindsight-fixed, selected by "embedPackagePath" in ~/.hindsight/coding-agent.json.
In that setup this script is only a fallback for uv-cache based runs.

Usage:
    python patches/patch_hindsight_preset_provider.py [--cache DIR] [--dry-run]
"""
import argparse
import shutil
from pathlib import Path

PROVIDER_OLD = '''        if "response_format" in call_params and _is_openrouter(self.provider, self.base_url):
            body = call_params.setdefault("extra_body", {})
            body["provider"] = {"require_parameters": True, **body.get("provider", {})}
'''

PROVIDER_NEW = '''        # A request-level `provider` object REPLACES the preset's provider policy
        # (order / only / allow_fallbacks), so injecting {"require_parameters": True}
        # for a @preset/... model silently bypasses the user's routing whitelist.
        # Presets are configured with only + allow_fallbacks=false and every allowed
        # endpoint supporting response_format, so leave their provider policy alone.
        if (
            "response_format" in call_params
            and _is_openrouter(self.provider, self.base_url)
            and not str(self.model).startswith("@preset/")
        ):
            body = call_params.setdefault("extra_body", {})
            body["provider"] = {"require_parameters": True, **body.get("provider", {})}
'''

ATTR_OLD = '''        if self.provider == "openrouter":
            default_headers = with_openrouter_attribution(default_headers)
'''

ATTR_NEW = '''        # provider=openai pointed at OpenRouter is still OpenRouter traffic. OpenRouter
        # groups traffic into apps by referer/title; the upstream Hindsight referer was
        # already registered under a misleading app name ("SmokeTest") in this account,
        # so use a dedicated referer/title to keep Hindsight's spend clearly attributable.
        if _is_openrouter(self.provider, self.base_url):
            default_headers = with_openrouter_attribution(default_headers)
            default_headers = {
                k: v for k, v in default_headers.items()
                if k.lower() not in ("http-referer", "x-title", "x-openrouter-title")
            }
            default_headers.update(OPENROUTER_ATTRIBUTION_HEADERS)
            default_headers.update({
                "HTTP-Referer": "https://github.com/dsh-local/hindsight-cost-audit",
                "X-Title": "Hindsight (DSH)",
                "X-OpenRouter-Title": "Hindsight (DSH)",
            })
'''

IMPORT_OLD = '''from hindsight_api.engine.providers.openai_compatible_headers import (
    with_openai_compatible_user_agent,
    with_openrouter_attribution,
)
'''

IMPORT_NEW = '''from hindsight_api.engine.providers.openai_compatible_headers import (
    OPENROUTER_ATTRIBUTION_HEADERS,
    with_openai_compatible_user_agent,
    with_openrouter_attribution,
)
'''

# (label, old block, new block, marker that proves the new block is already in place)
PATCHES = [
    ("导入归因常量", IMPORT_OLD, IMPORT_NEW, "OPENROUTER_ATTRIBUTION_HEADERS,\n    with_openai_compatible_user_agent,"),
    ("@preset 不覆盖 provider 策略", PROVIDER_OLD, PROVIDER_NEW, 'not str(self.model).startswith("@preset/")'),
    ("OpenRouter 归因头", ATTR_OLD, ATTR_NEW, "hindsight-cost-audit"),
]


def candidate_files(cache: Path) -> list[Path]:
    return sorted(cache.glob("*/Lib/site-packages/hindsight_api/engine/providers/openai_compatible_llm.py"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=str(Path.home() / "AppData/Local/uv/cache/archive-v0"),
                    help="uv archive cache (default: %%LOCALAPPDATA%%\\uv\\cache\\archive-v0)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    files = candidate_files(Path(args.cache))
    if not files:
        print("没有找到 hindsight_api 的 openai_compatible_llm.py；确认 Hindsight 已安装。")
        return 1
    changed = already = skipped = 0
    for f in files:
        text = f.read_text(encoding="utf-8")
        original = text
        problems = []
        for label, old, new, marker in PATCHES:
            if marker in text:
                continue
            if text.count(old) != 1:
                problems.append(label)
                continue
            text = text.replace(old, new)
        if text != original:
            backup = f.with_name(f.name + ".bak-preset-provider")
            if not backup.exists():
                if not args.dry_run:
                    shutil.copy2(f, backup)
            if not args.dry_run:
                f.write_text(text, encoding="utf-8")
            changed += 1
            print(f"{'将修补' if args.dry_run else '已修补'}  {f}")
        elif problems:
            skipped += 1
            print(f"跳过（未匹配到预期代码块：{'、'.join(problems)}） {f}")
        else:
            already += 1
            print(f"已是最新  {f}")
    print(f"\n共 {len(files)} 个缓存快照：新修补 {changed}，已是最新 {already}，跳过 {skipped}。")
    if changed and not args.dry_run:
        print("下一步：重启 Hindsight daemon 使补丁生效（hindsight-embed daemon stop / start --profile coding-agent）。")
    return 0 if changed or already else 1


if __name__ == "__main__":
    raise SystemExit(main())
