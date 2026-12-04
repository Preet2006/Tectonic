import hashlib
import os
import socket
import threading
import time
from flask import Flask, jsonify, request

app = Flask(__name__)

CONTAINER_ID = socket.gethostname()
START_TIME = time.time()
_lock = threading.Lock()
_request_count = 0


def _next_count() -> int:
    global _request_count
    with _lock:
        _request_count += 1
        return _request_count


@app.route("/")
def index():
    return jsonify(
        {
            "service": "tectonic-demo-app",
            "status": "ok",
            "served_by": CONTAINER_ID,
            "pid": os.getpid(),
            "uptime_s": round(time.time() - START_TIME, 1),
            "requests_served": _request_count,
        }
    )


@app.route("/health")
def health():
    return jsonify(
        {
            "status": "ok",
            "served_by": CONTAINER_ID,
            "uptime_s": round(time.time() - START_TIME, 1),
        }
    )


@app.route("/compute")
def compute():
    """Performs real CPU-bound SHA-256 hashing so container cgroup CPU genuinely spikes."""
    rounds = request.args.get("rounds", default=90000, type=int)
    rounds = max(1000, min(rounds, 500000))

    t0 = time.perf_counter()
    digest = b"tectonic-autoscaler-load"
    for _ in range(rounds):
        digest = hashlib.sha256(digest).digest()
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    count = _next_count()
    return jsonify(
        {
            "status": "ok",
            "served_by": CONTAINER_ID,
            "pid": os.getpid(),
            "rounds": rounds,
            "compute_ms": elapsed_ms,
            "digest_prefix": digest.hex()[:12],
            "requests_served": count,
            "timestamp": round(time.time(), 3),
        }
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, threaded=True)
