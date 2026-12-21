import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowUp, Calculator, CheckCircle2, CircleAlert, Search, ShieldCheck, SlidersHorizontal, X,
} from "lucide-react";
import { get } from "../api";
import { Chart, chartBase, palette } from "../Chart";
import { cleanError, dateTime, money, number, pct, pctDiff, price, tokens } from "../format";
import type { AppContext } from "../types";
import { Badge, Button, EmptyState, ErrorBanner, LoadingBlock, Modal, Notice, SectionTitle, Segmented } from "../ui";

type Mode = "cost" | "listed";
type DecisionFilter = "all" | "selected" | "excluded";

const decisionMeta: Record<string, { label: string; tone: any }> = {
  selected: { label: "准入候选", tone: "green" },
  not_cheaper: { label: "未严格便宜", tone: "orange" },
  health: { label: "健康过滤", tone: "red" },
  not_cheapest: { label: "同供应商非最低", tone: "slate" },
  over_limit: { label: "超出数量上限", tone: "blue" },
  no_baseline: { label: "缺少官方基准", tone: "neutral" },
};

export function PricesPage({ ctx }: { ctx: AppContext }) {
  const { currency, rate, scope, tick, dark, jobActive, runTask, notify, bump } = ctx;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>("cost");
  const [filter, setFilter] = useState<DecisionFilter>("all");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState("cost");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [simOpen, setSimOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setExpanded(null);
    get(`/api/prices?scope=${encodeURIComponent(scope)}`)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(cleanError(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [scope, tick]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setSortKey(next === "cost" ? "cost" : "pin");
    setSortDir("asc");
  };

  const rows = useMemo(() => {
    let items = [...(data?.entries || [])];
    if (filter === "selected") items = items.filter((e: any) => e.selected);
    if (filter === "excluded") items = items.filter((e: any) => !e.selected);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter((e: any) => `${e.tag} ${e.name} ${e.quant}`.toLowerCase().includes(q));
    }
    const value = (e: any) => {
      if (sortKey === "delta") return e.delta_pct === null ? -1e12 : e.delta_pct;
      if (sortKey === "cost") return e.cost;
      if (sortKey === "pin") return e.pin;
      if (sortKey === "pcache") return e.pcache;
      if (sortKey === "pout") return e.pout;
      if (sortKey === "hit") return e.hit;
      return e.tag || "";
    };
    items.sort((a: any, b: any) => {
      const av = value(a), bv = value(b);
      if (typeof av === "string") return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      return sortDir === "asc" ? av - bv : bv - av;
    });
    return items;
  }, [data, filter, search, sortKey, sortDir]);

  const setSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "delta" ? "desc" : "asc");
    }
  };

  const chartOption = useMemo(() => {
    const top = [...(data?.entries || [])].sort((a: any, b: any) => a.cost - b.cost).slice(0, 12).reverse();
    const base = chartBase(dark);
    const official = data?.official_cost;
    return {
      ...base,
      grid: { ...base.grid, left: 6, right: 24, top: 20, bottom: 22 },
      tooltip: { ...base.tooltip, trigger: "axis", axisPointer: { type: "shadow" }, formatter: (params: any) => {
        const p = params[0];
        const row = top[p.dataIndex];
        return `<strong>${row.name}</strong><br/><span style="color:#94a3b8">${row.tag}</span><br/>按你的成本：${money(row.cost, currency, rate, 3)}<br/>较官方谷价：${pctDiff(row.delta_pct)}`;
      } },
      xAxis: {
        type: "value", max: official ? Math.max(...top.map((e: any) => e.cost), official) * 1.1 : undefined,
        splitLine: { lineStyle: { color: dark ? "#243044" : "#eef1f5" } },
        axisLabel: { formatter: (v: number) => money(v, currency, rate, 2) },
      },
      yAxis: { type: "category", data: top.map((e: any) => e.tag.length > 32 ? e.tag.slice(0, 30) + "…" : e.tag), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { fontSize: 10, width: 170, overflow: "truncate" } },
      series: [{
        type: "bar", barMaxWidth: 12,
        data: top.map((e: any) => ({ value: e.cost, itemStyle: { color: e.selected ? palette.blue : e.decision === "not_cheaper" ? "#fb923c" : palette.slate, borderRadius: [0, 4, 4, 0], opacity: e.selected ? 1 : 0.75 } })),
        label: { show: true, position: "right", fontSize: 10, color: dark ? "#cbd5e1" : "#475569", formatter: (p: any) => money(p.value, currency, rate, 2) },
        markLine: official ? {
          symbol: "none", silent: true, lineStyle: { color: palette.orange, type: "dashed", width: 1.4 },
          label: { formatter: `官方谷价 ${money(official, currency, rate, 2)}`, position: "insideEndTop", rotate: 0, distance: 7, color: palette.orange, fontSize: 10 },
          data: [{ xAxis: official }],
        } : undefined,
      }],
    };
  }, [data, dark, currency, rate]);

  const refreshMarket = async () => {
    try {
      const job = await runTask("refresh-data");
      notify("success", `行情快照已更新：${job.result?.market?.endpoints || 0} 个端点。`);
      bump();
    } catch (err) { notify("error", cleanError(err)); }
  };

  if (loading && !data) return <LoadingBlock text="正在计算各端点的真实成本…" />;
  if (error && !data) return <ErrorBanner text={error} action={<Button size="sm" onClick={() => bump()}>重试</Button>} />;

  return (
    <div className="page-stack">
      <div className="price-context-bar">
        <div className="context-model">
          <span className="model-orb">M</span>
          <div><strong>{data?.model || "—"}</strong><span>行情快照 {dateTime(data?.snapshot_at)} · 预设 v{data?.preset_version || "—"}</span></div>
        </div>
        <div className="context-note">
          <ShieldCheck size={16} />
          <span><strong>当前是分析口径：{data?.scope_name}</strong>。这里的筛选和模拟不会改变预设更新范围。</span>
        </div>
        <Button size="sm" onClick={refreshMarket} disabled={jobActive}>刷新行情</Button>
      </div>

      {(data?.warnings || []).map((warning: string) => <Notice key={warning} tone="warn">{warning}</Notice>)}
      {error && data && <ErrorBanner text={error} />}
      {data?.official_error && <Notice tone="warn">官方直连基准回退失败：{data.official_error}</Notice>}

      <div className="price-summary-strip">
        <div><span>官方空闲基准</span><strong>{money(data?.official_cost, currency, rate, 2)}</strong><small>按同一批真实用量折算 · {data?.official?.tag || "—"}</small></div>
        <div><span>准入候选</span><strong>{data?.selected_count ?? "—"} <em>/ {data?.entries?.length || 0} 端点</em></strong><small>{data?.provider_limit?.enabled ? `健康且严格低价，按规则仅保留成本最低的 ${data.provider_limit.max_providers} 家` : "健康且严格低于官方谷价、同供应商成本最低；当前不限制数量"}</small></div>
        <div><span>用量结构</span><strong>{tokens(data?.usage?.prompt)} <em>输入</em> + {tokens(data?.usage?.comp)} <em>输出</em></strong><small>{data?.usage_scope} · {data?.policy?.days} 天 · 缓存 {pct(data?.global_hit)}</small></div>
        <div><span>汇率展示</span><strong>{currency === "CNY" ? `¥${rate.toFixed(4)}` : `$${Number(1).toFixed(2)}`} <em>/ USD</em></strong><small>CNY 为当前汇率折算，不改变准入计算</small></div>
      </div>

      <section className="card chart-card">
        <SectionTitle
          title="成本排行 · 你的真实用量结构"
          sub="越靠左越省；橙线是官方空闲价基准。紫色端点为当前用量下的准入候选。"
          right={<Button variant="primary" size="sm" onClick={() => setSimOpen(true)}><Calculator size={15} />用量模拟器</Button>}
        />
        {(data?.entries || []).length ? <Chart option={chartOption} height={350} dark={dark} /> : <EmptyState title="暂无端点数据" />}
      </section>

      <section className="card price-table-card">
        <div className="price-toolbar">
          <div className="price-toolbar-left">
            <Segmented value={mode} options={[
              { value: "cost", label: "按你的成本", title: "使用你的真实 Prompt 结构与该供应商实测缓存命中率" },
              { value: "listed", label: "挂牌单价", title: "按输入、缓存、输出的每百万 Token 单价对比" },
            ]} onChange={(v) => switchMode(v as Mode)} />
            <div className="filter-chips">
              {([["all", `全部 ${data?.entries?.length || 0}`], ["selected", `准入候选 ${data?.selected_count || 0}`], ["excluded", `未入选 ${(data?.entries?.length || 0) - (data?.selected_count || 0)}`]] as [DecisionFilter, string][]).map(([key, label]) => (
                <button key={key} className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}</button>
              ))}
            </div>
          </div>
          <label className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索供应商、tag 或精度" />{search && <button onClick={() => setSearch("")}><X size={13} /></button>}</label>
        </div>

        <div className="table-wrap price-table-wrap">
          <table className="data-table price-table">
            <thead>
              <tr>
                <th><button className="th-sort" onClick={() => setSort("tag")}>端点 {sortKey === "tag" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th className="num"><button className="th-sort" onClick={() => setSort("cost")}>你的成本 {sortKey === "cost" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th className="num"><button className="th-sort" onClick={() => setSort("delta")}>较官方谷价 {sortKey === "delta" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th className="num"><button className="th-sort" onClick={() => setSort("hit")}>估算命中 {sortKey === "hit" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th className="num"><button className="th-sort" onClick={() => setSort("pin")}>未缓存输入 {sortKey === "pin" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th className="num"><button className="th-sort" onClick={() => setSort("pcache")}>缓存输入 {sortKey === "pcache" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th className="num"><button className="th-sort" onClick={() => setSort("pout")}>输出 {sortKey === "pout" && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>
                <th>判定</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e: any) => {
                const meta = decisionMeta[e.decision] || decisionMeta.no_baseline;
                const isOpen = expanded === e.tag;
                const highlight = mode === "listed" ? (sortKey === "pin" ? "pin" : sortKey === "pcache" ? "pcache" : sortKey === "pout" ? "pout" : "") : sortKey === "cost" ? "cost" : "";
                return (
                  <PriceRow key={e.tag} entry={e} open={isOpen} onToggle={() => setExpanded(isOpen ? null : e.tag)}
                    meta={meta} currency={currency} rate={rate} highlight={highlight} mode={mode} data={data} />
                );
              })}
            </tbody>
          </table>
          {!rows.length && <EmptyState title="没有符合条件的端点" text="试试清除搜索或切换判定筛选。" />}
        </div>
        <div className="table-footnote">
          <span><CircleAlert size={13} /> 单价单位：{currency} / 百万 Tokens；“你的成本”是估算值，实际账单以 OpenRouter 为准。{data?.provider_limit?.enabled ? `合格 ${data.provider_limit.qualified_count} 家，按数量上限保留 ${data.provider_limit.kept_count} 家。` : "当前不限制供应商数量。"}</span>
          <span>{rows.length} / {data?.entries?.length || 0} 个端点 · 点击任意行查看完整参数</span>
        </div>
      </section>

      <div className="info-grid three">
        <div className="info-card"><span className="info-icon blue"><Calculator size={18} /></span><div><strong>成本怎么算</strong><p>Prompt × (1 − 实测命中) × 输入价 + Prompt × 实测命中 × 缓存价 + 输出 × 输出价。供应商命中率会向全局命中率收缩。</p></div></div>
        <div className="info-card"><span className="info-icon orange"><ShieldCheck size={18} /></span><div><strong>谁能进入预设</strong><p>健康、支持 tools 与 response_format、真实成本严格低于官方空闲价，并且是同一供应商里成本最低的端点。</p></div></div>
        <div className="info-card"><span className="info-icon teal"><SlidersHorizontal size={18} /></span><div><strong>页面与写回的区别</strong><p>这里不含优化器的实时 5xx / 未完成率全量校验。正式更新前会重新读取预设并完整计算，仍受滞回和冷静期约束。</p></div></div>
      </div>

      <SimulatorModal open={simOpen} onClose={() => setSimOpen(false)} data={data} currency={currency} rate={rate} />
    </div>
  );
}

function PriceRow({ entry: e, open, onToggle, meta, currency, rate, highlight, mode, data }: any) {
  return (
    <>
      <tr className={`price-row ${open ? "open" : ""} ${e.selected ? "selected-row" : ""}`} onClick={onToggle}>
        <td>
          <div className="endpoint-cell">
            <span className={`endpoint-orb ${e.selected ? "ok" : ""}`}>{e.name.slice(0, 1).toUpperCase()}</span>
            <div><strong>{e.name}</strong><span>{e.tag}</span></div>
            <Badge tone={e.selected ? "blue" : "neutral"} className="quant-badge">{e.quant}</Badge>
            {e.is_official && <Badge tone="orange">官方</Badge>}
          </div>
        </td>
        <td className={`num strong ${highlight === "cost" ? "col-highlight" : ""}`}>{money(e.cost, currency, rate, 3)}</td>
        <td className={`num ${e.delta_pct === null ? "" : e.delta_pct > 0 ? "text-green" : "text-red"}`}>{pctDiff(e.delta_pct)}</td>
        <td className="num">{pct(e.hit)}</td>
        <td className={`num ${highlight === "pin" ? "col-highlight" : ""}`}>{price(e.pin, currency, rate)}</td>
        <td className={`num ${highlight === "pcache" ? "col-highlight" : ""}`}>{price(e.pcache, currency, rate)}</td>
        <td className={`num ${highlight === "pout" ? "col-highlight" : ""}`}>{price(e.pout, currency, rate)}</td>
        <td><Badge tone={meta.tone}>{meta.label}</Badge></td>
      </tr>
      {open && (
        <tr className="detail-row"><td colSpan={8}>
          <div className="row-detail">
            <div className="detail-grid">
              <div><span>判定原因</span><strong>{e.decision_reason}</strong></div>
              <div><span>每请求真实成本</span><strong>{money(e.per_request, currency, rate, 5)}</strong></div>
              <div><span>上下文 / 最大输出</span><strong>{tokens(e.context)} / {tokens(e.maxout)}</strong></div>
              <div><span>5 分钟 / 30 分钟在线率</span><strong>{e.up5 ?? "—"}% / {e.up30 ?? "—"}%</strong></div>
              <div><span>工具调用</span><strong>{e.tools ? <span className="text-green"><CheckCircle2 size={13} /> 支持</span> : "不支持"}</strong></div>
              <div><span>结构化输出</span><strong>{e.response_format ? <span className="text-green"><CheckCircle2 size={13} /> 支持</span> : "不支持"}</strong></div>
              <div><span>同一供应商的最低价端点</span><strong>{e.best_for_provider ? "是" : "否"}</strong></div>
              <div><span>币种</span><strong>{currency === "CNY" ? `折算 CNY · $1 = ¥${rate.toFixed(4)}` : "USD 原始计价"}</strong></div>
            </div>
            {mode === "cost" && data?.official_cost && <p className="detail-formula">本端点成本 = {tokens(data.usage.prompt)} × (1 − {pct(e.hit)}) × {price(e.pin, currency, rate)} + {tokens(data.usage.prompt)} × {pct(e.hit)} × {price(e.pcache, currency, rate)} + {tokens(data.usage.comp)} × {price(e.pout, currency, rate)}，再除以 10⁶。</p>}
          </div>
        </td></tr>
      )}
    </>
  );
}

function SimulatorModal({ open, onClose, data, currency, rate }: { open: boolean; onClose: () => void; data: any; currency: any; rate: number }) {
  const [requests, setRequests] = useState(300);
  const [input, setInput] = useState(60000);
  const [hitPct, setHitPct] = useState(80);
  const [output, setOutput] = useState(1200);
  const result = useMemo(() => {
    const hit = Math.max(0, Math.min(100, hitPct)) / 100;
    const prompt = Math.max(0, requests) * Math.max(0, input);
    const comp = Math.max(0, requests) * Math.max(0, output);
    return [...(data?.entries || [])].map((e: any) => ({
      ...e,
      simDay: (prompt * (1 - hit) * e.pin + prompt * hit * e.pcache + comp * e.pout) / 1e6,
    })).sort((a: any, b: any) => a.simDay - b.simDay);
  }, [data, requests, input, hitPct, output]);
  const official = useMemo(() => {
    if (!data?.official) return null;
    const hit = Math.max(0, Math.min(100, hitPct)) / 100;
    const prompt = Math.max(0, requests) * Math.max(0, input);
    const comp = Math.max(0, requests) * Math.max(0, output);
    return (prompt * (1 - hit) * data.official.pin + prompt * hit * data.official.pcache + comp * data.official.pout) / 1e6;
  }, [data, requests, input, hitPct, output]);
  return (
    <Modal open={open} onClose={onClose} title="用量结构模拟器" subtitle="换一组输入，看看不同端点会花多少钱。仅用于分析，不参与更新。"
      size="lg" footer={<Button variant="primary" onClick={onClose}>完成</Button>}>
      <div className="sim-inputs">
        <label><span>每日请求数</span><input type="number" min={0} value={requests} onChange={(e) => setRequests(Number(e.target.value) || 0)} /><em>次 / 天</em></label>
        <label><span>平均输入 Tokens / 次</span><input type="number" min={0} value={input} onChange={(e) => setInput(Number(e.target.value) || 0)} /><em>包括缓存与未缓存</em></label>
        <label><span>缓存命中率</span><input type="number" min={0} max={100} value={hitPct} onChange={(e) => setHitPct(Number(e.target.value) || 0)} /><em>%</em></label>
        <label><span>平均输出 Tokens / 次</span><input type="number" min={0} value={output} onChange={(e) => setOutput(Number(e.target.value) || 0)} /><em>Tokens</em></label>
      </div>
      <div className="sim-summary">
        <span>每月请求约 <strong>{number(requests * 30)}</strong> 次</span>
        <span>输入约 <strong>{tokens(requests * input * 30)}</strong> Tokens / 月</span>
        {official !== null && <span>官方基准模拟 <strong>{money(official * 30, currency, rate, 2)}</strong> / 月</span>}
      </div>
      <div className="table-wrap sim-table">
        <table className="data-table">
          <thead><tr><th>#</th><th>端点</th><th className="num">每日成本</th><th className="num">近 30 天模拟</th><th className="num">较官方基准</th></tr></thead>
          <tbody>
            {result.slice(0, 8).map((e: any, index: number) => (
              <tr key={e.tag}>
                <td><span className={`rank-badge rank-${index + 1}`}>{index + 1}</span></td>
                <td><div className="endpoint-cell"><div><strong>{e.name}</strong><span>{e.tag} · {e.quant}</span></div>{index === 0 && <Badge tone="green">最低</Badge>}</div></td>
                <td className="num">{money(e.simDay, currency, rate, 3)}</td>
                <td className="num strong">{money(e.simDay * 30, currency, rate, 2)}</td>
                <td className={`num ${official !== null && e.simDay < official ? "text-green" : "text-red"}`}>{official ? pctDiff(100 * (1 - e.simDay / official)) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Notice tone="info">模拟器用同一命中率估算所有端点，不会预测“把某家提为主力后缓存回暖”的效应；正式更新仍会使用每个供应商的实测画像与全部安全规则。</Notice>
    </Modal>
  );
}
