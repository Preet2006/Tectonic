"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Container,
  FileJson,
  GitBranch,
  Network,
  Shield,
  Trophy,
  X,
} from "lucide-react";
import {
  apiFetch,
  OFFLINE_EVAL_DATA,
  type EvalDataset,
  type GraphSliceMetrics,
  type PresetItem,
} from "@/lib/api";
import { IacDependencyGraph } from "./IacDependencyGraph";

const TABS = [
  { id: 0, label: "Overview", sub: "Executive Summary", icon: Trophy },
  { id: 1, label: "Gatekeeper (RQ1)", sub: "3-Run × 20 Prompts", icon: Shield },
  { id: 2, label: "Sandbox Matrix (RQ2)", sub: "3-Run × 4 Manifests", icon: Container },
  { id: 5, label: "IaC Graph Ablation", sub: "1-Hop Token Reduction", icon: Network },
  { id: 3, label: "Live CI/CD", sub: "26 GitHub Actions Runs", icon: GitBranch },
  { id: 4, label: "Runtime Ops Tests", sub: "Auto-Scaling, Nagios & Guardrails", icon: Activity },
];

export function EvaluationStudio() {
  const [data, setData] = useState<EvalDataset>(OFFLINE_EVAL_DATA);
  const [activeTab, setActiveTab] = useState(0);
  const [jsonOpen, setJsonOpen] = useState(false);

  // Interactive graph demo inside Tab 5 (IaC Graph Ablation)
  const [demoPresets, setDemoPresets] = useState<PresetItem[]>([]);
  const [graphPresetId, setGraphPresetId] = useState<string>("terraform_prod_vpc_asg");
  const [evalGraph, setEvalGraph] = useState<GraphSliceMetrics | null>(null);
  const [evalHops, setEvalHops] = useState<number>(1);

  useEffect(() => {
    apiFetch<EvalDataset>("/api/eval")
      .then((res) => setData(res))
      .catch(() => setData(OFFLINE_EVAL_DATA));
    apiFetch<{ presets: PresetItem[] }>("/api/presets")
      .then((res) => {
        const multi = res.presets.filter(
          (p) => p.id === "terraform_prod_vpc_asg" || p.id === "compose_microservices_stack"
        );
        setDemoPresets(multi);
        if (multi.length > 0) {
          loadEvalGraph(multi[0], 1);
        }
      })
      .catch(() => {});
  }, []);

  function loadEvalGraph(p: PresetItem, hops: number) {
    setGraphPresetId(p.id);
    setEvalHops(hops);
    apiFetch<GraphSliceMetrics>("/api/graph/analyze", {
      method: "POST",
      body: JSON.stringify({
        code: p.code,
        error_logs: p.error_logs,
        target_file: p.target_file,
        max_hops: hops,
      }),
    })
      .then((gm) => setEvalGraph(gm))
      .catch(() => {});
  }

  const toneColor: Record<string, string> = {
    success: "text-success-fg",
    accent: "text-accent-fg",
    info: "text-info",
    ai: "text-ai",
    warning: "text-warning-fg",
  };

  return (
    <div className="space-y-6">
      {/* Archon-style Evaluation Sub-Header */}
      <div className="rounded-panel border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-line-subtle">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-panel bg-accent/15 border border-accent/30 flex items-center justify-center text-accent-fg">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-fg-strong font-mono tracking-tight">
                  Tectonic Evaluation &amp; Verification Dashboard
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-success/15 text-success-fg border border-success/30 font-semibold">
                  VERIFIED SNAPSHOT
                </span>
              </div>
              <p className="text-xs font-mono text-fg-subtle">
                {data.metadata.model} • {data.metadata.sandbox_images.join(" + ")} •{" "}
                {data.metadata.unit_tests.passed}/{data.metadata.unit_tests.total} Unit Tests
              </p>
            </div>
          </div>

          <button
            onClick={() => setJsonOpen(true)}
            className="px-3.5 py-1.5 rounded-control bg-overlay hover:bg-selected text-accent-fg border border-line-strong text-xs font-mono font-semibold transition flex items-center gap-2 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>View Raw JSON</span>
          </button>
        </div>

        {/* Stepper Tabs */}
        <div className="px-5 py-2.5 flex flex-wrap items-center gap-2 bg-canvas/40">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                title={t.sub}
                className={`px-3 py-1.5 rounded-control text-xs font-mono transition flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? "bg-selected text-accent-fg border border-accent/40 font-bold"
                    : "bg-raised text-fg-muted hover:text-fg-soft hover:bg-overlay border border-line"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 0: Executive Overview */}
      {activeTab === 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.executive_kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-panel border border-line bg-surface p-4 flex flex-col justify-between"
              >
                <span className="text-xs font-mono text-fg-muted">{kpi.label}</span>
                <div className={`text-3xl font-mono font-bold mt-2 ${toneColor[kpi.tone] || "text-fg-strong"}`}>
                  {kpi.value}
                </div>
                <span className="text-[11px] font-mono text-fg-subtle mt-1">{kpi.delta}</span>
              </div>
            ))}
          </div>

          <div className="rounded-panel border border-line bg-surface p-5 space-y-3">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-fg-strong">
              Closed-Loop Full-Lifecycle AIOps Guarantees
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-fg-soft">
              <div className="rounded-control border border-line bg-raised p-3.5 space-y-1">
                <div className="font-mono font-bold text-accent-fg">1. Pre-Deploy IaC Repair</div>
                <p className="text-fg-muted">
                  Hybrid Gatekeeper filters irrelevant prompts with 0 false positives; RAG + disposable Docker sandboxes repair broken Compose, Terraform, and ASG manifests across up to 3 bounded retries.
                </p>
              </div>
              <div className="rounded-control border border-line bg-raised p-3.5 space-y-1">
                <div className="font-mono font-bold text-warning-fg">2. Runtime Active Watchdog</div>
                <p className="text-fg-muted">
                  Nagios Core (:8080) actively probes services every 15s and executes an automated Event Handler when critical outages occur, complementing Prometheus/Grafana time-series dashboards.
                </p>
              </div>
              <div className="rounded-control border border-line bg-raised p-3.5 space-y-1">
                <div className="font-mono font-bold text-success-fg">3. Runtime Capacity Elasticity</div>
                <p className="text-fg-muted">
                  Docker-SDK auto-scaler tracks genuine Linux cgroup CPU quotas and scales `demo-app` horizontally (1 → 3 → 1) behind Nginx dynamic DNS round-robin with live Telegram notifications.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 1: Gatekeeper Ablation (RQ1) */}
      {activeTab === 1 && (
        <div className="rounded-panel border border-line bg-surface p-5 space-y-4">
          <div>
            <h3 className="text-sm font-mono font-bold text-fg-strong">
              RQ1: Hybrid Gatekeeper Ablation ({data.gatekeeper_ablation.runs} Independent Runs ×{" "}
              {data.gatekeeper_ablation.prompts} Prompts)
            </h3>
            <p className="text-xs text-fg-muted mt-0.5">
              Comparing deterministic heuristics, LLM-only Pydantic classification, and Tectonic&apos;s Hybrid Gatekeeper.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-line text-[11px] text-fg-subtle">
                <tr>
                  <th className="py-2 pr-4">Variant</th>
                  <th className="py-2 pr-4">Accuracy</th>
                  <th className="py-2 pr-4">F1-Score</th>
                  <th className="py-2 pr-4">False Pos / Neg</th>
                  <th className="py-2 pr-4">Mean Latency</th>
                  <th className="py-2">LLM Calls / 20</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {data.gatekeeper_ablation.variants.map((v) => (
                  <tr key={v.name} className={v.name.includes("Hybrid") ? "bg-selected/50" : ""}>
                    <td className="py-3 pr-4 font-bold text-fg-strong">{v.name}</td>
                    <td className="py-3 pr-4 text-success-fg font-semibold">
                      {v.accuracy_pct.toFixed(1)}% ± {v.accuracy_sd.toFixed(1)}%
                    </td>
                    <td className="py-3 pr-4">{v.f1_pct.toFixed(1)}%</td>
                    <td className="py-3 pr-4 text-fg-muted">
                      {v.false_positives} FP / {v.false_negatives} FN
                    </td>
                    <td className="py-3 pr-4 text-accent-fg">
                      {v.mean_latency_ms.toFixed(2)} ± {v.latency_sd_ms.toFixed(2)} ms
                    </td>
                    <td className="py-3 text-info font-semibold">{v.llm_calls_per_20}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="rounded-control border border-line bg-raised p-4 space-y-3">
              <div className="text-xs font-mono font-bold text-fg-strong">
                Mean Classification Latency (Lower is Better)
              </div>
              {data.gatekeeper_ablation.variants.map((v) => {
                const pct = Math.max(2, Math.round((v.mean_latency_ms / 1300) * 100));
                return (
                  <div key={v.name} className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-fg-soft">{v.name}</span>
                      <span className="text-accent-fg">{v.mean_latency_ms.toFixed(1)} ms</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-canvas border border-line overflow-hidden">
                      <div
                        className={v.name.includes("Hybrid") ? "h-full bg-success" : "h-full bg-accent"}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-control border border-line bg-raised p-4 space-y-3">
              <div className="text-xs font-mono font-bold text-fg-strong">
                LLM API Calls per 20 Prompts (60% Reduction)
              </div>
              {data.gatekeeper_ablation.variants.map((v) => {
                const pct = Math.max(2, Math.round((v.llm_calls_per_20 / 20) * 100));
                return (
                  <div key={v.name} className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-fg-soft">{v.name}</span>
                      <span className="text-info">{v.llm_calls_per_20} / 20 calls</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-canvas border border-line overflow-hidden">
                      <div
                        className={v.name.includes("Hybrid") ? "h-full bg-info" : "h-full bg-ai"}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Docker Sandbox Matrix (RQ2) */}
      {activeTab === 2 && (
        <div className="rounded-panel border border-line bg-surface p-5 space-y-4">
          <div>
            <h3 className="text-sm font-mono font-bold text-fg-strong">
              RQ2: Docker Sandbox Ablation ({data.docker_ablation.runs} Runs ×{" "}
              {data.docker_ablation.manifests} Faulty IaC Manifests)
            </h3>
            <p className="text-xs text-fg-muted mt-0.5">
              Every candidate patch verified inside disposable `docker/compose:1.29.2` and `hashicorp/terraform:latest` containers.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-line text-[11px] text-fg-subtle">
                <tr>
                  <th className="py-2 pr-4">Configuration</th>
                  <th className="py-2 pr-4">Repair Pass Rate</th>
                  <th className="py-2 pr-4">Mean Attempts</th>
                  <th className="py-2 pr-4">MTTR (seconds)</th>
                  <th className="py-2">Container Verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {data.docker_ablation.variants.map((v) => (
                  <tr key={v.name} className={v.name.startsWith("Full Tectonic") ? "bg-selected/50" : ""}>
                    <td className="py-3 pr-4 font-bold text-fg-strong">{v.name}</td>
                    <td
                      className={`py-3 pr-4 font-semibold ${
                        v.pass_mean === 100 ? "text-success-fg" : "text-danger-fg"
                      }`}
                    >
                      {v.pass_mean.toFixed(1)}% ± {v.pass_sd.toFixed(1)}%
                    </td>
                    <td className="py-3 pr-4 text-fg-muted">{v.att_mean.toFixed(1)}</td>
                    <td className="py-3 pr-4 text-accent-fg">
                      {v.mttr_mean.toFixed(2)} ± {v.mttr_sd.toFixed(2)} s
                    </td>
                    <td className="py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                          v.verified
                            ? "bg-success/15 text-success-fg border-success/30"
                            : "bg-warning/15 text-warning-fg border-warning/30"
                        }`}
                      >
                        {v.verified ? "VERIFIED" : "UNVERIFIED"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {data.docker_ablation.scenarios.map((s) => (
              <div key={s.id} className="rounded-control border border-line bg-raised p-3.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-bold text-fg-strong">
                    Scenario #{s.id}: {s.name}
                  </span>
                  <span className="text-[10px] text-accent-fg">{s.iac}</span>
                </div>
                <p className="text-[11px] text-fg-muted mt-1">{s.fault}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Live CI/CD Telemetry */}
      {activeTab === 3 && (
        <div className="rounded-panel border border-line bg-surface p-5 space-y-5">
          <div>
            <h3 className="text-sm font-mono font-bold text-fg-strong">
              Production GitHub Actions &amp; Telegram GitOps Telemetry
            </h3>
            <p className="text-xs text-fg-muted mt-0.5">
              End-to-end live workflow execution metrics recorded across `TanmayGpta/Tectonic`.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-control border border-line bg-raised p-4">
              <div className="text-[11px] font-mono text-fg-muted">Total Workflow Runs</div>
              <div className="text-2xl font-mono font-bold text-fg-strong mt-1">
                {data.cicd_telemetry.total_workflow_runs}
              </div>
            </div>
            <div className="rounded-control border border-line bg-raised p-4">
              <div className="text-[11px] font-mono text-fg-muted">Compose Auto-PR MTTR</div>
              <div className="text-2xl font-mono font-bold text-accent-fg mt-1">
                {data.cicd_telemetry.compose_auto_pr_mttr_mean_s}s
                <span className="text-xs font-normal text-fg-subtle ml-1">
                  ±{data.cicd_telemetry.compose_auto_pr_mttr_sd_s}s
                </span>
              </div>
            </div>
            <div className="rounded-control border border-line bg-raised p-4">
              <div className="text-[11px] font-mono text-fg-muted">Auto-PRs Opened</div>
              <div className="text-2xl font-mono font-bold text-info mt-1">
                {data.cicd_telemetry.prs_opened}
              </div>
            </div>
            <div className="rounded-control border border-line bg-raised p-4">
              <div className="text-[11px] font-mono text-fg-muted">Merged to Green CI</div>
              <div className="text-2xl font-mono font-bold text-success-fg mt-1">
                {data.cicd_telemetry.prs_merged_to_green}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {data.cicd_telemetry.highlights.map((h, i) => (
              <div
                key={i}
                className="rounded-control border border-line bg-raised px-4 py-2.5 text-xs font-mono text-fg-soft flex items-center gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-success-fg shrink-0" />
                <span>{h}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4: Runtime Ops & Verification Testcases */}
      {activeTab === 4 && (
        <div className="rounded-panel border border-line bg-surface p-5 space-y-4">
          <div>
            <h3 className="text-sm font-mono font-bold text-fg-strong">
              Verified Runtime Ops, Auto-Scaling, Nagios &amp; Guardrail Testcases
            </h3>
            <p className="text-xs text-fg-muted mt-0.5">
              Live system integration proofs and automated regression tests executed against the running Tectonic stack.
            </p>
          </div>

          <div className="space-y-3">
            {(data.runtime_ops_tests || []).map((tc) => (
              <div
                key={tc.id}
                className="rounded-control border border-line bg-raised p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-selected border border-accent/40 px-2 py-0.5 text-[10px] font-mono font-bold text-accent-fg">
                      {tc.id}
                    </span>
                    <span className="text-[11px] font-mono text-fg-subtle">{tc.category}</span>
                    <span className="text-xs font-mono font-bold text-fg-strong">{tc.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-info font-semibold">{tc.metric}</span>
                    <span className="rounded-full bg-success/15 text-success-fg border border-success/30 px-2 py-0.5 text-[10px] font-mono font-bold">
                      {tc.status}
                    </span>
                  </div>
                </div>
                <p className="text-xs font-mono text-fg-muted leading-relaxed">{tc.evidence}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 5: IaC Resource Dependency Graph Token-Reduction Ablation */}
      {activeTab === 5 && (
        <div className="space-y-5">
          {demoPresets.length > 0 && evalGraph && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {demoPresets.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => loadEvalGraph(p, evalHops)}
                    className={`rounded-control border px-3 py-1.5 text-xs font-mono transition cursor-pointer ${
                      graphPresetId === p.id
                        ? "border-accent/50 bg-selected text-accent-fg font-semibold"
                        : "border-line bg-surface text-fg-muted hover:text-fg-strong"
                    }`}
                  >
                    {p.title.replace("Graph Slicer: ", "")}
                  </button>
                ))}
              </div>
              <IacDependencyGraph
                metrics={evalGraph}
                hops={evalHops}
                onHopChange={(h) => {
                  const cur = demoPresets.find((p) => p.id === graphPresetId) || demoPresets[0];
                  if (cur) loadEvalGraph(cur, h);
                }}
                compact
              />
            </div>
          )}

        <div className="rounded-panel border border-line bg-surface p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-mono font-bold text-fg-strong">
                IaC Resource Dependency Graph Ablation (Full Manifest vs. 1-Hop Graph Slice)
              </h3>
              <p className="text-xs text-fg-muted mt-0.5">
                {data.graph_slicer_ablation?.summary ||
                  "Directed 1-hop IaC resource dependency slicing eliminates unrelated blocks from Engineer prompts."}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="rounded-full bg-ai/15 text-ai border border-ai/35 px-3 py-1 font-bold">
                Peak -{data.graph_slicer_ablation?.peak_reduction_pct ?? 71.3}% Tokens
              </span>
              <span className="rounded-full bg-success/15 text-success-fg border border-success/35 px-3 py-1 font-bold">
                Avg -{data.graph_slicer_ablation?.avg_multi_resource_reduction_pct ?? 57.6}% Multi-Resource
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-line text-[11px] text-fg-subtle">
                <tr>
                  <th className="py-2 pr-4">Stack Scenario</th>
                  <th className="py-2 pr-4">Nodes Kept / Total</th>
                  <th className="py-2 pr-4">Full Tokens</th>
                  <th className="py-2 pr-4">Graph-Sliced Tokens</th>
                  <th className="py-2 pr-4">Reduction</th>
                  <th className="py-2">Stitch Integrity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {(data.graph_slicer_ablation?.benchmarks || []).map((b) => (
                  <tr key={b.name} className={b.reduction_pct > 50 ? "bg-selected/50" : ""}>
                    <td className="py-3 pr-4">
                      <div className="font-bold text-fg-strong">{b.name}</div>
                      <div className="text-[10px] text-fg-subtle">
                        {b.file} • fault: {b.fault_node}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-fg-soft">
                      {b.kept_nodes} / {b.total_nodes}{" "}
                      <span className="text-fg-subtle">({b.pruned_nodes} pruned)</span>
                    </td>
                    <td className="py-3 pr-4 text-fg-muted">{b.full_tokens}</td>
                    <td className="py-3 pr-4 text-accent-fg font-semibold">{b.sliced_tokens}</td>
                    <td className="py-3 pr-4 text-success-fg font-bold">
                      {b.reduction_pct > 0 ? `-${b.reduction_pct}% (-${b.tokens_saved})` : "0% (auto-bypass)"}
                    </td>
                    <td className="py-3">
                      <span className="rounded-full bg-success/15 text-success-fg border border-success/30 px-2 py-0.5 text-[10px] font-bold">
                        {b.stitch_intact ? "INTACT" : "FAILED"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            {(data.graph_slicer_ablation?.benchmarks || [])
              .filter((b) => b.reduction_pct > 0)
              .map((b) => (
                <div key={b.name} className="rounded-control border border-line bg-raised p-4 space-y-2.5">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="font-bold text-fg-strong">{b.name}</span>
                    <span className="text-success-fg font-bold">-{b.reduction_pct}%</span>
                  </div>
                  <div className="space-y-1.5 text-[11px] font-mono">
                    <div>
                      <div className="flex justify-between text-fg-muted mb-0.5">
                        <span>Full Manifest Prompt</span>
                        <span>{b.full_tokens} tokens</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-canvas border border-line overflow-hidden">
                        <div className="h-full bg-fg-subtle/70 w-full" />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-accent-fg mb-0.5">
                        <span>1-Hop Graph-Sliced Prompt</span>
                        <span>{b.sliced_tokens} tokens</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-canvas border border-line overflow-hidden">
                        <div
                          className="h-full bg-success"
                          style={{ width: `${Math.round((b.sliced_tokens / b.full_tokens) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
        </div>
      )}

      {/* Raw JSON Inspector Modal */}
      {jsonOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] rounded-panel border border-line-strong bg-surface flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <span className="text-xs font-mono font-bold text-fg-strong">
                eval_data/tectonic_eval.json
              </span>
              <button
                onClick={() => setJsonOpen(false)}
                className="rounded-control p-1 text-fg-muted hover:text-fg-strong hover:bg-overlay cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-4 text-[11px] font-mono text-fg-soft overflow-auto flex-1 bg-canvas">
              {JSON.stringify(data, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
