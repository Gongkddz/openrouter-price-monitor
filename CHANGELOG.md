# Changelog

## v1.3.3 — 2026-12-31

### 兼容性：DSH 兼容范围改为仅设下界

- 根 `package.json` 的 `engines.dsh` 改为 `>=0.3.0-rc.3`：只保留下界，不再设上界，也不再分段声明；DSH 0.4 加载器以 semver `includePrerelease: true` 判定，未来更高的 DSH 版本（含预发布）直接放行，无需为每个 DSH 小版本频繁重发插件。
- 本版只调整兼容性声明与版本元数据，不改变路由算法、预设写回保护、凭据处理或界面行为。
- 同步升版本到 `1.3.3`：桌面端、CLI、DSH 插件继续共用同一版本号，更新版本引用、README 附件示例与 AGENTS 约定，并重建便携 ZIP、携带清洗运行时的插件 TGZ 与 `SHA256SUMS.txt`，使发布包内版本元数据一致。

### 验证

- DSH 插件 Node 测试 5/5 通过；Python 控制台、模型跟随与网络健壮性测试 49 项全部通过；桌面前端 `tsc --noEmit` + Vite production build 通过。
- 通过 `scripts/build-release.ps1` 重建 PyInstaller 便携运行时、ZIP、插件 TGZ 与 `SHA256SUMS.txt`；核对摘要两行与包内容：TGZ 的 `package/package.json` 为 `version=1.3.3`、`engines.dsh= >=0.3.0-rc.3`。
- 核对 ZIP/TGZ 不含 `state/`、`secrets/`、`tests/`、`updates/` 等本机文件；TGZ 运行时里的 `config.json` 为清洗后的默认模板，与 `config.example.json` 一致。
- 用构建出的 `OR-Console.exe --cli status --json-out` 验证报告版本为 `1.3.3`（隔离的 `OR_CONSOLE_HOME` 临时目录）。
- 本版未改业务逻辑，未对线上 OpenRouter 预设执行写回。

## v1.3.2 — 2026-12-30

### 兼容性：支持 DSH 0.4.0-rc.2

- 根 `package.json` 的 `engines.dsh` 更新为 `>=0.3.0-rc.3 <0.4.0-0 || ^0.4.0-rc.2`：保留 DSH 0.3 的既有支持，并接受当前官方 DSH `0.4.0-rc.2`。旧范围的上限会拒绝 `rc.2`，导致插件被 DSH 在加载前停用。
- DSH `0.4.0-rc.1 → rc.2` 的官方变更只涉及 POSIX 新文本文件权限（`0600 → 0644`），不涉及本插件的 Windows 运行路径或宿主 API；本版没有更改路由算法、页面交互、预设写回保护或凭据处理。
- 桌面端、CLI 与 DSH 插件继续共用同一版本号；同步更新版本引用、README、AGENTS 与发布说明，并重建便携 ZIP 和携带清洗运行时的插件 TGZ，使发布包内的版本元数据一致。

### 验证

- 重新构建桌面前端（TypeScript 类型检查 + Vite production build）与 PyInstaller 便携运行时，重新生成 ZIP、插件 TGZ 与 `SHA256SUMS.txt`。
- DSH 插件 Node 测试 5/5 通过；Python 控制台、模型跟随与网络健壮性测试全部通过。
- 核对 ZIP/TGZ 不含 `config.json`、`state/`、`secrets/`、`tests/` 等本机或非发布内容；下载 GitHub Release 附件复核 SHA-256；用上一版 `Updater(current="1.3.1")` 验证能发现 `1.3.2` 并下载校验新 ZIP。
- 本版未改业务逻辑，未对线上 OpenRouter 预设执行写回。

## v1.3.1 — 2026-12-26

### 修复：TLS 握手超时导致试算与更新预设失败

- 根因：本机 Clash Verge TUN 只接管 IPv4，而 `openrouter.ai` 同时下发 AAAA 记录并排在 IPv4 前面；IPv6 地址 TCP 能连上但 TLS 握手挂住，CPython `urllib` 不会在该超时后回退到 IPv4，最终报 `The handshake operation timed out`（试算/更新均失败，curl 因 Happy Eyeballs 反而正常）。
- 新增 `or_console/net.py`：包导入时统一把 `socket.getaddrinfo` 的结果重排为 IPv4 在前、IPv6 仍保留为纯 IPv6 主机或 IPv4 全失败时的回退；可用 `OR_CONSOLE_IPV4_FIRST=0` 关闭。`route-optimizer.py` 顶层同样显式安装，保证本机 `更新预设.cmd` 用系统 Python 直接运行时也生效。
- 实测同一台机器：修复前 `urllib` 请求 `openrouter.ai` 需 24.7 秒或 60 秒握手超时，修复后 0.66–0.85 秒返回 HTTP 200；真实只读试算退出码 0。
- 新增 7 项网络健壮性单元测试；版本号升至 1.3.1（桌面端、DSH 插件与 CLI 共用版本）。

