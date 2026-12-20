# Contributing

欢迎提交与计算正确性、Windows 桌面体验、可访问性和凭据边界相关的改进。

## 开发

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd desktop
npm ci
npm run build
cd ..
.\.venv\Scripts\python.exe console_entry.py
```

需要在本机调试时，可使用 `OR_CONSOLE_HOME` 指向单独的演示目录，避免把真实账单与配置混进开发环境。不要把真实凭据、账单导出、`state/` 或 `config.json` 加入提交。

## 改动原则

- 路由优先级、健康门槛、滞回或写回策略发生变化时，先更新同口径测试与说明；
- 不新增接收或使用调用 Key 明文的入口；
- CNY 只是显示层，任何新计算都必须以 USD 为源，不能由四舍五入后的 CNY 反推；
- 修改前端时保留键盘可操作性与减少动态效果的系统偏好；
- 不把 `config.json`、状态数据库、构建产物或个人日志提交到源码树。

公开仓库按维护习惯不包含测试目录；本地测试可覆盖假 API、版本冲突、凭据解析与更新校验。提交 PR 时请描述你实际运行过的检查，不要声称未执行的验证。

## 提交信息

说明改了什么、为什么，以及与安全边界的关系。涉及界面的改动请附不含个人数据的演示截图。
