"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Maximize2,
  Network,
  RotateCcw,
  X,
} from "lucide-react";
import type { GraphNodeInfo, GraphSliceMetrics } from "@/lib/api";

export type GraphVisualPhase = "idle" | "fault" | "sliced" | "healed";

interface Props {
  metrics: GraphSliceMetrics;
  hops: number;
  onHopChange?: (hops: number) => void;
  phase?: GraphVisualPhase;
  isHealed?: boolean;
  compact?: boolean;
}

interface Pos {
  x: number;
  y: number;
}

const NODE_W = 176;
const NODE_H = 54;
const VIEW_W = 860;
const VIEW_H = 390;

function computeStableTopologyPositions(
  nodes: GraphNodeInfo[],
  edges: Array<{ source: string; target: string; relation: string }>
): Record<string, Pos> {
  const inDeg: Record<string, number> = {};
  const outDeg: Record<string, number> = {};
  nodes.forEach((n) => {
    inDeg[n.id] = 0;
    outDeg[n.id] = 0;
  });
  edges.forEach((e) => {
    if (e.source in outDeg && e.target in inDeg) {
      outDeg[e.source] += 1;
      inDeg[e.target] += 1;
    }
  });

  // Purely topological 3-column layout (never depends on role, so nodes stay fixed during pipeline runs)
  const sources = nodes.filter((n) => inDeg[n.id] === 0 && outDeg[n.id] > 0);
  const intermediates = nodes.filter((n) => inDeg[n.id] > 0 && outDeg[n.id] > 0);
  const sinks = nodes.filter((n) => inDeg[n.id] > 0 && outDeg[n.id] === 0);
  const standalone = nodes.filter((n) => inDeg[n.id] === 0 && outDeg[n.id] === 0);

  let col0: GraphNodeInfo[] = [];
  let col1: GraphNodeInfo[] = [];
  let col2: GraphNodeInfo[] = [];

  if (intermediates.length > 0) {
    // 3-tier chain (e.g., nginx-lb -> demo-app -> postgres-db / redis-cache)
    col0 = sources;
    col1 = intermediates;
    col2 = [...sinks, ...standalone];
  } else {
    // 2-tier hub graph (e.g., subnets/igw/sg -> aws_vpc, asg -> launch_template, plus standalone)
    col0 = sources;
    col1 = sinks;
    col2 = standalone;
  }

  // Fallback if graph has no edges at all
  if (col0.length === 0 && col1.length === 0) {
    const third = Math.ceil(nodes.length / 3);
    col0 = nodes.slice(0, third);
    col1 = nodes.slice(third, third * 2);
    col2 = nodes.slice(third * 2);
  }

  const positions: Record<string, Pos> = {};
  const placeColumn = (list: GraphNodeInfo[], x: number) => {
    if (!list.length) return;
    if (list.length === 1) {
      positions[list[0].id] = { x, y: VIEW_H / 2 };
      return;
    }
    const padY = list.length >= 5 ? 38 : 54;
    const step = (VIEW_H - padY * 2) / (list.length - 1);
    list.forEach((n, idx) => {
      positions[n.id] = { x, y: padY + idx * step };
    });
  };

  if (col2.length === 0) {
    placeColumn(col0, 210);
    placeColumn(col1, 640);
  } else {
    placeColumn(col0, 130);
    placeColumn(col1, 430);
    placeColumn(col2, 730);
  }

  return positions;
}

