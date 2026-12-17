from __future__ import annotations

import json
import os
import shutil
import statistics
import subprocess
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BRAIN_DIR = Path.home() / ".gemini" / "antigravity" / "brain"
CACHE_DIR = Path(__file__).resolve().parent / ".cache"
STATE_FILE = CACHE_DIR / "quota_state.json"
LEDGER_FILE = CACHE_DIR / "quota_ledger.jsonl"
CALIBRATION_FILE = CACHE_DIR / "quota_calibration.json"
LIVE_CACHE_FILE = CACHE_DIR / "quota_live_cache.json"
LOCK_FILE = CACHE_DIR / ".quota.lock"
FETCH_LOCK_FILE = CACHE_DIR / ".quota_fetch.lock"

BUCKETS = ("gemini", "claude")
DEFAULT_WEIGHTS = {"in": 1.0, "cache": 0.1, "out": 4.0}
DEFAULT_TOKENS_PER_1PCT = {"gemini": 110_000.0, "claude": 110_000.0}
MIN_TOKENS_PER_1PCT = 20_000.0
MAX_TOKENS_PER_1PCT = 3_000_000.0
MIN_PURE_SAMPLES_FOR_FIT = 12

_RESOLVED_AGY_BIN: str | None = None
_BG_LOCK = threading.Lock()
_BG_RUNNING = False


def classify_bucket(model: str) -> str:
    m = (model or "").lower()
    if not m or m == "unknown":
        return ""
    if any(k in m for k in ("claude", "opus", "sonnet", "haiku", "3p-")):
        return "claude"
    if any(k in m for k in ("gemini", "neon", "hydrogen", "carbon", "argon", "orchestrator")):
        return "gemini"
    return ""


def _parse_iso(ts: str) -> datetime | None:
    if not ts:
        return None
    try:
        dt = datetime.fromisoformat(ts.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _now_iso() -> str:
    return datetime.now().astimezone().isoformat()


def _acquire_file_lock(path: Path, timeout_s: float = 1.2, stale_s: float = 12.0) -> int | None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    deadline = time.time() + timeout_s
    while True:
        try:
            fd = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_RDWR)
            try:
                os.write(fd, f"{os.getpid()} {time.time():.3f}\n".encode("ascii"))
            except Exception:
                pass
            return fd
        except FileExistsError:
            try:
                st = path.stat()
                if time.time() - st.st_mtime > stale_s:
                    path.unlink(missing_ok=True)
                    continue
            except Exception:
                pass
            if time.time() >= deadline:
                return None
            time.sleep(0.03)
        except Exception:
            return None


def _release_file_lock(path: Path, fd: int | None) -> None:
    if fd is not None:
        try:
            os.close(fd)
        except Exception:
            pass
    try:
        path.unlink(missing_ok=True)
    except Exception:
        pass


