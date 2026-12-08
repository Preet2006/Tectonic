export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001";

export const AVAILABLE_MODELS = [
  { id: "groq:qwen/qwen3.8-27b", label: "Groq Qwen 3.8 27B" },
  { id: "freellmapi:auto", label: "FreeLLMAPI (auto router)" },
  { id: "groq:openai/gpt-oss-120b", label: "Groq • gpt-oss-120b" },
  { id: "groq:llama-3.3-70b-versatile", label: "Groq • llama-3.3-70b" },
  { id: "ollama:qwen2.5-coder:3b", label: "Ollama • qwen2.5-coder:3b" },
];

export interface PresetItem {
  id: string;
  title: string;
  target_file: string;
  category: string;
  error_logs: string;
  code: string;
}

export interface TerminalLine {
  text: string;
  color: string;
}

export interface GraphNodeInfo {
  id: string;
  label: string;
  kind: string;
  role: "fault" | "neighbor" | "pruned";
  lines: string;
  tokens: number;
  code?: string;
}

export interface GraphSliceMetrics {
  iac_type: string;
  slicing_applied: boolean;
  reason: string;
  total_nodes: number;
  kept_nodes: number;
  pruned_nodes: number;
  fault_nodes: string[];
  selected_nodes: string[];
  nodes: GraphNodeInfo[];
  edges: Array<{ source: string; target: string; relation: string }>;
  full_tokens: number;
  sliced_tokens: number;
  tokens_saved: number;
  reduction_pct: number;
}

export interface RemediateResponse {
  duration_ms: number;
  target_file: string;
  model_choice: string;
  is_valid_scope: boolean;
  rejection_reason: string;
  sandbox_status: string;
  sandbox_logs: string;
  retry_count: number;
  fixed_code: string;
  diff: string;
  explanation: string;
  sandbox_image?: string;
  terminal_lines?: TerminalLine[];
  graph_metrics?: GraphSliceMetrics;
}

export interface ContainerMetric {
  id: string;
  hostname: string;
  name: string;
  status: string;
  raw_cpu_pct: number;
  quota_cpu_pct: number;
  cpu_limit_cores: number;
  memory_mb: number;
  memory_limit_mb: number;
}

export interface NagiosService {
  host: string;
  service: string;
  state: string;
  plugin_output: string;
  last_check: number;
  event_handler_enabled: boolean;
}

export interface OpsStatus {
  timestamp: string;
  docker_available: boolean;
  lb_health: { ok: boolean; status_code: number; latency_ms: number; error?: string };
  active_replicas: number;
  avg_raw_cpu_pct: number;
  avg_quota_cpu_pct: number;
  avg_memory_mb: number;
  containers: ContainerMetric[];
  autoscaler: {
    running: boolean;
    updated_at: string | null;
    min_replicas: number;
    max_replicas: number;
    scale_up_threshold_pct: number;
    scale_down_threshold_pct: number;
    scale_up_latency_ms?: number;
    cooldown_s?: number;
    cooldown_remaining_s: number;
    lb_latency_ms?: number;
    events: Array<{
      timestamp: string;
      action: string;
      from_replicas: number;
      to_replicas: number;
      avg_quota_cpu_pct: number;
      avg_raw_cpu_pct: number;
      latency_ms?: number;
      reason: string;
    }>;
  };
  docker_events?: Array<{
    timestamp: string;
    action: string;
    container_id: string;
    name: string;
    image: string;
  }>;
  nagios: {
    reachable: boolean;
    gui_url: string;
    services: NagiosService[];
  };
  nagios_events: Array<{
    timestamp: string;
    service: string;
    state: string;
    action: string;
    detail: string;
  }>;
  load_burst: {
    running: boolean;
    started_at: string | null;
    duration_s: number;
    total_requests: number;
    successful_requests: number;
    errors: number;
    container_distribution: Record<string, number>;
    avg_latency_ms: number;
    recent_traces: Array<{
      served_by: string;
      compute_ms: number;
      wall_ms: number;
      timestamp: number;
    }>;
  };
}

