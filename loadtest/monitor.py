"""Record the backend's memory and CPU while a load test runs.

Usage: python monitor.py <pid> <seconds> <out.json>
"""
import json
import sys
import time

import psutil


def main() -> None:
    pid, seconds, out = int(sys.argv[1]), float(sys.argv[2]), sys.argv[3]
    proc = psutil.Process(pid)
    proc.cpu_percent(None)
    samples = []
    end = time.time() + seconds
    while time.time() < end:
        time.sleep(5)
        try:
            procs = [proc] + proc.children(recursive=True)
            rss = sum(p.memory_info().rss for p in procs)
            cpu = sum(p.cpu_percent(None) for p in procs)
        except psutil.NoSuchProcess:
            break
        samples.append({"t": round(time.time()), "rss_mb": round(rss / 1e6, 1), "cpu_pct": round(cpu, 1)})
    summary = {
        "samples": len(samples),
        "rss_mb_max": max((s["rss_mb"] for s in samples), default=0),
        "rss_mb_last": samples[-1]["rss_mb"] if samples else 0,
        "cpu_pct_avg": round(sum(s["cpu_pct"] for s in samples) / len(samples), 1) if samples else 0,
        "cpu_pct_max": max((s["cpu_pct"] for s in samples), default=0),
        "logical_cpus": psutil.cpu_count(),
    }
    with open(out, "w", encoding="utf-8") as f:
        json.dump({"summary": summary, "samples": samples}, f, indent=1)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
