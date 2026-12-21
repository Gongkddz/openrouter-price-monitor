import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays, Check, CircleAlert, GitCompareArrows, Info, Plus, RotateCcw, Save, ShieldCheck, Trash2, X,
} from "lucide-react";
import { get, put } from "../api";
import { cleanError } from "../format";
import type { AppContext } from "../types";
import { Badge, Button, ErrorBanner, Field, LoadingBlock, Modal, Notice, SectionTitle } from "../ui";

const POLICY_FIELDS: { key: string; label: string; unit: string; hint: string; step?: string; min?: number; max?: number }[] = [
  { key: "days", label: "用量窗口", unit: "天", hint: "使用最近多少天的同系列 Token 结构。", min: 1, max: 90 },
  { key: "health_hours", label: "健康统计窗口", unit: "小时", hint: "读取 5xx 与未完成率的最近窗口。", step: "0.1", min: 0.1, max: 168 },
  { key: "profile_hours", label: "实测缓存画像窗口", unit: "小时", hint: "按供应商统计缓存命中率的最近窗口。", step: "0.1", min: 0.1, max: 744 },
  { key: "profile_prior_M", label: "缓存命中先验样本", unit: "百万 prompt tokens", hint: "样本不足时向全局命中率收缩的强度。", step: "0.1", min: 0, max: 1000 },
  { key: "min_uptime", label: "最低在线率", unit: "%", hint: "5 分钟与 30 分钟在线率都必须达到。", step: "0.1", min: 0, max: 100 },
  { key: "min_requests", label: "失败率统计最少请求数", unit: "次", hint: "样本不足时不触发 5xx / 未完成率过滤。", min: 1, max: 1000000 },
  { key: "max_incomplete_pct", label: "未完成率绝对上限", unit: "%", hint: "还须高于同侪中位数的 1.5 倍才算异常。", step: "0.1", min: 0, max: 100 },
  { key: "min_improvement_pct", label: "常规重排最小降幅", unit: "%", hint: "低于此降幅不写回；紧急切换不受限。", step: "0.5", min: 0, max: 100 },
  { key: "max_writes_per_day", label: "滚动 24h 最多写回", unit: "次", hint: "策略迁移与紧急切换不计入常规限制。", min: 0, max: 100 },
  { key: "min_write_interval_hours", label: "两次写回最短间隔", unit: "小时", hint: "常规重排必须等待的冷静期。", step: "0.5", min: 0, max: 744 },
];

function parseRules(rules: any) {
  return {
    form: {
      model: rules.model || "", familyPrefix: rules.familyPrefix || "", officialTag: rules.officialTag || "",
      presetSlug: rules.presetSlug || "", holidaysUTC: [...(rules.holidaysUTC || [])],
      ignoredTags: [...(rules.ignoredTags || [])], roles: { C_min_images: Number(rules.roles?.C_min_images || 0) },
      capabilities: { ...(rules.capabilities || {}) },
    },
    policy: {
      days: Number(rules.policy.days), health_hours: Number(rules.policy.health_hours), profile_hours: Number(rules.policy.profile_hours),
      profile_prior_M: Number(rules.policy.profile_prior_tokens) / 1_000_000,
      min_uptime: Number(rules.policy.min_uptime), min_requests: Number(rules.policy.min_requests),
      max_incomplete_pct: Number(rules.policy.max_incomplete) * 100, min_improvement_pct: Number(rules.policy.min_improvement) * 100,
      max_writes_per_day: Number(rules.policy.max_writes_per_day), min_write_interval_hours: Number(rules.policy.min_write_interval_hours),
      max_providers: Number(rules.policy.max_providers ?? 5),
    },
  };
}