export interface RuntimeOpsTest {
  id: string;
  category: string;
  name: string;
  status: string;
  metric: string;
  evidence: string;
}

export interface EvalDataset {
  metadata: {
    project: string;
    model: string;
    sandbox_images: string[];
    unit_tests: { total: number; passed: number; duration_s: number };
    rag_chunks: number;
    generated_at: string;
  };
  executive_kpis: Array<{ label: string; value: string; delta: string; tone: string }>;
  gatekeeper_ablation: {
    runs: number;
    prompts: number;
    variants: Array<{
      name: string;
      accuracy_pct: number;
      accuracy_sd: number;
      f1_pct: number;
      false_positives: number;
      false_negatives: number;
      mean_latency_ms: number;
      latency_sd_ms: number;
      llm_calls_per_20: number;
      notes: string;
    }>;
  };
  docker_ablation: {
    runs: number;
    manifests: number;
    scenarios: Array<{ id: string; name: string; iac: string; fault: string }>;
    variants: Array<{
      name: string;
      pass_mean: number;
      pass_sd: number;
      att_mean: number;
      mttr_mean: number;
      mttr_sd: number;
      verified: boolean;
    }>;
  };
  cicd_telemetry: {
    total_workflow_runs: number;
    compose_auto_pr_runs: number;
    compose_auto_pr_mttr_mean_s: number;
    compose_auto_pr_mttr_sd_s: number;
    prs_opened: number;
    prs_merged_to_green: number;
    telegram_auth_enforced: boolean;
    highlights: string[];
  };
  runtime_ops_tests: RuntimeOpsTest[];
  graph_slicer_ablation?: {
    summary: string;
    avg_multi_resource_reduction_pct: number;
    peak_reduction_pct: number;
    benchmarks: Array<{
      name: string;
      file: string;
      iac: string;
      total_nodes: number;
      kept_nodes: number;
      pruned_nodes: number;
      fault_node: string;
      full_tokens: number;
      sliced_tokens: number;
      tokens_saved: number;
      reduction_pct: number;
      stitch_intact: boolean;
    }>;
  };
}

