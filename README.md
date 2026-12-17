<p align="center">
  <img src="docs/screenshots/01-hero-banner.png" alt="Antigravity Context Insight 功能总览" width="100%" />
</p>

<h1 align="center">Antigravity Context Insight</h1>

<p align="center">
  <strong>Google Antigravity 上下文透视、实时 5h 额度差分记账与多 Agent 编队协作插件（MCP App · SEP-1865）</strong>
</p>

> **原作者致谢与参考声明**：本项目的设计理念、视图划分（上下文 / 编队 / 洞察）与核心分析维度深度参考并致敬了 [@bowenliang123](https://github.com/bowenliang123) 开发的 DeepSeek Harness 官方推荐插件 [**bowenliang123/dsh-context**](https://github.com/bowenliang123/dsh-context)（Apache-2.0）。本项目面向 **Google Antigravity** 平台基于 Python MCP Server、生命周期 Hooks 与 `@modelcontextprotocol/ext-apps` 独立重新实现，直接解析 Antigravity 原生 `transcript.jsonl` 日志、本地协作回执与 `GetUserStatus` / 官方 `agy usage --json` 实时配额。

---

## 界面与功能预览

### 1. 📊 上下文（Context）— 可点击组成条、悬停统计预览、时间线旗标与结构化步骤卡

锚定服务商真实上报的 `input_tokens`、`cache_read_tokens` 与 `output_tokens`，以可点击 6 色堆叠条展示当前上下文窗口组成（点击色条直达浏览器对应分类，点击图例高亮时间线）：

- **活动统计悬停预览栏**：组成卡底部聚合「工具 / 命令 / 技能 / 文件 / 子 Agent」统计胶囊，悬停或键盘聚焦即可预览 Top 5 工具占比条、橙色技能清单与子 Agent 运行态，点击直达对应子面板。
- **上下文时间线（Context Timeline）**：全中文控制栏支持 **按步 / 按轮** 粒度、**总量 / 增量 ± / 总览** 视图（总览色带支持 `1×–20×` 滚轮缩放与 `Shift+滚轮` 平移）；柱顶配备 **里程碑旗标带**（`✂ 压缩`、`⇄ 切模型`、`🧩 Skill`、`🤖 子Agent/派单`、`✅ 任务清单`、`❓ 提问`、`⚠ 错误` 及 **⏱ 最长耗时** / **📈 最大增长** 极值）；右轴采用统一自绘下拉器三选一叠加 **缓存命中率 % / 步骤耗时 s / 输出速度 (tok/s)**（规范区分 `0%` 未命中与未上报路由）。
- **四段式步骤摘要 & 增量 DNA 浏览器**：固定步骤后清晰拆分 **`Δ 分类`**（含压缩缩减负值）、**User**（仅每轮首步展示）、**In**（可点击 Skill/工具胶囊）、**Think**、**Resp**、**Calls**（`工具名 › 参数摘要`）；下方浏览器支持 **`Δ 仅本步增量`**、**`🧬 DNA` 平铺视图**、**全文搜索高亮与命中计数**、**一键复制**、**Raw / Markdown** 切换及带错误重试的按需加载。

![上下文时间线旗标、缓存曲线与四段式步骤摘要](docs/screenshots/02-context-dashboard-light.png)

### 2. 📈 幂指数堆叠增量柱（增量 ±）与独立浮动步骤提示卡

- `增量 ±` 模式正柱按分类堆叠并采用幂指数缩放（`x^0.55`），让几百 Token 的用户消息或 Skill 注入在数万 Token 工具结果旁依旧清晰可见；悬停柱子弹出 284px 独立浮动提示卡（不触发整页重绘），完整列出该步正负分类增量与思考/回复/工具调用摘要：

![幂指数堆叠增量柱与独立浮动步骤提示卡](docs/screenshots/06-delta-hover-and-stat-preview.png)

### 3. 🖥️ 文件行增删追踪 & 意图优先命令面板

- **文件活动（File Activity）**：自动计算每次 `edit_file` / `write_file` 的 **`+新增 / -删除` 行数变化**，支持点击文件名在 Antigravity 侧栏直接预览源码，或点击行展开完整操作轨迹并直跳对应工具结果。
- **命令执行（Command Execution）**：顶部 4 张 **可点击汇总 KPI 卡片**（总命令数与累计耗时 / 成功 / 失败 / 后台任务）一键反选过滤；折叠行采用 **意图优先双行排版**（上排高亮 Agent 填写的 `toolSummary` 意图说明、下排展示命令行本体），展开后支持查看完整输出并一键定位到上下文浏览器。

![意图优先命令执行面板与可点击 KPI](docs/screenshots/05-files-commands-light.png)

### 4. 🚢 编队（Fleet）— 脉冲泳道、当前会话高亮与 DSH / Codex / Swarm 统一协作网络（深色主题）

自动跟随 Antigravity 明暗主题；统一汇聚 **主 Agent**、Antigravity 内置子 Agent（`browser`、`research`、`image-generator` 等）、通过 `antigravity-codex-monitor` 派发的外部 **DSH / Codex** 执行器以及 **Swarm** 成员：

- 当前查看成员高亮展示 `当前查看` 徽标与 `返回上下文 →` 快捷按钮；外部执行器自动关联本地 Monitor 回执与 DSH 原生会话统计（`session_projcache`），支持一键 **「查看回执/报告 →」**。
- 新增 **⚡ 编队脉冲泳道（Fleet Pulse Lanes）**：横向按时间轴绘制各成员的 `派生 / 指令 / 回报 / 校验` 脉冲点，点击泳道空白处切换筛选该成员，点击脉冲点展开并定位具体协作正文。

![多 Agent 编队、脉冲泳道与 DSH / Codex 外部派单协作](docs/screenshots/07-fleet-pulse-lanes-dark.png)

### 5. 🗂️ 洞察（Insights）— 实时 5h 额度差分记账、双配额桶与自学习权重校准

一键汇总本机历史 Antigravity 会话（磁盘摘要缓存毫秒级热加载），提供 `今天 / 近 7 天 / 近 30 天 / 全部` 视图、**5h 实时额度 KPI**（同时展示 **Gemini** 与 **Claude** 双配额桶剩余比例、重置倒计时与回归拟合 `R²` 状态）以及表格式 **「按会话与项目统计」**：

- **实时差分记账 + 自学习校准**：通过无窗口非阻塞事件 Hook（`PreInvocation` / `Stop`，支持 LS 环回与官方 `agy usage --json` CLI 双通道回退及磁盘热缓存）采集 8 位精度 `remainingFraction` 差分，单会话 100% 精准归账、外部空闲消耗隔离不串账；记账前历史会话采用持久化多窗口中位数与 NNLS 回归权重估算。
- **诚实口径标识**：额度列用 **🟢 实心绿点（精确到 `0.01%`）** 标注实时差分实测值、**◐ 半点（`~`）** 标注部分实测混合值、**`≈`** 标注历史校准估算值；Claude 会话自动展示紫色 `Claude` 徽章与进度条。

![跨会话全局洞察、实时 5h 额度差分记账与双配额桶](docs/screenshots/04-insights-overview.png)

> 完整版本演进请查看 **[更新日志（CHANGELOG.md）](CHANGELOG.md)**。

---

## 核心特性

- **三种原生入口**：
  - 右侧辅助栏 `+` 菜单 → **Context Insight**（在聊天旁实时查看）
  - 左侧全局导航栏 → **Context Insight**（全页大屏模式）
  - 聊天输入框键入 **`/context`** 快捷指令直接唤起
- **零侵入、本地直读与实时差分账本**：直接读取 `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`，配合轻量磁盘摘要缓存（`.cache/insights_summary_v4.json`）与本地差分记账账本（`.cache/quota_ledger.jsonl`），数据全程留在本地、零外发。
- **丝滑交互体验**：统一自绘 Popover 下拉器与独立 body 级浮层，刷新与悬停零闪烁、零滚动跳动；常用粒度、模式、指标曲线、DNA 视图与时间范围自动持久化。
- **文件活动侧栏联动**：点击任意文件名或外部执行器「查看回执/报告 →」，直接通过 Antigravity `toggle-aux-pane` 在侧栏打开预览。
- **零前端构建依赖**：仓库已内置打包好的单文件 [ui/app.html](ui/app.html)，安装只需 Python 3.10+（或 `uv`）。

---

## 一键安装 / 升级

### Windows (PowerShell)

```powershell
git clone https://github.com/wwwww-alt/antigravity-context-insight.git
cd antigravity-context-insight
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

### macOS / Linux

```bash
git clone https://github.com/wwwww-alt/antigravity-context-insight.git
cd antigravity-context-insight
chmod +x ./install.sh && ./install.sh
```

安装脚本会自动：
1. 将插件文件（含 `quota_ledger.py` 与 `quota_hook.py`）复制到 `~/.gemini/config/plugins/agy-context/`（并在 Windows 上自动将 `skills/context/SKILL.md` 规范为 LF 换行符以确保 `/context` 生效）；
2. 创建独立 Python 虚拟环境 `.venv` 并安装 `requirements.txt`（`mcp>=2.0.0`、`pyyaml>=6.0`）；
3. 生成使用本机绝对路径的 `mcp_config.json` 与非阻塞 5h 额度记账配置 `hooks.json`。

安装或升级完成后，建议在 Antigravity 的 Customizations / Plugins 页面重新加载一次 `agy-context`（或重载窗口），使最新后端与事件 Hook 立即生效。

## 重新构建前端 UI（开发用）

仅在修改 `ui/src/app.ts` 时需要：

```bash
cd ui
pnpm install   # 或 npm install
pnpm run build # 生成单文件 ui/app.html
```

## 目录结构

```text
antigravity-context-insight/
├── plugin.json                # Antigravity 插件清单
├── mcp_config.json.example    # MCP 服务配置示例（安装脚本自动生成 mcp_config.json）
├── hooks.json.example         # 5h 额度差分记账 Hook 配置示例（安装脚本自动生成 hooks.json）
├── analytics.py               # transcript.jsonl、Monitor 回执与 DSH 统计聚合引擎
├── quota_ledger.py            # 实时 5h 额度差分记账、双配额桶与 NNLS 自学习校准引擎
├── quota_hook.py              # 非阻塞 PreInvocation / Stop 生命周期采样 Hook
├── server.py                  # Python MCP App 服务端（含按需条目拉取）
├── requirements.txt           # Python 依赖
├── assets/logo.svg            # 插件图标
├── docs/screenshots/          # 界面与功能展示图（均基于模拟数据渲染）
├── skills/context/SKILL.md    # /context 快捷指令配套 Skill
├── ui/
│   ├── app.html               # 预编译单文件 HTML（含 @modelcontextprotocol/ext-apps）
│   ├── src/app.ts             # UI 源码
│   ├── build.mjs              # esbuild 打包脚本
│   └── package.json
├── install.ps1                # Windows 一键安装脚本
└── install.sh                 # macOS / Linux 一键安装脚本
```

## 原作者声明与致谢（Acknowledgements）

- 本插件深受 DeepSeek Harness 官方推荐上下文洞察插件 [**dsh-context**](https://github.com/bowenliang123/dsh-context)（作者：[@bowenliang123](https://github.com/bowenliang123)，许可证：Apache-2.0）启发，在其「上下文组成条、活动统计悬停预览、时间线里程碑旗标与幂指数 Delta 柱、步骤悬浮卡、总览色带缩放、DNA 与 Delta 增量浏览器、意图优先命令面板、多 Agent 编队（Fleet）脉冲泳道、跨会话洞察以及 `/context` 快捷入口」等优秀产品设计基础上，针对 **Google Antigravity** 的日志格式、生命周期 Hooks 与 MCP App 架构完成了独立适配与实现。
- 本项目与原项目相互独立，未直接拷贝原项目源代码；所有原始设计创意与功能灵感均归功于原作者 [@bowenliang123](https://github.com/bowenliang123) 及 `dsh-context` 社区，如果你使用 DeepSeek Harness，强烈推荐前往原仓库 [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context) 点亮 ⭐。
