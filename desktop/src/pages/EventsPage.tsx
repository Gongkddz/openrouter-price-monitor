import { useEffect, useMemo, useState } from "react";
import { History, Search, X, Clock3, Radio, ListFilter } from "lucide-react";
import { get } from "../api";
import { cleanError, dateTime, eventLabels, fullDateTime } from "../format";
import type { AppContext } from "../types";
import { Badge, Button, EmptyState, ErrorBanner, LoadingBlock, SectionTitle } from "../ui";
import { eventKindTone } from "./OverviewPage";

const GROUPS: { key: string; label: string; kinds: string[] }[] = [
  { key: "all", label: "全部", kinds: [] },
  { key: "price", label: "价格", kinds: ["PRICE"] },
  { key: "capability", label: "能力与状态", kinds: ["QUANT", "CAP", "STATUS"] },
  { key: "membership", label: "上下架", kinds: ["NEW", "GONE", "NEWMODEL", "GONEMODEL", "MODEL"] },
  { key: "preset", label: "预设", kinds: ["PRESET"] },
  { key: "job", label: "本地任务", kinds: ["JOB"] },
];

export function EventsPage({ ctx }: { ctx: AppContext }) {
  const { tick, dark } = ctx;
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [group, setGroup] = useState("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(60);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    get("/api/events?limit=800")
      .then((result) => { if (!cancelled) setData(result.events || []); })
      .catch((err) => { if (!cancelled) setError(cleanError(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tick]);

  const currentGroup = GROUPS.find((item) => item.key === group) || GROUPS[0];
  const filtered = useMemo(() => {
    return data.filter((event: any) => {
      if (currentGroup.kinds.length && !currentGroup.kinds.includes(event.kind)) return false;
      if (search.trim()) {
        const text = `${event.kind} ${event.tag || ""} ${event.detail || ""}`.toLowerCase();
        return text.includes(search.trim().toLowerCase());
      }
      return true;
    });
  }, [data, group, search]);

  const counts = useMemo(() => Object.fromEntries(GROUPS.map((item) => [
    item.key, item.kinds.length ? data.filter((event: any) => item.kinds.includes(event.kind)).length : data.length,
  ])), [data]);

  if (loading && !data.length) return <LoadingBlock text="正在整理时间线…" />;
  if (error && !data.length) return <ErrorBanner text={error} action={<Button size="sm" onClick={() => ctx.bump()}>重试</Button>} />;

  return (
    <div className="page-stack">
      <div className="events-hero">
        <div className="events-hero-icon"><History size={24} /></div>
        <div><span>本地时间线</span><strong>{data.length} 条记录</strong><p>这里合并现有巡检的变动流水，以及控制台自己发起的刷新、试算与写回任务。它只显示已经记录的事实。</p></div>
        <div className="events-hero-stats"><div><span>价格事件</span><strong>{counts.price || 0}</strong></div><div><span>预设事件</span><strong>{counts.preset || 0}</strong></div><div><span>本地任务</span><strong>{counts.job || 0}</strong></div></div>
      </div>

      <section className="card events-card">
        <div className="events-toolbar">
          <div className="filter-chips">
            {GROUPS.map((item) => <button key={item.key} className={group === item.key ? "active" : ""} onClick={() => { setGroup(item.key); setLimit(60); }}>{item.label}<span>{counts[item.key] || 0}</span></button>)}
          </div>
          <label className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索事件、tag 或原因" />{search && <button onClick={() => setSearch("")}><X size={13} /></button>}</label>
        </div>
        {filtered.length ? (
          <>
            <div className="timeline">
              {filtered.slice(0, limit).map((event: any, index: number) => (
                <div className={`timeline-item kind-${String(event.kind || "").toLowerCase()}`} key={`${event.at}-${event.kind}-${index}`}>
                  <div className="timeline-rail"><span className="timeline-node" /><i /></div>
                  <div className="timeline-card">
                    <div className="timeline-meta">
                      <Badge tone={event.source === "job" ? (event.status === "failed" ? "red" : event.status === "succeeded" ? "green" : "blue") : eventKindTone(event.kind)}>
                        {event.source === "job" ? `任务${event.status === "succeeded" ? "成功" : event.status === "failed" ? "失败" : ""}` : (eventLabels[event.kind] || event.kind)}
                      </Badge>
                      {event.tag && <code>{event.tag}</code>}
                      <span className="timeline-time" title={fullDateTime(event.at)}><Clock3 size={12} />{dateTime(event.at)}</span>
                    </div>
                    <p>{event.detail || "（无详细说明）"}</p>
                  </div>
                </div>
              ))}
            </div>
            {filtered.length > limit && <div className="load-more"><Button onClick={() => setLimit((n) => n + 80)}>再显示 {Math.min(80, filtered.length - limit)} 条</Button><span>已显示 {limit} / {filtered.length}</span></div>}
          </>
        ) : <EmptyState icon={<ListFilter size={24} />} title="没有匹配的记录" text="换一个分类或清空搜索词。" />}
        <div className="table-footnote"><span><Radio size={13} /> 流水只追加；刷新页面不会改变这些记录。</span><span>最新事件在上方</span></div>
      </section>
    </div>
  );
}
