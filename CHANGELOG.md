# 更新日志（Changelog）

本项目遵循语义化版本规范（Semantic Versioning）。

## [v1.4.2] - 2026-12-20

> 修复 5h 额度差分记账在同窗口回弹时的误重置翻倍与吞步问题，补充 NNLS 输出权重合理性校验与退化回退，并修复多项并发、时区与混合模型分桶边界 Bug。

### 🐛 修复内容
- **单调低水位线 & 同窗口防误重置（`quota_ledger.py`）**：
  - 新增 `_is_window_reset()`：当 `resetTime` 仍处于同一 5h 窗口（允许 60 秒时钟偏差）时，不再因剩余额度接口轻微向上回弹误判为重置；仅在 `resetTime` 真正推进或满血回到 `100%` 时触发重置。
  - 在 `record_snapshot()` 中维护 `lowWaterFraction` / `lowWaterTs` 单调低水位线：延迟结算或短暂回弹（未跌破低水位线）时不记空账、不推进 `sessionCursors`，待下次净扣减时合并归因所有累积步数。
  - 新增 `repair_ledger_and_state()`：可自动清理历史同窗口误重置与回弹重复记录，按低水位线重算差值并重建 `sessionMeasured`。
- **NNLS 权重合理性校验与退化回退（`quota_ledger.py`）**：
  - `refit_calibration_from_ledger()` 新增约束校验（`cIn > 1e-4` 且 `cOut >= 0.5 × cIn`），拒绝共线样本把输出 Token 权重压成 `0.0` 的病态拟合；样本不足或拟合被拒时自动回退至 `fitted: false`、标准权重 `{in: 1.0, cache: 0.1, out: 4.0}` 与各 5h 窗口中位数基准。
- **短对话 `Stop` 采样与跨间隙扫描修复（`quota_ledger.py`）**：
  - 将 `Stop` 事件等待 `FETCH_LOCK_FILE` 超时从 `2.0s` 放宽至 `12.0s`（非 `Stop` 为 `0.25s`），避免撞上开场 `PreInvocation` CLI 抓取而丢失末轮采样。
  - 基于 `earliest_prev_dt` / `earliest_win_dt` 动态计算 `scan_age_s`（上限 `18000s`），解决超过 15 分钟后的延迟结算会话漏扫问题。
- **混合模型分桶 `0` 值串桶、UTC 时区统一与死代码清理（`analytics.py`）**：
  - `build_row()` 中 Gemini 分桶改用 `"geminiInputBilled" in st` 显式键判断，修复 `0` 值被 `or` 误回退到包含 Claude 的 `total*` 字段的问题。
  - `_parse_iso()` 对无时区字符串补齐 UTC，消除与带时区窗口边界比较时的 `TypeError`。
  - 移除已废弃未调用的 `_fetch_live_gemini_quota()`。
- **Windows 并发原子写文件重试与清理（`quota_ledger.py` + `analytics.py`）**：
  - 新增 `_atomic_replace_text()`：使用带进程/线程 ID 的唯一临时文件并在 `os.replace` 遇 `PermissionError` 时重试最多 5 次、失败清理 `.tmp`；账本 `>2.5 MB` 截断、账本修复重写及 `_save_summary_disk_cache()` 均改为安全原子替换。

---

## [v1.4.1] - 2026-12-18

> 为无 LS 环境变量环境补齐官方 `agy usage --json` CLI 额度采集通道与毫秒级异步热缓存，完善 UTC 统一差分归因口径，并彻底修复 Windows 下周期 Hook 弹出黑框的问题。

### ✨ 新增与增强（官方 CLI 双通道采集与异步热缓存）
- **官方 `agy usage --json` CLI 采集通道（`quota_ledger.py`）**：
  - 优先走本地 LS `GetUserStatus`，无 LS 环境变量时自动回退官方 `agy` CLI（JSON 到达即提前结束子进程，避免等待 CLI 退出耗时），并补充识别 `3p-`（Claude 桶）、`orchestrator`（Gemini 桶）与周配额字段。
- **毫秒级磁盘热缓存与异步刷新（`quota_ledger.py` + `analytics.py`）**：
  - 新增 `.cache/quota_live_cache.json` 实时磁盘缓存、跨进程单飞抓取锁 `.cache/.quota_fetch.lock` 及 `trigger_background_snapshot()` 后台刷新线程；`analytics.py` 打开洞察页时优先毫秒级热返回缓存并在缓存超过 `25s` 时异步刷新，消除页面阻塞。
