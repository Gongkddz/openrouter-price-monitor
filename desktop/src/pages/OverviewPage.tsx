import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight, WalletCards, MousePointerClick, Database, Gauge, TrendingDown, Route,
  Sparkles, Clock3, CircleAlert, RefreshCw,
} from "lucide-react";
import { get } from "../api";
import { Chart, chartBase, palette } from "../Chart";
import { money, number, tokens, pct, price, shortDate, dateTime, cleanError, eventLabels } from "../format";
import type { AppContext } from "../types";
import { Badge, Button, EmptyState, ErrorBanner, LoadingBlock, SectionTitle } from "../ui";

const statusTone: Record<string, any> = {
  "已写回": "green", "dry-run": "blue", "未写回": "orange", "无变化": "slate",
};

export function OverviewPage({ ctx }: { ctx: AppContext }) {
  const { currency, rate, scope, tick, dark, status, navigate, runTask, notify, bump, jobActive } = ctx;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [chartMode, setChartMode] = useState<"tokens" | "cost">("tokens");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    get(`/api/overview?days=30&scope=${encodeURIComponent(scope)}`)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(cleanError(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [scope, tick]);

  const usage = data?.usage;
  const totals = usage?.totals || {};
  const route = data?.route;
  const hasUsage = !!usage?.coverage?.rows && !!totals.req;
  const configured = !!status.credential?.configured;

  const tokenOption = useMemo(() => {
    const daily = usage?.daily || [];
    const base = chartBase(dark);
    if (chartMode === "cost") {
      return {
        ...base,
        legend: { show: false },
        xAxis: { type: "category", data: daily.map((d: any) => shortDate(d.date)), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { interval: Math.max(0, Math.floor(daily.length / 8)) } },
        yAxis: { type: "value", splitLine: { lineStyle: { color: dark ? "#243044" : "#eef1f5" } }, axisLabel: { formatter: (v: number) => money(v, currency, rate, v >= 1 ? 2 : 3) } },
        tooltip: { ...base.tooltip, trigger: "axis", valueFormatter: (v: number) => money(v, currency, rate, 3) },
        series: [{
          name: "实际支出", type: "line", smooth: 0.32, symbol: "circle", symbolSize: 5, showSymbol: daily.length < 12,
          data: daily.map((d: any) => d.usd), lineStyle: { width: 2.5, color: palette.orange },
          itemStyle: { color: palette.orange },
          areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: "rgba(249,115,22,.25)" }, { offset: 1, color: "rgba(249,115,22,.02)" }] } },
        }],
      };
    }
    return {
      ...base,
      legend: { right: 0, top: 0, icon: "roundRect", itemWidth: 8, itemHeight: 8, textStyle: { fontSize: 11, color: dark ? "#94a3b8" : "#64748b" } },
      tooltip: {
        ...base.tooltip, trigger: "axis", axisPointer: { type: "shadow" },
        valueFormatter: (v: number) => tokens(v),
      },
      xAxis: { type: "category", data: daily.map((d: any) => shortDate(d.date)), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { interval: Math.max(0, Math.floor(daily.length / 8)) } },
      yAxis: { type: "value", splitLine: { lineStyle: { color: dark ? "#243044" : "#eef1f5" } }, axisLabel: { formatter: (v: number) => tokens(v) } },
      series: [
        { name: "未缓存输入", type: "bar", stack: "tokens", barMaxWidth: 18, data: daily.map((d: any) => d.unc), itemStyle: { color: "#93c5fd", borderRadius: [0, 0, 0, 0] } },
        { name: "缓存命中", type: "bar", stack: "tokens", barMaxWidth: 18, data: daily.map((d: any) => d.cached), itemStyle: { color: "#2563eb" } },
        { name: "输出", type: "bar", stack: "tokens", barMaxWidth: 18, data: daily.map((d: any) => d.comp), itemStyle: { color: palette.orange, borderRadius: [4, 4, 0, 0] } },
      ],
    };
  }, [usage, chartMode, currency, rate, dark]);

  const providerOption = useMemo(() => {
    const all = (usage?.by_provider || []).filter((r: any) => r.usd > 0);
    const top = all.slice(0, 5);
    const other = all.slice(5).reduce((sum: number, row: any) => sum + row.usd, 0);
    const rows = other > 0 ? [...top, { name: "其他供应商", usd: other }] : top;
    const colors = ["#2563eb", "#0d9488", "#f97316", "#7c3aed", "#38bdf8", "#e11d48"];
    const total = all.reduce((sum: number, row: any) => sum + row.usd, 0);
    return {
      ...chartBase(dark),
      tooltip: { ...chartBase(dark).tooltip, trigger: "item", valueFormatter: (v: number) => money(v, currency, rate, 3) },
      legend: { bottom: 0, icon: "circle", itemWidth: 7, itemHeight: 7, textStyle: { fontSize: 11, color: dark ? "#94a3b8" : "#64748b" } },
      series: [{
        type: "pie", radius: ["58%", "79%"], center: ["50%", "44%"], avoidLabelOverlap: true,
        itemStyle: { borderWidth: 3, borderColor: dark ? "#131c2d" : "#ffffff", borderRadius: 5 },
        label: { show: false }, emphasis: { scaleSize: 4 },
        data: rows.map((row: any, index: number) => ({ name: row.name, value: row.usd, itemStyle: { color: colors[index % colors.length] } })),
      }],
      graphic: [
        { type: "text", left: "center", top: "35%", style: { text: money(total, currency, rate, 2), fontSize: 18, fontWeight: 700, fill: dark ? "#f1f5f9" : "#0f172a", fontFamily: "Segoe UI, Microsoft YaHei UI" } },
        { type: "text", left: "center", top: "47%", style: { text: "供应商占比", fontSize: 11, fill: dark ? "#94a3b8" : "#64748b" } },
      ],
    };
  }, [usage, currency, rate, dark]);

  const syncNow = async () => {
    try {
      await runTask("sync-usage");
      notify("success", "最近 31 天用量已同步。");
      bump();
    } catch (err) {
      notify("error", cleanError(err));
    }
  };

  if (loading && !data) return <LoadingBlock text="正在读取用量与路由摘要…" />;
  if (error && !data) return <ErrorBanner text={error} action={<Button size="sm" onClick={() => bump()}>重试</Button>} />;

  return (
    <div className="page-stack">
      {!configured && (
        <div className="onboarding-banner">
          <div className="onboarding-icon"><Sparkles size={22} /></div>
          <div>
            <strong>先连接你的 OpenRouter 管理 Key</strong>
            <p>它会安全地保存在 Windows 凭据管理器，仅用于读取账单、读取预设和更新预设。调用模型的 Key 不需要填写。</p>
          </div>
          <Button variant="primary" onClick={() => navigate("keys")}>配置管理 Key <ArrowRight size={15} /></Button>
        </div>
      )}

      <div className="stats-grid four">
        <div className="stat-card accent-orange">
          <div className="stat-head"><span><WalletCards size={16} />实际支出</span><Badge tone="neutral">近 30 天</Badge></div>
          <div className="stat-value">{money(totals.usd, currency, rate, 2)}</div>
          <div className="stat-foot">
            <span>{currency === "CNY" ? `$${Number(totals.usd || 0).toFixed(2)} USD` : `≈ ¥${(Number(totals.usd || 0) * rate).toFixed(2)} CNY`}</span>
            <span className="dot-sep" /><span>账单原值</span>
          </div>
        </div>
        <div className="stat-card accent-blue">
          <div className="stat-head"><span><MousePointerClick size={16} />请求数</span></div>
          <div className="stat-value">{number(totals.req)}</div>
          <div className="stat-foot">单次平均 <strong>{money(totals.cost_per_request, currency, rate, 5)}</strong></div>
        </div>
        <div className="stat-card accent-teal">
          <div className="stat-head"><span><Database size={16} />消耗 Token</span></div>
          <div className="stat-value">{tokens(totals.tokens)}</div>
          <div className="stat-foot">输入 {tokens(totals.prompt)} <span className="dot-sep" /> 输出 {tokens(totals.comp)}</div>
        </div>
        <div className="stat-card accent-violet">
          <div className="stat-head"><span><Gauge size={16} />缓存命中率</span></div>
          <div className="stat-value">{pct(totals.hit)}</div>
          <div className="stat-foot">有效单价 <strong>{price(totals.effective_per_million, currency, rate)}</strong> / M</div>
        </div>
      </div>

      {hasUsage ? (
        <div className="overview-grid">
          <section className="card chart-card">
            <SectionTitle
              title={chartMode === "tokens" ? "每日 Token 结构" : "每日实际支出"}
              sub={`UTC 自然日 · 近 30 天 · 当前范围：${usage.scope_name}`}
              right={<div className="segmented segmented-sm"><button className={chartMode === "tokens" ? "active" : ""} onClick={() => setChartMode("tokens")}>Tokens</button><button className={chartMode === "cost" ? "active" : ""} onClick={() => setChartMode("cost")}>费用</button></div>}
            />
            <Chart option={tokenOption} height={286} dark={dark} />
          </section>
          <section className="card chart-card donut-card">
            <SectionTitle title="供应商花费" sub="实际支出占比" />
            {(usage.by_provider || []).length ? <Chart option={providerOption} height={286} dark={dark} /> : <EmptyState title="暂无供应商拆分" text="同步账单后显示" />}
          </section>
        </div>
      ) : (
        <section className="card">
          <EmptyState
            icon={<Database size={24} />}
            title={configured ? "还没有用量数据" : "连接后开始积累你的用量视图"}
            text={configured ? "同步最近 31 天账单，所有计算都在本地完成。" : "配置 Management Key 后，即可读取账单与实时端点价格。"}
            action={configured
              ? <Button variant="primary" onClick={syncNow} disabled={jobActive}><RefreshCw size={15} />同步最近 31 天</Button>
              : <Button variant="primary" onClick={() => navigate("keys")}>去配置 Key</Button>}
          />
        </section>
      )}

      <div className="overview-grid lower">
        <section className="card route-preview">
          <SectionTitle
            title="当前生效路由"
            sub={`按预设 ${route?.preset_version ? "v" + route.preset_version : status.preset_version ? "v" + status.preset_version : "—"} 的实际顺序展示`}
            right={<button className="text-link" onClick={() => navigate("routing")}>查看完整策略 <ArrowRight size={14} /></button>}
          />
          {route?.active_order?.length ? (
            <div className="route-mini-list">
              {route.active_order.slice(0, 6).map((tag: string, index: number) => (
                <div className="route-mini-row" key={tag}>
                  <span className={`rank-badge rank-${index + 1}`}>{index + 1}</span>
                  <span className="provider-avatar" data-tone={index % 5}>{tag.slice(0, 1).toUpperCase()}</span>
                  <div className="route-mini-name"><strong>{tag.split("/")[0]}</strong><span>{tag}</span></div>
                  <span className="route-mini-meta">{index === 0 ? "当前首选" : "备用"}</span>
                  <ArrowRight size={14} className="muted-icon" />
                </div>
              ))}
              {route.active_order.length > 6 && <div className="more-hint">另有 {route.active_order.length - 6} 个合格端点按顺序候补</div>}
            </div>
          ) : (
            <EmptyState
              icon={jobActive ? <RefreshCw size={24} className="spin" /> : <Route size={24} />}
              title={!configured ? "连接后自动展示当前路由" : jobActive ? "正在自动测算路由…" : "路由建议正在准备"}
              text={!configured ? "配置 Management Key 后，行情、账单与路由分析会自动加载，不需要手动开始试算。" : "打开应用时已自动读取账单和行情；结果会直接出现在这里，不写回预设。"}
              action={!configured
                ? <Button variant="primary" onClick={() => navigate("keys")}>配置管理 Key</Button>
                : !jobActive ? <Button onClick={() => navigate("routing")}>查看路由页 <ArrowRight size={15} /></Button> : undefined}
            />
          )}
        </section>

        <section className="card recommendation-card">
          <SectionTitle title="本次更新建议" sub="由现有路由优化器计算" />
          {route ? (
            <>
              <div className="recommendation-head">
                <Badge tone={statusTone[route.run_status] || "neutral"} dot>{route.run_status || "已试算"}</Badge>
                <span>预设 v{route.preset_version} → {route.new_version ? "v" + route.new_version : route.same ? "保持不变" : "v" + (Number(route.preset_version || 0) + 1)}</span>
              </div>
              <div className="recommendation-title">
                {route.same ? "当前顺序无需写回" : (route.blocked_reason ? "建议已生成，但被规则拦下" : "发现更优的供应商顺序")}
              </div>
              <p className="recommendation-reason">{route.reasons?.length ? route.reasons.join("；") : "当前策略无需调整。"}</p>
              <div className="recommendation-metrics">
                <div><span><TrendingDown size={14} />每请求期望成本变化</span><strong>{route.gain === undefined ? "—" : `${route.gain >= 0 ? "降" : "升"} ${Math.abs(route.gain * 100).toFixed(1)}%`}</strong></div>
                <div><span>合格端点</span><strong>{route.recommended_order?.length || 0} 个</strong></div>
              </div>
              <Button variant="primary" className="w-full" onClick={() => navigate("routing")}>查看方案与原因 <ArrowRight size={15} /></Button>
              <button className="text-link center" onClick={async () => {
                try {
                  await runTask("simulate-route");
                  notify("success", "已重新试算，未修改预设。");
                  bump();
                } catch (err) { notify("error", cleanError(err)); }
              }} disabled={jobActive}><RefreshCw size={13} />重新试算</button>
            </>
          ) : (
            <EmptyState
              icon={jobActive ? <RefreshCw size={24} className="spin" /> : <Sparkles size={24} />}
              title={!configured ? "配置后自动生成建议" : jobActive ? "正在自动测算更新建议…" : "本次建议暂时没有生成"}
              text={!configured ? "连接管理 Key 后，每次打开或刷新都会自动计算，无需点击“开始试算”。" : "只做只读测算；如果行情或用量暂时缺失，可以直接刷新，或到路由页查看原因。"}
              action={!configured
                ? <Button variant="primary" onClick={() => navigate("keys")}>配置管理 Key <ArrowRight size={15} /></Button>
                : !jobActive ? <Button onClick={() => navigate("routing")}>查看路由页 <ArrowRight size={15} /></Button> : undefined}
            />
          )}
        </section>
      </div>

      <section className="card">
        <SectionTitle title="最近变动" sub="价格、能力、预设与本地任务" right={<button className="text-link" onClick={() => navigate("events")}>全部记录 <ArrowRight size={14} /></button>} />
        {(data?.recent_events || []).length ? (
          <div className="event-mini-list">
            {data.recent_events.slice(0, 6).map((event: any, index: number) => (
              <div className="event-mini" key={`${event.at}-${index}`}>
                <Badge tone={eventKindTone(event.kind)}>{eventLabels[event.kind] || event.kind}</Badge>
                <span className="event-mini-detail">{event.detail}</span>
                <span className="event-mini-tag">{event.tag}</span>
                <span className="event-mini-time"><Clock3 size={12} />{dateTime(event.at)}</span>
              </div>
            ))}
          </div>
        ) : <EmptyState title="暂无变动记录" text="巡检与本地任务产生的结果会出现在这里。" />}
      </section>

      <div className="page-footnote">
        <span><CircleAlert size={13} /> 金额原值为 USD；{currency === "CNY" ? "当前按实时汇率折算为 CNY 展示" : "当前按 USD 展示"}。</span>
        <span>UTC 日口径 · 数据覆盖 {usage?.coverage?.min_date || "—"} → {usage?.coverage?.max_date || "—"}</span>
      </div>
    </div>
  );
}

export function eventKindTone(kind: string): any {
  if (["PRICE", "GONE", "GONEMODEL"].includes(kind)) return "orange";
  if (["NEW", "NEWMODEL", "MODEL"].includes(kind)) return "blue";
  if (["STATUS", "QUANT", "CAP"].includes(kind)) return "violet";
  if (kind === "PRESET") return "green";
  return "neutral";
}
