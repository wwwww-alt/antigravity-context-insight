# 更新日志（Changelog）

本项目遵循语义化版本规范（Semantic Versioning）。

## [v1.2.1] - 2026-12-05

### ✨ 新增功能
- **编队（Fleet）统一识别外部派单执行器（DSH / Codex）与 Swarm**：
  - `analytics.py` 新增解析经由 `antigravity-codex-monitor` 派发的 `open_codex_monitor`、`continue_monitor_dispatch`、`reply_to_monitor_question`（兼容 compact `transcript.jsonl` 中带 `<truncated>` 的截断 JSON 参数）以及 `swarm`（`action: "add"`）调用。
  - 自动关联会话目录内的 `monitor-result-*.json` / `monitor-result-*-full.md` 回执（已清理的历史回执自动回退从日志内联读取中还原），并读取本地 `~/.dsh/storages/session_projcache` 获取 DSH 原生会话的精确 Token 总量、缓存命中率与步数；同一原生会话的多轮续派自动合并去重。
  - 编队成员卡片新增外部执行器状态徽标（`已完成 / 失败 / 执行中`）、缓存命中率与 **「查看回执/报告 →」** 侧栏直开按钮；跨 Agent 协作时间线的类型筛选胶囊（`派生 / 发送指令 / 子Agent回报 / Host 校验`）补齐实时计数。

---

## [v1.2.0] - 2026-12-05

> 对标 `bowenliang123/dsh-context` v0.84–v0.90.1 的核心体验演进，全面升级上下文时间线、浏览器、文件/命令面板与底层性能。

### ✨ 新增功能
- **上下文时间线（Context Timeline）全面升级**：
  - **里程碑旗标带（Milestone Flag Band）**：柱顶新增带虚线旗杆与独立计数的事件旗标，覆盖 `✂ 压缩`、`⇄ 切模型`、`🧩 加载 Skill`、`🤖 派生子Agent/派单`、`✅ update_steps 任务清单`、`❓ ask_question 提问`、`⚠ 步骤错误`，并自动标注整场会话的 **⏱ 最长耗时步** 与 **📈 最大上下文增长步**，点击旗标直跳该步。
  - **右轴三选一叠加折线**：工具栏新增指标曲线切换（**缓存命中率 % / 单步耗时 s / 输出吞吐 tok/s**），吞吐估算自动过滤 `>1000 tok/s` 短步缓冲毛刺。
  - **总览（Overview）连续色带与滚轮缩放**：支持一键将长会话压缩至面板宽度的连续堆叠面积色带，滚轮以光标为中心 `1×–20×` 横向缩放、`Shift+滚轮` 平移、`×N` 一键复原，点击图例或色带可高亮单一上下文分类。
  - **可点击步骤摘要**：步骤摘要顶部新增耗时（`⏱`）与吞吐（`⚡`）胶囊，`User / In / Resp` 三行支持直接点击跳转并展开上下文浏览器中的对应条目。
- **上下文浏览器（Context Browser）增强**：
  - **步骤联动 + `Δ 仅本步增量` 模式**：点击时间线任意柱子后，可筛选「截至该步」或「仅该步新增（Delta）」条目，顶部展示 **`+N 项`、`+Nk tok`、`-Nk tok`** 增删差异徽标。
  - **`🧬 DNA` 平铺视图**：按模型实际读取顺序绘制顶部 DNA 比例色带，下方按倒排列表展示 `#序号`、类别淡底纹与 Token 占比。
  - **正文体验升级**：助手子筛选器（`Thinking / Tools / Answer`）带实时计数；展开正文支持 **Raw / Markdown** 切换与行数显示；新增「加载更多 / 展开全部」分页控件与后端 `app_get_browser_item` 按需拉取，避免长会话硬截断。
- **文件活动（File Activity）行增删与操作轨迹**：
  - 通过 `difflib` 解析 `edit_file` / `write_file` 参数，计算每文件及每次编辑的 **`+新增 / -删除` 行数**；点击文件行可展开完整操作步骤并一键跳转到对应工具结果。
- **命令执行（Command Execution）意图优先排版与 KPI 筛选**：
  - 顶部新增 4 张 **可点击汇总 KPI 卡片**（总命令数与累计耗时 / 成功 / 失败 / 后台任务）；折叠行改为上排高亮 Agent 意图摘要（`toolSummary`）、下排展示命令行本体，展开后可一键定位到上下文浏览器。

### 🐛 修复与性能优化
- **补全 `SYSTEM_SDK` 消息捕获**：修复原有解析仅匹配 `source == "SYSTEM"` 导致 `SYSTEM_SDK`（Hook / SDK 注入）上下文漏算的问题。
- **磁盘摘要缓存**：新增 `.cache/insights_summary_v3.json` 轻量摘要缓存（按 `mtime_ns` 与 `size` 校验失效），跨会话洞察支持扫描最近 160 个会话且热读毫秒级响应；同步透传 `hostToday` 对齐本地自然日。
- **消除重绘滚动跳动 + 偏好持久化**：每次局部交互自动保存并恢复主滚动区与时间线滚动位置；常用粒度、模式、曲线、DNA 视图与洞察时间范围自动保存至 `localStorage`。