- **UTC 统一时间边界与纯净样本口径**：
  - 升级差分记账时间边界为 UTC 统一比较：5h 窗口重置后仅归因新窗口内增量 Token，未追踪新会话仅归因上次快照后的增量，且仅在紧凑时间窗（`<= 1800s`）的单会话样本标记为纯净样本（`pure`）。
- **Hook 触发与防抖优化（`quota_hook.py`）**：
  - 移除 LS 环境变量前置限制使 CLI 环境也能正常记账；`Stop` 延迟 `0.35s` 等待最终响应落盘、非 `Stop` 增加 `15s` 冷却防抖，长任务采样间隔调整为每 12 步。

### 🐛 修复（Windows 静默后台 Hook）
- **消除 Windows 黑色控制台弹窗（`quota_hook.py`）**：
  - 修复 Windows 下每轮 `PreInvocation` / `Stop` 触发时频繁弹出纯黑 `.venv\Scripts\python.exe` 控制台窗口的问题：`_spawn_detached()` 优先改用同目录无控制台版 `pythonw.exe`，移除与 `CREATE_NO_WINDOW` 冲突的 `DETACHED_PROCESS (0x00000008)` 标志，仅保留 `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP` 并补充 `STARTUPINFO`（`SW_HIDE`）双保险。

---

## [v1.4.0] - 2026-12-15

> 彻底解决单会话 5h 额度反推不准与跳变问题：上线**零轮询事件 Hook 实时差分记账**、**双配额桶追踪（Gemini + Claude）**与**纯 Python 非负最小二乘（NNLS）自学习权重校准**，并同步完成时间线控件全面中文化。

### ✨ 新增功能
- **实时 5h 额度差分记账引擎（`quota_ledger.py` + `quota_hook.py`）**：
  - 直接读取 Antigravity 本地 Language Server（`GetUserStatus`）8 位高精度 `remainingFraction` 与 `resetTime`，同时追踪 **Gemini 桶**与 **Claude 桶**，持久化到本地 `.cache/quota_state.json` 与 `.cache/quota_ledger.jsonl`（带跨进程文件锁与原子落盘）。
  - 注册零轮询、非阻塞 Antigravity 生命周期 Hook（`PreInvocation` 仅在每轮首步及长任务每 10 步触发、`Stop` 在回合结束触发），通过分离后台子进程完成采样，主 Hook 约 30 ms 返回、绝不阻塞对话循环。
  - **精准归账规则**：单会话独跑时 100% 精准归账官方真实 `Δpct`；多会话并发时按极短时间窗口增量 Token 拆分；外部设备/后台空闲消耗隔离至 `unattributedPct` 不误扣当前会话；5h 窗口重置自动切新周期不串账。
- **自学习权重校准（持久化窗口中位数 + NNLS 回归拟合）**：
  - 放宽历史硬下限（`120k → 20k`）并持久化最近 12 个独立 5h 窗口的滑动中位数至 `.cache/quota_calibration.json`，彻底消除未连 LS 时跳回写死 `380k` 导致 3 倍跳变的问题。
  - 账本积累满 `>= 12` 笔纯净单会话样本后，自动通过纯 Python 三参数非负最小二乘（NNLS）拟合真实的 `(输入, 缓存, 输出) → Δpct` 扣减权重（`R² ≥ 0.65` 自动启用），反哺记账前历史会话的估算精度。
- **洞察页双配额桶 & 诚实口径标注**：
  - 顶部 KPI 卡片同步呈现 **Gemini** 与 **Claude** 5h 实时剩余额度、重置倒计时，以及账本采样数 / 回归拟合 $R^2$ 状态。
  - 统计表「5h 额度」列清晰区分三种来源：**🟢 实心绿点 + 两位小数（如 `14.32%`）** 代表官方实时差分实测、**◐ 半点 + `~`** 代表部分实测与历史估算混合、**`≈`** 代表记账前历史校准估算；Claude 会话自动展示紫色 `Claude` 徽章与紫色进度条。
