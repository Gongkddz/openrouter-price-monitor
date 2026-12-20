# Third-party notices

OR Console 原创代码以 MIT 许可发布（见 [LICENSE](LICENSE)）。下面列出主要第三方组件；其版权与许可归各自作者，具体条款以各项目随附的 LICENSE 为准。完整传递依赖清单可在隔离环境的 `pip freeze` / `npm ls` 中查看。

| 组件 | 版本（验证构建） | 许可 | 用途 |
|---|---|---|---|
| React / React DOM | 19.3.1 | MIT | 界面组件 |
| Vite | 6.4.6 | MIT | 前端构建 |
| TypeScript | 5.9.3 | Apache-2.0 | 类型检查 |
| Apache ECharts | 5.6.0 | Apache-2.0 | 数据可视化 |
| Lucide React | 0.468.0 | ISC | 图标 |
| FastAPI | 0.168.3 | MIT | 本机控制 API |
| Uvicorn | 0.58.0 | BSD-3-Clause | 本地 ASGI 服务 |
| Starlette | 1.11.2 | BSD-3-Clause | FastAPI 依赖 |
| Pydantic | 2.14.4 | MIT | 请求模型 |
| pywebview | 6.2.1 | BSD-3-Clause | 桌面窗口 |
| pythonnet | 3.2.1 | MIT | Windows WebView2 桥接 |
| keyring | 25.7.0 | MIT | Windows 凭据管理器 |
| PyInstaller | 6.22.3 | GPL-2.0-or-later with bootloader exception | 便携包构建；不改变原创代码许可 |

上游项目：

- [farion1231/cc-switch](https://github.com/farion1231/cc-switch)：界面组织方式的灵感来源；未复制其源码或品牌资源。
- [OpenRouter API / Analytics](https://openrouter.ai/docs)：行情、预设与用量接口。
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/)：Windows 上的内嵌网页运行时。

本项目和上述第三方均不因名称出现而构成官方关联、赞助或背书。
