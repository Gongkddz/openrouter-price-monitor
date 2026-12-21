import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowRight, ArrowUp, CheckCircle2, CircleAlert, Clock3, History, Info,
  Play, RefreshCw, Route, ShieldCheck, Sparkles, TrendingDown, XCircle, Minus,
} from "lucide-react";
import { get } from "../api";
import { cleanError, dateTime, money, number, pct, price, type Currency } from "../format";
import type { AppContext } from "../types";
import { Badge, Button, EmptyState, ErrorBanner, LoadingBlock, Modal, Notice, SectionTitle } from "../ui";

const statusTone: Record<string, any> = {
  "已写回": "green", "dry-run": "blue", "未写回": "orange", "无变化": "slate",
};

export function RoutingPage({ ctx }: { ctx: AppContext }) {
  const { currency, rate, tick, notify, bump, jobActive, runTask, status } = ctx;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [applyResult, setApplyResult] = useState<any>(null);
  const [simulating, setSimulating] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await get("/api/routing");
      setData(result);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [tick]);

  const latest = data?.latest;
  const stale = !!(latest && data?.current_preset?.version && latest.preset_version !== data.current_preset.version);
  const canApply = !!(latest && !latest.applied && !latest.same && !stale && (latest.hard_reasons?.length || 0) > 0);
  const autoRunning = simulating || !!jobActive;
  const configured = !!status?.credential?.configured;

  const simulate = async () => {
    setSimulating(true);
    try {
      await runTask("simulate-route");
      notify("success", "试算完成；没有修改预设。");
      bump();
    } catch (err) {
      notify("error", cleanError(err));
    } finally {
      setSimulating(false);
    }
  };

  const openApply = () => {
    setApplyError("");
    setApplyResult(null);
    setConfirmOpen(true);
  };

  const confirmApply = async () => {
    if (!latest) return;
    setApplying(true);
    setApplyError("");
    try {
      const job = await ctx.runTask("apply-route", { expected_version: latest.preset_version });
      setApplyResult(job.result);
    } catch (err) {
      setApplyError(cleanError(err));
    } finally {
      setApplying(false);
    }
  };

  const tableEntries = useMemo(() => {
    if (!latest) return [];
    const recommended = latest.recommended_order || [];
    const previous = latest.previous_order || [];
    return (latest.ranked || []).map((entry: any) => ({
      ...entry,
      new_pos: recommended.indexOf(entry.tag) + 1,
      old_pos: previous.indexOf(entry.tag) + 1,
      delta_pct: latest.official_cost ? 100 * (1 - entry.cost / latest.official_cost) : null,
    }));
  }, [latest]);

  if (loading && !data) return <LoadingBlock text="正在读取当前预设与上次试算…" />;
  if (error && !data) return <ErrorBanner text={error} action={<Button size="sm" onClick={load}>重试</Button>} />;

  return (
    <div className="page-stack">
      <div className="route-scope-banner">
        <div className="scope-lock"><ShieldCheck size={18} /></div>
        <div><strong>自动测算 · 全部可见 Key · 最近 {data?.policy?.days || 7} 天</strong><p>打开、刷新和定时更新时自动测算；只读账单与行情、不调用模型、不消耗 Token、不改预设。顶栏筛选只影响分析，不影响写回口径。</p></div>
        <button className="text-link quiet-refresh" onClick={simulate} disabled={autoRunning || !configured} title="静默重新测算，不会写回预设">
          <RefreshCw size={13} className={autoRunning ? "spin" : ""} />{autoRunning ? "自动测算中" : "重新测算"}
        </button>
      </div>

      {error && data && <ErrorBanner text={error} />}
      {stale && (
        <Notice tone="warn" icon={<XCircle size={16} />}>
          <strong>预设已经变化：</strong>当前生效 v{data.current_preset.version}，而上次试算基于 v{latest.preset_version}。为避免用旧方案覆盖新改动，已禁用写回，请重新试算。
        </Notice>
      )}

      {!latest ? (
        <section className="card route-empty-card auto-calc-card">
          {autoRunning ? (
            <>
              <div className="auto-calc-orb"><RefreshCw size={26} className="spin" /></div>
              <h2>正在自动测算路由建议…</h2>
              <p>不用点任何按钮。正在读取实时行情、账单与规则；完成后这里会直接变成结论页，已有结果也会先展示、再在后台刷新。</p>
              <div className="auto-calc-facts"><span><ShieldCheck size={14} />无模型调用</span><span><Clock3 size={14} />不消耗 Token</span><span><CheckCircle2 size={14} />不写回预设</span></div>
            </>
          ) : configured ? (
            <EmptyState icon={<RefreshCw size={26} />} title="这次自动测算没有完成" text="可能是一时没有拉取到数据、用量窗口内缺少同系列用量，或 OpenRouter 请求超时。账单与行情仍可正常查看。"
              action={<Button onClick={simulate} disabled={autoRunning}><RefreshCw size={15} />重试自动测算</Button>} />
          ) : (
            <EmptyState icon={<ShieldCheck size={26} />} title="连接管理 Key 后会自动测算" text="首次配置完成，路由建议会和其他页面一起自动出现，不需要手动点“开始试算”。"
              action={<Button variant="primary" onClick={() => ctx.navigate("keys")}>去配置管理 Key</Button>} />
          )}
          <div className="route-empty-steps">
            <div><span>01</span><strong>自动读取真实用量</strong><p>当前预设模型与同系列 Token 结构</p></div>
            <ChevronLine />
            <div><span>02</span><strong>自动计算真实成本</strong><p>挂牌单价 × 你的缓存与输入输出结构</p></div>
            <ChevronLine />
            <div><span>03</span><strong>只在你确认后写回</strong><p>严格低价、健康、滞回与冷静期</p></div>
          </div>
        </section>
      ) : (
        <>
          <section className={`card decision-hero ${latest.applied ? "applied" : latest.same ? "steady" : "action"}`}>
            <div className="decision-main">
              <div className="decision-top">
                <Badge tone={statusTone[latest.run_status] || "neutral"} dot>{latest.run_status || "试算完成"}</Badge>
                <span className="decision-time"><Clock3 size={13} />{dateTime(latest.generated_at)}</span>
                <Badge tone="neutral">试算基线 v{latest.preset_version}</Badge>
              </div>
              <h2>{latest.applied ? `预设已更新到 v${latest.new_version}` : latest.same ? (latest.blocked_reason ? "推荐暂被规则拦下" : "当前顺序已是最稳妥的选择") : "发现值得应用的顺序变化"}</h2>
              <p className="decision-description">
                {latest.applied
                  ? `已写入 ${latest.written_order?.length || 0} 个端点，并读回校验模型与 provider 配置一致。`
                  : latest.same
                    ? (latest.reasons || []).join("；")
                    : `预计每请求期望成本变化 ${latest.gain >= 0 ? "−" : "+"}${Math.abs(Number(latest.gain || 0) * 100).toFixed(1)}%，满足当前写回规则。`}
              </p>
              <div className="decision-chips">
                <span><Route size={13} />{latest.target_model}</span>
                <span><TrendingDown size={13} />每请求 {money(latest.previous_expected_per_request, currency, rate, 5)} <ArrowRight size={11} /> {money(latest.recommended_expected_per_request, currency, rate, 5)}</span>
                <span><ShieldCheck size={13} />allow_fallbacks = false</span>
              </div>
            </div>
            <div className="decision-actions">
              {latest.applied ? (
                <div className="applied-stamp"><CheckCircle2 size={22} /><div><strong>读回校验通过</strong><span>预设 v{latest.written_version}</span></div></div>
              ) : canApply ? (
                <>
                  <Button variant="primary" size="lg" onClick={openApply} disabled={!!jobActive}><ShieldCheck size={17} />审核并更新预设</Button>
                  <span>先展示确认差异，再由你确认写回</span>
                </>
              ) : latest.same ? (
                <div className="decision-blocked"><CircleAlert size={19} /><div><strong>{latest.blocked_reason ? "未写回" : "无需写回"}</strong><span>{latest.blocked_reason || "建议没有越过滞回门槛"}</span></div></div>
              ) : (
                <Button variant="primary" onClick={simulate}>重新检查</Button>
              )}
            </div>
          </section>

          {latest.same && !latest.blocked_reason && latest.recommended_order?.join("|") !== latest.active_order?.join("|") && (
            <Notice tone="info" icon={<Info size={16} />}>
              <strong>试算推荐与当前生效顺序略有不同，但本次没有写回。</strong> 上方展示了规则给出的原因；下方“推荐顺序”仅供观察，不会自动生效。
            </Notice>
          )}
          {latest.blocked_reason && <Notice tone="warn" icon={<Clock3 size={16} />}><strong>冷静期 / 写入频率限制：</strong>{latest.blocked_reason}</Notice>}

          <div className="stats-grid four route-metrics">
            <div className="stat-card compact accent-blue">
              <div className="stat-head"><span>旧顺序每请求期望成本</span></div>
              <div className="stat-value small">{money(latest.previous_expected_per_request, currency, rate, 5)}</div>
              <div className="stat-foot">按 order 逐家尝试，含失败后降级的概率</div>
            </div>
            <div className="stat-card compact accent-teal">
              <div className="stat-head"><span>推荐顺序每请求期望成本</span></div>
              <div className="stat-value small">{money(latest.recommended_expected_per_request, currency, rate, 5)}</div>
              <div className="stat-foot">新顺序预计变化 <strong className={latest.gain >= 0 ? "text-green" : "text-red"}>{latest.gain >= 0 ? "降" : "升"} {Math.abs(Number(latest.gain || 0) * 100).toFixed(1)}%</strong></div>
            </div>
            <div className="stat-card compact accent-orange">
              <div className="stat-head"><span>预计日节省</span></div>
              <div className="stat-value small">{money(latest.daily_saving, currency, rate, 4)}</div>
              <div className="stat-foot">写回门槛：降幅 ≥ {pct(latest.limits?.min_improvement, 0)} 且日省 &gt; 冷启动</div>
            </div>
            <div className="stat-card compact accent-violet">
              <div className="stat-head"><span>换主供应商冷启动估算</span></div>
              <div className="stat-value small">{money(latest.cold_start_cost, currency, rate, 4)}</div>
              <div className="stat-foot">24h 最多写 {latest.limits?.max_writes_per_day} 次 · 最短间隔 {latest.limits?.min_write_interval_hours}h</div>
            </div>
          </div>

          <div className="routing-two-col">
            <section className="card order-card">
              <SectionTitle title="推荐顺序" sub={`${tableEntries.length} 个入选端点${latest.provider_limit?.enabled ? ` · 从 ${latest.provider_limit?.qualified_count ?? tableEntries.length} 家合格供应商中按上限保留前 ${latest.provider_limit?.max_providers} 家` : " · 不限制供应商数量"}`} right={<Badge tone="blue">{latest.applied ? "已生效" : latest.same ? "当前仅推荐" : "待确认"}</Badge>} />
              <div className="order-list">
                {tableEntries.map((e: any) => {
                  const move = !e.old_pos ? "new" : e.old_pos - e.new_pos;
                  return (
                    <div className="order-row" key={e.tag}>
                      <span className={`order-pos ${e.new_pos <= 3 ? "top" : ""}`}>{String(e.new_pos).padStart(2, "0")}</span>
                      <span className="provider-avatar" data-tone={e.new_pos % 5}>{e.name.slice(0, 1).toUpperCase()}</span>
                      <div className="order-name"><strong>{e.name}</strong><span>{e.tag}</span></div>
                      <Badge tone="neutral" className="quant-badge">{e.quant}</Badge>
                      <div className="order-cost"><strong>{money(e.cost, currency, rate, 3)}</strong><span>总成本 · 命中 {pct(e.hit)}</span></div>
                      <div className="order-delta"><strong className="text-green">{e.delta_pct === null ? "—" : `低 ${e.delta_pct.toFixed(1)}%`}</strong><span>较官方谷价</span></div>
                      <div className={`order-move ${move === "new" ? "up" : move > 0 ? "up" : move < 0 ? "down" : ""}`}>
                        {move === "new" ? <><Sparkles size={12} />新入选</> : move > 0 ? <><ArrowUp size={12} />{move}</> : move < 0 ? <><ArrowDown size={12} />{-move}</> : <><Minus size={12} />持平</>}
                        <small>{e.old_pos ? `原第 ${e.old_pos} 位` : "原名单外"}</small>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="order-foot">
                <span>官方谷价基准：{latest.official ? <strong>{money(latest.official_cost, currency, rate, 2)}</strong> : "—"} <em>（{latest.official?.source || "未取得"}）</em></span>
                <span>用量口径：{latest.usage?.scope} · {number(latest.usage?.req)} 次请求</span>
              </div>
            </section>

            <div className="routing-side">
              <section className="card">
                <SectionTitle title="判断依据与规则约束" sub="硬性原因 = 可申请写回；软性原因 = 触发滞回/限制" />
                <div className="reason-list">
                  {(latest.hard_reasons || []).map((r: string, i: number) => <div className="reason-item hard" key={`h-${i}`}><span>硬性变化</span><strong>{r}</strong></div>)}
                  {(latest.soft_reasons || []).map((r: string, i: number) => <div className="reason-item soft" key={`s-${i}`}><span>未达门槛</span><strong>{r}</strong></div>)}
                  {latest.blocked_reason && <div className="reason-item blocked"><span>冷静期</span><strong>{latest.blocked_reason}</strong></div>}
                  {!latest.hard_reasons?.length && !latest.soft_reasons?.length && !latest.blocked_reason && <div className="reason-item neutral"><span>结论</span><strong>{(latest.reasons || ["顺序一致"]).join("；")}</strong></div>}
                </div>
                <div className="policy-mini">
                  <div><span>健康窗口</span><strong>{latest.limits?.health_hours}h</strong></div>
                  <div><span>最低在线率</span><strong>{latest.limits?.min_uptime}%</strong></div>
                  <div><span>未完成率上限</span><strong>{pct(latest.limits?.max_incomplete, 0)}</strong></div>
                  <div><span>画像窗口</span><strong>{latest.limits?.profile_hours}h</strong></div>
                  <div><span>供应商数量</span><strong>{latest.limits?.max_providers > 0 ? `最多 ${latest.limits.max_providers} 家` : "不限制"}</strong></div>
                </div>
                <button className="text-link" onClick={() => ctx.navigate("rules")}>在规则页调整这些参数 →</button>
              </section>

              <section className="card">
                <SectionTitle title="写回流水" sub="仅显示本程序成功写入的版本" />
                {(latest.write_history || []).length ? (
                  <div className="write-history">
                    {[...(latest.write_history || [])].reverse().slice(0, 6).map((item: any) => (
                      <div className="write-row" key={`${item.version}-${item.at}`}><span className="timeline-dot" /><div><strong>预设 v{item.version}</strong><span>{dateTime(item.at)} · 首选 {item.order?.[0] || "—"}</span></div><Badge tone="green">已校验</Badge></div>
                    ))}
                  </div>
                ) : <EmptyState title="暂无写回记录" />}
              </section>
            </div>
          </div>

          <section className="card">
            <SectionTitle title="落选端点与原因" sub={`从 ${number((latest.ranked?.length || 0) + (latest.limit_excluded?.length || 0) + (latest.excluded?.length || 0) + (latest.price_excluded?.length || 0) + (latest.alternates?.length || 0))} 个候选端点筛到 ${latest.ranked?.length || 0} 个入选`} />
            <div className="exclusion-grid">
              <details className="reason-group" open={(latest.limit_excluded || []).length > 0 && (latest.limit_excluded || []).length <= 4}>
                <summary><span className="exclude-dot blue" /><strong>合格但超出数量上限</strong><Badge tone="blue">{latest.limit_excluded?.length || 0}</Badge><ArrowDown size={14} /></summary>
                <div className="reason-body">{(latest.limit_excluded || []).map((e: any) => <div key={e.tag}><code>{e.tag}</code><span>合格第 {e.eligible_rank} 名 · {e.reason}</span></div>)}{!(latest.limit_excluded || []).length && <p>{latest.provider_limit?.enabled ? `没有合格供应商超出前 ${latest.provider_limit?.max_providers} 家的上限。` : "当前不限制供应商数量。"}</p>}</div>
              </details>
              <details className="reason-group" open={(latest.price_excluded || []).length > 0 && (latest.price_excluded || []).length <= 4}>
                <summary><span className="exclude-dot orange" /><strong>未严格低于官方谷价</strong><Badge tone="orange">{latest.price_excluded?.length || 0}</Badge><ArrowDown size={14} /></summary>
                <div className="reason-body">{(latest.price_excluded || []).map((e: any) => <div key={e.tag}><code>{e.tag}</code><span>{e.reason}</span></div>)}{!(latest.price_excluded || []).length && <p>没有因价格被排除的端点。</p>}</div>
              </details>
              <details className="reason-group" open={(latest.excluded || []).length > 0 && (latest.excluded || []).length <= 3}>
                <summary><span className="exclude-dot red" /><strong>健康与兼容性过滤</strong><Badge tone="red">{latest.excluded?.length || 0}</Badge><ArrowDown size={14} /></summary>
                <div className="reason-body">{(latest.excluded || []).map((e: any) => <div key={e.tag}><code>{e.tag}</code><span>{e.reason}</span></div>)}{!(latest.excluded || []).length && <p>没有被健康条件排除的供应商。</p>}</div>
              </details>
              <details className="reason-group">
                <summary><span className="exclude-dot slate" /><strong>同供应商已有更便宜端点</strong><Badge tone="slate">{latest.alternates?.length || 0}</Badge><ArrowDown size={14} /></summary>
                <div className="reason-body">{(latest.alternates || []).map((e: any) => <div key={e.tag}><code>{e.tag}</code><span>{e.reason}</span></div>)}{!(latest.alternates || []).length && <p>没有同供应商的其它候选端点。</p>}</div>
              </details>
            </div>
          </section>

          <WritebackModal
            open={confirmOpen} onClose={() => !applying && setConfirmOpen(false)} onConfirm={confirmApply}
            applying={applying} error={applyError} result={applyResult} latest={latest}
            currency={currency} rate={rate} presetSlug={data?.current_preset?.config ? (data.current_preset.config.slug || data?.latest?.preset_slug) : data?.latest?.preset_slug}
          />
        </>
      )}
    </div>
  );
}

function ChevronLine() {
  return <div className="chevron-line"><ArrowRight size={16} /></div>;
}

function WritebackModal({ open, onClose, onConfirm, applying, error, result, latest, currency, rate, presetSlug }: any) {
  const changed = (latest?.previous_order || []).filter((tag: string) => !(latest?.recommended_order || []).includes(tag)).length;
  return (
    <Modal open={open} onClose={onClose} size="md" title={result ? "预设更新完成" : "确认更新 OpenRouter 预设"}
      subtitle={result ? "写回后已重新读取并校验" : "这是会真正写入远端预设的操作，请确认后再继续。"}
      footer={result ? <Button variant="primary" onClick={onClose}>完成</Button> : <>
        <Button onClick={onClose} disabled={applying}>取消</Button>
        <Button variant="primary" onClick={onConfirm} disabled={applying}>{applying ? <RefreshCw size={15} className="spin" /> : <ShieldCheck size={16} />}{applying ? "写回并校验中…" : "确认更新预设"}</Button>
      </>}>
      {result ? (
        <div className="apply-success">
          <span className="success-orb"><CheckCircle2 size={28} /></span>
          <h3>预设 v{result.preset_version} → v{result.written_version || result.new_version}</h3>
          <p>已写入 {result.written_order?.length || result.recommended_order?.length || 0} 个端点，<code>order</code> 与 <code>only</code> 一致，<code>allow_fallbacks=false</code>。读回的模型与 provider 配置均与期望一致。</p>
          <div className="apply-receipt"><span>更新后的首选</span><strong>{result.written_order?.[0] || result.recommended_order?.[0]}</strong><span>备份文件与写回流水已保存；如果后续需要回退，可在 OpenRouter 预设版本历史中恢复上一版。</span></div>
        </div>
      ) : (
        <div className="confirm-body">
          {error && <ErrorBanner text={error} />}
          <Notice tone="warn" icon={<CircleAlert size={16} />}>本次写回不仅修改首选供应商，也会把 <code>order / only</code> 更新为同一组完整端点 tag，并关闭名单外回退。</Notice>
          <div className="confirm-grid">
            <div><span>预设</span><strong>{presetSlug || latest?.preset_slug || "—"}</strong></div>
            <div><span>版本</span><strong>v{latest?.preset_version} → v{Number(latest?.preset_version || 0) + 1}</strong></div>
            <div><span>底层模型</span><strong>{latest?.target_model}</strong></div>
            <div><span>写入端点数量</span><strong>{latest?.ranked?.length || 0} 个（{latest?.provider_limit?.enabled ? `上限 ${latest.provider_limit?.max_providers} 家，合格 ${latest.provider_limit?.qualified_count ?? latest?.ranked?.length} 家` : "不限制数量"}）</strong></div>
            <div><span>名单移除 / 新入选</span><strong>{changed} 个移除 · {(latest?.recommended_order || []).filter((tag: string) => !(latest?.previous_order || []).includes(tag)).length} 个新入选</strong></div>
            <div><span>优化范围</span><strong>全部可见 Key · 最近 {latest?.limits?.days || 7} 天</strong></div>
            <div><span>每请求期望成本</span><strong>{money(latest?.previous_expected_per_request, currency, rate, 5)} → {money(latest?.recommended_expected_per_request, currency, rate, 5)}</strong></div>
            <div><span>预计日节省</span><strong>{money(latest?.daily_saving, currency, rate, 4)}{currency === "CNY" ? `（$${Number(latest?.daily_saving || 0).toFixed(4)}）` : ""}</strong></div>
          </div>
          <p className="confirm-note">点击确认后，程序会再次读取预设版本；如果版本或模型已变化，本次写回会自动放弃并要求重新试算。写回期间其它刷新任务会等待或提示稍后重试。</p>
        </div>
      )}
    </Modal>
  );
}
