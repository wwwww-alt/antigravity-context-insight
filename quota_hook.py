from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent


def _run_worker(event: str, cid: str, transcript: str) -> None:
    sys.path.insert(0, str(PLUGIN_ROOT))
    import quota_ledger

    try:
        # On Stop, wait briefly so Antigravity finishes flushing the final PLANNER_RESPONSE line
        if event == "Stop":
            time.sleep(0.35)
        min_gap = 0.0 if event == "Stop" else 15.0
        quota_ledger.record_snapshot(
            event=event,
            trigger_cid=cid,
            trigger_transcript=transcript,
            timeout=0.9,
            allow_cli=True,
            cli_timeout=10.0,
            min_interval_s=min_gap,
        )
    except Exception:
        pass


def _spawn_detached(event: str, cid: str, transcript: str) -> None:
    exe = sys.executable
    if os.name == "nt":
        pythonw = Path(exe).with_name("pythonw.exe")
        if pythonw.is_file():
            exe = str(pythonw)
    cmd = [exe, str(Path(__file__).resolve()), "--worker", event, cid, transcript]
    kwargs: dict = {
        "cwd": str(PLUGIN_ROOT),
        "env": os.environ.copy(),
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        # CREATE_NO_WINDOW (0x08000000) | CREATE_NEW_PROCESS_GROUP (0x200)
        # Note: Do NOT combine with DETACHED_PROCESS (0x8), which causes CREATE_NO_WINDOW to be ignored
        # and makes the venv launcher allocate a visible console window for its child python.exe.
        kwargs["creationflags"] = 0x08000000 | 0x00000200
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 0  # SW_HIDE
        kwargs["startupinfo"] = si
    else:
        kwargs["start_new_session"] = True
    try:
        subprocess.Popen(cmd, **kwargs)
    except Exception:
        pass


def main() -> None:
    if len(sys.argv) >= 4 and sys.argv[1] == "--worker":
        transcript_arg = sys.argv[4] if len(sys.argv) >= 5 else ""
        _run_worker(sys.argv[2], sys.argv[3], transcript_arg)
        return

    event = ""
    cid = ""
    transcript = ""
    inv_num = 0
    try:
        raw = sys.stdin.read()
        if raw.strip():
            payload = json.loads(raw)
            if isinstance(payload, dict):
                event = str(payload.get("hookEventName") or "")
                cid = str(payload.get("conversationId") or "")
                transcript = str(payload.get("transcriptPath") or "")
                inv_num = int(payload.get("invocationNum") or 0)
    except Exception:
        pass

    should_capture = False
    if event == "Stop":
        should_capture = True
    elif event == "PreInvocation":
        # Capture baseline before turn start (invocationNum==0) and periodically on long autonomous runs
        should_capture = inv_num == 0 or (inv_num > 0 and inv_num % 12 == 0)
    elif event == "SessionStart":
        should_capture = True

    if should_capture:
        _spawn_detached(event, cid, transcript)

    # Emit strict valid protojson output immediately so the agent loop is never blocked
    if event == "Stop":
        sys.stdout.write('{"decision":"allow"}\n')
    else:
        sys.stdout.write("{}\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
