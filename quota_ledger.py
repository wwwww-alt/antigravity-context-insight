from __future__ import annotations

import json
import math
import os
import statistics
import time
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

BRAIN_DIR = Path.home() / ".gemini" / "antigravity" / "brain"
CACHE_DIR = Path(__file__).resolve().parent / ".cache"
STATE_FILE = CACHE_DIR / "quota_state.json"
LEDGER_FILE = CACHE_DIR / "quota_ledger.jsonl"
CALIBRATION_FILE = CACHE_DIR / "quota_calibration.json"
LOCK_FILE = CACHE_DIR / ".quota.lock"

BUCKETS = ("gemini", "claude")
DEFAULT_WEIGHTS = {"in": 1.0, "cache": 0.1, "out": 4.0}
DEFAULT_TOKENS_PER_1PCT = {"gemini": 110_000.0, "claude": 110_000.0}
MIN_TOKENS_PER_1PCT = 20_000.0
MAX_TOKENS_PER_1PCT = 3_000_000.0
MIN_PURE_SAMPLES_FOR_FIT = 12


def classify_bucket(model: str) -> str:
    m = (model or "").lower()
    if not m or m == "unknown":
        return ""
    if any(k in m for k in ("claude", "opus", "sonnet", "haiku")):
        return "claude"
    if any(k in m for k in ("gemini", "neon", "hydrogen", "carbon", "argon")):
        return "gemini"
    return ""


def _parse_iso(ts: str) -> datetime | None:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except Exception:
        return None


def _now_iso() -> str:
    return datetime.now().astimezone().isoformat()


def _acquire_lock(timeout_s: float = 1.2) -> int | None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            fd = os.open(str(LOCK_FILE), os.O_CREAT | os.O_EXCL | os.O_RDWR)
            try:
                os.write(fd, f"{os.getpid()} {time.time():.3f}\n".encode("ascii"))
            except Exception:
                pass
            return fd
        except FileExistsError:
            try:
                st = LOCK_FILE.stat()
                if time.time() - st.st_mtime > 10.0:
                    LOCK_FILE.unlink(missing_ok=True)
                    continue
            except Exception:
                pass
            time.sleep(0.025)
        except Exception:
            return None
    return None


def _release_lock(fd: int | None) -> None:
    if fd is not None:
        try:
            os.close(fd)
        except Exception:
            pass
    try:
        LOCK_FILE.unlink(missing_ok=True)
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


def fetch_live_buckets(timeout: float = 1.2) -> dict[str, Any]:
    """Query Antigravity local LS GetUserStatus for all high-precision quota buckets."""
    addr = os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip()
    csrf = os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    empty: dict[str, Any] = {"available": False, "tier": "", "buckets": {}}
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
            "ts": _now_iso(),
        }

    return {"available": bool(buckets), "tier": tier, "buckets": buckets}


