import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

type CompKey = 'system' | 'user' | 'skills' | 'assistant' | 'tools' | 'events';
type Composition = Record<CompKey, number>;
type CurveMetric = 'none' | 'cache' | 'duration' | 'throughput';

const COMP_META: Array<{ key: CompKey; label: string; color: string; tint: string }> = [
  { key: 'system', label: '系统与工具定义', color: '#6366f1', tint: 'rgba(99,102,241,0.07)' },
  { key: 'user', label: '用户消息', color: '#0ea5e9', tint: 'rgba(14,165,233,0.07)' },
  { key: 'skills', label: '技能注入', color: '#ec4899', tint: 'rgba(236,72,153,0.07)' },
  { key: 'assistant', label: '助手思考与回复', color: '#10b981', tint: 'rgba(16,185,129,0.07)' },
  { key: 'tools', label: '工具调用与结果', color: '#f59e0b', tint: 'rgba(245,158,11,0.07)' },
  { key: 'events', label: '系统与子Agent消息', color: '#8b5cf6', tint: 'rgba(139,92,246,0.07)' },
];

const MILESTONE_META: Record<string, { icon: string; color: string; name: string }> = {
  compact: { icon: '✂', color: '#10b981', name: '上下文压缩' },
  switch: { icon: '⇄', color: '#f59e0b', name: '切换模型' },
  skill: { icon: '🧩', color: '#ec4899', name: '加载 Skill' },
  subagent: { icon: '🤖', color: '#0ea5e9', name: '派生子Agent' },
  todo: { icon: '✅', color: '#6366f1', name: '任务清单' },
  question: { icon: '❓', color: '#8b5cf6', name: '用户提问' },
  error: { icon: '⚠', color: '#ef4444', name: '步骤错误' },
  longest: { icon: '⏱', color: '#f97316', name: '最长耗时' },
  jump: { icon: '📈', color: '#0284c7', name: '最大增长' },
};

interface StepMilestone {
  kind: string;
  label: string;
  count: number;
}

interface StepPoint {
  step: number;
  seq?: number;
  turn: number;
  ts: string;
  model: string;
  promptTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  cacheRate: number;
  deltaTokens: number;
  durationSec?: number | null;
  throughputTps?: number | null;
  isModelSwitch: boolean;
  isCompaction: boolean;
  isLongestStep?: boolean;
  isBiggestJump?: boolean;
  milestones?: StepMilestone[];
  addedItems?: number;
  addedTokens?: number;
  removedTokens?: number;
  composition: Composition;
  brief: {
    user: string;
    userId?: string;
    inSummary: string;
    inId?: string;
    response: string;
    responseId?: string;
  };
}

interface BrowserItem {
  id: string;
  step: number;
  modelStepSeq?: number;
  turn: number;
  category: string;
  kind: string;
  kinds?: string[];
  model?: string;
  toolName?: string;
  status?: string;
  title: string;
  tokens: number;
  promptTokens?: number;
  cacheReadTokens?: number;
  ts: string;
  preview: string;
  content?: string;
  thinking?: string;
  answer?: string;
  argsPreview?: string;
  bodyTrimmed?: boolean;
  toolCalls?: Array<{ name: string; argsPreview: string }>;
}

interface FileOp {
  step: number;
  modelStepSeq?: number;
  tool: string;
  action: string;
  added?: number;
  removed?: number;
  browserId?: string;
  ts: string;
}

interface FileEntry {
  path: string;
  name: string;
  fileUri: string;
  reads: number;
  writes: number;
  searches: number;
  addedLines?: number;
  removedLines?: number;
  ops: FileOp[];
}

interface CommandEntry {
  step: number;
  browserId?: string;
  program: string;
  summary: string;
  hasIntent?: boolean;
  command: string;
  status: string;
  exitCode: number | null;
  durationMs: number;
  ts: string;
  outputPreview?: string;
}

interface SessionDetail {
  conversationId: string;
  title: string;
  transcriptPath: string;
  transcriptUri: string;
  firstTs: string;
  lastTs: string;
  durationSeconds: number;
  model: string;
  models: string[];
  modelWindow: number;
  occupancyPct: number;
  stats: {
    userTurns: number;
    modelSteps: number;
    totalSteps: number;
    toolCalls: number;
    errors: number;
    currentContext: number;
    peakContext: number;
    totalInputBilled: number;
    totalCacheRead: number;
    totalOutputTokens: number;
    totalTokens: number;
    cacheHitRate: number;
    subagentCount: number;
    filesTouched: number;
    filesAddedLines?: number;
    filesRemovedLines?: number;
    commandsRun: number;
  };
  commandSummary?: {
    total: number;
    ok: number;
    error: number;
    bg: number;
    totalDurationMs: number;
  };
  currentComposition: Composition;
  stepSeries: StepPoint[];
  turnSeries: StepPoint[];
  events: Array<{ step: number; turn: number; kind: string; label: string; detail: string; delta: number; ts: string }>;
  browserItems: BrowserItem[];
  files: FileEntry[];
  commands: CommandEntry[];
  topTools: Array<{ name: string; count: number }>;
  topSkills: Array<{ name: string; count: number }>;
  topPrograms: Array<{ name: string; count: number }>;
}

interface FleetData {
  rootId: string;
  currentId: string;
  memberCount: number;
  subagentCount: number;
  familyTokens: number;
  familyTools: number;
  familySteps: number;
  members: Array<{
    conversationId: string;
    parentId: string | null;
    depth: number;
    isRoot: boolean;
    isCurrent: boolean;
    isExternal?: boolean;
    status?: string;
    reportUri?: string;
    dispatchIds?: string[];
    role: string;
    subagentType: string;
    title: string;
    model: string;
    occupancyPct: number;
    currentContext: number;
    peakContext: number;
    totalTokens: number;
    cacheHitRate: number;
    modelSteps: number;
    toolCalls: number;
    durationSeconds: number;
    currentComposition: Composition;
    lastTs: string;
    promptPreview: string;
  }>;
  edges: Array<{ from: string; to: string; role: string; type: string; step: number }>;
  timeline: Array<{
    id: string;
    step: number;
    kind: string;
    from: string;
    fromLabel: string;
    to: string;
    toLabel: string;
    ts: string;
    summary: string;
    content: string;
  }>;
}

interface SessionTableRow {
  conversationId: string;
  shortId: string;
  title: string;
  project: string;
  projectKey: string;
  isSubagent: boolean;
  parentId: string | null;
  role: string | null;
  model: string;
  scene: string;
  lastTs: string;
  durationSeconds: number;
  occupancyPct: number;
  calls: number;
  totalTokens: number;
  weightedTokens: number;
  inputBilled: number;
  cacheRead: number;
  outputTokens: number;
  cacheHitRate: number;
  peakContext: number;
  geminiQuotaPct: number;
  windowQuotaPct: number;
  inCurrentWindow: boolean;
  stats: SessionDetail['stats'];
  currentComposition: Composition;
  children: SessionTableRow[];
  childCount: number;
}

interface ProjectRow {
  projectKey: string;
  project: string;
  sessionCount: number;
  subagentCount: number;
  dominantModel: string;
  calls: number;
  inputBilled: number;
  cacheRead: number;
  outputTokens: number;
  totalTokens: number;
  weightedTokens: number;
  cacheHitRate: number;
  geminiQuotaPct: number;
  peakContext: number;
  lastTs: string;
}

interface InsightsData {
  range: string;
  dayFilter: string;
  hostToday?: string;
  quota?: {
    available: boolean;
    remainingPct: number | null;
    consumedPct: number | null;
    resetTime: string;
    calibrated: boolean;
    tokensPer1Pct: number;
  };
  kpi: {
    sessions: number;
    rootSessions: number;
    totalTokens: number;
    inputBilled: number;
    cacheRead: number;
    outputTokens: number;
    cacheHitRate: number;
    modelSteps: number;
    toolCalls: number;
    userTurns: number;
    subagents: number;
  };
  last7Days: Array<{ day: string; label: string; tokens: number; calls: number }>;
  heatmap: Array<{ day: string; tokens: number; calls: number }>;
  composition: Partial<Composition>;
  topTools: Array<{ name: string; count: number }>;
  topSkills: Array<{ name: string; count: number }>;
  topPrograms: Array<{ name: string; count: number }>;
  projects?: ProjectRow[];
  sessions: SessionTableRow[];
}

const PREFS_KEY = 'agy_ctx_prefs_v2';

function loadPrefs(): Record<string, any> {
  try {
    const raw = window.localStorage?.getItem(PREFS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors in sandboxed iframes
  }
  return {};
}

function savePrefs() {
  try {
    window.localStorage?.setItem(
      PREFS_KEY,
      JSON.stringify({
        trendGranularity: state.trendGranularity,
        trendMode: state.trendMode,
        trendCurve: state.trendCurve,
        trendOverview: state.trendOverview,
        browserView: state.browserView,
        browserDelta: state.browserDelta,
        browserBodyMode: state.browserBodyMode,
        insightsRange: state.insightsRange,
      }),
    );
  } catch {
    // ignore
  }
}

const initPrefs = loadPrefs();

const state = {
  tab: 'context' as 'context' | 'fleet' | 'insights',
  loading: true,
  session: null as SessionDetail | null,
  fleet: null as FleetData | null,
  sessions: [] as Array<{
    conversationId: string;
    title: string;
    isSubagent: boolean;
    model: string;
    lastTs: string;
    stats: SessionDetail['stats'];
    occupancyPct: number;
  }>,
  insights: null as InsightsData | null,
  fullDetailLoadedFor: '' as string,

  // Context Timeline controls
  trendGranularity: (initPrefs.trendGranularity === 'turn' ? 'turn' : 'step') as 'step' | 'turn',
  trendMode: (initPrefs.trendMode === 'delta' ? 'delta' : 'total') as 'total' | 'delta',
  trendCurve: (['none', 'cache', 'duration', 'throughput'].includes(initPrefs.trendCurve)
    ? initPrefs.trendCurve
    : 'cache') as CurveMetric,
  trendOverview: Boolean(initPrefs.trendOverview),
  overviewZoom: 1,
  focusedCompKey: '' as '' | CompKey,
  pinnedIndex: -1,

  // Sub-panel controls
  subTab: 'browser' as 'browser' | 'events' | 'files' | 'commands',
  browserView: (initPrefs.browserView === 'dna' ? 'dna' : 'list') as 'list' | 'dna',
  browserDelta: Boolean(initPrefs.browserDelta),
  browserBodyMode: (initPrefs.browserBodyMode === 'md' ? 'md' : 'raw') as 'raw' | 'md',
  browserPageLimit: 100,
  browserCat: 'all' as string,
  assistantKind: 'all' as string,
  browserSearch: '',
  expandedBrowserIds: new Set<string>(),
  loadingItemIds: new Set<string>(),
  highlightBrowserId: '',

  eventFilter: 'all' as string,

  fileFilter: 'all' as 'all' | 'read' | 'write' | 'search',
  fileSearch: '',
  expandedFilePaths: new Set<string>(),

  cmdStatusFilter: 'all' as 'all' | 'ok' | 'error' | 'bg',
  cmdProgFilter: '',
  cmdSearch: '',
  expandedCmdSteps: new Set<number>(),

  // Fleet controls
  selectedMemberId: '' as string,
  fleetKindFilter: 'all' as string,
  fleetSearch: '',
  expandedFleetEventIds: new Set<string>(),

  // Insights controls
  insightsRange: (['today', '7d', '30d', 'all'].includes(initPrefs.insightsRange)
    ? initPrefs.insightsRange
    : '30d') as 'today' | '7d' | '30d' | 'all',
  insightsDay: '' as string,
  insightsViewMode: 'sessions' as 'sessions' | 'projects',
  insightsProject: 'all' as string,
  insightsSearch: '',
  insightsSort: 'tokens' as
    | 'tokens'
    | 'weighted'
    | 'uncached'
    | 'output'
    | 'calls'
    | 'low_cache'
    | 'quota'
    | 'recent'
    | 'peak',
  onlyLowCache: false,
  expandedParentIds: new Set<string>(),

  toast: '',
  toastTimer: 0,
};

const app = new App({ name: 'Context Insight', version: '1.2.0' }, {});

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtTok(n: number): string {
  const abs = Math.abs(n || 0);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${abs}`;
}

function fmtDur(sec: number): string {
  if (!sec || sec < 0) return '0s';
  if (sec < 60) return sec < 10 && sec % 1 !== 0 ? `${sec.toFixed(1)}s` : `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function fmtTimeShort(ts: string): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return ts.slice(0, 16);
    const pad = (x: number) => String(x).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return ts.slice(0, 16);
  }
}

function fmtRelativeTime(ts: string, hostToday?: string): string {
  if (!ts) return '—';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return ts.slice(0, 16);
    const pad = (x: number) => String(x).padStart(2, '0');
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const targetDay = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    let todayKey = hostToday || '';
    if (!todayKey) {
      const now = new Date();
      todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }
    const t0 = Date.parse(`${todayKey}T00:00:00Z`);
    const t1 = Date.parse(`${targetDay}T00:00:00Z`);
    const diffDays = Math.round((t0 - t1) / 86400000);
    if (diffDays === 0) return `今天 ${hm}`;
    if (diffDays === 1) return `昨天 ${hm}`;
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
  } catch {
    return ts.slice(0, 16);
  }
}

