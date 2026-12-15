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

interface StepBriefInput {
  tag: string;
  label: string;
  tokens: number;
  id: string;
  kind: string;
}

interface StepBriefCall {
  name: string;
  arg: string;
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
  cacheRate: number | null;
  cacheRateValid?: boolean;
  deltaTokens: number;
  categoryDeltas?: Partial<Record<CompKey, number>>;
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
    isTurnFirst?: boolean;
    user: string;
    turnUser?: string;
    userId?: string;
    inSummary: string;
    inId?: string;
    inputs?: StepBriefInput[];
    inputsMore?: number;
    thinking?: string;
    responseText?: string;
    calls?: StepBriefCall[];
    callsMore?: number;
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
    hasCacheReporting?: boolean;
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
  topSkills: Array<{ name: string; count: number; lastStep?: number; lastTs?: string; browserId?: string; tokens?: number }>;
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
  hasCacheReporting?: boolean;
  peakContext: number;
  quotaBucket?: 'gemini' | 'claude' | '';
  geminiQuotaPct: number;
  quotaMeasuredPct?: number;
  quotaEstimatedPct?: number;
  quotaSource?: 'measured' | 'hybrid' | 'estimated' | 'none';
  quotaCoveragePct?: number;
  quotaSamples?: number;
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
  hasCacheReporting?: boolean;
  geminiQuotaPct: number;
  quotaMeasuredPct?: number;
  quotaEstimatedPct?: number;
  quotaSource?: 'measured' | 'hybrid' | 'estimated' | 'none';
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
    tier?: string;
    calibrated: boolean;
    tokensPer1Pct: number;
    ledgerEnabled?: boolean;
    ledgerSamples?: number;
    regressionFitted?: boolean;
    regressionR2?: number;
    regressionSamples?: number;
    relWeights?: { in: number; cache: number; out: number };
    buckets?: Record<
      string,
      {
        available: boolean;
        remainingPct: number | null;
        consumedPct: number | null;
        resetTime: string;
        calibrated: boolean;
        tokensPer1Pct: number;
        windowCount?: number;
        regressionFitted?: boolean;
        regressionR2?: number;
        regressionSamples?: number;
      }
    >;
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
  topSkills: Array<{ name: string; count: number; lastStep?: number; lastTs?: string; browserId?: string; tokens?: number }>;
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
  failedItemIds: new Map<string, string>(),
  copyStatus: new Map<string, 'ok' | 'err'>(),
  highlightBrowserId: '',
  openPickerId: '' as '' | 'session' | 'curve' | 'sort',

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

const app = new App({ name: 'Context Insight', version: '1.4.0' }, {});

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

function renderMiniCompBar(comp: Partial<Composition> | undefined, height = 8, clickable = false): string {
  const total = COMP_META.reduce((acc, m) => acc + Math.max(0, Number(comp?.[m.key] || 0)), 0);
  if (total <= 0) {
    return `<div class="comp-bar" style="height:${height}px"><div class="comp-empty"></div></div>`;
  }
  const segs = COMP_META.map((m) => {
    const v = Math.max(0, Number(comp?.[m.key] || 0));
    if (v <= 0) return '';
    const pct = (v / total) * 100;
    const dim = state.focusedCompKey && state.focusedCompKey !== m.key ? 'opacity:0.25;' : '';
    const tip = `${m.label}: ${fmtTok(v)} (${pct.toFixed(1)}%)${clickable ? ' · 点击查看对应内容' : ''}`;
    if (clickable) {
      return `<button type="button" class="comp-seg comp-seg-btn" style="width:${pct.toFixed(2)}%;background:${m.color};${dim}" data-action="comp-bar-jump" data-val="${m.key}" title="${esc(tip)}" aria-label="${esc(tip)}"></button>`;
    }
    return `<div class="comp-seg" style="width:${pct.toFixed(2)}%;background:${m.color};${dim}" title="${esc(tip)}"></div>`;
  }).join('');
  return `<div class="comp-bar ${clickable ? 'comp-bar-interactive' : ''}" style="height:${height}px">${segs}</div>`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightEscapedText(raw: string, query: string): { html: string; count: number } {
  const escaped = esc(raw);
  const q = query.trim();
  if (!q) return { html: escaped, count: 0 };
  const rx = new RegExp(escapeRegExp(esc(q)), 'gi');
  let count = 0;
  const html = escaped.replace(rx, (m) => {
    count += 1;
    return `<mark class="hl-mark">${m}</mark>`;
  });
  return { html, count };
}

function highlightRenderedHtml(renderedHtml: string, query: string): { html: string; count: number } {
  const q = query.trim();
  if (!q) return { html: renderedHtml, count: 0 };
  const rx = new RegExp(escapeRegExp(esc(q)), 'gi');
  let count = 0;
  const html = renderedHtml
    .split(/(<[^>]+>)/g)
    .map((part) => {
      if (part.startsWith('<') && part.endsWith('>')) return part;
      return part.replace(rx, (m) => {
        count += 1;
        return `<mark class="hl-mark">${m}</mark>`;
      });
    })
    .join('');
  return { html, count };
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to textarea fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatCacheRateLabel(rate: number | null | undefined, valid?: boolean): string {
  if (valid === false || rate === null || rate === undefined || !Number.isFinite(rate)) return '未上报';
  return `${rate.toFixed(1)}%`;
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
  state.failedItemIds.delete(itemId);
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
      state.failedItemIds.delete(itemId);
    } else {
      const errMsg = String(data?.error || '未返回完整正文');
      state.failedItemIds.set(itemId, errMsg);
    }
  } catch (err: any) {
    const errMsg = String(err?.message || err || '网络或工具调用失败');
    state.failedItemIds.set(itemId, errMsg);
    showToast(`加载条目正文失败：${errMsg}`);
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

function getCurveValues(series: StepPoint[]): { vals: Array<number | null>; maxY: number; padR: number } {
  if (state.trendCurve === 'none' || series.length === 0) {
    return { vals: [], maxY: 1, padR: 16 };
  }
  const vals: Array<number | null> = series.map((p) => {
    if (state.trendCurve === 'cache') {
      return p.cacheRateValid !== false && typeof p.cacheRate === 'number' && p.promptTokens > 0 ? p.cacheRate : null;
    }
    if (state.trendCurve === 'duration') return typeof p.durationSec === 'number' ? p.durationSec : null;
    return typeof p.throughputTps === 'number' ? p.throughputTps : null;
  });
  const numeric = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  if (numeric.length === 0) return { vals, maxY: 1, padR: 18 };
  const maxY =
    state.trendCurve === 'cache'
      ? 100
      : Math.max(state.trendCurve === 'duration' ? 2 : 50, ...numeric) * 1.08;
  const fmtRight = (v: number, isTop: boolean) => {
    if (state.trendCurve === 'cache') return `${Math.round(v)}%`;
    if (state.trendCurve === 'duration') return `${v.toFixed(1)}s`;
    return `${Math.round(v)}${isTop ? ' t/s' : ''}`;
  };
  const labels = [0, 0.5, 1].map((t) => fmtRight(maxY * t, t === 1));
  const maxChars = Math.max(...labels.map((l) => l.length));
  const padR = Math.max(36, Math.round(maxChars * 6.4 + 14));
  return { vals, maxY, padR };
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
  const { vals, maxY } = getCurveValues(series);
  const numeric = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  if (numeric.length === 0) return '';

  const color =
    state.trendCurve === 'cache' ? '#10b981' : state.trendCurve === 'duration' ? '#f97316' : '#06b6d4';

  const segments: string[][] = [];
  let curSeg: string[] = [];
  const dots: string[] = [];
  for (let i = 0; i < series.length; i++) {
    const v = vals[i];
    if (v === null) {
      if (curSeg.length > 0) {
        segments.push(curSeg);
        curSeg = [];
      }
      continue;
    }
    const x = xAt(i);
    const y = padT + innerH * (1 - Math.min(1, Math.max(0, v / maxY)));
    curSeg.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    if (series.length <= 120) {
      const label = state.trendCurve === 'cache' ? `${v.toFixed(1)}%` : state.trendCurve === 'duration' ? `${v.toFixed(1)}s` : `${v.toFixed(0)} tok/s`;
      dots.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.4" fill="${color}" stroke="var(--color-background-primary,#fff)" stroke-width="1"><title>${esc(label)}</title></circle>`,
      );
    }
  }
  if (curSeg.length > 0) segments.push(curSeg);

  const axisX = chartW - padR + 6;
  const fmtRight = (v: number) =>
    state.trendCurve === 'cache' ? `${Math.round(v)}%` : state.trendCurve === 'duration' ? `${v.toFixed(1)}s` : `${Math.round(v)}`;
  const rightAxis = [0, 0.5, 1]
    .map((t) => {
      const y = padT + innerH * (1 - t);
      return `<text x="${axisX}" y="${(y + 3).toFixed(1)}" text-anchor="start" class="axis-lbl axis-nowrap" style="fill:${color}">${fmtRight(maxY * t)}${t === 1 && state.trendCurve === 'throughput' ? ' t/s' : ''}</text>`;
    })
    .join('');

  const polylines = segments
    .filter((seg) => seg.length > 1)
    .map(
      (seg) =>
        `<polyline points="${seg.join(' ')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" opacity="0.92" pointer-events="none"/>`,
    )
    .join('');

  return `
    ${rightAxis}
    ${polylines}
    ${dots.join('')}
  `;
}

function renderOverviewRibbon(s: SessionDetail, series: StepPoint[], activeIdx: number): string {
  const count = series.length;
  const baseW = 680;
  const zoom = Math.max(1, Math.min(20, state.overviewZoom));
  const padL = 46;
  const padR = getCurveValues(series).padR;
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
        <rect x="${(x - colW / 2).toFixed(1)}" y="${padT}" width="${colW.toFixed(1)}" height="${innerH}" fill="transparent" class="bar-hit" data-action="pin-bar" data-idx="${i}" data-tip-step="${i}"/>
        ${selLine}${flagMarkup}${xLbl}
      `;
    })
    .join('');

  const curveSvg = renderOverlayCurve(series, xAt, padT, innerH, chartW, padR);

  return `
    <div class="overview-hint">
      <span>总览色带：滚轮横向缩放 · Shift+滚轮平移 · 点击色带高亮分类 · 悬停查看步骤详情</span>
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
    const padR = getCurveValues(series).padR;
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
          const hoverOutline = `<rect class="bar-hover-ring" x="${x - 1.5}" y="${padT}" width="${barW + 3}" height="${innerH}" fill="none" rx="2"/>`;
          const xLbl =
            count <= 16 || i === 0 || i === count - 1 || i % Math.ceil(count / 12) === 0
              ? `<text x="${x + barW / 2}" y="${chartH - 5}" text-anchor="middle" class="axis-lbl">${state.trendGranularity === 'turn' ? `T${p.turn}` : `#${p.seq || i + 1}`}</text>`
              : '';

          return `<g class="bar-hit" data-action="pin-bar" data-idx="${i}" data-tip-step="${i}">
            <rect x="${x - 1}" y="${padT}" width="${barW + 2}" height="${innerH}" fill="transparent"/>
            ${rects}${hoverOutline}${selRect}${xLbl}
          </g>${flagsMarkup}`;
        })
        .join('');
    } else {
      const DELTA_POW = 0.55;
      const maxAbs = Math.max(1000, ...series.map((p) => Math.abs(p.deltaTokens || 0)));
      const midY = padT + innerH / 2;
      const halfH = innerH / 2 - 4;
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
          const norm = Math.min(1, Math.abs(d) / maxAbs);
          const h = d === 0 ? 1.5 : Math.max(3, Math.pow(norm, DELTA_POW) * halfH);
          let barShapes = '';
          let topY = midY;

          if (d > 0) {
            const posCats = COMP_META.map((m) => ({
              m,
              v: Math.max(0, Number(p.categoryDeltas?.[m.key] || 0)),
            })).filter((c) => c.v > 0);
            const posSum = posCats.reduce((a, c) => a + c.v, 0);
            if (posSum > 0) {
              // Power-scale segment weights slightly too so small injections remain visible
              const weights = posCats.map((c) => Math.pow(c.v / posSum, 0.72));
              const wSum = weights.reduce((a, w) => a + w, 0) || 1;
              let curY = midY;
              barShapes = posCats
                .map((c, ci) => {
                  const segH = Math.max(1.2, (weights[ci] / wSum) * h);
                  curY -= segH;
                  const op = state.focusedCompKey && state.focusedCompKey !== c.m.key ? 0.2 : 1;
                  return `<rect x="${x}" y="${curY.toFixed(1)}" width="${barW}" height="${segH.toFixed(1)}" fill="${c.m.color}" fill-opacity="${op}" rx="1"/>`;
                })
                .join('');
              topY = curY;
            } else {
              topY = midY - h;
              barShapes = `<rect x="${x}" y="${topY.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" fill="#0ea5e9" rx="2"/>`;
            }
          } else if (d < 0) {
            barShapes = `<rect x="${x}" y="${midY.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" fill="#10b981" rx="2"/>`;
          } else {
            barShapes = `<rect x="${x}" y="${(midY - 1).toFixed(1)}" width="${barW}" height="2" fill="rgba(128,128,128,0.35)" rx="1"/>`;
          }

          const flagsMarkup = renderFlagsForBar(p, i, x, Math.min(topY, midY));
          const isSel = i === activeIdx;
          const selRect = isSel
            ? `<rect x="${x - 1.5}" y="${padT}" width="${barW + 3}" height="${innerH}" fill="none" stroke="var(--color-ring-primary, #4f46e5)" stroke-width="1.6" rx="2"/>`
            : '';
          const hoverOutline = `<rect class="bar-hover-ring" x="${x - 1.5}" y="${padT}" width="${barW + 3}" height="${innerH}" fill="none" rx="2"/>`;
          const xLbl =
            count <= 16 || i === 0 || i === count - 1 || i % Math.ceil(count / 12) === 0
              ? `<text x="${x + barW / 2}" y="${chartH - 5}" text-anchor="middle" class="axis-lbl">${state.trendGranularity === 'turn' ? `T${p.turn}` : `#${p.seq || i + 1}`}</text>`
              : '';
          return `<g class="bar-hit" data-action="pin-bar" data-idx="${i}" data-tip-step="${i}">
            <rect x="${x - 1}" y="${padT}" width="${barW + 2}" height="${innerH}" fill="transparent"/>
            ${barShapes}${hoverOutline}${selRect}${xLbl}
          </g>${flagsMarkup}`;
        })
        .join('');
    }

    const curveSvg = renderOverlayCurve(series, xAt, padT, innerH, chartW, padR);
    chartHtml = `
      ${isDelta ? '<div class="overview-hint"><span>Δ 增量视图：柱高与分段采用幂指数缩放以突出小额注入（悬停查看真实分类净增减）</span></div>' : ''}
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

  // Signed category deltas (both growth and shrink!)
  const deltaEntries = COMP_META.map((m) => ({
    m,
    v: Number(active.categoryDeltas?.[m.key] || 0),
  }))
    .filter((x) => x.v !== 0)
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const deltaChipsHtml =
    deltaEntries.length > 0
      ? `<div class="delta-cat-row">
          <span class="brief-tag">Δ 分类</span>
          <div class="delta-cat-list">
            ${deltaEntries
              .map(
                ({ m, v }) =>
                  `<span class="delta-pill ${v < 0 ? 'neg' : 'pos'}"><span class="dot" style="background:${m.color}"></span>${esc(m.label)} <strong>${v > 0 ? '+' : ''}${fmtTok(v)}</strong></span>`,
              )
              .join('')}
          </div>
        </div>`
      : '';

  const b = active.brief || ({} as StepPoint['brief']);
  const showUserRow = Boolean(b.user);
  const inputsList = b.inputs || [];
  const inputsRowHtml =
    inputsList.length > 0
      ? `<div class="brief-row brief-row-wrap">
          <span class="brief-tag">In</span>
          <div class="brief-pills">
            ${inputsList
              .map((inp) => {
                const isSkill = inp.kind === 'skills' || inp.tag === 'Skill';
                return `<button type="button" class="brief-chip ${isSkill ? 'brief-chip-skill' : ''}" data-action="jump-browser" data-id="${esc(inp.id)}" title="点击在上下文浏览器定位该输入 (${fmtTok(inp.tokens)} tok)">
                  <span class="brief-chip-tag">${esc(inp.tag)}</span>
                  <span class="brief-chip-lbl">${esc(inp.label)}</span>
                  <span class="brief-chip-tok">${fmtTok(inp.tokens)}</span>
                </button>`;
              })
              .join('')}
            ${(b.inputsMore || 0) > 0 ? `<span class="brief-more">+${b.inputsMore} 项</span>` : ''}
          </div>
        </div>`
      : !showUserRow
        ? `<div class="brief-row">
            <span class="brief-tag">In</span>
            <span class="brief-txt muted">${esc(b.inSummary || '延续上一步上下文')}</span>
          </div>`
        : '';

  const thinkingRowHtml = b.thinking
    ? `<div class="brief-row ${b.responseId ? 'brief-jump' : ''}" ${b.responseId ? `data-action="jump-browser" data-id="${esc(b.responseId)}" title="点击查看完整思考过程"` : ''}>
        <span class="brief-tag tag-think">Think</span>
        <span class="brief-txt">${esc(b.thinking)}</span>
        ${b.responseId ? '<span class="brief-go">定位 →</span>' : ''}
      </div>`
    : '';

  const respText = b.responseText ?? (!b.calls?.length && !b.thinking ? b.response : '');
  const respRowHtml = respText
    ? `<div class="brief-row ${b.responseId ? 'brief-jump' : ''}" ${b.responseId ? `data-action="jump-browser" data-id="${esc(b.responseId)}" title="点击查看完整模型回复"` : ''}>
        <span class="brief-tag tag-resp">Resp</span>
        <span class="brief-txt">${esc(respText)}</span>
        ${b.responseId ? '<span class="brief-go">定位 →</span>' : ''}
      </div>`
    : '';

  const callsList = b.calls || [];
  const callsRowHtml =
    callsList.length > 0
      ? `<div class="brief-row brief-row-wrap ${b.responseId ? 'brief-jump' : ''}" ${b.responseId ? `data-action="jump-browser" data-id="${esc(b.responseId)}" title="点击查看本步工具调用详情"` : ''}>
          <span class="brief-tag tag-call">Calls</span>
          <div class="brief-pills">
            ${callsList
              .map(
                (c) =>
                  `<span class="call-pill"><strong>${esc(c.name)}</strong>${c.arg ? `<span class="call-sep">›</span><span class="call-arg">${esc(c.arg)}</span>` : ''}</span>`,
              )
              .join('')}
            ${(b.callsMore || 0) > 0 ? `<span class="brief-more">+${b.callsMore}</span>` : ''}
          </div>
          ${b.responseId ? '<span class="brief-go">定位 →</span>' : ''}
        </div>`
      : '';

  const cacheText = formatCacheRateLabel(active.cacheRate, active.cacheRateValid);

  return `
    ${chartHtml}
    <div class="step-brief">
      <div class="brief-head">
        <span class="brief-title-wrap">
          <strong>${state.trendGranularity === 'turn' ? `第 ${active.turn} 轮` : `第 ${active.turn} 轮 · 第 ${active.seq || activeIdx + 1} 步 (Step #${active.step})`}</strong>
          <code>${esc(active.model)}</code>
          ${durChip}${tpsChip}
          ${state.pinnedIndex >= 0 ? '<button class="btn btn-xs btn-ghost" data-action="unpin-bar">取消固定</button>' : ''}
        </span>
        <span class="brief-metrics">
          Prompt <strong>${active.promptTokens.toLocaleString()}</strong> ·
          Cache <strong>${active.cacheReadTokens.toLocaleString()}</strong> (${cacheText}) ·
          Output <strong>${active.outputTokens.toLocaleString()}</strong> ·
          Delta <strong class="${active.deltaTokens < 0 ? 'txt-ok' : ''}">${active.deltaTokens >= 0 ? '+' : ''}${fmtTok(active.deltaTokens)}</strong>
        </span>
      </div>
      ${flagChips ? `<div class="flag-row">${flagChips}</div>` : ''}
      ${deltaChipsHtml}
      ${
        showUserRow
          ? `<div class="brief-row ${b.userId ? 'brief-jump' : ''}" ${b.userId ? `data-action="jump-browser" data-id="${esc(b.userId)}" title="点击在上下文浏览器定位该消息"` : ''}>
              <span class="brief-tag tag-user">User</span>
              <span class="brief-txt">${esc(b.user)}</span>
              ${b.userId ? '<span class="brief-go">定位 →</span>' : ''}
            </div>`
          : ''
      }
      ${inputsRowHtml}
      ${thinkingRowHtml}
      ${respRowHtml}
      ${callsRowHtml}
    </div>
  `;
}

function getBrowserItemCopyText(it: BrowserItem): string {
  const parts: string[] = [];
  if (it.thinking) parts.push(`## Thinking\n${it.thinking}`);
  if (it.toolCalls && it.toolCalls.length > 0) {
    parts.push(
      `## Tool Calls\n${it.toolCalls.map((tc) => `${tc.name}: ${tc.argsPreview}`).join('\n')}`,
    );
  }
  if (it.argsPreview) parts.push(`## Args\n${it.argsPreview}`);
  const mainBody = it.answer || it.content || it.preview || '';
  if (mainBody) parts.push(mainBody);
  return parts.join('\n\n');
}

