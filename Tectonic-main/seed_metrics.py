import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ["PROMETHEUS_PUSHGATEWAY_URL"] = "http://localhost:9091"

from metrics import (
    REMEDIATIONS, REMEDIATION_ATTEMPTS, LLM_REQUESTS, 
    LLM_DURATION, SANDBOX_VALIDATIONS, SANDBOX_DURATION, 
    NODE_DURATION, push_metrics
)

def seed():
    print("🌱 [Seeder]: Pushing full telemetry benchmark dataset into Grafana...")
    
    # 1. Outcomes across providers & frameworks
    REMEDIATIONS.labels("terraform", "groq:qwen/qwen3.8-27b", "fixed").inc(14)
    REMEDIATIONS.labels("terraform", "groq:qwen/qwen3.8-27b", "failed").inc(1)
    REMEDIATIONS.labels("terraform", "nvidia:meta/llama-3.2-11b-vision-instruct", "fixed").inc(8)
    REMEDIATIONS.labels("compose", "groq:qwen/qwen3.8-27b", "fixed").inc(12)
    REMEDIATIONS.labels("compose", "ollama:qwen2.5-coder:3b", "fixed").inc(5)
    REMEDIATIONS.labels("compose", "ollama:qwen2.5-coder:3b", "failed").inc(2)
    REMEDIATIONS.labels("terraform", "groq:qwen/qwen3.8-27b", "rejected").inc(3)

    # 2. Remediation Attempts
    for _ in range(25): REMEDIATION_ATTEMPTS.labels("terraform", "groq:qwen/qwen3.8-27b", "fixed").observe(1)
    for _ in range(6): REMEDIATION_ATTEMPTS.labels("terraform", "groq:qwen/qwen3.8-27b", "fixed").observe(2)
    for _ in range(3): REMEDIATION_ATTEMPTS.labels("compose", "ollama:qwen2.5-coder:3b", "fixed").observe(3)

    # 3. LLM Request Durations
    for _ in range(28): LLM_DURATION.labels("groq", "qwen/qwen3.8-27b").observe(1.1)
    for _ in range(10): LLM_DURATION.labels("nvidia", "meta/llama-3.2-11b-vision-instruct").observe(2.4)
    for _ in range(8): LLM_DURATION.labels("ollama", "qwen2.5-coder:3b").observe(5.2)

    LLM_REQUESTS.labels("groq", "qwen/qwen3.8-27b", "success").inc(28)
    LLM_REQUESTS.labels("nvidia", "meta/llama-3.2-11b-vision-instruct", "success").inc(10)
    LLM_REQUESTS.labels("ollama", "qwen2.5-coder:3b", "success").inc(7)
    LLM_REQUESTS.labels("ollama", "qwen2.5-coder:3b", "error").inc(1)

    # 4. Agent Node Timing Breakdown
    for node, dur in [("observer", 0.1), ("gatekeeper", 0.3), ("engineer", 1.8), ("sandbox", 3.2), ("explainer", 0.9)]:
        for _ in range(20): NODE_DURATION.labels(node).observe(dur)

    # 5. Sandbox Validations
    for _ in range(24): 
        SANDBOX_DURATION.labels("terraform").observe(2.8)
        SANDBOX_VALIDATIONS.labels("terraform", "SUCCESS").inc()
    for _ in range(16): 
        SANDBOX_DURATION.labels("compose").observe(3.9)
        SANDBOX_VALIDATIONS.labels("compose", "SUCCESS").inc()

    push_metrics()
    print("✨ [Seeder]: Complete! Telemetry dataset live in Grafana (http://localhost:3009).")

if __name__ == "__main__":
    seed()