export function IacDependencyGraph({
  metrics,
  hops,
  onHopChange,
  phase,
  isHealed = false,
  compact = false,
}: Props) {
  const effectivePhase: GraphVisualPhase = phase ?? (isHealed ? "healed" : "sliced");
  const isNeutralPhase = effectivePhase === "idle" || effectivePhase === "fault";
  const healedNow = effectivePhase === "healed" || isHealed;
  const [positions, setPositions] = useState<Record<string, Pos>>(() =>
    computeStableTopologyPositions(metrics.nodes, metrics.edges)
  );
  const [selectedId, setSelectedId] = useState<string>(
    metrics.fault_nodes[0] || metrics.nodes[0]?.id || ""
  );
  const [hidePruned, setHidePruned] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Only recompute positions when the actual set of nodes/edges changes (switching preset),
  // NEVER when roles change during pipeline execution or hop toggles.
  const topologySig = useMemo(
    () =>
      metrics.nodes.map((n) => n.id).join("|") +
      "::" +
      metrics.edges.map((e) => `${e.source}->${e.target}`).join("|"),
    [metrics.nodes, metrics.edges]
  );

  useEffect(() => {
    setPositions(computeStableTopologyPositions(metrics.nodes, metrics.edges));
    setSelectedId((prev) =>
      metrics.nodes.some((n) => n.id === prev)
        ? prev
        : metrics.fault_nodes[0] || metrics.nodes[0]?.id || ""
    );
  }, [topologySig]);

  const visibleNodes = useMemo(
    () =>
      hidePruned && !isNeutralPhase
        ? metrics.nodes.filter((n) => n.role !== "pruned")
        : metrics.nodes,
    [metrics.nodes, hidePruned, isNeutralPhase]
  );

  const visibleIdSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      metrics.edges.filter(
        (e) => visibleIdSet.has(e.source) && visibleIdSet.has(e.target)
      ),
    [metrics.edges, visibleIdSet]
  );

  const selectedNode = useMemo(
    () => metrics.nodes.find((n) => n.id === selectedId) || metrics.nodes[0],
    [metrics.nodes, selectedId]
  );

  const outgoing = useMemo(
    () => metrics.edges.filter((e) => e.source === selectedNode?.id),
    [metrics.edges, selectedNode]
  );
  const incoming = useMemo(
    () => metrics.edges.filter((e) => e.target === selectedNode?.id),
    [metrics.edges, selectedNode]
  );

  function toSvgPoint(clientX: number, clientY: number): Pos | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * VIEW_W,
      y: ((clientY - rect.top) / rect.height) * VIEW_H,
    };
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!draggingId) return;
    const pt = toSvgPoint(e.clientX, e.clientY);
    if (!pt) return;
    setPositions((prev) => ({
      ...prev,
      [draggingId]: {
        x: Math.max(NODE_W / 2 + 8, Math.min(VIEW_W - NODE_W / 2 - 8, pt.x)),
        y: Math.max(NODE_H / 2 + 8, Math.min(VIEW_H - NODE_H / 2 - 8, pt.y)),
      },
    }));
  }

  function nodeStyle(n: GraphNodeInfo) {
    const neutralStyle = {
      fill: "#0f172a",
      stroke: "#475569",
      badgeBg: "#1e293b",
      badgeText: "#94a3b8",
      tag: n.kind === "service" ? "SERVICE" : "RESOURCE",
      textColor: "#e2e8f0",
      dash: undefined,
    };

    if (effectivePhase === "idle") {
      return neutralStyle;
    }

    if (effectivePhase === "fault") {
      if (n.role === "fault") {
        return {
          fill: "#2c0d12",
          stroke: "#ef4444",
          badgeBg: "#ef4444",
          badgeText: "#ffffff",
          tag: "FAULT",
          textColor: "#fef2f2",
          dash: undefined,
        };
      }
      return neutralStyle;
    }

    if (n.role === "fault") {
      return healedNow
        ? {
            fill: "#062b22",
            stroke: "#10b981",
            badgeBg: "#10b981",
            badgeText: "#021811",
            tag: "HEALED",
            textColor: "#ecfdf5",
            dash: undefined,
          }
        : {
            fill: "#2c0d12",
            stroke: "#ef4444",
            badgeBg: "#ef4444",
            badgeText: "#ffffff",
            tag: "FAULT",
            textColor: "#fef2f2",
            dash: undefined,
          };
    }
    if (n.role === "neighbor") {
      return {
        fill: "#09261d",
        stroke: "#34d399",
        badgeBg: "#10b981",
        badgeText: "#021811",
        tag: "KEPT",
        textColor: "#d1fae5",
        dash: undefined,
      };
    }
    return {
      fill: "#0d1016",
      stroke: "#334155",
      badgeBg: "#1e293b",
      badgeText: "#94a3b8",
      tag: "PRUNED",
      textColor: "#64748b",
      dash: "5 4",
    };
  }

  const renderGraphWorkspace = (isModal: boolean) => (
    <div className="space-y-3">
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-ai" />
          <span className="text-xs font-mono font-bold text-fg-strong">
            Interactive IaC Resource Dependency Graph
          </span>
          <span className="hidden sm:inline text-[10px] font-mono text-fg-subtle">
            (click any node to inspect code • drag to arrange)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {onHopChange && (
            <div className="flex items-center bg-canvas border border-line rounded-control p-0.5">
              {[
                { label: "0-Hop", val: 0 },
                { label: "1-Hop", val: 1 },
                { label: "2-Hop", val: 2 },
                { label: "Full", val: 99 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  onClick={() => onHopChange(opt.val)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold transition cursor-pointer ${
                    hops === opt.val
                      ? "bg-selected text-accent-fg border border-accent/40"
                      : "text-fg-subtle hover:text-fg-soft"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            onClick={() => setHidePruned((v) => !v)}
            className="flex items-center gap-1 rounded-control border border-line bg-raised hover:bg-overlay px-2 py-1 text-[10px] text-fg-muted hover:text-fg-strong cursor-pointer"
            title="Show or hide pruned nodes"
          >
            {hidePruned ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            <span>{hidePruned ? "Show Pruned" : "Hide Pruned"}</span>
          </button>

          <button
            onClick={() => setPositions(computeStableTopologyPositions(metrics.nodes, metrics.edges))}
            className="rounded-control border border-line bg-raised hover:bg-overlay p-1 text-fg-muted hover:text-fg-strong cursor-pointer"
            title="Reset node layout"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          {!isModal && (
            <button
              onClick={() => setExpanded(true)}
              className="rounded-control border border-line bg-raised hover:bg-overlay p-1 text-fg-muted hover:text-fg-strong cursor-pointer"
              title="Open full-screen graph modal"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Live Token Reduction Metric Strip + Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono border-y border-line-subtle py-2">
        <div className="flex flex-wrap items-center gap-3">
          {effectivePhase === "idle" ? (
            <span className="flex items-center gap-1.5 text-fg-muted">
              <span className="w-2.5 h-2.5 rounded-full bg-fg-subtle" />
              Parsed Infrastructure Topology ({metrics.total_nodes} resources • awaiting pipeline)
            </span>
          ) : effectivePhase === "fault" ? (
            <>
              <span className="flex items-center gap-1.5 text-danger-fg font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-danger animate-pulse" />
                Fault Localized ({metrics.fault_nodes.length})
              </span>
              <span className="flex items-center gap-1.5 text-fg-muted">
                <span className="w-2.5 h-2.5 rounded-full bg-fg-subtle" />
                Unexamined ({metrics.total_nodes - metrics.fault_nodes.length})
              </span>
            </>
          ) : (
            <>
              <span className="flex items-center gap-1.5 text-fg-soft">
                <span className={`w-2.5 h-2.5 rounded-full ${healedNow ? "bg-success" : "bg-danger"}`} />
                {healedNow ? "Healed Node" : "Fault Node"}
              </span>
              <span className="flex items-center gap-1.5 text-fg-soft">
                <span className="w-2.5 h-2.5 rounded-full bg-success-fg" />
                Kept Context ({metrics.kept_nodes})
              </span>
              <span className="flex items-center gap-1.5 text-fg-muted">
                <span className="w-2.5 h-2.5 rounded-full border border-dashed border-fg-subtle" />
                Pruned ({metrics.pruned_nodes})
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isNeutralPhase ? (
            <>
              <span className="text-fg-muted">{metrics.full_tokens} total tokens</span>
              <span className="rounded-full px-2.5 py-0.5 font-bold border bg-raised text-fg-muted border-line">
                {effectivePhase === "idle" ? "Ready" : "Localizing Fault..."}
              </span>
            </>
          ) : (
            <>
              <span className="text-info">
                {metrics.full_tokens} → {metrics.sliced_tokens} tokens
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-bold border ${
                  metrics.reduction_pct > 0
                    ? "bg-success/15 text-success-fg border-success/35"
                    : "bg-raised text-fg-muted border-line"
                }`}
              >
                {metrics.reduction_pct > 0
                  ? `-${metrics.reduction_pct}% Saved (-${metrics.tokens_saved})`
                  : "Full Manifest (0% pruned)"}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Interactive SVG Canvas + Side Node Code Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div
          className={`lg:col-span-8 rounded-control border border-line bg-[#07090d] relative overflow-hidden select-none ${
            isModal ? "h-[500px]" : compact ? "h-[310px]" : "h-[360px]"
          }`}
          style={{
            backgroundImage: "radial-gradient(#1e293b 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            className="w-full h-full cursor-grab active:cursor-grabbing"
            onPointerMove={handlePointerMove}
            onPointerUp={() => setDraggingId(null)}
            onPointerLeave={() => setDraggingId(null)}
          >
            <defs>
              <marker
                id="arrow-active"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
              </marker>
              <marker
                id="arrow-dim"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
              </marker>
            </defs>

            {/* Directed Dependency Edges */}
            {visibleEdges.map((edge, idx) => {
              const p1 = positions[edge.source];
              const p2 = positions[edge.target];
              if (!p1 || !p2) return null;
              const srcNode = metrics.nodes.find((n) => n.id === edge.source);
              const dstNode = metrics.nodes.find((n) => n.id === edge.target);
              const activeEdge =
                !isNeutralPhase &&
                srcNode?.role !== "pruned" &&
                dstNode?.role !== "pruned";
              const isSelectedEdge =
                edge.source === selectedId || edge.target === selectedId;

              // Trim endpoint near target box border for clean arrowhead placement
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.hypot(dx, dy) || 1;
              const pad = 42;
              const x1 = p1.x + (dx / dist) * pad;
              const y1 = p1.y + (dy / dist) * (pad * 0.45);
              const x2 = p2.x - (dx / dist) * (pad + 14);
              const y2 = p2.y - (dy / dist) * (pad * 0.45);

              return (
                <g key={`${edge.source}-${edge.target}-${idx}`}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={
                      activeEdge
                        ? "#34d399"
                        : isSelectedEdge
                        ? "#60a5fa"
                        : "#475569"
                    }
                    strokeWidth={activeEdge || isSelectedEdge ? 2.4 : 1.6}
                    strokeDasharray={activeEdge || isNeutralPhase ? undefined : "5 4"}
                    opacity={activeEdge || isSelectedEdge ? 0.95 : isNeutralPhase ? 0.8 : 0.65}
                    markerEnd={activeEdge ? "url(#arrow-active)" : "url(#arrow-dim)"}
                  />
                </g>
              );
            })}

            {/* Draggable Clickable Resource Nodes */}
            {visibleNodes.map((n) => {
              const pos = positions[n.id];
              if (!pos) return null;
              const st = nodeStyle(n);
              const isSel = n.id === selectedId;
              const shortLabel =
                n.label.length > 22 ? `${n.label.slice(0, 20)}…` : n.label;
              const isDimPruned = !isNeutralPhase && n.role === "pruned";

              return (
                <g
                  key={n.id}
                  transform={`translate(${pos.x - NODE_W / 2}, ${pos.y - NODE_H / 2})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedId(n.id);
                    setDraggingId(n.id);
                  }}
                  className="cursor-pointer"
                >
                  {isSel && (
                    <rect
                      x={-4}
                      y={-4}
                      width={NODE_W + 8}
                      height={NODE_H + 8}
                      rx={11}
                      fill="none"
                      stroke="#60a5fa"
                      strokeWidth={2}
                      opacity={0.85}
                    />
                  )}
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={8}
                    fill={st.fill}
                    stroke={st.stroke}
                    strokeWidth={isDimPruned ? 1.2 : 1.8}
                    strokeDasharray={st.dash}
                    opacity={isDimPruned ? 0.68 : 1}
                  />
                  {/* Role Badge */}
                  <rect
                    x={8}
                    y={7}
                    width={54}
                    height={14}
                    rx={3}
                    fill={st.badgeBg}
                  />
                  <text
                    x={35}
                    y={17}
                    textAnchor="middle"
                    fill={st.badgeText}
                    fontSize={8}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {st.tag}
                  </text>
                  {/* Token count */}
                  <text
                    x={NODE_W - 8}
                    y={17}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize={9}
                    fontFamily="monospace"
                  >
                    ~{n.tokens}t
                  </text>
                  {/* Node Label */}
                  <text
                    x={8}
                    y={39}
                    fill={st.textColor}
                    fontSize={11}
                    fontWeight={isDimPruned ? "normal" : "bold"}
                    fontFamily="monospace"
                  >
                    {shortLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right Side: Live Node Inspector */}
        <div
          className={`lg:col-span-4 rounded-control border border-line bg-canvas p-3 flex flex-col gap-2.5 overflow-hidden ${
            isModal ? "h-[500px]" : compact ? "h-[310px]" : "h-[360px]"
          }`}
        >
          {selectedNode ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-line-subtle pb-2">
                <div className="min-w-0">
                  <div className="text-xs font-mono font-bold text-fg-strong truncate">
                    {selectedNode.label}
                  </div>
                  <div className="text-[10px] font-mono text-fg-subtle">
                    {selectedNode.kind} • {selectedNode.lines} • ~{selectedNode.tokens} tokens
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold border shrink-0 ${
                    effectivePhase === "idle"
                      ? "bg-raised text-fg-muted border-line"
                      : effectivePhase === "fault"
                      ? selectedNode.role === "fault"
                        ? "bg-danger/15 text-danger-fg border-danger/40"
                        : "bg-raised text-fg-muted border-line"
                      : selectedNode.role === "fault"
                      ? healedNow
                        ? "bg-success/15 text-success-fg border-success/35"
                        : "bg-danger/15 text-danger-fg border-danger/40"
                      : selectedNode.role === "neighbor"
                      ? "bg-success/15 text-success-fg border-success/35"
                      : "bg-raised text-fg-muted border-line"
                  }`}
                >
                  {effectivePhase === "idle"
                    ? selectedNode.kind.toUpperCase()
                    : effectivePhase === "fault"
                    ? selectedNode.role === "fault"
                      ? "FAULT"
                      : selectedNode.kind.toUpperCase()
                    : selectedNode.role === "fault"
                    ? healedNow
                      ? "HEALED"
                      : "FAULT"
                    : selectedNode.role === "neighbor"
                    ? "KEPT"
                    : "PRUNED"}
                </span>
              </div>

              {(outgoing.length > 0 || incoming.length > 0) && (
                <div className="space-y-1 text-[10px] font-mono shrink-0">
                  {outgoing.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-fg-subtle">Uses:</span>
                      {outgoing.map((e, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedId(e.target)}
                          className="rounded bg-raised hover:bg-overlay border border-line px-1.5 py-0.5 text-success-fg cursor-pointer"
                        >
                          → {e.target.replace(/^service\./, "")}
                        </button>
                      ))}
                    </div>
                  )}
                  {incoming.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-fg-subtle">Used by:</span>
                      {incoming.map((e, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedId(e.source)}
                          className="rounded bg-raised hover:bg-overlay border border-line px-1.5 py-0.5 text-accent-fg cursor-pointer"
                        >
                          ← {e.source.replace(/^service\./, "")}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex-1 min-h-0 flex flex-col">
                <div className="text-[10px] font-mono text-fg-subtle mb-1">
                  {effectivePhase === "idle"
                    ? "Parsed manifest block (run pipeline to localize & slice)"
                    : effectivePhase === "fault"
                    ? selectedNode.role === "fault"
                      ? "Localized fault target — Engineer will slice 1-hop context next"
                      : "Pending dependency pruning by Engineer node"
                    : selectedNode.role === "fault" && healedNow
                    ? "Verified repaired block (stitched cleanly back into full manifest)"
                    : selectedNode.role === "pruned"
                    ? "Excluded from LLM prompt (preserved verbatim on stitch)"
                    : "Included in Engineer LLM prompt slice"}
                </div>
                <pre className="flex-1 overflow-auto rounded border border-line bg-surface p-2.5 text-[11px] font-mono text-fg-soft whitespace-pre">
                  {selectedNode.code || "# Select a node to inspect its IaC block"}
                </pre>
              </div>
            </>
          ) : (
            <div className="text-xs font-mono text-fg-subtle m-auto">
              Click any graph node to inspect its resource block.
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="rounded-panel border border-line bg-surface p-4">
        {renderGraphWorkspace(false)}
      </div>

      {expanded && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-6xl rounded-panel border border-line-strong bg-surface p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-line pb-2.5">
              <span className="text-xs font-mono font-bold text-fg-strong">
                Tectonic IaC Resource Dependency Graph — Fullscreen Explorer
              </span>
              <button
                onClick={() => setExpanded(false)}
                className="rounded-control p-1 text-fg-muted hover:text-fg-strong hover:bg-overlay cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderGraphWorkspace(true)}
          </div>
        </div>
      )}
    </>
  );
}
