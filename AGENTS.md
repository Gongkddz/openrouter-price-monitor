# AGENTS.md — openrouter-price-monitor（OR Console）

本文件是项目内 coding agent 的入口。先读这里的“不变量”和“文档同步矩阵”，再改代码。
跨项目通用偏好见工作区根 `AGENTS.md` 与 `~/.dsh/AGENTS.md`；本文件只记录本项目约定。

## 1. 项目定位

同一仓库交付两种形态，**共用同一套路由计算与配置**：

1. **OR Console 桌面版**：Windows x64 便携应用（Python + FastAPI + React 前端 + pywebview），入口 `console_entry.py` / `OR-Console.exe`。
2. **DSH 插件 `dsh-or-console`**：DeepSeek Harness 原生侧栏页面与主面板，入口是根目录的 `package.json`、`cordis.patch.yml`、`lib/`。它通过无窗口 CLI 调用仓库里的同一个优化器，不复制算法。

核心原则：**计算只有一份**（`route-optimizer.py`）；DSH 插件、桌面版、本机 `更新预设.cmd` 都只是它的入口/界面。

## 2. 文件地图（常用位置）

| 路径 | 作用 | 是否入库 |
|---|---|---|
| `route-optimizer.py` | **唯一**的路由成本计算/写回实现；`--max-providers`、`--apply`、`--json-out` | 是 |
| `or_console/service.py` | 桌面版后端编排、规则校验、价格分析、任务 | 是 |
| `or_console/cli.py` | DSH 插件使用的无窗口 CLI：`status` / `optimize` / `set-key` | 是 |
| `or_console/optimizer_bridge.py` | 在进程内运行 `route-optimizer.py` 并返回结构化 JSON | 是 |
| `or_console/paths.py` | 数据目录解析：`OR_CONSOLE_HOME` → 冻结后的 EXE 目录 → 源码根 | 是 |
| `or_console/credentials.py` | Windows 凭据管理器（`openrouter-price-monitor.console`）与旧 Key 文件回退 | 是 |
| `or_console/net.py` | IPv4 优先的 `getaddrinfo` 重排（规避 IPv6 假连通时 TLS 握手卡死）；`OR_CONSOLE_IPV4_FIRST=0` 可关闭 | 是 |
| `desktop/` | 桌面版 React 19 + TypeScript + Vite + ECharts 前端；`src/pages/` 为页面 | 是（源码） |
| `lib/index.js` | DSH 插件 Host 入口：向 `webServer` 注册同源桥接路由 | 是 |
| `lib/backend.js` | DSH Host 侧的运行时定位、配置原子保存、EXE CLI 调用、启动桌面版 | 是 |
| `lib/bridge.js` | DSH Host 的同源 + connection admission 校验与路由表 | 是 |
| `lib/client.js` | DSH Client 原生 React 页面（`window.__ModuleLoader__.load`） | 是 |
| `package.json` / `cordis.patch.yml` | DSH bundle 清单与补丁；根目录 `package.json` 不是 `desktop/package.json` | 是 |
| `locale/en.json`、`locale/zh.json`、`icon.svg` | DSH 插件元数据（标题/描述）与原创图标（来自 `branding/or-console.svg`） | 是 |
| `config.json` / `config.example.json` | 本机配置 / 默认模板；**个人配置永不入库** | 仅 example |
| `secrets/`、`state/`、`updates/` | 本机密钥、SQLite 历史、报告、下载的更新 | **永不入库** |
| `tests/` | 本地 Python/Node 测试，按作者偏好不发布 | 不入库 |
| `scripts/build-release.ps1` | 构建便携 ZIP、DSH 插件 TGZ 与 `SHA256SUMS.txt` | 是 |
| `release/`、`dist/`、`build/`、`runtime/`、`.venv/`、`desktop/node_modules/` | 构建/依赖产物 | 不入库 |
| `README.md`、`CHANGELOG.md` | 用户说明与版本变化 | 是 |
| `docs/` | 调研/实测文档；`docs/*.md` 默认本地不发布，目录中存在公开截图 | 仅公开资源 |

## 3. 核心不变量（改代码前先看）

