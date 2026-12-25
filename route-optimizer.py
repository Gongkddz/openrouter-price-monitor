#!/usr/bin/env python3
"""按“你自己的真实 token 结构”给供应商算成本、筛选并排序，并（可选）写回 OpenRouter 预设。

为什么要离线算：OpenRouter 的 sort=price 只按挂牌输入价排，默认路由的 effective price
是全站流量的平均值——两者都不是“你的缓存命中率 + 你的输入输出比”。所以把比价搬到
这里：用 analytics 拉真实结构，用 endpoints 拉实时价，算出每个端点的真实成本。只有
真实成本严格低于 DeepSeek 官方空闲价的端点才允许进入预设，然后按成本排序。

安全设计：
  * 默认 dry-run，只打印想怎么改；加 --apply 才真的写预设。
  * 与当前预设完全一致时不写（避免制造无意义的版本）。
  * 健康检查：status!=0、近期 uptime 掉线、5xx 超阈值的供应商不进 order，
    避免“挂掉的供应商排第一、每次都要等超时重试”。
  * 价格门槛：按真实用量算出的成本必须严格低于 DeepSeek 官方空闲价；持平或更贵
    都不进入预设。官方价基准取不到时无法证明谁更便宜，直接拒绝写回。
  * 预设只按 order 的顺序路由：order 与 only 写同一组完整端点 tag，并设
    allow_fallbacks=false；不再写 sort（显式 order 已经决定顺序）或 max_price
    （按单项挂牌价封顶，不是按真实用量成本，可能挡掉真实成本更低的端点）。
  * order 写完整端点 tag（如 relace/fp4），不写基础 slug，避免把同一供应商
    更贵的 priority 档（如 Relace Prime）一起匹配进来。
  * 真实成本相同时优先精度高的端点（按 OpenRouter 的 quantization 标称位宽），
    避免同价把 unknown 或 fp4 排在 fp8 前面；价格更低的仍然优先。
  * 供应商数量上限：默认只把真实成本最低的 5 家合格供应商写进 order / only；
    可用 --max-providers N 或 config.json 的 policy.max_providers 自定义，
    设为 0 表示不限制。超出上限的合格供应商只展示、不写入，因此后排名次
    或更贵供应商的小幅变动不再触发预设更新；上限变化本身会立即生效。
  * 缓存命中率按供应商取近 --profile-hours 的实测值并先验收缩，不再把全局平均
    套给每家；健康检查除 5xx/uptime 外加入未完成率异常与 response_format 能力过滤。
  * 滞回：只在新旧顺序的每请求期望成本降幅达到 --min-improvement 且日节省超过
    冷启动估算时写回；滚动 24h 最多 --max-writes-per-day 次、两次间隔
    --min-write-interval-hours。策略迁移/旧首选失效不受限。
  * 写入后读回校验，字段不一致就报错退出（不掩盖）。

用法：
    python route-optimizer.py                 # 看方案（dry-run）
    python route-optimizer.py --apply         # 写回预设
    python route-optimizer.py --days 3 --min-uptime 99.5
"""
import argparse
import json
import os
import re
import statistics
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

# IPv4 优先解析：本机 IPv6 可能 TCP 能连但 TLS 握手卡死，urllib 不会回退 IPv4，
# 最终报 handshake timed out。脚本被“更新预设.cmd”直接用系统 Python 运行时也要生效。
try:
    from or_console.net import install_ipv4_preference

    install_ipv4_preference()
except ImportError:
    pass

HERE = Path(os.environ.get("OR_CONSOLE_HOME") or Path(__file__).resolve().parent).resolve()
API = "https://openrouter.ai/api/v1"
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8-sig"))
STATE_PATH = HERE / "state" / "route-optimizer-history.json"
DEFAULT_MAX_PROVIDERS = 5


def normalize_max_providers(value) -> int:
    """把配置值规范成非负整数；缺失、非法或负数回退默认 5，0 表示不限制。"""
    if isinstance(value, bool) or value is None:
        return DEFAULT_MAX_PROVIDERS
    try:
        number = int(value)
    except (TypeError, ValueError):
        return DEFAULT_MAX_PROVIDERS
    if isinstance(value, float) and not value.is_integer():
        return DEFAULT_MAX_PROVIDERS
    return number if number >= 0 else DEFAULT_MAX_PROVIDERS


def key() -> str:
    try:
        from or_console.credentials import resolve_management_key

        return resolve_management_key(CFG)
    except ImportError:
        return (HERE / "secrets" / "openrouter-management-key.txt").read_text(encoding="utf-8").strip()


def call(path: str, body: dict | None = None, method: str | None = None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method or ("POST" if data else "GET"),
        headers={"Authorization": "Bearer " + key(), "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code} {path}: {e.read().decode('utf-8', 'replace')[:300]}")


def get_public(path: str):
    """匿名 GET：官方直连端点不在带 Key 的端点清单里时，用公开清单补官方谷价。"""
    req = urllib.request.Request(API + path)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} {path}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise RuntimeError(f"匿名请求失败 {path}: {e}") from e


def _analytics_rows(hours: float) -> list[dict]:
    end = datetime.now(timezone.utc)
    start = end - timedelta(hours=hours)
    return call(
        "/analytics/query",
        {
            "metrics": ["request_count", "tokens_prompt", "tokens_completion", "cached_tokens", "uncached_input_tokens", "total_usage"],
            "dimensions": ["model", "provider"],
            "granularity": "day",
            "time_range": {"start": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "end": end.strftime("%Y-%m-%dT%H:%M:%SZ")},
            "group_limit": 400,
            "limit": 6000,
        },
    )["data"]["data"]


def _family_rows(rows: list[dict], model: str, family_prefix: str = "") -> tuple[list[dict], str]:
    """API 里的模型 id（如 …flash-1214）和 analytics 里的名字（如 …flash-20261017）
    不是同一写法。去掉末尾日期后按同系列匹配，升级到新版本时沿用同一族的历史
    token 结构，不会因为新版本还没用量就把排序整条停掉。"""
    stem = re.sub(r"-\d{4,8}$", "", model)
    same_model = re.compile(r"^" + re.escape(stem) + r"(?:-\d{4,8})?(?::\w+)?$")
    selected = [r for r in rows if same_model.match(r.get("model") or "")]
    scope = f"同系列 {stem}*"
    if not selected and family_prefix:
        # 换到同一家族里的另一个系列（例如 v4.1 → v4.2）时，仍用家族历史结构兜底。
        selected = [r for r in rows if (r.get("model") or "").startswith(family_prefix)]
        scope = f"整个 {family_prefix}* 家族（该系列暂无用量）"
    return selected, scope


