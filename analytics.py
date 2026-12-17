from __future__ import annotations

import difflib
import json
import os
import re
import sqlite3
import time
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

import quota_ledger

BRAIN_DIR = Path.home() / ".gemini" / "antigravity" / "brain"
CONVERSATION_DB = Path.home() / ".gemini" / "antigravity" / "conversation_summaries.db"
PROJECTS_DIR = Path.home() / ".gemini" / "config" / "projects"
CACHE_DIR = Path(__file__).resolve().parent / ".cache"
SUMMARY_CACHE_FILE = CACHE_DIR / "insights_summary_v4.json"
SUMMARY_CACHE_VERSION = 4
DSH_PROJCACHE_DIR = Path.home() / ".dsh" / "storages" / "session_projcache" / "sessions"
MONITOR_RESULT_FILE_RE = re.compile(r"(monitor-result-[0-9a-f]+)(?:\.json)?", re.IGNORECASE)
MONITOR_EXEC_RE = re.compile(r"派单\s+([^\s：:]+)[：:]\s*([A-Za-z]+)")
DSH_MODEL_DISPLAY = {
    "deepseek-flash": "DeepSeek-V4.1-Flash",
    "deepseek-v4-flash": "DeepSeek-V4.1-Flash",
    "deepseek-v4.1-flash": "DeepSeek-V4.1-Flash",
    "deepseek-v4-pro": "DeepSeek-V4-Pro",
}