function toPayload(state: any) {
  const p = state.policy;
  return {
    ...state.form,
    policy: {
      days: Number(p.days), health_hours: Number(p.health_hours), profile_hours: Number(p.profile_hours),
      profile_prior_tokens: Number(p.profile_prior_M) * 1_000_000,
      min_uptime: Number(p.min_uptime), min_requests: Number(p.min_requests),
      max_incomplete: Number(p.max_incomplete_pct) / 100, min_improvement: Number(p.min_improvement_pct) / 100,
      max_writes_per_day: Number(p.max_writes_per_day), min_write_interval_hours: Number(p.min_write_interval_hours),
      max_providers: Number(p.max_providers),
    },
  };
}

export function RulesPage({ ctx }: { ctx: AppContext }) {
  const { tick, notify, bump } = ctx;
  const [rules, setRules] = useState<any>(null);
  const [state, setState] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [holiday, setHoliday] = useState("");
  const [tag, setTag] = useState("");
  const [newCapTag, setNewCapTag] = useState("");
  const [newCapImages, setNewCapImages] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await get("/api/rules");
      setRules(result);
      setState(parseRules(result));
    } catch (err) { setError(cleanError(err)); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [tick]);

  const original = useMemo(() => rules ? JSON.stringify(toPayload(parseRules(rules))) : "", [rules]);
  const current = useMemo(() => state ? JSON.stringify(toPayload(state)) : "", [state]);
  const dirty = !!state && current !== original;

  const diff = useMemo(() => {
    if (!rules || !state) return [];
    const before = toPayload(parseRules(rules));
    const after = toPayload(state);
    const labels: Record<string, string> = {
      model: "兜底模型名", familyPrefix: "家族前缀", officialTag: "官方端点 tag", presetSlug: "预设 slug",
      holidaysUTC: "节假日（UTC）", ignoredTags: "忽略提醒的标签", roles: "快照角色", capabilities: "人工能力表",
    };
    const changes: { label: string; before: any; after: any }[] = [];
    for (const key of Object.keys(labels)) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
        changes.push({ label: labels[key], before: before[key], after: after[key] });
      }
    }
    for (const field of POLICY_FIELDS) {
      if (before.policy[field.key] !== after.policy[field.key]) {
        changes.push({ label: `路由策略 · ${field.label}`, before: before.policy[field.key], after: after.policy[field.key] });
      }
    }
    if (before.policy.max_providers !== after.policy.max_providers) {
      changes.push({
        label: "路由策略 · 预设供应商数量上限",
        before: before.policy.max_providers === 0 ? "不限制" : `${before.policy.max_providers} 家`,
        after: after.policy.max_providers === 0 ? "不限制" : `${after.policy.max_providers} 家`,
      });
    }
    return changes;
  }, [rules, state]);

  if (loading && !state) return <LoadingBlock text="正在读取当前规则…" />;
  if (error && !state) return <ErrorBanner text={error} action={<Button size="sm" onClick={load}>重试</Button>} />;
  if (!state) return null;

  const updateForm = (patch: any) => setState((s: any) => ({ ...s, form: { ...s.form, ...patch } }));
  const updatePolicy = (key: string, value: number) => setState((s: any) => ({ ...s, policy: { ...s.policy, [key]: value } }));

  const addHoliday = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holiday)) { notify("error", "请选择有效日期（yyyy-MM-dd）。"); return; }
    if (state.form.holidaysUTC.includes(holiday)) { setHoliday(""); return; }
    updateForm({ holidaysUTC: [...state.form.holidaysUTC, holiday].sort() });
    setHoliday("");
  };
  const addTag = () => {
    const value = tag.trim();
    if (!value) return;
    if (!state.form.ignoredTags.includes(value)) updateForm({ ignoredTags: [...state.form.ignoredTags, value].sort() });
    setTag("");
  };
  const addCapability = () => {
    const value = newCapTag.trim();
    if (!value) { notify("error", "请输入端点 tag。"); return; }
    updateForm({ capabilities: { ...state.form.capabilities, [value]: { images: Number(newCapImages) || 0 } } });
    setNewCapTag(""); setNewCapImages(0);
  };
  const setCapabilityImages = (key: string, value: number) => updateForm({
    capabilities: { ...state.form.capabilities, [key]: { images: value } },
  });
  const removeCapability = (key: string) => {
    const next = { ...state.form.capabilities }; delete next[key];
    updateForm({ capabilities: next });
  };
  const discard = () => { setState(parseRules(rules)); setSaveError(""); };
  const save = async () => {
    setSaving(true); setSaveError("");
    try {
      const result = await put("/api/rules", toPayload(state));
      setRules(result);
      setState(parseRules(result));
      setConfirmOpen(false);
      notify("success", "规则已保存。没有自动重算，也没有修改远端预设。");
      bump();
    } catch (err) { setSaveError(cleanError(err)); }
    finally { setSaving(false); }
  };

  return (
    <div className="page-stack rules-page">
      <Notice tone="info" icon={<ShieldCheck size={16} />}>
        <strong>规则是声明式表单，不是可执行脚本。</strong> 修改只写入本地 config.json，不会自动试算或更新预设；写入远端仍然必须经过路由页的试算与确认，计算公式本身不可改。
      </Notice>

      <section className="card rules-card">
        <SectionTitle title="巡检与预设" sub="决定跟随哪个预设、模型和官方基准；这些字段同时影响巡检与路由优化。" />
        <div className="form-grid four">
          <Field label="预设 slug" hint="通过管理 Key 读取与写回这个预设。"><input value={state.form.presetSlug} onChange={(e) => updateForm({ presetSlug: e.target.value })} /></Field>
          <Field label="兜底模型名" hint="预设读取不到模型时使用；仍建议与当前预设保持一致。"><input value={state.form.model} onChange={(e) => updateForm({ model: e.target.value })} /></Field>
          <Field label="模型族前缀" hint="同系列没有用量时，用这个前缀下所有模型的历史结构兜底。"><input value={state.form.familyPrefix} onChange={(e) => updateForm({ familyPrefix: e.target.value })} /></Field>
          <Field label="官方端点 tag" hint="严格低价基准从该端点的实时价格取得；不在带 Key 清单时回退公开清单。"><input value={state.form.officialTag} onChange={(e) => updateForm({ officialTag: e.target.value })} /></Field>
        </div>
      </section>

      <section className="card rules-card">
        <SectionTitle title="价格带与节假日" sub="空闲/高峰按 UTC 工作日时段判断；中国法定节假日需要人工维护，系统不会自动推断。" right={<Badge tone="orange">人工维护</Badge>} />
        <div className="form-grid two">
          <div>
            <Field label="额外的空闲日（UTC，全天按空闲价）" hint="新增日期后记得保存；已保存的节假日会同时用于巡检与优化器的官方谷价还原。">
              <div className="inline-add"><input type="date" value={holiday} onChange={(e) => setHoliday(e.target.value)} /><Button onClick={addHoliday}><Plus size={15} />添加</Button></div>
            </Field>
            <div className="chip-wrap">{state.form.holidaysUTC.length ? state.form.holidaysUTC.map((d: string) => <span className="date-chip" key={d}><CalendarDays size={13} />{d}<button onClick={() => updateForm({ holidaysUTC: state.form.holidaysUTC.filter((x: string) => x !== d) })} aria-label={`移除 ${d}`}><X size={12} /></button></span>) : <span className="muted-copy">还没有额外的节假日。</span>}</div>
          </div>
          <div>
            <Field label="忽略提醒的端点 tag" hint="只影响巡检时是否弹出该类端点的提醒，不影响优化器是否把它选进预设。">
              <div className="inline-add"><input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="例如 relace/prime" onKeyDown={(e) => e.key === "Enter" && addTag()} /><Button onClick={addTag}><Plus size={15} />添加</Button></div>
            </Field>
            <div className="chip-wrap">{state.form.ignoredTags.length ? state.form.ignoredTags.map((t: string) => <span className="tag-chip" key={t}>{t}<button onClick={() => updateForm({ ignoredTags: state.form.ignoredTags.filter((x: string) => x !== t) })} aria-label={`移除 ${t}`}><X size={12} /></button></span>) : <span className="muted-copy">没有忽略任何提醒。</span>}</div>
          </div>
        </div>
      </section>

      <section className="card rules-card">
        <SectionTitle title="人工能力表" sub="图片上限与 C 角色阈值只影响巡检快照中的“角色最优”展示，不参与路由准入或扣费计算。" right={<Badge tone="neutral">仅巡检展示</Badge>} />
        <div className="form-grid two capability-settings">
          <Field label="C 角色 · 多图兜底的最低图片上限" hint="图片数 ≥ 此值的端点才会被列为 C 角色候选。">
            <div className="unit-input"><input type="number" min={0} value={state.form.roles.C_min_images} onChange={(e) => updateForm({ roles: { C_min_images: Number(e.target.value) || 0 } })} /><span>张</span></div>
          </Field>
          <div className="capability-note"><Info size={15} /><span>OpenRouter 不提供“单次请求可收多少张图片”的统一字段，所以这张表一直是人工实测。路由优化器不做图片能力过滤。</span></div>
        </div>
        <div className="capability-table">
          <div className="capability-head"><span>端点 tag</span><span>最多图片张数</span><span /></div>
          {Object.entries(state.form.capabilities).map(([capTag, capValue]: any) => (
            <div className="capability-row" key={capTag}><code>{capTag}</code><div className="unit-input"><input type="number" min={0} value={capValue.images} onChange={(e) => setCapabilityImages(capTag, Number(e.target.value) || 0)} /><span>张</span></div><button className="icon-btn subtle" onClick={() => removeCapability(capTag)} aria-label={`删除 ${capTag}`}><Trash2 size={15} /></button></div>
          ))}
          <div className="capability-row add"><input value={newCapTag} onChange={(e) => setNewCapTag(e.target.value)} placeholder="新端点 tag，例如 provider/fp4" /><div className="unit-input"><input type="number" min={0} value={newCapImages} onChange={(e) => setNewCapImages(Number(e.target.value) || 0)} /><span>张</span></div><Button size="sm" onClick={addCapability}><Plus size={14} />加入</Button></div>
        </div>
      </section>

      <section className="card rules-card">
        <SectionTitle title="预设里的供应商数量" sub="默认开启：只把成本最低的 5 家合格供应商写进预设；也可以关闭限制或自定义保留数量。" right={<Badge tone="blue">减少无意义更新</Badge>} />
        <div className="provider-limit-options">
          <button type="button" className={state.policy.max_providers > 0 ? "active" : ""} onClick={() => updatePolicy("max_providers", state.policy.max_providers > 0 ? state.policy.max_providers : 5)}>
            <span className="limit-radio">{state.policy.max_providers > 0 && <span />}</span>
            <div><strong>开启数量限制（推荐）</strong><p>只保留真实成本最低的 N 家健康供应商；第 N 名之后的名次互换、价格变动不再触发预设更新。</p></div>
          </button>
          <button type="button" className={state.policy.max_providers === 0 ? "active" : ""} onClick={() => updatePolicy("max_providers", 0)}>
            <span className="limit-radio">{state.policy.max_providers === 0 && <span />}</span>
            <div><strong>关闭限制 · 不限数量</strong><p>把所有健康且严格低于官方谷价的合格供应商都写进 <code>order / only</code>，与旧版本行为一致。</p></div>
          </button>
        </div>
        {state.policy.max_providers > 0 ? (
          <div className="provider-limit-count">
            <Field label="保留供应商数量" hint="默认 5 家；前端按真实成本排序后只写入前 N 家。设为 0 等同于不限制。">
              <div className="unit-input"><input type="number" min={1} max={500} step={1} value={state.policy.max_providers} onChange={(e) => updatePolicy("max_providers", Math.min(500, Math.max(1, Math.floor(Number(e.target.value) || 5))))} /><span>家</span></div>
            </Field>
            <div className="provider-limit-quick">
              <span>常用值</span>
              {[5, 10].map((n) => <button type="button" key={n} className={state.policy.max_providers === n ? "active" : ""} onClick={() => updatePolicy("max_providers", n)}>{n} 家{n === 5 ? " · 默认" : ""}</button>)}
            </div>
          </div>
        ) : (
          <p className="provider-limit-note">当前不限制数量：所有合格供应商都会进入预设，因此靠后供应商的名次变化也可能触发更新。</p>
        )}
        <p className="provider-limit-note">超出上限的供应商仍会出现在价格对比与路由页的“合格但超出上限”中，只是不会写入预设。本机 <code>更新预设.cmd</code> 与 OR Console 共用同一条规则。</p>
      </section>

      <section className="card rules-card">
        <SectionTitle title="路由优化策略" sub="以下参数直接传给现有 route-optimizer.py；默认值就是项目一直使用的安全阈值。" right={<Badge tone="blue">USD 计算，不受显示货币影响</Badge>} />
        <div className="policy-grid">
          {POLICY_FIELDS.map((field) => (
            <Field key={field.key} label={field.label} hint={field.hint}>
              <div className="unit-input"><input type="number" step={field.step || "1"} min={field.min} max={field.max} value={state.policy[field.key]} onChange={(e) => updatePolicy(field.key, Number(e.target.value))} /><span>{field.unit}</span></div>
            </Field>
          ))}
        </div>
        <div className="formula-box">
          <strong>固定公式与门槛（只读）</strong>
          <code>端点成本 = Prompt × (1 − 实测命中) × 输入价 + Prompt × 实测命中 × 缓存价 + 输出 × 输出价</code>
          <p>缓存命中率按供应商实测、向全局命中率收缩。只有健康且成本严格低于官方谷价的同供应商最低端点可以进入 <code>order / only</code>，并设置 <code>allow_fallbacks=false</code>；再按上面的供应商数量上限取成本最低的前 N 家。常规重排还要越过滞回、冷启动与冷静期限制。</p>
        </div>
      </section>

      <div className={`rules-save-bar ${dirty ? "dirty" : ""}`}>
        <div>{dirty ? <><span className="save-dot" /><strong>{diff.length} 项未保存更改</strong><span>只修改本地规则，不会自动应用</span></> : <><Check size={15} /><span>所有更改已保存</span></>}</div>
        <div><Button onClick={discard} disabled={!dirty || saving}><RotateCcw size={15} />放弃更改</Button><Button variant="primary" onClick={() => { setSaveError(""); setConfirmOpen(true); }} disabled={!dirty || saving}><Save size={16} />审阅并保存</Button></div>
      </div>

      <Modal open={confirmOpen} onClose={() => !saving && setConfirmOpen(false)} title="确认保存这些规则？" subtitle="只写入本地 config.json；不会试算，也不会修改远端预设。"
        size="md" footer={<><Button onClick={() => setConfirmOpen(false)} disabled={saving}>取消</Button><Button variant="primary" onClick={save} disabled={saving}>{saving ? "保存中…" : "确认保存"}</Button></>}>
        {saveError && <ErrorBanner text={saveError} />}
        <div className="diff-list">
          {diff.map((item) => (
            <div className="diff-row" key={item.label}><span>{item.label}</span><code>{fmtValue(item.before)}</code><GitCompareArrows size={14} /><code>{fmtValue(item.after)}</code></div>
          ))}
        </div>
        <Notice tone="info">保存后，下一次“刷新数据”“试算”或计划任务才会使用新规则。当前已经显示的方案不会自动变化。</Notice>
      </Modal>
    </div>
  );
}

function fmtValue(value: any) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") {
    const text = JSON.stringify(value);
    return text.length > 46 ? text.slice(0, 44) + "…" : text;
  }
  return String(value);
}