def usage_model(days: int, model: str, family_prefix: str = "") -> dict:
    rows = _analytics_rows(days * 24)
    tot = dict(req=0, prompt=0, cached=0, unc=0, comp=0)

    def add(selected: list[dict]) -> None:
        for r in selected:
            tot["req"] += r.get("request_count") or 0
            tot["prompt"] += r.get("tokens_prompt") or 0
            tot["cached"] += r.get("cached_tokens") or 0
            tot["unc"] += r.get("uncached_input_tokens") or 0
            tot["comp"] += r.get("tokens_completion") or 0

    selected, scope = _family_rows(rows, model, family_prefix)
    add(selected)
    if not tot["prompt"]:
        raise SystemExit(f"近窗口没有 {model} 或其家族的用量，无法建立使用模型；先跑几天再算。")
    tot["hit"] = tot["cached"] / tot["prompt"]
    tot["scope"] = scope
    tot["matched"] = sorted({r.get("model") or "?" for r in selected})
    return tot


def provider_profile(hours: float, model: str, family_prefix: str = "") -> dict[str, dict]:
    """近期按供应商实测的 token 结构：缓存命中率是 route 选择的结果，不是供应商的固有属性。

    某家只在兜底时接到零散请求，它的缓存命中率会显著低于它当主力时的表现；所以排序
    必须看最近（默认 24h）的真实画像，而不是把全账户 7 天平均命中率套给每个端点。
    """
    rows = _analytics_rows(hours)
    selected, _ = _family_rows(rows, model, family_prefix)
    prof: dict[str, dict] = {}
    for r in selected:
        p = r.get("provider") or "?"
        a = prof.setdefault(p, dict(req=0, prompt=0, cached=0, unc=0, comp=0, usage=0.0))
        a["req"] += r.get("request_count") or 0
        a["prompt"] += r.get("tokens_prompt") or 0
        a["cached"] += r.get("cached_tokens") or 0
        a["unc"] += r.get("uncached_input_tokens") or 0
        a["comp"] += r.get("tokens_completion") or 0
        a["usage"] += r.get("total_usage") or 0.0
    return prof


def health(hours: float) -> dict:
    """健康画像：5xx + 未完成（finish_reason=None 等）分开统计。

    5xx 只是全部失败的一小部分；限流/超时/上游拒答常表现为 0 token、finish_reason=None。
    但全provider 同时出现相近的未完成率时，更像客户端取消（DSH 停止/超时重发），不能
    当成某一家的健康问题，所以调用方用「自身超阈值且明显高于同侪中位数」才算异常。
    """
    end = datetime.now(timezone.utc)
    start = end - timedelta(hours=hours)
    rows = call(
        "/analytics/query",
        {
            "metrics": ["total_request_count", "provider_5xx_count"],
            "dimensions": ["provider"],
            "granularity": "hour",
            "time_range": {"start": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "end": end.strftime("%Y-%m-%dT%H:%M:%SZ")},
            "group_limit": 100,
            "limit": 600,
        },
    )["data"]["data"]
    agg: dict[str, dict] = {}
    for r in rows:
        a = agg.setdefault(r["provider"], dict(req=0, err=0, attempts=0, incomplete=0))
        a["req"] += r.get("total_request_count") or 0
        a["err"] += r.get("provider_5xx_count") or 0
    fr_rows = call(
        "/analytics/query",
        {
            "metrics": ["request_count"],
            "dimensions": ["provider", "finish_reason"],
            "granularity": "hour",
            "time_range": {"start": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "end": end.strftime("%Y-%m-%dT%H:%M:%SZ")},
            "group_limit": 400,
            "limit": 4000,
        },
    )["data"]["data"]
    for r in fr_rows:
        a = agg.setdefault(r["provider"], dict(req=0, err=0, attempts=0, incomplete=0))
        n = r.get("request_count") or 0
        a["attempts"] += n
        if r.get("finish_reason") in (None, "", "error", "cancelled", "canceled"):
            a["incomplete"] += n
    return agg


def parse_endpoints(items: list[dict]) -> list[dict]:
    out = []
    for e in items:
        p = e["pricing"]
        out.append(
            {
                "name": e["provider_name"],
                "tag": e["tag"],
                "slug": e["tag"].split("/")[0],
                "quant": e.get("quantization") or "?",
                "pin": float(p["prompt"]) * 1e6,
                "pcache": float(p["input_cache_read"]) * 1e6,
                "pout": float(p["completion"]) * 1e6,
                "status": e.get("status"),
                "up5": e.get("uptime_last_5m"),
                "up30": e.get("uptime_last_30m"),
                "tools": "tools" in (e.get("supported_parameters") or []),
                "response_format": any(
                    k in (e.get("supported_parameters") or [])
                    for k in ("response_format", "structured_outputs")
                ),
                "maxout": e.get("max_completion_tokens"),
            }
        )
    return out


def endpoints(model: str) -> list[dict]:
    return parse_endpoints(call(f"/models/{model}/endpoints")["data"]["endpoints"])


def public_endpoints(model: str) -> list[dict]:
    return parse_endpoints(get_public(f"/models/{model}/endpoints")["data"]["endpoints"])


def current_preset(slug: str) -> dict:
    d = call(f"/presets/{slug}")["data"]
    return {"version": d["designated_version"]["version"], "config": d["designated_version"]["config"]}


def read_write_history() -> list[dict]:
    """本程序写回预设的流水（state/ 已 gitignore）。只用于冷静期/每日次数限制。"""
    try:
        data = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError, TypeError):
        return []


def record_write(version, order: list[str], max_providers: int | None = None) -> None:
    hist = read_write_history()
    item = {"at": datetime.now(timezone.utc).isoformat(), "version": version, "order": order}
    if max_providers is not None:
        item["max_providers"] = max_providers
    hist.append(item)
    hist = hist[-50:]
    STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATE_PATH.write_text(json.dumps(hist, ensure_ascii=False, indent=1), encoding="utf-8")


def fx_rate() -> float:
    """人民币只是显示层；优先用巡检刚写入的汇率，取不到再用 7.0 兜底。"""
    try:
        return float(json.loads((HERE / "state" / "fx.json").read_text(encoding="utf-8"))["rate"])
    except (OSError, KeyError, ValueError, TypeError):
        return 7.0


def is_peak_now(cfg: dict) -> bool:
    """与 check.ps1 同一套口径：UTC 工作日 01-04、06-10 为高峰，节假日除外。"""
    now = datetime.now(timezone.utc)
    if now.weekday() >= 5:
        return False
    holidays = (cfg.get("priceBands") or {}).get("holidaysUTC") or []
    if now.strftime("%Y-%m-%d") in holidays:
        return False
    hm = now.strftime("%H:%M")
    return "01:00" <= hm < "04:00" or "06:00" <= hm < "10:00"


def fmt_price(v: float) -> str:
    """人民币元/百万 token：小于 1 元保留 4 位，避免缓存价被四舍五入成 0。"""
    return f"{v:.2f}" if v >= 1 else f"{v:.4f}"


# /models/.../endpoints 的 quantization 枚举（OpenRouter SDK）：
# int4 int8 fp4 mxfp4 nvfp4 fp6 fp8 mxfp8 fp16 bf16 fp32 unknown。
# 只在真实成本相同的端点之间比较，按标称位宽粗排；同一位宽视为同级。
# unknown 不当作低位宽：排在高精度已知格式之后、已知 4-bit 之前，
# 同价时不为了一个已知低精度端点放弃信息缺失的端点。
QUANT_RANK = {
    "fp32": 60,
    "fp16": 50,
    "bf16": 50,
    "fp8": 40,
    "mxfp8": 40,
    "int8": 40,
    "fp6": 30,
    "unknown": 20,
    "?": 20,
    "nvfp4": 10,
    "mxfp4": 10,
    "fp4": 10,
    "int4": 10,
}


