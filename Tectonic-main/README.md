# Tectonic — Autonomous IaC Remediation and AIOps Platform

Tectonic is a closed-loop infrastructure repair platform. It detects failed Docker Compose or Terraform validation, classifies the incident, retrieves relevant infrastructure rules, asks an LLM for a focused repair, verifies the result in an ephemeral Docker sandbox, explains the root cause, and delivers the verified change through GitHub/GitOps.

> Tectonic proposes and validates IaC changes. It does not automatically run Terraform against AWS. A human reviews and merges the generated pull request before deployment.

## Interview summary

> Tectonic is an agentic, retrieval-augmented IaC auto-remediation system. A failed Compose or Terraform check becomes a typed LangGraph state. An Observer records the incident, a Gatekeeper blocks irrelevant or unsafe inputs, the Engineer uses hybrid retrieval and dependency-graph slicing to generate a focused patch, and an ephemeral sandbox runs real Compose/Terraform tooling against it. Failed validation is fed back into a bounded retry loop. Only a sandbox-approved patch reaches the Explainer and GitHub PR stages. Prometheus, Grafana, Nagios and Telegram provide operational feedback.

## Architecture

~~~text
Commit / GitHub Actions / dashboard / Nagios
                    |
                    v
             FastAPI or CLI entry point
                    |
                    v
            LangGraph PipelineState
                    |
       +------------+-------------+
       |                          |
       v                          v
 Observer -> Gatekeeper     Prometheus metrics
              |
       valid IaC incident?
          /          \
        no            yes
        |              |
      stop     RAG + graph slicing
                       |
                       v
                 Engineer LLM
                       |
                       v
             Ephemeral validation
                 /          \
              FAIL        SUCCESS
               |             |
        retry Engineer   Explainer/XAI
                             |
                             v
                 diff + PR + notification
~~~

## Components

| Area | Implementation | Responsibility |
|---|---|---|
| Orchestration | LangGraph, main.py | Typed state machine, branching, retries |
| State | state.py | Incident, code, model, sandbox and explanation fields |
| Observer | agents/observer.py | Captures target file and compiler log |
| Gatekeeper | agents/gatekeeper.py + Pydantic | Scope validation and early rejection |
| Engineer | agents/engineer.py | Retrieval, context slicing and code synthesis |
| RAG | vector_db/hybrid_rag.py | Chroma dense search + BM25 lexical search |
| Graph slicing | agents/iac_graph.py | Finds failed block/service and nearby dependencies |
| Sandbox | sandbox/executor.py | Real Compose/Terraform checks in disposable containers |
| Explainer | agents/explainer.py | Root-cause and verification report |
| GitOps | agents/gitops.py, CLI, Actions | Diff, branch, commit and PR generation |
| API | api_server.py | HTTP/SSE bridge for UI and operations |
| UI | dashboard.py, pages/, frontend/ | Repair, RAG, CI/CD and operations views |
| Scaling | scaling/autoscaler.py | CPU, memory and latency-driven Docker scaling |
| Monitoring | Prometheus, Grafana, Nagios | Metrics, dashboards, checks and recovery |
| Notifications | notifier/ | Telegram alerts and on-call actions |

## End-to-end remediation flow

### 1. Observer
The Observer accepts an error log and target manifest from the CLI, UI, API or CI workflow. It preserves supplied incident data and supplies a demo incident when running without input.

### 2. Gatekeeper and guardrails
The Gatekeeper runs before retrieval and generation:

1. A deterministic fast path accepts known IaC/error indicators and rejects obvious conversation, such as “tell me a joke”, without an LLM call.
2. Ambiguous input is classified by the selected model and parsed into the Pydantic ScopeValidation schema.
3. Invalid JSON, invalid schema output or out-of-scope input is rejected closed.

This is both a security boundary and a cost optimization.

### 3. Engineer
The Engineer receives the target filename and IaC type, compiler log, retrieved rules, only the relevant code slice, and the previous rejected candidate on retries. It is instructed to return raw code only. Markdown fences are removed before validation.

### 4. Sandbox
Candidates are verified before GitOps delivery:

- Compose: docker-compose config -q inside docker/compose:1.29.2.
- Terraform: terraform fmt -check inside hashicorp/terraform:latest, followed by deterministic semantic checks for important constraints such as list(string) and Auto Scaling bounds.

Containers are disposable, so candidate code is tested without applying infrastructure on the host.

