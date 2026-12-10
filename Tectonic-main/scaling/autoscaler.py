"""Real Docker Multi-Signal Horizontal Auto-Scaler for Tectonic.

Reads genuine Linux cgroup CPU% and memory usage from Docker Engine stats PLUS
live Nginx LB latency probes, hot-reloads live scaling thresholds from
`scaling/policy.json` without restarting, scales `demo-app` horizontally via
`docker compose up -d --scale`, pushes telemetry to Prometheus Pushgateway,
and sends Telegram alerts on scale-out / scale-in events.
"""
import argparse
import concurrent.futures
import html
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import docker
import requests
from prometheus_client import CollectorRegistry, Counter, Gauge, push_to_gateway

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

try:
    from notifier.telegram import send_message as send_telegram
except Exception:
    send_telegram = None

COMPOSE_FILE = Path(__file__).resolve().parent / "docker-compose.yml"
STATE_FILE = Path(__file__).resolve().parent / "autoscaler_state.json"
POLICY_FILE = Path(__file__).resolve().parent / "policy.json"
PROJECT_NAME = "tectonic-scaling"
SERVICE_NAME = "demo-app"
DEFAULT_CPU_LIMIT = 0.25  # matches scaling/docker-compose.yml cpus: 0.25

DEFAULT_POLICY: dict[str, Any] = {
    "min_replicas": 1,
    "max_replicas": 3,
    "scale_up_cpu_pct": 65.0,
    "scale_down_cpu_pct": 25.0,
    "scale_up_latency_ms": 350.0,
    "cooldown_s": 20,
}


