<div align="center">

<img src="branding/or-console-256.png" alt="OR Console logo" width="96" />

<img src="docs/images/overview.png" alt="OR Console 总览：CNY 展示、每日 Token、供应商花费与更新建议" width="920" />

# OR Console

**把 OpenRouter 预设巡检、真实成本比价和受控更新，装进一个安静、清楚的本地桌面窗口。**

[![Release](https://img.shields.io/github/v/release/Gongkddz/openrouter-price-monitor?style=flat-square&color=f97316)](https://github.com/Gongkddz/openrouter-price-monitor/releases)
[![License](https://img.shields.io/badge/license-MIT-2563eb?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0d9488?style=flat-square)](#安装)

[下载 Windows 便携版](https://github.com/Gongkddz/openrouter-price-monitor/releases) · [更新日志](CHANGELOG.md) · [安全说明](SECURITY.md) · [参与贡献](CONTRIBUTING.md)

</div>

> 截图使用**合成演示数据**。真实运行时，账单与历史只保存在你自己的电脑上。

## 它解决什么

OpenRouter 的 `sort: price` 按挂牌输入价排序，并不等于按你的真实成本排序。你的输入输出比例、缓存命中率、供应商健康与写回频率，都会改变哪条路线更省。

OR Console 把项目原有的巡检与路由优化能力带到图形界面：

- **DSH 插件 `dsh-or-console`**：把同一套 OR Console 试算、写回与供应商数量设置带进 DeepSeek Harness 的原生侧栏页面，并可通过 `dsh-market` 安装（见 [DSH 插件](#dsh-插件dsh-or-console)）；
- **打开就有结论**：启动、刷新和窗口内定时更新都会自动拉取数据并运行只读试算；已有结果先显示，再在后台更新。只读账单与行情、不调用模型、不消耗 Token、不写回预设；**只有更新预设需要你确认**；
- 看清钱花在哪里、哪些 Key / 模型 / 应用 / 供应商在消耗 Token；
- 按真实用量结构比较每个端点，而不是只看一个挂牌单价；
- 在**确认差异**后更新预设，写后读回校验，并保留滞回、冷静期与当日次数限制；
- **预设供应商数量上限**：默认开启，只把真实成本最低的 5 家合格供应商写进预设；可在规则页关闭限制（不限数量）或自定义 3、10 等任意数量（0–500）。第 5 名之后的名次 / 价格变化不再触发预设更新；本机 `更新预设.cmd` 也共用这一默认值；
- 用同一个 **Management Key** 查询和更新；调用 Key 只登记身份，不保存明文。

它不是代理、网关、余额管理平台，也不会替你调用任何模型。

## 界面

左侧是工作台导航，顶部常驻**分析范围**与美元/人民币滑动开关。布局借鉴 [CC Switch](https://github.com/farion1231/cc-switch) 的桌面工具风格，视觉与代码均为本项目独立实现。

### 总览

实际支出、请求、Token、缓存命中率；每日 Token 结构、供应商占比、当前生效路由、最近变动与更新建议。一眼判断是否需要继续看下去。

![总览](docs/images/overview.png)

### 用量统计

7 / 30 / 90 天；按供应商、模型、应用和调用 Key 拆分；支持导出 CSV。

![用量统计](docs/images/usage.png)

### 价格对比与模拟器

- **按你的成本**：真实 Prompt 结构 × 供应商实测缓存命中率 × 当前端点价格；
- **挂牌单价**：输入、缓存、输出三项单独排序，不把价格结构藏在总分里；
- 标出“准入候选 / 未严格便宜 / 健康过滤 / 同供应商非最低”及具体原因；
- 内置独立的用量模拟器，可临时改请求量、缓存率与输入输出；模拟不参与任何写回。

![价格对比](docs/images/prices.png)

### 路由与预设

推荐顺序与当前顺序并排可读；硬性变化、滞回门槛、冷启动成本、写回历史都写清楚。“合格但超出数量上限”的供应商会单独列出：它们仍健康且便宜，只是不写入 `order / only`。

不需要手动“开始试算”：打开应用时，上方的分析已经自动计算完成；已有缓存结果会先立刻显示，再在后台静默刷新。

点击“审核并更新预设”后，会展示版本、端点增减、模型与费用预期；确认后再次检查预设版本，写回并读回比对。若版本或模型在计算期间变化，自动放弃本次写回。

![路由与预设](docs/images/routing.png)

### 变动记录、规则、API Key 与更新

- **变动记录**：合并原有巡检流水与本地刷新、试算、写回任务；
- **规则**：声明式表单，包含预设供应商数量上限（默认 5 家；可关闭为不限制或自定义）、价格带、节假日、人工能力表以及路由阈值；保存只写本地 `config.json`，不会自动重算或更新；
- **更新与设置**：从 GitHub Releases 检查更新、查看说明、下载完整 Windows 便携包与校验文件；
- 浅色 / 深色 / 跟随系统。

## 两类凭据：只让管理 Key 发起远端管理请求

| | 管理 Key（Management Key） | 调用 Key（Inference Key） |
|---|---|---|
| 从哪里获取 | OpenRouter → Settings → **Management Keys** | OpenRouter → Settings → API Keys |
| 保存在哪里 | Windows 凭据管理器 | **不保存明文**；本地只保存稳定 ID / hash、名称、掩码与别名 |
| 用途 | Analytics、行情、读预设、写预设 | 仅用于在账单中区分“这把 Key”并做单独分析 |
| 界面输入 | 有，带一次性验证 | **没有明文输入框** |
| 是否创建推理请求 | 否 | 不用于任何请求 |

后端只创建一个限制路径的 [`OpenRouterManagementClient`](or_console/api_client.py)，没有调用聊天 / 补全 / 响应接口的方法；管理客户端也无法向这些路径发请求。日志会自动遮蔽 `sk-or-…` 形式的字符串。

![API Key 管理](docs/images/keys.png)

首次配置可在应用“API Key”页按三步完成；旧版 `secrets/openrouter-management-key.txt` 会自动迁移到凭据管理器，旧文件保留给用户自行处理，不会自动删除。

### 按 Key 分析是可选项

默认永远是**全部可见 Key**。在“API Key”页追踪某把调用 Key 后，顶栏“分析范围”才可单选它：

- 总览、用量统计、价格分析与模拟器使用所选 Key；
- **路由试算和更新始终使用全部可见 Key 的既定窗口**，顶栏会在这类页面禁用它，并固定显示优化口径；
- “全部可见 Key”受当前管理 Key 的组织 / 工作区权限约束，可能包含已归档或未归属的部分，不能保证与登记的 Key 简单相加相等。

## 美元与人民币

顶栏的 `$ ⇄ ¥` 滑块在所有页面常驻：

- **USD 是唯一计算源**。所有费用、规则、阈值、路由决策都用 USD 算；
- CNY 只做展示换算：`CNY = USD × 当前汇率`，汇率来源与时间显示在开关下方；
- 打开、刷新与窗口运行期间定时查询，沿用原有的多来源回退；所有来源失败时标成“沿用”，不影响 USD 计算或写回；
- 切换币种不会改变任何排序、准入或写回结果；
- 折算 CNY 方便和官方人民币刊例价并排看，但**不等于官方 CNY 定价**；税费、兑换加点等差异请以官方与 OpenRouter 账单为准。

## 安装

### 下载便携版（推荐）

1. 打开 [GitHub Releases](https://github.com/Gongkddz/openrouter-price-monitor/releases)，下载 `OR-Console-<版本>-windows-x64.zip` 与 `SHA256SUMS.txt`；
2. 解压到一个**单独的文件夹**，保留整个目录，不要只复制 `OR-Console.exe`；
3. 运行 `OR-Console.exe`。

**系统要求**：Windows 10 / 11 x64，带 WebView2 Runtime（Windows 11 通常已自带）。便携包不需要系统安装 Python 或 Node.js。

第一次启动：

1. 在总览点“配置管理 Key”，或在 API Key 页粘贴来自 **Management Keys** 的凭据；
2. 在“规则”确认你的预设 slug、兜底模型、模型族前缀与官方端点 tag；
3. 什么都不用点：首次打开会自动同步最近约 31 天账单、端点行情并完成一次只读试算；
4. 到“路由与预设”查看自动生成的建议；只有决定写回时，才需要点“审核并更新预设”。

> 首次启动没有可回放的历史价格。行情快照从启用后开始积累；用量只回填 OpenRouter 仍可提供的近期数据。历史累积在本地 `state/console.db`。

### 校验下载

```powershell
Get-FileHash .\OR-Console-1.3.3-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

应用内“更新与设置”页也会检查 Release、下载包，并在 Release 提供 `SHA256SUMS.txt` 时自动比对 SHA-256。应用不会静默覆盖正在运行的版本；下载完成后请退出并解压新目录。

### DSH 插件（dsh-or-console）

同一仓库根目录同时是一个标准 DSH bundle（`package.json` → `dsh.bundle.patch` → `cordis.patch.yml`）。安装后在 DSH 左侧栏出现 **OR Console**，打开即可：

- 查看当前预设、底层模型、合格/入选供应商与上次试算状态；
- 设置预设里保留的供应商数量：默认 5 家，可自定义 1–500 或关闭为“不限数量”，保存到同一份 `config.json` 的 `policy.max_providers`；
- 点击“试算”运行与原桌面版完全相同的 Python 优化器（只读），查看真实成本排序与“合格但超出上限”的端点；
- 点击“审核并更新预设”，在确认弹窗中核对预设版本、模型、写入端点和上限后，才真正写回远端预设；
- 查看/保存 Management Key（只保存到 Windows 凭据管理器，页面只显示遮罩）；以及打开 OR Console 桌面版。

**安装方式（Windows x64）**

- **通过 dsh-market / 插件市场**：在 DSH 的插件页或 `dsh-market` 搜索 **OR Console**（收录条目是 `Gongkddz/openrouter-price-monitor`，类别 `usage`）。市场会优先使用 Release 里的预构建 `dsh-or-console-<版本>.tgz`，无需本地构建或另装 Python。
- **手动安装**：打开 DSH **插件 → 添加插件**，选择/输入本 Release 的 `dsh-or-console-1.3.3.tgz`（或本地目录的 `file:`/绝对路径），安装并启用。也可以在 DSH 终端执行 `dsh plugin add <tgz路径>`。
- **从源码链接安装（开发）**：在 DSH 插件管理里安装本目录绝对路径；本地先用 `scripts/build-release.ps1` 生成 `dist/OR-Console/OR-Console.exe`，插件会自动使用 `dist/` 下的运行时。

插件包内置清洗后的 Windows 运行时（`runtime/OR-Console/`），不要求系统安装 Python；不包含本机 `config.json`、`state/`、`secrets/` 或任何 Key。无运行时（例如只从源码 `github:` 安装而未先构建）时页面会提示安装完整 Release 包或桌面便携版。

插件与桌面版共用同一凭据（Windows 凭据管理器服务 `openrouter-price-monitor.console`）和同一路由算法；插件通过 `OR-Console.exe --cli ... --json-out ...` 的无窗口模式调用 `or_console/cli.py`，结果只写入临时 JSON 文件后读取。插件的同源 HTTP 桥接只接受经过 DSH `connection` admission 的 POST 请求，不做跨站请求，也不向页面返回完整密钥。

> 插件版面向 DSH `>=0.3.0-rc.3`（仅设下界，不设上界，未来更高版本含预发布由 semver 判定放行）、Windows x64。`dsh-market` 的公共目录来自 `awesome-dsh-plugin` 的 `data/plugins/Gongkddz__openrouter-price-monitor.yml`，条目声明 `tarball` 指向本仓库 Release 的插件 TGZ。

## 数据与隐私

| 位置 | 内容 | 是否公开上传 |
|---|---|---|
| Windows 凭据管理器 | 管理 Key | 否 |
| `config.json` | 预设、规则与阈值；不存明文凭据 | 否，已 gitignore |
| `state/console.db` | 用量日汇总、Key 身份登记、行情快照、路由分析、任务记录 | 否 |
| `state/fx.json` | 最近汇率 | 否 |
| `updates/` | 手动或应用内下载的更新包 | 否 |

OR Console 没有遥测和云端账户。联网仅用于 OpenRouter 管理 / 公开 API、汇率来源与 GitHub Releases。

## 已知边界

- 以 USD 模拟的“节省”是按当前 Token 结构与 endpoint 价格的反事实估算，不等于已经省下的钱；实际支出以 OpenRouter 账单为准。
- “实测缓存命中率”是过去路由结果的观测，不是供应商固有属性。换主力后可能变化，模拟器和价格页不会自动预测这一点。
- 实时 5xx 与未完成率的完整健康检查由路由优化器执行；价格页标记的是基础健康与准入逻辑。正式写回前会重新完整计算。
- 官方节假日需人工维护，系统不会推断中国法定节假日；图片张数只能维护人工能力表。
- 数量上限按**真实成本排序**保留前 N 家（默认 5，0 表示不限制）。它不会因为某家更便宜就自动扩大名单；如需更多备选或更强容错，可在规则页把数量调大或关闭限制。从“不限制”切到“上限 5 家”属于策略迁移，下一次更新会立即写回，不受常规冷静期拦截。
- `ignoredTags` 只影响巡检提醒，不排除优化器路由；图片能力与 C 角色阈值只用于巡检快照，不参与路由准入。
- OpenRouter Analytics 对维度组合、时间粒度与保留范围有自身限制；不支持的交叉拆分不会用比例估算补齐。
- V1 不提供本地代理、模型调用测试、预算控制、多账户、手动推翻优化器/滞回，也不在界面内启停 Windows 计划任务。创建、撤销 OpenRouter 上的 Key 请到官网。
- DSH 插件同样只支持 Windows x64，页面提供核心的试算、确认写回、供应商数量与 Key 管理；完整图表/用量分析与账单历史仍在桌面版或 `dsh web` 的 OR Console 页面中使用。插件运行时错误会以页面提示显示，不会静默假装成功。
- 当前验证构建仅面向 Windows x64。

## 从源码运行

要求 Python 3.11+ 与 Node.js 20+（开发时验证：Python 3.14、Node 24）。

```powershell
cd openrouter-price-monitor
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

cd desktop
npm ci
npm run build
cd ..

# 桌面窗口（pywebview + WebView2）
.\.venv\Scripts\python.exe console_entry.py

# 或只启动本机服务，在浏览器开发调试；启动后地址与令牌写入 state\dev-console.json
.\.venv\Scripts\python.exe -m or_console.server
```

默认数据目录是项目根。可用环境变量 `OR_CONSOLE_HOME` 指向另一目录，以隔离测试配置、数据库与下载。

### 构建便携包

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-build.txt
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```

产物在 `release/`：`OR-Console-<版本>-windows-x64.zip`、`dsh-or-console-<版本>.tgz` 与 `SHA256SUMS.txt`。脚本会先构建前端、运行 PyInstaller，再把清洗过的 `config.example.json` 放入便携目录，随后把根目录 DSH 插件文件与 `runtime/OR-Console/` 打进 TGZ；不会把本机 `config.json`、`state/` 或凭据打进任何包里。

### 验证

本仓库公开发布时按作者惯例**不包含测试文件**。本地验证覆盖 49 项 Python 测试与 5 项 DSH 插件 Node 测试，全部通过：

- 优化器回归 27 项：严格低价、同价精度、健康过滤、滞回、冷静期、模型跟随、版本重读、写回策略，以及默认保留 5 家、旧长名单迁移、尾部换位不更新、自定义数量与 0 不限制、确认快照版本/模型过期时拒绝写回；
- 控制台 15 项：管理 Key 验证与遮罩、调用 Key 明文不存储、分 Key 作用域、价格准入与数量上限、规则校验不丢凭据、写回版本门槛、刷新任务自动只读试算、更新器校验、下载任务入口与进度回调、本地 API 令牌。
- 网络健壮性 7 项：IPv4 地址稳定排在 IPv6 前、仅 IPv6 结果保持不变、幂等安装/还原、`OR_CONSOLE_IPV4_FIRST=0` 关闭开关，以及双栈主机上的实际解析顺序。
- DSH 插件 5 项：`max_providers` 默认/非法值/0=不限制、配置摘要默认值、原子保存与备份、`OR_CONSOLE_HOME` 覆盖与模板初始化、桥接路由只接受已 admission 的同源 POST。

另外执行了前端 `tsc --noEmit` + Vite 构建，并用真实只读账号做了零点击启动测算、缓存结果即时读取、API 冒烟、浏览器逐页截图以及 PyInstaller 便携包首次刷新链路验证。

### 原命令行入口

旧脚本仍然可用，并与控制台共用同一套路由计算与规则：

```powershell
python route-optimizer.py                   # 试算，不写回
python route-optimizer.py --apply --notify  # 写回并校验
python route-optimizer.py --max-providers 10  # 临时只保留成本最低的 10 家（0=不限制；默认读 config.json，缺省 5）
powershell -File update-preset.ps1 -DryRun
powershell -File update-preset.ps1 -DryRun -MaxProviders 0
powershell -File run-all.ps1 -DryRun -NoNotify
```

管理 Key 的解析顺序为 Windows 凭据管理器 → 旧明文文件；控制台“移除”后旧文件回退会被禁用。`--json-out` 是内部控制台使用的结构化输出选项。

`更新预设.cmd` 默认按 `config.json` 的 `policy.max_providers` 执行（新配置默认 5，`0`=不限制）；双击时不需要任何参数。也可以在命令行临时传 `-MaxProviders 10` 或 `-MaxProviders 0`。规则页保存的数量上限写入同一文件，因此本机 cmd 与 OR Console 的结论一致。

## 架构

```text
desktop/                 React 19 + TypeScript + Vite + ECharts
  src/pages/             总览、用量、价格、路由、变动、Key、规则、更新设置
  src/Chart.tsx          ECharts 封装（浅色 / 深色）
or_console/
  cli.py                  DSH 插件/自动化使用的无窗口 JSON CLI（status / optimize / set-key）
  service.py             业务编排：用量、Key、规则、价格分析、任务
  api_client.py          只含管理路径的受限客户端；没有推理方法
  store.py               SQLite（WAL）历史库
  credentials.py         Windows 凭据管理器 + 旧文件迁移
  market.py              汇率多源查询与缓存回退
  optimizer_bridge.py    运行原优化器并返回结构化结果
  locks.py               跨进程写回 / 同步操作锁
  updater.py             GitHub Releases 检查、下载、SHA-256
  server.py              FastAPI 本地服务（127.0.0.1 + 会话令牌）
  desktop.py             pywebview 桌面窗口
lib/                     DSH 插件 Host（index/backend/bridge）与原生 Client 页面（client.js）
package.json             根目录是 dsh-or-console 的 DSH bundle 清单（desktop/ 另有前端 package.json）
cordis.patch.yml         DSH bundle 补丁：插入 openrouter-console 行
locale/、icon.svg        DSH 插件双语元数据与原创图标
route-optimizer.py       原有计算逻辑（现在支持 policy 配置段、结构化输出、共用锁）
```

关键设计：**计算只有一份**。界面不重写路由算法，也不解析 Markdown 表格猜数字；优化器试算 / 写回由桥接器运行并产出 JSON，CLI 与 GUI 的结论一致。

## 许可证与致谢

本项目原创代码使用 [MIT License](LICENSE)。第三方组件的许可证与版权归各自作者；完整清单见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

设计灵感来自 [CC Switch](https://github.com/farion1231/cc-switch)；数据与计算建立在 OpenRouter API 与 OpenRouter Analytics 的公开接口之上。DeepSeek / OpenRouter 等名称仅用于说明兼容对象，不代表官方关联或背书。