def _load_json(path: Path, default: Any) -> Any:
    try:
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def _save_json_atomic(path: Path, data: Any) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(f".{os.getpid()}.{int(time.time() * 1000) % 100000}.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, path)
    except Exception:
        pass


def _has_ls_env() -> bool:
    return bool(
        os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip()
        and os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    )


def _resolve_agy_binary() -> str | None:
    """Locate the official first-party `agy` CLI binary."""
    global _RESOLVED_AGY_BIN
    if _RESOLVED_AGY_BIN and Path(_RESOLVED_AGY_BIN).is_file():
        return _RESOLVED_AGY_BIN

    home = Path.home()
    candidates: list[Path] = []
    if os.name == "nt":
        local_app = Path(os.environ.get("LOCALAPPDATA") or (home / "AppData" / "Local"))
        app_data = Path(os.environ.get("APPDATA") or (home / "AppData" / "Roaming"))
        candidates.extend(
            [
                local_app / "agy" / "bin" / "agy.exe",
                local_app / "agy" / "bin" / "agy.cmd",
                local_app / "Programs" / "Antigravity" / "bin" / "agy.exe",
                local_app / "Programs" / "Antigravity" / "resources" / "bin" / "agy.exe",
                home / ".local" / "bin" / "agy.exe",
                app_data / "npm" / "agy.cmd",
            ]
        )
    else:
        candidates.extend(
            [
                home / ".local" / "bin" / "agy",
                Path("/opt/homebrew/bin/agy"),
                Path("/usr/local/bin/agy"),
                Path("/usr/bin/agy"),
                home / ".npm-global" / "bin" / "agy",
            ]
        )

    for cand in candidates:
        if cand.is_file():
            _RESOLVED_AGY_BIN = str(cand)
            return _RESOLVED_AGY_BIN

    which_hit = shutil.which("agy")
    if which_hit and Path(which_hit).is_file():
        _RESOLVED_AGY_BIN = which_hit
        return _RESOLVED_AGY_BIN

    return None


def _parse_agy_usage_payload(parsed: dict[str, Any]) -> dict[str, Any]:
    """Convert official `agy usage --json` response into normalized quota buckets."""
    empty: dict[str, Any] = {"available": False, "tier": "", "buckets": {}, "source": "cli"}
    if not isinstance(parsed, dict):
        return empty
    if str(parsed.get("status") or "").upper() not in ("", "SUCCESS"):
        return empty

    data = (parsed.get("command") or {}).get("data") or parsed.get("data") or parsed
    groups = data.get("groups") if isinstance(data, dict) else None
    if not isinstance(groups, list):
        return empty

    now_iso = _now_iso()
    buckets: dict[str, dict[str, Any]] = {}
    weekly_meta: dict[str, dict[str, Any]] = {}

    for grp in groups:
        if not isinstance(grp, dict):
            continue
        gname = str(grp.get("name") or "")
        gdesc = str(grp.get("description") or "")
        raw_buckets = grp.get("buckets") or []
        if not isinstance(raw_buckets, list):
            continue
        bids = " ".join(str(b.get("id") or "") for b in raw_buckets if isinstance(b, dict))
        bname = classify_bucket(f"{gname} {gdesc} {bids}")
        if not bname:
            continue

        for b in raw_buckets:
            if not isinstance(b, dict):
                continue
            rem_raw = b.get("remaining_fraction")
            if rem_raw is None:
                rem_raw = b.get("remainingFraction")
            if not isinstance(rem_raw, (int, float)):
                continue
            rem = max(0.0, min(1.0, float(rem_raw)))
            win_str = f"{b.get('window') or ''} {b.get('id') or ''} {b.get('name') or ''}".lower()
            reset_ts = str(b.get("reset_time") or b.get("resetTime") or "").strip()
            dt_reset = _parse_iso(reset_ts)
            if dt_reset and dt_reset.year <= 1971:
                reset_ts = ""
                dt_reset = None

            if "week" in win_str:
                weekly_meta[bname] = {
                    "weeklyRemainingPct": round(rem * 100.0, 2),
                    "weeklyResetTime": reset_ts,
                }
                continue

            if ("5h" in win_str or "five hour" in win_str or "5-hour" in win_str or "5 hour" in win_str) and bname not in buckets:
                win_start = (dt_reset - timedelta(hours=5)).isoformat() if dt_reset else ""
                buckets[bname] = {
                    "available": True,
                    "remainingFraction": rem,
                    "remainingPct": round(rem * 100.0, 4),
                    "consumedPct": round((1.0 - rem) * 100.0, 4),
                    "resetTime": reset_ts,
                    "windowStartIso": win_start,
                    "windowEndIso": reset_ts,
                    "tier": "",
                    "ts": now_iso,
                }

    for bname, wm in weekly_meta.items():
        if bname in buckets:
            buckets[bname].update(wm)

    # Preserve previously known tier name (e.g. "Google AI Pro") if CLI omits it
    prev_cal = _load_json(CALIBRATION_FILE, {})
    tier = ""
    if isinstance(prev_cal, dict):
        tier = str((prev_cal.get("gemini") or {}).get("tier") or (prev_cal.get("claude") or {}).get("tier") or "")
    if tier:
        for b in buckets.values():
            b["tier"] = tier

    return {"available": bool(buckets), "tier": tier, "buckets": buckets, "source": "cli"}


def _fetch_live_buckets_via_ls(timeout: float = 1.2) -> dict[str, Any]:
    addr = os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip()
    csrf = os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    empty: dict[str, Any] = {"available": False, "tier": "", "buckets": {}, "source": "ls"}
    if not addr or not csrf:
        return empty
    url = f"http://{addr}/exa.language_server_pb.LanguageServerService/GetUserStatus"
    req = urllib.request.Request(
        url,
        data=b"{}",
        headers={
            "Content-Type": "application/json",
            "x-codeium-csrf-token": csrf,
        },
        method="POST",
    )
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception:
        return empty

    us = data.get("userStatus") or {}
    tier = str(
        (us.get("userTier") or {}).get("name")
        or (us.get("planStatus") or {}).get("planInfo", {}).get("planName")
        or ""
    ).strip()
    configs = (us.get("cascadeModelConfigData") or {}).get("clientModelConfigs") or []
    if not isinstance(configs, list):
        return empty

    buckets: dict[str, dict[str, Any]] = {}
    now_iso = _now_iso()
    for cfg in configs:
        if not isinstance(cfg, dict):
            continue
        label = str(cfg.get("label") or "")
        q = cfg.get("quotaInfo") or {}
        rem_raw = q.get("remainingFraction")
        if not isinstance(rem_raw, (int, float)):
            continue
        bname = classify_bucket(label)
        if not bname or bname in buckets:
            continue
        rem = max(0.0, min(1.0, float(rem_raw)))
        reset_ts = str(q.get("resetTime") or "")
        win_start = ""
        dt_reset = _parse_iso(reset_ts)
        if dt_reset:
            win_start = (dt_reset - timedelta(hours=5)).isoformat()
        buckets[bname] = {
            "available": True,
            "remainingFraction": rem,
            "remainingPct": round(rem * 100.0, 4),
            "consumedPct": round((1.0 - rem) * 100.0, 4),
            "resetTime": reset_ts,
            "windowStartIso": win_start,
            "windowEndIso": reset_ts,
            "tier": tier,
            "ts": now_iso,
        }

    return {"available": bool(buckets), "tier": tier, "buckets": buckets, "source": "ls"}


def _fetch_live_buckets_via_cli(timeout: float = 10.0) -> dict[str, Any]:
    """Query official `agy usage --json` CLI and parse early as soon as JSON arrives."""
    empty: dict[str, Any] = {"available": False, "tier": "", "buckets": {}, "source": "cli"}
    agy_bin = _resolve_agy_binary()
    if not agy_bin:
        return empty

    env = os.environ.copy()
    env["AGY_CLI_DISABLE_AUTO_UPDATE"] = "true"
    kwargs: dict[str, Any] = {
        "stdout": subprocess.PIPE,
        "stderr": subprocess.DEVNULL,
        "stdin": subprocess.DEVNULL,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
        "env": env,
    }
    if os.name == "nt":
        kwargs["creationflags"] = 0x08000000  # CREATE_NO_WINDOW

    try:
        proc = subprocess.Popen([agy_bin, "usage", "--json"], **kwargs)
    except Exception:
        return empty

    result_box: dict[str, Any] = {"parsed": None}
    buf_lines: list[str] = []

    def _reader() -> None:
        if proc.stdout is None:
            return
        try:
            for line in proc.stdout:
                buf_lines.append(line)
                s = line.strip()
                if s.startswith("{") and s.endswith("}"):
                    try:
                        obj = json.loads(s)
                        if isinstance(obj, dict) and str(obj.get("status") or "").upper() == "SUCCESS":
                            result_box["parsed"] = obj
                            return
                    except Exception:
                        pass
                # Also try multi-line accumulated JSON
                joined = "".join(buf_lines).strip()
                if joined.startswith("{") and joined.endswith("}"):
                    try:
                        obj = json.loads(joined)
                        if isinstance(obj, dict) and str(obj.get("status") or "").upper() == "SUCCESS":
                            result_box["parsed"] = obj
                            return
                    except Exception:
                        pass
        except Exception:
            pass

    t = threading.Thread(target=_reader, daemon=True)
    t.start()
    t.join(timeout=max(1.5, timeout))

    # Terminate cleanly as soon as JSON was parsed (or timeout elapsed) so we don't wait 6-9s CLI drain
    try:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=1.2)
            except Exception:
                proc.kill()
    except Exception:
        pass
    try:
        if proc.stdout:
            proc.stdout.close()
    except Exception:
        pass

    parsed = result_box.get("parsed")
    if parsed is None:
        raw = "".join(buf_lines).strip()
        lb = raw.rfind("}")
        fb = raw.find("{")
        if fb >= 0 and lb > fb:
            try:
                parsed = json.loads(raw[fb : lb + 1])
            except Exception:
                parsed = None

    if not isinstance(parsed, dict):
        return empty
    return _parse_agy_usage_payload(parsed)


