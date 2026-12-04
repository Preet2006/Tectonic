#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"
RUN_DIR="$ROOT_DIR/.tectonic_run"

for name in autoscaler api; do
  if [ -f "$RUN_DIR/${name}.pid" ]; then
    PID="$(cat "$RUN_DIR/${name}.pid")"
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID" 2>/dev/null || true
      echo "Stopped ${name} (PID ${PID})"
    fi
    rm -f "$RUN_DIR/${name}.pid"
  fi
done

docker compose -f monitoring/docker-compose.yml down
docker compose -p tectonic-scaling -f scaling/docker-compose.yml down
echo "All Tectonic services stopped."
