#!/usr/bin/env python3
"""Custom Nagios Core plugin probing Tectonic's real Auto-Scaler metrics via Pushgateway.

Exit codes follow the Nagios Plugin API:
  0 = OK
  1 = WARNING
  2 = CRITICAL
  3 = UNKNOWN
"""
import argparse
import re
import sys
import urllib.request


def parse_metric(text: str, name: str) -> float | None:
    pattern = rf"^{re.escape(name)}(?:\{{[^}}]*\}})?\s+([0-9.eE+-]+)"
    match = re.search(pattern, text, re.MULTILINE)
    return float(match.group(1)) if match else None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://pushgateway:9091/metrics")
    parser.add_argument("--warn-cpu", type=float, default=65.0)
    parser.add_argument("--crit-cpu", type=float, default=85.0)
    args = parser.parse_args()

    try:
        with urllib.request.urlopen(args.url, timeout=4) as resp:
            body = resp.read().decode("utf-8", errors="replace")
    except Exception as exc:
        print(f"UNKNOWN - Cannot reach Pushgateway ({exc})")
        return 3

    replicas = parse_metric(body, "tectonic_active_replicas")
    quota_cpu = parse_metric(body, "tectonic_demo_app_quota_percent")
    raw_cpu = parse_metric(body, "tectonic_demo_app_cpu_percent") or 0.0
    mem_mb = parse_metric(body, "tectonic_demo_app_memory_mb") or 0.0

    if replicas is None or quota_cpu is None:
        print("WARNING - Auto-Scaler has not pushed telemetry yet (start scaling/autoscaler.py)")
        return 1

    perf = f"| replicas={int(replicas)};1;3;0;5 cpu_quota={quota_cpu:.1f}%;{args.warn_cpu};{args.crit_cpu};0;100 raw_cpu={raw_cpu:.1f}% mem_mb={mem_mb:.1f}MB"

    if int(replicas) < 1:
        print(f"CRITICAL - 0 active demo-app replicas running {perf}")
        return 2
    if quota_cpu >= args.crit_cpu:
        print(f"CRITICAL - High CPU quota {quota_cpu:.1f}% across {int(replicas)} replica(s) (raw {raw_cpu:.1f}%, {mem_mb:.1f} MiB) {perf}")
        return 2
    if quota_cpu >= args.warn_cpu:
        print(f"WARNING - Elevated CPU quota {quota_cpu:.1f}% across {int(replicas)} replica(s) (scale-out threshold reached) {perf}")
        return 1
    if int(replicas) > 1:
        print(f"WARNING - SCALED OUT: {int(replicas)} active replicas handling traffic spike (avg CPU quota {quota_cpu:.1f}%, {mem_mb:.1f} MiB) {perf}")
        return 1

    print(f"OK - {int(replicas)} active replica(s), avg CPU quota {quota_cpu:.1f}% (raw {raw_cpu:.1f}%, {mem_mb:.1f} MiB) {perf}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