def get_cached_live_buckets(max_age_s: float = 600.0) -> tuple[dict[str, Any], float]:
    """Read last live quota snapshot from disk cache without blocking. Returns (payload, age_seconds)."""
    now = time.time()
    raw = _load_json(LIVE_CACHE_FILE, None)
    if isinstance(raw, dict) and isinstance(raw.get("data"), dict):
        age = max(0.0, now - float(raw.get("fetchedAt") or 0.0))
        data = raw["data"]
        if data.get("available") and age <= max_age_s:
            return (data, age)

    # Fall back to quota_state.json buckets if hooks updated it recently
    st = load_state()
    buckets = st.get("buckets") or {}
    if isinstance(buckets, dict) and buckets:
        newest_dt: datetime | None = None
        tier = ""
        for b in buckets.values():
            if not isinstance(b, dict):
                continue
            dt = _parse_iso(str(b.get("ts") or ""))
            if dt and (newest_dt is None or dt > newest_dt):
                newest_dt = dt
            if not tier and b.get("tier"):
                tier = str(b["tier"])
        if newest_dt is not None:
            age = max(0.0, (datetime.now(timezone.utc) - newest_dt).total_seconds())
            if age <= max_age_s:
                return ({"available": True, "tier": tier, "buckets": buckets, "source": "state_cache"}, age)

    return ({"available": False, "tier": "", "buckets": {}, "source": "none"}, 1e9)


def fetch_live_buckets(
    timeout: float = 1.2,
    *,
    allow_cli: bool = True,
    cli_timeout: float = 10.0,
    use_cache_ttl: float = 0.0,
) -> dict[str, Any]:
    """Query live 5h quota buckets: fast LS loopback if creds exist, else official `agy usage --json`."""
    if use_cache_ttl > 0.0:
        cached, age = get_cached_live_buckets(max_age_s=use_cache_ttl)
        if cached.get("available") and age <= use_cache_ttl:
            return cached

    res = _fetch_live_buckets_via_ls(timeout=timeout)
    if not res.get("available") and allow_cli:
        res = _fetch_live_buckets_via_cli(timeout=cli_timeout)

    if res.get("available"):
        _save_json_atomic(LIVE_CACHE_FILE, {"fetchedAt": time.time(), "data": res})
    return res