SUBAGENT_CREATED_RE = re.compile(
    r"Created the following subagent:\s*(\{[\s\S]*?\})", re.MULTILINE
)
SYS_MSG_HEADER_RE = re.compile(
    r"\[Message\]\s+timestamp=(\S+)\s+sender=(\S+)\s+priority=(\S+)\s+content=([\s\S]*?)(?:\n</SYSTEM_MESSAGE>|$)"
)
USER_REQ_RE = re.compile(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>")
CREATED_AT_RE = re.compile(r"Created At:\s*([0-9T:\-\+]+)")
COMPLETED_AT_RE = re.compile(r"Completed At:\s*([0-9T:\-\+]+)")
EXIT_CODE_RE = re.compile(r"Command exited with code\s+(-?\d+)")
SKILL_PATH_RE = re.compile(r"[/\\]([^/\\]+)[/\\]SKILL\.md$", re.IGNORECASE)

MODEL_WINDOWS: dict[str, int] = {
    "gemini-4": 1_000_000,
    "gemini-3": 1_000_000,
    "gemini-2.5": 1_000_000,
    "gemini-2.0": 1_000_000,
    "claude": 200_000,
    "gpt-5": 400_000,
    "gpt-4": 128_000,
    "o3": 200_000,
}

# In-memory cache keyed by (path_str, mtime_ns, size)
_DETAIL_CACHE: dict[str, tuple[int, int, dict[str, Any]]] = {}
_SUMMARY_DISK_CACHE: dict[str, dict[str, Any]] | None = None
_LS_CACHE: dict[str, tuple[float, Any]] = {}


def _load_summary_disk_cache() -> dict[str, dict[str, Any]]:
    global _SUMMARY_DISK_CACHE
    if _SUMMARY_DISK_CACHE is not None:
        return _SUMMARY_DISK_CACHE
    try:
        if SUMMARY_CACHE_FILE.is_file():
            raw = json.loads(SUMMARY_CACHE_FILE.read_text(encoding="utf-8", errors="replace"))
            if isinstance(raw, dict) and raw.get("version") == SUMMARY_CACHE_VERSION and isinstance(raw.get("entries"), dict):
                _SUMMARY_DISK_CACHE = raw["entries"]
                return _SUMMARY_DISK_CACHE
    except Exception:
        pass
    _SUMMARY_DISK_CACHE = {}
    return _SUMMARY_DISK_CACHE


def _save_summary_disk_cache(entries: dict[str, dict[str, Any]]) -> None:
    try:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        # Keep bounded to most recent 400 entries by mtime
        if len(entries) > 400:
            ranked = sorted(entries.items(), key=lambda kv: float(kv[1].get("mtime") or 0), reverse=True)[:400]
            entries = dict(ranked)
        tmp = SUMMARY_CACHE_FILE.with_suffix(".tmp")
        tmp.write_text(
            json.dumps({"version": SUMMARY_CACHE_VERSION, "entries": entries}, ensure_ascii=False),
            encoding="utf-8",
        )
        os.replace(tmp, SUMMARY_CACHE_FILE)
    except Exception:
        pass


def _read_dsh_projcache_stats(native_sid: str) -> dict[str, Any]:
    """Read exact token & step summary for a DSH native session from local projcache JSON."""
    if not native_sid or not re.fullmatch(r"session-[\w-]+", native_sid):
        return {}
    fp = DSH_PROJCACHE_DIR / f"{native_sid}.json"
    if not fp.is_file():
        return {}
    try:
        raw = json.loads(fp.read_text(encoding="utf-8", errors="replace"))
        rec = raw.get("record") if isinstance(raw, dict) else None
        if not isinstance(rec, dict):
            return {}
        rows = rec.get("rows") if isinstance(rec.get("rows"), dict) else {}
        ident = rec.get("identity") if isinstance(rec.get("identity"), dict) else {}
        tu = (rows.get("tokenUsage") or {}).get("val") or {}
        totals = tu.get("totals") or {}
        last = tu.get("last") or {}
        uncached = int(totals.get("uncachedInputTokens") or 0)
        cached = int(totals.get("cacheReadTokens") or 0)
        written = int(totals.get("cacheWriteTokens") or 0)
        out_tok = int(totals.get("outputTokens") or 0)
        inp_total = uncached + cached + written
        total_tok = inp_total + out_tok
        cache_rate = round((cached / inp_total) * 100.0, 1) if inp_total > 0 else 0.0
        tm_usage = (((rows.get("tokenMeasurement") or {}).get("val") or {}).get("anchor") or {}).get("usage") or {}
        cur_ctx = int(tm_usage.get("totalTokens") or 0) or (
            int((last.get("buckets") or {}).get("uncachedInputTokens") or 0)
            + int((last.get("buckets") or {}).get("cacheReadTokens") or 0)
        )
        turns_cnt = int(((rows.get("turnBoundary") or {}).get("val") or {}).get("lastTurn") or 0)
        step_cnt = int(last.get("step") or turns_cnt or 0)
        return {
            "totalTokens": total_tok,
            "currentContext": cur_ctx,
            "cacheHitRate": cache_rate,
            "modelSteps": step_cnt,
            "turns": turns_cnt,
            "createdAtMs": int(ident.get("createdAt") or 0),
            "cwd": str(ident.get("cwd") or ""),
        }
    except Exception:
        return {}


def _parse_possibly_truncated_json_dict(raw: str) -> dict[str, Any]:
    """Parse JSON object string, falling back to regex field extraction if compact transcript truncated it."""
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass
    out: dict[str, Any] = {}
    # Extract standard string fields: "key": "value" (handling escaped quotes)
    for m in re.finditer(r'"([a-zA-Z0-9_]+)"\s*:\s*"((?:\\.|[^"\\])*)"', raw):
        k, v = m.group(1), m.group(2)
        try:
            out[k] = json.loads(f'"{v}"')
        except Exception:
            out[k] = v
    # Also capture a truncated trailing "prompt" or "reply" field that lost its closing quote
    for key in ("prompt", "reply"):
        if key not in out:
            tm = re.search(rf'"{key}"\s*:\s*"([\s\S]+)$', raw)
            if tm:
                val = re.sub(r'\n?<truncated \d+ bytes>\s*$', '', tm.group(1))
                val = val.replace('\\n', '\n').replace('\\t', '\t').replace('\\"', '"').replace('\\\\', '\\')
                out[key] = val.rstrip('"')
    return out


def _extract_monitor_call(tname: str, targs: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    """Detect Monitor MCP calls (open_codex_monitor / continue_monitor_dispatch / reply_to_monitor_question)."""
    target_tool = ""
    raw_args: Any = None
    if tname == "call_mcp_tool":
        srv = _unquote_arg(targs.get("ServerName")).lower()
        tool = _unquote_arg(targs.get("ToolName"))
        if "codex-monitor" in srv.replace("_", "-") or tool in (
            "open_codex_monitor",
            "continue_monitor_dispatch",
            "reply_to_monitor_question",
        ):
            target_tool = tool
            raw_args = targs.get("Arguments")
    elif tname in ("open_codex_monitor", "continue_monitor_dispatch", "reply_to_monitor_question"):
        target_tool = tname
        raw_args = targs
    if target_tool not in ("open_codex_monitor", "continue_monitor_dispatch", "reply_to_monitor_question"):
        return None
    if isinstance(raw_args, str):
        raw_args = _parse_possibly_truncated_json_dict(raw_args)
    elif not isinstance(raw_args, dict):
        raw_args = {}
    return (target_tool, raw_args)


def _format_external_model(model: str) -> str:
    raw = (model or "").strip()
    if not raw:
        return "Unknown"
    return DSH_MODEL_DISPLAY.get(raw.lower(), format_model_name(raw))


def _calc_line_diff(old_text: str, new_text: str) -> tuple[int, int]:
    """Return (added_lines, removed_lines) using SequenceMatcher on splitlines."""
    old_lines = (old_text or "").splitlines()
    new_lines = (new_text or "").splitlines()
    if not old_lines and not new_lines:
        return (0, 0)
    if not old_lines:
        return (len(new_lines), 0)
    if not new_lines:
        return (0, len(old_lines))
    added = 0
    removed = 0
    sm = difflib.SequenceMatcher(None, old_lines, new_lines, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "insert":
            added += j2 - j1
        elif tag == "delete":
            removed += i2 - i1
        elif tag == "replace":
            removed += i2 - i1
            added += j2 - j1
    return (added, removed)


def _ls_post(method: str, body: dict[str, Any] | None = None, ttl: float = 15.0) -> dict[str, Any] | None:
    now = time.time()
    cached = _LS_CACHE.get(method)
    if cached and (now - cached[0]) < ttl:
        return cached[1]
    addr = os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip()
    csrf = os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    if not addr or not csrf:
        return None
    url = f"http://{addr}/exa.language_server_pb.LanguageServerService/{method}"
    req = urllib.request.Request(
        url,
        data=json.dumps(body or {}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-codeium-csrf-token": csrf,
        },
        method="POST",
    )
    try:
        # Loopback: bypass any system proxy
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=2.5) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        _LS_CACHE[method] = (now, data)
        return data
    except Exception:
        return None


def _extract_project_name(workspaces: list[dict[str, Any]] | None) -> tuple[str, str]:
    """Return (display_name, norm_key) merging case & collapsing /tmp."""
    if not workspaces:
        return ("未绑定项目", "__unbound__")
    for ws in workspaces:
        uri = str(ws.get("workspaceFolderAbsoluteUri") or ws.get("repository") or "").strip()
        if not uri:
            continue
        p = unquote(uri)
        if p.startswith("file:///"):
            p = p[8:]
        elif p.startswith("file://"):
            p = p[7:]
        p = p.rstrip("/\\")
        if not p:
            continue
        low = p.lower()
        if "/tmp" in low or "\\temp\\" in low or low.endswith("/tmp") or low.endswith("\\tmp"):
            return ("/tmp", "/tmp")
        name = Path(p.replace("\\", "/")).name or p
        return (name, name.lower())
    return ("未绑定项目", "__unbound__")


def _load_project_names_by_id() -> dict[str, tuple[str, str]]:
    """Map Antigravity project_id -> (display_name, norm_key) from ~/.gemini/config/projects/*.json."""
    mapping: dict[str, tuple[str, str]] = {}
    if not PROJECTS_DIR.is_dir():
        return mapping
    for fp in PROJECTS_DIR.glob("*.json"):
        try:
            data = json.loads(fp.read_text(encoding="utf-8", errors="replace"))
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        pid = str(data.get("id") or fp.stem).strip()
        name = str(data.get("name") or "").strip()
        if pid and name:
            mapping[pid] = (name, name.lower())
    return mapping


def _fetch_local_summaries_db(ttl: float = 5.0) -> dict[str, dict[str, Any]]:
    """Read sidebar titles & project bindings from Antigravity's local conversation_summaries.db."""
    now = time.time()
    cached = _LS_CACHE.get("__local_summaries_db__")
    if cached and (now - cached[0]) < ttl:
        return cached[1]
    out: dict[str, dict[str, Any]] = {}
    if not CONVERSATION_DB.is_file():
        return out
    proj_by_id = _load_project_names_by_id()
    con = None
    try:
        db_uri = f"file:{CONVERSATION_DB.as_posix()}?mode=ro"
        con = sqlite3.connect(db_uri, uri=True, timeout=2.0)
        cur = con.cursor()
        rows = cur.execute(
            "SELECT conversation_id, title, workspace_uris, project_id, status "
            "FROM conversation_summaries"
        ).fetchall()
        for cid, title, ws_raw, proj_id, status in rows:
            cid_s = str(cid or "").strip()
            if not cid_s:
                continue
            title_s = str(title or "").strip()
            proj_id_s = str(proj_id or "").strip()
            proj_name, proj_key = ("未绑定项目", "__unbound__")
            if proj_id_s and proj_id_s != "outside-of-project" and proj_id_s in proj_by_id:
                proj_name, proj_key = proj_by_id[proj_id_s]
            elif ws_raw:
                try:
                    ws_list = json.loads(ws_raw) if isinstance(ws_raw, str) else ws_raw
                except Exception:
                    ws_list = []
                if isinstance(ws_list, list):
                    ws_objs = [
                        {"workspaceFolderAbsoluteUri": u}
                        for u in ws_list
                        if isinstance(u, str) and u.strip()
                    ]
                    proj_name, proj_key = _extract_project_name(ws_objs)
            out[cid_s] = {
                "summary": title_s,
                "project": proj_name,
                "projectKey": proj_key,
                "status": str(status or ""),
            }
    except Exception:
        return out
    finally:
        if con is not None:
            try:
                con.close()
            except Exception:
                pass
    _LS_CACHE["__local_summaries_db__"] = (now, out)
    return out


def _fetch_ls_trajectories() -> dict[str, dict[str, Any]]:
    # Primary source: Antigravity's local sidebar database (works reliably in MCP without LS env tokens)
    out = dict(_fetch_local_summaries_db(ttl=5.0))

    # Optional enrichment from live Language Server when available
    data = _ls_post("GetAllCascadeTrajectories", {}, ttl=15.0)
    if data and isinstance(data.get("trajectorySummaries"), dict):
        for cid, meta in data["trajectorySummaries"].items():
            if not isinstance(meta, dict):
                continue
            ls_summary = str(meta.get("summary") or "").strip()
            ls_proj, ls_key = _extract_project_name(meta.get("workspaces"))
            ls_status = str(meta.get("status") or "")
            existing = out.get(cid)
            if existing:
                out[cid] = {
                    "summary": existing.get("summary") or ls_summary,
                    "project": existing["project"] if existing.get("projectKey") != "__unbound__" else ls_proj,
                    "projectKey": existing["projectKey"] if existing.get("projectKey") != "__unbound__" else ls_key,
                    "status": ls_status or existing.get("status") or "",
                }
            else:
                out[cid] = {
                    "summary": ls_summary,
                    "project": ls_proj,
                    "projectKey": ls_key,
                    "status": ls_status,
                }
    return out


def _fetch_live_gemini_quota() -> dict[str, Any]:
    data = _ls_post("GetUserStatus", {}, ttl=20.0)
    result: dict[str, Any] = {
        "available": False,
        "remainingPct": None,
        "consumedPct": None,
        "resetTime": "",
        "windowStartIso": "",
        "windowEndIso": "",
    }
    if not data:
        return result
    configs = (
        data.get("userStatus", {})
        .get("cascadeModelConfigData", {})
        .get("clientModelConfigs", [])
    )
    if not isinstance(configs, list):
        return result
    for cfg in configs:
        label = str(cfg.get("label") or "")
        q = cfg.get("quotaInfo") or {}
        if "gemini" in label.lower() and isinstance(q.get("remainingFraction"), (int, float)):
            rem = max(0.0, min(1.0, float(q["remainingFraction"])))
            reset_ts = str(q.get("resetTime") or "")
            win_start = ""
            dt_reset = _parse_iso(reset_ts)
            if dt_reset:
                win_start = (dt_reset - timedelta(hours=5)).isoformat()
            result.update(
                {
                    "available": True,
                    "remainingPct": round(rem * 100.0, 1),
                    "consumedPct": round((1.0 - rem) * 100.0, 1),
                    "resetTime": reset_ts,
                    "windowStartIso": win_start,
                    "windowEndIso": reset_ts,
                }
            )
            break
    return result


def format_model_name(model: str) -> str:
    raw = (model or "").strip()
    if not raw or raw == "unknown":
        return "Unknown Model"
    m = raw.lower()
    # Normalize known Antigravity / Gemini / Claude / GPT model strings
    tier_map = {
        "xhigh": "XHigh",
        "high": "High",
        "medium": "Medium",
        "low": "Low",
    }
    parts = m.split("-")
    tier = ""
    if parts and parts[-1] in tier_map:
        tier = tier_map[parts[-1]]
        parts = parts[:-1]
    parts = [p for p in parts if p != "tiered"]

    if parts and parts[0] == "gemini":
        body = " ".join(p.capitalize() if not p[0].isdigit() else p for p in parts)
        return f"{body} ({tier})" if tier else body
    if parts and parts[0] == "claude":
        body = " ".join(p.capitalize() if not p[0].isdigit() else p for p in parts)
        return f"{body} ({tier})" if tier else body
    if parts and parts[0] == "gpt":
        body = "GPT-" + "-".join(parts[1:]).upper()
        return f"{body} ({tier})" if tier else body
    return raw


def _is_gemini_model(model: str) -> bool:
    m = (model or "").lower()
    return ("gemini" in m) or ("neon" in m) or ("hydrogen" in m) or ("carbon" in m) or ("argon" in m)


def _classify_scene(
    *,
    model_steps: int,
    tool_calls: int,
    subagent_count: int,
    files_written: int,
    commands_run: int,
    peak_context: int,
) -> str:
    if subagent_count >= 2 and tool_calls >= 6:
        return "多 Agent 协作"
    if tool_calls >= max(3, int(model_steps * 0.55)) or commands_run >= 3:
        return "工具执行轮次"
    if files_written >= 2:
        return "代码编写与编辑"
    if peak_context >= 100_000:
        return "长上下文分析"
    return "对话与问答"


def _weighted_tokens(input_billed: int, cache_read: int, output_tokens: int) -> int:
    # Standard billing/quota equivalence: uncached input = 1x, cache read = 0.1x, output = 4x
    return int(round(max(0, input_billed) + max(0, cache_read) * 0.1 + max(0, output_tokens) * 4.0))


def _model_window(model: str) -> int:
    m = (model or "").lower()
    for prefix, win in MODEL_WINDOWS.items():
        if prefix in m:
            return win
    return 1_000_000


def _est_tokens(text: Any) -> int:
    if not text:
        return 0
    s = text if isinstance(text, str) else json.dumps(text, ensure_ascii=False)
    if not s:
        return 0
    non_ascii = sum(1 for ch in s if ord(ch) > 127)
    ascii_len = len(s) - non_ascii
    return max(1, int(non_ascii * 0.78 + ascii_len / 3.8))


def _unquote_arg(val: Any) -> str:
    if val is None:
        return ""
    if not isinstance(val, str):
        return str(val)
    s = val.strip()
    if len(s) >= 2 and s[0] == '"' and s[-1] == '"':
        try:
            decoded = json.loads(s)
            if isinstance(decoded, str):
                return decoded
        except Exception:
            return s[1:-1]
    return s


def _parse_iso(ts: str) -> datetime | None:
    if not ts:
        return None
    try:
        t = ts.strip()
        if t.endswith("Z"):
            t = t[:-1] + "+00:00"
        return datetime.fromisoformat(t)
    except Exception:
        return None


def _local_day(ts: str) -> str:
    dt = _parse_iso(ts)
    if not dt:
        return ""
    return dt.astimezone().strftime("%Y-%m-%d")


def _extract_user_text(content: str) -> str:
    m = USER_REQ_RE.search(content or "")
    text = m.group(1).strip() if m else (content or "").strip()
    return text


def _path_to_file_uri(path_str: str) -> str:
    p = path_str.replace("\\", "/")
    if not p.startswith("/"):
        p = "/" + p
    return "file://" + quote(p, safe="/:")


def _extract_program(cmdline: str) -> str:
    s = (cmdline or "").strip()
    if not s:
        return "shell"
    parts = re.split(r"\s*;\s*|\s*&&\s*", s)
    for part in parts:
        p = part.strip()
        if not p or p.startswith("$") or p.lower().startswith("set-location") or p.lower().startswith("cd "):
            continue
        if p.startswith("&"):
            p = p[1:].strip()
        m = re.match(r'^["\']?([^"\'\s]+)["\']?', p)
        if not m:
            continue
        tok = m.group(1)
        base = Path(tok.replace("\\", "/")).name.lower()
        for ext in (".exe", ".cmd", ".bat", ".ps1", ".cjs", ".mjs"):
            if base.endswith(ext):
                base = base[: -len(ext)]
        if base:
            return base
    return "powershell"


def _summarize_tool_arg(tname: str, targs: dict[str, Any]) -> str:
    if not isinstance(targs, dict) or not targs:
        return ""
    if tname in ("read_file", "write_file", "edit_file"):
        fpath = _unquote_arg(targs.get("Path") or targs.get("path"))
        if fpath:
            sm = SKILL_PATH_RE.search(fpath)
            if sm:
                return f"Skill:{sm.group(1)}"
            return Path(fpath.replace("\\", "/")).name or fpath[-36:]
    elif tname == "run_command":
        s = _unquote_arg(targs.get("toolSummary")) or _unquote_arg(targs.get("CommandLine"))
        return s.replace("\n", " ")[:44] if s else ""
    elif tname == "grep_search":
        q = _unquote_arg(targs.get("Query"))
        sp = _unquote_arg(targs.get("SearchPath"))
        base = Path(sp.replace("\\", "/")).name if sp else ""
        return f"{q[:26]} ({base})" if q and base else (q[:38] or base)
    elif tname == "find_by_name":
        pat = _unquote_arg(targs.get("Pattern"))
        sd = _unquote_arg(targs.get("SearchDirectory"))
        base = Path(sd.replace("\\", "/")).name if sd else ""
        return f"{pat[:24]} ({base})" if pat and base else (pat[:36] or base)
    elif tname == "list_dir":
        dp = _unquote_arg(targs.get("DirectoryPath"))
        return Path(dp.replace("\\", "/")).name if dp else ""
    elif tname == "search_web":
        return _unquote_arg(targs.get("query"))[:40]
    elif tname == "invoke_subagent":
        return _unquote_arg(targs.get("Role")) or _unquote_arg(targs.get("TypeName"))
    elif tname == "send_message":
        rec = _unquote_arg(targs.get("Recipient"))
        return rec[:10] if rec else ""
    elif tname == "call_mcp_tool":
        return _unquote_arg(targs.get("ToolName")) or _unquote_arg(targs.get("ServerName"))
    elif tname == "update_steps":
        st_list = targs.get("steps")
        return f"{len(st_list)} 步" if isinstance(st_list, list) else ""
    elif tname == "update_focus":
        return _unquote_arg(targs.get("focus"))[:40]
    for k, v in targs.items():
        if isinstance(v, (str, int, float)) and str(v).strip():
            sv = _unquote_arg(v).replace("\n", " ").strip()
            if sv:
                return sv[:36]
    return ""


def _discover_transcript_files() -> list[tuple[str, Path]]:
    if not BRAIN_DIR.is_dir():
        return []
    out: list[tuple[str, Path]] = []
    for entry in BRAIN_DIR.iterdir():
        if not entry.is_dir():
            continue
        t = entry / ".system_generated" / "logs" / "transcript.jsonl"
        if t.is_file():
            out.append((entry.name, t))
    out.sort(key=lambda item: item[1].stat().st_mtime, reverse=True)
    return out


def _read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return rows
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
            if isinstance(obj, dict):
                rows.append(obj)
        except Exception:
            continue
    return rows


def _parse_session_full(conv_id: str, path: Path) -> dict[str, Any]:
    st = path.stat()
    cache_key = str(path)
    cached = _DETAIL_CACHE.get(cache_key)
    if cached and cached[0] == st.st_mtime_ns and cached[1] == st.st_size:
        return cached[2]

    rows = _read_jsonl(path)
    title = ""
    models_seen: list[str] = []
    model_step_counts: Counter[str] = Counter()
    last_model = ""
    first_ts = ""
    last_ts = ""

    cum = {
        "system": 0,
        "user": 0,
        "skills": 0,
        "assistant": 0,
        "tools": 0,
        "events": 0,
    }

    total_input_billed = 0
    total_cache_read = 0
    total_output_tokens = 0
    gemini_input_billed = 0
    gemini_cache_read = 0
    gemini_output_tokens = 0
    gemini_steps = 0
    claude_input_billed = 0
    claude_cache_read = 0
    claude_output_tokens = 0
    claude_steps = 0
    peak_context = 0
    current_context = 0
    user_turns = 0
    model_steps = 0
    tool_calls_total = 0
    error_count = 0

    tool_counter: Counter[str] = Counter()
    skill_counter: Counter[str] = Counter()
    program_counter: Counter[str] = Counter()
    daily_tokens: defaultdict[str, int] = defaultdict(int)
    daily_calls: defaultdict[str, int] = defaultdict(int)

    step_series: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    browser_items: list[dict[str, Any]] = []
    files_map: dict[str, dict[str, Any]] = {}
    commands: list[dict[str, Any]] = []

    spawned_children: list[dict[str, Any]] = []
    child_role_by_id: dict[str, dict[str, Any]] = {}
    external_workers_map: dict[str, dict[str, Any]] = {}
    fleet_events: list[dict[str, Any]] = []
    gemini_step_records: list[tuple[str, int]] = []  # (ts, weighted_tokens)
    claude_step_records: list[tuple[str, int]] = []  # (ts, weighted_tokens)
    conv_dir = path.parents[2] if len(path.parents) >= 3 else path.parent

    # Pre-scan inline Monitor receipt JSONs that were read via read_file (survives receipt pruning)
    inline_receipts: dict[str, dict[str, Any]] = {}
    for _r in rows:
        if _r.get("type") == "GENERIC":
            _rc = str(_r.get("content") or "")
            if '"dispatch_id"' in _rc and '"executor"' in _rc:
                _jm = re.search(r'(\{"dispatch_id":[^\n]+\})', _rc)
                if _jm:
                    try:
                        _obj = json.loads(_jm.group(1))
                        if isinstance(_obj, dict) and _obj.get("dispatch_id"):
                            inline_receipts[str(_obj["dispatch_id"])] = _obj
                    except Exception:
                        pass

    pending_tools: list[dict[str, Any]] = []
    last_user_preview = ""
    last_user_id = ""
    turn_opener_shown = False
    new_in_this_step: list[str] = []
    new_in_ids: list[str] = []
    new_in_entries: list[dict[str, Any]] = []
    new_in_tokens = 0
    skill_meta: dict[str, dict[str, Any]] = {}
    pending_errors: list[dict[str, Any]] = []
    prev_activity_dt: datetime | None = None
    prev_prompt = 0
    prev_scaled: dict[str, int] | None = None
    baseline_system: int | None = None
    turn_index = 0

    for row in rows:
        idx = int(row.get("step_index", len(browser_items)))
        source = str(row.get("source") or "")
        rtype = str(row.get("type") or "")
        status = str(row.get("status") or "")
        ts = str(row.get("created_at") or "")
        row_dt = _parse_iso(ts)
        if ts:
            if not first_ts:
                first_ts = ts
            last_ts = ts

        if status == "ERROR" or rtype == "ERROR_MESSAGE" or row.get("error"):
            error_count += 1
            err_ev = {
                "step": idx,
                "turn": turn_index,
                "kind": "error",
                "label": "错误",
                "detail": str(row.get("error") or row.get("content") or "Step error")[:200],
                "delta": 0,
                "ts": ts,
            }
            events.append(err_ev)
            pending_errors.append(err_ev)

        if source == "USER_EXPLICIT" and rtype == "USER_INPUT":
            user_turns += 1
            turn_index = user_turns
            raw_c = str(row.get("content") or "")
            u_text = _extract_user_text(raw_c)
            if not title and u_text:
                title = u_text.splitlines()[0][:72]
            last_user_preview = u_text.replace("\n", " ")[:140]
            last_user_id = f"s{idx}"
            turn_opener_shown = False
            media = row.get("media") or []
            tok = _est_tokens(raw_c) + len(media) * 320
            cum["user"] += tok
            new_in_this_step.append(f"用户消息 ({tok} tok)")
            new_in_ids.append(f"s{idx}")
            new_in_entries.append(
                {
                    "tag": "用户",
                    "label": last_user_preview[:72] or "(空消息)",
                    "tokens": tok,
                    "id": f"s{idx}",
                    "kind": "user",
                    "isOpener": True,
                }
            )
            new_in_tokens += tok
            browser_items.append(
                {
                    "id": f"s{idx}",
                    "step": idx,
                    "modelStepSeq": model_steps + 1,
                    "turn": turn_index,
                    "category": "user",
                    "kind": "user",
                    "title": u_text.splitlines()[0][:80] if u_text else "(空消息)",
                    "tokens": tok,
                    "ts": ts,
                    "preview": u_text[:280],
                    "content": u_text[:12000],
                    "mediaCount": len(media),
                }
            )
            if row_dt:
                prev_activity_dt = row_dt
            continue

        if source in ("SYSTEM", "SYSTEM_SDK") and rtype == "SYSTEM_MESSAGE":
            raw_c = str(row.get("content") or "")
            tok = _est_tokens(raw_c)
            cum["events"] += tok
            m = SYS_MSG_HEADER_RE.search(raw_c)
            sender = m.group(2) if m else ("sdk" if source == "SYSTEM_SDK" else "system")
            msg_body = m.group(4).strip() if m else raw_c.strip()
            is_subagent_msg = sender not in ("system", "sdk", "") and "/" not in sender and len(sender) >= 16
            is_task_msg = "/" in sender and "task-" in sender

            if is_subagent_msg:
                label = f"子 Agent 回报 ({sender[:8]})"
            elif is_task_msg:
                label = "后台任务完成"
            elif source == "SYSTEM_SDK":
                label = "SDK / Hook 注入"
            else:
                label = "系统消息"

            new_in_this_step.append(f"{label} ({tok} tok)")
            new_in_ids.append(f"s{idx}")
            msg_first_line = msg_body.splitlines()[0].strip()[:64] if msg_body else ""
            new_in_entries.append(
                {
                    "tag": "子Agent" if is_subagent_msg else ("后台" if is_task_msg else "注入"),
                    "label": f"{label}: {msg_first_line}" if msg_first_line else label,
                    "tokens": tok,
                    "id": f"s{idx}",
                    "kind": "events",
                    "isOpener": False,
                }
            )
            new_in_tokens += tok
            browser_items.append(
                {
                    "id": f"s{idx}",
                    "step": idx,
                    "modelStepSeq": model_steps + 1,
                    "turn": turn_index,
                    "category": "events",
                    "kind": (
                        "subagent_reply"
                        if is_subagent_msg
                        else ("sdk_inject" if source == "SYSTEM_SDK" else "system")
                    ),
                    "title": label,
                    "sender": sender,
                    "tokens": tok,
                    "ts": ts,
                    "preview": msg_body.replace("\n", " ")[:220],
                    "content": msg_body[:12000],
                }
            )
            if is_subagent_msg:
                role_info = child_role_by_id.get(sender, {})
                fleet_events.append(
                    {
                        "id": f"fe-{idx}",
                        "step": idx,
                        "kind": "reply",
                        "from": sender,
                        "fromLabel": role_info.get("role") or sender[:8],
                        "to": conv_id,
                        "toLabel": "主 Agent",
                        "ts": m.group(1) if m else ts,
                        "summary": msg_body.replace("\n", " ")[:180],
                        "content": msg_body[:8000],
                    }
                )
            elif "BROWSER_HOST_FACTS" in msg_body:
                sub_m = re.search(r"subagent=([0-9a-f\-]{16,})", msg_body)
                sub_id = sub_m.group(1) if sub_m else "browser"
                fleet_events.append(
                    {
                        "id": f"fe-{idx}",
                        "step": idx,
                        "kind": "host_facts",
                        "from": "host",
                        "fromLabel": "Host 校验事实",
                        "to": sub_id,
                        "toLabel": child_role_by_id.get(sub_id, {}).get("role") or sub_id[:8],
                        "ts": m.group(1) if m else ts,
                        "summary": msg_body.replace("\n", " ")[:180],
                        "content": msg_body[:4000],
                    }
                )
            if row_dt:
                prev_activity_dt = row_dt
            continue

        if source == "MODEL" and rtype == "PLANNER_RESPONSE":
            model_steps += 1
            model = str(row.get("model") or last_model or "unknown")
            if model and model not in models_seen:
                models_seen.append(model)
            if model:
                model_step_counts[model] += 1
            is_model_switch = bool(last_model and model and model != last_model)
            if is_model_switch:
                events.append(
                    {
                        "step": idx,
                        "turn": turn_index,
                        "kind": "switch",
                        "label": "切换模型",
                        "detail": f"{format_model_name(last_model)} → {format_model_name(model)}",
                        "delta": 0,
                        "ts": ts,
                    }
                )
            last_model = model

            in_tok = int(row.get("input_tokens") or 0)
            cache_tok = int(row.get("cache_read_tokens") or 0)
            out_tok = int(row.get("output_tokens") or 0)
            prompt_tok = in_tok + cache_tok

            total_input_billed += in_tok
            total_cache_read += cache_tok
            total_output_tokens += out_tok
            bucket_k = quota_ledger.classify_bucket(model)
            if bucket_k == "gemini":
                gemini_input_billed += in_tok
                gemini_cache_read += cache_tok
                gemini_output_tokens += out_tok
                gemini_steps += 1
                w_step = _weighted_tokens(in_tok, cache_tok, out_tok)
                if ts and w_step > 0:
                    gemini_step_records.append((ts, w_step))
            elif bucket_k == "claude":
                claude_input_billed += in_tok
                claude_cache_read += cache_tok
                claude_output_tokens += out_tok
                claude_steps += 1
                w_step = _weighted_tokens(in_tok, cache_tok, out_tok)
                if ts and w_step > 0:
                    claude_step_records.append((ts, w_step))

            if prompt_tok > peak_context:
                peak_context = prompt_tok
            if prompt_tok > 0:
                current_context = prompt_tok

            day_key = _local_day(ts)
            if day_key:
                daily_tokens[day_key] += in_tok + cache_tok + out_tok
                daily_calls[day_key] += 1

            if baseline_system is None and prompt_tok > 0:
                baseline_system = max(1200, prompt_tok - cum["user"] - cum["events"])
                cum["system"] = baseline_system

            delta = (prompt_tok - prev_prompt) if (prev_prompt > 0 and prompt_tok > 0) else 0
            is_compaction = prev_prompt > 8000 and prompt_tok > 0 and delta < -max(4000, int(prev_prompt * 0.15))
            if is_compaction:
                events.append(
                    {
                        "step": idx,
                        "turn": turn_index,
                        "kind": "compact",
                        "label": "上下文压缩/回收",
                        "detail": f"窗口从 {prev_prompt:,} 降至 {prompt_tok:,}（回收 {abs(delta):,} tokens）",
                        "delta": delta,
                        "ts": ts,
                    }
                )

            est_sum = sum(cum.values()) or 1
            target_total = prompt_tok if prompt_tok > 0 else est_sum
            scaled = {k: int(round(cum[k] * target_total / est_sum)) for k in cum}
            diff = target_total - sum(scaled.values())
            if diff != 0:
                biggest = max(scaled, key=lambda k: scaled[k])
                scaled[biggest] = max(0, scaled[biggest] + diff)

            step_milestones: dict[str, dict[str, Any]] = {}

            def add_milestone(kind: str, label: str, count: int = 1) -> None:
                cur_m = step_milestones.get(kind)
                if cur_m:
                    cur_m["count"] += count
                else:
                    step_milestones[kind] = {"kind": kind, "label": label, "count": count}

            if pending_errors:
                add_milestone("error", "错误", len(pending_errors))
                pending_errors = []

            if is_model_switch:
                add_milestone("switch", f"切模型 → {format_model_name(model)}", 1)
            if is_compaction:
                add_milestone("compact", f"压缩回收 {abs(delta):,} tok", 1)

            step_dur_sec: float | None = None
            if row_dt and prev_activity_dt:
                raw_sec = (row_dt - prev_activity_dt).total_seconds()
                if 0.05 <= raw_sec <= 600.0:
                    step_dur_sec = round(raw_sec, 2)
            throughput_tps: float | None = None
            if step_dur_sec and step_dur_sec >= 0.3 and out_tok > 0:
                tps = round(out_tok / step_dur_sec, 1)
                if tps <= 1000.0:
                    throughput_tps = tps

            thinking = str(row.get("thinking") or "")
            answer = str(row.get("content") or "")
            tcs = row.get("tool_calls") or []
            if not isinstance(tcs, list):
                tcs = []

            tool_names_this_step: list[str] = []
            calls_brief: list[dict[str, str]] = []
            pending_tools = []
            for tc in tcs:
                if not isinstance(tc, dict):
                    continue
                tname = str(tc.get("name") or "unknown")
                targs = tc.get("args") if isinstance(tc.get("args"), dict) else {}
                tool_counter[tname] += 1
                tool_calls_total += 1
                tool_names_this_step.append(tname)
                calls_brief.append({"name": tname, "arg": _summarize_tool_arg(tname, targs)})
                op_ref: dict[str, Any] | None = None

                if tname in ("read_file", "write_file", "edit_file"):
                    fpath = _unquote_arg(targs.get("Path") or targs.get("path"))
                    if fpath:
                        act = "read" if tname == "read_file" else "write"
                        add_l, rem_l = (0, 0)
                        if tname == "write_file":
                            content_str = _unquote_arg(targs.get("Content"))
                            add_l = len(content_str.splitlines()) if content_str else 0
                        elif tname == "edit_file":
                            edits_list = targs.get("Edits")
                            if isinstance(edits_list, list):
                                for ed in edits_list:
                                    if isinstance(ed, dict):
                                        a, r = _calc_line_diff(
                                            _unquote_arg(ed.get("Target")),
                                            _unquote_arg(ed.get("Replacement")),
                                        )
                                        add_l += a
                                        rem_l += r
                            else:
                                add_l, rem_l = _calc_line_diff(
                                    _unquote_arg(targs.get("Target")),
                                    _unquote_arg(targs.get("Replacement")),
                                )
                        fentry = files_map.setdefault(
                            fpath,
                            {
                                "path": fpath,
                                "name": Path(fpath.replace("\\", "/")).name or fpath,
                                "fileUri": _path_to_file_uri(fpath),
                                "reads": 0,
                                "writes": 0,
                                "searches": 0,
                                "addedLines": 0,
                                "removedLines": 0,
                                "ops": [],
                            },
                        )
                        if act == "read":
                            fentry["reads"] += 1
                        else:
                            fentry["writes"] += 1
                            fentry["addedLines"] += add_l
                            fentry["removedLines"] += rem_l
                        op_ref = {
                            "step": idx,
                            "modelStepSeq": model_steps,
                            "tool": tname,
                            "action": act,
                            "added": add_l,
                            "removed": rem_l,
                            "browserId": f"s{idx}",
                            "ts": ts,
                        }
                        fentry["ops"].append(op_ref)

                        sm = SKILL_PATH_RE.search(fpath)
                        if tname == "read_file" and sm:
                            sname = sm.group(1)
                            skill_counter[sname] += 1
                            add_milestone("skill", f"Skill: {sname}", 1)
                            events.append(
                                {
                                    "step": idx,
                                    "turn": turn_index,
                                    "kind": "skill",
                                    "label": f"加载 Skill: {sname}",
                                    "detail": fpath,
                                    "delta": 0,
                                    "ts": ts,
                                }
                            )
                elif tname in ("grep_search", "find_by_name", "list_dir"):
                    spath = _unquote_arg(
                        targs.get("SearchPath") or targs.get("SearchDirectory") or targs.get("DirectoryPath")
                    )
                    if spath:
                        fentry = files_map.setdefault(
                            spath,
                            {
                                "path": spath,
                                "name": Path(spath.replace("\\", "/")).name or spath,
                                "fileUri": _path_to_file_uri(spath),
                                "reads": 0,
                                "writes": 0,
                                "searches": 0,
                                "addedLines": 0,
                                "removedLines": 0,
                                "ops": [],
                            },
                        )
                        fentry["searches"] += 1
                        op_ref = {
                            "step": idx,
                            "modelStepSeq": model_steps,
                            "tool": tname,
                            "action": "search",
                            "added": 0,
                            "removed": 0,
                            "browserId": f"s{idx}",
                            "ts": ts,
                        }
                        fentry["ops"].append(op_ref)
                elif tname == "update_steps":
                    st_list = targs.get("steps")
                    st_cnt = len(st_list) if isinstance(st_list, list) and st_list else 1
                    done_cnt = (
                        sum(1 for x in st_list if isinstance(x, dict) and x.get("status") == "done")
                        if isinstance(st_list, list)
                        else 0
                    )
                    add_milestone("todo", f"任务清单 ({done_cnt}/{st_cnt})", st_cnt)
                    events.append(
                        {
                            "step": idx,
                            "turn": turn_index,
                            "kind": "todo",
                            "label": "更新任务清单",
                            "detail": f"共 {st_cnt} 项（已完成 {done_cnt} 项）",
                            "delta": 0,
                            "ts": ts,
                        }
                    )
                elif tname == "ask_question":
                    q_list = targs.get("questions")
                    q_cnt = len(q_list) if isinstance(q_list, list) and q_list else 1
                    add_milestone("question", "向用户提问", q_cnt)
                    events.append(
                        {
                            "step": idx,
                            "turn": turn_index,
                            "kind": "question",
                            "label": "向用户提问",
                            "detail": f"发起 {q_cnt} 个确认问题",
                            "delta": 0,
                            "ts": ts,
                        }
                    )
                elif tname == "invoke_subagent":
                    role_name = _unquote_arg(targs.get("Role")) or _unquote_arg(targs.get("TypeName")) or "Subagent"
                    add_milestone("subagent", f"派生 {role_name}", 1)
                elif tname == "swarm" and _unquote_arg(targs.get("action")).lower() == "add":
                    w_name = _unquote_arg(targs.get("name")) or "worker"
                    w_brief = _unquote_arg(targs.get("brief"))
                    w_model = _unquote_arg(targs.get("model")) or "inherit"
                    w_key = f"ext:swarm:{w_name}"
                    add_milestone("subagent", f"Swarm: {w_name}", 1)
                    external_workers_map[w_key] = {
                        "conversationId": w_key,
                        "isExternal": True,
                        "executor": "swarm",
                        "subagentType": "Swarm",
                        "role": f"Swarm · {w_name}",
                        "title": f"Swarm Worker: {w_name}",
                        "model": format_model_name(w_model) if w_model != "inherit" else format_model_name(model),
                        "status": "active",
                        "totalTokens": 0,
                        "currentContext": 0,
                        "peakContext": 0,
                        "cacheHitRate": 0.0,
                        "modelSteps": 0,
                        "toolCalls": 0,
                        "durationSeconds": 0,
                        "spawnStep": idx,
                        "lastTs": ts,
                        "promptPreview": w_brief[:360],
                        "dispatchIds": [w_name],
                        "reportUri": "",
                    }
                    events.append(
                        {
                            "step": idx,
                            "turn": turn_index,
                            "kind": "subagent",
                            "label": f"派生 Swarm: {w_name}",
                            "detail": w_brief.replace("\n", " ")[:180],
                            "delta": 0,
                            "ts": ts,
                        }
                    )
                    fleet_events.append(
                        {
                            "id": f"fe-{idx}-swarm-{w_name}",
                            "step": idx,
                            "kind": "spawn",
                            "from": conv_id,
                            "fromLabel": "主 Agent",
                            "to": w_key,
                            "toLabel": f"Swarm · {w_name}",
                            "ts": ts,
                            "summary": f"Swarm 派生 {w_name}: {w_brief.replace(chr(10), ' ')[:160]}",
                            "content": w_brief[:8000],
                        }
                    )
                elif tname == "send_message":
                    rec = _unquote_arg(targs.get("Recipient"))
                    msg = _unquote_arg(targs.get("Message"))
                    fleet_events.append(
                        {
                            "id": f"fe-{idx}-send",
                            "step": idx,
                            "kind": "send_message",
                            "from": conv_id,
                            "fromLabel": "主 Agent",
                            "to": rec,
                            "toLabel": child_role_by_id.get(rec, {}).get("role") or rec[:8],
                            "ts": ts,
                            "summary": msg.replace("\n", " ")[:180],
                            "content": msg[:8000],
                        }
                    )

                monitor_ref: dict[str, Any] | None = None
                mon_call = _extract_monitor_call(tname, targs)
                if mon_call is not None:
                    mon_tool, mon_args = mon_call
                    mon_prompt = str(mon_args.get("prompt") or mon_args.get("reply") or "").strip()
                    mon_did = str(mon_args.get("dispatch_id") or mon_args.get("parent_dispatch_id") or "").strip()
                    if mon_prompt or mon_did:
                        add_milestone("subagent", f"派单 {mon_did or mon_tool}", 1)
                        monitor_ref = {
                            "tool": mon_tool,
                            "dispatchId": mon_did,
                            "prompt": mon_prompt,
                            "mode": str(mon_args.get("mode") or ""),
                            "effort": str(mon_args.get("effort") or ""),
                            "cwd": str(mon_args.get("cwd") or ""),
                            "resumeSid": str(mon_args.get("resume_session_id") or ""),
                            "callStep": idx,
                            "callTs": ts,
                        }
                pending_tools.append(
                    {"name": tname, "args": targs, "step": idx, "ts": ts, "opRef": op_ref, "monitorRef": monitor_ref}
                )

            resp_parts = []
            if answer.strip():
                resp_parts.append(answer.strip().replace("\n", " ")[:120])
            if tool_names_this_step:
                resp_parts.append("调用工具: " + ", ".join(tool_names_this_step[:6]))
            if not resp_parts and thinking:
                resp_parts.append("思考: " + thinking.replace("\n", " ")[:100])

            added_items_cnt = len(new_in_ids)
            added_tok_val = delta if delta > 0 else new_in_tokens
            removed_tok_val = abs(delta) if delta < 0 else 0

            is_turn_first = not turn_opener_shown
            turn_opener_shown = True
            filtered_in_entries = [
                x for x in new_in_entries if not (is_turn_first and x.get("isOpener"))
            ]
            cat_deltas: dict[str, int] = {}
            if prev_scaled is not None and prev_prompt > 0 and prompt_tok > 0:
                for ck in scaled:
                    cd = scaled[ck] - prev_scaled.get(ck, 0)
                    if cd != 0:
                        cat_deltas[ck] = cd

            step_series.append(
                {
                    "step": idx,
                    "seq": model_steps,
                    "turn": turn_index,
                    "ts": ts,
                    "model": format_model_name(model),
                    "rawModel": model,
                    "promptTokens": prompt_tok,
                    "inputTokens": in_tok,
                    "cacheReadTokens": cache_tok,
                    "outputTokens": out_tok,
                    "cacheRate": round((cache_tok / prompt_tok) * 100, 1) if prompt_tok > 0 else None,
                    "cacheRateValid": prompt_tok > 0,
                    "deltaTokens": delta,
                    "categoryDeltas": cat_deltas,
                    "durationSec": step_dur_sec,
                    "throughputTps": throughput_tps,
                    "isModelSwitch": is_model_switch,
                    "isCompaction": is_compaction,
                    "isLongestStep": False,
                    "isBiggestJump": False,
                    "milestones": list(step_milestones.values()),
                    "addedItems": added_items_cnt,
                    "addedTokens": added_tok_val,
                    "removedTokens": removed_tok_val,
                    "composition": scaled,
                    "brief": {
                        "isTurnFirst": is_turn_first,
                        "user": last_user_preview if is_turn_first else "",
                        "turnUser": last_user_preview,
                        "userId": last_user_id if is_turn_first else "",
                        "inSummary": " · ".join(new_in_this_step[:4]) if new_in_this_step else "延续上一步上下文",
                        "inId": new_in_ids[-1] if new_in_ids else "",
                        "inputs": [
                            {
                                "tag": x["tag"],
                                "label": x["label"],
                                "tokens": x["tokens"],
                                "id": x["id"],
                                "kind": x["kind"],
                            }
                            for x in filtered_in_entries[:4]
                        ],
                        "inputsMore": max(0, len(filtered_in_entries) - 4),
                        "thinking": thinking.strip().replace("\n", " ")[:240] if thinking.strip() else "",
                        "responseText": answer.strip().replace("\n", " ")[:240] if answer.strip() else "",
                        "calls": calls_brief[:6],
                        "callsMore": max(0, len(calls_brief) - 6),
                        "response": " | ".join(resp_parts) if resp_parts else "(空回复)",
                        "responseId": f"s{idx}",
                    },
                }
            )
            new_in_this_step = []
            new_in_ids = []
            new_in_entries = []
            new_in_tokens = 0
            if prompt_tok > 0:
                prev_prompt = prompt_tok
                prev_scaled = dict(scaled)
            if row_dt:
                prev_activity_dt = row_dt

            think_tok = _est_tokens(thinking)
            ans_tok = _est_tokens(answer)
            tc_tok = _est_tokens(tcs)
            cum["assistant"] += think_tok + ans_tok
            cum["tools"] += tc_tok

            kinds = []
            if thinking:
                kinds.append("thinking")
            if tcs:
                kinds.append("tools")
            if answer.strip():
                kinds.append("answer")

            browser_items.append(
                {
                    "id": f"s{idx}",
                    "step": idx,
                    "modelStepSeq": model_steps,
                    "turn": turn_index,
                    "category": "assistant",
                    "kind": kinds[0] if kinds else "answer",
                    "kinds": kinds,
                    "model": format_model_name(model),
                    "title": (
                        f"回复 + {len(tcs)} 个工具"
                        if answer.strip() and tcs
                        else (f"调用工具: {', '.join(tool_names_this_step[:3])}" if tcs else "助手回复")
                    ),
                    "tokens": out_tok or (think_tok + ans_tok + tc_tok),
                    "promptTokens": prompt_tok,
                    "cacheReadTokens": cache_tok,
                    "ts": ts,
                    "preview": (answer.strip() or thinking.strip() or ", ".join(tool_names_this_step))[:260],
                    "thinking": thinking[:10000],
                    "answer": answer[:12000],
                    "toolCalls": [
                        {
                            "name": str(tc.get("name") or ""),
                            "argsPreview": json.dumps(tc.get("args") or {}, ensure_ascii=False)[:600],
                        }
                        for tc in tcs
                        if isinstance(tc, dict)
                    ],
                }
            )
            continue

        if source == "MODEL" and rtype == "GENERIC":
            raw_c = str(row.get("content") or "")
            media = row.get("media") or []
            tok = _est_tokens(raw_c) + len(media) * 320
            matched_tc = pending_tools.pop(0) if pending_tools else None
            tname = matched_tc["name"] if matched_tc else "tool_result"
            targs = matched_tc["args"] if matched_tc else {}
            if matched_tc and isinstance(matched_tc.get("opRef"), dict):
                matched_tc["opRef"]["browserId"] = f"s{idx}"

            is_skill_read = False
            if tname == "read_file":
                fpath = _unquote_arg(targs.get("Path") or targs.get("path"))
                if SKILL_PATH_RE.search(fpath):
                    is_skill_read = True
                    cum["skills"] += tok
                else:
                    cum["tools"] += tok
            else:
                cum["tools"] += tok

            if matched_tc and isinstance(matched_tc.get("monitorRef"), dict):
                mref = matched_tc["monitorRef"]
                m_file = MONITOR_RESULT_FILE_RE.search(raw_c)
                m_exec = MONITOR_EXEC_RE.search(raw_c)
                did = mref.get("dispatchId") or (m_exec.group(1) if m_exec else f"dispatch-{idx}")
                exec_name = (m_exec.group(2) if m_exec else "DSH").upper()
                receipt_data: dict[str, Any] = {}
                receipt_path: Path | None = None
                report_uri = ""
                if m_file:
                    cand_rcpt = conv_dir / f"{m_file.group(1)}.json"
                    if cand_rcpt.is_file():
                        receipt_path = cand_rcpt
                        report_uri = _path_to_file_uri(str(cand_rcpt))
                        try:
                            parsed_rcpt = json.loads(cand_rcpt.read_text(encoding="utf-8", errors="replace"))
                            if isinstance(parsed_rcpt, dict):
                                receipt_data = parsed_rcpt
                        except Exception:
                            receipt_data = {}
                if not receipt_data and did in inline_receipts:
                    receipt_data = inline_receipts[did]

                executor_raw = str(receipt_data.get("executor") or exec_name).strip().lower()
                exec_badge = "DSH" if executor_raw == "dsh" else ("Codex" if executor_raw == "codex" else exec_name)
                native_sid = str(receipt_data.get("native_session_id") or mref.get("resumeSid") or "").strip()
                rcpt_status = str(receipt_data.get("status") or ("running" if receipt_path else "ended")).strip().lower()
                rcpt_model = _format_external_model(str(receipt_data.get("model") or ""))
                rcpt_cwd = str(receipt_data.get("workdir") or mref.get("cwd") or "")
                rcpt_updated_ms = int(receipt_data.get("updated_ms") or 0)
                rcpt_updated_iso = (
                    datetime.fromtimestamp(rcpt_updated_ms / 1000.0).astimezone().isoformat()
                    if rcpt_updated_ms > 0
                    else ts
                )

                reply_text = str(receipt_data.get("final_message") or "")
                full_file = str(receipt_data.get("final_message_file") or "").strip()
                if full_file:
                    full_path = conv_dir / full_file
                    if full_path.is_file():
                        report_uri = _path_to_file_uri(str(full_path))
                        try:
                            reply_text = full_path.read_text(encoding="utf-8", errors="replace")
                        except Exception:
                            pass
                err_detail = str(receipt_data.get("error_detail") or "").strip()
                if not reply_text and err_detail:
                    reply_text = f"[执行失败] {err_detail}"

                worker_key = f"ext:{executor_raw}:{native_sid}" if native_sid else f"ext:{executor_raw}:{did}"
                is_followup = worker_key in external_workers_map or mref.get("tool") in (
                    "continue_monitor_dispatch",
                    "reply_to_monitor_question",
                )
                dsh_stats = _read_dsh_projcache_stats(native_sid) if executor_raw == "dsh" and native_sid else {}
                cwd_label = Path(rcpt_cwd.replace("\\", "/")).name if rcpt_cwd else did
                worker_label = f"{exec_badge} · {did}"

                dur_sec = 0
                if dsh_stats.get("createdAtMs") and rcpt_updated_ms > dsh_stats["createdAtMs"]:
                    dur_sec = max(0, int((rcpt_updated_ms - dsh_stats["createdAtMs"]) / 1000))
                else:
                    d_call = _parse_iso(mref.get("callTs") or ts)
                    d_upd = _parse_iso(rcpt_updated_iso)
                    if d_call and d_upd:
                        dur_sec = max(0, int((d_upd - d_call).total_seconds()))

                existing_w = external_workers_map.get(worker_key)
                if existing_w:
                    if did not in existing_w["dispatchIds"]:
                        existing_w["dispatchIds"].append(did)
                    existing_w["status"] = rcpt_status
                    existing_w["lastTs"] = rcpt_updated_iso
                    if rcpt_model and rcpt_model != "Unknown":
                        existing_w["model"] = rcpt_model
                    if report_uri:
                        existing_w["reportUri"] = report_uri
                    if dsh_stats:
                        existing_w["totalTokens"] = dsh_stats.get("totalTokens", existing_w["totalTokens"])
                        existing_w["currentContext"] = dsh_stats.get("currentContext", existing_w["currentContext"])
                        existing_w["peakContext"] = max(existing_w["peakContext"], dsh_stats.get("currentContext", 0))
                        existing_w["cacheHitRate"] = dsh_stats.get("cacheHitRate", existing_w["cacheHitRate"])
                        existing_w["modelSteps"] = dsh_stats.get("modelSteps", existing_w["modelSteps"])
                    if dur_sec > existing_w["durationSeconds"]:
                        existing_w["durationSeconds"] = dur_sec
                    existing_w["role"] = f"{exec_badge} · {cwd_label} ({len(existing_w['dispatchIds'])} 轮)"
                else:
                    cur_c = int(dsh_stats.get("currentContext") or 0)
                    external_workers_map[worker_key] = {
                        "conversationId": worker_key,
                        "isExternal": True,
                        "executor": executor_raw,
                        "subagentType": exec_badge,
                        "role": worker_label,
                        "title": f"{exec_badge} 派单: {did}",
                        "model": rcpt_model,
                        "status": rcpt_status,
                        "totalTokens": int(dsh_stats.get("totalTokens") or 0),
                        "currentContext": cur_c,
                        "peakContext": cur_c,
                        "cacheHitRate": float(dsh_stats.get("cacheHitRate") or 0.0),
                        "modelSteps": int(dsh_stats.get("modelSteps") or 0),
                        "toolCalls": 0,
                        "durationSeconds": dur_sec,
                        "spawnStep": mref.get("callStep") or idx,
                        "lastTs": rcpt_updated_iso,
                        "promptPreview": (mref.get("prompt") or "")[:360],
                        "dispatchIds": [did],
                        "reportUri": report_uri,
                        "workdir": rcpt_cwd,
                        "mode": mref.get("mode") or "",
                    }

                mode_tag = f" [{mref['mode']}]" if mref.get("mode") else ""
                prompt_full = mref.get("prompt") or ""
                ev_kind = "send_message" if is_followup else "spawn"
                events.append(
                    {
                        "step": idx,
                        "turn": turn_index,
                        "kind": "subagent",
                        "label": f"{'续派' if is_followup else '派发'} {exec_badge}: {did}",
                        "detail": f"{rcpt_status}{mode_tag} · {rcpt_cwd or did}",
                        "delta": 0,
                        "ts": ts,
                    }
                )
                fleet_events.append(
                    {
                        "id": f"fe-{idx}-mon-{did}",
                        "step": mref.get("callStep") or idx,
                        "kind": ev_kind,
                        "from": conv_id,
                        "fromLabel": "主 Agent",
                        "to": worker_key,
                        "toLabel": f"{exec_badge} ({did})",
                        "ts": mref.get("callTs") or ts,
                        "summary": f"{'续派' if is_followup else '派单'} {did}{mode_tag}: {prompt_full.replace(chr(10), ' ')[:160]}",
                        "content": prompt_full[:10000],
                    }
                )
                if rcpt_status in ("completed", "failed", "aborted", "cancelled") or reply_text:
                    status_zh = {"completed": "完成", "failed": "失败", "aborted": "中止"}.get(rcpt_status, rcpt_status)
                    sum_line = (reply_text or f"状态：{status_zh}").replace("\n", " ").strip()[:180]
                    fleet_events.append(
                        {
                            "id": f"fe-{idx}-mon-reply-{did}",
                            "step": idx,
                            "kind": "reply",
                            "from": worker_key,
                            "fromLabel": f"{exec_badge} ({did})",
                            "to": conv_id,
                            "toLabel": "主 Agent",
                            "ts": rcpt_updated_iso,
                            "summary": f"[{status_zh}] {sum_line}",
                            "content": (reply_text or f"派单 {did} 状态：{rcpt_status}")[:12000],
                        }
                    )

            sm = SUBAGENT_CREATED_RE.search(raw_c)
            if sm:
                try:
                    sub_json = json.loads(sm.group(1))
                    sub_cid = str(sub_json.get("conversationId") or "")
                    if sub_cid:
                        role = _unquote_arg(targs.get("Role")) or "Subagent"
                        sub_type = _unquote_arg(targs.get("TypeName")) or "subagent"
                        sub_model = _unquote_arg(targs.get("Model")) or "inherit"
                        sub_prompt = _unquote_arg(targs.get("Prompt"))
                        info = {
                            "conversationId": sub_cid,
                            "role": role,
                            "type": sub_type,
                            "requestedModel": sub_model,
                            "prompt": sub_prompt[:1000],
                            "spawnStep": idx,
                            "spawnTs": ts,
                        }
                        spawned_children.append(info)
                        child_role_by_id[sub_cid] = info
                        events.append(
                            {
                                "step": idx,
                                "turn": turn_index,
                                "kind": "subagent",
                                "label": f"派生子 Agent: {role}",
                                "detail": f"{sub_type} ({sub_cid[:8]})",
                                "delta": 0,
                                "ts": ts,
                            }
                        )
                        fleet_events.append(
                            {
                                "id": f"fe-{idx}-spawn",
                                "step": idx,
                                "kind": "spawn",
                                "from": conv_id,
                                "fromLabel": "主 Agent",
                                "to": sub_cid,
                                "toLabel": role,
                                "ts": ts,
                                "summary": f"派生 {sub_type}: {sub_prompt.replace(chr(10), ' ')[:160]}",
                                "content": sub_prompt[:8000],
                            }
                        )
                except Exception:
                    pass

            if tname == "run_command":
                cmdline = _unquote_arg(targs.get("CommandLine"))
                summary = _unquote_arg(targs.get("toolSummary"))
                prog = _extract_program(cmdline)
                program_counter[prog] += 1
                em = EXIT_CODE_RE.search(raw_c)
                if em:
                    exit_code: int | None = int(em.group(1))
                    cmd_status = "ok" if exit_code == 0 else "error"
                elif "running as a background task" in raw_c:
                    exit_code = None
                    cmd_status = "bg"
                else:
                    exit_code = 0 if status == "DONE" else -1
                    cmd_status = "ok" if status == "DONE" else "error"

                dur_ms = 0
                c1 = CREATED_AT_RE.search(raw_c)
                c2 = COMPLETED_AT_RE.search(raw_c)
                if c1 and c2:
                    d1, d2 = _parse_iso(c1.group(1)), _parse_iso(c2.group(1))
                    if d1 and d2:
                        dur_ms = max(0, int((d2 - d1).total_seconds() * 1000))

                commands.append(
                    {
                        "step": idx,
                        "browserId": f"s{idx}",
                        "program": prog,
                        "summary": summary or prog,
                        "hasIntent": bool(summary),
                        "command": cmdline[:800],
                        "status": cmd_status,
                        "exitCode": exit_code,
                        "durationMs": dur_ms,
                        "ts": ts,
                        "outputPreview": raw_c[:2000],
                    }
                )

            skill_name_for_res = ""
            if is_skill_read:
                sm_res = SKILL_PATH_RE.search(_unquote_arg(targs.get("Path") or targs.get("path")))
                if sm_res:
                    skill_name_for_res = sm_res.group(1)
                    smeta = skill_meta.setdefault(
                        skill_name_for_res,
                        {"name": skill_name_for_res, "lastStep": idx, "lastTs": ts, "browserId": f"s{idx}", "tokens": 0},
                    )
                    smeta["lastStep"] = idx
                    smeta["lastTs"] = ts
                    smeta["browserId"] = f"s{idx}"
                    smeta["tokens"] += tok

            if skill_name_for_res:
                new_in_this_step.append(f"Skill: {skill_name_for_res} ({tok} tok)")
                new_in_entries.append(
                    {
                        "tag": "Skill",
                        "label": skill_name_for_res,
                        "tokens": tok,
                        "id": f"s{idx}",
                        "kind": "skills",
                        "isOpener": False,
                    }
                )
            else:
                arg_hint = _summarize_tool_arg(tname, targs)
                in_lbl = f"{tname} › {arg_hint}" if arg_hint else tname
                new_in_this_step.append(f"{in_lbl} ({tok} tok)")
                new_in_entries.append(
                    {
                        "tag": "工具",
                        "label": in_lbl,
                        "tokens": tok,
                        "id": f"s{idx}",
                        "kind": "tools",
                        "isOpener": False,
                    }
                )
            new_in_ids.append(f"s{idx}")
            new_in_tokens += tok
            browser_items.append(
                {
                    "id": f"s{idx}",
                    "step": idx,
                    "modelStepSeq": model_steps + 1,
                    "turn": turn_index,
                    "category": "skills" if is_skill_read else "tools",
                    "kind": "skill" if is_skill_read else "tool_result",
                    "toolName": tname,
                    "status": status or "DONE",
                    "title": (
                        f"Skill: {skill_name_for_res}"
                        if skill_name_for_res
                        else f"{tname} 返回"
                    ),
                    "tokens": tok,
                    "ts": ts,
                    "preview": raw_c.replace("\n", " ")[:240],
                    "content": raw_c[:12000],
                    "argsPreview": json.dumps(targs, ensure_ascii=False)[:600] if targs else "",
                }
            )
            if row_dt:
                prev_activity_dt = row_dt

    # Post-pass: cache reporting normalization (0% vs unreported) + longest step & biggest jump
    has_cache_reporting = total_cache_read > 0
    if step_series:
        longest_idx = -1
        longest_val = 2.99
        jump_idx = -1
        jump_val = 1999
        for i_s, sp in enumerate(step_series):
            if has_cache_reporting and (sp.get("promptTokens") or 0) > 0:
                sp["cacheRateValid"] = True
                if sp.get("cacheRate") is None:
                    sp["cacheRate"] = 0.0
            else:
                sp["cacheRateValid"] = False
                sp["cacheRate"] = None
            d_s = sp.get("durationSec")
            if isinstance(d_s, (int, float)) and d_s > longest_val:
                longest_val = d_s
                longest_idx = i_s
            dl = sp.get("deltaTokens") or 0
            if dl > jump_val:
                jump_val = dl
                jump_idx = i_s
        if longest_idx >= 0:
            step_series[longest_idx]["isLongestStep"] = True
        if jump_idx >= 0:
            step_series[jump_idx]["isBiggestJump"] = True

    turns_map: dict[int, dict[str, Any]] = {}
    turn_first_user: dict[int, tuple[str, str]] = {}
    turn_milestones: dict[int, dict[str, dict[str, Any]]] = defaultdict(dict)
    turn_dur_sum: defaultdict[int, float] = defaultdict(float)
    turn_added_items: defaultdict[int, int] = defaultdict(int)
    turn_added_toks: defaultdict[int, int] = defaultdict(int)
    turn_removed_toks: defaultdict[int, int] = defaultdict(int)
    turn_has_compact: defaultdict[int, bool] = defaultdict(bool)
    turn_has_switch: defaultdict[int, bool] = defaultdict(bool)

    for s in step_series:
        tnum = s["turn"] or 1
        if tnum not in turn_first_user:
            sb = s.get("brief") or {}
            turn_first_user[tnum] = (sb.get("user") or sb.get("turnUser") or "", sb.get("userId") or "")
        if isinstance(s.get("durationSec"), (int, float)):
            turn_dur_sum[tnum] += float(s["durationSec"])
        turn_added_items[tnum] += int(s.get("addedItems") or 0)
        turn_added_toks[tnum] += int(s.get("addedTokens") or 0)
        turn_removed_toks[tnum] += int(s.get("removedTokens") or 0)
        if s.get("isCompaction"):
            turn_has_compact[tnum] = True
        if s.get("isModelSwitch"):
            turn_has_switch[tnum] = True
        for ms in s.get("milestones") or ():
            mk = ms["kind"]
            if mk in turn_milestones[tnum]:
                turn_milestones[tnum][mk]["count"] += ms["count"]
            else:
                turn_milestones[tnum][mk] = dict(ms)
        t_u_txt, t_u_id = turn_first_user[tnum]
        t_brief = {**(s.get("brief") or {}), "isTurnFirst": True, "user": t_u_txt, "userId": t_u_id}
        turns_map[tnum] = {
            "turn": tnum,
            "step": s["step"],
            "seq": s["seq"],
            "ts": s["ts"],
            "model": s["model"],
            "promptTokens": s["promptTokens"],
            "inputTokens": s["inputTokens"],
            "cacheReadTokens": s["cacheReadTokens"],
            "outputTokens": s["outputTokens"],
            "cacheRate": s["cacheRate"],
            "cacheRateValid": s.get("cacheRateValid", False),
            "durationSec": round(turn_dur_sum[tnum], 2) if turn_dur_sum[tnum] > 0 else None,
            "throughputTps": s.get("throughputTps"),
            "composition": s["composition"],
            "brief": t_brief,
            "isCompaction": turn_has_compact[tnum],
            "isModelSwitch": turn_has_switch[tnum],
            "isLongestStep": False,
            "isBiggestJump": False,
            "milestones": list(turn_milestones[tnum].values()),
            "addedItems": turn_added_items[tnum],
            "addedTokens": turn_added_toks[tnum],
            "removedTokens": turn_removed_toks[tnum],
        }
    turn_series = []
    prev_t_tok = 0
    prev_t_comp: dict[str, int] | None = None
    for tnum in sorted(turns_map):
        item = turns_map[tnum]
        item["deltaTokens"] = (item["promptTokens"] - prev_t_tok) if prev_t_tok > 0 else 0
        if prev_t_comp is not None and prev_t_tok > 0 and item["promptTokens"] > 0:
            item["categoryDeltas"] = {
                ck: item["composition"][ck] - prev_t_comp.get(ck, 0)
                for ck in item["composition"]
                if item["composition"][ck] - prev_t_comp.get(ck, 0) != 0
            }
        else:
            item["categoryDeltas"] = {}
        prev_t_tok = item["promptTokens"]
        prev_t_comp = dict(item["composition"])
        turn_series.append(item)

    if turn_series:
        lt_idx, lt_val = -1, 2.99
        jt_idx, jt_val = -1, 1999
        for i_t, tp in enumerate(turn_series):
            d_t = tp.get("durationSec")
            if isinstance(d_t, (int, float)) and d_t > lt_val:
                lt_val = d_t
                lt_idx = i_t
            dl_t = tp.get("deltaTokens") or 0
            if dl_t > jt_val:
                jt_val = dl_t
                jt_idx = i_t
        if lt_idx >= 0:
            turn_series[lt_idx]["isLongestStep"] = True
        if jt_idx >= 0:
            turn_series[jt_idx]["isBiggestJump"] = True

    dur_s = 0
    d_start, d_end = _parse_iso(first_ts), _parse_iso(last_ts)
    if d_start and d_end:
        dur_s = max(0, int((d_end - d_start).total_seconds()))

    total_prompt_sum = total_input_billed + total_cache_read
    cache_hit_rate = round((total_cache_read / total_prompt_sum) * 100, 1) if total_prompt_sum > 0 else 0.0
    dominant_raw = model_step_counts.most_common(1)[0][0] if model_step_counts else (last_model or "unknown")
    dominant_display = format_model_name(dominant_raw)
    model_win = _model_window(dominant_raw)
    occupancy_pct = round((current_context / model_win) * 100, 2) if model_win > 0 else 0.0
    files_list = sorted(
        files_map.values(),
        key=lambda f: (f["reads"] + f["writes"] + f["searches"]),
        reverse=True,
    )
    files_written = sum(1 for f in files_list if f["writes"] > 0)
    total_added_lines = sum(f["addedLines"] for f in files_list)
    total_removed_lines = sum(f["removedLines"] for f in files_list)
    cmd_summary = {
        "total": len(commands),
        "ok": sum(1 for c in commands if c["status"] == "ok"),
        "error": sum(1 for c in commands if c["status"] == "error"),
        "bg": sum(1 for c in commands if c["status"] == "bg"),
        "totalDurationMs": sum(int(c.get("durationMs") or 0) for c in commands),
    }
    external_workers = list(external_workers_map.values())
    scene = _classify_scene(
        model_steps=model_steps,
        tool_calls=tool_calls_total,
        subagent_count=len(spawned_children) + len(external_workers),
        files_written=files_written,
        commands_run=len(commands),
        peak_context=peak_context,
    )
    weighted_tok = _weighted_tokens(total_input_billed, total_cache_read, total_output_tokens)
    gemini_weighted_tok = _weighted_tokens(gemini_input_billed, gemini_cache_read, gemini_output_tokens)
    claude_weighted_tok = _weighted_tokens(claude_input_billed, claude_cache_read, claude_output_tokens)
    primary_quota_bucket = (
        "gemini"
        if gemini_steps >= claude_steps and gemini_steps > 0
        else ("claude" if claude_steps > 0 else "")
    )
    current_comp = step_series[-1]["composition"] if step_series else cum

    detail = {
        "conversationId": conv_id,
        "title": title or f"会话 {conv_id[:8]}",
        "transcriptPath": str(path),
        "transcriptUri": _path_to_file_uri(str(path)),
        "firstTs": first_ts,
        "lastTs": last_ts,
        "mtime": st.st_mtime,
        "durationSeconds": dur_s,
        "model": dominant_display,
        "rawModel": dominant_raw,
        "models": [format_model_name(m) for m in models_seen],
        "scene": scene,
        "modelWindow": model_win,
        "occupancyPct": occupancy_pct,
        "stats": {
            "userTurns": user_turns,
            "modelSteps": model_steps,
            "totalSteps": len(rows),
            "toolCalls": tool_calls_total,
            "errors": error_count,
            "currentContext": current_context,
            "peakContext": peak_context,
            "totalInputBilled": total_input_billed,
            "totalCacheRead": total_cache_read,
            "totalOutputTokens": total_output_tokens,
            "totalTokens": total_input_billed + total_cache_read + total_output_tokens,
            "weightedTokens": weighted_tok,
            "geminiWeightedTokens": gemini_weighted_tok,
            "claudeWeightedTokens": claude_weighted_tok,
            "geminiInputBilled": gemini_input_billed,
            "geminiCacheRead": gemini_cache_read,
            "geminiOutputTokens": gemini_output_tokens,
            "geminiSteps": gemini_steps,
            "claudeInputBilled": claude_input_billed,
            "claudeCacheRead": claude_cache_read,
            "claudeOutputTokens": claude_output_tokens,
            "claudeSteps": claude_steps,
            "quotaBucket": primary_quota_bucket,
            "cacheHitRate": cache_hit_rate,
            "hasCacheReporting": has_cache_reporting,
            "subagentCount": len(spawned_children) + len(external_workers),
            "filesTouched": len(files_list),
            "filesAddedLines": total_added_lines,
            "filesRemovedLines": total_removed_lines,
            "commandsRun": len(commands),
        },
        "commandSummary": cmd_summary,
        "currentComposition": current_comp,
        "stepSeries": step_series[-1500:],
        "turnSeries": turn_series[-500:],
        "events": events[-800:],
        "browserItems": browser_items[-1500:],
        "files": files_list[:500],
        "commands": commands[-600:],
        "topTools": [{"name": k, "count": v} for k, v in tool_counter.most_common(25)],
        "topSkills": [
            {
                "name": k,
                "count": v,
                "lastStep": skill_meta.get(k, {}).get("lastStep", 0),
                "lastTs": skill_meta.get(k, {}).get("lastTs", ""),
                "browserId": skill_meta.get(k, {}).get("browserId", ""),
                "tokens": skill_meta.get(k, {}).get("tokens", 0),
            }
            for k, v in skill_counter.most_common(25)
        ],
        "topPrograms": [{"name": k, "count": v} for k, v in program_counter.most_common(20)],
        "dailyTokens": dict(daily_tokens),
        "dailyCalls": dict(daily_calls),
        "spawnedChildren": spawned_children,
        "externalWorkers": external_workers,
        "fleetEvents": fleet_events[-300:],
        "_geminiStepRecords": gemini_step_records,
        "_claudeStepRecords": claude_step_records,
    }

    _DETAIL_CACHE[cache_key] = (st.st_mtime_ns, st.st_size, detail)
    return detail


def _build_parent_index(details: list[dict[str, Any]]) -> dict[str, tuple[str, dict[str, Any]]]:
    parent_of: dict[str, tuple[str, dict[str, Any]]] = {}
    for d in details:
        for ch in d.get("spawnedChildren", []):
            cid = ch.get("conversationId")
            if cid:
                parent_of[cid] = (d["conversationId"], ch)
    return parent_of


def _extract_summary_from_detail(d: dict[str, Any], mtime_ns: int, size: int) -> dict[str, Any]:
    return {
        "mtime_ns": mtime_ns,
        "size": size,
        "conversationId": d["conversationId"],
        "title": d["title"],
        "firstTs": d["firstTs"],
        "lastTs": d["lastTs"],
        "mtime": d["mtime"],
        "durationSeconds": d["durationSeconds"],
        "model": d["model"],
        "rawModel": d["rawModel"],
        "models": d["models"],
        "scene": d["scene"],
        "modelWindow": d["modelWindow"],
        "occupancyPct": d["occupancyPct"],
        "stats": d["stats"],
        "currentComposition": d["currentComposition"],
        "topTools": d["topTools"],
        "topSkills": d["topSkills"],
        "topPrograms": d["topPrograms"],
        "dailyTokens": d["dailyTokens"],
        "dailyCalls": d["dailyCalls"],
        "spawnedChildren": d["spawnedChildren"],
        "_geminiStepRecords": d.get("_geminiStepRecords", []),
        "_claudeStepRecords": d.get("_claudeStepRecords", []),
    }


def _load_recent_summaries(limit: int = 160) -> list[dict[str, Any]]:
    files = _discover_transcript_files()[:limit]
    disk = _load_summary_disk_cache()
    dirty = False
    out: list[dict[str, Any]] = []
    for cid, p in files:
        try:
            st = p.stat()
        except OSError:
            continue
        rec = disk.get(cid)
        if rec and rec.get("mtime_ns") == st.st_mtime_ns and rec.get("size") == st.st_size:
            out.append(rec)
            continue
        detail = _parse_session_full(cid, p)
        summary = _extract_summary_from_detail(detail, st.st_mtime_ns, st.st_size)
        disk[cid] = summary
        dirty = True
        out.append(summary)
    if dirty:
        _save_summary_disk_cache(disk)
    return out


def _load_recent_details(limit: int = 60) -> list[dict[str, Any]]:
    files = _discover_transcript_files()[:limit]
    return [_parse_session_full(cid, p) for cid, p in files]


def get_browser_item_detail(conversation_id: str, item_id: str) -> dict[str, Any]:
    if not conversation_id or not item_id:
        return {"ok": False, "error": "Missing conversation_id or item_id"}
    cand = BRAIN_DIR / conversation_id / ".system_generated" / "logs" / "transcript.jsonl"
    if not cand.is_file():
        return {"ok": False, "error": "Session transcript not found"}
    detail = _parse_session_full(conversation_id, cand)
    for it in detail.get("browserItems", []):
        if it.get("id") == item_id:
            return {"ok": True, "item": it}
    return {"ok": False, "error": f"Item {item_id} not found"}


def _public_detail(d: dict[str, Any], ls_meta: dict[str, dict[str, Any]]) -> dict[str, Any]:
    out = {k: v for k, v in d.items() if not k.startswith("_")}
    meta = ls_meta.get(d["conversationId"])
    if meta:
        if meta.get("summary"):
            out["title"] = meta["summary"]
        out["project"] = meta.get("project") or "未绑定项目"
        out["projectKey"] = meta.get("projectKey") or "__unbound__"
    else:
        out["project"] = "未绑定项目"
        out["projectKey"] = "__unbound__"
    return out


def list_sessions_compact(
    limit: int = 50,
    *,
    details: list[dict[str, Any]] | None = None,
    ls_meta: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    if details is None:
        details = _load_recent_details(limit=limit)
    if ls_meta is None:
        ls_meta = _fetch_ls_trajectories()
    parent_of = _build_parent_index(details)
    out = []
    for d in details:
        cid = d["conversationId"]
        pinfo = parent_of.get(cid)
        meta = ls_meta.get(cid, {})
        title = meta.get("summary") or d["title"]
        out.append(
            {
                "conversationId": cid,
                "title": (pinfo[1].get("role") + " · " + title) if pinfo else title,
                "project": meta.get("project") or "未绑定项目",
                "isSubagent": pinfo is not None,
                "parentId": pinfo[0] if pinfo else None,
                "role": pinfo[1].get("role") if pinfo else None,
                "subagentType": pinfo[1].get("type") if pinfo else None,
                "model": d["model"],
                "scene": d["scene"],
                "lastTs": d["lastTs"],
                "mtime": d["mtime"],
                "stats": d["stats"],
                "occupancyPct": d["occupancyPct"],
                "currentComposition": d["currentComposition"],
            }
        )
    return out


def get_session_payload(conversation_id: str = "") -> dict[str, Any]:
    files = _discover_transcript_files()
    if not files:
        return {"ok": False, "error": "未找到任何 Antigravity 会话日志", "sessions": []}

    summaries = _load_recent_summaries(limit=80)
    ls_meta = _fetch_ls_trajectories()
    parent_of = _build_parent_index(summaries)
    by_id_sum = {d["conversationId"]: d for d in summaries}

    target_cid = conversation_id
    if not target_cid:
        for d in summaries:
            if d["conversationId"] not in parent_of:
                target_cid = d["conversationId"]
                break
        if not target_cid:
            target_cid = summaries[0]["conversationId"]

    cand = BRAIN_DIR / target_cid / ".system_generated" / "logs" / "transcript.jsonl"
    if not cand.is_file():
        target_cid = summaries[0]["conversationId"]
        cand = BRAIN_DIR / target_cid / ".system_generated" / "logs" / "transcript.jsonl"
    target = _parse_session_full(target_cid, cand)

    sessions = list_sessions_compact(limit=80, details=summaries, ls_meta=ls_meta)
    fleet = build_fleet_payload(target["conversationId"], preloaded={target["conversationId"]: target}, parent_of=parent_of, ls_meta=ls_meta)
    return {
        "ok": True,
        "session": _public_detail(target, ls_meta),
        "fleet": fleet,
        "sessions": sessions,
    }


def build_fleet_payload(
    conversation_id: str,
    *,
    preloaded: dict[str, dict[str, Any]] | None = None,
    parent_of: dict[str, tuple[str, dict[str, Any]]] | None = None,
    ls_meta: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if preloaded is None:
        details = _load_recent_details(limit=50)
        preloaded = {d["conversationId"]: d for d in details}
    if parent_of is None:
        parent_of = _build_parent_index(list(preloaded.values()))
    if ls_meta is None:
        ls_meta = _fetch_ls_trajectories()

    root_id = conversation_id
    visited_up = {root_id}
    while root_id in parent_of and parent_of[root_id][0] not in visited_up:
        root_id = parent_of[root_id][0]
        visited_up.add(root_id)

    def get_detail(cid: str) -> dict[str, Any] | None:
        if cid in preloaded:
            return preloaded[cid]
        cand = BRAIN_DIR / cid / ".system_generated" / "logs" / "transcript.jsonl"
        if cand.is_file():
            d = _parse_session_full(cid, cand)
            preloaded[cid] = d
            return d
        return None

    members: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    all_events: list[dict[str, Any]] = []
    seen: set[str] = set()

    def walk(cid: str, depth: int, spawn_info: dict[str, Any] | None = None, parent_id: str | None = None):
        if cid in seen or depth > 4:
            return
        seen.add(cid)
        d = get_detail(cid)
        meta = ls_meta.get(cid, {})
        if d:
            members.append(
                {
                    "conversationId": cid,
                    "parentId": parent_id,
                    "depth": depth,
                    "isRoot": depth == 0,
                    "isCurrent": cid == conversation_id,
                    "role": (spawn_info or {}).get("role") or ("主 Agent" if depth == 0 else cid[:8]),
                    "subagentType": (spawn_info or {}).get("type") or ("coordinator" if depth == 0 else "subagent"),
                    "title": meta.get("summary") or d["title"],
                    "model": d["model"],
                    "occupancyPct": d["occupancyPct"],
                    "currentContext": d["stats"]["currentContext"],
                    "peakContext": d["stats"]["peakContext"],
                    "totalTokens": d["stats"]["totalTokens"],
                    "cacheHitRate": d["stats"]["cacheHitRate"],
                    "modelSteps": d["stats"]["modelSteps"],
                    "toolCalls": d["stats"]["toolCalls"],
                    "durationSeconds": d["durationSeconds"],
                    "currentComposition": d["currentComposition"],
                    "lastTs": d["lastTs"],
                    "promptPreview": ((spawn_info or {}).get("prompt") or "")[:360],
                }
            )
            for fe in d.get("fleetEvents", []):
                all_events.append({**fe, "ownerSession": cid})
            for ch in d.get("spawnedChildren", []):
                child_cid = ch.get("conversationId")
                if child_cid:
                    edges.append(
                        {
                            "from": cid,
                            "to": child_cid,
                            "role": ch.get("role") or child_cid[:8],
                            "type": ch.get("type") or "subagent",
                            "step": ch.get("spawnStep", 0),
                        }
                    )
                    walk(child_cid, depth + 1, spawn_info=ch, parent_id=cid)
            for ew in d.get("externalWorkers", []):
                ew_id = ew.get("conversationId")
                if not ew_id or ew_id in seen:
                    continue
                seen.add(ew_id)
                edges.append(
                    {
                        "from": cid,
                        "to": ew_id,
                        "role": ew.get("role") or ew_id,
                        "type": ew.get("subagentType") or "external",
                        "step": ew.get("spawnStep", 0),
                    }
                )
                ew_win = 128_000 if ew.get("executor") == "dsh" else 200_000
                ew_ctx = int(ew.get("currentContext") or 0)
                members.append(
                    {
                        "conversationId": ew_id,
                        "parentId": cid,
                        "depth": depth + 1,
                        "isRoot": False,
                        "isCurrent": False,
                        "isExternal": True,
                        "status": ew.get("status") or "",
                        "reportUri": ew.get("reportUri") or "",
                        "dispatchIds": ew.get("dispatchIds") or [],
                        "role": ew.get("role") or ew_id,
                        "subagentType": ew.get("subagentType") or "DSH",
                        "title": ew.get("title") or ew.get("role") or ew_id,
                        "model": ew.get("model") or "Unknown",
                        "occupancyPct": round((ew_ctx / ew_win) * 100.0, 1) if ew_ctx > 0 else 0.0,
                        "currentContext": ew_ctx,
                        "peakContext": int(ew.get("peakContext") or ew_ctx),
                        "totalTokens": int(ew.get("totalTokens") or 0),
                        "cacheHitRate": float(ew.get("cacheHitRate") or 0.0),
                        "modelSteps": int(ew.get("modelSteps") or 0),
                        "toolCalls": int(ew.get("toolCalls") or 0),
                        "durationSeconds": int(ew.get("durationSeconds") or 0),
                        "currentComposition": {
                            "system": 0,
                            "user": 0,
                            "skills": 0,
                            "assistant": 0,
                            "tools": 0,
                            "events": 0,
                        },
                        "lastTs": ew.get("lastTs") or "",
                        "promptPreview": ew.get("promptPreview") or "",
                    }
                )
        else:
            members.append(
                {
                    "conversationId": cid,
                    "parentId": parent_id,
                    "depth": depth,
                    "isRoot": depth == 0,
                    "isCurrent": cid == conversation_id,
                    "role": (spawn_info or {}).get("role") or cid[:8],
                    "subagentType": (spawn_info or {}).get("type") or "subagent",
                    "title": (spawn_info or {}).get("role") or f"子 Agent {cid[:8]}",
                    "model": format_model_name((spawn_info or {}).get("requestedModel") or "unknown"),
                    "occupancyPct": 0.0,
                    "currentContext": 0,
                    "peakContext": 0,
                    "totalTokens": 0,
                    "cacheHitRate": 0.0,
                    "modelSteps": 0,
                    "toolCalls": 0,
                    "durationSeconds": 0,
                    "currentComposition": {"system": 0, "user": 0, "skills": 0, "assistant": 0, "tools": 0, "events": 0},
                    "lastTs": (spawn_info or {}).get("spawnTs") or "",
                    "promptPreview": ((spawn_info or {}).get("prompt") or "")[:360],
                }
            )

    walk(root_id, 0)
    all_events.sort(key=lambda e: str(e.get("ts") or ""))

    family_tokens = sum(m["totalTokens"] for m in members)
    family_tools = sum(m["toolCalls"] for m in members)
    family_steps = sum(m["modelSteps"] for m in members)

    return {
        "rootId": root_id,
        "currentId": conversation_id,
        "memberCount": len(members),
        "subagentCount": max(0, len(members) - 1),
        "familyTokens": family_tokens,
        "familyTools": family_tools,
        "familySteps": family_steps,
        "members": members,
        "edges": edges,
        "timeline": all_events[-160:],
    }


def get_insights_payload(range_key: str = "30d", day_filter: str = "") -> dict[str, Any]:
    # Fast loopback snapshot when LS env vars exist; otherwise use instant cache + non-blocking background CLI refresh
    if quota_ledger._has_ls_env():
        try:
            quota_ledger.record_snapshot(event="insights_open", timeout=0.9, allow_cli=False)
        except Exception:
            pass
        live_all = quota_ledger.fetch_live_buckets(timeout=1.2, allow_cli=False)
    else:
        live_all, cache_age = quota_ledger.get_cached_live_buckets(max_age_s=3600.0)
        if not live_all.get("available"):
            # Cold start with no hook cache yet: do one bounded official `agy usage --json` fetch
            try:
                quota_ledger.record_snapshot(event="insights_open", allow_cli=True, cli_timeout=7.0, min_interval_s=0.0)
            except Exception:
                pass
            live_all, _ = quota_ledger.get_cached_live_buckets(max_age_s=3600.0)
        elif cache_age > 25.0:
            # Return cached live buckets in <1ms and refresh asynchronously via official `agy usage --json`
            quota_ledger.trigger_background_snapshot(event="insights_open", min_interval_s=20.0)

    details = _load_recent_summaries(limit=160)
    ls_meta = _fetch_ls_trajectories()
    live_buckets = live_all.get("buckets") or {}
    tier_name = str(live_all.get("tier") or "")
    live_gemini = live_buckets.get("gemini") or {
        "available": False,
        "remainingPct": None,
        "consumedPct": None,
        "resetTime": "",
        "windowStartIso": "",
        "windowEndIso": "",
    }
    live_claude = live_buckets.get("claude") or {
        "available": False,
        "remainingPct": None,
        "consumedPct": None,
        "resetTime": "",
        "windowStartIso": "",
        "windowEndIso": "",
    }
    parent_of = _build_parent_index(details)

    # Compute per-bucket window tokens and persist rolling window calibration
    session_window_weighted: dict[str, dict[str, int]] = {"gemini": defaultdict(int), "claude": defaultdict(int)}
    for bname, lb in (("gemini", live_gemini), ("claude", live_claude)):
        ws = _parse_iso(lb.get("windowStartIso") or "")
        we = _parse_iso(lb.get("windowEndIso") or "")
        rec_key = "_geminiStepRecords" if bname == "gemini" else "_claudeStepRecords"
        if lb.get("available") and ws and we:
            total_win_w = 0
            for d in details:
                cid = d["conversationId"]
                for step_ts, w_tok in d.get(rec_key, []):
                    sdt = _parse_iso(step_ts)
                    if sdt and ws <= sdt <= we:
                        session_window_weighted[bname][cid] += w_tok
                        total_win_w += w_tok
            consumed_pct = float(lb.get("consumedPct") or 0.0)
            quota_ledger.update_window_calibration(
                bname,
                str(lb.get("resetTime") or ""),
                tier_name,
                consumed_pct,
                total_win_w,
            )

    cal = quota_ledger.load_calibration()
    ledger_state = quota_ledger.load_state()
    measured_map = ledger_state.get("sessionMeasured") or {}

    gem_cal = cal.get("gemini") or {}
    gem_reg = gem_cal.get("regression") or {}
    gem_unit = float(gem_cal.get("tokensPer1Pct") or quota_ledger.DEFAULT_TOKENS_PER_1PCT["gemini"])
    gem_calibrated = bool(gem_reg.get("fitted") or (gem_cal.get("windowRecords") or {}))

    cla_cal = cal.get("claude") or {}
    cla_reg = cla_cal.get("regression") or {}
    cla_unit = float(cla_cal.get("tokensPer1Pct") or quota_ledger.DEFAULT_TOKENS_PER_1PCT["claude"])
    cla_calibrated = bool(cla_reg.get("fitted") or (cla_cal.get("windowRecords") or {}))

    total_ledger_samples = sum(
        int((v.get("gemini") or {}).get("samples") or 0) + int((v.get("claude") or {}).get("samples") or 0)
        for v in measured_map.values()
        if isinstance(v, dict)
    )

    now_local = datetime.now().astimezone()
    today_str = now_local.strftime("%Y-%m-%d")
    if range_key == "today":
        cutoff_str = today_str
    elif range_key == "7d":
        cutoff_str = (now_local - timedelta(days=6)).strftime("%Y-%m-%d")
    elif range_key == "30d":
        cutoff_str = (now_local - timedelta(days=29)).strftime("%Y-%m-%d")
    else:
        cutoff_str = ""

    heatmap_totals: defaultdict[str, int] = defaultdict(int)
    heatmap_calls: defaultdict[str, int] = defaultdict(int)
    for d in details:
        for dk, v in d.get("dailyTokens", {}).items():
            heatmap_totals[dk] += v
        for dk, v in d.get("dailyCalls", {}).items():
            heatmap_calls[dk] += v

    heatmap: list[dict[str, Any]] = []
    for i in range(55, -1, -1):
        day = (now_local - timedelta(days=i)).strftime("%Y-%m-%d")
        heatmap.append({"day": day, "tokens": heatmap_totals.get(day, 0), "calls": heatmap_calls.get(day, 0)})

    last7: list[dict[str, Any]] = [
        {"day": h["day"], "label": h["day"][5:], "tokens": h["tokens"], "calls": h["calls"]}
        for h in heatmap[-7:]
    ]

    filtered: list[dict[str, Any]] = []
    for d in details:
        s_days = set(d.get("dailyTokens", {}).keys())
        if not s_days and d.get("lastTs"):
            ld = _local_day(d["lastTs"])
            if ld:
                s_days.add(ld)
        if day_filter:
            if day_filter not in s_days:
                continue
        elif cutoff_str:
            if not any(dk >= cutoff_str for dk in s_days):
                continue
        filtered.append(d)

    total_tokens = 0
    total_in = 0
    total_cache = 0
    total_out = 0
    total_calls = 0
    total_tools = 0
    total_turns = 0
    total_subagents = 0
    agg_comp = Counter()
    agg_tools = Counter()
    agg_skills = Counter()
    agg_programs = Counter()

    def build_row(d: dict[str, Any], *, role_override: str | None = None, parent_id: str | None = None) -> dict[str, Any]:
        cid = d["conversationId"]
        st = d["stats"]
        meta = ls_meta.get(cid, {})
        proj = meta.get("project") or "未绑定项目"
        proj_key = meta.get("projectKey") or "__unbound__"
        if proj_key == "__unbound__" and parent_id and parent_id in ls_meta:
            proj = ls_meta[parent_id].get("project") or proj
            proj_key = ls_meta[parent_id].get("projectKey") or proj_key

        q_bucket = str(st.get("quotaBucket") or ("gemini" if st.get("geminiWeightedTokens", 0) > 0 else ""))
        if q_bucket == "claude":
            b_in = int(st.get("claudeInputBilled") or 0)
            b_cache = int(st.get("claudeCacheRead") or 0)
            b_out = int(st.get("claudeOutputTokens") or 0)
            b_steps = int(st.get("claudeSteps") or 0)
            b_unit = cla_unit
        elif q_bucket == "gemini":
            b_in = int(st.get("geminiInputBilled") or st.get("totalInputBilled") or 0)
            b_cache = int(st.get("geminiCacheRead") or st.get("totalCacheRead") or 0)
            b_out = int(st.get("geminiOutputTokens") or st.get("totalOutputTokens") or 0)
            b_steps = int(st.get("geminiSteps") or st.get("modelSteps") or 0)
            b_unit = gem_unit
        else:
            b_in = b_cache = b_out = b_steps = 0
            b_unit = gem_unit

        qres = quota_ledger.compute_session_quota(
            cid, q_bucket, b_in, b_cache, b_out, b_steps, cal, measured_map
        )
        g_pct = round(float(qres["pct"]), 2)
        win_w = session_window_weighted.get(q_bucket, {}).get(cid, 0) if q_bucket else 0
        win_pct = round(win_w / b_unit, 2) if (win_w > 0 and b_unit > 0) else 0.0

        return {
            "conversationId": cid,
            "shortId": cid[:8],
            "title": role_override or meta.get("summary") or d["title"],
            "project": proj,
            "projectKey": proj_key,
            "isSubagent": parent_id is not None,
            "parentId": parent_id,
            "role": role_override,
            "model": d["model"],
            "scene": d["scene"],
            "lastTs": d["lastTs"],
            "durationSeconds": d["durationSeconds"],
            "occupancyPct": d["occupancyPct"],
            "calls": st["modelSteps"],
            "totalTokens": st["totalTokens"],
            "weightedTokens": st["weightedTokens"],
            "inputBilled": st["totalInputBilled"],
            "cacheRead": st["totalCacheRead"],
            "outputTokens": st["totalOutputTokens"],
            "cacheHitRate": st["cacheHitRate"],
            "hasCacheReporting": bool(st.get("hasCacheReporting", st["totalCacheRead"] > 0)),
            "peakContext": st["peakContext"],
            "quotaBucket": q_bucket,
            "geminiQuotaPct": g_pct,
            "quotaMeasuredPct": qres["measuredPct"],
            "quotaEstimatedPct": qres["estimatedPct"],
            "quotaSource": qres["source"],
            "quotaCoveragePct": qres["coveragePct"],
            "quotaSamples": qres["samples"],
            "windowQuotaPct": win_pct,
            "inCurrentWindow": win_w > 0,
            "stats": st,
            "currentComposition": d["currentComposition"],
            "children": [],
            "childCount": 0,
        }

    # Build top-level rows (root sessions roll up their child subagents into expandable rows!)
    filtered_ids = {d["conversationId"] for d in filtered}
    children_by_parent: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for d in details:
        cid = d["conversationId"]
        if cid in parent_of:
            pid, spawn_info = parent_of[cid]
            children_by_parent[pid].append(build_row(d, role_override=spawn_info.get("role") or cid[:8], parent_id=pid))

    for d in filtered:
        st = d["stats"]
        total_tokens += st["totalTokens"]
        total_in += st["totalInputBilled"]
        total_cache += st["totalCacheRead"]
        total_out += st["totalOutputTokens"]
        total_calls += st["modelSteps"]
        total_tools += st["toolCalls"]
        total_turns += st["userTurns"]
        total_subagents += st["subagentCount"]
        for k, v in d["currentComposition"].items():
            agg_comp[k] += v
        for item in d["topTools"]:
            agg_tools[item["name"]] += item["count"]
        for item in d["topSkills"]:
            agg_skills[item["name"]] += item["count"]
        for item in d["topPrograms"]:
            agg_programs[item["name"]] += item["count"]

    root_rows: list[dict[str, Any]] = []
    for d in filtered:
        cid = d["conversationId"]
        # Skip child subagents at top level if their parent is also in filtered
        if cid in parent_of and parent_of[cid][0] in filtered_ids:
            continue
        pinfo = parent_of.get(cid)
        row = build_row(d, role_override=(pinfo[1].get("role") if pinfo else None), parent_id=(pinfo[0] if pinfo else None))
        ch_list = children_by_parent.get(cid, [])
        if ch_list:
            # Roll up parent + children into parent's summary row (just like Image 1!)
            row["children"] = sorted(ch_list, key=lambda x: x["totalTokens"], reverse=True)
            row["childCount"] = len(ch_list)
            roll_calls = row["calls"] + sum(c["calls"] for c in ch_list)
            roll_in = row["inputBilled"] + sum(c["inputBilled"] for c in ch_list)
            roll_cache = row["cacheRead"] + sum(c["cacheRead"] for c in ch_list)
            roll_out = row["outputTokens"] + sum(c["outputTokens"] for c in ch_list)
            roll_total = roll_in + roll_cache + roll_out
            roll_weighted = row["weightedTokens"] + sum(c["weightedTokens"] for c in ch_list)
            roll_gpct = round(row["geminiQuotaPct"] + sum(c["geminiQuotaPct"] for c in ch_list), 2)
            roll_mpct = round(row["quotaMeasuredPct"] + sum(c["quotaMeasuredPct"] for c in ch_list), 2)
            roll_epct = round(row["quotaEstimatedPct"] + sum(c["quotaEstimatedPct"] for c in ch_list), 2)
            roll_samples = row["quotaSamples"] + sum(c["quotaSamples"] for c in ch_list)
            roll_wpct = round(row["windowQuotaPct"] + sum(c["windowQuotaPct"] for c in ch_list), 2)
            roll_prompt = roll_in + roll_cache
            row["calls"] = roll_calls
            row["inputBilled"] = roll_in
            row["cacheRead"] = roll_cache
            row["outputTokens"] = roll_out
            row["totalTokens"] = roll_total
            row["weightedTokens"] = roll_weighted
            row["cacheHitRate"] = round((roll_cache / roll_prompt) * 100.0, 1) if roll_prompt > 0 else 0.0
            row["hasCacheReporting"] = roll_cache > 0
            row["geminiQuotaPct"] = roll_gpct
            row["quotaMeasuredPct"] = roll_mpct
            row["quotaEstimatedPct"] = roll_epct
            row["quotaSamples"] = roll_samples
            if roll_gpct <= 0:
                row["quotaSource"] = "none"
            elif roll_mpct > 0 and roll_epct <= 0.01:
                row["quotaSource"] = "measured"
            elif roll_mpct > 0:
                row["quotaSource"] = "hybrid"
            else:
                row["quotaSource"] = "estimated"
            row["windowQuotaPct"] = roll_wpct
            row["inCurrentWindow"] = row["inCurrentWindow"] or any(c["inCurrentWindow"] for c in ch_list)
            if ch_list:
                latest_child_ts = max((c["lastTs"] for c in ch_list if c["lastTs"]), default="")
                if latest_child_ts > row["lastTs"]:
                    row["lastTs"] = latest_child_ts
        root_rows.append(row)

    # Project rollup ("项目汇总")
    proj_map: dict[str, dict[str, Any]] = {}
    for r in root_rows:
        pk = r["projectKey"]
        p = proj_map.setdefault(
            pk,
            {
                "projectKey": pk,
                "project": r["project"],
                "sessionCount": 0,
                "subagentCount": 0,
                "calls": 0,
                "inputBilled": 0,
                "cacheRead": 0,
                "outputTokens": 0,
                "totalTokens": 0,
                "weightedTokens": 0,
                "geminiQuotaPct": 0.0,
                "quotaMeasuredPct": 0.0,
                "quotaEstimatedPct": 0.0,
                "peakContext": 0,
                "lastTs": "",
                "_models": Counter(),
            },
        )
        p["sessionCount"] += 1
        p["subagentCount"] += r["childCount"]
        p["calls"] += r["calls"]
        p["inputBilled"] += r["inputBilled"]
        p["cacheRead"] += r["cacheRead"]
        p["outputTokens"] += r["outputTokens"]
        p["totalTokens"] += r["totalTokens"]
        p["weightedTokens"] += r["weightedTokens"]
        p["geminiQuotaPct"] = round(p["geminiQuotaPct"] + r["geminiQuotaPct"], 2)
        p["quotaMeasuredPct"] = round(p["quotaMeasuredPct"] + r.get("quotaMeasuredPct", 0.0), 2)
        p["quotaEstimatedPct"] = round(p["quotaEstimatedPct"] + r.get("quotaEstimatedPct", 0.0), 2)
        p["peakContext"] = max(p["peakContext"], r["peakContext"])
        if r["lastTs"] > p["lastTs"]:
            p["lastTs"] = r["lastTs"]
        p["_models"][r["model"]] += max(1, r["calls"])

    projects = []
    for p in proj_map.values():
        prompt_sum_p = p["inputBilled"] + p["cacheRead"]
        dom_model = p["_models"].most_common(1)[0][0] if p["_models"] else "Unknown"
        projects.append(
            {
                "projectKey": p["projectKey"],
                "project": p["project"],
                "sessionCount": p["sessionCount"],
                "subagentCount": p["subagentCount"],
                "dominantModel": dom_model,
                "calls": p["calls"],
                "inputBilled": p["inputBilled"],
                "cacheRead": p["cacheRead"],
                "outputTokens": p["outputTokens"],
                "totalTokens": p["totalTokens"],
                "weightedTokens": p["weightedTokens"],
                "cacheHitRate": round((p["cacheRead"] / prompt_sum_p) * 100.0, 1) if prompt_sum_p > 0 else 0.0,
                "hasCacheReporting": p["cacheRead"] > 0,
                "geminiQuotaPct": p["geminiQuotaPct"],
                "quotaMeasuredPct": p["quotaMeasuredPct"],
                "quotaEstimatedPct": p["quotaEstimatedPct"],
                "quotaSource": (
                    "none"
                    if p["geminiQuotaPct"] <= 0
                    else (
                        "measured"
                        if p["quotaMeasuredPct"] > 0 and p["quotaEstimatedPct"] <= 0.01
                        else ("hybrid" if p["quotaMeasuredPct"] > 0 else "estimated")
                    )
                ),
                "peakContext": p["peakContext"],
                "lastTs": p["lastTs"],
            }
        )
    projects.sort(key=lambda x: (x["projectKey"] == "__unbound__", -x["totalTokens"]))

    prompt_sum = total_in + total_cache
    cache_rate = round((total_cache / prompt_sum) * 100, 1) if prompt_sum > 0 else 0.0

    return {
        "ok": True,
        "range": range_key,
        "dayFilter": day_filter,
        "hostToday": today_str,
        "quota": {
            "available": bool(live_gemini.get("available")),
            "remainingPct": round(float(live_gemini["remainingPct"]), 1) if live_gemini.get("remainingPct") is not None else None,
            "consumedPct": round(float(live_gemini["consumedPct"]), 1) if live_gemini.get("consumedPct") is not None else None,
            "resetTime": live_gemini.get("resetTime") or "",
            "tier": tier_name,
            "calibrated": gem_calibrated,
            "tokensPer1Pct": int(round(gem_unit)),
            "ledgerEnabled": True,
            "ledgerSamples": total_ledger_samples,
            "regressionFitted": bool(gem_reg.get("fitted")),
            "regressionR2": float(gem_reg.get("r2") or 0.0),
            "regressionSamples": int(gem_reg.get("sampleCount") or 0),
            "relWeights": gem_reg.get("relWeights") or quota_ledger.DEFAULT_WEIGHTS,
            "buckets": {
                "gemini": {
                    "available": bool(live_gemini.get("available")),
                    "remainingPct": round(float(live_gemini["remainingPct"]), 2) if live_gemini.get("remainingPct") is not None else None,
                    "consumedPct": round(float(live_gemini["consumedPct"]), 2) if live_gemini.get("consumedPct") is not None else None,
                    "resetTime": live_gemini.get("resetTime") or "",
                    "calibrated": gem_calibrated,
                    "tokensPer1Pct": int(round(gem_unit)),
                    "windowCount": len(gem_cal.get("windowRecords") or {}),
                    "regressionFitted": bool(gem_reg.get("fitted")),
                    "regressionR2": float(gem_reg.get("r2") or 0.0),
                    "regressionSamples": int(gem_reg.get("sampleCount") or 0),
                },
                "claude": {
                    "available": bool(live_claude.get("available")),
                    "remainingPct": round(float(live_claude["remainingPct"]), 2) if live_claude.get("remainingPct") is not None else None,
                    "consumedPct": round(float(live_claude["consumedPct"]), 2) if live_claude.get("consumedPct") is not None else None,
                    "resetTime": live_claude.get("resetTime") or "",
                    "calibrated": cla_calibrated,
                    "tokensPer1Pct": int(round(cla_unit)),
                    "windowCount": len(cla_cal.get("windowRecords") or {}),
                    "regressionFitted": bool(cla_reg.get("fitted")),
                    "regressionR2": float(cla_reg.get("r2") or 0.0),
                    "regressionSamples": int(cla_reg.get("sampleCount") or 0),
                },
            },
        },
        "kpi": {
            "sessions": len(filtered),
            "rootSessions": len(root_rows),
            "totalTokens": total_tokens,
            "inputBilled": total_in,
            "cacheRead": total_cache,
            "outputTokens": total_out,
            "cacheHitRate": cache_rate,
            "modelSteps": total_calls,
            "toolCalls": total_tools,
            "userTurns": total_turns,
            "subagents": total_subagents,
        },
        "last7Days": last7,
        "heatmap": heatmap,
        "composition": dict(agg_comp),
        "topTools": [{"name": k, "count": v} for k, v in agg_tools.most_common(12)],
        "topSkills": [{"name": k, "count": v} for k, v in agg_skills.most_common(12)],
        "topPrograms": [{"name": k, "count": v} for k, v in agg_programs.most_common(12)],
        "projects": projects,
        "sessions": root_rows,
    }
