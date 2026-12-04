"""Real concurrent HTTP traffic generator for Tectonic Auto-Scaling demos.

Fires genuine HTTP requests against the Nginx load balancer (:8085/compute)
and records the actual Docker Container ID (`served_by`) and response latency
for every request — proving live round-robin distribution across scaled replicas.
"""
import argparse
import concurrent.futures
import json
import time
from collections import Counter
from typing import Any

import requests


def run_load_burst(
    url: str = "http://localhost:8085/compute",
    duration_s: float = 25.0,
    concurrency: int = 10,
    rounds: int = 120000,
) -> dict[str, Any]:
    deadline = time.time() + duration_s
    traces: list[dict[str, Any]] = []
    container_counts: Counter[str] = Counter()
    errors = 0

    def worker() -> list[dict[str, Any]]:
        local_traces = []
        session = requests.Session()
        while time.time() < deadline:
            t0 = time.perf_counter()
            try:
                resp = session.get(url, params={"rounds": rounds}, timeout=10)
                wall_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                if resp.status_code == 200:
                    data = resp.json()
                    local_traces.append(
                        {
                            "ok": True,
                            "served_by": data.get("served_by", "unknown"),
                            "compute_ms": data.get("compute_ms", wall_ms),
                            "wall_ms": wall_ms,
                            "timestamp": round(time.time(), 3),
                        }
                    )
                else:
                    local_traces.append({"ok": False, "status": resp.status_code, "wall_ms": wall_ms})
            except Exception as exc:
                local_traces.append({"ok": False, "error": str(exc)})
        return local_traces

    t_start = time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
        futs = [pool.submit(worker) for _ in range(concurrency)]
        for fut in concurrent.futures.as_completed(futs):
            for item in fut.result():
                if item.get("ok"):
                    container_counts[item["served_by"]] += 1
                    traces.append(item)
                else:
                    errors += 1

    traces.sort(key=lambda x: x["timestamp"])
    latencies = [t["wall_ms"] for t in traces]
    avg_latency = round(sum(latencies) / len(latencies), 2) if latencies else 0.0
    p95_latency = round(sorted(latencies)[int(0.95 * (len(latencies) - 1))], 2) if latencies else 0.0

    return {
        "duration_s": round(time.time() - t_start, 2),
        "total_requests": len(traces) + errors,
        "successful_requests": len(traces),
        "errors": errors,
        "unique_containers": len(container_counts),
        "container_distribution": dict(container_counts),
        "avg_latency_ms": avg_latency,
        "p95_latency_ms": p95_latency,
        "recent_traces": traces[-30:],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Fire real HTTP load against Tectonic Nginx LB")
    parser.add_argument("--url", default="http://localhost:8085/compute")
    parser.add_argument("--duration", type=float, default=25.0)
    parser.add_argument("--concurrency", type=int, default=10)
    parser.add_argument("--rounds", type=int, default=120000)
    args = parser.parse_args()

    result = run_load_burst(args.url, args.duration, args.concurrency, args.rounds)
    print(json.dumps(result, indent=2))
