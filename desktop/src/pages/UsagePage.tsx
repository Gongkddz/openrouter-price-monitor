import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, RefreshCw, Coins, Layers3, Gauge, WalletCards, CircleAlert } from "lucide-react";
import { get } from "../api";
import { Chart, chartBase, palette } from "../Chart";
import {
  cleanError, dateTime, downloadCsv, money, number, pct, price, shortDate, tokens, type Currency,
} from "../format";
import type { AppContext } from "../types";
import { Badge, Button, EmptyState, ErrorBanner, LoadingBlock, Notice, SectionTitle, Segmented } from "../ui";

type BreakdownKey = "by_provider" | "by_model" | "by_app" | "by_key";
const TABS: { key: BreakdownKey; label: string }[] = [
  { key: "by_provider", label: "供应商" }, { key: "by_model", label: "模型" },
  { key: "by_app", label: "应用" }, { key: "by_key", label: "调用 Key" },
];

function normalizeRows(key: BreakdownKey, rows: any[]) {
  if (key !== "by_model") return rows || [];
  return (rows || []).map((row: any) => ({
    name: row.name, requests: row.req, prompt: row.prompt, cached: row.cached, completion: row.comp,
    tokens: row.prompt + row.comp, usd: row.usd, alias: row.name,
  }));
}

