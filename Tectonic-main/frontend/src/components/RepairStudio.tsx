"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  GitPullRequest,
  Loader2,
  Maximize2,
  Play,
  ShieldAlert,
  Terminal,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import {
  API_BASE,
  AVAILABLE_MODELS,
  apiFetch,
  type GraphSliceMetrics,
  type PresetItem,
  type RemediateResponse,
  type TerminalLine,
} from "@/lib/api";
import { IacDependencyGraph, type GraphVisualPhase } from "./IacDependencyGraph";

interface LiveNodeState {
  node: string;
  label: string;
  status: "idle" | "running" | "done" | "rejected" | "failed" | "skipped";
  detail: string;
  duration_ms?: number;
}

const INITIAL_NODES: LiveNodeState[] = [
  { node: "observer", label: "Observer", status: "idle", detail: "Awaiting log" },
  { node: "gatekeeper", label: "Gatekeeper", status: "idle", detail: "Hybrid guardrail" },
  { node: "engineer", label: "Engineer", status: "idle", detail: "RAG + LLM patch" },
  { node: "sandbox", label: "Sandbox", status: "idle", detail: "Docker verify" },
  { node: "explainer", label: "Explainer", status: "idle", detail: "XAI root cause" },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const MIN_STAGE_VISUAL_MS = 1900;

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("`") && tok.endsWith("`")) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-canvas border border-line text-accent-fg font-mono text-[12px]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-fg-strong">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function XaiMarkdownReport({ content }: { content: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = content.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      blocks.push(
        <div key={`code-${i}`} className="my-3 rounded-control border border-line bg-canvas overflow-hidden">
          {lang && (
            <div className="px-3 py-1 border-b border-line-subtle bg-raised/70 text-[10px] font-mono uppercase tracking-wider text-fg-subtle">
              {lang}
            </div>
          )}
          <pre className="p-3.5 text-xs font-mono text-fg-soft overflow-x-auto leading-relaxed">
            {codeLines.join("\n")}
          </pre>
        </div>
      );
      i++;
      continue;
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={`h3-${i}`} className="text-sm font-mono font-bold text-accent-fg mt-4 first:mt-0 mb-1.5">
          {renderInlineMarkdown(line.slice(4))}
        </h4>
      );
    } else if (line.startsWith("## ")) {
      blocks.push(
        <h3 key={`h2-${i}`} className="text-base font-mono font-bold text-fg-strong mt-4 first:mt-0 mb-2">
          {renderInlineMarkdown(line.slice(3))}
        </h3>
      );
    } else if (line.startsWith("# ")) {
      blocks.push(
        <h2 key={`h1-${i}`} className="text-base font-mono font-bold text-fg-strong mt-4 first:mt-0 mb-2">
          {renderInlineMarkdown(line.slice(2))}
        </h2>
      );
    } else if (/^\s*[-*]\s+/.test(line)) {
      blocks.push(
        <div key={`li-${i}`} className="flex items-start gap-2 text-sm text-fg-soft leading-relaxed pl-2 my-1">
          <span className="text-accent-fg mt-1">•</span>
          <span>{renderInlineMarkdown(line.replace(/^\s*[-*]\s+/, ""))}</span>
        </div>
      );
    } else if (line.trim() === "") {
      blocks.push(<div key={`sp-${i}`} className="h-1.5" />);
    } else {
      blocks.push(
        <p key={`p-${i}`} className="text-sm text-fg-soft leading-relaxed my-1">
          {renderInlineMarkdown(line)}
        </p>
      );
    }
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