### 验证

- Python 测试 49 项、DSH 插件 Node 测试全部通过；`update-preset.ps1 -DryRun` 真实只读试算成功，未写回远端预设；重建 PyInstaller 运行时与插件 TGZ。

## v1.3.0 — 2026-12-22

### OR Console 成为 DeepSeek Harness 原生插件（dsh-or-console）

- 新增标准 DSH bundle：根 `package.json`、`cordis.patch.yml`、双语 `locale/*.json`、原创 `icon.svg` 与 `lib/` Host/Client 入口；DSH 左侧栏与主面板新增 **OR Console** 页面。
- 原生页面可查看当前预设/模型/供应商数量，设置 `policy.max_providers`（默认 5 家，可填 1–500 或关闭为不限数量），运行只读试算，查看真实成本排序与“合格但超出上限”的端点，并在确认弹窗核对版本、模型与写入端点后更新预设。
- 写回时把确认快照的预设版本与模型传给优化器，试算后远端被外部改动时自动拒绝并要求重新试算；确认弹窗有焦点圈定、Escape 关闭与关闭后焦点归还，刷新/保存/试算均有明确成功或失败反馈，数量输入采用字符串草稿避免退格跳值。
- 页面内可保存/更换 OpenRouter Management Key：Host 通过临时文件交给 `OR-Console.exe --cli set-key` 验证后写入 Windows 凭据管理器；页面只显示遮罩，不记录、不返回完整密钥。
- Host 桥接位于 `/api/dsh-or-console/*`，只接受经过 DSH `connection` admission 的同源 POST；Client 为原生 React 模块，使用 `--dsw-alias-*` 主题令牌，不使用 iframe，也不导入宿主 Client 包。
- 新增无窗口 CLI：`OR-Console.exe --cli status|optimize|set-key --json-out <file>`；与桌面版、本机 cmd 共用 `route-optimizer.py` 和同一份 `config.json`。
- 发布脚本新增 `dsh-or-console-<版本>.tgz`：含插件源码/元数据与清洗后的 `runtime/OR-Console/`，用户无需安装 Python；`SHA256SUMS.txt` 同时覆盖桌面 ZIP 与插件 TGZ。
- 本机 `更新预设.cmd`、桌面版与 DSH 插件的供应商上限规则保持同一默认值 5 与同一 `0=不限制` 语义。

### 项目文档

- 新增 `AGENTS.md`：记录项目定位、文件地图、核心不变量、DSH 插件约定、常用命令、GitHub/Release/下载/更新约定、dsh-market 收录流程与“约定变更必须同步文档”的矩阵。
- README 新增 DSH 插件安装与使用说明、架构与验证更新；版本号升至 1.3.0。

### 验证

- Python 测试 42 项、DSH 插件 Node 测试 5 项全部通过；桌面前端生产构建通过；PyInstaller 便携运行时与插件 TGZ 通过 `--cli` 冒烟与 DSH 实际安装验证。

## v1.2.0 — 2026-12-22

### 预设只保留最便宜的 5 家供应商（默认开启）

- 新增统一的供应商数量规则 `policy.max_providers`：默认 `5`，表示只把真实成本最低的 5 家合格供应商写进预设的 `order / only`；`0` 表示不限制，正整数表示自定义数量（Console 允许 0–500）。
- 超出的合格供应商仍会出现在路由报告与价格对比页，并明确标记“合格但超出数量上限”，只是不写入预设。因此第 5 名之后的供应商互换名次或价格变化，不再触发预设更新。
- 从旧版“保留全部”迁移到 5 家上限视为策略迁移：下一次更新会立即生效，不受常规滞回、冷静期与每日写入次数限制；超过上限的合格供应商写入完整报告与结构化 JSON。
- OR Console 规则页新增“预设里的供应商数量”设置：可一键开启限制（默认 5 家）、输入自定义数量或关闭为不限制；保存前展示差异，仍只写入本地 `config.json`。
- 价格对比页与路由页同步展示数量上限、入选数量、合格总数和超限端点；写回确认弹窗展示实际写入端点数量与上限。
- 本机 `更新预设.cmd` / `update-preset.ps1` / `route-optimizer.py` 共用同一规则：默认只保留成本最低的 5 家，支持 `-MaxProviders N` / `--max-providers N` 临时覆盖（`0`=不限制）。
- 本机 `config.example.json` 与现有 `config.json` 均补充 `policy.max_providers: 5`。

