from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent


def _run_worker(event: str, cid: str, transcript: str) -> None:
    sys.path.insert(0, str(PLUGIN_ROOT))
    import quota_ledger

    try:
        quota_ledger.record_snapshot(
            event=event,
            trigger_cid=cid,
            trigger_transcript=transcript,
            timeout=1.0,
        )
    except Exception:
        pass


def _spawn_detached(event: str, cid: str, transcript: str) -> None:
    cmd = [sys.executable, str(Path(__file__).resolve()), "--worker", event, cid, transcript]
    kwargs: dict = {
        "cwd": str(PLUGIN_ROOT),
        "env": os.environ.copy(),
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        # DETACHED_PROCESS (0x8) | CREATE_NO_WINDOW (0x08000000)
        kwargs["creationflags"] = 0x00000008 | 0x08000000
    else:
        kwargs["start_new_session"] = True
    try:
        subprocess.Popen(cmd, **kwargs)
    except Exception:
        pass


def main() -> None:
    if len(sys.argv) >= 5 and sys.argv[1] == "--worker":
        _run_worker(sys.argv[2], sys.argv[3], sys.argv[4])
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
        # Capture baseline before turn start (invocationNum==0) and periodically on long runs
        should_capture = inv_num == 0 or (inv_num > 0 and inv_num % 10 == 0)
    elif event == "SessionStart":
        should_capture = True

    if should_capture and os.environ.get("ANTIGRAVITY_LS_ADDRESS") and os.environ.get("ANTIGRAVITY_CSRF_TOKEN"):
        _spawn_detached(event, cid, transcript)

    # Emit strict valid protojson output immediately so the agent loop is never blocked
    if event == "Stop":
        sys.stdout.write('{"decision":"allow"}\n')
    else:
        sys.stdout.write("{}\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
