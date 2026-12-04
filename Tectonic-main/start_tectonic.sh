#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

RUN_DIR="$ROOT_DIR/.tectonic_run"
mkdir -p "$RUN_DIR"

echo "1/4 Starting Auto-Scaling target (demo-app + Nginx LB :8085)..."
docker compose -p tectonic-scaling -f scaling/docker-compose.yml up -d --build

echo "2/4 Starting Monitoring + Nagios (:8080) + Grafana (:3009) + Next.js Frontend (:3000)..."
docker compose -f monitoring/docker-compose.yml up -d --build

echo "3/4 Starting FastAPI Control Plane (:8001) & Prometheus metrics (:8000)..."
if [ -f "$RUN_DIR/api.pid" ] && kill -0 "$(cat "$RUN_DIR/api.pid")" 2>/dev/null; then
  echo "    api_server.py already running (PID $(cat "$RUN_DIR/api.pid"))"
else
  setsid "$ROOT_DIR/.venv/bin/python" -u "$ROOT_DIR/api_server.py" < /dev/null > "$RUN_DIR/api.log" 2>&1 &
  echo $! > "$RUN_DIR/api.pid"
fi

echo "4/4 Starting Real Docker Auto-Scaler Controller..."
if [ -f "$RUN_DIR/autoscaler.pid" ] && kill -0 "$(cat "$RUN_DIR/autoscaler.pid")" 2>/dev/null; then
  echo "    autoscaler.py already running (PID $(cat "$RUN_DIR/autoscaler.pid"))"
else
  setsid "$ROOT_DIR/.venv/bin/python" -u "$ROOT_DIR/scaling/autoscaler.py" < /dev/null > "$RUN_DIR/autoscaler.log" 2>&1 &
  echo $! > "$RUN_DIR/autoscaler.pid"
fi

sleep 2
"$ROOT_DIR/.venv/bin/python" "$ROOT_DIR/seed_metrics.py" >/dev/null 2>&1 || true

echo ""
echo "Tectonic Full AIOps Stack is LIVE:"
echo "  Next.js Console : http://localhost:3000"
echo "  Nagios Core GUI : http://localhost:8080  (nagiosadmin / tectonic)"
echo "  Grafana UI      : http://localhost:3009  (admin / tectonic)"
echo "  Prometheus TSDB : http://localhost:9090"
echo "  Nginx Demo LB   : http://localhost:8085/health"
echo "  FastAPI Health  : http://localhost:8001/api/health"
echo ""
echo "Logs: .tectonic_run/api.log and .tectonic_run/autoscaler.log"
echo "Stop everything with: ./stop_tectonic.sh"