function renderBrowserBody(it: BrowserItem): string {
  if (state.loadingItemIds.has(it.id)) {
    return '<div class="body-state-box">⏳ 正在按需加载完整内容…</div>';
  }
  const loadErr = state.failedItemIds.get(it.id);
  const q = state.browserSearch.trim();
  let totalHits = 0;

  const renderText = (txt: string) => {
    if (state.browserBodyMode === 'md') {
      const md = renderSimpleMarkdown(txt);
      const hi = highlightRenderedHtml(md, q);
      totalHits += hi.count;
      return hi.html;
    }
    const hi = highlightEscapedText(txt, q);
    totalHits += hi.count;
    return `<pre class="code-pre">${hi.html}</pre>`;
  };

  const thinkingHtml = it.thinking ? `<div class="sub-lbl">思考 (Thinking)</div>${renderText(it.thinking)}` : '';
  const callsHtml =
    it.toolCalls && it.toolCalls.length > 0
      ? `<div class="sub-lbl">工具调用 (${it.toolCalls.length})</div>
         ${it.toolCalls
           .map((tc) => {
             const hi = highlightEscapedText(tc.argsPreview, q);
             totalHits += hi.count;
             return `<div class="tc-box"><strong>${esc(tc.name)}</strong><pre class="code-pre">${hi.html}</pre></div>`;
           })
           .join('')}`
      : '';
  const argsHtml = it.argsPreview
    ? (() => {
        const hi = highlightEscapedText(it.argsPreview, q);
        totalHits += hi.count;
        return `<div class="sub-lbl">调用参数</div><pre class="code-pre">${hi.html}</pre>`;
      })()
    : '';
  const mainBody = it.answer || it.content || '';
  const mainHtml = mainBody
    ? `<div class="sub-lbl">正文内容</div>${renderText(mainBody)}`
    : it.preview
      ? `<div class="sub-lbl">摘要</div>${renderText(it.preview)}`
      : '<div class="body-state-box muted">该条目无正文内容。</div>';

  const lineCount = mainBody ? mainBody.split('\n').length : 0;
  const cpState = state.copyStatus.get(it.id);
  const cpLabel = cpState === 'ok' ? '✓ 已复制' : cpState === 'err' ? '✕ 复制失败' : '📋 复制';
  const cpClass = cpState === 'ok' ? 'chip-ok' : cpState === 'err' ? 'chip-err' : '';

  return `
    ${
      loadErr
        ? `<div class="body-state-box error">
            <span>⚠ 加载完整正文失败：${esc(loadErr)}</span>
            <button type="button" class="btn btn-xs btn-secondary" data-action="retry-browser-item" data-id="${esc(it.id)}">重试加载</button>
          </div>`
        : it.bodyTrimmed
          ? `<div class="body-state-box">
              <span>当前显示摘要（长会话已折叠旧正文）</span>
              <button type="button" class="btn btn-xs btn-secondary" data-action="retry-browser-item" data-id="${esc(it.id)}">加载完整内容</button>
            </div>`
          : ''
    }
    <div class="body-tools">
      <span class="body-meta">
        ${lineCount > 0 ? `${lineCount} 行` : '摘要视图'} · Step #${it.step} · ${fmtTimeShort(it.ts)}
        ${q && totalHits > 0 ? `<span class="hit-badge" aria-live="polite">命中 ${totalHits} 处</span>` : ''}
      </span>
      <div class="seg-group">
        <button type="button" class="chip ${cpClass}" data-action="copy-browser-item" data-id="${esc(it.id)}" title="复制当前条目完整文本">${cpLabel}</button>
        <span class="sep"></span>
        <div class="seg-group" role="group" aria-label="内容格式">
          <button type="button" class="chip ${state.browserBodyMode === 'raw' ? 'active' : ''}" data-action="body-mode" data-val="raw">Raw</button>
          <button type="button" class="chip ${state.browserBodyMode === 'md' ? 'active' : ''}" data-action="body-mode" data-val="md">Markdown</button>
        </div>
      </div>
    </div>
    ${thinkingHtml}
    ${callsHtml}
    ${argsHtml}
    ${mainHtml}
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
      const hay = `${it.title} ${it.preview} ${it.toolName || ''} ${it.model || ''} ${it.content || ''} ${it.thinking || ''} ${it.answer || ''} ${it.argsPreview || ''}`.toLowerCase();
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

const CURVE_OPTIONS: Array<{ val: CurveMetric; label: string; short: string }> = [
  { val: 'none', label: '( 空 )', short: '曲线：( 空 )' },
  { val: 'cache', label: '缓存命中率 (%)', short: '曲线：缓存 %' },
  { val: 'duration', label: '步骤耗时 (s)', short: '曲线：耗时 s' },
  { val: 'throughput', label: '输出速度 (tok/s)', short: '曲线：输出速度' },
];

const SORT_OPTIONS: Array<{ val: typeof state.insightsSort; label: string }> = [
  { val: 'tokens', label: '排序：总 Tokens' },
  { val: 'weighted', label: '排序：加权等效' },
  { val: 'uncached', label: '排序：未缓存输入' },
  { val: 'output', label: '排序：输出 Tokens' },
  { val: 'calls', label: '排序：调用次数' },
  { val: 'low_cache', label: '排序：低缓存命中优先' },
  { val: 'quota', label: '排序：Gemini 额度消耗' },
  { val: 'recent', label: '排序：最近活跃' },
  { val: 'peak', label: '排序：窗口峰值' },
];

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
  const subagentCnt = Math.max(0, fleetCount - 1);
  const cacheReported = st.hasCacheReporting !== false && (st.totalCacheRead > 0 || st.hasCacheReporting === true);
  const curveOpt = CURVE_OPTIONS.find((o) => o.val === state.trendCurve) || CURVE_OPTIONS[0];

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
          <div class="kpi-val ${cacheReported ? (st.cacheHitRate < 80 ? 'txt-warn' : 'txt-ok') : ''}">${cacheReported ? `${st.cacheHitRate}%` : '—'}</div>
          <div class="kpi-sub">${cacheReported ? `缓存 ${fmtTok(st.totalCacheRead)} · 新输入 ${fmtTok(st.totalInputBilled)}` : `模型未上报缓存读取 · 输入 ${fmtTok(st.totalInputBilled)}`}</div>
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
            <span class="card-sub">锚定服务商实际 Prompt 窗口（<code>${esc(s.model)}</code>）· 点击色条直达浏览器分类，点击图例高亮时间线</span>
          </div>
          <button class="btn btn-xs btn-ghost" data-action="open-file" data-uri="${esc(s.transcriptUri)}">打开 transcript.jsonl</button>
        </div>
        ${renderMiniCompBar(displayComp, 16, true)}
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
        <div class="stat-preview-strip" aria-label="会话活动统计与悬停预览">
          <button type="button" class="stat-pill" data-action="stat-jump" data-val="tools" data-stat-tip="tools">
            <span class="stat-ico">🔧</span> 工具 <strong>${st.toolCalls}</strong>
          </button>
          <span class="stat-sep">·</span>
          <button type="button" class="stat-pill" data-action="stat-jump" data-val="commands" data-stat-tip="commands">
            <span class="stat-ico">🖥️</span> 命令 <strong>${st.commandsRun}</strong>
          </button>
          <span class="stat-sep">·</span>
          <button type="button" class="stat-pill" data-action="stat-jump" data-val="skills" data-stat-tip="skills">
            <span class="stat-ico stat-ico-skill">🧩</span> 技能 <strong>${s.topSkills.length}</strong>
          </button>
          <span class="stat-sep">·</span>
          <button type="button" class="stat-pill" data-action="stat-jump" data-val="files">
            <span class="stat-ico">📁</span> 文件 <strong>${st.filesTouched}</strong>
          </button>
          <span class="stat-sep">·</span>
          <button type="button" class="stat-pill" data-action="stat-jump" data-val="subagents" data-stat-tip="subagents">
            <span class="stat-ico">🤖</span> 子 Agent <strong>${subagentCnt}</strong>
          </button>
          <span class="stat-hint ml-auto">悬停预览 Top 5 · 点击直达</span>
        </div>
      </section>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <h2>📈 上下文时间线（Context Timeline）</h2>
            <span class="card-sub">悬停柱子查看详细步骤卡 · 点击固定步骤并联动下方浏览器（✂压缩 ⇄切模 🧩技能 🤖子Agent ✅任务 ❓提问 ⏱最慢 📈暴涨）</span>
          </div>
          <div class="seg-group">
            <button class="chip ${state.trendGranularity === 'step' ? 'active' : ''}" data-action="trend-gran" data-val="step" title="按单次模型调用步骤展示">按步</button>
            <button class="chip ${state.trendGranularity === 'turn' ? 'active' : ''}" data-action="trend-gran" data-val="turn" title="按用户对话轮次汇总展示">按轮</button>
            <span class="sep"></span>
            <button class="chip ${!state.trendOverview && state.trendMode === 'total' ? 'active' : ''}" data-action="trend-mode" data-val="total" title="展示每步上下文总占用">总量</button>
            <button class="chip ${!state.trendOverview && state.trendMode === 'delta' ? 'active' : ''}" data-action="trend-mode" data-val="delta" title="展示每步上下文净增减变化">增量 ±</button>
            <button class="chip ${state.trendOverview ? 'active' : ''}" data-action="toggle-overview">总览</button>
            <span class="sep"></span>
            <button type="button" class="picker-btn picker-xs ${state.openPickerId === 'curve' ? 'open' : ''}" data-action="open-picker" data-picker="curve" aria-haspopup="listbox" aria-expanded="${state.openPickerId === 'curve'}" title="切换右轴叠加指标曲线">
              <span class="picker-lbl">${esc(curveOpt.short)}</span>
              <span class="picker-caret">▾</span>
            </button>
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

function renderFleetPulseLanes(f: FleetData): string {
  if (f.members.length < 2 || f.timeline.length === 0) return '';
  const times = f.timeline.map((ev) => Date.parse(ev.ts || '')).filter((t) => Number.isFinite(t));
  const minT = times.length > 0 ? Math.min(...times) : 0;
  const maxT = times.length > 0 ? Math.max(...times) : 1;
  const spanT = Math.max(1000, maxT - minT);

  const kindColors: Record<string, string> = {
    spawn: '#4f46e5',
    send_message: '#0ea5e9',
    reply: '#10b981',
    host_facts: '#8b5cf6',
  };

  const rows = f.members
    .map((m) => {
      const isSel = state.selectedMemberId === m.conversationId;
      const laneEvs = f.timeline.filter((ev) => ev.from === m.conversationId || ev.to === m.conversationId);
      const dots = laneEvs
        .map((ev, idx) => {
          const parsed = Date.parse(ev.ts || '');
          const pos = Number.isFinite(parsed)
            ? ((parsed - minT) / spanT) * 92 + 4
            : ((idx + 1) / (laneEvs.length + 1)) * 92 + 4;
          const col = kindColors[ev.kind] || '#64748b';
          const dir = ev.from === m.conversationId ? '发出' : '收到';
          return `<button type="button" class="pulse-dot" style="left:${pos.toFixed(2)}%;background:${col}" data-action="jump-fleet-ev" data-id="${esc(ev.id)}" data-stop="1" title="${esc(`${dir} · ${ev.fromLabel} → ${ev.toLabel} · ${ev.summary}`)}"></button>`;
        })
        .join('');
      const jumpBtn = m.isCurrent
        ? `<button type="button" class="lane-jump" data-action="switch-tab" data-tab="context" data-stop="1" title="返回当前 Agent 的上下文视图">↗</button>`
        : !m.isExternal
          ? `<button type="button" class="lane-jump" data-action="open-session" data-id="${esc(m.conversationId)}" data-stop="1" title="切换到该 Agent 上下文">↗</button>`
          : m.reportUri
            ? `<button type="button" class="lane-jump" data-action="open-file" data-uri="${esc(m.reportUri)}" data-stop="1" title="打开回执报告">↗</button>`
            : '';
      return `
        <div class="pulse-lane ${isSel ? 'selected' : ''} ${m.isCurrent ? 'current' : ''}" data-action="select-member" data-id="${esc(m.conversationId)}" title="点击泳道筛选/取消筛选 ${esc(m.role)}">
          <div class="pulse-lbl">
            <span class="pulse-role">${m.isRoot ? '👑 ' : ''}${esc(m.role)}</span>
            ${m.isCurrent ? '<span class="cur-dot" title="当前会话"></span>' : ''}
            ${jumpBtn}
          </div>
          <div class="pulse-track">
            <div class="pulse-rail"></div>
            ${dots}
          </div>
        </div>`;
    })
    .join('');

  return `
    <div class="pulse-box">
      <div class="pulse-head">
        <span>⚡ 编队脉冲泳道（点击泳道空白处切换筛选成员 · 点击脉冲点定位事件）</span>
        <span class="pulse-legend">
          <i><b style="background:#4f46e5"></b>派生</i>
          <i><b style="background:#0ea5e9"></b>指令</i>
          <i><b style="background:#10b981"></b>回报</i>
          <i><b style="background:#8b5cf6"></b>校验</i>
        </span>
      </div>
      <div class="pulse-lanes">${rows}</div>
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
            <span class="card-sub">点击卡片整面切换筛选下方协作时间线 · 右侧按钮直达该成员上下文</span>
          </div>
          ${
            state.selectedMemberId
              ? '<button class="btn btn-xs btn-ghost" data-action="clear-member">显示全部成员</button>'
              : ''
          }
        </div>
        <div class="fleet-tree">
          <div class="member-card root ${rootMember.isCurrent ? 'is-current' : ''} ${state.selectedMemberId === rootMember.conversationId ? 'selected' : ''}" data-action="select-member" data-id="${esc(rootMember.conversationId)}">
            <div class="member-top">
              <span class="badge badge-global">主 Agent</span>
              ${rootMember.isCurrent ? '<span class="badge badge-current">当前查看</span>' : ''}
              <strong>${esc(rootMember.title)}</strong>
              <span class="badge badge-muted">${esc(rootMember.model)}</span>
              ${
                rootMember.isCurrent
                  ? `<button class="btn btn-xs btn-secondary ml-auto" data-action="switch-tab" data-tab="context" data-stop="1">返回上下文 →</button>`
                  : `<button class="btn btn-xs btn-secondary ml-auto" data-action="open-session" data-id="${esc(rootMember.conversationId)}" data-stop="1">查看上下文 →</button>`
              }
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
                      const actionBtn = m.isCurrent
                        ? `<button class="btn btn-xs btn-secondary ml-auto" data-action="switch-tab" data-tab="context" data-stop="1">返回上下文 →</button>`
                        : m.isExternal
                          ? m.reportUri
                            ? `<button class="btn btn-xs btn-ghost ml-auto" data-action="open-file" data-uri="${esc(m.reportUri)}" data-stop="1">查看回执/报告 →</button>`
                            : ''
                          : `<button class="btn btn-xs btn-ghost ml-auto" data-action="open-session" data-id="${esc(m.conversationId)}" data-stop="1">查看上下文 →</button>`;
                      return `
                      <div class="member-card child ${m.isCurrent ? 'is-current' : ''} ${state.selectedMemberId === m.conversationId ? 'selected' : ''}" data-action="select-member" data-id="${esc(m.conversationId)}">
                        <div class="member-top">
                          <span class="badge badge-subagent">${esc(m.subagentType)}</span>
                          ${m.isCurrent ? '<span class="badge badge-current">当前查看</span>' : ''}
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
        ${renderFleetPulseLanes(f)}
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
                    <div class="expand-item" id="fe-${esc(ev.id)}">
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

function renderQuotaCell(opts: {
  pct: number;
  measuredPct?: number;
  estimatedPct?: number;
  source?: string;
  coveragePct?: number;
  samples?: number;
  bucket?: string;
  inCurrentWindow?: boolean;
  windowQuotaPct?: number;
  tokensPer1Pct?: number;
}): { html: string; tip: string } {
  const pct = Number(opts.pct || 0);
  const src = opts.source || (pct > 0 ? 'estimated' : 'none');
  const bucketLbl = opts.bucket === 'claude' ? 'Claude' : 'Gemini';
  const barW = Math.min(100, Math.max(pct > 0 ? 4 : 0, pct));
  const barCls = opts.bucket === 'claude' ? 'quota-bar claude' : 'quota-bar';

  let tip = '';
  let badge = '';
  let valText = '—';
  let valCls = '';

  if (pct > 0) {
    if (src === 'measured') {
      valText = `${pct.toFixed(2)}%`;
      badge = `<span class="q-dot q-measured" title="实时差分记账实测"></span>`;
      tip = `【官方实时差分实测】${bucketLbl} 5h 额度累计扣减 ${pct.toFixed(2)}%（采样 ${opts.samples || 1} 次，覆盖率 ${Number(opts.coveragePct || 100).toFixed(0)}%）`;
    } else if (src === 'hybrid') {
      valText = `~${pct.toFixed(1)}%`;
      valCls = 'q-hybrid-txt';
      badge = `<span class="q-dot q-hybrid" title="部分实测 + 部分校准估算"></span>`;
      tip = `【混合统计】${bucketLbl} 5h 额度：账本实测 ${Number(opts.measuredPct || 0).toFixed(2)}% + 记账前估算 ${Number(opts.estimatedPct || 0).toFixed(1)}%（实测覆盖 ${Number(opts.coveragePct || 0).toFixed(0)}%）`;
    } else {
      valText = `≈ ${pct.toFixed(1)}%`;
      valCls = 'q-est-txt';
      tip = `【历史校准估算】${bucketLbl} 5h 额度约 ${pct.toFixed(1)}%（按持久化校准基准 ${opts.tokensPer1Pct ? `~${fmtTok(opts.tokensPer1Pct)}/1%` : '加权等效 Token'} 反推，仅供横向参考）`;
    }
    if (opts.inCurrentWindow) {
      tip += ` · 当前 5h 窗口内约占 ${Number(opts.windowQuotaPct || 0).toFixed(1)}%`;
    }
  }

  const bucketChip =
    opts.bucket === 'claude' && pct > 0 ? `<span class="q-bucket-tag">Claude</span>` : '';
  const winDot =
    opts.inCurrentWindow && src !== 'measured'
      ? '<span class="win-dot" title="当前 5h 额度窗口内活跃"></span>'
      : '';

  const html = `
    <div class="quota-top">
      ${bucketChip}${badge}${winDot}
      <strong class="${valCls}">${valText}</strong>
    </div>
    ${pct > 0 ? `<div class="${barCls}"><span style="width:${barW.toFixed(1)}%"></span></div>` : ''}
  `;
  return { html, tip };
}

function renderSessionTableRow(r: SessionTableRow, isChild = false, hostToday?: string, tokensPer1Pct?: number): string {
  const hasChildren = !isChild && (r.childCount || 0) > 0;
  const expanded = hasChildren && state.expandedParentIds.has(r.conversationId);
  const cacheReported = r.hasCacheReporting !== false && (r.cacheRead > 0 || r.hasCacheReporting === true);
  const lowCache = cacheReported && r.cacheHitRate < 80;
  const metric = renderMetricDisplay(r);
  const qCell = renderQuotaCell({
    pct: r.geminiQuotaPct,
    measuredPct: r.quotaMeasuredPct,
    estimatedPct: r.quotaEstimatedPct,
    source: r.quotaSource,
    coveragePct: r.quotaCoveragePct,
    samples: r.quotaSamples,
    bucket: r.quotaBucket,
    inCurrentWindow: r.inCurrentWindow,
    windowQuotaPct: r.windowQuotaPct,
    tokensPer1Pct,
  });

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
      <td class="col-num ${lowCache ? 'txt-warn' : ''}" title="${cacheReported ? '' : '该会话模型未上报缓存读取'}">${cacheReported ? `${r.cacheHitRate.toFixed(1)}%` : '—'}</td>
      <td class="col-quota" title="${esc(qCell.tip)}">
        ${qCell.html}
      </td>
      <td class="col-time">${esc(fmtRelativeTime(r.lastTs, hostToday))}</td>
    </tr>
  `;

  if (!expanded || !r.children?.length) return rowHtml;
  return rowHtml + r.children.map((ch) => renderSessionTableRow(ch, true, hostToday, tokensPer1Pct)).join('');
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
      const reported = s.hasCacheReporting !== false && (s.cacheRead > 0 || s.hasCacheReporting === true);
      if (state.onlyLowCache && (!reported || s.cacheHitRate >= 80)) return false;
      if (q) {
        const hay = `${s.title} ${s.project} ${s.shortId} ${s.conversationId} ${s.model} ${s.scene}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(sortCmp);

  const projList = [...projects]
    .filter((p) => {
      const reported = p.hasCacheReporting !== false && (p.cacheRead > 0 || p.hasCacheReporting === true);
      if (state.onlyLowCache && (!reported || p.cacheHitRate >= 80)) return false;
      if (q && !`${p.project} ${p.dominantModel}`.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort(sortCmp);

  const lowCacheCount = ins.sessions.filter((s) => {
    const reported = s.hasCacheReporting !== false && (s.cacheRead > 0 || s.hasCacheReporting === true);
    return reported && s.cacheHitRate < 80;
  }).length;
  const sortOpt = SORT_OPTIONS.find((o) => o.val === state.insightsSort) || SORT_OPTIONS[0];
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
          <div class="kpi-lbl">5h 实时额度${quota?.tier ? ` · ${esc(quota.tier)}` : ''}</div>
          <div class="kpi-val ${quota?.available && (quota.consumedPct || 0) >= 80 ? 'txt-warn' : ''}">${
            quota?.available ? `已用 ${quota.consumedPct}%` : `≈ ${totalRangeQuota.toFixed(0)}%`
          }</div>
          <div class="kpi-sub">${
            quota?.available
              ? `Gemini 剩 <strong>${quota.remainingPct}%</strong>${resetHint ? ` · ${esc(resetHint)}` : ''}${
                  quota.buckets?.claude?.available ? ` · Claude 剩 <strong>${Math.round(quota.buckets.claude.remainingPct ?? 100)}%</strong>` : ''
                }`
              : `持久化基准 ~${fmtTok(quota?.tokensPer1Pct || 110000)}/1%（未连 LS）`
          }</div>
          <div class="kpi-sub q-cal-sub">${
            quota?.regressionFitted
              ? `● 账本回归权重已拟合 (R²=${(quota.regressionR2 || 0).toFixed(2)} · ${quota.regressionSamples || 0} 样本)`
              : quota?.ledgerEnabled
                ? `● 差分记账运行中${(quota.ledgerSamples || 0) > 0 ? ` (${quota.ledgerSamples} 笔)` : ''} · 基准 ~${fmtTok(quota.tokensPer1Pct || 110000)}/1%`
                : ''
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
            <div class="card-sub">同名项目已合并大小写并折叠 /tmp，支持父会话展开子 Agent · 额度列：<span class="q-dot q-measured"></span> 实时差分实测 · <span class="q-dot q-hybrid"></span> 部分实测 · ≈ 历史校准估算</div>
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
          <button type="button" class="picker-btn picker-md ${state.openPickerId === 'sort' ? 'open' : ''}" data-action="open-picker" data-picker="sort" aria-haspopup="listbox" aria-expanded="${state.openPickerId === 'sort'}" title="切换排序维度">
            <span class="picker-lbl">${esc(sortOpt.label)}</span>
            <span class="picker-caret">▾</span>
          </button>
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
                        <th class="col-quota">5h 额度</th>
                        <th class="col-time">最近活跃</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${sessList.map((r) => renderSessionTableRow(r, false, hostToday, quota?.tokensPer1Pct)).join('')}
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
                        <th class="col-quota">5h 额度</th>
                        <th class="col-time">最近活跃</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${projList
                        .map((p) => {
                          const metric = renderMetricDisplay(p);
                          const pCacheReported = p.hasCacheReporting !== false && (p.cacheRead > 0 || p.hasCacheReporting === true);
                          const lowCache = pCacheReported && p.cacheHitRate < 80;
                          const pqCell = renderQuotaCell({
                            pct: p.geminiQuotaPct,
                            measuredPct: p.quotaMeasuredPct,
                            estimatedPct: p.quotaEstimatedPct,
                            source: p.quotaSource,
                            tokensPer1Pct: quota?.tokensPer1Pct,
                          });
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
                              <td class="col-num ${lowCache ? 'txt-warn' : ''}">${pCacheReported ? `${p.cacheHitRate.toFixed(1)}%` : '—'}</td>
                              <td class="col-quota" title="${esc(pqCell.tip)}">
                                ${pqCell.html}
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
        ${(() => {
          const curSess = state.sessions.find((s) => s.conversationId === currentId);
          const sessLbl = curSess
            ? `${curSess.isSubagent ? '↳ ' : ''}${curSess.title.slice(0, 34)} (${fmtTok(curSess.stats.peakContext)})`
            : state.session
              ? `${state.session.title.slice(0, 34)} (${fmtTok(state.session.stats.peakContext)})`
              : '选择会话';
          return `<button type="button" class="picker-btn picker-session ${state.openPickerId === 'session' ? 'open' : ''}" data-action="open-picker" data-picker="session" aria-haspopup="listbox" aria-expanded="${state.openPickerId === 'session'}" title="切换分析的 Antigravity 会话">
            <span class="picker-lbl">${esc(sessLbl)}</span>
            <span class="picker-caret">▾</span>
          </button>`;
        })()}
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
    case 'comp-bar-jump': {
      const cat = (el.dataset.val || '') as CompKey;
      if (!cat) break;
      if (cat === 'system') {
        state.focusedCompKey = state.focusedCompKey === 'system' ? '' : 'system';
        showToast('系统提示词与工具定义为模型内置基线，已在时间线高亮');
        render({ preserveScroll: true });
      } else {
        state.subTab = 'browser';
        state.browserCat = state.browserCat === cat ? 'all' : cat;
        state.assistantKind = 'all';
        state.browserPageLimit = 100;
        render({ preserveScroll: true, scrollToId: 'sub-panel-card' });
      }
      break;
    }
    case 'stat-jump': {
      const kind = el.dataset.val || '';
      hideHoverTip(true);
      if (kind === 'subagents') {
        state.tab = 'fleet';
        render({ preserveScroll: false });
      } else if (kind === 'commands') {
        state.subTab = 'commands';
        render({ preserveScroll: true, scrollToId: 'sub-panel-card' });
      } else if (kind === 'files') {
        state.subTab = 'files';
        render({ preserveScroll: true, scrollToId: 'sub-panel-card' });
      } else if (kind === 'skills') {
        state.subTab = 'browser';
        state.browserCat = 'skills';
        render({ preserveScroll: true, scrollToId: 'sub-panel-card' });
      } else if (kind === 'tools') {
        state.subTab = 'browser';
        state.browserCat = 'tools';
        render({ preserveScroll: true, scrollToId: 'sub-panel-card' });
      }
      break;
    }
    case 'copy-browser-item': {
      const id = el.dataset.id || '';
      const item = state.session?.browserItems.find((x) => x.id === id);
      if (!item) break;
      void copyTextToClipboard(getBrowserItemCopyText(item)).then((ok) => {
        state.copyStatus.set(id, ok ? 'ok' : 'err');
        if (!ok) showToast('复制失败，请手动选中正文复制');
        render({ preserveScroll: true });
        window.setTimeout(() => {
          if (state.copyStatus.get(id)) {
            state.copyStatus.delete(id);
            render({ preserveScroll: true });
          }
        }, 1800);
      });
      break;
    }
    case 'retry-browser-item': {
      const id = el.dataset.id || '';
      if (id) void fetchBrowserItemFull(id);
      break;
    }
    case 'jump-fleet-ev': {
      const id = el.dataset.id || '';
      if (!id) break;
      state.selectedMemberId = '';
      state.fleetKindFilter = 'all';
      state.expandedFleetEventIds.add(id);
      render({ preserveScroll: true, scrollToId: `fe-${id}` });
      break;
    }
    case 'open-picker': {
      const pid = (el.dataset.picker || '') as '' | 'session' | 'curve' | 'sort';
      if (!pid) break;
      if (state.openPickerId === pid) {
        closePicker();
      } else {
        openPickerPopover(pid, el);
      }
      break;
    }
    case 'pick-option': {
      const pid = el.dataset.picker || '';
      const val = el.dataset.val || '';
      closePicker();
      if (pid === 'session' && val) {
        void loadSession(val);
      } else if (pid === 'curve') {
        state.trendCurve = (val as CurveMetric) || 'none';
        savePrefs();
        render({ preserveScroll: true });
      } else if (pid === 'sort') {
        state.insightsSort = (val as typeof state.insightsSort) || 'tokens';
        render({ preserveScroll: true });
      }
      break;
    }
  }
});

// --- Independent body-level overlays (#hover-tip and #picker-popover) ---
let hoverTipEl: HTMLDivElement | null = null;
let hoverHideTimer = 0;
let hoverLockedByPointer = false;
let pickerEl: HTMLDivElement | null = null;

function ensureHoverTipEl(): HTMLDivElement {
  if (!hoverTipEl) {
    hoverTipEl = document.createElement('div');
    hoverTipEl.id = 'hover-tip';
    hoverTipEl.className = 'hover-tip';
    hoverTipEl.setAttribute('role', 'tooltip');
    hoverTipEl.addEventListener('mouseenter', () => {
      hoverLockedByPointer = true;
      window.clearTimeout(hoverHideTimer);
    });
    hoverTipEl.addEventListener('mouseleave', () => {
      hoverLockedByPointer = false;
      hideHoverTip(false);
    });
    document.body.appendChild(hoverTipEl);
  }
  return hoverTipEl;
}

function ensurePickerEl(): HTMLDivElement {
  if (!pickerEl) {
    pickerEl = document.createElement('div');
    pickerEl.id = 'picker-popover';
    pickerEl.className = 'picker-popover';
    pickerEl.setAttribute('role', 'listbox');
    document.body.appendChild(pickerEl);
  }
  return pickerEl;
}

function hideHoverTip(immediate = false) {
  window.clearTimeout(hoverHideTimer);
  const doHide = () => {
    if (hoverLockedByPointer && !immediate) return;
    if (hoverTipEl) {
      hoverTipEl.classList.remove('show');
      hoverTipEl.innerHTML = '';
    }
  };
  if (immediate) {
    hoverLockedByPointer = false;
    doHide();
  } else {
    hoverHideTimer = window.setTimeout(doHide, 130);
  }
}

function closePicker() {
  if (pickerEl) {
    pickerEl.classList.remove('show');
    pickerEl.innerHTML = '';
  }
  if (state.openPickerId) {
    state.openPickerId = '';
    document.querySelectorAll('.picker-btn.open').forEach((b) => {
      b.classList.remove('open');
      b.setAttribute('aria-expanded', 'false');
    });
  }
}

function positionFloatingBox(box: HTMLElement, anchor: DOMRect, preferAbove = false) {
  box.style.left = '0px';
  box.style.top = '0px';
  box.classList.add('show');
  const rect = box.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 8;

  let left = anchor.left;
  if (left + rect.width > vw - 10) left = Math.max(10, anchor.right - rect.width);
  if (left < 10) left = 10;

  let top = preferAbove ? anchor.top - rect.height - gap : anchor.bottom + gap;
  if (!preferAbove && top + rect.height > vh - 10 && anchor.top - rect.height - gap >= 10) {
    top = anchor.top - rect.height - gap;
  } else if (preferAbove && top < 10 && anchor.bottom + rect.height + gap <= vh - 10) {
    top = anchor.bottom + gap;
  }
  top = Math.max(10, Math.min(vh - rect.height - 10, top));

  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(top)}px`;
}

function buildStepHoverHtml(p: StepPoint, idx: number): string {
  const title =
    state.trendGranularity === 'turn'
      ? `第 ${p.turn} 轮`
      : `第 ${p.turn} 轮 · 第 ${p.seq || idx + 1} 步`;
  const d = p.deltaTokens || 0;
  const deltaStr = `${d >= 0 ? '+' : ''}${fmtTok(d)}`;
  const cacheStr = formatCacheRateLabel(p.cacheRate, p.cacheRateValid);

  const deltaRows = COMP_META.map((m) => ({
    m,
    v: Number(p.categoryDeltas?.[m.key] || 0),
  }))
    .filter((x) => x.v !== 0)
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v));

  const b = p.brief || ({} as StepPoint['brief']);
  const inputs = b.inputs || [];
  const calls = b.calls || [];
  const respText = b.responseText ?? (!calls.length && !b.thinking ? b.response : '');

  return `
    <div class="ht-card ht-step">
      <div class="ht-head">
        <span class="ht-title">${esc(title)}</span>
        <span class="ht-delta ${d < 0 ? 'neg' : d > 0 ? 'pos' : ''}">${esc(deltaStr)}</span>
      </div>
      <div class="ht-sub">
        <span>Prompt <strong>${fmtTok(p.promptTokens)}</strong></span>
        <span>· 缓存 <strong>${esc(cacheStr)}</strong></span>
        ${typeof p.durationSec === 'number' ? `<span>· ${p.durationSec.toFixed(1)}s</span>` : ''}
        ${typeof p.throughputTps === 'number' ? `<span>· ${p.throughputTps.toFixed(0)} t/s</span>` : ''}
      </div>
      ${
        deltaRows.length > 0
          ? `<div class="ht-section">
              ${deltaRows
                .map(
                  ({ m, v }) => `<div class="ht-kv">
                    <span class="ht-k"><span class="dot" style="background:${m.color}"></span>${esc(m.label)}</span>
                    <strong class="ht-v ${v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${fmtTok(v)}</strong>
                  </div>`,
                )
                .join('')}
            </div>`
          : ''
      }
      <div class="ht-section ht-brief">
        ${b.user ? `<div class="ht-line"><span class="ht-tag tag-user">User</span><span class="ht-txt">${esc(b.user)}</span></div>` : ''}
        ${
          inputs.length > 0
            ? inputs
                .slice(0, 3)
                .map(
                  (inp) =>
                    `<div class="ht-line"><span class="ht-tag ${inp.kind === 'skills' ? 'tag-skill' : ''}">${esc(inp.tag)}</span><span class="ht-txt">${esc(inp.label)}</span><span class="ht-tok">${fmtTok(inp.tokens)}</span></div>`,
                )
                .join('') +
              (inputs.length > 3 || (b.inputsMore || 0) > 0
                ? `<div class="ht-more">+${Math.max(0, inputs.length - 3) + (b.inputsMore || 0)} 条新增输入</div>`
                : '')
            : ''
        }
        ${b.thinking ? `<div class="ht-line"><span class="ht-tag tag-think">Think</span><span class="ht-txt">${esc(b.thinking)}</span></div>` : ''}
        ${respText ? `<div class="ht-line"><span class="ht-tag tag-resp">Resp</span><span class="ht-txt">${esc(respText)}</span></div>` : ''}
        ${
          calls.length > 0
            ? `<div class="ht-line"><span class="ht-tag tag-call">Calls</span><span class="ht-txt">${calls
                .slice(0, 3)
                .map((c) => `${esc(c.name)}${c.arg ? ` › ${esc(c.arg)}` : ''}`)
                .join(' · ')}${calls.length > 3 || (b.callsMore || 0) > 0 ? ` +${Math.max(0, calls.length - 3) + (b.callsMore || 0)}` : ''}</span></div>`
            : ''
        }
      </div>
    </div>
  `;
}

