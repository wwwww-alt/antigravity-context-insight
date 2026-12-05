<p align="center">
  <img src="docs/screenshots/01-hero-banner.png" alt="Antigravity Context Insight 功能总览" width="100%" />
</p>

<h1 align="center">Antigravity Context Insight</h1>

<p align="center">
  <strong>Google Antigravity 上下文透视、Token 演进分析与多 Agent 编队协作插件（MCP App · SEP-1865）</strong>
</p>

> **原作者致谢与参考声明**：本项目的设计理念、视图划分（上下文 / 编队 / 洞察）与核心分析维度深度参考并致敬了 [@bowenliang123](https://github.com/bowenliang123) 开发的 DeepSeek Harness 官方推荐插件 [**bowenliang123/dsh-context**](https://github.com/bowenliang123/dsh-context)（Apache-2.0）。本项目面向 **Google Antigravity** 平台基于 Python MCP Server 与 `@modelcontextprotocol/ext-apps` 独立重新实现，直接解析 Antigravity 原生 `transcript.jsonl` 日志与本地协作回执。

---

## 界面与功能预览

### 1. 📊 上下文（Context）— 时间线里程碑旗标、指标曲线与 DNA 增量浏览器

锚定服务商真实上报的 `input_tokens`、`cache_read_tokens` 与 `output_tokens`，以 6 色堆叠条展示当前上下文窗口组成（点击图例即可高亮单一分类）：

- **上下文时间线（Context Timeline）**：支持 **Step / Turn** 粒度、**Total / Delta ±** 模式、**总览（Overview）连续色带**（滚轮以光标为中心 `1×–20×` 横向缩放、`Shift+滚轮` 平移、`×N` 一键复原）；柱顶配备 **里程碑旗标带**（`✂ 压缩`、`⇄ 切模型`、`🧩 Skill`、`🤖 子Agent/派单`、`✅ 任务清单`、`❓ 提问`、`⚠ 错误`，以及自动标注的 **⏱ 最长耗时** / **📈 最大增长** 极值）；右轴可三选一叠加 **缓存命中率 % / 单步耗时 s / 输出吞吐 tok/s** 折线。
- **可点击步骤摘要 & 增量 DNA 浏览器**：固定任意步骤后展示耗时、吞吐与 `User / In / Resp` 三行摘要（点击直跳并展开对应条目）；下方浏览器支持与时间线联动的 **`Δ 仅本步增量`** 模式、**`+N 项 / +Nk / -Nk tok`** 增删徽标、**`🧬 DNA` 顺序色带平铺视图**、助手类型实时计数（`Thinking / Tools / Answer`）、**Raw / Markdown** 切换以及「加载更多」按需拉取，告别历史截断。

![上下文时间线旗标、缓存曲线与 DNA 增量浏览器](docs/screenshots/02-context-dashboard-light.png)

### 2. 🖥️ 文件行增删追踪 & 意图优先命令面板

- **文件活动（File Activity）**：自动计算每次 `edit_file` / `write_file` 的 **`+新增 / -删除` 行数变化**，支持点击文件名在 Antigravity 侧栏直接预览源码，或点击行展开完整操作轨迹并直跳对应工具结果。
- **命令执行（Command Execution）**：顶部 4 张 **可点击汇总 KPI 卡片**（总命令数与累计耗时 / 成功 / 失败 / 后台任务）一键反选过滤；折叠行采用 **意图优先双行排版**（上排高亮 Agent 填写的 `toolSummary` 意图说明、下排展示命令行本体），展开后支持查看完整输出并一键定位到上下文浏览器。

![意图优先命令执行面板与可点击 KPI](docs/screenshots/05-files-commands-light.png)

### 3. 🚢 编队（Fleet）— 原生子 Agent 与 DSH / Codex / Swarm 统一协作网络（深色主题）

自动跟随 Antigravity 明暗主题；统一汇聚 **主 Agent**、Antigravity 内置子 Agent（`browser`、`research`、`image-generator` 等）、通过 `antigravity-codex-monitor` 派发的外部 **DSH / Codex** 执行器以及 **Swarm** 成员：

- 自动读取本地 Monitor 回执（`monitor-result-*.json` / `-full.md`）与 DSH 原生会话统计（`session_projcache`），在编队卡片直接展示外部执行器的模型、状态徽标（已完成 / 失败 / 执行中）、精确 Token 与缓存命中率（同一原生会话多轮续派自动去重汇总），并支持一键 **「查看回执/报告 →」**。
- 下方 **跨 Agent 协作时间线与事件检查** 带各类事件计数（`派生 / 发送指令 / 子Agent回报 / Host 校验`），点击任意记录即可展开完整派发 Prompt、失败原因或最终交付报告。

![多 Agent 编队与 DSH / Codex 外部派单协作](docs/screenshots/03-fleet-dark.png)

### 4. 🗂️ 洞察（Insights）— 按会话与项目统计、Gemini 额度、7 天趋势与 8 周热力图

一键汇总本机历史 Antigravity 会话（支持磁盘摘要缓存与主机本地日锚定，热加载毫秒级响应），提供 `今天 / 近 7 天 / 近 30 天 / 全部` KPI 指标（含实时 **Gemini 5h 已用/剩余额度与重置倒计时**）、**表格式「按会话与项目统计」**（支持 `会话明细 | 项目汇总` 切换、对齐 Antigravity 左侧栏真实标题与项目名、父会话就地展开子 Agent 轨迹、三色消耗构成条、缓存命中率、**Gemini 额度消耗百分比**、9 维排序下拉框与 `仅低缓存预警 (<80%)` 一键过滤），以及近 7 天用量趋势、近 8 周活动热力图与热门工具 / Skill / 终端程序排行：

![跨会话全局洞察、会话项目统计表与 Gemini 额度](docs/screenshots/04-insights-overview.png)

> 完整版本演进请查看 **[更新日志（CHANGELOG.md）](CHANGELOG.md)**。

---

## 核心特性

- **三种原生入口**：
  - 右侧辅助栏 `+` 菜单 → **Context Insight**（在聊天旁实时查看）
  - 左侧全局导航栏 → **Context Insight**（全页大屏模式）
  - 聊天输入框键入 **`/context`** 快捷指令直接唤起
- **零侵入、本地直读与磁盘摘要缓存**：直接读取 `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`（完整覆盖 `SYSTEM` 与 `SYSTEM_SDK` 注入消息），配合轻量磁盘摘要缓存（`.cache/insights_summary_v3.json`）与按需拉取机制（`app_get_browser_item`），数据全程留在本地、零外发。
- **丝滑交互体验**：刷新与筛选自动保持主滚动区与时间线横向滚动位置，不再跳回顶部；常用粒度、模式、指标曲线、DNA 视图与时间范围自动通过 `localStorage` 持久化。
- **文件活动侧栏联动**：在「文件活动」列表点击任意文件名，或点击外部 DSH/Codex 卡片的「查看回执/报告 →」，即可通过 Antigravity `toggle-aux-pane` 在侧栏打开源文件预览。
- **零前端构建依赖**：仓库已内置打包好的单文件 [ui/app.html](ui/app.html)，安装只需 Python 3.10+（或 `uv`）。

---

## 一键安装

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
1. 将插件文件复制到 `~/.gemini/config/plugins/agy-context/`（并在 Windows 上自动将 `skills/context/SKILL.md` 规范为 LF 换行符以确保 `/context` 生效）；
2. 创建独立 Python 虚拟环境 `.venv` 并安装 `requirements.txt`（`mcp>=2.0.0`、`pyyaml>=6.0`）；
3. 生成使用本机绝对路径的 `mcp_config.json`。

安装完成后 Antigravity 会自动发现插件（更新已有安装后，建议在 Customizations / Plugins 页面重新加载一次 `agy-context` MCP Server 以生效最新后端）。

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
├── analytics.py               # transcript.jsonl、Monitor 回执与 DSH 统计聚合引擎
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

- 本插件深受 DeepSeek Harness 官方推荐上下文洞察插件 [**dsh-context**](https://github.com/bowenliang123/dsh-context)（作者：[@bowenliang123](https://github.com/bowenliang123)，许可证：Apache-2.0）启发，在其「上下文组成条、时间线里程碑旗标与指标曲线、总览色带缩放、DNA 与 Delta 增量浏览器、意图优先命令面板、多 Agent 编队（Fleet）协作视图、跨会话洞察以及 `/context` 快捷入口」等优秀产品设计基础上，针对 **Google Antigravity** 的日志格式与 MCP App 架构完成了独立适配与实现。
- 本项目与原项目相互独立，未直接拷贝原项目源代码；所有原始设计创意与功能灵感均归功于原作者 [@bowenliang123](https://github.com/bowenliang123) 及 `dsh-context` 社区，如果你使用 DeepSeek Harness，强烈推荐前往原仓库 [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context) 点亮 ⭐。