### 5. Bounded feedback loop
On failure, sandbox logs become the next error_logs value. The Engineer sees the rejected patch and gets a new attempt. MAX_RETRIES = 3 prevents runaway loops. Success goes to the Explainer; exhaustion stops safely and is recorded as failed.

### 6. XAI and GitOps
The Explainer compares original and approved code and produces root-cause analysis, parser/compiler mechanics, and remediation/verification impact. The CLI writes tectonic_summary.json and tectonic_pr_body.md. GitHub Actions creates a tectonic/auto-heal-* branch, commits the patch, opens a PR and notifies Telegram.

## Token-saving technique: selective context, not full-manifest prompting

This is a key interview topic. Tectonic does not blindly send the entire repository or every manifest line to the LLM.

### A. Gate before generation
Obvious non-IaC input is rejected locally, avoiding retrieval and generation calls.

### B. Top-k retrieval
The Engineer queries the knowledge base using the filename and error text and sends only the top retrieved rule chunks. The current Engineer uses top_k=3, not the entire documentation corpus.

### C. IaC dependency-graph slicing
agents/iac_graph.py parses Terraform blocks or Compose services, scores likely fault nodes using line numbers, resource names and attribute hints, then selects the failing node plus nearby dependencies with max_hops=1.

If aws_autoscaling_group.web_asg is broken, the model can receive that block and its referenced launch template instead of unrelated VPC, S3 and security-group blocks. stitch_repaired_slice() puts the repaired block back into the untouched original file.

This is structure-aware context compression or retrieval- and graph-grounded prompting. It improves latency, cost, attention and preservation of unrelated resources. It is not fine-tuning or model-weight compression: the model still runs, but receives a smaller relevant context.

### D. Retry-local feedback
A retry adds the rejected candidate and its new sandbox error instead of accumulating an unlimited conversation history.

### E. Validation remains authoritative
Context reduction improves generation; the upstream parser/compiler and sandbox decide whether the result is acceptable.

## RAG implementation

The rule documents are docs/docker_compose_syntax.txt and docs/terraform_syntax_rules.txt. load_doc_chunks() reads .txt and .md files and splits them at Markdown level-two headings. Each chunk stores a stable ID, source, IaC type, title and content.

ChromaDB persists the iac_docs_hybrid collection under vector_db/chroma_storage. Chroma performs local embedding and cosine-similarity search, so the active hybrid path does not require a cloud embedding API.

The project implements Okapi BM25 directly: tokenize queries and chunks, compute document frequency and IDF, apply term-frequency saturation and length normalization, and rank exact names such as cidr_blocks, min_size and vpc_zone_identifier.

For strategy=hybrid, dense and BM25 rankings are combined with Reciprocal Rank Fusion using rrf_k=60. The API also exposes hybrid, dense and bm25 strategies.

There is an older vector_db/build_db.py path that builds an Ollama-embedding collection. The active remediation path is vector_db/hybrid_rag.py; these are separate implementations.

## Model routing

utils.py provides query_llm() and query_chat_llm() so the application is provider-neutral.

| Prefix | Route | Use case |
|---|---|---|
| ollama: | Local Ollama HTTP API | Private/offline inference |
| groq: | Groq OpenAI-compatible API | Fast cloud remediation |
| nvidia: | NVIDIA NIM API | Enterprise alternative/fallback |
| freellmapi: | Local/bridged OpenAI-compatible service | Optional local gateway |

Examples: ollama:qwen2.5-coder:3b, groq:qwen/qwen3.8-27b, groq:openai/gpt-oss-120b, and nvidia:meta/llama-3.2-11b-vision-instruct.

GitHub Actions uses Groq because hosted runners cannot reach a developer's local Ollama service. Ollama is optional when GROQ_API_KEY is configured. Groq retries once on HTTP 429 and can fall back to NVIDIA if configured. Provider calls record request count, status and latency in Prometheus.

## API and frontend

Important routes:

| Route | Purpose |
|---|---|
| GET /api/health | API and Docker availability |
| GET /api/presets | Demo incidents |
| GET /api/eval | Evaluation data |
| POST /api/rag/query | Dense/BM25/hybrid retrieval |
| POST /api/rag/chat | Guarded RAG assistant |
| POST /api/remediate/stream | Remediation with Server-Sent Events |
| POST /api/graph/analyze | Graph and token-slicing analysis |
| POST /api/ops/nagios-event | Nagios event webhook |