export function UsagePage({ ctx }: { ctx: AppContext }) {
  const { currency, rate, scope, tick, dark, runTask, notify, bump, jobActive, status } = ctx;
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<BreakdownKey>("by_provider");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    get(`/api/usage?days=${days}&scope=${encodeURIComponent(scope)}&breakdowns=1`)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(cleanError(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [days, scope, tick]);

  const totals = data?.totals || {};
  const rows = normalizeRows(tab, data?.[tab] || []);
  const providerRows = data?.by_provider || [];
  const hasData = !!data?.coverage?.rows && totals.req > 0;

  const chartOption = useMemo(() => {
    const daily = data?.daily || [];
    return {
      ...chartBase(dark),
      legend: { top: 0, right: 0, icon: "roundRect", itemWidth: 8, itemHeight: 8, textStyle: { fontSize: 11, color: dark ? "#94a3b8" : "#64748b" } },
      tooltip: { ...chartBase(dark).tooltip, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => tokens(v) },
      xAxis: { type: "category", data: daily.map((d: any) => shortDate(d.date)), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { interval: Math.max(0, Math.floor(daily.length / 9)) } },
      yAxis: { type: "value", splitLine: { lineStyle: { color: dark ? "#243044" : "#eef1f5" } }, axisLabel: { formatter: (v: number) => tokens(v) } },
      series: [
        { name: "未缓存输入", type: "bar", stack: "t", barMaxWidth: 20, data: daily.map((d: any) => d.unc), itemStyle: { color: "#93c5fd" } },
        { name: "缓存命中", type: "bar", stack: "t", barMaxWidth: 20, data: daily.map((d: any) => d.cached), itemStyle: { color: palette.blue } },
        { name: "输出", type: "bar", stack: "t", barMaxWidth: 20, data: daily.map((d: any) => d.comp), itemStyle: { color: palette.orange, borderRadius: [4, 4, 0, 0] } },
      ],
    };
  }, [data, dark]);

  const costOption = useMemo(() => {
    const daily = data?.daily || [];
    return {
      ...chartBase(dark),
      tooltip: { ...chartBase(dark).tooltip, trigger: "axis", valueFormatter: (v: number) => money(v, currency, rate, 4) },
      xAxis: { type: "category", boundaryGap: false, data: daily.map((d: any) => shortDate(d.date)), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { interval: Math.max(0, Math.floor(daily.length / 9)) } },
      yAxis: { type: "value", splitLine: { lineStyle: { color: dark ? "#243044" : "#eef1f5" } }, axisLabel: { formatter: (v: number) => money(v, currency, rate, v >= 1 ? 2 : 3) } },
      series: [{
        name: "实际支出", type: "line", smooth: 0.3, symbol: "circle", symbolSize: 5, showSymbol: daily.length < 15,
        data: daily.map((d: any) => d.usd), lineStyle: { width: 2.5, color: palette.teal }, itemStyle: { color: palette.teal },
        areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: "rgba(13,148,136,.22)" }, { offset: 1, color: "rgba(13,148,136,.02)" }] } },
      }],
    };
  }, [data, dark, currency, rate]);

  const exportCsv = () => {
    if (!data) return;
    const header = ["UTC日期", "请求数", "输入Token", "缓存命中Token", "未缓存输入Token", "输出Token", `实际支出(${currency === "CNY" ? "折算CNY" : "USD"})`];
    const rowsCsv = (data.daily || []).map((d: any) => [
      d.date, d.req, d.prompt, d.cached, d.unc, d.comp, (currency === "CNY" ? d.usd * rate : d.usd).toFixed(6),
    ]);
    downloadCsv(`or-usage-${days}d-${currency.toLowerCase()}.csv`, [header, ...rowsCsv]);
    notify("success", `已导出 ${rowsCsv.length} 天的用量明细。`);
  };

  const syncNow = async () => {
    try {
      await runTask("sync-usage");
      notify("success", "最近 31 天账单用量已同步。");
      bump();
    } catch (err) { notify("error", cleanError(err)); }
  };

  if (loading && !data) return <LoadingBlock text="正在整理用量与拆分…" />;
  if (error && !data) return <ErrorBanner text={error} action={<Button size="sm" onClick={() => bump()}>重试</Button>} />;

  const configured = !!status.credential?.configured;
  return (
    <div className="page-stack">
      <div className="toolbar-row">
        <div className="toolbar-group">
          <Segmented value={String(days)} options={[{ value: "7", label: "近 7 天" }, { value: "30", label: "近 30 天" }, { value: "90", label: "近 90 天" }]} onChange={(v) => setDays(Number(v))} />
          <span className="scope-chip">分析范围 <strong>{data?.scope_name || "全部可见 Key"}</strong></span>
        </div>
        <div className="toolbar-group">
          <Button onClick={exportCsv} disabled={!hasData}><Download size={15} />导出 CSV</Button>
          <Button onClick={syncNow} disabled={jobActive || !configured}>{jobActive ? <RefreshCw size={15} className="spin" /> : <RefreshCw size={15} />}同步账单</Button>
        </div>
      </div>

      {(data?.warnings || []).map((warning: string) => <Notice key={warning} tone="warn">{warning}</Notice>)}
      {error && data && <ErrorBanner text={error} />}

      <div className="stats-grid five">
        <div className="stat-card accent-orange compact">
          <div className="stat-head"><span><WalletCards size={15} />实际支出</span></div>
          <div className="stat-value">{money(totals.usd, currency, rate, 2)}</div>
          <div className="stat-foot">{currency === "CNY" ? `$${Number(totals.usd || 0).toFixed(2)} USD` : `≈ ¥${(Number(totals.usd || 0) * rate).toFixed(2)} CNY`}</div>
        </div>
        <div className="stat-card accent-blue compact">
          <div className="stat-head"><span><BarChart3 size={15} />请求数</span></div>
          <div className="stat-value">{number(totals.req)}</div>
          <div className="stat-foot">每次 {number(totals.req ? totals.prompt / totals.req : 0)} 输入 Tokens</div>
        </div>
        <div className="stat-card accent-teal compact">
          <div className="stat-head"><span><Layers3 size={15} />总 Tokens</span></div>
          <div className="stat-value">{tokens(totals.tokens)}</div>
          <div className="stat-foot">输入 {tokens(totals.prompt)} · 输出 {tokens(totals.comp)}</div>
        </div>
        <div className="stat-card accent-violet compact">
          <div className="stat-head"><span><Gauge size={15} />缓存命中率</span></div>
          <div className="stat-value">{pct(totals.hit)}</div>
          <div className="stat-foot">命中 {tokens(totals.cached)} Tokens</div>
        </div>
        <div className="stat-card accent-slate compact">
          <div className="stat-head"><span><Coins size={15} />有效单价</span></div>
          <div className="stat-value small">{price(totals.effective_per_million, currency, rate)}</div>
          <div className="stat-foot">每百万 Tokens · 含缓存与输出</div>
        </div>
      </div>

      {!hasData ? (
        <section className="card">
          <EmptyState icon={<BarChart3 size={24} />} title={configured ? "这个范围内还没有用量" : "先配置 Management Key"}
            text={configured ? "同步后，这里会出现 Token 趋势、应用分布、供应商拆分与每个调用 Key 的账单。" : "只有管理 Key 可以读取组织或工作区账单；调用 Key 不能用于查询。"}
            action={configured ? <Button variant="primary" onClick={syncNow} disabled={jobActive}><RefreshCw size={15} />同步最近 31 天</Button> : <Button variant="primary" onClick={() => ctx.navigate("keys")}>去配置</Button>} />
        </section>
      ) : (
        <>
          <div className="usage-charts">
            <section className="card chart-card">
              <SectionTitle title="每日 Token 消耗" sub="按输入类型堆叠 · UTC 自然日" />
              <Chart option={chartOption} height={278} dark={dark} />
            </section>
            <section className="card chart-card">
              <SectionTitle title="每日实际支出" sub={currency === "CNY" ? `按当前汇率折算为 CNY（$1 = ¥${rate.toFixed(4)}）` : "账单原值 USD"} />
              <Chart option={costOption} height={278} dark={dark} />
            </section>
          </div>

          <div className="usage-grid">
            <section className="card breakdown-card">
              <SectionTitle
                title="用量拆分"
                sub="供应商、模型、应用与调用 Key 四种视角"
                right={<div className="tabs-inline">{TABS.map((item) => <button key={item.key} className={tab === item.key ? "active" : ""} onClick={() => setTab(item.key)}>{item.label}<span>{(data?.[item.key] || []).length}</span></button>)}</div>}
              />
              {rows.length ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>{tab === "by_key" ? "调用 Key" : tab === "by_app" ? "应用" : tab === "by_model" ? "模型" : "供应商"}</th><th className="num">请求</th><th className="num">输入 Tokens</th><th className="num">缓存命中</th><th className="num">输出 Tokens</th><th className="num">支出</th><th className="share-col">占比</th></tr></thead>
                    <tbody>
                      {rows.map((row: any, index: number) => {
                        const share = totals.usd ? row.usd / totals.usd : 0;
                        return (
                          <tr key={`${row.name}-${index}`}>
                            <td><div className="name-cell"><span className="provider-avatar small" data-tone={index % 5}>{String(row.alias || row.name || "?").slice(0, 1).toUpperCase()}</span><div><strong>{tab === "by_key" ? (row.alias || row.name) : row.name}</strong>{tab === "by_key" && row.alias !== row.name && <small>{row.name}</small>}{tab === "by_key" && !row.key_id && <small>未匹配到本地登记</small>}</div>{tab === "by_key" && row.tracked && <Badge tone="blue">已追踪</Badge>}</div></td>
                            <td className="num">{number(row.requests)}</td>
                            <td className="num">{tokens(row.prompt)}</td>
                            <td className="num">{row.prompt ? pct(row.cached / row.prompt) : "—"}</td>
                            <td className="num">{tokens(row.completion)}</td>
                            <td className="num strong">{money(row.usd, currency, rate, 3)}</td>
                            <td><div className="share-cell"><div className="share-track"><span style={{ width: `${Math.min(100, share * 100)}%` }} /></div><small>{pct(share)}</small></div></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : <EmptyState title={`暂无${TABS.find((item) => item.key === tab)?.label}拆分`} text="OpenRouter 的维度接口可能受当前时间范围或管理 Key 权限限制。" />}
            </section>

            <aside className="card provider-side-card">
              <SectionTitle title="供应商账单排行" sub="按实际支出" />
              {providerRows.length ? providerRows.slice(0, 6).map((row: any, index: number) => (
                <div className="provider-rank-row" key={row.name}>
                  <span className="rank-number">{String(index + 1).padStart(2, "0")}</span>
                  <div className="provider-rank-main"><div><strong>{row.name}</strong><span>{money(row.usd, currency, rate, 3)}</span></div><div className="share-track"><span style={{ width: `${totals.usd ? Math.min(100, row.usd / totals.usd * 100) : 0}%` }} /></div><small>{tokens(row.tokens)} Tokens · {pct(totals.usd ? row.usd / totals.usd : 0)}</small></div>
                </div>
              )) : <EmptyState title="暂无供应商账单" />}
              <div className="side-note"><CircleAlert size={13} /><span>“全部可见 Key”可能包含未归属或已归档 Key 的用量，因此按 Key 相加未必等于全部。</span></div>
            </aside>
          </div>
        </>
      )}

      <div className="page-footnote">
        <span>数据范围 {data?.from} → {data?.to}（UTC 自然日）· 本地覆盖 {data?.coverage?.min_date || "—"} → {data?.coverage?.max_date || "—"}</span>
        <span>最近同步 {dateTime(data?.coverage?.last_synced)} · 历史最长保留最近 31 天在线回填，其余由本地持续积累</span>
      </div>
    </div>
  );
}