function fmtResetCountdown(ts: string): string {
  if (!ts) return '';
  try {
    const ms = new Date(ts).getTime() - Date.now();
    if (Number.isNaN(ms) || ms <= 0) return '即将重置';
    const mins = Math.floor(ms / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m 后重置` : `${m}m 后重置`;
  } catch {
    return '';
  }
}

/** Safe lightweight Markdown renderer (HTML-escaped first). */
function renderSimpleMarkdown(raw: string): string {
  const safe = esc(raw || '');
  const codeBlocks: string[] = [];
  let html = safe.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre class="md-code"><code>${code}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });
  html = html
    .replace(/^### (.+)$/gm, '<h4 class="md-h">$1</h4>')
    .replace(/^## (.+)$/gm, '<h3 class="md-h">$1</h3>')
    .replace(/^# (.+)$/gm, '<h2 class="md-h">$1</h2>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g, '<code class="md-inline">$1</code>')
    .replace(/^\s*[-*] (.+)$/gm, '<div class="md-li">• $1</div>')
    .replace(/\n{2,}/g, '<br/><br/>')
    .replace(/\n/g, '<br/>');
  for (let i = 0; i < codeBlocks.length; i++) {
    html = html.replace(`@@CODEBLOCK_${i}@@`, codeBlocks[i]);
  }
  return `<div class="md-view">${html}</div>`;
}

function renderTokenMixBar(inputBilled: number, cacheRead: number, outputTokens: number): string {
  const total = Math.max(1, (inputBilled || 0) + (cacheRead || 0) + (outputTokens || 0));
  const pIn = ((inputBilled || 0) / total) * 100;
  const pCache = ((cacheRead || 0) / total) * 100;
  const pOut = ((outputTokens || 0) / total) * 100;
  const tip = `未缓存输入 ${fmtTok(inputBilled)} (${pIn.toFixed(1)}%) · 缓存读取 ${fmtTok(cacheRead)} (${pCache.toFixed(1)}%) · 输出 ${fmtTok(outputTokens)} (${pOut.toFixed(1)}%)`;
  return `<div class="mix-bar" title="${esc(tip)}">
    ${pIn > 0 ? `<span class="mix-in" style="width:${Math.max(2, pIn).toFixed(1)}%"></span>` : ''}
    ${pCache > 0 ? `<span class="mix-cache" style="width:${pCache.toFixed(1)}%"></span>` : ''}
    ${pOut > 0 ? `<span class="mix-out" style="width:${Math.max(1, pOut).toFixed(1)}%"></span>` : ''}
  </div>`;
}

function showToast(msg: string) {
  state.toast = msg;
  const el = document.getElementById('toast');
  if (el) {
    el.textContent = msg;
    el.classList.add('show');
  }
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    state.toast = '';
    const t = document.getElementById('toast');
    if (t) t.classList.remove('show');
  }, 2400);
}

function renderMiniCompBar(comp: Partial<Composition> | undefined, height = 8): string {
  const total = COMP_META.reduce((acc, m) => acc + Math.max(0, Number(comp?.[m.key] || 0)), 0);
  if (total <= 0) {
    return `<div class="comp-bar" style="height:${height}px"><div class="comp-empty"></div></div>`;
  }
  const segs = COMP_META.map((m) => {
    const v = Math.max(0, Number(comp?.[m.key] || 0));
    if (v <= 0) return '';
    const pct = (v / total) * 100;
    const dim = state.focusedCompKey && state.focusedCompKey !== m.key ? 'opacity:0.25;' : '';
    return `<div class="comp-seg" style="width:${pct.toFixed(2)}%;background:${m.color};${dim}" title="${esc(m.label)}: ${fmtTok(v)} (${pct.toFixed(1)}%)"></div>`;
  }).join('');
  return `<div class="comp-bar" style="height:${height}px">${segs}</div>`;
}

async function openFileInPane(fileUri: string) {
  try {
    const res = await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: fileUri },
      },
      z.object({ isError: z.boolean().optional() }).passthrough(),
    );
    if (res?.isError) showToast('当前全页视图不支持直接打开侧栏文件标签');
  } catch {
    showToast('当前视图不支持直接打开文件标签');
  }
}

async function fetchBrowserItemFull(itemId: string) {
  const s = state.session;
  if (!s || !itemId || state.loadingItemIds.has(itemId)) return;
  state.loadingItemIds.add(itemId);
  render({ preserveScroll: true });
  try {
    const res = await app.callServerTool({
      name: 'app_get_browser_item',
      arguments: { conversation_id: s.conversationId, item_id: itemId },
    });
    const data = res.structuredContent as any;
    if (data?.ok && data.item && state.session?.conversationId === s.conversationId) {
      const idx = state.session.browserItems.findIndex((it) => it.id === itemId);
      if (idx >= 0) {
        state.session.browserItems[idx] = { ...data.item, bodyTrimmed: false };
      }
    }
  } catch (err: any) {
    showToast(`加载条目正文失败：${err?.message || err}`);
  } finally {
    state.loadingItemIds.delete(itemId);
    render({ preserveScroll: true });
  }
}

async function loadSession(conversationId: string, switchToContext = false) {
  state.loading = true;
  if (switchToContext) state.tab = 'context';
  render({ preserveScroll: !switchToContext });
  try {
    const res = await app.callServerTool({
      name: 'app_get_session',
      arguments: { conversation_id: conversationId },
    });
    const data = res.structuredContent as any;
    if (data?.ok && data.session) {
      const changedSession = state.session?.conversationId !== data.session.conversationId;
      state.session = data.session;
      state.fleet = data.fleet || state.fleet;
      if (Array.isArray(data.sessions)) state.sessions = data.sessions;
      state.fullDetailLoadedFor = data.session.conversationId;
      if (changedSession) {
        state.pinnedIndex = -1;
        state.selectedMemberId = '';
        state.overviewZoom = 1;
        state.browserPageLimit = 100;
        state.expandedBrowserIds.clear();
        state.expandedCmdSteps.clear();
        state.expandedFilePaths.clear();
      }
    } else {
      showToast(data?.error || '加载会话失败');
    }
  } catch (err: any) {
    showToast(`加载失败：${err?.message || err}`);
  } finally {
    state.loading = false;
    render({ preserveScroll: !switchToContext });
  }
}

async function loadInsights(rangeKey = state.insightsRange, dayFilter = state.insightsDay) {
  state.insightsRange = rangeKey;
  state.insightsDay = dayFilter;
  savePrefs();
  try {
    const res = await app.callServerTool({
      name: 'app_get_insights',
      arguments: { range_key: rangeKey, day_filter: dayFilter },
    });
    const data = res.structuredContent as any;
    if (data?.ok) {
      state.insights = data;
      render({ preserveScroll: true });
    }
  } catch (err: any) {
    showToast(`加载洞察失败：${err?.message || err}`);
  }
}

function getActiveSeries(s: SessionDetail): StepPoint[] {
  return state.trendGranularity === 'turn' ? s.turnSeries : s.stepSeries;
}

function getActiveStep(s: SessionDetail): { series: StepPoint[]; idx: number; point: StepPoint | null } {
  const series = getActiveSeries(s);
  if (!series || series.length === 0) return { series: [], idx: -1, point: null };
  const idx = state.pinnedIndex >= 0 && state.pinnedIndex < series.length ? state.pinnedIndex : series.length - 1;
  return { series, idx, point: series[idx] };
}

function collectFlags(p: StepPoint): Array<{ kind: string; icon: string; color: string; count: number; tip: string }> {
  const flags: Array<{ kind: string; icon: string; color: string; count: number; tip: string }> = [];
  for (const ms of p.milestones || []) {
    const meta = MILESTONE_META[ms.kind] || { icon: '●', color: '#64748b', name: ms.kind };
    flags.push({
      kind: ms.kind,
      icon: meta.icon,
      color: meta.color,
      count: ms.count || 1,
      tip: `${meta.name}${ms.count > 1 ? ` ×${ms.count}` : ''}${ms.label ? `: ${ms.label}` : ''}`,
    });
  }
  if (p.isLongestStep && typeof p.durationSec === 'number') {
    flags.push({
      kind: 'longest',
      icon: MILESTONE_META.longest.icon,
      color: MILESTONE_META.longest.color,
      count: 1,
      tip: `最长单步耗时：${p.durationSec.toFixed(1)}s`,
    });
  }
  if (p.isBiggestJump && (p.deltaTokens || 0) > 0) {
    flags.push({
      kind: 'jump',
      icon: MILESTONE_META.jump.icon,
      color: MILESTONE_META.jump.color,
      count: 1,
      tip: `最大上下文增长：+${fmtTok(p.deltaTokens)}`,
    });
  }
  return flags;
}

function renderOverlayCurve(
  series: StepPoint[],
  xAt: (i: number) => number,
  padT: number,
  innerH: number,
  chartW: number,
  padR: number,
): string {
  if (state.trendCurve === 'none' || series.length === 0) return '';
  const vals: Array<number | null> = series.map((p) => {
    if (state.trendCurve === 'cache') return p.promptTokens > 0 ? p.cacheRate : null;
    if (state.trendCurve === 'duration') return typeof p.durationSec === 'number' ? p.durationSec : null;
    return typeof p.throughputTps === 'number' ? p.throughputTps : null;
  });
  const numeric = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  if (numeric.length === 0) return '';

  const maxY =
    state.trendCurve === 'cache'
      ? 100
      : Math.max(state.trendCurve === 'duration' ? 2 : 50, ...numeric) * 1.08;
  const color =
    state.trendCurve === 'cache' ? '#10b981' : state.trendCurve === 'duration' ? '#f97316' : '#06b6d4';
  const unit = state.trendCurve === 'cache' ? '%' : state.trendCurve === 'duration' ? 's' : ' t/s';

  const pts: string[] = [];
  const dots: string[] = [];
  for (let i = 0; i < series.length; i++) {
    const v = vals[i];
    if (v === null) continue;
    const x = xAt(i);
    const y = padT + innerH * (1 - Math.min(1, Math.max(0, v / maxY)));
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    if (series.length <= 120) {
      const label = state.trendCurve === 'cache' ? `${v.toFixed(1)}%` : state.trendCurve === 'duration' ? `${v.toFixed(1)}s` : `${v.toFixed(0)} tok/s`;
      dots.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.4" fill="${color}" stroke="var(--color-background-primary,#fff)" stroke-width="1"><title>${esc(label)}</title></circle>`,
      );
    }
  }

  const axisX = chartW - padR + 5;
  const fmtRight = (v: number) =>
    state.trendCurve === 'cache' ? `${Math.round(v)}%` : state.trendCurve === 'duration' ? `${v.toFixed(1)}s` : `${Math.round(v)}`;
  const rightAxis = [0, 0.5, 1]
    .map((t) => {
      const y = padT + innerH * (1 - t);
      return `<text x="${axisX}" y="${(y + 3).toFixed(1)}" text-anchor="start" class="axis-lbl" style="fill:${color}">${fmtRight(maxY * t)}${t === 1 && state.trendCurve === 'throughput' ? ' t/s' : ''}</text>`;
    })
    .join('');

  return `
    ${rightAxis}
    <polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" opacity="0.92" pointer-events="none"/>
    ${dots.join('')}
  `;
}

