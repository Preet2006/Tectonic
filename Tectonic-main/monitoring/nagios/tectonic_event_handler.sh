#!/usr/bin/env bash
# Nagios Event Handler for Tectonic Closed-Loop Self-Healing
# Arguments: $SERVICESTATE$ $SERVICESTATETYPE$ $SERVICEATTEMPT$ $SERVICEDESC$
STATE="${1:-UNKNOWN}"
STATETYPE="${2:-SOFT}"
ATTEMPT="${3:-1}"
SERVICE="${4:-demo-app}"
WEBHOOK_URL="${TECTONIC_WEBHOOK_URL:-http://host.docker.internal:8001/api/ops/nagios-event}"

LOG_FILE="/tmp/tectonic_nagios_events.log"
TIMESTAMP="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "[$TIMESTAMP] service='$SERVICE' state=$STATE type=$STATETYPE attempt=$ATTEMPT" >> "$LOG_FILE"

if [ "$STATE" = "CRITICAL" ] && { [ "$STATETYPE" = "HARD" ] || [ "$ATTEMPT" = "2" ]; }; then
    curl -sS -m 10 -X POST "$WEBHOOK_URL" \
      -H "Content-Type: application/json" \
      -d "{\"service\":\"$SERVICE\",\"state\":\"$STATE\",\"state_type\":\"$STATETYPE\",\"attempt\":\"$ATTEMPT\",\"timestamp\":\"$TIMESTAMP\",\"action\":\"auto_recover\"}" \
      >> "$LOG_FILE" 2>&1 || true
    echo "" >> "$LOG_FILE"
elif [ "$STATE" = "OK" ] && [ "$STATETYPE" = "HARD" ]; then
    curl -sS -m 5 -X POST "$WEBHOOK_URL" \
      -H "Content-Type: application/json" \
      -d "{\"service\":\"$SERVICE\",\"state\":\"$STATE\",\"state_type\":\"$STATETYPE\",\"attempt\":\"$ATTEMPT\",\"timestamp\":\"$TIMESTAMP\",\"action\":\"recovered\"}" \
      >> "$LOG_FILE" 2>&1 || true
    echo "" >> "$LOG_FILE"
fi

exit 0
