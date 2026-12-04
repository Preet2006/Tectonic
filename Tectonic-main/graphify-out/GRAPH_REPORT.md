# Graph Report - Tectonic  (2026-11-28)

## Corpus Check
- 63 files · ~38,363 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 10 file(s) not represented in the graph (top: (none) 5, .conf 2, .css 1)

## Summary
- 642 nodes · 1142 edges · 24 communities (19 shown, 5 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 27 edges (avg confidence: 0.91)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `1a6b22bf`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Tectonic: Autonomous Infrastructure-as-Code (IaC) Auto-Remediation Engine
- main.py
- autoscaler.py
- steps
- executor.py
- api.ts
- nagios
- api_server.py
- time
- tectonic-dashboard
- test_v2_stack.py
- package.json
- demo-app
- iac_graph.py
- compilerOptions
- rules
- scrape_configs
- datasources
- providers
- postcss.config.mjs
- tectonic_event_handler.sh
- start_tectonic.sh
- stop_tectonic.sh

## God Nodes (most connected - your core abstractions)
1. `PipelineState` - 19 edges
2. `query_llm()` - 17 edges
3. `compilerOptions` - 16 edges
4. `slice_iac_by_graph()` - 15 edges
5. `apiFetch()` - 15 edges
6. `gatekeeper_node()` - 13 edges
7. `run_loop()` - 13 edges
8. `get_ollama_host()` - 13 edges
9. `hybrid_search()` - 13 edges
10. `send_message()` - 12 edges

## Surprising Connections (you probably didn't know these)
- `test_gatekeeper_rejects_malformed_llm_json()` --calls--> `gatekeeper_node()`  [EXTRACTED]
  tests/test_core.py → agents/gatekeeper.py
- `test_iac_graph_slices_10_resource_terraform_and_reduces_tokens()` --calls--> `slice_iac_by_graph()`  [EXTRACTED]
  tests/test_v2_stack.py → agents/iac_graph.py
- `ops_status()` --indirect_call--> `compute_container_metrics()`  [INFERRED]
  api_server.py → scaling/autoscaler.py
- `Models` --references--> `query_llm()`  [INFERRED]
  AGENTS.md → utils.py
- `Run` --references--> `query_llm()`  [INFERRED]
  AGENTS.md → utils.py

## Import Cycles
- None detected.

## Communities (24 total, 5 thin omitted)

### Community 0 - "Tectonic: Autonomous Infrastructure-as-Code (IaC) Auto-Remediation Engine"
Cohesion: 0.06
Nodes (35): 1. 5-Agent LangGraph State Machine & Explainer (XAI) Head, 1. Executive Summary & Project Vision, 2. Core Architectural Pillars, 2. Heterogeneous Dual-Container Ephemeral Sandboxing (`sandbox/executor.py`), 3. End-to-End System Topology, 3. Tri-Tier Hybrid AI Inference Core (`utils.py` & Dashboard Selector), 4. Headless Production CLI Runner (`cli_remediate.py`), 4. Multi-Agent State Machine (LangGraph & Pydantic) (+27 more)

### Community 1 - "main.py"
Cohesion: 0.05
Nodes (40): Conventions, clean_code_fence(), engineer_node(), Env (`.env`, never commit), explainer_node(), gatekeeper_node(), ScopeValidation, Layout (+32 more)

### Community 2 - "autoscaler.py"
Cohesion: 0.07
Nodes (37): main(), write_summary(), inject_proprietary_rule(), github_pr_action(), handle_callback(), handle_message(), run(), build_escalation_message() (+29 more)

### Community 3 - "steps"
Cohesion: 0.06
Nodes (33): GITHUB_TOKEN, GROQ_API_KEY, NVIDIA_API_KEY, RUN_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, jobs, validate-and-heal (+25 more)

### Community 4 - "executor.py"
Cohesion: 0.19
Nodes (10): check_terraform_semantics(), validate_docker_compose(), validate_iac(), validate_terraform(), _fail_if_llm_called(), test_gatekeeper_accepts_iac_error_log_without_llm(), test_gatekeeper_rejects_conversational_prompt(), test_gatekeeper_rejects_malformed_llm_json() (+2 more)

### Community 5 - "api.ts"
Cohesion: 0.07
Nodes (48): lucide-react@^0.511.0, react@19.0.0, HomePage(), EvaluationStudio(), TABS, LiveOpsStudio(), launchLoadBurst(), saveLivePolicy() (+40 more)

### Community 6 - "nagios"
Cohesion: 0.04
Nodes (45): NEXT_PUBLIC_API_URL, args, context, container_name, extra_hosts, image, ports, restart (+37 more)

### Community 7 - "api_server.py"
Cohesion: 0.06
Nodes (37): analyze_iac_graph(), _background_load_burst(), _build_terminal_lines(), create_pr(), _docker_client(), _docker_events_listener(), _fetch_nagios_services(), get_eval_data() (+29 more)

### Community 8 - "time"
Cohesion: 0.09
Nodes (9): generate_gitops_pull_request(), popup_manifest_dialog(), popup_sandbox_terminal_dialog(), start_metrics_server(), compute(), health(), index(), _next_count() (+1 more)

### Community 9 - "tectonic-dashboard"
Cohesion: 0.20
Nodes (9): services, tectonic-dashboard, build, command, container_name, extra_hosts, ports, volumes (+1 more)

### Community 10 - "test_v2_stack.py"
Cohesion: 0.09
Nodes (17): evaluate_scaling_decision(), test_autoscaler_respects_cooldown(), test_autoscaler_scale_down_requires_three_low_ticks(), test_autoscaler_scales_up_on_high_cpu(), test_autoscaler_scales_up_on_high_latency_even_with_low_cpu(), test_bm25_ranks_autoscaling_section_first(), test_hybrid_search_returns_dense_and_bm25_scores(), test_iac_graph_slices_10_resource_terraform_and_reduces_tokens() (+9 more)

### Community 11 - "package.json"
Cohesion: 0.07
Nodes (30): nextConfig, dependencies, next@16.1.6, react-dom@19.0.0, devDependencies, tailwindcss@^4, @tailwindcss/postcss@^4, @types/node@^22 (+22 more)

### Community 12 - "demo-app"
Cohesion: 0.06
Nodes (30): context, build, cpus, deploy, labels, mem_limit, networks, restart (+22 more)

### Community 13 - "iac_graph.py"
Cohesion: 0.13
Nodes (11): estimate_tokens(), IaCBlock, is_terraform_file(), locate_fault_nodes(), parse_compose_blocks(), parse_terraform_blocks(), slice_iac_by_graph(), stitch_repaired_slice() (+3 more)

### Community 14 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 15 - "rules"
Cohesion: 0.17
Nodes (11): description, summary, groups, name, rules, severity, alert, annotations (+3 more)

### Community 16 - "scrape_configs"
Cohesion: 0.20
Nodes (9): global, evaluation_interval, scrape_interval, rule_files, scrape_configs, honor_labels, job_name, static_configs (+1 more)

### Community 17 - "datasources"
Cohesion: 0.22
Nodes (8): apiVersion, datasources, access, isDefault, name, type, uid, url

### Community 18 - "providers"
Cohesion: 0.25
Nodes (7): apiVersion, path, providers, folder, name, options, type

## Knowledge Gaps
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `gatekeeper_node()` connect `main.py` to `executor.py`, `api_server.py`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
- **Are the 9 inferred relationships involving `PipelineState` (e.g. with `engineer_node()` and `explainer_node()`) actually correct?**
  _`PipelineState` has 9 INFERRED edges - model-reasoned connections that need verification._
- **Should `Tectonic: Autonomous Infrastructure-as-Code (IaC) Auto-Remediation Engine` be split into smaller, more focused modules?**
  _Cohesion score 0.05555555555555555 - nodes in this community are weakly interconnected._
- **Why does `slice_iac_by_graph()` connect `iac_graph.py` to `main.py`, `test_v2_stack.py`, `api_server.py`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `query_llm()` (e.g. with `Layout` and `Models`) actually correct?**
  _`query_llm()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **Should `main.py` be split into smaller, more focused modules?**
  _Cohesion score 0.05126582278481013 - nodes in this community are weakly interconnected._
- **Should `autoscaler.py` be split into smaller, more focused modules?**
  _Cohesion score 0.0661189358372457 - nodes in this community are weakly interconnected._