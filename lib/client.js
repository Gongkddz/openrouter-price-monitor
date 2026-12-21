window.__ModuleLoader__.load({
  id: "dsh-or-console",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useRef, useMemo } = React;
    const API = "/api/dsh-or-console";
    let hostLocale = "";

    function currentLocale() {
      if (hostLocale.toLowerCase().startsWith("zh")) return "zh";
      if (hostLocale.toLowerCase().startsWith("en")) return "en";
      try {
        const lang = document.documentElement?.lang || "";
        if (lang.toLowerCase().startsWith("zh")) return "zh";
        if (lang.toLowerCase().startsWith("en")) return "en";
      } catch {}
      try {
        return navigator.language?.toLowerCase().startsWith("zh") ? "zh" : "en";
      } catch {
        return "zh";
      }
    }

    const TEXT = {
      zh: {
        eyebrow: "OPENROUTER PRESET · DSH PLUGIN",
        title: "OR Console",
        subtitle: "在 DeepSeek Harness 里查看真实成本排序、设置供应商数量上限、确认并更新 OpenRouter 预设。",
        refresh: "刷新状态",
        openDesktop: "打开桌面版",
        simulate: "试算",
        simulating: "试算中…",
        saving: "保存中…",
        applying: "更新中…",
        saved: "已保存到 OR Console 配置。",
        simulated: "试算完成，未写回预设。",
        applied: "预设已更新并通过读回校验。",
        opened: "已请求打开 OR Console 桌面版。",
        noRuntimeTitle: "还没有可用的 OR Console 运行时",
        noRuntimeText: "当前 OR Console 插件包未包含可执行后端。请从 GitHub Releases 安装完整插件包，或安装 OR Console Windows 便携版后重试。",
        download: "打开发布页",
        keyTitle: "OpenRouter 管理 Key",
        keyConfigured: "已连接 · 保存在 Windows 凭据管理器",
        keyMissing: "尚未配置 Management Key。填写后即可在当前页面试算和更新预设。",
        keyPlaceholder: "粘贴 Settings → Management Keys 创建的 Management Key",
        keySave: "验证并保存",
        keySaving: "验证中…",
        keyChange: "更换管理 Key",
        keyHint: "只能填写 Management Key，不能填写调用模型的 Key。密钥只提交给本机 OR Console 后端并写入系统凭据库，不会回传到页面或日志。",
        limitTitle: "预设里的供应商数量",
        limitSub: "默认开启并只写成本最低的 5 家；超出上限的合格供应商仍可查看，但不写入 order / only，尾部换位不再触发更新。",
        limitOn: "开启数量限制（推荐）",
        limitOnDesc: "只保留真实成本最低的 N 家合格供应商；第 N 名之后的名次互换、价格变动不再触发预设更新。",
        limitOff: "关闭限制 · 不限数量",
        limitOffDesc: "保留全部健康且严格低于官方谷价的合格供应商。",
        limitCount: "保留供应商数量",
        limitUnit: "家",
        limitDefault: "默认 5 家，可填 1–500；如需不限制，请选择上方“关闭限制”。",
        limitInvalid: "请输入 1–500 的整数；如需不限制，请选择上方“关闭限制”。",
        refreshed: "状态已刷新。",
        limitCurrent: "当前生效",
        unlimited: "不限制",
        limitHint: "保存只修改本地 config.json 中的 policy.max_providers，不会自动写回远端预设。",
        saveLimit: "保存设置",
        quick: "常用值",
        defaultTag: "默认",
        preset: "当前预设",
        model: "底层模型",
        providers: "供应商数量",
        lastRun: "上次试算",
        notRun: "尚未试算",
        qualified: "合格",
        kept: "入选",
        limitUpper: "上限",
        version: "版本",
        presetHint: "写回前会再次校验预设版本与模型",
        runTitle: "路由试算与更新",
        runSub: "沿用 OR Console 同一套优化器与同一份 config.json；试算只读，只有确认后才会修改远端预设。",
        runEmpty: "还没有试算结果。点击“试算”读取当前预设、最近用量与实时端点价格。",
        runEmptyNoKey: "先在上方保存 Management Key，再进行试算。",
        runSimulating: "正在读取预设、最近用量与实时端点价格，并按真实成本试算…",
        runReadOnly: "试算不会修改远端预设，也不会调用任何模型。",
        ranAt: "生成于",
        baseline: "试算基线",
        resultApplied: "预设已更新到",
        resultSame: "当前顺序无需写回",
        resultAction: "发现值得应用的顺序变化",
        resultBlocked: "推荐暂被规则拦下",
        writtenCount: "已写入",
        endpointUnit: "个端点",
        endpointsSuffix: "个端点，并读回校验模型与 provider 配置一致。",
        expectedCost: "预计每请求期望成本",
        reasons: "判断依据",
        hard: "硬性变化",
        soft: "未达门槛",
        blocked: "冷静期",
        rankTitle: "推荐顺序",
        rankSub: "按真实成本、同价精度、滞回与数量上限计算",
        perRequest: "每请求约",
        windowCost: "窗口总成本",
        hit: "估算命中",
        overLimit: "合格但超出数量上限",
        overLimitEmpty: "没有合格供应商超出当前上限。",
        reviewApply: "审核并更新预设",
        confirmTitle: "确认更新 OpenRouter 预设？",
        confirmSub: "这是会真正写入远端预设的操作，请确认后再继续。",
        confirmPreset: "预设",
        confirmVersion: "版本",
        confirmModel: "底层模型",
        confirmCount: "写入端点",
        confirmLimit: "数量上限",
        confirmOrder: "将写入的 order / only",
        confirmWarning: "确认后会重新运行优化器并写入 order / only，关闭名单外回退；如果预设版本已变化，后端会放弃本次写回。",
        cancel: "取消",
        confirmApply: "确认更新预设",
        close: "关闭",
        loading: "正在读取 OR Console 状态…",
        loadFailed: "无法读取 OR Console 状态",
        retry: "重试",
        footer: "本地优先 · 不调用模型 · 凭据保存在系统凭据库",
        dataDir: "数据目录",
        pluginVersion: "DSH 插件",
        errorNoKey: "尚未配置 OpenRouter 管理 Key，请先在上方保存 Management Key。",
      },
      en: {
        eyebrow: "OPENROUTER PRESET · DSH PLUGIN",
        title: "OR Console",
        subtitle: "Review true-cost provider rankings, set the provider limit, and confirm preset updates inside DeepSeek Harness.",
        refresh: "Refresh",
        openDesktop: "Open desktop app",
        simulate: "Simulate",
        simulating: "Simulating…",
        saving: "Saving…",
        applying: "Updating…",
        saved: "Saved to the OR Console configuration.",
        simulated: "Simulation finished. The preset was not changed.",
        applied: "Preset updated and verified by reading it back.",
        opened: "Requested the OR Console desktop window.",
        noRuntimeTitle: "No OR Console runtime is available",
        noRuntimeText: "This plugin package does not contain the executable backend. Install the full plugin package from GitHub Releases, or install the OR Console Windows portable app and retry.",
        download: "Open releases",
        keyTitle: "OpenRouter Management Key",
        keyConfigured: "Connected · stored in Windows Credential Manager",
        keyMissing: "No Management Key yet. Save one above to simulate and update presets here.",
        keyPlaceholder: "Paste a Management Key from Settings → Management Keys",
        keySave: "Verify and save",
        keySaving: "Verifying…",
        keyChange: "Change Management Key",
        keyHint: "Use a Management Key, not an inference key. The secret goes only to the local OR Console backend and the OS credential vault; it is never returned to the page or logged.",
        limitTitle: "Providers kept in the preset",
        limitSub: "Enabled by default with the 5 cheapest providers. Qualified providers beyond the limit stay visible but are not written to order / only, so tail reordering no longer triggers updates.",
        limitOn: "Limit providers (recommended)",
        limitOnDesc: "Keep only the N qualified providers with the lowest true cost; swaps below rank N no longer trigger preset updates.",
        limitOff: "Off · unlimited",
        limitOffDesc: "Keep every healthy provider strictly cheaper than the official baseline.",
        limitCount: "Providers to keep",
        limitUnit: "providers",
        limitDefault: "Default is 5; allowed range is 1–500. Choose “Off · unlimited” above for no limit.",
        limitInvalid: "Enter an integer from 1–500, or choose “Off · unlimited” above.",
        refreshed: "State refreshed.",
        limitCurrent: "Currently active",
        unlimited: "Unlimited",
        limitHint: "Saving only changes policy.max_providers in the local config.json; it does not update the remote preset.",
        saveLimit: "Save setting",
        quick: "Common values",
        defaultTag: "default",
        preset: "Preset",
        model: "Model",
        providers: "Providers",
        lastRun: "Last simulation",
        notRun: "Not run yet",
        qualified: "qualified",
        kept: "kept",
        limitUpper: "limit",
        version: "version",
        presetHint: "Preset version and model are checked again before writing",
        runTitle: "Simulation and update",
        runSub: "Uses the same optimizer and config.json as OR Console. Simulation is read-only; only confirmation changes the remote preset.",
        runEmpty: "No simulation yet. Select Simulate to read the preset, recent usage, and live endpoint prices.",
        runEmptyNoKey: "Save a Management Key above before simulating.",
        runSimulating: "Reading the preset, recent usage, and live endpoint prices, then computing true costs…",
        runReadOnly: "Simulation never edits the remote preset or calls any model.",
        ranAt: "Generated",
        baseline: "Baseline",
        resultApplied: "Preset updated to",
        resultSame: "No write-back needed",
        resultAction: "A worthwhile order change is available",
        resultBlocked: "Recommendation is held by policy",
        writtenCount: "Wrote",
        endpointUnit: "endpoints",
        endpointsSuffix: "endpoints and verified the model and provider config by reading them back.",
        expectedCost: "Expected cost per request",
        reasons: "Decision reasons",
        hard: "Hard change",
        soft: "Below threshold",
        blocked: "Cooldown",
        rankTitle: "Recommended order",
        rankSub: "True cost, quantization tie-break, hysteresis, and provider limit",
        perRequest: "per request",
        windowCost: "window total",
        hit: "estimated hit",
        overLimit: "Qualified but over the limit",
        overLimitEmpty: "No qualified provider exceeds the current limit.",
        reviewApply: "Review and update preset",
        confirmTitle: "Update the OpenRouter preset?",
        confirmSub: "This writes to the remote preset. Confirm to continue.",
        confirmPreset: "Preset",
        confirmVersion: "Version",
        confirmModel: "Model",
        confirmCount: "Endpoints to write",
        confirmLimit: "Provider limit",
        confirmOrder: "order / only to write",
        confirmWarning: "The optimizer runs again and writes order / only with fallbacks disabled. If the preset version changed, the backend aborts this write.",
        cancel: "Cancel",
        confirmApply: "Update preset",
        close: "Close",
        loading: "Reading OR Console state…",
        loadFailed: "Could not read OR Console state",
        retry: "Retry",
        footer: "Local first · no model calls · credentials stay in the OS vault",
        dataDir: "Data directory",
        pluginVersion: "DSH plugin",
        errorNoKey: "No OpenRouter Management Key yet. Save one above first.",
      },
    };

    function L() {
      return TEXT[currentLocale()] || TEXT.zh;
    }

    async function post(path, body) {
      let res;
      try {
        res = await fetch(API + path, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(body || {}),
        });
      } catch (error) {
        throw new Error(String(error?.message || error));
      }
      let json = null;
      try {
        json = await res.json();
      } catch {}
      if (res.status === 401 || res.status === 403) {
        const error = new Error("AUTH");
        error.auth = true;
        throw error;
      }
      if (!json) throw new Error(`HTTP ${res.status}`);
      if (!res.ok || json.ok === false) {
        const error = new Error(json.message || json.error || `HTTP ${res.status}`);
        if (json.state) error.state = json.state;
        throw error;
      }
      return json;
    }

    function OrMark({ size = 40 }) {
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 64 64", role: "img", "aria-label": "OR Console", style: { display: "block", flex: "none" } },
        h("defs", null,
          h("linearGradient", { id: "orcMarkBg", x1: "8", y1: "4", x2: "58", y2: "62", gradientUnits: "userSpaceOnUse" },
            h("stop", { offset: "0", stopColor: "#071229" }),
            h("stop", { offset: ".55", stopColor: "#10275d" }),
            h("stop", { offset: "1", stopColor: "#1e4fd4" }),
          ),
        ),
        h("rect", { x: "2", y: "2", width: "60", height: "60", rx: "17", fill: "url(#orcMarkBg)" }),
        h("ellipse", { cx: "32", cy: "33", rx: "23", ry: "10", fill: "none", stroke: "#fb923c", strokeWidth: "3", transform: "rotate(-27 32 33)" }),
        h("circle", { cx: "50.5", cy: "23.5", r: "3.2", fill: "#fdba74" }),
        h("path", { d: "M20 40V24h7.5a5.5 5.5 0 0 1 1.6 10.7L33 40h-4.7l-3.6-5.2H24V40h-4Zm4-9.2h3.3a2.2 2.2 0 0 0 0-4.4H24v4.4Z", fill: "#f8fbff" }),
        h("path", { d: "M39 23.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17Zm0 4a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z", fill: "#f8fbff" }),
      );
    }

    const ICON_PATHS = {
      refresh: "M20 11a8 8 0 0 0-14.9-1M4 4v6h6M4 13a8 8 0 0 0 14.9 1M20 20v-6h-6",
      play: "M8 5v14l11-7L8 5Z",
      save: "M5 4h11l3 3v13H5V4Zm3 0v6h7V4M8 20v-6h8v6",
      shield: "M12 3 4.5 6v5.5c0 4.5 3.1 7.7 7.5 9.5 4.4-1.8 7.5-5 7.5-9.5V6L12 3Zm-3 9 2.2 2.2L15.5 10",
      desktop: "M4 5h16v11H4V5Zm5 14h6m-3-3v3",
      alert: "M12 4 3 20h18L12 4Zm0 6v5m0 3v.5",
      check: "m5 12 4.5 4.5L19 7",
      key: "M14 7a4 4 0 1 1-3.9 5H7v3H4v3H2v-5l8.1-1.1A4 4 0 0 1 14 7Z",
      arrow: "M5 12h14m-6-6 6 6-6 6",
      close: "M6 6l12 12M18 6 6 18",
    };

    function Icon({ name, size = 16 }) {
      return h(
        "svg",
        {
          width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
          strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true",
          style: { display: "block", flex: "none" },
        },
        h("path", { d: ICON_PATHS[name] || ICON_PATHS.alert }),
      );
    }

    function usd(value, digits = 4) {
      const n = Number(value);
      if (!Number.isFinite(n)) return "—";
      return `$${n.toFixed(digits)}`;
    }

    function pct(value) {
      const n = Number(value);
      return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "—";
    }

    function timeText(value) {
      if (!value) return "—";
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
    }

    function limitText(n, t) {
      const value = Number(n);
      return value > 0 ? `${value} ${t.limitUnit}` : t.unlimited;
    }

    const CSS = `
.orc-root{--orc-bg:var(--dsw-alias-bg-base,#f5f6f8);--orc-card:var(--dsw-alias-bg-layer-1,#fff);--orc-soft:var(--dsw-alias-bg-layer-2,#f7f8fb);--orc-soft2:var(--dsw-alias-bg-layer-3,#eef1f6);--orc-ink:var(--dsw-alias-label-primary,#182235);--orc-sub:var(--dsw-alias-label-secondary,#3d4a60);--orc-muted:var(--dsw-alias-label-tertiary,#6e7c91);--orc-line:var(--dsw-alias-border-l1,#e6e9ef);--orc-line2:var(--dsw-alias-border-l2,#d9dee8);--orc-line3:var(--dsw-alias-border-l3,#cbd3df);--orc-accent:var(--dsw-alias-state-business-primary,#2563eb);--orc-accent-solid:var(--dsw-alias-button-primary-fill,#2563eb);--orc-accent-hover:var(--dsw-alias-button-primary-hover,#1d4ed8);--orc-on-accent:var(--dsw-alias-label-primary-foreground,#fff);--orc-good:var(--dsw-alias-state-success-primary,#15803d);--orc-warn:var(--dsw-alias-state-warn-primary,#b45309);--orc-bad:var(--dsw-alias-state-error-primary,#dc2626);--orc-hover:var(--dsw-alias-interactive-bg-hover,rgba(37,99,235,.07));height:100%;min-height:0;overflow-y:auto;overflow-x:hidden;background:var(--orc-bg);color:var(--orc-ink);font-family:"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;box-sizing:border-box}
.orc-root *{box-sizing:border-box}
.orc-wrap{max-width:1160px;margin:0 auto;padding:28px 30px 48px;display:flex;flex-direction:column;gap:16px}
.orc-hero{display:flex;align-items:center;justify-content:space-between;gap:22px;flex-wrap:wrap;padding:24px 26px;border:1px solid var(--orc-line);border-radius:18px;background:linear-gradient(135deg,var(--orc-card),var(--orc-soft))}
.orc-brand{display:flex;align-items:center;gap:15px;min-width:0}.orc-brandMain{min-width:0}
.orc-eyebrow{font-size:10px;font-weight:700;letter-spacing:.15em;color:var(--orc-accent);margin-bottom:4px}
.orc-hero h1{margin:0;font-size:28px;line-height:1.15;letter-spacing:-.025em;font-weight:750}.orc-hero h1 span{font-size:13px;font-weight:600;color:var(--orc-muted);letter-spacing:0;margin-left:6px}
.orc-hero p{margin:7px 0 0;font-size:12.5px;line-height:1.65;color:var(--orc-muted);max-width:650px}
.orc-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.orc-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:0 13px;border:1px solid var(--orc-line2);border-radius:10px;background:var(--orc-card);color:var(--orc-ink);font:inherit;font-size:12px;font-weight:650;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,transform .05s}
.orc-btn:hover{border-color:var(--orc-line3);background:var(--orc-hover)}.orc-btn:active{transform:translateY(1px)}
.orc-btn.primary{border-color:transparent;background:var(--orc-accent-solid);color:var(--orc-on-accent);box-shadow:0 5px 14px color-mix(in srgb,var(--orc-accent) 24%,transparent)}
.orc-btn.primary:hover{background:var(--orc-accent-hover)}
.orc-btn.danger{background:var(--orc-accent-solid);color:var(--orc-on-accent);border-color:transparent}
.orc-btn:disabled{opacity:.48;cursor:not-allowed;box-shadow:none}
.orc-btn.small{min-height:30px;padding:0 10px;font-size:11px;border-radius:8px}
.orc-link{display:inline-flex;align-items:center;gap:5px;background:none;border:0;padding:0;color:var(--orc-accent);font:inherit;font-size:11px;text-decoration:none;cursor:pointer}.orc-link:hover{text-decoration:underline}
.orc-notice{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border:1px solid var(--orc-line);border-radius:12px;background:var(--orc-card);font-size:12px;line-height:1.65;color:var(--orc-sub)}
.orc-notice svg{margin-top:2px;color:var(--orc-accent)}.orc-notice.good svg{color:var(--orc-good)}.orc-notice.warn svg,.orc-notice.bad svg{color:var(--orc-bad)}
.orc-notice.warn{border-color:color-mix(in srgb,var(--orc-warn) 32%,var(--orc-line));background:color-mix(in srgb,var(--orc-warn) 7%,var(--orc-card))}
.orc-notice.bad{border-color:color-mix(in srgb,var(--orc-bad) 30%,var(--orc-line));background:color-mix(in srgb,var(--orc-bad) 6%,var(--orc-card))}
.orc-notice strong{color:var(--orc-ink);font-weight:650}.orc-notice .orc-noticeBody{flex:1;min-width:0}
.orc-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.orc-stat{padding:15px 16px;border:1px solid var(--orc-line);border-radius:14px;background:var(--orc-card);min-width:0}
.orc-statLabel{font-size:10.5px;font-weight:650;color:var(--orc-muted);letter-spacing:.02em}
.orc-statValue{font-size:17px;font-weight:700;margin-top:6px;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.orc-statValue.model{font-size:12.5px;white-space:normal;overflow-wrap:anywhere;line-height:1.5}
.orc-statSub{font-size:10.5px;color:var(--orc-muted);margin-top:5px;line-height:1.5}
.orc-card{padding:19px 20px;border:1px solid var(--orc-line);border-radius:16px;background:var(--orc-card);min-width:0}
.orc-cardHead{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:14px}
.orc-cardHead h2{margin:0;font-size:14px;font-weight:700;letter-spacing:-.01em}
.orc-cardHead p{margin:5px 0 0;font-size:11.5px;line-height:1.65;color:var(--orc-muted);max-width:760px}
.orc-pill{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:4px 9px;font-size:10.5px;font-weight:650;line-height:1.2;white-space:nowrap;background:var(--orc-soft2);color:var(--orc-sub)}
.orc-pill.accent{background:color-mix(in srgb,var(--orc-accent) 12%,var(--orc-card));color:var(--orc-accent)}
.orc-pill.good{background:color-mix(in srgb,var(--orc-good) 12%,var(--orc-card));color:var(--orc-good)}
.orc-pill.warn{background:color-mix(in srgb,var(--orc-warn) 13%,var(--orc-card));color:var(--orc-warn)}
.orc-pill.bad{background:color-mix(in srgb,var(--orc-bad) 11%,var(--orc-card));color:var(--orc-bad)}
.orc-choiceGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.orc-choice{display:flex;align-items:flex-start;gap:10px;text-align:left;padding:12px 13px;border:1px solid var(--orc-line2);border-radius:12px;background:var(--orc-soft);color:var(--orc-sub);cursor:pointer;font:inherit;transition:border-color .15s,background .15s}
.orc-choice:hover{border-color:var(--orc-line3)}.orc-choice.active{border-color:color-mix(in srgb,var(--orc-accent) 60%,var(--orc-line2));background:color-mix(in srgb,var(--orc-accent) 7%,var(--orc-card))}
.orc-radio{flex:none;width:15px;height:15px;border-radius:50%;border:1.5px solid var(--orc-line3);display:grid;place-items:center;margin-top:2px;background:var(--orc-card)}
.orc-choice.active .orc-radio{border-color:var(--orc-accent)}.orc-radio>span{width:7px;height:7px;border-radius:50%;background:var(--orc-accent)}
.orc-choice strong{display:block;font-size:12px;font-weight:650;color:var(--orc-ink);margin-bottom:3px}.orc-choice p{margin:0;font-size:10.8px;line-height:1.6;color:var(--orc-muted)}
.orc-limitRow{display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-top:13px;padding:12px 13px;border:1px solid var(--orc-line);border-radius:12px;background:var(--orc-soft);max-width:620px}
.orc-fieldLabel{display:block;font-size:11px;font-weight:650;color:var(--orc-sub);margin-bottom:5px}.orc-fieldHint{font-size:10.5px;color:var(--orc-muted);margin-top:5px;line-height:1.5}
.orc-inputWrap{display:flex;align-items:center;border:1px solid var(--orc-line3);border-radius:9px;background:var(--orc-card);overflow:hidden;max-width:190px}
.orc-inputWrap:focus-within{border-color:var(--orc-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--orc-accent) 16%,transparent)}
.orc-inputWrap input{border:0;outline:0;background:transparent;color:var(--orc-ink);font:inherit;font-size:13px;height:34px;padding:0 10px;width:100%;min-width:0}
.orc-inputWrap span{font-size:11px;color:var(--orc-muted);padding-right:10px;white-space:nowrap}
.orc-quick{display:flex;align-items:center;gap:6px;padding-bottom:2px;flex-wrap:wrap}.orc-quick>span{font-size:10.5px;color:var(--orc-muted)}
.orc-quick button{border:1px solid var(--orc-line2);background:var(--orc-card);color:var(--orc-sub);border-radius:7px;padding:5px 8px;font:inherit;font-size:10.5px;cursor:pointer;white-space:nowrap}.orc-quick button:hover{border-color:var(--orc-line3)}.orc-quick button.active{border-color:color-mix(in srgb,var(--orc-accent) 50%,var(--orc-line2));background:color-mix(in srgb,var(--orc-accent) 9%,var(--orc-card));color:var(--orc-accent);font-weight:650}
.orc-cardFoot{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-top:14px;padding-top:13px;border-top:1px solid var(--orc-line)}
.orc-cardFoot .orc-hint{font-size:10.8px;color:var(--orc-muted);line-height:1.6;flex:1;min-width:220px}
.orc-keyLine{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.orc-code{font-family:"Cascadia Code",Consolas,"SFMono-Regular",monospace;font-size:11px;background:var(--orc-soft2);border:1px solid var(--orc-line);border-radius:7px;padding:3px 7px;color:var(--orc-sub);overflow-wrap:anywhere}
.orc-keyForm{display:flex;gap:9px;align-items:flex-end;flex-wrap:wrap;margin-top:12px}.orc-keyForm .orc-keyField{flex:1;min-width:250px;max-width:520px}
.orc-keyForm input{width:100%;height:36px;border:1px solid var(--orc-line3);border-radius:9px;background:var(--orc-soft);color:var(--orc-ink);font:inherit;font-size:12px;padding:0 11px;outline:none}.orc-keyForm input:focus{border-color:var(--orc-accent)}
.orc-btn:focus-visible,.orc-choice:focus-visible,.orc-quick button:focus-visible,.orc-link:focus-visible{outline:2px solid var(--orc-accent);outline-offset:2px}
.orc-fieldHint.invalid{color:var(--orc-bad)}
.orc-details{margin-top:12px}
.orc-details summary{cursor:pointer;font-size:11px;color:var(--orc-accent);font-weight:600;list-style:none;display:inline-flex;align-items:center;gap:6px}.orc-details summary::-webkit-details-marker{display:none}
.orc-details[open] summary{margin-bottom:10px}
.orc-runEmpty{display:flex;align-items:center;gap:11px;padding:16px 14px;border:1px dashed var(--orc-line3);border-radius:12px;background:var(--orc-soft);font-size:12px;line-height:1.65;color:var(--orc-muted)}
.orc-runEmpty svg{color:var(--orc-accent);flex:none}
.orc-decision{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 15px;border:1px solid var(--orc-line2);border-radius:12px;background:var(--orc-soft)}
.orc-decision.good{border-color:color-mix(in srgb,var(--orc-good) 30%,var(--orc-line2));background:color-mix(in srgb,var(--orc-good) 6%,var(--orc-card))}
.orc-decision.warn{border-color:color-mix(in srgb,var(--orc-warn) 34%,var(--orc-line2));background:color-mix(in srgb,var(--orc-warn) 7%,var(--orc-card))}
.orc-decision h3{margin:6px 0 0;font-size:16px;letter-spacing:-.015em;font-weight:700}.orc-decision p{margin:6px 0 0;font-size:11.5px;line-height:1.65;color:var(--orc-muted);max-width:760px}
.orc-decisionMeta{display:flex;gap:7px;flex-wrap:wrap;align-items:center}.orc-decisionMeta span{font-size:10.5px;color:var(--orc-muted)}
.orc-reasons{display:flex;flex-direction:column;gap:6px;margin-top:11px}
.orc-reason{display:flex;gap:8px;align-items:flex-start;font-size:11px;line-height:1.55;color:var(--orc-sub);padding:6px 9px;border-radius:8px;background:var(--orc-soft)}.orc-reason b{flex:none;font-weight:650;color:var(--orc-ink);min-width:58px}.orc-reason.hard b{color:var(--orc-accent)}.orc-reason.blocked b{color:var(--orc-warn)}
.orc-rank{margin-top:15px;border:1px solid var(--orc-line);border-radius:12px;overflow:hidden}
.orc-rankHead,.orc-rankRow{display:grid;grid-template-columns:32px minmax(0,1.5fr) 66px minmax(120px,.9fr);gap:10px;align-items:center;padding:9px 12px}
.orc-rankHead{background:var(--orc-soft);font-size:10px;font-weight:650;color:var(--orc-muted);text-transform:uppercase;letter-spacing:.04em}
.orc-rankRow{border-top:1px solid var(--orc-line);background:var(--orc-card)}.orc-rankRow:hover{background:var(--orc-hover)}
.orc-rankNo{font-family:"Cascadia Code",Consolas,monospace;font-size:11px;color:var(--orc-muted);font-weight:600}.orc-rankNo.top{color:var(--orc-accent)}
.orc-rankMain{min-width:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.orc-rankMain strong{font-size:12px;font-weight:650}.orc-rankMain code{font-family:"Cascadia Code",Consolas,monospace;font-size:10px;color:var(--orc-muted);background:var(--orc-soft);padding:2px 5px;border-radius:5px;overflow-wrap:anywhere}
.orc-rankCost{text-align:right;font-size:11px;line-height:1.5}.orc-rankCost strong{display:block;font-weight:650;font-variant-numeric:tabular-nums}.orc-rankCost span{color:var(--orc-muted);font-size:10px;font-variant-numeric:tabular-nums}
.orc-over{margin-top:12px;border:1px solid var(--orc-line);border-radius:11px;background:var(--orc-soft);overflow:hidden}
.orc-over summary{cursor:pointer;padding:10px 12px;font-size:11px;font-weight:600;color:var(--orc-sub);list-style:none;display:flex;align-items:center;gap:8px}.orc-over summary::-webkit-details-marker{display:none}
.orc-over summary::after{content:"+";margin-left:auto;color:var(--orc-muted);font-size:14px}.orc-over[open] summary::after{content:"−"}
.orc-overBody{padding:0 12px 10px;display:flex;flex-direction:column;gap:5px}
.orc-overRow{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;font-size:10.8px;line-height:1.5;color:var(--orc-muted);padding-top:5px;border-top:1px dashed var(--orc-line2)}.orc-overRow strong{color:var(--orc-sub);font-weight:600}.orc-overRow code{font-family:"Cascadia Code",Consolas,monospace;font-size:10px}
.orc-spinner{width:14px;height:14px;border:2px solid var(--orc-line2);border-top-color:var(--orc-accent);border-radius:50%;display:inline-block;animation:orc-spin .8s linear infinite;flex:none}
@keyframes orc-spin{to{transform:rotate(360deg)}}
.orc-footer{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center;color:var(--orc-muted);font-size:10.5px;line-height:1.6;padding-top:3px}.orc-footer .orc-footLinks{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.orc-footer code{font-family:"Cascadia Code",Consolas,monospace;font-size:10px;overflow-wrap:anywhere}
.orc-loading{min-height:320px;display:flex;align-items:center;justify-content:center;gap:10px;color:var(--orc-muted);font-size:12.5px}
.orc-modalBackdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--dsw-alias-bg-mask-1,rgba(10,18,32,.42));backdrop-filter:blur(3px)}
.orc-modal{width:min(560px,100%);max-height:min(720px,90vh);overflow:auto;border:1px solid var(--orc-line2);border-radius:17px;background:var(--orc-card);color:var(--orc-ink);box-shadow:0 24px 70px rgba(0,0,0,.28);padding:21px 22px}
.orc-modal h3{margin:0;font-size:17px;letter-spacing:-.015em}.orc-modal>p{margin:7px 0 0;font-size:11.5px;line-height:1.65;color:var(--orc-muted)}
.orc-confirmGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:15px 0}
.orc-confirmGrid>div{padding:9px 11px;border:1px solid var(--orc-line);border-radius:9px;background:var(--orc-soft);min-width:0}.orc-confirmGrid span{display:block;font-size:10px;color:var(--orc-muted);margin-bottom:3px}.orc-confirmGrid strong{display:block;font-size:11.5px;font-weight:650;overflow-wrap:anywhere}
.orc-confirmOrder{display:flex;flex-wrap:wrap;gap:6px;margin:5px 0 13px}.orc-confirmOrder code{font-family:"Cascadia Code",Consolas,monospace;font-size:10px;padding:3px 6px;border-radius:6px;background:var(--orc-soft2);color:var(--orc-sub)}
.orc-warning{padding:10px 11px;border:1px solid color-mix(in srgb,var(--orc-warn) 32%,var(--orc-line));border-radius:9px;background:color-mix(in srgb,var(--orc-warn) 7%,var(--orc-card));font-size:11px;line-height:1.65;color:var(--orc-sub);margin-bottom:15px}
.orc-modalActions{display:flex;justify-content:flex-end;gap:8px;margin-top:15px}
@media(max-width:820px){.orc-wrap{padding:18px 16px 34px}.orc-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.orc-choiceGrid{grid-template-columns:1fr}.orc-rankHead{display:none}.orc-rankRow{grid-template-columns:28px minmax(0,1fr) auto}.orc-rankRow .orc-rankQuant{display:none}.orc-rankCost{grid-column:3;min-width:105px}.orc-hero{padding:18px}.orc-hero h1{font-size:24px}}
@media(max-width:480px){.orc-stats{grid-template-columns:1fr}.orc-confirmGrid{grid-template-columns:1fr}.orc-actions{width:100%}.orc-actions .orc-btn{flex:1}}
`;

    function SectionHead({ title, sub, right }) {
      return h("div", { className: "orc-cardHead" },
        h("div", null, h("h2", null, title), sub ? h("p", null, sub) : null),
        right || null,
      );
    }

    function OrConsolePage() {
      const t = L();
      const [state, setState] = useState(null);
      const [loading, setLoading] = useState(true);
      const [loadError, setLoadError] = useState("");
      const [busy, setBusy] = useState("");
      const [notice, setNotice] = useState(null);
      const [draft, setDraft] = useState(5);
      const [draftText, setDraftText] = useState("5");
      const [keyValue, setKeyValue] = useState("");
      const [keyOpen, setKeyOpen] = useState(false);
      const [confirmOpen, setConfirmOpen] = useState(false);
      const autoTried = useRef(false);
      const lastLimit = useRef(5);
      const wrapRef = useRef(null);
      const modalRef = useRef(null);
      const lastFocusRef = useRef(null);
      const busyRef = useRef("");
      busyRef.current = busy;
      const draftValid = draft === 0
        || (/^\d+$/.test(draftText.trim()) && Number(draftText) >= 1 && Number(draftText) <= 500);

      function syncDraft(nextState) {
        const current = Number(nextState?.config?.policy?.max_providers ?? 5);
        setDraft(current);
        setDraftText(String(current > 0 ? current : (lastLimit.current > 0 ? lastLimit.current : 5)));
        if (current > 0) lastLimit.current = current;
      }

      async function runSimulate(quiet = false) {
        setBusy("simulate");
        if (!quiet) setNotice(null);
        try {
          const res = await post("/simulate", {});
          setState(res.state);
          setNotice({ tone: "good", text: t.simulated });
        } catch (error) {
          if (error.state) setState(error.state);
          setNotice({ tone: "bad", text: error.message || t.loadFailed });
        } finally {
          setBusy("");
        }
      }

      async function load(initial = false) {
        if (initial) {
          setLoading(true);
          setLoadError("");
        } else {
          setNotice(null);
        }
        try {
          const res = await post("/state", {});
          setState(res.state);
          if (initial) {
            syncDraft(res.state);
            const st = res.state;
            if (st?.runtime?.exeFound && st?.credential?.configured && !st?.lastRun && !autoTried.current) {
              autoTried.current = true;
              await runSimulate(true);
            }
          } else {
            setNotice({ tone: "good", text: t.refreshed });
          }
        } catch (error) {
          if (initial) setLoadError(error.message || t.loadFailed);
          else setNotice({ tone: "bad", text: error.message || t.loadFailed });
        } finally {
          if (initial) setLoading(false);
        }
      }

      useEffect(() => {
        void load(true);
      }, []);

      useEffect(() => {
        if (!confirmOpen) return undefined;
        const wrap = wrapRef.current;
        const previous = lastFocusRef.current || document.activeElement;
        if (wrap) wrap.setAttribute("inert", "");
        const focusables = () => Array.from(
          modalRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])') || [],
        ).filter((element) => element.offsetParent !== null);
        const onKey = (event) => {
          if (event.key === "Escape") {
            if (busyRef.current !== "apply") {
              event.preventDefault();
              setConfirmOpen(false);
            }
            return;
          }
          if (event.key === "Tab") {
            const items = focusables();
            if (!items.length) {
              event.preventDefault();
              return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (event.shiftKey && (active === first || !modalRef.current?.contains(active))) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && (active === last || !modalRef.current?.contains(active))) {
              event.preventDefault();
              first.focus();
            }
          }
        };
        window.addEventListener("keydown", onKey, true);
        const timer = setTimeout(() => {
          const cancel = modalRef.current?.querySelector("[data-orc-cancel]");
          (cancel || focusables()[0])?.focus();
        }, 0);
        return () => {
          clearTimeout(timer);
          window.removeEventListener("keydown", onKey, true);
          if (wrap) wrap.removeAttribute("inert");
          const target = lastFocusRef.current || previous;
          if (target && typeof target.focus === "function" && target.isConnected) setTimeout(() => target.focus(), 0);
        };
      }, [confirmOpen]);

      const runtime = state?.runtime;
      const cfg = state?.config;
      const policy = cfg?.policy;
      const run = state?.lastRun;
      const currentMax = Number(policy?.max_providers ?? 5);
      const effectiveDraft = draft === 0 ? 0 : (draftValid ? Number(draftText) : draft);
      const dirty = draftValid && effectiveDraft !== currentMax;
      const canRun = Boolean(runtime?.exeFound) && !busy;
      const credential = state?.credential || {};
      const credentialReady = Boolean(credential.configured);
      const limit = run?.provider_limit;
      const qualifiedCount = limit?.qualified_count ?? run?.ranked?.length ?? null;
      const keptCount = limit?.kept_count ?? run?.ranked?.length ?? null;
      const overList = run?.limit_excluded || [];
      const hasChange = Boolean(run && !run.same && !run.applied);

      async function saveLimit() {
        if (!dirty || !draftValid || busy) return;
        setBusy("save");
        setNotice(null);
        let nextState = null;
        try {
          const res = await post("/config", { max_providers: draft === 0 ? 0 : Number(draftText) });
          nextState = res.state;
          setState(res.state);
          syncDraft(res.state);
          setNotice({ tone: "good", text: t.saved });
        } catch (error) {
          if (error.state) setState(error.state);
          setNotice({ tone: "bad", text: error.message || t.loadFailed });
          setBusy("");
          return;
        }
        setBusy("");
        if (nextState?.runtime?.exeFound && nextState?.credential?.configured) {
          await runSimulate(true);
        }
      }

      async function saveKey() {
        const value = keyValue.trim();
        if (!value || busy) return;
        setBusy("key");
        setNotice(null);
        try {
          const res = await post("/key", { key: value });
          setState(res.state);
          setKeyValue("");
          setKeyOpen(false);
          syncDraft(res.state);
          setNotice({ tone: "good", text: currentLocale() === "zh" ? "管理 Key 已验证并保存。" : "Management Key verified and saved." });
          setBusy("");
          await runSimulate(true);
        } catch (error) {
          setNotice({ tone: "bad", text: error.message || t.loadFailed });
          setBusy("");
        }
      }

      async function openDesktop() {
        if (busy) return;
        setBusy("open");
        try {
          await post("/open-desktop", {});
          setNotice({ tone: "good", text: t.opened });
        } catch (error) {
          setNotice({ tone: "bad", text: error.message || t.loadFailed });
        } finally {
          setBusy("");
        }
      }

      async function confirmApply() {
        if (!run || busy) return;
        setBusy("apply");
        try {
          const res = await post("/apply", { expected_version: run.preset_version });
          setState(res.state);
          setConfirmOpen(false);
          setNotice({ tone: "good", text: t.applied });
        } catch (error) {
          if (error.state) setState(error.state);
          setConfirmOpen(false);
          setNotice({ tone: "bad", text: error.message || t.loadFailed });
        } finally {
          setBusy("");
        }
      }

      function setLimitOn() {
        const value = lastLimit.current > 0 ? lastLimit.current : 5;
        setDraft(value);
        setDraftText(String(value));
      }

      function setLimitOff() {
        if (draft > 0 && draftValid) lastLimit.current = Number(draftText);
        setDraft(0);
      }

      function openConfirm(trigger) {
        lastFocusRef.current = trigger || document.activeElement;
        setConfirmOpen(true);
      }

      if (loading && !state) {
        return h("div", { className: "orc-root" }, h("style", null, CSS),
          h("div", { className: "orc-loading" }, h("span", { className: "orc-spinner" }), t.loading),
        );
      }
      if (loadError && !state) {
        return h("div", { className: "orc-root" }, h("style", null, CSS),
          h("div", { className: "orc-wrap" },
            h("div", { className: "orc-notice bad" }, h(Icon, { name: "alert", size: 18 }),
              h("div", { className: "orc-noticeBody" }, h("strong", null, t.loadFailed), h("div", null, loadError)),
              h("button", { className: "orc-btn small", onClick: () => void load(true) }, t.retry),
            ),
          ),
        );
      }
      if (!state) return null;

      const runTitle = run?.applied
        ? `${t.resultApplied} v${run.written_version || run.new_version}`
        : run?.same
          ? (run.blocked_reason ? t.resultBlocked : t.resultSame)
          : t.resultAction;
      const runDesc = run?.applied
        ? `${t.writtenCount} ${run.written_order?.length || run.recommended_order?.length || 0} ${t.endpointsSuffix}`
        : run?.same
          ? (run.reasons || []).join("；")
          : run
            ? `${t.expectedCost} ${Number(run.gain) >= 0 ? "−" : "+"}${Math.abs(Number(run.gain || 0) * 100).toFixed(1)}%`
            : "";

      const limitCurrentLabel = currentMax > 0 ? `${limitText(currentMax, t)} · ${t.limitCurrent}` : t.unlimited;
      const runPillTone = run?.applied ? "good" : run?.same ? "" : run ? "accent" : "";
      const runPillText = run?.run_status || t.notRun;

      return h("div", { className: "orc-root" },
        h("style", null, CSS),
        h("div", { className: "orc-wrap", ref: wrapRef },
          h("header", { className: "orc-hero" },
            h("div", { className: "orc-brand" },
              h(OrMark, { size: 50 }),
              h("div", { className: "orc-brandMain" },
                h("div", { className: "orc-eyebrow" }, t.eyebrow),
                h("h1", null, t.title, h("span", null, "for DSH")),
                h("p", null, t.subtitle),
              ),
            ),
            h("div", { className: "orc-actions" },
              h("button", { className: "orc-btn", onClick: () => void load(false), disabled: Boolean(busy) }, h(Icon, { name: "refresh", size: 15 }), t.refresh),
              h("button", { className: "orc-btn", onClick: () => void openDesktop(), disabled: Boolean(busy) || !runtime?.exeFound }, h(Icon, { name: "desktop", size: 15 }), busy === "open" ? "…" : t.openDesktop),
              h("button", { className: "orc-btn primary", onClick: () => void runSimulate(false), disabled: !canRun || !credentialReady },
                busy === "simulate" ? h("span", { className: "orc-spinner" }) : h(Icon, { name: "play", size: 14 }),
                busy === "simulate" ? t.simulating : t.simulate,
              ),
            ),
          ),

          !runtime?.exeFound && h("div", { className: "orc-notice warn" },
            h(Icon, { name: "alert", size: 18 }),
            h("div", { className: "orc-noticeBody" },
              h("strong", null, t.noRuntimeTitle),
              h("div", null, t.noRuntimeText),
              runtime?.homeError ? h("div", null, runtime.homeError) : null,
            ),
            h("a", { className: "orc-btn small", href: runtime?.releaseUrl || "https://github.com/Gongkddz/openrouter-price-monitor/releases", target: "_blank", rel: "noopener noreferrer" }, t.download),
          ),

          notice && h("div", {
            className: `orc-notice ${notice.tone}`,
            role: notice.tone === "bad" ? "alert" : "status",
            "aria-live": notice.tone === "bad" ? "assertive" : "polite",
          },
            h(Icon, { name: notice.tone === "good" ? "check" : "alert", size: 17 }),
            h("div", { className: "orc-noticeBody" }, notice.text),
          ),

          h("div", { className: "orc-stats" },
            h("div", { className: "orc-stat" },
              h("div", { className: "orc-statLabel" }, t.preset),
              h("div", { className: "orc-statValue" }, cfg?.presetSlug || "—"),
              h("div", { className: "orc-statSub" }, run ? `${t.baseline} v${run.preset_version}` : t.presetHint),
            ),
            h("div", { className: "orc-stat" },
              h("div", { className: "orc-statLabel" }, t.model),
              h("div", { className: "orc-statValue model" }, cfg?.model || "—"),
              h("div", { className: "orc-statSub" }, cfg ? `${t.version} · ${cfg.officialTag || "—"}` : state.configError || ""),
            ),
            h("div", { className: "orc-stat" },
              h("div", { className: "orc-statLabel" }, t.providers),
              h("div", { className: "orc-statValue" }, qualifiedCount !== null ? `${keptCount} / ${qualifiedCount}` : limitText(currentMax, t)),
              h("div", { className: "orc-statSub" }, `${t.kept} / ${t.qualified}${qualifiedCount !== null ? ` · ${t.limitUpper} ${limitText(limit?.max_providers ?? currentMax, t)}` : ""}`),
            ),
            h("div", { className: "orc-stat" },
              h("div", { className: "orc-statLabel" }, t.lastRun),
              h("div", { className: "orc-statValue" }, run?.run_status || t.notRun),
              h("div", { className: "orc-statSub" }, run ? `${t.ranAt} ${timeText(run.generated_at)}` : t.runReadOnly),
            ),
          ),

          h("section", { className: "orc-card" },
            h(SectionHead, { title: t.limitTitle, sub: t.limitSub, right: h("span", { className: "orc-pill accent" }, limitCurrentLabel) }),
            h("div", { className: "orc-choiceGrid", role: "radiogroup", "aria-label": t.limitTitle },
              h("button", { type: "button", className: `orc-choice ${draft > 0 ? "active" : ""}`, role: "radio", "aria-checked": draft > 0, onClick: setLimitOn },
                h("span", { className: "orc-radio" }, draft > 0 ? h("span") : null),
                h("div", null, h("strong", null, t.limitOn), h("p", null, t.limitOnDesc)),
              ),
              h("button", { type: "button", className: `orc-choice ${draft === 0 ? "active" : ""}`, role: "radio", "aria-checked": draft === 0, onClick: setLimitOff },
                h("span", { className: "orc-radio" }, draft === 0 ? h("span") : null),
                h("div", null, h("strong", null, t.limitOff), h("p", null, t.limitOffDesc)),
              ),
            ),
            draft > 0 && h("div", { className: "orc-limitRow" },
              h("div", null,
                h("label", { className: "orc-fieldLabel", htmlFor: "orc-max-providers" }, t.limitCount),
                h("div", { className: "orc-inputWrap" },
                  h("input", {
                    id: "orc-max-providers", type: "text", inputMode: "numeric", pattern: "[0-9]*",
                    autoComplete: "off", value: draftText, "aria-invalid": draft !== 0 && !draftValid,
                    "aria-describedby": "orc-limit-hint",
                    onChange: (event) => {
                      const raw = String(event.target.value || "").replace(/[^\d]/g, "").slice(0, 3);
                      setDraftText(raw);
                      if (raw !== "" && Number(raw) >= 1 && Number(raw) <= 500) {
                        setDraft(Number(raw));
                        lastLimit.current = Number(raw);
                      }
                    },
                  }),
                  h("span", null, t.limitUnit),
                ),
                h("div", { id: "orc-limit-hint", className: `orc-fieldHint ${draft !== 0 && !draftValid ? "invalid" : ""}`, role: draft !== 0 && !draftValid ? "alert" : undefined }, draft !== 0 && !draftValid ? t.limitInvalid : t.limitDefault),
              ),
              h("div", { className: "orc-quick" },
                h("span", null, t.quick),
                [5, 10].map((n) => h("button", { type: "button", key: n, className: draft === n && draftValid ? "active" : "", onClick: () => { setDraft(n); setDraftText(String(n)); lastLimit.current = n; } }, `${n} ${t.limitUnit}${n === 5 ? ` · ${t.defaultTag}` : ""}`)),
              ),
            ),
            h("div", { className: "orc-cardFoot" },
              h("div", { className: "orc-hint" }, t.limitHint),
              h("button", { className: "orc-btn primary", onClick: () => void saveLimit(), disabled: !dirty || !draftValid || Boolean(busy) },
                busy === "save" ? h("span", { className: "orc-spinner" }) : h(Icon, { name: "save", size: 15 }),
                busy === "save" ? t.saving : t.saveLimit,
              ),
            ),
          ),

          h("section", { className: "orc-card" },
            h(SectionHead, {
              title: t.keyTitle,
              sub: credentialReady ? t.keyConfigured : t.keyMissing,
              right: credentialReady ? h("span", { className: "orc-pill good" }, h(Icon, { name: "shield", size: 12 }), t.keyConfigured) : h("span", { className: "orc-pill warn" }, t.keyMissing),
            }),
            credentialReady
              ? h("div", null,
                  h("div", { className: "orc-keyLine" },
                    h("code", { className: "orc-code" }, credential.masked || "••••••••"),
                    h("button", { className: "orc-link", onClick: () => setKeyOpen((v) => !v) }, h(Icon, { name: "key", size: 13 }), t.keyChange),
                  ),
                  keyOpen && h("div", { className: "orc-keyForm" },
                    h("div", { className: "orc-keyField" }, h("input", { type: "password", autoComplete: "off", placeholder: t.keyPlaceholder, value: keyValue, onChange: (event) => setKeyValue(event.target.value) })),
                    h("button", { className: "orc-btn", onClick: () => void saveKey(), disabled: !keyValue.trim() || Boolean(busy) }, busy === "key" ? t.keySaving : t.keySave),
                  ),
                )
              : h("div", { className: "orc-keyForm" },
                  h("div", { className: "orc-keyField" }, h("input", { type: "password", autoComplete: "off", placeholder: t.keyPlaceholder, value: keyValue, onChange: (event) => setKeyValue(event.target.value) })),
                  h("button", { className: "orc-btn primary", onClick: () => void saveKey(), disabled: !keyValue.trim() || Boolean(busy) }, busy === "key" ? t.keySaving : t.keySave),
                ),
            h("div", { className: "orc-fieldHint" }, t.keyHint),
          ),

          h("section", { className: "orc-card" },
            h(SectionHead, {
              title: t.runTitle,
              sub: t.runSub,
              right: h("span", { className: `orc-pill ${runPillTone}` }, runPillText),
            }),
            busy === "simulate" && h("div", { className: "orc-runEmpty", role: "status", "aria-live": "polite" }, h("span", { className: "orc-spinner" }), t.runSimulating),
            !run && busy !== "simulate" && h("div", { className: "orc-runEmpty" },
              h(Icon, { name: "play", size: 18 }),
              credentialReady ? t.runEmpty : t.runEmptyNoKey,
            ),
            run && h(React.Fragment, null,
              h("div", { className: `orc-decision ${run.applied || run.same ? "good" : run.blocked_reason ? "warn" : ""}` },
                h("div", null,
                  h("div", { className: "orc-decisionMeta" },
                    h("span", { className: `orc-pill ${runPillTone}` }, run.run_status || ""),
                    run.target_model ? h("span", null, run.target_model) : null,
                    h("span", null, `${t.baseline} v${run.preset_version ?? "—"}`),
                    h("span", null, `${t.ranAt} ${timeText(run.generated_at)}`),
                  ),
                  h("h3", null, runTitle),
                  h("p", null, runDesc),
                ),
                hasChange && !run.blocked_reason && h("button", { className: "orc-btn primary", onClick: (event) => openConfirm(event.currentTarget), disabled: Boolean(busy) },
                  h(Icon, { name: "shield", size: 15 }), t.reviewApply,
                ),
              ),
              run.blocked_reason && h("div", { className: "orc-notice warn", style: { marginTop: "10px" } },
                h(Icon, { name: "alert", size: 16 }),
                h("div", { className: "orc-noticeBody" }, h("strong", null, t.blocked), "：", run.blocked_reason),
              ),
              (run.hard_reasons?.length > 0 || run.soft_reasons?.length > 0 || run.reasons?.length > 0) && h("div", { className: "orc-reasons" },
                ...(run.hard_reasons || []).map((reason, index) => h("div", { className: "orc-reason hard", key: `h-${index}` }, h("b", null, t.hard), h("span", null, reason))),
                ...(run.soft_reasons || []).map((reason, index) => h("div", { className: "orc-reason soft", key: `s-${index}` }, h("b", null, t.soft), h("span", null, reason))),
                !(run.hard_reasons?.length || run.soft_reasons?.length) && (run.reasons || []).map((reason, index) => h("div", { className: "orc-reason", key: `r-${index}` }, h("b", null, t.reasons), h("span", null, reason))),
              ),
              (run.ranked || []).length > 0 && h(React.Fragment, null,
                h("div", { className: "orc-rank" },
                  h("div", { className: "orc-rankHead" },
                    h("span", null, "#"),
                    h("span", null, t.rankTitle),
                    h("span", { className: "orc-rankQuant" }, "Quant"),
                    h("span", { style: { textAlign: "right" } }, t.windowCost),
                  ),
                  (run.ranked || []).map((entry, index) => h("div", { className: "orc-rankRow", key: entry.tag },
                    h("span", { className: `orc-rankNo ${index < 3 ? "top" : ""}` }, String(index + 1).padStart(2, "0")),
                    h("div", { className: "orc-rankMain" }, h("strong", null, entry.name), h("code", null, entry.tag)),
                    h("span", { className: "orc-rankQuant" }, h("span", { className: "orc-pill" }, entry.quant || "—")),
                    h("div", { className: "orc-rankCost" },
                      h("strong", null, usd(entry.per_request, 5), h("span", null, ` ${t.perRequest}`)),
                      h("span", null, `${t.windowCost} ${usd(entry.cost, 2)} · ${t.hit} ${pct(entry.hit)}`),
                    ),
                  )),
                ),
                overList.length > 0 && h("details", { className: "orc-over" },
                  h("summary", null, h(Icon, { name: "alert", size: 13 }), `${t.overLimit}（${overList.length}）`),
                  h("div", { className: "orc-overBody" },
                    overList.map((entry) => h("div", { className: "orc-overRow", key: entry.tag },
                      h("strong", null, `#${entry.eligible_rank} ${entry.name}`),
                      h("code", null, entry.tag),
                      h("span", null, `${usd(entry.per_request, 5)} ${t.perRequest}`),
                    )),
                  ),
                ),
              ),
            ),
          ),

          h("footer", { className: "orc-footer" },
            h("span", null, t.footer),
            h("div", { className: "orc-footLinks" },
              h("span", null, `${t.pluginVersion} v1.3.0`),
              h("a", { className: "orc-link", href: "https://github.com/Gongkddz/openrouter-price-monitor", target: "_blank", rel: "noopener noreferrer" }, "GitHub"),
              h("a", { className: "orc-link", href: runtime?.releaseUrl || "https://github.com/Gongkddz/openrouter-price-monitor/releases", target: "_blank", rel: "noopener noreferrer" }, "Releases"),
              h("span", null, `${t.dataDir} `, h("code", null, runtime?.homeDir || "—")),
            ),
          ),
        ),

        confirmOpen && run && h("div", { className: "orc-modalBackdrop", onMouseDown: (event) => { if (event.target === event.currentTarget && busy !== "apply") setConfirmOpen(false); } },
          h("div", { className: "orc-modal", ref: modalRef, role: "dialog", "aria-modal": "true", "aria-labelledby": "orc-confirm-title" },
            h("h3", { id: "orc-confirm-title" }, t.confirmTitle),
            h("p", null, t.confirmSub),
            h("div", { className: "orc-confirmGrid" },
              h("div", null, h("span", null, t.confirmPreset), h("strong", null, run.preset_slug || cfg?.presetSlug || "—")),
              h("div", null, h("span", null, t.confirmVersion), h("strong", null, `v${run.preset_version} → v${Number(run.preset_version || 0) + 1}`)),
              h("div", null, h("span", null, t.confirmModel), h("strong", null, run.target_model || cfg?.model || "—")),
              h("div", null, h("span", null, t.confirmCount), h("strong", null, `${run.recommended_order?.length || 0} ${t.endpointUnit}`)),
              h("div", null, h("span", null, t.confirmLimit), h("strong", null, limitText(run.provider_limit?.max_providers ?? currentMax, t))),
              h("div", null, h("span", null, t.expectedCost), h("strong", null, `${usd(run.previous_expected_per_request, 6)} → ${usd(run.recommended_expected_per_request, 6)}`)),
            ),
            h("div", { className: "orc-confirmOrder" }, (run.recommended_order || []).map((tag) => h("code", { key: tag }, tag))),
            h("div", { className: "orc-warning" }, t.confirmWarning),
            h("div", { className: "orc-modalActions" },
              h("button", { className: "orc-btn", onClick: () => setConfirmOpen(false), disabled: busy === "apply", "data-orc-cancel": "true" }, t.cancel),
              h("button", { className: "orc-btn danger", onClick: () => void confirmApply(), disabled: busy === "apply" },
                busy === "apply" ? h("span", { className: "orc-spinner" }) : h(Icon, { name: "shield", size: 15 }),
                busy === "apply" ? t.applying : t.confirmApply,
              ),
            ),
          ),
        ),
      );
    }

    function apply(ctx) {
      if (typeof ctx.inject === "function") {
        ctx.inject(["locale"], (sctx) => {
          try {
            const face = sctx.get("locale");
            const snap = face?.getSnapshot?.() ?? face?.getLocale?.();
            hostLocale = typeof snap === "string" ? snap : String(snap?.locale ?? snap?.id ?? "");
          } catch {}
        });
      }
      ctx.slots.inject("plugins.row.config", () =>
        ctx.slots.register({ name: "plugins.row.config", key: "dsh-or-console#openrouter-console" }, () => h(OrConsolePage)),
      );
      ctx.slots.inject("plugins.bundle.config", () =>
        ctx.slots.register({ name: "plugins.bundle.config", key: "dsh-or-console" }, () => h(OrConsolePage)),
      );
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          { name: "sidebar.panellist", id: "dsh-or-console", order: 32, label: () => "OR Console" },
          () => h("span", { style: { display: "inline-flex", alignItems: "center", justifyContent: "center" } }, h(OrMark, { size: 18 })),
        ),
      );
      ctx.slots.inject("main", () =>
        ctx.slots.register({ name: "main", key: "dsh-or-console" }, () => h(OrConsolePage)),
      );
    }

    return { inject: ["slots"], apply };
  },
});
