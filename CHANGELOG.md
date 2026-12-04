# 更新日志（Changelog）

本项目遵循语义化版本规范（Semantic Versioning）。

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