def _tally_transcript_buckets(
    path: Path,
    *,
    after_dt: datetime | None = None,
    window_start_dt: datetime | None = None,
) -> dict[str, dict[str, Any]]:
    """Fast single-pass token tally per quota bucket, with timezone-aware boundary subsets."""
    out: dict[str, dict[str, Any]] = {
        b: {
            "in": 0,
            "cache": 0,
            "out": 0,
            "steps": 0,
            "model": "",
            "firstTs": "",
            "lastTs": "",
            "afterIn": 0,
            "afterCache": 0,
            "afterOut": 0,
            "afterSteps": 0,
            "winIn": 0,
            "winCache": 0,
            "winOut": 0,
            "winSteps": 0,
        }
        for b in BUCKETS
    }
    try:
        with path.open("r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if '"PLANNER_RESPONSE"' not in line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                if row.get("source") != "MODEL" or row.get("type") != "PLANNER_RESPONSE":
                    continue
                model = str(row.get("model") or "")
                bname = classify_bucket(model)
                if not bname:
                    continue
                in_tok = int(row.get("input_tokens") or 0)
                cache_tok = int(row.get("cache_read_tokens") or 0)
                out_tok = int(row.get("output_tokens") or 0)
                ts = str(row.get("created_at") or "")
                sdt = _parse_iso(ts) if ts else None

                slot = out[bname]
                slot["in"] += in_tok
                slot["cache"] += cache_tok
                slot["out"] += out_tok
                slot["steps"] += 1
                slot["model"] = model
                if ts:
                    if not slot["firstTs"]:
                        slot["firstTs"] = ts
                    slot["lastTs"] = ts

                if after_dt is not None and sdt is not None and sdt >= after_dt:
                    slot["afterIn"] += in_tok
                    slot["afterCache"] += cache_tok
                    slot["afterOut"] += out_tok
                    slot["afterSteps"] += 1

                if window_start_dt is not None and sdt is not None and sdt >= window_start_dt:
                    slot["winIn"] += in_tok
                    slot["winCache"] += cache_tok
                    slot["winOut"] += out_tok
                    slot["winSteps"] += 1
    except Exception:
        pass
    return out


def _discover_recent_transcripts(
    trigger_cid: str = "",
    trigger_transcript: str = "",
    max_age_s: float = 900.0,
    limit: int = 16,
) -> dict[str, Path]:
    found: dict[str, Path] = {}
    if trigger_cid and trigger_transcript:
        tp = Path(trigger_transcript)
        if tp.is_file():
            found[trigger_cid] = tp
    elif trigger_cid:
        cand = BRAIN_DIR / trigger_cid / ".system_generated" / "logs" / "transcript.jsonl"
        if cand.is_file():
            found[trigger_cid] = cand

    if not BRAIN_DIR.is_dir():
        return found
    now = time.time()
    recent: list[tuple[float, str, Path]] = []
    try:
        for entry in BRAIN_DIR.iterdir():
            if not entry.is_dir():
                continue
            t = entry / ".system_generated" / "logs" / "transcript.jsonl"
            if not t.is_file():
                continue
            try:
                mt = t.stat().st_mtime
            except Exception:
                continue
            if now - mt <= max_age_s:
                recent.append((mt, entry.name, t))
    except Exception:
        pass
    recent.sort(reverse=True)
    for _, cid, t in recent[:limit]:
        found.setdefault(cid, t)
    return found


def load_state() -> dict[str, Any]:
    st = _load_json(STATE_FILE, None)
    if not isinstance(st, dict):
        return {"version": 1, "buckets": {}, "sessionCursors": {}, "sessionMeasured": {}}
    st.setdefault("version", 1)
    st.setdefault("buckets", {})
    st.setdefault("sessionCursors", {})
    st.setdefault("sessionMeasured", {})
    return st


def load_calibration() -> dict[str, Any]:
    cal = _load_json(CALIBRATION_FILE, None)
    if not isinstance(cal, dict):
        cal = {}
    for b in BUCKETS:
        entry = cal.setdefault(b, {})
        entry.setdefault("tier", "")
        entry.setdefault("tokensPer1Pct", DEFAULT_TOKENS_PER_1PCT[b])
        entry.setdefault("windowRecords", {})
        entry.setdefault(
            "regression",
            {
                "fitted": False,
                "cIn": 0.0,
                "cCache": 0.0,
                "cOut": 0.0,
                "relWeights": dict(DEFAULT_WEIGHTS),
                "sampleCount": 0,
                "r2": 0.0,
            },
        )
    return cal


def _weighted_with_cal(in_tok: int, cache_tok: int, out_tok: int, bucket_cal: dict[str, Any]) -> float:
    reg = bucket_cal.get("regression") or {}
    if reg.get("fitted"):
        rw = reg.get("relWeights") or DEFAULT_WEIGHTS
        return (
            max(0, in_tok) * float(rw.get("in", 1.0))
            + max(0, cache_tok) * float(rw.get("cache", 0.1))
            + max(0, out_tok) * float(rw.get("out", 4.0))
        )
    return max(0, in_tok) * 1.0 + max(0, cache_tok) * 0.1 + max(0, out_tok) * 4.0


def estimate_pct_from_tokens(in_tok: int, cache_tok: int, out_tok: int, bucket_cal: dict[str, Any]) -> float:
    """Estimate 5h quota percentage from token counts using learned regression or persisted calibration."""
    if in_tok <= 0 and cache_tok <= 0 and out_tok <= 0:
        return 0.0
    reg = bucket_cal.get("regression") or {}
    if reg.get("fitted"):
        c_in = float(reg.get("cIn") or 0.0)
        c_cache = float(reg.get("cCache") or 0.0)
        c_out = float(reg.get("cOut") or 0.0)
        pct = (max(0, in_tok) * c_in + max(0, cache_tok) * c_cache + max(0, out_tok) * c_out) / 100_000.0
        if pct >= 0.0:
            return pct
    unit = float(bucket_cal.get("tokensPer1Pct") or DEFAULT_TOKENS_PER_1PCT["gemini"])
    unit = max(MIN_TOKENS_PER_1PCT, min(MAX_TOKENS_PER_1PCT, unit))
    w = max(0, in_tok) * 1.0 + max(0, cache_tok) * 0.1 + max(0, out_tok) * 4.0
    return w / unit


def _append_ledger(record: dict[str, Any]) -> None:
    try:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        with LEDGER_FILE.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
        if LEDGER_FILE.stat().st_size > 2_500_000:
            lines = LEDGER_FILE.read_text(encoding="utf-8", errors="replace").splitlines()
            if len(lines) > 4000:
                LEDGER_FILE.write_text("\n".join(lines[-3000:]) + "\n", encoding="utf-8")
    except Exception:
        pass


def _fit_nnls_3(xs: list[tuple[float, float, float]], ys: list[float]) -> tuple[list[float], float]:
    """Pure-Python 3-parameter non-negative least squares via projected coordinate descent."""
    n = len(ys)
    if n < 3:
        return ([0.0, 0.0, 0.0], 0.0)
    a = [[0.0, 0.0, 0.0] for _ in range(3)]
    b = [0.0, 0.0, 0.0]
    for (x0, x1, x2), y in zip(xs, ys):
        v = (x0, x1, x2)
        for i in range(3):
            b[i] += v[i] * y
            for j in range(3):
                a[i][j] += v[i] * v[j]
    for i in range(3):
        a[i][i] += 1e-6

    w = [0.0, 0.0, 0.0]
    for _ in range(180):
        max_diff = 0.0
        for i in range(3):
            rhs = b[i] - sum(a[i][j] * w[j] for j in range(3) if j != i)
            new_w = max(0.0, rhs / a[i][i])
            max_diff = max(max_diff, abs(new_w - w[i]))
            w[i] = new_w
        if max_diff < 1e-10:
            break

    y_mean = sum(ys) / n
    ss_tot = sum((y - y_mean) ** 2 for y in ys)
    ss_res = sum((y - (w[0] * x0 + w[1] * x1 + w[2] * x2)) ** 2 for (x0, x1, x2), y in zip(xs, ys))
    r2 = 1.0 - (ss_res / ss_tot) if ss_tot > 1e-12 else 0.0
    return (w, r2)


def refit_calibration_from_ledger(cal: dict[str, Any] | None = None) -> dict[str, Any]:
    """Fit per-bucket (in, cache, out) -> deltaPct weights from pure measured ledger samples."""
    if cal is None:
        cal = load_calibration()
    if not LEDGER_FILE.is_file():
        return cal

    samples_by_bucket: dict[str, list[tuple[float, float, float, float]]] = {b: [] for b in BUCKETS}
    try:
        lines = LEDGER_FILE.read_text(encoding="utf-8", errors="replace").splitlines()
    except Exception:
        return cal

    for line in lines[-1200:]:
        try:
            rec = json.loads(line)
        except Exception:
            continue
        bname = str(rec.get("bucket") or "")
        if bname not in samples_by_bucket:
            continue
        attrs = rec.get("attributed") or []
        if len(attrs) != 1:
            continue
        a0 = attrs[0]
        if not a0.get("pure"):
            continue
        dpct = float(a0.get("pct") or 0.0)
        d_in = int(a0.get("in") or 0)
        d_cache = int(a0.get("cache") or 0)
        d_out = int(a0.get("out") or 0)
        if dpct < 0.005 or dpct > 35.0 or (d_in + d_cache + d_out) < 500:
            continue
        samples_by_bucket[bname].append((d_in / 100_000.0, d_cache / 100_000.0, d_out / 100_000.0, dpct))

    changed = False
    for bname, rows in samples_by_bucket.items():
        reg = cal[bname].setdefault("regression", {})
        reg["sampleCount"] = len(rows)
        if len(rows) < MIN_PURE_SAMPLES_FOR_FIT:
            continue
        recent = rows[-200:]
        xs = [(r[0], r[1], r[2]) for r in recent]
        ys = [r[3] for r in recent]
        w, r2 = _fit_nnls_3(xs, ys)
        if r2 >= 0.65 and sum(w) > 1e-5 and max(w) < 50.0:
            base = w[0] if w[0] > 1e-4 else (max(w) or 1.0)
            rel = {
                "in": round(w[0] / base, 3) if w[0] > 0 else 1.0,
                "cache": round(w[1] / base, 4),
                "out": round(w[2] / base, 3),
            }
            eff_unit = (100_000.0 / base) if base > 1e-6 else cal[bname]["tokensPer1Pct"]
            eff_unit = max(MIN_TOKENS_PER_1PCT, min(MAX_TOKENS_PER_1PCT, eff_unit))
            reg.update(
                {
                    "fitted": True,
                    "cIn": round(w[0], 6),
                    "cCache": round(w[1], 6),
                    "cOut": round(w[2], 6),
                    "relWeights": rel,
                    "sampleCount": len(rows),
                    "r2": round(r2, 4),
                    "updatedAt": _now_iso(),
                }
            )
            cal[bname]["tokensPer1Pct"] = round(eff_unit, 1)
            changed = True

    if changed:
        _save_json_atomic(CALIBRATION_FILE, cal)
    return cal


def update_window_calibration(
    bucket: str,
    reset_time: str,
    tier: str,
    consumed_pct: float,
    window_weighted: int,
) -> dict[str, Any]:
    """Persist rolling median tokensPer1Pct across distinct 5h windows."""
    cal = load_calibration()
    bcal = cal.setdefault(bucket, {})
    if tier:
        bcal["tier"] = tier
    if consumed_pct >= 0.5 and window_weighted >= 20_000 and reset_time:
        raw_unit = window_weighted / consumed_pct
        if MIN_TOKENS_PER_1PCT <= raw_unit <= MAX_TOKENS_PER_1PCT:
            wrecs = bcal.setdefault("windowRecords", {})
            wrecs[reset_time] = {
                "tokensPer1Pct": round(raw_unit, 1),
                "consumedPct": round(consumed_pct, 3),
                "weighted": int(window_weighted),
                "ts": _now_iso(),
            }
            if len(wrecs) > 12:
                for old_k in sorted(wrecs.keys())[:-12]:
                    wrecs.pop(old_k, None)
            vals = [float(v["tokensPer1Pct"]) for v in wrecs.values() if isinstance(v, dict) and v.get("tokensPer1Pct")]
            if vals and not (bcal.get("regression") or {}).get("fitted"):
                bcal["tokensPer1Pct"] = round(float(statistics.median(vals)), 1)
            _save_json_atomic(CALIBRATION_FILE, cal)
    return cal


def record_snapshot(
    event: str = "hook",
    trigger_cid: str = "",
    trigger_transcript: str = "",
    timeout: float = 0.9,
    *,
    allow_cli: bool = True,
    cli_timeout: float = 10.0,
    min_interval_s: float = 0.0,
) -> dict[str, Any]:
    """Capture live quota (LS or official `agy usage --json`) and attribute real deltas to active sessions."""
    # Optional cooldown check so rapid consecutive hooks don't stampede `agy.exe`
    if min_interval_s > 0.0:
        _, age = get_cached_live_buckets(max_age_s=min_interval_s)
        if age < min_interval_s:
            return {"ok": True, "skipped": "cooldown", "ageSec": round(age, 2)}

    # Single-flight cross-process fetch lock so at most one `agy usage --json` runs at a time
    fetch_fd = _acquire_file_lock(FETCH_LOCK_FILE, timeout_s=0.1 if event != "Stop" else 2.0, stale_s=25.0)
    if fetch_fd is None:
        return {"ok": False, "reason": "fetch_in_flight"}

    try:
        live = fetch_live_buckets(timeout=timeout, allow_cli=allow_cli, cli_timeout=cli_timeout)
        if not live.get("available"):
            return {"ok": False, "reason": "quota_unavailable"}

        fd = _acquire_file_lock(LOCK_FILE, timeout_s=1.5, stale_s=12.0)
        if fd is None:
            return {"ok": False, "reason": "lock_busy"}

        try:
            st = load_state()
            cal = load_calibration()
            buckets_state: dict[str, Any] = st["buckets"]
            cursors: dict[str, dict[str, Any]] = st["sessionCursors"]
            measured: dict[str, dict[str, Any]] = st["sessionMeasured"]

            # Determine earliest boundary we may need to inspect across buckets
            now_utc = datetime.now(timezone.utc)
            any_reset = False
            earliest_prev_dt: datetime | None = None
            earliest_win_dt: datetime | None = None
            for bname, cur_b in live["buckets"].items():
                prev_b = buckets_state.get(bname)
                if prev_b is not None:
                    pdt = _parse_iso(str(prev_b.get("ts") or ""))
                    if pdt and (earliest_prev_dt is None or pdt < earliest_prev_dt):
                        earliest_prev_dt = pdt
                    cur_rem = float(cur_b["remainingFraction"])
                    prev_rem = float(prev_b.get("remainingFraction", 1.0))
                    if str(cur_b.get("resetTime") or "") != str(prev_b.get("resetTime") or "") or (cur_rem > prev_rem + 0.0005):
                        any_reset = True
                wdt = _parse_iso(str(cur_b.get("windowStartIso") or ""))
                if wdt and (earliest_win_dt is None or wdt < earliest_win_dt):
                    earliest_win_dt = wdt

            scan_age_s = 1800.0 if any_reset else 900.0
            transcripts = _discover_recent_transcripts(
                trigger_cid=trigger_cid,
                trigger_transcript=trigger_transcript,
                max_age_s=scan_age_s,
                limit=20,
            )

            # Single-pass tally per transcript using per-bucket timezone-aware boundaries
            tallies_by_bucket: dict[str, dict[str, dict[str, Any]]] = {b: {} for b in BUCKETS}
            for bname, cur_b in live["buckets"].items():
                prev_b = buckets_state.get(bname)
                prev_dt = _parse_iso(str((prev_b or {}).get("ts") or ""))
                after_dt = (prev_dt - timedelta(seconds=2)) if prev_dt else None
                win_start_dt = _parse_iso(str(cur_b.get("windowStartIso") or ""))
                for cid, tp in transcripts.items():
                    t_all = _tally_transcript_buckets(tp, after_dt=after_dt, window_start_dt=win_start_dt)
                    tallies_by_bucket[bname][cid] = t_all[bname]

            summary_events: list[dict[str, Any]] = []
            new_pure_recorded = False

            for bname, cur_b in live["buckets"].items():
                prev_b = buckets_state.get(bname)
                cur_rem = float(cur_b["remainingFraction"])
                cur_reset = str(cur_b.get("resetTime") or "")

                if prev_b is None:
                    buckets_state[bname] = cur_b
                    continue

                prev_rem = float(prev_b.get("remainingFraction", 1.0))
                prev_reset = str(prev_b.get("resetTime") or "")
                prev_dt = _parse_iso(str(prev_b.get("ts") or ""))
                win_start_dt = _parse_iso(str(cur_b.get("windowStartIso") or ""))

                # Treat empty resetTime -> non-empty resetTime (going from 100% to <100%) as same-start drop, not stale reset
                is_reset = (
                    (bool(prev_reset) and bool(cur_reset) and cur_reset != prev_reset)
                    or (cur_rem > prev_rem + 0.0005)
                )

                if is_reset:
                    delta_pct = max(0.0, (1.0 - cur_rem) * 100.0)
                    rem_before = 1.0
                else:
                    delta_pct = max(0.0, (prev_rem - cur_rem) * 100.0)
                    rem_before = prev_rem

                gap_s = (now_utc - prev_dt).total_seconds() if prev_dt else 0.0
                win_age_s = (now_utc - win_start_dt).total_seconds() if win_start_dt else gap_s

                contribs: list[dict[str, Any]] = []
                for cid, cur_t in tallies_by_bucket[bname].items():
                    prev_c = (cursors.get(cid) or {}).get(bname)
                    if is_reset and win_start_dt is not None:
                        # Window reset: ONLY attribute tokens consumed inside the NEW 5h window!
                        d_in = cur_t["winIn"]
                        d_cache = cur_t["winCache"]
                        d_out = cur_t["winOut"]
                        d_steps = cur_t["winSteps"]
                    elif prev_c is None:
                        # Brand-new or previously-untracked session: ONLY attribute steps after prev_dt (UTC-safe!)
                        if prev_dt is not None:
                            d_in = cur_t["afterIn"]
                            d_cache = cur_t["afterCache"]
                            d_out = cur_t["afterOut"]
                            d_steps = cur_t["afterSteps"]
                        else:
                            d_in, d_cache, d_out, d_steps = cur_t["in"], cur_t["cache"], cur_t["out"], cur_t["steps"]
                    else:
                        d_in = max(0, cur_t["in"] - int(prev_c.get("in") or 0))
                        d_cache = max(0, cur_t["cache"] - int(prev_c.get("cache") or 0))
                        d_out = max(0, cur_t["out"] - int(prev_c.get("out") or 0))
                        d_steps = max(0, cur_t["steps"] - int(prev_c.get("steps") or 0))

                    if d_steps > 0 and (d_in + d_cache + d_out) > 0:
                        w = _weighted_with_cal(d_in, d_cache, d_out, cal[bname])
                        contribs.append(
                            {
                                "cid": cid,
                                "in": d_in,
                                "cache": d_cache,
                                "out": d_out,
                                "steps": d_steps,
                                "model": cur_t["model"],
                                "weight": max(1.0, w),
                            }
                        )

                if delta_pct >= 0.0001:
                    attributed: list[dict[str, Any]] = []
                    unattr = 0.0
                    # Pure single-session sample: only 1 active session AND no multi-hour blind gap
                    is_tight_window = (win_age_s <= 1800.0) if is_reset else (gap_s <= 1800.0)
                    if len(contribs) == 1:
                        c0 = contribs[0]
                        is_pure = bool(is_tight_window)
                        attributed.append(
                            {
                                "cid": c0["cid"],
                                "pct": round(delta_pct, 6),
                                "in": c0["in"],
                                "cache": c0["cache"],
                                "out": c0["out"],
                                "steps": c0["steps"],
                                "model": c0["model"],
                                "pure": is_pure,
                            }
                        )
                        if is_pure:
                            new_pure_recorded = True
                    elif len(contribs) > 1:
                        w_sum = sum(c["weight"] for c in contribs) or 1.0
                        for c in contribs:
                            share = delta_pct * (c["weight"] / w_sum)
                            attributed.append(
                                {
                                    "cid": c["cid"],
                                    "pct": round(share, 6),
                                    "in": c["in"],
                                    "cache": c["cache"],
                                    "out": c["out"],
                                    "steps": c["steps"],
                                    "model": c["model"],
                                    "pure": False,
                                }
                            )
                    else:
                        unattr = round(delta_pct, 6)

                    for a in attributed:
                        cid = a["cid"]
                        sm = measured.setdefault(cid, {}).setdefault(
                            bname,
                            {
                                "pct": 0.0,
                                "samples": 0,
                                "pureSamples": 0,
                                "in": 0,
                                "cache": 0,
                                "out": 0,
                                "steps": 0,
                                "lastTs": "",
                            },
                        )
                        sm["pct"] = round(float(sm["pct"]) + float(a["pct"]), 6)
                        sm["samples"] = int(sm["samples"]) + 1
                        if a["pure"]:
                            sm["pureSamples"] = int(sm["pureSamples"]) + 1
                        sm["in"] = int(sm["in"]) + int(a["in"])
                        sm["cache"] = int(sm["cache"]) + int(a["cache"])
                        sm["out"] = int(sm["out"]) + int(a["out"])
                        sm["steps"] = int(sm["steps"]) + int(a["steps"])
                        sm["lastTs"] = cur_b["ts"]

                    rec = {
                        "ts": cur_b["ts"],
                        "event": event,
                        "source": live.get("source") or "",
                        "bucket": bname,
                        "tier": live.get("tier") or "",
                        "resetTime": cur_reset,
                        "isReset": is_reset,
                        "deltaPct": round(delta_pct, 6),
                        "remBefore": round(rem_before, 8),
                        "remAfter": round(cur_rem, 8),
                        "attributed": attributed,
                        "unattributedPct": unattr,
                    }
                    _append_ledger(rec)
                    summary_events.append(rec)

                buckets_state[bname] = cur_b

            # Advance cursors for all scanned transcripts
            for cid in transcripts.keys():
                c_entry = cursors.setdefault(cid, {})
                for b in BUCKETS:
                    cur_t = tallies_by_bucket[b].get(cid)
                    if cur_t is not None:
                        c_entry[b] = {
                            "in": cur_t["in"],
                            "cache": cur_t["cache"],
                            "out": cur_t["out"],
                            "steps": cur_t["steps"],
                            "model": cur_t["model"],
                        }

            if len(cursors) > 120:
                keep = set(transcripts.keys())
                for k in list(cursors.keys()):
                    if k not in keep and len(cursors) > 100:
                        cursors.pop(k, None)

            _save_json_atomic(STATE_FILE, st)

            if new_pure_recorded:
                refit_calibration_from_ledger(cal)

            return {"ok": True, "source": live.get("source"), "events": summary_events, "buckets": live["buckets"]}
        finally:
            _release_file_lock(LOCK_FILE, fd)
    finally:
        _release_file_lock(FETCH_LOCK_FILE, fetch_fd)


def trigger_background_snapshot(
    event: str = "insights_open",
    trigger_cid: str = "",
    trigger_transcript: str = "",
    min_interval_s: float = 20.0,
) -> bool:
    """Spawn a single-flight in-process daemon thread to refresh quota without blocking UI."""
    global _BG_RUNNING
    with _BG_LOCK:
        if _BG_RUNNING:
            return False
        _BG_RUNNING = True

    def _run() -> None:
        global _BG_RUNNING
        try:
            record_snapshot(
                event=event,
                trigger_cid=trigger_cid,
                trigger_transcript=trigger_transcript,
                timeout=1.0,
                allow_cli=True,
                cli_timeout=10.0,
                min_interval_s=min_interval_s,
            )
        except Exception:
            pass
        finally:
            with _BG_LOCK:
                _BG_RUNNING = False

    threading.Thread(target=_run, name="agy-quota-refresh", daemon=True).start()
    return True


def compute_session_quota(
    cid: str,
    bucket: str,
    total_in: int,
    total_cache: int,
    total_out: int,
    total_steps: int,
    cal: dict[str, Any],
    measured_map: dict[str, Any],
) -> dict[str, Any]:
    """Combine exact ledger measurements with calibrated estimation for unmeasured history."""
    if not bucket or bucket not in BUCKETS:
        return {
            "bucket": "",
            "pct": 0.0,
            "measuredPct": 0.0,
            "estimatedPct": 0.0,
            "source": "none",
            "coveragePct": 0.0,
            "samples": 0,
        }
    bcal = cal.get(bucket) or {}
    ms = (measured_map.get(cid) or {}).get(bucket)
    m_pct = float(ms.get("pct") or 0.0) if isinstance(ms, dict) else 0.0
    m_in = int(ms.get("in") or 0) if isinstance(ms, dict) else 0
    m_cache = int(ms.get("cache") or 0) if isinstance(ms, dict) else 0
    m_out = int(ms.get("out") or 0) if isinstance(ms, dict) else 0
    m_steps = int(ms.get("steps") or 0) if isinstance(ms, dict) else 0
    m_samples = int(ms.get("samples") or 0) if isinstance(ms, dict) else 0

    tot_tok = max(0, total_in + total_cache + total_out)
    m_tok = max(0, m_in + m_cache + m_out)
    coverage = min(100.0, (m_tok / tot_tok) * 100.0) if tot_tok > 0 else (100.0 if m_pct > 0 else 0.0)

    if m_pct > 0 and (m_steps >= total_steps or coverage >= 90.0):
        return {
            "bucket": bucket,
            "pct": round(m_pct, 2),
            "measuredPct": round(m_pct, 2),
            "estimatedPct": 0.0,
            "source": "measured",
            "coveragePct": round(coverage, 1),
            "samples": m_samples,
        }

    if m_pct > 0 and tot_tok > m_tok:
        rem_in = max(0, total_in - m_in)
        rem_cache = max(0, total_cache - m_cache)
        rem_out = max(0, total_out - m_out)
        est_rem = estimate_pct_from_tokens(rem_in, rem_cache, rem_out, bcal)
        return {
            "bucket": bucket,
            "pct": round(m_pct + est_rem, 2),
            "measuredPct": round(m_pct, 2),
            "estimatedPct": round(est_rem, 2),
            "source": "hybrid",
            "coveragePct": round(coverage, 1),
            "samples": m_samples,
        }

    est = estimate_pct_from_tokens(total_in, total_cache, total_out, bcal)
    return {
        "bucket": bucket,
        "pct": round(est, 2),
        "measuredPct": 0.0,
        "estimatedPct": round(est, 2),
        "source": "estimated",
        "coveragePct": 0.0,
        "samples": 0,
    }
