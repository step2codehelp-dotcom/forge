"""Idle memory of a fresh Forge API process, with and without LiteLLM loaded.

Usage: python idle_memory.py <backend folder> [port]
Starts the API twice on a throwaway SQLite database (GATEWAY_PRELOAD off, then on), waits until it is
ready, and reports its memory once it has settled.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import psutil


def health(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2) as r:
            return json.loads(r.read())
    except Exception:  # noqa: BLE001 - not up yet
        return None


def measure(backend: Path, port: int, preload: bool) -> dict:
    db = Path(tempfile.mkdtemp(prefix="forge-mem-")) / "mem.db"
    env = dict(os.environ, DATABASE_URL=f"sqlite:///{db.as_posix()}", PORT=str(port),
               GATEWAY_PRELOAD="true" if preload else "false", PLATFORM_MODELS="hosted_vllm/fake-coder")
    py = backend / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    proc = subprocess.Popen([str(py), "run_dev.py"], cwd=backend, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        start = time.time()
        while time.time() - start < 120:
            h = health(port)
            if h and (not preload or h.get("ai_gateway") == "ready"):
                break
            time.sleep(0.5)
        ready_s = round(time.time() - start, 1)
        time.sleep(10)   # let it settle
        p = psutil.Process(proc.pid)
        rss = sum(x.memory_info().rss for x in [p] + p.children(recursive=True))
        return {"litellm_loaded": preload, "ready_after_s": ready_s, "rss_mb": round(rss / 1e6, 1)}
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    backend = Path(sys.argv[1])
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8002
    print(json.dumps([measure(backend, port, False), measure(backend, port, True)], indent=1))