### 验证

- 优化器与控制台共 41 项自动化测试全部通过，覆盖默认 5 家、旧长名单缩减与冷却绕过、尾部换位不更新、自定义 2 家、0 不限制、规则校验与凭据保留、价格页上限标记。
- 前端 `tsc --noEmit` + Vite 生产构建通过。

## v1.1.0 — 2026-12-21

### 自动测算，打开就有结论

- 启动应用时自动刷新汇率、行情与用量，并自动运行一次只读路由试算；已有结果先立即展示，再在后台更新。
- “刷新”按钮和窗口内定时刷新也会自动带上试算。只读取 OpenRouter 与本地数据，不调用模型、不消耗 Token、不写回预设。
- 路由页默认不再出现醒目的“开始试算”：首次自动计算时显示进度，失败时才提供轻量的“重试自动测算”。只有确实需要写回时才显示确认按钮。
- 设置页的自动刷新间隔现在真正用于刷新行情、账单并静默重算。

### 原创品牌 Logo

- 新原创 OR 字母标：深蓝圆角底、橙色轨道与冰白字母，包含 SVG 矢量源、PNG、多尺寸 ICO 与 favicon。
- 替换侧栏、启动页、关于页与更新页的旧图标；Windows EXE 与 pywebview 窗口使用新图标，不再显示打包器默认图标。
- README 与公开截图同步更新为使用合成演示数据的 v1.1.0 画面。

### 修复

- 在自定义 `OR_CONSOLE_HOME`（含数据目录与资源目录分离）下正确找到优化器。
- 总览供应商圆环包含“其他供应商”，圆心金额与总支出保持一致。

## v1.0.1 — 2026-12-21

修复首发包中应用内“下载更新”的两处问题：

- 本地任务接口现在允许 `download-update` 类型，设置页的下载按钮可正常创建后台任务；
- 下载进度回调改为字符串进度签名，不再因参数数量不匹配而失败。

修复后已从公开 Release 实际下载便携包，并由 `SHA256SUMS.txt` 验证一致。其余功能与 v1.0.0 相同。

## v1.0.0 — 2026-12-21

首个公开版本：把 OpenRouter 预设巡检与路由优化升级为 Windows 本地桌面控制台。

### 新增

- CC Switch 风格桌面界面：总览、用量统计、价格对比、路由与预设、变动记录、API Key、规则、更新与设置。
- USD / CNY 顶栏滑块：所有金额可一键切换，CNY 按实时汇率折算并显示来源与时间；USD 保持为唯一计算源。
- 管理 Key 与调用 Key 分离：
  - 管理 Key 存入 Windows 凭据管理器，只由受限的管理客户端使用；
  - 调用 Key 只同步名称、稳定指纹、状态与本地别名，不接收也不保存明文；
  - 默认查看全部可见 Key，可追踪某把调用 Key 后单独分析。
- SQLite 本地历史：持续积累用量日汇总、端点行情快照、路由试算、写回记录与本地任务。
- 价格对比页：按真实用量成本与挂牌单价两种视角，展示健康条件、严格低价准入和未入选原因；提供独立的用量结构模拟器。
- 路由页：推荐 / 当前顺序、滞回与冷静期原因、冷却和写回历史；更新预设前展示确认差异，并校验屏幕上的方案版本。
- 规则页：集中编辑价格带、节假日、提醒忽略标签、人工能力表与路由策略；校验后保存，不自动试算或写回。
- GitHub Releases：应用内检查更新、查看版本说明、下载 Windows 便携包；有校验清单时自动验证 SHA-256。
- 浅色 / 深色 / 跟随系统主题。
- 结构化路由输出与跨进程操作锁；本机 HTTP 服务绑定回环地址并要求随机会话令牌。

### 兼容与质量

- 保留原命令行脚本、Markdown 报告、提醒与计划任务入口。
- 原有 22 项优化器回归全部通过，新增 10 项控制台安全与功能测试。
- 使用真实账号完成了只读刷新、真实成本分析、逐页浏览器交互与 CNY / 单 Key 分析验证。
- 从干净的便携目录启动 PyInstaller 构建，自动完成首次行情与账单同步。

### 已知限制

- 首次运行只能回填 OpenRouter 仍可提供的时间范围；历史价格从启用后开始积累。
- 官网费用与折算 CNY 可能存在定价口径差异；估算值不替代实际账单。