The Next.js frontend is in frontend/. RepairStudio submits repairs, RagStudio inspects retrieval, EvaluationStudio shows scenarios, IacDependencyGraph shows relationships/slicing, and LiveOpsStudio shows Docker/autoscaler/telemetry state. The Streamlit console remains available through dashboard.py and pages/.

## Autoscaling

scaling/autoscaler.py watches Docker containers labelled for demo-app. It computes raw CPU from cgroup deltas, quota-normalized CPU, memory usage, and Nginx load-balancer latency from /health.

It scales up when CPU or latency crosses a threshold. It scales down only after three consecutive low-load ticks. A cooldown prevents oscillation. Bounds are clamped and the policy is persisted in scaling/policy.json.

Events use Compose --scale, are pushed to Prometheus Pushgateway, written to scaling/autoscaler_state.json, and optionally sent to Telegram.

## Observability and self-healing operations

metrics.py records fixed/failed/rejected outcomes, remediation attempts, per-agent duration, LLM request count/status/duration, sandbox count/duration, and autoscaler replicas/CPU/memory/latency.

Nagios checks the demo load balancer on 8085, autoscaler telemetry in Pushgateway, FastAPI on 8001, Prometheus on 9090, Grafana on the internal network, and Pushgateway health. The plugin uses 0=OK, 1=WARNING, 2=CRITICAL, 3=UNKNOWN. A CRITICAL/HARD event calls tectonic_event_handler.sh, which posts to /api/ops/nagios-event.

Telegram notifies on-call users about autoscaling and CI events and can expose event actions such as inspect, fix and merge, depending on the payload and GitHub integration. Tokens and chat IDs belong only in .env or GitHub Secrets.

## GitHub Actions

