import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard, BarChart3, Scale, Route, History, KeyRound, SlidersHorizontal, Settings,
  RefreshCw, ChevronDown, CircleCheck, Rocket, PanelsTopLeft,
} from "lucide-react";
import { get, patch, runJob } from "./api";
import { cleanError, type Currency, dateTime } from "./format";
import { Toast } from "./ui";
import type { AppContext, PageKey, Theme } from "./types";
import { LogoMark } from "./LogoMark";
import { OverviewPage } from "./pages/OverviewPage";
import { UsagePage } from "./pages/UsagePage";
import { PricesPage } from "./pages/PricesPage";
import { RoutingPage } from "./pages/RoutingPage";
import { EventsPage } from "./pages/EventsPage";
import { KeysPage } from "./pages/KeysPage";
import { RulesPage } from "./pages/RulesPage";
import { SettingsPage } from "./pages/SettingsPage";

const NAV: { section: string; items: { id: PageKey; label: string; icon: any; hint: string }[] }[] = [
  {
    section: "工作台",
    items: [
      { id: "overview", label: "总览", icon: LayoutDashboard, hint: "一屏掌握用量、路由与最新变化" },
      { id: "usage", label: "用量统计", icon: BarChart3, hint: "Token、请求与实际支出" },
      { id: "prices", label: "价格对比", icon: Scale, hint: "按你的真实用量算每一家端点" },
      { id: "routing", label: "路由与预设", icon: Route, hint: "试算、查看原因、受控写回" },
      { id: "events", label: "变动记录", icon: History, hint: "巡检事件与本地任务流水" },
    ],
  },
  {
    section: "管理",
    items: [
      { id: "keys", label: "API Key", icon: KeyRound, hint: "管理 Key 与调用 Key 登记" },
      { id: "rules", label: "规则", icon: SlidersHorizontal, hint: "准入、健康、滞回与价格带" },
      { id: "settings", label: "更新与设置", icon: Settings, hint: "版本、更新与本地偏好" },
    ],
  },
];

const PAGE_META: Record<PageKey, { eyebrow: string; sub: string }> = {
  overview: { eyebrow: "WORKSPACE / OVERVIEW", sub: "从账单到路由，先看结论，再看细节。" },
  usage: { eyebrow: "INSIGHTS / USAGE", sub: "每一笔用量都有出处；每个金额都保留 USD 原值。" },
  prices: { eyebrow: "ANALYSIS / PRICING", sub: "挂牌价只是起点，真正决定成本的是你的 Token 结构。" },
  routing: { eyebrow: "CONTROL / ROUTING", sub: "先试算，再确认；写回必须可解释、可校验、可回退。" },
  events: { eyebrow: "TIMELINE / CHANGES", sub: "只记录有意义的变化，以及每一次本地操作。" },
  keys: { eyebrow: "ACCESS / CREDENTIALS", sub: "管理 Key 负责查询与更新，调用 Key 只提供身份和分析维度。" },
  rules: { eyebrow: "POLICY / RULES", sub: "改规则不会自动重算，更不会直接改预设。" },
  settings: { eyebrow: "SYSTEM / RELEASES", sub: "保持更新，也保持对本地数据的掌控。" },
};