- **供应商数量规则**：配置项 `policy.max_providers`。缺省/非法按 **5**；`0` = 不限制；正整数 = 自定义上限（Console 允许 1–500，CLI 允许非负整数）。默认开启，只保留真实成本最低的前 N 家合格供应商。
- 超限合格供应商**只展示、不写入** `order / only`，并出现在 `limit_excluded` / “超出数量上限”里。第 N 名之后的名次变化不得触发预设更新。
- 从旧版长名单缩到上限、或上限值变化属于策略迁移：优先级等同策略迁移，绕过常规滞回/冷静期/每日写入次数。`same` 时绝不能写新版本。
- 修改任何规则字段，必须同时更新：`route-optimizer.py`（argparse/默认值/报告/JSON）、`or_console/service.py`（`DEFAULT_POLICY`、`POLICY_RANGES`、保存校验）、`desktop/src/pages/RulesPage.tsx`、`config.example.json`、`tests/`、`README.md`、`CHANGELOG.md`。当前设置字段 `max_providers` 还必须在 `lib/backend.js` 的校验与 `lib/client.js` 表单中保持一致。
- 写回前必须重新读取预设版本与模型，写后读回校验；不要绕过 `route-optimizer.py` 直接 POST 预设。DSH 插件确认写回时把试算快照的版本/模型通过 `--expect-version` / `--expect-model` 传给优化器；快照过期时优化器必须在计算/写回前拒绝，用户需重新试算。
- **凭据只见于本机**：管理 Key 在 Windows 凭据管理器或旧 `secrets/` 文件；DSH 插件只在 Host 进程内把 Key 写入临时文件交给 `OR-Console.exe --cli set-key` 后立即删除，页面只显示遮罩，不写日志、不返回到 JSON。
- **联网解析统一 IPv4 优先**：任何入口导入 `or_console` 即安装 `net.install_ipv4_preference()`，`route-optimizer.py` 顶层也显式调用一次（系统 Python 直接运行时同样生效）。不要移除：本机 Clash TUN 只接管 IPv4，`openrouter.ai` 的 IPv6 地址会 TCP 连上但 TLS 握手卡满 60 秒，`urllib` 不会回退 IPv4。排查本机网络问题时先用 `OR_CONSOLE_IPV4_FIRST=0` 对照。

## 4. DSH 插件约定（`dsh-or-console`）

- 根 `package.json` 必须保持 `dsh.bundle.patch = ./cordis.patch.yml`；**只有 `dsh.client` 不能安装**。当前 `engines.dsh` 以实际运行版为准：`>=0.3.0-rc.3 <0.4.0-0 || ^0.4.0-rc.2`；`os` 为 `win32`。
- `cordis.patch.yml` 的 row id 为 `openrouter-console`，module 名为 `dsh-or-console`。Client 的 `plugins.row.config` key 是 `dsh-or-console#openrouter-console`，`plugins.bundle.config` / `main` / `sidebar.panellist` id 是 `dsh-or-console`。
- Host 路由统一在 `/api/dsh-or-console/*`，只接受 POST、同源（`Origin.host == Host` 且非 `sec-fetch-site: cross-site`）并通过 DSH `connection` admission；不要改成无鉴权的本地端口服务。
- Client 通过 `window.__ModuleLoader__.load({ id: "dsh-or-console", factory(require) {...} })` 注册，React 由宿主的 `require("react")` 提供；**不要 import 宿主 Client 包**（如 `@deepseek-ai/dsh-client-ui-primitives`），不要注入 iframe，不要替换 `document.body`。样式使用 `--dsw-alias-*` 主题令牌并保留深色/浅色兼容。
- 数据目录解析：`OR_CONSOLE_HOME`（最高优先级）→ 仓库根（有真实 `config.json` 的 linked 安装）→ `%LOCALAPPDATA%/OR-Console`、`%LOCALAPPDATA%/Programs/OR-Console`、`%USERPROFILE%/OR-Console` → `%LOCALAPPDATA%/or-console-dsh`（自动用 `config.example.json` 初始化）。不要写死用户主目录或 OneDrive 路径。
- 运行时定位：`OR_CONSOLE_EXE` → 数据目录 → `runtime/OR-Console/OR-Console.exe`（Release 插件包内置）→ `dist/OR-Console/OR-Console.exe`（本地构建）→ 常见已安装目录。源码 checkout 的 `dist/` 不入库；发布插件 TGZ 才携带清洗后的运行时。
- 无窗口 CLI 约定：`OR-Console.exe --cli <status|optimize|set-key> --json-out <file>`；窗口版没有可靠 stdout，所以结构化结果**只写 `--json-out`**。`optimize` 可带 `--apply`、`--expect-version N`、`--expect-model M`；`set-key` 从 `--key-file` 读取（不把密钥放命令行）。
- 插件保存数量上限只改 Host 侧的本地 `config.json` 的 `policy.max_providers`（先备份到 `state/config-backup-*.json`，临时文件原子替换），保存后清空上次试算结果，不自动写回远端预设。写回必须由用户点击“审核并更新预设”并在确认弹窗确认。
- 元数据必须保持双语 `meta.title` / `meta.description` 与有效 `icon.svg`；若新增 `meta.detail`，按 DSH 文档提供 `docs/DETAIL*.md` 并加入 `files`。改显示或交互后按 `dsh-doc` 的验证流程在已安装的 DSH 中检查深/浅主题与窄屏。