def load_policy(policy_path: Path = POLICY_FILE, overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    """Loads live auto-scaling thresholds from policy.json, falling back to defaults."""
    policy = dict(DEFAULT_POLICY)
    if policy_path.exists():
        try:
            raw = json.loads(policy_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                policy.update({k: raw[k] for k in DEFAULT_POLICY if k in raw})
        except Exception:
            pass
    if overrides:
        policy.update({k: v for k, v in overrides.items() if v is not None})

    policy["min_replicas"] = max(1, min(int(policy["min_replicas"]), 5))
    policy["max_replicas"] = max(policy["min_replicas"], min(int(policy["max_replicas"]), 5))
    policy["scale_up_cpu_pct"] = max(10.0, min(float(policy["scale_up_cpu_pct"]), 99.0))
    policy["scale_down_cpu_pct"] = max(1.0, min(float(policy["scale_down_cpu_pct"]), policy["scale_up_cpu_pct"] - 5.0))
    policy["scale_up_latency_ms"] = max(50.0, min(float(policy["scale_up_latency_ms"]), 5000.0))
    policy["cooldown_s"] = max(5, min(int(policy["cooldown_s"]), 120))
    return policy


def save_policy(updates: dict[str, Any], policy_path: Path = POLICY_FILE) -> dict[str, Any]:
    merged = load_policy(policy_path, overrides=updates)
    tmp = policy_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(merged, indent=2), encoding="utf-8")
    tmp.replace(policy_path)
    return merged


def evaluate_scaling_decision(
    replica_count: int,
    avg_quota_cpu: float,
    latency_ms: float,
    policy: dict[str, Any],
    cooldown_left: int,
    low_load_streak: int,
) -> tuple[str, int, str, int]:
    """Pure multi-signal scaling policy (CPU quota % OR LB latency ms).

    Returns (action, target_replicas, reason, next_low_streak) where
    action is 'scale_up' | 'scale_down' | 'steady'.
    """
    if replica_count <= 0 or cooldown_left > 0:
        return "steady", replica_count, "cooldown_or_zero", low_load_streak

    min_r = int(policy["min_replicas"])
    max_r = int(policy["max_replicas"])
    up_cpu = float(policy["scale_up_cpu_pct"])
    down_cpu = float(policy["scale_down_cpu_pct"])
    up_lat = float(policy["scale_up_latency_ms"])

    cpu_hot = avg_quota_cpu >= up_cpu
    lat_hot = latency_ms >= up_lat

    if (cpu_hot or lat_hot) and replica_count < max_r:
        triggers = []
        if cpu_hot:
            triggers.append(f"CPU quota {avg_quota_cpu:.1f}% >= {up_cpu:.0f}%")
        if lat_hot:
            triggers.append(f"LB latency {latency_ms:.0f}ms >= {up_lat:.0f}ms")
        return "scale_up", max_r, " & ".join(triggers), 0

    if avg_quota_cpu <= down_cpu and latency_ms < (up_lat * 0.6) and replica_count > min_r:
        next_streak = low_load_streak + 1
        if next_streak >= 3:
            reason = (
                f"CPU quota {avg_quota_cpu:.1f}% <= {down_cpu:.0f}% and latency "
                f"{latency_ms:.0f}ms low for 3 ticks"
            )
            return "scale_down", min_r, reason, 0
        return "steady", replica_count, "cooling_down", next_streak

    return "steady", replica_count, "within_bounds", 0


def probe_lb_latency(url: str | None = None) -> float:
    url = url or os.getenv("TECTONIC_LB_URL", "http://localhost:8085/health")
    t0 = time.perf_counter()
    try:
        r = requests.get(url, timeout=2.0)
        if r.status_code == 200:
            return round((time.perf_counter() - t0) * 1000.0, 2)
    except Exception:
        pass
    return 0.0


def compute_container_metrics(container) -> dict[str, Any]:
    """Computes real cgroup CPU% (Docker CLI formula) and quota-normalized CPU%."""
    stats = container.stats(stream=False)

    cpu_stats = stats.get("cpu_stats", {})
    precpu_stats = stats.get("precpu_stats", {})

    cpu_total = cpu_stats.get("cpu_usage", {}).get("total_usage", 0)
    pre_total = precpu_stats.get("cpu_usage", {}).get("total_usage", 0)
    system_total = cpu_stats.get("system_cpu_usage", 0)
    pre_system = precpu_stats.get("system_cpu_usage", 0)

    online_cpus = (
        cpu_stats.get("online_cpus")
        or len(cpu_stats.get("cpu_usage", {}).get("percpu_usage") or [])
        or 1
    )

    cpu_delta = cpu_total - pre_total
    system_delta = system_total - pre_system
    raw_cpu_pct = 0.0
    if system_delta > 0 and cpu_delta > 0:
        raw_cpu_pct = (cpu_delta / system_delta) * online_cpus * 100.0

    host_cfg = container.attrs.get("HostConfig", {})
    nano_cpus = host_cfg.get("NanoCpus") or 0
    cpu_limit = (nano_cpus / 1e9) if nano_cpus > 0 else DEFAULT_CPU_LIMIT
    quota_cpu_pct = min(100.0, (raw_cpu_pct / cpu_limit)) if cpu_limit > 0 else raw_cpu_pct

    mem_stats = stats.get("memory_stats", {})
    mem_usage = mem_stats.get("usage", 0)
    cache = mem_stats.get("stats", {}).get("cache", 0)
    mem_mb = max(0.0, (mem_usage - cache) / (1024 * 1024))
    mem_limit_mb = (mem_stats.get("limit", 0) / (1024 * 1024)) or 128.0

    return {
        "id": container.short_id,
        "hostname": container.attrs.get("Config", {}).get("Hostname", container.short_id),
        "name": container.name,
        "status": container.status,
        "raw_cpu_pct": round(raw_cpu_pct, 2),
        "quota_cpu_pct": round(quota_cpu_pct, 2),
        "cpu_limit_cores": round(cpu_limit, 2),
        "memory_mb": round(mem_mb, 2),
        "memory_limit_mb": round(mem_limit_mb, 1),
    }


def scale_service(target_replicas: int) -> tuple[bool, str]:
    compose_bin = os.getenv("TECTONIC_DOCKER_COMPOSE_BIN", "docker compose").split()
    cmd = compose_bin + [
        "-p",
        PROJECT_NAME,
        "-f",
        str(COMPOSE_FILE),
        "up",
        "-d",
        "--scale",
        f"{SERVICE_NAME}={target_replicas}",
        "--no-recreate",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    output = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
    return proc.returncode == 0, output


def push_autoscaler_metrics(
    pushgateway_url: str,
    replicas: int,
    avg_raw_cpu: float,
    avg_quota_cpu: float,
    avg_mem_mb: float,
    latency_ms: float,
    scale_up_total: int,
    scale_down_total: int,
) -> None:
    if not pushgateway_url:
        return
    try:
        reg = CollectorRegistry()
        Gauge("tectonic_active_replicas", "Active demo-app container replicas", registry=reg).set(replicas)
        Gauge("tectonic_demo_app_cpu_percent", "Average raw core CPU% across demo-app replicas", registry=reg).set(avg_raw_cpu)
        Gauge("tectonic_demo_app_quota_percent", "Average cgroup CPU quota utilization% across demo-app replicas", registry=reg).set(avg_quota_cpu)
        Gauge("tectonic_demo_app_memory_mb", "Average RAM MiB across demo-app replicas", registry=reg).set(avg_mem_mb)
        Gauge("tectonic_demo_app_latency_ms", "Live Nginx LB probe latency ms", registry=reg).set(latency_ms)
        c_up = Counter("tectonic_autoscaler_scale_up_total", "Total scale-out actions triggered", registry=reg)
        if scale_up_total > 0:
            c_up.inc(scale_up_total)
        c_down = Counter("tectonic_autoscaler_scale_down_total", "Total scale-in actions triggered", registry=reg)
        if scale_down_total > 0:
            c_down.inc(scale_down_total)
        push_to_gateway(pushgateway_url, job="tectonic_autoscaler", registry=reg)
    except Exception as exc:
        print(f"[AutoScaler] Pushgateway push skipped ({exc})")


def notify_telegram(action: str, prev: int, target: int, quota_cpu: float, raw_cpu: float, reason: str) -> None:
    if not send_telegram:
        return
    emoji = "📈" if action == "scale_up" else "📉"
    label = "SCALE-OUT" if action == "scale_up" else "SCALE-IN"
    msg = (
        f"{emoji} <b>Tectonic Auto-Scaler: {label}</b>\n\n"
        f"🐳 <b>Service:</b> <code>{html.escape(SERVICE_NAME)}</code>\n"
        f"🔁 <b>Replicas:</b> <code>{prev} → {target}</code>\n"
        f"🔥 <b>Avg CPU Quota:</b> <code>{quota_cpu:.1f}%</code> (raw core: <code>{raw_cpu:.1f}%</code>)\n"
        f"⚡ <b>Trigger:</b> {html.escape(reason)}"
    )
    send_telegram(msg)


def write_state(payload: dict[str, Any]) -> None:
    tmp = STATE_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)


def run_loop(args: argparse.Namespace) -> None:
    client = docker.from_env()
    events: list[dict[str, Any]] = []
    last_scale_ts = 0.0
    scale_up_count = 0
    scale_down_count = 0
    low_load_streak = 0

    if not POLICY_FILE.exists():
        save_policy(
            {
                "min_replicas": args.min_replicas,
                "max_replicas": args.max_replicas,
                "scale_up_cpu_pct": args.scale_up_cpu,
                "scale_down_cpu_pct": args.scale_down_cpu,
                "scale_up_latency_ms": args.scale_up_latency_ms,
                "cooldown_s": int(args.cooldown),
            }
        )

    print(f"[AutoScaler] Watching '{SERVICE_NAME}' with live policy hot-reload ({POLICY_FILE.name})")

    while True:
        now = time.time()
        iso_now = datetime.now(timezone.utc).isoformat()
        policy = load_policy()
        containers = client.containers.list(
            filters={"label": f"tectonic.service={SERVICE_NAME}", "status": "running"}
        )

        metrics = []
        if containers:
            with concurrent.futures.ThreadPoolExecutor(max_workers=len(containers)) as pool:
                futs = [pool.submit(compute_container_metrics, c) for c in containers]
                for fut in concurrent.futures.as_completed(futs):
                    try:
                        metrics.append(fut.result())
                    except Exception:
                        continue
            metrics.sort(key=lambda m: m["name"])

        replica_count = len(metrics)
        avg_raw = round(sum(m["raw_cpu_pct"] for m in metrics) / replica_count, 2) if replica_count else 0.0
        avg_quota = round(sum(m["quota_cpu_pct"] for m in metrics) / replica_count, 2) if replica_count else 0.0
        avg_mem = round(sum(m["memory_mb"] for m in metrics) / replica_count, 2) if replica_count else 0.0
        lb_latency_ms = probe_lb_latency()

        cooldown_left = max(0, int(policy["cooldown_s"] - (now - last_scale_ts)))
        action, target, reason, low_load_streak = evaluate_scaling_decision(
            replica_count, avg_quota, lb_latency_ms, policy, cooldown_left, low_load_streak
        )

        decision = "steady"
        if action in ("scale_up", "scale_down"):
            ok, out = scale_service(target)
            decision = f"{action}_{replica_count}_to_{target}"
            if ok:
                last_scale_ts = time.time()
                if action == "scale_up":
                    scale_up_count += 1
                else:
                    scale_down_count += 1
                events.insert(
                    0,
                    {
                        "timestamp": iso_now,
                        "action": action,
                        "from_replicas": replica_count,
                        "to_replicas": target,
                        "avg_quota_cpu_pct": avg_quota,
                        "avg_raw_cpu_pct": avg_raw,
                        "latency_ms": lb_latency_ms,
                        "reason": reason,
                    },
                )
                events = events[:25]
                print(f"[AutoScaler] {action.upper()}: {replica_count} -> {target} ({reason})")
                notify_telegram(action, replica_count, target, avg_quota, avg_raw, reason)
            else:
                print(f"[AutoScaler] {action} failed: {out}")

        state_payload = {
            "updated_at": iso_now,
            "service": SERVICE_NAME,
            "active_replicas": replica_count,
            "min_replicas": policy["min_replicas"],
            "max_replicas": policy["max_replicas"],
            "scale_up_threshold_pct": policy["scale_up_cpu_pct"],
            "scale_down_threshold_pct": policy["scale_down_cpu_pct"],
            "scale_up_latency_ms": policy["scale_up_latency_ms"],
            "cooldown_s": policy["cooldown_s"],
            "cooldown_remaining_s": cooldown_left,
            "avg_raw_cpu_pct": avg_raw,
            "avg_quota_cpu_pct": avg_quota,
            "avg_memory_mb": avg_mem,
            "lb_latency_ms": lb_latency_ms,
            "decision": decision,
            "containers": metrics,
            "events": events,
        }
        write_state(state_payload)

        push_autoscaler_metrics(
            args.pushgateway,
            replica_count,
            avg_raw,
            avg_quota,
            avg_mem,
            lb_latency_ms,
            scale_up_count,
            scale_down_count,
        )

        if args.once:
            break
        time.sleep(args.interval)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Tectonic Real Docker Multi-Signal Auto-Scaler")
    parser.add_argument("--min-replicas", type=int, default=1)
    parser.add_argument("--max-replicas", type=int, default=3)
    parser.add_argument("--scale-up-cpu", type=float, default=65.0)
    parser.add_argument("--scale-down-cpu", type=float, default=25.0)
    parser.add_argument("--scale-up-latency-ms", type=float, default=350.0)
    parser.add_argument("--interval", type=float, default=3.0)
    parser.add_argument("--cooldown", type=float, default=20.0)
    parser.add_argument(
        "--pushgateway",
        default=os.getenv("PROMETHEUS_PUSHGATEWAY_URL", "http://localhost:9091"),
    )
    parser.add_argument("--once", action="store_true")
    return parser.parse_args()


if __name__ == "__main__":
    run_loop(parse_args())
