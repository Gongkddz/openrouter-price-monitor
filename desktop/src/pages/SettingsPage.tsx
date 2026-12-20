import { useEffect, useState } from "react";
import {
  ArrowUpRight, CheckCircle2, CircleAlert, Download, ExternalLink, FolderOpen, Github, Info,
  Monitor, Moon, RefreshCw, Rocket, ShieldCheck, Sparkles, Sun, SunMoon,
} from "lucide-react";
import { get, openUrl, patch, post } from "../api";
import { bytes, cleanError, dateTime, fullDateTime } from "../format";
import type { AppContext, Theme } from "../types";
import { Badge, Button, ErrorBanner, LoadingBlock, Notice, SectionTitle } from "../ui";

const REPO_URL = "https://github.com/Gongkddz/openrouter-price-monitor";

export function SettingsPage({ ctx }: { ctx: AppContext }) {
  const { status, theme, setTheme, notify, runTask, reloadStatus, jobActive } = ctx;
  const [check, setCheck] = useState<any>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [downloadResult, setDownloadResult] = useState<any>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [refreshMinutes, setRefreshMinutes] = useState(status.settings?.auto_refresh_minutes || 30);
  const [savingRefresh, setSavingRefresh] = useState(false);

  const runCheck = async (quiet = false) => {
    setChecking(true); setCheckError("");
    try {
      const result = await get("/api/updates/check");
      setCheck(result);
      if (!quiet) notify(result.has_update ? "success" : "info", result.has_update ? `发现新版本 v${result.latest}` : "当前已是最新版本。");
    } catch (err) {
      setCheckError(cleanError(err));
      if (!quiet) notify("error", cleanError(err));
    } finally { setChecking(false); }
  };

  useEffect(() => { runCheck(true); }, []);

  const download = async () => {
    if (!check) return;
    setDownloading(true); setDownloadError(""); setDownloadResult(null);
    try {
      const job = await runTask("download-update");
      setDownloadResult(job.result);
      notify("success", "更新包已下载完成。退出本程序后解压新版本即可使用。");
    } catch (err) { setDownloadError(cleanError(err)); }
    finally { setDownloading(false); }
  };

  const saveRefresh = async (minutes: number) => {
    setRefreshMinutes(minutes); setSavingRefresh(true);
    try {
      await patch("/api/settings", { auto_refresh_minutes: minutes });
      await reloadStatus();
      notify("success", `状态检查间隔已设为 ${minutes} 分钟。`);
    } catch (err) { notify("error", cleanError(err)); }
    finally { setSavingRefresh(false); }
  };

  return (
    <div className="page-stack">
      <section className="update-hero">
        <div className="update-hero-main">
          <div className="update-version-mark"><Rocket size={26} /></div>
          <div>
            <span className="eyebrow">OPEN SOURCE · GITHUB RELEASES</span>
            <h2>OR Console <em>v{status.version}</em></h2>
            <p>检查 GitHub 上的最新 Release。源码、变更说明、校验文件与 Windows 便携包都公开发布。</p>
            <div className="update-links"><button onClick={() => openUrl(REPO_URL)}><Github size={15} />GitHub 仓库 <ArrowUpRight size={12} /></button><button onClick={() => openUrl(REPO_URL + "/releases")}><Sparkles size={15} />全部 Releases <ArrowUpRight size={12} /></button></div>
          </div>
        </div>
        <div className="update-hero-action">
          {check ? (
            <div className={`version-verdict ${check.has_update ? "has-update" : "latest"}`}>
              <span>{check.has_update ? <ArrowUpRight size={21} /> : <CheckCircle2 size={21} />}</span>
              <div><small>{check.has_update ? "发现可用更新" : "已是最新版本"}</small><strong>{check.has_update ? `v${check.latest}` : `v${check.current}`}</strong><em>检查于 {dateTime(check.checked_at)}</em></div>
            </div>
          ) : <div className="version-verdict idle"><span><RefreshCw size={20} className={checking ? "spin" : ""} /></span><div><small>GitHub Releases</small><strong>{checking ? "正在检查…" : "点击检查更新"}</strong><em>只读查询，不发送本地数据</em></div></div>}
          <Button variant="primary" onClick={() => runCheck(false)} disabled={checking || !!jobActive}><RefreshCw size={15} className={checking ? "spin" : ""} />{checking ? "检查中…" : "检查更新"}</Button>
        </div>
      </section>

      {checkError && <ErrorBanner text={checkError} action={<Button size="sm" onClick={() => openUrl(REPO_URL + "/releases")}>打开 Releases</Button>} />}
      {downloadError && <ErrorBanner text={downloadError} />}
      {check && (
        <section className="card release-card">
          <SectionTitle title={check.has_update ? `v${check.latest} 更新内容` : `当前 Release · v${check.latest}`} sub={`${check.tag} · 发布于 ${fullDateTime(check.published_at)}`}
            right={<><Button onClick={() => openUrl(check.release_url)}><ExternalLink size={15} />打开发布页</Button>{check.has_update && <Button variant="primary" onClick={download} disabled={downloading || !!jobActive}>{downloading ? <RefreshCw size={15} className="spin" /> : <Download size={15} />}{downloading ? "下载中…" : "下载 Windows 更新"}</Button>}</>} />
          <div className="release-grid">
            <div className="release-notes"><pre>{check.notes || "这个 Release 没有附加说明。"}</pre></div>
            <aside className="release-assets">
              <strong>发布附件</strong>
              {(check.assets || []).length ? check.assets.map((asset: any) => <div key={asset.name}><span>{asset.name}</span><small>{bytes(asset.size)}</small></div>) : <p>没有附件</p>}
              <p>更新包是完整便携目录的 ZIP。应用内下载后会按 Release 的 <code>SHA256SUMS.txt</code> 自动校验；不会在运行时覆盖当前程序，也不会静默安装。</p>
            </aside>
          </div>
          {downloadResult && (
            <div className="download-receipt">
              <span className="download-ok"><CheckCircle2 size={21} /></span>
              <div><strong>已下载 {downloadResult.filename}</strong><p>{bytes(downloadResult.size)} · {downloadResult.checksum_verified === true ? "SHA-256 已与 Release 校验一致" : "Release 未提供匹配的校验项"}</p><code>{downloadResult.sha256}</code><span>{downloadResult.path}</span></div>
              <Button onClick={() => post("/api/system/open-path", { target: "updates" })}><FolderOpen size={15} />打开下载目录</Button>
            </div>
          )}
        </section>
      )}

      <div className="settings-grid">
        <section className="card settings-card">
          <SectionTitle title="外观" sub="浅色是默认主题，也可以跟随系统。" />
          <div className="theme-picker">
            {([["light", "浅色", Sun], ["dark", "深色", Moon], ["system", "跟随系统", SunMoon]] as [Theme, string, any][]).map(([key, label, Icon]) => (
              <button key={key} className={theme === key ? "active" : ""} onClick={() => setTheme(key)}><span><Icon size={19} /></span><strong>{label}</strong>{theme === key && <CheckCircle2 size={15} />}</button>
            ))}
          </div>
          <p className="setting-hint">货币开关在顶栏，始终同时提供 USD 与按实时汇率折算的 CNY；这里不重复设置。</p>
        </section>

        <section className="card settings-card">
          <SectionTitle title="本地运行偏好" sub="只影响控制台窗口，不会修改系统计划任务。" />
          <div className="setting-row"><div><strong>状态检查间隔</strong><span>窗口打开时，轮询汇率日期与连接状态；实际自动巡检仍由系统计划任务负责。</span></div><select value={refreshMinutes} disabled={savingRefresh} onChange={(e) => saveRefresh(Number(e.target.value))}>{[5, 15, 30, 60].map((m) => <option key={m} value={m}>{m} 分钟</option>)}</select></div>
          <div className="setting-row"><div><strong>本地数据目录</strong><span>配置、SQLite 历史库与下载的更新都在这里；凭据不在其中。</span></div><code className="path-code">{status.data_dir}</code></div>
          <div className="setting-row"><div><strong>管理凭据</strong><span>{status.credential?.configured ? `已连接 · ${status.credential.source_label}` : "尚未配置"}</span></div><Badge tone={status.credential?.configured ? "green" : "orange"}>{status.credential?.configured ? "正常" : "待配置"}</Badge></div>
        </section>
      </div>

      <section className="card about-card">
        <div className="about-brand"><span className="brand-mark large"><Rocket size={22} /></span><div><strong>OR Console</strong><span>为你的 OpenRouter 预设巡检与优化而做的本地控制台</span></div></div>
        <div className="about-points">
          <div><span><ShieldCheck size={17} /></span><strong>本地优先</strong><p>账单与历史只保存在本机 SQLite；凭据在 Windows 凭据管理器。没有云端账户。</p></div>
          <div><span><Info size={17} /></span><strong>透明算法</strong><p>路由计算仍由同一套可审计的 Python 优化器执行，报告与规则都能读、能回退。</p></div>
          <div><span><Github size={17} /></span><strong>MIT 开源</strong><p>界面使用 React、ECharts、Lucide 与 pywebview；第三方许可与源码都随仓库公开。</p></div>
        </div>
        <div className="about-foot"><span>OR Console v{status.version} · 仅支持 Windows 10/11（WebView2）的当前验证构建</span><button onClick={() => openUrl(REPO_URL + "#license")}>查看许可证与致谢 <ExternalLink size={13} /></button></div>
      </section>
    </div>
  );
}