---

## [v1.1.1] - 2026-12-04

### 🐛 修复与优化
- **会话标题与绑定项目名对齐 Antigravity 左侧栏**：
  - 后端 `analytics.py` 新增对 Antigravity 本地只读数据库 `~/.gemini/antigravity/conversation_summaries.db` 与 `~/.gemini/config/projects/*.json` 的直接解析（5 秒 TTL 轻量缓存，SQLite 只读 URI 模式不锁库），修复 MCP 环境下因缺少 Language Server 凭据导致所有会话回退显示首条提示词与「未绑定项目」的问题。
  - 完整还原用户在 Antigravity 左侧栏看到的官方会话标题（含手动重命名后的标题）以及真实所属项目名（优先按 `project_id` 映射项目名称，回退解析 `workspace_uris`），同步生效于「洞察」统计表、项目筛选胶囊、「上下文」会话切换器与「编队」视图。
  - 保留原有 Language Server（`GetAllCascadeTrajectories`）数据合并逻辑作为实时补充，兼顾离线/MCP 场景与实时状态。

---

## [v1.1.0] - 2026-11-27

### ✨ 新增功能
- **表格式「按会话与项目统计」视图**：在「洞察（Insights）」页以清晰的数据表格替代原有卡片网格，完整呈现：
  - **会话 / 项目**：对接 Antigravity 本地 Language Server 自动读取官方会话标题与绑定项目名，同名项目合并大小写并折叠 `/tmp`；父会话显示 `含 N 个子 Agent` 徽章并支持点击 `▸ / ▾` 就地展开子 Agent 轨迹行。
  - **主力模型 & 场景**：自动格式化可读模型名称（如 `Gemini 4 Neon (High)`），并根据工具调用、多 Agent 协作与文件编辑特征自动标注场景（`工具执行轮次`、`多 Agent 协作`、`代码编写与编辑`、`长上下文分析`、`对话与问答`）。
  - **调用 & 消耗与构成**：统计合并子 Agent 后的模型调用次数，并在总消耗下方渲染三色构成条（未缓存输入 / 缓存读取 / 输出，悬停展示精确拆分）。
  - **缓存命中**：精确显示缓存命中率，`＜80%` 自动高亮预警。
  - **Gemini 额度消耗百分比**：在会话与项目表新增 `Gemini 额度` 列（带微型进度条与当前 5h 窗口活跃绿点），并在顶部 KPI 栏实时接入 `GetUserStatus` 的 **Gemini 5h 实时已用/剩余额度与重置倒计时**，结合加权等效 Token 校准单会话额度消耗占比。
  - **最近活跃**：采用友好相对时间格式（`今天 HH:MM`、`昨天 HH:MM`、`MM-DD HH:MM`）。
- **会话明细 / 项目汇总双视图与项目胶囊筛选**：支持在「会话明细」与「项目汇总」之间一键切换，点击项目行可下钻至该项目全部会话；顶部提供 `全部项目` 及各绑定项目胶囊快速筛选。
- **9 维度排序下拉框**：新增排序选择器，支持按 **总 Tokens / 加权等效 / 未缓存输入 / 输出 Tokens / 调用次数 / 低缓存命中优先 / Gemini 额度消耗 / 最近活跃 / 窗口峰值** 排序，且切换「加权等效 / 未缓存输入 / 输出 Tokens」时消耗列同步突出显示对应主指标。
- **低缓存预警筛选**：新增 `仅低缓存预警 (<80%)` 复选框（实时标注命中条数），一键定位缓存命中率偏低的异常会话。

### 🔧 优化
- 后端 `analytics.py` 增加对本地 Antigravity Language Server（`GetAllCascadeTrajectories` / `GetUserStatus`）的 15 秒轻量缓存与优雅降级机制，离线或未注入 LS 环境变量时仍可完整解析本地 `transcript.jsonl`。

---

## [v1.0.0] - 2026-11-26

### 🎉 首次发布
- 基于 **Google Antigravity** MCP App（SEP-1865）规范独立实现上下文洞察与多 Agent 编队分析插件（灵感致敬 [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context)）。
- 提供三大核心视图：**📊 上下文（Context）**、**🚢 编队（Fleet）**、**🗂️ 洞察（Insights）**。
- 支持右侧辅助栏 `+` 菜单、左侧全局导航栏与 **`/context`** 快捷指令三种原生入口。
- 预置单文件打包 UI（`ui/app.html`）与 Windows / macOS / Linux 一键安装脚本（`install.ps1` / `install.sh`）。