export const OFFLINE_EVAL_DATA: EvalDataset = {
  metadata: {
    project: "Tectonic: Closed-Loop Infrastructure Code Repair",
    model: "groq:openai/gpt-oss-120b + freellmapi:auto",
    sandbox_images: ["docker/compose:1.29.2", "hashicorp/terraform:latest"],
    unit_tests: { total: 15, passed: 15, duration_s: 0.85 },
    rag_chunks: 23,
    generated_at: "2026-11-27",
  },
  executive_kpis: [
    { label: "Gatekeeper Accuracy", value: "100.0%", delta: "0 false positives (3 runs)", tone: "success" },
    { label: "Latency Reduction", value: "-37.7%", delta: "794ms vs 1276ms LLM-only", tone: "accent" },
    { label: "API Call Savings", value: "-60.0%", delta: "Fast-path deterministic filter", tone: "info" },
    { label: "Sandbox Repair Rate", value: "100.0%", delta: "4.03 ± 0.28s MTTR (3 runs)", tone: "success" },
    { label: "Auto-Scaling Proof", value: "1 → 3 → 1", delta: "3 Container IDs via Nginx LB", tone: "info" },
    { label: "Automated Test Suite", value: "15 / 15", delta: "100% pass in 0.85s", tone: "success" },
  ],
  gatekeeper_ablation: {
    runs: 3,
    prompts: 20,
    variants: [
      {
        name: "Fast-Path Heuristics Only",
        accuracy_pct: 85.0,
        accuracy_sd: 0.0,
        f1_pct: 87.0,
        false_positives: 0,
        false_negatives: 3,
        mean_latency_ms: 0.08,
        latency_sd_ms: 0.01,
        llm_calls_per_20: 0,
        notes: "Zero latency, misses subtle/ambiguous IaC error descriptions without explicit keywords.",
      },
      {
        name: "LLM-Only Pydantic Guardrail",
        accuracy_pct: 100.0,
        accuracy_sd: 0.0,
        f1_pct: 100.0,
        false_positives: 0,
        false_negatives: 0,
        mean_latency_ms: 1275.57,
        latency_sd_ms: 592.69,
        llm_calls_per_20: 20,
        notes: "Perfect classification accuracy, high variance and 100% API token spend.",
      },
      {
        name: "Hybrid Gatekeeper (Tectonic)",
        accuracy_pct: 100.0,
        accuracy_sd: 0.0,
        f1_pct: 100.0,
        false_positives: 0,
        false_negatives: 0,
        mean_latency_ms: 794.25,
        latency_sd_ms: 73.1,
        llm_calls_per_20: 8,
        notes: "Matches LLM-only accuracy at 100% while cutting latency by 37.7% and API calls by 60%.",
      },
    ],
  },
  docker_ablation: {
    runs: 3,
    manifests: 4,
    scenarios: [
      { id: "1", name: "Compose Scalar Port & Indentation", iac: "docker-compose.yml", fault: "Scalar port mapping + YAML block misalignment" },
      { id: "2", name: "Compose Malformed Mapping & Volume", iac: "docker-compose.yml", fault: "Invalid YAML mapping keys & missing quotes" },
      { id: "3", name: "Terraform Unclosed Resource Block", iac: "main.tf", fault: "Missing closing brace in HCL resource block" },
      { id: "4", name: "Terraform Scalar CIDR Attribute", iac: "main.tf", fault: "cidr_blocks passed as string instead of list(string)" },
    ],
    variants: [
      { name: "Static Linter Baseline", pass_mean: 0.0, pass_sd: 0.0, att_mean: 0.0, mttr_mean: 0.82, mttr_sd: 0.03, verified: true },
      { name: "Blind Single-Shot LLM (No RAG, No Retry)", pass_mean: 100.0, pass_sd: 0.0, att_mean: 1.0, mttr_mean: 1.44, mttr_sd: 0.11, verified: false },
      { name: "Tectonic w/o Retry Feedback (R_max=1)", pass_mean: 100.0, pass_sd: 0.0, att_mean: 1.0, mttr_mean: 4.12, mttr_sd: 0.6, verified: true },
      { name: "Tectonic w/o RAG Grounding", pass_mean: 100.0, pass_sd: 0.0, att_mean: 1.0, mttr_mean: 3.25, mttr_sd: 0.35, verified: true },
      { name: "Full Tectonic (RAG + Retry Loop, R_max=3)", pass_mean: 100.0, pass_sd: 0.0, att_mean: 1.0, mttr_mean: 4.03, mttr_sd: 0.28, verified: true },
    ],
  },
  cicd_telemetry: {
    total_workflow_runs: 26,
    compose_auto_pr_runs: 7,
    compose_auto_pr_mttr_mean_s: 11.57,
    compose_auto_pr_mttr_sd_s: 2.3,
    prs_opened: 9,
    prs_merged_to_green: 3,
    telegram_auth_enforced: true,
    highlights: [
      "7 live GitHub Actions Compose self-healing runs opened validated PRs in 11.57 ± 2.30s.",
      "3 auto-remediation pull requests were approved via two-way Telegram callbacks and merged to restore green CI.",
      "Chat-ID authorization strictly rejected unauthorized callback attempts in unit verification.",
    ],
  },
  runtime_ops_tests: [
    {
      id: "OPS-01",
      category: "Horizontal Auto-Scaling",
      name: "Real Cgroup CPU Saturation & 1 → 3 → 1 Scale Cycle",
      status: "PASSED",
      metric: "100.0% quota CPU → 3 replicas",
      evidence:
        "15s concurrent SHA-256 burst against Nginx :8085 triggered docker compose --scale demo-app=3; Nginx dynamic DNS split 154 real requests across 3 distinct Container IDs (e3a9f317492e: 73, 8d615b721a96: 45, 8372953f4d77: 36), then cooled down 3 → 1.",
    },
    {
      id: "OPS-02",
      category: "Nagios Core Monitoring",
      name: "Active 15s Service Probes & Custom Auto-Scaler Plugin",
      status: "PASSED",
      metric: "6 / 6 services OK",
      evidence:
        "Nagios Core (:8080) verified active HTTP checks for Demo-App LB (:8085), Tectonic API (:8001), Prometheus (:9090), Grafana (:3009), Pushgateway (:9091), and custom check_tectonic_autoscaler.py with perfdata + Event Handler enabled.",
    },
    {
      id: "OPS-03",
      category: "Auto-Scaling IaC Semantics",
      name: "Terraform aws_autoscaling_group Bounds & Subnet List Guard",
      status: "PASSED",
      metric: "15 / 15 pytest (0.85s)",
      evidence:
        "test_terraform_semantics_checks_autoscaling_bounds_and_vpc_zone verified rejection of min_size=5 > max_size=2 and scalar vpc_zone_identifier strings while accepting valid bounded ASG blocks.",
    },
    {
      id: "OPS-04",
      category: "Control Plane Latency",
      name: "Live Telemetry Snapshot Polling Optimization",
      status: "PASSED",
      metric: "6000ms → 19.4ms (-99.7%)",
      evidence:
        "Replaced sequential blocking container.stats() polling in /api/ops/status with fresh autoscaler_state.json reads and parallel ThreadPoolExecutor sampling.",
    },
    {
      id: "OPS-05",
      category: "RAG Guardrail Verification",
      name: "LangGraph Hybrid Gatekeeper Toggle in RAG Assistant",
      status: "PASSED",
      metric: "0 false positives",
      evidence:
        "With Guardrail ON, off-topic/non-IaC prompts are blocked by gatekeeper_node; IaC manifests and Compose/Terraform/ASG queries retrieve grounded chunks from docs/.",
    },
    {
      id: "OPS-08",
      category: "IaC Dependency Graph Slicer",
      name: "1-Hop Resource Graph Slicing & Patch Stitching Token Reduction",
      status: "PASSED",
      metric: "-71.3% TF / -43.9% Compose",
      evidence:
        "Parsed 10-resource Terraform AWS stack into directed graph, pruned 8 unrelated resources (345 → 99 tokens, -71.3%), and sliced 6-service Compose stack (157 → 88 tokens, -43.9%) while stitching patched blocks cleanly back with 0 collateral edits.",
    },
  ],
  graph_slicer_ablation: {
    summary:
      "Directed 1-hop IaC resource dependency slicing eliminates unrelated blocks from Engineer LLM prompts and stitches verified fixes back verbatim.",
    avg_multi_resource_reduction_pct: 57.6,
    peak_reduction_pct: 71.3,
    benchmarks: [
      {
        name: "10-Resource AWS VPC + ASG Production Stack",
        file: "production_stack.tf",
        iac: "Terraform HCL",
        total_nodes: 10,
        kept_nodes: 2,
        pruned_nodes: 8,
        fault_node: "aws_autoscaling_group.web_asg",
        full_tokens: 345,
        sliced_tokens: 99,
        tokens_saved: 246,
        reduction_pct: 71.3,
        stitch_intact: true,
      },
      {
        name: "6-Service Microservices Compose Stack",
        file: "docker-compose.yml",
        iac: "Docker Compose",
        total_nodes: 6,
        kept_nodes: 3,
        pruned_nodes: 3,
        fault_node: "service.demo-app",
        full_tokens: 157,
        sliced_tokens: 88,
        tokens_saved: 69,
        reduction_pct: 43.9,
        stitch_intact: true,
      },
      {
        name: "Single-Resource Security Group (Auto-Bypass)",
        file: "main.tf",
        iac: "Terraform HCL",
        total_nodes: 1,
        kept_nodes: 1,
        pruned_nodes: 0,
        fault_node: "aws_security_group.web_sg",
        full_tokens: 54,
        sliced_tokens: 54,
        tokens_saved: 0,
        reduction_pct: 0.0,
        stitch_intact: true,
      },
    ],
  },
};

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}
