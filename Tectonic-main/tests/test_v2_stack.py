"""Automated tests for Tectonic v2: Multi-Signal Auto-Scaler, Hybrid RAG, and FastAPI Control Plane."""
from pathlib import Path
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

import api_server
from scaling.autoscaler import (
    DEFAULT_POLICY,
    evaluate_scaling_decision,
    load_policy,
    save_policy,
)
from agents.iac_graph import slice_iac_by_graph, stitch_repaired_slice
from vector_db.hybrid_rag import bm25_rank, hybrid_search, load_doc_chunks


# ── 1. Multi-Signal Auto-Scaler Policy Tests ──────────────────────────────────
def test_autoscaler_scales_up_on_high_cpu():
    action, target, reason, streak = evaluate_scaling_decision(
        replica_count=1,
        avg_quota_cpu=78.0,
        latency_ms=45.0,
        policy=DEFAULT_POLICY,
        cooldown_left=0,
        low_load_streak=0,
    )
    assert action == "scale_up"
    assert target == 3
    assert "CPU quota" in reason
    assert streak == 0


def test_autoscaler_scales_up_on_high_latency_even_with_low_cpu():
    action, target, reason, streak = evaluate_scaling_decision(
        replica_count=1,
        avg_quota_cpu=18.0,
        latency_ms=480.0,
        policy=DEFAULT_POLICY,
        cooldown_left=0,
        low_load_streak=0,
    )
    assert action == "scale_up"
    assert target == 3
    assert "LB latency" in reason
    assert streak == 0


def test_autoscaler_respects_cooldown():
    action, target, reason, _ = evaluate_scaling_decision(
        replica_count=1,
        avg_quota_cpu=95.0,
        latency_ms=600.0,
        policy=DEFAULT_POLICY,
        cooldown_left=12,
        low_load_streak=0,
    )
    assert action == "steady"
    assert target == 1
    assert reason == "cooldown_or_zero"


def test_autoscaler_scale_down_requires_three_low_ticks():
    a1, t1, _, s1 = evaluate_scaling_decision(3, 10.0, 20.0, DEFAULT_POLICY, 0, 0)
    assert (a1, t1, s1) == ("steady", 3, 1)

    a2, t2, _, s2 = evaluate_scaling_decision(3, 12.0, 25.0, DEFAULT_POLICY, 0, s1)
    assert (a2, t2, s2) == ("steady", 3, 2)

    a3, t3, reason, s3 = evaluate_scaling_decision(3, 8.0, 15.0, DEFAULT_POLICY, 0, s2)
    assert (a3, t3, s3) == ("scale_down", 1, 0)
    assert "3 ticks" in reason


def test_policy_persistence_clamps_bounds(tmp_path: Path):
    pfile = tmp_path / "policy.json"
    saved = save_policy(
        {"min_replicas": 1, "max_replicas": 99, "scale_up_cpu_pct": 50, "scale_down_cpu_pct": 80},
        policy_path=pfile,
    )
    assert saved["max_replicas"] == 5
    assert saved["scale_down_cpu_pct"] <= saved["scale_up_cpu_pct"] - 5.0
    reloaded = load_policy(policy_path=pfile)
    assert reloaded["max_replicas"] == 5


# ── 2. Hybrid RAG (ChromaDB Dense + Okapi BM25) Tests ────────────────────────
def test_bm25_ranks_autoscaling_section_first():
    chunks = load_doc_chunks()
    assert len(chunks) >= 6
    scores = bm25_rank("aws_autoscaling_group min_size max_size vpc_zone_identifier", chunks)
    top_id = max(scores, key=scores.get)
    top_chunk = next(c for c in chunks if c["chunk_id"] == top_id)
    assert "Auto Scaling" in top_chunk["title"]


def test_hybrid_search_returns_dense_and_bm25_scores():
    res = hybrid_search("cidr_blocks list of strings security group", top_k=3, strategy="hybrid")
    assert res["strategy"] == "hybrid"
    assert len(res["results"]) == 3
    first = res["results"][0]
    assert "dense_score" in first and "bm25_score" in first
    assert first["dense_score"] > 0.2