def quant_rank(quant: str) -> int:
    """同价时用于排名的精度档：标称位宽越高越靠前，unknown 居中。"""
    return QUANT_RANK.get((quant or "?").strip().lower(), QUANT_RANK["unknown"])


def same_cost(a: float, b: float) -> bool:
    """两个真实成本是否可视为同一个价格（只容忍浮点误差，不放宽 1% 并列）。"""
    return a == b or abs(a - b) <= 1e-9 * max(abs(a), abs(b))


def strictly_cheaper(a: float, b: float) -> bool:
    """a 是否严格低于 b；浮点误差内的“持平”不算更便宜。"""
    return a < b and not same_cost(a, b)


def precision_tie_changed(prev: list[str], order: list[str], by_tag: dict[str, dict], cost_of) -> bool:
    """这次排序是否纠正了同价低精度排在更高精度前面的旧顺序（必须写回）。"""
    prev_pos = {tag: i for i, tag in enumerate(prev)}
    for i, a in enumerate(order):
        for b in order[i + 1:]:
            if quant_rank(by_tag[a]["quant"]) <= quant_rank(by_tag[b]["quant"]):
                continue
            if not same_cost(cost_of(by_tag[a]), cost_of(by_tag[b])):
                continue
            if a in prev_pos and b in prev_pos and prev_pos[b] < prev_pos[a]:
                return True
    return False


