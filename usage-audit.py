#!/usr/bin/env python3
"""用真实历史 token 结构核算各供应商成本（不花钱，只读账单）。

数据源：OpenRouter /api/v1/analytics/query（需 management key）与 /models/<id>/endpoints。
窗口：默认最近 31 天（token-kind 指标上限就是 31 天）。

用法：
    python usage-audit.py                 # 最近 31 天
    python usage-audit.py --days 7        # 最近 7 天
    python usage-audit.py --json out.json # 同时落一份原始数据
"""
import json
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
API = "https://openrouter.ai/api/v1"
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8-sig"))


def key() -> str:
    p = HERE / "secrets" / "openrouter-management-key.txt"
    return p.read_text(encoding="utf-8").strip()


def post(path: str, body: dict) -> dict:
    req = urllib.request.Request(
        API + path,
        data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + key(), "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def get(path: str) -> dict:
    req = urllib.request.Request(API + path, headers={"Authorization": "Bearer " + key()})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def active_model() -> str:
    """与巡检、排序同一口径：预设 active 版本的模型优先，config.json 兜底。"""
    preset = CFG.get("preset") or {}
    slug = str(preset.get("slug") or "").strip()
    if slug:
        try:
            d = get(f"/presets/{slug}")["data"]["designated_version"]["config"]
            if str(d.get("model") or "").strip():
                return str(d["model"]).strip()
        except Exception as e:
            print(f"预设读取失败，回退 config.json 的 model：{e}", file=sys.stderr)
    return str(CFG.get("model") or "").strip()


def fx_rate() -> float:
    try:
        return float(json.loads((HERE / "state" / "fx.json").read_text(encoding="utf-8"))["rate"])
    except (OSError, KeyError, ValueError, TypeError):
        return 7.0


def is_peak_now() -> bool:
    now = datetime.now(timezone.utc)
    if now.weekday() >= 5:
        return False
    holidays = (CFG.get("priceBands") or {}).get("holidaysUTC") or []
    if now.strftime("%Y-%m-%d") in holidays:
        return False
    hm = now.strftime("%H:%M")
    return "01:00" <= hm < "04:00" or "06:00" <= hm < "10:00"


def usage(days: int) -> dict:
    end = date.today()
    start = end - timedelta(days=days)
    rows = post(
        "/analytics/query",
        {
            "metrics": [
                "request_count",
                "tokens_prompt",
                "tokens_completion",
                "cached_tokens",
                "uncached_input_tokens",
                "total_usage",
            ],
            "dimensions": ["provider"],
            "granularity": "day",
            "time_range": {
                "start": start.isoformat() + "T00:00:00Z",
                "end": end.isoformat() + "T00:00:00Z",
            },
            "group_limit": 200,
            "limit": 4000,
        },
    )["data"]["data"]
    agg: dict[str, dict] = {}
    for r in rows:
        a = agg.setdefault(r.get("provider") or "?", dict(req=0, prompt=0, cached=0, unc=0, comp=0, usd=0.0))
        a["req"] += r.get("request_count") or 0
        a["prompt"] += r.get("tokens_prompt") or 0
        a["cached"] += r.get("cached_tokens") or 0
        a["unc"] += r.get("uncached_input_tokens") or 0
        a["comp"] += r.get("tokens_completion") or 0
        a["usd"] += r.get("total_usage") or 0.0
    return agg


def endpoints(model: str) -> list[dict]:
    d = get(f"/models/{model}/endpoints")["data"]["endpoints"]
    out = []
    for e in d:
        p = e["pricing"]
        out.append(
            {
                "provider": e["provider_name"],
                "tag": e["tag"],
                "quant": e.get("quantization") or "?",
                "pin": float(p["prompt"]) * 1e6,
                "pcache": float(p["input_cache_read"]) * 1e6,
                "pout": float(p["completion"]) * 1e6,
                "images": e.get("supports_image_reference"),
            }
        )
    return out


def main() -> None:
    days = 31
    dump = None
    args = sys.argv[1:]
    for i, a in enumerate(args):
        if a == "--days":
            days = int(args[i + 1])
        if a == "--json":
            dump = args[i + 1]

    model = active_model()
    if not model:
        raise SystemExit("预设和 config.json 里都没有模型名。")
    fx = fx_rate()
    print(f"模型：`{model}`（与预设 active 版本同步；本工具只读账单）")

    agg = usage(days)
    tot = {k: sum(v[k] for v in agg.values()) for k in ("req", "prompt", "cached", "unc", "comp", "usd")}
    hit = 100 * tot["cached"] / tot["prompt"] if tot["prompt"] else 0
    print(f"窗口：最近 {days} 天　请求 {tot['req']:,}　提示 {tot['prompt']/1e6:.1f}M"
          f"（缓存 {tot['cached']/1e6:.1f}M / 命中 {hit:.1f}%）　输出 {tot['comp']/1e6:.2f}M")
    print(f"实际支出：${tot['usd']:.4f} = {tot['usd']*fx:.2f} 元　（每请求 {tot['usd']*fx/max(tot['req'],1):.5f} 元）\n")

    eps = endpoints(model)
    if not eps:
        raise SystemExit(f"模型 {model} 没有任何端点。")
    unc, cache, out = tot["unc"], tot["cached"], tot["comp"]

    def cost(e, unc=unc, cache=cache, out=out):
        """USD：该端点承接这批真实 token 需要付多少。"""
        return (unc * e["pin"] + cache * e["pcache"] + out * e["pout"]) / 1e6

    official_tag = str(CFG.get("officialTag") or "")
    official_ep = next((e for e in eps if e["tag"] == official_tag), None)
    off = None
    if official_ep:
        # 同 check.ps1：当前若是高峰带，端点价先折半还原成官方空闲价再对比。
        factor = 0.5 if is_peak_now() else 1.0
        off = {"pin": official_ep["pin"] * factor, "pcache": official_ep["pcache"] * factor, "pout": official_ep["pout"] * factor}
        peak = {"pin": off["pin"] * 2, "pcache": off["pcache"] * 2, "pout": off["pout"] * 2}
        print(f"官方空闲（谷价）：${cost(off):.2f} = {cost(off)*fx:.2f} 元"
              f"　官方高峰：${cost(peak):.2f} = {cost(peak)*fx:.2f} 元　\n")
    else:
        print("官方直连端点当前不可用，下面不计算 vs 谷价。\n")

    print(f"{'供应商':16s} {'tag':24s} {'精度':8s} {'USD':>8s} {'元':>9s} {'vs谷价':>8s}")
    for e in sorted(eps, key=cost):
        c = cost(e)
        ratio = f"{100*(1-c/cost(off)):7.0f}%" if off else "      -"
        print(f"{e['provider'][:16]:16s} {e['tag'][:24]:24s} {e['quant'][:8]:8s}"
              f" {c:8.2f} {c*fx:9.2f} {ratio}")

    print("\n实际已付 vs 假设全用当前最便宜的 5 家：")
    for e in sorted(eps, key=cost)[:5]:
        c = cost(e)
        print(f"  {e['tag']:24s} ${c:7.2f} = {c*fx:6.2f} 元　实际支出是它的 {tot['usd']/c:5.2f} 倍")

    if dump:
        Path(dump).write_text(json.dumps({"model": model, "totals": tot, "by_provider": agg, "days": days}, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