function buildStatPreviewHtml(kind: string): string {
  const s = state.session;
  if (!s) return '';
  if (kind === 'tools') {
    const items = s.topTools.slice(0, 5);
    const maxC = Math.max(1, ...items.map((x) => x.count));
    const more = Math.max(0, s.topTools.length - 5);
    return `
      <div class="ht-card ht-stat">
        <div class="ht-head"><span class="ht-title">🔧 工具调用</span><strong class="ht-total">${s.stats.toolCalls}</strong></div>
        ${
          items.length === 0
            ? '<div class="ht-empty">本会话暂无工具调用</div>'
            : `<div class="ht-bars">
                ${items
                  .map(
                    (t) => `<div class="ht-bar-row">
                      <div class="ht-bar-top"><code>${esc(t.name)}</code><span>${t.count}</span></div>
                      <div class="ht-bar-bg"><i style="width:${Math.max(6, (t.count / maxC) * 100).toFixed(1)}%"></i></div>
                    </div>`,
                  )
                  .join('')}
                ${more > 0 ? `<div class="ht-more">还有 ${more} 个工具 · 点击查看全部</div>` : ''}
              </div>`
        }
      </div>`;
  }
  if (kind === 'commands') {
    const items = s.topPrograms.slice(0, 5);
    const maxC = Math.max(1, ...items.map((x) => x.count));
    const more = Math.max(0, s.topPrograms.length - 5);
    const cs = s.commandSummary;
    return `
      <div class="ht-card ht-stat">
        <div class="ht-head"><span class="ht-title">🖥️ 命令执行</span><strong class="ht-total">${s.stats.commandsRun}</strong></div>
        ${cs ? `<div class="ht-sub">✅ ${cs.ok} · ❌ ${cs.error} · ⏳ ${cs.bg} · ${fmtDur(cs.totalDurationMs / 1000)}</div>` : ''}
        ${
          items.length === 0
            ? '<div class="ht-empty">本会话暂无终端命令</div>'
            : `<div class="ht-bars">
                ${items
                  .map(
                    (p) => `<div class="ht-bar-row">
                      <div class="ht-bar-top"><code>${esc(p.name)}</code><span>${p.count}</span></div>
                      <div class="ht-bar-bg"><i style="width:${Math.max(6, (p.count / maxC) * 100).toFixed(1)}%;background:#0ea5e9"></i></div>
                    </div>`,
                  )
                  .join('')}
                ${more > 0 ? `<div class="ht-more">还有 ${more} 个程序 · 点击进入命令列表</div>` : ''}
              </div>`
        }
      </div>`;
  }
  if (kind === 'skills') {
    const items = s.topSkills.slice(0, 5);
    const more = Math.max(0, s.topSkills.length - 5);
    return `
      <div class="ht-card ht-stat">
        <div class="ht-head"><span class="ht-title"><span class="stat-ico-skill">🧩</span> 已加载技能</span><strong class="ht-total">${s.topSkills.length} <small>项</small></strong></div>
        ${
          items.length === 0
            ? '<div class="ht-empty">本会话未加载任何 Skill</div>'
            : `<div class="ht-skill-list">
                ${items
                  .map(
                    (sk) => `<button type="button" class="ht-skill-row" ${sk.browserId ? `data-action="jump-browser" data-id="${esc(sk.browserId)}"` : 'data-action="stat-jump" data-val="skills"'}>
                      <span class="ht-skill-name"><span class="stat-ico-skill">🧩</span> ${esc(sk.name)}</span>
                      <span class="ht-tok">${sk.tokens ? fmtTok(sk.tokens) : `×${sk.count}`}</span>
                    </button>`,
                  )
                  .join('')}
                ${more > 0 ? `<div class="ht-more">还有 ${more} 项技能</div>` : ''}
              </div>`
        }
      </div>`;
  }
  if (kind === 'subagents') {
    const children = (state.fleet?.members || [])
      .filter((m) => !m.isRoot)
      .sort((a, b) => (a.status === 'running' ? -1 : b.status === 'running' ? 1 : 0));
    const shown = children.slice(0, 5);
    const more = Math.max(0, children.length - 5);
    return `
      <div class="ht-card ht-stat">
        <div class="ht-head"><span class="ht-title">🤖 编队子 Agent</span><strong class="ht-total">${children.length}</strong></div>
        ${
          shown.length === 0
            ? '<div class="ht-empty">本会话未派生子 Agent</div>'
            : `<div class="ht-skill-list">
                ${shown
                  .map((m) => {
                    const stTxt = m.status === 'running' ? '执行中' : m.status === 'failed' ? '失败' : '完成';
                    const stCls = m.status === 'running' ? 'st-run' : m.status === 'failed' ? 'st-err' : 'st-ok';
                    return `<button type="button" class="ht-skill-row" ${!m.isExternal ? `data-action="open-session" data-id="${esc(m.conversationId)}"` : 'data-action="switch-tab" data-tab="fleet"'}>
                      <span class="ht-skill-name"><i class="st-dot ${stCls}"></i>${esc(m.role)}</span>
                      <span class="ht-tok">${esc(stTxt)} · ${fmtTimeShort(m.lastTs)}</span>
                    </button>`;
                  })
                  .join('')}
                ${more > 0 ? `<div class="ht-more">还有 ${more} 个成员 · 点击打开编队页</div>` : ''}
              </div>`
        }
      </div>`;
  }
  return '';
}

