import { useEffect, useState } from "react";
import {
  ArrowRight, BadgeCheck, Check, CheckCircle2, CircleAlert, Copy, ExternalLink, Eye, EyeOff,
  KeyRound, LockKeyhole, Pencil, Plus, RefreshCw, ShieldCheck, ShieldAlert, Trash2, X,
} from "lucide-react";
import { del, get, openUrl, patch, post } from "../api";
import { cleanError, dateTime, fullDateTime, money } from "../format";
import type { AppContext } from "../types";
import { Badge, Button, EmptyState, ErrorBanner, Field, LoadingBlock, Modal, Notice, SectionTitle } from "../ui";

const OPENROUTER_MANAGEMENT = "https://openrouter.ai/settings/management-keys";
const OPENROUTER_KEYS = "https://openrouter.ai/settings/keys";

export function KeysPage({ ctx }: { ctx: AppContext }) {
  const { status, currency, rate, notify, reloadStatus, refreshKeys, tick, bump } = ctx;
  const cred = status?.credential || {};
  const verification = cred.verification || {};
  const caps = verification.capabilities || {};
  const [keysData, setKeysData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [syncingKeys, setSyncingKeys] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [alias, setAlias] = useState("");
  const [removeOpen, setRemoveOpen] = useState(false);
  const [keyToRemove, setKeyToRemove] = useState<any>(null);
  const [formError, setFormError] = useState("");
  const [keysError, setKeysError] = useState("");

  const loadKeys = async () => {
    try {
      const data = await get("/api/keys");
      setKeysData(data);
      setError("");
    } catch (err) { setError(cleanError(err)); }
    finally { setLoading(false); }
  };

  useEffect(() => { loadKeys(); }, [tick]);

  const saveManagementKey = async () => {
    setFormError("");
    if (!keyInput.trim()) { setFormError("请粘贴从 OpenRouter Management Keys 页面创建的 Key。"); return; }
    setSavingKey(true);
    try {
      const result = await post("/api/management-key", { key: keyInput.trim() });
      setKeyInput("");
      setShowKey(false);
      setReplacing(false);
      await reloadStatus();
      await refreshKeys();
      notify("success", "管理 Key 已通过验证并安全保存到 Windows 凭据管理器。");
      bump();
    } catch (err) { setFormError(cleanError(err)); }
    finally { setSavingKey(false); }
  };

  const verify = async () => {
    setVerifying(true);
    try {
      await post("/api/management-key/verify");
      await reloadStatus();
      notify("success", "管理 Key 验证通过。");
    } catch (err) { notify("error", cleanError(err)); }
    finally { setVerifying(false); }
  };

  const removeManagement = async () => {
    try {
      await del("/api/management-key");
      setRemoveOpen(false);
      await reloadStatus();
      notify("success", "已从本机移除管理 Key；不会影响 OpenRouter 上的 Key。");
      bump();
    } catch (err) { notify("error", cleanError(err)); }
  };

  const importLegacy = async () => {
    setVerifying(true);
    try {
      await post("/api/management-key/import-legacy");
      await reloadStatus();
      notify("success", "旧版明文 Key 已迁移到 Windows 凭据管理器。旧文件仍在原处，请确认后自行删除。");
    } catch (err) { notify("error", cleanError(err)); }
    finally { setVerifying(false); }
  };

  const syncKeys = async () => {
    setSyncingKeys(true);
    setKeysError("");
    try {
      const result = await post("/api/keys/sync");
      setKeysData(result);
      await refreshKeys();
      await reloadStatus();
      notify("success", `已同步 ${result.synced} 把调用 Key 的身份信息；未读取任何调用 Key 明文。`);
    } catch (err) { setKeysError(cleanError(err)); }
    finally { setSyncingKeys(false); }
  };

  const toggleTrack = async (key: any) => {
    setKeysError("");
    try {
      const result = await patch(`/api/keys/${encodeURIComponent(key.id)}`, { tracked: !key.tracked });
      setKeysData(result);
      await refreshKeys();
      bump();
      notify("success", !key.tracked ? `已追踪「${key.display_name}」；同步用量后可单独查看。` : `已取消追踪「${key.display_name}」；历史数据仍保留。`);
    } catch (err) { setKeysError(cleanError(err)); }
  };

  const saveAlias = async (key: any) => {
    setKeysError("");
    try {
      const result = await patch(`/api/keys/${encodeURIComponent(key.id)}`, { alias: alias.trim() });
      setKeysData(result);
      await refreshKeys();
      setEditingId(null);
      notify("success", "本地别名已保存。历史数据按稳定 Key ID 关联，不受远端改名影响。");
    } catch (err) { setKeysError(cleanError(err)); }
  };

  const archiveKey = async () => {
    if (!keyToRemove) return;
    try {
      const result = await del(`/api/keys/${encodeURIComponent(keyToRemove.id)}`);
      setKeysData(result);
      await refreshKeys();
      setKeyToRemove(null);
      bump();
      notify("success", `已移除「${keyToRemove.display_name}」的本地追踪；OpenRouter 上的 Key 不受影响。`);
    } catch (err) { setKeysError(cleanError(err)); }
  };

  const restoreKey = async (key: any) => {
    try {
      const result = await patch(`/api/keys/${encodeURIComponent(key.id)}`, { archived: false });
      setKeysData(result);
      await refreshKeys();
      notify("success", "已恢复本地登记，默认不自动追踪。");
    } catch (err) { setKeysError(cleanError(err)); }
  };

  const activeKeys = (keysData?.keys || []).filter((key: any) => !key.archived);
  const archivedKeys = (keysData?.keys || []).filter((key: any) => key.archived);
  const configured = !!cred.configured;

  return (
    <div className="page-stack">
      <div className="security-strip">
        <div className="security-mark"><LockKeyhole size={22} /></div>
        <div><strong>两类凭据，只有一类会发起请求</strong><p>管理 Key 用于读取账单、行情、预设和写回预设。调用 Key 只同步名称、指纹和用量身份，<b>明文永不进入应用</b>，因此不可能被拿去查询或调用模型。</p></div>
        <Badge tone="green"><BadgeCheck size={13} /> 本地安全边界</Badge>
      </div>

      <section className="card management-card">
        <SectionTitle
          title="管理 Key · Management Key"
          sub="唯一的远端管理凭据；保存在 Windows 凭据管理器，不进入前端、数据库、日志或导出。"
          right={<Badge tone={configured ? (verification.ok ? "green" : "orange") : "neutral"} dot>{configured ? verification.ok ? "已验证" : "已配置，待验证" : "未配置"}</Badge>}
        />

        {!configured || replacing ? (
          <div className="key-setup">
            <div className="key-setup-steps">
              <div className="setup-step"><span>1</span><div><strong>打开 OpenRouter → Settings → Management Keys</strong><p>请确认是从 <b>Management Keys</b> 页面创建的 Key，不是普通调用 Key。不要填写来自 Settings → API Keys 的 sk-or-… 凭据。</p><button className="text-link" onClick={() => openUrl(OPENROUTER_MANAGEMENT)}>打开管理 Key 页面 <ExternalLink size={13} /></button></div></div>
              <div className="setup-step"><span>2</span><div><strong>建议使用组织范围，并包含所需权限</strong><p>需要读取 Analytics、读取与更新预设；若要同步调用 Key 身份清单，还需要 API Keys 的读取权限。工作区范围的 Key 只能看到该工作区的数据。</p></div></div>
              <div className="setup-step"><span>3</span><div><strong>粘贴到下方，先验证，再保存</strong><p>验证会调用只读的 Analytics 管理接口；普通调用 Key 会得到 401/403，绝不会被保存。</p></div></div>
            </div>
            <div className="key-form-panel">
              <Field label="OpenRouter Management Key" hint="只保存在 Windows 凭据管理器；界面此后只显示后四位。">
                <div className="secret-input">
                  <KeyRound size={16} />
                  <input type={showKey ? "text" : "password"} value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder="粘贴 Management Key" autoComplete="off" spellCheck={false} onKeyDown={(e) => e.key === "Enter" && saveManagementKey()} />
                  <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? "隐藏 Key" : "显示 Key"}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                </div>
              </Field>
              {formError && <ErrorBanner text={formError} />}
              <div className="key-form-actions">
                {replacing && <Button onClick={() => { setReplacing(false); setKeyInput(""); setFormError(""); }}>取消</Button>}
                <Button variant="primary" onClick={saveManagementKey} disabled={savingKey}>{savingKey ? <RefreshCw size={15} className="spin" /> : <ShieldCheck size={16} />}{savingKey ? "正在验证…" : "验证并安全保存"}</Button>
              </div>
              {cred.legacy_file_present && !replacing && (
                <div className="legacy-box"><CircleAlert size={15} /><div><strong>检测到旧版明文 Key 文件</strong><span>可一键迁移到 Windows 凭据管理器；旧文件不会被自动删除。</span></div><Button size="sm" onClick={importLegacy} disabled={verifying}>迁移旧 Key</Button></div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="connection-card">
              <div className="connection-id">
                <span className="connection-shield"><ShieldCheck size={26} /></span>
                <div><div className="connection-name"><strong>管理 Key</strong><Badge tone="green">已验证</Badge>{cred.source === "legacy-file" && <Badge tone="orange">旧文件回退</Badge>}</div><code>{cred.masked || "••••••••"}</code><span>{cred.source_label || "Windows 凭据管理器"} · 最后验证 {dateTime(verification.at)}</span></div>
              </div>
              <div className="connection-actions">
                {cred.source === "legacy-file" && <Button size="sm" onClick={importLegacy} disabled={verifying}>迁移到凭据管理器</Button>}
                <Button size="sm" onClick={verify} disabled={verifying}>{verifying ? <RefreshCw size={14} className="spin" /> : <RefreshCw size={14} />}重新验证</Button>
                <Button size="sm" onClick={() => { setReplacing(true); setFormError(""); }}>替换 Key</Button>
                <Button size="sm" variant="ghost" className="danger-text" onClick={() => setRemoveOpen(true)}><Trash2 size={14} />移除</Button>
              </div>
            </div>
            {!verification.ok && <Notice tone="warn">尚未完成权限验证。点击“重新验证”检查当前 Key 能否读取 Analytics 与预设。</Notice>}
            {cred.vault_error && <Notice tone="warn">凭据管理器提示：{cred.vault_error}。当前可能在使用旧版明文文件回退。</Notice>}
            <div className="cap-grid">
              <Capability ok={caps.analytics} title="Analytics 账单与用量" text="读取实际支出、Token、模型与 Key 维度" />
              <Capability ok={caps.preset_read} title="预设读取" text="跟随当前 active 版本的模型与 provider 配置" />
              <Capability ok={caps.preset_read} title="预设更新" text="操作时再次校验；写回后读回比对模型与 provider" />
              <Capability ok={caps.keys_list} title="调用 Key 清单" text="仅读取名称、hash 指纹、状态与限额元数据" optional />
            </div>
            <div className="scope-row"><span>验证时记录的范围</span><strong>{verification.scope === "organization" ? "组织范围" : verification.scope === "workspace" ? "工作区范围" : "由 OpenRouter 权限决定（默认按全部可见 Key）"}</strong><span>“全部 Key”始终指当前管理 Key 可见的范围；“未归属/已归档”会单独保留。</span></div>
          </>
        )}
      </section>

      <section className="card keys-card">
        <SectionTitle
          title="调用 Key · 仅用于分析的身份登记"
          sub="追踪某把调用 Key 后，顶栏“分析范围”才可选择它单独查看。默认始终是全部可见 Key。"
          right={<><Button onClick={() => openUrl(OPENROUTER_KEYS)}><ExternalLink size={15} />去 OpenRouter 管理调用 Key</Button><Button variant="primary" onClick={syncKeys} disabled={syncingKeys || !configured}>{syncingKeys ? <RefreshCw size={15} className="spin" /> : <RefreshCw size={15} />}{syncingKeys ? "同步中…" : "同步调用 Key 清单"}</Button></>}
        />
        <div className="no-secret-banner"><LockKeyhole size={15} /><span><strong>没有调用 Key 输入框是有意设计。</strong> 新 Key 请在 OpenRouter 创建后，用管理 Key 同步身份清单。我们只保存稳定 hash、远端名称、掩码、状态和你的本地别名；不保存明文，不发起模型请求。</span></div>
        {keysError && <ErrorBanner text={keysError} />}
        {loading ? <LoadingBlock /> : activeKeys.length ? (
          <div className="keys-table-wrap">
            <table className="data-table keys-table">
              <thead><tr><th>追踪</th><th>本地名称</th><th>远端名称</th><th>Key 指纹</th><th>状态</th><th className="num">本月用量（USD 原值）</th><th>操作</th></tr></thead>
              <tbody>
                {activeKeys.map((key: any) => (
                  <tr key={key.id} className={key.tracked ? "tracked-row" : ""}>
                    <td><button className={`switch ${key.tracked ? "on" : ""}`} role="switch" aria-checked={key.tracked} aria-label={`追踪 ${key.display_name}`} disabled={!key.filterable} onClick={() => toggleTrack(key)}><span /></button></td>
                    <td>
                      {editingId === key.id ? (
                        <div className="alias-edit"><input autoFocus value={alias} maxLength={60} onChange={(e) => setAlias(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveAlias(key); if (e.key === "Escape") setEditingId(null); }} /><button onClick={() => saveAlias(key)} title="保存"><Check size={14} /></button><button onClick={() => setEditingId(null)} title="取消"><X size={14} /></button></div>
                      ) : (
                        <div className="key-name"><strong>{key.display_name}</strong>{key.tracked && <Badge tone="blue">分析中</Badge>}</div>
                      )}
                    </td>
                    <td><span className="key-remote">{key.remote_name}</span></td>
                    <td><code className="fingerprint">{key.fingerprint}</code></td>
                    <td><Badge tone={key.status === "active" ? "green" : "orange"} dot>{key.status === "active" ? "正常" : "远端未返回"}</Badge></td>
                    <td className="num strong">{key.metadata?.usage_monthly !== undefined ? money(key.metadata.usage_monthly, currency, rate, 3) : "—"}</td>
                    <td><div className="row-actions"><button title="编辑本地别名" onClick={() => { setEditingId(key.id); setAlias(key.alias || ""); }}><Pencil size={14} /></button><button title="移除本地登记" onClick={() => setKeyToRemove(key)}><Trash2 size={14} /></button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<KeyRound size={24} />} title="还没有登记调用 Key" text={configured ? "点击“同步调用 Key 清单”，从 OpenRouter 读取名称和指纹；也可以先到 OpenRouter 创建一把新 Key。" : "先配置管理 Key，才能同步调用 Key 身份。"} action={configured ? <Button variant="primary" onClick={syncKeys} disabled={syncingKeys}><RefreshCw size={15} />同步清单</Button> : <Button variant="primary" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>查看上方管理 Key</Button>} />
        )}
        {archivedKeys.length > 0 && (
          <div className="archived-keys">
            <strong>已归档的本地登记</strong>
            {archivedKeys.map((key: any) => <div key={key.id}><span>{key.display_name}</span><code>{key.fingerprint}</code><Button size="sm" variant="ghost" onClick={() => restoreKey(key)}>恢复登记</Button></div>)}
            <p>归档只影响本地追踪，不会撤销 OpenRouter 上的调用 Key。</p>
          </div>
        )}
        <div className="table-footnote"><span><CircleAlert size={13} /> 本页“本月用量”来自 OpenRouter Key 计数器；分析页按统一账单口径重查。两者可能因在途请求或归因范围有小幅时间差。</span><span>最后同步 {dateTime(status.keys_synced_at)}</span></div>
      </section>

      <div className="key-boundary-grid">
        <div><span className="boundary-icon blue"><ShieldCheck size={18} /></span><strong>管理 Key 可以做</strong><p>读取 Analytics 与端点行情、读取当前预设、按规则写回预设、读取调用 Key 身份清单。</p></div>
        <div><span className="boundary-icon orange"><KeyRound size={18} /></span><strong>调用 Key 不承担</strong><p>不用于任何查询、试算或写回，不参加目的地鉴权，不调用 chat/completions 等推理接口。</p></div>
        <div><span className="boundary-icon teal"><LockKeyhole size={18} /></span><strong>我们如何保证</strong><p>后端只创建一个管理客户端并限制允许路径；界面不提供调用 Key 明文输入；日志对 sk-or-… 自动脱敏。</p></div>
      </div>

      <Modal open={removeOpen} onClose={() => setRemoveOpen(false)} title="移除本机管理 Key？" size="sm"
        footer={<><Button onClick={() => setRemoveOpen(false)}>取消</Button><Button variant="danger" onClick={removeManagement}>确认移除</Button></>}>
        <p className="plain-copy">这只会删除 Windows 凭据管理器中的本地凭据，不会撤销 OpenRouter 上的 Management Key。移除后，刷新、查询、试算和更新都会停止，直到重新配置。</p>
      </Modal>
      <Modal open={!!keyToRemove} onClose={() => setKeyToRemove(null)} title="移除本地追踪登记？" size="sm"
        footer={<><Button onClick={() => setKeyToRemove(null)}>取消</Button><Button variant="danger" onClick={archiveKey}>移除登记</Button></>}>
        <p className="plain-copy">将移除「{keyToRemove?.display_name}」的本地追踪和别名，但它仍会包含在“全部可见 Key”的账单中。OpenRouter 上的调用 Key 不会被撤销，已采集的历史仍会归档保留。</p>
      </Modal>
    </div>
  );
}

function Capability({ ok, title, text, optional = false }: { ok?: boolean; title: string; text: string; optional?: boolean }) {
  return (
    <div className={`cap-card ${ok ? "ok" : "missing"}`}>
      <span>{ok ? <CheckCircle2 size={17} /> : <ShieldAlert size={17} />}</span>
      <div><strong>{title}{optional && <em>可选</em>}</strong><p>{text}</p></div>
      <Badge tone={ok ? "green" : optional ? "orange" : "red"}>{ok ? "可用" : optional ? "未授权" : "不可用"}</Badge>
    </div>
  );
}