## 5. 常用命令（项目根目录）

```powershell
# 后端 / 优化器测试（本地 tests 不入库）
.\.venv\Scripts\python.exe -m unittest discover -s tests -v

# 前端类型检查 + 生产构建
cd desktop; npm run build; cd ..

# DSH 插件语法与 Node 测试
node --check lib/index.js; node --check lib/backend.js; node --check lib/bridge.js; node --check lib/client.js
node --test tests/test_dsh_plugin.mjs

# 打包（前端 + PyInstaller 便携目录 + ZIP + 插件 TGZ + SHA256SUMS）
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-release.ps1

# 本机命令行试算（不改远端预设）
powershell -NoProfile -ExecutionPolicy Bypass -File .\update-preset.ps1 -DryRun

# 无窗口 CLI 快速检查（需要 OR_CONSOLE_HOME 指向数据目录）
.\.venv\Scripts\python.exe console_entry.py --cli status --json-out $env:TEMP\orc-status.json
.\dist\OR-Console\OR-Console.exe --cli status --json-out $env:TEMP\orc-status.json

# 在 DSH 中安装/重载本地插件（通过会话里的 plugin_manager，不要手改 profile）
# install_bundle target = 本目录绝对路径；安装/重载后核对 application=applied
```

本机真实验证注意：不要为了测试直接对线上预设 `--apply`；需要写回测试时使用假 API 或临时 `OR_CONSOLE_HOME`。真实只读试算会读取本机 Key 与 OpenRouter 数据，但不得输出密钥。

## 6. 版本、GitHub、下载与更新约定

- 仓库：<https://github.com/Gongkddz/openrouter-price-monitor>；公开分支 `main`（旧 CLI 历史保留在 `master`）。发布前确认 `git status` 干净，不要提交 `config.json`、`state/`、`secrets/`、`release/`、`dist/`、`runtime/`、测试或本机路径。
- 版本号必须同步：`or_console/__init__.py`、`pyproject.toml`、根 `package.json`、`desktop/package.json`、`desktop/package-lock.json`、`lib/client.js` 页脚、`README.md` 的校验示例与 `CHANGELOG.md`。当前最新版本为 `v1.3.1`（2026-12-26），发布形式为 tag `vX.Y.Z`。
- 发版步骤：改版本与 `CHANGELOG` → 跑测试/前端构建 → `scripts/build-release.ps1` → 核对 ZIP/TGZ 内容、`SHA256SUMS.txt` 两行 SHA-256 → `git add` 明确文件并提交 → `git tag -a vX.Y.Z` → `git push origin main` 与 tag → `gh release create vX.Y.Z <ZIP> <TGZ> release/SHA256SUMS.txt --verify-tag --title "OR Console vX.Y.Z" --notes-file <notes>`（用户已明确要求发布时直接正式发布，不创建草稿）。
- Release 必须包含：`OR-Console-<版本>-windows-x64.zip`、`dsh-or-console-<版本>.tgz`、`SHA256SUMS.txt`（`<hash>  <filename>` 两行，覆盖两者且不含自身）。便携 ZIP 与插件 TGZ 里的 `runtime/OR-Console/` 必须是清洗后的构建，不能带本机 `config.json`、`state/`、`secrets/`、`updates/`。
- 下载/更新入口：桌面版 `or_console/updater.py` 读 GitHub `releases/latest`，按 `SHA256SUMS.txt` 校验下载的 ZIP；`v1.2.0` 起桌面端会提示升级到更高版本。发布后必须用旧版本 `Updater(current="<上一版>")` 实测 `check()` 发现新版本、`download()` 校验通过（或至少核对 release 附件与校验清单）。
- DSH 插件更新：`dsh-market` 按目录里的 `tarball` 字段优先安装预构建包；本仓库 Release 的 `dsh-or-console-<版本>.tgz` 是插件包。改插件代码、依赖、运行时布局、版本后，要重建 TGZ 并更新 GitHub Release；不要只更新桌面 ZIP。