function openPickerPopover(pickerId: 'session' | 'curve' | 'sort', triggerEl: HTMLElement) {
  hideHoverTip(true);
  const pop = ensurePickerEl();
  state.openPickerId = pickerId;
  document.querySelectorAll('.picker-btn.open').forEach((b) => {
    b.classList.remove('open');
    b.setAttribute('aria-expanded', 'false');
  });
  triggerEl.classList.add('open');
  triggerEl.setAttribute('aria-expanded', 'true');

  let itemsHtml = '';
  if (pickerId === 'curve') {
    itemsHtml = CURVE_OPTIONS.map(
      (o) => `<button type="button" class="picker-opt ${state.trendCurve === o.val ? 'selected' : ''}" role="option" aria-selected="${state.trendCurve === o.val}" data-action="pick-option" data-picker="curve" data-val="${esc(o.val)}">
        <span class="picker-chk">${state.trendCurve === o.val ? '✓' : ''}</span>
        <span class="picker-opt-lbl">${esc(o.label)}</span>
      </button>`,
    ).join('');
  } else if (pickerId === 'sort') {
    itemsHtml = SORT_OPTIONS.map(
      (o) => `<button type="button" class="picker-opt ${state.insightsSort === o.val ? 'selected' : ''}" role="option" aria-selected="${state.insightsSort === o.val}" data-action="pick-option" data-picker="sort" data-val="${esc(o.val)}">
        <span class="picker-chk">${state.insightsSort === o.val ? '✓' : ''}</span>
        <span class="picker-opt-lbl">${esc(o.label)}</span>
      </button>`,
    ).join('');
  } else if (pickerId === 'session') {
    const curId = state.session?.conversationId || '';
    itemsHtml = state.sessions
      .map(
        (s) => `<button type="button" class="picker-opt ${s.conversationId === curId ? 'selected' : ''}" role="option" aria-selected="${s.conversationId === curId}" data-action="pick-option" data-picker="session" data-val="${esc(s.conversationId)}">
          <span class="picker-chk">${s.conversationId === curId ? '✓' : ''}</span>
          <span class="picker-opt-lbl">${s.isSubagent ? '↳ ' : ''}${esc(s.title.slice(0, 46))}</span>
          <span class="picker-opt-meta">${fmtTok(s.stats.peakContext)}</span>
        </button>`,
      )
      .join('');
  }

  pop.innerHTML = itemsHtml || '<div class="ht-empty">无可用选项</div>';
  const trigRect = triggerEl.getBoundingClientRect();
  pop.style.minWidth = `${Math.max(140, Math.round(trigRect.width))}px`;
  positionFloatingBox(pop, trigRect, false);
}