def _main_impl() -> None:
    policy_cfg = CFG.get("policy") or {}
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=int(policy_cfg.get("days", 7)), help="使用模型窗口（天）")
    ap.add_argument("--health-hours", type=float, default=float(policy_cfg.get("health_hours", 6.0)), help="健康统计窗口（小时）")
    ap.add_argument("--profile-hours", type=float, default=float(policy_cfg.get("profile_hours", 24.0)), help="按供应商实测缓存命中率的窗口（小时）")
    ap.add_argument("--profile-prior-tokens", type=float, default=float(policy_cfg.get("profile_prior_tokens", 2_000_000)),
                    help="供应商实测 prompt 样本不足时向全局命中率收缩的先验 token 数")
    ap.add_argument("--min-uptime", type=float, default=float(policy_cfg.get("min_uptime", 99.0)), help="5 分钟与 30 分钟在线率下限 %%")
    ap.add_argument("--min-requests", type=int, default=int(policy_cfg.get("min_requests", 5)), help="5xx / 未完成率统计的最少请求数")
    ap.add_argument("--max-incomplete", type=float, default=float(policy_cfg.get("max_incomplete", 0.30)),
                    help="未完成率绝对上限；还须高于同侪中位数的 1.5 倍才算异常")
    ap.add_argument("--min-improvement", type=float, default=float(policy_cfg.get("min_improvement", 0.10)),
                    help="滞回：新排序的预计每请求成本降幅至少达到该比例才写回")
    ap.add_argument("--max-writes-per-day", type=int, default=int(policy_cfg.get("max_writes_per_day", 2)), help="滚动 24 小时内最多写几次预设")
    ap.add_argument("--min-write-interval-hours", type=float, default=float(policy_cfg.get("min_write_interval_hours", 6.0)), help="两次写回之间的最短间隔（小时）")
    ap.add_argument("--max-providers", type=int, default=normalize_max_providers(policy_cfg.get("max_providers", DEFAULT_MAX_PROVIDERS)),
                    help="预设最多保留几家供应商（默认 5；0 表示不限制）")
    ap.add_argument("--apply", action="store_true", help="真的写回预设（默认 dry-run）")
    ap.add_argument("--expect-version", type=int, default=None, help=argparse.SUPPRESS)
    ap.add_argument("--expect-model", default="", help=argparse.SUPPRESS)
    ap.add_argument("--notify", action="store_true", help="弹可点击通知（点开报告）")
    ap.add_argument("--report", default=str(HERE / "路由方案.md"))
    ap.add_argument("--json-out", default="", help=argparse.SUPPRESS)
    args = ap.parse_args()
    if args.max_providers < 0:
        ap.error("--max-providers 不能是负数；0 表示不限制")

    preset_slug = str((CFG.get("preset") or {}).get("slug") or "").strip()
    if not preset_slug:
        raise SystemExit("config.json 缺少 preset.slug，无法确定要排序的预设。")
    cur = current_preset(preset_slug)
    cur_cfg = cur["config"] or {}

    # 唯一真相是预设当前 active 版本的底层模型。用户在预设里换了模型名，
    # 下一次运行就自动查新模型的价格、用新模型的端点排序、写回也保留新模型。
    # config.json 的 model 只在预设里读不到模型字段时兜底。
    preset_model = str(cur_cfg.get("model") or "").strip()
    fallback_model = str(CFG.get("model") or "").strip()
    target_model = preset_model or fallback_model
    if not target_model:
        raise SystemExit("预设和 config.json 里都没有模型名，无法排序。")
    model_source = "预设 active 版本" if preset_model else "config.json 兜底"
    # DSH 插件会先用只读试算取得用户确认的快照，再把版本/模型带进 --apply。
    # 这样“试算后、确认前”远端被外部改过时不会按过期确认直接写成新版本。
    if args.expect_version is not None and cur["version"] != args.expect_version:
        raise SystemExit(
            f"预设已从确认的 v{args.expect_version} 变为 v{cur['version']}；"
            "为避免按过期确认写回，本次放弃，请重新试算。"
        )
    if args.expect_model and target_model != args.expect_model:
        raise SystemExit(
            f"预设模型已从确认的 {args.expect_model} 变为 {target_model}；"
            "为避免按过期确认写回，本次放弃，请重新试算。"
        )

    fx = fx_rate()
    family_prefix = str(CFG.get("familyPrefix") or "")
    u = usage_model(args.days, target_model, family_prefix)
    prof = provider_profile(args.profile_hours, target_model, family_prefix)
    h = health(args.health_hours)
    eps = endpoints(target_model)
    if not eps:
        raise SystemExit(f"模型 {target_model} 没有任何端点；先检查模型 id，本次不写预设。")

    def hit_for(name: str) -> float:
        """候选供应商的实测缓存命中率，样本不足时向全局命中率收缩。

        这个命中率是「路由到该家时的实测表现」，不是供应商固有属性：一家只在兜底时
        接到零散请求，缓存通常是冷的。它的本意是纠正“用全局 95.7% 高估兜底供应商”，
        而不是把低频兜底供应商永久判死刑（样本小时会向全局收缩）。
        """
        g = u["hit"]
        p = prof.get(name)
        if not p or not p["prompt"]:
            return g
        k = max(args.profile_prior_tokens, 0.0)
        return (p["cached"] + k * g) / (p["prompt"] + k)

    def cost(e: dict) -> float:
        """把「你的全局 prompt 量 + 该供应商实测缓存命中率 + 全局输出量」套到它的价目表上。"""
        hit = hit_for(e["name"])
        prompt = u["prompt"]
        return (prompt * (1 - hit) * e["pin"] + prompt * hit * e["pcache"] + u["comp"] * e["pout"]) / 1e6

    def observed_rate(name: str) -> float | None:
        p = prof.get(name)
        if not p:
            return None
        total = p["prompt"] + p["comp"]
        return p["usage"] / total * 1e6 if total and p.get("usage") else None

    # 官方对照也从同一个模型的端点实时取，不再写死 1017 时代的 0.15/0.60。
    # 带 Key 的端点清单可能不列官方直连（如 1214），此时改用匿名公开清单补官方谷价。
    # 官方直连在高峰带会翻倍，统一折算成官方空闲价，报告才与 check.ps1 同口径。
    official_tag = str(CFG.get("officialTag") or "")
    official_ep = next((e for e in eps if e["tag"] == official_tag), None) if official_tag else None
    official_source = "带 Key 的端点清单" if official_ep else ""
    official_error = ""
    if official_tag and not official_ep:
        try:
            official_ep = next((e for e in public_endpoints(target_model) if e["tag"] == official_tag), None)
            if official_ep:
                official_source = "匿名公开端点清单"
        except Exception as exc:
            official_error = str(exc)
    official = None
    if official_ep:
        factor = 0.5 if is_peak_now(CFG) else 1.0
        official = {"pin": official_ep["pin"] * factor, "pcache": official_ep["pcache"] * factor, "pout": official_ep["pout"] * factor}
    off_cost = None
    if official:
        off_cost = (u["unc"] * official["pin"] + u["cached"] * official["pcache"] + u["comp"] * official["pout"]) / 1e6
    if off_cost is None:
        raise SystemExit(
            f"无法取得 {target_model} 的 DeepSeek 官方谷价基准（officialTag={official_tag!r}），"
            "无法判断谁严格更便宜；本次不写预设。"
        )

    # 每个供应商按它的基础 slug 归组，只取按本用量算最便宜的一个端点。
    # 注意：写入 order 时要用下面的完整 tag，不能只写基础 slug。基础 slug
    # 会同时匹配同一供应商的所有端点（包括 open-weight 模型的 priority
    # 档，如 relace/prime）；只写 "relace" 时实际路由仍可能被 sort=price
    # 送到输入单价更低的 Prime 档。写 "relace/fp4" 才能锁定选中的端点。
    best: dict[str, dict] = {}
    for e in eps:
        if e["slug"] not in best or cost(e) < cost(best[e["slug"]]):
            best[e["slug"]] = e

    # 未完成率：绝对值 + 同侪中位数双重条件。各 provider 同时 ~20% 未完成时更像
    # 客户端取消/超时重发，不能把所有人都踢掉；只有明显高于同侪的个别 provider 才异常。
    peer_rates = [
        a["incomplete"] / a["attempts"]
        for a in h.values()
        if a.get("attempts", 0) >= args.min_requests
    ]
    peer_median = statistics.median(peer_rates) if peer_rates else 0.0
    incomplete_limit = max(args.max_incomplete, 1.5 * peer_median)

    excluded: list[tuple[str, str]] = []
    price_excluded: list[dict] = []
    ranked: list[dict] = []
    for slug, e in best.items():
        reasons = []
        if e["status"] not in (0, None):
            reasons.append(f"status={e['status']}")
        for k, lbl in (("up5", "5m"), ("up30", "30m")):
            if e[k] is not None and e[k] < args.min_uptime:
                reasons.append(f"uptime_{lbl}={e[k]}%")
        hh = h.get(e["name"])
        if hh and hh["req"] >= args.min_requests and hh["err"] / hh["req"] > 0.01:
            reasons.append(f"5xx={hh['err']}/{hh['req']}")
        if hh and hh.get("attempts", 0) >= args.min_requests:
            inc_rate = hh["incomplete"] / hh["attempts"]
            if inc_rate > incomplete_limit:
                reasons.append(f"未完成={hh['incomplete']}/{hh['attempts']} ({inc_rate*100:.0f}%)")
        if not e["tools"]:
            reasons.append("不支持 tools")
        if not e["response_format"]:
            # Hindsight 的 retain/consolidation 用结构化输出；名单里有不支持的端点时，
            # 去掉请求级 provider 覆盖后这些端点会返回空内容或报错，所以提前过滤。
            reasons.append("不支持 response_format")
        if reasons:
            excluded.append((e["tag"], "、".join(reasons)))
        elif not strictly_cheaper(cost(e), off_cost):
            # 持平或更贵都不准进入预设，连回落名单也不给位置。
            price_excluded.append(e)
        else:
            ranked.append(e)

    if not ranked:
        if price_excluded:
            raise SystemExit(
                f"模型 {target_model} 没有健康且严格低于 DeepSeek 官方谷价的供应商"
                f"（{len(price_excluded)} 家持平或更贵，{len(excluded)} 家未过健康检查）；"
                "不写预设，保留现状。"
            )
        raise SystemExit(f"模型 {target_model} 的 {len(best)} 家供应商全被健康过滤排除了；不写空 order，等恢复后下次再算。")

    # 价格仍是第一优先级；只有真实成本相同时才比较量化精度（精度高的靠前），
    # 同价同精度沿用上一版顺序。上一版顺序先取出来，供下面的排序与稳定化共用。
    prev = (cur["config"].get("provider") or {}).get("order") or []
    prev_rank = {s: i for i, s in enumerate(prev)}
    ranked.sort(key=lambda e: (cost(e), -quant_rank(e["quant"]), prev_rank.get(e["tag"], len(prev))))

    # 稳定化：成本差 <1% 视为并列，凡是并列的按上一版顺序保留，避免每天无意义地互换名次；
    # 但真实成本完全相同的端点已按上面的精度规则排好，不能再被上一版顺序翻回去。
    TOL = 0.01
    i = 0
    while i < len(ranked) - 1:
        a, b = ranked[i], ranked[i + 1]
        ca, cb = cost(a), cost(b)
        if ca > 0 and not same_cost(ca, cb) and (cb - ca) / ca < TOL:
            pa, pb = prev_rank.get(a["tag"]), prev_rank.get(b["tag"])
            if pa is not None and pb is not None and pa > pb:
                ranked[i], ranked[i + 1] = b, a
                i = max(0, i - 1)
                continue
        i += 1

    # 合格供应商全部参与排序，但只有前 N 家进入预设（N=0 表示不限制）。
    # 先截取再比较新旧顺序：超出上限的供应商即使名次互换，也不再产生新版本。
    eligible_ranked = list(ranked)
    if args.max_providers > 0:
        kept_ranked = eligible_ranked[: args.max_providers]
        limit_excluded = eligible_ranked[args.max_providers :]
    else:
        kept_ranked = eligible_ranked
        limit_excluded = []
    ranked = kept_ranked

    # order 写完整端点 tag，锁住我们按真实用量算出的端点。
    order = [e["tag"] for e in ranked]

    cur_provider = cur["config"].get("provider") or {}
    desired_provider = {
        k: v
        for k, v in cur_provider.items()
        if k not in ("order", "only", "allow_fallbacks", "sort", "max_price")
    }
    desired_provider["order"] = order
    desired_provider["only"] = list(order)
    desired_provider["allow_fallbacks"] = False

    # 实质性判断：不是逐字比对，而是看这次变化值不值得新开一个版本。
    # 核心变化：用「按 order 逐家尝试的每请求期望成本」评估新旧顺序（含失败后降级的
    # 概率），而不是只看第一名；再叠加滞回（至少 min-improvement）与冷缓存启动成本。
    by_tag = {e["tag"]: e for e in eligible_ranked}
    by_tag_all = {e["tag"]: e for e in eps}
    new_best = cost(eligible_ranked[0]) if eligible_ranked else None

    def success_rate(name: str) -> float:
        """近期成功完成率，下限 0.01；样本不足按 1.0 处理（不冤枉新端点）。"""
        hh = h.get(name)
        if not hh or hh.get("attempts", 0) < args.min_requests:
            return 1.0
        bad = (hh.get("incomplete") or 0) + (hh.get("err") or 0)
        return max(0.01, 1.0 - bad / hh["attempts"])

    def expected_order_cost(tags: list[str]) -> tuple[float, float]:
        """一个请求按 order 依次尝试的期望成本（USD）与全部失败概率。"""
        remain, exp = 1.0, 0.0
        for t in tags:
            e = by_tag_all.get(t)
            if e is None:
                continue
            s = success_rate(e["name"])
            exp += remain * s * (cost(e) / max(u["req"], 1))
            remain *= (1 - s)
        return exp, remain

    prev_E, prev_fail = expected_order_cost(prev)
    new_E, new_fail = expected_order_cost(order)
    gain = (prev_E - new_E) / prev_E if prev_E > 0 else 0.0
    moved = max((abs(order.index(s) - prev.index(s)) for s in order if s in prev), default=0)
    # 策略本身是否安全可用：只按「当前预设的形状」判断，不拿它和新排序做成员比对；
    # 否则只要候选名单因价格变化增删一家，就会被当成策略失效而绕过滞回。
    # 另外要求当前 order 里每个 tag 仍是现存完整端点（不能是已下架 tag 或基础 slug）。
    cur_only_set = set(cur_provider.get("only") or [])
    policy_ok = (
        "sort" not in cur_provider
        and "max_price" not in cur_provider
        and cur_provider.get("allow_fallbacks") is False
        and bool(cur_only_set)
        and cur_only_set == set(prev)
        and all(s in by_tag_all for s in prev)
    )
    # 旧首选已不在合格名单（健康/价格淘汰）：属于紧急切换，绕过滞回与冷静期。
    emergency = bool(prev) and prev[0] not in by_tag
    precision_fix = precision_tie_changed(prev, order, by_tag, cost)
    # 从旧的「全部保留」迁移到数量上限（或下调/上调上限）属于策略迁移：
    # 即使排序尾部只带来很小的期望成本变化，也必须让新上限真正生效。
    trimmed_qualified = [tag for tag in prev if tag not in order and tag in by_tag]
    hist_before = read_write_history()
    last_limit = hist_before[-1].get("max_providers") if hist_before else None
    limit_value_changed = last_limit is not None and last_limit != args.max_providers
    limit_migration = bool(trimmed_qualified) or (limit_value_changed and order != prev)

    avg_prompt = u["prompt"] / max(u["req"], 1)
    primary_changed = bool(prev) and prev[0] != order[0]
    cold_start = 0.0
    if primary_changed:
        # 换主供应商后第一发 prompt 缓存是冷的；近似多付一次「缓存价 → 输入价」的差额。
        cold_start = avg_prompt / 1e6 * max(ranked[0]["pin"] - ranked[0]["pcache"], 0.0) * hit_for(ranked[0]["name"])
    prev_daily_cost = prev_E * u["req"] / max(args.days, 1)
    daily_saving = gain * prev_daily_cost
    gain_ok = gain >= args.min_improvement and daily_saving > cold_start

    reasons: list[str] = []
    soft_reasons: list[str] = []
    if not policy_ok:
        reasons.append("准入白名单/回退策略变化")
    if precision_fix:
        reasons.append("同价精度顺序变化")
    if emergency:
        reasons.append(f"旧首选 `{prev[0]}` 已不在合格名单")
    if limit_migration:
        if trimmed_qualified:
            reasons.append(
                f"供应商数量上限：仅保留成本最低的 {args.max_providers} 家"
                f"（从 order 移除 {len(trimmed_qualified)} 家仍合格的供应商）"
            )
        else:
            reasons.append(
                "供应商数量上限调整："
                + (f"仅保留成本最低的 {args.max_providers} 家" if args.max_providers else "不限制供应商数量")
            )
    if order != prev:
        if not policy_ok or emergency or limit_migration:
            reasons.append("排序变化")
        elif gain_ok:
            reasons.append(
                f"预计每请求成本降 {gain*100:.1f}%（日省 ${daily_saving:.4f} > 冷启动 ${cold_start:.4f}）"
            )
        else:
            why = []
            if gain < args.min_improvement:
                why.append(f"预计每请求成本仅降 {gain*100:.1f}%（滞回门槛 {args.min_improvement*100:.0f}%）")
            if daily_saving <= cold_start:
                why.append(f"预计日省 ${daily_saving:.4f} ≤ 冷启动 ${cold_start:.4f}")
            soft_reasons.extend(why)

    # 冷静期 / 每日次数：只约束常规重排；策略迁移与紧急切换必须立即生效。
    blocked_reason = ""
    if reasons and policy_ok and not emergency and not limit_migration:
        now = datetime.now(timezone.utc)
        recent: list[datetime] = []
        for item in hist_before:
            try:
                t = datetime.fromisoformat(str(item.get("at")))
            except (ValueError, TypeError):
                continue
            if t.tzinfo is None:
                t = t.replace(tzinfo=timezone.utc)
            if now - t <= timedelta(hours=24):
                recent.append(t)
        last = max(recent) if recent else None
        too_soon = bool(last and (now - last) < timedelta(hours=args.min_write_interval_hours))
        too_many = len(recent) >= args.max_writes_per_day
        if too_soon or too_many:
            bits = []
            if too_many:
                bits.append(f"过去 24h 已写 {len(recent)} 次（上限 {args.max_writes_per_day}）")
            if too_soon:
                bits.append(f"距上次写回不足 {args.min_write_interval_hours:g}h")
            blocked_reason = "冷静期：" + "，".join(bits)
            reasons = []

    report_reasons = list(reasons) if reasons else list(soft_reasons)
    if blocked_reason:
        report_reasons = [blocked_reason]
    same = not reasons
    pure_same = same and not blocked_reason and not soft_reasons
    if pure_same:
        report_reasons = [f"当前预设 v{cur['version']} 已与推荐顺序一致（只有并列名次互换）"]

    usage_models = "、".join(f"`{m}`" for m in u.get("matched", []))
    official_line = f"- 官方谷价基准：端点清单里没有 `{official_tag}` 直连，且匿名公开清单也没有取到"
    if official_error:
        official_line = f"- 官方谷价基准：暂时无法取得（{official_error}）"
    if off_cost is not None:
        off_per_req = off_cost / max(u["req"], 1)
        official_line = (
            f"- 官方谷价基准：每请求 ${off_per_req:.4f} = ¥{off_per_req*fx:.4f}；"
            f"近{args.days}天窗口 ${off_cost:.4f} = ¥{off_cost*fx:.2f}"
            f"（来源：{official_source}，已统一折算为空闲价）"
        )

    # 同一供应商的其它端点不会写进 order，但会直接影响实际账单：
    # 例如 Relace 的标准 fp4 与 priority/prime 档同属基础 slug 'relace'。
    # 在报告里单列出来，别让用户以为它们不存在或被健康过滤掉了。
    ranked_slugs = {e["slug"] for e in ranked}
    alternates = [
        e for e in eps
        if e["slug"] in ranked_slugs and e["tag"] != best[e["slug"]]["tag"]
    ]
    seen_alt = set()
    unique_alts = []
    for e in alternates:
        if e["tag"] not in seen_alt:
            seen_alt.add(e["tag"])
            unique_alts.append(e)
    unique_alts.sort(key=cost)

    def official_delta(e: dict) -> str:
        c = cost(e)
        if same_cost(c, off_cost):
            return "持平 0.00%"
        delta = 100 * (1 - c / off_cost)
        return f"降 {delta:.2f}%" if delta > 0 else f"涨 {-delta:.2f}%"

    hist = read_write_history()
    last_write_line = "本程序暂无写回记录"
    if hist:
        try:
            last_at = datetime.fromisoformat(str(hist[-1].get("at"))).astimezone()
            last_write_line = (
                f"本程序上次写回：v{hist[-1].get('version')}（{last_at:%Y-%m-%d %H:%M:%S %z}）"
            )
        except (ValueError, TypeError):
            pass
    run_status = "无变化" if pure_same else ("未写回" if same else ("已写回" if args.apply else "dry-run"))
    active_provider = cur_provider or {}
    active_order = ", ".join(active_provider.get("order") or []) or "（未设置）"
    active_only_same = set(active_provider.get("only") or []) == set(active_provider.get("order") or [])
    active_policy = (
        f"only 与 order {'一致' if active_only_same else '不一致'}；"
        f"allow_fallbacks={active_provider.get('allow_fallbacks')}；"
        f"sort={'有' if 'sort' in active_provider else '无'}；"
        f"max_price={'有' if 'max_price' in active_provider else '无'}"
    )
    def _entry(e, *, decision="ranked", reason=""):
        return {
            "tag": e["tag"], "name": e["name"], "slug": e["slug"], "quant": e["quant"],
            "pin": e["pin"], "pcache": e["pcache"], "pout": e["pout"],
            "status": e.get("status"), "up5": e.get("up5"), "up30": e.get("up30"),
            "tools": e.get("tools"), "response_format": e.get("response_format"),
            "maxout": e.get("maxout"), "hit": hit_for(e["name"]), "cost": cost(e),
            "per_request": cost(e) / max(u["req"], 1), "decision": decision, "reason": reason,
            "is_fastest_primary": e["tag"] == order[0],
        }

    payload = {
        "ok": True,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "preset_slug": preset_slug,
        "preset_version": cur["version"],
        "target_model": target_model,
        "model_source": model_source,
        "run_status": run_status,
        "applied": False,
        "new_version": None,
        "written_version": None,
        "reasons": report_reasons,
        "hard_reasons": reasons,
        "soft_reasons": soft_reasons,
        "blocked_reason": blocked_reason,
        "same": same,
        "pure_same": pure_same,
        "policy_ok": policy_ok,
        "emergency": emergency,
        "precision_fix": precision_fix,
        "previous_order": list(prev),
        "recommended_order": list(order),
        "active_order": list(active_provider.get("order") or []),
        "active_provider": active_provider,
        "desired_provider": desired_provider,
        "active_policy_text": active_policy,
        "provider_limit": {
            "enabled": args.max_providers > 0,
            "max_providers": args.max_providers,
            "qualified_count": len(eligible_ranked),
            "kept_count": len(kept_ranked),
            "excluded_count": len(limit_excluded),
            "label": (f"仅保留成本最低的 {args.max_providers} 家" if args.max_providers > 0 else "不限制供应商数量"),
        },
        "usage": {**u, "scope": u.get("scope") or ""},
        "official": {
            "tag": official_ep["tag"], "name": official_ep["name"], "quant": official_ep["quant"],
            "pin": official["pin"], "pcache": official["pcache"], "pout": official["pout"],
            "cost": off_cost, "per_request": off_cost / max(u["req"], 1), "source": official_source,
        } if official and off_cost is not None else None,
        "official_cost": off_cost,
        "ranked": [_entry(e) for e in kept_ranked],
        "limit_excluded": [
            {**_entry(e, decision="over_limit", reason=f"超出数量上限：仅保留成本最低的 {args.max_providers} 家"), "eligible_rank": i}
            for i, e in enumerate(limit_excluded, start=len(kept_ranked) + 1)
        ],
        "excluded": [{"tag": tag, "reason": why} for tag, why in excluded],
        "price_excluded": [_entry(e, decision="not_cheaper", reason=official_delta(e))
                           for e in sorted(price_excluded, key=cost)],
        "alternates": [
            {**_entry(e, decision="not_cheapest",
                      reason=f"同供应商已有更便宜的 {best[e['slug']]['tag']}"),
             "chosen": best[e["slug"]]["tag"]}
            for e in unique_alts
        ],
        "gain": gain,
        "previous_expected_per_request": prev_E,
        "recommended_expected_per_request": new_E,
        "previous_failure_probability": prev_fail,
        "recommended_failure_probability": new_fail,
        "cold_start_cost": cold_start,
        "daily_saving": daily_saving,
        "previous_daily_cost": prev_daily_cost,
        "moved_positions": moved,
        "limits": {
            "days": args.days, "health_hours": args.health_hours, "profile_hours": args.profile_hours,
            "profile_prior_tokens": args.profile_prior_tokens, "min_uptime": args.min_uptime,
            "min_requests": args.min_requests, "max_incomplete": args.max_incomplete,
            "min_improvement": args.min_improvement, "max_writes_per_day": args.max_writes_per_day,
            "min_write_interval_hours": args.min_write_interval_hours,
            "max_providers": args.max_providers,
        },
        "incomplete_limit": incomplete_limit,
        "peer_median": peer_median,
        "write_history": hist[-10:],
        "fx_at_run": fx,
    }

    def _write_json():
        if args.json_out:
            Path(args.json_out).write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")

    lines = [
        "# 路由方案（自动生成）",
        "",
        f"> {datetime.now().astimezone():%Y-%m-%d %H:%M:%S}　使用模型窗口 {args.days} 天　"
        f"健康窗口 {args.health_hours} 小时　当前预设 v{cur['version']}　"
        f"供应商上限：{('仅保留前 ' + str(args.max_providers) + ' 家') if args.max_providers else '不限制'}　本次：{run_status}",
        "",
        "## 1. 你的使用模型",
        "",
        f"- 排序对象：`{target_model}`（来源：{model_source}，预设 v{cur['version']}）",
        f"- {last_write_line}",
        f"- 当前生效 order：`{active_order}`",
        f"- 当前策略：{active_policy}",
        f"- 供应商数量规则：{('默认仅保留成本最低的 ' + str(args.max_providers) + ' 家合格供应商' if args.max_providers else '不限制，保留全部合格供应商')}；"
        f"本次合格 {len(eligible_ranked)} 家，写入 {len(kept_ranked)} 家"
        + (f"，超出上限 {len(limit_excluded)} 家（不写入 order / only）" if limit_excluded else ""),
        f"- 用量口径：{u['scope']}" + (f"（命中：{usage_models}）" if usage_models else ""),
        f"- 请求 {u['req']:,}　提示 {u['prompt']/1e6:.1f}M（缓存 {u['cached']/1e6:.1f}M，命中 **{u['hit']*100:.1f}%**）",
        f"- 未缓存输入 {u['unc']/1e6:.1f}M　输出 {u['comp']/1e6:.2f}M",
        f"- 每请求平均：输入 {u['prompt']/max(u['req'],1)/1000:.0f}k　输出 {u['comp']/max(u['req'],1):.0f}",
        official_line,
        "",
        f"### 供应商实测缓存画像（近 {args.profile_hours:g} 小时；向全局 {u['hit']*100:.1f}% 命中率收缩，先验 {args.profile_prior_tokens/1e6:g}M prompt）",
        "",
    ]
    prof_rows = sorted(
        ((name, p) for name, p in prof.items() if p["prompt"] > 0),
        key=lambda kv: -(kv[1]["usage"] or 0),
    )
    if prof_rows:
        lines += [
            "| 供应商 | 请求 | prompt(M) | 实测缓存命中 | 用于估算的命中率 | 实测有效单价($/M) |",
            "|---|---:|---:|---:|---:|---:|",
        ]
        for name, p in prof_rows:
            rate = observed_rate(name)
            lines.append(
                f"| {name} | {p['req']} | {p['prompt']/1e6:.2f} | {100*p['cached']/p['prompt']:.1f}% | "
                f"{100*hit_for(name):.1f}% | {'%.4f' % rate if rate is not None else '—'} |"
            )
    else:
        lines.append("- 近期没有按供应商的实测用量，全部沿用全局命中率。")
    lines += [
        "",
        "## 2. 排除与未入选的端点",
        "",
        "### 健康过滤排除",
        "",
    ]
    if excluded:
        for tag, why in excluded:
            lines.append(f"- `{tag}` — {why}")
    else:
        lines.append("- 没有被健康条件排除的供应商")
    lines += [
        "",
        f"健康窗口 {args.health_hours:g} 小时：未完成率同侪中位数 {peer_median*100:.1f}%，"
        f"异常阈值 {incomplete_limit*100:.1f}%（绝对值≥{args.max_incomplete*100:.0f}% 且 >1.5×中位数才算异常；"
        "全供应商同时偏高更像客户端取消，不单独剔除）。",
    ]
    lines += ["", "### 未严格低于官方谷价（不进入 order / only）", ""]
    if price_excluded:
        for e in sorted(price_excluded, key=cost):
            lines.append(
                f"- `{e['tag']}`（{e['name']}，{e['quant']}）— {official_delta(e)}；"
                f"真实成本 ¥{cost(e) * fx:.2f}，官方谷价 ¥{off_cost * fx:.2f}"
            )
    else:
        lines.append("- 所有健康供应商都严格低于官方谷价")
    if unique_alts:
        lines += [
            "",
            "同一供应商只选成本最低的一个端点写进 order / only（且必须严格低于官方谷价），其余端点不入选（不是被健康条件排除）：",
            "",
        ]
        for e in unique_alts:
            chosen = best[e["slug"]]
            total = cost(e) * fx
            chosen_total = cost(chosen) * fx
            multiple = cost(e) / cost(chosen) if cost(chosen) > 0 else 0
            lines.append(
                f"- `{e['tag']}`（{e['name']}，{e['quant']}）— 近{args.days}天成本 ¥{total:.2f}，"
                f"是入选 `{chosen['tag']}`（¥{chosen_total:.2f}）的 {multiple:.2f} 倍；"
                f"单价 未缓存输入 {fmt_price(e['pin'] * fx)} / 缓存命中 {fmt_price(e['pcache'] * fx)} / "
                f"输出 {fmt_price(e['pout'] * fx)} 元/M"
            )
    lines += [
        "",
        "## 3. 排序（按你的真实结构算成本）",
        "",
        f"单价单位：**人民币元 / 百万 token**。真实成本 = 未缓存输入量×输入价 + 缓存命中量×缓存价 + 输出量×输出价："
        f"prompt/输出总量取近 {args.days} 天全局结构，缓存命中率取该供应商近 {args.profile_hours:g} 小时实测值（样本不足向全局收缩）。",
        "",
        "**入选门槛：真实成本必须严格低于 DeepSeek 官方谷价；持平或更贵都不进入 `order` / `only`。**",
        "",
        "“较官方谷价”：**降** = 你的真实成本低于官方空闲价，**涨** = 高于官方空闲价；持平为 0.00%。是实际成本差，不是挂牌单价的差。",
        "",
        "同价精度优先：实际成本相同（只容忍浮点误差）时，按标称量化位宽从高到低排："
        "fp32 > fp16/bf16 > fp8/mxfp8/int8 > fp6 > unknown > fp4/mxfp4/nvfp4/int4；"
        "价格更低的仍然优先；成本差 <1% 的近似并列沿用上一版顺序。",
        "",
        f"| # | 供应商 | tag | 精度 | 实测缓存命中 | 未缓存输入(元/M) | 缓存命中(元/M) | 输出(元/M) | 每请求真实成本(元) | 近{args.days}天总成本(元) | 较官方谷价 |",
        "|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for i, e in enumerate(ranked, 1):
        per_req = cost(e) / max(u["req"], 1) * fx
        total = cost(e) * fx
        compare = official_delta(e)
        lines.append(
            f"| {i} | {e['name']} | `{e['tag']}` | {e['quant']} | "
            f"{hit_for(e['name'])*100:.1f}% | "
            f"{fmt_price(e['pin'] * fx)} | {fmt_price(e['pcache'] * fx)} | {fmt_price(e['pout'] * fx)} | "
            f"{per_req:.4f} | {total:.2f} | {compare} |"
        )
    if limit_excluded:
        lines += [
            "",
            f"### 合格但超出供应商数量上限（不进入 order / only）",
            "",
            f"当前规则为仅保留成本最低的 {args.max_providers} 家；以下供应商同样健康且严格低于官方谷价，"
            "但排名在保留名额之外。它们只作展示，不计入写入名单，因此这里的名次互换不会触发预设更新。",
            "",
        ]
        for i, e in enumerate(limit_excluded, start=len(kept_ranked) + 1):
            lines.append(
                f"- 第 {i} 名 `{e['tag']}`（{e['name']}，{e['quant']}）— {official_delta(e)}；"
                f"每请求真实成本 ¥{cost(e) / max(u['req'], 1) * fx:.4f}，近{args.days}天 ¥{cost(e) * fx:.2f}"
            )
    if official:
        if limit_excluded:
            lines.append("")
        off_per_req = off_cost / max(u["req"], 1) * fx
        lines.append(
            f"| **基准** | {official_ep['name']} 官方直连（空闲） | `{official_ep['tag']}` | {official_ep['quant']} | "
            f"全局 {u['hit']*100:.1f}% | "
            f"{fmt_price(official['pin'] * fx)} | {fmt_price(official['pcache'] * fx)} | {fmt_price(official['pout'] * fx)} | "
            f"{off_per_req:.4f} | {off_cost * fx:.2f} | 0.00% |"
        )
        lines += ["", f"官方基准来源：{official_source}（`{official_tag}` 直连端点）；按你的用量结构折算。基准行不参与排序。", ""]
    else:
        lines += [""]

    lines += [
        "",
        "### 滞回与冷静期",
        "",
        f"- 按 order 逐家尝试的每请求期望成本：旧顺序 ${prev_E:.6f} → 新顺序 ${new_E:.6f}；"
        f"预计变化 {gain*100:+.1f}%（写回门槛：降幅 ≥ {args.min_improvement*100:.0f}%）。",
        f"- 换主供应商的冷缓存启动成本估算 ${cold_start:.4f}；预计日节省 ${daily_saving:.4f}"
        f"（按近 {args.days} 天请求量折算）。",
        f"- 冷静期：滚动 24h 最多写 {args.max_writes_per_day} 次，两次写回至少间隔 {args.min_write_interval_hours:g} 小时；"
        "策略迁移与旧首选已不合格的紧急切换不受限。",
    ]

    shown_provider = cur_provider if same else desired_provider
    section4_title = "## 4. 当前生效的 provider 配置（本次未改动）" if same else "## 4. 方案对应的 provider 配置"
    lines += [
        "",
        ("`provider.order` 只保留成本最低的 " + str(args.max_providers) + " 家合格供应商并按你的用量模型排序；"
         if args.max_providers > 0 else "`provider.order` 已按你的用量模型完整排序全部合格供应商；")
        + "`only` 用同一组",
        "完整端点 tag 做硬白名单，`allow_fallbacks: false` 禁止名单外回退。不再写 `sort`（显式",
        "order 已经是唯一排序依据）和 `max_price`（按单项挂牌价封顶，无法表达真实用量成本）。",
        "",
        section4_title,
        "",
        "```json",
        json.dumps(shown_provider, ensure_ascii=False, indent=1),
        "```",
        "",
    ]
    if same:
        if order != prev:
            lines += [
                f"> 本次分析给出的推荐顺序与当前生效顺序略有不同（预计每请求成本变化 {gain*100:+.1f}%），"
                "但未达到滞回门槛，未写回；下方为**当前生效**配置。",
                "",
            ]
        lines += [f"**本次运行未写新版本**：{'、'.join(report_reasons)}。", ""]

    Path(args.report).write_text("\n".join(lines), encoding="utf-8")
    _write_json()
    section4 = next((i for i, line in enumerate(lines) if line.startswith("## 4.")), len(lines))
    print("\n".join(lines[:section4]))
    print(f"\n完整方案：{args.report}")

    def notify(title: str, text: str) -> None:
        if not args.notify:
            return
        import subprocess

        subprocess.Popen(
            [
                "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                "-File", str(HERE / "notify.ps1"),
                "-Title", title, "-Text", text,
                "-Report", str(args.report), "-TimeoutSeconds", "120",
            ],
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )

    if same:
        print(f"预设 v{cur['version']} 无实质变化，跳过写入。")
        notify("路由方案无变化", f"v{cur['version']} 仍是最优排序：{', '.join(order[:3])}")
        raise SystemExit(0)

    if not args.apply:
        print(f"dry-run：将产生 v{cur['version'] + 1}（前 5 名：{', '.join(order[:5])}）。加 --apply 写回。")
        notify("路由方案（dry-run）", f"将改为 v{cur['version'] + 1}：{', '.join(order[:3])}")
        raise SystemExit(0)

    # 计算期间用户/其他进程可能又改过预设。写回前确认还是我们读到的同一个版本、
    # 同一个模型，避免拿旧快照把别人刚改的模型名又覆盖掉。
    latest = current_preset(preset_slug)
    latest_model = str((latest["config"] or {}).get("model") or "").strip()
    if latest["version"] != cur["version"] or latest_model != target_model:
        raise SystemExit(
            f"预设刚发生变化：读到 v{cur['version']} / {target_model}，现在 v{latest['version']} / {latest_model}；"
            "放弃本次写回，下次运行重新算。"
        )

    body = {
        # 写回必须沿用预设此刻的模型，绝不能再用一个旧的常量把用户的改名盖回去。
        "model": target_model,
        "provider": desired_provider,
        "messages": [{"role": "user", "content": "route-optimizer"}],
    }
    for k in ("cache_enabled", "cache_ttl_seconds", "system_prompt"):
        if k in cur["config"]:
            body[k] = cur["config"][k]
    call(f"/presets/{preset_slug}/chat/completions", body)
    fresh = call(f"/presets/{preset_slug}")["data"]["designated_version"]
    fresh_cfg = fresh.get("config") or {}
    got = fresh_cfg.get("provider") or {}
    got_model = str(fresh_cfg.get("model") or "").strip()
    sv = fresh.get("version")
    if got_model != target_model:
        raise SystemExit(f"写回校验失败：读回的模型 {got_model!r} 与目标 {target_model!r} 不一致")
    if json.dumps(got, sort_keys=True) != json.dumps(desired_provider, sort_keys=True):
        raise SystemExit(f"写回校验失败：读回的 provider 与期望不一致\n读回={json.dumps(got, ensure_ascii=False)}")
    try:
        record_write(sv, order, args.max_providers)
    except OSError as exc:
        print(f"提示：写回成功但记录冷静期流水失败：{exc}", file=sys.stderr)
    payload.update({"run_status": "已写回", "applied": True, "new_version": sv, "written_version": sv,
                    "written_order": list(order), "reasons": list(reasons) if reasons else ["写回成功"],
                    "same": False, "write_history": read_write_history()[-10:]})
    _write_json()
    print(f"已写回预设 v{sv}（模型 {target_model}），order/only 共 {len(order)} 个端点（均严格低于官方谷价）：{', '.join(order[:5])} ...")
    notify(f"预设已更新到 v{sv}", f"{target_model}：{len(order)} 个端点严格低于官方谷价，前 3：{', '.join(order[:3])}")
    raise SystemExit(2)


def main() -> None:
    """Public entrypoint; releases the cross-process lock even when called in-process."""
    held = None
    if "--apply" in sys.argv[1:] and os.environ.get("OR_CONSOLE_LOCK_HELD") != "1":
        from or_console.locks import operation_lock

        held = operation_lock(blocking=True, timeout=30.0)
        held.__enter__()
    try:
        _main_impl()
    finally:
        if held is not None:
            held.__exit__(None, None, None)


if __name__ == "__main__":
    main()