- **时间线控制栏中文化**：
  - 将上下文时间线工具栏按钮 `Step / Turn` 更新为 **`按步 / 按轮`**，`Total / Delta ±` 更新为 **`总量 / 增量 ±`**。
- **一键安装脚本同步升级**：
  - `install.ps1` 与 `install.sh` 自动安装 `quota_ledger.py` / `quota_hook.py`，并按用户本机 `.venv` 路径自动生成 `hooks.json`；仓库新增可移植模板 `hooks.json.example`。

---

## [v1.3.0] - 2026-12-15

> 全面对标 `bowenliang123/dsh-context` `v0.91.0–v0.95.3` 的核心体验演进，重塑步骤悬浮详情卡、可点击组成条与悬停统计预览、幂指数堆叠 Delta 柱、统一自绘下拉器以及 Fleet 脉冲泳道。

### ✨ 新增功能
- **步骤摘要重构 & 独立 body 级浮动 Tooltip 卡**：
  - 后端 `analytics.py` 将步骤 `brief` 拆分为结构化字段：**User**（仅每轮第 1 步显示，避免同轮重复）、**In**（跳过开场白，直出橙色 `Skill` 标签 / 注入消息 / 工具结果与 `+N`，点击胶囊直跳浏览器）、**Think**、**Resp**、**Calls**（`工具名 › 参数摘要`）。
  - 新增 `categoryDeltas`（带正负号的各分类净增量），上下文压缩/回收步骤同时列出缩减分类，保证各项相加严格等于净 `deltaTokens`。
  - 悬停时间线柱子或总览色带时，在独立 body 浮层（`#hover-tip`）呈现 284px 详情卡，不触发整页 DOM 重绘与滚动跳动。
- **组成色条可点击直达 + 活动统计悬停预览栏**：
  - 「当前上下文组成」6 色条每个分段升级为可点击、可键盘聚焦按钮，点击直接跳到浏览器并按该分类过滤。
  - 组成卡底部新增「工具 / 命令 / 技能 / 文件 / 子 Agent」交互统计栏：悬停或键盘聚焦弹出 Top 5 占比条 / 橙色技能清单 / 子 Agent 运行态预览（指针移入卡片可停留并直接点击跳转，`Esc` 立即关闭），点击直达对应子面板。
- **Delta 柱状图幂指数缩放 + 分类堆叠**：
  - `Delta ±` 模式正柱按 `categoryDeltas` 分类堆叠，柱高与分段引入幂指数缩放（`x^0.55`），让几百 Token 的小额注入在数万 Token 工具结果旁依旧清晰可见，同时悬浮卡保持真实数值；柱体与组成色条统一虚线悬停描边。
- **上下文浏览器升级：全文搜索高亮 + 一键复制 + 加载/重试态**：
  - 搜索框扩展至已加载的完整正文、思考与参数，展开内容内自动高亮命中词并显示 `命中 N 处`。
  - 展开工具栏新增 **「📋 复制」** 按钮（带绿色 `✓ 已复制` / 红色 `✕ 复制失败` 态反馈）；按需拉取旧条目补齐加载中、折叠提示与失败 **「重试加载」** 按钮。
- **统一自绘 Popover 下拉器 + 动态右轴宽度**：
  - 顶部会话切换、时间线右轴指标、洞察排序三处原生 `<select>` 统一升级为自绘 Popover 下拉菜单（按最宽项自适应、带 `✓` 勾选态、贴边自动上翻）；右轴留白按最长标签字符宽度动态计算，文案规范为 `( 空 )` 与 `输出速度 (tok/s)`。
- **Fleet 编队页增强：当前 Agent 高亮 + 脉冲泳道时间线**：
  - 当前分析的成员卡片突出 `当前查看` 徽标与 `返回上下文 →` 快捷按钮。
  - 协作事件列表上方新增 **⚡ 编队脉冲泳道（Fleet Pulse Lanes）**：点击泳道空白处切换筛选该成员，点击脉冲点展开并定位到具体协作记录。

### 🐛 修复与优化
- **缓存命中率 `0%` 与“未上报”语义分离**：按会话序列判断 `hasCacheReporting`——同会话存在缓存读取时，未命中步显式标 `0.0%` 并连续绘制曲线；整条序列从未上报过缓存读取时，曲线留空、KPI 与洞察表标 `—`，不再误入「低缓存预警 (`<80%`)」。

---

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