.github/workflows/tectonic-remediate.yml runs on pushes to main, test/* and feature/*, pull requests to main, and manual dispatch.

Flow: checkout; install Python and Terraform; validate Compose/Terraform; on failure run cli_remediate.py with Groq; create a tectonic/auto-heal-* branch; commit and push; create a PR with diff and XAI report; notify Telegram; let a maintainer approve checks and merge.

Required setup: Actions enabled; workflow permissions set to Read and write; Allow GitHub Actions to create and approve pull requests enabled; secrets GROQ_API_KEY, TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; optional NVIDIA_API_KEY.

A failed original run followed by a green PR check is expected: the first run detected the broken commit and generated the repair; the repaired branch is independently checked before merge.

## Docker services

docker-compose.local.yml: tectonic-api exposes FastAPI on 8000/8001 and tectonic-worker runs the autoscaler and Telegram bot.

monitoring/docker-compose.yml: Prometheus 9090, Pushgateway 9091, Grafana 3009, Nagios 8080, Next.js frontend 3000, and optional FreeLLMAPI bridge 31416.

scaling/docker-compose.yml: demo application and Nginx load balancer on 8085, with labels for replica discovery.

The root docker-compose.yml is a sample IaC artifact and may be intentionally corrupted in tests. It is not the monitoring Compose file.

## Local setup

Prerequisites: Windows with Docker Desktop, Python 3.10+, Git, Node.js/npm for frontend development, and Ollama only if using local inference.

From D:\Tectonic-main\Tectonic-main:

~~~powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
~~~

Create .env with rotated credentials:

~~~dotenv
GROQ_API_KEY=replace_with_rotated_key
NVIDIA_API_KEY=optional_rotated_key
TELEGRAM_BOT_TOKEN=replace_with_rotated_token
TELEGRAM_CHAT_ID=replace_with_chat_id
GRAFANA_ADMIN_PASSWORD=choose_a_password
NAGIOS_ADMIN_PASSWORD=choose_a_password
~~~

Previously exposed keys/tokens must be revoked. Never commit .env, .venv, Chroma runtime data or generated secrets.

Start the stack:

~~~powershell
cd D:\Tectonic-main\Tectonic-main
docker compose -p tectonic-scaling -f scaling/docker-compose.yml up -d
docker compose -f monitoring/docker-compose.yml up -d
docker compose -f docker-compose.local.yml up -d
docker compose -f docker-compose.local.yml ps
docker compose -f monitoring/docker-compose.yml ps
Invoke-WebRequest http://localhost:8001/api/health -UseBasicParsing
~~~

Open frontend at localhost:3000, API docs at localhost:8001/docs, Grafana at localhost:3009, Prometheus at localhost:9090, Nagios at localhost:8080/nagios/, and demo health at localhost:8085/health. Expected API health includes status=ok and docker_available=true.

Run CLI remediation:

~~~powershell
python cli_remediate.py --file docker-compose.yml --error-log "yaml: line 3: did not find expected ',' or ']'" --model "groq:qwen/qwen3.8-27b"
~~~

For local Ollama: ollama pull qwen2.5-coder:3b, then select ollama:qwen2.5-coder:3b.

Run tests:

~~~powershell
python -m pytest -q -p no:cacheprovider --basetemp D:\Tectonic-main\pytest-tmp
~~~

Tests cover guardrails, Terraform semantics, autoscaler policy, RAG ranking, API/SSE endpoints, graph slicing/stitching, metrics and notifier behavior.

## Example repairs

Compose port mapping:

~~~yaml
ports:
  - "5432:5432"
~~~

Terraform collection type:

~~~hcl
cidr_blocks = ["0.0.0.0/0"]
~~~

Terraform Auto Scaling must satisfy min_size <= desired_capacity <= max_size. The semantic validator also requires vpc_zone_identifier to be a list of subnet IDs.

## Design choices and trade-offs

LangGraph makes state, branching and retries explicit and testable. Hybrid RAG combines semantic similarity with exact IaC identifier matching. Real sandboxes provide executable evidence, at the cost of Docker dependency and startup time. Human review remains the authorization boundary because infrastructure can affect security, networking and cost.

Current limitations: no automatic terraform apply to AWS; no complete provider-backed validation for every resource without provider initialization; no production-grade multi-tenant authentication; Docker socket access is privileged; model fine-tuning from accepted PRs is not implemented.

## Security

- Store Groq, NVIDIA, Telegram and GitHub credentials only in environment variables or GitHub Secrets.
- Rotate anything pasted into chat, screenshots, logs or commits.
- Review generated PRs before merge and use minimum Actions permissions.
- Treat Docker socket access as highly privileged.
- Do not place production secrets in manifests or prompts.

## Interview questions and answers

### How do you prevent hallucinated infrastructure fixes?
Rules ground the prompt, graph slicing narrows context, the model must return code, and real Compose/Terraform tools validate it in an ephemeral sandbox. The LLM is not the acceptance authority.

### How does the retry loop work?
Sandbox logs replace the incident context and route back to Engineer. The retry count is capped at three. Success routes to Explainer; exhaustion ends safely.

### How do you reduce tokens?
Fast-path guardrails avoid irrelevant calls, RAG sends top-k rules, graph slicing sends only the faulty block plus one-hop dependencies, and retries carry focused error feedback instead of an unlimited transcript.

### Why BM25 plus embeddings?
IaC contains exact names such as vpc_zone_identifier, where lexical search is strong. Embeddings help when error wording differs from documentation.

### What if Groq is unavailable?
Use Ollama locally. NVIDIA can be configured as a fallback. GitHub Actions uses cloud inference because a hosted runner cannot access local Ollama.

### Validation versus deployment?
Validation checks candidate code in a disposable environment. Deployment applies infrastructure or runs production services. Tectonic validates and creates a reviewed Git change; it does not silently apply AWS infrastructure.

### What would you improve?
Add provider-backed Terraform validation, stronger worker isolation, signed commits, structured patch schemas, OpenTelemetry traces, policy-as-code, canary checks and larger retrieval/repair evaluations.

## Repository map

~~~text
Tectonic-main/
├── agents/                   LangGraph nodes and graph slicer
├── vector_db/                ChromaDB + BM25 hybrid RAG
├── sandbox/                  Disposable validators
├── notifier/                 Telegram integration
├── scaling/                  Demo app, Nginx and autoscaler
├── monitoring/               Prometheus, Grafana and Nagios
├── frontend/                 Next.js operations UI
├── pages/                    Streamlit RAG and CI/CD pages
├── docs/                     IaC rule documents
├── tests/                    Automated tests
├── api_server.py             FastAPI control plane
├── main.py                   LangGraph pipeline
├── cli_remediate.py          Headless entry point
├── metrics.py                Prometheus instrumentation
├── docker-compose.local.yml  API + worker containers
└── .github/workflows/        GitHub Actions self-healing workflow
~~~

## Project status

This repository is an engineering/demo platform for autonomous IaC remediation and AIOps workflows. Before production use, review provider validation, credential handling, branch protection, Docker isolation, authentication and deployment approval policies.