function renderOverviewRibbon(s: SessionDetail, series: StepPoint[], activeIdx: number): string {
  const count = series.length;
  const baseW = 680;
  const zoom = Math.max(1, Math.min(20, state.overviewZoom));
  const padL = 46;
  const padR = state.trendCurve === 'none' ? 16 : 46;
  const padT = 36;
  const padB = 22;
  const plotW = Math.max(380, Math.round((baseW - padL - padR) * zoom));
  const chartW = padL + padR + plotW;
  const chartH = 196;
  const innerH = chartH - padT - padB;
  const maxVal = Math.max(1000, ...series.map((p) => p.promptTokens || 0));

  const xAt = (i: number) => (count <= 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW);

  // Stacked area polygons
  const baselines = new Array<number>(count).fill(0);
  const polys = COMP_META.map((m) => {
    const tops: number[] = [];
    for (let i = 0; i < count; i++) {
      const p = series[i];
      const total = p.promptTokens || 1;
      const compSum = COMP_META.reduce((a, cm) => a + Math.max(0, p.composition?.[cm.key] || 0), 0) || 1;
      const v = Math.max(0, p.composition?.[m.key] || 0);
      const scaled = (v / compSum) * total;
      tops.push(baselines[i] + scaled);
    }
    const upperPts = tops.map((val, i) => `${xAt(i).toFixed(1)},${(padT + innerH * (1 - val / maxVal)).toFixed(1)}`);
    const lowerPts = baselines
      .map((val, i) => `${xAt(i).toFixed(1)},${(padT + innerH * (1 - val / maxVal)).toFixed(1)}`)
      .reverse();
    for (let i = 0; i < count; i++) baselines[i] = tops[i];
    const dim = state.focusedCompKey && state.focusedCompKey !== m.key ? 0.16 : 0.86;
    return `<polygon points="${upperPts.concat(lowerPts).join(' ')}" fill="${m.color}" fill-opacity="${dim}" data-action="focus-comp" data-val="${m.key}" style="cursor:pointer"><title>${esc(m.label)}（点击高亮/取消高亮）</title></polygon>`;
  }).join('');

  const axisSvg = [0, 0.5, 1]
    .map((t) => {
      const y = padT + innerH * (1 - t);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${chartW - padR}" y2="${y.toFixed(1)}" class="grid-line"/>
              <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" class="axis-lbl">${fmtTok(Math.round(maxVal * t))}</text>`;
    })
    .join('');

  // Hit columns + flags
  const colW = Math.max(4, plotW / Math.max(count, 1));
  const flagsSvg = series
    .map((p, i) => {
      const x = xAt(i);
      const flags = collectFlags(p);
      const isSel = i === activeIdx;
      const selLine = isSel
        ? `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + innerH}" stroke="var(--color-ring-primary,#4f46e5)" stroke-width="1.6"/>`
        : '';
      let flagMarkup = '';
      if (flags.length > 0) {
        const f0 = flags[0];
        const tip = flags.map((f) => f.tip).join('\n');
        const badge = flags.length > 1 ? `×${flags.length}` : f0.count > 1 ? `×${f0.count}` : '';
        flagMarkup = `
          <g class="flag-hit" data-action="pin-flag" data-idx="${i}">
            <title>Step #${p.step}（点击定位）\n${esc(tip)}</title>
            <line x1="${x.toFixed(1)}" y1="22" x2="${x.toFixed(1)}" y2="${padT + innerH}" stroke="${f0.color}" stroke-width="1" stroke-dasharray="2 2" opacity="0.65"/>
            <text x="${x.toFixed(1)}" y="17" text-anchor="middle" class="flag-ico" style="fill:${f0.color}">${f0.icon}</text>
            ${badge ? `<text x="${(x + 9).toFixed(1)}" y="16" text-anchor="start" class="flag-cnt" style="fill:${f0.color}">${badge}</text>` : ''}
          </g>`;
      }
      const xLbl =
        i === 0 || i === count - 1 || i === Math.floor(count / 4) || i === Math.floor(count / 2) || i === Math.floor((count * 3) / 4)
          ? `<text x="${x.toFixed(1)}" y="${chartH - 5}" text-anchor="middle" class="axis-lbl">${state.trendGranularity === 'turn' ? `T${p.turn}` : `#${p.seq || i + 1}`}</text>`
          : '';
      return `
        <rect x="${(x - colW / 2).toFixed(1)}" y="${padT}" width="${colW.toFixed(1)}" height="${innerH}" fill="transparent" class="bar-hit" data-action="pin-bar" data-idx="${i}"><title>${state.trendGranularity === 'turn' ? `Turn ${p.turn}` : `Step #${p.step}`} · Prompt ${fmtTok(p.promptTokens)} · Cache ${p.cacheRate}%</title></rect>
        ${selLine}${flagMarkup}${xLbl}
      `;
    })
    .join('');

  const curveSvg = renderOverlayCurve(series, xAt, padT, innerH, chartW, padR);

  return `
    <div class="overview-hint">
      <span>总览色带：滚轮横向缩放 · Shift+滚轮平移 · 点击色带高亮分类 · 点击旗标跳转步骤</span>
      ${zoom > 1.01 ? `<button class="chip active" data-action="reset-zoom">×${zoom.toFixed(1)} 恢复适应宽度</button>` : ''}
      ${state.focusedCompKey ? `<button class="chip" data-action="focus-comp" data-val="">清除高亮</button>` : ''}
    </div>
    <div class="trend-scroll overview-scroll" id="trend-scroll-box">
      <svg class="trend-svg" viewBox="0 0 ${chartW} ${chartH}" width="${chartW}" height="${chartH}">
        ${axisSvg}
        ${polys}
        ${curveSvg}
        ${flagsSvg}
      </svg>
    </div>
  `;
}

function renderTrendChart(s: SessionDetail): string {
  const { series, idx: activeIdx, point: active } = getActiveStep(s);
  if (!series || series.length === 0 || !active) {
    return '<div class="empty-inline">该会话尚无模型请求记录。</div>';
  }

  let chartHtml = '';
  if (state.trendOverview) {
    chartHtml = renderOverviewRibbon(s, series, activeIdx);
  } else {
    const isDelta = state.trendMode === 'delta';
    const count = series.length;
    const barW = Math.max(10, Math.min(24, Math.floor(660 / Math.max(count, 1)) - 3));
    const gap = 4;
    const padL = 46;
    const padR = state.trendCurve === 'none' ? 16 : 46;
    const padT = 42;
    const padB = 22;
    const chartW = Math.max(480, padL + padR + count * (barW + gap));
    const chartH = 204;
    const innerH = chartH - padT - padB;
    const xAt = (i: number) => padL + i * (barW + gap) + barW / 2;

    let barsSvg = '';
    let axisSvg = '';

    const renderFlagsForBar = (p: StepPoint, i: number, x: number, barTopY: number) => {
      const flags = collectFlags(p);
      if (flags.length === 0) return '';
      const cx = x + barW / 2;
      const tip = flags.map((f) => f.tip).join('\n');
      const shown = flags.slice(0, 3);
      const icons = shown
        .map((f, fi) => {
          const yPos = 13 + fi * 10;
          const cnt = f.count > 1 ? `<tspan class="flag-cnt">×${f.count}</tspan>` : '';
          return `<text x="${cx.toFixed(1)}" y="${yPos}" text-anchor="middle" class="flag-ico" style="fill:${f.color}">${f.icon}${cnt}</text>`;
        })
        .join('');
      const poleTop = 13 + (shown.length - 1) * 10 + 3;
      return `
        <g class="flag-hit" data-action="pin-flag" data-idx="${i}">
          <title>Step #${p.step}\n${esc(tip)}</title>
          <line x1="${cx.toFixed(1)}" y1="${poleTop}" x2="${cx.toFixed(1)}" y2="${Math.max(poleTop, barTopY).toFixed(1)}" stroke="${shown[0].color}" stroke-width="1" stroke-dasharray="2 2" opacity="0.65"/>
          ${icons}
        </g>`;
    };

    if (!isDelta) {
      const maxVal = Math.max(1000, ...series.map((p) => p.promptTokens || 0));
      axisSvg = [0, 0.5, 1]
        .map((t) => {
          const y = padT + innerH * (1 - t);
          return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${chartW - padR}" y2="${y.toFixed(1)}" class="grid-line"/>
                  <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" class="axis-lbl">${fmtTok(Math.round(maxVal * t))}</text>`;
        })
        .join('');

      barsSvg = series
        .map((p, i) => {
          const x = padL + i * (barW + gap);
          const total = p.promptTokens || 1;
          const barH = Math.max(2, (total / maxVal) * innerH);
          let curY = padT + innerH;
          const compSum = COMP_META.reduce((a, m) => a + Math.max(0, p.composition?.[m.key] || 0), 0) || 1;
          const rects = COMP_META.map((m) => {
            const v = Math.max(0, p.composition?.[m.key] || 0);
            if (v <= 0) return '';
            const segH = (v / compSum) * barH;
            curY -= segH;
            const op = state.focusedCompKey && state.focusedCompKey !== m.key ? 0.2 : 1;
            return `<rect x="${x}" y="${curY.toFixed(1)}" width="${barW}" height="${Math.max(0.8, segH).toFixed(1)}" fill="${m.color}" fill-opacity="${op}" rx="1"/>`;
          }).join('');

          const flagsMarkup = renderFlagsForBar(p, i, x, curY);
          const isSel = i === activeIdx;
          const selRect = isSel
            ? `<rect x="${x - 1.5}" y="${padT}" width="${barW + 3}" height="${innerH}" fill="none" stroke="var(--color-ring-primary, #4f46e5)" stroke-width="1.6" rx="2"/>`
            : '';
          const xLbl =
            count <= 16 || i === 0 || i === count - 1 || i % Math.ceil(count / 12) === 0
              ? `<text x="${x + barW / 2}" y="${chartH - 5}" text-anchor="middle" class="axis-lbl">${state.trendGranularity === 'turn' ? `T${p.turn}` : `#${p.seq || i + 1}`}</text>`
              : '';

          return `<g class="bar-hit" data-action="pin-bar" data-idx="${i}">
            <title>${state.trendGranularity === 'turn' ? `Turn ${p.turn}` : `Step #${p.step}`} · Prompt ${fmtTok(p.promptTokens)} · Cache ${p.cacheRate}%${typeof p.durationSec === 'number' ? ` · ${p.durationSec.toFixed(1)}s` : ''}</title>
            <rect x="${x - 1}" y="${padT}" width="${barW + 2}" height="${innerH}" fill="transparent"/>
            ${rects}${selRect}${xLbl}
          </g>${flagsMarkup}`;
        })
        .join('');
    } else {
      const maxAbs = Math.max(1000, ...series.map((p) => Math.abs(p.deltaTokens || 0)));
      const midY = padT + innerH / 2;
      axisSvg = `
        <line x1="${padL}" y1="${midY.toFixed(1)}" x2="${chartW - padR}" y2="${midY.toFixed(1)}" class="grid-line strong"/>
        <text x="${padL - 6}" y="${(padT + 4).toFixed(1)}" text-anchor="end" class="axis-lbl">+${fmtTok(maxAbs)}</text>
        <text x="${padL - 6}" y="${(midY + 3).toFixed(1)}" text-anchor="end" class="axis-lbl">0</text>
        <text x="${padL - 6}" y="${(padT + innerH).toFixed(1)}" text-anchor="end" class="axis-lbl">-${fmtTok(maxAbs)}</text>
      `;
      barsSvg = series
        .map((p, i) => {
          const x = padL + i * (barW + gap);
          const d = p.deltaTokens || 0;
          const h = Math.max(2, (Math.abs(d) / maxAbs) * (innerH / 2 - 4));
          const y = d >= 0 ? midY - h : midY;
          const fill = d >= 0 ? '#0ea5e9' : '#10b981';
          const flagsMarkup = renderFlagsForBar(p, i, x, Math.min(y, midY));
          const isSel = i === activeIdx;
          const selRect = isSel
            ? `<rect x="${x - 1.5}" y="${padT}" width="${barW + 3}" height="${innerH}" fill="none" stroke="var(--color-ring-primary, #4f46e5)" stroke-width="1.6" rx="2"/>`
            : '';
          const xLbl =
            count <= 16 || i === 0 || i === count - 1 || i % Math.ceil(count / 12) === 0
              ? `<text x="${x + barW / 2}" y="${chartH - 5}" text-anchor="middle" class="axis-lbl">${state.trendGranularity === 'turn' ? `T${p.turn}` : `#${p.seq || i + 1}`}</text>`
              : '';
          return `<g class="bar-hit" data-action="pin-bar" data-idx="${i}">
            <title>${state.trendGranularity === 'turn' ? `Turn ${p.turn}` : `Step #${p.step}`} · Delta ${d >= 0 ? '+' : ''}${fmtTok(d)}</title>
            <rect x="${x - 1}" y="${padT}" width="${barW + 2}" height="${innerH}" fill="transparent"/>
            <rect x="${x}" y="${y.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" fill="${fill}" rx="2"/>
            ${selRect}${xLbl}
          </g>${flagsMarkup}`;
        })
        .join('');
    }

    const curveSvg = renderOverlayCurve(series, xAt, padT, innerH, chartW, padR);
    chartHtml = `
      <div class="trend-scroll" id="trend-scroll-box">
        <svg class="trend-svg" viewBox="0 0 ${chartW} ${chartH}" width="${chartW}" height="${chartH}">
          ${axisSvg}
          ${barsSvg}
          ${curveSvg}
        </svg>
      </div>
    `;
  }

  const durChip =
    typeof active.durationSec === 'number'
      ? `<span class="chip-stat" title="相邻步骤墙钟间隔估算">⏱ ${active.durationSec.toFixed(1)}s</span>`
      : '';
  const tpsChip =
    typeof active.throughputTps === 'number'
      ? `<span class="chip-stat" title="输出 Tokens ÷ 步骤耗时（过滤 >1000 tok/s 缓冲毛刺）">⚡ ${active.throughputTps.toFixed(0)} tok/s</span>`
      : '';
  const activeFlags = collectFlags(active);
  const flagChips = activeFlags
    .map(
      (f) =>
        `<span class="flag-pill" style="border-color:${f.color};color:${f.color}" title="${esc(f.tip)}">${f.icon} ${esc(f.tip)}</span>`,
    )
    .join('');

  return `
    ${chartHtml}
    <div class="step-brief">
      <div class="brief-head">
        <span class="brief-title-wrap">
          <strong>${state.trendGranularity === 'turn' ? `Turn ${active.turn}` : `Step #${active.step} (第 ${active.seq || activeIdx + 1} 次调用)`}</strong>
          <code>${esc(active.model)}</code>
          ${durChip}${tpsChip}
          ${state.pinnedIndex >= 0 ? '<button class="btn btn-xs btn-ghost" data-action="unpin-bar">取消固定</button>' : ''}
        </span>
        <span class="brief-metrics">
          Prompt <strong>${active.promptTokens.toLocaleString()}</strong> ·
          Cache <strong>${active.cacheReadTokens.toLocaleString()}</strong> (${active.cacheRate}%) ·
          Output <strong>${active.outputTokens.toLocaleString()}</strong> ·
          Delta <strong class="${active.deltaTokens < 0 ? 'txt-ok' : ''}">${active.deltaTokens >= 0 ? '+' : ''}${fmtTok(active.deltaTokens)}</strong>
        </span>
      </div>
      ${flagChips ? `<div class="flag-row">${flagChips}</div>` : ''}
      <div class="brief-row ${active.brief?.userId ? 'brief-jump' : ''}" ${active.brief?.userId ? `data-action="jump-browser" data-id="${esc(active.brief.userId)}" title="点击在上下文浏览器定位该消息"` : ''}>
        <span class="brief-tag">User</span>
        <span class="brief-txt">${esc(active.brief?.user || '—')}</span>
        ${active.brief?.userId ? '<span class="brief-go">定位 →</span>' : ''}
      </div>
      <div class="brief-row ${active.brief?.inId ? 'brief-jump' : ''}" ${active.brief?.inId ? `data-action="jump-browser" data-id="${esc(active.brief.inId)}" title="点击在上下文浏览器定位新加入内容"` : ''}>
        <span class="brief-tag">In</span>
        <span class="brief-txt">${esc(active.brief?.inSummary || '—')}</span>
        ${active.brief?.inId ? '<span class="brief-go">定位 →</span>' : ''}
      </div>
      <div class="brief-row ${active.brief?.responseId ? 'brief-jump' : ''}" ${active.brief?.responseId ? `data-action="jump-browser" data-id="${esc(active.brief.responseId)}" title="点击在上下文浏览器定位模型回复"` : ''}>
        <span class="brief-tag">Resp</span>
        <span class="brief-txt">${esc(active.brief?.response || '—')}</span>
        ${active.brief?.responseId ? '<span class="brief-go">定位 →</span>' : ''}
      </div>
    </div>
  `;
}

function renderBrowserBody(it: BrowserItem): string {
  if (state.loadingItemIds.has(it.id)) {
    return '<div class="empty-inline">正在按需加载完整内容…</div>';
  }
  const renderText = (txt: string) =>
    state.browserBodyMode === 'md' ? renderSimpleMarkdown(txt) : `<pre class="code-pre">${esc(txt)}</pre>`;
  const mainBody = it.answer || it.content || '';
  const lineCount = mainBody ? mainBody.split('\n').length : 0;

  return `
    <div class="body-tools">
      <span class="body-meta">${lineCount > 0 ? `${lineCount} 行` : '摘要视图'} · Step #${it.step} · ${fmtTimeShort(it.ts)}</span>
      <div class="seg-group">
        <button class="chip ${state.browserBodyMode === 'raw' ? 'active' : ''}" data-action="body-mode" data-val="raw">Raw</button>
        <button class="chip ${state.browserBodyMode === 'md' ? 'active' : ''}" data-action="body-mode" data-val="md">Markdown</button>
      </div>
    </div>
    ${it.thinking ? `<div class="sub-lbl">思考 (Thinking)</div>${renderText(it.thinking)}` : ''}
    ${
      it.toolCalls && it.toolCalls.length > 0
        ? `<div class="sub-lbl">工具调用 (${it.toolCalls.length})</div>
           ${it.toolCalls.map((tc) => `<div class="tc-box"><strong>${esc(tc.name)}</strong><pre class="code-pre">${esc(tc.argsPreview)}</pre></div>`).join('')}`
        : ''
    }
    ${it.argsPreview ? `<div class="sub-lbl">调用参数</div><pre class="code-pre">${esc(it.argsPreview)}</pre>` : ''}
    ${
      mainBody
        ? `<div class="sub-lbl">正文内容</div>${renderText(mainBody)}`
        : `<div class="sub-lbl">摘要</div><pre class="code-pre">${esc(it.preview)}</pre>`
    }
  `;
}

function renderContextSubPanel(s: SessionDetail): string {
  if (state.subTab === 'events') {
    const counts: Record<string, number> = { all: s.events.length };
    for (const ev of s.events) counts[ev.kind] = (counts[ev.kind] || 0) + 1;
    const list = s.events.filter((ev) => state.eventFilter === 'all' || ev.kind === state.eventFilter).reverse();
    return `
      <div class="sub-toolbar">
        ${[
          ['all', '全部'],
          ['compact', '✂ 压缩'],
          ['switch', '⇄ 切换模型'],
          ['skill', '🧩 技能加载'],
          ['subagent', '🤖 派生子Agent'],
          ['todo', '✅ 任务清单'],
          ['question', '❓ 提问'],
          ['error', '⚠ 错误'],
        ]
          .map(
            ([k, l]) =>
              `<button class="chip ${state.eventFilter === k ? 'active' : ''}" data-action="event-filter" data-val="${k}">${l} ${counts[k] || 0}</button>`,
          )
          .join('')}
      </div>
      ${
        list.length === 0
          ? '<div class="empty-inline">暂无匹配的上下文事件。</div>'
          : `<div class="simple-list">
              ${list
                .map(
                  (ev) => `
                  <div class="row-item clickable" data-action="jump-step" data-step="${ev.step}" title="点击在时间线定位该步骤">
                    <span class="badge badge-${esc(ev.kind)}">${esc(ev.label)}</span>
                    <span class="row-main">${esc(ev.detail)}</span>
                    <span class="row-meta">Step #${ev.step} · ${fmtTimeShort(ev.ts)}</span>
                  </div>`,
                )
                .join('')}
            </div>`
      }
    `;
  }

  if (state.subTab === 'files') {
    const q = state.fileSearch.trim().toLowerCase();
    const list = s.files.filter((f) => {
      if (state.fileFilter === 'read' && f.reads === 0) return false;
      if (state.fileFilter === 'write' && f.writes === 0) return false;
      if (state.fileFilter === 'search' && f.searches === 0) return false;
      if (q && !f.path.toLowerCase().includes(q)) return false;
      return true;
    });
    const readCount = s.files.filter((f) => f.reads > 0).length;
    const writeCount = s.files.filter((f) => f.writes > 0).length;
    const searchCount = s.files.filter((f) => f.searches > 0).length;
    const totalAdd = s.stats.filesAddedLines || s.files.reduce((a, f) => a + (f.addedLines || 0), 0);
    const totalRem = s.stats.filesRemovedLines || s.files.reduce((a, f) => a + (f.removedLines || 0), 0);

    return `
      <div class="sub-toolbar">
        <input id="file-search" class="input sm" type="search" placeholder="筛选文件路径…" value="${esc(state.fileSearch)}" />
        ${[
          ['all', `全部 ${s.files.length}`],
          ['read', `读取 ${readCount}`],
          ['write', `写入/编辑 ${writeCount}`],
          ['search', `搜索 ${searchCount}`],
        ]
          .map(
            ([k, l]) =>
              `<button class="chip ${state.fileFilter === k ? 'active' : ''}" data-action="file-filter" data-val="${k}">${l}</button>`,
          )
          .join('')}
        ${
          totalAdd > 0 || totalRem > 0
            ? `<span class="ml-auto diff-summary"><span class="diff-add">+${totalAdd}</span> / <span class="diff-rem">-${totalRem}</span> 行</span>`
            : ''
        }
      </div>
      ${
        list.length === 0
          ? '<div class="empty-inline">暂无匹配的文件操作。</div>'
          : `<div class="simple-list">
              ${list
                .slice(0, 180)
                .map((f) => {
                  const open = state.expandedFilePaths.has(f.path);
                  const addL = f.addedLines || 0;
                  const remL = f.removedLines || 0;
                  return `
                  <div class="expand-item">
                    <div class="row-item clickable" data-action="toggle-file" data-path="${esc(f.path)}">
                      <span class="exp-caret">${open ? '▾' : '▸'}</span>
                      <button class="link-btn" data-action="open-file" data-uri="${esc(f.fileUri)}" data-stop="1" title="在 Antigravity 侧栏打开 ${esc(f.path)}">${esc(f.name)}</button>
                      <span class="row-path" title="${esc(f.path)}">${esc(f.path)}</span>
                      <span class="row-badges">
                        ${addL > 0 ? `<span class="badge badge-diff-add">+${addL}</span>` : ''}
                        ${remL > 0 ? `<span class="badge badge-diff-rem">-${remL}</span>` : ''}
                        ${f.reads ? `<span class="badge badge-read">读 ${f.reads}</span>` : ''}
                        ${f.writes ? `<span class="badge badge-write">写 ${f.writes}</span>` : ''}
                        ${f.searches ? `<span class="badge badge-search">搜 ${f.searches}</span>` : ''}
                      </span>
                    </div>
                    ${
                      open
                        ? `<div class="expand-body">
                            <div class="sub-lbl">操作轨迹 (${f.ops.length} 次)</div>
                            <div class="op-list">
                              ${f.ops
                                .map(
                                  (op) => `
                                  <div class="op-row">
                                    <span class="row-step">#${op.step}</span>
                                    <span class="badge badge-${esc(op.action)}">${esc(op.tool)}</span>
                                    ${(op.added || 0) > 0 ? `<span class="diff-add">+${op.added}</span>` : ''}
                                    ${(op.removed || 0) > 0 ? `<span class="diff-rem">-${op.removed}</span>` : ''}
                                    <span class="row-meta">${fmtTimeShort(op.ts)}</span>
                                    ${op.browserId ? `<button class="btn btn-xs btn-ghost" data-action="jump-browser" data-id="${esc(op.browserId)}">查看结果 →</button>` : ''}
                                  </div>`,
                                )
                                .join('')}
                            </div>
                          </div>`
                        : ''
                    }
                  </div>`;
                })
                .join('')}
            </div>`
      }
    `;
  }

  if (state.subTab === 'commands') {
    const cs = s.commandSummary || {
      total: s.commands.length,
      ok: s.commands.filter((c) => c.status === 'ok').length,
      error: s.commands.filter((c) => c.status === 'error').length,
      bg: s.commands.filter((c) => c.status === 'bg').length,
      totalDurationMs: s.commands.reduce((a, c) => a + (c.durationMs || 0), 0),
    };
    const q = state.cmdSearch.trim().toLowerCase();
    const list = s.commands
      .filter((c) => {
        if (state.cmdStatusFilter !== 'all' && c.status !== state.cmdStatusFilter) return false;
        if (state.cmdProgFilter && c.program !== state.cmdProgFilter) return false;
        if (q && !`${c.summary} ${c.command} ${c.program}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .reverse();

    return `
      <div class="cmd-kpi-row">
        <button class="cmd-kpi ${state.cmdStatusFilter === 'all' ? 'active' : ''}" data-action="cmd-status" data-val="all">
          <span class="cmd-kpi-lbl">总命令数</span>
          <strong>${cs.total}</strong>
          <span class="cmd-kpi-sub">累计耗时 ${fmtDur(cs.totalDurationMs / 1000)}</span>
        </button>
        <button class="cmd-kpi ${state.cmdStatusFilter === 'ok' ? 'active' : ''}" data-action="cmd-status" data-val="ok">
          <span class="cmd-kpi-lbl">✅ 成功</span>
          <strong class="txt-ok">${cs.ok}</strong>
          <span class="cmd-kpi-sub">${cs.total ? `${Math.round((cs.ok / cs.total) * 100)}% 通过率` : '—'}</span>
        </button>
        <button class="cmd-kpi ${state.cmdStatusFilter === 'error' ? 'active' : ''}" data-action="cmd-status" data-val="error">
          <span class="cmd-kpi-lbl">❌ 失败</span>
          <strong class="${cs.error > 0 ? 'txt-err' : ''}">${cs.error}</strong>
          <span class="cmd-kpi-sub">非零退出码</span>
        </button>
        <button class="cmd-kpi ${state.cmdStatusFilter === 'bg' ? 'active' : ''}" data-action="cmd-status" data-val="bg">
          <span class="cmd-kpi-lbl">⏳ 后台任务</span>
          <strong>${cs.bg}</strong>
          <span class="cmd-kpi-sub">异步执行</span>
        </button>
      </div>
      <div class="sub-toolbar">
        <input id="cmd-search" class="input sm" type="search" placeholder="搜索命令意图或命令行…" value="${esc(state.cmdSearch)}" />
        ${s.topPrograms
          .slice(0, 8)
          .map(
            (p) =>
              `<button class="chip ${state.cmdProgFilter === p.name ? 'active' : ''}" data-action="cmd-prog" data-val="${esc(p.name)}">${esc(p.name)} (${p.count})</button>`,
          )
          .join('')}
        ${state.cmdProgFilter || state.cmdStatusFilter !== 'all' || state.cmdSearch ? '<button class="btn btn-xs btn-ghost" data-action="cmd-reset">清除筛选</button>' : ''}
      </div>
      ${
        list.length === 0
          ? '<div class="empty-inline">暂无匹配的命令执行记录。</div>'
          : `<div class="simple-list">
              ${list
                .slice(0, 200)
                .map((c) => {
                  const open = state.expandedCmdSteps.has(c.step);
                  return `
                  <div class="expand-item">
                    <div class="row-item cmd-row clickable" data-action="toggle-cmd" data-step="${c.step}">
                      <span class="badge badge-cmd-${esc(c.status)}">${c.status === 'ok' ? 'OK' : c.status === 'bg' ? 'BG' : `ERR ${c.exitCode ?? ''}`}</span>
                      <span class="badge badge-muted">${esc(c.program)}</span>
                      <div class="cmd-lines">
                        ${
                          c.hasIntent && c.summary
                            ? `<div class="cmd-intent">${esc(c.summary)}</div>
                               <div class="cmd-subline">${esc(c.command)}</div>`
                            : `<div class="cmd-subline solo">${esc(c.command || c.summary)}</div>`
                        }
                      </div>
                      <span class="row-meta">${c.durationMs ? `${(c.durationMs / 1000).toFixed(1)}s · ` : ''}Step #${c.step}</span>
                    </div>
                    ${
                      open
                        ? `<div class="expand-body">
                            <div class="body-tools">
                              <span class="body-meta">${c.summary ? `意图：${esc(c.summary)} · ` : ''}${fmtTimeShort(c.ts)}</span>
                              ${c.browserId ? `<button class="btn btn-xs btn-ghost" data-action="jump-browser" data-id="${esc(c.browserId)}">在浏览器查看 →</button>` : ''}
                            </div>
                            <div class="sub-lbl">完整命令行</div>
                            <pre class="code-pre">${esc(c.command)}</pre>
                            ${c.outputPreview ? `<div class="sub-lbl">输出预览</div><pre class="code-pre">${esc(c.outputPreview)}</pre>` : ''}
                          </div>`
                        : ''
                    }
                  </div>`;
                })
                .join('')}
            </div>`
      }
    `;
  }

  // Context Browser (with Step Binding, Delta Mode, 4-Way Diff Badges, DNA Mode, and Paging)
  const { point: activeStep } = getActiveStep(s);
  const pinnedSeq = state.pinnedIndex >= 0 && activeStep ? activeStep.seq || 0 : 0;
  const pinnedTurn = state.pinnedIndex >= 0 && activeStep ? activeStep.turn || 0 : 0;

  // Scope items by pinned step / Delta toggle
  const allIndexed = (s.browserItems || []).map((it, pos) => ({ it, pos: pos + 1 }));
  const scoped = allIndexed.filter(({ it }) => {
    if (!pinnedSeq && !state.browserDelta) return true;
    const targetSeq = pinnedSeq || activeStep?.seq || 0;
    const targetTurn = pinnedTurn || activeStep?.turn || 0;
    if (state.browserDelta) {
      if (state.trendGranularity === 'turn') return it.turn === targetTurn;
      return (it.modelStepSeq || 0) === targetSeq;
    }
    if (state.trendGranularity === 'turn') return it.turn <= targetTurn;
    return (it.modelStepSeq || 0) <= targetSeq;
  });

  const catCounts: Record<string, number> = { all: scoped.length };
  const asstCounts: Record<string, number> = { all: 0, thinking: 0, tools: 0, answer: 0 };
  for (const { it } of scoped) {
    catCounts[it.category] = (catCounts[it.category] || 0) + 1;
    if (it.category === 'assistant') {
      asstCounts.all += 1;
      for (const k of it.kinds || []) {
        if (k in asstCounts) asstCounts[k] += 1;
      }
    }
  }

  const q = state.browserSearch.trim().toLowerCase();
  const filtered = scoped.filter(({ it }) => {
    if (state.browserCat !== 'all' && it.category !== state.browserCat) return false;
    if (state.browserCat === 'assistant' && state.assistantKind !== 'all') {
      if (!(it.kinds || []).includes(state.assistantKind)) return false;
    }
    if (q) {
      const hay = `${it.title} ${it.preview} ${it.toolName || ''} ${it.model || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const displayList = [...filtered].reverse();
  const shownList = displayList.slice(0, state.browserPageLimit);
  const totalScopedTok = Math.max(1, scoped.reduce((a, x) => a + Math.max(0, x.it.tokens || 0), 0));

  // 4-way diff badges for activeStep
  let diffBadges = '';
  if (activeStep) {
    const addI = activeStep.addedItems || 0;
    const addT = activeStep.addedTokens || 0;
    const remT = activeStep.removedTokens || 0;
    const parts: string[] = [];
    if (addI > 0) parts.push(`<span class="badge badge-diff-add">+${addI} 项</span>`);
    if (addT > 0) parts.push(`<span class="badge badge-diff-add">+${fmtTok(addT)} tok</span>`);
    if (remT > 0) parts.push(`<span class="badge badge-diff-rem">-${fmtTok(remT)} tok</span>`);
    diffBadges = parts.join('');
  }

  // DNA ribbon (oldest -> newest order, matching model read order)
  let dnaRibbon = '';
  if (state.browserView === 'dna' && filtered.length > 0) {
    const dnaSum = Math.max(1, filtered.reduce((a, x) => a + Math.max(1, x.it.tokens || 1), 0));
    const segs = filtered
      .map(({ it, pos }) => {
        const cm = COMP_META.find((m) => m.key === it.category);
        const w = (Math.max(1, it.tokens || 1) / dnaSum) * 100;
        const isHi = state.highlightBrowserId === it.id || state.expandedBrowserIds.has(it.id);
        return `<button class="dna-seg ${isHi ? 'hi' : ''}" style="width:${Math.max(0.4, w).toFixed(3)}%;background:${cm?.color || '#64748b'}" data-action="jump-browser" data-id="${esc(it.id)}" title="#${pos} · ${esc(it.title)} · ${fmtTok(it.tokens)} tok (${w.toFixed(1)}%)"></button>`;
      })
      .join('');
    dnaRibbon = `
      <div class="dna-box">
        <div class="dna-head">
          <span>🧬 模型读取顺序 DNA 色带（左旧 → 右新，下方列表倒排展示最新条目）</span>
          <span>${filtered.length} 项 · 约 ${fmtTok(dnaSum)} tok</span>
        </div>
        <div class="dna-bar">${segs}</div>
      </div>
    `;
  }

  return `
    <div class="browser-scope-bar">
      <div class="scope-left">
        <span class="badge badge-global">
          ${
            state.browserDelta
              ? `增量视图 · ${state.trendGranularity === 'turn' ? `Turn ${activeStep?.turn || 1}` : `Step #${activeStep?.step || 0}`}`
              : pinnedSeq
                ? `截至 ${state.trendGranularity === 'turn' ? `Turn ${pinnedTurn}` : `Step #${activeStep?.step || 0}`}`
                : '全会话最新状态'
          }
        </span>
        ${diffBadges}
        ${pinnedSeq ? '<button class="btn btn-xs btn-ghost" data-action="unpin-bar">恢复全会话</button>' : ''}
      </div>
      <div class="seg-group">
        <button class="chip ${state.browserDelta ? 'active' : ''}" data-action="toggle-browser-delta" title="仅显示当前步骤/轮次新增的上下文条目">Δ 仅本步增量</button>
        <span class="sep"></span>
        <button class="chip ${state.browserView === 'list' ? 'active' : ''}" data-action="browser-view" data-val="list">列表</button>
        <button class="chip ${state.browserView === 'dna' ? 'active' : ''}" data-action="browser-view" data-val="dna">🧬 DNA</button>
      </div>
    </div>

    ${dnaRibbon}

    <div class="sub-toolbar">
      <input id="browser-search" class="input sm" type="search" placeholder="搜索消息、思考、工具名或输出…" value="${esc(state.browserSearch)}" />
      ${[
        ['all', '全部'],
        ['user', '用户'],
        ['assistant', '助手'],
        ['tools', '工具结果'],
        ['skills', '技能'],
        ['events', '系统/子Agent'],
      ]
        .map(
          ([k, l]) =>
            `<button class="chip ${state.browserCat === k ? 'active' : ''}" data-action="browser-cat" data-val="${k}">${l} ${catCounts[k] || 0}</button>`,
        )
        .join('')}
      ${
        state.browserCat === 'assistant'
          ? [
              ['all', `全部 (${asstCounts.all})`],
              ['thinking', `Thinking (${asstCounts.thinking})`],
              ['tools', `Tools (${asstCounts.tools})`],
              ['answer', `Answer (${asstCounts.answer})`],
            ]
              .map(
                ([k, l]) =>
                  `<button class="chip sub ${state.assistantKind === k ? 'active' : ''}" data-action="asst-kind" data-val="${k}">${l}</button>`,
              )
              .join('')
          : ''
      }
    </div>
    ${
      shownList.length === 0
        ? '<div class="empty-inline">当前条件下暂无匹配的上下文条目。</div>'
        : `<div class="simple-list">
            ${shownList
              .map(({ it, pos }) => {
                const open = state.expandedBrowserIds.has(it.id);
                const catMeta = COMP_META.find((m) => m.key === it.category);
                const isHi = state.highlightBrowserId === it.id;
                const pct = ((Math.max(0, it.tokens || 0) / totalScopedTok) * 100).toFixed(1);
                const rowBg = catMeta ? `background:linear-gradient(90deg, ${catMeta.tint} 0%, transparent 55%);` : '';
                return `
                <div class="expand-item ${isHi ? 'hi-ring' : ''}" id="bi-${esc(it.id)}">
                  <div class="row-item clickable" style="${rowBg}" data-action="toggle-browser" data-id="${esc(it.id)}">
                    <span class="dot" style="background:${catMeta?.color || '#64748b'}"></span>
                    ${state.browserView === 'dna' ? `<span class="dna-pos">#${pos}</span>` : ''}
                    <span class="row-step">S${it.step}</span>
                    <span class="row-title">${esc(it.title)}</span>
                    <span class="row-preview">${esc(it.preview)}</span>
                    <span class="row-meta">${fmtTok(it.tokens)} tok${state.browserView === 'dna' ? ` · ${pct}%` : ''}</span>
                  </div>
                  ${open ? `<div class="expand-body">${renderBrowserBody(it)}</div>` : ''}
                </div>`;
              })
              .join('')}
          </div>
          ${
            displayList.length > shownList.length
              ? `<div class="pager-bar">
                  <span>已显示 ${shownList.length} / ${displayList.length} 条</span>
                  <button class="btn btn-xs btn-secondary" data-action="browser-more">加载更多 (+100)</button>
                  <button class="btn btn-xs btn-ghost" data-action="browser-all">展开全部 (${displayList.length})</button>
                </div>`
              : ''
          }`
    }
  `;
}

function renderContextView(): string {
  const s = state.session;
  if (!s) {
    return '<div class="empty-panel">未找到可分析的 Antigravity 会话日志。</div>';
  }
  const st = s.stats;
  const { point: activeStep } = getActiveStep(s);
  const displayComp = state.pinnedIndex >= 0 && activeStep ? activeStep.composition : s.currentComposition;
  const compTotal = COMP_META.reduce((a, m) => a + Math.max(0, displayComp?.[m.key] || 0), 0) || 1;
  const fleetCount = state.fleet?.memberCount || 1;

  return `
    <div class="view-scroll" id="main-scroll">
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-lbl">当前上下文窗口</div>
          <div class="kpi-val">${fmtTok(st.currentContext)} <span class="kpi-unit">/ ${fmtTok(s.modelWindow)}</span></div>
          <div class="kpi-sub">占用 <strong>${s.occupancyPct}%</strong> · 峰值 ${fmtTok(st.peakContext)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">提示词缓存命中率</div>
          <div class="kpi-val txt-ok">${st.cacheHitRate}%</div>
          <div class="kpi-sub">缓存 ${fmtTok(st.totalCacheRead)} · 新输入 ${fmtTok(st.totalInputBilled)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">累计消耗 Token</div>
          <div class="kpi-val">${fmtTok(st.totalTokens)}</div>
          <div class="kpi-sub">输出 ${fmtTok(st.totalOutputTokens)} · ${st.userTurns} 轮 / ${st.modelSteps} 步</div>
        </div>
        <div class="kpi-card clickable-card" data-action="switch-tab" data-tab="fleet">
          <div class="kpi-lbl">执行与多 Agent 编队</div>
          <div class="kpi-val">${st.toolCalls} <span class="kpi-unit">工具调用</span></div>
          <div class="kpi-sub">编队 <strong>${fleetCount}</strong> 个 Agent · ${st.filesTouched} 文件 · ${st.commandsRun} 命令</div>
        </div>
      </div>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <h2>🧱 ${state.pinnedIndex >= 0 && activeStep ? `Step #${activeStep.step} 上下文组成` : '当前上下文组成'}</h2>
            <span class="card-sub">锚定服务商实际 Prompt 窗口（<code>${esc(s.model)}</code>）· 点击分类图例可在时间线高亮</span>
          </div>
          <button class="btn btn-xs btn-ghost" data-action="open-file" data-uri="${esc(s.transcriptUri)}">打开 transcript.jsonl</button>
        </div>
        ${renderMiniCompBar(displayComp, 16)}
        <div class="comp-legend">
          ${COMP_META.map((m) => {
            const v = Math.max(0, displayComp?.[m.key] || 0);
            const pct = ((v / compTotal) * 100).toFixed(1);
            const isFoc = state.focusedCompKey === m.key;
            return `<button class="legend-item legend-btn ${isFoc ? 'active' : ''}" data-action="focus-comp" data-val="${m.key}">
              <span class="dot" style="background:${m.color}"></span>
              <span class="legend-name">${esc(m.label)}</span>
              <strong>${fmtTok(v)}</strong>
              <span class="legend-pct">${pct}%</span>
            </button>`;
          }).join('')}
        </div>
      </section>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <h2>📈 上下文时间线（Context Timeline）</h2>
            <span class="card-sub">点击柱子或顶栏旗标固定步骤 · 联动下方浏览器（✂压缩 ⇄切模 🧩技能 🤖子Agent ✅任务 ❓提问 ⏱最慢 📈暴涨）</span>
          </div>
          <div class="seg-group">
            <button class="chip ${state.trendGranularity === 'step' ? 'active' : ''}" data-action="trend-gran" data-val="step">Step</button>
            <button class="chip ${state.trendGranularity === 'turn' ? 'active' : ''}" data-action="trend-gran" data-val="turn">Turn</button>
            <span class="sep"></span>
            <button class="chip ${!state.trendOverview && state.trendMode === 'total' ? 'active' : ''}" data-action="trend-mode" data-val="total">Total</button>
            <button class="chip ${!state.trendOverview && state.trendMode === 'delta' ? 'active' : ''}" data-action="trend-mode" data-val="delta">Delta ±</button>
            <button class="chip ${state.trendOverview ? 'active' : ''}" data-action="toggle-overview">总览</button>
            <span class="sep"></span>
            <select id="curve-select" class="select-xs" title="叠加右轴指标曲线">
              <option value="none" ${state.trendCurve === 'none' ? 'selected' : ''}>曲线：关闭</option>
              <option value="cache" ${state.trendCurve === 'cache' ? 'selected' : ''}>曲线：缓存 %</option>
              <option value="duration" ${state.trendCurve === 'duration' ? 'selected' : ''}>曲线：耗时 s</option>
              <option value="throughput" ${state.trendCurve === 'throughput' ? 'selected' : ''}>曲线：吞吐 tok/s</option>
            </select>
          </div>
        </div>
        ${renderTrendChart(s)}
      </section>

      <section class="panel-card" id="sub-panel-card">
        <div class="subtab-bar">
          <button class="subtab ${state.subTab === 'browser' ? 'active' : ''}" data-action="sub-tab" data-val="browser">🧭 上下文浏览器 (${s.browserItems.length})</button>
          <button class="subtab ${state.subTab === 'events' ? 'active' : ''}" data-action="sub-tab" data-val="events">⚡ 上下文事件 (${s.events.length})</button>
          <button class="subtab ${state.subTab === 'files' ? 'active' : ''}" data-action="sub-tab" data-val="files">📁 文件活动 (${s.files.length})</button>
          <button class="subtab ${state.subTab === 'commands' ? 'active' : ''}" data-action="sub-tab" data-val="commands">🖥️ 命令执行 (${s.commands.length})</button>
        </div>
        ${renderContextSubPanel(s)}
      </section>
    </div>
  `;
}

function renderFleetView(): string {
  const f = state.fleet;
  if (!f || f.members.length === 0) {
    return '<div class="empty-panel">当前会话暂无多 Agent 编队信息。</div>';
  }
  const q = state.fleetSearch.trim().toLowerCase();
  const timeline = f.timeline.filter((ev) => {
    if (state.selectedMemberId && ev.from !== state.selectedMemberId && ev.to !== state.selectedMemberId) return false;
    if (state.fleetKindFilter !== 'all' && ev.kind !== state.fleetKindFilter) return false;
    if (q && !`${ev.fromLabel} ${ev.toLabel} ${ev.summary}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const rootMember = f.members.find((m) => m.isRoot) || f.members[0];
  const children = f.members.filter((m) => !m.isRoot);

  return `
    <div class="view-scroll" id="main-scroll">
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-lbl">编队成员总数</div>
          <div class="kpi-val">${f.memberCount} <span class="kpi-unit">个 Agent</span></div>
          <div class="kpi-sub">1 主 Agent · ${f.subagentCount} 子 Agent</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">家族累计 Token</div>
          <div class="kpi-val">${fmtTok(f.familyTokens)}</div>
          <div class="kpi-sub">含全部子代理完整上下文消耗</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">家族模型请求</div>
          <div class="kpi-val">${f.familySteps}</div>
          <div class="kpi-sub">跨成员总工具调用 ${f.familyTools} 次</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">跨 Agent 协作事件</div>
          <div class="kpi-val">${f.timeline.length}</div>
          <div class="kpi-sub">派发 / 指令 / 回报 / Host 校验</div>
        </div>
      </div>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <h2>🕸 Agent 网络（家族全景）</h2>
            <span class="card-sub">点击卡片筛选下方协作时间线，或直接切换分析该成员的上下文</span>
          </div>
          ${
            state.selectedMemberId
              ? '<button class="btn btn-xs btn-ghost" data-action="clear-member">显示全部成员</button>'
              : ''
          }
        </div>
        <div class="fleet-tree">
          <div class="member-card root ${state.selectedMemberId === rootMember.conversationId ? 'selected' : ''}" data-action="select-member" data-id="${esc(rootMember.conversationId)}">
            <div class="member-top">
              <span class="badge badge-global">主 Agent</span>
              <strong>${esc(rootMember.title)}</strong>
              <span class="badge badge-muted">${esc(rootMember.model)}</span>
              <button class="btn btn-xs btn-secondary ml-auto" data-action="open-session" data-id="${esc(rootMember.conversationId)}" data-stop="1">查看上下文 →</button>
            </div>
            <div class="member-metrics">
              <span>上下文 <strong>${fmtTok(rootMember.currentContext)}</strong> (${rootMember.occupancyPct}%)</span>
              <span>缓存 <strong>${rootMember.cacheHitRate}%</strong></span>
              <span>${rootMember.modelSteps} 步 · ${rootMember.toolCalls} 工具 · ${fmtDur(rootMember.durationSeconds)}</span>
            </div>
            ${renderMiniCompBar(rootMember.currentComposition, 8)}
          </div>

          ${
            children.length === 0
              ? '<div class="empty-inline">该会话未派生子 Agent。可在「洞察」页选择带有 🤖 标记的多 Agent 会话查看完整编队网络。</div>'
              : `<div class="fleet-children">
                  ${children
                    .map((m) => {
                      const stBadge =
                        m.status === 'completed'
                          ? '<span class="badge badge-cmd-ok">已完成</span>'
                          : m.status === 'failed'
                            ? '<span class="badge badge-cmd-error">失败</span>'
                            : m.status === 'running'
                              ? '<span class="badge badge-cmd-bg">执行中</span>'
                              : '';
                      const actionBtn = m.isExternal
                        ? m.reportUri
                          ? `<button class="btn btn-xs btn-ghost ml-auto" data-action="open-file" data-uri="${esc(m.reportUri)}" data-stop="1">查看回执/报告 →</button>`
                          : ''
                        : `<button class="btn btn-xs btn-ghost ml-auto" data-action="open-session" data-id="${esc(m.conversationId)}" data-stop="1">查看上下文 →</button>`;
                      return `
                      <div class="member-card child ${state.selectedMemberId === m.conversationId ? 'selected' : ''}" data-action="select-member" data-id="${esc(m.conversationId)}">
                        <div class="member-top">
                          <span class="badge badge-subagent">${esc(m.subagentType)}</span>
                          <strong>${esc(m.role)}</strong>
                          ${stBadge}
                          <span class="badge badge-muted">${esc(m.model)}</span>
                          ${actionBtn}
                        </div>
                        <div class="member-metrics">
                          ${m.currentContext > 0 ? `<span>上下文 <strong>${fmtTok(m.currentContext)}</strong></span>` : ''}
                          ${m.totalTokens > 0 ? `<span>总计 <strong>${fmtTok(m.totalTokens)}</strong></span>` : ''}
                          ${m.cacheHitRate > 0 ? `<span>缓存 <strong>${m.cacheHitRate}%</strong></span>` : ''}
                          <span>${m.modelSteps} 步${m.toolCalls > 0 ? ` · ${m.toolCalls} 工具` : ''}${m.durationSeconds > 0 ? ` · ${fmtDur(m.durationSeconds)}` : ''}</span>
                        </div>
                        ${!m.isExternal ? renderMiniCompBar(m.currentComposition, 7) : ''}
                        ${m.promptPreview ? `<div class="member-prompt">${esc(m.promptPreview)}</div>` : ''}
                      </div>`;
                    })
                    .join('')}
                </div>`
          }
        </div>
      </section>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <h2>🛰 跨 Agent 协作时间线与事件检查</h2>
            <span class="card-sub">点击任意记录展开完整派发 Prompt 或子 Agent 回报正文</span>
          </div>
        </div>
        <div class="sub-toolbar">
          <input id="fleet-search" class="input sm" type="search" placeholder="搜索成员名或消息内容…" value="${esc(state.fleetSearch)}" />
          ${(() => {
            const fc: Record<string, number> = { all: f.timeline.length };
            for (const ev of f.timeline) fc[ev.kind] = (fc[ev.kind] || 0) + 1;
            return [
              ['all', '全部'],
              ['spawn', '派生'],
              ['send_message', '发送指令'],
              ['reply', '子Agent回报'],
              ['host_facts', 'Host 校验'],
            ]
              .map(
                ([k, l]) =>
                  `<button class="chip ${state.fleetKindFilter === k ? 'active' : ''}" data-action="fleet-kind" data-val="${k}">${l} ${fc[k] || 0}</button>`,
              )
              .join('');
          })()}
        </div>
        ${
          timeline.length === 0
            ? '<div class="empty-inline">暂无匹配的跨 Agent 协作消息。</div>'
            : `<div class="simple-list">
                ${timeline
                  .map((ev) => {
                    const open = state.expandedFleetEventIds.has(ev.id);
                    return `
                    <div class="expand-item">
                      <div class="row-item clickable" data-action="toggle-fleet-ev" data-id="${esc(ev.id)}">
                        <span class="badge badge-fe-${esc(ev.kind)}">${esc(ev.kind)}</span>
                        <span class="fe-route"><strong>${esc(ev.fromLabel)}</strong> → <strong>${esc(ev.toLabel)}</strong></span>
                        <span class="row-preview">${esc(ev.summary)}</span>
                        <span class="row-meta">Step #${ev.step} · ${fmtTimeShort(ev.ts)}</span>
                      </div>
                      ${open ? `<div class="expand-body"><pre class="code-pre">${esc(ev.content)}</pre></div>` : ''}
                    </div>`;
                  })
                  .join('')}
              </div>`
        }
      </section>
    </div>
  `;
}

function renderMetricDisplay(row: {
  totalTokens: number;
  weightedTokens: number;
  inputBilled: number;
  outputTokens: number;
}): { val: string; sub: string } {
  switch (state.insightsSort) {
    case 'weighted':
      return { val: fmtTok(row.weightedTokens), sub: `总 ${fmtTok(row.totalTokens)}` };
    case 'uncached':
      return { val: fmtTok(row.inputBilled), sub: `总 ${fmtTok(row.totalTokens)}` };
    case 'output':
      return { val: fmtTok(row.outputTokens), sub: `总 ${fmtTok(row.totalTokens)}` };
    default:
      return { val: fmtTok(row.totalTokens), sub: '' };
  }
}

function renderSessionTableRow(r: SessionTableRow, isChild = false, hostToday?: string): string {
  const hasChildren = !isChild && (r.childCount || 0) > 0;
  const expanded = hasChildren && state.expandedParentIds.has(r.conversationId);
  const lowCache = r.cacheHitRate < 80;
  const metric = renderMetricDisplay(r);
  const gPct = Number(r.geminiQuotaPct || 0);
  const gBarW = Math.min(100, Math.max(gPct > 0 ? 4 : 0, gPct));
  const quotaTip = r.inCurrentWindow
    ? `本次会话累计等效约占单次 5h Gemini 额度的 ${gPct.toFixed(1)}%（当前 5h 窗口内占比 ${Number(r.windowQuotaPct || 0).toFixed(1)}%）`
    : `估算约占单次 5h Gemini 额度的 ${gPct.toFixed(1)}%（按加权等效 Token 校准）`;

  const rowHtml = `
    <tr class="st-row ${isChild ? 'st-child' : ''}" data-action="open-session" data-id="${esc(r.conversationId)}">
      <td class="col-session">
        <div class="sess-cell">
          ${
            hasChildren
              ? `<button class="exp-btn" data-action="toggle-parent" data-id="${esc(r.conversationId)}" data-stop="1" title="${expanded ? '收起子 Agent 轨迹' : '展开子 Agent 轨迹'}">${expanded ? '▾' : '▸'}</button>`
              : `<span class="exp-spacer">${isChild ? '↳' : ''}</span>`
          }
          <div class="sess-info">
            <div class="sess-name" title="${esc(r.title)}">${esc(r.title)}</div>
            <div class="sess-tags">
              ${!isChild ? `<span class="proj-tag">${esc(r.project)}</span>` : '<span class="sub-tag">子 Agent</span>'}
              ${hasChildren ? `<span class="child-pill">含 ${r.childCount} 个子 Agent</span>` : ''}
              <span class="short-id">${esc(r.shortId)}</span>
            </div>
          </div>
        </div>
      </td>
      <td class="col-model">
        <div class="model-main">${esc(r.model)}</div>
        <div class="model-scene">${esc(r.scene || '工具执行轮次')}</div>
      </td>
      <td class="col-num">${r.calls}</td>
      <td class="col-consume">
        <div class="consume-top">
          ${metric.sub ? `<span class="consume-sub">${esc(metric.sub)}</span>` : ''}
          <strong>${esc(metric.val)}</strong>
        </div>
        ${renderTokenMixBar(r.inputBilled, r.cacheRead, r.outputTokens)}
      </td>
      <td class="col-num ${lowCache ? 'txt-warn' : ''}">${r.cacheHitRate.toFixed(1)}%</td>
      <td class="col-quota" title="${esc(quotaTip)}">
        <div class="quota-top">
          ${r.inCurrentWindow ? '<span class="win-dot" title="当前 5h 额度窗口内活跃"></span>' : ''}
          <strong>${gPct > 0 ? `${gPct.toFixed(1)}%` : '—'}</strong>
        </div>
        ${gPct > 0 ? `<div class="quota-bar"><span style="width:${gBarW.toFixed(1)}%"></span></div>` : ''}
      </td>
      <td class="col-time">${esc(fmtRelativeTime(r.lastTs, hostToday))}</td>
    </tr>
  `;

  if (!expanded || !r.children?.length) return rowHtml;
  return rowHtml + r.children.map((ch) => renderSessionTableRow(ch, true, hostToday)).join('');
}

function renderInsightsView(): string {
  const ins = state.insights;
  if (!ins) return '<div class="empty-panel">正在加载跨会话洞察…</div>';
  const kpi = ins.kpi;
  const quota = ins.quota;
  const projects = ins.projects || [];
  const hostToday = ins.hostToday;

  const max7 = Math.max(1000, ...ins.last7Days.map((d) => d.tokens));
  const bars7 = ins.last7Days
    .map((d, i) => {
      const x = 18 + i * 54;
      const h = Math.max(3, (d.tokens / max7) * 90);
      const y = 104 - h;
      const isSel = state.insightsDay === d.day;
      return `<g class="bar-hit" data-action="pick-day" data-day="${d.day}">
        <rect x="${x}" y="${y.toFixed(1)}" width="30" height="${h.toFixed(1)}" rx="5" fill="${isSel ? '#0ea5e9' : '#6366f1'}"/>
        <text x="${x + 15}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="axis-lbl">${d.tokens > 0 ? fmtTok(d.tokens) : ''}</text>
        <text x="${x + 15}" y="120" text-anchor="middle" class="axis-lbl">${esc(d.label)}</text>
      </g>`;
    })
    .join('');

  const maxHeat = Math.max(1, ...ins.heatmap.map((h) => h.tokens));
  const heatCells = ins.heatmap
    .map((h) => {
      const ratio = h.tokens / maxHeat;
      const lvl = h.tokens === 0 ? 0 : ratio < 0.25 ? 1 : ratio < 0.55 ? 2 : ratio < 0.8 ? 3 : 4;
      const active = state.insightsDay === h.day ? 'active-day' : '';
      return `<button class="heat-cell lvl-${lvl} ${active}" data-action="pick-day" data-day="${h.day}" title="${h.day}: ${fmtTok(h.tokens)} tokens (${h.calls} 次模型调用)"></button>`;
    })
    .join('');

  const q = state.insightsSearch.trim().toLowerCase();

  const sortCmp = (a: any, b: any): number => {
    switch (state.insightsSort) {
      case 'weighted':
        return b.weightedTokens - a.weightedTokens;
      case 'uncached':
        return b.inputBilled - a.inputBilled;
      case 'output':
        return b.outputTokens - a.outputTokens;
      case 'calls':
        return b.calls - a.calls;
      case 'low_cache':
        return a.cacheHitRate - b.cacheHitRate;
      case 'quota':
        return b.geminiQuotaPct - a.geminiQuotaPct;
      case 'peak':
        return b.peakContext - a.peakContext;
      case 'recent':
        return String(b.lastTs).localeCompare(String(a.lastTs));
      case 'tokens':
      default:
        return b.totalTokens - a.totalTokens;
    }
  };

  const sessList = [...ins.sessions]
    .filter((s) => {
      if (state.insightsProject !== 'all' && s.projectKey !== state.insightsProject) return false;
      if (state.onlyLowCache && s.cacheHitRate >= 80) return false;
      if (q) {
        const hay = `${s.title} ${s.project} ${s.shortId} ${s.conversationId} ${s.model} ${s.scene}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(sortCmp);

  const projList = [...projects]
    .filter((p) => {
      if (state.onlyLowCache && p.cacheHitRate >= 80) return false;
      if (q && !`${p.project} ${p.dominantModel}`.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort(sortCmp);

  const lowCacheCount = ins.sessions.filter((s) => s.cacheHitRate < 80).length;
  const resetHint = quota?.resetTime ? fmtResetCountdown(quota.resetTime) : '';
  const totalRangeQuota = ins.sessions.reduce((acc, s) => acc + (s.geminiQuotaPct || 0), 0);

  return `
    <div class="view-scroll" id="main-scroll">
      <div class="sub-toolbar">
        ${[
          ['today', '今天'],
          ['7d', '近 7 天'],
          ['30d', '近 30 天'],
          ['all', '全部'],
        ]
          .map(
            ([k, l]) =>
              `<button class="chip ${!state.insightsDay && state.insightsRange === k ? 'active' : ''}" data-action="ins-range" data-val="${k}">${l}</button>`,
          )
          .join('')}
        ${
          state.insightsDay
            ? `<span class="badge badge-global">已筛选日期：${esc(state.insightsDay)}</span>
               <button class="btn btn-xs btn-ghost" data-action="clear-day">清除日期</button>`
            : ''
        }
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-lbl">累计 Token 用量</div>
          <div class="kpi-val">${fmtTok(kpi.totalTokens)}</div>
          <div class="kpi-sub">缓存 ${fmtTok(kpi.cacheRead)} · 输出 ${fmtTok(kpi.outputTokens)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">全局缓存命中率</div>
          <div class="kpi-val ${kpi.cacheHitRate < 80 ? 'txt-warn' : 'txt-ok'}">${kpi.cacheHitRate}%</div>
          <div class="kpi-sub">${kpi.modelSteps} 次模型调用 · ${kpi.userTurns} 轮对话</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Gemini 5h 实时额度</div>
          <div class="kpi-val ${quota?.available && (quota.consumedPct || 0) >= 80 ? 'txt-warn' : ''}">${
            quota?.available ? `已用 ${quota.consumedPct}%` : `约 ${totalRangeQuota.toFixed(0)}%`
          }</div>
          <div class="kpi-sub">${
            quota?.available
              ? `剩余 <strong>${quota.remainingPct}%</strong>${resetHint ? ` · ${esc(resetHint)}` : ''}`
              : '按加权等效 Token 估算（未连 LS）'
          }</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">活跃会话</div>
          <div class="kpi-val">${kpi.rootSessions} <span class="kpi-unit">主会话</span></div>
          <div class="kpi-sub">共 ${kpi.sessions} 轨迹 · ${kpi.subagents} 子 Agent · ${kpi.toolCalls} 工具</div>
        </div>
      </div>

      <section class="panel-card stats-table-card">
        <div class="st-header">
          <div>
            <h2>按会话与项目统计</h2>
            <div class="card-sub">同名项目已合并大小写并折叠 /tmp，支持父会话展开子 Agent 轨迹</div>
          </div>
          <div class="view-switch">
            <button class="sw-btn ${state.insightsViewMode === 'sessions' ? 'active' : ''}" data-action="ins-view-mode" data-val="sessions">会话明细</button>
            <button class="sw-btn ${state.insightsViewMode === 'projects' ? 'active' : ''}" data-action="ins-view-mode" data-val="projects">项目汇总</button>
          </div>
        </div>

        ${
          state.insightsViewMode === 'sessions'
            ? `<div class="proj-pills">
                <button class="proj-pill ${state.insightsProject === 'all' ? 'active' : ''}" data-action="ins-project" data-val="all">全部项目</button>
                ${projects
                  .map(
                    (p) =>
                      `<button class="proj-pill ${state.insightsProject === p.projectKey ? 'active' : ''}" data-action="ins-project" data-val="${esc(p.projectKey)}">${esc(p.project)}</button>`,
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div class="st-toolbar">
          <div class="st-search-wrap">
            <span class="st-search-ico">🔍</span>
            <input id="ins-search" class="st-search" type="search" placeholder="搜索会话标题、项目名或 ID..." value="${esc(state.insightsSearch)}" />
          </div>
          <select id="ins-sort-select" class="st-select" title="切换排序维度">
            <option value="tokens" ${state.insightsSort === 'tokens' ? 'selected' : ''}>排序：总 Tokens</option>
            <option value="weighted" ${state.insightsSort === 'weighted' ? 'selected' : ''}>排序：加权等效</option>
            <option value="uncached" ${state.insightsSort === 'uncached' ? 'selected' : ''}>排序：未缓存输入</option>
            <option value="output" ${state.insightsSort === 'output' ? 'selected' : ''}>排序：输出 Tokens</option>
            <option value="calls" ${state.insightsSort === 'calls' ? 'selected' : ''}>排序：调用次数</option>
            <option value="low_cache" ${state.insightsSort === 'low_cache' ? 'selected' : ''}>排序：低缓存命中优先</option>
            <option value="quota" ${state.insightsSort === 'quota' ? 'selected' : ''}>排序：Gemini 额度消耗</option>
            <option value="recent" ${state.insightsSort === 'recent' ? 'selected' : ''}>排序：最近活跃</option>
            <option value="peak" ${state.insightsSort === 'peak' ? 'selected' : ''}>排序：窗口峰值</option>
          </select>
          <label class="low-cache-toggle ${state.onlyLowCache ? 'active' : ''}">
            <input id="low-cache-check" type="checkbox" ${state.onlyLowCache ? 'checked' : ''} />
            <span>仅低缓存预警 (&lt;80%)${lowCacheCount > 0 ? ` (${lowCacheCount})` : ''}</span>
          </label>
        </div>

        <div class="table-wrap">
          ${
            state.insightsViewMode === 'sessions'
              ? sessList.length === 0
                ? '<div class="empty-inline">当前筛选条件下暂无匹配会话。</div>'
                : `<table class="stats-table">
                    <thead>
                      <tr>
                        <th class="col-session">会话 / 项目</th>
                        <th class="col-model">主力模型 &amp; 场景</th>
                        <th class="col-num">调用</th>
                        <th class="col-consume">消耗与构成</th>
                        <th class="col-num">缓存命中</th>
                        <th class="col-quota">Gemini 额度</th>
                        <th class="col-time">最近活跃</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${sessList.map((r) => renderSessionTableRow(r, false, hostToday)).join('')}
                    </tbody>
                  </table>`
              : projList.length === 0
                ? '<div class="empty-inline">当前筛选条件下暂无匹配项目。</div>'
                : `<table class="stats-table">
                    <thead>
                      <tr>
                        <th class="col-session">项目</th>
                        <th class="col-model">主力模型</th>
                        <th class="col-num">调用</th>
                        <th class="col-consume">消耗与构成</th>
                        <th class="col-num">缓存命中</th>
                        <th class="col-quota">Gemini 额度</th>
                        <th class="col-time">最近活跃</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${projList
                        .map((p) => {
                          const metric = renderMetricDisplay(p);
                          const lowCache = p.cacheHitRate < 80;
                          const gBarW = Math.min(100, Math.max(p.geminiQuotaPct > 0 ? 4 : 0, p.geminiQuotaPct));
                          return `
                            <tr class="st-row" data-action="drill-project" data-val="${esc(p.projectKey)}">
                              <td class="col-session">
                                <div class="sess-info">
                                  <div class="sess-name">${esc(p.project)}</div>
                                  <div class="sess-tags">
                                    <span class="proj-tag">${p.sessionCount} 个主会话</span>
                                    ${p.subagentCount > 0 ? `<span class="child-pill">含 ${p.subagentCount} 个子 Agent</span>` : ''}
                                  </div>
                                </div>
                              </td>
                              <td class="col-model">
                                <div class="model-main">${esc(p.dominantModel)}</div>
                                <div class="model-scene">项目汇总</div>
                              </td>
                              <td class="col-num">${p.calls}</td>
                              <td class="col-consume">
                                <div class="consume-top">
                                  ${metric.sub ? `<span class="consume-sub">${esc(metric.sub)}</span>` : ''}
                                  <strong>${esc(metric.val)}</strong>
                                </div>
                                ${renderTokenMixBar(p.inputBilled, p.cacheRead, p.outputTokens)}
                              </td>
                              <td class="col-num ${lowCache ? 'txt-warn' : ''}">${p.cacheHitRate.toFixed(1)}%</td>
                              <td class="col-quota">
                                <div class="quota-top"><strong>${p.geminiQuotaPct > 0 ? `${p.geminiQuotaPct.toFixed(1)}%` : '—'}</strong></div>
                                ${p.geminiQuotaPct > 0 ? `<div class="quota-bar"><span style="width:${gBarW.toFixed(1)}%"></span></div>` : ''}
                              </td>
                              <td class="col-time">${esc(fmtRelativeTime(p.lastTs, hostToday))}</td>
                            </tr>`;
                        })
                        .join('')}
                    </tbody>
                  </table>`
          }
        </div>
      </section>

      <div class="two-col">
        <section class="panel-card">
          <div class="card-head"><h2>📊 近 7 天用量趋势</h2><span class="card-sub">点击柱子按天筛选</span></div>
          <svg class="chart7-svg" viewBox="0 0 400 128" width="100%" height="132">${bars7}</svg>
        </section>
        <section class="panel-card">
          <div class="card-head"><h2>🗓️ 近 8 周活动热力图</h2><span class="card-sub">点击格子筛选当天会话</span></div>
          <div class="heatmap-grid">${heatCells}</div>
          <div class="heat-legend"><span>低</span><i class="heat-cell lvl-0"></i><i class="heat-cell lvl-1"></i><i class="heat-cell lvl-2"></i><i class="heat-cell lvl-3"></i><i class="heat-cell lvl-4"></i><span>高</span></div>
        </section>
      </div>

      <div class="three-col">
        <section class="panel-card">
          <div class="card-head"><h2>🔧 热门工具调用</h2></div>
          <div class="rank-list">
            ${ins.topTools.slice(0, 8).map((t) => `<div class="rank-row"><code>${esc(t.name)}</code><strong>${t.count}</strong></div>`).join('') || '<div class="empty-inline">暂无数据</div>'}
          </div>
        </section>
        <section class="panel-card">
          <div class="card-head"><h2>🧩 Skill 加载频次</h2></div>
          <div class="rank-list">
            ${ins.topSkills.slice(0, 8).map((t) => `<div class="rank-row"><code>${esc(t.name)}</code><strong>${t.count}</strong></div>`).join('') || '<div class="empty-inline">暂无 Skill 加载</div>'}
          </div>
        </section>
        <section class="panel-card">
          <div class="card-head"><h2>🖥️ 常用终端程序</h2></div>
          <div class="rank-list">
            ${ins.topPrograms.slice(0, 8).map((t) => `<div class="rank-row"><code>${esc(t.name)}</code><strong>${t.count}</strong></div>`).join('') || '<div class="empty-inline">暂无命令执行</div>'}
          </div>
        </section>
      </div>
    </div>
  `;
}

function render(opts: { preserveScroll?: boolean; scrollToId?: string } = {}) {
  const root = document.getElementById('app');
  if (!root) return;

  const preserve = opts.preserveScroll !== false;
  const prevMainScroll = preserve ? document.getElementById('main-scroll')?.scrollTop ?? 0 : 0;
  const prevTrendScroll = preserve ? document.getElementById('trend-scroll-box')?.scrollLeft ?? 0 : 0;

  const activeEl = document.activeElement as HTMLInputElement | null;
  const focusId = activeEl?.id || '';
  const selStart = activeEl && 'selectionStart' in activeEl ? activeEl.selectionStart : null;
  const selEnd = activeEl && 'selectionEnd' in activeEl ? activeEl.selectionEnd : null;

  const currentId = state.session?.conversationId || '';
  const fleetCount = state.fleet?.memberCount || 1;

  root.innerHTML = `
    <header class="topbar">
      <div class="top-left">
        <span class="brand-dot"></span>
        <h1>Context Insight</h1>
        <nav class="tabs">
          <button class="tab-btn ${state.tab === 'context' ? 'active' : ''}" data-action="switch-tab" data-tab="context">📊 上下文</button>
          <button class="tab-btn ${state.tab === 'fleet' ? 'active' : ''}" data-action="switch-tab" data-tab="fleet">🚢 编队${fleetCount > 1 ? ` (${fleetCount})` : ''}</button>
          <button class="tab-btn ${state.tab === 'insights' ? 'active' : ''}" data-action="switch-tab" data-tab="insights">🗂️ 洞察</button>
        </nav>
      </div>
      <div class="top-right">
        <select id="session-select" class="select-sm" title="切换分析的 Antigravity 会话">
          ${state.sessions
            .map(
              (s) =>
                `<option value="${esc(s.conversationId)}" ${s.conversationId === currentId ? 'selected' : ''}>${s.isSubagent ? '↳ ' : ''}${esc(s.title.slice(0, 42))} (${fmtTok(s.stats.peakContext)})</option>`,
            )
            .join('')}
        </select>
        <button class="btn btn-xs btn-ghost" data-action="refresh" title="重新读取会话日志">↻</button>
      </div>
    </header>
    <main class="main-body">
      ${
        state.loading && !state.session && !state.insights
          ? '<div class="empty-panel">正在读取 Antigravity 会话日志…</div>'
          : state.tab === 'insights'
            ? renderInsightsView()
            : state.tab === 'fleet'
              ? renderFleetView()
              : renderContextView()
      }
    </main>
    <div id="toast" class="toast ${state.toast ? 'show' : ''}">${esc(state.toast)}</div>
  `;

  if (preserve) {
    const mainEl = document.getElementById('main-scroll');
    if (mainEl) mainEl.scrollTop = prevMainScroll;
    const trendEl = document.getElementById('trend-scroll-box');
    if (trendEl) trendEl.scrollLeft = prevTrendScroll;
  }

  if (opts.scrollToId) {
    const targetEl = document.getElementById(opts.scrollToId);
    if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  if (focusId) {
    const next = document.getElementById(focusId) as HTMLInputElement | null;
    if (next) {
      next.focus();
      if (selStart !== null && selEnd !== null && typeof next.setSelectionRange === 'function') {
        try {
          next.setSelectionRange(selStart, selEnd);
        } catch {
          // ignore
        }
      }
    }
  }
}

// Wheel handling for Context Timeline (Overview zoom / Shift+wheel pan / Bar horizontal scroll)
document.addEventListener(
  'wheel',
  (e) => {
    const box = (e.target as HTMLElement | null)?.closest('#trend-scroll-box') as HTMLElement | null;
    if (!box) return;
    if (e.ctrlKey || e.metaKey) return;

    if (state.trendOverview) {
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        box.scrollLeft += e.deltaX || e.deltaY;
        return;
      }
      e.preventDefault();
      const rect = box.getBoundingClientRect();
      const pointerX = e.clientX - rect.left + box.scrollLeft;
      const ratio = box.scrollWidth > 0 ? pointerX / box.scrollWidth : 0.5;
      const factor = e.deltaY < 0 ? 1.25 : 0.8;
      const nextZoom = Math.max(1, Math.min(20, Number((state.overviewZoom * factor).toFixed(2))));
      if (nextZoom !== state.overviewZoom) {
        state.overviewZoom = nextZoom;
        render({ preserveScroll: true });
        const nextBox = document.getElementById('trend-scroll-box');
        if (nextBox) {
          nextBox.scrollLeft = Math.max(0, ratio * nextBox.scrollWidth - (e.clientX - rect.left));
        }
      }
    } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      if (box.scrollWidth > box.clientWidth) {
        e.preventDefault();
        box.scrollLeft += e.deltaY;
      }
    }
  },
  { passive: false },
);

document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement | HTMLSelectElement;
  if (t.id === 'session-select' && t.value) {
    void loadSession(t.value);
  } else if (t.id === 'curve-select') {
    state.trendCurve = (t.value as CurveMetric) || 'none';
    savePrefs();
    render({ preserveScroll: true });
  } else if (t.id === 'ins-sort-select') {
    state.insightsSort = (t.value as any) || 'tokens';
    render({ preserveScroll: true });
  } else if (t.id === 'low-cache-check') {
    state.onlyLowCache = (t as HTMLInputElement).checked;
    render({ preserveScroll: true });
  }
});

document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'browser-search') {
    state.browserSearch = t.value;
    state.browserPageLimit = 100;
    render({ preserveScroll: true });
  } else if (t.id === 'file-search') {
    state.fileSearch = t.value;
    render({ preserveScroll: true });
  } else if (t.id === 'cmd-search') {
    state.cmdSearch = t.value;
    render({ preserveScroll: true });
  } else if (t.id === 'fleet-search') {
    state.fleetSearch = t.value;
    render({ preserveScroll: true });
  } else if (t.id === 'ins-search') {
    state.insightsSearch = t.value;
    render({ preserveScroll: true });
  }
});

function jumpToBrowserItem(id: string) {
  if (!id || !state.session) return;
  state.subTab = 'browser';
  state.browserCat = 'all';
  state.browserSearch = '';
  state.browserDelta = false;
  state.pinnedIndex = -1;
  state.highlightBrowserId = id;
  state.expandedBrowserIds.add(id);

  // Ensure item is within current page limit
  const total = state.session.browserItems.length;
  const idx = state.session.browserItems.findIndex((it) => it.id === id);
  if (idx >= 0) {
    const revPos = total - idx;
    if (revPos > state.browserPageLimit) state.browserPageLimit = revPos + 20;
    const item = state.session.browserItems[idx];
    if (item.bodyTrimmed) void fetchBrowserItemFull(id);
  }
  render({ preserveScroll: true, scrollToId: `bi-${id}` });
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const el = target.closest('[data-action]') as HTMLElement | null;
  if (!el) return;
  if (el.dataset.stop === '1') e.stopPropagation();

  const act = el.dataset.action;
  switch (act) {
    case 'switch-tab': {
      const next = el.dataset.tab as 'context' | 'fleet' | 'insights';
      state.tab = next;
      if (next === 'insights' && !state.insights) void loadInsights();
      else render({ preserveScroll: false });
      break;
    }
    case 'refresh':
      if (state.tab === 'insights') void loadInsights();
      else void loadSession(state.session?.conversationId || '');
      break;
    case 'trend-gran':
      state.trendGranularity = (el.dataset.val as 'step' | 'turn') || 'step';
      state.pinnedIndex = -1;
      state.overviewZoom = 1;
      savePrefs();
      render({ preserveScroll: true });
      break;
    case 'trend-mode':
      state.trendMode = (el.dataset.val as 'total' | 'delta') || 'total';
      state.trendOverview = false;
      state.browserDelta = state.trendMode === 'delta';
      savePrefs();
      render({ preserveScroll: true });
      break;
    case 'toggle-overview':
      state.trendOverview = !state.trendOverview;
      state.overviewZoom = 1;
      savePrefs();
      render({ preserveScroll: true });
      break;
    case 'reset-zoom':
      state.overviewZoom = 1;
      render({ preserveScroll: true });
      break;
    case 'focus-comp': {
      const val = (el.dataset.val || '') as '' | CompKey;
      state.focusedCompKey = state.focusedCompKey === val ? '' : val;
      render({ preserveScroll: true });
      break;
    }
    case 'pin-bar':
      state.pinnedIndex = Number(el.dataset.idx ?? -1);
      render({ preserveScroll: true });
      break;
    case 'pin-flag':
      state.pinnedIndex = Number(el.dataset.idx ?? -1);
      if (state.trendOverview) state.trendOverview = false;
      render({ preserveScroll: true });
      break;
    case 'unpin-bar':
      state.pinnedIndex = -1;
      state.browserDelta = false;
      render({ preserveScroll: true });
      break;
    case 'jump-step': {
      const targetStep = Number(el.dataset.step || 0);
      if (state.session && targetStep > 0) {
        state.trendGranularity = 'step';
        state.trendOverview = false;
        const idx = state.session.stepSeries.findIndex((p) => p.step >= targetStep);
        state.pinnedIndex = idx >= 0 ? idx : state.session.stepSeries.length - 1;
        render({ preserveScroll: true });
      }
      break;
    }
    case 'jump-browser': {
      const id = el.dataset.id || '';
      if (id) jumpToBrowserItem(id);
      break;
    }
    case 'sub-tab':
      state.subTab = (el.dataset.val as any) || 'browser';
      if (state.session && state.fullDetailLoadedFor !== state.session.conversationId) {
        void loadSession(state.session.conversationId);
      } else {
        render({ preserveScroll: true });
      }
      break;
    case 'toggle-browser-delta':
      state.browserDelta = !state.browserDelta;
      state.browserPageLimit = 100;
      savePrefs();
      render({ preserveScroll: true });
      break;
    case 'browser-view':
      state.browserView = (el.dataset.val as 'list' | 'dna') || 'list';
      savePrefs();
      render({ preserveScroll: true });
      break;
    case 'body-mode':
      state.browserBodyMode = (el.dataset.val as 'raw' | 'md') || 'raw';
      savePrefs();
      render({ preserveScroll: true });
      break;
    case 'browser-more':
      state.browserPageLimit += 100;
      render({ preserveScroll: true });
      break;
    case 'browser-all':
      state.browserPageLimit = (state.session?.browserItems.length || 1000) + 100;
      render({ preserveScroll: true });
      break;
    case 'browser-cat':
      state.browserCat = el.dataset.val || 'all';
      state.assistantKind = 'all';
      state.browserPageLimit = 100;
      render({ preserveScroll: true });
      break;
    case 'asst-kind':
      state.assistantKind = el.dataset.val || 'all';
      render({ preserveScroll: true });
      break;
    case 'toggle-browser': {
      const id = el.dataset.id || '';
      if (state.session && state.fullDetailLoadedFor !== state.session.conversationId) {
        state.expandedBrowserIds.add(id);
        void loadSession(state.session.conversationId);
        return;
      }
      if (state.expandedBrowserIds.has(id)) {
        state.expandedBrowserIds.delete(id);
      } else {
        state.expandedBrowserIds.add(id);
        const item = state.session?.browserItems.find((x) => x.id === id);
        if (item?.bodyTrimmed) void fetchBrowserItemFull(id);
      }
      render({ preserveScroll: true });
      break;
    }
    case 'event-filter':
      state.eventFilter = el.dataset.val || 'all';
      render({ preserveScroll: true });
      break;
    case 'file-filter':
      state.fileFilter = (el.dataset.val as any) || 'all';
      render({ preserveScroll: true });
      break;
    case 'toggle-file': {
      const p = el.dataset.path || '';
      if (state.expandedFilePaths.has(p)) state.expandedFilePaths.delete(p);
      else state.expandedFilePaths.add(p);
      render({ preserveScroll: true });
      break;
    }
    case 'open-file':
      if (el.dataset.uri) void openFileInPane(el.dataset.uri);
      break;
    case 'cmd-status': {
      const v = (el.dataset.val as 'all' | 'ok' | 'error' | 'bg') || 'all';
      state.cmdStatusFilter = state.cmdStatusFilter === v && v !== 'all' ? 'all' : v;
      render({ preserveScroll: true });
      break;
    }
    case 'cmd-prog': {
      const p = el.dataset.val || '';
      state.cmdProgFilter = state.cmdProgFilter === p ? '' : p;
      render({ preserveScroll: true });
      break;
    }
    case 'cmd-reset':
      state.cmdStatusFilter = 'all';
      state.cmdProgFilter = '';
      state.cmdSearch = '';
      render({ preserveScroll: true });
      break;
    case 'toggle-cmd': {
      const st = Number(el.dataset.step || 0);
      if (state.session && state.fullDetailLoadedFor !== state.session.conversationId) {
        state.expandedCmdSteps.add(st);
        void loadSession(state.session.conversationId);
        return;
      }
      if (state.expandedCmdSteps.has(st)) state.expandedCmdSteps.delete(st);
      else state.expandedCmdSteps.add(st);
      render({ preserveScroll: true });
      break;
    }
    case 'select-member': {
      const id = el.dataset.id || '';
      state.selectedMemberId = state.selectedMemberId === id ? '' : id;
      render({ preserveScroll: true });
      break;
    }
    case 'clear-member':
      state.selectedMemberId = '';
      render({ preserveScroll: true });
      break;
    case 'fleet-kind':
      state.fleetKindFilter = el.dataset.val || 'all';
      render({ preserveScroll: true });
      break;
    case 'toggle-fleet-ev': {
      const id = el.dataset.id || '';
      if (state.expandedFleetEventIds.has(id)) state.expandedFleetEventIds.delete(id);
      else state.expandedFleetEventIds.add(id);
      render({ preserveScroll: true });
      break;
    }
    case 'open-session': {
      const id = el.dataset.id || '';
      if (id) void loadSession(id, true);
      break;
    }
    case 'ins-range':
      void loadInsights((el.dataset.val as any) || '30d', '');
      break;
    case 'pick-day': {
      const d = el.dataset.day || '';
      void loadInsights(state.insightsRange, state.insightsDay === d ? '' : d);
      break;
    }
    case 'clear-day':
      void loadInsights(state.insightsRange, '');
      break;
    case 'ins-sort':
      state.insightsSort = (el.dataset.val as any) || 'tokens';
      render({ preserveScroll: true });
      break;
    case 'ins-view-mode':
      state.insightsViewMode = (el.dataset.val as 'sessions' | 'projects') || 'sessions';
      render({ preserveScroll: true });
      break;
    case 'ins-project':
      state.insightsProject = el.dataset.val || 'all';
      render({ preserveScroll: true });
      break;
    case 'drill-project':
      state.insightsProject = el.dataset.val || 'all';
      state.insightsViewMode = 'sessions';
      render({ preserveScroll: true });
      break;
    case 'toggle-parent': {
      const id = el.dataset.id || '';
      if (state.expandedParentIds.has(id)) state.expandedParentIds.delete(id);
      else state.expandedParentIds.add(id);
      render({ preserveScroll: true });
      break;
    }
  }
});

// Register handlers BEFORE connect()
app.ontoolinput = ({ arguments: args }) => {
  if (args && typeof args === 'object') {
    const t = (args as Record<string, unknown>).tab;
    if (t === 'context' || t === 'fleet' || t === 'insights') state.tab = t;
  }
  state.loading = true;
  render({ preserveScroll: false });
};

app.ontoolresult = (result) => {
  const data = result.structuredContent as any;
  if (data) {
    if (data.initialTab) state.tab = data.initialTab;
    if (data.session) state.session = data.session;
    if (data.fleet) state.fleet = data.fleet;
    if (Array.isArray(data.sessions)) state.sessions = data.sessions;
    if (data.insights) state.insights = data.insights;
  }
  state.loading = false;
  render({ preserveScroll: false });
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  render({ preserveScroll: false });
  try {
    await app.connect();
    const ctx = app.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    window.setTimeout(() => {
      if (state.loading && !state.session) {
        void loadSession('');
        void loadInsights(state.insightsRange, '');
      }
    }, 350);
  } catch (err: any) {
    state.loading = false;
    showToast(`MCP App 连接失败：${err?.message || err}`);
    render({ preserveScroll: false });
  }
}

void init();