## 7. dsh-market / awesome-dsh-plugin 收录约定

- `dsh-market`（<https://github.com/dsh-market/dsh-market>）本身不是目录；它的公共目录来自 <https://awesome-dsh-plugin.com/plugins.json>，数据源是 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin> 的 `data/plugins/<owner>__<repo>.yml`。
- 本项目的收录条目文件：`data/plugins/Gongkddz__openrouter-price-monitor.yml`
  ```yaml
  url: https://github.com/Gongkddz/openrouter-price-monitor
  name: Gongkddz/openrouter-price-monitor
  category: usage
  icon: https://raw.githubusercontent.com/Gongkddz/openrouter-price-monitor/main/branding/or-console-256.png
  tarball: https://github.com/Gongkddz/openrouter-price-monitor/releases/download/vX.Y.Z/dsh-or-console-X.Y.Z.tgz
  description:
    en: ...
    zh: ...
  ```
- 收录/更新只提交 `data/plugins/` 下的**自己那一个 YAML**（不手改生成的 README，不碰别人的条目）；类别选 `usage`（OpenRouter 用量/预设成本与更新）最贴近。描述只写真实功能，不用营销最高级。仓库需有 `dsh-plugin` topic 且创建满 1 天。PR 前在本地跑该仓库的 `npm ci && node scripts/generate-readme.mjs` 做同样校验；合并后 `dsh-market` / 目录站约一天内自动更新。
- 只有 URL、tarball、图标等发生变更时才需要同步更新 awesome 条目；发新版本后对照 release tag 检查 `tarball` 是否仍指向有效附件。

## 8. 文档同步矩阵（约定改了必须同步）

| 改动 | 必须同步的位置 |
|---|---|
| 设置字段/默认值/校验范围 | 第 3 节、`README.md`、`config.example.json`、`CHANGELOG.md`、相关 tests、`or_console/service.py`、桌面规则页、`lib/backend.js` + `lib/client.js` |
| 文件移动/重命名/新入口 | 第 2 节文件地图、第 5 节命令、`README.md` 架构、构建脚本与所有绝对/相对引用；真实执行验证 |
| CLI 参数/头数据结构 | 第 4 节、第 5 节、`README.md`、`CHANGELOG.md`；改 `or_console/cli.py` 同步插件 `lib/backend.js` |
| DSH 路由/slot/id/元数据/版本要求 | 第 4 节、`package.json`、`cordis.patch.yml`、`locale/*.json`、`lib/*`；重新构建 TGZ 并安装验证 |
| GitHub/Release/下载/更新流程 | 第 6 节、`scripts/build-release.ps1`、`README.md`、`CHANGELOG.md`、`or_console/updater.py`（如涉及） |
| dsh-market 收录信息/tarball/类别 | 第 7 节、awesome PR 的 YAML、`README.md`、Release 附件 |

**规则：任何约定、路径、命令或发布流程变化，都要在同一个提交里更新本文件对应章节与受影响说明文档；review 时以“代码、测试、README、CHANGELOG、AGENTS、发行包”是否一致作为完成标准。**

## 9. 禁止事项

- 不把 `secrets/`、`config.json`、`state/`、`release/`、`dist/`、`runtime/`、`tests/` 或任何真实 Key 提交到 git / 发布到 GitHub / 打包进附件。
- 不让 DSH 插件读取、过滤或重写 profile 的 `cordis.patch.yml`；不要绕过 `plugin_manager` 手改 profile。
- 不在 Host 日志/错误/JSON/页面上暴露管理 Key；不要把 Key 放命令行参数。
- 不为“看起来更快”把 `route-optimizer.py` 的算法复制到 JS 或另一个 Python 文件；所有入口必须调用同一实现。
- 不把 `dsh-market` 市场仓库当插件目录；不要修改 awesome 列表里别人的条目或生成后的 README。