function resolvedTheme(theme: Theme): "light" | "dark" {
  if (theme === "system") {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return theme;
}

export default function App() {
  const [page, setPage] = useState<PageKey>("overview");
  const [status, setStatus] = useState<any>(null);
  const [bootError, setBootError] = useState("");
  const [keys, setKeys] = useState<any[]>([]);
  const [currency, setCurrencyState] = useState<Currency>("USD");
  const [scope, setScope] = useState("all");
  const [tick, setTick] = useState(0);
  const [job, setJob] = useState<any>(null);
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem("or-theme") as Theme) || "light");
  const [darkFlag, setDarkFlag] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const bootRan = useRef(false);
  const jobActiveRef = useRef(false);

  const notify = useCallback((type: "success" | "error" | "info", text: string) => {
    setToast({ type, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), type === "error" ? 6500 : 3600);
  }, []);

  const reloadStatus = useCallback(async () => {
    const next = await get("/api/status");
    setStatus(next);
    setCurrencyState(next.settings?.currency === "CNY" ? "CNY" : "USD");
    return next;
  }, []);

  const refreshKeys = useCallback(async () => {
    const data = await get("/api/keys");
    setKeys(data.keys || []);
    return data.keys || [];
  }, []);

  const bump = useCallback(() => setTick((x) => x + 1), []);

  const runTask = useCallback(async (kind: string, options: { expected_version?: number } = {}) => {
    if (jobActiveRef.current) throw new Error("已有任务正在运行，请等待它完成。");
    jobActiveRef.current = true;
    setJob({ status: "queued", message: "准备中…" });
    try {
      const result = await runJob(kind, {
        expected_version: options.expected_version,
        onProgress: (current) => setJob(current),
      });
      setJob(null);
      await reloadStatus();
      return result;
    } catch (error) {
      setJob(null);
      throw error;
    } finally {
      jobActiveRef.current = false;
      setTick((x) => x + 1);
    }
  }, [reloadStatus]);

  const setCurrency = useCallback((next: Currency) => {
    setCurrencyState(next);
    patch("/api/settings", { currency: next }).catch(() => undefined);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    localStorage.setItem("or-theme", next);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const current = await reloadStatus();
        await refreshKeys();
        if (current.credential?.configured && !bootRan.current) {
          bootRan.current = true;
          setToast({
            type: "info",
            text: current.market_at
              ? "正在后台刷新行情与用量，并自动更新路由建议…"
              : "正在拉取行情、最近 31 天用量，并自动测算路由…",
          });
          try {
            const finished = await runTask("refresh-data");
            await refreshKeys();
            if (finished.result?.route_error) {
              notify("info", "行情与用量已更新；路由建议暂时未能测算，可在路由页查看原因。");
            } else {
              notify("success", "行情、用量与路由建议已自动更新；预设没有被修改。");
            }
          } catch (error) {
            notify("error", cleanError(error));
          }
        }
      } catch (error) {
        setBootError(cleanError(error));
      }
    })();
  }, [reloadStatus, refreshKeys, runTask, notify]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => {
      const value = resolvedTheme(theme);
      document.documentElement.dataset.theme = value;
      setDarkFlag(value === "dark");
    };
    apply();
    media?.addEventListener?.("change", apply);
    return () => media?.removeEventListener?.("change", apply);
  }, [theme]);

  // Keep the FX caption fresh and occasionally re-check status while the window is open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !jobActiveRef.current) reloadStatus().catch(() => undefined);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [reloadStatus]);

  // While the window is open, keep data and the dry-run suggestion fresh. This
  // only reads OpenRouter and runs the local optimizer; it never applies a preset.
  const autoRefreshMinutes = Number(status?.settings?.auto_refresh_minutes) || 30;
  useEffect(() => {
    if (!status?.credential?.configured) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible" || jobActiveRef.current) return;
      try {
        await runTask("refresh-data");
        await refreshKeys();
      } catch {
        // A background refresh should never interrupt the user with a modal or toast storm.
      }
    }, Math.max(1, autoRefreshMinutes) * 60_000);
    return () => window.clearInterval(timer);
  }, [autoRefreshMinutes, status?.credential?.configured, runTask, refreshKeys]);

  const meta = PAGE_META[page];
  const currencyEnabled = ["overview", "usage", "prices"].includes(page);
  const fx = status?.fx || { rate: 7, source: "fallback", at: "", stale: true };
  const ctx: AppContext = useMemo(() => ({
    status, keys, currency, rate: Number(fx.rate) || 7, scope, setScope, tick, dark: darkFlag,
    theme, setTheme, navigate: setPage, notify, reloadStatus, refreshKeys, bump, runTask, setCurrency,
    jobActive: !!job,
  }), [status, keys, currency, fx.rate, scope, tick, darkFlag, theme, setTheme, notify, reloadStatus,
    refreshKeys, bump, runTask, setCurrency, job]);

  const trackedKeys = keys.filter((key) => key.tracked && !key.archived);
  const activeNav = NAV.flatMap((group) => group.items).find((item) => item.id === page)!;
  const ActiveIcon = activeNav.icon;

  if (bootError) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <LogoMark size={48} className="boot-logo" />
          <h1>无法打开 OR Console</h1>
          <p>{bootError}</p>
          <button className="btn btn-primary btn-md" onClick={() => location.reload()}>重新加载</button>
        </div>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="boot-screen">
        <div className="boot-loading"><LogoMark size={52} className="boot-logo" /><strong>OR Console</strong><span>正在准备本地控制台…</span></div>
      </div>
    );
  }

  const configured = !!status.credential?.configured;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark size={36} />
          <div><strong>OR Console</strong><span>OPENROUTER PRESET</span></div>
        </div>

        <nav className="nav">
          {NAV.map((group) => (
            <div className="nav-group" key={group.section}>
              <div className="nav-label">{group.section}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.id} className={`nav-item ${page === item.id ? "active" : ""}`} onClick={() => setPage(item.id)}>
                    <Icon size={17} strokeWidth={1.9} />
                    <span>{item.label}</span>
                    {item.id === "keys" && !configured && <i className="nav-alert" />}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="source-card">
            <div className="source-head">
              <span className={`status-orb ${configured ? "ok" : "idle"}`} />
              <strong>{configured ? "管理 Key 已连接" : "等待配置管理 Key"}</strong>
            </div>
            <p>{configured ? `模型 ${shortModel(status.model)} · 预设 ${status.preset_version ? "v" + status.preset_version : "—"}` : "连接后即可同步账单和行情。"}</p>
            {!configured && <button onClick={() => setPage("keys")}>去配置 <CircleCheck size={13} /></button>}
          </div>
          <div className="sidebar-foot">
            <span>v{status.version}</span><i /><button onClick={() => setPage("settings")}>开源与更新</button>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">
            <span className="eyebrow">{meta.eyebrow}</span>
            <div className="title-line">
              <ActiveIcon size={22} strokeWidth={2.2} />
              <h1>{activeNav.label}</h1>
              {page === "overview" && status.price_band && (
                <span className={`band-pill ${status.price_band.is_peak ? "peak" : ""}`}><i />{status.price_band.label}</span>
              )}
            </div>
            <p>{meta.sub}</p>
          </div>
          <div className="topbar-tools">
            <label className={`key-select ${!currencyEnabled ? "muted" : ""}`} title={currencyEnabled ? "只改变分析范围，不会改变预设更新使用的口径" : "仅影响总览、用量统计和价格对比；路由更新始终使用全部可见 Key"}>
              <span>分析范围</span>
              <div className="select-like">
                <KeyRound size={14} />
                <select value={scope} disabled={!currencyEnabled} onChange={(event) => setScope(event.target.value)} aria-label="分析范围">
                  <option value="all">全部可见 Key</option>
                  {trackedKeys.map((key) => <option key={key.id} value={`key:${key.id}`}>{key.display_name}</option>)}
                </select>
                <ChevronDown size={14} />
              </div>
            </label>

            <div className="currency-box">
              <div className={`currency-toggle ${currency === "CNY" ? "cny" : "usd"}`} role="group" aria-label="显示货币">
                <span className="currency-thumb" />
                <button className={currency === "USD" ? "active" : ""} aria-pressed={currency === "USD"} onClick={() => setCurrency("USD")} title="以美元显示">$</button>
                <button className={currency === "CNY" ? "active" : ""} aria-pressed={currency === "CNY"} onClick={() => setCurrency("CNY")} title="按实时汇率折算为人民币显示">¥</button>
              </div>
              <span className={`rate-note ${fx.stale ? "stale" : ""}`} title={`来源：${fx.source}${fx.error ? "\n" + fx.error : ""}`}>
                1 USD = ¥{Number(fx.rate).toFixed(4)} · {fx.stale ? "沿用" : dateTime(fx.at).split(" ").pop()}
              </span>
            </div>

            <button className="refresh-btn" disabled={!!job || !configured} onClick={async () => {
              try {
                const finished = await runTask("refresh-data");
                await refreshKeys();
                if (finished.result?.route_error) {
                  notify("info", "行情、用量与汇率已刷新；自动测算暂未完成，可稍后重试。");
                } else {
                  notify("success", "行情、用量与路由建议已自动更新；预设没有被修改。");
                }
              } catch (error) {
                notify("error", cleanError(error));
              }
            }}>
              <RefreshCw size={16} className={job ? "spin" : ""} />
              <span>{job ? "同步中" : "刷新"}</span>
            </button>
          </div>
        </header>

        {job && (
          <div className="job-strip">
            <span className="job-pulse" />
            <strong>{job.message || "正在执行任务…"}</strong>
            <span>任务结束后会自动刷新当前页</span>
          </div>
        )}

        <main className="page-content" key={page}>
          {page === "overview" && <OverviewPage ctx={ctx} />}
          {page === "usage" && <UsagePage ctx={ctx} />}
          {page === "prices" && <PricesPage ctx={ctx} />}
          {page === "routing" && <RoutingPage ctx={ctx} />}
          {page === "events" && <EventsPage ctx={ctx} />}
          {page === "keys" && <KeysPage ctx={ctx} />}
          {page === "rules" && <RulesPage ctx={ctx} />}
          {page === "settings" && <SettingsPage ctx={ctx} />}
        </main>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

function shortModel(model?: string) {
  if (!model) return "—";
  const tail = model.split("/").pop() || model;
  return tail.length > 24 ? tail.slice(0, 22) + "…" : tail;
}