// Hover / focus delegation for floating tooltips (independent of render())
document.addEventListener('mouseover', (e) => {
  const target = e.target as Element | null;
  if (!target) return;
  const stepHit = target.closest('[data-tip-step]') as Element | null;
  if (stepHit && state.session) {
    const idx = Number(stepHit.getAttribute('data-tip-step') ?? -1);
    const series = getActiveSeries(state.session);
    const p = series[idx];
    if (p) {
      window.clearTimeout(hoverHideTimer);
      const tip = ensureHoverTipEl();
      tip.innerHTML = buildStepHoverHtml(p, idx);
      positionFloatingBox(tip, stepHit.getBoundingClientRect(), true);
    }
    return;
  }
  const statHit = target.closest('[data-stat-tip]') as HTMLElement | null;
  if (statHit && state.session) {
    const kind = statHit.dataset.statTip || '';
    const html = buildStatPreviewHtml(kind);
    if (html) {
      window.clearTimeout(hoverHideTimer);
      const tip = ensureHoverTipEl();
      tip.innerHTML = html;
      positionFloatingBox(tip, statHit.getBoundingClientRect(), true);
    }
  }
});

document.addEventListener('mouseout', (e) => {
  const target = e.target as Element | null;
  const related = e.relatedTarget as Element | null;
  if (!target) return;
  if (target.closest('[data-tip-step], [data-stat-tip]')) {
    if (related && (related.closest('#hover-tip') || related.closest('[data-tip-step], [data-stat-tip]'))) return;
    hideHoverTip(false);
  }
});