def _tally_transcript_buckets(path: Path) -> dict[str, dict[str, Any]]:
    """Fast single-pass token tally per quota bucket for one transcript.jsonl."""
    out: dict[str, dict[str, Any]] = {
        b: {"in": 0, "cache": 0, "out": 0, "steps": 0, "model": "", "lastTs": ""} for b in BUCKETS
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
                slot = out[bname]
                slot["in"] += int(row.get("input_tokens") or 0)
                slot["cache"] += int(row.get("cache_read_tokens") or 0)
                slot["out"] += int(row.get("output_tokens") or 0)
                slot["steps"] += 1
                slot["model"] = model
                ts = str(row.get("created_at") or "")
                if ts:
                    slot["lastTs"] = ts
    except Exception:
        pass
    return out


def _discover_recent_transcripts(
    trigger_cid: str = "",
    trigger_transcript: str = "",
    max_age_s: float = 600.0,
    limit: int = 12,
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
        entry.setdefault("windowRecords", {})  # resetTime -> {tokensPer1Pct, consumedPct, weighted, ts}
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
        return max(0, in_tok) * float(rw.get("in", 1.0)) + max(0, cache_tok) * float(rw.get("cache", 0.1)) + max(0, out_tok) * float(rw.get("out", 4.0))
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
        # Keep ledger bounded (< 5000 lines)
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
    # Build 3x3 Gram matrix (X^T X) + tiny ridge for numerical stability, and X^T y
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
        # Sanity checks: R^2 >= 0.65 and non-trivial positive fit
        if r2 >= 0.65 and sum(w) > 1e-5 and max(w) < 50.0:
            base = w[0] if w[0] > 1e-4 else (max(w) or 1.0)
            rel = {
                "in": round(w[0] / base, 3) if w[0] > 0 else 1.0,
                "cache": round(w[1] / base, 4),
                "out": round(w[2] / base, 3),
            }
            # Effective weighted tokens per 1% using the learned model on a typical mix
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
            # Keep last 12 distinct 5h windows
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
    timeout: float = 0.8,
) -> dict[str, Any]:
    """Capture live LS quota and attribute real remainingFraction deltas to active sessions."""
    live = fetch_live_buckets(timeout=timeout)
    if not live.get("available"):
        return {"ok": False, "reason": "ls_unavailable"}

    fd = _acquire_lock(timeout_s=1.0)
    if fd is None:
        return {"ok": False, "reason": "lock_busy"}

    try:
        st = load_state()
        cal = load_calibration()
        buckets_state: dict[str, Any] = st["buckets"]
        cursors: dict[str, dict[str, Any]] = st["sessionCursors"]
        measured: dict[str, dict[str, Any]] = st["sessionMeasured"]

        # Discover transcripts modified recently (+ trigger_cid + any tracked cursor modified recently)
        transcripts = _discover_recent_transcripts(
            trigger_cid=trigger_cid,
            trigger_transcript=trigger_transcript,
            max_age_s=600.0,
            limit=12,
        )
        tallies: dict[str, dict[str, dict[str, Any]]] = {
            cid: _tally_transcript_buckets(p) for cid, p in transcripts.items()
        }

        summary_events: list[dict[str, Any]] = []
        new_pure_recorded = False

        for bname, cur_b in live["buckets"].items():
            prev_b = buckets_state.get(bname)
            cur_rem = float(cur_b["remainingFraction"])
            cur_reset = str(cur_b["resetTime"])

            if prev_b is None:
                # First-ever observation for this bucket: establish clean baseline
                buckets_state[bname] = cur_b
                continue

            prev_rem = float(prev_b.get("remainingFraction", 1.0))
            prev_reset = str(prev_b.get("resetTime") or "")
            is_reset = (cur_reset != prev_reset) or (cur_rem > prev_rem + 0.0005)

            if is_reset:
                delta_pct = max(0.0, (1.0 - cur_rem) * 100.0)
                rem_before = 1.0
            else:
                delta_pct = max(0.0, (prev_rem - cur_rem) * 100.0)
                rem_before = prev_rem

            # Compute token deltas since last cursor for each scanned session
            contribs: list[dict[str, Any]] = []
            for cid, tmap in tallies.items():
                cur_t = tmap[bname]
                prev_c = (cursors.get(cid) or {}).get(bname)
                if prev_c is None:
                    # Brand-new session started after previous snapshot -> full tally is delta
                    # ONLY if its steps happened after prev_b["ts"] (avoid attributing old pre-ledger sessions!)
                    prev_ts = str(prev_b.get("ts") or "")
                    if cur_t["steps"] > 0 and cur_t["lastTs"] and (not prev_ts or cur_t["lastTs"] >= prev_ts[:19]):
                        d_in, d_cache, d_out, d_steps = cur_t["in"], cur_t["cache"], cur_t["out"], cur_t["steps"]
                    else:
                        d_in = d_cache = d_out = d_steps = 0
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
                if len(contribs) == 1:
                    c0 = contribs[0]
                    attributed.append(
                        {
                            "cid": c0["cid"],
                            "pct": round(delta_pct, 6),
                            "in": c0["in"],
                            "cache": c0["cache"],
                            "out": c0["out"],
                            "steps": c0["steps"],
                            "model": c0["model"],
                            "pure": True,
                        }
                    )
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
        for cid, tmap in tallies.items():
            cursors[cid] = {
                b: {
                    "in": tmap[b]["in"],
                    "cache": tmap[b]["cache"],
                    "out": tmap[b]["out"],
                    "steps": tmap[b]["steps"],
                    "model": tmap[b]["model"],
                }
                for b in BUCKETS
            }
        # Trim very old cursors (> 120 sessions) while preserving sessionMeasured
        if len(cursors) > 120:
            keep = set(tallies.keys())
            for k in list(cursors.keys()):
                if k not in keep and len(cursors) > 100:
                    cursors.pop(k, None)

        _save_json_atomic(STATE_FILE, st)

        if new_pure_recorded:
            refit_calibration_from_ledger(cal)

        return {"ok": True, "events": summary_events, "buckets": live["buckets"]}
    finally:
        _release_lock(fd)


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