# ── 3. FastAPI Control Plane Endpoints Tests ─────────────────────────────────
def test_api_health_presets_eval_and_rag_strategies():
    client = TestClient(api_server.api)
    assert client.get("/api/health").status_code == 200
    assert len(client.get("/api/presets").json()["presets"]) >= 5
    assert client.get("/api/eval").status_code == 200

    for strat in ("hybrid", "dense", "bm25"):
        r = client.post("/api/rag/query", json={"query": "deploy replicas", "top_k": 3, "strategy": strat})
        assert r.status_code == 200
        assert r.json()["strategy"] == strat
        assert len(r.json()["results"]) == 3


def test_api_rag_chat_guardrail_blocks_off_topic_without_llm():
    client = TestClient(api_server.api)
    r = client.post(
        "/api/rag/chat",
        json={"message": "Tell me a joke about space", "model_choice": "groq:openai/gpt-oss-120b", "guardrail_enabled": True},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["blocked"] is True
    assert data["sources"] == []


def test_api_sse_remediate_stream_emits_sequential_events():
    client = TestClient(api_server.api)
    with client.stream(
        "POST",
        "/api/remediate/stream",
        json={
            "error_logs": "Tell me a joke",
            "code": "version: '3.8'",
            "target_file": "docker-compose.yml",
            "model_choice": "groq:openai/gpt-oss-120b",
        },
    ) as resp:
        assert resp.status_code == 200
        events = [line for line in resp.iter_lines() if line.startswith("event:")]
    assert "event: node_start" in events
    assert "event: node_done" in events
    assert "event: complete" in events


def test_api_nagios_event_webhook_triggers_recovery(monkeypatch):
    mock_run = MagicMock(return_value=MagicMock(returncode=0, stdout="Started", stderr=""))
    monkeypatch.setattr(api_server.subprocess, "run", mock_run)
    monkeypatch.setattr(api_server, "send_telegram", None)

    client = TestClient(api_server.api)
    r = client.post(
        "/api/ops/nagios-event",
        json={
            "service": "Demo-App HTTP Health LB 8085",
            "state": "CRITICAL",
            "state_type": "HARD",
            "attempt": "2",
            "action": "auto_recover",
        },
    )
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert mock_run.called


# ── 4. IaC Resource Dependency Graph Slicer Tests ────────────────────────────
def test_iac_graph_slices_10_resource_terraform_and_reduces_tokens():
    preset = next(p for p in api_server.PRESETS if p["id"] == "terraform_prod_vpc_asg")
    res = slice_iac_by_graph(preset["code"], preset["error_logs"], preset["target_file"])
    assert res["slicing_applied"] is True
    assert res["total_nodes"] == 10
    assert "aws_autoscaling_group.web_asg" in res["fault_nodes"]
    assert "aws_launch_template.web_lt" in res["selected_nodes"]
    assert res["kept_nodes"] <= 3
    assert res["reduction_pct"] >= 50.0


def test_iac_graph_slices_compose_and_stitches_repaired_service_cleanly():
    preset = next(p for p in api_server.PRESETS if p["id"] == "compose_microservices_stack")
    res = slice_iac_by_graph(preset["code"], preset["error_logs"], preset["target_file"])
    assert res["slicing_applied"] is True
    assert res["total_nodes"] == 6
    assert "service.demo-app" in res["fault_nodes"]
    assert res["reduction_pct"] >= 35.0

    # Repair only the sliced block and stitch back into the full 6-service compose
    fixed_slice = res["sliced_code"].replace("    container_name: fixed-demo\n", "").replace("ports: 5000:5000", 'ports:\n      - "5000:5000"')
    stitched = stitch_repaired_slice(preset["code"], fixed_slice, preset["target_file"])
    assert "container_name: fixed-demo" not in stitched
    assert '- "5000:5000"' in stitched
    # Unrelated pruned services must remain completely intact
    assert "prometheus:" in stitched and "grafana:" in stitched and "nginx-lb:" in stitched


def test_api_graph_analyze_endpoint():
    client = TestClient(api_server.api)
    preset = next(p for p in api_server.PRESETS if p["id"] == "terraform_prod_vpc_asg")
    r = client.post(
        "/api/graph/analyze",
        json={"code": preset["code"], "error_logs": preset["error_logs"], "target_file": preset["target_file"]},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["slicing_applied"] is True
    assert data["tokens_saved"] > 100
    assert len(data["edges"]) >= 4