export function RepairStudio() {
  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [targetFile, setTargetFile] = useState("docker-compose.yml");
  const [errorLogs, setErrorLogs] = useState("");
  const [code, setCode] = useState("");
  const [modelChoice, setModelChoice] = useState("groq:qwen/qwen3.8-27b");
  const [running, setRunning] = useState(false);
  const [nodes, setNodes] = useState<LiveNodeState[]>(INITIAL_NODES);
  const [result, setResult] = useState<RemediateResponse | null>(null);
  const [sandboxImage, setSandboxImage] = useState("docker/compose:1.29.2");
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([]);
  const [animatedModalLines, setAnimatedModalLines] = useState<TerminalLine[]>([]);
  const [autoCmdAnimating, setAutoCmdAnimating] = useState(false);
  const [cmdModalOpen, setCmdModalOpen] = useState(false);
  const [graphMetrics, setGraphMetrics] = useState<GraphSliceMetrics | null>(null);
  const [graphHops, setGraphHops] = useState<number>(99);
  const [graphPhase, setGraphPhase] = useState<GraphVisualPhase>("idle");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [prStatus, setPrStatus] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ presets: PresetItem[] }>("/api/presets")
      .then((data) => {
        setPresets(data.presets);
        if (data.presets.length > 0) {
          const graphPreset = data.presets.find((p) => p.id === "terraform_prod_vpc_asg");
          applyPreset(graphPreset || data.presets[0]);
        }
      })
      .catch(() => {
        setErrMsg("Control plane (:8001) offline. Run `./start_tectonic.sh` in Ubuntu WSL.");
      });
  }, []);

  function previewGraph(c: string, err: string, tf: string, hops = 99) {
    setGraphHops(hops);
    apiFetch<GraphSliceMetrics>("/api/graph/analyze", {
      method: "POST",
      body: JSON.stringify({ code: c, error_logs: err, target_file: tf, max_hops: hops }),
    })
      .then((gm) => setGraphMetrics(gm))
      .catch(() => setGraphMetrics(null));
  }

  function applyPreset(p: PresetItem) {
    setSelectedId(p.id);
    setTargetFile(p.target_file);
    setErrorLogs(p.error_logs);
    setCode(p.code);
    setResult(null);
    setNodes(INITIAL_NODES);
    setTerminalLines([]);
    setAnimatedModalLines([]);
    setPrStatus(null);
    setSandboxImage(
      p.target_file.endsWith(".tf") ? "hashicorp/terraform:latest" : "docker/compose:1.29.2"
    );
    setGraphPhase("idle");
    // Start in neutral Full topology view before clicking Run
    previewGraph(p.code, p.error_logs, p.target_file, 99);
  }

  function updateNode(name: string, patch: Partial<LiveNodeState>) {
    setNodes((prev) => prev.map((n) => (n.node === name ? { ...n, ...patch } : n)));
  }

  async function animateCmdPopup(image: string, incomingLines: TerminalLine[]) {
    setSandboxImage(image);
    setAnimatedModalLines([]);
    setAutoCmdAnimating(true);
    setCmdModalOpen(true);

    for (let i = 0; i < incomingLines.length; i++) {
      const nextLine = incomingLines[i];
      setAnimatedModalLines((prev) => [...prev, nextLine]);
      setTerminalLines((prev) => [...prev, nextLine]);
      await sleep(210);
    }

    await sleep(1100);
    setAutoCmdAnimating(false);
    setCmdModalOpen(false);
  }

  async function runStreamingRepair() {
    setRunning(true);
    setErrMsg(null);
    setPrStatus(null);
    setResult(null);
    setTerminalLines([]);
    setAnimatedModalLines([]);
    setNodes(INITIAL_NODES.map((n) => ({ ...n, status: "idle", duration_ms: undefined })));
    setGraphPhase("idle");
    // Reset graph to neutral Full topology so fault localization -> pruning -> healed animates cleanly
    previewGraph(code, errorLogs, targetFile, 99);

    const stageStartTs: Record<string, number> = {};

    try {
      const resp = await fetch(`${API_BASE}/api/remediate/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          error_logs: errorLogs,
          code,
          target_file: targetFile,
          model_choice: modelChoice,
        }),
      });
      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";

        for (const frame of frames) {
          const lines = frame.split("\n");
          let evType = "message";
          let dataStr = "";
          for (const line of lines) {
            if (line.startsWith("event:")) evType = line.slice(6).trim();
            if (line.startsWith("data:")) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr);

          if (evType === "node_start") {
            stageStartTs[payload.node] = Date.now();
            updateNode(payload.node, { status: "running", detail: payload.detail });
            if (payload.node === "gatekeeper") {
              setGraphPhase("fault");
            }
          } else if (evType === "graph_slice") {
            setGraphHops(1);
            setGraphMetrics(payload);
            setGraphPhase("sliced");
          } else if (evType === "terminal") {
            // Auto-open the Streamlit-style animated CMD popup during Sandbox execution
            await animateCmdPopup(payload.image, payload.lines || []);
          } else if (evType === "node_done") {
            // Ensure each stage visibly animates for ~1.9-2.0s so pipeline progression feels clear
            const started = stageStartTs[payload.node] || Date.now();
            const elapsed = Date.now() - started;
            if (payload.node !== "sandbox" && elapsed < MIN_STAGE_VISUAL_MS) {
              await sleep(MIN_STAGE_VISUAL_MS - elapsed);
            }

            updateNode(payload.node, {
              status: payload.status,
              detail: payload.detail,
              duration_ms: payload.duration_ms,
            });
            if (payload.node === "gatekeeper" && payload.status === "rejected") {
              setNodes((prev) =>
                prev.map((n) =>
                  ["engineer", "sandbox", "explainer"].includes(n.node)
                    ? { ...n, status: "skipped", detail: "Blocked by guardrail" }
                    : n
                )
              );
            }
          } else if (evType === "complete") {
            setResult(payload);
            if (payload.sandbox_image) setSandboxImage(payload.sandbox_image);
            if (payload.graph_metrics) {
              setGraphHops(payload.graph_metrics.slicing_applied ? 1 : 99);
              setGraphMetrics(payload.graph_metrics);
            }
            if (payload.sandbox_status === "SUCCESS") {
              setGraphPhase("healed");
            }
          } else if (evType === "error") {
            setErrMsg(payload.message || "Streaming error");
          }
        }
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Pipeline failed");
    } finally {
      setRunning(false);
      setAutoCmdAnimating(false);
    }
  }

  async function triggerPR() {
    if (!result) return;
    setPrStatus("Drafting GitOps Pull Request...");
    try {
      const res = await apiFetch<{ ok: boolean; pr: { branch?: string } }>("/api/gitops/pr", {
        method: "POST",
        body: JSON.stringify({
          original_code: code,
          fixed_code: result.fixed_code,
          explanation: result.explanation,
          target_file: targetFile,
        }),
      });
      setPrStatus(`Prepared PR payload on branch ${res.pr?.branch || "tectonic/autofix"}`);
    } catch (err) {
      setPrStatus(err instanceof Error ? err.message : "PR generation failed");
    }
  }

  const modalLinesToShow = autoCmdAnimating ? animatedModalLines : terminalLines;

  return (
    <div className="space-y-5">
      {/* Control & Preset Header */}
      <div className="rounded-panel border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-mono font-bold text-fg-strong">
              5-Agent LangGraph IaC Self-Healing Pipeline
            </h2>
            <p className="text-xs text-fg-muted">
              Sequential node-by-node streaming with auto-opening ephemeral Docker Sandbox CMD terminal.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={modelChoice}
              onChange={(e) => setModelChoice(e.target.value)}
              className="rounded-control border border-line-strong bg-raised px-3 py-1.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
            >
              {AVAILABLE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              onClick={runStreamingRepair}
              disabled={running}
              className="flex items-center gap-2 rounded-control bg-accent-strong hover:bg-accent px-4 py-1.5 text-xs font-mono font-semibold text-white transition disabled:opacity-50 cursor-pointer"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{running ? "Running Pipeline..." : "Run Closed-Loop Repair"}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {presets.map((p) => {
            const active = selectedId === p.id;
            return (
              <button
                key={p.id}
                onClick={() => applyPreset(p)}
                className={`rounded-control border px-3 py-1.5 text-xs font-mono transition cursor-pointer ${
                  active
                    ? "border-accent/50 bg-selected text-accent-fg font-semibold"
                    : "border-line bg-raised text-fg-muted hover:text-fg hover:bg-overlay"
                }`}
              >
                <span className="text-[10px] uppercase tracking-wider text-fg-subtle mr-2">
                  {p.category}
                </span>
                {p.title}
              </button>
            );
          })}
        </div>
      </div>

      {errMsg && (
        <div className="rounded-panel border border-danger/40 bg-danger/10 px-4 py-3 text-xs font-mono text-danger-fg">
          {errMsg}
        </div>
      )}

      {/* Live Sequential Pipeline Bar */}
      <div className="rounded-panel border border-line bg-surface p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-mono font-bold text-fg-strong">
            Live Agent Execution Graph
          </span>
          {result && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono font-semibold border ${
                !result.is_valid_scope
                  ? "bg-warning/15 text-warning-fg border-warning/30"
                  : result.sandbox_status === "SUCCESS"
                  ? "bg-success/15 text-success-fg border-success/30"
                  : "bg-danger/15 text-danger-fg border-danger/30"
              }`}
            >
              {!result.is_valid_scope
                ? "GATEKEEPER REJECTED"
                : `${result.sandbox_status} • ${(result.duration_ms / 1000).toFixed(2)}s`}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-2 items-stretch">
          {nodes.map((step, i) => (
            <div key={step.node} className="flex items-center gap-1.5">
              <div
                className={`flex-1 h-full rounded-control border p-3 transition-all duration-300 ${
                  step.status === "running"
                    ? "border-accent bg-accent/15 shadow-md ring-1 ring-accent/50 scale-[1.01]"
                    : step.status === "done"
                    ? "border-success/40 bg-success/10"
                    : step.status === "rejected"
                    ? "border-warning/40 bg-warning/10"
                    : step.status === "failed"
                    ? "border-danger/40 bg-danger/10"
                    : "border-line bg-raised opacity-75"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5">
                    {step.status === "running" ? (
                      <Loader2 className="w-3.5 h-3.5 text-accent-fg animate-spin" />
                    ) : step.status === "done" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-success-fg" />
                    ) : step.status === "rejected" ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-warning-fg" />
                    ) : step.status === "failed" ? (
                      <XCircle className="w-3.5 h-3.5 text-danger-fg" />
                    ) : (
                      <div className="w-3 h-3 rounded-full border border-fg-subtle" />
                    )}
                    <span className="text-xs font-mono font-bold uppercase text-fg-strong">
                      {step.label}
                    </span>
                  </div>
                  {step.status === "running" ? (
                    <span className="text-[10px] font-mono text-accent-fg animate-pulse">
                      ACTIVE
                    </span>
                  ) : (
                    step.duration_ms !== undefined && (
                      <span className="text-[10px] font-mono text-fg-muted">
                        {step.duration_ms < 1000
                          ? `${Math.round(step.duration_ms)}ms`
                          : `${(step.duration_ms / 1000).toFixed(2)}s`}
                      </span>
                    )
                  )}
                </div>
                <div className="text-[11px] font-mono text-fg-muted line-clamp-2">
                  {step.detail}
                </div>
              </div>
              {i < nodes.length - 1 && (
                <ArrowRight className="w-3.5 h-3.5 text-fg-subtle shrink-0 hidden md:block" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Interactive IaC Resource Dependency Graph & Token Slicer */}
      {graphMetrics && graphMetrics.total_nodes >= 2 && (
        <IacDependencyGraph
          metrics={graphMetrics}
          hops={graphHops}
          phase={graphPhase}
          onHopChange={(h) => {
            setGraphPhase(result?.sandbox_status === "SUCCESS" ? "healed" : "sliced");
            previewGraph(code, errorLogs, targetFile, h);
          }}
          isHealed={result?.sandbox_status === "SUCCESS"}
        />
      )}

      {/* Main Split: Manifest Editor vs Docked CMD Sandbox + Diff */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-panel border border-line bg-surface p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-semibold text-fg-strong flex items-center gap-2">
              <Wrench className="w-3.5 h-3.5 text-accent-fg" /> Broken IaC Manifest
            </span>
            <input
              value={targetFile}
              onChange={(e) => setTargetFile(e.target.value)}
              className="rounded-control border border-line-strong bg-raised px-2.5 py-1 text-xs font-mono text-fg-soft w-48"
            />
          </div>
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={12}
            spellCheck={false}
            className="w-full rounded-control border border-line bg-canvas p-3 text-xs font-mono text-fg-soft focus:outline-none focus:border-accent"
          />
          <div>
            <label className="block text-[11px] font-mono text-fg-muted mb-1.5">
              CI / Compiler Error Log
            </label>
            <textarea
              value={errorLogs}
              onChange={(e) => setErrorLogs(e.target.value)}
              rows={3}
              spellCheck={false}
              className="w-full rounded-control border border-line bg-canvas p-2.5 text-xs font-mono text-warning-fg focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        {/* Right Side: Docked CMD Sandbox Record + Diff */}
        <div className="space-y-4">
          <div className="rounded-panel border border-[#333333] bg-[#0c0c0c] overflow-hidden shadow-lg">
            <div className="bg-[#1f1f1f] px-3.5 py-2 flex items-center justify-between border-b border-[#333333]">
              <div className="flex items-center gap-2 text-xs font-mono text-white">
                <span className="bg-[#0078d7] text-white px-1.5 py-0.5 rounded-sm text-[10px] font-bold">
                  C:\
                </span>
                <span>Command Prompt - [{sandboxImage}]</span>
              </div>
              <button
                onClick={() => setCmdModalOpen(true)}
                className="flex items-center gap-1 text-[11px] font-mono text-fg-muted hover:text-white cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" /> Enlarge Terminal Window
              </button>
            </div>
            <div className="p-3.5 font-mono text-xs leading-relaxed min-h-[140px] max-h-[220px] overflow-y-auto space-y-1">
              {terminalLines.length > 0 ? (
                terminalLines.map((line, idx) => (
                  <div key={idx} style={{ color: line.color }} className="break-all">
                    {line.text}
                  </div>
                ))
              ) : (
                <div className="text-fg-subtle">
                  C:\Tectonic\sandbox&gt; Click &quot;Run Closed-Loop Repair&quot; to launch the live CMD sandbox popup...
                </div>
              )}
            </div>
          </div>

          <div className="rounded-panel border border-line bg-surface p-4 space-y-3">
            {result ? (
              !result.is_valid_scope ? (
                <div className="rounded-control border border-warning/40 bg-warning/10 p-3 text-xs font-mono text-warning-fg">
                  Blocked by Hybrid Gatekeeper: {result.rejection_reason}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-fg-strong">
                      Validated Unified Diff
                    </span>
                    <button
                      onClick={triggerPR}
                      className="flex items-center gap-1.5 rounded-control border border-line-strong bg-raised hover:bg-overlay px-2.5 py-1 text-[11px] font-mono text-accent-fg cursor-pointer"
                    >
                      <GitPullRequest className="w-3 h-3" /> Generate GitOps PR
                    </button>
                  </div>
                  {prStatus && (
                    <div className="text-[11px] font-mono text-success-fg">{prStatus}</div>
                  )}
                  <pre className="rounded-control border border-line bg-canvas p-3 text-xs font-mono text-fg-soft overflow-x-auto max-h-64">
                    {result.diff || result.fixed_code}
                  </pre>
                </>
              )
            ) : (
              <div className="text-xs font-mono text-fg-subtle py-6 text-center">
                Run a repair to inspect the verified diff and XAI root-cause summary.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-Width XAI Root-Cause Audit Section (spans full bottom width like Streamlit) */}
      {result && result.is_valid_scope && result.explanation && (
        <div className="rounded-panel border border-line bg-surface p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-line-subtle pb-3">
            <div className="flex items-center gap-2 text-sm font-mono font-bold text-fg-strong">
              <Terminal className="w-4 h-4 text-ai" />
              <span>XAI Root-Cause Diagnostic Audit</span>
            </div>
            <span className="rounded-full bg-ai/15 text-ai border border-ai/35 px-2.5 py-0.5 text-[11px] font-mono font-semibold">
              Explainer Agent • {result.target_file}
            </span>
          </div>
          <div className="pt-1">
            <XaiMarkdownReport content={result.explanation} />
          </div>
        </div>
      )}

      {/* Auto-Opening Animated CMD Sandbox Terminal Popup (matches Streamlit presentation mode) */}
      {cmdModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl rounded-panel border border-[#444444] bg-[#0c0c0c] overflow-hidden shadow-2xl">
            <div className="bg-[#1f1f1f] px-4 py-2.5 flex items-center justify-between border-b border-[#333333]">
              <div className="flex items-center gap-2 text-xs font-mono text-white">
                <span className="bg-[#0078d7] text-white px-1.5 py-0.5 rounded-sm text-[10px] font-bold">
                  C:\
                </span>
                <span>
                  Command Prompt - [Ephemeral Sandbox: {sandboxImage}] — {targetFile}
                </span>
              </div>
              <div className="flex items-center gap-3 text-fg-muted">
                <span className="text-xs">─</span>
                <span className="text-xs">□</span>
                <button
                  onClick={() => setCmdModalOpen(false)}
                  className="text-danger-fg hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-5 font-mono text-[13px] leading-relaxed min-h-[260px] max-h-[68vh] overflow-y-auto space-y-1.5 bg-[#0c0c0c]">
              {modalLinesToShow.length > 0 ? (
                modalLinesToShow.map((line, idx) => (
                  <div key={idx} style={{ color: line.color }} className="break-all">
                    {line.text}
                  </div>
                ))
              ) : (
                <div className="text-fg-subtle">
                  C:\Tectonic\sandbox&gt; Initializing ephemeral container...
                </div>
              )}
              {autoCmdAnimating && (
                <div className="text-[#00ff66] font-bold animate-pulse">_</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