document.addEventListener('focusin', (e) => {
  const target = e.target as HTMLElement | null;
  const statHit = target?.closest?.('[data-stat-tip]') as HTMLElement | null;
  if (statHit && state.session) {
    const html = buildStatPreviewHtml(statHit.dataset.statTip || '');
    if (html) {
      window.clearTimeout(hoverHideTimer);
      const tip = ensureHoverTipEl();
      tip.innerHTML = html;
      positionFloatingBox(tip, statHit.getBoundingClientRect(), true);
    }
  }
});

document.addEventListener('focusout', (e) => {
  const target = e.target as HTMLElement | null;
  const related = e.relatedTarget as HTMLElement | null;
  if (target?.closest?.('[data-stat-tip]')) {
    if (related?.closest?.('#hover-tip')) return;
    hideHoverTip(false);
  }
});

document.addEventListener('mousedown', (e) => {
  const t = e.target as Element | null;
  if (state.openPickerId && t && !t.closest('#picker-popover') && !t.closest('[data-action="open-picker"]')) {
    closePicker();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hideHoverTip(true);
    closePicker();
  }
});

window.addEventListener('scroll', (e) => {
  const t = e.target as Element | null;
  if (t && t instanceof Element && (t.closest('#picker-popover') || t.closest('#hover-tip'))) return;
  hideHoverTip(true);
  closePicker();
}, true);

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
